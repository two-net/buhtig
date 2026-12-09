//! What Explore lists (FR-EXPL-01, FR-EXPL-02): the public repositories that the shared cache
//! holds, read whole, with what it holds of their commit activity, releases and milestones,
//! however old, read in a few queries and never from GitHub. A [`Row`] is told the same to
//! everyone, and nothing in it tells who opened what, or how often (NFR-PRIV-02).

use std::cmp::Reverse;
use std::collections::{BTreeMap, BTreeSet};

use sea_orm::DbErr;
use sea_orm::entity::prelude::DateTimeUtc;
use sea_orm::sea_query::prelude::chrono::{DateTime, NaiveDate, TimeDelta};
use serde_json::{Value, json};

use crate::cache::{Cache, Cached, SharedRepository};
use crate::github::{List, Path};
use crate::milestones::{self, Kind, Milestone};
use crate::repositories::{self, link, text};

/// The most repositories Explore reads, those that GitHub gave or confirmed last first, so
/// that reading them stays quick however much the cache holds.
pub(super) const ROWS: usize = 2_000;

/// The repositories a page lists.
pub(super) const PAGE: usize = 20;

/// The weeks of commits a row counts, the week of today the last of them.
const WEEKS: i64 = 4;

/// A repository as Explore lists it.
#[derive(Clone, Debug, PartialEq)]
pub(super) struct Row {
    /// `owner/repo`, as GitHub spells it (FR-NAV-04).
    pub name: String,
    /// `owner/repo` as the shared cache holds it, where its summary card is.
    pub held_as: String,
    pub avatar: Option<String>,
    pub description: Option<String>,
    pub language: Option<String>,
    pub stars: u64,
    pub forks: u64,
    pub pushed_at: Option<String>,
    /// The day that GitHub last gave or confirmed what the row tells of it.
    pub as_of: NaiveDate,
    pub archived: bool,
    pub fork: bool,
    /// Its commits in the 4 weeks to the week of the day the row was read, as its commit
    /// activity counts them: `None` if the cache holds none from the first of those weeks on.
    pub commits: Option<u64>,
    /// Its latest release, as its dashboard shows it.
    pub release: Option<Release>,
    /// Its milestones that were recent on the day the row was read (FR-STRK-07 to FR-STRK-09).
    pub milestones: Vec<Milestone>,
}

/// A release, by its tag, and when it was published.
#[derive(Clone, Debug, PartialEq)]
pub(super) struct Release {
    pub tag: String,
    pub published_at: String,
    pub day: NaiveDate,
}

impl Row {
    /// How the UI is told it,
    ///
    /// ```json
    /// {"name": "Acme/Rocket", "card": "acme/rocket", "owner_avatar_url": …,
    ///  "description": …, "language": "Rust" | null, "stars": …, "forks": …, "pushed_at": …,
    ///  "as_of": "2026-12-09", "commits": 42 | null,
    ///  "release": {"tag": "v1.0.0", "published_at": …} | null,
    ///  "milestone": {"kind": "passed", "figure": "stars", "round": 1000, "day": …} | null}
    /// ```
    ///
    /// with the latest of its recent milestones, as its milestone card celebrates it.
    pub(super) fn value(&self) -> Value {
        json!({
            "name": self.name,
            "card": self.held_as,
            "owner_avatar_url": self.avatar,
            "description": self.description,
            "language": self.language,
            "stars": self.stars,
            "forks": self.forks,
            "pushed_at": self.pushed_at,
            "as_of": self.as_of.to_string(),
            "commits": self.commits,
            "release": self.release.as_ref().map(|release| {
                json!({ "tag": release.tag, "published_at": release.published_at })
            }),
            "milestone": self.milestone().map(|milestone| milestone.value()),
        })
    }

    /// The latest of its recent milestones.
    pub(super) fn milestone(&self) -> Option<Milestone> {
        milestones::latest(self.milestones.clone())
    }

    /// Its latest release, if it is recent on `today`, as milestones are.
    pub(super) fn recent_release(&self, today: NaiveDate) -> Option<&Release> {
        self.release
            .as_ref()
            .filter(|release| milestones::is_recent(release.day, today))
    }

    /// The day of its latest recent release or milestone, if it has one, as the releases and
    /// milestones order sorts it.
    fn recent_day(&self, today: NaiveDate) -> Option<NaiveDate> {
        let release = self.recent_release(today).map(|release| release.day);
        let milestone = self.milestones.iter().map(|milestone| milestone.day).max();
        release.max(milestone)
    }

    /// The latest of its recent milestones that is not an anniversary, which any repository
    /// has once a year: a milestone release, or a round number passed.
    pub(super) fn own_milestone(&self) -> Option<Milestone> {
        let own = self
            .milestones
            .iter()
            .filter(|milestone| !matches!(milestone.kind, Kind::Anniversary { .. }));
        milestones::latest(own.cloned().collect())
    }
}

/// What the shared cache holds of up to [`ROWS`] public repositories, but for those that
/// `hidden` names (FR-EXPL-05), as rows on the day of `now`.
pub(super) async fn read(
    cache: &Cache,
    hidden: &BTreeSet<String>,
    now: DateTimeUtc,
) -> Result<Vec<Row>, DbErr> {
    let held = cache.shared_repositories(ROWS).await?;
    rows(cache, hidden, held, now).await
}

/// The row of the repository `name`, `owner/repo` in any case, on the day of `now`, if the
/// shared cache holds it and `hidden` does not name it: as [`read`] would tell it, whether or
/// not it is among the repositories that [`read`] reads.
pub(super) async fn read_one(
    cache: &Cache,
    hidden: &BTreeSet<String>,
    name: &str,
    now: DateTimeUtc,
) -> Result<Option<Row>, DbErr> {
    let held = cache.shared_repository(name).await?;
    let rows = rows(cache, hidden, held.into_iter().collect(), now).await?;
    Ok(rows.into_iter().next())
}

/// The rows of the repositories `held`, but for those that `hidden` names, from what the
/// shared cache holds under each, read by the names that GitHub gave, as its dashboard reads
/// it, by exact key.
async fn rows(
    cache: &Cache,
    hidden: &BTreeSet<String>,
    held: Vec<SharedRepository>,
    now: DateTimeUtc,
) -> Result<Vec<Row>, DbErr> {
    let held: Vec<(SharedRepository, String)> = held
        .into_iter()
        .filter_map(|repository| {
            let name = text(&repository.cached.data, "full_name")?.to_owned();
            repositories::names(&name)?;
            let shown = !is_hidden(hidden, &name) && !is_hidden(hidden, &repository.held_as);
            shown.then_some((repository, name))
        })
        .collect();
    if held.is_empty() {
        return Ok(Vec::new());
    }
    let paths =
        |path: fn(&str) -> Path| -> Vec<Path> { held.iter().map(|(_, name)| path(name)).collect() };
    let activity = paths(repositories::activity);
    let latest = paths(repositories::latest_release);
    let releases = paths(repositories::releases_path);
    let contributors = paths(|name| repositories::path_under(name, &["contributors"]));
    let (activity, latest, releases, release_counts, contributors, contributor_counts) = tokio::try_join!(
        cache.stored_shared_each(&activity),
        cache.stored_shared_optional_each(&latest),
        cache.stored_shared_list_of_each(
            &releases,
            repositories::RELEASE_PAGE,
            &repositories::RELEASE_FIELDS,
        ),
        cache.stored_shared_count_each(&releases),
        cache.stored_shared_list_of_each(&contributors, repositories::CONTRIBUTORS, &[]),
        cache.stored_shared_count_each(&contributors),
    )?;
    let mut activity = activity.into_iter();
    let mut latest = latest.into_iter();
    let mut releases = releases.into_iter();
    let mut release_counts = release_counts.into_iter();
    let mut contributors = contributors.into_iter();
    let mut contributor_counts = contributor_counts.into_iter();
    let mut rows = Vec::with_capacity(held.len());
    for (repository, name) in held {
        let read = Read {
            activity: activity.next().flatten(),
            latest: latest.next().flatten(),
            releases: releases.next().flatten(),
            release_count: release_counts.next().flatten(),
            contributors: contributors.next().flatten(),
            contributor_count: contributor_counts.next().flatten(),
        };
        rows.push(row(repository, name, read, now));
    }
    Ok(rows)
}

/// Whether `hidden` names the repository `name`, `owner/repo`, or its owner, whatever the
/// case of either.
fn is_hidden(hidden: &BTreeSet<String>, name: &str) -> bool {
    let name = name.to_ascii_lowercase();
    let owner = name
        .split_once('/')
        .map_or(name.as_str(), |(owner, _)| owner);
    hidden.contains(owner) || hidden.contains(&name)
}

/// What the shared cache holds under a repository.
#[derive(Default)]
struct Read {
    activity: Option<Cached<Value>>,
    latest: Option<Cached<Option<Value>>>,
    releases: Option<Cached<List>>,
    release_count: Option<Cached<u64>>,
    contributors: Option<Cached<List>>,
    contributor_count: Option<Cached<u64>>,
}

/// The row of `repository`, named `name` as GitHub spells it, from what is `read` under it,
/// on the day of `now`.
fn row(repository: SharedRepository, name: String, read: Read, now: DateTimeUtc) -> Row {
    let today = now.date_naive();
    let data = &repository.cached.data;
    let figure = |key| data.get(key).and_then(Value::as_u64).unwrap_or(0);
    let flag = |key| data.get(key) == Some(&Value::Bool(true));
    // The releases that the widget lists, numbered as it numbers them (FR-STRK-04), and the
    // round numbers that its contributors passed, kept with their list or their count, as the
    // milestone card reads them.
    let listed = read.releases.as_ref().map_or_else(Vec::new, |list| {
        let count = read.release_count.as_ref().map(|count| count.data);
        repositories::listed_releases(&list.data, count)
    });
    let mut passed = repository.cached.passed.clone();
    if let Some(list) = &read.contributors {
        passed = passed.merged(&list.passed);
    }
    if let Some(count) = &read.contributor_count {
        passed = passed.merged(&count.passed);
    }
    let created = text(data, "created_at");
    let milestones = milestones::of_repository(created, &passed, &listed, today);
    // The release that its stat card shows, or else the latest that the widget lists.
    let release = read
        .latest
        .and_then(|latest| latest.data)
        .and_then(|latest| repositories::release(&latest))
        .or_else(|| listed.into_iter().next())
        .and_then(|release| {
            let tag = text(&release, "tag")?.to_owned();
            let published_at = text(&release, "published_at")?.to_owned();
            let day = DateTime::parse_from_rfc3339(&published_at)
                .ok()?
                .date_naive();
            Some(Release {
                tag,
                published_at,
                day,
            })
        });
    Row {
        avatar: link(data.pointer("/owner/avatar_url"), &["https"]),
        description: text(data, "description").map(str::to_owned),
        language: text(data, "language").map(str::to_owned),
        stars: figure("stargazers_count"),
        forks: figure("forks_count"),
        pushed_at: text(data, "pushed_at").map(str::to_owned),
        as_of: repository.cached.fetched_at.date_naive(),
        archived: flag("archived"),
        fork: flag("fork"),
        commits: read
            .activity
            .as_ref()
            .and_then(|activity| commits(activity, now)),
        release,
        milestones,
        name,
        held_as: repository.held_as,
    }
}

/// The commits of the 4 weeks to the week of `now`, of the `activity` that the cache holds,
/// if it was read in them: what it held before tells nothing of them.
fn commits(activity: &Cached<Value>, now: DateTimeUtc) -> Option<u64> {
    let since = repositories::week_of(now) - TimeDelta::weeks(WEEKS - 1);
    if activity.fetched_at < since {
        return None;
    }
    let weeks = repositories::activity_weeks(&activity.data)?;
    Some(
        weeks
            .iter()
            .filter(|week| week.start >= since)
            .map(|week| week.commits)
            .sum(),
    )
}

/// The orders that Explore lists repositories in (FR-EXPL-01).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(super) enum Sort {
    /// Those with commits in the last 4 weeks, the most first.
    #[default]
    Commits,
    /// Those with a release or a milestone in the last 30 days, the latest first.
    Releases,
    /// All, the most stars first.
    Stars,
}

impl Sort {
    const ALL: [Sort; 3] = [Sort::Commits, Sort::Releases, Sort::Stars];

    /// Its name in the URL's query and in what the UI is told.
    pub(super) fn name(self) -> &'static str {
        match self {
            Sort::Commits => "commits",
            Sort::Releases => "releases",
            Sort::Stars => "stars",
        }
    }

    /// Whether it lists `row` on `today`.
    fn lists(self, row: &Row, today: NaiveDate) -> bool {
        match self {
            Sort::Commits => row.commits.is_some_and(|commits| commits > 0),
            Sort::Releases => row.recent_day(today).is_some(),
            Sort::Stars => true,
        }
    }
}

/// What a page of Explore asks for, in its URL's query, as an organization's repositories
/// keep theirs (FR-NAV-07): `sort`, `language` and `page`, from 1. Values that it cannot show
/// are ignored.
#[derive(Clone, Debug, Default, PartialEq)]
pub(super) struct View {
    pub sort: Sort,
    pub language: Option<String>,
    pub page: usize,
}

impl View {
    pub(super) fn read(query: Option<&str>) -> View {
        let mut view = View {
            page: 1,
            ..View::default()
        };
        for (key, value) in url::form_urlencoded::parse(query.unwrap_or_default().as_bytes()) {
            match key.as_ref() {
                "sort" => {
                    let sort = Sort::ALL.into_iter().find(|sort| sort.name() == value);
                    view.sort = sort.unwrap_or_default();
                }
                "language" if !value.trim().is_empty() => {
                    view.language = Some(value.trim().to_owned());
                }
                "page" => view.page = value.parse().ok().filter(|page| *page >= 1).unwrap_or(1),
                _ => {}
            }
        }
        view
    }
}

/// The page of `rows` that `view` asks for, on `today`,
///
/// ```json
/// {"sort": "commits", "language": "Rust" | null, "page": 1, "pages": 3, "total": 42,
///  "languages": [{"name": "Rust", "count": 12}, …], "repositories": [{…}, …]}
/// ```
///
/// with the languages of the repositories in its order, the most first, and its language as
/// they spell it, or `null` if none of them is in it. A page past the last lists none.
pub(super) fn page(rows: &[Row], view: &View, today: NaiveDate) -> Value {
    let listed: Vec<&Row> = rows
        .iter()
        .filter(|row| view.sort.lists(row, today))
        .collect();
    let mut counts: BTreeMap<&str, usize> = BTreeMap::new();
    for language in listed.iter().filter_map(|row| row.language.as_deref()) {
        *counts.entry(language).or_default() += 1;
    }
    let language = view.language.as_deref().and_then(|asked| {
        counts
            .keys()
            .find(|language| language.eq_ignore_ascii_case(asked))
            .copied()
    });
    let mut languages: Vec<(&str, usize)> = counts.into_iter().collect();
    languages.sort_by_key(|(name, count)| (Reverse(*count), name.to_ascii_lowercase()));
    let mut shown: Vec<&Row> = listed
        .into_iter()
        .filter(|row| language.is_none() || row.language.as_deref() == language)
        .collect();
    let name = |row: &Row| row.name.to_ascii_lowercase();
    match view.sort {
        Sort::Commits => {
            shown.sort_by_key(|row| (Reverse(row.commits), Reverse(row.stars), name(row)))
        }
        Sort::Releases => {
            shown.sort_by_key(|row| {
                (
                    Reverse(row.recent_day(today)),
                    Reverse(row.stars),
                    name(row),
                )
            });
        }
        Sort::Stars => shown.sort_by_key(|row| (Reverse(row.stars), name(row))),
    }
    let total = shown.len();
    let repositories: Vec<Value> = shown
        .into_iter()
        .skip(view.page.saturating_sub(1).saturating_mul(PAGE))
        .take(PAGE)
        .map(Row::value)
        .collect();
    let languages: Vec<Value> = languages
        .into_iter()
        .map(|(name, count)| json!({ "name": name, "count": count }))
        .collect();
    json!({
        "sort": view.sort.name(),
        "language": language,
        "page": view.page,
        "pages": total.div_ceil(PAGE),
        "total": total,
        "languages": languages,
        "repositories": repositories,
    })
}

/// A row of the repository `name`, with nothing told of it but its name, as tests build
/// rows from.
#[cfg(test)]
pub(super) fn sample(name: &str) -> Row {
    Row {
        name: name.to_owned(),
        held_as: name.to_owned(),
        avatar: None,
        description: None,
        language: None,
        stars: 0,
        forks: 0,
        pushed_at: None,
        as_of: NaiveDate::from_ymd_opt(2026, 10, 20).unwrap(),
        archived: false,
        fork: false,
        commits: None,
        release: None,
        milestones: Vec::new(),
    }
}

#[cfg(test)]
mod tests {
    use crate::milestones::{Figure, Passed};

    use super::*;

    /// A Tuesday, 20 October 2026, at noon UTC: its week began on Sunday the 18th.
    fn now() -> DateTimeUtc {
        "2026-10-20T12:00:00Z".parse().unwrap()
    }

    fn day(text: &str) -> NaiveDate {
        text.parse().unwrap()
    }

    /// Commit activity of a commit a day, for the weeks starting on each of `sundays`.
    fn activity(sundays: &[&str], fetched_at: &str) -> Cached<Value> {
        let weeks: Vec<Value> = sundays
            .iter()
            .map(|sunday| {
                let start = day(sunday).and_time(Default::default()).and_utc();
                json!({ "week": start.timestamp(), "total": 7, "days": [1, 1, 1, 1, 1, 1, 1] })
            })
            .collect();
        Cached {
            data: Value::Array(weeks),
            fetched_at: fetched_at.parse().unwrap(),
            stale: None,
            passed: Passed::default(),
        }
    }

    #[test]
    fn commits_count_the_4_weeks_to_this_one() {
        let weeks = [
            "2026-09-13",
            "2026-09-20",
            "2026-09-27",
            "2026-10-04",
            "2026-10-11",
            "2026-10-18",
        ];
        // From Sunday 27 September, the week of 3 weeks before this one, on.
        assert_eq!(
            commits(&activity(&weeks, "2026-10-20T09:00:00Z"), now()),
            Some(28)
        );
        // What was read in them counts what it held, though it is not all of them.
        assert_eq!(
            commits(&activity(&weeks[..4], "2026-10-05T09:00:00Z"), now()),
            Some(14)
        );
        // What was read before them tells nothing of them.
        assert_eq!(
            commits(&activity(&weeks[..2], "2026-09-26T23:59:59Z"), now()),
            None
        );
        // An empty repository has none.
        assert_eq!(
            commits(&activity(&[], "2026-10-20T09:00:00Z"), now()),
            Some(0)
        );
    }

    #[test]
    fn hidden_names_owners_and_repositories_whatever_their_case() {
        let hidden = BTreeSet::from(["someone".to_owned(), "acme/tools".to_owned()]);
        assert!(is_hidden(&hidden, "SomeOne/anything"));
        assert!(is_hidden(&hidden, "Acme/Tools"));
        assert!(!is_hidden(&hidden, "acme/rocket"));
        assert!(!is_hidden(&hidden, "someone-else/tools"));
    }

    #[test]
    fn views_ignore_what_they_cannot_show() {
        assert_eq!(
            View::read(None),
            View {
                sort: Sort::Commits,
                language: None,
                page: 1
            }
        );
        assert_eq!(
            View::read(Some("sort=stars&language=C%2B%2B&page=3")),
            View {
                sort: Sort::Stars,
                language: Some("C++".to_owned()),
                page: 3
            }
        );
        assert_eq!(
            View::read(Some("sort=trending&language=+&page=0&page=x&q=1")),
            View {
                sort: Sort::Commits,
                language: None,
                page: 1
            }
        );
    }

    /// Rows of every kind that the orders tell apart.
    fn rows() -> Vec<Row> {
        let release = |tag: &str, published: &str| Release {
            tag: tag.to_owned(),
            published_at: format!("{published}T10:00:00Z"),
            day: day(published),
        };
        vec![
            Row {
                language: Some("Rust".to_owned()),
                stars: 10,
                commits: Some(5),
                ..sample("acme/busy")
            },
            Row {
                language: Some("Go".to_owned()),
                stars: 500,
                commits: Some(50),
                release: Some(release("v1.0.0", "2026-10-01")),
                ..sample("acme/busier")
            },
            Row {
                language: Some("rust".to_owned()),
                stars: 1_000,
                commits: Some(0),
                release: Some(release("v0.1.0", "2026-08-01")),
                ..sample("Acme/Quiet")
            },
            Row {
                language: Some("Rust".to_owned()),
                stars: 10,
                milestones: vec![Milestone {
                    kind: Kind::Passed {
                        figure: Figure::Stars,
                        round: 10,
                    },
                    day: day("2026-10-15"),
                }],
                ..sample("acme/new")
            },
            Row {
                stars: 10,
                commits: Some(5),
                ..sample("acme/also-busy")
            },
        ]
    }

    fn names(listed: &Value) -> Vec<&str> {
        listed["repositories"]
            .as_array()
            .unwrap()
            .iter()
            .map(|row| row["name"].as_str().unwrap())
            .collect()
    }

    fn view(query: &str) -> View {
        View::read(Some(query))
    }

    #[test]
    fn commits_list_those_with_commits_the_most_first() {
        let listed = page(&rows(), &view(""), day("2026-10-20"));
        assert_eq!(
            names(&listed),
            ["acme/busier", "acme/also-busy", "acme/busy"]
        );
        assert_eq!(listed["sort"], "commits");
        assert_eq!(listed["total"], 3);
        assert_eq!(listed["pages"], 1);
        assert_eq!(
            listed["languages"],
            json!([{"name": "Go", "count": 1}, {"name": "Rust", "count": 1}])
        );
    }

    #[test]
    fn releases_list_recent_releases_and_milestones_the_latest_first() {
        let listed = page(&rows(), &view("sort=releases"), day("2026-10-20"));
        assert_eq!(names(&listed), ["acme/new", "acme/busier"]);
        // A release more than 30 days old is no longer recent.
        let listed = page(&rows(), &view("sort=releases"), day("2026-11-01"));
        assert_eq!(names(&listed), ["acme/new"]);
    }

    #[test]
    fn stars_list_all_the_most_first_then_by_name() {
        let listed = page(&rows(), &view("sort=stars"), day("2026-10-20"));
        assert_eq!(
            names(&listed),
            [
                "Acme/Quiet",
                "acme/busier",
                "acme/also-busy",
                "acme/busy",
                "acme/new"
            ]
        );
        assert_eq!(
            listed["languages"],
            json!([
                {"name": "Rust", "count": 2},
                {"name": "Go", "count": 1},
                {"name": "rust", "count": 1},
            ])
        );
    }

    #[test]
    fn a_language_is_matched_whatever_its_case() {
        let listed = page(
            &rows(),
            &view("sort=stars&language=RUST"),
            day("2026-10-20"),
        );
        assert_eq!(listed["language"], "Rust");
        assert_eq!(names(&listed), ["acme/busy", "acme/new"]);
        // One that none of those listed is in is let be.
        let listed = page(
            &rows(),
            &view("language=Go&sort=releases"),
            day("2026-11-01"),
        );
        assert_eq!(listed["language"], Value::Null);
        assert_eq!(names(&listed), ["acme/new"]);
    }

    #[test]
    fn pages_hold_20() {
        let rows: Vec<Row> = (0..45)
            .map(|n| Row {
                stars: 100 - n,
                ..sample(&format!("acme/r{n}"))
            })
            .collect();
        let first = page(&rows, &view("sort=stars"), day("2026-10-20"));
        assert_eq!(first["repositories"].as_array().unwrap().len(), 20);
        assert_eq!(first["repositories"][0]["name"], "acme/r0");
        assert_eq!(first["pages"], 3);
        assert_eq!(first["total"], 45);
        let last = page(&rows, &view("sort=stars&page=3"), day("2026-10-20"));
        assert_eq!(
            names(&last),
            ["acme/r40", "acme/r41", "acme/r42", "acme/r43", "acme/r44"]
        );
        let past = page(&rows, &view("sort=stars&page=4"), day("2026-10-20"));
        assert_eq!(names(&past), Vec::<&str>::new());
        assert_eq!(past["page"], 4);
    }

    #[test]
    fn rows_tell_the_ui_their_latest_milestone() {
        let row = Row {
            held_as: "acme/new".to_owned(),
            name: "Acme/New".to_owned(),
            avatar: Some("https://avatars.example/acme".to_owned()),
            commits: Some(3),
            release: Some(Release {
                tag: "v1.0.0".to_owned(),
                published_at: "2026-10-01T10:00:00Z".to_owned(),
                day: day("2026-10-01"),
            }),
            milestones: vec![
                Milestone {
                    kind: Kind::Anniversary { years: 2 },
                    day: day("2026-10-02"),
                },
                Milestone {
                    kind: Kind::Release {
                        number: 10,
                        tag: "v1.0.0".to_owned(),
                    },
                    day: day("2026-10-01"),
                },
            ],
            ..sample("acme/new")
        };
        assert_eq!(
            row.value(),
            json!({
                "name": "Acme/New",
                "card": "acme/new",
                "owner_avatar_url": "https://avatars.example/acme",
                "description": null,
                "language": null,
                "stars": 0,
                "forks": 0,
                "pushed_at": null,
                "as_of": "2026-10-20",
                "commits": 3,
                "release": {"tag": "v1.0.0", "published_at": "2026-10-01T10:00:00Z"},
                "milestone": {"kind": "anniversary", "years": 2, "day": "2026-10-02"},
            })
        );
        assert_eq!(
            row.own_milestone().map(|milestone| milestone.value()),
            Some(json!({"kind": "release", "number": 10, "tag": "v1.0.0", "day": "2026-10-01"}))
        );
    }
}
