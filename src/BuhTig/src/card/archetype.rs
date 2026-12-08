//! The archetype card of a dashboard (FR-SHARE-20), at `/-/card/-/archetype/{owner}/{repo}`
//! or `/-/card/-/archetype/{org}`, which cannot be a dashboard's, since `-` is no account's
//! name: the resource's personality (§4.22), for fun, to collect and to post. It shows its
//! archetype, such as The Machine, numbered as one of a set, with its emblem, the figure that
//! it comes from, the other archetypes that hold, and its scores. It comes 1200 by 630 pixels,
//! or 1080 by 1920 with `?layout=portrait`, for stories, in any theme or colors, as an SVG or
//! a PNG, still.
//!
//! It tells the personality by the very rules that the dashboard tells it by
//! ([`crate::personality`]), from what the shared cache holds while it is fresh, as the
//! dashboard read it, so that the two agree, and serving it never asks GitHub, whatever
//! `sharing.embeds` says. It needs the repository and its commit activity, or the organization
//! and its repositories, and is 404 without them, as when no one has opened the dashboard
//! lately; what else it reads, a rule holds of only while it is fresh. Of a repository, that is
//! its languages, contributors, issues and pull requests and releases, which its Overview
//! reads, and its punch card, which only its Highlights fetch (FR-ARCH-05). Share offers it to
//! copy or to download, but no code to embed it, since it does not last.

use sea_orm::entity::prelude::DateTimeUtc;
use serde_json::Value;
use tracing::error;

use super::{Age, Subject, counted, described, drawable, grouped};
use crate::cache::{self, Cache, Cached};
use crate::github::{self, List};
use crate::navigation::Dashboard;
use crate::organizations;
use crate::personality::{
    self, Contributors, Issues, Languages, ORGANIZATION_ARCHETYPES, OrganizationArchetype,
    OrganizationFigures, Personality, Pulls, REPOSITORY_ARCHETYPES, Releases, RepositoryArchetype,
    RepositoryFigures, Score, percent,
};
use crate::repositories::{
    self, CLOSED_ISSUES, CLOSED_PULLS, CONTRIBUTORS, MERGED_PULLS, RELEASE_FIELDS, RELEASE_PAGE,
    text,
};

// What the card says, kept apart from how it is drawn so that it can be translated
// (NFR-UX-07), in the words of the dashboard (`src/app/personality/messages.ts`).

/// What the card is of, as its top right says.
pub(super) const PERSONALITY: &str = "Personality";
/// That it is for fun, and no measure of the project (FR-ARCH-01).
pub(super) const FOR_FUN: &str = "For fun, not a measure of quality";
/// Before the other archetypes that hold.
pub(super) const ALSO: &str = "Also:";

/// The archetype's place among those that its kind of resource may have, such as
/// "No. 7 of 11".
pub(super) fn number(number: u64, of: u64) -> String {
    format!("No. {number} of {of}")
}

/// A repository's archetype, by its name.
pub(super) fn repository_name(archetype: &RepositoryArchetype) -> &'static str {
    match archetype {
        RepositoryArchetype::OpenSourceHero { .. } => "The Open Source Hero",
        RepositoryArchetype::Shipmaster { .. } => "The Shipmaster",
        RepositoryArchetype::NightOwl { .. } => "The Night Owl",
        RepositoryArchetype::WeekendWarrior { .. } => "The Weekend Warrior",
        RepositoryArchetype::Polyglot { .. } => "The Polyglot",
        RepositoryArchetype::LoneWolf { .. } => "The Lone Wolf",
        RepositoryArchetype::Machine { .. } => "The Machine",
        RepositoryArchetype::BugHunter { .. } => "The Bug Hunter",
        RepositoryArchetype::Reviewer { .. } => "The Reviewer",
        RepositoryArchetype::Guardian { .. } => "The Guardian",
        RepositoryArchetype::FreeSpirit => "The Free Spirit",
    }
}

/// The figure that a repository's archetype comes from, in words (FR-ARCH-03), such as
/// "Commits in 50 of the last 52 weeks".
pub(super) fn repository_line(archetype: &RepositoryArchetype) -> String {
    match *archetype {
        RepositoryArchetype::OpenSourceHero { contributors } => {
            counted(contributors, "contributor", "contributors")
        }
        RepositoryArchetype::Shipmaster { releases, more } => format!(
            "{}{} releases in the last 52 weeks",
            grouped(releases),
            if more { "+" } else { "" }
        ),
        RepositoryArchetype::NightOwl { night, commits } => format!(
            "{}% of its commits made from 22:00 to 06:00, in committers' local time",
            percent(night, commits)
        ),
        RepositoryArchetype::WeekendWarrior { weekend, commits } => format!(
            "{}% of its commits in the last 52 weeks made on a Saturday or a Sunday",
            percent(weekend, commits)
        ),
        RepositoryArchetype::Polyglot { languages } => format!(
            "{} languages with 5% or more of its code each",
            grouped(languages)
        ),
        RepositoryArchetype::LoneWolf { top, commits } => format!(
            "{}% of its commits made by one contributor",
            percent(top, commits)
        ),
        RepositoryArchetype::Machine { weeks } => {
            format!("Commits in {} of the last 52 weeks", grouped(weeks))
        }
        RepositoryArchetype::BugHunter { closed, issues } => format!(
            "{}% of its issues closed, {} of {}",
            percent(closed, issues),
            grouped(closed),
            grouped(issues)
        ),
        RepositoryArchetype::Reviewer { merged, closed } => format!(
            "{}% of its closed pull requests merged, {} of {}",
            percent(merged, closed),
            grouped(merged),
            grouped(closed)
        ),
        RepositoryArchetype::Guardian { years } => format!(
            "Created {} ago, and pushed to in the last 30 days",
            counted(years, "year", "years")
        ),
        RepositoryArchetype::FreeSpirit => NO_FIGURE.to_owned(),
    }
}

/// What The Free Spirit says, which names no figure.
const NO_FIGURE: &str = "No one figure stands out";

/// An organization's archetype, by its name.
pub(super) fn organization_name(archetype: &OrganizationArchetype) -> &'static str {
    match archetype {
        OrganizationArchetype::Explorer { .. } => "The Explorer",
        OrganizationArchetype::Hive { .. } => "The Hive",
        OrganizationArchetype::Polyglot { .. } => "The Polyglot",
        OrganizationArchetype::Specialist { .. } => "The Specialist",
        OrganizationArchetype::Forge { .. } => "The Forge",
        OrganizationArchetype::Lighthouse { .. } => "The Lighthouse",
        OrganizationArchetype::Library { .. } => "The Library",
        OrganizationArchetype::Guardian { .. } => "The Guardian",
        OrganizationArchetype::FreeSpirit => "The Free Spirit",
    }
}

/// The figure that an organization's archetype comes from, in words.
pub(super) fn organization_line(archetype: &OrganizationArchetype) -> String {
    match archetype {
        OrganizationArchetype::Explorer { created } => format!(
            "{} created in the last 52 weeks",
            counted(*created, "repository", "repositories")
        ),
        OrganizationArchetype::Hive {
            pushed,
            repositories,
        } => format!(
            "{} of its {} repositories pushed to in the last 30 days",
            grouped(*pushed),
            grouped(*repositories)
        ),
        OrganizationArchetype::Polyglot {
            languages,
            repositories,
        } => format!(
            "Its {} repositories are written mostly in {} languages",
            grouped(*repositories),
            grouped(*languages)
        ),
        OrganizationArchetype::Specialist {
            language,
            count,
            repositories,
        } => format!(
            "{} of its {} repositories are written mostly in {language}",
            grouped(*count),
            grouped(*repositories)
        ),
        OrganizationArchetype::Forge { forks } => {
            format!(
                "{} across its repositories",
                counted(*forks, "fork", "forks")
            )
        }
        OrganizationArchetype::Lighthouse { stars } => {
            format!(
                "{} across its repositories",
                counted(*stars, "star", "stars")
            )
        }
        OrganizationArchetype::Library {
            repositories,
            truncated,
        } => match truncated {
            true => format!("{}+ repositories", grouped(*repositories)),
            false => counted(*repositories, "repository", "repositories"),
        },
        OrganizationArchetype::Guardian { years } => format!(
            "Created {} ago, with a repository pushed to in the last 30 days",
            counted(*years, "year", "years")
        ),
        OrganizationArchetype::FreeSpirit => NO_FIGURE.to_owned(),
    }
}

/// What a score is of, such as "Consistency".
pub(super) fn score_label(score: &Score) -> &'static str {
    match score {
        Score::Consistency { .. } => "Consistency",
        Score::Collaboration { .. } => "Collaboration",
        Score::Upkeep { .. } => "Upkeep",
        Score::Activity { .. } => "Activity",
        Score::Focus { .. } => "Focus",
    }
}

/// The figure that a score comes from, in words, such as "46 of the last 52 weeks with
/// commits". None names an account.
pub(super) fn score_figure(score: &Score) -> String {
    match score {
        Score::Consistency { weeks, of } => format!(
            "{} of the last {} weeks with commits",
            grouped(*weeks),
            grouped(*of)
        ),
        Score::Collaboration {
            others,
            commits,
            whole,
        } => format!(
            "{} of {} commits by others than the top contributor{}",
            grouped(*others),
            grouped(*commits),
            if *whole { "" } else { ", of its top 10" }
        ),
        Score::Upkeep { closed, issues } => {
            format!("{} of {} issues closed", grouped(*closed), grouped(*issues))
        }
        Score::Activity {
            pushed,
            repositories,
        } => format!(
            "{} of {} repositories pushed to in the last 30 days",
            grouped(*pushed),
            grouped(*repositories)
        ),
        Score::Focus {
            language,
            count,
            repositories,
        } => format!(
            "{} of {} repositories mostly in {language}",
            grouped(*count),
            grouped(*repositories)
        ),
    }
}

/// Which emblem an archetype wears: BuhTig's own art (CON-10), which says nothing that its
/// name does not (NFR-UX-05).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub(super) enum Emblem {
    Architect,
    Hero,
    Anchor,
    Moon,
    Sun,
    Globe,
    Peak,
    Gear,
    Magnifier,
    Check,
    Shield,
    Wind,
    Compass,
    Hive,
    Target,
    Anvil,
    Lighthouse,
    Books,
}

impl Emblem {
    fn of_repository(archetype: &RepositoryArchetype) -> Emblem {
        match archetype {
            RepositoryArchetype::OpenSourceHero { .. } => Emblem::Hero,
            RepositoryArchetype::Shipmaster { .. } => Emblem::Anchor,
            RepositoryArchetype::NightOwl { .. } => Emblem::Moon,
            RepositoryArchetype::WeekendWarrior { .. } => Emblem::Sun,
            RepositoryArchetype::Polyglot { .. } => Emblem::Globe,
            RepositoryArchetype::LoneWolf { .. } => Emblem::Peak,
            RepositoryArchetype::Machine { .. } => Emblem::Gear,
            RepositoryArchetype::BugHunter { .. } => Emblem::Magnifier,
            RepositoryArchetype::Reviewer { .. } => Emblem::Check,
            RepositoryArchetype::Guardian { .. } => Emblem::Shield,
            RepositoryArchetype::FreeSpirit => Emblem::Wind,
        }
    }

    fn of_organization(archetype: &OrganizationArchetype) -> Emblem {
        match archetype {
            OrganizationArchetype::Explorer { .. } => Emblem::Compass,
            OrganizationArchetype::Hive { .. } => Emblem::Hive,
            OrganizationArchetype::Polyglot { .. } => Emblem::Globe,
            OrganizationArchetype::Specialist { .. } => Emblem::Target,
            OrganizationArchetype::Forge { .. } => Emblem::Anvil,
            OrganizationArchetype::Lighthouse { .. } => Emblem::Lighthouse,
            OrganizationArchetype::Library { .. } => Emblem::Books,
            OrganizationArchetype::Guardian { .. } => Emblem::Shield,
            OrganizationArchetype::FreeSpirit => Emblem::Wind,
        }
    }
}

/// What the archetype card of a repository shows, with its names as GitHub spells them.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub(super) struct RepositoryPersonality {
    pub(super) owner: String,
    pub(super) repo: String,
    pub(super) personality: Personality<RepositoryArchetype>,
}

/// What the archetype card of an organization shows.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub(super) struct OrganizationPersonality {
    pub(super) login: String,
    /// Its display name, if it has one.
    pub(super) name: Option<String>,
    pub(super) personality: Personality<OrganizationArchetype>,
}

/// A personality as a card tells it, whatever its resource: in words, each as much as the
/// card's fonts can draw, and its emblem.
pub(super) struct Told {
    pub(super) name: &'static str,
    pub(super) number: String,
    /// That it is for fun, and what it is not.
    pub(super) for_fun: &'static str,
    pub(super) line: Option<String>,
    pub(super) emblem: Emblem,
    /// The names of the other archetypes that hold.
    pub(super) also: Vec<&'static str>,
    /// Each score's label, percent and figure.
    pub(super) scores: Vec<(&'static str, u64, Option<String>)>,
}

impl RepositoryPersonality {
    pub(super) fn told(&self) -> Told {
        let Personality {
            archetype,
            also,
            scores,
        } = &self.personality;
        Told {
            name: repository_name(archetype),
            number: number(archetype.number(), REPOSITORY_ARCHETYPES),
            for_fun: FOR_FUN,
            line: drawable(&repository_line(archetype)),
            emblem: Emblem::of_repository(archetype),
            also: also.iter().map(repository_name).collect(),
            scores: told_scores(scores),
        }
    }
}

impl OrganizationPersonality {
    pub(super) fn told(&self) -> Told {
        let Personality {
            archetype,
            also,
            scores,
        } = &self.personality;
        Told {
            name: organization_name(archetype),
            number: number(archetype.number(), ORGANIZATION_ARCHETYPES),
            for_fun: FOR_FUN,
            line: drawable(&organization_line(archetype)),
            emblem: Emblem::of_organization(archetype),
            also: also.iter().map(organization_name).collect(),
            scores: told_scores(scores),
        }
    }
}

fn told_scores(scores: &[Score]) -> Vec<(&'static str, u64, Option<String>)> {
    scores
        .iter()
        .map(|score| {
            (
                score_label(score),
                score.percent(),
                drawable(&score_figure(score)),
            )
        })
        .collect()
}

/// What the archetype card of `dashboard` shows, as of `now`, and how old the oldest of it is,
/// if the shared cache holds what it needs, fresh: of a repository, the repository and its
/// commit activity, and of an organization, the organization and its repositories. It never
/// asks GitHub, and names are checked.
///
/// The names in `dashboard` are those it was asked for, as the cache holds the resource under
/// them, and what is under the resource is read by the names that GitHub gave, as the
/// dashboard reads it.
pub(super) async fn read(
    cache: &Cache,
    dashboard: &Dashboard<'_>,
    now: DateTimeUtc,
) -> Option<(Subject, Age)> {
    match *dashboard {
        Dashboard::Repository { owner, repo } => {
            let (personality, age) = repository(cache, owner, repo, now).await?;
            Some((Subject::RepositoryPersonality(Box::new(personality)), age))
        }
        Dashboard::Organization { org } => {
            let (personality, age) = organization(cache, org, now).await?;
            Some((Subject::OrganizationPersonality(Box::new(personality)), age))
        }
    }
}

async fn repository(
    cache: &Cache,
    owner: &str,
    repo: &str,
    now: DateTimeUtc,
) -> Option<(RepositoryPersonality, Age)> {
    let dashboard = format!("/{owner}/{repo}");
    let path = github::Path::new(["repos", owner, repo]).ok()?;
    let read = fresh(cache.fresh_shared(&dashboard, &path).await)?;
    let name = read
        .data
        .get("full_name")
        .and_then(Value::as_str)
        .filter(|name| repositories::names(name).is_some())?;
    let contributors = repositories::path_under(name, &["contributors"]);
    let (activity, languages, releases, punch_card) = (
        repositories::activity(name),
        repositories::path_under(name, &["languages"]),
        repositories::releases_path(name),
        repositories::punch_card_path(name),
    );
    let searches = [
        repositories::open_pulls(name),
        repositories::search(name, CLOSED_ISSUES),
        repositories::search(name, MERGED_PULLS),
        repositories::search(name, CLOSED_PULLS),
    ];
    let (activity, languages, listed, counted, releases, punch_card) = tokio::join!(
        cache.fresh_shared(&dashboard, &activity),
        cache.fresh_shared(&dashboard, &languages),
        cache.fresh_shared_list_of(&dashboard, &contributors, CONTRIBUTORS, &[]),
        cache.fresh_shared_count(&dashboard, &contributors),
        cache.fresh_shared_list_of(&dashboard, &releases, RELEASE_PAGE, &RELEASE_FIELDS),
        cache.fresh_shared(&dashboard, &punch_card),
    );
    let [open_pulls, closed_issues, merged_pulls, closed_pulls] = searches.each_ref();
    let (open_pulls, closed_issues, merged_pulls, closed_pulls) = tokio::join!(
        cache.fresh_shared(&dashboard, open_pulls),
        cache.fresh_shared(&dashboard, closed_issues),
        cache.fresh_shared(&dashboard, merged_pulls),
        cache.fresh_shared(&dashboard, closed_pulls),
    );
    let activity = fresh(activity)?;
    let mut age = Age {
        fresh: true,
        oldest: read.fetched_at.min(activity.fetched_at),
    };
    let weeks = repositories::activity_weeks(&activity.data)?;
    let (languages, listed, counted, releases, punch_card) = (
        fresh(languages),
        fresh(listed),
        fresh(counted),
        fresh(releases),
        fresh(punch_card),
    );
    let searched = [open_pulls, closed_issues, merged_pulls, closed_pulls].map(fresh);
    older(&mut age, &languages);
    older(&mut age, &listed);
    older(&mut age, &counted);
    older(&mut age, &releases);
    older(&mut age, &punch_card);
    for search in &searched {
        older(&mut age, search);
    }
    let [open_pulls, closed_issues, merged_pulls, closed_pulls] =
        searched.map(|read| read.and_then(|read| repositories::total(&read.data)));
    let data = &read.data;
    let issues = match (repositories::enabled(data, "has_issues"), open_pulls) {
        (true, Some(open_pulls)) => {
            let open = repositories::open_issues(data, open_pulls);
            open.zip(closed_issues)
                .map(|(open, closed)| Issues { open, closed })
        }
        _ => None,
    };
    let pulls = match repositories::enabled(data, "has_pull_requests") {
        true => merged_pulls
            .zip(closed_pulls)
            .map(|(merged, closed)| Pulls { merged, closed }),
        false => None,
    };
    let figures = RepositoryFigures {
        archived: data.get("archived") == Some(&Value::Bool(true)),
        created_at: time(data, "created_at"),
        pushed_at: time(data, "pushed_at"),
        weekdays: repositories::weekdays(&weeks),
        weeks: Some(weeks.iter().map(|week| week.commits).collect()),
        hours: punch_card.and_then(|read| repositories::punch_hours(&read.data)),
        languages: languages.and_then(|read| language_bytes(&read.data)),
        contributors: listed.map(|list| contributors_of(&list.data, counted.map(|it| it.data))),
        issues,
        pulls,
        releases: releases.and_then(|list| {
            let year = repositories::year(&weeks, &list.data, now);
            Some(Releases {
                count: year["releases"]["count"].as_u64()?,
                more: year["releases"]["more"].as_bool()?,
            })
        }),
    };
    let (owner, repo) = repositories::names(name)?;
    let personality = RepositoryPersonality {
        owner: owner.to_owned(),
        repo: repo.to_owned(),
        personality: personality::repository(&figures, now),
    };
    Some((personality, age))
}

async fn organization(
    cache: &Cache,
    org: &str,
    now: DateTimeUtc,
) -> Option<(OrganizationPersonality, Age)> {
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
    let age = Age {
        fresh: true,
        oldest: read.fetched_at.min(list.fetched_at),
    };
    let figures = OrganizationFigures {
        created_at: time(&read.data, "created_at"),
        list: &list.data,
    };
    let personality = OrganizationPersonality {
        login: login.to_owned(),
        name: described(&read.data, "name"),
        personality: personality::organization(&figures, now),
    };
    Some((personality, age))
}

/// The bytes of the languages that a repository's chart names, and of all of them, as the
/// dashboard is told them (FR-REPO-04).
fn language_bytes(languages: &Value) -> Option<Languages> {
    let shares = repositories::shares(languages)?;
    let named: Vec<u64> = shares["languages"]
        .as_array()?
        .iter()
        .map(|language| language.get("bytes")?.as_u64())
        .collect::<Option<_>>()?;
    let other = shares["other"].as_u64()?;
    let total = named
        .iter()
        .fold(other, |sum, bytes| sum.saturating_add(*bytes));
    Some(Languages { named, total })
}

/// A repository's contributors, as its widget lists them, and how many it has, as the widget
/// tells it: those listed, unless there are more, whose count is read apart, if it is.
fn contributors_of(list: &List, count: Option<u64>) -> Contributors {
    let mut commits: Vec<u64> = list
        .items
        .iter()
        .filter_map(repositories::contributor)
        .map(|(commits, _)| commits)
        .collect();
    commits.sort_unstable_by(|one, other| other.cmp(one));
    commits.truncate(CONTRIBUTORS);
    let listed = list.items.len() as u64;
    Contributors {
        commits,
        count: match list.truncated {
            true => count.map(|count| count.max(listed)),
            false => Some(listed),
        },
    }
}

/// Counts a fresh `read` in the age of what the card shows.
fn older<T>(age: &mut Age, read: &Option<Cached<T>>) {
    if let Some(read) = read {
        age.oldest = age.oldest.min(read.fetched_at);
    }
}

/// What the shared cache holds fresh, if it could be read.
fn fresh<T>(read: Result<Option<Cached<T>>, cache::Error>) -> Option<Cached<T>> {
    read.unwrap_or_else(|error| {
        error!("cannot read what an archetype card shows: {error}");
        None
    })
}

/// The time of `data`'s member `key`, if it tells one.
fn time(data: &Value, key: &str) -> Option<DateTimeUtc> {
    text(data, key)?.parse().ok()
}

/// What an archetype card shows, in words (FR-SHARE-05), such as "Personality card of the
/// GitHub repository acme/rocket, for fun, not a measure of quality: The Machine, No. 7 of
/// 11. Commits in 50 of the last 52 weeks. Also The Bug Hunter. Consistency 96%, 50 of the
/// last 52 weeks with commits." The Share dialog says the same of it
/// (`src/app/personality/messages.ts`).
fn alt(of: &str, told: &Told, line: &str) -> String {
    let mut alt = format!(
        "Personality card of the GitHub {of}, for fun, not a measure of quality: {}, {}. \
         {line}.",
        told.name, told.number
    );
    if !told.also.is_empty() {
        alt.push_str(&format!(" Also {}.", listed(&told.also)));
    }
    for (label, percent, figure) in &told.scores {
        alt.push_str(&format!(" {label} {percent}%"));
        if let Some(figure) = figure {
            alt.push_str(&format!(", {figure}"));
        }
        alt.push('.');
    }
    alt
}

/// What the card of the repository's personality shows, in words.
pub(super) fn repository_alt(personality: &RepositoryPersonality) -> String {
    let of = format!("repository {}/{}", personality.owner, personality.repo);
    let line = repository_line(&personality.personality.archetype);
    alt(&of, &personality.told(), &line)
}

/// What the card of the organization's personality shows, in words.
pub(super) fn organization_alt(personality: &OrganizationPersonality) -> String {
    let of = format!("organization {}", personality.login);
    let line = organization_line(&personality.personality.archetype);
    alt(&of, &personality.told(), &line)
}

/// `names` as a list in words, such as "A, B and C".
pub(super) fn listed(names: &[&str]) -> String {
    match names {
        [] => String::new(),
        [only] => (*only).to_owned(),
        [first @ .., last] => format!("{} and {last}", first.join(", ")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn archetypes_are_told_with_their_figures() {
        assert_eq!(
            repository_line(&RepositoryArchetype::Machine { weeks: 50 }),
            "Commits in 50 of the last 52 weeks"
        );
        assert_eq!(
            repository_line(&RepositoryArchetype::Shipmaster {
                releases: 100,
                more: true
            }),
            "100+ releases in the last 52 weeks"
        );
        assert_eq!(
            repository_line(&RepositoryArchetype::BugHunter {
                closed: 1_204,
                issues: 1_310
            }),
            "92% of its issues closed, 1,204 of 1,310"
        );
        assert_eq!(
            repository_line(&RepositoryArchetype::LoneWolf {
                top: 95,
                commits: 100
            }),
            "95% of its commits made by one contributor"
        );
        assert_eq!(
            organization_line(&OrganizationArchetype::Library {
                repositories: 1_000,
                truncated: true
            }),
            "1,000+ repositories"
        );
        assert_eq!(
            score_figure(&Score::Collaboration {
                others: 40,
                commits: 100,
                whole: false
            }),
            "40 of 100 commits by others than the top contributor, of its top 10"
        );
    }

    #[test]
    fn the_alt_text_tells_all_that_the_card_shows_and_names_no_account() {
        let personality = RepositoryPersonality {
            owner: "acme".into(),
            repo: "rocket".into(),
            personality: Personality {
                archetype: RepositoryArchetype::Machine { weeks: 50 },
                also: vec![
                    RepositoryArchetype::BugHunter {
                        closed: 92,
                        issues: 100,
                    },
                    RepositoryArchetype::Guardian { years: 6 },
                ],
                scores: vec![Score::Consistency { weeks: 50, of: 52 }],
            },
        };
        assert_eq!(
            repository_alt(&personality),
            "Personality card of the GitHub repository acme/rocket, for fun, not a measure of \
             quality: The Machine, No. 7 of 11. Commits in 50 of the last 52 weeks. Also The \
             Bug Hunter and The Guardian. Consistency 96%, 50 of the last 52 weeks with \
             commits."
        );
        let free = RepositoryPersonality {
            personality: Personality {
                archetype: RepositoryArchetype::FreeSpirit,
                also: Vec::new(),
                scores: Vec::new(),
            },
            ..personality
        };
        assert_eq!(
            repository_alt(&free),
            "Personality card of the GitHub repository acme/rocket, for fun, not a measure of \
             quality: The Free Spirit, No. 11 of 11. No one figure stands out."
        );
    }
}
