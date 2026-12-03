//! Summary cards of dashboards (FR-SHARE-01 to FR-SHARE-05): an image of a repository's or an
//! organization's headline figures, at `/-/card/{owner}/{repo}` or `/-/card/{org}`, that
//! people can post or put in a README, and that is its dashboard's link-preview image
//! (FR-NAV-06). `?theme=dark` draws it in the dark theme rather than the light one, and
//! `?format=png` as a PNG rather than an SVG, for the sites that take no SVG. Both are
//! 1200 by 630 pixels.
//!
//! A card tells only what the shared cache holds while it is fresh, as a link preview does
//! ([`crate::preview`]): public data (FR-DATA-04), no older than what a visitor's dashboard
//! shows (FR-ACC-07). Serving one never asks GitHub, so a dashboard that no one has opened
//! within `cache.ttl` has no card, nor does a private resource, nor any in private mode.
//! Of what the dashboard reads, a card needs only the resource itself; it leaves out what
//! else is not fresh.
//!
//! Cards are drawn in process (CON-06), in [`render`], which costs some CPU, so no more
//! than [`RENDERS`] are drawn at once, and the last [`MEMO`] that were drawn are kept, to
//! be served again while what they show has not changed (NFR-CAP-01).
//!
//! Public repositories' [`badge`]s, which other sites show, are drawn here too, alike.

pub mod badge;
mod draw;
mod render;

pub(crate) use render::{HEIGHT, WIDTH};

use std::collections::VecDeque;
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use axum::body::Bytes;
use axum::extract::{Path, RawQuery, State};
use axum::http::{StatusCode, header};
use axum::response::{IntoResponse, Response};
use sea_orm::entity::prelude::ChronoUtc;
use sea_orm::sea_query::prelude::chrono::DateTime;
use serde_json::Value;
use tokio::sync::Semaphore;
use tracing::error;
use url::Url;

use crate::accounts::is_account_name;
use crate::cache::Cache;
use crate::preview::summary;
use crate::repositories::{self, is_repository_name, names, status, text};
use crate::{github, organizations};
use render::drawable;

/// Where cards are, before their dashboard's path.
const PREFIX: &str = "/-/card";

/// The most cards drawn at once.
const RENDERS: usize = 2;

/// How many of the cards last drawn are kept.
const MEMO: usize = 64;

/// The longest that those who fetch a card may keep it, if `cache.ttl` is longer.
const MAX_AGE: Duration = Duration::from_secs(5 * 60);

// What cards say, kept apart from how they are drawn so that it can be translated
// (NFR-UX-07).

const REPOSITORY: &str = "Repository";
const ORGANIZATION: &str = "Organization";
const STARS: &str = "Stars";
const FORKS: &str = "Forks";
const ISSUES: &str = "Open issues";
const PULLS: &str = "Open pull requests";
const RELEASE: &str = "Latest release";
const REPOSITORIES: &str = "Public repositories";
const LANGUAGE: &str = "Top language";
const MOST_STARRED: &str = "Most starred";
const ACTIVITY_NONE: &str = "No commits in the last 52 weeks";
/// When the card was drawn, with `{day}` for the day, such as "1 Dec 2026".
const AS_OF: &str = "As of {day}";

/// The label of a latest release made on `day`.
fn released(day: &str) -> String {
    format!("Latest release, {day}")
}

/// What a repository's commit-activity chart shows, for `commits` in all.
fn activity(commits: u64) -> String {
    format!(
        "{} in the last 52 weeks",
        counted(commits, "commit", "commits")
    )
}

/// What a link preview's image shows of the repository `name` (FR-NAV-06, FR-SHARE-05),
/// before BuhTig reads what its card shows.
pub(crate) fn repository_preview_alt(name: &str) -> String {
    format!(
        "Summary card of the GitHub repository {name}: its stars, forks, open issues and pull \
         requests, latest release, and commit activity."
    )
}

/// What a link preview's image shows of the organization `name`, as
/// [`repository_preview_alt`] says it.
pub(crate) fn organization_preview_alt(name: &str) -> String {
    format!(
        "Summary card of the GitHub organization {name}: its public repositories, their stars \
         and top language, and the most starred of them."
    )
}

/// What a repository's card shows, in words (FR-SHARE-05).
fn repository_alt(repository: &Repository) -> String {
    let mut parts = Vec::new();
    if let Some(stars) = repository.stars {
        parts.push(counted(stars, "star", "stars"));
    }
    if let Some(forks) = repository.forks {
        parts.push(counted(forks, "fork", "forks"));
    }
    if let Some(open) = &repository.open {
        parts.push(counted(open.issues, "open issue", "open issues"));
        parts.push(counted(
            open.pulls,
            "open pull request",
            "open pull requests",
        ));
    }
    if let Some(release) = &repository.release {
        parts.push(match &release.day {
            Some(day) => format!("latest release {} of {day}", release.tag),
            None => format!("latest release {}", release.tag),
        });
    }
    if let Some(weeks) = &repository.weeks {
        parts.push(activity(weeks.iter().sum()));
    }
    let name = format!("{}/{}", repository.owner, repository.repo);
    alt(&format!("the GitHub repository {name}"), &parts)
}

/// What an organization's card shows, in words (FR-SHARE-05).
fn organization_alt(organization: &Organization) -> String {
    let mut parts = Vec::new();
    if let Some(repositories) = &organization.repositories {
        let count = counted(
            repositories.count,
            "public repository",
            "public repositories",
        );
        parts.push(match repositories.truncated {
            true => format!("over {count}"),
            false => count,
        });
        parts.push(format!(
            "{} in all",
            counted(repositories.stars, "star", "stars")
        ));
        if let Some(language) = &repositories.language {
            parts.push(format!("mostly in {language}"));
        }
        if !repositories.top.is_empty() {
            let top: Vec<&str> = repositories
                .top
                .iter()
                .map(|(name, _)| name.as_str())
                .collect();
            parts.push(format!("most starred: {}", top.join(", ")));
        }
    }
    alt(
        &format!("the GitHub organization {}", organization.login),
        &parts,
    )
}

/// That the card is of `subject`, and shows `parts`.
fn alt(subject: &str, parts: &[String]) -> String {
    match parts {
        [] => format!("Summary card of {subject}."),
        [only] => format!("Summary card of {subject}: {only}."),
        [first, last] => format!("Summary card of {subject}: {first} and {last}."),
        [first @ .., last] => format!(
            "Summary card of {subject}: {}, and {last}.",
            first.join(", ")
        ),
    }
}

/// `count` with its `one` or `many` noun, as "1 star" or "1,234 stars".
fn counted(count: u64, one: &str, many: &str) -> String {
    match count {
        1 => format!("1 {one}"),
        count => format!("{} {many}", grouped(count)),
    }
}

/// `number` with its thousands apart, as "12,345".
fn grouped(number: u64) -> String {
    let digits = number.to_string();
    let mut grouped = String::with_capacity(digits.len() + digits.len() / 3);
    for (at, digit) in digits.chars().enumerate() {
        if at > 0 && (digits.len() - at).is_multiple_of(3) {
            grouped.push(',');
        }
        grouped.push(digit);
    }
    grouped
}

/// `number` compactly, as the UI shows large numbers (UI-06): "999", "1.2K", "12.3K",
/// "1.5M", with one decimal at most.
fn compact(number: u64) -> String {
    const UNITS: [&str; 4] = ["K", "M", "B", "T"];
    if number < 1000 {
        return number.to_string();
    }
    let mut value = number as f64;
    for unit in UNITS {
        value /= 1000.0;
        let rounded = (value * 10.0).round() / 10.0;
        if rounded < 1000.0 || unit == UNITS[UNITS.len() - 1] {
            let shown = format!("{rounded:.1}");
            let shown = shown.strip_suffix(".0").unwrap_or(&shown);
            return format!("{shown}{unit}");
        }
    }
    unreachable!("the last unit takes any number")
}

/// The theme a card is drawn in.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Theme {
    Light,
    Dark,
}

/// The kind of image a card is served as.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Format {
    Svg,
    Png,
}

impl Format {
    fn content_type(self) -> &'static str {
        match self {
            Format::Svg => "image/svg+xml",
            Format::Png => "image/png",
        }
    }
}

/// What a card shows.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
struct Card {
    subject: Subject,
    /// Where its dashboard is, without the scheme, such as
    /// `buhtig.example.com/owner/repo`.
    address: String,
    /// The day it was drawn, such as "1 Dec 2026".
    day: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
enum Subject {
    Repository(Repository),
    Organization(Organization),
}

/// What a repository's card shows, with the names as GitHub spells them, of which only
/// the name is sure to be known.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
struct Repository {
    owner: String,
    repo: String,
    description: Option<String>,
    stars: Option<u64>,
    forks: Option<u64>,
    open: Option<Open>,
    release: Option<Release>,
    /// Commits in each of the last 52 weeks, oldest first.
    weeks: Option<Vec<u64>>,
}

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
struct Open {
    issues: u64,
    pulls: u64,
}

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
struct Release {
    tag: String,
    /// When it was published, such as "2 Nov 2026".
    day: Option<String>,
}

/// What an organization's card shows.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
struct Organization {
    login: String,
    /// Its display name, if it has one.
    name: Option<String>,
    description: Option<String>,
    repositories: Option<Repositories>,
}

/// An organization's public repositories, as its dashboard reads them (FR-ORG-02).
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
struct Repositories {
    count: u64,
    /// Whether it has more than BuhTig reads (FR-ORG-08).
    truncated: bool,
    stars: u64,
    language: Option<String>,
    /// The most starred, the most first, with their stars.
    top: Vec<(String, u64)>,
}

/// Images drawn in process, such as cards and badges, each `K` once while it is among the
/// last `memo` drawn, and no more than [`RENDERS`] at once (NFR-CAP-01).
struct Drawer<K> {
    memo: usize,
    renders: Semaphore,
    /// The images last drawn, the last last.
    drawn: Mutex<VecDeque<(K, Bytes)>>,
}

impl<K: Clone + PartialEq + Send + 'static> Drawer<K> {
    fn new(memo: usize) -> Drawer<K> {
        Drawer {
            memo,
            renders: Semaphore::new(RENDERS),
            drawn: Mutex::new(VecDeque::with_capacity(memo)),
        }
    }

    /// The image of `key`, drawn by `draw` unless it was lately, or why it cannot be.
    async fn image(
        &self,
        key: K,
        draw: impl FnOnce(&K) -> Result<Vec<u8>, String> + Send + 'static,
    ) -> Result<Bytes, String> {
        if let Some(image) = self.drawn(&key) {
            return Ok(image);
        }
        let _permit = self.renders.acquire().await.expect("never closed");
        // Another request may have drawn it while this one waited.
        if let Some(image) = self.drawn(&key) {
            return Ok(image);
        }
        let drawing = key.clone();
        let image = tokio::task::spawn_blocking(move || draw(&drawing))
            .await
            .map_err(|error| error.to_string())??;
        let image = Bytes::from(image);
        self.keep(key, image.clone());
        Ok(image)
    }

    /// The image of `key`, if it was drawn lately, which is then the last drawn.
    fn drawn(&self, key: &K) -> Option<Bytes> {
        let mut drawn = self.drawn.lock().unwrap_or_else(PoisonError::into_inner);
        let at = drawn.iter().position(|(drawn, _)| drawn == key)?;
        let entry = drawn.remove(at)?;
        let image = entry.1.clone();
        drawn.push_back(entry);
        Some(image)
    }

    /// Keeps the image of `key`, in place of the one drawn longest ago if there are `memo`.
    fn keep(&self, key: K, image: Bytes) {
        let mut drawn = self.drawn.lock().unwrap_or_else(PoisonError::into_inner);
        if drawn.len() == self.memo {
            drawn.pop_front();
        }
        drawn.push_back((key, image));
    }
}

pub struct Cards {
    cache: Arc<Cache>,
    /// Where BuhTig is reached, which a card's footer names.
    public_url: Url,
    /// How long, in seconds, those who fetch a card may keep it.
    max_age: u64,
    drawer: Drawer<(Card, Theme, Format)>,
}

impl Cards {
    /// Cards from `cache`, kept by those who fetch them no longer than `ttl`, and not over
    /// [`MAX_AGE`].
    pub fn new(cache: Arc<Cache>, public_url: Url, ttl: Duration) -> Cards {
        Cards {
            cache,
            public_url,
            max_age: max_age(ttl),
            drawer: Drawer::new(MEMO),
        }
    }

    /// The card of the repository `owner/repo`, if the shared cache holds it fresh. Names
    /// must be checked.
    async fn repository(&self, owner: &str, repo: &str) -> Option<Card> {
        let dashboard = format!("/{owner}/{repo}");
        let data = self.one(&dashboard, ["repos", owner, repo]).await?;
        let name = data
            .get("full_name")
            .and_then(Value::as_str)
            .filter(|name| names(name).is_some())?;
        // What is under it is read by the names GitHub gave, as the dashboard reads it.
        let (pulls, latest, activity) = (
            repositories::open_pulls(name),
            repositories::latest_release(name),
            repositories::activity(name),
        );
        let (pulls, latest, activity) = tokio::join!(
            self.read(&dashboard, &pulls),
            self.optional(&dashboard, &latest),
            self.read(&dashboard, &activity),
        );
        let open = pulls
            .as_ref()
            .and_then(repositories::total)
            .and_then(|pulls| {
                Some(Open {
                    issues: repositories::open_issues(&data, pulls)?,
                    pulls,
                })
            });
        let release = latest
            .flatten()
            .as_ref()
            .and_then(repositories::release)
            .and_then(|release| {
                Some(Release {
                    tag: drawable(release.get("tag")?.as_str()?)?,
                    day: release
                        .get("published_at")
                        .and_then(Value::as_str)
                        .and_then(day_of),
                })
            });
        let weeks = activity
            .as_ref()
            .and_then(repositories::weeks)
            .map(|weeks| {
                weeks
                    .iter()
                    .filter_map(|week| week.get("commits")?.as_u64())
                    .collect()
            });
        let (owner, repo) = names(name)?;
        let count = |key| data.get(key).and_then(Value::as_u64);
        Some(self.card(
            name,
            Subject::Repository(Repository {
                owner: owner.to_owned(),
                repo: repo.to_owned(),
                description: described(&data, "description"),
                stars: count("stargazers_count"),
                forks: count("forks_count"),
                open,
                release,
                weeks,
            }),
        ))
    }

    /// The card of the organization `org`, if the shared cache holds it fresh: as its
    /// dashboard reads it, or else as the search box read it before it opened the dashboard
    /// (FR-SRCH-06), as a link preview has it. A name must be checked.
    async fn organization(&self, org: &str) -> Option<Card> {
        let dashboard = format!("/{org}");
        let (data, about) = match self.one(&dashboard, ["orgs", org]).await {
            Some(data) => (data, "description"),
            None => {
                let data = self.one(&dashboard, ["users", org]).await?;
                // Users have no dashboards (FR-SRCH-06).
                if data.get("type").and_then(Value::as_str) != Some("Organization") {
                    return None;
                }
                // GitHub gives an organization's description as its `bio` here.
                (data, "bio")
            }
        };
        let login = organizations::login(&data)?;
        let list = self
            .cache
            .fresh_shared_list_of(
                &dashboard,
                &organizations::repositories_path(login),
                self.cache.org_repositories(),
                &organizations::REPOSITORY_FIELDS,
            )
            .await
            .unwrap_or_else(|error| {
                error!("cannot read a summary card: {error}");
                None
            });
        let repositories = list.map(|list| {
            let figures = organizations::figures(&list);
            let top = organizations::top(&list);
            let top = top["repositories"].as_array().map(|top| {
                top.iter()
                    .filter_map(|repository| {
                        let name = repository.get("name")?.as_str()?;
                        Some((name.to_owned(), repository.get("stars")?.as_u64()?))
                    })
                    .collect()
            });
            Repositories {
                count: figures["repositories"].as_u64().unwrap_or(0),
                truncated: figures["truncated"].as_bool().unwrap_or(false),
                stars: figures["stars"].as_u64().unwrap_or(0),
                language: figures["top_language"].as_str().and_then(drawable),
                top: top.unwrap_or_default(),
            }
        });
        Some(self.card(
            login,
            Subject::Organization(Organization {
                login: login.to_owned(),
                name: described(&data, "name"),
                description: described(&data, about),
                repositories,
            }),
        ))
    }

    /// A card of `subject`, whose dashboard is at `/{name}`, drawn today.
    fn card(&self, name: &str, subject: Subject) -> Card {
        let host = self.public_url.host_str().unwrap_or_default();
        let port = self
            .public_url
            .port()
            .map(|port| format!(":{port}"))
            .unwrap_or_default();
        Card {
            subject,
            address: format!("{host}{port}/{name}"),
            day: ChronoUtc::now().format(DAY).to_string(),
        }
    }

    /// What the shared cache holds, fresh, for a dashboard's resource at `segments`.
    async fn one<'a>(
        &self,
        dashboard: &str,
        segments: impl IntoIterator<Item = &'a str>,
    ) -> Option<Value> {
        self.read(dashboard, &github::Path::new(segments).ok()?)
            .await
    }

    async fn read(&self, dashboard: &str, path: &github::Path) -> Option<Value> {
        self.cache
            .fresh_shared(dashboard, path)
            .await
            .unwrap_or_else(|error| {
                error!("cannot read a summary card: {error}");
                None
            })
    }

    async fn optional(&self, dashboard: &str, path: &github::Path) -> Option<Option<Value>> {
        self.cache
            .fresh_shared_optional(dashboard, path)
            .await
            .unwrap_or_else(|error| {
                error!("cannot read a summary card: {error}");
                None
            })
    }

    /// `card` as an image, drawn unless it was lately, or 404 if there is none.
    async fn serve(&self, card: Option<Card>, theme: Theme, format: Format) -> Response {
        let Some(card) = card else {
            return status(StatusCode::NOT_FOUND);
        };
        let drawn = self
            .drawer
            .image((card, theme, format), |(card, theme, format)| {
                let source = draw::source(card, *theme);
                match format {
                    Format::Svg => render::svg(&source, &card.alt()),
                    Format::Png => render::png(&source),
                }
            })
            .await;
        match drawn {
            Ok(image) => image_response(format.content_type(), self.max_age, image),
            Err(error) => {
                error!("cannot draw a summary card: {error}");
                status(StatusCode::INTERNAL_SERVER_ERROR)
            }
        }
    }
}

/// How long, in seconds, those who fetch an image of what the cache holds may keep it: no
/// longer than it stays fresh, `ttl`, and not over [`MAX_AGE`].
fn max_age(ttl: Duration) -> u64 {
    ttl.min(MAX_AGE).as_secs()
}

/// `image`, of `content_type`, which those who fetch it may keep for `max_age` seconds.
fn image_response(content_type: &'static str, max_age: u64, image: Bytes) -> Response {
    (
        [
            (header::CONTENT_TYPE, content_type.to_owned()),
            (header::CACHE_CONTROL, format!("public, max-age={max_age}")),
        ],
        image,
    )
        .into_response()
}

impl Card {
    /// What it shows, in words (FR-SHARE-05).
    fn alt(&self) -> String {
        match &self.subject {
            Subject::Repository(repository) => repository_alt(repository),
            Subject::Organization(organization) => organization_alt(organization),
        }
    }
}

/// How a card writes a day, such as "1 Dec 2026".
const DAY: &str = "%-d %b %Y";

/// The day of the timestamp `at`, as a card writes it.
fn day_of(at: &str) -> Option<String> {
    DateTime::parse_from_rfc3339(at)
        .ok()
        .map(|at| at.format(DAY).to_string())
}

/// The text of `data`'s member `key`, on one line, as much as the card's fonts can draw,
/// if it has any.
fn described(data: &Value, key: &str) -> Option<String> {
    text(data, key)
        .map(summary)
        .and_then(|text| drawable(&text))
}

/// The URL of the PNG card of the dashboard at `path`, such as `/owner/repo`, as a link
/// preview's image: in the light theme, since chat tools show it on their own background.
pub(crate) fn image_url(public_url: &Url, path: &str) -> Option<Url> {
    public_url.join(&format!("{PREFIX}{path}?format=png")).ok()
}

/// The theme and format that a card's query asks for, light and SVG unless it says
/// otherwise, or `None` if it asks for one there is not. Other parameters are let be, such
/// as those that README authors add to have an image fetched anew.
fn options(query: Option<&str>) -> Option<(Theme, Format)> {
    let (mut theme, mut format) = (Theme::Light, Format::Svg);
    for (key, value) in url::form_urlencoded::parse(query.unwrap_or_default().as_bytes()) {
        match (key.as_ref(), value.as_ref()) {
            ("theme", "light") => theme = Theme::Light,
            ("theme", "dark") => theme = Theme::Dark,
            ("format", "svg") => format = Format::Svg,
            ("format", "png") => format = Format::Png,
            ("theme" | "format", _) => return None,
            _ => {}
        }
    }
    Some((theme, format))
}

/// `/-/card/{owner}/{repo}`: the card of a repository's dashboard, as an image, or 404 if
/// there is none, as in private mode. A name that cannot be a repository's, or a theme or
/// format there is not, is 400.
pub async fn repository(
    State(cards): State<Option<Arc<Cards>>>,
    Path((owner, repo)): Path<(String, String)>,
    RawQuery(query): RawQuery,
) -> Response {
    let Some(cards) = cards else {
        return status(StatusCode::NOT_FOUND);
    };
    let Some((theme, format)) = options(query.as_deref()) else {
        return status(StatusCode::BAD_REQUEST);
    };
    if !is_account_name(&owner) || !is_repository_name(&repo) {
        return status(StatusCode::BAD_REQUEST);
    }
    let card = cards.repository(&owner, &repo).await;
    cards.serve(card, theme, format).await
}

/// `/-/card/{org}`: the card of an organization's dashboard, as [`repository`] serves a
/// repository's.
pub async fn organization(
    State(cards): State<Option<Arc<Cards>>>,
    Path(org): Path<String>,
    RawQuery(query): RawQuery,
) -> Response {
    let Some(cards) = cards else {
        return status(StatusCode::NOT_FOUND);
    };
    let Some((theme, format)) = options(query.as_deref()) else {
        return status(StatusCode::BAD_REQUEST);
    };
    if !is_account_name(&org) {
        return status(StatusCode::BAD_REQUEST);
    }
    let card = cards.organization(&org).await;
    cards.serve(card, theme, format).await
}

#[cfg(test)]
mod tests {
    use axum::http::HeaderMap;
    use resvg::tiny_skia::Pixmap;

    use crate::preview::escape;

    use super::*;
    use crate::cache::Viewer;
    use crate::config::{CacheConfig, DatabaseConfig, LimitsConfig, Secret};
    use crate::db;
    use crate::github::stub::{Stub, answer, client};
    use crate::test_cluster::cluster;
    use crate::visitors::Visitor;

    /// The first week of the stub's commit activity, a Sunday.
    pub(super) const WEEK: i64 = 1_730_592_000;

    /// A stub GitHub with a repository that has all a card shows, others with less, and an
    /// organization. Like GitHub, it ignores the case of names.
    pub(super) fn github() -> Arc<Stub> {
        Stub::new(answers)
    }

    /// How the stub GitHub of [`github`] answers `request`.
    pub(super) fn answers(
        request: &axum::http::Request<Bytes>,
    ) -> Result<axum::http::Response<Bytes>, github::Error> {
        {
            let path = request.uri().path().to_ascii_lowercase();
            let query = request.uri().query().unwrap_or_default().to_owned();
            match path.as_str() {
                "/repos/acme/widget" => answer(
                    200,
                    &[],
                    r#"{"full_name": "Acme/Widget", "private": false,
                        "description": " <b>\"Widgets\" & 'more'</b>\n\tfor all 🚀",
                        "stargazers_count": 12345, "forks_count": 678,
                        "open_issues_count": 100, "subscribers_count": 9}"#,
                ),
                "/search/issues" if query.contains("Acme%2FWidget") => {
                    answer(200, &[], r#"{"total_count": 10, "items": []}"#)
                }
                "/repos/acme/widget/releases/latest" => answer(
                    200,
                    &[],
                    r#"{"tag_name": "v1.2.3", "published_at": "2026-11-02T10:00:00Z",
                        "html_url": "https://github.com/Acme/Widget/releases/tag/v1.2.3"}"#,
                ),
                "/repos/acme/widget/stats/commit_activity" => {
                    let weeks: Vec<String> = (0..52)
                        .map(|week| {
                            let start = WEEK + week * 7 * 24 * 60 * 60;
                            format!(r#"{{"week": {start}, "total": {}, "days": []}}"#, week % 5)
                        })
                        .collect();
                    answer(200, &[], &format!("[{}]", weeks.join(",")))
                }
                "/repos/acme/plain" => answer(
                    200,
                    &[],
                    r#"{"full_name": "Acme/plain", "stargazers_count": 1, "forks_count": 0,
                        "open_issues_count": 0}"#,
                ),
                "/repos/acme/faraway" => answer(
                    200,
                    &[],
                    r#"{"full_name": "Acme/faraway", "description": "一个快速的 parser"}"#,
                ),
                "/orgs/acme" => answer(
                    200,
                    &[],
                    r#"{"login": "Acme", "type": "Organization", "name": "Acme Inc",
                        "description": "We make widgets."}"#,
                ),
                "/orgs/acme/repos" => answer(
                    200,
                    &[],
                    r#"[{"name": "widget", "full_name": "Acme/widget", "language": "Rust",
                         "stargazers_count": 12345, "forks_count": 10},
                        {"name": "gadget", "full_name": "Acme/gadget", "language": "Rust",
                         "stargazers_count": 99, "forks_count": 1},
                        {"name": "docs", "full_name": "Acme/docs", "language": "HTML",
                         "stargazers_count": 0, "forks_count": 0}]"#,
                ),
                "/users/plain" => answer(
                    200,
                    &[],
                    r#"{"login": "Plain", "type": "Organization", "bio": null}"#,
                ),
                "/users/octocat" => answer(
                    200,
                    &[],
                    r#"{"login": "octocat", "type": "User", "bio": "A cat."}"#,
                ),
                _ => answer(404, &[], r#"{"message": "Not Found"}"#),
            }
        }
    }

    /// Cards from a cache on a database of its own, in front of `stub`, that keeps data
    /// fresh for `ttl`.
    async fn cards(stub: &Arc<Stub>, ttl: Duration) -> (Cards, Arc<Cache>) {
        let cluster = cluster();
        let database = cluster.create_database();
        let db = db::connect(&DatabaseConfig {
            url: Secret::new(Url::parse(&cluster.url(&database)).unwrap()),
            max_connections: 5,
        })
        .await
        .unwrap();
        db::migrate(&db).await.unwrap();
        let cache = Arc::new(Cache::new(
            db,
            Arc::new(client(stub)),
            &CacheConfig {
                ttl,
                retention: Duration::from_secs(30 * 24 * 60 * 60),
            },
            &LimitsConfig {
                org_repositories: 1000,
                visitor_fetches_per_hour: 30,
            },
        ));
        let public_url = Url::parse("https://buhtig.example.com").unwrap();
        (Cards::new(cache.clone(), public_url, ttl), cache)
    }

    pub(super) fn visitor() -> Viewer {
        Viewer::Visitor(Visitor::of(
            "203.0.113.1".parse().unwrap(),
            &HeaderMap::new(),
        ))
    }

    /// Reads what a visitor's dashboard of the repository at `/{owner}/{repo}` reads, into
    /// the shared cache: the repository, and if `all`, what its stat cards and its
    /// commit-activity chart read under it too.
    pub(super) async fn view_repository(cache: &Cache, owner: &str, repo: &str, all: bool) {
        view_repository_as(cache, &visitor(), owner, repo, all).await;
    }

    /// Reads what the dashboard of `viewer` reads, as [`view_repository`] does.
    pub(super) async fn view_repository_as(
        cache: &Cache,
        viewer: &Viewer,
        owner: &str,
        repo: &str,
        all: bool,
    ) {
        let dashboard = format!("/{owner}/{repo}");
        let path = github::Path::new(["repos", owner, repo]).unwrap();
        let data = cache.get(viewer, &dashboard, &path).await.unwrap();
        if !all {
            return;
        }
        let crate::cache::Outcome::Data(data) = data else {
            panic!("no repository");
        };
        let name = data.data["full_name"].as_str().unwrap().to_owned();
        let pulls = repositories::open_pulls(&name);
        cache.get(viewer, &dashboard, &pulls).await.unwrap();
        let latest = repositories::latest_release(&name);
        cache
            .get_optional(viewer, &dashboard, &latest)
            .await
            .unwrap();
        let activity = repositories::activity(&name);
        cache.get(viewer, &dashboard, &activity).await.unwrap();
    }

    /// Reads what a visitor's dashboard of the organization `org` reads, into the shared
    /// cache.
    async fn view_organization(cache: &Cache, org: &str) {
        let dashboard = format!("/{org}");
        let path = github::Path::new(["orgs", org]).unwrap();
        cache.get(&visitor(), &dashboard, &path).await.unwrap();
        cache
            .get_list_of(
                &visitor(),
                &dashboard,
                &organizations::repositories_path("Acme"),
                cache.org_repositories(),
                &organizations::REPOSITORY_FIELDS,
            )
            .await
            .unwrap();
    }

    fn today() -> String {
        ChronoUtc::now().format(DAY).to_string()
    }

    fn repository_card(card: Option<Card>) -> Repository {
        match card.map(|card| card.subject) {
            Some(Subject::Repository(repository)) => repository,
            other => panic!("not a repository's card: {other:?}"),
        }
    }

    #[tokio::test]
    async fn repositories_are_carded_from_the_shared_cache_alone() {
        let stub = github();
        let (cards, cache) = cards(&stub, Duration::from_secs(15 * 60)).await;
        view_repository(&cache, "acme", "widget", true).await;
        let read = stub.urls();
        let card = cards.repository("acme", "widget").await.unwrap();
        assert_eq!(card.address, "buhtig.example.com/Acme/Widget");
        assert_eq!(card.day, today());
        let weeks: Vec<u64> = (0..52).map(|week| week % 5).collect();
        assert_eq!(
            card.subject,
            Subject::Repository(Repository {
                owner: "Acme".to_owned(),
                repo: "Widget".to_owned(),
                description: Some("<b>\"Widgets\" & 'more'</b> for all".to_owned()),
                stars: Some(12345),
                forks: Some(678),
                open: Some(Open {
                    issues: 90,
                    pulls: 10
                }),
                release: Some(Release {
                    tag: "v1.2.3".to_owned(),
                    day: Some("2 Nov 2026".to_owned()),
                }),
                weeks: Some(weeks),
            })
        );
        assert_eq!(
            card.alt(),
            "Summary card of the GitHub repository Acme/Widget: 12,345 stars, 678 forks, \
             90 open issues, 10 open pull requests, latest release v1.2.3 of 2 Nov 2026, and \
             101 commits in the last 52 weeks."
        );
        // Serving a card asks GitHub nothing (FR-SHARE-03).
        assert_eq!(stub.urls(), read);
    }

    #[tokio::test]
    async fn what_is_not_fresh_is_left_out() {
        let stub = github();
        let (cards, cache) = cards(&stub, Duration::from_secs(15 * 60)).await;
        view_repository(&cache, "acme", "plain", false).await;
        view_repository(&cache, "acme", "widget", false).await;
        let plain = cards.repository("acme", "plain").await.unwrap();
        assert_eq!(
            plain.alt(),
            "Summary card of the GitHub repository Acme/plain: 1 star and 0 forks."
        );
        let widget = repository_card(cards.repository("acme", "widget").await);
        assert_eq!(widget.stars, Some(12345));
        assert_eq!(
            (widget.open, widget.release, widget.weeks),
            (None, None, None)
        );
    }

    #[tokio::test]
    async fn only_what_the_shared_cache_holds_fresh_is_carded() {
        let stub = github();
        let (cards, cache) = cards(&stub, Duration::from_secs(15 * 60)).await;
        view_repository(&cache, "acme", "widget", true).await;
        let path = github::Path::new(["users", "octocat"]).unwrap();
        cache.get(&visitor(), "/octocat", &path).await.unwrap();
        let read = stub.urls();
        // Never opened, or a user, which has no dashboard (FR-SRCH-06).
        assert_eq!(cards.repository("acme", "plain").await, None);
        assert_eq!(cards.organization("acme").await, None);
        assert_eq!(cards.organization("octocat").await, None);
        assert_eq!(stub.urls(), read);

        let (stale, cache) = super::tests::cards(&stub, Duration::ZERO).await;
        view_repository(&cache, "acme", "widget", true).await;
        assert_eq!(stale.repository("acme", "widget").await, None);
    }

    #[tokio::test]
    async fn organizations_are_carded_with_their_public_repositories() {
        let stub = github();
        let (cards, cache) = cards(&stub, Duration::from_secs(15 * 60)).await;
        view_organization(&cache, "acme").await;
        let card = cards.organization("acme").await.unwrap();
        assert_eq!(card.address, "buhtig.example.com/Acme");
        assert_eq!(
            card.subject,
            Subject::Organization(Organization {
                login: "Acme".to_owned(),
                name: Some("Acme Inc".to_owned()),
                description: Some("We make widgets.".to_owned()),
                repositories: Some(Repositories {
                    count: 3,
                    truncated: false,
                    stars: 12444,
                    language: Some("Rust".to_owned()),
                    top: vec![("widget".to_owned(), 12345), ("gadget".to_owned(), 99)],
                }),
            })
        );
        assert_eq!(
            card.alt(),
            "Summary card of the GitHub organization Acme: 3 public repositories, 12,444 \
             stars in all, mostly in Rust, and most starred: widget, gadget."
        );
    }

    /// As the search box reads them, before it opens their dashboards.
    #[tokio::test]
    async fn organizations_are_carded_as_the_search_box_read_them() {
        let stub = github();
        let (cards, cache) = cards(&stub, Duration::from_secs(15 * 60)).await;
        let path = github::Path::new(["users", "plain"]).unwrap();
        cache.get(&visitor(), "/plain", &path).await.unwrap();
        let card = cards.organization("plain").await.unwrap();
        assert_eq!(
            card.subject,
            Subject::Organization(Organization {
                login: "Plain".to_owned(),
                name: None,
                description: None,
                repositories: None,
            })
        );
        assert_eq!(card.alt(), "Summary card of the GitHub organization Plain.");
    }

    #[tokio::test]
    async fn descriptions_the_fonts_cannot_draw_are_left_out() {
        let stub = github();
        let (cards, cache) = cards(&stub, Duration::from_secs(15 * 60)).await;
        view_repository(&cache, "acme", "faraway", false).await;
        let card = repository_card(cards.repository("acme", "faraway").await);
        assert_eq!(card.description, None);
    }

    pub(super) async fn body(response: Response) -> (StatusCode, HeaderMap, Bytes) {
        let (parts, body) = response.into_parts();
        let body = axum::body::to_bytes(body, usize::MAX).await.unwrap();
        (parts.status, parts.headers, body)
    }

    #[tokio::test]
    async fn cards_are_drawn_as_svgs_and_pngs_in_either_theme() {
        let stub = github();
        let (cards, cache) = cards(&stub, Duration::from_secs(15 * 60)).await;
        view_repository(&cache, "acme", "widget", true).await;
        let card = cards.repository("acme", "widget").await;
        let alt = card.as_ref().unwrap().alt();

        let (status, headers, svg) =
            body(cards.serve(card.clone(), Theme::Light, Format::Svg).await).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(headers[header::CONTENT_TYPE], "image/svg+xml");
        assert_eq!(headers[header::CACHE_CONTROL], "public, max-age=300");
        let svg = String::from_utf8(svg.to_vec()).unwrap();
        assert!(
            svg.contains(&format!("<title>{}</title>", escape(&alt))),
            "{svg}"
        );
        // The text is outlines, so nothing from GitHub is in it as markup.
        assert!(!svg.contains("<text") && !svg.contains("<b>"), "{svg}");

        for (theme, background) in [(Theme::Light, [255, 255, 255]), (Theme::Dark, [13, 17, 23])] {
            let (status, headers, png) =
                body(cards.serve(card.clone(), theme, Format::Png).await).await;
            assert_eq!(status, StatusCode::OK);
            assert_eq!(headers[header::CONTENT_TYPE], "image/png");
            let png = Pixmap::decode_png(&png).unwrap();
            assert_eq!((png.width(), png.height()), (1200, 630));
            let pixel = png.pixel(8, 8).unwrap();
            assert_eq!(
                [pixel.red(), pixel.green(), pixel.blue()],
                background,
                "{theme:?}"
            );
        }
        assert_eq!(cards.drawer.drawn.lock().unwrap().len(), 3);
    }

    #[tokio::test]
    async fn cards_that_were_drawn_are_served_again() {
        let stub = github();
        let (cards, cache) = cards(&stub, Duration::from_secs(60)).await;
        view_organization(&cache, "acme").await;
        let card = cards.organization("acme").await;
        let (_, headers, first) =
            body(cards.serve(card.clone(), Theme::Dark, Format::Png).await).await;
        assert_eq!(headers[header::CACHE_CONTROL], "public, max-age=60");
        let (_, _, again) = body(cards.serve(card.clone(), Theme::Dark, Format::Png).await).await;
        assert_eq!(first, again);
        assert_eq!(cards.drawer.drawn.lock().unwrap().len(), 1);
        let (status, headers, _) = body(cards.serve(None, Theme::Dark, Format::Png).await).await;
        assert_eq!(status, StatusCode::NOT_FOUND);
        assert_eq!(headers[header::CACHE_CONTROL], "no-store");
    }

    #[tokio::test]
    async fn only_the_cards_last_drawn_are_kept() {
        let stub = github();
        let (cards, _) = cards(&stub, Duration::from_secs(60)).await;
        let card = |day: usize| Card {
            subject: Subject::Organization(Organization {
                login: "Acme".to_owned(),
                name: None,
                description: None,
                repositories: None,
            }),
            address: String::new(),
            day: day.to_string(),
        };
        for day in 0..=MEMO {
            cards
                .drawer
                .keep((card(day), Theme::Light, Format::Svg), Bytes::new());
        }
        assert!(
            cards
                .drawer
                .drawn(&(card(0), Theme::Light, Format::Svg))
                .is_none()
        );
        assert!(
            cards
                .drawer
                .drawn(&(card(1), Theme::Light, Format::Svg))
                .is_some()
        );
        // That one is now the last drawn, so it stays when another is kept.
        cards
            .drawer
            .keep((card(MEMO + 1), Theme::Light, Format::Svg), Bytes::new());
        assert!(
            cards
                .drawer
                .drawn(&(card(1), Theme::Light, Format::Svg))
                .is_some()
        );
        assert!(
            cards
                .drawer
                .drawn(&(card(2), Theme::Light, Format::Svg))
                .is_none()
        );
    }

    #[test]
    fn queries_choose_a_theme_and_a_format() {
        assert_eq!(options(None), Some((Theme::Light, Format::Svg)));
        assert_eq!(
            options(Some("theme=dark")),
            Some((Theme::Dark, Format::Svg))
        );
        assert_eq!(
            options(Some("format=png&theme=light&v=2")),
            Some((Theme::Light, Format::Png))
        );
        assert_eq!(options(Some("theme=sepia")), None);
        assert_eq!(options(Some("format=gif")), None);
        assert_eq!(options(Some("theme=Dark")), None);
    }

    #[test]
    fn numbers_are_shown_compactly_and_said_in_full() {
        let compacted: Vec<String> = [
            0, 999, 1000, 1234, 12_345, 99_950, 999_949, 999_950, 1_500_000,
        ]
        .into_iter()
        .map(compact)
        .collect();
        assert_eq!(
            compacted,
            [
                "0", "999", "1K", "1.2K", "12.3K", "100K", "999.9K", "1M", "1.5M"
            ]
        );
        assert_eq!(compact(u64::MAX), "18446744.1T");
        assert_eq!(grouped(0), "0");
        assert_eq!(grouped(123), "123");
        assert_eq!(grouped(1234), "1,234");
        assert_eq!(grouped(1_234_567), "1,234,567");
        assert_eq!(counted(1, "star", "stars"), "1 star");
        assert_eq!(counted(0, "star", "stars"), "0 stars");
    }

    #[test]
    fn days_are_written_short() {
        assert_eq!(
            day_of("2026-11-02T10:00:00Z").as_deref(),
            Some("2 Nov 2026")
        );
        assert_eq!(day_of("yesterday"), None);
    }

    #[test]
    fn link_previews_show_the_png_card() {
        let public_url = Url::parse("https://buhtig.example.com").unwrap();
        assert_eq!(
            image_url(&public_url, "/acme/next.js").unwrap().as_str(),
            "https://buhtig.example.com/-/card/acme/next.js?format=png"
        );
    }
}
