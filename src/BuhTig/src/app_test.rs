//! The whole app, as `main` serves it, in front of a stand-in for GitHub (NFR-MNT-03): who
//! sees what in each access mode (SRS §4.7, Table 4-2), and where what they see is cached
//! (FR-DATA-04). The tests of each part, such as those of `access.rs` and `cache.rs`, tell
//! its rules apart; these check that the parts, put together, keep them.

use std::sync::Arc;
use std::time::Duration;

use axum::http::Request;
use axum::http::header::AUTHORIZATION;
use reqwest::Method;
use sea_orm::entity::prelude::ChronoUtc;
use sea_orm::sea_query::prelude::chrono::{Months, TimeDelta};
use serde_json::{Value, json};
use tokio::net::TcpListener;

use crate::config::{Config, Secret};
use crate::crypto::Sealer;
use crate::github::stub::{Stub, answer, client};
use crate::session::{self, Profile, Sessions};
use crate::test_cluster::cluster;
use crate::ui::{self, Ui};
use crate::{db, web};

/// What Mona signed in with, which sees public data only (A-03).
const MONAS_SIGN_IN: &str = "gho_mona";
/// What Hubot signed in with, and the PAT that Hubot then saved, which sees Octo's private
/// and internal repositories.
const HUBOTS_SIGN_IN: &str = "gho_hubot";
const HUBOTS_PAT: &str = "ghp_hubot000000000000000000000000000000pat";
/// The OAuth app's client ID and secret, as [`client`] has them, which visitors' requests
/// carry (FR-DATA-02).
const APP: &str = "Basic Y2xpZW50LWlkOmNsaWVudC1zZWNyZXQ=";

/// GitHub as these tests meet it: the organization Octo, with a public repository, a
/// private one and an internal one. Only Hubot's PAT finds the last two, or lists them
/// among Octo's repositories. `octo/leaky` is private too, yet GitHub gives it to any
/// credential, as it might to one with more access than BuhTig asks for. `kin/open` is
/// another account's public repository, to compare with Octo's. `octo/public` has open pull
/// requests, commit activity and a punch card, and no release. `kin/party` and the
/// organization Fest both turned 4 two days ago. Anything else is not found.
///
/// Mona and Hubot each have 52 weeks of contributions, and pushed lately, for their Developer
/// DNA (§4.24): their own commits to a public repository of theirs, and Hubot's to
/// `octo/secret` too, which GitHub gives whoever asks, though it is private, as it might.
fn github() -> Arc<Stub> {
    Stub::new(|request: &Request<_>| {
        let pat = request
            .headers()
            .get(AUTHORIZATION)
            .is_some_and(|value| value == format!("Bearer {HUBOTS_PAT}").as_str());
        let visible: &[&str] = if pat {
            &["public", "secret", "inner"]
        } else {
            &["public"]
        };
        let query = request.uri().query().unwrap_or_default();
        let user = match request.headers().get(AUTHORIZATION) {
            Some(value) if value == format!("Bearer {MONAS_SIGN_IN}").as_str() => "mona",
            _ => "hubot",
        };
        match request.uri().path() {
            "/graphql" => {
                let body: Value = serde_json::from_slice(request.body()).unwrap();
                let private = body["variables"]["privacy"].is_null();
                answer(200, &[], &json!({"data": dna(user, private)}).to_string())
            }
            "/users/mona/events/public" | "/users/hubot/events/public" | "/users/hubot/events" => {
                let pushed = (ChronoUtc::now() - TimeDelta::hours(30)).to_rfc3339();
                let events = json!([
                    {"type": "PushEvent", "created_at": pushed, "payload": {"ref": "main"}},
                    {"type": "WatchEvent", "created_at": pushed},
                ]);
                answer(200, &[], &events.to_string())
            }
            "/search/issues" if query.contains("repo%3Aocto%2Fpublic+is%3Apr") => {
                answer(200, &[], r#"{"total_count": 2, "items": []}"#)
            }
            "/repos/octo/public/stats/commit_activity" => answer(
                200,
                &[],
                r#"[{"week": 1730592000, "total": 3, "days": [0, 1, 0, 1, 0, 1, 0]}]"#,
            ),
            "/repos/octo/public/releases" => answer(200, &[], "[]"),
            "/repos/octo/public/stats/punch_card" => answer(200, &[], "[[3, 14, 2]]"),
            "/user" if pat => answer(
                200,
                &[("x-oauth-scopes", "repo, read:org")],
                r#"{"id": 2, "login": "hubot"}"#,
            ),
            "/orgs/octo" => answer(
                200,
                &[],
                r#"{"login": "octo", "name": "Octo", "created_at": "2020-01-01T00:00:00Z"}"#,
            ),
            "/orgs/octo/repos" => {
                let list: Vec<Value> = visible.iter().map(|name| repository(name)).collect();
                answer(200, &[], &Value::from(list).to_string())
            }
            "/repos/kin/open" => {
                let mut open = repository("open");
                open["full_name"] = json!("kin/open");
                open["owner"] = json!({"login": "kin"});
                answer(200, &[], &open.to_string())
            }
            "/repos/kin/party" => {
                let mut party = repository("party");
                party["full_name"] = json!("kin/party");
                party["owner"] = json!({"login": "kin"});
                party["created_at"] = json!(four_years_ago());
                answer(200, &[], &party.to_string())
            }
            "/orgs/fest" => {
                let fest = json!({"login": "fest", "created_at": four_years_ago()});
                answer(200, &[], &fest.to_string())
            }
            "/orgs/fest/repos" => answer(200, &[], "[]"),
            path => match path.strip_prefix("/repos/octo/") {
                Some(name) if visible.contains(&name) || name == "leaky" => {
                    answer(200, &[], &repository(name).to_string())
                }
                _ => answer(404, &[], r#"{"message": "Not Found"}"#),
            },
        }
    })
}

/// What GitHub answers the query of `login`'s own activity, for their Developer DNA and their
/// profile, with private work too if `private`: 52 weeks with a contribution each, and 30
/// commits to a repository of their own, `tool`, from 10 weeks ago, with 12 stars and a
/// release 20 days ago, and to `octo/secret` 70 more, which is private, from 20 weeks ago.
fn dna(login: &str, private: bool) -> Value {
    let week = json!({"contributionDays": [
        {"weekday": 0, "contributionCount": 0},
        {"weekday": 1, "contributionCount": 1},
    ]});
    let ago = |days: i64| (ChronoUtc::now() - TimeDelta::days(days)).to_rfc3339();
    let repository = |name: &str, owner: &str, secret: bool| {
        json!({
            "nameWithOwner": format!("{owner}/{name}"),
            "isPrivate": secret,
            "owner": {"login": owner},
            "primaryLanguage": {"name": "Rust"},
        })
    };
    let tool = format!("{login}/tool");
    json!({
        "viewer": {
            "login": login,
            "contributionsCollection": {
                "restrictedContributionsCount": if private { 0 } else { 70 },
                "contributionCalendar": {"weeks": vec![week; 52]},
                "commitContributionsByRepository": [
                    {"contributions": {"totalCount": 30, "nodes": [{"occurredAt": ago(70)}]},
                     "repository": repository("tool", login, false)},
                    {"contributions": {"totalCount": 70, "nodes": [{"occurredAt": ago(140)}]},
                     "repository": repository("secret", "octo", true)},
                ],
                "issueContributionsByRepository": [],
                "pullRequestContributionsByRepository": [],
                "pullRequestReviewContributionsByRepository": [],
                "pullRequestContributions": {"nodes": []},
            },
            "repositories": {"nodes": [
                {"nameWithOwner": tool, "isPrivate": false, "createdAt": ago(400),
                 "pushedAt": ago(2), "releases": {"nodes": [
                    {"isDraft": false, "publishedAt": ago(20), "tagName": "v1.0.0"},
                 ]}},
                {"nameWithOwner": format!("{login}/hidden"), "isPrivate": true,
                 "createdAt": ago(400), "pushedAt": ago(2), "releases": {"nodes": [
                    {"isDraft": false, "publishedAt": ago(10), "tagName": "v0.1.0-secret"},
                 ]}},
            ]},
            "starred": {"totalCount": 1, "nodes": [
                {"nameWithOwner": tool, "isPrivate": false, "stargazerCount": 12,
                 "primaryLanguage": {"name": "Rust"}},
            ]},
        },
    })
}

/// Four years and two days ago, in the format of GitHub's timestamps.
fn four_years_ago() -> String {
    (ChronoUtc::now() - TimeDelta::days(2))
        .checked_sub_months(Months::new(48))
        .unwrap()
        .to_rfc3339()
}

/// Octo's repository `name`, as GitHub gives it: `secret` and `leaky` are private, and
/// `inner` internal, which GitHub marks private too.
fn repository(name: &str) -> Value {
    let visibility = match name {
        "secret" | "leaky" => "private",
        "inner" => "internal",
        _ => "public",
    };
    json!({
        "name": name,
        "full_name": format!("octo/{name}"),
        "owner": {"login": "octo"},
        "private": visibility != "public",
        "visibility": visibility,
        "default_branch": "main",
        "pushed_at": "2026-10-01T00:00:00Z",
        "stargazers_count": 7,
    })
}

/// BuhTig in `mode`, served as `main` serves it, over a database of its own and in front
/// of [`github`].
struct Served {
    origin: String,
    database: String,
    stub: Arc<Stub>,
    /// Sessions in the same database, to sign users in as GitHub's callback would.
    sessions: Sessions,
    http: reqwest::Client,
}

/// Someone sending requests: the cookie of their session, unless they are a visitor.
struct Viewer(Option<String>);

const VISITOR: Viewer = Viewer(None);

/// What BuhTig answered.
#[derive(Debug, PartialEq)]
struct Answer {
    status: u16,
    location: Option<String>,
    body: String,
}

impl Answer {
    fn json(&self) -> Value {
        serde_json::from_str(&self.body).unwrap_or_else(|_| panic!("not JSON: {self:?}"))
    }
}

async fn serve(mode: &str) -> Served {
    serve_with(mode, "").await
}

/// BuhTig in `mode`, as [`serve`] serves it, with the config file's `more` sections too.
async fn serve_with(mode: &str, more: &str) -> Served {
    let database = cluster().create_database();
    let config = Config::parse(&format!(
        r#"
        [server]
        public_url = "https://buhtig.example.com"

        [database]
        url = "{}"

        [github]
        client_id = "Iv1.client-id"
        client_secret = "github-client-secret"

        [security]
        encryption_key = "E9kO4wdc96sDx81yxStONaEoRd/p1+5zlz2JSlcH8Xc="

        [access]
        mode = "{mode}"

        {more}
        "#,
        cluster().url(&database)
    ))
    .expect("the config is valid");
    let db = db::connect(&config.database).await.unwrap();
    db::migrate(&db).await.unwrap();

    let stub = github();
    let app = crate::app(&config, &db, Arc::new(client(&stub)));
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let origin = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(web::serve(
        listener,
        app,
        std::future::pending::<()>(),
        Duration::ZERO,
    ));

    let sessions = Sessions::new(
        db,
        Arc::new(Sealer::new(config.security.encryption_key.expose())),
        session::Settings {
            idle_timeout: config.auth.session_idle_timeout,
            max_age: config.auth.session_max_age,
            allowed_users: config.access.allowed_users.clone(),
            secure: true,
        },
    );
    // TLS is never used, but the client cannot be built without it.
    let tls = rustls::ClientConfig::builder_with_provider(Arc::new(
        rustls::crypto::ring::default_provider(),
    ))
    .with_safe_default_protocol_versions()
    .unwrap()
    .with_root_certificates(rustls::RootCertStore::empty())
    .with_no_client_auth();
    let http = reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .tls_backend_preconfigured(tls)
        .build()
        .unwrap();
    Served {
        origin,
        database,
        stub,
        sessions,
        http,
    }
}

impl Served {
    /// Signs in the GitHub user `login` with `token`, as GitHub's callback does.
    async fn sign_in(&self, github_id: i64, login: &str, token: &str) -> Viewer {
        let profile = Profile {
            github_id,
            login: login.to_owned(),
            name: None,
            avatar_url: format!("https://avatars.githubusercontent.com/u/{github_id}"),
        };
        let cookie = self
            .sessions
            .sign_in(profile, &Secret::new(token.to_owned()), &Default::default())
            .await
            .unwrap();
        let cookie = cookie.to_str().unwrap().split(';').next().unwrap();
        Viewer(Some(cookie.to_owned()))
    }

    /// Mona, signed in, with no PAT.
    async fn mona(&self) -> Viewer {
        self.sign_in(1, "mona", MONAS_SIGN_IN).await
    }

    /// Hubot, signed in, with a PAT saved in Settings, which checks it with GitHub
    /// (FR-PAT-02).
    async fn hubot(&self) -> Viewer {
        let hubot = self.sign_in(2, "hubot", HUBOTS_SIGN_IN).await;
        let saved = self
            .send(
                &hubot,
                Method::PUT,
                "/-/api/token",
                Some(json!({"token": HUBOTS_PAT})),
            )
            .await;
        assert_eq!(saved.status, 200, "{saved:?}");
        hubot
    }

    async fn get(&self, viewer: &Viewer, path: &str) -> Answer {
        self.send(viewer, Method::GET, path, None).await
    }

    /// Sends `method path`, with `body` as JSON if there is one, as `viewer` from BuhTig's
    /// own page, and returns what BuhTig answered.
    async fn send(
        &self,
        viewer: &Viewer,
        method: Method,
        path: &str,
        body: Option<Value>,
    ) -> Answer {
        let mut request = self
            .http
            .request(method.clone(), format!("{}{path}", self.origin));
        if let Some(cookie) = &viewer.0 {
            request = request.header("cookie", cookie);
        }
        if method != Method::GET {
            request = request.header("sec-fetch-site", "same-origin");
        }
        if let Some(body) = body {
            request = request
                .header("content-type", "application/json")
                .body(body.to_string());
        }
        let response = request.send().await.unwrap();
        let status = response.status().as_u16();
        let location = response
            .headers()
            .get("location")
            .map(|location| location.to_str().unwrap().to_owned());
        Answer {
            status,
            location,
            body: response.text().await.unwrap(),
        }
    }

    /// What BuhTig answers a visitor's `GET path` for an image: its status, its
    /// `Content-Type` and `Cache-Control`, and its bytes, as they are.
    async fn image(&self, path: &str) -> Image {
        let response = self
            .http
            .get(format!("{}{path}", self.origin))
            .send()
            .await
            .unwrap();
        let header = |name| {
            response
                .headers()
                .get(name)
                .map(|value: &reqwest::header::HeaderValue| value.to_str().unwrap().to_owned())
        };
        let (content_type, cache_control) = (header("content-type"), header("cache-control"));
        Image {
            status: response.status().as_u16(),
            content_type,
            cache_control,
            headers: response.headers().clone(),
            bytes: response.bytes().await.unwrap().to_vec(),
        }
    }

    /// The names of Octo's repositories that BuhTig lists to `viewer`, with their
    /// visibility.
    async fn octos_repositories(&self, viewer: &Viewer) -> Vec<(String, String)> {
        let listed = self
            .get(viewer, "/-/api/organizations/octo/repositories")
            .await;
        assert_eq!(listed.status, 200, "{listed:?}");
        listed.json()["repositories"]
            .as_array()
            .unwrap()
            .iter()
            .map(|repository| {
                (
                    repository["name"].as_str().unwrap().to_owned(),
                    repository["visibility"].as_str().unwrap().to_owned(),
                )
            })
            .collect()
    }

    /// The credentials that the requests to GitHub for `path` carried, in order.
    fn credentials_for(&self, path: &str) -> Vec<String> {
        self.stub
            .requests()
            .into_iter()
            .filter(|(url, _)| {
                url.split('?').next() == Some(&format!("https://api.github.com{path}"))
            })
            .map(|(_, headers)| headers[AUTHORIZATION].to_str().unwrap().to_owned())
            .collect()
    }

    /// The credentials that every request to GitHub so far carried, each once.
    fn credentials(&self) -> Vec<String> {
        let mut credentials: Vec<String> = self
            .stub
            .requests()
            .into_iter()
            .map(|(_, headers)| headers[AUTHORIZATION].to_str().unwrap().to_owned())
            .collect();
        credentials.dedup();
        credentials
    }

    fn psql(&self, sql: &str) -> String {
        cluster().psql(&self.database, sql)
    }
}

struct Image {
    status: u16,
    content_type: Option<String>,
    cache_control: Option<String>,
    headers: reqwest::header::HeaderMap,
    bytes: Vec<u8>,
}

impl std::fmt::Debug for Image {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Image")
            .field("status", &self.status)
            .field("content_type", &self.content_type)
            .field("cache_control", &self.cache_control)
            .field("bytes", &self.bytes.len())
            .finish()
    }
}

/// A body for a request with `method`: JSON, as the UI sends with every request that
/// changes something, so that a handler that reads it gets as far as asking who sent it.
fn body_for(method: &Method) -> Option<Value> {
    (method != Method::GET).then(|| json!({}))
}

/// What only signed-in users may ask for or do (FR-ACC-02), whatever the mode.
const SIGNED_IN_ONLY: [(Method, &str); 16] = [
    (Method::GET, "/-/api/shortcuts"),
    (Method::DELETE, "/-/api/history"),
    (Method::PUT, "/-/api/pins"),
    (Method::PUT, "/-/api/token"),
    (Method::DELETE, "/-/api/user"),
    (Method::POST, "/-/api/repositories/octo/public/refresh"),
    (Method::POST, "/-/api/repositories/octo/public/view"),
    (Method::PUT, "/-/api/organizations/octo/pin"),
    (Method::GET, "/-/api/me/dna"),
    (Method::GET, "/-/api/me/dna/card"),
    (Method::PUT, "/-/api/me/dna/share"),
    (Method::DELETE, "/-/api/me/dna/share"),
    (Method::GET, "/-/api/me/profile"),
    (Method::GET, "/-/api/me/profile/card"),
    (Method::PUT, "/-/api/me/profile/publish"),
    (Method::DELETE, "/-/api/me/profile/publish"),
];

/// FR-ACC-02, FR-ACC-04 and FR-DATA-02: in public mode, visitors see public dashboards,
/// read with the OAuth app's credential, and nothing private. Shortcuts, settings and
/// refreshing need sign-in.
#[tokio::test(flavor = "multi_thread")]
async fn visitors_in_public_mode_see_public_data_only() {
    let served = serve("public").await;

    for page in [
        "/",
        "/octo/public",
        "/octo/public/issues",
        "/octo",
        "/orgs/octo/people",
        "/-/settings",
    ] {
        let answer = served.get(&VISITOR, page).await;
        assert_eq!(answer.status, 200, "{page}: {answer:?}");
    }
    let public = served
        .get(&VISITOR, "/-/api/repositories/octo/public")
        .await;
    assert_eq!(public.status, 200, "{public:?}");
    assert_eq!(public.json()["visibility"], "public");
    let octo = served.get(&VISITOR, "/-/api/organizations/octo").await;
    assert_eq!(octo.status, 200, "{octo:?}");
    assert_eq!(
        served.octos_repositories(&VISITOR).await,
        [("public".to_owned(), "public".to_owned())]
    );
    for repo in ["secret", "inner"] {
        let path = format!("/-/api/repositories/octo/{repo}");
        assert_eq!(served.get(&VISITOR, &path).await.status, 404, "{path}");
    }
    for (method, path) in SIGNED_IN_ONLY {
        let answer = served
            .send(&VISITOR, method.clone(), path, body_for(&method))
            .await;
        assert_eq!(answer.status, 401, "{method} {path}: {answer:?}");
    }
    assert_eq!(served.credentials(), [APP]);
}

/// FR-ACC-03: in private mode, a visitor may only sign in, and read the About and Privacy
/// pages and what they load. Any other page sends them to sign in and back, and any request
/// for data is refused, before GitHub is asked anything.
#[tokio::test(flavor = "multi_thread")]
async fn visitors_in_private_mode_see_only_what_signing_in_needs() {
    let served = serve("private").await;

    for (page, location) in [
        ("/", "/-/sign-in"),
        ("/octo/public", "/-/sign-in?return_to=%2Focto%2Fpublic"),
        (
            "/octo/public/issues",
            "/-/sign-in?return_to=%2Focto%2Fpublic%2Fissues",
        ),
        // Back to where it leads, once signed in.
        (
            "/octo/public/pull/1",
            "/-/sign-in?return_to=%2Focto%2Fpublic%2Fpull%2F1",
        ),
        ("/octo", "/-/sign-in?return_to=%2Focto"),
        (
            "/orgs/octo/people",
            "/-/sign-in?return_to=%2Forgs%2Focto%2Fpeople",
        ),
        ("/-/settings", "/-/sign-in?return_to=%2F-%2Fsettings"),
        ("/-/explore", "/-/sign-in?return_to=%2F-%2Fexplore"),
    ] {
        let answer = served.get(&VISITOR, page).await;
        assert_eq!(
            (answer.status, answer.location.as_deref()),
            (303, Some(location)),
            "{page}: {answer:?}"
        );
    }
    for path in [
        "/-/api/repositories/octo/public",
        "/-/api/repositories/octo/public/stats",
        "/-/api/repositories/octo/public/highlights",
        "/-/api/repositories/octo/public/highlights/committers",
        "/-/api/repositories/octo/public/highlights/hours",
        "/-/api/organizations/octo",
        "/-/api/organizations/octo/highlights",
        "/-/api/organizations/octo/repositories",
        "/-/api/organizations/octo/repositories/public/commit-activity",
        "/-/api/accounts/octo",
        "/-/api/users/octo/repositories",
        "/-/api/surprise",
        "/-/api/surprise/octo",
        "/-/api/surprise/octo/public",
        "/-/api/recent",
        "/-/api/explore",
        "/-/api/explore/today",
    ] {
        let answer = served.get(&VISITOR, path).await;
        assert_eq!(answer.status, 401, "{path}: {answer:?}");
    }
    for (method, path) in SIGNED_IN_ONLY {
        let answer = served
            .send(&VISITOR, method.clone(), path, body_for(&method))
            .await;
        assert_eq!(answer.status, 401, "{method} {path}: {answer:?}");
    }
    for page in [
        "/-/sign-in",
        "/-/about",
        "/-/privacy",
        "/-/health",
        "/-/api/session",
    ] {
        let answer = served.get(&VISITOR, page).await;
        assert_eq!(answer.status, 200, "{page}: {answer:?}");
    }
    let sign_in = served.get(&VISITOR, "/-/auth/sign-in").await;
    assert!(
        sign_in.location.as_deref().is_some_and(
            |location| location.starts_with("https://github.com/login/oauth/authorize?")
        ),
        "{sign_in:?}"
    );
    // The files of the UI, when it is built: debug builds read them from disk.
    if Ui::get("favicon.ico").is_some() {
        assert_eq!(served.get(&VISITOR, "/favicon.ico").await.status, 200);
    }
    assert_eq!(served.stub.urls(), Vec::<String>::new());
}

/// FR-SHARE-01, FR-SHARE-02, FR-SHARE-03, FR-SHARE-11, FR-SHARE-12 and FR-SHARE-13: in public
/// mode, a public dashboard that was opened has a card, as an SVG or a PNG, in any of
/// BuhTig's themes or in legible colors of one's own, in either layout, of the figures
/// chosen, which its link preview shows (FR-NAV-06). What is fresh in the shared
/// cache costs GitHub nothing. A dashboard that no one opened, or a private repository, has
/// none. An animated card brings its own policy, which lets its CSS apply.
#[tokio::test(flavor = "multi_thread")]
async fn public_dashboards_have_cards() {
    let served = serve("public").await;
    for path in [
        "/-/api/repositories/octo/public",
        "/-/api/repositories/octo/public/stats",
        "/-/api/repositories/octo/public/commit-activity",
        "/-/api/repositories/octo/leaky",
        "/-/api/organizations/octo/repositories",
    ] {
        served.get(&VISITOR, path).await;
    }
    let read = served.stub.urls();

    for (path, content_type) in [
        ("/-/card/octo/public", "image/svg+xml"),
        ("/-/card/octo/public?theme=dark", "image/svg+xml"),
        ("/-/card/octo/public?theme=dark&format=png", "image/png"),
        ("/-/card/octo/public?theme=contrast-dark", "image/svg+xml"),
        ("/-/card/octo/public?theme=glass&format=png", "image/png"),
        (
            "/-/card/octo/public?bg=0d1117&fg=e6edf3&accent=2f81f7&layout=compact",
            "image/svg+xml",
        ),
        (
            "/-/card/octo?theme=muted-dark&accent=ff9e64",
            "image/svg+xml",
        ),
        (
            "/-/card/octo/public?layout=compact&show=stars,activity",
            "image/svg+xml",
        ),
        ("/-/card/octo/public?layout=compact&format=png", "image/png"),
        ("/-/card/octo?format=png&v=2", "image/png"),
        ("/-/card/octo?layout=compact&show=top", "image/svg+xml"),
    ] {
        let image = served.image(path).await;
        assert_eq!(image.status, 200, "{path}: {image:?}");
        assert_eq!(image.content_type.as_deref(), Some(content_type), "{path}");
        assert_eq!(
            image.cache_control.as_deref(),
            Some("public, max-age=300, stale-while-revalidate=86400"),
            "{path}"
        );
        assert!(!image.headers.contains_key("set-cookie"), "{path}");
        match content_type {
            "image/png" => assert_eq!(&image.bytes[..8], b"\x89PNG\r\n\x1a\n", "{path}"),
            _ => assert!(image.bytes.starts_with(b"<svg role=\"img\""), "{path}"),
        }
    }
    for path in [
        "/-/card/octo/public?animate=1",
        "/-/card/octo?layout=compact&animate=1",
    ] {
        let image = served.image(path).await;
        assert_eq!(image.status, 200, "{path}: {image:?}");
        let svg = String::from_utf8(image.bytes).unwrap();
        assert!(svg.contains("<style>"), "{path}: {svg}");
        let policy = image.headers["content-security-policy"].to_str().unwrap();
        assert!(
            policy.starts_with("default-src 'none'; style-src 'sha256-"),
            "{path}: {policy}"
        );
    }
    for (path, status) in [
        ("/-/card/octo/public?theme=sepia", 400),
        ("/-/card/octo/public?bg=0D1117", 400),
        ("/-/card/octo/public?bg=ffffff&fg=777777", 400),
        ("/-/card/octo/public?format=gif", 400),
        ("/-/card/octo/public?layout=tiny", 400),
        ("/-/card/octo/public?show=stars,watchers", 400),
        ("/-/card/octo/public?show=top", 400),
        ("/-/card/octo/public?animate=1&format=png", 400),
        ("/-/card/octo?show=forks", 400),
        ("/-/card/-octo", 400),
        ("/-/card/octo/a%20b", 400),
        ("/-/card/octo/secret", 404),
        ("/-/card/octo/leaky", 404),
        ("/-/card/octo/unopened", 404),
        ("/-/card/hubot", 404),
    ] {
        let image = served.image(path).await;
        assert_eq!(image.status, status, "{path}: {image:?}");
        assert_eq!(image.cache_control.as_deref(), Some("no-store"), "{path}");
    }
    assert_eq!(served.stub.urls(), read);

    let page = served.get(&VISITOR, "/octo/public").await;
    assert!(
        page.body.contains(
            "<meta property=\"og:image\" \
             content=\"https://buhtig.example.com/-/card/octo/public?format=png\">"
        ),
        "{page:?}"
    );
    // A view of an organization's repositories previews as the tab does (FR-NAV-07).
    let page = served
        .get(
            &VISITOR,
            "/orgs/octo/repositories?q=api&language=Rust&page=2",
        )
        .await;
    for tag in [
        "<meta property=\"og:image\" \
         content=\"https://buhtig.example.com/-/card/octo?format=png\">",
        "<meta property=\"og:url\" \
         content=\"https://buhtig.example.com/orgs/octo/repositories\">",
    ] {
        assert!(page.body.contains(tag), "{tag}: {page:?}");
    }
    // A link that shares Roast or toast in a tone previews as its dashboard does, with none of
    // its lines, which only the browser tells (FR-ROAST-06, FR-ROAST-08).
    let previewed = |body: &str| -> Vec<String> {
        body.split("<meta ")
            .skip(1)
            .filter_map(|tag| tag.split_once('>').map(|(tag, _)| tag.to_owned()))
            .filter(|tag| {
                tag.contains("og:") || tag.contains("twitter:") || tag.contains("\"description\"")
            })
            .collect()
    };
    let dashboard = served.get(&VISITOR, "/octo/public").await;
    let shared = served.get(&VISITOR, "/octo/public?tone=roast").await;
    assert_eq!(shared.status, 200, "{shared:?}");
    assert!(!previewed(&dashboard.body).is_empty(), "{dashboard:?}");
    assert_eq!(previewed(&shared.body), previewed(&dashboard.body));
    assert!(!shared.body.contains("tone="), "{shared:?}");
    // The demo's dashboard of the same name is of sample data, not of GitHub's (FR-DEMO-03).
    let page = served.get(&VISITOR, "/-/demo/octo").await;
    assert_eq!(page.status, 200, "{page:?}");
    assert!(!page.body.contains("og:title"), "{page:?}");
    assert_eq!(served.stub.urls(), read);
}

/// FR-SHARE-16 and FR-NAV-06: in public mode, the Highlights of a public dashboard that were
/// opened have a card, large or in portrait, as an SVG or a PNG, in any theme, which their
/// link preview shows. It is drawn from the shared cache alone, and asks GitHub nothing.
/// Until they are opened, and for a private repository, there is none, and their preview
/// shows the dashboard's card.
#[tokio::test(flavor = "multi_thread")]
async fn public_highlights_have_cards() {
    let served = serve("public").await;
    for path in [
        "/-/api/repositories/octo/public",
        "/-/api/repositories/octo/leaky",
        "/-/api/organizations/octo",
    ] {
        served.get(&VISITOR, path).await;
    }
    let read = served.stub.urls();
    // Their dashboards were opened, but not their Highlights.
    for path in ["/-/card/octo/public/pulse", "/-/card/orgs/octo/insights"] {
        let image = served.image(path).await;
        assert_eq!(image.status, 404, "{path}: {image:?}");
        assert_eq!(image.cache_control.as_deref(), Some("no-store"), "{path}");
    }
    for (page, card) in [
        ("/octo/public/pulse", "/octo/public"),
        ("/octo/public/pulse/review", "/octo/public"),
        ("/orgs/octo/insights", "/octo"),
        ("/orgs/octo/insights/review", "/octo"),
    ] {
        let page = served.get(&VISITOR, page).await;
        let tag = format!(
            "<meta property=\"og:image\" content=\"https://buhtig.example.com/-/card{card}\
             ?format=png\">"
        );
        assert!(page.body.contains(&tag), "{tag}: {page:?}");
    }
    assert_eq!(served.stub.urls(), read);

    for path in [
        "/-/api/repositories/octo/public/highlights",
        "/-/api/organizations/octo/highlights",
    ] {
        let answer = served.get(&VISITOR, path).await;
        assert_eq!(answer.status, 200, "{path}: {answer:?}");
    }
    served
        .get(&VISITOR, "/-/api/repositories/octo/public/highlights/hours")
        .await;
    let read = served.stub.urls();
    for (path, content_type, size) in [
        ("/-/card/octo/public/pulse", "image/svg+xml", (1200, 630)),
        (
            "/-/card/octo/public/pulse?layout=portrait",
            "image/svg+xml",
            (1080, 1920),
        ),
        (
            "/-/card/octo/public/pulse?theme=dark&format=png",
            "image/png",
            (1200, 630),
        ),
        (
            "/-/card/orgs/octo/insights?layout=portrait&format=png&v=2",
            "image/png",
            (1080, 1920),
        ),
        (
            "/-/card/orgs/octo/insights?bg=0d1117&fg=e6edf3&accent=2f81f7",
            "image/svg+xml",
            (1200, 630),
        ),
    ] {
        let image = served.image(path).await;
        assert_eq!(image.status, 200, "{path}: {image:?}");
        assert_eq!(image.content_type.as_deref(), Some(content_type), "{path}");
        assert_eq!(
            image.cache_control.as_deref(),
            Some("public, max-age=300, stale-while-revalidate=86400"),
            "{path}"
        );
        assert!(!image.headers.contains_key("set-cookie"), "{path}");
        match content_type {
            "image/png" => {
                let png = resvg::tiny_skia::Pixmap::decode_png(&image.bytes).unwrap();
                assert_eq!((png.width(), png.height()), size, "{path}");
            }
            _ => {
                let svg = String::from_utf8(image.bytes).unwrap();
                assert!(svg.starts_with("<svg role=\"img\""), "{path}");
                let (width, height) = size;
                let size = format!("width=\"{width}\" height=\"{height}\"");
                assert!(svg.contains(&size), "{path}: {svg}");
                // Its figures are marked for a browser to bring in, one at a time, but the
                // card does not move (FR-SHARE-21).
                assert!(svg.contains("<g id=\"bt-h0\">"), "{path}: {svg}");
                assert!(!svg.contains("<style"), "{path}: {svg}");
            }
        }
    }
    for (path, status) in [
        ("/-/card/octo/public/pulse?layout=compact", 400),
        ("/-/card/octo/public/pulse?animate=1", 400),
        ("/-/card/octo/public/pulse?show=stars", 400),
        ("/-/card/orgs/octo/insights?show=top", 400),
        ("/-/card/orgs/octo/insights?theme=sepia", 400),
        ("/-/card/octo/public?layout=portrait", 400),
        ("/-/card/octo?layout=portrait", 400),
        ("/-/card/-octo/public/pulse", 400),
        ("/-/card/orgs/-octo/insights", 400),
        ("/-/card/octo/secret/pulse", 404),
        ("/-/card/octo/leaky/pulse", 404),
        ("/-/card/octo/unopened/pulse", 404),
        ("/-/card/orgs/hubot/insights", 404),
        // A repository of an account named `orgs` keeps its cards.
        ("/-/card/orgs/octo", 404),
        ("/-/card/orgs/octo/pulse", 404),
    ] {
        let image = served.image(path).await;
        assert_eq!(image.status, status, "{path}: {image:?}");
        assert_eq!(image.cache_control.as_deref(), Some("no-store"), "{path}");
    }
    for (page, card, alt) in [
        (
            "/octo/public/pulse",
            "/octo/public/pulse",
            "Summary card of the Highlights of the GitHub repository octo/public, over the \
             last 52 weeks: its commits, busiest week and day, longest streak, releases, and \
             peak hour.",
        ),
        (
            "/orgs/octo/insights",
            "/orgs/octo/insights",
            "Summary card of the Highlights of the GitHub organization octo, over the last 52 \
             weeks: the commits of its repositories, its busiest week, its most active and \
             fastest-growing repositories, and how many it created.",
        ),
        // Their year in review is previewed as they are (FR-HIGH-10).
        (
            "/octo/public/pulse/review",
            "/octo/public/pulse",
            "Summary card of the Highlights of the GitHub repository octo/public, over the \
             last 52 weeks",
        ),
        (
            "/orgs/octo/insights/review",
            "/orgs/octo/insights",
            "Summary card of the Highlights of the GitHub organization octo",
        ),
        (
            "/octo/public/issues",
            "/octo/public",
            "Summary card of the GitHub repository octo/public",
        ),
    ] {
        let page = served.get(&VISITOR, page).await;
        for tag in [
            format!(
                "<meta property=\"og:image\" content=\"https://buhtig.example.com/-/card{card}\
                 ?format=png\">"
            ),
            format!("<meta property=\"og:image:alt\" content=\"{alt}"),
            "<meta property=\"og:image:height\" content=\"630\">".to_owned(),
        ] {
            assert!(page.body.contains(&tag), "{tag}: {page:?}");
        }
    }
    let review = served.get(&VISITOR, "/octo/public/pulse/review").await;
    let url = "<meta property=\"og:url\" content=\"https://buhtig.example.com/octo/public/pulse/review\">";
    assert!(review.body.contains(url), "{url}: {review:?}");
    assert_eq!(served.stub.urls(), read);
}

/// FR-SHARE-17: in public mode, a dashboard with a recent milestone has a milestone card, as an
/// SVG or a PNG, in any of BuhTig's themes or in colors of one's own, large alone, drawn from
/// the shared cache, which asks GitHub nothing. One that has no recent milestone, a private
/// one, and one that no one opened have none. The stat cards say what round numbers their
/// figures passed: none on a first fetch.
#[tokio::test(flavor = "multi_thread")]
async fn public_milestones_have_cards() {
    let served = serve("public").await;
    for path in ["/-/card/-/milestone/kin/party", "/-/card/-/milestone/fest"] {
        let image = served.image(path).await;
        assert_eq!(image.status, 404, "{path}: {image:?}");
        assert_eq!(image.cache_control.as_deref(), Some("no-store"), "{path}");
    }
    assert!(served.stub.urls().is_empty());
    for path in [
        "/-/api/repositories/kin/party",
        "/-/api/organizations/fest",
        "/-/api/repositories/octo/public",
        "/-/api/repositories/octo/leaky",
    ] {
        served.get(&VISITOR, path).await;
    }
    let stats = served
        .get(&VISITOR, "/-/api/organizations/fest/stats")
        .await;
    assert_eq!(stats.json()["passed"], json!({}), "{stats:?}");
    let read = served.stub.urls();
    for (path, content_type) in [
        ("/-/card/-/milestone/kin/party", "image/svg+xml"),
        (
            "/-/card/-/milestone/fest?theme=dark&format=png",
            "image/png",
        ),
        (
            "/-/card/-/milestone/kin/party?bg=0d1117&fg=e6edf3&accent=2f81f7&v=2",
            "image/svg+xml",
        ),
    ] {
        let image = served.image(path).await;
        assert_eq!(image.status, 200, "{path}: {image:?}");
        assert_eq!(image.content_type.as_deref(), Some(content_type), "{path}");
        assert_eq!(
            image.cache_control.as_deref(),
            Some("public, max-age=300, stale-while-revalidate=86400"),
            "{path}"
        );
        assert!(!image.headers.contains_key("set-cookie"), "{path}");
        match content_type {
            "image/png" => {
                let png = resvg::tiny_skia::Pixmap::decode_png(&image.bytes).unwrap();
                assert_eq!((png.width(), png.height()), (1200, 630), "{path}");
            }
            _ => {
                let svg = String::from_utf8(image.bytes).unwrap();
                let title = "<title>Milestone card of the GitHub repository kin/party: 4 years \
                             on GitHub, on ";
                assert!(svg.starts_with("<svg role=\"img\""), "{path}");
                assert!(svg.contains(title), "{path}: {svg}");
            }
        }
    }
    for (path, status) in [
        ("/-/card/-/milestone/kin/party?layout=compact", 400),
        ("/-/card/-/milestone/kin/party?layout=portrait", 400),
        ("/-/card/-/milestone/kin/party?animate=1", 400),
        ("/-/card/-/milestone/fest?show=stars", 400),
        ("/-/card/-/milestone/fest?theme=sepia", 400),
        ("/-/card/-/milestone/-kin/party", 400),
        ("/-/card/-/milestone/-fest", 400),
        // No milestone of it is recent.
        ("/-/card/-/milestone/octo/public", 404),
        ("/-/card/-/milestone/octo/leaky", 404),
        ("/-/card/-/milestone/octo/secret", 404),
        ("/-/card/-/milestone/kin/unopened", 404),
        ("/-/card/-/milestone/hubot", 404),
    ] {
        let image = served.image(path).await;
        assert_eq!(image.status, status, "{path}: {image:?}");
        assert_eq!(image.cache_control.as_deref(), Some("no-store"), "{path}");
    }
    assert_eq!(served.stub.urls(), read);
}

/// FR-SHARE-20: in public mode, a public repository or organization whose dashboard was opened
/// has an archetype card, large or in portrait, as an SVG or a PNG, in any of BuhTig's themes or
/// in colors of one's own, from what the shared cache holds fresh, which asks GitHub nothing.
/// A private one, and one that no one opened, have none.
#[tokio::test(flavor = "multi_thread")]
async fn public_archetypes_have_cards() {
    let served = serve("public").await;
    for path in [
        "/-/card/-/archetype/octo/public",
        "/-/card/-/archetype/octo",
    ] {
        let image = served.image(path).await;
        assert_eq!(image.status, 404, "{path}: {image:?}");
        assert_eq!(image.cache_control.as_deref(), Some("no-store"), "{path}");
    }
    assert!(served.stub.urls().is_empty());
    for path in [
        "/-/api/repositories/octo/public",
        "/-/api/repositories/octo/public/commit-activity",
        "/-/api/repositories/octo/leaky",
        "/-/api/repositories/octo/leaky/commit-activity",
        "/-/api/organizations/octo",
        "/-/api/organizations/octo/repositories",
    ] {
        served.get(&VISITOR, path).await;
    }
    let read = served.stub.urls();
    for (path, content_type, size) in [
        (
            "/-/card/-/archetype/octo/public",
            "image/svg+xml",
            (1200, 630),
        ),
        (
            "/-/card/-/archetype/octo/public?layout=portrait&format=png",
            "image/png",
            (1080, 1920),
        ),
        (
            "/-/card/-/archetype/octo?theme=dark&format=png",
            "image/png",
            (1200, 630),
        ),
        (
            "/-/card/-/archetype/octo?bg=0d1117&fg=e6edf3&accent=2f81f7&v=2",
            "image/svg+xml",
            (1200, 630),
        ),
    ] {
        let image = served.image(path).await;
        assert_eq!(image.status, 200, "{path}: {image:?}");
        assert_eq!(image.content_type.as_deref(), Some(content_type), "{path}");
        assert_eq!(
            image.cache_control.as_deref(),
            Some("public, max-age=300, stale-while-revalidate=86400"),
            "{path}"
        );
        assert!(!image.headers.contains_key("set-cookie"), "{path}");
        match content_type {
            "image/png" => {
                let png = resvg::tiny_skia::Pixmap::decode_png(&image.bytes).unwrap();
                assert_eq!((png.width(), png.height()), size, "{path}");
            }
            _ => {
                let svg = String::from_utf8(image.bytes).unwrap();
                assert!(svg.starts_with("<svg role=\"img\""), "{path}");
                assert!(
                    svg.contains("<title>Personality card of the GitHub "),
                    "{path}"
                );
                assert!(svg.contains("for fun, not a measure of quality"), "{path}");
            }
        }
    }
    for (path, status) in [
        ("/-/card/-/archetype/octo/public?layout=compact", 400),
        ("/-/card/-/archetype/octo/public?animate=1", 400),
        ("/-/card/-/archetype/octo?show=stars", 400),
        ("/-/card/-/archetype/octo?theme=sepia", 400),
        ("/-/card/-/archetype/-octo/public", 400),
        ("/-/card/-/archetype/-octo", 400),
        // Private, or never opened.
        ("/-/card/-/archetype/octo/leaky", 404),
        ("/-/card/-/archetype/octo/secret", 404),
        ("/-/card/-/archetype/kin/unopened", 404),
        ("/-/card/-/archetype/hubot", 404),
    ] {
        let image = served.image(path).await;
        assert_eq!(image.status, status, "{path}: {image:?}");
        assert_eq!(image.cache_control.as_deref(), Some("no-store"), "{path}");
    }
    assert_eq!(served.stub.urls(), read);
}

/// FR-SHARE-15: in public mode, a comparison of two public repositories that were opened has
/// a card, as an SVG or a PNG, in any of BuhTig's themes or in colors of one's own, large
/// alone, which reads what its sides' own cards would. A comparison with a private side, or
/// one that no one opened, has none, and asking for it asks GitHub nothing.
#[tokio::test(flavor = "multi_thread")]
async fn public_comparisons_have_cards() {
    let served = serve("public").await;
    for path in [
        "/-/api/repositories/octo/public",
        "/-/api/repositories/kin/open",
        "/-/api/repositories/octo/leaky",
    ] {
        served.get(&VISITOR, path).await;
    }
    let card = "/-/card/-/compare/octo/public...kin/open";
    // What the sides' dashboards did not read, which their cards show too.
    let image = served.image(card).await;
    assert_eq!(image.status, 200, "{image:?}");
    let read = served.stub.urls();

    for (query, content_type) in [
        ("", "image/svg+xml"),
        ("?theme=dark", "image/svg+xml"),
        ("?format=png", "image/png"),
        ("?theme=glass-dark&format=png", "image/png"),
        ("?bg=0d1117&fg=e6edf3&accent=2f81f7", "image/svg+xml"),
        ("?layout=large&v=2", "image/svg+xml"),
    ] {
        let path = format!("{card}{query}");
        let image = served.image(&path).await;
        assert_eq!(image.status, 200, "{path}: {image:?}");
        assert_eq!(image.content_type.as_deref(), Some(content_type), "{path}");
        // GitHub has neither pull requests nor commit activity of `kin/open` to give, so
        // the card lacks figures that it would show, and is kept only briefly.
        assert_eq!(
            image.cache_control.as_deref(),
            Some("public, max-age=60, stale-while-revalidate=86400"),
            "{path}"
        );
        assert!(!image.headers.contains_key("set-cookie"), "{path}");
        match content_type {
            "image/png" => assert_eq!(&image.bytes[..8], b"\x89PNG\r\n\x1a\n", "{path}"),
            _ => assert!(image.bytes.starts_with(b"<svg role=\"img\""), "{path}"),
        }
    }
    for (path, status) in [
        (format!("{card}?layout=compact"), 400),
        (format!("{card}?animate=1"), 400),
        (format!("{card}?show=stars"), 400),
        (format!("{card}?theme=sepia"), 400),
        ("/-/card/-/compare/octo/public".to_owned(), 400),
        ("/-/card/-/compare/octo/public...octo".to_owned(), 400),
        (
            "/-/card/-/compare/octo/public...octo/public".to_owned(),
            400,
        ),
        (
            "/-/card/-/compare/octo/public...octo/secret".to_owned(),
            404,
        ),
        ("/-/card/-/compare/octo/leaky...octo/public".to_owned(), 404),
        (
            "/-/card/-/compare/octo/public...kin/unopened".to_owned(),
            404,
        ),
        ("/-/card/-/compare/octo...hubot".to_owned(), 404),
    ] {
        let image = served.image(&path).await;
        assert_eq!(image.status, status, "{path}: {image:?}");
        assert_eq!(image.cache_control.as_deref(), Some("no-store"), "{path}");
    }
    // A dashboard's card is where it was.
    let image = served.image("/-/card/octo/public").await;
    assert_eq!(image.status, 200, "{image:?}");
    assert_eq!(served.stub.urls(), read);
}

/// FR-COMP-08 and FR-COMP-09 (AC-16, AC-25): a comparison reads each side as its dashboard
/// does, so a visitor's counts as one load of each side's dashboard (FR-DATA-10), however many
/// of a side's parts it reads. Once both sides are fresh in the shared cache, the comparison's
/// page has a link preview of the two, with the comparison's card as its image
/// (FR-SHARE-15), and serving it asks GitHub nothing.
#[tokio::test(flavor = "multi_thread")]
async fn a_visitors_comparison_is_one_load_of_each_side() {
    let served = serve_with("public", "[limits]\nvisitor_fetches_per_hour = 2").await;
    let compare = "/-/compare/octo/public...kin/open";
    let page = served.get(&VISITOR, compare).await;
    assert_eq!(page.status, 200, "{page:?}");
    assert!(!page.body.contains("og:title"), "{page:?}");
    assert_eq!(served.stub.urls(), Vec::<String>::new());

    for path in [
        "/-/api/repositories/octo/public",
        "/-/api/repositories/kin/open",
        "/-/api/repositories/octo/public/stats",
        "/-/api/repositories/kin/open/languages",
    ] {
        let answer = served.get(&VISITOR, path).await;
        assert_ne!(answer.status, 429, "{path}: {answer:?}");
    }
    let summary = served.get(&VISITOR, "/-/api/repositories/kin/open").await;
    assert_eq!(summary.json()["name"], "kin/open", "{summary:?}");
    // The visitor's two loads are spent.
    let third = served.get(&VISITOR, "/-/api/organizations/octo").await;
    assert_eq!(third.status, 429, "{third:?}");

    let read = served.stub.urls();
    let page = served.get(&VISITOR, compare).await;
    for tag in [
        "<meta property=\"og:title\" content=\"octo/public vs kin/open\">",
        "<meta property=\"og:url\" \
         content=\"https://buhtig.example.com/-/compare/octo/public...kin/open\">",
        "<meta property=\"og:image\" content=\"https://buhtig.example.com/-/card/-/compare/\
         octo/public...kin/open?format=png\">",
        "<meta name=\"twitter:card\" content=\"summary_large_image\">",
    ] {
        assert!(page.body.contains(tag), "{tag}: {page:?}");
    }
    assert_eq!(served.stub.urls(), read);
}

/// FR-COMP-07 and FR-COMP-09 (AC-17): each side of a comparison is the viewer's to see on its
/// own. A side that is private, even one that GitHub gives away, never reaches the shared
/// cache, so the comparison has no link preview, and its page asks GitHub nothing.
#[tokio::test(flavor = "multi_thread")]
async fn comparisons_with_a_private_side_have_no_preview() {
    let served = serve("public").await;
    let public = served
        .get(&VISITOR, "/-/api/repositories/octo/public")
        .await;
    assert_eq!(public.status, 200, "{public:?}");
    for repo in ["secret", "leaky"] {
        let path = format!("/-/api/repositories/octo/{repo}");
        assert_eq!(served.get(&VISITOR, &path).await.status, 404, "{path}");
    }
    let read = served.stub.urls();
    for path in [
        "/-/compare/octo/public...octo/secret",
        "/-/compare/octo/leaky...octo/public",
    ] {
        let page = served.get(&VISITOR, path).await;
        assert_eq!(page.status, 200, "{path}: {page:?}");
        assert!(!page.body.contains("og:title"), "{path}: {page:?}");
    }
    assert_eq!(served.stub.urls(), read);
}

/// FR-SHARE-07, FR-SHARE-08 and FR-SHARE-10: in public mode, a public repository that was
/// opened on BuhTig has badges, which other sites may show, served as cards are, in BuhTig's
/// colors or in the theme or the colors asked for (FR-SHARE-12, FR-SHARE-13). They set
/// no cookie, and they are images, not pages, so nothing may frame them still (NFR-SEC-07).
/// A repository that no one opened, or a private one, has none, and asking for one costs
/// GitHub nothing.
#[tokio::test(flavor = "multi_thread")]
async fn public_repositories_have_badges() {
    let served = serve("public").await;
    for path in [
        "/-/api/repositories/octo/public",
        "/-/api/repositories/octo/leaky",
    ] {
        served.get(&VISITOR, path).await;
    }
    let read = served.stub.urls();

    let image = served.image("/-/badge/octo/public/stars.svg?v=2").await;
    assert_eq!(image.status, 200, "{image:?}");
    assert_eq!(image.content_type.as_deref(), Some("image/svg+xml"));
    assert_eq!(
        image.cache_control.as_deref(),
        Some("public, max-age=300, stale-while-revalidate=86400")
    );
    assert!(
        image.bytes.starts_with(
            b"<svg role=\"img\" aria-label=\"octo/public has 7 stars. Badge by BuhTig.\""
        ),
        "{}",
        String::from_utf8_lossy(&image.bytes)
    );
    assert_eq!(image.headers["x-frame-options"], "DENY");
    assert_eq!(image.headers["x-content-type-options"], "nosniff");
    assert!(!image.headers.contains_key("set-cookie"));

    // FR-SHARE-19: a heartbeat, whose own policy lets only its own CSS apply. It asks for
    // the commit activity that no one opened, once.
    let image = served.image("/-/badge/octo/public/heartbeat.svg").await;
    assert_eq!(image.status, 200, "{image:?}");
    assert_eq!(image.content_type.as_deref(), Some("image/svg+xml"));
    assert_eq!(
        image.cache_control.as_deref(),
        Some("public, max-age=300, stale-while-revalidate=86400")
    );
    let svg = String::from_utf8_lossy(&image.bytes);
    assert!(
        svg.starts_with(
            "<svg role=\"img\" aria-label=\"octo/public has had 3 commits in the last 4 \
             weeks, and 3 in the last 12, most in the week of 3 Nov 2024. Badge by BuhTig.\""
        ),
        "{svg}"
    );
    let policy = image.headers["content-security-policy"].to_str().unwrap();
    assert!(
        policy.starts_with("default-src 'none'; style-src 'sha256-"),
        "{policy}"
    );
    assert!(!image.headers.contains_key("set-cookie"));
    let activity = "https://api.github.com/repos/octo/public/stats/commit_activity";
    let read = [read, vec![activity.to_owned()]].concat();
    assert_eq!(served.stub.urls(), read);

    for path in [
        "/-/badge/octo/public/stars.svg?theme=glass-dark",
        "/-/badge/octo/public/stars.svg?bg=fdf6e3&fg=073642&accent=1d4ed8&v=3",
    ] {
        let image = served.image(path).await;
        assert_eq!(image.status, 200, "{path}: {image:?}");
        assert_eq!(
            image.content_type.as_deref(),
            Some("image/svg+xml"),
            "{path}"
        );
    }

    for (path, status) in [
        ("/-/badge/octo/public/stars.svg?theme=sepia", 400),
        ("/-/badge/octo/public/stars.svg?fg=777777", 400),
        ("/-/badge/octo/public/forks.svg", 404),
        ("/-/badge/octo/public/stars.png", 404),
        ("/-/badge/octo/public/heartbeat.png", 404),
        ("/-/badge/-octo/public/stars.svg", 400),
        ("/-/badge/octo/a%20b/stars.svg", 400),
        ("/-/badge/octo/secret/stars.svg", 404),
        ("/-/badge/octo/leaky/stars.svg", 404),
        ("/-/badge/octo/unopened/stars.svg", 404),
    ] {
        let image = served.image(path).await;
        assert_eq!(image.status, status, "{path}: {image:?}");
        assert_eq!(image.cache_control.as_deref(), Some("no-store"), "{path}");
    }
    assert_eq!(served.stub.urls(), read);
}

/// FR-SHARE-03: a card of a dashboard that was opened reads, once per `cache.ttl`, what it
/// shows that the shared cache lacks, even what no one opened, so that it keeps up to date
/// in a README whether or not anyone opens the dashboard.
#[tokio::test(flavor = "multi_thread")]
async fn cards_read_what_they_show() {
    let served = serve("public").await;
    served
        .get(&VISITOR, "/-/api/repositories/octo/public")
        .await;
    let read = served.stub.urls();
    for _ in 0..3 {
        let card = served.image("/-/card/octo/public?show=issues,pulls").await;
        assert_eq!(card.status, 200, "{card:?}");
        assert_eq!(
            card.cache_control.as_deref(),
            Some("public, max-age=300, stale-while-revalidate=86400")
        );
    }
    assert_eq!(
        served.stub.urls()[read.len()..],
        [
            "https://api.github.com/search/issues?q=repo%3Aocto%2Fpublic+is%3Apr+is%3Aopen&per_page=1"
        ]
    );
}

/// FR-SHARE-10: an operator may turn badges off, and cards that keep up to date with them.
/// Cards stay, of what is fresh, as link previews show them, and never ask GitHub, and the
/// app's page says so, so that Share offers no code to embed them.
#[tokio::test(flavor = "multi_thread")]
async fn operators_may_turn_badges_off() {
    let served = serve_with("public", "[sharing]\nembeds = false").await;
    served
        .get(&VISITOR, "/-/api/repositories/octo/public")
        .await;
    let read = served.stub.urls();
    let image = served.image("/-/badge/octo/public/stars.svg").await;
    assert_eq!(image.status, 404, "{image:?}");
    assert_eq!(image.cache_control.as_deref(), Some("no-store"));
    let card = served.image("/-/card/octo/public").await;
    assert_eq!(card.status, 200, "{card:?}");
    // What is not fresh is left out, and kept only briefly.
    let card = served.image("/-/card/octo/public?show=issues,pulls").await;
    assert_eq!(card.status, 200, "{card:?}");
    assert_eq!(
        card.cache_control.as_deref(),
        Some("public, max-age=60, stale-while-revalidate=86400")
    );
    assert_eq!(served.stub.urls(), read);
    let page = served.get(&VISITOR, "/octo/public").await;
    assert!(page.body.contains(ui::NO_EMBEDS), "{page:?}");
    assert!(page.body.contains("og:image"), "{page:?}");

    let page = serve("public").await.get(&VISITOR, "/").await;
    assert!(!page.body.contains("buhtig-embeds"), "{page:?}");
}

/// FR-SHARE-03 and FR-SHARE-10: in private mode, there are no cards and no badges. Visitors
/// are sent to sign in, as from any other page, and signed-in users get none either.
#[tokio::test(flavor = "multi_thread")]
async fn private_mode_has_no_cards_nor_badges() {
    let served = serve("private").await;
    for path in [
        "/-/card/octo/public",
        "/-/card/octo/public/pulse",
        "/-/card/orgs/octo/insights",
        "/-/card/-/compare/octo/public...kin/open",
        "/-/card/-/milestone/kin/party",
        "/-/card/-/milestone/fest",
        "/-/badge/octo/public/stars.svg",
    ] {
        let answer = served.get(&VISITOR, path).await;
        assert_eq!(answer.status, 303, "{path}: {answer:?}");
    }
    let mona = served.mona().await;
    let public = served.get(&mona, "/-/api/repositories/octo/public").await;
    assert_eq!(public.status, 200, "{public:?}");
    let open = served.get(&mona, "/-/api/repositories/kin/open").await;
    assert_eq!(open.status, 200, "{open:?}");
    for path in ["/-/api/repositories/kin/party", "/-/api/organizations/fest"] {
        let answer = served.get(&mona, path).await;
        assert_eq!(answer.status, 200, "{path}: {answer:?}");
    }
    let highlights = served
        .get(&mona, "/-/api/repositories/octo/public/highlights")
        .await;
    assert_eq!(highlights.status, 200, "{highlights:?}");
    for path in [
        "/-/card/octo/public",
        "/-/card/octo?format=png",
        "/-/card/octo/public/pulse",
        "/-/card/octo/public/pulse?layout=portrait&format=png",
        "/-/card/orgs/octo/insights",
        "/-/card/-/compare/octo/public...kin/open",
        "/-/card/-/milestone/kin/party",
        "/-/card/-/milestone/fest",
        "/-/badge/octo/public/stars.svg",
    ] {
        assert_eq!(served.get(&mona, path).await.status, 404, "{path}");
    }
    for path in ["/octo/public", "/octo/public/pulse"] {
        let page = served.get(&mona, path).await;
        assert!(!page.body.contains("og:image"), "{path}: {page:?}");
    }
}

/// Table 4-2, second row: in either mode, signed-in users see public dashboards, read with
/// their sign-in credential, and nothing private, and keep their history and pins and may
/// refresh.
#[tokio::test(flavor = "multi_thread")]
async fn signed_in_users_see_public_data_and_keep_shortcuts_in_either_mode() {
    for mode in ["public", "private"] {
        let served = serve(mode).await;
        let mona = served.mona().await;

        for page in ["/", "/octo/public", "/-/settings"] {
            let answer = served.get(&mona, page).await;
            assert_eq!(answer.status, 200, "{mode} {page}: {answer:?}");
        }
        let public = served.get(&mona, "/-/api/repositories/octo/public").await;
        assert_eq!(public.status, 200, "{mode}: {public:?}");
        assert_eq!(
            served.octos_repositories(&mona).await,
            [("public".to_owned(), "public".to_owned())],
            "{mode}"
        );
        for repo in ["secret", "inner"] {
            let path = format!("/-/api/repositories/octo/{repo}");
            assert_eq!(served.get(&mona, &path).await.status, 404, "{mode} {path}");
        }
        for (method, path) in [
            (Method::POST, "/-/api/repositories/octo/public/view"),
            (Method::PUT, "/-/api/organizations/octo/pin"),
            (Method::GET, "/-/api/shortcuts"),
            (Method::POST, "/-/api/repositories/octo/public/refresh"),
            (Method::DELETE, "/-/api/history"),
        ] {
            let answer = served.send(&mona, method.clone(), path, None).await;
            assert!(
                (200..300).contains(&answer.status),
                "{mode} {method} {path}: {answer:?}"
            );
        }
        let shortcuts = served.get(&mona, "/-/api/shortcuts").await;
        assert!(
            shortcuts.body.contains(r#""octo""#),
            "{mode}: {shortcuts:?}"
        );
        assert_eq!(
            served.credentials(),
            [format!("Bearer {MONAS_SIGN_IN}")],
            "{mode}"
        );
    }
}

/// Table 4-2, third row, FR-ACC-04, FR-ORG-09 and FR-PAT-06: in either mode, a token user
/// sees the private and internal repositories that their PAT reaches, as such, and every
/// request for them carries the PAT.
#[tokio::test(flavor = "multi_thread")]
async fn token_users_see_what_their_pat_reaches_in_either_mode() {
    for mode in ["public", "private"] {
        let served = serve(mode).await;
        let hubot = served.hubot().await;

        for (repo, visibility) in [
            ("public", "public"),
            ("secret", "private"),
            ("inner", "internal"),
        ] {
            let path = format!("/-/api/repositories/octo/{repo}");
            let answer = served.get(&hubot, &path).await;
            assert_eq!(answer.status, 200, "{mode} {path}: {answer:?}");
            assert_eq!(answer.json()["visibility"], visibility, "{mode} {path}");
        }
        assert_eq!(
            served.octos_repositories(&hubot).await,
            [
                ("public".to_owned(), "public".to_owned()),
                ("secret".to_owned(), "private".to_owned()),
                ("inner".to_owned(), "internal".to_owned()),
            ],
            "{mode}"
        );
        let missing = served.get(&hubot, "/-/api/repositories/octo/missing").await;
        assert_eq!(missing.status, 404, "{mode}");
        assert_eq!(
            served.credentials(),
            [format!("Bearer {HUBOTS_PAT}")],
            "{mode}"
        );
    }
}

/// FR-DNA-01, FR-DNA-02 and FR-DNA-04: a signed-in user's Developer DNA is their own, of
/// their public work, read with the credential they signed in with and kept in their own
/// cache, unless a token user asks for their private work too, which their PAT reads, and
/// which goes with it (FR-PAT-05).
#[tokio::test(flavor = "multi_thread")]
async fn a_developer_dna_is_its_users_own() {
    let served = serve("public").await;
    let mona = served.mona().await;

    let dna = served.get(&mona, "/-/api/me/dna?offset=120").await;
    assert_eq!(dna.status, 200, "{dna:?}");
    let dna = dna.json();
    assert_eq!(dna["login"], "mona");
    assert_eq!(dna["dna"]["archetype"]["kind"], "machine");
    assert_eq!(dna["dna"]["of"], 13);
    assert_eq!(dna["totals"]["commits"], 30);
    assert_eq!(dna["totals"]["pushes"], 1);
    assert_eq!(dna["weeks"].as_array().unwrap().len(), 52);
    assert_eq!(dna["languages"], json!([{"name": "Rust", "commits": 30}]));
    assert_eq!(dna["private"], false);
    assert_eq!(dna["restricted"], 70);
    assert_eq!(dna["offset"], 120);
    assert_eq!(dna["sharing"], true);
    assert_eq!(dna["shared"], Value::Null);
    // Nothing private, though GitHub gave it.
    assert!(!dna.to_string().contains("secret"), "{dna}");
    let monas = format!("Bearer {MONAS_SIGN_IN}");
    assert_eq!(served.credentials_for("/graphql"), [monas.as_str()]);
    assert_eq!(
        served.credentials_for("/users/mona/events/public"),
        [monas.as_str()]
    );
    // Read again from the cache, in another time zone.
    let again = served.get(&mona, "/-/api/me/dna?offset=-300").await;
    assert_eq!(again.json()["offset"], -300);
    assert_eq!(served.credentials_for("/graphql").len(), 1);
    // Mona's own, apart from the shared cache, with no PAT.
    assert_eq!(
        served.psql(
            "SELECT resource_key, user_id IS NOT NULL, credential_id IS NULL \
             FROM cache_entries WHERE resource_key LIKE 'graphql%' \
             OR resource_key LIKE '/users/%' ORDER BY resource_key"
        ),
        "/users/mona/events/public limit=300 fields=type,created_at|t|t\n\
         graphql activity shape=activity-public-1|t|t"
    );

    for (asked, status) in [
        ("offset=841", 400),
        ("offset=noon", 400),
        ("private=yes", 400),
        // Mona has no PAT to read private work with.
        ("private=1", 409),
    ] {
        let answer = served.get(&mona, &format!("/-/api/me/dna?{asked}")).await;
        assert_eq!(answer.status, status, "{asked}: {answer:?}");
    }
    let none = served.get(&mona, "/-/api/me/dna?private=1").await;
    assert_eq!(none.json(), json!({"token": "none"}));

    // Hubot's public DNA is read with what he signed in with, though he has a PAT.
    let hubot = served.hubot().await;
    let public = served.get(&hubot, "/-/api/me/dna").await;
    assert_eq!(public.status, 200, "{public:?}");
    assert_eq!(public.json()["totals"]["commits"], 30);
    assert_eq!(
        served.credentials_for("/graphql")[1],
        format!("Bearer {HUBOTS_SIGN_IN}")
    );
    let private = served.get(&hubot, "/-/api/me/dna?private=1").await;
    assert_eq!(private.status, 200, "{private:?}");
    let private = private.json();
    assert_eq!(private["private"], true);
    assert_eq!(private["totals"]["commits"], 100);
    assert_eq!(private["restricted"], 0);
    let pat = format!("Bearer {HUBOTS_PAT}");
    assert_eq!(served.credentials_for("/graphql")[2], pat);
    assert_eq!(served.credentials_for("/users/hubot/events"), [pat]);
    let keys = "SELECT resource_key, credential_id IS NULL FROM cache_entries \
                WHERE resource_key LIKE 'graphql%' AND user_id = \
                (SELECT id FROM users WHERE login = 'hubot') ORDER BY resource_key";
    assert_eq!(
        served.psql(keys),
        "graphql activity shape=activity-private-1|f\n\
         graphql activity shape=activity-public-1|t"
    );
    // The card of either, for Hubot alone.
    let card = served
        .get(
            &hubot,
            "/-/api/me/dna/card?private=1&frame=retro&theme=dark&layout=card",
        )
        .await;
    assert_eq!(card.status, 200, "{card:?}");
    // Its text is drawn, and said in its alternative text.
    assert!(
        card.body.contains("Developer DNA card of hubot on GitHub"),
        "{card:?}"
    );
    assert!(card.body.contains("Includes private contributions."));
    let wrong = served.get(&hubot, "/-/api/me/dna/card?theme=00ff00").await;
    assert_eq!(wrong.status, 400);

    // Shared with his private work, as he chose.
    let shared = served
        .send(
            &hubot,
            Method::PUT,
            "/-/api/me/dna/share",
            Some(json!({"private": true})),
        )
        .await;
    assert_eq!(shared.json()["private"], true, "{shared:?}");

    // Without his PAT, his private DNA goes, and his public one stays, as does the card he
    // shared, until he stops sharing it.
    let removed = served
        .send(&hubot, Method::DELETE, "/-/api/token", None)
        .await;
    assert_eq!(removed.status, 204, "{removed:?}");
    assert_eq!(
        served.psql(keys),
        "graphql activity shape=activity-public-1|t"
    );
    assert_eq!(served.psql("SELECT count(*) FROM dna_cards"), "1");
    let gone = served.get(&hubot, "/-/api/me/dna?private=1").await;
    assert_eq!((gone.status, gone.json()), (409, json!({"token": "none"})));
}

/// FR-DNA-08, FR-SHARE-22 and FR-PERS-04: a shared Developer DNA card shows anyone with its
/// link what it showed when it was shared, and nothing more, and no one is to index it. It
/// keeps its link when shared again, and leads nowhere once its user stops sharing it or
/// deletes their data.
#[tokio::test(flavor = "multi_thread")]
async fn a_shared_dna_card_lasts_until_its_user_stops_sharing_it() {
    let served = serve("public").await;
    let mona = served.mona().await;

    let shared = served
        .send(
            &mona,
            Method::PUT,
            "/-/api/me/dna/share",
            Some(json!({"frame": "holo", "theme": "dark", "offset": 60})),
        )
        .await;
    assert_eq!(shared.status, 200, "{shared:?}");
    let shared = shared.json();
    let slug = shared["slug"].as_str().unwrap().to_owned();
    assert_eq!(slug.len(), 22);
    assert_eq!(
        (shared["frame"].as_str(), shared["theme"].as_str()),
        (Some("holo"), Some("dark"))
    );
    assert_eq!(
        served.get(&mona, "/-/api/me/dna").await.json()["shared"]["slug"],
        slug.as_str()
    );

    // What anyone sees, who has the link.
    let page = served.image(&format!("/-/api/dna/{slug}")).await;
    assert_eq!(page.status, 200, "{page:?}");
    assert_eq!(page.headers["x-robots-tag"], "noindex");
    let what: Value = serde_json::from_slice(&page.bytes).unwrap();
    assert_eq!(what["login"], "mona");
    assert_eq!(what["dna"]["archetype"]["kind"], "machine");
    assert_eq!(what["frame"], "holo");
    assert!(!what.to_string().contains("mona/tool"), "{what}");
    let image = served
        .image(&format!("/-/card/-/dna/{slug}?format=png&layout=card"))
        .await;
    assert_eq!(image.status, 200, "{image:?}");
    assert_eq!(image.content_type.as_deref(), Some("image/png"));
    assert_eq!(image.cache_control.as_deref(), Some("public, max-age=300"));
    assert_eq!(image.headers["x-robots-tag"], "noindex");
    for asked in [
        "theme=light",
        "frame=classic",
        "layout=portrait",
        "animate=1",
    ] {
        let image = served.image(&format!("/-/card/-/dna/{slug}?{asked}")).await;
        assert_eq!(image.status, 400, "{asked}: {image:?}");
    }
    let page = served.get(&VISITOR, &format!("/-/dna/{slug}")).await;
    assert_eq!(page.status, 200);
    assert!(page.body.contains(ui::NOINDEX), "{page:?}");
    assert!(
        page.body
            .contains(r#"<meta property="og:title" content="Developer DNA of mona">"#),
        "{page:?}"
    );
    assert!(
        page.body
            .contains(&format!("/-/card/-/dna/{slug}?format=png"))
    );
    // A link no one shared, and what is no link.
    for path in ["/-/api/dna/AAAAAAAAAAAAAAAAAAAAAA", "/-/api/dna/nonsense"] {
        assert_eq!(served.get(&VISITOR, path).await.status, 404, "{path}");
    }
    let page = served.get(&VISITOR, "/-/dna/nonsense").await;
    assert_eq!(page.status, 200);
    assert!(page.body.contains(ui::NOINDEX));

    // Shared again, in another frame, at the same link.
    let again = served
        .send(
            &mona,
            Method::PUT,
            "/-/api/me/dna/share",
            Some(json!({"frame": "retro"})),
        )
        .await;
    assert_eq!(again.json()["slug"], slug.as_str());
    let what: Value =
        serde_json::from_slice(&served.image(&format!("/-/api/dna/{slug}")).await.bytes).unwrap();
    assert_eq!(
        (what["frame"].as_str(), what["theme"].as_str()),
        (Some("retro"), Some("light"))
    );
    for wrong in [
        json!({"frame": "gold"}),
        json!({"theme": "00ff00"}),
        json!({"offset": 9000}),
    ] {
        let refused = served
            .send(
                &mona,
                Method::PUT,
                "/-/api/me/dna/share",
                Some(wrong.clone()),
            )
            .await;
        assert_eq!(refused.status, 400, "{wrong}: {refused:?}");
    }

    // No longer shared.
    let stopped = served
        .send(&mona, Method::DELETE, "/-/api/me/dna/share", None)
        .await;
    assert_eq!(stopped.status, 204, "{stopped:?}");
    assert_eq!(
        served
            .get(&VISITOR, &format!("/-/api/dna/{slug}"))
            .await
            .status,
        404
    );
    assert_eq!(
        served.image(&format!("/-/card/-/dna/{slug}")).await.status,
        404
    );
    assert_eq!(
        served.get(&mona, "/-/api/me/dna").await.json()["shared"],
        Value::Null
    );

    // Shared anew, at a new link, which goes with the rest of Mona's data.
    let anew = served
        .send(&mona, Method::PUT, "/-/api/me/dna/share", Some(json!({})))
        .await
        .json();
    let slug = anew["slug"].as_str().unwrap().to_owned();
    assert_eq!(
        served
            .get(&VISITOR, &format!("/-/api/dna/{slug}"))
            .await
            .status,
        200
    );
    let deleted = served
        .send(&mona, Method::DELETE, "/-/api/user", Some(json!({})))
        .await;
    assert_eq!(deleted.status, 204, "{deleted:?}");
    assert_eq!(
        served
            .get(&VISITOR, &format!("/-/api/dna/{slug}"))
            .await
            .status,
        404
    );
    assert_eq!(served.psql("SELECT count(*) FROM dna_cards"), "0");
}

/// FR-DNA-08: in private mode, a signed-in user has their DNA and its card, but shares
/// nothing, and visitors see none.
#[tokio::test(flavor = "multi_thread")]
async fn in_private_mode_no_dna_card_is_shared() {
    let served = serve("private").await;
    let mona = served.mona().await;
    let dna = served.get(&mona, "/-/api/me/dna").await;
    assert_eq!(dna.status, 200, "{dna:?}");
    assert_eq!(dna.json()["sharing"], false);
    let card = served.get(&mona, "/-/api/me/dna/card?format=png").await;
    assert_eq!(card.status, 200, "{card:?}");
    for method in [Method::PUT, Method::DELETE] {
        let answer = served
            .send(
                &mona,
                method.clone(),
                "/-/api/me/dna/share",
                Some(json!({})),
            )
            .await;
        assert_eq!(answer.status, 404, "{method}: {answer:?}");
    }
    assert_eq!(served.psql("SELECT count(*) FROM dna_cards"), "0");
    for path in [
        "/-/api/dna/AAAAAAAAAAAAAAAAAAAAAA",
        "/-/card/-/dna/AAAAAAAAAAAAAAAAAAAAAA",
    ] {
        assert_eq!(served.get(&mona, path).await.status, 404, "{path}");
        assert_ne!(served.get(&VISITOR, path).await.status, 200, "{path}");
    }
}

/// FR-PROF-01 to FR-PROF-08: a profile is its user's own, of their public work, read as their
/// Developer DNA is, from the same entry of their own cache, unless a token user asks for
/// their private work, which its figures then count but its lists never name.
#[tokio::test(flavor = "multi_thread")]
async fn a_profile_is_its_users_own() {
    let served = serve("public").await;
    let mona = served.mona().await;

    let profile = served.get(&mona, "/-/api/me/profile").await;
    assert_eq!(profile.status, 200, "{profile:?}");
    let profile = profile.json();
    let year = &profile["year"];
    assert_eq!(year["login"], "mona");
    assert_eq!(year["weeks"].as_array().unwrap().len(), 52);
    assert_eq!(year["longest_run"]["weeks"], 52);
    assert_eq!(year["totals"]["contributions"], 52);
    assert_eq!(year["totals"]["commits"], 30);
    assert_eq!(year["totals"]["releases"], 1);
    assert_eq!(year["totals"]["repositories"], 1);
    assert_eq!(year["languages"], json!([{"name": "Rust", "commits": 30}]));
    assert_eq!(
        year["owned"],
        json!([{"name": "mona/tool", "language": "Rust", "stars": 12}])
    );
    assert_eq!(year["contributed"], json!([]));
    assert_eq!(year["releases"][0]["tag"], "v1.0.0");
    let first = (ChronoUtc::now() - TimeDelta::days(70))
        .date_naive()
        .to_string();
    assert_eq!(
        year["stamps"],
        json!([{"name": "mona/tool", "language": "Rust", "first": first,
                "contributions": 30, "own": true}])
    );
    assert_eq!(profile["private"], false);
    assert_eq!(profile["restricted"], 70);
    assert_eq!(profile["publishing"], true);
    assert_eq!(profile["published"], Value::Null);
    // Nothing private, though GitHub gave it.
    let said = profile.to_string();
    assert!(
        !said.contains("secret") && !said.contains("hidden"),
        "{said}"
    );
    let monas = format!("Bearer {MONAS_SIGN_IN}");
    assert_eq!(served.credentials_for("/graphql"), [monas.as_str()]);
    // Her Developer DNA reads what her profile did, and asks GitHub for no more of it.
    let dna = served.get(&mona, "/-/api/me/dna").await;
    assert_eq!(dna.status, 200, "{dna:?}");
    assert_eq!(served.credentials_for("/graphql").len(), 1);
    assert_eq!(
        served.psql(
            "SELECT resource_key, credential_id IS NULL FROM cache_entries \
             WHERE resource_key LIKE 'graphql%'"
        ),
        "graphql activity shape=activity-public-1|t"
    );
    for (asked, status) in [("private=yes", 400), ("private=1", 409)] {
        let answer = served
            .get(&mona, &format!("/-/api/me/profile?{asked}"))
            .await;
        assert_eq!(answer.status, status, "{asked}: {answer:?}");
    }

    // Her card, as she would publish it, for her alone.
    let card = served
        .get(&mona, "/-/api/me/profile/card?theme=dark&t=1")
        .await;
    assert_eq!(card.status, 200, "{card:?}");
    assert!(
        card.body.contains("Profile card of mona on GitHub"),
        "{card:?}"
    );
    let wrong = served
        .get(&mona, "/-/api/me/profile/card?theme=00ff00")
        .await;
    assert_eq!(wrong.status, 400);

    // Hubot's private work counts, with his PAT, but no list names it.
    let hubot = served.hubot().await;
    let private = served.get(&hubot, "/-/api/me/profile?private=1").await;
    assert_eq!(private.status, 200, "{private:?}");
    let private = private.json();
    assert_eq!(private["private"], true);
    assert_eq!(private["year"]["totals"]["commits"], 100);
    assert_eq!(private["year"]["totals"]["releases"], 2);
    assert_eq!(private["year"]["stamps"].as_array().unwrap().len(), 1);
    for list in ["owned", "contributed", "releases", "stamps"] {
        let named = private["year"][list].to_string();
        assert!(
            !named.contains("secret") && !named.contains("hidden"),
            "{list}: {named}"
        );
    }
    assert_eq!(
        served.credentials_for("/graphql")[1],
        format!("Bearer {HUBOTS_PAT}")
    );
}

/// FR-PROF-09, FR-PROF-10, FR-SHARE-23 and FR-PERS-04: a published profile shows anyone what
/// its user's profile tells of their public work, and nothing more, and no one is to index
/// it. It is brought up to date as they open their own, is found by their login alone, and
/// is not found once they stop publishing it or delete their data.
#[tokio::test(flavor = "multi_thread")]
async fn a_published_profile_lasts_until_its_user_unpublishes_it() {
    let served = serve("public").await;
    let mona = served.mona().await;

    // Not found until she publishes it.
    for path in ["/-/api/u/mona", "/-/card/-/u/mona"] {
        assert_eq!(served.image(path).await.status, 404, "{path}");
    }
    let page = served.get(&VISITOR, "/-/u/mona").await;
    assert_eq!(page.status, 200);
    assert!(page.body.contains(ui::NOINDEX), "{page:?}");
    assert!(!page.body.contains("og:title"), "{page:?}");

    let published = served
        .send(&mona, Method::PUT, "/-/api/me/profile/publish", None)
        .await;
    assert_eq!(published.status, 200, "{published:?}");
    let published = published.json();
    assert_eq!(published["path"], "/-/u/mona");
    let as_of = published["as_of"].as_str().unwrap().to_owned();
    assert_eq!(
        served.get(&mona, "/-/api/me/profile").await.json()["published"]["path"],
        "/-/u/mona"
    );

    // What anyone sees, at her login, whatever its case.
    let shown = served.image("/-/api/u/MONA").await;
    assert_eq!(shown.status, 200, "{shown:?}");
    assert_eq!(shown.headers["x-robots-tag"], "noindex");
    let what: Value = serde_json::from_slice(&shown.bytes).unwrap();
    assert_eq!(what["year"]["login"], "mona");
    assert_eq!(what["year"]["totals"]["commits"], 30);
    assert_eq!(what["as_of"], as_of.as_str());
    let said = what.to_string();
    for private in ["secret", "hidden", "restricted", "partial"] {
        assert!(!said.contains(private), "{private}: {said}");
    }
    let image = served.image("/-/card/-/u/mona?format=png").await;
    assert_eq!(image.status, 200, "{image:?}");
    assert_eq!(image.content_type.as_deref(), Some("image/png"));
    assert_eq!(image.cache_control.as_deref(), Some("public, max-age=300"));
    assert_eq!(image.headers["x-robots-tag"], "noindex");
    for asked in ["theme=neon", "layout=portrait", "animate=1", "t=1"] {
        let image = served.image(&format!("/-/card/-/u/mona?{asked}")).await;
        assert_eq!(image.status, 400, "{asked}: {image:?}");
    }
    let page = served.get(&VISITOR, "/-/u/mona").await;
    assert!(page.body.contains(ui::NOINDEX), "{page:?}");
    assert!(
        page.body
            .contains(r#"<meta property="og:title" content="mona&#39;s year on GitHub">"#),
        "{page:?}"
    );
    assert!(page.body.contains("/-/card/-/u/mona?format=png"));

    // Brought up to date once she opens her own and it is read anew, past `cache.ttl`.
    let aged = "UPDATE cache_entries SET fetched_at = fetched_at - interval '1 hour', \
                expires_at = expires_at - interval '1 hour'";
    served.psql(aged);
    let own = served.get(&mona, "/-/api/me/profile").await.json();
    assert_eq!(served.credentials_for("/graphql").len(), 2);
    let newer = own["published"]["as_of"].as_str().unwrap().to_owned();
    assert!(newer > as_of, "{newer} after {as_of}");
    let what: Value = serde_json::from_slice(&served.image("/-/api/u/mona").await.bytes).unwrap();
    assert_eq!(what["as_of"], newer.as_str());

    // Hubot's is of his public work, though he sees his private work on his own.
    let hubot = served.hubot().await;
    let published = served
        .send(&hubot, Method::PUT, "/-/api/me/profile/publish", None)
        .await;
    assert_eq!(published.status, 200, "{published:?}");
    served.psql(aged);
    let private = served
        .get(&hubot, "/-/api/me/profile?private=1")
        .await
        .json();
    assert_eq!(private["year"]["totals"]["commits"], 100);
    let what: Value = serde_json::from_slice(&served.image("/-/api/u/hubot").await.bytes).unwrap();
    assert_eq!(what["year"]["totals"]["commits"], 30);
    assert_eq!(what["as_of"], published.json()["as_of"]);

    // Not at her old login once she is known by another.
    served.psql("UPDATE users SET login = 'mona2' WHERE login = 'mona'");
    assert_eq!(served.image("/-/api/u/mona").await.status, 404);
    served.psql("UPDATE users SET login = 'mona' WHERE login = 'mona2'");
    assert_eq!(served.image("/-/api/u/mona").await.status, 200);

    // No longer published, at once.
    let stopped = served
        .send(&mona, Method::DELETE, "/-/api/me/profile/publish", None)
        .await;
    assert_eq!(stopped.status, 204, "{stopped:?}");
    for path in ["/-/api/u/mona", "/-/card/-/u/mona"] {
        assert_eq!(served.image(path).await.status, 404, "{path}");
    }
    assert_eq!(
        served.get(&mona, "/-/api/me/profile").await.json()["published"],
        Value::Null
    );
    assert!(
        !served
            .get(&VISITOR, "/-/u/mona")
            .await
            .body
            .contains("og:title")
    );

    // Published anew, and gone with the rest of her data.
    let anew = served
        .send(&mona, Method::PUT, "/-/api/me/profile/publish", None)
        .await;
    assert_eq!(anew.status, 200, "{anew:?}");
    assert_eq!(served.image("/-/api/u/mona").await.status, 200);
    let deleted = served
        .send(&mona, Method::DELETE, "/-/api/user", Some(json!({})))
        .await;
    assert_eq!(deleted.status, 204, "{deleted:?}");
    assert_eq!(served.image("/-/api/u/mona").await.status, 404);
    assert_eq!(
        served.psql("SELECT count(*) FROM profiles WHERE login = 'mona'"),
        "0"
    );
}

/// FR-PROF-09: in private mode, a signed-in user has their profile and its card, but
/// publishes nothing, and no one sees any.
#[tokio::test(flavor = "multi_thread")]
async fn in_private_mode_no_profile_is_published() {
    let served = serve("private").await;
    let mona = served.mona().await;
    let profile = served.get(&mona, "/-/api/me/profile").await;
    assert_eq!(profile.status, 200, "{profile:?}");
    assert_eq!(profile.json()["publishing"], false);
    let card = served.get(&mona, "/-/api/me/profile/card?format=png").await;
    assert_eq!(card.status, 200, "{card:?}");
    for method in [Method::PUT, Method::DELETE] {
        let answer = served
            .send(&mona, method.clone(), "/-/api/me/profile/publish", None)
            .await;
        assert_eq!(answer.status, 404, "{method}: {answer:?}");
    }
    assert_eq!(served.psql("SELECT count(*) FROM profiles"), "0");
    for path in ["/-/api/u/mona", "/-/card/-/u/mona"] {
        assert_eq!(served.get(&mona, path).await.status, 404, "{path}");
        assert_ne!(served.get(&VISITOR, path).await.status, 200, "{path}");
    }
}

/// FR-ACC-05: to each viewer, a private repository they cannot see is answered as one
/// that does not exist, so that nothing about it shows.
#[tokio::test(flavor = "multi_thread")]
async fn a_private_repository_is_answered_as_a_missing_one() {
    let served = serve("public").await;
    let mona = served.mona().await;
    let hubot = served.hubot().await;

    for (viewer, hidden) in [(&VISITOR, "secret"), (&mona, "inner"), (&hubot, "hidden")] {
        let hidden = served
            .get(viewer, &format!("/-/api/repositories/octo/{hidden}"))
            .await;
        let missing = served.get(viewer, "/-/api/repositories/octo/missing").await;
        assert_eq!(hidden.status, 404, "{hidden:?}");
        assert_eq!(hidden, missing);
    }
}

/// FR-ACC-06: what one user's PAT fetched is never served to another. After Hubot has seen
/// the private repository, Mona and visitors are told it is not found, each by GitHub, for
/// their own credential.
#[tokio::test(flavor = "multi_thread")]
async fn one_users_pat_never_serves_another() {
    let served = serve("public").await;
    let mona = served.mona().await;
    let hubot = served.hubot().await;

    let secret = "/-/api/repositories/octo/secret";
    assert_eq!(served.get(&hubot, secret).await.status, 200);
    assert_eq!(served.octos_repositories(&hubot).await.len(), 3);
    for viewer in [&mona, &VISITOR] {
        assert_eq!(served.get(viewer, secret).await.status, 404);
        assert_eq!(
            served.octos_repositories(viewer).await,
            [("public".to_owned(), "public".to_owned())]
        );
    }
    let pat = format!("Bearer {HUBOTS_PAT}");
    let mona = format!("Bearer {MONAS_SIGN_IN}");
    assert_eq!(
        served.credentials_for("/repos/octo/secret"),
        [pat.as_str(), &mona, APP]
    );
    // Mona's list went to the shared cache, from which the visitor's came.
    assert_eq!(served.credentials_for("/orgs/octo/repos"), [pat, mona]);
}

/// FR-DATA-04, FR-ACC-06: the repositories that the home page offers anyone as viewed
/// last are only those in the shared cache. What a token user's PAT fetched is never among
/// them, even a public repository, until someone reads it without a PAT, and then it is
/// what that read fetched.
#[tokio::test(flavor = "multi_thread")]
async fn what_a_pat_fetched_is_never_offered_as_viewed_last() {
    let served = serve("public").await;
    let mona = served.mona().await;
    let hubot = served.hubot().await;
    let offered = async |viewer: &Viewer| {
        let recent = served.get(viewer, "/-/api/recent").await;
        assert_eq!(recent.status, 200, "{recent:?}");
        let names: Vec<String> = recent.json()["repositories"]
            .as_array()
            .unwrap()
            .iter()
            .map(|repository| repository["name"].as_str().unwrap().to_owned())
            .collect();
        names
    };

    for repo in ["public", "secret", "inner"] {
        let path = format!("/-/api/repositories/octo/{repo}");
        assert_eq!(served.get(&hubot, &path).await.status, 200, "{path}");
    }
    assert_eq!(
        served
            .get(&hubot, "/-/api/organizations/octo/repositories")
            .await
            .status,
        200
    );
    for viewer in [&VISITOR, &mona, &hubot] {
        assert_eq!(offered(viewer).await, Vec::<String>::new());
    }

    // Others read without a PAT, which GitHub answers as not found for the private ones.
    for viewer in [&VISITOR, &mona] {
        for repo in ["public", "secret", "inner", "leaky"] {
            served
                .get(viewer, &format!("/-/api/repositories/octo/{repo}"))
                .await;
        }
    }
    for viewer in [&VISITOR, &mona, &hubot] {
        assert_eq!(offered(viewer).await, ["octo/public"]);
    }
    // Hubot's PAT read the public one first, and visitors' requests were the next to.
    assert_eq!(
        served.credentials_for("/repos/octo/public"),
        [format!("Bearer {HUBOTS_PAT}").as_str(), APP]
    );
}

/// FR-SRCH-10, FR-DATA-04: "Surprise me" picks only what was read without a PAT, and tells
/// nothing of what only a PAT read.
#[tokio::test(flavor = "multi_thread")]
async fn what_a_pat_fetched_is_never_a_surprise() {
    let served = serve("public").await;
    let hubot = served.hubot().await;
    let picked = async || {
        let surprise = served.get(&VISITOR, "/-/api/surprise").await;
        if surprise.status == 404 {
            return Vec::new();
        }
        assert_eq!(surprise.status, 200, "{surprise:?}");
        let mut names: Vec<String> = surprise.json()["picks"]
            .as_array()
            .unwrap()
            .iter()
            .map(|pick| pick["name"].as_str().unwrap().to_owned())
            .collect();
        names.sort();
        names
    };
    let read = async |viewer: &Viewer| {
        for path in [
            "/-/api/repositories/octo/public",
            "/-/api/repositories/octo/secret",
            "/-/api/repositories/octo/inner",
            "/-/api/repositories/octo/secret/commit-activity",
            "/-/api/organizations/octo",
        ] {
            served.get(viewer, path).await;
        }
    };

    read(&hubot).await;
    assert_eq!(picked().await, Vec::<String>::new());
    for path in ["/-/api/surprise/octo", "/-/api/surprise/octo/secret"] {
        let answer = served.get(&VISITOR, path).await;
        assert_eq!(answer.status, 404, "{path}: {answer:?}");
    }

    // A visitor reads them too, which GitHub answers as not found for the private ones.
    read(&VISITOR).await;
    assert_eq!(picked().await, ["octo", "octo/public"]);
    let answer = served.get(&VISITOR, "/-/api/surprise/octo/secret").await;
    assert_eq!(answer.status, 404, "{answer:?}");
}

/// FR-EXPL-01, FR-EXPL-06, FR-DATA-04: Explore lists only what was read without a PAT, picks
/// the repository of the day from it alone, and asks GitHub nothing.
#[tokio::test(flavor = "multi_thread")]
async fn what_a_pat_fetched_is_never_explored() {
    let served = serve("public").await;
    let hubot = served.hubot().await;
    for viewer in [&hubot, &VISITOR] {
        for path in [
            "/-/api/repositories/octo/public",
            "/-/api/repositories/octo/secret",
            "/-/api/repositories/octo/inner",
            "/-/api/repositories/kin/party",
        ] {
            served.get(viewer, path).await;
        }
    }
    // Public, but read with a PAT alone, which keeps it to its user.
    served.get(&hubot, "/-/api/repositories/kin/open").await;
    let asked = served.stub.urls();

    let listed = served.get(&VISITOR, "/-/api/explore?sort=stars").await;
    assert_eq!(listed.status, 200, "{listed:?}");
    let mut names: Vec<String> = listed.json()["repositories"]
        .as_array()
        .unwrap()
        .iter()
        .map(|row| row["name"].as_str().unwrap().to_owned())
        .collect();
    names.sort();
    assert_eq!(names, ["kin/party", "octo/public"]);

    // Of those, the one with something to tell: it turned 4 two days ago.
    let today = served.get(&hubot, "/-/api/explore/today").await;
    assert_eq!(today.status, 200, "{today:?}");
    let today = today.json();
    assert_eq!(today["repository"]["name"], "kin/party");
    assert_eq!(today["reason"]["milestone"]["kind"], "anniversary");
    assert_eq!(today["reason"]["milestone"]["years"], 4);
    assert_eq!(served.stub.urls(), asked);
}

/// FR-EXPL-05: what the operator hides is neither listed nor picked.
#[tokio::test(flavor = "multi_thread")]
async fn operators_may_keep_repositories_off_explore() {
    let served = serve_with("public", "[explore]\nhidden = [\"KIN/party\"]").await;
    for path in [
        "/-/api/repositories/octo/public",
        "/-/api/repositories/kin/party",
        "/-/api/repositories/kin/open",
    ] {
        served.get(&VISITOR, path).await;
    }
    let listed = served.get(&VISITOR, "/-/api/explore?sort=stars").await;
    let listed = listed.json();
    let mut names: Vec<&str> = listed["repositories"]
        .as_array()
        .unwrap()
        .iter()
        .map(|row| row["name"].as_str().unwrap())
        .collect();
    names.sort_unstable();
    assert_eq!(names, ["kin/open", "octo/public"]);
    let today = served.get(&VISITOR, "/-/api/explore/today").await.json();
    assert_ne!(today["repository"]["name"], "kin/party");
}

/// FR-EXPL-07: Explore's page may be indexed, and is previewed by the repository of the day,
/// with its summary card.
#[tokio::test(flavor = "multi_thread")]
async fn the_explore_page_is_indexed_and_previewed_by_the_repository_of_the_day() {
    let served = serve("public").await;
    served.get(&VISITOR, "/-/api/repositories/kin/party").await;
    let page = served.get(&VISITOR, "/-/explore?sort=stars").await;
    assert_eq!(page.status, 200, "{page:?}");
    for tag in [
        r#"<meta property="og:title" content="Explore what is busy on this BuhTig">"#,
        r#"<meta property="og:url" content="https://buhtig.example.com/-/explore">"#,
        r#"<meta property="og:image" content="https://buhtig.example.com/-/card/kin/party?format=png">"#,
        r#"<meta name="twitter:card" content="summary_large_image">"#,
    ] {
        assert!(page.body.contains(tag), "{tag}: {page:?}");
    }
    assert!(
        page.body
            .contains("Repository of the day: kin/party turned 4 years old on "),
        "{page:?}"
    );
    assert!(!page.body.contains(ui::NOINDEX), "{page:?}");
    assert!(!page.body.contains(ui::PRIVATE), "{page:?}");
}

/// FR-EXPL-06: a private instance has no Explore, not even for those signed in, and every
/// page tells the UI so.
#[tokio::test(flavor = "multi_thread")]
async fn private_mode_has_no_explore() {
    let served = serve("private").await;
    let mona = served.mona().await;
    let public = served.get(&mona, "/-/api/repositories/octo/public").await;
    assert_eq!(public.status, 200, "{public:?}");
    for path in ["/-/api/explore", "/-/api/explore/today"] {
        assert_eq!(served.get(&mona, path).await.status, 404, "{path}");
    }
    for path in ["/-/explore", "/", "/octo/public"] {
        let page = served.get(&mona, path).await;
        assert_eq!(page.status, 200, "{path}: {page:?}");
        assert!(page.body.contains(ui::PRIVATE), "{path}: {page:?}");
    }
    let page = served.get(&mona, "/-/explore").await;
    assert!(!page.body.contains("og:"), "{page:?}");
}

/// FR-DATA-04: once visitors, signed-in users and a token user have all looked at
/// everything, the shared cache holds nothing that GitHub marks private or internal, and
/// everything read with the PAT is in its user's private cache, under that PAT. As a
/// safeguard, a private repository that GitHub gives without a PAT is answered as not
/// found, and kept out of the shared cache.
#[tokio::test(flavor = "multi_thread")]
async fn the_shared_cache_holds_nothing_private_once_everyone_has_looked() {
    let served = serve("public").await;
    let mona = served.mona().await;
    let hubot = served.hubot().await;

    for viewer in [&VISITOR, &mona, &hubot] {
        for path in [
            "/-/api/organizations/octo",
            "/-/api/organizations/octo/stats",
            "/-/api/organizations/octo/repositories",
            "/-/api/repositories/octo/public",
            "/-/api/repositories/octo/secret",
            "/-/api/repositories/octo/inner",
            "/-/api/repositories/octo/missing",
        ] {
            served.get(viewer, path).await;
        }
        let leaky = served.get(viewer, "/-/api/repositories/octo/leaky").await;
        let expected = if viewer.0 == hubot.0 { 200 } else { 404 };
        assert_eq!(leaky.status, expected, "{leaky:?}");
    }

    const PRIVATE: &str = r#"jsonb_path_exists(data, 'lax $.** ? (@.private == true || @.visibility == "private" || @.visibility == "internal")')"#;
    assert_eq!(
        served.psql(&format!(
            "SELECT count(*) FILTER (WHERE {PRIVATE}), \
                count(*) FILTER (WHERE user_id IS NOT NULL OR credential_id IS NOT NULL), \
                count(*) > 0 \
             FROM cache_entries WHERE scope = 'shared'"
        )),
        "0|0|t",
        "the shared cache is empty, holds something private, or belongs to someone"
    );
    let hubot = served.psql("SELECT id FROM users WHERE login = 'hubot'");
    let pat = served.psql(&format!(
        "SELECT id FROM credentials WHERE user_id = {hubot} AND kind = 'pat'"
    ));
    assert_eq!(
        served.psql(&format!(
            "SELECT scope, user_id, credential_id, bool_or({PRIVATE}) FROM cache_entries \
             WHERE scope <> 'shared' GROUP BY scope, user_id, credential_id"
        )),
        format!("user:{hubot}|{hubot}|{pat}|t")
    );
}
