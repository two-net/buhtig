//! The card of a dashboard's Highlights (FR-SHARE-16), at `/-/card/{owner}/{repo}/pulse` or
//! `/-/card/orgs/{org}/insights`, the path of their tab under `/-/card`: a year in review that
//! people can post without cropping a screenshot, and the image of their tab's link preview
//! (FR-NAV-06). It is 1200 by 630 pixels, or 1080 by 1920 with `?layout=portrait`, for stories
//! on social apps, in any theme or colors, as an SVG or a PNG, still and with all its figures.
//!
//! It shows what the tab shows, as the very functions that tell the tab its figures tell
//! them, so that the two never disagree: of a repository, its commits and how many weeks had
//! any, its busiest week and day of the week, its longest streak, its releases, and its peak
//! hour, which the punch card counts over all its history, in each committer's local time, as
//! the card says; of an organization, the commits of the repositories compared, their busiest
//! week, those with the most commits and those whose commits grew the most, and how many
//! repositories were created. It names no account: an image that travels on its own describes
//! the project, not people, so it leaves out the top committers (FR-HIGH-03).
//!
//! Highlights read statistics that GitHub is asked for only once their tab is opened
//! (FR-HIGH-08), so their card shows only what the shared cache holds while it is fresh, as a
//! link preview does, and serving it never asks GitHub, whatever `sharing.embeds` says. It
//! exists only while someone has opened the Highlights lately, and is 404 otherwise, when the
//! tab's link preview shows its dashboard's card instead ([`crate::preview`]).

use std::sync::Arc;

use sea_orm::entity::prelude::DateTimeUtc;
use sea_orm::sea_query::prelude::chrono::{Days, NaiveDate};
use serde_json::Value;
use tokio::sync::Semaphore;
use tokio::task::JoinSet;
use tracing::error;

use super::{Age, DAY, Subject, counted, described, drawable, grouped, listed};
use crate::cache::{self, Cache, Cached};
use crate::github::{self, List};
use crate::navigation::Dashboard;
use crate::{organizations, repositories};

// What the card says, kept apart from how it is drawn so that it can be translated
// (NFR-UX-07), in the words of the tab (`src/app/highlights/messages.ts`).

/// What the card is of, as its top right says.
pub(super) const HIGHLIGHTS: &str = "Highlights";
pub(super) const COMMITS: &str = "Commits";
pub(super) const BUSIEST_WEEK: &str = "Busiest week";
pub(super) const BUSIEST_DAY: &str = "Busiest day";
/// Whose days the busiest day is of (FR-HIGH-02).
pub(super) const AS_GITHUB_COUNTS_DAYS: &str = "As GitHub counts days";
pub(super) const LONGEST_RUN: &str = "Longest streak";
pub(super) const RELEASES: &str = "Releases";
pub(super) const PEAK_HOUR: &str = "Peak hour";
/// What the peak hour is of, unlike the rest: the punch card counts all of a repository's
/// history, in each committer's local time (FR-HIGH-05).
pub(super) const ALL_TIME: &str = "All time, in committers' local time";
pub(super) const NEW_REPOSITORIES: &str = "New repositories";
pub(super) const IN_52_WEEKS: &str = "In the last 52 weeks";
pub(super) const MOST_ACTIVE: &str = "Most active";
pub(super) const FASTEST_GROWING: &str = "Fastest-growing";
pub(super) const COMMITS_PER_WEEK: &str = "Commits per week";
/// A figure that there is none of, as of a busiest week when no week had commits.
pub(super) const NONE: &str = "None";
pub(super) const NO_COMMITS: &str = "No commits";
pub(super) const NO_RELEASES: &str = "None published";
/// The most active repositories, when none of those compared had commits.
pub(super) const NO_ACTIVE: &str = "No commits to the repositories compared";
/// The fastest-growing repositories, when none had more commits than before.
pub(super) const NO_GROWTH: &str = "None had more commits than before";

/// How many weeks of the 52 had commits, such as "In 48 of the last 52 weeks".
pub(super) fn in_weeks(weeks: u64) -> String {
    format!("In {} of the last 52 weeks", grouped(weeks))
}

/// The week that starts on `day`, such as "Week of 3 Mar 2026".
pub(super) fn week_of(day: &str) -> String {
    format!("Week of {day}")
}

/// The weeks of a streak, by the days that its first and last start on.
pub(super) fn run_of(from: &str, to: &str) -> String {
    match from == to {
        true => week_of(from),
        false => format!("Weeks of {from} to {to}"),
    }
}

/// "week" or "weeks", after a count of them.
pub(super) fn weeks_label(count: u64) -> &'static str {
    match count {
        1 => "week",
        _ => "weeks",
    }
}

/// "commit" or "commits", after a count of them.
pub(super) fn commits_label(count: u64) -> &'static str {
    match count {
        1 => "commit",
        _ => "commits",
    }
}

/// The releases that may be more than those counted, such as "100+".
pub(super) fn at_least(count: u64) -> String {
    format!("{}+", grouped(count))
}

/// How many of the releases were prereleases, such as "Including 2 pre-releases".
pub(super) fn prereleases(count: u64) -> String {
    format!(
        "Including {}",
        counted(count, "pre-release", "pre-releases")
    )
}

/// The newest release of the period that is not a prerelease, such as "Latest: v2.1.0".
pub(super) fn latest(tag: &str) -> String {
    format!("Latest: {tag}")
}

/// Which repositories' commits were compared, in the words that fit the most room first:
/// all of those pushed to in the period, or the most starred of them (FR-HIGH-06).
pub(super) fn compared(compared: u64, of: u64) -> [String; 2] {
    match compared == of {
        true => [
            format!(
                "In the {} pushed to",
                counted(compared, "repository", "repositories")
            ),
            format!("In {}", counted(compared, "repository", "repositories")),
        ],
        false => [
            format!(
                "In the {} most-starred of {} pushed to",
                grouped(compared),
                grouped(of)
            ),
            format!("In {} of {} repositories", grouped(compared), grouped(of)),
        ],
    }
}

/// How a repository's commits grew, such as "+240 (100 to 340)": the tab has an arrow,
/// which the card's fonts cannot draw.
pub(super) fn growth(before: u64, after: u64) -> String {
    format!(
        "+{} ({} to {})",
        grouped(after.saturating_sub(before)),
        grouped(before),
        grouped(after)
    )
}

/// The day of the week `day`, Sunday `0`, in full or short.
pub(crate) fn weekday(day: u8, short: bool) -> &'static str {
    const DAYS: [[&str; 2]; 7] = [
        ["Sunday", "Sun"],
        ["Monday", "Mon"],
        ["Tuesday", "Tue"],
        ["Wednesday", "Wed"],
        ["Thursday", "Thu"],
        ["Friday", "Fri"],
        ["Saturday", "Sat"],
    ];
    DAYS[usize::from(day) % 7][usize::from(short)]
}

/// The hour of the day that starts at `hour`, as the punch card writes it, such as
/// "14:00–15:00".
pub(super) fn hour_range(hour: u8) -> String {
    format!("{hour:02}:00–{:02}:00", (hour + 1) % 24)
}

/// What a link preview's image shows of the Highlights of the repository `name` (FR-NAV-06,
/// FR-SHARE-05), before BuhTig reads what their card shows. The Share dialog says the same
/// of the card (`src/app/dashboard/messages.ts`).
pub(crate) fn repository_preview_alt(name: &str) -> String {
    format!(
        "Summary card of the Highlights of the GitHub repository {name}, over the last 52 \
         weeks: its commits, busiest week and day, longest streak, releases, and peak hour."
    )
}

/// What a link preview's image shows of the Highlights of the organization `name`, as
/// [`repository_preview_alt`] says it.
pub(crate) fn organization_preview_alt(name: &str) -> String {
    format!(
        "Summary card of the Highlights of the GitHub organization {name}, over the last 52 \
         weeks: the commits of its repositories, its busiest week, its most active and \
         fastest-growing repositories, and how many it created."
    )
}

/// The period that Highlights cover: the day that its first week starts on, and the last day
/// of its last week, or the day the card was read on while that week goes on, as the tab has
/// them (`src/app/highlights/frame.ts`), each as a card writes a day.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub(super) struct Period {
    pub(super) from: String,
    pub(super) to: String,
}

impl Period {
    /// The period of the weeks from the one starting on `from` to the one starting on `to`,
    /// both as the tab is told them, such as `2026-10-18`, read on `today`.
    fn of(from: &Value, to: &Value, today: NaiveDate) -> Option<Period> {
        let day = |value: &Value| value.as_str()?.parse::<NaiveDate>().ok();
        let (from, last) = (day(from)?, day(to)?);
        let end = (last + Days::new(6)).min(today).max(last);
        Some(Period {
            from: from.format(DAY).to_string(),
            to: end.format(DAY).to_string(),
        })
    }

    /// The period in words, such as "8 Dec 2025 – 5 Dec 2026".
    pub(super) fn text(&self) -> String {
        format!("{} – {}", self.from, self.to)
    }
}

/// A week, by the day it starts on, as a card writes it, and its commits.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub(super) struct Busiest {
    pub(super) day: String,
    pub(super) commits: u64,
}

impl Busiest {
    /// The busiest week, as the tab is told it.
    fn of(week: &Value) -> Option<Busiest> {
        Some(Busiest {
            day: card_day(week.get("week")?)?,
            commits: week.get("commits")?.as_u64()?,
        })
    }
}

/// The longest run of weeks in a row with commits, by the days its first and last weeks
/// start on.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub(super) struct Streak {
    pub(super) weeks: u64,
    pub(super) from: String,
    pub(super) to: String,
}

/// The releases published in the period (FR-HIGH-04).
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub(super) struct Releases {
    pub(super) count: u64,
    pub(super) prereleases: u64,
    /// Whether there may be more than `count`.
    pub(super) more: bool,
    /// The tag of the newest that is not a prerelease, if the fonts can draw it.
    pub(super) latest: Option<String>,
}

/// The hour of the week with the most commits, of all the repository's history, in each
/// committer's local time (FR-HIGH-05): the day, Sunday `0`, and the hour that it starts at.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub(super) struct Peak {
    pub(super) day: u8,
    pub(super) hour: u8,
}

/// What the card of a repository's Highlights shows, with its names as GitHub spells them. A
/// figure that the shared cache does not hold fresh is `None`, and left out.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub(super) struct RepositoryHighlights {
    pub(super) owner: String,
    pub(super) repo: String,
    pub(super) period: Period,
    pub(super) commits: u64,
    /// How many of the weeks had commits.
    pub(super) active_weeks: u64,
    /// Commits in each week, oldest first.
    pub(super) weeks: Vec<u64>,
    pub(super) busiest_week: Option<Busiest>,
    /// The day of the week with the most commits, Sunday `0`, and those commits, as GitHub
    /// counts days, unless GitHub did not count some week's by day, or none had commits.
    pub(super) busiest_day: Option<(u8, u64)>,
    pub(super) streak: Option<Streak>,
    pub(super) releases: Option<Releases>,
    pub(super) peak: Option<Peak>,
}

/// A repository of an organization by its name alone, and its commits in the period.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub(super) struct Active {
    pub(super) name: String,
    pub(super) commits: u64,
}

/// A repository whose commits grew from the period's first 26 weeks to its last 26, with
/// both counts.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub(super) struct Grown {
    pub(super) name: String,
    pub(super) before: u64,
    pub(super) after: u64,
}

/// What the card of an organization's Highlights shows.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub(super) struct OrganizationHighlights {
    pub(super) login: String,
    /// Its display name, if it has one.
    pub(super) name: Option<String>,
    pub(super) period: Period,
    /// The commits of the repositories compared.
    pub(super) commits: u64,
    /// How many repositories were compared, of how many pushed to in the period that are
    /// neither archived nor forks (FR-HIGH-06).
    pub(super) compared: u64,
    pub(super) of: u64,
    /// Their commits in each week, oldest first.
    pub(super) weeks: Vec<u64>,
    pub(super) busiest_week: Option<Busiest>,
    /// Those with the most commits, the most first.
    pub(super) most_active: Vec<Active>,
    /// Those whose commits grew the most, the most first.
    pub(super) fastest_growing: Vec<Grown>,
    /// How many of its repositories were created in the period.
    pub(super) created: u64,
}

/// What the card of the Highlights of `dashboard` shows, as of `now`, and how old the oldest
/// of it is, if the shared cache holds all that it needs, fresh: of a repository, the
/// repository and its commit activity, and its releases and punch card if it holds them; of
/// an organization, the organization, its repositories, and the commit activity of each that
/// Highlights compare, all of them, as the tab waits for all (FR-HIGH-08). It never asks
/// GitHub, and names are checked.
///
/// The names in `dashboard` are those it was asked for, as the cache holds the resource under
/// them, and what is under the resource is read by the names that GitHub gave, as the
/// dashboard reads it.
pub(super) async fn read(
    cache: &Arc<Cache>,
    dashboard: &Dashboard<'_>,
    now: DateTimeUtc,
) -> Option<(Subject, Age)> {
    match *dashboard {
        Dashboard::Repository { owner, repo } => {
            let (highlights, age) = repository(cache, owner, repo, now).await?;
            Some((Subject::RepositoryHighlights(Box::new(highlights)), age))
        }
        Dashboard::Organization { org } => {
            let (highlights, age) = organization(cache, org, now).await?;
            Some((Subject::OrganizationHighlights(Box::new(highlights)), age))
        }
    }
}

async fn repository(
    cache: &Cache,
    owner: &str,
    repo: &str,
    now: DateTimeUtc,
) -> Option<(RepositoryHighlights, Age)> {
    let dashboard = format!("/{owner}/{repo}");
    let path = github::Path::new(["repos", owner, repo]).ok()?;
    let read = fresh(cache.fresh_shared(&dashboard, &path).await)?;
    let name = read
        .data
        .get("full_name")
        .and_then(Value::as_str)
        .filter(|name| repositories::names(name).is_some())?;
    let (activity, releases, punch_card) = (
        repositories::activity(name),
        repositories::releases_path(name),
        repositories::punch_card_path(name),
    );
    let (activity, releases, punch_card) = tokio::join!(
        cache.fresh_shared(&dashboard, &activity),
        cache.fresh_shared_list_of(
            &dashboard,
            &releases,
            repositories::RELEASE_PAGE,
            &repositories::RELEASE_FIELDS,
        ),
        cache.fresh_shared(&dashboard, &punch_card),
    );
    let activity = fresh(activity)?;
    let (releases, punch_card) = (fresh(releases), fresh(punch_card));
    let mut age = Age {
        fresh: true,
        oldest: read.fetched_at.min(activity.fetched_at),
    };
    let oldest = [
        releases.as_ref().map(|read| read.fetched_at),
        punch_card.as_ref().map(|read| read.fetched_at),
    ];
    for fetched_at in oldest.into_iter().flatten() {
        age.oldest = age.oldest.min(fetched_at);
    }
    let weeks = repositories::activity_weeks(&activity.data)?;
    // Without releases, the year counts none, which the card then leaves out.
    let none = List {
        items: Vec::new(),
        truncated: false,
    };
    let listed = releases.as_ref().map_or(&none, |read| &read.data);
    let year = repositories::year(&weeks, listed, now);
    let (owner, repo) = repositories::names(name)?;
    let highlights = RepositoryHighlights {
        owner: owner.to_owned(),
        repo: repo.to_owned(),
        period: Period::of(&year["from"], &year["to"], now.date_naive())?,
        commits: year["commits"].as_u64()?,
        active_weeks: year["active_weeks"].as_u64()?,
        weeks: weeks.iter().map(|week| week.commits).collect(),
        busiest_week: Busiest::of(&year["busiest_week"]),
        busiest_day: busiest_day(&year["busiest_weekday"]),
        streak: streak(&year["longest_run"]),
        releases: releases.map(|_| self::releases(&year["releases"])),
        peak: punch_card
            .and_then(|read| repositories::punch_card(&read.data))
            .and_then(|hours| peak(&hours["peak"])),
    };
    Some((highlights, age))
}

async fn organization(
    cache: &Arc<Cache>,
    org: &str,
    now: DateTimeUtc,
) -> Option<(OrganizationHighlights, Age)> {
    let dashboard = format!("/{org}");
    let path = github::Path::new(["orgs", org]).ok()?;
    let read = fresh(cache.fresh_shared(&dashboard, &path).await)?;
    let login = organizations::login(&read.data)?;
    let list = cache
        .fresh_shared_list_of(
            &dashboard,
            &organizations::repositories_path(login),
            cache.org_repositories(),
            &organizations::REPOSITORY_FIELDS,
        )
        .await;
    let list = fresh(list)?;
    let mut age = Age {
        fresh: true,
        oldest: read.fetched_at.min(list.fetched_at),
    };
    let (candidates, of) = organizations::compared(&list.data, now);
    let names = candidates
        .iter()
        .map(|candidate| candidate.full_name.to_owned())
        .collect();
    let read_activities = activities(cache, &dashboard, names).await;
    let mut compared = Vec::with_capacity(read_activities.len());
    for (candidate, activity) in candidates.into_iter().zip(read_activities) {
        // Each of them, as the tab waits for all.
        let activity = activity?;
        age.oldest = age.oldest.min(activity.fetched_at);
        compared.push((candidate, repositories::activity_weeks(&activity.data)?));
    }
    let year = organizations::organization_year(&compared, &list.data, now);
    let weeks = year["weeks"]
        .as_array()?
        .iter()
        .map(|week| week.get("commits")?.as_u64())
        .collect::<Option<Vec<_>>>()?;
    let named = |repository: &Value| Some(repository.get("name")?.as_str()?.to_owned());
    let most_active = year["most_active"]
        .as_array()?
        .iter()
        .filter_map(|repository| {
            Some(Active {
                name: named(repository)?,
                commits: repository.get("commits")?.as_u64()?,
            })
        })
        .collect();
    let fastest_growing = year["fastest_growing"]
        .as_array()?
        .iter()
        .filter_map(|repository| {
            Some(Grown {
                name: named(repository)?,
                before: repository.get("before")?.as_u64()?,
                after: repository.get("after")?.as_u64()?,
            })
        })
        .collect();
    let highlights = OrganizationHighlights {
        login: login.to_owned(),
        name: described(&read.data, "name"),
        period: Period::of(&year["from"], &year["to"], now.date_naive())?,
        commits: year["commits"].as_u64()?,
        compared: year["compared"].as_u64()?,
        of: u64::try_from(of).ok()?,
        weeks,
        busiest_week: Busiest::of(&year["busiest_week"]),
        most_active,
        fastest_growing,
        created: year["new_repositories"]["count"].as_u64()?,
    };
    Some((highlights, age))
}

/// The commit activity of each of the repositories `names`, as `owner/repo`, in their
/// order, as the shared cache holds it fresh for the dashboard `dashboard`: a few at a time,
/// as the tab reads them.
async fn activities(
    cache: &Arc<Cache>,
    dashboard: &str,
    names: Vec<String>,
) -> Vec<Option<Cached<Value>>> {
    let reads = Arc::new(Semaphore::new(organizations::READS_AT_ONCE));
    let mut tasks = JoinSet::new();
    let count = names.len();
    for (index, name) in names.into_iter().enumerate() {
        let (cache, reads) = (cache.clone(), reads.clone());
        let dashboard = dashboard.to_owned();
        tasks.spawn(async move {
            let _read = reads.acquire_owned().await;
            let path = repositories::activity(&name);
            (index, fresh(cache.fresh_shared(&dashboard, &path).await))
        });
    }
    let mut read: Vec<Option<Cached<Value>>> = (0..count).map(|_| None).collect();
    while let Some(done) = tasks.join_next().await {
        match done {
            Ok((index, activity)) => read[index] = activity,
            // Only if a read panicked, which its request then does too.
            Err(error) => std::panic::resume_unwind(error.into_panic()),
        }
    }
    read
}

/// What the shared cache holds fresh, if it could be read.
fn fresh<T>(read: Result<Option<Cached<T>>, cache::Error>) -> Option<Cached<T>> {
    read.unwrap_or_else(|error| {
        error!("cannot read what the card of Highlights shows: {error}");
        None
    })
}

/// A day as the tab is told it, such as `2026-10-18`, as a card writes it.
pub(super) fn card_day(day: &Value) -> Option<String> {
    let day: NaiveDate = day.as_str()?.parse().ok()?;
    Some(day.format(DAY).to_string())
}

fn busiest_day(weekday: &Value) -> Option<(u8, u64)> {
    let day = u8::try_from(weekday.get("day")?.as_u64()?).ok()?;
    Some((day, weekday.get("commits")?.as_u64()?))
}

fn streak(run: &Value) -> Option<Streak> {
    Some(Streak {
        weeks: run.get("weeks")?.as_u64()?,
        from: card_day(run.get("from")?)?,
        to: card_day(run.get("to")?)?,
    })
}

fn releases(releases: &Value) -> Releases {
    Releases {
        count: releases["count"].as_u64().unwrap_or(0),
        prereleases: releases["prereleases"].as_u64().unwrap_or(0),
        more: releases["more"].as_bool().unwrap_or(false),
        latest: releases["latest"]["tag"].as_str().and_then(drawable),
    }
}

fn peak(peak: &Value) -> Option<Peak> {
    Some(Peak {
        day: u8::try_from(peak.get("day")?.as_u64()?).ok()?,
        hour: u8::try_from(peak.get("hour")?.as_u64()?).ok()?,
    })
}

/// What the card of a repository's Highlights shows, in words (FR-SHARE-05), which names no
/// account, as the card does.
pub(super) fn repository_alt(highlights: &RepositoryHighlights) -> String {
    let RepositoryHighlights {
        owner,
        repo,
        period,
        commits,
        active_weeks,
        ..
    } = highlights;
    let mut parts = vec![format!(
        "{}, in {} of 52 weeks",
        counted(*commits, "commit", "commits"),
        grouped(*active_weeks),
    )];
    if let Some(week) = &highlights.busiest_week {
        parts.push(format!(
            "the busiest week that of {}, with {}",
            week.day,
            counted(week.commits, "commit", "commits"),
        ));
    }
    if let Some((day, commits)) = highlights.busiest_day {
        parts.push(format!(
            "the busiest day of the week {}, with {}, as GitHub counts days",
            weekday(day, false),
            counted(commits, "commit", "commits"),
        ));
    }
    if let Some(streak) = &highlights.streak {
        let weeks = format!("{} {}", grouped(streak.weeks), weeks_label(streak.weeks));
        parts.push(match streak.from == streak.to {
            true => format!("the longest streak {weeks}, that of {}", streak.from),
            false => format!(
                "the longest streak {weeks}, from the week of {} to that of {}",
                streak.from, streak.to
            ),
        });
    }
    if let Some(releases) = &highlights.releases {
        let mut said = match releases.more {
            true => format!(
                "at least {}",
                counted(releases.count, "release", "releases")
            ),
            false => counted(releases.count, "release", "releases"),
        };
        if releases.prereleases > 0 {
            said.push_str(&format!(
                ", including {}",
                counted(releases.prereleases, "pre-release", "pre-releases")
            ));
        }
        if let Some(tag) = &releases.latest {
            said.push_str(&format!(", the latest {tag}"));
        }
        parts.push(said);
    }
    if let Some(Peak { day, hour }) = highlights.peak {
        parts.push(format!(
            "the peak hour {}, {}, over all its history, in each committer's local time",
            weekday(day, false),
            hour_range(hour),
        ));
    }
    alt(
        &format!("the GitHub repository {owner}/{repo}"),
        period,
        &parts,
    )
}

/// What the card of an organization's Highlights shows, in words (FR-SHARE-05).
pub(super) fn organization_alt(highlights: &OrganizationHighlights) -> String {
    let OrganizationHighlights {
        login,
        period,
        commits,
        compared,
        of,
        ..
    } = highlights;
    let to = match compared == of {
        true => format!(
            "the {} pushed to in the period",
            counted(*compared, "repository", "repositories")
        ),
        false => format!(
            "the {} most-starred of the {} repositories pushed to in the period",
            grouped(*compared),
            grouped(*of)
        ),
    };
    let mut parts = vec![format!(
        "{} to {to}, leaving out archived repositories and forks",
        counted(*commits, "commit", "commits"),
    )];
    if let Some(week) = &highlights.busiest_week {
        parts.push(format!(
            "the busiest week that of {}, with {}",
            week.day,
            counted(week.commits, "commit", "commits"),
        ));
    }
    if !highlights.most_active.is_empty() {
        let active: Vec<String> = highlights
            .most_active
            .iter()
            .map(|active| format!("{} ({})", active.name, grouped(active.commits)))
            .collect();
        parts.push(format!("the most commits: {}", listed(&active)));
    }
    if !highlights.fastest_growing.is_empty() {
        let grown: Vec<String> = highlights
            .fastest_growing
            .iter()
            .map(|grown| {
                format!(
                    "{} (from {} to {})",
                    grown.name,
                    grouped(grown.before),
                    grouped(grown.after)
                )
            })
            .collect();
        parts.push(format!(
            "the fastest-growing, by their commits in the last 26 weeks against the 26 \
             before: {}",
            listed(&grown)
        ));
    }
    parts.push(format!(
        "{} created",
        counted(highlights.created, "repository", "repositories")
    ));
    alt(&format!("the GitHub organization {login}"), period, &parts)
}

/// That the card is of the Highlights of `subject` over `period`, and shows `parts`, which
/// may have commas of their own, so they are apart by semicolons.
fn alt(subject: &str, period: &Period, parts: &[String]) -> String {
    format!(
        "Summary card of the Highlights of {subject}, from {} to {}: {}.",
        period.from,
        period.to,
        parts.join("; ")
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn periods_end_on_the_last_day_of_their_last_week_or_today() {
        let today = |day: &str| day.parse::<NaiveDate>().unwrap();
        let (from, to) = (Value::from("2025-12-07"), Value::from("2026-11-29"));
        let ended = Period::of(&from, &to, today("2026-12-24")).unwrap();
        assert_eq!(ended.text(), "7 Dec 2025 – 5 Dec 2026");
        let going_on = Period::of(&from, &to, today("2026-12-01")).unwrap();
        assert_eq!(going_on.text(), "7 Dec 2025 – 1 Dec 2026");
        // Never before the last week starts, as when the clock is behind GitHub's.
        let behind = Period::of(&from, &to, today("2026-11-01")).unwrap();
        assert_eq!(behind.to, "29 Nov 2026");
        assert_eq!(Period::of(&Value::Null, &to, today("2026-12-01")), None);
    }

    #[test]
    fn hours_and_days_are_written_as_the_tab_writes_them() {
        assert_eq!(hour_range(14), "14:00–15:00");
        assert_eq!(hour_range(0), "00:00–01:00");
        assert_eq!(hour_range(23), "23:00–00:00");
        assert_eq!(weekday(0, false), "Sunday");
        assert_eq!(weekday(2, true), "Tue");
        assert_eq!(run_of("2 Mar 2026", "2 Mar 2026"), "Week of 2 Mar 2026");
        assert_eq!(
            run_of("2 Mar 2026", "20 Jul 2026"),
            "Weeks of 2 Mar 2026 to 20 Jul 2026"
        );
        assert_eq!(growth(100, 340), "+240 (100 to 340)");
        assert_eq!(
            drawable(&growth(100, 340)).as_deref(),
            Some("+240 (100 to 340)")
        );
        assert_eq!(prereleases(1), "Including 1 pre-release");
        assert_eq!(at_least(100), "100+");
    }

    /// The card names no one: what it says of a repository is of the repository alone.
    #[test]
    fn what_the_card_says_names_no_account() {
        let highlights = RepositoryHighlights {
            owner: "acme".to_owned(),
            repo: "widget".to_owned(),
            period: Period {
                from: "7 Dec 2025".to_owned(),
                to: "5 Dec 2026".to_owned(),
            },
            commits: 1234,
            active_weeks: 48,
            weeks: vec![1; 52],
            busiest_week: Some(Busiest {
                day: "3 Mar 2026".to_owned(),
                commits: 87,
            }),
            busiest_day: Some((2, 312)),
            streak: Some(Streak {
                weeks: 21,
                from: "2 Mar 2026".to_owned(),
                to: "20 Jul 2026".to_owned(),
            }),
            releases: Some(Releases {
                count: 6,
                prereleases: 2,
                more: false,
                latest: Some("v2.1.0".to_owned()),
            }),
            peak: Some(Peak { day: 2, hour: 14 }),
        };
        assert_eq!(
            repository_alt(&highlights),
            "Summary card of the Highlights of the GitHub repository acme/widget, from 7 Dec \
             2025 to 5 Dec 2026: 1,234 commits, in 48 of 52 weeks; the busiest week that of 3 \
             Mar 2026, with 87 commits; the busiest day of the week Tuesday, with 312 commits, \
             as GitHub counts days; the longest streak 21 weeks, from the week of 2 Mar 2026 to \
             that of 20 Jul 2026; 6 releases, including 2 pre-releases, the latest v2.1.0; the \
             peak hour Tuesday, 14:00–15:00, over all its history, in each committer's local \
             time."
        );
    }

    #[test]
    fn what_the_card_says_of_an_organization() {
        let highlights = OrganizationHighlights {
            login: "acme".to_owned(),
            name: Some("Acme Corp".to_owned()),
            period: Period {
                from: "7 Dec 2025".to_owned(),
                to: "5 Dec 2026".to_owned(),
            },
            commits: 5120,
            compared: 25,
            of: 40,
            weeks: vec![1; 52],
            busiest_week: Some(Busiest {
                day: "1 Mar 2026".to_owned(),
                commits: 240,
            }),
            most_active: vec![
                Active {
                    name: "rocket".to_owned(),
                    commits: 1200,
                },
                Active {
                    name: "gizmo".to_owned(),
                    commits: 800,
                },
            ],
            fastest_growing: vec![Grown {
                name: "gizmo".to_owned(),
                before: 100,
                after: 340,
            }],
            created: 3,
        };
        assert_eq!(
            organization_alt(&highlights),
            "Summary card of the Highlights of the GitHub organization acme, from 7 Dec 2025 to \
             5 Dec 2026: 5,120 commits to the 25 most-starred of the 40 repositories pushed to \
             in the period, leaving out archived repositories and forks; the busiest week that \
             of 1 Mar 2026, with 240 commits; the most commits: rocket (1,200) and gizmo (800); \
             the fastest-growing, by their commits in the last 26 weeks against the 26 before: \
             gizmo (from 100 to 340); 3 repositories created."
        );
    }
}
