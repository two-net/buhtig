//! Badges of public repositories' figures (FR-SHARE-07 to FR-SHARE-10): small images that
//! other sites and READMEs show, at `/-/badge/{owner}/{repo}/{metric}.svg`, of a
//! repository's stars, its commits in the last 4 weeks, its latest release, or its open
//! pull requests. Each shows BuhTig's mark, and the code that the Share dialog gives for it
//! links it to its dashboard.
//!
//! A badge shows what the shared cache holds (FR-DATA-04), so only public data, and only
//! of a repository opened on this BuhTig: one that the shared cache holds, however old.
//! Arbitrary names cost GitHub nothing. Unlike a card, a badge keeps what it shows fresh,
//! since a README shows it whether or not anyone opens the dashboard. When a figure is
//! older than `cache.ttl`, it asks GitHub again, as a visitor does, with BuhTig's
//! application credential:
//!
//! - at most once per figure per `cache.ttl`, however often it is shown, and in one fetch
//!   for all the requests that want it at once (FR-DATA-08);
//! - held back by the reserve that visitors keep (FR-DATA-11), but by no visitor's own limit
//!   (FR-DATA-10), since an image proxy, as GitHub's for READMEs, makes all of a badge's
//!   readers one visitor.
//!
//! When it cannot, or GitHub fails, it shows the figure that it last had (FR-DATA-05), and
//! those who fetch it may keep it only briefly. A badge reads no session, so it is the same
//! for everyone, carries no private data, and sets no cookie (NFR-PRIV-01).
//!
//! Badges are drawn as cards are, in BuhTig's fonts as outlines, in colors that read on
//! light and dark pages alike.

use std::collections::HashMap;
use std::fmt::Write;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::response::Response;
use serde_json::Value;
use tracing::error;

use super::draw::{LIGHT, fit, mark};
use super::render::{self, REGULAR, SEMIBOLD, TEXT};
use super::{Drawer, compact, counted, drawable, image_response, max_age};
use crate::accounts::is_account_name;
use crate::cache::{Cache, Outcome, Viewer};
use crate::github;
use crate::preview::escape;
use crate::repositories::{self, is_repository_name, names, status};

/// How many of the badges last drawn are kept.
const MEMO: usize = 256;

/// How long, in seconds, those who fetch a badge may keep it when it shows a figure that is
/// not fresh, or none: briefly, so that they soon ask again.
const STALE_MAX_AGE: u64 = 60;

/// How many of the last weeks of commit activity a badge counts.
const WEEKS: usize = 4;

// What badges say, kept apart from how they are drawn so that it can be translated
// (NFR-UX-07).

const STARS: &str = "stars";
const COMMITS: &str = "commits, 4 weeks";
const RELEASE: &str = "release";
const PULLS: &str = "open pull requests";
/// The value of a release badge of a repository that has made none.
const NO_RELEASE: &str = "none";
/// The value of a badge whose figure BuhTig does not have yet.
const UNKNOWN: &str = "unknown";

/// What a badge says, in words, when it shows `said` (FR-SHARE-07).
fn said_by_badge(said: &str) -> String {
    format!("{said}. Badge by BuhTig.")
}

/// What a badge says of the repository `name` that it shows `figure` of.
fn badge_alt(name: &str, metric: Metric, figure: &Figure) -> String {
    let said = match (metric, figure) {
        (Metric::Stars, Figure::Count(stars)) => {
            format!("{name} has {}", counted(*stars, "star", "stars"))
        }
        (Metric::Commits, Figure::Count(commits)) => format!(
            "{name} has had {} in the last 4 weeks",
            counted(*commits, "commit", "commits")
        ),
        (Metric::Pulls, Figure::Count(pulls)) => format!(
            "{name} has {}",
            counted(*pulls, "open pull request", "open pull requests")
        ),
        (Metric::Release, Figure::Release(tag)) => {
            format!("The latest release of {name} is {tag}")
        }
        (Metric::Release, Figure::NoRelease) => format!("{name} has made no release"),
        (Metric::Stars, _) => format!("The stars of {name} are not known yet"),
        (Metric::Commits, _) => {
            format!("The commits of {name} in the last 4 weeks are not known yet")
        }
        (Metric::Pulls, _) => format!("The open pull requests of {name} are not known yet"),
        (Metric::Release, _) => format!("The latest release of {name} is not known yet"),
    };
    said_by_badge(&said)
}

/// The figure that a badge shows.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Metric {
    Stars,
    /// Commits in the last 4 weeks.
    Commits,
    /// The latest release's tag.
    Release,
    /// Open pull requests.
    Pulls,
}

impl Metric {
    /// The metric of a badge's file name, such as `stars.svg`.
    fn of(file: &str) -> Option<Metric> {
        match file {
            "stars.svg" => Some(Metric::Stars),
            "commits.svg" => Some(Metric::Commits),
            "release.svg" => Some(Metric::Release),
            "pulls.svg" => Some(Metric::Pulls),
            _ => None,
        }
    }

    fn label(self) -> &'static str {
        match self {
            Metric::Stars => STARS,
            Metric::Commits => COMMITS,
            Metric::Release => RELEASE,
            Metric::Pulls => PULLS,
        }
    }
}

/// What a badge shows of its metric.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
enum Figure {
    Count(u64),
    /// A release's tag, as the badge's fonts can draw it.
    Release(String),
    NoRelease,
    /// What BuhTig does not have yet, as commit activity that GitHub is still computing.
    Unknown,
}

impl Figure {
    /// The figure as the badge writes it.
    fn shown(&self) -> String {
        match self {
            Figure::Count(count) => compact(*count),
            Figure::Release(tag) => tag.clone(),
            Figure::NoRelease => NO_RELEASE.to_owned(),
            Figure::Unknown => UNKNOWN.to_owned(),
        }
    }
}

/// A badge as drawn.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
struct Badge {
    /// The repository's name, as GitHub spells it.
    name: String,
    metric: Metric,
    figure: Figure,
}

impl Badge {
    fn alt(&self) -> String {
        badge_alt(&self.name, self.metric, &self.figure)
    }
}

/// What a badge read of a figure, and whether it is fresh.
struct Read<T> {
    data: T,
    fresh: bool,
}

pub struct Badges {
    cache: Arc<Cache>,
    /// How long a figure counts as fresh: `cache.ttl`, and so how often a badge may ask
    /// GitHub for each.
    ttl: Duration,
    /// How long, in seconds, those who fetch a badge of fresh figures may keep it.
    max_age: u64,
    /// When a badge last asked GitHub for each figure, by its lowercased dashboard, held
    /// only while that limits it. In memory alone (NFR-REL-02).
    asked: Mutex<HashMap<(String, Metric), Instant>>,
    drawer: Drawer<Badge>,
}

impl Badges {
    /// Badges from `cache`, which ask GitHub for each figure at most once per `ttl`, and
    /// are kept by those who fetch them no longer than that, and not over 5 minutes.
    pub fn new(cache: Arc<Cache>, ttl: Duration) -> Badges {
        Badges {
            cache,
            ttl,
            max_age: max_age(ttl),
            asked: Mutex::default(),
            drawer: Drawer::new(MEMO),
        }
    }

    /// The badge of `metric` of the repository `owner/repo`, and whether what it shows is
    /// fresh, if the shared cache holds the repository. Names must be checked.
    async fn badge(&self, owner: &str, repo: &str, metric: Metric) -> Option<(Badge, bool)> {
        let dashboard = format!("/{owner}/{repo}");
        let path = github::Path::new(["repos", owner, repo]).ok()?;
        // Only a repository opened on this BuhTig, so that no other costs GitHub anything.
        let stored = self.stored(self.cache.stored_shared(&path).await)?;
        // The stars are the repository's own figure, so it is read afresh for them. The other
        // figures take only its name from it, which whatever the cache holds tells.
        let read = match metric {
            Metric::Stars => self.one(&dashboard, metric, &path).await?,
            _ => Read {
                data: stored,
                fresh: false,
            },
        };
        let name = read
            .data
            .get("full_name")
            .and_then(Value::as_str)
            .filter(|name| names(name).is_some())?
            .to_owned();
        // What is under it is read by the names GitHub gave, as the dashboard reads it.
        let (figure, fresh) = match metric {
            Metric::Stars => {
                let stars = read.data.get("stargazers_count").and_then(Value::as_u64);
                (stars.map(Figure::Count), read.fresh)
            }
            Metric::Commits => {
                let activity = repositories::activity(&name);
                let read = self.one(&dashboard, metric, &activity).await;
                let commits = read.as_ref().and_then(|read| commits(&read.data));
                (
                    commits.map(Figure::Count),
                    read.is_some_and(|read| read.fresh),
                )
            }
            Metric::Pulls => {
                let pulls = repositories::open_pulls(&name);
                let read = self.one(&dashboard, metric, &pulls).await;
                let pulls = read
                    .as_ref()
                    .and_then(|read| repositories::total(&read.data));
                (
                    pulls.map(Figure::Count),
                    read.is_some_and(|read| read.fresh),
                )
            }
            Metric::Release => {
                let latest = repositories::latest_release(&name);
                let read = self.optional(&dashboard, metric, &latest).await;
                let release = read.as_ref().and_then(|read| match &read.data {
                    Some(latest) => repositories::release(latest)
                        .and_then(|release| drawable(release.get("tag")?.as_str()?))
                        .map(Figure::Release),
                    None => Some(Figure::NoRelease),
                });
                (release, read.is_some_and(|read| read.fresh))
            }
        };
        let fresh = fresh && figure.is_some();
        let figure = figure.unwrap_or(Figure::Unknown);
        Some((
            Badge {
                name,
                metric,
                figure,
            },
            fresh,
        ))
    }

    /// A figure's resource at `path`: fresh from the cache, else from GitHub, if a badge
    /// has not asked for it within `cache.ttl`, else however old the cache holds it.
    async fn one(
        &self,
        dashboard: &str,
        metric: Metric,
        path: &github::Path,
    ) -> Option<Read<Value>> {
        if let Some(data) = self.stored(self.cache.fresh_shared(dashboard, path).await) {
            return Some(Read { data, fresh: true });
        }
        if self.may_ask(dashboard, metric) {
            match self.cache.get(&Viewer::Badge, dashboard, path).await {
                Ok(Outcome::Data(cached)) => {
                    return Some(Read {
                        fresh: cached.stale.is_none(),
                        data: cached.data,
                    });
                }
                // GitHub is still computing it, or the reserve holds the badge back and
                // nothing is stored, or GitHub has none, as for a repository gone since.
                Ok(Outcome::Computing) | Err(_) => {}
            }
        }
        let data = self.stored(self.cache.stored_shared(path).await)?;
        Some(Read { data, fresh: false })
    }

    /// A figure's resource at `path` that may not exist, such as a latest release, as
    /// [`Badges::one`] reads one: `None` in its data if GitHub found nothing there.
    async fn optional(
        &self,
        dashboard: &str,
        metric: Metric,
        path: &github::Path,
    ) -> Option<Read<Option<Value>>> {
        if let Some(data) = self.stored(self.cache.fresh_shared_optional(dashboard, path).await) {
            return Some(Read { data, fresh: true });
        }
        if self.may_ask(dashboard, metric) {
            match self
                .cache
                .get_optional(&Viewer::Badge, dashboard, path)
                .await
            {
                Ok(Outcome::Data(cached)) => {
                    return Some(Read {
                        fresh: cached.stale.is_none(),
                        data: cached.data,
                    });
                }
                Ok(Outcome::Computing) | Err(_) => {}
            }
        }
        let data = self.stored(self.cache.stored_shared_optional(path).await)?;
        Some(Read { data, fresh: false })
    }

    /// What the cache read, with a database error logged as nothing.
    fn stored<T>(&self, read: Result<Option<T>, crate::cache::Error>) -> Option<T> {
        read.unwrap_or_else(|error| {
            error!("cannot read a badge: {error}");
            None
        })
    }

    /// Whether a badge may ask GitHub for `metric` of `dashboard` now: unless one did
    /// within `cache.ttl`, whatever it got. If it may, it is then asking.
    fn may_ask(&self, dashboard: &str, metric: Metric) -> bool {
        let now = Instant::now();
        let key = (dashboard.to_ascii_lowercase(), metric);
        let mut asked = self.asked();
        if asked
            .get(&key)
            .is_some_and(|at| now.duration_since(*at) < self.ttl)
        {
            return false;
        }
        if !asked.contains_key(&key) {
            // Adding a figure first drops those that no longer limit anything, so that
            // only current ones stay in memory.
            asked.retain(|_, at| now.duration_since(*at) < self.ttl);
        }
        asked.insert(key, now);
        true
    }

    /// The times asked, even if a thread panicked while it held them: every change to
    /// them leaves them consistent.
    fn asked(&self) -> MutexGuard<'_, HashMap<(String, Metric), Instant>> {
        self.asked.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// `badge` as an SVG, drawn unless it was lately.
    async fn serve(&self, badge: Badge, fresh: bool) -> Response {
        let drawn = self
            .drawer
            .image(badge, |badge| render::svg(&source(badge), &badge.alt()))
            .await;
        let max_age = match fresh {
            true => self.max_age,
            false => self.max_age.min(STALE_MAX_AGE),
        };
        match drawn {
            Ok(image) => image_response("image/svg+xml", max_age, image),
            Err(error) => {
                error!("cannot draw a badge: {error}");
                status(StatusCode::INTERNAL_SERVER_ERROR)
            }
        }
    }
}

/// The commits of the last [`WEEKS`] weeks in a repository's commit activity.
fn commits(activity: &Value) -> Option<u64> {
    let weeks = repositories::weeks(activity)?;
    let last = weeks.len().saturating_sub(WEEKS);
    weeks[last..]
        .iter()
        .map(|week| week.get("commits")?.as_u64())
        .sum()
}

/// A badge's height, in pixels.
const HEIGHT: f32 = 20.0;

/// The size of its text.
const SIZE: f32 = 11.0;

/// The baseline of its text.
const BASELINE: f32 = 14.0;

/// The room at either end of each of its halves.
const PAD: f32 = 6.0;

/// The size of BuhTig's mark on it.
const MARK: f32 = 14.0;

/// The room between the mark and the label.
const GAP: f32 = 4.0;

/// The most room a value has, as a long release tag would take.
const VALUE_WIDTH: f32 = 120.0;

/// The color of a badge's text, on both its halves.
const INK: &str = "#ffffff";

/// The SVG source of `badge`: BuhTig's mark and the label on the UI's muted color, then
/// the value on its accent color, both in white, which reads on either (NFR-UX-02), and
/// on light and dark pages alike. The label says what the value is, so color carries no
/// meaning (NFR-UX-05).
fn source(badge: &Badge) -> String {
    let label = badge.metric.label();
    let value = fit(&SEMIBOLD, &badge.figure.shown(), SIZE, VALUE_WIDTH);
    let label_x = PAD + MARK + GAP;
    let left = (label_x + REGULAR.width(label, SIZE) + PAD).ceil();
    let right = (PAD + SEMIBOLD.width(&value, SIZE) + PAD).ceil();
    let width = left + right;
    let mut out = String::with_capacity(1024);
    let _ = write!(
        out,
        "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"{width}\" height=\"{HEIGHT}\" \
         viewBox=\"0 0 {width} {HEIGHT}\" font-family=\"'{TEXT}'\">\
         <clipPath id=\"badge\"><rect width=\"{width}\" height=\"{HEIGHT}\" rx=\"3\"/></clipPath>\
         <g clip-path=\"url(#badge)\">\
         <rect width=\"{left}\" height=\"{HEIGHT}\" fill=\"{muted}\"/>\
         <rect x=\"{left}\" width=\"{right}\" height=\"{HEIGHT}\" fill=\"{accent}\"/></g>",
        muted = LIGHT.muted,
        accent = LIGHT.accent,
    );
    mark(
        &mut out,
        PAD,
        (HEIGHT - MARK) / 2.0,
        MARK,
        LIGHT.accent,
        LIGHT.bg,
    );
    let _ = write!(
        out,
        "<text x=\"{label_x}\" y=\"{BASELINE}\" font-size=\"{SIZE}\" font-weight=\"400\" \
         fill=\"{INK}\">{}</text>\
         <text x=\"{}\" y=\"{BASELINE}\" font-size=\"{SIZE}\" font-weight=\"600\" \
         fill=\"{INK}\">{}</text></svg>",
        escape(label),
        left + PAD,
        escape(&value),
    );
    out
}

/// `/-/badge/{owner}/{repo}/{metric}.svg`: a badge of a public repository's figure, as an
/// SVG, or 404 if there is none: when the shared cache does not hold the repository, when
/// the metric is not one there is, when badges are off, and in private mode. A name that
/// cannot be a repository's is 400. Its query is let be, as README authors add one to have
/// an image fetched anew.
pub async fn repository(
    State(badges): State<Option<Arc<Badges>>>,
    Path((owner, repo, file)): Path<(String, String, String)>,
) -> Response {
    let Some(badges) = badges else {
        return status(StatusCode::NOT_FOUND);
    };
    let Some(metric) = Metric::of(&file) else {
        return status(StatusCode::NOT_FOUND);
    };
    if !is_account_name(&owner) || !is_repository_name(&repo) {
        return status(StatusCode::BAD_REQUEST);
    }
    match badges.badge(&owner, &repo, metric).await {
        Some((badge, fresh)) => badges.serve(badge, fresh).await,
        None => status(StatusCode::NOT_FOUND),
    }
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::{AtomicBool, Ordering};

    use axum::http::header::{CACHE_CONTROL, CONTENT_TYPE};
    use axum::http::{HeaderMap, HeaderValue};
    use sea_orm::entity::prelude::ChronoUtc;
    use sea_orm::{ActiveModelTrait, DatabaseConnection, Set};
    use url::Url;

    use super::super::tests::{answers, body, view_repository_as, visitor};
    use super::*;
    use crate::config::{CacheConfig, DatabaseConfig, LimitsConfig, Secret};
    use crate::db;
    use crate::entity::{credential, user};
    use crate::github::stub::{Stub, answer, client};
    use crate::test_cluster::cluster;

    const HOUR: Duration = Duration::from_secs(60 * 60);

    const FILES: [&str; 4] = ["stars.svg", "commits.svg", "release.svg", "pulls.svg"];

    /// Badges over a cache on a database of its own, in front of `stub`, that keeps data
    /// fresh for `ttl`, while the badges ask GitHub for each figure at most once an hour.
    /// Visitors may make no dashboard load that needs GitHub, which badges are not held to.
    async fn badges(
        stub: &Arc<Stub>,
        ttl: Duration,
    ) -> (Arc<Badges>, Arc<Cache>, DatabaseConnection) {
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
            db.clone(),
            Arc::new(client(stub)),
            &CacheConfig {
                ttl,
                retention: Duration::from_secs(30 * 24 * 60 * 60),
            },
            &LimitsConfig {
                org_repositories: 1000,
                visitor_fetches_per_hour: 0,
            },
        ));
        (Arc::new(Badges::new(cache.clone(), HOUR)), cache, db)
    }

    /// A signed-in user without a PAT, whose dashboards fill the shared cache.
    fn signed_in() -> Viewer {
        Viewer::SignedIn {
            user_id: 1,
            sign_in: Secret::new("gho_alice".to_owned()),
        }
    }

    /// The badge at `/-/badge/{owner}/{repo}/{file}`: its status, headers and text.
    async fn badge(
        badges: Option<&Arc<Badges>>,
        owner: &str,
        repo: &str,
        file: &str,
    ) -> (StatusCode, HeaderMap, String) {
        let names = (owner.to_owned(), repo.to_owned(), file.to_owned());
        let response = repository(State(badges.cloned()), Path(names)).await;
        let (status, headers, bytes) = body(response).await;
        (status, headers, String::from_utf8(bytes.to_vec()).unwrap())
    }

    /// That `svg` is a badge that says `alt`, in text that is outlines.
    fn assert_says(svg: &str, alt: &str) {
        let alt = escape(alt);
        assert!(
            svg.starts_with(&format!("<svg role=\"img\" aria-label=\"{alt}\"")),
            "{svg}"
        );
        assert!(svg.contains(&format!("<title>{alt}</title>")), "{svg}");
        assert!(!svg.contains("<text"), "{svg}");
    }

    const WIDGET: [(&str, &str); 4] = [
        (
            "stars.svg",
            "Acme/Widget has 12,345 stars. Badge by BuhTig.",
        ),
        (
            "commits.svg",
            "Acme/Widget has had 8 commits in the last 4 weeks. Badge by BuhTig.",
        ),
        (
            "release.svg",
            "The latest release of Acme/Widget is v1.2.3. Badge by BuhTig.",
        ),
        (
            "pulls.svg",
            "Acme/Widget has 10 open pull requests. Badge by BuhTig.",
        ),
    ];

    /// FR-SHARE-07.
    #[tokio::test]
    async fn badges_show_each_figure_from_the_shared_cache() {
        let stub = Stub::new(answers);
        let (badges, cache, _db) = badges(&stub, HOUR).await;
        view_repository_as(&cache, &signed_in(), "acme", "widget", true).await;
        let read = stub.urls();
        for (file, alt) in WIDGET {
            // As the Share dialog spells the name: as the dashboard's URL does.
            let (status, headers, svg) = badge(Some(&badges), "acme", "widget", file).await;
            assert_eq!(status, StatusCode::OK, "{file}");
            assert_eq!(headers[CONTENT_TYPE], "image/svg+xml");
            assert_eq!(headers[CACHE_CONTROL], "public, max-age=300");
            assert_says(&svg, alt);
        }
        // What is fresh costs GitHub nothing.
        assert_eq!(stub.urls(), read);
    }

    /// FR-SHARE-08, FR-SHARE-10.
    #[tokio::test]
    async fn repositories_not_opened_here_have_no_badge_and_cost_github_nothing() {
        let stub = Stub::new(answers);
        let (badges, cache, _db) = badges(&stub, HOUR).await;
        for file in FILES {
            let (status, headers, _) = badge(Some(&badges), "acme", "widget", file).await;
            assert_eq!(status, StatusCode::NOT_FOUND, "{file}");
            assert_eq!(headers[CACHE_CONTROL], "no-store");
        }
        assert_eq!(stub.urls(), Vec::<String>::new());

        // Nor are there badges of figures there are not, nor of names that cannot be a
        // repository's, nor any when badges are off or in private mode.
        view_repository_as(&cache, &signed_in(), "acme", "widget", false).await;
        for file in ["forks.svg", "stars", "stars.png", "STARS.svg"] {
            let (status, _, _) = badge(Some(&badges), "acme", "widget", file).await;
            assert_eq!(status, StatusCode::NOT_FOUND, "{file}");
        }
        let (status, _, _) = badge(Some(&badges), "-acme", "widget", "stars.svg").await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
        let (status, headers, _) = badge(None, "acme", "widget", "stars.svg").await;
        assert_eq!(status, StatusCode::NOT_FOUND);
        assert_eq!(headers[CACHE_CONTROL], "no-store");
    }

    /// FR-SHARE-08: a README's badge asks GitHub once per `cache.ttl` for its figure,
    /// however often it is shown, and no visitor's limit holds it back.
    #[tokio::test]
    async fn stale_figures_are_asked_for_at_most_once_per_ttl() {
        let stub = Stub::new(answers);
        // Nothing the cache holds stays fresh.
        let (badges, cache, _db) = badges(&stub, Duration::ZERO).await;
        view_repository_as(&cache, &signed_in(), "acme", "widget", true).await;
        let seeded = stub.urls().len();
        for (file, alt) in WIDGET {
            let (status, headers, svg) = badge(Some(&badges), "acme", "widget", file).await;
            assert_eq!(status, StatusCode::OK, "{file}");
            assert_eq!(headers[CACHE_CONTROL], "public, max-age=300");
            assert_says(&svg, alt);
            for _ in 0..20 {
                let (status, headers, svg) = badge(Some(&badges), "acme", "widget", file).await;
                assert_eq!(status, StatusCode::OK, "{file}");
                // What is not fresh is kept only briefly.
                assert_eq!(headers[CACHE_CONTROL], "public, max-age=60");
                assert_says(&svg, alt);
            }
        }
        // Once for each figure. The other figures than stars take only the repository's
        // name from what the cache holds of it.
        let urls = stub.urls();
        assert_eq!(urls.len(), seeded + 4, "{urls:#?}");
    }

    /// FR-SHARE-08, FR-DATA-05.
    #[tokio::test]
    async fn the_last_figure_is_shown_while_github_fails() {
        let down = Arc::new(AtomicBool::new(false));
        let stub = Stub::new({
            let down = down.clone();
            move |request| match down.load(Ordering::SeqCst) {
                true => answer(502, &[], ""),
                false => answers(request),
            }
        });
        let (badges, cache, _db) = badges(&stub, Duration::ZERO).await;
        view_repository_as(&cache, &signed_in(), "acme", "widget", true).await;
        down.store(true, Ordering::SeqCst);
        let seeded = stub.urls().len();
        for (file, alt) in WIDGET {
            for _ in 0..3 {
                let (status, headers, svg) = badge(Some(&badges), "acme", "widget", file).await;
                assert_eq!(status, StatusCode::OK, "{file}");
                assert_eq!(headers[CACHE_CONTROL], "public, max-age=60");
                assert_says(&svg, alt);
            }
        }
        // Asked once each, and not again within `cache.ttl`.
        assert_eq!(stub.urls().len(), seeded + 4);
    }

    /// FR-SHARE-08, FR-DATA-11.
    #[tokio::test]
    async fn the_reserve_holds_badges_back() {
        // Visitors' rate limit, which badges share, has less than a tenth left.
        let stub = Stub::new(|request| {
            let mut response = answers(request)?;
            let reset = (ChronoUtc::now().timestamp() + 3600).to_string();
            for (name, value) in [
                ("x-ratelimit-limit", "5000"),
                ("x-ratelimit-remaining", "100"),
                ("x-ratelimit-reset", &reset),
                ("x-ratelimit-resource", "core"),
            ] {
                response
                    .headers_mut()
                    .insert(name, HeaderValue::from_str(value).unwrap());
            }
            Ok(response)
        });
        let (badges, cache, _db) = badges(&stub, Duration::ZERO).await;
        view_repository_as(&cache, &signed_in(), "acme", "widget", true).await;
        let seeded = stub.urls().len();
        // A badge asks as a visitor does, so its answer tells how much visitors have left.
        let (status, headers, svg) = badge(Some(&badges), "acme", "widget", "stars.svg").await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(headers[CACHE_CONTROL], "public, max-age=300");
        assert_says(&svg, WIDGET[0].1);
        assert_eq!(stub.urls().len(), seeded + 1);
        // From then on, until the reset, badges show what the cache holds.
        for (file, alt) in &WIDGET[1..] {
            let (status, headers, svg) = badge(Some(&badges), "acme", "widget", file).await;
            assert_eq!(status, StatusCode::OK, "{file}");
            assert_eq!(headers[CACHE_CONTROL], "public, max-age=60");
            assert_says(&svg, alt);
        }
        assert_eq!(stub.urls().len(), seeded + 1);
        // Visitors are held back as they were.
        let path = github::Path::new(["repos", "acme", "plain"]).unwrap();
        assert!(cache.get(&visitor(), "/acme/plain", &path).await.is_err());
    }

    /// FR-SHARE-08, FR-DATA-04: a repository made private since it was opened loses its
    /// badges, and one that only a PAT read has none.
    #[tokio::test]
    async fn private_repositories_have_no_badge() {
        let private = Arc::new(AtomicBool::new(false));
        let stub = Stub::new({
            let private = private.clone();
            move |request| {
                let path = request.uri().path().to_ascii_lowercase();
                match (path.as_str(), private.load(Ordering::SeqCst)) {
                    ("/repos/acme/widget", true) => answer(
                        200,
                        &[],
                        r#"{"full_name": "Acme/Widget", "private": true,
                            "stargazers_count": 12345}"#,
                    ),
                    _ => answers(request),
                }
            }
        });
        let (badges, cache, db) = badges(&stub, Duration::ZERO).await;
        view_repository_as(&cache, &signed_in(), "acme", "widget", true).await;
        private.store(true, Ordering::SeqCst);
        for file in ["stars.svg", "pulls.svg"] {
            let (status, headers, _) = badge(Some(&badges), "acme", "widget", file).await;
            assert_eq!(status, StatusCode::NOT_FOUND, "{file}");
            assert_eq!(headers[CACHE_CONTROL], "no-store");
        }

        let hubot = user::ActiveModel {
            github_id: Set(2),
            login: Set("hubot".to_owned()),
            name: Set(None),
            avatar_url: Set("https://avatars.githubusercontent.com/u/2".to_owned()),
            created_at: Set(ChronoUtc::now()),
            last_sign_in_at: Set(ChronoUtc::now()),
            ..Default::default()
        }
        .insert(&db)
        .await
        .unwrap();
        let pat = credential::ActiveModel {
            user_id: Set(hubot.id),
            kind: Set(credential::Kind::Pat),
            encrypted_value: Set(vec![1, 2, 3]),
            status: Set(Some(credential::PatStatus::Valid)),
            ..Default::default()
        }
        .insert(&db)
        .await
        .unwrap();
        let token_user = Viewer::TokenUser {
            user_id: hubot.id,
            credential_id: pat.id,
            pat: Secret::new("ghp_hubot".to_owned()),
            sign_in: Secret::new("gho_hubot".to_owned()),
        };
        view_repository_as(&cache, &token_user, "acme", "plain", false).await;
        let read = stub.urls();
        let (status, _, _) = badge(Some(&badges), "acme", "plain", "stars.svg").await;
        assert_eq!(status, StatusCode::NOT_FOUND);
        assert_eq!(stub.urls(), read);
    }

    /// FR-SHARE-07.
    #[tokio::test]
    async fn figures_not_had_yet_are_unknown() {
        let stub = Stub::new(|request| {
            if request.uri().path().ends_with("/stats/commit_activity") {
                // GitHub is still computing it (FR-REPO-10).
                return answer(202, &[], "{}");
            }
            answers(request)
        });
        let (badges, cache, _db) = badges(&stub, HOUR).await;
        view_repository_as(&cache, &signed_in(), "acme", "plain", false).await;
        let (status, headers, svg) = badge(Some(&badges), "acme", "plain", "commits.svg").await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(headers[CACHE_CONTROL], "public, max-age=60");
        assert_says(
            &svg,
            "The commits of Acme/plain in the last 4 weeks are not known yet. Badge by BuhTig.",
        );
        // A repository that has made no release has a badge that says so.
        let (status, headers, svg) = badge(Some(&badges), "acme", "plain", "release.svg").await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(headers[CACHE_CONTROL], "public, max-age=300");
        assert_says(&svg, "Acme/plain has made no release. Badge by BuhTig.");
    }

    #[test]
    fn long_values_are_cut_to_fit() {
        let badge = Badge {
            name: "Acme/Widget".to_owned(),
            metric: Metric::Release,
            figure: Figure::Release("v1.2.3-beta.4+build".repeat(10)),
        };
        let source = source(&badge);
        let width: f32 = source
            .split("width=\"")
            .nth(1)
            .and_then(|rest| rest.split('"').next())
            .and_then(|width| width.parse().ok())
            .unwrap();
        assert!(
            width <= 2.0 * PAD + MARK + GAP + 60.0 + 2.0 * PAD + VALUE_WIDTH,
            "{width}"
        );
        assert!(source.contains('…'), "{source}");
        render::svg(&source, &badge.alt()).unwrap();
    }

    /// The relative luminance of the color `#rrggbb`, as WCAG defines it.
    fn luminance(color: &str) -> f64 {
        let channel = |at: usize| {
            let value = f64::from(u8::from_str_radix(&color[at..at + 2], 16).unwrap()) / 255.0;
            match value <= 0.040_45 {
                true => value / 12.92,
                false => ((value + 0.055) / 1.055).powf(2.4),
            }
        };
        0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5)
    }

    /// NFR-UX-02: a badge's text has a contrast of 4.5:1 at least, on either half.
    #[test]
    fn badges_are_legible() {
        for background in [LIGHT.muted, LIGHT.accent] {
            let (light, dark) = (luminance(INK), luminance(background));
            let contrast = (light + 0.05) / (dark + 0.05);
            assert!(contrast >= 4.5, "{background}: {contrast}");
        }
    }
}
