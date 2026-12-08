//! The milestone card of a dashboard (FR-SHARE-17), at `/-/card/-/milestone/{owner}/{repo}`
//! or `/-/card/-/milestone/{org}`, which cannot be a dashboard's, since `-` is no account's
//! name: an image to post when a repository or an organization turns 10, ships its 100th
//! release, or passes 1,000 stars. It celebrates the latest of the milestones that the
//! dashboard calls out ([`crate::milestones`]), told by the same rules, and comes 1200 by 630
//! pixels, in any theme or colors, as an SVG or a PNG, still.
//!
//! A milestone carries its own day, so the card shows what the shared cache holds, however
//! old, and serving it never asks GitHub, whatever `sharing.embeds` says. It exists only while
//! a milestone is recent, for [`milestones::RECENT_DAYS`], and is 404 otherwise. Share offers
//! it to copy or to download, but no code to embed it, since it does not last.

use sea_orm::entity::prelude::DateTimeUtc;
use sea_orm::sea_query::prelude::chrono::Datelike;
use serde_json::Value;
use tracing::error;

use super::{DAY, Subject, counted, described, drawable, grouped};
use crate::cache::{self, Cache, Cached};
use crate::github;
use crate::milestones::{self, Figure, Kind, Milestone, Passed};
use crate::navigation::Dashboard;
use crate::repositories::text;
use crate::{organizations, repositories};

// What the card says, kept apart from how it is drawn so that it can be translated
// (NFR-UX-07), in the words of the dashboard's callouts (`src/app/milestones/messages.ts`).

/// What the card is of, as its top right says.
pub(super) const MILESTONE: &str = "Milestone";

/// The milestone in a few words, as the card shows it large, such as "10 years",
/// "100th release" or "1,000 stars".
pub(super) fn headline(kind: &Kind) -> String {
    match kind {
        Kind::Anniversary { years } => counted(u64::from(*years), "year", "years"),
        Kind::Release { number, .. } => format!("{} release", ordinal(*number)),
        Kind::Passed { figure, round } => {
            let (one, many) = nouns(*figure);
            counted(*round, one, many)
        }
    }
}

/// What the milestone is of, below it, such as "On GitHub since 2016", or "Stars on GitHub,
/// and counting". Of a release, its tag, if the card's fonts can draw it.
pub(super) fn subline(milestone: &Milestone, organization: bool) -> Option<String> {
    match &milestone.kind {
        Kind::Anniversary { years } => {
            let since = i64::from(milestone.day.year()) - i64::from(*years);
            Some(format!("On GitHub since {since}"))
        }
        Kind::Release { tag, .. } => drawable(tag).map(|tag| format!("Tagged {tag}")),
        Kind::Passed { figure, .. } => Some(
            match (figure, organization) {
                (Figure::Stars, true) => "Stars across its public repositories, and counting",
                (Figure::Stars, false) => "Stars on GitHub, and counting",
                (Figure::Forks, _) => "Forks on GitHub, and counting",
                (Figure::Contributors, _) => "Contributors, and counting",
                (Figure::Repositories, _) => "Public repositories, and counting",
            }
            .to_owned(),
        ),
    }
}

/// The nouns of a figure passed, after one of it and after more.
fn nouns(figure: Figure) -> (&'static str, &'static str) {
    match figure {
        Figure::Repositories => ("public repository", "public repositories"),
        Figure::Stars => ("star", "stars"),
        Figure::Forks => ("fork", "forks"),
        Figure::Contributors => ("contributor", "contributors"),
    }
}

/// `number` as an ordinal, such as "1st", "22nd" or "100th", as the releases widget writes a
/// milestone release's place (FR-STRK-04).
pub(super) fn ordinal(number: u64) -> String {
    let suffix = match (number % 10, number % 100) {
        (_, 11..=13) => "th",
        (1, _) => "st",
        (2, _) => "nd",
        (3, _) => "rd",
        _ => "th",
    };
    format!("{}{suffix}", grouped(number))
}

/// What the milestone card of a repository shows, with its names as GitHub spells them.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub(super) struct RepositoryMilestone {
    pub(super) owner: String,
    pub(super) repo: String,
    pub(super) milestone: Milestone,
}

/// What the milestone card of an organization shows.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub(super) struct OrganizationMilestone {
    pub(super) login: String,
    /// Its display name, if it has one.
    pub(super) name: Option<String>,
    pub(super) milestone: Milestone,
}

/// The milestone that the card of `dashboard` celebrates on `now`, and the path of its
/// dashboard by the names that GitHub gave, if the shared cache holds the resource and a
/// milestone of it is recent. It never asks GitHub, and names are checked.
///
/// The names in `dashboard` are those it was asked for, as the cache holds the resource under
/// them, and what is under the resource is read by the names that GitHub gave, as the
/// dashboard reads it.
pub(super) async fn read(
    cache: &Cache,
    dashboard: &Dashboard<'_>,
    now: DateTimeUtc,
) -> Option<(Subject, String)> {
    match *dashboard {
        Dashboard::Repository { owner, repo } => {
            let milestone = repository(cache, owner, repo, now).await?;
            let path = format!("/{}/{}", milestone.owner, milestone.repo);
            Some((Subject::RepositoryMilestone(Box::new(milestone)), path))
        }
        Dashboard::Organization { org } => {
            let milestone = organization(cache, org, now).await?;
            let path = format!("/{}", milestone.login);
            Some((Subject::OrganizationMilestone(Box::new(milestone)), path))
        }
    }
}

async fn repository(
    cache: &Cache,
    owner: &str,
    repo: &str,
    now: DateTimeUtc,
) -> Option<RepositoryMilestone> {
    let path = github::Path::new(["repos", owner, repo]).ok()?;
    let read = held(cache.stored_shared(&path).await)?;
    let name = read
        .data
        .get("full_name")
        .and_then(Value::as_str)
        .filter(|name| repositories::names(name).is_some())?;
    let releases = repositories::releases_path(name);
    let contributors = repositories::path_under(name, &["contributors"]);
    let (listed, contributors, counted) = tokio::join!(
        cache.stored_shared_list_of(
            &releases,
            repositories::RELEASE_PAGE,
            &repositories::RELEASE_FIELDS,
        ),
        cache.stored_shared_list_of(&contributors, repositories::CONTRIBUTORS, &[]),
        cache.stored_shared_count(&contributors),
    );
    // The releases that the widget lists, numbered as it numbers them (FR-STRK-04), once the
    // count is known: past a page, it is cached apart.
    let releases = match held(listed) {
        Some(list) => {
            let listed = u64::try_from(list.data.items.len()).unwrap_or(u64::MAX);
            let count = match list.data.truncated {
                true => held(cache.stored_shared_count(&releases).await)
                    .map(|count| count.data.max(listed)),
                false => Some(listed),
            };
            count.map_or_else(Vec::new, |count| repositories::numbered(&list.data, count))
        }
        None => Vec::new(),
    };
    // Its contributors' count is kept with their list, or with their count past a page.
    let mut passed = read.passed.clone();
    if let Some(list) = held(contributors) {
        passed = passed.merged(&list.passed);
    }
    if let Some(count) = held(counted) {
        passed = passed.merged(&count.passed);
    }
    let created = text(&read.data, "created_at");
    let today = now.date_naive();
    let milestones = milestones::of_repository(created, &passed, &releases, today);
    let milestone = milestones::latest(milestones)?;
    let (owner, repo) = repositories::names(name)?;
    Some(RepositoryMilestone {
        owner: owner.to_owned(),
        repo: repo.to_owned(),
        milestone,
    })
}

async fn organization(cache: &Cache, org: &str, now: DateTimeUtc) -> Option<OrganizationMilestone> {
    let path = github::Path::new(["orgs", org]).ok()?;
    let read = held(cache.stored_shared(&path).await)?;
    let login = organizations::login(&read.data)?;
    // By the name GitHub gave, as the dashboard reads them.
    let repositories = organizations::repositories_path(login);
    let list = cache
        .stored_shared_list_of(
            &repositories,
            cache.org_repositories(),
            &organizations::REPOSITORY_FIELDS,
        )
        .await;
    let passed = held(list).map_or_else(Passed::default, |list| list.passed);
    let created = text(&read.data, "created_at");
    let milestones = milestones::of_organization(created, &passed, now.date_naive());
    Some(OrganizationMilestone {
        login: login.to_owned(),
        name: described(&read.data, "name"),
        milestone: milestones::latest(milestones)?,
    })
}

/// What the shared cache holds, if it could be read.
fn held<T>(read: Result<Option<Cached<T>>, cache::Error>) -> Option<Cached<T>> {
    read.unwrap_or_else(|error| {
        error!("cannot read what a milestone card shows: {error}");
        None
    })
}

/// What a milestone card shows, in words (FR-SHARE-05), such as "Milestone card of the GitHub
/// repository acme/rocket: 1,000 stars, passed on 2 Dec 2026." The Share dialog says the same
/// of it (`src/app/milestones/messages.ts`).
pub(super) fn alt(of: &str, milestone: &Milestone, organization: bool) -> String {
    let day = milestone.day.format(DAY);
    let what = match &milestone.kind {
        Kind::Anniversary { .. } => format!("{} on GitHub, on {day}", headline(&milestone.kind)),
        Kind::Release { number, tag } => {
            format!(
                "its {} release, {tag}, published on {day}",
                ordinal(*number)
            )
        }
        Kind::Passed {
            figure: Figure::Stars,
            ..
        } if organization => format!(
            "{} across its public repositories, passed on {day}",
            headline(&milestone.kind)
        ),
        Kind::Passed { .. } => format!("{}, passed on {day}", headline(&milestone.kind)),
    };
    format!("Milestone card of the GitHub {of}: {what}.")
}

/// What the card of the repository's milestone shows, in words.
pub(super) fn repository_alt(milestone: &RepositoryMilestone) -> String {
    let of = format!("repository {}/{}", milestone.owner, milestone.repo);
    alt(&of, &milestone.milestone, false)
}

/// What the card of the organization's milestone shows, in words.
pub(super) fn organization_alt(milestone: &OrganizationMilestone) -> String {
    let of = format!("organization {}", milestone.login);
    alt(&of, &milestone.milestone, true)
}

#[cfg(test)]
mod tests {
    use sea_orm::sea_query::prelude::chrono::NaiveDate;

    use super::*;

    fn on(day: &str, kind: Kind) -> Milestone {
        Milestone {
            kind,
            day: day.parse::<NaiveDate>().unwrap(),
        }
    }

    #[test]
    fn places_are_ordinals() {
        let places: Vec<String> = [1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 100, 101, 111, 1000]
            .into_iter()
            .map(ordinal)
            .collect();
        assert_eq!(
            places,
            [
                "1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "23rd",
                "100th", "101st", "111th", "1,000th",
            ]
        );
    }

    #[test]
    fn milestones_are_said_in_words() {
        let anniversary = on("2026-12-06", Kind::Anniversary { years: 10 });
        assert_eq!(headline(&anniversary.kind), "10 years");
        assert_eq!(
            subline(&anniversary, false).as_deref(),
            Some("On GitHub since 2016")
        );
        assert_eq!(
            alt("repository acme/rocket", &anniversary, false),
            "Milestone card of the GitHub repository acme/rocket: 10 years on GitHub, on 6 Dec \
             2026."
        );
        let release = on(
            "2026-12-01",
            Kind::Release {
                number: 100,
                tag: "v3.0.0".to_owned(),
            },
        );
        assert_eq!(headline(&release.kind), "100th release");
        assert_eq!(subline(&release, false).as_deref(), Some("Tagged v3.0.0"));
        assert_eq!(
            alt("repository acme/rocket", &release, false),
            "Milestone card of the GitHub repository acme/rocket: its 100th release, v3.0.0, \
             published on 1 Dec 2026."
        );
        let stars = on(
            "2026-12-02",
            Kind::Passed {
                figure: Figure::Stars,
                round: 1000,
            },
        );
        assert_eq!(headline(&stars.kind), "1,000 stars");
        assert_eq!(
            alt("repository acme/rocket", &stars, false),
            "Milestone card of the GitHub repository acme/rocket: 1,000 stars, passed on 2 Dec \
             2026."
        );
        assert_eq!(
            alt("organization acme", &stars, true),
            "Milestone card of the GitHub organization acme: 1,000 stars across its public \
             repositories, passed on 2 Dec 2026."
        );
        let one = on("2026-12-06", Kind::Anniversary { years: 1 });
        assert_eq!(headline(&one.kind), "1 year");
        let repositories = Kind::Passed {
            figure: Figure::Repositories,
            round: 100,
        };
        assert_eq!(headline(&repositories), "100 public repositories");
    }
}
