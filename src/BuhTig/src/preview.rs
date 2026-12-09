//! Link previews of dashboards (FR-NAV-06): the title and short description that chat
//! tools show for a link to `/{owner}/{repo}` or `/{org}`, or to one of their tabs, such as
//! `/{owner}/{repo}/issues`, which is previewed as its dashboard is. They read the page
//! without running its script, so BuhTig writes them into the page it serves.
//!
//! A preview tells only what the shared cache holds while it is fresh. That is public
//! (FR-DATA-04), and no older than what a visitor's dashboard shows (FR-ACC-07), so a
//! preview never holds private data. Serving the page never waits for GitHub either: a
//! dashboard that no one has opened within `cache.ttl` has no preview.
//!
//! A dashboard's image is its summary card, as a PNG ([`crate::card`]), which tells what
//! the same cache holds, so every dashboard's preview has one.
//!
//! A comparison of two resources at `/-/compare/…` (FR-COMP-09) is previewed only when both
//! of them would be, by their names and what it shows of them, and its image is its own
//! card, which shows both (FR-SHARE-15).
//!
//! A dashboard's Highlights, at `/{owner}/{repo}/pulse` or `/orgs/{org}/insights`, are
//! previewed as their dashboard is, but with their own card as their image while it exists,
//! which is only while the shared cache holds all that it shows fresh: once someone has
//! opened them lately (FR-SHARE-16). Until then, their image is the dashboard's card.
//!
//! A shared Developer DNA card's page, at `/-/dna/{slug}`, is previewed by what the card
//! shows, which its user chose to share, with the card as its image (FR-SHARE-22), and a
//! published profile's page, at `/-/u/{login}`, by what its user published, with its card
//! as its image (FR-SHARE-23).
//!
//! Explore, at `/-/explore`, is previewed by its repository of the day, as the page shows
//! it: from what the shared cache holds however old, as Explore lists it (FR-EXPL-07), with
//! the repository's summary card as its image while the card would show.

use std::sync::Arc;

use sea_orm::DatabaseConnection;
use sea_orm::entity::prelude::ChronoUtc;
use serde_json::Value;
use tracing::error;
use url::Url;

use crate::accounts::is_account_name;
use crate::cache::Cache;
use crate::card;
use crate::dna;
use crate::explore::Explore;
use crate::github;
use crate::navigation::{self, Comparison, Dashboard};
use crate::profile;
use crate::repositories::is_repository_name;

/// The most characters of a description that a preview shows.
const DESCRIPTION_LENGTH: usize = 200;

/// What a preview says of a repository that does not describe itself, before its name.
const REPOSITORY: &str = "A dashboard of the GitHub repository";

/// What a preview says of an organization that does not describe itself, before its name.
const ORGANIZATION: &str = "A dashboard of the GitHub organization";

/// What Explore's preview is titled, and what it says after the repository of the day, or
/// alone without one (FR-EXPL-07). It says "on this BuhTig", since it knows only what people
/// opened on it, never what is trending on GitHub.
const EXPLORE_TITLE: &str = "Explore what is busy on this BuhTig";
const EXPLORE: &str = "Public repositories opened on this BuhTig, by their commits in the last 4 \
                       weeks, their releases and milestones, their stars and their language.";

/// What a comparison's preview says of two repositories, around their names (FR-COMP-04).
/// Like the comparison, it calls neither better (FR-COMP-06).
const REPOSITORIES: [&str; 2] = [
    "The GitHub repositories",
    "side by side: their stars, forks, issues, pull requests, latest releases, commit \
     activity and languages.",
];

/// What a comparison's preview says of two organizations, around their names (FR-COMP-05).
const ORGANIZATIONS: [&str; 2] = [
    "The GitHub organizations",
    "side by side: their repositories, stars, forks, top languages and last pushes.",
];

pub struct Previews {
    cache: Arc<Cache>,
    /// Where shared Developer DNA cards and published profiles are kept.
    db: DatabaseConnection,
    /// Where BuhTig is reached, which a preview's URL starts with.
    public_url: Url,
    /// What Explore shows (§4.26).
    explore: Option<Arc<Explore>>,
    /// `sharing.embeds`: whether a summary card shows what the shared cache holds however
    /// old, rather than only while it is fresh (FR-SHARE-10).
    embeds: bool,
}

#[derive(Debug, PartialEq)]
pub struct Preview {
    /// The resource's name as GitHub spells it, such as `owner/repo` or `org`, or a
    /// comparison's two, such as `owner/repo vs other/repo`.
    title: String,
    description: String,
    /// The URL of the dashboard's tab, or of the comparison, with the names as GitHub spells
    /// them (FR-NAV-04).
    url: Url,
    /// The dashboard's card, or its Highlights', or the comparison's.
    image: Option<Image>,
}

/// The image of a preview: a dashboard's summary card, its Highlights', or a comparison's.
#[derive(Debug, PartialEq)]
struct Image {
    /// The URL of the card, as a PNG (FR-SHARE-01), with the names as the page's path has
    /// them: those that the cache holds the resources under.
    url: Url,
    /// What the card shows, in words (FR-SHARE-05).
    alt: String,
}

/// What a preview tells of a resource: its name as GitHub spells it, such as `owner/repo`
/// or `org`, its description, if it has one, and its card's alternative text.
struct Described {
    name: String,
    description: Option<String>,
    /// What to say of it if it has no description, before its name.
    undescribed: &'static str,
    alt: String,
}

impl Previews {
    pub fn new(
        cache: Arc<Cache>,
        db: DatabaseConnection,
        public_url: Url,
        explore: Option<Arc<Explore>>,
        embeds: bool,
    ) -> Previews {
        Previews {
            cache,
            db,
            public_url,
            explore,
            embeds,
        }
    }

    /// The preview of the dashboard's tab at `path`, or of the comparison at `path`, or
    /// `None` if `path` is neither's own, or if the shared cache holds nothing fresh about its
    /// resources. Each of a dashboard's tabs is previewed as the dashboard is, but for its URL,
    /// and Highlights for their own card, if they have one, as is their year in review
    /// (FR-HIGH-10).
    ///
    /// The names are GitHub's, from what it returned, so a repository that was renamed or
    /// transferred is previewed under its new name (FR-NAV-05).
    pub async fn of(&self, path: &str) -> Option<Preview> {
        if path == "/-/explore" {
            return self.explore(path).await;
        }
        if let Some(slug) = path.strip_prefix("/-/dna/") {
            return self.dna(slug).await;
        }
        if let Some(login) = path.strip_prefix("/-/u/") {
            return self.profile(login).await;
        }
        if let Some(comparison) = navigation::comparison_at(path) {
            return self.comparison(&comparison).await;
        }
        let (dashboard, tab) = navigation::dashboard_at(path)?;
        let resource = self.describe(&dashboard).await?;
        let name = resource.name;
        let url = self.public_url.join(&tab.path(&format!("/{name}"))).ok()?;
        // Highlights show their own card while it exists, which their tab's path under
        // `/-/card` is, with the names the cache holds the resource under (FR-SHARE-16). An
        // organization's needs its compared repositories' commit activities, some 25 reads
        // that its tab makes again at once.
        let highlights = match tab.highlights() {
            Some(highlights) if card::has_highlights(&self.cache, &dashboard).await => {
                Some(highlights)
            }
            _ => None,
        };
        let image = match highlights {
            Some(highlights) => Image {
                url: card::image_url(&self.public_url, &highlights.path(&dashboard.path()))?,
                alt: card::highlights_preview_alt(&dashboard, &name),
            },
            None => Image {
                url: card::image_url(&self.public_url, &dashboard.path())?,
                alt: resource.alt,
            },
        };
        Some(Preview {
            description: resource
                .description
                .unwrap_or_else(|| format!("{} {name}.", resource.undescribed)),
            title: name,
            url,
            image: Some(image),
        })
    }

    /// The preview of `comparison`, if both of its resources would have one (FR-COMP-09),
    /// with its card as its image (FR-SHARE-15). `None` if both are the same, as a
    /// repository renamed into the other.
    async fn comparison(&self, comparison: &Comparison<'_>) -> Option<Preview> {
        let [first_side, second_side] = comparison.sides();
        let first = self.describe(first_side).await?.name;
        let second = self.describe(second_side).await?.name;
        if first.eq_ignore_ascii_case(&second) {
            return None;
        }
        let [kinds, shows] = match comparison {
            Comparison::Repositories(_) => REPOSITORIES,
            Comparison::Organizations(_) => ORGANIZATIONS,
        };
        let path = navigation::comparison_path(&first, &second);
        // The card's names are the path's, which the cache holds the sides under.
        let asked = navigation::comparison_path(&first_side.path(), &second_side.path());
        let image = Image {
            url: card::image_url(&self.public_url, &asked)?,
            alt: card::comparison_preview_alt(comparison, &first, &second),
        };
        Some(Preview {
            description: summary(&format!("{kinds} {first} and {second}, {shows}")),
            title: format!("{first} vs {second}"),
            url: self.public_url.join(&path).ok()?,
            image: Some(image),
        })
    }

    /// The preview of Explore, at `path`, by its repository of the day, if it has one, with
    /// that repository's summary card as its image while the card shows what the shared
    /// cache holds of it: whatever its age, unless `sharing.embeds` is off, and then only
    /// while it is fresh, as the card's own page would (FR-EXPL-07).
    async fn explore(&self, path: &str) -> Option<Preview> {
        let explore = self.explore.as_ref()?;
        let url = self.public_url.join(path).ok()?;
        let today = match explore.today_at(ChronoUtc::now()).await {
            Ok(today) => today,
            Err(error) => {
                error!("cannot read Explore's link preview: {error}");
                None
            }
        };
        let Some(today) = today else {
            return Some(Preview {
                title: EXPLORE_TITLE.to_owned(),
                description: EXPLORE.to_owned(),
                url,
                image: None,
            });
        };
        let card = format!("/{}", today.held_as());
        let shown = self.embeds || {
            let (owner, repo) = today.held_as().split_once('/')?;
            self.read(&card, ["repos", owner, repo]).await.is_some()
        };
        let image = match shown {
            true => Some(Image {
                url: card::image_url(&self.public_url, &card)?,
                alt: card::repository_preview_alt(today.name()),
            }),
            false => None,
        };
        Some(Preview {
            title: EXPLORE_TITLE.to_owned(),
            description: summary(&format!(
                "Repository of the day: {} {EXPLORE}",
                today.sentence()
            )),
            url,
            image,
        })
    }

    /// The preview of the page of the Developer DNA card shared at `slug`, if one is, with
    /// the card as its image (FR-SHARE-22).
    async fn dna(&self, slug: &str) -> Option<Preview> {
        let shared = dna::shared_card(&self.db, slug).await?;
        let (title, description, alt) = card::dna_preview(&shared);
        let path = format!("/-/dna/{slug}");
        Some(Preview {
            title,
            description: summary(&description),
            url: self.public_url.join(&path).ok()?,
            image: Some(Image {
                url: card::image_url(&self.public_url, &path)?,
                alt,
            }),
        })
    }

    /// The preview of the page of the profile published at `/-/u/{login}`, if one is, with
    /// its card as its image, under the login as GitHub spells it (FR-SHARE-23).
    async fn profile(&self, login: &str) -> Option<Preview> {
        if !is_account_name(login) {
            return None;
        }
        let card = profile::published_card(&self.db, login).await?;
        let (title, description, alt) = card::profile_preview(&card);
        let path = format!("/-/u/{}", card.login);
        Some(Preview {
            title,
            description: summary(&description),
            url: self.public_url.join(&path).ok()?,
            image: Some(Image {
                url: card::image_url(&self.public_url, &path)?,
                alt,
            }),
        })
    }

    /// What the shared cache holds, fresh, of `dashboard`'s resource, as a preview tells it.
    async fn describe(&self, dashboard: &Dashboard<'_>) -> Option<Described> {
        let own = dashboard.path();
        match *dashboard {
            Dashboard::Repository { owner, repo } => {
                let data = self.read(&own, ["repos", owner, repo]).await?;
                let name = data
                    .get("full_name")
                    .and_then(Value::as_str)
                    .filter(|name| {
                        name.split_once('/').is_some_and(|(owner, repo)| {
                            is_account_name(owner) && is_repository_name(repo)
                        })
                    })?;
                Some(Described {
                    name: name.to_owned(),
                    description: text(&data, "description"),
                    undescribed: REPOSITORY,
                    alt: card::repository_preview_alt(name),
                })
            }
            Dashboard::Organization { org } => {
                // What the dashboard reads, or else what the search box read before it
                // opened the dashboard (FR-SRCH-06).
                let (data, about) = match self.read(&own, ["orgs", org]).await {
                    Some(data) => (data, "description"),
                    None => {
                        let data = self.read(&own, ["users", org]).await?;
                        // Users have no dashboards (FR-SRCH-06).
                        if data.get("type").and_then(Value::as_str) != Some("Organization") {
                            return None;
                        }
                        // GitHub gives an organization's description as its `bio` here.
                        (data, "bio")
                    }
                };
                let login = data
                    .get("login")
                    .and_then(Value::as_str)
                    .filter(|login| is_account_name(login))?;
                Some(Described {
                    name: login.to_owned(),
                    description: text(&data, about),
                    undescribed: ORGANIZATION,
                    alt: card::organization_preview_alt(login),
                })
            }
        }
    }

    /// What the shared cache holds, fresh, for a dashboard's resource at `segments`.
    async fn read<'a>(
        &self,
        dashboard: &str,
        segments: impl IntoIterator<Item = &'a str>,
    ) -> Option<Value> {
        let resource = github::Path::new(segments).ok()?;
        match self.cache.fresh_shared(dashboard, &resource).await {
            Ok(data) => data.map(|data| data.data),
            Err(error) => {
                error!("cannot read a link preview: {error}");
                None
            }
        }
    }
}

impl Preview {
    /// The `<meta>` tags that chat tools read, Open Graph's and X's, each on a line of its
    /// own, X's asking for the image, if there is one, to be shown large. Their values come
    /// from GitHub, so they are escaped (NFR-SEC-03).
    pub fn tags(&self) -> String {
        let (width, height) = (card::WIDTH.to_string(), card::HEIGHT.to_string());
        let mut tags = vec![
            ("name", "description", self.description.as_str()),
            ("property", "og:type", "website"),
            ("property", "og:site_name", "BuhTig"),
            ("property", "og:url", self.url.as_str()),
            ("property", "og:title", &self.title),
            ("property", "og:description", &self.description),
        ];
        match &self.image {
            Some(image) => tags.extend([
                ("property", "og:image", image.url.as_str()),
                ("property", "og:image:type", "image/png"),
                ("property", "og:image:width", &width),
                ("property", "og:image:height", &height),
                ("property", "og:image:alt", &image.alt),
                ("name", "twitter:card", "summary_large_image"),
                ("name", "twitter:image:alt", &image.alt),
            ]),
            None => tags.push(("name", "twitter:card", "summary")),
        }
        tags.iter()
            .map(|(attribute, key, value)| {
                format!(
                    "<meta {attribute}=\"{key}\" content=\"{}\">\n",
                    escape(value)
                )
            })
            .collect()
    }
}

/// The text of `data`'s member `key` as a preview shows it, if it has any.
fn text(data: &Value, key: &str) -> Option<String> {
    data.get(key)
        .and_then(Value::as_str)
        .map(summary)
        .filter(|text| !text.is_empty())
}

/// `text` on one line, with its control characters as spaces, and cut to
/// [`DESCRIPTION_LENGTH`] characters.
pub(crate) fn summary(text: &str) -> String {
    let line = text
        .split(|c: char| c.is_whitespace() || c.is_control())
        .filter(|word| !word.is_empty())
        .collect::<Vec<_>>()
        .join(" ");
    if line.chars().count() <= DESCRIPTION_LENGTH {
        return line;
    }
    let mut cut: String = line.chars().take(DESCRIPTION_LENGTH - 1).collect();
    cut.truncate(cut.trim_end().len());
    cut.push('…');
    cut
}

/// `text` as an HTML or XML attribute's value in double quotes, or as text.
pub(crate) fn escape(text: &str) -> String {
    let mut escaped = String::with_capacity(text.len());
    for c in text.chars() {
        match c {
            '&' => escaped.push_str("&amp;"),
            '<' => escaped.push_str("&lt;"),
            '>' => escaped.push_str("&gt;"),
            '"' => escaped.push_str("&quot;"),
            '\'' => escaped.push_str("&#39;"),
            c => escaped.push(c),
        }
    }
    escaped
}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use axum::http::HeaderMap;
    use sea_orm::entity::prelude::ChronoUtc as Utc;
    use sea_orm::sea_query::prelude::chrono::TimeDelta;

    use super::*;
    use crate::cache::Viewer;
    use crate::config::{CacheConfig, DatabaseConfig, LimitsConfig, Secret};
    use crate::db;
    use crate::github::stub::{Stub, answer, client};
    use crate::test_cluster::cluster;
    use crate::visitors::Visitor;
    use crate::{organizations, repositories};

    /// A stub GitHub with a few repositories and accounts, one renamed and some oddly
    /// described. Like GitHub, it ignores the case of names.
    fn github() -> Arc<Stub> {
        Stub::new(|request| {
            let long = "word ".repeat(100);
            match request.uri().path().to_ascii_lowercase().as_str() {
                "/repos/acme/widget" | "/repositories/42" => answer(
                    200,
                    &[],
                    r#"{"full_name": "Acme/Widget", "private": false,
                        "description": " <b>\"Widgets\" & 'more'</b>\n\tfor all "}"#,
                ),
                "/repos/acme/gadget" => answer(
                    301,
                    &[("location", "https://api.github.com/repositories/42")],
                    r#"{"message": "Moved Permanently"}"#,
                ),
                "/repos/acme/plain" => answer(
                    200,
                    &[],
                    r#"{"full_name": "Acme/plain", "private": false, "description": null}"#,
                ),
                "/repos/acme/blank" => answer(
                    200,
                    &[],
                    r#"{"full_name": "Acme/blank", "private": false, "description": " \n "}"#,
                ),
                "/repos/acme/long" => answer(
                    200,
                    &[],
                    &format!(r#"{{"full_name": "Acme/long", "description": "{long}"}}"#),
                ),
                "/repos/acme/odd" => answer(200, &[], r#"{"full_name": "../evil"}"#),
                // What Highlights read: Acme/Widget is Acme's one repository, pushed to just
                // now, with a commit a week.
                "/repos/acme/widget/stats/commit_activity" => {
                    let first = repositories::period_from(repositories::week_of(Utc::now()));
                    let weeks: Vec<String> = (0..52)
                        .map(|week| {
                            let start = (first + TimeDelta::weeks(week)).timestamp();
                            format!(r#"{{"week": {start}, "total": 1, "days": []}}"#)
                        })
                        .collect();
                    answer(200, &[], &format!("[{}]", weeks.join(",")))
                }
                "/orgs/acme/repos" => answer(
                    200,
                    &[],
                    &format!(
                        r#"[{{"name": "Widget", "full_name": "Acme/Widget",
                             "pushed_at": "{}", "created_at": "2015-01-01T00:00:00Z"}}]"#,
                        Utc::now().to_rfc3339()
                    ),
                ),
                "/orgs/acme" => answer(
                    200,
                    &[],
                    r#"{"login": "Acme", "type": "Organization",
                        "description": "We make widgets, and more."}"#,
                ),
                "/orgs/plain" => answer(
                    200,
                    &[],
                    r#"{"login": "Plain", "type": "Organization", "description": null}"#,
                ),
                "/users/acme" => answer(
                    200,
                    &[],
                    r#"{"login": "Acme", "type": "Organization", "bio": "We make widgets."}"#,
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
        })
    }

    /// Previews from a cache on a database of its own, in front of `stub`, that keeps data
    /// fresh for `ttl`.
    async fn previews(stub: &Arc<Stub>, ttl: Duration) -> (Previews, Arc<Cache>) {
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
                visitor_fetches_per_hour: 30,
            },
        ));
        let public_url = Url::parse("https://buhtig.example.com").unwrap();
        (
            Previews::new(cache.clone(), db, public_url, None, true),
            cache,
        )
    }

    /// Reads what a visitor's dashboard at `dashboard` reads of `segments`, into the shared
    /// cache.
    async fn view(cache: &Cache, dashboard: &str, segments: &[&str]) {
        let visitor = Viewer::Visitor(Visitor::of(
            "203.0.113.1".parse().unwrap(),
            &HeaderMap::new(),
        ));
        let path = github::Path::new(segments.iter().copied()).unwrap();
        cache.get(&visitor, dashboard, &path).await.unwrap();
    }

    /// The preview of the dashboard at `path`, of the resource `title`, whose card is at
    /// `path`, in the case it was asked for in, which the cache holds it under.
    fn preview(path: &str, title: &str, description: &str) -> Option<Preview> {
        let alt = match title.contains('/') {
            true => card::repository_preview_alt(title),
            false => card::organization_preview_alt(title),
        };
        Some(Preview {
            title: title.to_owned(),
            description: description.to_owned(),
            url: Url::parse(&format!("https://buhtig.example.com/{title}")).unwrap(),
            image: Some(Image {
                url: Url::parse(&format!(
                    "https://buhtig.example.com/-/card{path}?format=png"
                ))
                .unwrap(),
                alt,
            }),
        })
    }

    #[tokio::test]
    async fn repositories_are_previewed_with_their_text_escaped() {
        let stub = github();
        let (previews, cache) = previews(&stub, Duration::from_secs(15 * 60)).await;
        view(&cache, "/Acme/Widget", &["repos", "Acme", "Widget"]).await;
        let description = "&lt;b&gt;&quot;Widgets&quot; &amp; &#39;more&#39;&lt;/b&gt; for all";
        let alt = "Summary card of the GitHub repository Acme/Widget: its stars, forks, open \
                   issues and pull requests, latest release, and commit activity.";
        assert_eq!(
            previews.of("/Acme/Widget").await.unwrap().tags(),
            format!(
                "<meta name=\"description\" content=\"{description}\">\n\
                 <meta property=\"og:type\" content=\"website\">\n\
                 <meta property=\"og:site_name\" content=\"BuhTig\">\n\
                 <meta property=\"og:url\" content=\"https://buhtig.example.com/Acme/Widget\">\n\
                 <meta property=\"og:title\" content=\"Acme/Widget\">\n\
                 <meta property=\"og:description\" content=\"{description}\">\n\
                 <meta property=\"og:image\" \
                 content=\"https://buhtig.example.com/-/card/Acme/Widget?format=png\">\n\
                 <meta property=\"og:image:type\" content=\"image/png\">\n\
                 <meta property=\"og:image:width\" content=\"1200\">\n\
                 <meta property=\"og:image:height\" content=\"630\">\n\
                 <meta property=\"og:image:alt\" content=\"{alt}\">\n\
                 <meta name=\"twitter:card\" content=\"summary_large_image\">\n\
                 <meta name=\"twitter:image:alt\" content=\"{alt}\">\n"
            )
        );
    }

    #[tokio::test]
    async fn renamed_repositories_are_previewed_under_their_new_name() {
        let stub = github();
        let (previews, cache) = previews(&stub, Duration::from_secs(15 * 60)).await;
        view(&cache, "/acme/gadget", &["repos", "acme", "gadget"]).await;
        assert_eq!(
            previews.of("/acme/gadget").await,
            preview(
                "/acme/gadget",
                "Acme/Widget",
                "<b>\"Widgets\" & 'more'</b> for all"
            )
        );
    }

    #[tokio::test]
    async fn organizations_are_previewed_from_what_their_dashboard_reads() {
        let stub = github();
        let (previews, cache) = previews(&stub, Duration::from_secs(15 * 60)).await;
        view(&cache, "/acme", &["users", "acme"]).await;
        view(&cache, "/acme", &["orgs", "acme"]).await;
        view(&cache, "/plain", &["orgs", "plain"]).await;
        assert_eq!(
            previews.of("/acme").await,
            preview("/acme", "Acme", "We make widgets, and more.")
        );
        assert_eq!(
            previews.of("/plain").await,
            preview(
                "/plain",
                "Plain",
                "A dashboard of the GitHub organization Plain."
            )
        );
    }

    /// As the search box reads them, before it opens their dashboards.
    #[tokio::test]
    async fn organizations_are_previewed_and_users_are_not() {
        let stub = github();
        let (previews, cache) = previews(&stub, Duration::from_secs(15 * 60)).await;
        view(&cache, "/acme", &["users", "acme"]).await;
        view(&cache, "/octocat", &["users", "octocat"]).await;
        assert_eq!(
            previews.of("/acme").await,
            preview("/acme", "Acme", "We make widgets.")
        );
        assert_eq!(previews.of("/octocat").await, None);
    }

    #[tokio::test]
    async fn tabs_are_previewed_as_their_dashboards_at_their_own_urls() {
        let stub = github();
        let (previews, cache) = previews(&stub, Duration::from_secs(15 * 60)).await;
        view(&cache, "/acme/gadget", &["repos", "acme", "gadget"]).await;
        view(&cache, "/acme", &["orgs", "acme"]).await;
        let read = stub.urls();
        let widget = "<b>\"Widgets\" & 'more'</b> for all";
        for (path, url) in [
            ("/acme/gadget/issues", "/Acme/Widget/issues"),
            (
                "/acme/gadget/graphs/contributors",
                "/Acme/Widget/graphs/contributors",
            ),
            // A page of BuhTig's own, with the dashboard's card: the fingerprint is drawn in
            // the browser alone (FR-FING-06).
            ("/acme/gadget/fingerprint", "/Acme/Widget/fingerprint"),
        ] {
            let mut expected = preview("/acme/gadget", "Acme/Widget", widget).unwrap();
            expected.url = Url::parse(&format!("https://buhtig.example.com{url}")).unwrap();
            assert_eq!(previews.of(path).await, Some(expected), "{path}");
        }
        let mut people = preview("/acme", "Acme", "We make widgets, and more.").unwrap();
        people.url = Url::parse("https://buhtig.example.com/orgs/Acme/people").unwrap();
        assert_eq!(previews.of("/orgs/acme/people").await, Some(people));
        // Only a tab's own path is previewed: others lead there first.
        for path in [
            "/acme/gadget/pull/1",
            "/acme/gadget/Issues",
            "/orgs/acme/teams",
        ] {
            assert_eq!(previews.of(path).await, None, "{path}");
        }
        assert_eq!(stub.urls(), read);
    }

    #[tokio::test]
    async fn what_does_not_describe_itself_is_described() {
        let stub = github();
        let (previews, cache) = previews(&stub, Duration::from_secs(15 * 60)).await;
        for repo in ["plain", "blank"] {
            view(&cache, &format!("/acme/{repo}"), &["repos", "acme", repo]).await;
        }
        view(&cache, "/plain", &["users", "plain"]).await;
        assert_eq!(
            previews.of("/acme/plain").await,
            preview(
                "/acme/plain",
                "Acme/plain",
                "A dashboard of the GitHub repository Acme/plain."
            )
        );
        assert_eq!(
            previews.of("/acme/blank").await,
            preview(
                "/acme/blank",
                "Acme/blank",
                "A dashboard of the GitHub repository Acme/blank."
            )
        );
        assert_eq!(
            previews.of("/plain").await,
            preview(
                "/plain",
                "Plain",
                "A dashboard of the GitHub organization Plain."
            )
        );
    }

    #[tokio::test]
    async fn long_descriptions_are_cut() {
        let stub = github();
        let (previews, cache) = previews(&stub, Duration::from_secs(15 * 60)).await;
        view(&cache, "/acme/long", &["repos", "acme", "long"]).await;
        let description = previews.of("/acme/long").await.unwrap().description;
        assert_eq!(description.chars().count(), 200, "{description}");
        assert!(description.ends_with(" word…"), "{description}");
    }

    #[tokio::test]
    async fn only_what_the_shared_cache_holds_is_previewed() {
        let stub = github();
        let (previews, cache) = previews(&stub, Duration::from_secs(15 * 60)).await;
        view(&cache, "/acme/odd", &["repos", "acme", "odd"]).await;
        let read = stub.urls();
        for path in [
            "/Acme/Widget",
            "/acme",
            "/acme/odd",
            "/-/about",
            "/Acme/Widget/issues",
            "/",
        ] {
            assert_eq!(previews.of(path).await, None, "{path}");
        }
        assert_eq!(stub.urls(), read);
    }

    #[tokio::test]
    async fn stale_data_is_not_previewed() {
        let stub = github();
        let (previews, cache) = previews(&stub, Duration::ZERO).await;
        view(&cache, "/Acme/Widget", &["repos", "Acme", "Widget"]).await;
        assert_eq!(previews.of("/Acme/Widget").await, None);
    }

    /// The preview of the Highlights of the resource `title`, described by `description`, at
    /// `url`, with the card at `card` as its image, said by `alt`.
    fn highlights_preview(
        title: &str,
        description: &str,
        url: &str,
        card: &str,
        alt: &str,
    ) -> Option<Preview> {
        Some(Preview {
            title: title.to_owned(),
            description: description.to_owned(),
            url: Url::parse(&format!("https://buhtig.example.com{url}")).unwrap(),
            image: Some(Image {
                url: Url::parse(&format!(
                    "https://buhtig.example.com/-/card{card}?format=png"
                ))
                .unwrap(),
                alt: alt.to_owned(),
            }),
        })
    }

    /// FR-NAV-06, FR-SHARE-16: a repository's Highlights are previewed with their own card
    /// while the shared cache holds what it shows fresh, at the names the cache holds the
    /// repository under, and else with their dashboard's.
    #[tokio::test]
    async fn highlights_are_previewed_with_their_card() {
        let stub = github();
        let (previews, cache) = previews(&stub, Duration::from_secs(15 * 60)).await;
        view(&cache, "/acme/gadget", &["repos", "acme", "gadget"]).await;
        let widget = "<b>\"Widgets\" & 'more'</b> for all";
        let url = "/Acme/Widget/pulse";
        let review = "/Acme/Widget/pulse/review";
        // Only the dashboard was opened.
        let dashboards = card::repository_preview_alt("Acme/Widget");
        assert_eq!(
            previews.of("/acme/gadget/pulse").await,
            highlights_preview("Acme/Widget", widget, url, "/acme/gadget", &dashboards)
        );
        assert_eq!(
            previews.of("/acme/gadget/pulse/review").await,
            highlights_preview("Acme/Widget", widget, review, "/acme/gadget", &dashboards)
        );
        // And then the Highlights.
        let activity = ["repos", "Acme", "Widget", "stats", "commit_activity"];
        view(&cache, "/acme/gadget", &activity).await;
        let read = stub.urls();
        let alt = "Summary card of the Highlights of the GitHub repository Acme/Widget, over \
                   the last 52 weeks: its commits, busiest week and day, longest streak, \
                   releases, and peak hour.";
        assert_eq!(
            previews.of("/acme/gadget/pulse").await,
            highlights_preview("Acme/Widget", widget, url, "/acme/gadget/pulse", alt)
        );
        // Their year in review shows their card too, at its own URL (FR-HIGH-10).
        assert_eq!(
            previews.of("/acme/gadget/pulse/review").await,
            highlights_preview("Acme/Widget", widget, review, "/acme/gadget/pulse", alt)
        );
        // Other tabs still show the dashboard's card.
        let issues = "/Acme/Widget/issues";
        assert_eq!(
            previews.of("/acme/gadget/issues").await,
            highlights_preview("Acme/Widget", widget, issues, "/acme/gadget", &dashboards)
        );
        assert_eq!(stub.urls(), read);
    }

    /// FR-NAV-06, FR-SHARE-16, FR-HIGH-08: an organization's Highlights are previewed with
    /// their own card once the shared cache holds the commit activity of every repository
    /// that they compare.
    #[tokio::test]
    async fn organization_highlights_are_previewed_with_their_card() {
        let stub = github();
        let (previews, cache) = previews(&stub, Duration::from_secs(15 * 60)).await;
        view(&cache, "/acme", &["orgs", "acme"]).await;
        let visitor = Viewer::Visitor(Visitor::of(
            "203.0.113.1".parse().unwrap(),
            &HeaderMap::new(),
        ));
        cache
            .get_list_of(
                &visitor,
                "/acme",
                &organizations::repositories_path("Acme"),
                cache.org_repositories(),
                &organizations::REPOSITORY_FIELDS,
            )
            .await
            .unwrap();
        let acme = "We make widgets, and more.";
        let url = "/orgs/Acme/insights";
        let dashboards = card::organization_preview_alt("Acme");
        assert_eq!(
            previews.of("/orgs/acme/insights").await,
            highlights_preview("Acme", acme, url, "/acme", &dashboards)
        );
        let activity = ["repos", "Acme", "Widget", "stats", "commit_activity"];
        view(&cache, "/acme", &activity).await;
        let read = stub.urls();
        let alt = "Summary card of the Highlights of the GitHub organization Acme, over the \
                   last 52 weeks: the commits of its repositories, its busiest week, its most \
                   active and fastest-growing repositories, and how many it created.";
        assert_eq!(
            previews.of("/orgs/acme/insights").await,
            highlights_preview("Acme", acme, url, "/orgs/acme/insights", alt)
        );
        assert_eq!(
            previews.of("/orgs/acme/insights/review").await,
            highlights_preview(
                "Acme",
                acme,
                "/orgs/Acme/insights/review",
                "/orgs/acme/insights",
                alt
            )
        );
        assert_eq!(stub.urls(), read);
    }

    /// FR-COMP-09, FR-SHARE-15: with their card as their image, at the names the cache holds
    /// both sides under.
    #[tokio::test]
    async fn shared_dna_cards_are_previewed_by_what_they_show() {
        use sea_orm::{ActiveModelTrait, Set};

        use crate::entity::{dna_card, user};

        let stub = github();
        let (previews, _) = previews(&stub, Duration::from_secs(60)).await;
        let now = Utc::now();
        let mona = user::ActiveModel {
            github_id: Set(1),
            login: Set("mona".to_owned()),
            avatar_url: Set("https://avatars.githubusercontent.com/u/1".to_owned()),
            created_at: Set(now),
            last_sign_in_at: Set(now),
            ..Default::default()
        }
        .insert(&previews.db)
        .await
        .unwrap();
        let slug = "AAAAAAAAAAAAAAAAAAAAAA";
        dna_card::ActiveModel {
            user_id: Set(mona.id),
            slug: Set(slug.to_owned()),
            frame: Set("holo".to_owned()),
            theme: Set("dark".to_owned()),
            snapshot: Set(serde_json::json!({
                "v": 1,
                "login": "mona",
                "dna": {
                    "archetype": {"kind": "machine", "weeks": 50, "of": 52},
                    "also": [],
                    "scores": [],
                },
                "private": false,
                "as_of": "2026-12-09T12:00:00.000Z",
            })),
            created_at: Set(now),
            updated_at: Set(now),
            ..Default::default()
        }
        .insert(&previews.db)
        .await
        .unwrap();

        let preview = previews.of(&format!("/-/dna/{slug}")).await.unwrap();
        assert_eq!(preview.title, "Developer DNA of mona");
        assert_eq!(
            preview.description,
            "The Machine, No. 9 of 13. Contributions in 50 of the last 52 weeks. For fun, not \
             an assessment of skill."
        );
        assert_eq!(
            preview.url.as_str(),
            format!("https://buhtig.example.com/-/dna/{slug}")
        );
        let image = preview.image.unwrap();
        assert_eq!(
            image.url.as_str(),
            format!("https://buhtig.example.com/-/card/-/dna/{slug}?format=png")
        );
        assert!(
            image
                .alt
                .starts_with("Developer DNA card of mona on GitHub")
        );
        // Nothing is shared at another slug, nor at what is no slug, which is never read.
        assert_eq!(previews.of("/-/dna/BBBBBBBBBBBBBBBBBBBBBB").await, None);
        assert_eq!(previews.of(&format!("/-/dna/{slug}/more")).await, None);
        assert_eq!(previews.of("/-/dna/").await, None);
        assert!(stub.requests().is_empty());
    }

    /// FR-SHARE-23: a published profile's page is previewed by what its user published, with
    /// its card as its image, under their login as GitHub spells it, and one that no one
    /// published is not previewed at all.
    #[tokio::test]
    async fn published_profiles_are_previewed_by_what_they_show() {
        use sea_orm::{ActiveModelTrait, Set};

        use crate::entity::{profile, user};

        let stub = github();
        let (previews, _) = previews(&stub, Duration::from_secs(60)).await;
        let now = Utc::now();
        let mona = user::ActiveModel {
            github_id: Set(1),
            login: Set("Mona".to_owned()),
            avatar_url: Set("https://avatars.githubusercontent.com/u/1".to_owned()),
            created_at: Set(now),
            last_sign_in_at: Set(now),
            ..Default::default()
        }
        .insert(&previews.db)
        .await
        .unwrap();
        let mut weeks = vec![7; 51];
        weeks.push(4);
        profile::ActiveModel {
            user_id: Set(mona.id),
            login: Set("Mona".to_owned()),
            login_key: Set("mona".to_owned()),
            snapshot: Set(serde_json::json!({
                "v": 1,
                "year": {
                    "login": "Mona",
                    "from": "2025-12-14T00:00:00.000Z",
                    "to": "2026-12-09T12:00:00.000Z",
                    "weeks": weeks,
                    "longest_run": {"weeks": 52, "from": "2025-12-14", "to": "2026-12-06"},
                    "totals": {"weeks": 52, "pulls": 4, "reviews": 6},
                    "stamps": [{}, {}, {}, {}],
                },
                "as_of": "2026-12-09T12:00:00.000Z",
            })),
            published_at: Set(now),
            updated_at: Set(now),
            ..Default::default()
        }
        .insert(&previews.db)
        .await
        .unwrap();

        let preview = previews.of("/-/u/mona").await.unwrap();
        assert_eq!(preview.title, "Mona's year on GitHub");
        assert!(
            preview.description.contains("361 contributions"),
            "{preview:?}"
        );
        assert_eq!(preview.url.as_str(), "https://buhtig.example.com/-/u/Mona");
        let image = preview.image.unwrap();
        assert_eq!(
            image.url.as_str(),
            "https://buhtig.example.com/-/card/-/u/Mona?format=png"
        );
        assert!(
            image.alt.starts_with("Profile card of Mona on GitHub"),
            "{image:?}"
        );
        // No one else's, nor what is no login, nor once she is known by another.
        assert_eq!(previews.of("/-/u/hubot").await, None);
        assert_eq!(previews.of("/-/u/mona/more").await, None);
        assert_eq!(previews.of("/-/u/").await, None);
        let mut renamed: user::ActiveModel = mona.into();
        renamed.login = Set("mona-lisa".to_owned());
        renamed.update(&previews.db).await.unwrap();
        assert_eq!(previews.of("/-/u/mona").await, None);
        assert!(stub.requests().is_empty());
    }

    #[tokio::test]
    async fn comparisons_are_previewed_by_their_names_with_their_card() {
        let stub = github();
        let (previews, cache) = previews(&stub, Duration::from_secs(15 * 60)).await;
        view(&cache, "/Acme/Widget", &["repos", "Acme", "Widget"]).await;
        view(&cache, "/acme/plain", &["repos", "acme", "plain"]).await;
        let description = "The GitHub repositories Acme/Widget and Acme/plain, side by side: \
                           their stars, forks, issues, pull requests, latest releases, commit \
                           activity and languages.";
        let alt = "Summary card of the GitHub repositories Acme/Widget and Acme/plain, side by \
                   side: their stars, forks, open issues and pull requests, latest releases, and \
                   commit activity.";
        assert_eq!(
            previews
                .of("/-/compare/Acme/Widget...acme/plain")
                .await
                .unwrap()
                .tags(),
            format!(
                "<meta name=\"description\" content=\"{description}\">\n\
                 <meta property=\"og:type\" content=\"website\">\n\
                 <meta property=\"og:site_name\" content=\"BuhTig\">\n\
                 <meta property=\"og:url\" \
                 content=\"https://buhtig.example.com/-/compare/Acme/Widget...Acme/plain\">\n\
                 <meta property=\"og:title\" content=\"Acme/Widget vs Acme/plain\">\n\
                 <meta property=\"og:description\" content=\"{description}\">\n\
                 <meta property=\"og:image\" content=\"https://buhtig.example.com/-/card/-/\
                 compare/Acme/Widget...acme/plain?format=png\">\n\
                 <meta property=\"og:image:type\" content=\"image/png\">\n\
                 <meta property=\"og:image:width\" content=\"1200\">\n\
                 <meta property=\"og:image:height\" content=\"630\">\n\
                 <meta property=\"og:image:alt\" content=\"{alt}\">\n\
                 <meta name=\"twitter:card\" content=\"summary_large_image\">\n\
                 <meta name=\"twitter:image:alt\" content=\"{alt}\">\n"
            )
        );

        view(&cache, "/acme", &["orgs", "acme"]).await;
        view(&cache, "/plain", &["users", "plain"]).await;
        let read = stub.urls();
        assert_eq!(
            previews.of("/-/compare/acme...plain").await,
            Some(Preview {
                title: "Acme vs Plain".to_owned(),
                description: "The GitHub organizations Acme and Plain, side by side: their \
                              repositories, stars, forks, top languages and last pushes."
                    .to_owned(),
                url: Url::parse("https://buhtig.example.com/-/compare/Acme...Plain").unwrap(),
                image: Some(Image {
                    url: Url::parse(
                        "https://buhtig.example.com/-/card/-/compare/acme...plain?format=png"
                    )
                    .unwrap(),
                    alt: "Summary card of the GitHub organizations Acme and Plain, side by side: \
                          their public repositories, total stars and forks, and top languages."
                        .to_owned(),
                }),
            })
        );
        assert_eq!(stub.urls(), read);
    }

    #[tokio::test]
    async fn comparisons_are_previewed_only_when_both_sides_would_be() {
        let stub = github();
        let (previews, cache) = previews(&stub, Duration::from_secs(15 * 60)).await;
        view(&cache, "/Acme/Widget", &["repos", "Acme", "Widget"]).await;
        view(&cache, "/acme/gadget", &["repos", "acme", "gadget"]).await;
        view(&cache, "/acme", &["users", "acme"]).await;
        view(&cache, "/octocat", &["users", "octocat"]).await;
        let read = stub.urls();
        for path in [
            // The second side is not in the shared cache.
            "/-/compare/Acme/Widget...acme/plain",
            "/-/compare/acme/plain...Acme/Widget",
            // Nor under these names, which the cache holds it under.
            "/-/compare/acme/widget...acme/gadget",
            // Renamed into the other side.
            "/-/compare/acme/gadget...Acme/Widget",
            // A user has no dashboard (FR-SRCH-06).
            "/-/compare/acme...octocat",
            "/-/compare/Acme/Widget...acme",
            "/-/compare/Acme/Widget...Acme/Widget/",
        ] {
            assert_eq!(previews.of(path).await, None, "{path}");
        }
        assert_eq!(stub.urls(), read);
    }

    #[tokio::test]
    async fn stale_comparisons_are_not_previewed() {
        let stub = github();
        let (previews, cache) = previews(&stub, Duration::ZERO).await;
        view(&cache, "/acme", &["orgs", "acme"]).await;
        view(&cache, "/plain", &["orgs", "plain"]).await;
        assert_eq!(previews.of("/-/compare/acme...plain").await, None);
    }

    #[test]
    fn descriptions_are_one_line_without_control_characters() {
        assert_eq!(summary("  a\r\n\tb\u{0}c\u{7f}  "), "a b c");
        assert_eq!(summary(&"é".repeat(200)), "é".repeat(200));
        assert_eq!(summary(&"é".repeat(201)), format!("{}…", "é".repeat(199)));
    }
}
