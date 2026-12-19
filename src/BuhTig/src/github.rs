//! BuhTig's client for GitHub's REST and GraphQL APIs (IF-01, SRS §4.9).
//!
//! Only the server calls GitHub, so credentials never reach a browser (FR-DATA-01). The
//! client reads and never writes, so BuhTig cannot change anything on GitHub (CON-08),
//! and it sends requests only to `https://api.github.com` (CON-09, IF-05): callers name a
//! [`Path`] rather than a URL, and the client follows a redirect or a next-page link only
//! if it stays there. So a credential never goes anywhere else.
//!
//! Its REST requests are GETs. GraphQL takes every query as a POST to one URL
//! ([`Client::graphql`]); the client sends only the [`Query`]s written into BuhTig, which
//! are checked as it is built to be queries, never mutations, and only with a user's
//! token, since GitHub takes no OAuth app credentials there. Visitors' requests carry
//! those (FR-DATA-02), so everything a dashboard shows comes from REST, and GraphQL only
//! reads a signed-in user's own activity for their Developer DNA (§4.24).
//!
//! Sign-in is the one other exception (IF-02). OAuth's web flow sends the browser to
//! GitHub's [`Client::authorize_url`], and the code it brings back is then exchanged for
//! the user's token with a POST to `https://github.com/login/oauth/access_token`
//! ([`Client::exchange`]), which reads the token and changes nothing on GitHub either.
//!
//! A repository's dependency report (FR-DEP-02) is the one thing that GitHub keeps
//! elsewhere: it sends whoever asks for one on to a file in its storage, at a link that
//! works for a while ([`Client::sbom`]). BuhTig reads that file without any credential, and
//! only from that storage.
//!
//! Requests go out through a [`Transport`]. BuhTig's own is [`https::Https`]; tests put
//! [`stub::Stub`] in its place, so that they never depend on GitHub (NFR-MNT-03) while
//! every rule here still applies.
//!
//! GitHub failing never fails BuhTig (NFR-REL-01): every answer, however odd, becomes a
//! [`Reply`] or an [`Error`] for the caller to degrade with (FR-DATA-05).

mod https;

use std::collections::HashMap;
use std::fmt;
use std::future::Future;
use std::hash::{BuildHasher, RandomState};
use std::pin::Pin;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Instant;

use axum::body::Bytes;
use axum::http::header::{
    ACCEPT, AUTHORIZATION, CONTENT_TYPE, ETAG, IF_NONE_MATCH, LINK, LOCATION, RETRY_AFTER,
    USER_AGENT,
};
use axum::http::{HeaderMap, HeaderName, HeaderValue, Method, Request, Response, StatusCode};
use base64::Engine;
use base64::engine::general_purpose::STANDARD as BASE64;
use sea_orm::entity::prelude::{ChronoUtc, DateTimeUtc};
use sea_orm::sea_query::prelude::chrono::{DateTime, NaiveDateTime, TimeDelta};
use serde_json::Value;
use tracing::{debug, error, warn};
use url::Url;

use crate::config::{GithubConfig, Secret};

const API: &str = "https://api.github.com";
const API_HOST: &str = "api.github.com";

/// Where a browser signs in with GitHub.
const AUTHORIZE: &str = "https://github.com/login/oauth/authorize";

/// Where BuhTig exchanges the code that sign-in gives for the user's token.
const ACCESS_TOKEN: &str = "https://github.com/login/oauth/access_token";

/// Where GraphQL queries go, all of them as POSTs.
const GRAPHQL: &str = "https://api.github.com/graphql";

/// The REST API version BuhTig is written against.
const API_VERSION: &str = "2022-11-28";

const AGENT: &str = concat!("BuhTig/", env!("CARGO_PKG_VERSION"));

/// The most items GitHub returns per page.
const PER_PAGE: usize = 100;

/// How many redirects one request may follow, as for a repository that was renamed and
/// then transferred.
const MAX_REDIRECTS: usize = 5;

/// How long to wait after a secondary rate limit that does not say, as GitHub asks.
const SECONDARY_WAIT: TimeDelta = TimeDelta::seconds(60);

/// The domain whose hosts GitHub keeps finished dependency reports on, which its API sends
/// [`Client::sbom`] to. The host's own name is GitHub's to change.
const REPORT_STORAGE: &str = ".blob.core.windows.net";

/// How long BuhTig goes on asking for a report that it had GitHub start. After that, it has
/// GitHub start another.
const REPORT_WAIT: TimeDelta = TimeDelta::minutes(10);

/// A path on api.github.com, such as `/repos/{owner}/{repo}`, with its query.
///
/// Each segment is percent-encoded on its own, so a name from a visitor stays one
/// segment, whatever it contains.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Path(Url);

impl Path {
    /// The path of these segments. An empty, `.` or `..` segment is [`Error::NotFound`],
    /// since no GitHub resource is named so.
    pub fn new<'a>(segments: impl IntoIterator<Item = &'a str>) -> Result<Path, Error> {
        let mut url = Url::parse(API).expect("API is a URL");
        {
            let mut path = url.path_segments_mut().expect("an https URL has a path");
            path.clear();
            for segment in segments {
                if matches!(segment, "" | "." | "..") {
                    return Err(Error::NotFound);
                }
                path.push(segment);
            }
        }
        Ok(Path(url))
    }

    /// Its segments, as their URL encodes them, without the query.
    pub fn segments(&self) -> Vec<&str> {
        self.0
            .path_segments()
            .map(Iterator::collect)
            .unwrap_or_default()
    }

    /// Adds `key=value` to the query.
    pub fn query(mut self, key: &str, value: &str) -> Path {
        self.0.query_pairs_mut().append_pair(key, value);
        self
    }

    /// Its URL with `segment` after its path, without its query.
    fn beneath(&self, segment: &str) -> Url {
        let mut url = self.0.clone();
        url.set_query(None);
        url.path_segments_mut()
            .expect("an https URL has a path")
            .push(segment);
        url
    }

    /// Its URL, asking for `per_page` items a page in place of any `per_page` it has.
    fn paged(&self, per_page: usize) -> Url {
        let mut url = self.0.clone();
        let query: Vec<(String, String)> = url
            .query_pairs()
            .filter(|(key, _)| key != "per_page")
            .map(|(key, value)| (key.into_owned(), value.into_owned()))
            .collect();
        url.query_pairs_mut()
            .clear()
            .extend_pairs(query)
            .append_pair("per_page", &per_page.to_string());
        url
    }
}

impl fmt::Display for Path {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0[url::Position::BeforePath..])
    }
}

/// A GraphQL query that BuhTig sends, written into BuhTig as a constant.
///
/// [`Query::new`] is `const`, so that a query that is not one fails to build: its text
/// must start with `query`, and name no `mutation` or `subscription`, which a second
/// operation in the same document would need. So GraphQL reads, as REST does (CON-08).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Query {
    /// A short name for logs and cache keys.
    name: &'static str,
    text: &'static str,
}

impl Query {
    pub const fn new(name: &'static str, text: &'static str) -> Query {
        assert!(
            starts_with(text.as_bytes(), b"query"),
            "a GraphQL query starts with `query`"
        );
        assert!(
            !contains(text.as_bytes(), b"mutation") && !contains(text.as_bytes(), b"subscription"),
            "BuhTig sends GitHub queries alone (CON-08)"
        );
        Query { name, text }
    }

    pub fn name(&self) -> &'static str {
        self.name
    }
}

const fn starts_with(text: &[u8], start: &[u8]) -> bool {
    if text.len() < start.len() {
        return false;
    }
    let mut i = 0;
    while i < start.len() {
        if text[i] != start[i] {
            return false;
        }
        i += 1;
    }
    true
}

const fn contains(text: &[u8], word: &[u8]) -> bool {
    let mut start = 0;
    while start + word.len() <= text.len() {
        let mut i = 0;
        while i < word.len() && text[start + i] == word[i] {
            i += 1;
        }
        if i == word.len() {
            return true;
        }
        start += 1;
    }
    false
}

/// Whose access a request uses (FR-DATA-02).
#[derive(Clone, Debug)]
pub enum Credential {
    /// A visitor's, who has none: the request carries BuhTig's OAuth app credentials,
    /// which GitHub accepts for public data at a higher rate limit than none.
    Visitor,
    /// A signed-in user's: their PAT while they have a valid one, and their sign-in
    /// credential otherwise (FR-PAT-06). The caller picks which.
    Token(Secret<String>),
}

/// What GitHub had for a request.
#[derive(Debug, PartialEq)]
pub enum Reply<T> {
    Fresh {
        data: T,
        /// GitHub's validator, for a conditional request next time (FR-DATA-09).
        etag: Option<String>,
        /// Whether GitHub redirected the request, as it does for a repository that was
        /// renamed or transferred. The canonical name is then in `data` (FR-NAV-05).
        redirected: bool,
    },
    /// Unchanged since the validator the request carried (FR-DATA-09).
    NotModified,
    /// GitHub is still computing this statistic; ask again later (FR-REPO-10).
    Computing,
}

impl<T> Reply<T> {
    /// The same reply, with `f` applied to its data.
    pub fn map<U>(self, f: impl FnOnce(T) -> U) -> Reply<U> {
        match self {
            Reply::Fresh {
                data,
                etag,
                redirected,
            } => Reply::Fresh {
                data: f(data),
                etag,
                redirected,
            },
            Reply::NotModified => Reply::NotModified,
            Reply::Computing => Reply::Computing,
        }
    }
}

/// The items of a paginated list.
#[derive(Debug, PartialEq)]
pub struct List {
    pub items: Vec<Value>,
    /// Whether the list goes on past the limit, so that the dashboard can say that its
    /// figures cover only part of it (FR-ORG-08).
    pub truncated: bool,
}

/// What GitHub tells of a token when it is used (FR-PAT-04).
#[derive(Debug, PartialEq)]
pub struct TokenInfo {
    /// The user the token belongs to, as `GET /user` describes them.
    pub user: Value,
    /// The scopes of a classic token. GitHub reports none for a fine-grained token, whose
    /// permissions it does not tell.
    pub scopes: Option<Vec<String>>,
    /// When the token expires, unless it never does.
    pub expires_at: Option<DateTimeUtc>,
}

/// One reading of a rate limit.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct RateLimit {
    pub limit: u32,
    pub remaining: u32,
    pub reset: DateTimeUtc,
}

/// Why GitHub had no data for a request. No message contains a credential, and
/// `message` is GitHub's own text, which is untrusted and therefore quoted.
#[derive(Clone, Debug, PartialEq)]
pub enum Error {
    /// 404, 410 or 451. GitHub gives the same answer for what does not exist and for
    /// what is private to others (FR-ACC-05).
    NotFound,
    /// An organization requires the token to be authorized for its single sign-on
    /// (FR-PAT-08). `url` is where, for an hour after GitHub gave it.
    SsoRequired { url: Option<String> },
    /// 401: GitHub rejected the token, for example because it was revoked or has
    /// expired (FR-PAT-07, FR-AUTH-09).
    BadCredentials,
    /// A 403 that is not a rate limit, such as an organization that has not approved a
    /// fine-grained token (FR-PAT-08).
    Forbidden { message: Option<String> },
    /// GitHub takes no more requests with this credential until `until` (FR-DATA-05).
    RateLimited { until: DateTimeUtc },
    /// Any other status, such as 409 for the commits of an empty repository
    /// (FR-REPO-11), or a server error.
    Status {
        status: u16,
        message: Option<String>,
    },
    /// GitHub, or the proxy to it, could not be reached or did not answer in time.
    Unreachable(String),
    /// An answer BuhTig cannot use, such as one that is not JSON or that redirects away
    /// from api.github.com.
    Invalid(String),
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Error::NotFound => f.write_str("not found on GitHub, or private"),
            Error::SsoRequired { .. } => f.write_str(
                "an organization requires the token to be authorized for its single sign-on",
            ),
            Error::BadCredentials => f.write_str("GitHub rejected the token"),
            Error::Forbidden { message } => {
                f.write_str("GitHub refused access")?;
                quote(f, message)
            }
            Error::RateLimited { until } => write!(f, "GitHub's rate limit holds until {until}"),
            Error::Status { status, message } => {
                write!(f, "GitHub answered {status}")?;
                quote(f, message)
            }
            Error::Unreachable(error) => write!(f, "cannot reach GitHub: {error}"),
            Error::Invalid(problem) => write!(f, "unusable answer from GitHub: {problem}"),
        }
    }
}

fn quote(f: &mut fmt::Formatter<'_>, message: &Option<String>) -> fmt::Result {
    match message {
        Some(message) => write!(f, ": {message:?}"),
        None => Ok(()),
    }
}

impl std::error::Error for Error {}

/// What a [`Transport`] returns while it sends a request.
pub type Sending<'a> = Pin<Box<dyn Future<Output = Result<Response<Bytes>, Error>> + Send + 'a>>;

/// Sends one request to GitHub and returns the answer as it is: it neither follows
/// redirects nor makes anything of the status. Its errors are [`Error::Unreachable`] or
/// [`Error::Invalid`].
pub trait Transport: Send + Sync {
    fn send(&self, request: Request<Bytes>) -> Sending<'_>;
}

pub struct Client {
    transport: Arc<dyn Transport>,
    /// The OAuth app's, for sign-in.
    client_id: String,
    client_secret: Secret<String>,
    /// `Basic` with the OAuth app's client ID and secret, for visitors' requests.
    app: HeaderValue,
    /// Set once GitHub rejects the app credentials. Visitors' requests then go without
    /// them until BuhTig restarts, which a fix to the config file needs anyway.
    app_rejected: AtomicBool,
    /// Rate limits are held in memory alone (NFR-REL-02).
    limits: Mutex<HashMap<Key, Account>>,
    /// Hashes tokens into [`Key`]s, so that the rate limits keep no token.
    hasher: RandomState,
    /// The dependency reports that GitHub is making, by who asked for them and the path
    /// they are of. Held in memory alone: after a restart, GitHub is asked for another.
    reports: Mutex<HashMap<(Key, String), Report>>,
}

/// A dependency report that GitHub is making.
struct Report {
    /// Where GitHub said to ask for it, on api.github.com.
    url: Url,
    started: DateTimeUtc,
}

/// Whose rate limit: visitors', which they all share, or one token's.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
enum Key {
    Visitor,
    Token(u64),
}

/// What is known about one credential's rate limits.
#[derive(Debug, Default)]
struct Account {
    /// The latest reading of each bucket that GitHub counts separately, such as `core`
    /// and `search`.
    buckets: HashMap<String, RateLimit>,
    /// Until when no request may be made with the credential at all, after a secondary
    /// rate limit, which spans every bucket.
    paused_until: Option<DateTimeUtc>,
}

impl Account {
    /// Whether anything recorded still holds.
    fn holds(&self, now: DateTimeUtc) -> bool {
        self.paused_until.is_some_and(|until| until > now)
            || self.buckets.values().any(|limit| limit.reset > now)
    }
}

/// An answer that the caller gets data, or its absence, from: 200, 202, 204 or 304.
struct Answer {
    status: StatusCode,
    headers: HeaderMap,
    body: Bytes,
    redirected: bool,
}

impl Answer {
    fn etag(&self) -> Option<String> {
        header(&self.headers, ETAG).map(str::to_owned)
    }

    /// The body as JSON. No content, as for the statistics of an empty repository, is
    /// `null`.
    fn json(&self) -> Result<Value, Error> {
        if self.status == StatusCode::NO_CONTENT || self.body.is_empty() {
            return Ok(Value::Null);
        }
        serde_json::from_slice(&self.body)
            .map_err(|_| Error::Invalid("the body is not JSON".to_owned()))
    }

    fn items(&self) -> Result<Vec<Value>, Error> {
        match self.json()? {
            Value::Null => Ok(Vec::new()),
            Value::Array(items) => Ok(items),
            _ => Err(Error::Invalid("the body is not a list".to_owned())),
        }
    }
}

impl Client {
    /// The client BuhTig uses: HTTPS to GitHub, through `github.proxy_url` if it is set.
    pub fn new(config: &GithubConfig) -> Result<Client, String> {
        let transport = https::Https::new(config.proxy_url.as_ref())?;
        Ok(Client::with_transport(
            Arc::new(transport),
            &config.client_id,
            &config.client_secret,
        ))
    }

    pub fn with_transport(
        transport: Arc<dyn Transport>,
        client_id: &str,
        client_secret: &Secret<String>,
    ) -> Client {
        let credentials = BASE64.encode(format!("{client_id}:{}", client_secret.expose()));
        let mut app = HeaderValue::try_from(format!("Basic {credentials}"))
            .expect("base64 is a valid header value");
        app.set_sensitive(true);
        Client {
            transport,
            client_id: client_id.to_owned(),
            client_secret: client_secret.clone(),
            app,
            app_rejected: AtomicBool::new(false),
            limits: Mutex::new(HashMap::new()),
            hasher: RandomState::new(),
            reports: Mutex::new(HashMap::new()),
        }
    }

    /// Where to send a browser to sign in with GitHub (IF-02). GitHub asks the user to let
    /// BuhTig identify them, and then sends them to `redirect_uri` with a code and `state`.
    ///
    /// It asks for no scope, which grants read-only access to public information alone
    /// (FR-AUTH-02, A-03): neither private repositories nor private organization data, and
    /// nothing to write.
    pub fn authorize_url(&self, redirect_uri: &Url, state: &str) -> Url {
        let mut url = Url::parse(AUTHORIZE).expect("AUTHORIZE is a URL");
        url.query_pairs_mut()
            .append_pair("client_id", &self.client_id)
            .append_pair("redirect_uri", redirect_uri.as_str())
            .append_pair("state", state);
        url
    }

    /// The token of the user who signed in and brought back `code`. GitHub takes a code
    /// once, for a few minutes, and only with the `redirect_uri` that sign-in started with.
    ///
    /// It answers a code it does not take with a 200 that names the problem, such as
    /// `bad_verification_code`, which becomes [`Error::Invalid`].
    pub async fn exchange(&self, code: &str, redirect_uri: &Url) -> Result<Secret<String>, Error> {
        let form = url::form_urlencoded::Serializer::new(String::new())
            .append_pair("client_id", &self.client_id)
            .append_pair("client_secret", self.client_secret.expose())
            .append_pair("code", code)
            .append_pair("redirect_uri", redirect_uri.as_str())
            .finish();
        let mut request = Request::new(Bytes::from(form));
        *request.method_mut() = Method::POST;
        *request.uri_mut() = ACCESS_TOKEN.parse().expect("ACCESS_TOKEN is a URI");
        let headers = request.headers_mut();
        headers.insert(ACCEPT, HeaderValue::from_static("application/json"));
        headers.insert(
            CONTENT_TYPE,
            HeaderValue::from_static("application/x-www-form-urlencoded"),
        );
        headers.insert(USER_AGENT, HeaderValue::from_static(AGENT));

        let start = Instant::now();
        let result = self.transport.send(request).await;
        let path = "/login/oauth/access_token";
        match &result {
            Ok(response) => debug!(
                path,
                status = response.status().as_u16(),
                duration = ?start.elapsed(),
                "GitHub answered"
            ),
            Err(error) => debug!(path, duration = ?start.elapsed(), "{error}"),
        }
        let (parts, body) = result?.into_parts();
        if parts.status != StatusCode::OK {
            return Err(Error::Status {
                status: parts.status.as_u16(),
                message: message(&body),
            });
        }
        let answer: Value = serde_json::from_slice(&body)
            .map_err(|_| Error::Invalid("the body is not JSON".to_owned()))?;
        match answer.get("access_token").and_then(Value::as_str) {
            Some(token) if !token.is_empty() => Ok(Secret::new(token.to_owned())),
            _ => Err(Error::Invalid(
                match answer.get("error").and_then(Value::as_str) {
                    Some(error) => format!("GitHub refused the sign-in code: {error:?}"),
                    None => "an answer without a token".to_owned(),
                },
            )),
        }
    }

    /// Reads one resource, conditionally on `etag` if there is one.
    pub async fn get(
        &self,
        credential: &Credential,
        path: &Path,
        etag: Option<&str>,
    ) -> Result<Reply<Value>, Error> {
        let answer = self.fetch(credential, path.0.clone(), etag).await?;
        Ok(match answer.status {
            StatusCode::NOT_MODIFIED => Reply::NotModified,
            StatusCode::ACCEPTED => Reply::Computing,
            _ => Reply::Fresh {
                data: answer.json()?,
                etag: answer.etag(),
                redirected: answer.redirected,
            },
        })
    }

    /// Reads up to `limit` items of a list that GitHub answers in pages of JSON arrays,
    /// following each page's `next` link.
    ///
    /// GitHub's validators cover one page, so only the first page is asked for
    /// conditionally on `etag`. The reply has a validator only when the first page alone
    /// decided it: `limit` was reached on it, or it was the whole list. A list longer
    /// than one page, such as a large organization's repositories, is read in full each
    /// time.
    pub async fn get_list(
        &self,
        credential: &Credential,
        path: &Path,
        limit: usize,
        etag: Option<&str>,
    ) -> Result<Reply<List>, Error> {
        let per_page = limit.clamp(1, PER_PAGE);
        let first = self.fetch(credential, path.paged(per_page), etag).await?;
        match first.status {
            StatusCode::NOT_MODIFIED => return Ok(Reply::NotModified),
            StatusCode::ACCEPTED => return Ok(Reply::Computing),
            _ => {}
        }
        let mut items = first.items()?;
        let mut next = next_link(&first.headers);
        let mut redirected = first.redirected;
        let decided = items.len() >= limit || (next.is_none() && items.len() < per_page);
        let etag = first.etag().filter(|_| decided);

        while items.len() < limit {
            let Some(link) = next.take() else { break };
            let page = self.fetch(credential, on_api(&link)?, None).await?;
            if page.status == StatusCode::ACCEPTED {
                return Ok(Reply::Computing);
            }
            let page_items = page.items()?;
            next = next_link(&page.headers);
            redirected |= page.redirected;
            // A page with nothing on it would let a `next` link lead on forever.
            if page_items.is_empty() {
                break;
            }
            items.extend(page_items);
        }

        let truncated = items.len() > limit || next.is_some();
        items.truncate(limit);
        Ok(Reply::Fresh {
            data: List { items, truncated },
            etag,
            redirected,
        })
    }

    /// How many items a list that GitHub answers in pages of JSON arrays has, read from its
    /// first page of one item: the number of its last page, or else the items on that one.
    ///
    /// It is never conditional, and the reply has no validator: GitHub's covers the one
    /// item on the page, which stays the same while items are added or removed after it.
    pub async fn count(&self, credential: &Credential, path: &Path) -> Result<Reply<u64>, Error> {
        let answer = self.fetch(credential, path.paged(1), None).await?;
        if answer.status == StatusCode::ACCEPTED {
            return Ok(Reply::Computing);
        }
        let items = answer.items()?;
        let count = last_page(&answer.headers)
            .unwrap_or_else(|| u64::try_from(items.len()).unwrap_or(u64::MAX));
        Ok(Reply::Fresh {
            data: count,
            etag: None,
            redirected: answer.redirected,
        })
    }

    /// Reads the report of a repository's dependencies at `path`, such as
    /// `/repos/{owner}/{repo}/dependency-graph/sbom`: its software bill of materials, in
    /// SPDX's JSON (FR-DEP-02).
    ///
    /// GitHub makes the report when asked to, which takes it a second to half a minute. The
    /// first call has it start one, and it and each later call ask whether that one is
    /// ready: [`Reply::Computing`] until it is. GitHub then sends BuhTig on to the report in
    /// its storage, which [`Client::download`] reads without the credential.
    ///
    /// GitHub starts 100 reports a minute for a credential, and counts them apart from its
    /// other requests: past that, [`Error::RateLimited`] until the minute is over.
    ///
    /// It is never conditional, and the reply has no validator.
    pub async fn sbom(&self, credential: &Credential, path: &Path) -> Result<Reply<Value>, Error> {
        let id = (self.key(credential), path.to_string());
        let url = match self.started(&id, ChronoUtc::now()) {
            Some(url) => url,
            None => {
                let url = self.start_report(credential, path).await?;
                let report = Report {
                    url: url.clone(),
                    started: ChronoUtc::now(),
                };
                self.reports().insert(id.clone(), report);
                url
            }
        };
        match self.report(credential, &url).await {
            Ok(None) => Ok(Reply::Computing),
            Ok(Some(file)) => {
                self.reports().remove(&id);
                Ok(Reply::Fresh {
                    data: self.download(&file).await?,
                    etag: None,
                    redirected: false,
                })
            }
            // GitHub took the request to start it, so the repository is there: it is the
            // report that is gone. The next call starts another.
            Err(Error::NotFound) => {
                self.reports().remove(&id);
                Ok(Reply::Computing)
            }
            // The report may still come of a request that failed on its way.
            Err(error @ (Error::RateLimited { .. } | Error::Unreachable(_))) => Err(error),
            Err(error) => {
                self.reports().remove(&id);
                Err(error)
            }
        }
    }

    /// Where to ask for the report `id`, if GitHub was asked for it lately. Forgets those
    /// asked for too long ago.
    fn started(&self, id: &(Key, String), now: DateTimeUtc) -> Option<Url> {
        let mut reports = self.reports();
        reports.retain(|_, report| report.started + REPORT_WAIT > now);
        reports.get(id).map(|report| report.url.clone())
    }

    /// Has GitHub start the report at `path`, and returns where to ask for it.
    async fn start_report(&self, credential: &Credential, path: &Path) -> Result<Url, Error> {
        let answer = self
            .fetch_or(
                credential,
                path.beneath("generate-report"),
                None,
                Some(StatusCode::CREATED),
            )
            .await?
            .json()?;
        let url = answer
            .get("sbom_url")
            .and_then(Value::as_str)
            .ok_or_else(|| Error::Invalid("a report without a URL".to_owned()))?;
        on_api(url)
    }

    /// Where the report at `url` is, once GitHub has made it, or `None` while it makes it.
    async fn report(&self, credential: &Credential, url: &Url) -> Result<Option<Url>, Error> {
        let key = self.key(credential);
        self.check(key, bucket(url))?;
        let (parts, body) = self.send(credential, url, None).await?.into_parts();
        let now = ChronoUtc::now();
        self.record(key, url, &parts.headers, now);
        match parts.status {
            StatusCode::ACCEPTED => Ok(None),
            StatusCode::FOUND => header(&parts.headers, LOCATION)
                .ok_or_else(|| Error::Invalid("a redirect without a location".to_owned()))
                .and_then(in_storage)
                .map(Some),
            status => Err(self.failure(key, status, &parts.headers, &body, now)),
        }
    }

    /// Reads the JSON file at `url`, a link to GitHub's storage, which [`in_storage`] has
    /// checked. The link alone opens the file, so the request carries no credential, and it
    /// follows no redirect. Neither the link, which would open the file for anyone, nor
    /// what the storage says of a failure is logged.
    async fn download(&self, url: &Url) -> Result<Value, Error> {
        let mut request = Request::new(Bytes::new());
        *request.uri_mut() = url
            .as_str()
            .parse()
            .map_err(|_| Error::Invalid("a URL that HTTP cannot carry".to_owned()))?;
        let headers = request.headers_mut();
        headers.insert(ACCEPT, HeaderValue::from_static("application/json"));
        headers.insert(USER_AGENT, HeaderValue::from_static(AGENT));
        let start = Instant::now();
        let response = self.transport.send(request).await?;
        debug!(
            host = url.host_str(),
            status = response.status().as_u16(),
            duration = ?start.elapsed(),
            "GitHub's storage answered"
        );
        if response.status() != StatusCode::OK {
            return Err(Error::Invalid(format!(
                "GitHub's storage answered {}",
                response.status().as_u16()
            )));
        }
        serde_json::from_slice(response.body())
            .map_err(|_| Error::Invalid("the report is not JSON".to_owned()))
    }

    /// The reports being made, even if a thread panicked while it held them: every change
    /// to them leaves them consistent.
    fn reports(&self) -> MutexGuard<'_, HashMap<(Key, String), Report>> {
        self.reports.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Who `token` belongs to, and what else GitHub tells of it as it answers: a classic
    /// token's scopes, and when the token expires (FR-PAT-02, FR-PAT-04). A token that
    /// GitHub does not take, as one revoked or expired, is [`Error::BadCredentials`].
    pub async fn inspect(&self, token: &Secret<String>) -> Result<TokenInfo, Error> {
        let user = Path::new(["user"]).expect("user is neither empty nor dots");
        let answer = self
            .fetch(&Credential::Token(token.clone()), user.0, None)
            .await?;
        let scopes = header(&answer.headers, "x-oauth-scopes").map(|scopes| {
            scopes
                .split(',')
                .map(str::trim)
                .filter(|scope| !scope.is_empty())
                .map(str::to_owned)
                .collect()
        });
        let expires_at =
            header(&answer.headers, "github-authentication-token-expiration").and_then(expiration);
        Ok(TokenInfo {
            user: answer.json()?,
            scopes,
            expires_at,
        })
    }

    /// The `data` of a GraphQL `query`, asked with `variables` and a user's token: GitHub
    /// takes no OAuth app credentials there, so a visitor's request is
    /// [`Error::Invalid`], never sent. It is one POST, which follows no redirect, and is
    /// never conditional, so the reply has no validator.
    ///
    /// GitHub answers 200 with `errors` beside the `data` that it could give, as when an
    /// organization keeps some of a user's contributions from BuhTig. That `data` is the
    /// reply, with `"partial": true` added to it. A rate limit among the `errors` is
    /// [`Error::RateLimited`], and an answer without `data` is [`Error::Invalid`].
    pub async fn graphql(
        &self,
        credential: &Credential,
        query: Query,
        variables: &Value,
    ) -> Result<Reply<Value>, Error> {
        if matches!(credential, Credential::Visitor) {
            return Err(Error::Invalid("GraphQL takes a user's token".to_owned()));
        }
        let url = Url::parse(GRAPHQL).expect("GRAPHQL is a URL");
        let key = self.key(credential);
        self.check(key, bucket(&url))?;
        let body = serde_json::json!({ "query": query.text, "variables": variables });
        let body = Bytes::from(serde_json::to_vec(&body).expect("JSON serializes"));
        let (parts, body) = self
            .send_once(credential, &url, None, false, Some(body))
            .await?
            .into_parts();
        let now = ChronoUtc::now();
        self.record(key, &url, &parts.headers, now);
        if parts.status != StatusCode::OK {
            return Err(self.failure(key, parts.status, &parts.headers, &body, now));
        }
        let answer: Value = serde_json::from_slice(&body)
            .map_err(|_| Error::Invalid("the body is not JSON".to_owned()))?;
        let errors = answer
            .get("errors")
            .and_then(Value::as_array)
            .map(Vec::as_slice)
            .unwrap_or_default();
        let kind = |error: &Value| error.get("type").and_then(Value::as_str).map(str::to_owned);
        if errors
            .iter()
            .any(|error| kind(error).as_deref() == Some("RATE_LIMITED"))
        {
            return Err(Error::RateLimited {
                until: self.limited(key, &parts.headers, now),
            });
        }
        let Some(Value::Object(mut data)) = answer.get("data").cloned() else {
            return Err(Error::Invalid("a GraphQL answer without data".to_owned()));
        };
        if !errors.is_empty() {
            // GitHub's messages may name what the user cannot see; their types do not.
            let kinds: Vec<String> = errors.iter().filter_map(kind).collect();
            warn!(
                query = query.name,
                errors = errors.len(),
                kinds = ?kinds,
                "GitHub left parts out of a GraphQL answer"
            );
            data.insert("partial".to_owned(), Value::Bool(true));
        }
        Ok(Reply::Fresh {
            data: Value::Object(data),
            etag: None,
            redirected: false,
        })
    }

    /// The latest reading of the rate limit that visitors' requests share, which GitHub
    /// counts per OAuth app (FR-DATA-11). `None` until a request has been made, and once
    /// that reading has reset: the full limit is then available.
    pub fn visitor_rate_limit(&self) -> Option<RateLimit> {
        let now = ChronoUtc::now();
        self.limits()
            .get(&Key::Visitor)?
            .buckets
            .get("core")
            .copied()
            .filter(|limit| limit.reset > now)
    }

    /// Sends a GET to `url` and follows its redirects. Every answer that carries no data
    /// is an error.
    async fn fetch(
        &self,
        credential: &Credential,
        url: Url,
        etag: Option<&str>,
    ) -> Result<Answer, Error> {
        self.fetch_or(credential, url, etag, None).await
    }

    /// [`Client::fetch`], which takes an answer with the status `also` as data too.
    async fn fetch_or(
        &self,
        credential: &Credential,
        mut url: Url,
        etag: Option<&str>,
        also: Option<StatusCode>,
    ) -> Result<Answer, Error> {
        let key = self.key(credential);
        self.check(key, bucket(&url))?;
        let mut redirected = false;
        for _ in 0..=MAX_REDIRECTS {
            let (parts, body) = self.send(credential, &url, etag).await?.into_parts();
            let now = ChronoUtc::now();
            self.record(key, &url, &parts.headers, now);
            match parts.status {
                StatusCode::OK
                | StatusCode::ACCEPTED
                | StatusCode::NO_CONTENT
                | StatusCode::NOT_MODIFIED => {
                    return Ok(Answer {
                        status: parts.status,
                        headers: parts.headers,
                        body,
                        redirected,
                    });
                }
                StatusCode::MOVED_PERMANENTLY
                | StatusCode::FOUND
                | StatusCode::SEE_OTHER
                | StatusCode::TEMPORARY_REDIRECT
                | StatusCode::PERMANENT_REDIRECT => {
                    let location = header(&parts.headers, LOCATION).ok_or_else(|| {
                        Error::Invalid("a redirect without a location".to_owned())
                    })?;
                    let target = url
                        .join(location)
                        .map_err(|_| Error::Invalid("a redirect to no URL".to_owned()))?;
                    url = on_api(target.as_str())?;
                    redirected = true;
                }
                status if Some(status) == also => {
                    return Ok(Answer {
                        status,
                        headers: parts.headers,
                        body,
                        redirected,
                    });
                }
                status => return Err(self.failure(key, status, &parts.headers, &body, now)),
            }
        }
        Err(Error::Invalid(format!(
            "more than {MAX_REDIRECTS} redirects"
        )))
    }

    /// Sends one GET. A visitor's carries the app credentials until GitHub rejects them,
    /// and is then sent again without them (FR-DATA-02), so that visitors still get
    /// public data. GitHub ignores a client ID it does not know, treating the request as
    /// anonymous, so a rejection takes credentials it does know.
    async fn send(
        &self,
        credential: &Credential,
        url: &Url,
        etag: Option<&str>,
    ) -> Result<Response<Bytes>, Error> {
        let with_app =
            matches!(credential, Credential::Visitor) && !self.app_rejected.load(Ordering::Relaxed);
        let response = self
            .send_once(credential, url, etag, with_app, None)
            .await?;
        if with_app && response.status() == StatusCode::UNAUTHORIZED {
            if !self.app_rejected.swap(true, Ordering::Relaxed) {
                error!(
                    "GitHub rejected the OAuth app's client ID and secret (github.client_id, \
                     github.client_secret); until BuhTig restarts, visitors' requests go \
                     without them, at GitHub's lower rate limit for anonymous requests"
                );
            }
            return self.send_once(credential, url, etag, false, None).await;
        }
        Ok(response)
    }

    async fn send_once(
        &self,
        credential: &Credential,
        url: &Url,
        etag: Option<&str>,
        with_app: bool,
        query: Option<Bytes>,
    ) -> Result<Response<Bytes>, Error> {
        let request = self.request(credential, url, etag, with_app, query)?;
        let start = Instant::now();
        let result = self.transport.send(request).await;
        match &result {
            Ok(response) => debug!(
                path = url.path(),
                status = response.status().as_u16(),
                remaining = header(response.headers(), "x-ratelimit-remaining"),
                duration = ?start.elapsed(),
                "GitHub answered"
            ),
            Err(error) => debug!(path = url.path(), duration = ?start.elapsed(), "{error}"),
        }
        result
    }

    /// A request to `url` with `credential`: a GET, which is all [`Request::new`] makes,
    /// or with a GraphQL `query`, which only [`Client::graphql`] gives, a POST of it.
    fn request(
        &self,
        credential: &Credential,
        url: &Url,
        etag: Option<&str>,
        with_app: bool,
        query: Option<Bytes>,
    ) -> Result<Request<Bytes>, Error> {
        let posts = query.is_some();
        let mut request = Request::new(query.unwrap_or_default());
        if posts {
            *request.method_mut() = Method::POST;
            request
                .headers_mut()
                .insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));
        }
        *request.uri_mut() = url
            .as_str()
            .parse()
            .map_err(|_| Error::Invalid("a URL that HTTP cannot carry".to_owned()))?;
        let headers = request.headers_mut();
        headers.insert(
            ACCEPT,
            HeaderValue::from_static("application/vnd.github+json"),
        );
        headers.insert(
            HeaderName::from_static("x-github-api-version"),
            HeaderValue::from_static(API_VERSION),
        );
        headers.insert(USER_AGENT, HeaderValue::from_static(AGENT));
        match credential {
            Credential::Visitor if with_app => {
                headers.insert(AUTHORIZATION, self.app.clone());
            }
            Credential::Visitor => {}
            Credential::Token(token) => {
                // A token that cannot be sent is not one GitHub could have issued.
                let mut bearer = HeaderValue::try_from(format!("Bearer {}", token.expose()))
                    .map_err(|_| Error::BadCredentials)?;
                bearer.set_sensitive(true);
                headers.insert(AUTHORIZATION, bearer);
            }
        }
        // An unusable validator only costs the saving it would have brought.
        if let Some(etag) = etag.and_then(|etag| HeaderValue::from_str(etag).ok()) {
            headers.insert(IF_NONE_MATCH, etag);
        }
        Ok(request)
    }

    fn key(&self, credential: &Credential) -> Key {
        match credential {
            Credential::Visitor => Key::Visitor,
            Credential::Token(token) => Key::Token(self.hasher.hash_one(token.expose())),
        }
    }

    /// Refuses a request that GitHub's rate limit would refuse, without sending it: GitHub
    /// may ban clients that go on calling while limited.
    fn check(&self, key: Key, bucket: &str) -> Result<(), Error> {
        let now = ChronoUtc::now();
        let limits = self.limits();
        let Some(account) = limits.get(&key) else {
            return Ok(());
        };
        if let Some(until) = account.paused_until.filter(|until| *until > now) {
            return Err(Error::RateLimited { until });
        }
        match account.buckets.get(bucket) {
            Some(limit) if limit.remaining == 0 && limit.reset > now => {
                Err(Error::RateLimited { until: limit.reset })
            }
            _ => Ok(()),
        }
    }

    /// Records the rate-limit reading that an answer carries, in the bucket it names.
    fn record(&self, key: Key, url: &Url, headers: &HeaderMap, now: DateTimeUtc) {
        let Some(reading) = rate_limit(headers) else {
            return;
        };
        let name = header(headers, "x-ratelimit-resource").unwrap_or(bucket(url));
        let mut limits = self.limits();
        let buckets = &mut account(&mut limits, key, now).buckets;
        match buckets.get_mut(name) {
            // Answers can arrive out of order. Of two readings in the same window, the one
            // with less remaining is the later one.
            Some(known) if known.reset == reading.reset => {
                known.limit = reading.limit;
                known.remaining = known.remaining.min(reading.remaining);
            }
            Some(known) if known.reset > reading.reset => {}
            _ => {
                buckets.insert(name.to_owned(), reading);
            }
        }
    }

    /// The error for an answer that carries no data.
    fn failure(
        &self,
        key: Key,
        status: StatusCode,
        headers: &HeaderMap,
        body: &[u8],
        now: DateTimeUtc,
    ) -> Error {
        let message = message(body);
        let limited = status == StatusCode::TOO_MANY_REQUESTS
            || (status == StatusCode::FORBIDDEN && is_rate_limit(headers, message.as_deref()));
        if limited {
            return Error::RateLimited {
                until: self.limited(key, headers, now),
            };
        }
        if matches!(status, StatusCode::FORBIDDEN | StatusCode::NOT_FOUND)
            && let Some(sso) = header(headers, "x-github-sso")
            && sso.starts_with("required")
        {
            let url = sso
                .split(';')
                .find_map(|part| part.trim().strip_prefix("url="))
                .map(str::to_owned);
            return Error::SsoRequired { url };
        }
        match status {
            StatusCode::UNAUTHORIZED => Error::BadCredentials,
            StatusCode::FORBIDDEN => Error::Forbidden { message },
            StatusCode::NOT_FOUND
            | StatusCode::GONE
            | StatusCode::UNAVAILABLE_FOR_LEGAL_REASONS => Error::NotFound,
            _ => Error::Status {
                status: status.as_u16(),
                message,
            },
        }
    }

    /// Until when a rate-limited credential must wait, as GitHub says: for `retry-after`
    /// seconds, else until the reset of a bucket with nothing remaining, else a minute.
    fn limited(&self, key: Key, headers: &HeaderMap, now: DateTimeUtc) -> DateTimeUtc {
        let retry_after = header(headers, RETRY_AFTER)
            .and_then(|seconds| seconds.trim().parse::<u32>().ok())
            .map(|seconds| now + TimeDelta::seconds(i64::from(seconds)));
        let reset = rate_limit(headers)
            .filter(|limit| limit.remaining == 0)
            .map(|limit| limit.reset);
        let until = match (retry_after, reset) {
            (Some(until), _) => until,
            // `record` has noted that the bucket has nothing left, which holds it back.
            (None, Some(reset)) => reset,
            (None, None) => now + SECONDARY_WAIT,
        };
        if retry_after.is_some() || reset.is_none() {
            // A secondary limit, which spans every bucket.
            let mut limits = self.limits();
            let paused = &mut account(&mut limits, key, now).paused_until;
            *paused = Some(paused.map_or(until, |paused| paused.max(until)));
        }
        if key == Key::Visitor {
            warn!(
                %until,
                "GitHub's rate limit for visitors' requests is reached; until it lifts, \
                 visitors see cached data or an error"
            );
        }
        until
    }

    /// The rate limits, even if a thread panicked while it held them: every change to
    /// them leaves them consistent.
    fn limits(&self) -> MutexGuard<'_, HashMap<Key, Account>> {
        self.limits.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// `key`'s account, which is added if need be. Adding one first drops the accounts that
/// no longer hold anything, so that only current limits stay in memory.
fn account(limits: &mut HashMap<Key, Account>, key: Key, now: DateTimeUtc) -> &mut Account {
    if !limits.contains_key(&key) {
        limits.retain(|_, account| account.holds(now));
    }
    limits.entry(key).or_default()
}

/// The bucket GitHub counts a request in, before an answer says.
fn bucket(url: &Url) -> &'static str {
    match url.path() {
        "/graphql" => "graphql",
        "/search/code" => "code_search",
        path if path.starts_with("/search/") => "search",
        // Asking whether the report is ready counts as `core`.
        path if path.ends_with("/dependency-graph/sbom/generate-report") => "dependency_sbom",
        _ => "core",
    }
}

/// The rate-limit reading in an answer's headers, if it has a whole one.
fn rate_limit(headers: &HeaderMap) -> Option<RateLimit> {
    let text = |name: &'static str| header(headers, name).map(str::trim);
    Some(RateLimit {
        limit: text("x-ratelimit-limit")?.parse().ok()?,
        remaining: text("x-ratelimit-remaining")?.parse().ok()?,
        reset: DateTime::from_timestamp(text("x-ratelimit-reset")?.parse().ok()?, 0)?,
    })
}

/// When a token expires, as GitHub's `GitHub-Authentication-Token-Expiration` header says,
/// such as `2026-11-25 12:00:00 UTC` or `2026-11-25 05:00:00 -0700`.
fn expiration(value: &str) -> Option<DateTimeUtc> {
    const FORMAT: &str = "%Y-%m-%d %H:%M:%S";
    let value = value.trim();
    match value.strip_suffix(" UTC") {
        Some(utc) => NaiveDateTime::parse_from_str(utc, FORMAT)
            .ok()
            .map(|at| at.and_utc()),
        None => DateTime::parse_from_str(value, &format!("{FORMAT} %z"))
            .ok()
            .map(|at| at.to_utc()),
    }
}

/// Whether a 403 is a rate limit: a primary one leaves nothing remaining, and a secondary
/// one says how long to wait or that it is one.
fn is_rate_limit(headers: &HeaderMap, message: Option<&str>) -> bool {
    header(headers, "x-ratelimit-remaining").is_some_and(|remaining| remaining.trim() == "0")
        || headers.contains_key(RETRY_AFTER)
        || message.is_some_and(|message| message.to_ascii_lowercase().contains("rate limit"))
}

/// The `message` of a JSON error body.
fn message(body: &[u8]) -> Option<String> {
    let body: Value = serde_json::from_slice(body).ok()?;
    body.get("message")?.as_str().map(str::to_owned)
}

/// The `rel="next"` URL of a `Link` header.
fn next_link(headers: &HeaderMap) -> Option<String> {
    link_to(headers, "next")
}

/// The page number of the `rel="last"` URL of a `Link` header, which is how many items a
/// list has in pages of one.
fn last_page(headers: &HeaderMap) -> Option<u64> {
    let url = Url::parse(&link_to(headers, "last")?).ok()?;
    let (_, page) = url.query_pairs().find(|(key, _)| key == "page")?;
    page.parse().ok()
}

/// The URL with the relation `rel` in a `Link` header such as
/// `<https://api.github.com/…&page=2>; rel="next", <https://api.github.com/…&page=5>; rel="last"`.
fn link_to(headers: &HeaderMap, rel: &str) -> Option<String> {
    for value in headers.get_all(LINK) {
        let Ok(mut rest) = value.to_str() else {
            continue;
        };
        while let Some(start) = rest.find('<') {
            let Some(end) = rest[start..].find('>').map(|end| start + end) else {
                break;
            };
            let target = &rest[start + 1..end];
            rest = &rest[end + 1..];
            let params = &rest[..rest.find('<').unwrap_or(rest.len())];
            let is_rel = params.split([';', ',']).any(|param| {
                param.trim().strip_prefix("rel=").is_some_and(|rels| {
                    rels.trim_matches('"')
                        .split_whitespace()
                        .any(|one| one.eq_ignore_ascii_case(rel))
                })
            });
            if is_rel {
                return Some(target.to_owned());
            }
        }
    }
    None
}

/// `url`, if it is on api.github.com over HTTPS, the only place a credential may go.
fn on_api(url: &str) -> Result<Url, Error> {
    Url::parse(url)
        .ok()
        .filter(|url| {
            url.scheme() == "https"
                && url.host_str() == Some(API_HOST)
                && url.port_or_known_default() == Some(443)
                && url.username().is_empty()
                && url.password().is_none()
        })
        .ok_or_else(|| Error::Invalid("a link away from api.github.com".to_owned()))
}

/// `url`, if it is in GitHub's storage for dependency reports over HTTPS, the one place away
/// from GitHub's own hosts that BuhTig reads, and never with a credential.
fn in_storage(url: &str) -> Result<Url, Error> {
    Url::parse(url)
        .ok()
        .filter(|url| {
            url.scheme() == "https"
                && url.host_str().is_some_and(|host| {
                    host.strip_suffix(REPORT_STORAGE)
                        .is_some_and(|account| !account.is_empty())
                })
                && url.port_or_known_default() == Some(443)
                && url.username().is_empty()
                && url.password().is_none()
        })
        .ok_or_else(|| Error::Invalid("a report away from GitHub's storage".to_owned()))
}

fn header(headers: &HeaderMap, name: impl axum::http::header::AsHeaderName) -> Option<&str> {
    headers.get(name)?.to_str().ok()
}

/// A stand-in for GitHub, for tests (NFR-MNT-03).
#[cfg(test)]
pub mod stub {
    use super::*;

    /// How the stub answers a request.
    type Responder = dyn Fn(&Request<Bytes>) -> Result<Response<Bytes>, Error> + Send + Sync;

    /// Answers each request from a function of it, and keeps every request it gets. It
    /// fails the test if a request is not a GET, unless it is sign-in's exchange of a code
    /// for a token, or a GraphQL query, which it checks is one.
    pub struct Stub {
        answer: Box<Responder>,
        requests: Mutex<Vec<(String, HeaderMap)>>,
        queries: Mutex<Vec<Value>>,
    }

    impl Stub {
        pub fn new(
            answer: impl Fn(&Request<Bytes>) -> Result<Response<Bytes>, Error> + Send + Sync + 'static,
        ) -> Arc<Stub> {
            Arc::new(Stub {
                answer: Box::new(answer),
                requests: Mutex::new(Vec::new()),
                queries: Mutex::new(Vec::new()),
            })
        }

        /// The body of every GraphQL request so far: its `query` and `variables`.
        pub fn queries(&self) -> Vec<Value> {
            self.queries.lock().unwrap().clone()
        }

        /// The URL and headers of every request so far.
        pub fn requests(&self) -> Vec<(String, HeaderMap)> {
            self.requests.lock().unwrap().clone()
        }

        pub fn urls(&self) -> Vec<String> {
            self.requests().into_iter().map(|(url, _)| url).collect()
        }
    }

    impl Transport for Stub {
        fn send(&self, request: Request<Bytes>) -> Sending<'_> {
            if request.uri() == ACCESS_TOKEN {
                assert_eq!(request.method(), "POST", "a code is exchanged with a POST");
            } else if request.uri() == GRAPHQL {
                assert_eq!(request.method(), "POST", "GraphQL takes a POST");
                let body: Value =
                    serde_json::from_slice(request.body()).expect("a GraphQL body is JSON");
                let query = body["query"].as_str().expect("a GraphQL body has a query");
                assert!(query.starts_with("query"), "BuhTig only queries GitHub");
                assert!(!query.contains("mutation"), "BuhTig never mutates");
                self.queries.lock().unwrap().push(body);
            } else {
                assert_eq!(request.method(), "GET", "BuhTig only reads from GitHub");
                assert!(request.body().is_empty(), "a GET has no body");
            }
            let answer = (self.answer)(&request);
            self.requests
                .lock()
                .unwrap()
                .push((request.uri().to_string(), request.headers().clone()));
            Box::pin(std::future::ready(answer))
        }
    }

    /// An answer with `status`, `headers` and `body`.
    pub fn answer(
        status: u16,
        headers: &[(&str, &str)],
        body: &str,
    ) -> Result<Response<Bytes>, Error> {
        let mut response = Response::new(Bytes::copy_from_slice(body.as_bytes()));
        *response.status_mut() = StatusCode::from_u16(status).unwrap();
        for (name, value) in headers {
            response.headers_mut().append(
                HeaderName::from_bytes(name.as_bytes()).unwrap(),
                HeaderValue::from_str(value).unwrap(),
            );
        }
        Ok(response)
    }

    /// A client for `stub`, with the client ID `client-id` and secret `client-secret`.
    pub fn client(stub: &Arc<Stub>) -> Client {
        Client::with_transport(
            stub.clone(),
            "client-id",
            &Secret::new("client-secret".to_owned()),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::stub::{Stub, answer, client};
    use super::*;
    use crate::test_log::capture_log;

    /// `client-id:client-secret` in base64.
    const APP: &str = "Basic Y2xpZW50LWlkOmNsaWVudC1zZWNyZXQ=";

    fn path(segments: &[&str]) -> Path {
        Path::new(segments.iter().copied()).unwrap()
    }

    fn token(value: &str) -> Credential {
        Credential::Token(Secret::new(value.to_owned()))
    }

    fn authorization(request: &Request<Bytes>) -> Option<&str> {
        header(request.headers(), AUTHORIZATION)
    }

    /// A reset an hour from now, in seconds since 1970 as GitHub gives it, and as a time.
    fn reset_in_an_hour() -> (String, DateTimeUtc) {
        let seconds = (ChronoUtc::now() + TimeDelta::hours(1)).timestamp();
        (
            seconds.to_string(),
            DateTime::from_timestamp(seconds, 0).unwrap(),
        )
    }

    fn is_fresh<T>(reply: &Result<Reply<T>, Error>) -> bool {
        matches!(reply, Ok(Reply::Fresh { .. }))
    }

    #[test]
    fn each_name_stays_one_segment_of_the_path() {
        assert_eq!(
            path(&["repos", "owner", "repo"]).to_string(),
            "/repos/owner/repo"
        );
        assert_eq!(
            path(&["repos", "a/b", r"c?d#e%f\g"]).to_string(),
            "/repos/a%2Fb/c%3Fd%23e%25f%5Cg"
        );
        assert_eq!(
            path(&["orgs", "org", "repos"])
                .query("sort", "pushed")
                .to_string(),
            "/orgs/org/repos?sort=pushed"
        );
        for name in ["", ".", ".."] {
            assert_eq!(Path::new(["repos", "owner", name]), Err(Error::NotFound));
        }
    }

    #[tokio::test]
    async fn requests_are_gets_to_api_github_com_with_the_callers_credential() {
        let stub = Stub::new(|_| answer(200, &[], "{}"));
        let client = client(&stub);
        let repo = path(&["repos", "owner", "repo"]);
        assert!(is_fresh(
            &client.get(&Credential::Visitor, &repo, None).await
        ));
        assert!(is_fresh(
            &client.get(&token("ghp_secret"), &repo, None).await
        ));

        let requests = stub.requests();
        assert_eq!(stub.urls(), ["https://api.github.com/repos/owner/repo"; 2]);
        assert_eq!(header(&requests[0].1, AUTHORIZATION), Some(APP));
        assert_eq!(
            header(&requests[1].1, AUTHORIZATION),
            Some("Bearer ghp_secret")
        );
        for (_, headers) in &requests {
            assert_eq!(header(headers, ACCEPT), Some("application/vnd.github+json"));
            assert_eq!(header(headers, "x-github-api-version"), Some("2022-11-28"));
            assert_eq!(header(headers, USER_AGENT), Some(AGENT));
            assert!(headers[AUTHORIZATION].is_sensitive());
            assert!(!headers.contains_key(IF_NONE_MATCH));
        }
    }

    const VIEWER: Query = Query::new("viewer", "query { viewer { login } }");

    #[tokio::test]
    async fn graphql_queries_are_posts_to_api_github_com_with_a_users_token() {
        let stub = Stub::new(|_| answer(200, &[], r#"{"data":{"viewer":{"login":"mona"}}}"#));
        let client = client(&stub);
        let variables = serde_json::json!({ "from": "2025-12-07T00:00:00Z" });
        assert_eq!(
            client.graphql(&token("gho_mona"), VIEWER, &variables).await,
            Ok(Reply::Fresh {
                data: serde_json::json!({ "viewer": { "login": "mona" } }),
                etag: None,
                redirected: false,
            })
        );
        // GitHub takes no app credentials for GraphQL, so a visitor's query is never sent.
        assert!(matches!(
            client
                .graphql(&Credential::Visitor, VIEWER, &variables)
                .await,
            Err(Error::Invalid(_))
        ));

        let requests = stub.requests();
        assert_eq!(stub.urls(), ["https://api.github.com/graphql"]);
        let headers = &requests[0].1;
        assert_eq!(header(headers, AUTHORIZATION), Some("Bearer gho_mona"));
        assert!(headers[AUTHORIZATION].is_sensitive());
        assert_eq!(header(headers, CONTENT_TYPE), Some("application/json"));
        assert_eq!(header(headers, USER_AGENT), Some(AGENT));
        assert_eq!(
            stub.queries(),
            [serde_json::json!({ "query": "query { viewer { login } }", "variables": variables })]
        );
    }

    #[test]
    #[should_panic(expected = "never mutates")]
    fn the_stub_refuses_anything_but_queries() {
        let stub = Stub::new(|_| answer(200, &[], "{}"));
        let mut request = Request::new(Bytes::from_static(
            br#"{"query":"query { a } mutation { b }"}"#,
        ));
        *request.method_mut() = Method::POST;
        *request.uri_mut() = GRAPHQL.parse().unwrap();
        drop(stub.send(request));
    }

    #[test]
    fn graphql_rate_limits_are_counted_apart() {
        let url = |path: &str| Url::parse(&format!("{API}{path}")).unwrap();
        assert_eq!(bucket(&url("/graphql")), "graphql");
        assert_eq!(bucket(&url("/user")), "core");
    }

    #[tokio::test]
    async fn graphql_answers_with_errors_keep_what_they_have() {
        let (reset, until) = reset_in_an_hour();
        let stub = Stub::new(move |request| match authorization(request) {
            Some("Bearer partial") => answer(
                200,
                &[],
                r#"{"data":{"viewer":{"login":"mona","organization":null}},
                    "errors":[{"type":"FORBIDDEN","message":"secret-org has an IP allow list"}]}"#,
            ),
            Some("Bearer none") => answer(200, &[], r#"{"data":null,"errors":[{"type":"X"}]}"#),
            Some("Bearer limited") => answer(
                200,
                &[
                    ("x-ratelimit-limit", "5000"),
                    ("x-ratelimit-remaining", "0"),
                    ("x-ratelimit-reset", &reset),
                    ("x-ratelimit-resource", "graphql"),
                ],
                r#"{"errors":[{"type":"RATE_LIMITED","message":"API rate limit exceeded"}]}"#,
            ),
            _ => answer(401, &[], r#"{"message":"Bad credentials"}"#),
        });
        let client = client(&stub);
        let none = Value::Null;
        let (log, guard) = capture_log();
        let reply = client.graphql(&token("partial"), VIEWER, &none).await;
        drop(guard);
        let log = String::from_utf8(log.lock().unwrap().clone()).unwrap();
        assert_eq!(
            reply,
            Ok(Reply::Fresh {
                data: serde_json::json!({
                    "viewer": { "login": "mona", "organization": null },
                    "partial": true,
                }),
                etag: None,
                redirected: false,
            })
        );
        assert!(log.contains("FORBIDDEN"), "{log}");
        assert!(!log.contains("secret-org"), "{log}");
        assert!(matches!(
            client.graphql(&token("none"), VIEWER, &none).await,
            Err(Error::Invalid(_))
        ));
        assert_eq!(
            client.graphql(&token("limited"), VIEWER, &none).await,
            Err(Error::RateLimited { until })
        );
        // The bucket now holds the token back, without a request.
        assert_eq!(
            client.graphql(&token("limited"), VIEWER, &none).await,
            Err(Error::RateLimited { until })
        );
        assert_eq!(
            client.graphql(&token("revoked"), VIEWER, &none).await,
            Err(Error::BadCredentials)
        );
        assert_eq!(stub.requests().len(), 4);
    }

    fn callback() -> Url {
        Url::parse("https://buhtig.example.com/-/auth/callback").unwrap()
    }

    #[test]
    fn sign_in_asks_github_for_no_scope() {
        let client = client(&Stub::new(|_| unreachable!()));
        let url = client.authorize_url(&callback(), "the-state");
        assert_eq!(
            url.as_str(),
            "https://github.com/login/oauth/authorize?client_id=client-id\
             &redirect_uri=https%3A%2F%2Fbuhtig.example.com%2F-%2Fauth%2Fcallback\
             &state=the-state"
        );
    }

    #[tokio::test]
    async fn codes_are_exchanged_for_tokens_with_a_post_to_github_com() {
        let forms = Arc::new(Mutex::new(Vec::new()));
        let stub = Stub::new({
            let forms = forms.clone();
            move |request| {
                let form = String::from_utf8(request.body().to_vec()).unwrap();
                forms.lock().unwrap().push(form);
                answer(
                    200,
                    &[],
                    r#"{"access_token":"gho_token","token_type":"bearer","scope":""}"#,
                )
            }
        });
        let client = client(&stub);
        let token = client.exchange("the-code", &callback()).await.unwrap();
        assert_eq!(token.expose(), "gho_token");

        assert_eq!(stub.urls(), [ACCESS_TOKEN]);
        let headers = &stub.requests()[0].1;
        assert_eq!(header(headers, ACCEPT), Some("application/json"));
        assert_eq!(
            header(headers, CONTENT_TYPE),
            Some("application/x-www-form-urlencoded")
        );
        assert_eq!(header(headers, USER_AGENT), Some(AGENT));
        assert!(!headers.contains_key(AUTHORIZATION));
        assert_eq!(
            *forms.lock().unwrap(),
            [
                "client_id=client-id&client_secret=client-secret&code=the-code\
              &redirect_uri=https%3A%2F%2Fbuhtig.example.com%2F-%2Fauth%2Fcallback"
            ]
        );
    }

    #[tokio::test]
    async fn codes_github_does_not_take_give_no_token() {
        let stub = Stub::new(|request| {
            let form = String::from_utf8(request.body().to_vec()).unwrap();
            match form.split('&').nth(2).unwrap() {
                "code=used" => answer(
                    200,
                    &[],
                    r#"{"error":"bad_verification_code","error_description":"The code passed is incorrect or expired."}"#,
                ),
                "code=empty" => answer(200, &[], r#"{"access_token":""}"#),
                "code=garbled" => answer(200, &[], "access_token=gho_token"),
                "code=broken" => answer(503, &[], r#"{"message":"Unavailable"}"#),
                _ => Err(Error::Unreachable("connection refused".to_owned())),
            }
        });
        let client = client(&stub);
        for (code, expected) in [
            (
                "used",
                Error::Invalid(
                    r#"GitHub refused the sign-in code: "bad_verification_code""#.to_owned(),
                ),
            ),
            (
                "empty",
                Error::Invalid("an answer without a token".to_owned()),
            ),
            ("garbled", Error::Invalid("the body is not JSON".to_owned())),
            (
                "broken",
                Error::Status {
                    status: 503,
                    message: Some("Unavailable".to_owned()),
                },
            ),
            ("down", Error::Unreachable("connection refused".to_owned())),
        ] {
            assert_eq!(
                client.exchange(code, &callback()).await.map(|_| ()),
                Err(expected),
                "{code}"
            );
        }
    }

    #[tokio::test]
    async fn rejected_app_credentials_are_dropped_for_good() {
        let stub = Stub::new(|request| match authorization(request) {
            Some(_) => answer(401, &[], r#"{"message":"Bad credentials"}"#),
            None => answer(200, &[], "{}"),
        });
        let client = client(&stub);
        let repo = path(&["repos", "owner", "repo"]);
        let (log, _guard) = capture_log();

        for _ in 0..2 {
            assert!(is_fresh(
                &client.get(&Credential::Visitor, &repo, None).await
            ));
        }
        let sent: Vec<bool> = stub
            .requests()
            .iter()
            .map(|(_, headers)| headers.contains_key(AUTHORIZATION))
            .collect();
        assert_eq!(sent, [true, false, false]);
        let log = String::from_utf8(log.lock().unwrap().clone()).unwrap();
        assert_eq!(
            log.matches("GitHub rejected the OAuth app's client ID and secret")
                .count(),
            1,
            "{log}"
        );

        // A token that GitHub rejects is the caller's to deal with, and is not sent again.
        assert_eq!(
            client.get(&token("revoked"), &repo, None).await,
            Err(Error::BadCredentials)
        );
        assert_eq!(stub.requests().len(), 4);
    }

    /// Three pages of a list: [1, 2], [3, 4] and [5], each linking to the next.
    fn pages() -> Arc<Stub> {
        Stub::new(|request| {
            let url = Url::parse(&request.uri().to_string()).unwrap();
            let page = url
                .query_pairs()
                .find(|(key, _)| key == "page")
                .map_or(1, |(_, page)| page.parse().unwrap());
            let next = format!(
                r#"<https://api.github.com/organizations/1/repos?per_page=9&page={}>; rel="next", <https://api.github.com/organizations/1/repos?per_page=9&page=3>; rel="last""#,
                page + 1
            );
            match page {
                1 => answer(200, &[("link", &next), ("etag", r#"W/"page-1""#)], "[1,2]"),
                2 => answer(200, &[("link", &next)], "[3,4]"),
                _ => answer(200, &[], "[5]"),
            }
        })
    }

    fn list(reply: Result<Reply<List>, Error>) -> (Vec<Value>, bool, Option<String>) {
        match reply {
            Ok(Reply::Fresh {
                data: List { items, truncated },
                etag,
                ..
            }) => (items, truncated, etag),
            other => panic!("{other:?}"),
        }
    }

    #[tokio::test]
    async fn lists_follow_next_links_up_to_the_limit() {
        let repos = path(&["orgs", "org", "repos"])
            .query("sort", "pushed")
            .query("per_page", "50");
        let numbers =
            |numbers: &[u64]| -> Vec<Value> { numbers.iter().map(|n| (*n).into()).collect() };

        let stub = pages();
        let reply = client(&stub)
            .get_list(&Credential::Visitor, &repos, 3, None)
            .await;
        assert_eq!(list(reply), (numbers(&[1, 2, 3]), true, None));
        assert_eq!(
            stub.urls(),
            [
                "https://api.github.com/orgs/org/repos?sort=pushed&per_page=3",
                "https://api.github.com/organizations/1/repos?per_page=9&page=2",
            ]
        );

        let stub = pages();
        let reply = client(&stub)
            .get_list(&Credential::Visitor, &repos, 5, None)
            .await;
        assert_eq!(list(reply), (numbers(&[1, 2, 3, 4, 5]), false, None));
        assert_eq!(stub.requests().len(), 3);

        let stub = pages();
        let reply = client(&stub)
            .get_list(&Credential::Visitor, &repos, 1000, None)
            .await;
        assert_eq!(list(reply), (numbers(&[1, 2, 3, 4, 5]), false, None));
        assert_eq!(
            stub.urls()[0],
            "https://api.github.com/orgs/org/repos?sort=pushed&per_page=100"
        );
    }

    #[tokio::test]
    async fn a_list_is_conditional_only_when_its_first_page_decides_it() {
        // The limit is reached on the first page.
        let stub = pages();
        let reply = client(&stub)
            .get_list(&Credential::Visitor, &path(&["x"]), 2, None)
            .await;
        assert_eq!(
            list(reply),
            (
                vec![1.into(), 2.into()],
                true,
                Some(r#"W/"page-1""#.to_owned())
            )
        );

        // The first page is the whole list.
        let stub = Stub::new(|request| match header(request.headers(), IF_NONE_MATCH) {
            Some(r#"W/"v1""#) => answer(304, &[], ""),
            _ => answer(200, &[("etag", r#"W/"v2""#)], "[1]"),
        });
        let github = client(&stub);
        let (_, _, etag) = list(
            github
                .get_list(&Credential::Visitor, &path(&["x"]), 10, None)
                .await,
        );
        assert_eq!(etag.as_deref(), Some(r#"W/"v2""#));
        assert_eq!(
            github
                .get_list(&Credential::Visitor, &path(&["x"]), 10, Some(r#"W/"v1""#))
                .await,
            Ok(Reply::NotModified)
        );
        assert_eq!(
            header(&stub.requests()[1].1, IF_NONE_MATCH),
            Some(r#"W/"v1""#)
        );

        // A full page with no next link: more may follow it before the next request.
        let full = format!("[{}]", vec!["0"; PER_PAGE].join(","));
        let stub = Stub::new(move |_| answer(200, &[("etag", r#"W/"v2""#)], &full));
        let reply = client(&stub)
            .get_list(&Credential::Visitor, &path(&["x"]), 1000, None)
            .await;
        let (items, truncated, etag) = list(reply);
        assert_eq!((items.len(), truncated, etag), (PER_PAGE, false, None));
    }

    #[tokio::test]
    async fn lists_end_at_an_empty_page_and_never_leave_api_github_com() {
        let stub = Stub::new(|_| answer(204, &[], ""));
        let reply = client(&stub)
            .get_list(&Credential::Visitor, &path(&["x"]), 10, None)
            .await;
        assert_eq!(list(reply), (Vec::new(), false, None));

        let stub = Stub::new(|request| match request.uri().path() {
            "/x" => answer(
                200,
                &[("link", r#"<https://api.github.com/y>; rel="next""#)],
                "[1]",
            ),
            _ => answer(
                200,
                &[("link", r#"<https://api.github.com/y>; rel="next""#)],
                "[]",
            ),
        });
        let reply = client(&stub)
            .get_list(&Credential::Visitor, &path(&["x"]), 10, None)
            .await;
        assert_eq!(list(reply), (vec![1.into()], true, None));
        assert_eq!(stub.requests().len(), 2);

        for link in [
            r#"<https://evil.example/x?page=2>; rel="next""#,
            r#"<http://api.github.com/x?page=2>; rel="next""#,
            r#"<https://user:pw@api.github.com/x?page=2>; rel="next""#,
            r#"<https://api.github.com:8443/x?page=2>; rel="next""#,
        ] {
            let stub = Stub::new(move |_| answer(200, &[("link", link)], "[1]"));
            let reply = client(&stub)
                .get_list(&token("t"), &path(&["x"]), 10, None)
                .await;
            assert!(matches!(reply, Err(Error::Invalid(_))), "{link}: {reply:?}");
            assert_eq!(stub.requests().len(), 1, "{link}");
        }
    }

    /// Headers with a `Link` header for each of `links`.
    fn headers(links: &[&str]) -> HeaderMap {
        let mut headers = HeaderMap::new();
        for link in links {
            headers.append(LINK, HeaderValue::from_str(link).unwrap());
        }
        headers
    }

    #[test]
    fn next_links_are_found_among_the_others() {
        assert_eq!(
            next_link(&headers(&[
                r#"<https://api.github.com/x?page=1>; rel="prev", <https://api.github.com/x?q=a,b&page=3>; rel="next""#
            ])),
            Some("https://api.github.com/x?q=a,b&page=3".to_owned())
        );
        assert_eq!(
            next_link(&headers(&[
                r#"<https://api.github.com/x?page=9>; rel="last""#,
                "<https://api.github.com/x?page=2>; rel=next",
            ])),
            Some("https://api.github.com/x?page=2".to_owned())
        );
        for links in [
            &[][..],
            &[r#"<https://api.github.com/x?page=9>; rel="last""#][..],
            &[r#"<https://api.github.com/x?page=2; rel="next""#][..],
            &["garbage"][..],
        ] {
            assert_eq!(next_link(&headers(links)), None, "{links:?}");
        }
    }

    #[test]
    fn last_pages_are_read_from_their_links() {
        assert_eq!(
            last_page(&headers(&[
                r#"<https://api.github.com/x?per_page=1&page=2>; rel="next", <https://api.github.com/x?per_page=1&page=57>; rel="last""#
            ])),
            Some(57)
        );
        for links in [
            &[][..],
            &[r#"<https://api.github.com/x?page=2>; rel="next""#][..],
            &[r#"<https://api.github.com/x?page=many>; rel="last""#][..],
            &[r#"<https://api.github.com/x?page=-1>; rel="last""#][..],
            &[r#"<https://api.github.com/x>; rel="last""#][..],
            &[r#"<x?page=5>; rel="last""#][..],
            &["garbage"][..],
        ] {
            assert_eq!(last_page(&headers(links)), None, "{links:?}");
        }
    }

    #[tokio::test]
    async fn lists_are_counted_from_a_page_of_one() {
        let stub = Stub::new(|request| match request.uri().path() {
            "/many" => answer(
                200,
                &[
                    (
                        "link",
                        r#"<https://api.github.com/many?per_page=1&page=2>; rel="next", <https://api.github.com/many?per_page=1&page=57>; rel="last""#,
                    ),
                    ("etag", r#"W/"one""#),
                ],
                "[{}]",
            ),
            "/one" => answer(200, &[], "[{}]"),
            "/none" => answer(200, &[], "[]"),
            "/computing" => answer(202, &[], ""),
            _ => answer(200, &[], "{}"),
        });
        let github = client(&stub);
        for (name, count) in [("many", 57), ("one", 1), ("none", 0)] {
            let list = path(&[name]).query("per_page", "50");
            assert_eq!(
                github.count(&Credential::Visitor, &list).await,
                Ok(Reply::Fresh {
                    data: count,
                    etag: None,
                    redirected: false
                }),
                "{name}"
            );
        }
        assert_eq!(
            github
                .count(&Credential::Visitor, &path(&["computing"]))
                .await,
            Ok(Reply::Computing)
        );
        assert!(matches!(
            github.count(&Credential::Visitor, &path(&["odd"])).await,
            Err(Error::Invalid(_))
        ));
        assert_eq!(
            stub.urls()[..3],
            [
                "https://api.github.com/many?per_page=1",
                "https://api.github.com/one?per_page=1",
                "https://api.github.com/none?per_page=1",
            ]
        );
        assert!(
            stub.requests()
                .iter()
                .all(|(_, headers)| !headers.contains_key(IF_NONE_MATCH))
        );
    }

    #[tokio::test]
    async fn a_primary_rate_limit_holds_back_that_bucket_until_it_resets() {
        let (reset, until) = reset_in_an_hour();
        let stub = Stub::new(move |request| {
            if authorization(request).is_some_and(|value| value.starts_with("Bearer")) {
                return answer(200, &[], "{}");
            }
            match request.uri().path() {
                path if path.starts_with("/search/") => answer(
                    200,
                    &[
                        ("x-ratelimit-limit", "30"),
                        ("x-ratelimit-remaining", "29"),
                        ("x-ratelimit-reset", &reset),
                        ("x-ratelimit-resource", "search"),
                    ],
                    "{}",
                ),
                _ => answer(
                    403,
                    &[
                        ("x-ratelimit-limit", "5000"),
                        ("x-ratelimit-remaining", "0"),
                        ("x-ratelimit-reset", &reset),
                        ("x-ratelimit-resource", "core"),
                    ],
                    r#"{"message":"API rate limit exceeded for 203.0.113.1."}"#,
                ),
            }
        });
        let client = client(&stub);
        let limited = Err(Error::RateLimited { until });

        assert_eq!(
            client.get(&Credential::Visitor, &path(&["a"]), None).await,
            limited
        );
        assert_eq!(
            client.get(&Credential::Visitor, &path(&["b"]), None).await,
            limited
        );
        assert_eq!(stub.requests().len(), 1);
        assert_eq!(
            client.visitor_rate_limit(),
            Some(RateLimit {
                limit: 5000,
                remaining: 0,
                reset: until
            })
        );

        // Another bucket of the same credential, and another credential, are not held back.
        let search = path(&["search", "issues"]).query("q", "repo:owner/repo");
        assert!(is_fresh(
            &client.get(&Credential::Visitor, &search, None).await
        ));
        assert!(is_fresh(
            &client.get(&token("t"), &path(&["a"]), None).await
        ));
        assert_eq!(stub.requests().len(), 3);
    }

    #[tokio::test]
    async fn a_secondary_rate_limit_holds_back_every_bucket_of_that_credential() {
        let stub = Stub::new(|request| match authorization(request) {
            Some("Bearer busy") => answer(
                403,
                &[],
                r#"{"message":"You have exceeded a secondary rate limit. Please wait a few minutes before you try again."}"#,
            ),
            _ => answer(200, &[], "{}"),
        });
        let client = client(&stub);
        let before = ChronoUtc::now();
        let Err(Error::RateLimited { until }) =
            client.get(&token("busy"), &path(&["a"]), None).await
        else {
            panic!("not rate limited");
        };
        assert!(
            until >= before + SECONDARY_WAIT && until <= ChronoUtc::now() + SECONDARY_WAIT,
            "{until}"
        );

        let search = path(&["search", "issues"]);
        assert_eq!(
            client.get(&token("busy"), &search, None).await,
            Err(Error::RateLimited { until })
        );
        assert_eq!(stub.requests().len(), 1);
        assert!(is_fresh(&client.get(&token("idle"), &search, None).await));
    }

    #[tokio::test]
    async fn retry_after_says_how_long_to_wait() {
        let stub = Stub::new(|_| answer(429, &[("retry-after", "30")], ""));
        let client = client(&stub);
        let before = ChronoUtc::now();
        let Err(Error::RateLimited { until }) =
            client.get(&Credential::Visitor, &path(&["a"]), None).await
        else {
            panic!("not rate limited");
        };
        let wait = TimeDelta::seconds(30);
        assert!(
            until >= before + wait && until <= ChronoUtc::now() + wait,
            "{until}"
        );
    }

    #[tokio::test]
    async fn the_last_request_of_a_window_holds_back_the_next_one() {
        let (reset, until) = reset_in_an_hour();
        let stub = Stub::new(move |_| {
            answer(
                200,
                &[
                    ("x-ratelimit-limit", "60"),
                    ("x-ratelimit-remaining", "0"),
                    ("x-ratelimit-reset", &reset),
                ],
                "{}",
            )
        });
        let client = client(&stub);
        assert!(is_fresh(
            &client.get(&Credential::Visitor, &path(&["a"]), None).await
        ));
        assert_eq!(
            client.get(&Credential::Visitor, &path(&["a"]), None).await,
            Err(Error::RateLimited { until })
        );
        assert_eq!(stub.requests().len(), 1);
    }

    #[tokio::test]
    async fn a_limit_that_has_reset_holds_nothing_back() {
        let past = (ChronoUtc::now() - TimeDelta::seconds(1))
            .timestamp()
            .to_string();
        let stub = Stub::new(move |_| {
            answer(
                403,
                &[
                    ("x-ratelimit-limit", "60"),
                    ("x-ratelimit-remaining", "0"),
                    ("x-ratelimit-reset", &past),
                ],
                "{}",
            )
        });
        let client = client(&stub);
        for _ in 0..2 {
            let reply = client.get(&Credential::Visitor, &path(&["a"]), None).await;
            assert!(matches!(reply, Err(Error::RateLimited { .. })), "{reply:?}");
        }
        assert_eq!(stub.requests().len(), 2);
        assert_eq!(client.visitor_rate_limit(), None);
    }

    #[tokio::test]
    async fn readings_that_arrive_out_of_order_keep_the_lowest_remaining() {
        let (reset, until) = reset_in_an_hour();
        let later = (until + TimeDelta::hours(1)).timestamp().to_string();
        let stub = Stub::new(move |request| {
            let (remaining, reset) = match request.uri().path() {
                "/a" => ("10", reset.as_str()),
                "/b" => ("12", reset.as_str()),
                _ => ("59", later.as_str()),
            };
            answer(
                200,
                &[
                    ("x-ratelimit-limit", "60"),
                    ("x-ratelimit-remaining", remaining),
                    ("x-ratelimit-reset", reset),
                ],
                "{}",
            )
        });
        let client = client(&stub);
        for segment in ["a", "b"] {
            client
                .get(&Credential::Visitor, &path(&[segment]), None)
                .await
                .unwrap();
        }
        assert_eq!(client.visitor_rate_limit().unwrap().remaining, 10);

        client
            .get(&Credential::Visitor, &path(&["c"]), None)
            .await
            .unwrap();
        let limit = client.visitor_rate_limit().unwrap();
        assert_eq!(
            (limit.remaining, limit.reset),
            (59, until + TimeDelta::hours(1))
        );
    }

    #[tokio::test]
    async fn statistics_being_computed_unchanged_data_and_no_content() {
        let stub = Stub::new(|request| match request.uri().path() {
            "/computing" => answer(202, &[], "{}"),
            "/empty" => answer(204, &[], ""),
            _ => match header(request.headers(), IF_NONE_MATCH) {
                Some(r#"W/"v1""#) => answer(304, &[("etag", r#"W/"v1""#)], ""),
                _ => answer(200, &[("etag", r#"W/"v2""#)], r#"{"stars":1}"#),
            },
        });
        let client = client(&stub);
        let visitor = &Credential::Visitor;

        assert_eq!(
            client.get(visitor, &path(&["computing"]), None).await,
            Ok(Reply::Computing)
        );
        assert_eq!(
            client.get(visitor, &path(&["empty"]), None).await,
            Ok(Reply::Fresh {
                data: Value::Null,
                etag: None,
                redirected: false
            })
        );
        assert_eq!(
            client
                .get(visitor, &path(&["repo"]), Some(r#"W/"v1""#))
                .await,
            Ok(Reply::NotModified)
        );
        assert_eq!(
            header(&stub.requests()[2].1, IF_NONE_MATCH),
            Some(r#"W/"v1""#)
        );
        assert_eq!(
            client
                .get(visitor, &path(&["repo"]), Some(r#"W/"v0""#))
                .await,
            Ok(Reply::Fresh {
                data: serde_json::json!({"stars": 1}),
                etag: Some(r#"W/"v2""#.to_owned()),
                redirected: false
            })
        );
    }

    #[tokio::test]
    async fn renamed_repositories_are_followed_within_api_github_com() {
        let stub = Stub::new(|request| match request.uri().path() {
            "/repos/owner/old" => answer(
                301,
                &[("location", "https://api.github.com/repositories/42")],
                r#"{"message":"Moved Permanently"}"#,
            ),
            "/repos/owner/moved" => answer(307, &[("location", "/repositories/42")], ""),
            _ => answer(200, &[], r#"{"full_name":"owner/new"}"#),
        });
        let client = client(&stub);
        for name in ["old", "moved"] {
            let reply = client
                .get(&token("t"), &path(&["repos", "owner", name]), Some("e"))
                .await;
            assert_eq!(
                reply,
                Ok(Reply::Fresh {
                    data: serde_json::json!({"full_name": "owner/new"}),
                    etag: None,
                    redirected: true
                })
            );
        }
        let requests = stub.requests();
        assert_eq!(requests[1].0, "https://api.github.com/repositories/42");
        for (_, headers) in &requests {
            assert_eq!(header(headers, AUTHORIZATION), Some("Bearer t"));
            assert_eq!(header(headers, IF_NONE_MATCH), Some("e"));
        }
    }

    #[tokio::test]
    async fn redirects_never_leave_api_github_com_or_go_on_forever() {
        let stub = Stub::new(|request| match request.uri().path() {
            "/away" => answer(301, &[("location", "https://evil.example/steal")], ""),
            "/plain" => answer(301, &[("location", "http://api.github.com/x")], ""),
            "/nowhere" => answer(301, &[], ""),
            _ => answer(302, &[("location", "/loop")], ""),
        });
        let client = client(&stub);
        for name in ["away", "plain", "nowhere"] {
            let reply = client.get(&token("t"), &path(&[name]), None).await;
            assert!(matches!(reply, Err(Error::Invalid(_))), "{name}: {reply:?}");
        }
        assert_eq!(stub.requests().len(), 3, "sent only to api.github.com");

        let reply = client.get(&token("t"), &path(&["loop"]), None).await;
        assert_eq!(
            reply,
            Err(Error::Invalid("more than 5 redirects".to_owned()))
        );
        assert_eq!(stub.requests().len(), 3 + 1 + MAX_REDIRECTS);
    }

    const REPORT: &str =
        "https://api.github.com/repos/owner/repo/dependency-graph/sbom/fetch-report/1";
    const FILE: &str = "https://account.blob.core.windows.net/reports/1.json?sig=s%2Bg";

    fn sbom() -> Path {
        path(&["repos", "owner", "repo", "dependency-graph", "sbom"])
    }

    /// What GitHub answers to have a report started.
    fn started() -> Result<Response<Bytes>, Error> {
        answer(201, &[], &format!(r#"{{"sbom_url":"{REPORT}"}}"#))
    }

    #[tokio::test]
    async fn a_dependency_report_is_started_once_asked_for_and_read_without_the_credential() {
        let polls = std::sync::atomic::AtomicUsize::new(0);
        let stub = Stub::new(move |request| match request.uri().to_string().as_str() {
            url if url.ends_with("/generate-report") => started(),
            REPORT if polls.fetch_add(1, Ordering::Relaxed) < 2 => answer(202, &[], ""),
            REPORT => answer(302, &[("location", FILE)], ""),
            FILE => answer(200, &[], r#"{"packages":[]}"#),
            url => panic!("unexpected {url}"),
        });
        let client = client(&stub);
        let (log, guard) = capture_log();
        for _ in 0..2 {
            assert_eq!(
                client.sbom(&token("ghp_secret"), &sbom()).await,
                Ok(Reply::Computing)
            );
        }
        assert_eq!(
            client.sbom(&token("ghp_secret"), &sbom()).await,
            Ok(Reply::Fresh {
                data: serde_json::json!({ "packages": [] }),
                etag: None,
                redirected: false,
            })
        );
        drop(guard);
        let start = "https://api.github.com/repos/owner/repo/dependency-graph/sbom/generate-report";
        assert_eq!(stub.urls(), [start, REPORT, REPORT, REPORT, FILE]);
        let requests = stub.requests();
        let (file, api) = requests.split_last().unwrap();
        for (url, headers) in api {
            assert_eq!(
                header(headers, AUTHORIZATION),
                Some("Bearer ghp_secret"),
                "{url}"
            );
        }
        assert!(
            !file.1.contains_key(AUTHORIZATION),
            "no credential leaves GitHub"
        );
        // The link alone opens the report, so it is as secret as the report is.
        let log = String::from_utf8(log.lock().unwrap().clone()).unwrap();
        assert!(log.contains("GitHub's storage answered"), "{log}");
        assert!(
            !log.contains("sig=") && !log.contains("ghp_secret"),
            "{log}"
        );

        // Once read, the next is another.
        assert!(is_fresh(&client.sbom(&token("ghp_secret"), &sbom()).await));
        assert_eq!(stub.urls()[5], start);
    }

    #[tokio::test]
    async fn the_limit_on_starting_reports_holds_back_no_other_request() {
        let (reset, until) = reset_in_an_hour();
        let stub = Stub::new(move |request| match request.uri().path() {
            path if path.ends_with("/owner/repo/dependency-graph/sbom/generate-report") => answer(
                201,
                &[
                    ("x-ratelimit-limit", "100"),
                    ("x-ratelimit-remaining", "0"),
                    ("x-ratelimit-reset", &reset),
                    ("x-ratelimit-resource", "dependency_sbom"),
                ],
                &format!(r#"{{"sbom_url":"{REPORT}"}}"#),
            ),
            path if path.ends_with("/fetch-report/1") => answer(202, &[], ""),
            _ => answer(200, &[], "{}"),
        });
        let client = client(&stub);
        // The last that GitHub starts for now, which it is still asked about.
        for _ in 0..2 {
            let reply = client.sbom(&token("t"), &sbom()).await;
            assert_eq!(reply, Ok(Reply::Computing));
        }
        assert_eq!(stub.requests().len(), 3);

        // The next is not asked for, so that GitHub need not refuse it.
        let another = path(&["repos", "owner", "another", "dependency-graph", "sbom"]);
        assert_eq!(
            client.sbom(&token("t"), &another).await,
            Err(Error::RateLimited { until })
        );
        assert_eq!(stub.requests().len(), 3);
        let other = client.get(&token("t"), &path(&["a"]), None).await;
        assert!(is_fresh(&other));
    }

    #[tokio::test]
    async fn each_credential_has_its_own_reports() {
        let stub = Stub::new(|request| match request.uri().path() {
            path if path.ends_with("/generate-report") => started(),
            _ => answer(202, &[], ""),
        });
        let client = client(&stub);
        for name in ["a", "b", "a"] {
            assert_eq!(
                client.sbom(&token(name), &sbom()).await,
                Ok(Reply::Computing)
            );
        }
        let urls = stub.urls();
        let starts = urls.iter().filter(|url| url.ends_with("/generate-report"));
        assert_eq!(starts.count(), 2);
    }

    #[tokio::test]
    async fn a_report_is_read_from_githubs_storage_alone() {
        for location in [
            "http://account.blob.core.windows.net/1",
            "https://account.blob.core.windows.net:8443/1",
            "https://user:password@account.blob.core.windows.net/1",
            "https://blob.core.windows.net/1",
            "https://.blob.core.windows.net/1",
            "https://account.blob.core.windows.net.evil.example/1",
            "https://evilblob.core.windows.net/1",
            "https://169.254.169.254/latest/meta-data",
            "/relative",
        ] {
            let stub = Stub::new(move |request| match request.uri().path() {
                path if path.ends_with("/generate-report") => started(),
                _ => answer(302, &[("location", location)], ""),
            });
            let reply = client(&stub).sbom(&token("t"), &sbom()).await;
            assert!(
                matches!(reply, Err(Error::Invalid(_))),
                "{location}: {reply:?}"
            );
            assert_eq!(stub.requests().len(), 2, "{location} was never asked");
        }
        // Nor does the storage lead anywhere else, nor does GitHub to a report elsewhere.
        let stub = Stub::new(|request| match request.uri().to_string().as_str() {
            url if url.ends_with("/generate-report") => started(),
            REPORT => answer(302, &[("location", FILE)], ""),
            _ => answer(302, &[("location", "https://evil.example/")], ""),
        });
        let reply = client(&stub).sbom(&token("t"), &sbom()).await;
        assert!(matches!(reply, Err(Error::Invalid(_))), "{reply:?}");
        assert_eq!(stub.requests().len(), 3);
        let stub = Stub::new(|_| answer(201, &[], r#"{"sbom_url":"https://evil.example/1"}"#));
        let reply = client(&stub).sbom(&token("t"), &sbom()).await;
        assert!(matches!(reply, Err(Error::Invalid(_))), "{reply:?}");
        assert_eq!(stub.requests().len(), 1);
    }

    #[tokio::test]
    async fn a_report_that_cannot_be_had_is_an_error_and_one_that_is_gone_is_started_again() {
        // A repository that is not there, or whose dependencies GitHub does not tell.
        for (status, expected) in [
            (404, Error::NotFound),
            (403, Error::Forbidden { message: None }),
        ] {
            let stub = Stub::new(move |_| answer(status, &[], ""));
            let reply = client(&stub).sbom(&token("t"), &sbom()).await;
            assert_eq!(reply, Err(expected));
        }

        let stub = Stub::new(|request| match request.uri().path() {
            path if path.ends_with("/generate-report") => started(),
            _ => answer(404, &[], ""),
        });
        let gone = client(&stub);
        for _ in 0..2 {
            assert_eq!(gone.sbom(&token("t"), &sbom()).await, Ok(Reply::Computing));
        }
        assert_eq!(stub.requests().len(), 4, "each call started a report");

        // A request that failed on its way leaves the report to be asked for again.
        let stub = Stub::new(|request| match request.uri().path() {
            path if path.ends_with("/generate-report") => started(),
            _ => Err(Error::Unreachable("connection refused".to_owned())),
        });
        let unreachable = client(&stub);
        for _ in 0..2 {
            let reply = unreachable.sbom(&token("t"), &sbom()).await;
            assert!(matches!(reply, Err(Error::Unreachable(_))), "{reply:?}");
        }
        assert_eq!(stub.requests().len(), 3, "one report was started");
    }

    #[test]
    fn a_report_asked_for_too_long_ago_is_forgotten() {
        let stub = Stub::new(|_| answer(200, &[], "{}"));
        let client = client(&stub);
        let id = (Key::Visitor, sbom().to_string());
        let started = ChronoUtc::now();
        let report = Report {
            url: Url::parse(REPORT).unwrap(),
            started,
        };
        client.reports().insert(id.clone(), report);
        let just_before = started + REPORT_WAIT - TimeDelta::seconds(1);
        assert!(client.started(&id, just_before).is_some());
        assert!(client.started(&id, started + REPORT_WAIT).is_none());
        assert!(client.reports().is_empty());
    }

    #[tokio::test]
    async fn only_starting_a_report_takes_201() {
        let stub = Stub::new(|_| answer(201, &[], "{}"));
        let reply = client(&stub).get(&token("t"), &path(&["x"]), None).await;
        assert!(
            matches!(reply, Err(Error::Status { status: 201, .. })),
            "{reply:?}"
        );
    }

    #[tokio::test]
    async fn answers_without_data_become_errors() {
        const SSO: &str = "required; url=https://github.com/orgs/org/sso?authorization_request=abc";
        let stub = Stub::new(|request| match request.uri().path() {
            "/missing" => answer(404, &[], r#"{"message":"Not Found"}"#),
            "/gone" => answer(410, &[], ""),
            "/blocked" => answer(451, &[], ""),
            "/sso" => answer(403, &[("x-github-sso", SSO)], ""),
            "/hidden" => answer(404, &[("x-github-sso", SSO)], ""),
            "/denied" => answer(
                403,
                &[],
                r#"{"message":"Resource not accessible by personal access token"}"#,
            ),
            "/empty" => answer(409, &[], r#"{"message":"Git Repository is empty."}"#),
            "/broken" => answer(502, &[], "<html>Bad gateway</html>"),
            "/garbled" => answer(200, &[], "not json"),
            "/odd" => answer(
                200,
                &[
                    ("x-ratelimit-limit", "many"),
                    ("x-ratelimit-remaining", "-1"),
                    ("x-ratelimit-reset", "99999999999999999999"),
                    ("retry-after", "soon"),
                ],
                "{}",
            ),
            "/revoked" => answer(401, &[], r#"{"message":"Bad credentials"}"#),
            _ => Err(Error::Unreachable("connection refused".to_owned())),
        });
        let client = client(&stub);
        let sso = Error::SsoRequired {
            url: Some("https://github.com/orgs/org/sso?authorization_request=abc".to_owned()),
        };
        for (name, expected) in [
            ("missing", Error::NotFound),
            ("gone", Error::NotFound),
            ("blocked", Error::NotFound),
            ("sso", sso.clone()),
            ("hidden", sso),
            (
                "denied",
                Error::Forbidden {
                    message: Some("Resource not accessible by personal access token".to_owned()),
                },
            ),
            (
                "empty",
                Error::Status {
                    status: 409,
                    message: Some("Git Repository is empty.".to_owned()),
                },
            ),
            (
                "broken",
                Error::Status {
                    status: 502,
                    message: None,
                },
            ),
            ("garbled", Error::Invalid("the body is not JSON".to_owned())),
            ("revoked", Error::BadCredentials),
            ("down", Error::Unreachable("connection refused".to_owned())),
        ] {
            assert_eq!(
                client.get(&token("t"), &path(&[name]), None).await,
                Err(expected),
                "{name}"
            );
        }
        assert!(is_fresh(
            &client.get(&token("t"), &path(&["odd"]), None).await
        ));
        assert!(is_fresh(
            &client.get(&token("t"), &path(&["odd"]), None).await
        ));
    }

    #[tokio::test]
    async fn no_credential_shows_in_what_the_client_prints() {
        let stub = Stub::new(|_| answer(403, &[], r#"{"message":"Forbidden"}"#));
        let client = client(&stub);
        let secret = token("ghp_secret");
        let error = client.get(&secret, &path(&["a"]), None).await.unwrap_err();
        client
            .get(&Credential::Visitor, &path(&["a"]), None)
            .await
            .unwrap_err();

        let printed = format!("{secret:?} {error} {error:?} {:?}", stub.requests());
        for leaked in ["ghp_secret", "client-secret", &APP["Basic ".len()..]] {
            assert!(!printed.contains(leaked), "{leaked:?} in {printed}");
        }
    }

    #[tokio::test]
    async fn tokens_are_inspected_as_github_describes_them() {
        let stub = Stub::new(|request| {
            assert_eq!(request.uri(), "https://api.github.com/user");
            match authorization(request) {
                Some("Bearer ghp_classic") => answer(
                    200,
                    &[
                        ("x-oauth-scopes", "repo, read:org"),
                        (
                            "github-authentication-token-expiration",
                            "2026-11-25 12:00:00 UTC",
                        ),
                    ],
                    r#"{"id": 583231, "login": "Mona"}"#,
                ),
                Some("Bearer ghp_unscoped") => {
                    answer(200, &[("x-oauth-scopes", "")], r#"{"id": 583231}"#)
                }
                Some("Bearer github_pat_fine") => answer(
                    200,
                    &[(
                        "github-authentication-token-expiration",
                        "2026-11-25 05:00:00 -0700",
                    )],
                    r#"{"id": 583231}"#,
                ),
                _ => answer(401, &[], r#"{"message":"Bad credentials"}"#),
            }
        });
        let client = client(&stub);
        let inspect = async |token: &str| client.inspect(&Secret::new(token.to_owned())).await;
        let noon = "2026-11-25T12:00:00Z".parse::<DateTimeUtc>().unwrap();

        let classic = inspect("ghp_classic").await.unwrap();
        assert_eq!(classic.user["login"], "Mona");
        assert_eq!(
            classic.scopes,
            Some(vec!["repo".to_owned(), "read:org".to_owned()])
        );
        assert_eq!(classic.expires_at, Some(noon));

        let unscoped = inspect("ghp_unscoped").await.unwrap();
        assert_eq!((unscoped.scopes, unscoped.expires_at), (Some(vec![]), None));

        let fine_grained = inspect("github_pat_fine").await.unwrap();
        assert_eq!(
            (fine_grained.scopes, fine_grained.expires_at),
            (None, Some(noon))
        );

        assert_eq!(inspect("ghp_revoked").await, Err(Error::BadCredentials));
    }

    #[test]
    fn expirations_that_cannot_be_read_are_unknown() {
        for odd in [
            "",
            "soon",
            "2026-11-25",
            "2026-11-25 12:00:00",
            "2026-13-01 00:00:00 UTC",
        ] {
            assert_eq!(expiration(odd), None, "{odd:?}");
        }
    }
}
