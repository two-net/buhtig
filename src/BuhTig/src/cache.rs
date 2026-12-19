//! BuhTig's cache of GitHub data, in PostgreSQL (SRS §4.9). Data younger than
//! `cache.ttl` is served without calling GitHub (FR-DATA-03). When GitHub fails, the most
//! recent data is served instead, with its age (FR-DATA-05).
//!
//! Every entry belongs to a [`Scope`] (FR-DATA-04). Data fetched without a PAT, for a
//! visitor or a signed-in user, is shared: anyone may be served it, so it must hold only
//! public information. What GitHub marks private or internal is for token users alone
//! (FR-ACC-04), so fetched without a PAT, it is neither cached nor served, but answered as
//! not found. Data fetched with a PAT is private to that user. A request's
//! [`Viewer`] decides both its credential and its scope, so the two cannot disagree, and
//! no one is served data that another user's PAT fetched (FR-ACC-06). Each private entry
//! names the PAT that fetched it, and goes when the PAT does (FR-PAT-05).
//!
//! A user's own activity, which their Developer DNA reads (§4.24), is theirs alone even
//! when it is public: it is read through [`Cache::own_graphql`] and [`Cache::own_list_of`]
//! into their private cache, with the credential that the caller picks ([`Using`]). What
//! their sign-in credential fetched there names no PAT, and goes only with the user
//! (DR-04).
//!
//! Whatever the scope, the email addresses that GitHub gives in its data, such as commit
//! authors', are neither stored nor served (DR-01).
//!
//! Once GitHub rejects a token user's PAT, it is marked invalid, and their requests go with
//! their sign-in credential instead, starting with the one that met the rejection
//! (FR-PAT-07).
//!
//! Visitors may fetch only so much from GitHub (FR-DATA-10, FR-DATA-11). Once they may not,
//! they are served what the cache has, however old, as during an outage. Badges and summary
//! cards fetch as visitors do, held back only by the reserve (FR-SHARE-03, FR-SHARE-08).
//!
//! Requests that miss the same data in the same scope at the same time wait for one fetch
//! (FR-DATA-08). Those fetches, and the marks that limit refreshes (FR-DATA-07), are held
//! in memory alone, which a restart may lose (NFR-REL-02).

use std::collections::{HashMap, HashSet};
use std::fmt;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use sea_orm::entity::prelude::{ChronoUtc, DateTimeUtc};
use sea_orm::sea_query::prelude::chrono::{SecondsFormat, TimeDelta};
use sea_orm::sea_query::{Expr, Func, OnConflict, Order};
use sea_orm::{
    ColumnTrait, DatabaseConnection, DbErr, EntityTrait, QueryFilter, QueryOrder, QuerySelect, Set,
    SqlErr,
};
use serde_json::Value;
use tokio::sync::watch;
use tracing::{debug, error, info, warn};

use crate::config::{CacheConfig, LimitsConfig, Secret};
use crate::dependencies::files;
use crate::entity::cache_entry::{self, Scope};
use crate::github::{self, Credential, List, Path, Query, Reply};
use crate::milestones::{self, Figure, Passed};
use crate::visitors::{Held, Visitor, Visitors};
use crate::{accounts, crypto, repositories, session, tokens};

/// FR-DATA-07: a dashboard may be refreshed at most once a minute.
const REFRESH_INTERVAL: TimeDelta = TimeDelta::minutes(1);

/// The most entries read by key in one query, or of repositories in one batch, so that
/// neither a query nor what it brings back grows with the cache.
const KEYS_AT_ONCE: usize = 500;

/// How long a dependency report lasts of a repository that has not been pushed to since
/// (FR-DEP-03), since it costs GitHub, and the viewer's rate limit, more than other data.
/// GitHub may still learn more of the same dependencies meanwhile, such as a license.
const UNCHANGED_REPORT: TimeDelta = TimeDelta::hours(24);

/// How long before a report a push must have been for the report to tell of it, as GitHub
/// takes a while to read what was pushed.
const REPORT_SETTLES: TimeDelta = TimeDelta::hours(1);

/// The time now, which tests set.
type Clock = dyn Fn() -> DateTimeUtc + Sync;

/// Who data is fetched for. That decides both the credential (FR-DATA-02) and the scope
/// (FR-DATA-04).
#[derive(Clone, Debug)]
pub enum Viewer {
    /// Someone who has not signed in: BuhTig's app credentials, the shared cache, and the
    /// limits on what visitors may fetch.
    Visitor(Visitor),
    /// A signed-in user without a valid PAT: their sign-in credential (FR-PAT-06), which
    /// sees only public data (A-03), and the shared cache. `user_id` is their `users.id`.
    SignedIn {
        user_id: i64,
        sign_in: Secret<String>,
    },
    /// A token user: their PAT, and their private cache. `user_id` is their `users.id`, and
    /// `credential_id` their PAT's. Their sign-in credential takes over once GitHub rejects
    /// the PAT (FR-PAT-07).
    TokenUser {
        user_id: i64,
        credential_id: i64,
        pat: Secret<String>,
        sign_in: Secret<String>,
    },
    /// An image that other sites show, a badge or a summary card, for whoever shows it
    /// (FR-SHARE-03, FR-SHARE-08): no user, the shared cache, and BuhTig's application
    /// credential, as for a visitor. Unlike a visitor's, its fetches count towards no one's
    /// limit, since an image proxy makes all of an image's readers one visitor. They are
    /// held back only by the reserve (FR-DATA-11), and the image bounds them itself
    /// ([`crate::card::refresh`]).
    Embed,
}

impl Viewer {
    /// The signed-in user's `users.id`, unless the viewer is a visitor.
    pub fn user_id(&self) -> Option<i64> {
        match self {
            Viewer::Visitor(_) | Viewer::Embed => None,
            Viewer::SignedIn { user_id, .. } | Viewer::TokenUser { user_id, .. } => Some(*user_id),
        }
    }

    fn scope(&self) -> Scope {
        match self {
            Viewer::Visitor(_) | Viewer::Embed | Viewer::SignedIn { .. } => Scope::Shared,
            Viewer::TokenUser { user_id, .. } => Scope::User(*user_id),
        }
    }

    /// The token the viewer's requests carry, if any.
    fn token(&self) -> Option<&Secret<String>> {
        match self {
            Viewer::Visitor(_) | Viewer::Embed => None,
            Viewer::SignedIn { sign_in, .. } => Some(sign_in),
            Viewer::TokenUser { pat, .. } => Some(pat),
        }
    }

    fn credential(&self) -> Credential {
        self.token()
            .cloned()
            .map_or(Credential::Visitor, Credential::Token)
    }

    /// The PAT that the viewer's requests carry, if any: the one that what they fetch is
    /// private to.
    fn pat(&self) -> Option<i64> {
        match self {
            Viewer::TokenUser { credential_id, .. } => Some(*credential_id),
            Viewer::Visitor(_) | Viewer::Embed | Viewer::SignedIn { .. } => None,
        }
    }

    /// The viewer that reads the signed-in user's own data `using` that credential, and
    /// the scope it goes to, which is always theirs: `None` for anyone else, or for a PAT
    /// that the user does not have.
    fn own(&self, using: Using) -> Option<(Viewer, Scope)> {
        let viewer = match (self, using) {
            (Viewer::SignedIn { .. }, Using::SignIn) | (Viewer::TokenUser { .. }, Using::Pat) => {
                self.clone()
            }
            (
                Viewer::TokenUser {
                    user_id, sign_in, ..
                },
                Using::SignIn,
            ) => Viewer::SignedIn {
                user_id: *user_id,
                sign_in: sign_in.clone(),
            },
            _ => return None,
        };
        let scope = Scope::User(viewer.user_id()?);
        Some((viewer, scope))
    }
}

/// Which of a signed-in user's credentials reads their own data (§4.24).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Using {
    /// Their sign-in credential, which asks GitHub for no scope (FR-AUTH-02), and so sees
    /// what anyone sees of them: their public activity alone. So even for a token user.
    SignIn,
    /// Their PAT, which may see their private activity too, as they opted in.
    Pat,
}

/// What the cache had for a request.
#[derive(Clone, Debug, PartialEq)]
pub enum Outcome<T> {
    Data(Cached<T>),
    /// GitHub is still computing this statistic; ask again later (FR-REPO-10). Nothing is
    /// cached for it.
    Computing,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Cached<T> {
    pub data: T,
    /// When GitHub last gave or confirmed the data (FR-DATA-06).
    pub fetched_at: DateTimeUtc,
    /// Why newer data is missing, when this is the most recent data cached, however old.
    pub stale: Option<Stale>,
    /// The round numbers that its figures passed, and when a fetch first saw them past
    /// (FR-STRK-08): none of what has no such figures.
    pub passed: Passed,
}

impl<T> Cached<T> {
    /// `fetched_at` as the UI is told it (FR-DATA-06): in UTC to the millisecond, such as
    /// `2026-10-22T12:00:00.123Z`, the format of JavaScript's `Date.toISOString`, which
    /// every browser parses.
    pub fn fetched_at_iso(&self) -> String {
        self.fetched_at.to_rfc3339_opts(SecondsFormat::Millis, true)
    }
}

/// Why GitHub was not asked for newer data, or had none.
#[derive(Clone, Debug, PartialEq)]
pub enum Stale {
    /// GitHub failed (FR-DATA-05).
    GitHub(github::Error),
    /// The viewer is a visitor who may not fetch from GitHub now, until they sign in
    /// (FR-DATA-10, FR-DATA-11).
    Held(Held),
}

/// Why the cache has no data for a request.
#[derive(Debug)]
pub enum Error {
    /// GitHub had none, and nothing is cached. A rate limit says until when it holds
    /// (FR-DATA-05).
    GitHub(github::Error),
    /// The viewer is a visitor who may not fetch from GitHub now, and nothing is cached
    /// (FR-DATA-10, FR-DATA-11).
    Held(Held),
    Database(DbErr),
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Error::GitHub(error) => error.fmt(f),
            Error::Held(held) => held.fmt(f),
            Error::Database(error) => write!(f, "cannot read cached GitHub data: {error}"),
        }
    }
}

impl std::error::Error for Error {}

/// A repository picked at random from the shared cache, for "Surprise me" (FR-SRCH-10).
#[derive(Clone, Debug, PartialEq)]
pub struct Picked {
    /// `owner/repo`, as GitHub spells it.
    pub name: String,
    /// Its primary language, if GitHub names one.
    pub language: Option<String>,
}

/// A public repository that the shared cache holds, read whole, as Explore lists it
/// (FR-EXPL-01).
#[derive(Clone, Debug, PartialEq)]
pub struct SharedRepository {
    /// `owner/repo` as its entry is held under, in the case of the path that its dashboard
    /// was asked for by, which may not be GitHub's: where its summary card is, since a card
    /// reads its repository by the names in its path (FR-SHARE-03).
    pub held_as: String,
    /// The repository as GitHub gave it.
    pub cached: Cached<Value>,
}

/// Why a dashboard cannot be refreshed now (FR-DATA-07).
#[derive(Debug, PartialEq)]
pub enum Refused {
    /// Only signed-in users may refresh (FR-ACC-02).
    SignInRequired,
    /// It was refreshed less than a minute ago, and may be again from `until`.
    TooSoon { until: DateTimeUtc },
}

pub struct Cache {
    db: DatabaseConnection,
    github: Arc<github::Client>,
    ttl: TimeDelta,
    /// The fetches in progress, by scope and resource key. Each is watched by the
    /// requests that wait for it.
    flights: Mutex<HashMap<(Scope, String), Watch>>,
    /// When each dashboard was last refreshed, by scope and lowercased dashboard path.
    refreshes: Mutex<HashMap<(Scope, String), DateTimeUtc>>,
    /// How much visitors may still fetch from GitHub (FR-DATA-10, FR-DATA-11).
    visitors: Visitors,
    /// The most repositories read for an organization (FR-ORG-08).
    org_repositories: usize,
}

/// What to read from GitHub.
#[derive(Clone, Copy)]
enum Fetch<'a> {
    One(&'a Path),
    /// One resource that may not exist, such as a repository's latest release: GitHub's
    /// "not found" is then an answer, cached as any other, rather than an error.
    Optional(&'a Path),
    List {
        path: &'a Path,
        limit: usize,
        /// The members kept of each item, or all of them if there are none.
        fields: &'a [&'a str],
    },
    /// How many items a list has, such as an organization's members.
    Count(&'a Path),
    /// One resource, of which only what `shape` keeps is stored and served.
    Shaped {
        path: &'a Path,
        shape: Shape,
    },
    /// A list as [`Fetch::List`], at a path too long to be in its key, as one that names
    /// many packages is: PostgreSQL cannot index a value of more than about 2,700 bytes.
    LongList {
        path: &'a Path,
        limit: usize,
        fields: &'a [&'a str],
    },
    /// A repository's dependency report ([`github::Client::sbom`]), of which only what
    /// `shape` keeps is stored and served.
    Report {
        path: &'a Path,
        shape: Shape,
        /// When the repository was last pushed to, if that is known: its report lasts
        /// longer once it has told of that ([`UNCHANGED_REPORT`]).
        pushed: Option<DateTimeUtc>,
    },
    /// What a repository's own files say that it depends on, by the path of its whole tree
    /// ([`files::read`]).
    Files(&'a Path),
    /// The `data` of a GraphQL query, of which only what `shape` keeps is stored and
    /// served. Only for a user's own data, in their own scope ([`Cache::own_graphql`]).
    Graphql {
        query: Query,
        variables: &'a Value,
        shape: Shape,
    },
}

/// What is kept of a resource whose answer is much larger than what is shown of it, such as
/// the weekly commits of a repository's contributors over all its history, of which only
/// the last 52 weeks are shown (FR-HIGH-03): so that it is quick to store and to read again
/// (NFR-PERF-03, NFR-CAP-01).
#[derive(Clone, Copy)]
pub struct Shape {
    /// What the keys of its entries say of it. It must change whenever `keep` does, so that
    /// nothing kept by an older `keep` is taken for what this one keeps.
    pub name: &'static str,
    /// What is kept of GitHub's answer, which is JSON `null` when GitHub has no content. It
    /// must depend on that answer alone, never on the time or on who asked, so that what
    /// GitHub confirms unchanged is still what it keeps.
    pub keep: fn(Value) -> Value,
}

impl Fetch<'_> {
    /// The `resource_key` of its cache entries, such as `/repos/owner/repo/languages`,
    /// `/repos/owner/repo/releases/latest optional` for a resource that may not exist,
    /// `/orgs/org/repos?sort=pushed limit=1000` for a list, with ` fields=name,language`
    /// after it if only those members of each item are kept, or
    /// `/orgs/org/public_members count` for how many items a list has, or
    /// `/repos/owner/repo/stats/contributors shape=weeks-52` for what a [`Shape`] keeps of a
    /// resource, or `/advisories sha256=… limit=1000 fields=ghsa_id` for a list by the digest
    /// of its whole path, or `graphql activity shape=activity-public-1` for what one keeps of a
    /// GraphQL query. A path has no spaces, since they are percent-encoded, and starts with
    /// `/`, so the kinds of key cannot meet.
    ///
    /// A GraphQL query's variables are left out of its key, so that an entry stays one as
    /// they move with the day, as the period of the last 52 weeks does: its shape tells
    /// whatever else they would.
    fn key(&self) -> String {
        match self {
            Fetch::Graphql { query, shape, .. } => {
                format!("graphql {} shape={}", query.name(), shape.name)
            }
            Fetch::One(path) => path.to_string(),
            Fetch::Optional(path) => format!("{path} optional"),
            Fetch::Count(path) => format!("{path} count"),
            Fetch::Shaped { path, shape } | Fetch::Report { path, shape, .. } => {
                format!("{path} shape={}", shape.name)
            }
            Fetch::Files(path) => format!("{path} shape={}", files::SHAPE),
            Fetch::LongList {
                path,
                limit,
                fields,
            } => {
                let digest: String = crypto::sha256(path.to_string().as_bytes())
                    .iter()
                    .map(|byte| format!("{byte:02x}"))
                    .collect();
                format!(
                    "/{} sha256={digest} limit={limit} fields={}",
                    path.segments().join("/"),
                    fields.join(",")
                )
            }
            Fetch::List {
                path,
                limit,
                fields: [],
            } => format!("{path} limit={limit}"),
            Fetch::List {
                path,
                limit,
                fields,
            } => format!("{path} limit={limit} fields={}", fields.join(",")),
        }
    }

    /// Whether `data` is what this fetch stores.
    fn holds(&self, data: &Value) -> bool {
        match self {
            Fetch::One(_) | Fetch::Shaped { .. } => true,
            Fetch::Report { .. } => data.is_object(),
            Fetch::Files(_) => data.get("files").is_some_and(Value::is_object),
            Fetch::Graphql { .. } => data.is_object(),
            Fetch::Optional(_) => data.get("found").is_some_and(Value::is_boolean),
            Fetch::List { .. } | Fetch::LongList { .. } => {
                data.get("items").is_some_and(Value::is_array)
                    && data.get("truncated").is_some_and(Value::is_boolean)
            }
            Fetch::Count(_) => data.get("count").is_some_and(Value::is_u64),
        }
    }

    /// The figures of `data`, as this fetch stores it, whose round numbers passed are kept
    /// with it (FR-STRK-08), as [`milestones::figures`] tells them: told here, of every
    /// fetch, so that whoever reads a figure, a dashboard or a card, keeps them alike.
    fn figures(&self, data: &Value) -> Vec<(Figure, u64)> {
        let (read, path) = match self {
            Fetch::One(path) => (milestones::Read::One, path),
            Fetch::List { path, .. } => (milestones::Read::List, path),
            Fetch::Count(path) => (milestones::Read::Count, path),
            Fetch::Optional(_)
            | Fetch::Shaped { .. }
            | Fetch::LongList { .. }
            | Fetch::Report { .. }
            | Fetch::Files(_)
            | Fetch::Graphql { .. } => {
                return Vec::new();
            }
        };
        milestones::figures(read, &path.segments(), data)
    }

    async fn send(
        &self,
        github: &github::Client,
        credential: &Credential,
        etag: Option<&str>,
    ) -> Result<Reply<Value>, github::Error> {
        match self {
            Fetch::One(path) | Fetch::Shaped { path, .. } => {
                github.get(credential, path, etag).await
            }
            Fetch::Optional(path) => match github.get(credential, path, etag).await {
                Err(github::Error::NotFound) => Ok(Reply::Fresh {
                    data: optional_value(None),
                    etag: None,
                    redirected: false,
                }),
                reply => Ok(reply?.map(|data| optional_value(Some(data)))),
            },
            // Never conditional, so it has no use for `etag`. Boxed, as a GraphQL query's is.
            Fetch::Report { path, .. } => Box::pin(github.sbom(credential, path)).await,
            // Boxed, as a GraphQL query's is.
            Fetch::Files(path) => Box::pin(files::read(github, credential, path, etag)).await,
            Fetch::List { path, limit, .. } | Fetch::LongList { path, limit, .. } => Ok(github
                .get_list(credential, path, *limit, etag)
                .await?
                .map(list_value)),
            // Never conditional, so it has no use for `etag`. Boxed, as the largest of these,
            // so that every other fetch need not make room for it on the stack.
            Fetch::Graphql {
                query, variables, ..
            } => Box::pin(github.graphql(credential, *query, variables)).await,
            // Never conditional, so it has no use for `etag`.
            Fetch::Count(path) => Ok(github
                .count(credential, path)
                .await?
                .map(|count| serde_json::json!({ "count": count }))),
        }
    }

    /// Leaves only the members of each item of a list that it keeps, if it names them, or
    /// what its [`Shape`] keeps.
    fn trim(&self, data: &mut Value) {
        if let Fetch::Shaped { shape, .. }
        | Fetch::Report { shape, .. }
        | Fetch::Graphql { shape, .. } = self
        {
            *data = (shape.keep)(data.take());
            return;
        }
        let (Fetch::List { fields, .. } | Fetch::LongList { fields, .. }) = self else {
            return;
        };
        if fields.is_empty() {
            return;
        }
        let Some(Value::Array(items)) = data.get_mut("items") else {
            return;
        };
        for item in items {
            if let Value::Object(item) = item {
                item.retain(|key, _| fields.contains(&key.as_str()));
            }
        }
    }
}

/// What the requests waiting for a fetch watch, until it lands.
type Watch = watch::Receiver<Option<Arc<Landing>>>;

/// What a fetch came to, for the requests that waited for it.
struct Landing {
    result: Result<Outcome<Value>, github::Error>,
    /// The token the fetch carried, to tell whether its error is about that token.
    token: Option<Secret<String>>,
    /// False when the data was not stored, because it is marked private.
    stored: bool,
}

impl Landing {
    /// Whether `viewer` may take this result as its own: whether it would have had the
    /// same from the cache, or from GitHub with its own credential.
    fn serves(&self, viewer: &Viewer) -> bool {
        let error = match &self.result {
            Ok(Outcome::Data(cached)) => match &cached.stale {
                None => None,
                Some(Stale::GitHub(error)) => Some(error),
                // Held results never land, and a hold is the one visitor's alone.
                Some(Stale::Held(_)) => return false,
            },
            Ok(Outcome::Computing) => None,
            Err(error) => Some(error),
        };
        self.stored
            && error.is_none_or(|error| {
                !depends_on_credential(error) || self.token.as_ref() == viewer.token()
            })
    }
}

/// A request's part in fetching an entry: it leads the fetch, or waits for another
/// request's.
enum Flight<'a> {
    Lead(Lead<'a>),
    Follow(Watch),
}

/// The fetch that a request leads. It leaves `flights` when it lands, or else when it is
/// dropped, as when its request is cancelled, so that the requests waiting for it start
/// over.
struct Lead<'a> {
    cache: &'a Cache,
    id: (Scope, String),
    sender: watch::Sender<Option<Arc<Landing>>>,
    landed: bool,
}

impl Lead<'_> {
    /// Hands `landing` to the requests waiting for it, and returns its result.
    fn land(mut self, landing: Landing) -> Result<Outcome<Value>, github::Error> {
        // No one can start waiting once the flight has left `flights`. A request that
        // misses the entry after this reads what the fetch stored, or fetches anew.
        drop(self.cache.flights().remove(&self.id));
        self.landed = true;
        if self.sender.receiver_count() == 0 {
            return landing.result;
        }
        let result = landing.result.clone();
        self.sender.send_replace(Some(Arc::new(landing)));
        result
    }
}

impl Drop for Lead<'_> {
    fn drop(&mut self) {
        // Until it lands, the flight in `flights` under its id is this one.
        if !self.landed {
            self.cache.flights().remove(&self.id);
        }
    }
}

impl Cache {
    pub fn new(
        db: DatabaseConnection,
        github: Arc<github::Client>,
        config: &CacheConfig,
        limits: &LimitsConfig,
    ) -> Cache {
        Cache {
            db,
            github,
            ttl: TimeDelta::from_std(config.ttl).unwrap_or(TimeDelta::MAX),
            flights: Mutex::default(),
            refreshes: Mutex::default(),
            visitors: Visitors::new(limits.visitor_fetches_per_hour),
            org_repositories: usize::try_from(limits.org_repositories).unwrap_or(usize::MAX),
        }
    }

    /// The most repositories that an organization's dashboard reads, the most recently
    /// pushed (FR-ORG-08): `limits.org_repositories`.
    pub fn org_repositories(&self) -> usize {
        self.org_repositories
    }

    /// One resource, for a dashboard: its path, such as `/owner/repo` or `/org`
    /// (FR-NAV-01), which [`Cache::refresh`] takes.
    ///
    /// Only for data that is the same for everyone who may see it. Data about the
    /// viewer, such as `/user`, must not be read through it: a signed-in user's would be
    /// shared. [`Cache::own_graphql`] and [`Cache::own_list_of`] read such data instead.
    pub async fn get(
        &self,
        viewer: &Viewer,
        dashboard: &str,
        path: &Path,
    ) -> Result<Outcome<Value>, Error> {
        self.lookup(viewer, dashboard, Fetch::One(path), &ChronoUtc::now)
            .await
    }

    /// One resource that may not exist, for a dashboard, as [`Cache::get`]: `None` when
    /// GitHub says it is not found, such as the latest release of a repository that has
    /// none. That answer is cached too, so that asking costs GitHub nothing while it is
    /// fresh (FR-DATA-03).
    ///
    /// Only for resources under one that the caller has found, such as a repository's:
    /// GitHub's "not found" is also its answer for what is private to the viewer
    /// (FR-ACC-05). Every viewer in a scope gets the same answer, so caching it tells no
    /// one anything that GitHub would not.
    pub async fn get_optional(
        &self,
        viewer: &Viewer,
        dashboard: &str,
        path: &Path,
    ) -> Result<Outcome<Option<Value>>, Error> {
        self.optional(viewer, dashboard, path, &ChronoUtc::now)
            .await
    }

    /// Up to `limit` items of a list, for a dashboard, as [`Cache::get`].
    pub async fn get_list(
        &self,
        viewer: &Viewer,
        dashboard: &str,
        path: &Path,
        limit: usize,
    ) -> Result<Outcome<List>, Error> {
        self.get_list_of(viewer, dashboard, path, limit, &[]).await
    }

    /// Up to `limit` items of a list, as [`Cache::get_list`], with only the members
    /// `fields` of each item, so that a long list, such as an organization's repositories,
    /// is quick to store and to read again (NFR-PERF-03). Whether GitHub marks an item
    /// private is still told from all that it gave (FR-DATA-04).
    pub async fn get_list_of(
        &self,
        viewer: &Viewer,
        dashboard: &str,
        path: &Path,
        limit: usize,
        fields: &[&str],
    ) -> Result<Outcome<List>, Error> {
        self.list(viewer, dashboard, path, limit, fields, &ChronoUtc::now)
            .await
    }

    /// How many items a list has, for a dashboard, as [`Cache::get`], without reading them
    /// all: GitHub's pages are counted instead.
    pub async fn get_count(
        &self,
        viewer: &Viewer,
        dashboard: &str,
        path: &Path,
    ) -> Result<Outcome<u64>, Error> {
        self.count(viewer, dashboard, path, &ChronoUtc::now).await
    }

    /// One resource, for a dashboard, as [`Cache::get`], of which only what `shape` keeps
    /// is stored and served. Whether GitHub marks it private is still told from all that it
    /// gave (FR-DATA-04).
    pub async fn get_shaped(
        &self,
        viewer: &Viewer,
        dashboard: &str,
        path: &Path,
        shape: Shape,
    ) -> Result<Outcome<Value>, Error> {
        self.lookup(
            viewer,
            dashboard,
            Fetch::Shaped { path, shape },
            &ChronoUtc::now,
        )
        .await
    }

    /// Up to `limit` items of a list, as [`Cache::get_list_of`], at a path that may be too
    /// long for a key of its own, as one that names many packages is.
    pub async fn get_long_list_of(
        &self,
        viewer: &Viewer,
        dashboard: &str,
        path: &Path,
        limit: usize,
        fields: &[&str],
    ) -> Result<Outcome<List>, Error> {
        let fetch = Fetch::LongList {
            path,
            limit,
            fields,
        };
        as_list(
            self.lookup(viewer, dashboard, fetch, &ChronoUtc::now)
                .await?,
        )
    }

    /// What `shape` keeps of the dependency report at `path` (FR-DEP-02), for a dashboard,
    /// as [`Cache::get_shaped`] reads: [`Outcome::Computing`] until GitHub has made it. Of a
    /// repository last `pushed` to well before its report was fetched, the report is fresh
    /// for a day rather than for `cache.ttl` (FR-DEP-03), unless the dashboard is refreshed.
    pub async fn get_report(
        &self,
        viewer: &Viewer,
        dashboard: &str,
        path: &Path,
        shape: Shape,
        pushed: Option<DateTimeUtc>,
    ) -> Result<Outcome<Value>, Error> {
        let fetch = Fetch::Report {
            path,
            shape,
            pushed,
        };
        self.lookup(viewer, dashboard, fetch, &ChronoUtc::now).await
    }

    /// What a repository's own files say that it depends on (FR-DEP-10), for a dashboard, as
    /// [`Cache::get`] reads: `tree` is the path of its whole tree, as [`files::read`] takes it.
    /// While the tree is the same, GitHub's word for that is all it takes to confirm them.
    pub async fn get_files(
        &self,
        viewer: &Viewer,
        dashboard: &str,
        tree: &Path,
    ) -> Result<Outcome<Value>, Error> {
        self.lookup(viewer, dashboard, Fetch::Files(tree), &ChronoUtc::now)
            .await
    }

    /// What the viewer's own scope holds of what [`Cache::get_files`] reads at `trees`, as
    /// [`Cache::stored_reports`] reads.
    pub async fn stored_files(
        &self,
        viewer: &Viewer,
        trees: &[Path],
    ) -> Result<Vec<Option<Cached<Value>>>, Error> {
        let fetches: Vec<Fetch> = trees.iter().map(Fetch::Files).collect();
        self.stored_values(viewer.scope(), &fetches)
            .await
            .map_err(Error::Database)
    }

    /// What the viewer's own scope holds of the dependency reports at `paths`, in their
    /// order, however old, without asking GitHub: the shared cache, or a token user's
    /// private one (FR-DATA-04). `stale` is `None`, as [`Cache::stored_shared`]'s is.
    pub async fn stored_reports(
        &self,
        viewer: &Viewer,
        paths: &[Path],
        shape: Shape,
    ) -> Result<Vec<Option<Cached<Value>>>, Error> {
        let fetches: Vec<Fetch> = paths
            .iter()
            .map(|path| Fetch::Report {
                path,
                shape,
                pushed: None,
            })
            .collect();
        self.stored_values(viewer.scope(), &fetches)
            .await
            .map_err(Error::Database)
    }

    /// The list that [`Cache::get_long_list_of`] reads, as the viewer's own scope holds it,
    /// as [`Cache::stored_reports`] reads.
    pub async fn stored_long_list_of(
        &self,
        viewer: &Viewer,
        path: &Path,
        limit: usize,
        fields: &[&str],
    ) -> Result<Option<Cached<List>>, Error> {
        let fetch = Fetch::LongList {
            path,
            limit,
            fields,
        };
        let mut stored = self
            .stored_values(viewer.scope(), &[fetch])
            .await
            .map_err(Error::Database)?;
        Ok(stored
            .pop()
            .flatten()
            .and_then(|cached| read_as(cached, value_list)))
    }

    /// The data that `query` gives with `variables`, of which only what `shape` keeps is
    /// stored and served, for the signed-in user alone, `using` the credential named, in
    /// their private cache, as [`Cache::get`] reads (§4.24): `None` for a visitor, or for
    /// [`Using::Pat`] without a valid PAT. `page` is the page that reads it.
    ///
    /// Unlike [`Cache::get`], it never answers with the sign-in credential for a PAT that
    /// GitHub rejects (FR-PAT-07): the user asked for what their PAT sees, so the rejection
    /// is the answer, and the PAT is marked invalid.
    pub async fn own_graphql(
        &self,
        viewer: &Viewer,
        using: Using,
        page: &str,
        query: Query,
        variables: &Value,
        shape: Shape,
    ) -> Option<Result<Outcome<Value>, Error>> {
        let (own, scope) = viewer.own(using)?;
        let fetch = Fetch::Graphql {
            query,
            variables,
            shape,
        };
        Some(
            self.lookup_as(&own, scope, page, fetch, &ChronoUtc::now)
                .await,
        )
    }

    /// Up to `limit` items of a list about the signed-in user, with only the members
    /// `fields` of each, as [`Cache::own_graphql`] reads, and as [`Cache::get_list_of`]
    /// stores a list.
    pub async fn own_list_of(
        &self,
        viewer: &Viewer,
        using: Using,
        page: &str,
        path: &Path,
        limit: usize,
        fields: &[&str],
    ) -> Option<Result<Outcome<List>, Error>> {
        let (own, scope) = viewer.own(using)?;
        let fetch = Fetch::List {
            path,
            limit,
            fields,
        };
        let outcome = self
            .lookup_as(&own, scope, page, fetch, &ChronoUtc::now)
            .await;
        Some(outcome.and_then(as_list))
    }

    /// Makes the next requests for a dashboard's data ask GitHub, conditionally, however
    /// fresh what is cached (FR-DATA-07). Only signed-in users may, at most once a minute
    /// for each dashboard in each scope: shared data refreshed by one user is then less
    /// than a minute old for everyone.
    ///
    /// Each dashboard refreshed is remembered for up to `cache.ttl`, so `dashboard` must
    /// be one that the caller has checked.
    pub fn refresh(&self, viewer: &Viewer, dashboard: &str) -> Result<(), Refused> {
        self.refresh_at(viewer, dashboard, ChronoUtc::now())
    }

    /// Up to `limit` repositories picked at random from the shared cache, which holds only
    /// public ones (FR-DATA-04), each with its primary language: none while it holds none
    /// (FR-SRCH-10).
    ///
    /// Only repositories read whole count, as their dashboards read them, however old: not
    /// those that only appear in a list. Each is named by its `full_name`, as GitHub returns
    /// it (FR-NAV-04), and comes up once, whatever case its path was asked for in. As a
    /// safeguard, one that GitHub marks private or internal never does, as in
    /// [`Cache::recent_repositories`].
    pub async fn random_repositories(&self, limit: usize) -> Result<Vec<Picked>, DbErr> {
        use cache_entry::Column;

        // More than `limit`, since a few may be the same repository.
        let batch = u64::try_from(limit.saturating_mul(3)).unwrap_or(u64::MAX);
        let entries = cache_entry::Entity::find()
            .filter(Column::Scope.eq(Scope::Shared.key()))
            // `/repos/{owner}/{repo}`, and not what is under it, such as its languages.
            .filter(Column::ResourceKey.like("/repos/%/%"))
            .filter(Column::ResourceKey.not_like("/repos/%/%/%"))
            .order_by(Func::random(), Order::Asc)
            .limit(batch)
            .all(&self.db)
            .await?;
        let mut names = HashSet::new();
        Ok(entries
            .into_iter()
            .filter(|entry| is_public_repository(&entry.data))
            .filter_map(|entry| {
                let name = entry.data.get("full_name").and_then(Value::as_str)?;
                repositories::names(name)?;
                names.insert(name.to_ascii_lowercase()).then(|| Picked {
                    name: name.to_owned(),
                    language: repositories::text(&entry.data, "language").map(str::to_owned),
                })
            })
            .take(limit)
            .collect())
    }

    /// Up to `limit` organizations picked at random from the shared cache, as their
    /// dashboards read them, however old: each by its `login`, as GitHub returns it, and
    /// once, whatever case its path was asked for in (FR-SRCH-10).
    pub async fn random_organizations(&self, limit: usize) -> Result<Vec<String>, DbErr> {
        // Here alone: `ExprTrait` gives `String` methods that shadow those of `str`, such
        // as `matches`.
        use sea_orm::sea_query::ExprTrait;
        use sea_orm::sea_query::extension::postgres::PgExpr;

        use cache_entry::Column;

        let batch = u64::try_from(limit.saturating_mul(3)).unwrap_or(u64::MAX);
        let login = Expr::col(Column::Data).cast_json_field("login");
        let logins: Vec<String> = cache_entry::Entity::find()
            .select_only()
            .expr(login.clone())
            .filter(Column::Scope.eq(Scope::Shared.key()))
            // `/orgs/{org}`, and not what is under it, such as its repositories.
            .filter(Column::ResourceKey.like("/orgs/%"))
            .filter(Column::ResourceKey.not_like("/orgs/%/%"))
            .filter(login.is_not_null())
            .order_by(Func::random(), Order::Asc)
            .limit(batch)
            .into_tuple()
            .all(&self.db)
            .await?;
        let mut names = HashSet::new();
        Ok(logins
            .into_iter()
            .filter(|login| accounts::is_account_name(login))
            .filter(|login| names.insert(login.to_ascii_lowercase()))
            .take(limit)
            .collect())
    }

    /// Up to `limit` of the repositories that the shared cache holds, which are only public
    /// ones (FR-DATA-04), those that GitHub gave or confirmed last first, however old, each
    /// as GitHub gave it. Nothing is fetched, so no visitor's load counts, and `stale` is
    /// `None`.
    ///
    /// Only repositories read whole count, as [`Cache::random_repositories`] picks them, and
    /// each once, whatever case its path was asked for in, or whichever name it was asked for
    /// by, if it was renamed: by its `full_name`, which must be a repository's. As a
    /// safeguard, one that GitHub marks private or internal is never among them, nor is one
    /// whose `visibility` is anything but public.
    pub async fn recent_repositories(&self, limit: usize) -> Result<Vec<Cached<Value>>, DbErr> {
        let held = self.shared_repositories(limit).await?;
        Ok(held.into_iter().map(|held| held.cached).collect())
    }

    /// Up to `limit` of the repositories that the shared cache holds, as
    /// [`Cache::recent_repositories`] tells them, with the names that each is held under: what
    /// Explore lists (FR-EXPL-01).
    pub async fn shared_repositories(&self, limit: usize) -> Result<Vec<SharedRepository>, DbErr> {
        use cache_entry::Column;

        // More than `limit` at a time, since a few may be the same repository, though never
        // so many that their data weighs much. Each is told apart here, not in the query, so
        // that only the data of those read is.
        let batch = limit.max(1).saturating_mul(4).min(KEYS_AT_ONCE);
        let batch = u64::try_from(batch).unwrap_or(u64::MAX);
        let mut held = Vec::new();
        let mut names = HashSet::new();
        let mut offset = 0;
        while held.len() < limit {
            let entries = cache_entry::Entity::find()
                .filter(Column::Scope.eq(Scope::Shared.key()))
                // `/repos/{owner}/{repo}`, and not what is under it, such as its languages.
                .filter(Column::ResourceKey.like("/repos/%/%"))
                .filter(Column::ResourceKey.not_like("/repos/%/%/%"))
                .order_by_desc(Column::FetchedAt)
                .order_by_desc(Column::Id)
                .offset(offset)
                .limit(batch)
                .all(&self.db)
                .await?;
            let last = u64::try_from(entries.len()).unwrap_or(u64::MAX) < batch;
            for entry in entries {
                let name = entry.data.get("full_name").and_then(Value::as_str);
                let Some(name) = name.filter(|name| repositories::names(name).is_some()) else {
                    continue;
                };
                let held_as = entry
                    .resource_key
                    .strip_prefix("/repos/")
                    .filter(|held_as| repositories::names(held_as).is_some());
                let Some(held_as) = held_as.map(str::to_owned) else {
                    continue;
                };
                if is_public_repository(&entry.data)
                    && names.insert(name.to_ascii_lowercase())
                    && held.len() < limit
                {
                    held.push(SharedRepository {
                        held_as,
                        cached: cached(entry, None),
                    });
                }
            }
            if last {
                break;
            }
            offset = offset.saturating_add(batch);
        }
        Ok(held)
    }

    /// The repository `name`, `owner/repo` in any case, as [`Cache::shared_repositories`]
    /// tells it, if the shared cache holds it: of the entries held under its names in any
    /// case, the one that GitHub gave or confirmed last.
    pub async fn shared_repository(&self, name: &str) -> Result<Option<SharedRepository>, DbErr> {
        // Here alone, as in `random_organizations`.
        use sea_orm::sea_query::ExprTrait;

        use cache_entry::Column;

        if repositories::names(name).is_none() {
            return Ok(None);
        }
        let key = format!("/repos/{name}").to_ascii_lowercase();
        let entries = cache_entry::Entity::find()
            .filter(Column::Scope.eq(Scope::Shared.key()))
            .filter(Expr::expr(Func::lower(Expr::col(Column::ResourceKey))).eq(key))
            .order_by_desc(Column::FetchedAt)
            .order_by_desc(Column::Id)
            .all(&self.db)
            .await?;
        for entry in entries {
            let named = entry
                .data
                .get("full_name")
                .and_then(Value::as_str)
                .is_some_and(|full_name| full_name.eq_ignore_ascii_case(name));
            let held_as = entry
                .resource_key
                .strip_prefix("/repos/")
                .map(str::to_owned);
            if let Some(held_as) = held_as
                && named
                && is_public_repository(&entry.data)
            {
                return Ok(Some(SharedRepository {
                    held_as,
                    cached: cached(entry, None),
                }));
            }
        }
        Ok(None)
    }

    /// Each of `paths` as [`Cache::stored_shared`] reads it, however old, in as few queries as
    /// can be: `None` for each that the shared cache does not hold. Each path must be asked
    /// for once.
    pub async fn stored_shared_each(
        &self,
        paths: &[Path],
    ) -> Result<Vec<Option<Cached<Value>>>, DbErr> {
        let fetches: Vec<Fetch<'_>> = paths.iter().map(Fetch::One).collect();
        self.stored_shared_values(&fetches).await
    }

    /// Each of `paths`, resources that may not exist, as
    /// [`Cache::stored_shared_optional`] reads one, as [`Cache::stored_shared_each`] reads
    /// them.
    pub async fn stored_shared_optional_each(
        &self,
        paths: &[Path],
    ) -> Result<Vec<Option<Cached<Option<Value>>>>, DbErr> {
        let fetches: Vec<Fetch<'_>> = paths.iter().map(Fetch::Optional).collect();
        let values = self.stored_shared_values(&fetches).await?;
        Ok(values
            .into_iter()
            .map(|value| value.and_then(|value| read_as(value, value_optional)))
            .collect())
    }

    /// Each of `paths`, lists, as [`Cache::stored_shared_list_of`] reads one, as
    /// [`Cache::stored_shared_each`] reads them.
    pub async fn stored_shared_list_of_each(
        &self,
        paths: &[Path],
        limit: usize,
        fields: &[&str],
    ) -> Result<Vec<Option<Cached<List>>>, DbErr> {
        let fetches: Vec<Fetch<'_>> = paths
            .iter()
            .map(|path| Fetch::List {
                path,
                limit,
                fields,
            })
            .collect();
        let values = self.stored_shared_values(&fetches).await?;
        Ok(values
            .into_iter()
            .map(|value| value.and_then(|value| read_as(value, value_list)))
            .collect())
    }

    /// How many items each of `paths` has, as [`Cache::stored_shared_count`] reads it, as
    /// [`Cache::stored_shared_each`] reads them.
    pub async fn stored_shared_count_each(
        &self,
        paths: &[Path],
    ) -> Result<Vec<Option<Cached<u64>>>, DbErr> {
        let fetches: Vec<Fetch<'_>> = paths.iter().map(Fetch::Count).collect();
        let values = self.stored_shared_values(&fetches).await?;
        Ok(values
            .into_iter()
            .map(|value| value.and_then(|value| read_as(value, |data| data.get("count")?.as_u64())))
            .collect())
    }

    /// One resource, for a dashboard, as the shared cache holds it while it is fresh,
    /// without asking GitHub: public data (FR-DATA-04) that anyone may be shown, as in a
    /// link preview (FR-NAV-06). Nothing is fetched, so no visitor's load counts, and
    /// `stale` is `None`.
    pub async fn fresh_shared(
        &self,
        dashboard: &str,
        path: &Path,
    ) -> Result<Option<Cached<Value>>, Error> {
        self.shared(dashboard, path, &ChronoUtc::now).await
    }

    /// A resource that may not exist, such as a repository's latest release, as
    /// [`Cache::fresh_shared`] reads one: `None` if nothing fresh is held, `None` in its data
    /// if GitHub found nothing there.
    pub async fn fresh_shared_optional(
        &self,
        dashboard: &str,
        path: &Path,
    ) -> Result<Option<Cached<Option<Value>>>, Error> {
        let value = self
            .shared_value(Fetch::Optional(path), dashboard, &ChronoUtc::now)
            .await?;
        Ok(value.and_then(|value| read_as(value, value_optional)))
    }

    /// A list, of at most `limit` items with only their `fields`, as
    /// [`Cache::fresh_shared`] reads one, and as [`Cache::get_list_of`] stores it.
    pub async fn fresh_shared_list_of(
        &self,
        dashboard: &str,
        path: &Path,
        limit: usize,
        fields: &[&str],
    ) -> Result<Option<Cached<List>>, Error> {
        let fetch = Fetch::List {
            path,
            limit,
            fields,
        };
        let value = self.shared_value(fetch, dashboard, &ChronoUtc::now).await?;
        Ok(value.and_then(|value| read_as(value, value_list)))
    }

    /// How many items a list has, as [`Cache::fresh_shared`] reads it, and as
    /// [`Cache::get_count`] stores it.
    pub async fn fresh_shared_count(
        &self,
        dashboard: &str,
        path: &Path,
    ) -> Result<Option<Cached<u64>>, Error> {
        let value = self
            .shared_value(Fetch::Count(path), dashboard, &ChronoUtc::now)
            .await?;
        Ok(value.and_then(|value| read_as(value, |data| data.get("count")?.as_u64())))
    }

    /// One resource, for a dashboard, as the viewer's own scope holds it while it is fresh,
    /// without asking GitHub: the shared cache, or a token user's private one (FR-DATA-04).
    /// What another tab of the dashboard fetched, such as the punch card of Highlights, which
    /// a repository's personality tells of only once they have (FR-ARCH-05). Nothing is
    /// fetched, so no visitor's load counts, and `stale` is `None`.
    pub async fn held(
        &self,
        viewer: &Viewer,
        dashboard: &str,
        path: &Path,
    ) -> Result<Option<Cached<Value>>, Error> {
        let fetch = Fetch::One(path);
        let scope = viewer.scope();
        let entry = self
            .fresh(scope, &fetch.key(), fetch, dashboard, &ChronoUtc::now)
            .await?;
        // As a safeguard, as in `shared_value`.
        Ok(entry
            .filter(|entry| scope != Scope::Shared || !marks_private(&entry.data))
            .map(|entry| cached(entry, None)))
    }

    /// One resource as the shared cache holds it, however old, without asking GitHub: what
    /// a badge or a summary card shows of a resource that it may not refresh just now, and
    /// how it tells that the resource was opened on this BuhTig at all (FR-SHARE-03,
    /// FR-SHARE-08). Like [`Cache::fresh_shared`], it holds public data alone
    /// (FR-DATA-04), and its `stale` is `None`: whoever reads it tells whether it is fresh.
    pub async fn stored_shared(&self, path: &Path) -> Result<Option<Cached<Value>>, Error> {
        self.stored_shared_value(Fetch::One(path)).await
    }

    /// A resource that may not exist, as [`Cache::stored_shared`] reads one, and as
    /// [`Cache::fresh_shared_optional`] tells it.
    pub async fn stored_shared_optional(
        &self,
        path: &Path,
    ) -> Result<Option<Cached<Option<Value>>>, Error> {
        let value = self.stored_shared_value(Fetch::Optional(path)).await?;
        Ok(value.and_then(|value| read_as(value, value_optional)))
    }

    /// A list, as [`Cache::stored_shared`] reads one, however old, and as
    /// [`Cache::get_list_of`] stores it: of at most `limit` items with only their `fields`.
    pub async fn stored_shared_list_of(
        &self,
        path: &Path,
        limit: usize,
        fields: &[&str],
    ) -> Result<Option<Cached<List>>, Error> {
        let fetch = Fetch::List {
            path,
            limit,
            fields,
        };
        let value = self.stored_shared_value(fetch).await?;
        Ok(value.and_then(|value| read_as(value, value_list)))
    }

    /// How many items a list has, as [`Cache::stored_shared`] reads it, however old, and as
    /// [`Cache::get_count`] stores it.
    pub async fn stored_shared_count(&self, path: &Path) -> Result<Option<Cached<u64>>, Error> {
        let value = self.stored_shared_value(Fetch::Count(path)).await?;
        Ok(value.and_then(|value| read_as(value, |data| data.get("count")?.as_u64())))
    }

    async fn stored_shared_value(&self, fetch: Fetch<'_>) -> Result<Option<Cached<Value>>, Error> {
        let entry = self.stored(Scope::Shared, &fetch.key(), fetch).await?;
        // As a safeguard, as in `shared_value`.
        Ok(entry
            .filter(|entry| !marks_private(&entry.data))
            .map(|entry| cached(entry, None)))
    }

    /// What the shared cache holds for each of `fetches`, by exact key, as
    /// [`Cache::stored_shared_value`] reads one, in queries of at most [`KEYS_AT_ONCE`] keys.
    async fn stored_shared_values(
        &self,
        fetches: &[Fetch<'_>],
    ) -> Result<Vec<Option<Cached<Value>>>, DbErr> {
        self.stored_values(Scope::Shared, fetches).await
    }

    /// What `scope` holds for each of `fetches`, as [`Cache::stored_shared_values`] reads the
    /// shared cache.
    async fn stored_values(
        &self,
        scope: Scope,
        fetches: &[Fetch<'_>],
    ) -> Result<Vec<Option<Cached<Value>>>, DbErr> {
        use cache_entry::Column;

        let keys: Vec<String> = fetches.iter().map(Fetch::key).collect();
        let mut entries = HashMap::new();
        for chunk in keys.chunks(KEYS_AT_ONCE) {
            let found = cache_entry::Entity::find()
                .filter(Column::Scope.eq(scope.key()))
                .filter(Column::ResourceKey.is_in(chunk.iter().map(String::as_str)))
                .all(&self.db)
                .await?;
            entries.extend(
                found
                    .into_iter()
                    .map(|entry| (entry.resource_key.clone(), entry)),
            );
        }
        Ok(fetches
            .iter()
            .zip(keys)
            .map(|(fetch, key)| {
                entries
                    .remove(&key)
                    // As a safeguard, as in `shared_value`.
                    .filter(|entry| {
                        fetch.holds(&entry.data)
                            && (scope != Scope::Shared || !marks_private(&entry.data))
                    })
                    .map(|entry| cached(entry, None))
            })
            .collect())
    }

    async fn shared(
        &self,
        dashboard: &str,
        path: &Path,
        clock: &Clock,
    ) -> Result<Option<Cached<Value>>, Error> {
        self.shared_value(Fetch::One(path), dashboard, clock).await
    }

    /// What the shared cache holds, fresh, for `fetch`, as it is stored.
    async fn shared_value(
        &self,
        fetch: Fetch<'_>,
        dashboard: &str,
        clock: &Clock,
    ) -> Result<Option<Cached<Value>>, Error> {
        let entry = self
            .fresh(Scope::Shared, &fetch.key(), fetch, dashboard, clock)
            .await?;
        // As a safeguard: nothing marked private is stored there in the first place.
        Ok(entry
            .filter(|entry| !marks_private(&entry.data))
            .map(|entry| cached(entry, None)))
    }

    async fn optional(
        &self,
        viewer: &Viewer,
        dashboard: &str,
        path: &Path,
        clock: &Clock,
    ) -> Result<Outcome<Option<Value>>, Error> {
        let fetch = Fetch::Optional(path);
        match self.lookup(viewer, dashboard, fetch, clock).await? {
            Outcome::Computing => Ok(Outcome::Computing),
            Outcome::Data(Cached {
                data,
                fetched_at,
                stale,
                passed,
            }) => {
                // `lookup` only returns data that `fetch.holds`.
                let data = value_optional(data).ok_or_else(|| {
                    Error::GitHub(github::Error::Invalid(
                        "a cached optional resource is not one".to_owned(),
                    ))
                })?;
                Ok(Outcome::Data(Cached {
                    data,
                    fetched_at,
                    stale,
                    passed,
                }))
            }
        }
    }

    async fn list(
        &self,
        viewer: &Viewer,
        dashboard: &str,
        path: &Path,
        limit: usize,
        fields: &[&str],
        clock: &Clock,
    ) -> Result<Outcome<List>, Error> {
        let fetch = Fetch::List {
            path,
            limit,
            fields,
        };
        as_list(self.lookup(viewer, dashboard, fetch, clock).await?)
    }

    async fn count(
        &self,
        viewer: &Viewer,
        dashboard: &str,
        path: &Path,
        clock: &Clock,
    ) -> Result<Outcome<u64>, Error> {
        let fetch = Fetch::Count(path);
        match self.lookup(viewer, dashboard, fetch, clock).await? {
            Outcome::Computing => Ok(Outcome::Computing),
            Outcome::Data(Cached {
                data,
                fetched_at,
                stale,
                passed,
            }) => {
                // `lookup` only returns data that `fetch.holds`.
                let data = data.get("count").and_then(Value::as_u64).ok_or_else(|| {
                    Error::GitHub(github::Error::Invalid(
                        "a cached count is not one".to_owned(),
                    ))
                })?;
                Ok(Outcome::Data(Cached {
                    data,
                    fetched_at,
                    stale,
                    passed,
                }))
            }
        }
    }

    fn refresh_at(
        &self,
        viewer: &Viewer,
        dashboard: &str,
        now: DateTimeUtc,
    ) -> Result<(), Refused> {
        if matches!(viewer, Viewer::Visitor(_) | Viewer::Embed) {
            return Err(Refused::SignInRequired);
        }
        let id = (viewer.scope(), mark(dashboard));
        let mut refreshes = self.refreshes();
        if let Some(until) = refreshes
            .get(&id)
            .map(|at| *at + REFRESH_INTERVAL)
            .filter(|until| *until > now)
        {
            return Err(Refused::TooSoon { until });
        }
        // A mark matters while it limits refreshes, and while data fetched before it
        // could otherwise still be fresh.
        let kept = REFRESH_INTERVAL.max(self.ttl);
        refreshes.retain(|_, at| expiry(*at, kept) > now);
        refreshes.insert(id, now);
        Ok(())
    }

    /// The data for `fetch`, as [`Cache::lookup_as`] has it for the viewer. Once GitHub
    /// rejects a token user's PAT, which is then marked invalid, it is what their sign-in
    /// credential gets instead (FR-PAT-07).
    async fn lookup(
        &self,
        viewer: &Viewer,
        dashboard: &str,
        fetch: Fetch<'_>,
        clock: &Clock,
    ) -> Result<Outcome<Value>, Error> {
        let result = self
            .lookup_as(viewer, viewer.scope(), dashboard, fetch, clock)
            .await;
        match (result, viewer) {
            (
                Err(Error::GitHub(github::Error::BadCredentials)),
                Viewer::TokenUser {
                    user_id, sign_in, ..
                },
            ) => {
                let signed_in = Viewer::SignedIn {
                    user_id: *user_id,
                    sign_in: sign_in.clone(),
                };
                self.lookup_as(&signed_in, signed_in.scope(), dashboard, fetch, clock)
                    .await
            }
            (result, _) => result,
        }
    }

    /// The data for `fetch` in `scope`, the viewer's own: from the cache while it is fresh,
    /// else from GitHub if the viewer may ask it, else what the cache has, however old.
    async fn lookup_as(
        &self,
        viewer: &Viewer,
        scope: Scope,
        dashboard: &str,
        fetch: Fetch<'_>,
        clock: &Clock,
    ) -> Result<Outcome<Value>, Error> {
        let key = fetch.key();
        loop {
            if let Some(entry) = self.fresh(scope, &key, fetch, dashboard, clock).await? {
                debug!(key, "served GitHub data from the cache");
                return Ok(Outcome::Data(cached(entry, None)));
            }
            match self.flight(scope, &key) {
                Flight::Lead(lead) => {
                    // Read again: another fetch may have landed since the read above.
                    let stored = self.stored(scope, &key, fetch).await?;
                    let landing = match stored {
                        Some(entry) if self.is_fresh(&entry, scope, fetch, dashboard, clock()) => {
                            Landing {
                                result: Ok(Outcome::Data(cached(entry, None))),
                                token: None,
                                stored: true,
                            }
                        }
                        stored => {
                            let admitted = match viewer {
                                Viewer::Visitor(visitor) => self.visitors.admit(
                                    visitor,
                                    dashboard,
                                    self.github.visitor_rate_limit(),
                                    clock(),
                                ),
                                Viewer::Embed => {
                                    self.visitors.reserve(self.github.visitor_rate_limit())
                                }
                                Viewer::SignedIn { .. } | Viewer::TokenUser { .. } => Ok(()),
                            };
                            if let Err(held) = admitted {
                                // The hold is this viewer's alone, so it does not land:
                                // the requests waiting for it start over, each to be let
                                // through or held back on its own.
                                drop(lead);
                                debug!(key, "served from the cache only: {held}");
                                return match stored {
                                    Some(entry) => {
                                        Ok(Outcome::Data(cached(entry, Some(Stale::Held(held)))))
                                    }
                                    None => Err(Error::Held(held)),
                                };
                            }
                            // Boxed, as the largest part of a lookup, so that what awaits a
                            // lookup need not make room for it on the stack.
                            Box::pin(self.fetch(viewer, scope, fetch, &key, stored, clock)).await
                        }
                    };
                    return lead.land(landing).map_err(Error::GitHub);
                }
                Flight::Follow(mut flight) => {
                    let landing = flight
                        .wait_for(Option::is_some)
                        .await
                        .ok()
                        .and_then(|landed| Option::clone(&landed));
                    if let Some(landing) = landing
                        && landing.serves(viewer)
                    {
                        return landing.result.clone().map_err(Error::GitHub);
                    }
                    // The fetch was cancelled, or its result is not this viewer's to
                    // take: start over.
                }
            }
        }
    }

    /// The entry for `key` in `scope`, if it is fresh.
    async fn fresh(
        &self,
        scope: Scope,
        key: &str,
        fetch: Fetch<'_>,
        dashboard: &str,
        clock: &Clock,
    ) -> Result<Option<cache_entry::Model>, Error> {
        let stored = self.stored(scope, key, fetch).await?;
        Ok(stored.filter(|entry| self.is_fresh(entry, scope, fetch, dashboard, clock())))
    }

    fn is_fresh(
        &self,
        entry: &cache_entry::Model,
        scope: Scope,
        fetch: Fetch<'_>,
        dashboard: &str,
        now: DateTimeUtc,
    ) -> bool {
        let refreshed = self.refreshes().get(&(scope, mark(dashboard))).copied();
        let unchanged = matches!(
            fetch,
            Fetch::Report { pushed: Some(pushed), .. }
                if expiry(pushed, REPORT_SETTLES) <= entry.fetched_at
        );
        // Against the current TTL too, so that a shorter one applies to what is stored.
        let lasts = entry.expires_at > now && expiry(entry.fetched_at, self.ttl) > now;
        (lasts || unchanged && expiry(entry.fetched_at, UNCHANGED_REPORT) > now)
            && refreshed.is_none_or(|refreshed| entry.fetched_at >= refreshed)
    }

    /// Joins the fetch for `key` in `scope` that is in progress, or else leads a new one.
    fn flight(&self, scope: Scope, key: &str) -> Flight<'_> {
        let id = (scope, key.to_owned());
        let mut flights = self.flights();
        if let Some(flight) = flights.get(&id) {
            return Flight::Follow(flight.clone());
        }
        let (sender, receiver) = watch::channel(None);
        flights.insert(id.clone(), receiver);
        Flight::Lead(Lead {
            cache: self,
            id,
            sender,
            landed: false,
        })
    }

    /// Asks GitHub for `fetch` with the viewer's credential, conditionally on what is
    /// `stored`, and caches the answer in `scope`.
    async fn fetch(
        &self,
        viewer: &Viewer,
        scope: Scope,
        fetch: Fetch<'_>,
        key: &str,
        stored: Option<cache_entry::Model>,
        clock: &Clock,
    ) -> Landing {
        // As late as can be, so that a refresh just before counts (FR-DATA-07).
        let now = clock();
        let etag = stored.as_ref().and_then(|entry| entry.etag.as_deref());
        let reply = fetch.send(&self.github, &viewer.credential(), etag).await;
        match (&reply, viewer) {
            (Err(github::Error::BadCredentials), Viewer::SignedIn { user_id, .. }) => {
                // GitHub no longer takes the credential the user signed in with, as when
                // they revoke BuhTig's access: they must sign in again (FR-AUTH-09).
                if let Err(error) = session::end_all(&self.db, *user_id).await {
                    error!("cannot sign out a user whose sign-in GitHub rejected: {error}");
                }
            }
            (
                Err(github::Error::BadCredentials),
                Viewer::TokenUser {
                    user_id,
                    credential_id,
                    ..
                },
            ) => {
                // GitHub no longer takes the user's PAT, as when it was revoked or has
                // expired: they must replace it (FR-PAT-07).
                info!(
                    user_id,
                    "GitHub rejected a personal access token; it is marked invalid"
                );
                if let Err(error) = tokens::invalidate(&self.db, *credential_id).await {
                    error!("cannot mark a personal access token invalid: {error}");
                }
            }
            _ => {}
        }
        let mut stored_data = true;
        let result = match reply {
            // Told before trimming, so that no mark is among what is left out.
            Ok(Reply::Fresh { data, .. }) if scope == Scope::Shared && marks_private(&data) => {
                // Only token users see what is private or internal (FR-ACC-04), so it is
                // answered as GitHub answers what the credential may not see, and it is
                // never served to anyone else.
                warn!(
                    key,
                    "GitHub returned data marked private or internal to a request \
                     without a PAT; it is answered as not found, and not cached"
                );
                // Nor is what was cached while it was public served any longer.
                if stored.is_some() {
                    self.forget(scope, key).await;
                }
                stored_data = false;
                match fetch {
                    // As GitHub's "not found" is for what may not exist.
                    Fetch::Optional(_) => Ok(Outcome::Data(Cached {
                        data: optional_value(None),
                        fetched_at: now,
                        stale: None,
                        passed: Passed::default(),
                    })),
                    _ => Err(github::Error::NotFound),
                }
            }
            Ok(Reply::Fresh { mut data, etag, .. }) => {
                fetch.trim(&mut data);
                strip_emails(&mut data);
                if scope == Scope::Shared {
                    strip_permissions(&mut data);
                }
                let passed = passed(fetch, stored.as_ref(), &data, now);
                let stored = Stored {
                    data: &data,
                    etag,
                    passed: passed.clone(),
                };
                self.store(scope, viewer.pat(), key, stored, now).await;
                debug!(key, "fetched GitHub data");
                Ok(Outcome::Data(Cached {
                    data,
                    fetched_at: now,
                    stale: None,
                    passed,
                }))
            }
            Ok(Reply::NotModified) => match stored {
                Some(entry) => {
                    self.confirm(entry.id, now).await;
                    debug!(key, "GitHub confirmed the cached data");
                    // What it kept of the round numbers passed stays: the figures are as
                    // they were.
                    Ok(Outcome::Data(Cached {
                        fetched_at: now,
                        ..cached(entry, None)
                    }))
                }
                None => Err(github::Error::Invalid(
                    "not modified, although the request was not conditional".to_owned(),
                )),
            },
            Ok(Reply::Computing) => Ok(Outcome::Computing),
            Err(error) => self.failed(scope, key, stored, error).await,
        };
        Landing {
            result,
            token: viewer.token().cloned(),
            stored: stored_data,
        }
    }

    /// The result when GitHub had no data for a request.
    async fn failed(
        &self,
        scope: Scope,
        key: &str,
        stored: Option<cache_entry::Model>,
        error: github::Error,
    ) -> Result<Outcome<Value>, github::Error> {
        if is_outage(&error) {
            return match stored {
                Some(entry) => {
                    debug!(key, "served stale GitHub data from the cache: {error}");
                    Ok(Outcome::Data(cached(entry, Some(Stale::GitHub(error)))))
                }
                None => Err(error),
            };
        }
        // The resource is no longer this scope's to see, so what was cached for it is not
        // served again, not even during an outage. In the shared scope, that takes an
        // answer that every credential would get.
        let lost =
            denies_access(&error) && (scope != Scope::Shared || !depends_on_credential(&error));
        if lost && stored.is_some() {
            self.forget(scope, key).await;
        }
        Err(error)
    }

    /// The entry for `key` in `scope`, if it holds what `fetch` stores.
    async fn stored(
        &self,
        scope: Scope,
        key: &str,
        fetch: Fetch<'_>,
    ) -> Result<Option<cache_entry::Model>, Error> {
        let entry = cache_entry::Entity::find()
            .filter(cache_entry::Column::Scope.eq(scope.key()))
            .filter(cache_entry::Column::ResourceKey.eq(key))
            .one(&self.db)
            .await
            .map_err(Error::Database)?;
        Ok(entry.filter(|entry| fetch.holds(&entry.data)))
    }

    /// Stores data fetched at `now`, with the PAT `pat` if it is private. A failure is only
    /// logged: the data is still served. So it is when the PAT has been replaced or removed
    /// since, whose data must not be kept (FR-PAT-05).
    async fn store(
        &self,
        scope: Scope,
        pat: Option<i64>,
        key: &str,
        stored: Stored<'_>,
        now: DateTimeUtc,
    ) {
        use cache_entry::Column;

        let entry = cache_entry::ActiveModel {
            scope: Set(scope.key()),
            resource_key: Set(key.to_owned()),
            user_id: Set(scope.user_id()),
            credential_id: Set(pat),
            data: Set(stored.data.clone()),
            fetched_at: Set(now),
            expires_at: Set(expiry(now, self.ttl)),
            etag: Set(stored.etag),
            passed: Set(stored.passed.value()),
            ..Default::default()
        };
        let result = cache_entry::Entity::insert(entry)
            .on_conflict(
                OnConflict::columns([Column::Scope, Column::ResourceKey])
                    .update_columns([
                        Column::Data,
                        Column::FetchedAt,
                        Column::ExpiresAt,
                        Column::Etag,
                        Column::Passed,
                    ])
                    .to_owned(),
            )
            .exec(&self.db)
            .await;
        match result {
            Ok(_) => {}
            Err(error)
                if pat.is_some()
                    && matches!(
                        error.sql_err(),
                        Some(SqlErr::ForeignKeyConstraintViolation(_))
                    ) =>
            {
                debug!(
                    key,
                    "did not cache data fetched with a personal access token that is gone"
                );
            }
            Err(error) => error!(key, "cannot cache GitHub data: {error}"),
        }
    }

    /// Records that GitHub confirmed at `now` that an entry is unchanged (FR-DATA-09).
    async fn confirm(&self, id: i64, now: DateTimeUtc) {
        let result = cache_entry::Entity::update_many()
            .col_expr(cache_entry::Column::FetchedAt, Expr::value(now))
            .col_expr(
                cache_entry::Column::ExpiresAt,
                Expr::value(expiry(now, self.ttl)),
            )
            .filter(cache_entry::Column::Id.eq(id))
            .exec(&self.db)
            .await;
        if let Err(error) = result {
            error!("cannot update cached GitHub data: {error}");
        }
    }

    async fn forget(&self, scope: Scope, key: &str) {
        let result = cache_entry::Entity::delete_many()
            .filter(cache_entry::Column::Scope.eq(scope.key()))
            .filter(cache_entry::Column::ResourceKey.eq(key))
            .exec(&self.db)
            .await;
        if let Err(error) = result {
            error!(key, "cannot delete cached GitHub data: {error}");
        }
    }

    /// The fetches in progress, even if a thread panicked while it held them: every
    /// change to them leaves them consistent.
    fn flights(&self) -> MutexGuard<'_, HashMap<(Scope, String), Watch>> {
        self.flights.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn refreshes(&self) -> MutexGuard<'_, HashMap<(Scope, String), DateTimeUtc>> {
        self.refreshes
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
    }
}

fn cached(entry: cache_entry::Model, stale: Option<Stale>) -> Cached<Value> {
    Cached {
        passed: Passed::read(entry.passed.as_ref()),
        data: entry.data,
        fetched_at: entry.fetched_at,
        stale,
    }
}

/// What a fetch stores of what GitHub gave.
struct Stored<'a> {
    data: &'a Value,
    /// GitHub's validator, for a conditional request next time (FR-DATA-09).
    etag: Option<String>,
    passed: Passed,
}

/// What an entry keeps of the round numbers that its figures passed (FR-STRK-08), now that
/// `fetch` gave `data` at `now`, where it was `stored`: those it kept, and those that its
/// figures pass anew, seen below them before.
fn passed(
    fetch: Fetch<'_>,
    stored: Option<&cache_entry::Model>,
    data: &Value,
    now: DateTimeUtc,
) -> Passed {
    let after = fetch.figures(data);
    let Some(stored) = stored.filter(|_| !after.is_empty()) else {
        return Passed::default();
    };
    let before = fetch.figures(&stored.data);
    let kept = Passed::read(stored.passed.as_ref());
    milestones::passed(&before, &after, kept, now)
}

/// `cached` with its data read as `read` reads it, if it does.
fn read_as<T>(cached: Cached<Value>, read: fn(Value) -> Option<T>) -> Option<Cached<T>> {
    Some(Cached {
        data: read(cached.data)?,
        fetched_at: cached.fetched_at,
        stale: cached.stale,
        passed: cached.passed,
    })
}

/// A list as [`Fetch::List`] stores it.
fn as_list(outcome: Outcome<Value>) -> Result<Outcome<List>, Error> {
    match outcome {
        Outcome::Computing => Ok(Outcome::Computing),
        Outcome::Data(cached) => {
            // `lookup_as` only returns data that `fetch.holds`.
            read_as(cached, value_list)
                .map(Outcome::Data)
                .ok_or_else(|| {
                    Error::GitHub(github::Error::Invalid(
                        "a cached list is not one".to_owned(),
                    ))
                })
        }
    }
}

/// The key of a dashboard's refresh mark. GitHub's names ignore case.
fn mark(dashboard: &str) -> String {
    dashboard.to_ascii_lowercase()
}

/// When data fetched at `at` stops being fresh. A TTL too long for any date never ends.
fn expiry(at: DateTimeUtc, ttl: TimeDelta) -> DateTimeUtc {
    at.checked_add_signed(ttl).unwrap_or(DateTimeUtc::MAX_UTC)
}

/// Whether GitHub failed for a reason other than the resource, so that the data cached
/// for it still stands (FR-DATA-05).
fn is_outage(error: &github::Error) -> bool {
    match error {
        github::Error::Unreachable(_)
        | github::Error::RateLimited { .. }
        | github::Error::Invalid(_) => true,
        github::Error::Status { status, .. } => *status >= 500,
        _ => false,
    }
}

/// Whether GitHub denied the credential the resource: it does not exist, or is not the
/// credential's to see (FR-ACC-07).
fn denies_access(error: &github::Error) -> bool {
    matches!(
        error,
        github::Error::NotFound
            | github::Error::Forbidden { .. }
            | github::Error::SsoRequired { .. }
    )
}

/// Whether an error is about the credential that met it, so that another credential may
/// fare differently: signed-in users each have their own rate limit, for example.
fn depends_on_credential(error: &github::Error) -> bool {
    matches!(
        error,
        github::Error::RateLimited { .. }
            | github::Error::BadCredentials
            | github::Error::Forbidden { .. }
            | github::Error::SsoRequired { .. }
    )
}

/// Whether GitHub marks anything in `data` as private or internal, as it does
/// repositories with `private` and `visibility`, so that it must stay out of the shared
/// cache (FR-DATA-04). serde_json parses at most 128 levels deep, which bounds the
/// recursion.
fn marks_private(data: &Value) -> bool {
    match data {
        Value::Array(items) => items.iter().any(marks_private),
        Value::Object(object) => {
            object.get("private") == Some(&Value::Bool(true))
                || object
                    .get("visibility")
                    .and_then(Value::as_str)
                    .is_some_and(|visibility| {
                        visibility.eq_ignore_ascii_case("private")
                            || visibility.eq_ignore_ascii_case("internal")
                    })
                || object.values().any(marks_private)
        }
        _ => false,
    }
}

/// Whether `data` is a public repository's: GitHub marks nothing in it private or internal,
/// and its `visibility`, if it tells one, is public.
fn is_public_repository(data: &Value) -> bool {
    !marks_private(data)
        && data
            .get("visibility")
            .and_then(Value::as_str)
            .is_none_or(|visibility| visibility.eq_ignore_ascii_case("public"))
}

/// Removes every `permissions` member, which GitHub fills in for the viewer, such as
/// whether they may push to a repository. What is left is the same for everyone, so the
/// shared cache holds only public information (FR-ACC-06).
fn strip_permissions(data: &mut Value) {
    match data {
        Value::Array(items) => items.iter_mut().for_each(strip_permissions),
        Value::Object(object) => {
            object.remove("permissions");
            object.values_mut().for_each(strip_permissions);
        }
        _ => {}
    }
}

/// Removes every `email` member, such as a commit's author's or an account's public
/// address, and every `verification` member, a commit's signature, whose `payload` is the
/// commit as Git stores it, addresses and all. No dashboard shows either, and BuhTig keeps
/// no email address (DR-01).
fn strip_emails(data: &mut Value) {
    match data {
        Value::Array(items) => items.iter_mut().for_each(strip_emails),
        Value::Object(object) => {
            object.remove("email");
            object.remove("verification");
            object.values_mut().for_each(strip_emails);
        }
        _ => {}
    }
}

/// How a resource that may not exist is stored.
fn optional_value(data: Option<Value>) -> Value {
    match data {
        Some(data) => serde_json::json!({ "found": true, "data": data }),
        None => serde_json::json!({ "found": false }),
    }
}

fn value_optional(value: Value) -> Option<Option<Value>> {
    let Value::Object(mut object) = value else {
        return None;
    };
    match object.get("found")?.as_bool()? {
        true => Some(Some(object.remove("data")?)),
        false => Some(None),
    }
}

/// How a list is stored.
fn list_value(list: List) -> Value {
    serde_json::json!({ "items": list.items, "truncated": list.truncated })
}

fn value_list(value: Value) -> Option<List> {
    let Value::Object(mut object) = value else {
        return None;
    };
    let truncated = object.get("truncated")?.as_bool()?;
    let Value::Array(items) = object.remove("items")? else {
        return None;
    };
    Some(List { items, truncated })
}

#[cfg(test)]
mod tests {
    use std::collections::HashSet;
    use std::future::Future;
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::time::{Duration, Instant};

    use axum::body::Bytes;
    use axum::http::header::{AUTHORIZATION, IF_NONE_MATCH};
    use axum::http::{HeaderMap, Request, Response};
    use sea_orm::ActiveModelTrait;
    use sea_orm::sea_query::prelude::chrono::DateTime;
    use serde_json::json;
    use tokio::task::JoinSet;
    use url::Url;

    use super::*;
    use crate::config::DatabaseConfig;
    use crate::db;
    use crate::entity::{credential, user};
    use crate::github::stub::{Stub, answer};
    use crate::github::{Sending, Transport};
    use crate::test_cluster::cluster;
    use crate::test_log::capture_log;

    /// `client-id:client-secret` in base64, which visitors' requests carry.
    const APP: &str = "Basic Y2xpZW50LWlkOmNsaWVudC1zZWNyZXQ=";

    const DASHBOARD: &str = "/owner/repo";

    /// `data` as a fetch stores it without a validator, with no round numbers passed.
    fn plain(data: &Value) -> Stored<'_> {
        Stored {
            data,
            etag: None,
            passed: Passed::default(),
        }
    }

    type Answer = dyn Fn(&Request<Bytes>) -> Result<Response<Bytes>, github::Error> + Send + Sync;

    /// A cache on a database of its own, in front of a stub GitHub that answers as the
    /// test says, with Alice and Bob as users who have each saved a PAT.
    struct Setup {
        cache: Arc<Cache>,
        db: DatabaseConnection,
        github: Arc<github::Client>,
        stub: Arc<Stub>,
        respond: Arc<Mutex<Box<Answer>>>,
        delay: Arc<AtomicU64>,
        alice: i64,
        bob: i64,
        /// Their PATs' rows.
        alice_pat: i64,
        bob_pat: i64,
    }

    /// Sends requests on to the stub after `delay` milliseconds, so that they overlap.
    struct Delayed {
        stub: Arc<Stub>,
        delay: Arc<AtomicU64>,
    }

    impl Transport for Delayed {
        fn send(&self, request: Request<Bytes>) -> Sending<'_> {
            let delay = Duration::from_millis(self.delay.load(Ordering::Relaxed));
            Box::pin(async move {
                tokio::time::sleep(delay).await;
                self.stub.send(request).await
            })
        }
    }

    async fn setup() -> Setup {
        let cluster = cluster();
        let database = cluster.create_database();
        let url = Url::parse(&cluster.url(&database)).unwrap();
        let db = db::connect(&DatabaseConfig {
            url: Secret::new(url),
            max_connections: 20,
        })
        .await
        .unwrap();
        db::migrate(&db).await.unwrap();
        let alice = add_user(&db, 1, "alice").await;
        let bob = add_user(&db, 2, "bob").await;
        let alice_pat = add_pat(&db, alice).await;
        let bob_pat = add_pat(&db, bob).await;

        let respond: Arc<Mutex<Box<Answer>>> =
            Arc::new(Mutex::new(Box::new(|_| answer(200, &[], "{}"))));
        let stub = Stub::new({
            let respond = respond.clone();
            move |request| (respond.lock().unwrap())(request)
        });
        let delay = Arc::new(AtomicU64::new(0));
        let transport = Delayed {
            stub: stub.clone(),
            delay: delay.clone(),
        };
        let github = Arc::new(github::Client::with_transport(
            Arc::new(transport),
            "client-id",
            &Secret::new("client-secret".to_owned()),
        ));
        Setup {
            cache: Arc::new(Cache::new(
                db.clone(),
                github.clone(),
                &config(15),
                &limits(30),
            )),
            db,
            github,
            stub,
            respond,
            delay,
            alice,
            bob,
            alice_pat,
            bob_pat,
        }
    }

    async fn add_user(db: &DatabaseConnection, github_id: i64, login: &str) -> i64 {
        user::ActiveModel {
            github_id: Set(github_id),
            login: Set(login.to_owned()),
            name: Set(None),
            avatar_url: Set(format!(
                "https://avatars.githubusercontent.com/u/{github_id}"
            )),
            created_at: Set(at(0)),
            last_sign_in_at: Set(at(0)),
            ..Default::default()
        }
        .insert(db)
        .await
        .unwrap()
        .id
    }

    /// Saves a PAT for the user `user_id`, as far as the cache needs: its row.
    async fn add_pat(db: &DatabaseConnection, user_id: i64) -> i64 {
        credential::ActiveModel {
            user_id: Set(user_id),
            kind: Set(credential::Kind::Pat),
            encrypted_value: Set(vec![1, 2, 3]),
            status: Set(Some(credential::PatStatus::Valid)),
            ..Default::default()
        }
        .insert(db)
        .await
        .unwrap()
        .id
    }

    impl Cache {
        /// [`Cache::get`] at `now`.
        async fn get_at(
            &self,
            viewer: &Viewer,
            dashboard: &str,
            path: &Path,
            now: DateTimeUtc,
        ) -> Result<Outcome<Value>, Error> {
            self.lookup(viewer, dashboard, Fetch::One(path), &move || now)
                .await
        }

        /// [`Cache::get_optional`] at `now`.
        async fn get_optional_at(
            &self,
            viewer: &Viewer,
            dashboard: &str,
            path: &Path,
            now: DateTimeUtc,
        ) -> Result<Outcome<Option<Value>>, Error> {
            self.optional(viewer, dashboard, path, &move || now).await
        }

        /// [`Cache::get_list`] at `now`.
        async fn get_list_at(
            &self,
            viewer: &Viewer,
            dashboard: &str,
            path: &Path,
            limit: usize,
            now: DateTimeUtc,
        ) -> Result<Outcome<List>, Error> {
            self.get_list_of_at(viewer, dashboard, path, limit, &[], now)
                .await
        }

        /// [`Cache::get_list_of`] at `now`.
        async fn get_list_of_at(
            &self,
            viewer: &Viewer,
            dashboard: &str,
            path: &Path,
            limit: usize,
            fields: &[&str],
            now: DateTimeUtc,
        ) -> Result<Outcome<List>, Error> {
            self.list(viewer, dashboard, path, limit, fields, &move || now)
                .await
        }

        /// [`Cache::get_count`] at `now`.
        async fn get_count_at(
            &self,
            viewer: &Viewer,
            dashboard: &str,
            path: &Path,
            now: DateTimeUtc,
        ) -> Result<Outcome<u64>, Error> {
            self.count(viewer, dashboard, path, &move || now).await
        }

        /// [`Cache::get_shaped`] at `now`.
        async fn get_shaped_at(
            &self,
            viewer: &Viewer,
            dashboard: &str,
            path: &Path,
            shape: Shape,
            now: DateTimeUtc,
        ) -> Result<Outcome<Value>, Error> {
            self.lookup(
                viewer,
                dashboard,
                Fetch::Shaped { path, shape },
                &move || now,
            )
            .await
        }

        /// [`Cache::get_report`] at `now`, of which [`WHOLE`] keeps all.
        async fn get_report_at(
            &self,
            viewer: &Viewer,
            path: &Path,
            pushed: Option<DateTimeUtc>,
            now: DateTimeUtc,
        ) -> Result<Outcome<Value>, Error> {
            let fetch = Fetch::Report {
                path,
                shape: WHOLE,
                pushed,
            };
            self.lookup(viewer, "/org", fetch, &move || now).await
        }

        /// [`Cache::fresh_shared`] at `now`.
        async fn fresh_shared_at(
            &self,
            dashboard: &str,
            path: &Path,
            now: DateTimeUtc,
        ) -> Option<Value> {
            let cached = self.shared(dashboard, path, &move || now).await.unwrap();
            cached.map(|cached| cached.data)
        }
    }

    /// Keeps all of a report.
    const WHOLE: Shape = Shape {
        name: "whole",
        keep: |data| data,
    };

    fn config(ttl_minutes: u64) -> CacheConfig {
        CacheConfig {
            ttl: Duration::from_secs(ttl_minutes * 60),
            retention: Duration::from_secs(30 * 24 * 60 * 60),
        }
    }

    fn limits(visitor_fetches_per_hour: u32) -> LimitsConfig {
        LimitsConfig {
            org_repositories: 1000,
            visitor_fetches_per_hour,
        }
    }

    impl Setup {
        /// Makes the stub answer each request with `respond`.
        fn answer(
            &self,
            respond: impl Fn(&Request<Bytes>) -> Result<Response<Bytes>, github::Error>
            + Send
            + Sync
            + 'static,
        ) {
            *self.respond.lock().unwrap() = Box::new(respond);
        }

        /// Makes GitHub take 200 ms to answer, so that requests overlap. The database
        /// connections they need are opened first: opening one takes long enough in a debug
        /// build that an overlap could be over before a request reads the cache.
        async fn overlap(&self) {
            self.delay.store(200, Ordering::Relaxed);
            let pool = self.db.get_postgres_connection_pool();
            let mut connections = Vec::new();
            for _ in 0..12 {
                connections.push(pool.acquire().await.unwrap());
            }
        }

        /// Waits for a request spawned before to lead a fetch, so that the next one waits
        /// for it. How long a spawned request takes to start varies with the load on the
        /// machine.
        async fn leading(&self) {
            let deadline = Instant::now() + Duration::from_secs(10);
            while self.cache.flights().is_empty() {
                assert!(Instant::now() < deadline, "no request leads a fetch");
                tokio::time::sleep(Duration::from_millis(1)).await;
            }
        }

        fn alice(&self) -> Viewer {
            Viewer::TokenUser {
                user_id: self.alice,
                credential_id: self.alice_pat,
                pat: Secret::new("pat-alice".to_owned()),
                sign_in: Secret::new("sign-in-alice".to_owned()),
            }
        }

        fn bob(&self) -> Viewer {
            Viewer::TokenUser {
                user_id: self.bob,
                credential_id: self.bob_pat,
                pat: Secret::new("pat-bob".to_owned()),
                sign_in: Secret::new("sign-in-bob".to_owned()),
            }
        }

        async fn get(
            &self,
            viewer: &Viewer,
            path: &Path,
            now: DateTimeUtc,
        ) -> Result<Outcome<Value>, Error> {
            self.cache.get_at(viewer, DASHBOARD, path, now).await
        }

        /// A `get` that can be spawned, at the real time.
        fn spawn_get(
            &self,
            viewer: Viewer,
            path: &Path,
        ) -> impl Future<Output = Result<Outcome<Value>, Error>> + Send + 'static {
            let cache = self.cache.clone();
            let path = path.clone();
            async move { cache.get(&viewer, DASHBOARD, &path).await }
        }

        /// The `Authorization` of every request GitHub got.
        fn sent(&self) -> Vec<String> {
            self.stub
                .requests()
                .iter()
                .map(|(_, headers)| {
                    sent_header(headers, AUTHORIZATION)
                        .unwrap_or_default()
                        .to_owned()
                })
                .collect()
        }

        async fn rows(&self) -> Vec<cache_entry::Model> {
            cache_entry::Entity::find()
                .order_by_asc(cache_entry::Column::Id)
                .all(&self.db)
                .await
                .unwrap()
        }
    }

    /// A user signed in with `token`, who is not in the database: no test of the cache
    /// needs their row, but that of what a rejected token does to their sessions.
    fn signed_in(token: &str) -> Viewer {
        Viewer::SignedIn {
            user_id: 0,
            sign_in: Secret::new(token.to_owned()),
        }
    }

    /// A visitor who reaches BuhTig directly from a public address.
    fn visitor() -> Viewer {
        visitor_from("203.0.113.1")
    }

    fn visitor_from(address: &str) -> Viewer {
        Viewer::Visitor(Visitor::of(address.parse().unwrap(), &HeaderMap::new()))
    }

    fn path(segments: &[&str]) -> Path {
        Path::new(segments.iter().copied()).unwrap()
    }

    /// `minutes` after a fixed time.
    fn at(minutes: i64) -> DateTimeUtc {
        "2026-10-21T12:00:00Z".parse::<DateTimeUtc>().unwrap() + TimeDelta::minutes(minutes)
    }

    fn header(
        request: &Request<Bytes>,
        name: impl axum::http::header::AsHeaderName,
    ) -> Option<&str> {
        request.headers().get(name)?.to_str().ok()
    }

    fn sent_header(
        headers: &HeaderMap,
        name: impl axum::http::header::AsHeaderName,
    ) -> Option<&str> {
        headers.get(name)?.to_str().ok()
    }

    fn data<T: fmt::Debug>(result: Result<Outcome<T>, Error>) -> Cached<T> {
        match result {
            Ok(Outcome::Data(cached)) => cached,
            other => panic!("no data: {other:?}"),
        }
    }

    fn github_error<T: fmt::Debug>(result: Result<Outcome<T>, Error>) -> github::Error {
        match result {
            Err(Error::GitHub(error)) => error,
            other => panic!("no GitHub error: {other:?}"),
        }
    }

    fn held<T: fmt::Debug>(result: Result<Outcome<T>, Error>) -> Held {
        match result {
            Err(Error::Held(held)) => held,
            other => panic!("not held: {other:?}"),
        }
    }

    /// A primary rate limit that resets in an hour, and when that is.
    fn rate_limited() -> (
        impl Fn(&Request<Bytes>) -> Result<Response<Bytes>, github::Error>,
        DateTimeUtc,
    ) {
        let seconds = (ChronoUtc::now() + TimeDelta::hours(1)).timestamp();
        let reset = seconds.to_string();
        let respond = move |_: &Request<Bytes>| {
            answer(
                403,
                &[
                    ("x-ratelimit-limit", "5000"),
                    ("x-ratelimit-remaining", "0"),
                    ("x-ratelimit-reset", &reset),
                ],
                r#"{"message":"API rate limit exceeded"}"#,
            )
        };
        (respond, DateTime::from_timestamp(seconds, 0).unwrap())
    }

    #[test]
    fn the_time_of_fetching_is_told_as_javascript_writes_it() {
        let cached = |fetched_at| Cached {
            data: (),
            fetched_at,
            stale: None,
            passed: Passed::default(),
        };
        assert_eq!(cached(at(3)).fetched_at_iso(), "2026-10-21T12:03:00.000Z");
        let precise = at(0) + TimeDelta::nanoseconds(123_456_789);
        assert_eq!(cached(precise).fetched_at_iso(), "2026-10-21T12:00:00.123Z");
    }

    #[tokio::test]
    async fn fresh_data_is_served_without_asking_github_and_then_revalidated() {
        let setup = setup().await;
        let repo = path(&["repos", "owner", "repo"]);
        setup.answer(|request| match header(request, IF_NONE_MATCH) {
            Some(r#"W/"v1""#) => answer(304, &[], ""),
            _ => answer(200, &[("etag", r#"W/"v1""#)], r#"{"stars":1}"#),
        });
        let first = data(setup.get(&visitor(), &repo, at(0)).await);
        assert_eq!(
            first,
            Cached {
                data: json!({"stars": 1}),
                fetched_at: at(0),
                stale: None,
                passed: Passed::default(),
            }
        );

        // Within the TTL.
        assert_eq!(data(setup.get(&visitor(), &repo, at(14)).await), first);
        assert_eq!(setup.stub.requests().len(), 1);

        // After it, conditionally: GitHub confirms the data.
        let confirmed = data(setup.get(&visitor(), &repo, at(16)).await);
        assert_eq!(
            (confirmed.data, confirmed.fetched_at),
            (json!({"stars": 1}), at(16))
        );
        let requests = setup.stub.requests();
        assert_eq!(
            sent_header(&requests[1].1, IF_NONE_MATCH),
            Some(r#"W/"v1""#)
        );
        let rows = setup.rows().await;
        assert_eq!((rows[0].fetched_at, rows[0].expires_at), (at(16), at(31)));

        // Or GitHub has new data, which replaces the old.
        setup.answer(|_| answer(200, &[("etag", r#"W/"v2""#)], r#"{"stars":2}"#));
        let changed = data(setup.get(&visitor(), &repo, at(32)).await);
        assert_eq!(changed.data, json!({"stars": 2}));
        let rows = setup.rows().await;
        assert_eq!(rows.len(), 1);
        assert_eq!(
            (rows[0].data.clone(), rows[0].etag.as_deref()),
            (json!({"stars": 2}), Some(r#"W/"v2""#))
        );

        // A shorter TTL applies to what is already stored.
        let shorter = Cache::new(
            setup.db.clone(),
            setup.github.clone(),
            &config(5),
            &limits(30),
        );
        let refetched = data(shorter.get_at(&visitor(), DASHBOARD, &repo, at(38)).await);
        assert_eq!(refetched.fetched_at, at(38));
        assert_eq!(setup.stub.requests().len(), 4);
    }

    /// FR-STRK-08: what a fetch saw a figure pass, which an earlier fetch saw below it, is
    /// kept with the entry, through fetches that GitHub confirms unchanged, and is never
    /// passed twice.
    #[tokio::test]
    async fn the_round_numbers_that_figures_pass_are_kept_with_them() {
        let setup = setup().await;
        let repo = path(&["repos", "owner", "repo"]);
        let stars = Arc::new(AtomicU64::new(990));
        let answered = stars.clone();
        setup.answer(move |request| {
            let stars = answered.load(Ordering::Relaxed).to_string();
            match header(request, IF_NONE_MATCH) {
                Some(etag) if etag == stars => answer(304, &[], ""),
                _ => answer(
                    200,
                    &[("etag", &stars)],
                    &format!(r#"{{"stargazers_count":{stars},"forks_count":7}}"#),
                ),
            }
        });
        let kept = |round: u64, minutes: i64| {
            Passed::read(Some(&json!({
                "stars": { "round": round, "at": at(minutes).to_rfc3339() },
            })))
        };

        // The first fetch sees nothing passed: it saw the stars below no round number.
        let first = data(setup.get(&visitor(), &repo, at(0)).await);
        assert_eq!(first.passed, Passed::default());
        assert_eq!(setup.rows().await[0].passed, None);

        stars.store(1_020, Ordering::Relaxed);
        let passed = data(setup.get(&visitor(), &repo, at(16)).await);
        assert_eq!(passed.passed, kept(1000, 16));
        assert_eq!(
            setup.rows().await[0].passed,
            Some(json!({ "stars": { "round": 1000, "at": "2026-10-21T12:16:00.000Z" } }))
        );

        // GitHub confirms it unchanged: what was kept stays.
        let confirmed = data(setup.get(&visitor(), &repo, at(32)).await);
        assert_eq!(
            (confirmed.fetched_at, confirmed.passed),
            (at(32), kept(1000, 16))
        );

        // Below it and past it again, it is not passed anew.
        stars.store(999, Ordering::Relaxed);
        data(setup.get(&visitor(), &repo, at(48)).await);
        stars.store(1_001, Ordering::Relaxed);
        let again = data(setup.get(&visitor(), &repo, at(64)).await);
        assert_eq!(again.passed, kept(1000, 16));
        assert_eq!(
            setup
                .cache
                .stored_shared(&repo)
                .await
                .unwrap()
                .unwrap()
                .passed,
            kept(1000, 16)
        );

        // What has no such figures keeps none.
        let languages = path(&["repos", "owner", "repo", "languages"]);
        setup.answer(|_| answer(200, &[], r#"{"Rust":100}"#));
        data(setup.get(&visitor(), &languages, at(64)).await);
        data(setup.get(&visitor(), &languages, at(80)).await);
        assert_eq!(setup.rows().await[1].passed, None);
    }

    #[tokio::test]
    async fn data_fetched_without_a_pat_is_shared_and_holds_no_permissions() {
        let setup = setup().await;
        let repo = path(&["repos", "owner", "repo"]);
        setup.answer(|_| {
            answer(
                200,
                &[],
                r#"{"full_name":"owner/repo","private":false,"owner":{"login":"owner"},"permissions":{"admin":true,"push":true}}"#,
            )
        });
        let public =
            json!({"full_name": "owner/repo", "private": false, "owner": {"login": "owner"}});

        let shared = data(setup.get(&visitor(), &repo, at(0)).await);
        assert_eq!(shared.data, public);
        let rows = setup.rows().await;
        assert_eq!(
            (
                rows[0].scope.as_str(),
                rows[0].resource_key.as_str(),
                rows[0].user_id
            ),
            ("shared", "/repos/owner/repo", None)
        );
        assert_eq!(rows[0].data, public);

        // A signed-in user is served the shared data.
        assert_eq!(
            data(setup.get(&signed_in("sign-in-bob"), &repo, at(1)).await),
            shared
        );
        assert_eq!(setup.sent(), [APP]);

        // A token user is not: they fetch with their PAT into their own scope, which keeps
        // what GitHub says about them.
        let alice = data(setup.get(&setup.alice(), &repo, at(1)).await);
        assert_eq!(
            alice.data["permissions"],
            json!({"admin": true, "push": true})
        );
        assert_eq!(setup.sent(), [APP, "Bearer pat-alice"]);
        let rows = setup.rows().await;
        assert_eq!(
            (rows[1].scope.clone(), rows[1].user_id),
            (format!("user:{}", setup.alice), Some(setup.alice))
        );
        assert_eq!(rows[1].data, alice.data);

        // A signed-in user's fetch is shared too, and a visitor is served from it.
        let other = path(&["repos", "owner", "other"]);
        let fetched = data(setup.get(&signed_in("sign-in-bob"), &other, at(1)).await);
        assert_eq!(fetched.data, public);
        assert_eq!(data(setup.get(&visitor(), &other, at(2)).await), fetched);
        assert_eq!(
            setup.sent(),
            [APP, "Bearer pat-alice", "Bearer sign-in-bob"]
        );
        assert_eq!(setup.rows().await[2].scope, "shared");
    }

    #[tokio::test]
    async fn no_email_address_is_cached_or_served() {
        let setup = setup().await;
        setup.answer(|request| match request.uri().path() {
            "/repos/owner/repo/commits" => answer(
                200,
                &[],
                r#"[{"sha":"abc","author":{"login":"mona"},
                     "commit":{"message":"Fix",
                               "author":{"name":"Mona","email":"mona@example.com","date":"2026-10-26T12:00:00Z"},
                               "committer":{"name":"GitHub","email":"noreply@github.com","date":"2026-10-26T12:00:00Z"},
                               "verification":{"verified":true,"signature":"sig","payload":"tree 1\nauthor Mona <mona@example.com> 1\n"}}}]"#,
            ),
            _ => answer(
                200,
                &[],
                r#"{"login":"mona","type":"User","email":"mona@example.com"}"#,
            ),
        });
        let commits = path(&["repos", "owner", "repo", "commits"]);
        let user = path(&["users", "mona"]);
        let stripped = json!({
            "sha": "abc",
            "author": {"login": "mona"},
            "commit": {
                "message": "Fix",
                "author": {"name": "Mona", "date": "2026-10-26T12:00:00Z"},
                "committer": {"name": "GitHub", "date": "2026-10-26T12:00:00Z"},
            },
        });

        // Neither in the shared cache nor in a token user's own.
        for viewer in [visitor(), setup.alice()] {
            let list = data(
                setup
                    .cache
                    .get_list_at(&viewer, DASHBOARD, &commits, 10, at(0))
                    .await,
            );
            assert_eq!(list.data.items, std::slice::from_ref(&stripped));
            let account = data(setup.cache.get_at(&viewer, "/mona", &user, at(0)).await);
            assert_eq!(account.data, json!({"login": "mona", "type": "User"}));
        }
        let rows = setup.rows().await;
        assert_eq!(rows.len(), 4);
        for row in rows {
            assert!(!row.data.to_string().contains('@'), "{}", row.data);
        }
    }

    #[tokio::test]
    async fn data_fetched_with_a_pat_is_served_only_to_its_user() {
        // AC-03, FR-ACC-06.
        let setup = setup().await;
        let secret = path(&["repos", "owner", "secret"]);
        setup.answer(|request| match header(request, AUTHORIZATION) {
            Some("Bearer pat-alice") => {
                answer(200, &[], r#"{"full_name":"owner/secret","private":true}"#)
            }
            _ => answer(404, &[], r#"{"message":"Not Found"}"#),
        });
        let alice = data(setup.get(&setup.alice(), &secret, at(0)).await);
        assert_eq!(
            alice.data,
            json!({"full_name": "owner/secret", "private": true})
        );

        // Everyone else asks GitHub with their own credential, and is told it is not there.
        for viewer in [visitor(), signed_in("sign-in-bob"), setup.bob()] {
            assert_eq!(
                github_error(setup.get(&viewer, &secret, at(1)).await),
                github::Error::NotFound,
                "{viewer:?}"
            );
        }
        assert_eq!(
            setup.sent(),
            [
                "Bearer pat-alice",
                APP,
                "Bearer sign-in-bob",
                "Bearer pat-bob"
            ]
        );

        // Alice is still served from her own cache.
        assert_eq!(data(setup.get(&setup.alice(), &secret, at(2)).await), alice);
        assert_eq!(setup.stub.requests().len(), 4);
        let rows = setup.rows().await;
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].scope, format!("user:{}", setup.alice));
    }

    #[tokio::test]
    async fn data_marked_private_is_neither_cached_nor_served_without_a_pat() {
        let setup = setup().await;
        setup.answer(|request| match request.uri().path() {
            "/repos/owner/private" => answer(200, &[], r#"{"name":"private","private":true}"#),
            "/repos/owner/fork" => answer(
                200,
                &[],
                r#"{"name":"fork","private":false,"source":{"name":"upstream","private":true}}"#,
            ),
            _ => answer(
                200,
                &[],
                r#"[{"name":"a","visibility":"public"},{"name":"b","visibility":"internal"}]"#,
            ),
        });
        let (log, _guard) = capture_log();

        for name in ["private", "fork"] {
            let repo = path(&["repos", "owner", name]);
            for viewer in [visitor(), signed_in("sign-in-bob")] {
                // Though GitHub gave it for this viewer's own credential, only token users
                // see it (FR-ACC-04).
                assert_eq!(
                    github_error(setup.get(&viewer, &repo, at(0)).await),
                    github::Error::NotFound,
                    "{name} {viewer:?}"
                );
            }
        }
        let repos = path(&["orgs", "org", "repos"]);
        for viewer in [visitor(), signed_in("sign-in-bob")] {
            assert_eq!(
                github_error(
                    setup
                        .cache
                        .get_list_at(&viewer, "/org", &repos, 10, at(0))
                        .await
                ),
                github::Error::NotFound,
                "{viewer:?}"
            );
        }

        assert!(setup.rows().await.is_empty());
        assert_eq!(
            setup.stub.requests().len(),
            6,
            "each viewer had to ask GitHub"
        );
        let log = String::from_utf8(log.lock().unwrap().clone()).unwrap();
        assert_eq!(
            log.matches("marked private or internal").count(),
            6,
            "{log}"
        );

        // Fetched with a PAT, it is cached for that user.
        let private = path(&["repos", "owner", "private"]);
        data(setup.get(&setup.alice(), &private, at(0)).await);
        let rows = setup.rows().await;
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].scope, format!("user:{}", setup.alice));

        // What was cached while it was public goes once GitHub marks it private.
        let turned = path(&["repos", "owner", "turned"]);
        setup.answer(|_| answer(200, &[], r#"{"name":"turned","private":false}"#));
        data(setup.get(&visitor(), &turned, at(0)).await);
        assert_eq!(setup.rows().await.len(), 2);
        setup.answer(|_| answer(200, &[], r#"{"name":"turned","private":true}"#));
        assert_eq!(
            github_error(setup.get(&visitor(), &turned, at(16)).await),
            github::Error::NotFound
        );
        assert_eq!(setup.rows().await, rows);
    }

    #[tokio::test]
    async fn when_github_fails_the_latest_data_is_served_with_its_age() {
        let setup = setup().await;
        let repo = path(&["repos", "owner", "repo"]);
        setup.answer(|_| answer(200, &[("etag", "e")], r#"{"stars":1}"#));
        data(setup.get(&visitor(), &repo, at(0)).await);
        let stale = |error| Cached {
            data: json!({"stars": 1}),
            fetched_at: at(0),
            stale: Some(Stale::GitHub(error)),
            passed: Passed::default(),
        };

        // AC-09.
        setup.answer(|_| Err(github::Error::Unreachable("connection refused".to_owned())));
        assert_eq!(
            data(setup.get(&visitor(), &repo, at(16)).await),
            stale(github::Error::Unreachable("connection refused".to_owned()))
        );
        setup.answer(|_| answer(200, &[], "not json"));
        assert_eq!(
            data(setup.get(&visitor(), &repo, at(16)).await),
            stale(github::Error::Invalid("the body is not JSON".to_owned()))
        );
        setup.answer(|_| answer(502, &[], "<html>Bad gateway</html>"));
        assert_eq!(
            data(setup.get(&visitor(), &repo, at(17)).await),
            stale(github::Error::Status {
                status: 502,
                message: None
            })
        );
        let (respond, until) = rate_limited();
        setup.answer(respond);
        assert_eq!(
            data(setup.get(&visitor(), &repo, at(18)).await),
            stale(github::Error::RateLimited { until })
        );

        // With nothing cached, the error says when the rate limit lifts.
        let other = path(&["repos", "owner", "other"]);
        assert_eq!(
            github_error(setup.get(&signed_in("sign-in-bob"), &other, at(19)).await),
            github::Error::RateLimited { until }
        );
        // A visitor is not let ask, since nothing of visitors' rate limit remains.
        assert_eq!(
            held(setup.get(&visitor(), &other, at(19)).await),
            Held::Reserve { until }
        );
        assert_eq!(setup.stub.requests().len(), 6);
        let rows = setup.rows().await;
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].fetched_at, at(0));
    }

    /// FR-ACC-07: a token user who loses access to a private repository on GitHub loses it
    /// in BuhTig too, once what was cached for them is no longer fresh.
    #[tokio::test]
    async fn lost_access_takes_effect_within_one_ttl() {
        let setup = setup().await;
        let secret = path(&["repos", "owner", "secret"]);
        setup.answer(|_| answer(200, &[], r#"{"full_name":"owner/secret","private":true}"#));
        data(setup.get(&setup.alice(), &secret, at(0)).await);

        // Alice is removed from the repository on GitHub.
        setup.answer(|_| answer(404, &[], r#"{"message":"Not Found"}"#));
        // While it is fresh, what was cached is served.
        data(setup.get(&setup.alice(), &secret, at(14)).await);
        assert_eq!(setup.stub.requests().len(), 1);
        // Then GitHub is asked, and what was cached goes.
        assert_eq!(
            github_error(setup.get(&setup.alice(), &secret, at(16)).await),
            github::Error::NotFound
        );
        assert!(setup.rows().await.is_empty());
        // Not even an outage brings it back.
        setup.answer(|_| Err(github::Error::Unreachable("connection refused".to_owned())));
        assert!(matches!(
            github_error(setup.get(&setup.alice(), &secret, at(17)).await),
            github::Error::Unreachable(_)
        ));
    }

    #[tokio::test]
    async fn lost_access_deletes_the_entry_and_a_rejected_token_keeps_it() {
        let setup = setup().await;
        let repo = path(&["repos", "owner", "repo"]);
        setup.answer(|_| answer(200, &[], r#"{"stars":1}"#));
        data(setup.get(&visitor(), &repo, at(0)).await);
        data(setup.get(&setup.alice(), &repo, at(0)).await);

        // A rejected token says nothing about the repository, and one user's 403 is
        // about that user's credential.
        setup.answer(|request| match header(request, AUTHORIZATION) {
            Some("Bearer revoked") => answer(401, &[], r#"{"message":"Bad credentials"}"#),
            Some("Bearer blocked") => answer(403, &[], r#"{"message":"Forbidden"}"#),
            Some("Bearer pat-alice") => answer(
                403,
                &[(
                    "x-github-sso",
                    "required; url=https://github.com/orgs/owner/sso",
                )],
                "",
            ),
            _ => answer(404, &[], r#"{"message":"Not Found"}"#),
        });
        assert_eq!(
            github_error(setup.get(&signed_in("revoked"), &repo, at(16)).await),
            github::Error::BadCredentials
        );
        assert!(matches!(
            github_error(setup.get(&signed_in("blocked"), &repo, at(16)).await),
            github::Error::Forbidden { .. }
        ));
        assert_eq!(setup.rows().await.len(), 2);

        // The repository went private: it is gone from the shared cache, and not served
        // from it even while GitHub is down.
        assert_eq!(
            github_error(setup.get(&visitor(), &repo, at(17)).await),
            github::Error::NotFound
        );
        assert!(matches!(
            github_error(setup.get(&setup.alice(), &repo, at(17)).await),
            github::Error::SsoRequired { .. }
        ));
        assert!(setup.rows().await.is_empty());
        setup.answer(|_| Err(github::Error::Unreachable("connection refused".to_owned())));
        assert!(matches!(
            github_error(setup.get(&visitor(), &repo, at(18)).await),
            github::Error::Unreachable(_)
        ));
    }

    #[tokio::test]
    async fn a_rejected_pat_is_marked_invalid_and_the_sign_in_credential_takes_over() {
        let setup = setup().await;
        let repo = path(&["repos", "owner", "repo"]);
        // What Alice's PAT fetched while GitHub took it.
        setup.answer(|_| {
            answer(
                200,
                &[],
                r#"{"full_name": "owner/secret", "private": true}"#,
            )
        });
        data(
            setup
                .get(&setup.alice(), &path(&["repos", "owner", "secret"]), at(0))
                .await,
        );
        data(setup.get(&setup.bob(), &repo, at(0)).await);
        assert_eq!(setup.rows().await.len(), 2);

        // GitHub no longer takes it: the same request gets what her sign-in credential does.
        setup.answer(|request| match header(request, AUTHORIZATION) {
            Some("Bearer pat-alice") => answer(401, &[], r#"{"message":"Bad credentials"}"#),
            _ => answer(200, &[], r#"{"full_name": "owner/repo", "private": false}"#),
        });
        let (log, _guard) = capture_log();
        let public = data(setup.get(&setup.alice(), &repo, at(1)).await);
        assert_eq!(public.data["full_name"], "owner/repo");
        assert_eq!(
            setup.sent()[2..],
            ["Bearer pat-alice", "Bearer sign-in-alice"]
        );
        let log = String::from_utf8(log.lock().unwrap().clone()).unwrap();
        assert!(
            log.contains("GitHub rejected a personal access token"),
            "{log}"
        );

        // Her PAT is marked invalid, and what it fetched is gone. What she got instead went
        // to the shared cache. Bob's PAT and private cache are as they were.
        let statuses: Vec<_> = credential::Entity::find()
            .order_by_asc(credential::Column::UserId)
            .all(&setup.db)
            .await
            .unwrap()
            .into_iter()
            .map(|pat| (pat.id, pat.status))
            .collect();
        assert_eq!(
            statuses,
            [
                (setup.alice_pat, Some(credential::PatStatus::Invalid)),
                (setup.bob_pat, Some(credential::PatStatus::Valid))
            ]
        );
        let rows: Vec<_> = setup
            .rows()
            .await
            .into_iter()
            .map(|row| (row.scope, row.credential_id))
            .collect();
        assert_eq!(
            rows,
            [
                (Scope::User(setup.bob).key(), Some(setup.bob_pat)),
                (Scope::Shared.key(), None)
            ]
        );
    }

    #[tokio::test]
    async fn a_rejected_sign_in_signs_the_user_out_everywhere() {
        use crate::entity::session;

        let setup = setup().await;
        for user_id in [setup.bob, setup.alice] {
            credential::ActiveModel {
                user_id: Set(user_id),
                kind: Set(credential::Kind::SignIn),
                encrypted_value: Set(vec![1, 2, 3]),
                ..Default::default()
            }
            .insert(&setup.db)
            .await
            .unwrap();
        }
        for (id, user_id) in [(1, setup.bob), (2, setup.bob), (3, setup.alice)] {
            session::ActiveModel {
                id_hash: Set(vec![id]),
                user_id: Set(user_id),
                created_at: Set(at(0)),
                last_used_at: Set(at(0)),
                expires_at: Set(at(60)),
            }
            .insert(&setup.db)
            .await
            .unwrap();
        }
        setup.answer(|request| match header(request, AUTHORIZATION) {
            Some("Bearer revoked") => answer(401, &[], r#"{"message":"Bad credentials"}"#),
            _ => answer(200, &[], "{}"),
        });
        let bob = Viewer::SignedIn {
            user_id: setup.bob,
            sign_in: Secret::new("revoked".to_owned()),
        };
        assert_eq!(
            github_error(
                setup
                    .get(&bob, &path(&["repos", "owner", "repo"]), at(1))
                    .await
            ),
            github::Error::BadCredentials
        );

        // Bob's sessions and sign-in credential are gone, and his PAT stays for when he signs
        // in again. Alice is still signed in.
        let sessions: Vec<_> = session::Entity::find()
            .all(&setup.db)
            .await
            .unwrap()
            .into_iter()
            .map(|session| (session.id_hash, session.user_id))
            .collect();
        assert_eq!(sessions, [(vec![3], setup.alice)]);
        let mut credentials: Vec<_> = credential::Entity::find()
            .all(&setup.db)
            .await
            .unwrap()
            .into_iter()
            .map(|credential| (credential.user_id, credential.kind))
            .collect();
        credentials.sort_by_key(|(user_id, kind)| (*user_id, *kind == credential::Kind::SignIn));
        assert_eq!(
            credentials,
            [
                (setup.alice, credential::Kind::Pat),
                (setup.alice, credential::Kind::SignIn),
                (setup.bob, credential::Kind::Pat)
            ]
        );
    }

    #[tokio::test]
    async fn statistics_being_computed_are_not_cached() {
        let setup = setup().await;
        setup.answer(|_| answer(202, &[], "{}"));
        let stats = path(&["repos", "owner", "repo", "stats", "commit_activity"]);
        assert_eq!(
            setup.get(&visitor(), &stats, at(0)).await.unwrap(),
            Outcome::Computing
        );
        assert!(setup.rows().await.is_empty());
    }

    #[tokio::test]
    async fn concurrent_misses_in_one_scope_make_one_request() {
        let setup = setup().await;
        setup.overlap().await;
        setup.answer(|_| answer(200, &[], r#"{"stars":1}"#));
        let repo = path(&["repos", "owner", "repo"]);

        let mut gets = JoinSet::new();
        for _ in 0..10 {
            gets.spawn(setup.spawn_get(visitor(), &repo));
        }
        for result in gets.join_all().await {
            assert_eq!(data(result).data, json!({"stars": 1}));
        }
        assert_eq!(setup.sent(), [APP]);

        // Other scopes and other keys are fetched on their own.
        let other = path(&["repos", "owner", "other"]);
        let third = path(&["repos", "owner", "third"]);
        let mut gets = JoinSet::new();
        gets.spawn(setup.spawn_get(visitor(), &other));
        gets.spawn(setup.spawn_get(setup.alice(), &other));
        gets.spawn(setup.spawn_get(visitor(), &third));
        for result in gets.join_all().await {
            data(result);
        }
        assert_eq!(setup.stub.requests().len(), 4);
        assert!(setup.cache.flights().is_empty());
    }

    #[tokio::test]
    async fn waiting_requests_share_an_outage_but_not_a_rate_limit() {
        let setup = setup().await;
        setup.overlap().await;

        // GitHub is down for everyone.
        setup.answer(|_| Err(github::Error::Unreachable("connection refused".to_owned())));
        let repo = path(&["repos", "owner", "repo"]);
        let leader = tokio::spawn(setup.spawn_get(visitor(), &repo));
        setup.leading().await;
        let follower = setup
            .cache
            .get(&signed_in("sign-in-b"), DASHBOARD, &repo)
            .await;
        for result in [leader.await.unwrap(), follower] {
            assert!(matches!(
                github_error(result),
                github::Error::Unreachable(_)
            ));
        }
        assert_eq!(setup.sent(), [APP]);

        // A rate limit is the leader's own: the follower asks with its own token.
        let (rate_limited, _) = rate_limited();
        setup.answer(move |request| match header(request, AUTHORIZATION) {
            Some("Bearer sign-in-a") => rate_limited(request),
            _ => answer(200, &[], r#"{"stars":1}"#),
        });
        let other = path(&["repos", "owner", "other"]);
        let leader = tokio::spawn(setup.spawn_get(signed_in("sign-in-a"), &other));
        setup.leading().await;
        let follower = setup
            .cache
            .get(&signed_in("sign-in-b"), DASHBOARD, &other)
            .await;
        assert!(matches!(
            github_error(leader.await.unwrap()),
            github::Error::RateLimited { .. }
        ));
        assert_eq!(data(follower).data, json!({"stars": 1}));
        assert_eq!(setup.sent(), [APP, "Bearer sign-in-a", "Bearer sign-in-b"]);
        assert!(setup.cache.flights().is_empty());
    }

    #[tokio::test]
    async fn data_marked_private_is_not_handed_to_waiting_requests() {
        let setup = setup().await;
        setup.overlap().await;
        setup.answer(|request| match header(request, AUTHORIZATION) {
            Some("Bearer sign-in-a") => answer(200, &[], r#"{"name":"secret","private":true}"#),
            _ => answer(404, &[], r#"{"message":"Not Found"}"#),
        });
        let repo = path(&["repos", "owner", "secret"]);
        let leader = tokio::spawn(setup.spawn_get(signed_in("sign-in-a"), &repo));
        setup.leading().await;
        let follower = setup.cache.get(&visitor(), DASHBOARD, &repo).await;
        assert_eq!(github_error(leader.await.unwrap()), github::Error::NotFound);
        assert_eq!(github_error(follower), github::Error::NotFound);
        // The follower asked GitHub for itself.
        assert_eq!(setup.sent(), ["Bearer sign-in-a", APP]);
    }

    #[tokio::test]
    async fn a_cancelled_fetch_hands_over_to_a_waiting_request() {
        let setup = setup().await;
        setup.overlap().await;
        setup.answer(|_| answer(200, &[], r#"{"stars":1}"#));
        let repo = path(&["repos", "owner", "repo"]);

        let leader = tokio::spawn(tokio::time::timeout(
            Duration::from_millis(100),
            setup.spawn_get(visitor(), &repo),
        ));
        tokio::time::sleep(Duration::from_millis(50)).await;
        let follower = setup.cache.get(&visitor(), DASHBOARD, &repo).await;
        assert!(
            leader.await.unwrap().is_err(),
            "the leader was not cancelled"
        );
        assert_eq!(data(follower).data, json!({"stars": 1}));
        assert_eq!(setup.stub.requests().len(), 1);
        assert!(setup.cache.flights().is_empty());
    }

    #[tokio::test]
    async fn signed_in_users_may_refresh_a_dashboard_once_a_minute() {
        let setup = setup().await;
        let cache = &setup.cache;
        let repo = path(&["repos", "owner", "repo"]);
        setup.answer(|request| match header(request, IF_NONE_MATCH) {
            Some("e") => answer(304, &[], ""),
            _ => answer(200, &[("etag", "e")], r#"{"stars":1}"#),
        });
        assert_eq!(
            cache.refresh_at(&visitor(), DASHBOARD, at(0)),
            Err(Refused::SignInRequired)
        );
        data(setup.get(&visitor(), &repo, at(0)).await);
        data(setup.get(&setup.alice(), &repo, at(0)).await);

        // The shared data is asked for again, conditionally, though it is fresh. Alice's
        // own is not.
        assert_eq!(
            cache.refresh_at(&signed_in("sign-in-bob"), "/Owner/Repo", at(1)),
            Ok(())
        );
        assert_eq!(
            data(setup.get(&visitor(), &repo, at(1)).await).fetched_at,
            at(1)
        );
        assert_eq!(
            data(setup.get(&setup.alice(), &repo, at(1)).await).fetched_at,
            at(0)
        );
        assert_eq!(setup.sent(), [APP, "Bearer pat-alice", APP]);
        assert_eq!(
            sent_header(&setup.stub.requests()[2].1, IF_NONE_MATCH),
            Some("e")
        );
        data(setup.get(&visitor(), &repo, at(1)).await);
        assert_eq!(setup.stub.requests().len(), 3, "refreshed once");

        // Not again within the minute, by anyone in that scope.
        let half = at(1) + TimeDelta::seconds(30);
        assert_eq!(
            cache.refresh_at(&signed_in("sign-in-carol"), DASHBOARD, half),
            Err(Refused::TooSoon { until: at(2) })
        );

        // Alice's scope is refreshed on its own.
        assert_eq!(cache.refresh_at(&setup.alice(), DASHBOARD, half), Ok(()));
        assert_eq!(
            data(setup.get(&setup.alice(), &repo, half).await).fetched_at,
            half
        );
        assert_eq!(setup.sent()[3], "Bearer pat-alice");

        assert_eq!(
            cache.refresh_at(&signed_in("sign-in-bob"), DASHBOARD, at(2)),
            Ok(())
        );
    }

    /// GitHub, which makes a report at once, of `{"packages":[]}`.
    fn reports(request: &Request<Bytes>) -> Result<Response<Bytes>, github::Error> {
        const FILE: &str = "https://account.blob.core.windows.net/1";
        match request.uri().path() {
            path if path.ends_with("/generate-report") => {
                answer(201, &[], r#"{"sbom_url":"https://api.github.com/report"}"#)
            }
            "/report" => answer(302, &[("location", FILE)], ""),
            _ => answer(200, &[], r#"{"packages":[]}"#),
        }
    }

    /// The requests that one report takes.
    const A_REPORT: usize = 3;

    #[tokio::test]
    async fn a_report_lasts_a_day_unless_its_repository_is_pushed_to() {
        const HOUR: i64 = 60;
        let setup = setup().await;
        setup.answer(reports);
        let cache = &setup.cache;
        let viewer = signed_in("sign-in-bob");
        let sbom = path(&["repos", "org", "repo", "dependency-graph", "sbom"]);
        let reports = async |pushed, now| {
            let report = cache.get_report_at(&viewer, &sbom, pushed, now).await;
            let at = data(report).fetched_at;
            (at, setup.stub.requests().len() / A_REPORT)
        };
        let long_ago = Some(at(-2 * HOUR));
        assert_eq!(reports(long_ago, at(0)).await, (at(0), 1));
        // Past the TTL of 15 minutes, but for the push that it already tells of.
        assert_eq!(reports(long_ago, at(23 * HOUR)).await, (at(0), 1));
        // It may not tell yet of a push shortly before it, nor of one whose time is unknown.
        let day = 24 * HOUR;
        assert_eq!(reports(long_ago, at(day)).await, (at(day), 2));
        let shortly_before = Some(at(day - 30));
        assert_eq!(reports(shortly_before, at(day + 10)).await, (at(day), 2));
        assert_eq!(
            reports(shortly_before, at(day + 16)).await,
            (at(day + 16), 3)
        );
        assert_eq!(reports(None, at(day + 40)).await, (at(day + 40), 4));
        // A push since.
        let since = Some(at(day + 50));
        assert_eq!(reports(since, at(day + 60)).await, (at(day + 60), 5));

        // Refreshing the dashboard asks for it again, however unchanged (FR-DATA-07).
        assert_eq!(reports(long_ago, at(day + 100)).await, (at(day + 60), 5));
        assert_eq!(cache.refresh_at(&viewer, "/org", at(day + 101)), Ok(()));
        assert_eq!(reports(long_ago, at(day + 102)).await, (at(day + 102), 6));
    }

    #[tokio::test]
    async fn a_token_users_reports_and_advisories_are_theirs_alone() {
        let setup = setup().await;
        let cache = &setup.cache;
        let sbom = path(&["repos", "org", "repo", "dependency-graph", "sbom"]);
        setup.answer(reports);
        let report = cache
            .get_report(&setup.alice(), "/org", &sbom, WHOLE, None)
            .await;
        data(report);
        setup.answer(|_| answer(200, &[], r#"[{"ghsa_id":"GHSA-1","description":"long"}]"#));
        // Longer than PostgreSQL can index.
        let affects = vec!["a-package@1.0.0"; 1000].join(",");
        let advisories = path(&["advisories"]).query("affects", &affects);
        let fields = ["ghsa_id"];
        let list = cache
            .get_long_list_of(&setup.alice(), "/org", &advisories, 10, &fields)
            .await;
        let expected = List {
            items: vec![json!({"ghsa_id": "GHSA-1"})],
            truncated: false,
        };
        assert_eq!(data(list).data, expected);

        for row in setup.rows().await {
            assert_eq!(row.scope, format!("user:{}", setup.alice));
            assert!(row.resource_key.len() < 200, "{}", row.resource_key);
        }
        let sent = setup.stub.requests().len();
        let paths = [sbom];
        for (viewer, holds) in [
            (setup.alice(), true),
            (setup.bob(), false),
            (signed_in("sign-in-carol"), false),
            (visitor(), false),
        ] {
            let reports = cache.stored_reports(&viewer, &paths, WHOLE).await.unwrap();
            assert_eq!(reports[0].is_some(), holds, "{viewer:?}");
            let list = cache
                .stored_long_list_of(&viewer, &advisories, 10, &fields)
                .await
                .unwrap();
            assert_eq!(list.is_some(), holds, "{viewer:?}");
        }
        assert_eq!(setup.stub.requests().len(), sent, "GitHub was not asked");
        // Other packages are another list.
        let other = path(&["advisories"]).query("affects", "b@1.0.0");
        let none = cache
            .stored_long_list_of(&setup.alice(), &other, 10, &fields)
            .await;
        assert!(none.unwrap().is_none());
    }

    #[tokio::test]
    async fn lists_are_cached_with_their_limit() {
        let setup = setup().await;
        setup.answer(|_| answer(200, &[], r#"[{"name":"a"},{"name":"b"},{"name":"c"}]"#));
        let repos = path(&["orgs", "org", "repos"]).query("sort", "pushed");
        let visitor = visitor();
        let get_list = |limit, now| {
            setup
                .cache
                .get_list_at(&visitor, "/org", &repos, limit, now)
        };

        let two = data(get_list(2, at(0)).await);
        assert_eq!(
            two.data,
            List {
                items: vec![json!({"name": "a"}), json!({"name": "b"})],
                truncated: true
            }
        );
        assert_eq!(data(get_list(2, at(1)).await), two);
        assert_eq!(setup.stub.requests().len(), 1);

        let five = data(get_list(5, at(1)).await);
        assert_eq!((five.data.items.len(), five.data.truncated), (3, false));
        // The same path read as one resource is cached apart.
        let one = data(setup.cache.get_at(&visitor, "/org", &repos, at(1)).await);
        assert_eq!(one.data.as_array().map(Vec::len), Some(3));
        assert_eq!(setup.stub.requests().len(), 3);
        let keys: Vec<String> = setup
            .rows()
            .await
            .into_iter()
            .map(|row| row.resource_key)
            .collect();
        assert_eq!(
            keys,
            [
                "/orgs/org/repos?sort=pushed limit=2",
                "/orgs/org/repos?sort=pushed limit=5",
                "/orgs/org/repos?sort=pushed",
            ]
        );

        // A stored list that is not one counts as missing.
        cache_entry::Entity::update_many()
            .col_expr(
                cache_entry::Column::Data,
                Expr::value(json!({"items": "none"})),
            )
            .filter(cache_entry::Column::ResourceKey.eq("/orgs/org/repos?sort=pushed limit=2"))
            .exec(&setup.db)
            .await
            .unwrap();
        assert_eq!(data(get_list(2, at(2)).await).data, two.data);
        assert_eq!(setup.stub.requests().len(), 4);
    }

    #[tokio::test]
    async fn counts_are_cached_apart_from_their_lists() {
        let setup = setup().await;
        setup.answer(|request| match request.uri().query() {
            Some("per_page=1") => answer(
                200,
                &[
                    (
                        "link",
                        r#"<https://api.github.com/orgs/org/public_members?per_page=1&page=57>; rel="last""#,
                    ),
                    ("etag", r#"W/"one""#),
                ],
                r#"[{"login":"a"}]"#,
            ),
            _ => answer(200, &[], r#"[{"login":"a"},{"login":"b"}]"#),
        });
        let members = path(&["orgs", "org", "public_members"]);
        let visitor = visitor();

        let count = data(
            setup
                .cache
                .get_count_at(&visitor, "/org", &members, at(0))
                .await,
        );
        assert_eq!(count.data, 57);
        assert_eq!(
            data(
                setup
                    .cache
                    .get_count_at(&visitor, "/org", &members, at(1))
                    .await
            ),
            count
        );
        let list = data(
            setup
                .cache
                .get_list_at(&visitor, "/org", &members, 10, at(1))
                .await,
        );
        assert_eq!(list.data.items.len(), 2);
        assert_eq!(
            setup.stub.urls(),
            [
                "https://api.github.com/orgs/org/public_members?per_page=1",
                "https://api.github.com/orgs/org/public_members?per_page=10",
            ]
        );
        let rows: Vec<(String, Value, Option<String>)> = setup
            .rows()
            .await
            .into_iter()
            .map(|row| (row.resource_key, row.data, row.etag))
            .collect();
        assert_eq!(
            rows[0],
            (
                "/orgs/org/public_members count".to_owned(),
                json!({"count": 57}),
                // GitHub's validator covers only the first member.
                None
            )
        );
        assert_eq!(rows[1].0, "/orgs/org/public_members limit=10");

        // Once stale, after the TTL of 15 minutes, it is asked for again, unconditionally.
        data(
            setup
                .cache
                .get_count_at(&visitor, "/org", &members, at(15))
                .await,
        );
        let requests = setup.stub.requests();
        assert_eq!(requests.len(), 3);
        assert!(!requests[2].1.contains_key(IF_NONE_MATCH));
    }

    #[tokio::test]
    async fn lists_may_keep_only_some_fields_of_each_item() {
        let setup = setup().await;
        setup.answer(|_| {
            answer(
                200,
                &[],
                r#"[{"name":"a","language":"Rust","owner":{"login":"org"},"permissions":{"admin":true}},
                    {"name":"b","stargazers_count":3},
                    "odd"]"#,
            )
        });
        let repos = path(&["orgs", "org", "repos"]).query("sort", "pushed");
        let fields = ["name", "language"];
        let visitor = visitor();

        let trimmed = data(
            setup
                .cache
                .get_list_of_at(&visitor, "/org", &repos, 10, &fields, at(0))
                .await,
        );
        let items = vec![
            json!({"name": "a", "language": "Rust"}),
            json!({"name": "b"}),
            json!("odd"),
        ];
        assert_eq!(trimmed.data.items, items);
        let again = setup
            .cache
            .get_list_of_at(&visitor, "/org", &repos, 10, &fields, at(1))
            .await;
        assert_eq!(data(again).data.items, items);
        assert_eq!(setup.stub.requests().len(), 1);

        // The whole list is cached apart.
        let whole = data(
            setup
                .cache
                .get_list_at(&visitor, "/org", &repos, 10, at(1))
                .await,
        );
        assert_eq!(whole.data.items[0]["owner"]["login"], "org");
        assert_eq!(setup.stub.requests().len(), 2);
        let rows = setup.rows().await;
        let keys: Vec<&str> = rows.iter().map(|row| row.resource_key.as_str()).collect();
        assert_eq!(
            keys,
            [
                "/orgs/org/repos?sort=pushed limit=10 fields=name,language",
                "/orgs/org/repos?sort=pushed limit=10",
            ]
        );
        assert_eq!(rows[0].data, json!({"items": items, "truncated": false}));
    }

    #[tokio::test]
    async fn trimmed_lists_marked_private_stay_out_of_the_shared_cache() {
        let setup = setup().await;
        setup.answer(|_| {
            answer(
                200,
                &[],
                r#"[{"name":"a","private":false},{"name":"b","visibility":"internal"}]"#,
            )
        });
        let repos = path(&["orgs", "org", "repos"]);
        // What marks the second item is not among what is kept of it, yet it is told.
        assert_eq!(
            github_error(
                setup
                    .cache
                    .get_list_of_at(&visitor(), "/org", &repos, 10, &["name"], at(0))
                    .await
            ),
            github::Error::NotFound
        );
        assert!(setup.rows().await.is_empty());

        // Fetched with a PAT, it is cached, trimmed, for that user.
        data(
            setup
                .cache
                .get_list_of_at(&setup.alice(), "/org", &repos, 10, &["name"], at(0))
                .await,
        );
        let rows = setup.rows().await;
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].scope, format!("user:{}", setup.alice));
        assert_eq!(rows[0].data["items"], json!([{"name": "a"}, {"name": "b"}]));
    }

    /// Keeps the sum of an array of numbers, and nothing of any other answer.
    const SUM: Shape = Shape {
        name: "sum",
        keep: |data| match data {
            Value::Array(numbers) => {
                json!({"sum": numbers.iter().filter_map(Value::as_u64).sum::<u64>()})
            }
            _ => Value::Null,
        },
    };

    #[tokio::test]
    async fn shaped_resources_are_kept_as_shaped_under_a_key_of_their_own() {
        let setup = setup().await;
        setup.answer(|_| answer(200, &[], "[1, 2, 3]"));
        let numbers = path(&["repos", "owner", "repo", "stats", "numbers"]);
        let visitor = visitor();

        let shaped = data(
            setup
                .cache
                .get_shaped_at(&visitor, DASHBOARD, &numbers, SUM, at(0))
                .await,
        );
        assert_eq!(shaped.data, json!({"sum": 6}));
        // From the cache, as it was kept.
        let again = setup
            .cache
            .get_shaped_at(&visitor, DASHBOARD, &numbers, SUM, at(1))
            .await;
        assert_eq!(data(again).data, json!({"sum": 6}));
        assert_eq!(setup.stub.requests().len(), 1);

        // The whole answer is cached apart.
        let whole = data(setup.get(&visitor, &numbers, at(1)).await);
        assert_eq!(whole.data, json!([1, 2, 3]));
        assert_eq!(setup.stub.requests().len(), 2);
        let rows = setup.rows().await;
        let kept: Vec<(&str, &Value)> = rows
            .iter()
            .map(|row| (row.resource_key.as_str(), &row.data))
            .collect();
        assert_eq!(
            kept,
            [
                (
                    "/repos/owner/repo/stats/numbers shape=sum",
                    &json!({"sum": 6})
                ),
                ("/repos/owner/repo/stats/numbers", &json!([1, 2, 3])),
            ]
        );

        // What GitHub has yet to compute is neither shaped nor cached.
        setup.answer(|_| answer(202, &[], "{}"));
        let other = path(&["repos", "owner", "other", "stats", "numbers"]);
        assert_eq!(
            setup
                .cache
                .get_shaped_at(&visitor, DASHBOARD, &other, SUM, at(1))
                .await
                .unwrap(),
            Outcome::Computing
        );
        assert_eq!(setup.rows().await.len(), 2);
    }

    #[tokio::test]
    async fn shaped_resources_github_confirms_are_served_as_kept() {
        let setup = setup().await;
        setup.answer(|request| match header(request, IF_NONE_MATCH) {
            Some(r#"W/"v1""#) => answer(304, &[], ""),
            _ => answer(200, &[("etag", r#"W/"v1""#)], "[4, 5]"),
        });
        let numbers = path(&["repos", "owner", "repo", "stats", "numbers"]);
        let visitor = visitor();
        data(
            setup
                .cache
                .get_shaped_at(&visitor, DASHBOARD, &numbers, SUM, at(0))
                .await,
        );
        // After the TTL, GitHub confirms its answer, and what was kept of it is served.
        let confirmed = data(
            setup
                .cache
                .get_shaped_at(&visitor, DASHBOARD, &numbers, SUM, at(16))
                .await,
        );
        assert_eq!(
            (confirmed.data, confirmed.fetched_at),
            (json!({"sum": 9}), at(16))
        );
        let requests = setup.stub.requests();
        assert_eq!(
            sent_header(&requests[1].1, IF_NONE_MATCH),
            Some(r#"W/"v1""#)
        );
    }

    #[tokio::test]
    async fn shaped_resources_marked_private_stay_out_of_the_shared_cache() {
        let setup = setup().await;
        setup.answer(|_| answer(200, &[], r#"[1, {"private": true}]"#));
        let numbers = path(&["repos", "owner", "repo", "stats", "numbers"]);
        // What marks it is not among what is kept of it, yet it is told.
        assert_eq!(
            github_error(
                setup
                    .cache
                    .get_shaped_at(&visitor(), DASHBOARD, &numbers, SUM, at(0))
                    .await
            ),
            github::Error::NotFound
        );
        assert!(setup.rows().await.is_empty());

        // Fetched with a PAT, it is cached, shaped, for that user.
        let shaped = data(
            setup
                .cache
                .get_shaped_at(&setup.alice(), DASHBOARD, &numbers, SUM, at(0))
                .await,
        );
        assert_eq!(shaped.data, json!({"sum": 1}));
        let rows = setup.rows().await;
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].scope, format!("user:{}", setup.alice));
    }

    #[tokio::test]
    async fn what_may_not_exist_is_cached_found_or_not() {
        let setup = setup().await;
        let latest = path(&["repos", "owner", "repo", "releases", "latest"]);
        setup.answer(|_| answer(404, &[], r#"{"message":"Not Found"}"#));
        let get_optional = |viewer: Viewer, now| {
            let cache = setup.cache.clone();
            let latest = latest.clone();
            async move {
                cache
                    .get_optional_at(&viewer, DASHBOARD, &latest, now)
                    .await
            }
        };

        // Not found is an answer, served from the cache while it is fresh.
        let missing = data(get_optional(visitor(), at(0)).await);
        assert_eq!((missing.data, missing.fetched_at), (None, at(0)));
        assert_eq!(data(get_optional(visitor(), at(14)).await).data, None);
        assert_eq!(setup.stub.requests().len(), 1);
        let rows = setup.rows().await;
        assert_eq!(
            (rows[0].resource_key.as_str(), rows[0].data.clone()),
            (
                "/repos/owner/repo/releases/latest optional",
                json!({"found": false})
            )
        );

        // The same path read as one resource is cached apart, and not found is its error.
        assert_eq!(
            github_error(setup.get(&visitor(), &latest, at(14)).await),
            github::Error::NotFound
        );
        assert_eq!(setup.stub.requests().len(), 2);

        // Once it exists, it replaces the answer that it did not.
        setup.answer(|_| answer(200, &[("etag", "e")], r#"{"tag_name":"v1"}"#));
        let found = data(get_optional(visitor(), at(16)).await);
        assert_eq!(found.data, Some(json!({"tag_name": "v1"})));
        let rows = setup.rows().await;
        assert_eq!(rows.len(), 1);
        assert_eq!(
            (rows[0].data.clone(), rows[0].etag.as_deref()),
            (
                json!({"found": true, "data": {"tag_name": "v1"}}),
                Some("e")
            )
        );

        // Other failures are no answer: the latest data is served with its age, and
        // without any, the failure is the caller's.
        setup.answer(|_| answer(500, &[], r#"{"message":"Server Error"}"#));
        let stale = data(get_optional(visitor(), at(32)).await);
        assert_eq!(
            (stale.data, stale.fetched_at),
            (Some(json!({"tag_name": "v1"})), at(16))
        );
        assert!(matches!(
            github_error(get_optional(setup.alice(), at(32)).await),
            github::Error::Status { status: 500, .. }
        ));

        // What is marked private is not found without a PAT (FR-ACC-04), and stays out of
        // the shared cache.
        setup.answer(|_| answer(200, &[], r#"{"tag_name":"v2","private":true}"#));
        let private = data(get_optional(signed_in("sign-in-bob"), at(48)).await);
        assert_eq!((private.data, private.fetched_at), (None, at(48)));
        assert!(setup.rows().await.is_empty());
    }

    #[tokio::test]
    async fn random_repositories_are_public_ones_read_whole() {
        let setup = setup().await;
        let cache = &setup.cache;
        let store = |scope: Scope, key: &'static str, data: Value| async move {
            let pat = scope.user_id().map(|_| setup.alice_pat);
            cache.store(scope, pat, key, plain(&data), at(0)).await;
        };
        assert_eq!(cache.random_repositories(10).await.unwrap(), []);

        // Not an account, part of a repository, a list, or a repository that only a token
        // user may see.
        store(
            Scope::Shared,
            "/users/acme",
            json!({"login": "acme", "type": "Organization"}),
        )
        .await;
        store(
            Scope::Shared,
            "/repos/owner/repo/languages",
            json!({"Rust": 100}),
        )
        .await;
        store(
            Scope::Shared,
            "/orgs/acme/repos?sort=pushed limit=1000",
            json!({"items": [{"full_name": "acme/widget"}], "truncated": false}),
        )
        .await;
        store(
            Scope::User(setup.alice),
            "/repos/owner/secret",
            json!({"full_name": "owner/secret", "private": true}),
        )
        .await;
        assert_eq!(cache.random_repositories(10).await.unwrap(), []);

        // Each repository comes up once, named as GitHub names it, with its language.
        store(
            Scope::Shared,
            "/repos/Owner/Repo",
            json!({"full_name": "owner/repo", "private": false, "language": "Rust"}),
        )
        .await;
        store(
            Scope::Shared,
            "/repos/owner/repo",
            json!({"full_name": "owner/repo", "private": false, "language": "Rust"}),
        )
        .await;
        store(
            Scope::Shared,
            "/repos/acme/widget",
            json!({"full_name": "acme/widget", "private": false, "language": null}),
        )
        .await;
        let mut picked = cache.random_repositories(10).await.unwrap();
        picked.sort_by(|a, b| a.name.cmp(&b.name));
        assert_eq!(
            picked,
            [
                Picked {
                    name: "acme/widget".to_owned(),
                    language: None
                },
                Picked {
                    name: "owner/repo".to_owned(),
                    language: Some("Rust".to_owned())
                },
            ]
        );

        // At most as many as asked for, each of them in turn.
        let mut names = HashSet::new();
        for _ in 0..64 {
            let picked = cache.random_repositories(1).await.unwrap();
            assert_eq!(picked.len(), 1);
            names.insert(picked[0].name.clone());
        }
        assert_eq!(
            names,
            HashSet::from(["owner/repo".to_owned(), "acme/widget".to_owned()])
        );
    }

    /// What Explore reads (FR-EXPL-01): the public repositories that the shared cache holds,
    /// with the names each is held under, and what is under them, by exact key.
    #[tokio::test]
    async fn explore_reads_the_shared_cache_alone_by_exact_keys() {
        let setup = setup().await;
        let cache = &setup.cache;
        let store = |scope: Scope, key: &'static str, data: Value, minutes: i64| async move {
            let pat = scope.user_id().map(|_| setup.alice_pat);
            cache
                .store(scope, pat, key, plain(&data), at(minutes))
                .await;
        };
        let shared = |key, data, minutes| store(Scope::Shared, key, data, minutes);
        shared("/repos/Owner/Repo", json!({"full_name": "owner/repo"}), 0).await;
        shared("/repos/owner/repo", json!({"full_name": "owner/repo"}), 1).await;
        shared("/repos/acme/widget", json!({"full_name": "Acme/Widget"}), 2).await;
        let mine = json!({"full_name": "acme/mine"});
        store(Scope::User(setup.alice), "/repos/acme/mine", mine, 3).await;
        let secret = json!({"full_name": "acme/secret", "private": true});
        shared("/repos/acme/secret", secret, 4).await;

        let held = cache.shared_repositories(10).await.unwrap();
        let held: Vec<(&str, &str)> = held
            .iter()
            .map(|held| {
                (
                    held.held_as.as_str(),
                    held.cached.data["full_name"].as_str().unwrap(),
                )
            })
            .collect();
        assert_eq!(
            held,
            [("acme/widget", "Acme/Widget"), ("owner/repo", "owner/repo")]
        );
        let one = |name: &'static str| async move {
            let held = cache.shared_repository(name).await.unwrap();
            held.map(|held| held.held_as)
        };
        assert_eq!(one("ACME/WIDGET").await.as_deref(), Some("acme/widget"));
        assert_eq!(one("Owner/Repo").await.as_deref(), Some("owner/repo"));
        for name in ["acme/mine", "acme/secret", "acme/none", "../repo", "acme"] {
            assert_eq!(one(name).await, None, "{name}");
        }

        shared(
            "/repos/Acme/Widget/stats/commit_activity",
            json!([{"week": 1, "total": 2}]),
            5,
        )
        .await;
        // What a pattern would match, but not the key.
        shared(
            "/repos/Acme/Widget/stats/commit_activityX",
            json!([{"week": 1, "total": 3}]),
            5,
        )
        .await;
        shared(
            "/repos/owner/repo/stats/commit_activity",
            json!([{"private": true}]),
            5,
        )
        .await;
        let activity = json!([{"week": 1, "total": 9}]);
        store(
            Scope::User(setup.alice),
            "/repos/acme/mine/stats/commit_activity",
            activity,
            5,
        )
        .await;
        let paths: Vec<Path> = ["Acme/Widget", "owner/repo", "acme/mine", "acme/none"]
            .into_iter()
            .map(repositories::activity)
            .collect();
        let read: Vec<Option<Value>> = cache
            .stored_shared_each(&paths)
            .await
            .unwrap()
            .into_iter()
            .map(|read| read.map(|read| read.data))
            .collect();
        assert_eq!(
            read,
            [Some(json!([{"week": 1, "total": 2}])), None, None, None]
        );

        // Each as its fetch stores it, or not at all.
        let releases = repositories::releases_path("Acme/Widget");
        let latest = repositories::latest_release("Acme/Widget");
        shared("/repos/Acme/Widget/releases count", json!({"count": 3}), 6).await;
        shared("/repos/owner/repo/releases count", json!({"items": []}), 6).await;
        shared(
            "/repos/Acme/Widget/releases limit=100 fields=tag_name",
            json!({"items": [{"tag_name": "v1"}], "truncated": false}),
            6,
        )
        .await;
        shared(
            "/repos/Acme/Widget/releases/latest optional",
            json!({"found": false}),
            6,
        )
        .await;
        let other = repositories::releases_path("owner/repo");
        let counts = cache
            .stored_shared_count_each(&[releases.clone(), other])
            .await
            .unwrap();
        let counts: Vec<Option<u64>> = counts.into_iter().map(|c| c.map(|c| c.data)).collect();
        assert_eq!(counts, [Some(3), None]);
        let lists = cache
            .stored_shared_list_of_each(std::slice::from_ref(&releases), 100, &["tag_name"])
            .await
            .unwrap();
        assert_eq!(
            lists[0].as_ref().map(|list| list.data.items.clone()),
            Some(vec![json!({"tag_name": "v1"})])
        );
        // Not with other fields than those it was stored with.
        let lists = cache
            .stored_shared_list_of_each(&[releases], 100, &[])
            .await
            .unwrap();
        assert_eq!(lists[0], None);
        let latest = cache.stored_shared_optional_each(&[latest]).await.unwrap();
        assert_eq!(
            latest[0].as_ref().map(|latest| latest.data.clone()),
            Some(None)
        );
    }

    #[tokio::test]
    async fn random_organizations_are_those_read_whole() {
        let setup = setup().await;
        let cache = &setup.cache;
        let store = |key: &'static str, data: Value| async move {
            cache
                .store(Scope::Shared, None, key, plain(&data), at(0))
                .await;
        };
        assert_eq!(
            cache.random_organizations(4).await.unwrap(),
            Vec::<String>::new()
        );

        // Not an account the search box asked about, nor an organization's list.
        store(
            "/users/acme",
            json!({"login": "acme", "type": "Organization"}),
        )
        .await;
        store(
            "/orgs/acme/repos?sort=pushed limit=1000",
            json!({"items": [{"login": "widget"}], "truncated": false}),
        )
        .await;
        assert_eq!(
            cache.random_organizations(4).await.unwrap(),
            Vec::<String>::new()
        );

        // Each organization comes up once, named as GitHub names it.
        store("/orgs/ACME", json!({"login": "acme"})).await;
        store("/orgs/acme", json!({"login": "acme"})).await;
        store("/orgs/hubot", json!({"login": "hubot"})).await;
        let mut picked = cache.random_organizations(4).await.unwrap();
        picked.sort();
        assert_eq!(picked, ["acme", "hubot"]);
        assert_eq!(cache.random_organizations(1).await.unwrap().len(), 1);
    }

    #[tokio::test]
    async fn fresh_shared_data_is_read_without_asking_github() {
        let setup = setup().await;
        let cache = &setup.cache;
        let repo = path(&["repos", "owner", "repo"]);
        let public = json!({"full_name": "owner/repo", "private": false});
        cache
            .store(
                Scope::Shared,
                None,
                "/repos/owner/repo",
                plain(&public),
                at(0),
            )
            .await;
        assert_eq!(
            cache.fresh_shared_at(DASHBOARD, &repo, at(14)).await,
            Some(public)
        );
        assert_eq!(cache.fresh_shared_at(DASHBOARD, &repo, at(15)).await, None);
        // Nor once the dashboard was refreshed since.
        assert_eq!(
            cache.refresh_at(&signed_in("sign-in-bob"), DASHBOARD, at(5)),
            Ok(())
        );
        assert_eq!(cache.fresh_shared_at(DASHBOARD, &repo, at(10)).await, None);

        // What only a token user may see, or what is marked private, is never read.
        cache
            .store(
                Scope::User(setup.alice),
                Some(setup.alice_pat),
                "/repos/owner/secret",
                plain(&json!({"full_name": "owner/secret", "private": false})),
                at(0),
            )
            .await;
        cache
            .store(
                Scope::Shared,
                None,
                "/repos/owner/leak",
                plain(&json!({"full_name": "owner/leak", "visibility": "internal"})),
                at(0),
            )
            .await;
        for name in ["secret", "leak", "missing"] {
            let resource = path(&["repos", "owner", name]);
            assert_eq!(
                cache
                    .fresh_shared_at(&format!("/owner/{name}"), &resource, at(1))
                    .await,
                None,
                "{name}"
            );
        }
        assert_eq!(setup.stub.urls(), Vec::<String>::new());
    }

    #[tokio::test]
    async fn a_visitor_over_the_limit_is_served_from_the_cache_only() {
        let setup = setup().await;
        setup.answer(|_| answer(200, &[], r#"{"stars":1}"#));
        let limited = Cache::new(
            setup.db.clone(),
            setup.github.clone(),
            &config(15),
            &limits(2),
        );
        let cache = &limited;
        let get = move |viewer: Viewer, name: &'static str, now: DateTimeUtc| async move {
            let repo = path(&["repos", "owner", name]);
            cache
                .get_at(&viewer, &format!("/owner/{name}"), &repo, now)
                .await
        };

        // Cached by a signed-in user, which costs no visitor anything.
        data(get(signed_in("sign-in-bob"), "seeded", at(0)).await);

        // A visitor loads two dashboards, each with more than one fetch.
        for name in ["a", "b"] {
            data(get(visitor(), name, at(1)).await);
            let languages = path(&["repos", "owner", name, "languages"]);
            let dashboard = format!("/owner/{name}");
            data(
                limited
                    .get_at(&visitor(), &dashboard, &languages, at(2))
                    .await,
            );
        }
        assert_eq!(setup.stub.requests().len(), 5);

        // A third is held back, until an hour after the first.
        let until = Some(at(61));
        assert_eq!(
            held(get(visitor(), "c", at(3)).await),
            Held::Quota { until }
        );
        // What is cached is served all the same: fresh, and older with its age.
        assert_eq!(data(get(visitor(), "a", at(3)).await).stale, None);
        let seeded = data(get(visitor(), "seeded", at(16)).await);
        assert_eq!(
            (seeded.fetched_at, seeded.stale),
            (at(0), Some(Stale::Held(Held::Quota { until })))
        );
        assert_eq!(setup.stub.requests().len(), 5);
        assert!(limited.flights().is_empty());

        // Another visitor, and a signed-in user, still ask GitHub.
        data(get(visitor_from("203.0.113.2"), "c", at(16)).await);
        data(get(signed_in("sign-in-bob"), "d", at(16)).await);
        assert_eq!(setup.stub.requests().len(), 7);

        // An hour after the first load, the visitor may make another.
        data(get(visitor(), "e", at(61)).await);
        assert_eq!(setup.stub.requests().len(), 8);
    }

    #[tokio::test]
    async fn visitors_are_served_from_the_cache_only_while_their_rate_limit_runs_low() {
        let setup = setup().await;
        // In real time, since the client drops readings that have reset.
        let seconds = (ChronoUtc::now() + TimeDelta::hours(1)).timestamp();
        let until = DateTime::from_timestamp(seconds, 0).unwrap();
        let remaining = move |remaining: u32| {
            move |_: &Request<Bytes>| {
                answer(
                    200,
                    &[
                        ("x-ratelimit-limit", "5000"),
                        ("x-ratelimit-remaining", &remaining.to_string()),
                        ("x-ratelimit-reset", &seconds.to_string()),
                    ],
                    r#"{"stars":1}"#,
                )
            }
        };
        let repo = |name: &str| path(&["repos", "owner", name]);

        // Exactly a tenth remaining is enough.
        setup.answer(remaining(500));
        data(setup.get(&visitor(), &repo("a"), at(0)).await);
        data(setup.get(&visitor(), &repo("b"), at(0)).await);
        // Less is not. Once a visitor is held back, no answer could tell of more.
        setup.answer(remaining(499));
        data(setup.get(&visitor(), &repo("c"), at(0)).await);
        assert_eq!(setup.stub.requests().len(), 3);
        let reserve = Held::Reserve { until };
        assert_eq!(
            held(setup.get(&visitor(), &repo("d"), at(1)).await),
            reserve
        );

        // What is cached is served all the same: fresh, and older with its age.
        assert_eq!(
            data(setup.get(&visitor(), &repo("a"), at(1)).await).stale,
            None
        );
        let stale = data(setup.get(&visitor(), &repo("a"), at(16)).await);
        assert_eq!(
            (stale.fetched_at, stale.stale),
            (at(0), Some(Stale::Held(reserve)))
        );
        assert_eq!(setup.stub.requests().len(), 3);
        assert!(setup.cache.flights().is_empty());

        // Signed-in users ask GitHub with their own credential, and visitors are then
        // served what they fetched.
        data(
            setup
                .get(&signed_in("sign-in-bob"), &repo("d"), at(16))
                .await,
        );
        assert_eq!(
            data(setup.get(&visitor(), &repo("d"), at(17)).await).fetched_at,
            at(16)
        );
        assert_eq!(setup.stub.requests().len(), 4);
    }
}
