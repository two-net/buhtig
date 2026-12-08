//! A repository's or an organization's personality (§4.22): an archetype, such as The Machine
//! or The Shipmaster, and a few scores from 0 to 100%, told for fun from the figures that its
//! dashboard reads anyway. The archetype is the first of Table 4-6 that holds, the rarest
//! first, and the others that hold come after it, so that the same figures on the same day
//! always give the same personality (FR-ARCH-02). Each archetype and score names the figure it
//! comes from, so that it can be checked (FR-ARCH-03), and none names or singles out an
//! account: when commits were made is the project's rhythm (FR-ARCH-04).
//!
//! The dashboard tells its personality by the same rules, in the browser
//! (`src/app/personality/archetypes.ts`), and the archetype card ([`crate::card`]) by these,
//! from what the shared cache holds, so that the two agree (FR-SHARE-20).

use sea_orm::entity::prelude::DateTimeUtc;
use sea_orm::sea_query::prelude::chrono::TimeDelta;
use serde_json::Value;

use crate::github::List;
use crate::organizations::{language_counts, repository_name};
use crate::repositories::text;

/// The hours of the night, from 22:00 to 06:00, in each committer's local time.
pub(crate) const NIGHT: [usize; 8] = [22, 23, 0, 1, 2, 3, 4, 5];

/// The fewest commits, issues or closed pull requests that a share of them is told of, lest a
/// handful make a rhythm, as in FR-PLAY-03 and Table 4-4.
const MIN_COMMITS: u64 = 20;
const MIN_ISSUES: u64 = 20;

/// The fewest of an organization's repositories that a share of them is told of.
const MIN_REPOSITORIES: usize = 4;

/// How many of the languages a repository's chart names, of which those with 5% or more of
/// its code count towards The Polyglot (FR-REPO-04).
pub(crate) const LANGUAGES: usize = 8;

/// The days of a year, and how recent a push is that counts as lately.
const YEAR_DAYS: i64 = 365;
const RECENT_DAYS: i64 = 30;
/// The days of the last 52 weeks.
const WEEKS_DAYS: i64 = 52 * 7;
/// The fewest years since a resource was created for The Guardian.
const GUARDIAN_YEARS: i64 = 5;

// A repository's thresholds (Table 4-6).
const HERO_CONTRIBUTORS: u64 = 100;
const SHIPMASTER_RELEASES: u64 = 12;
const POLYGLOT_LANGUAGES: usize = 5;
const MACHINE_WEEKS: u64 = 48;

// An organization's.
const EXPLORER_CREATED: u64 = 10;
const ORGANIZATION_LANGUAGES: usize = 5;
const FORGE_FORKS: u64 = 1_000;
const LIGHTHOUSE_STARS: u64 = 1_000;
const LIBRARY_REPOSITORIES: u64 = 100;

/// What a repository's dashboard has read of it, each part unless it has not, or could not.
#[derive(Clone, Debug, Default)]
pub(crate) struct RepositoryFigures {
    pub(crate) archived: bool,
    pub(crate) created_at: Option<DateTimeUtc>,
    pub(crate) pushed_at: Option<DateTimeUtc>,
    /// Commits in each of the last 52 weeks, oldest first (FR-REPO-03).
    pub(crate) weeks: Option<Vec<u64>>,
    /// The commits of those weeks on each day, Sunday first, as GitHub counts days, if it
    /// counted them so (FR-ROAST-03).
    pub(crate) weekdays: Option<[u64; 7]>,
    /// The punch card's commits in each hour of each day, Sunday first, over all its history,
    /// in each committer's local time, if the cache holds it fresh (FR-ARCH-05).
    pub(crate) hours: Option<[[u64; 24]; 7]>,
    pub(crate) languages: Option<Languages>,
    pub(crate) contributors: Option<Contributors>,
    /// Its issues, unless it turned them off on GitHub.
    pub(crate) issues: Option<Issues>,
    /// Its closed pull requests, unless it turned them off on GitHub.
    pub(crate) pulls: Option<Pulls>,
    /// The releases published in the last 52 weeks, as Highlights count them (FR-HIGH-04).
    pub(crate) releases: Option<Releases>,
}

/// How much of a repository's code is in its languages, in bytes.
#[derive(Clone, Debug, Default)]
pub(crate) struct Languages {
    /// Of the languages that its chart names, the most first.
    pub(crate) named: Vec<u64>,
    /// Of all of them together.
    pub(crate) total: u64,
}

/// A repository's top contributors, as its widget lists them (FR-REPO-05).
#[derive(Clone, Debug, Default)]
pub(crate) struct Contributors {
    /// The commits of each of those listed, up to 10, the most first.
    pub(crate) commits: Vec<u64>,
    /// How many it has in all, unless GitHub does not say.
    pub(crate) count: Option<u64>,
}

impl Contributors {
    /// Whether all of them are listed: no more than the widget lists.
    fn whole(&self) -> bool {
        self.count
            .is_some_and(|count| count <= crate::repositories::CONTRIBUTORS as u64)
    }
}

#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct Issues {
    pub(crate) open: u64,
    pub(crate) closed: u64,
}

/// A repository's closed pull requests: those merged, and those closed without being merged.
#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct Pulls {
    pub(crate) merged: u64,
    pub(crate) closed: u64,
}

#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct Releases {
    pub(crate) count: u64,
    /// Whether there may be more than `count`: GitHub listed 100, all of them in the period.
    pub(crate) more: bool,
}

/// A repository's archetype, with the figures it comes from (Table 4-6), in its order.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub(crate) enum RepositoryArchetype {
    /// It has `contributors` contributors.
    OpenSourceHero { contributors: u64 },
    /// It published `releases` releases in the last 52 weeks, or more if `more`.
    Shipmaster { releases: u64, more: bool },
    /// `night` of its `commits` were made from 22:00 to 06:00, in committers' local time.
    NightOwl { night: u64, commits: u64 },
    /// `weekend` of its `commits` in the last 52 weeks were made on Saturdays and Sundays.
    WeekendWarrior { weekend: u64, commits: u64 },
    /// `languages` languages each have 5% or more of its code.
    Polyglot { languages: u64 },
    /// One contributor made `top` of its `commits`, naming no one.
    LoneWolf { top: u64, commits: u64 },
    /// It had commits in `weeks` of the last 52 weeks.
    Machine { weeks: u64 },
    /// `closed` of its `issues` are closed.
    BugHunter { closed: u64, issues: u64 },
    /// `merged` of its `closed` pull requests were merged.
    Reviewer { merged: u64, closed: u64 },
    /// It was created `years` years ago, and has been pushed to lately.
    Guardian { years: u64 },
    /// None of the others holds.
    FreeSpirit,
}

/// An organization's archetype, with the figures it comes from (Table 4-6), in its order.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub(crate) enum OrganizationArchetype {
    /// It created `created` repositories in the last 52 weeks.
    Explorer { created: u64 },
    /// `pushed` of its `repositories` were pushed to in the last 30 days.
    Hive { pushed: u64, repositories: u64 },
    /// Its `repositories` are written mostly in `languages` languages.
    Polyglot { languages: u64, repositories: u64 },
    /// `count` of its `repositories` are written mostly in `language`.
    Specialist {
        language: String,
        count: u64,
        repositories: u64,
    },
    /// Its repositories have `forks` forks.
    Forge { forks: u64 },
    /// Its repositories have `stars` stars.
    Lighthouse { stars: u64 },
    /// It has `repositories` repositories, or more if `truncated` (FR-ORG-08).
    Library { repositories: u64, truncated: bool },
    /// It was created `years` years ago, and a repository of it has been pushed to lately.
    Guardian { years: u64 },
    /// None of the others holds.
    FreeSpirit,
}

/// A score from 0 to 100%, with the figures it comes from (Table 4-7).
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub(crate) enum Score {
    /// `weeks` of the last `of` weeks had commits.
    Consistency { weeks: u64, of: u64 },
    /// `others` of the `commits` of the contributors listed were made by others than the one
    /// with the most, of all its contributors if `whole`, or else of the 10 with the most.
    Collaboration {
        others: u64,
        commits: u64,
        whole: bool,
    },
    /// `closed` of its `issues` are closed.
    Upkeep { closed: u64, issues: u64 },
    /// `pushed` of an organization's `repositories` were pushed to in the last 30 days.
    Activity { pushed: u64, repositories: u64 },
    /// `count` of its `repositories` are written mostly in `language`, its top language.
    Focus {
        language: String,
        count: u64,
        repositories: u64,
    },
}

impl Score {
    /// The score, from 0 to 100, rounded half up.
    pub(crate) fn percent(&self) -> u64 {
        match self {
            Score::Consistency { weeks, of } => percent(*weeks, *of),
            Score::Collaboration {
                others, commits, ..
            } => percent(*others, *commits),
            Score::Upkeep { closed, issues } => percent(*closed, *issues),
            Score::Activity {
                pushed,
                repositories,
            } => percent(*pushed, *repositories),
            Score::Focus {
                count,
                repositories,
                ..
            } => percent(*count, *repositories),
        }
    }
}

/// A resource's personality: its archetype, the others that hold, in their order, and its
/// scores, each only once its figure is known.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub(crate) struct Personality<A> {
    pub(crate) archetype: A,
    pub(crate) also: Vec<A>,
    pub(crate) scores: Vec<Score>,
}

/// How many archetypes a repository may have, The Free Spirit with them, and how many an
/// organization may, as a card numbers them, such as "No. 7 of 11".
pub(crate) const REPOSITORY_ARCHETYPES: u64 = 11;
pub(crate) const ORGANIZATION_ARCHETYPES: u64 = 9;

impl RepositoryArchetype {
    /// Its place in Table 4-6, from 1, The Free Spirit last.
    pub(crate) fn number(&self) -> u64 {
        match self {
            RepositoryArchetype::OpenSourceHero { .. } => 1,
            RepositoryArchetype::Shipmaster { .. } => 2,
            RepositoryArchetype::NightOwl { .. } => 3,
            RepositoryArchetype::WeekendWarrior { .. } => 4,
            RepositoryArchetype::Polyglot { .. } => 5,
            RepositoryArchetype::LoneWolf { .. } => 6,
            RepositoryArchetype::Machine { .. } => 7,
            RepositoryArchetype::BugHunter { .. } => 8,
            RepositoryArchetype::Reviewer { .. } => 9,
            RepositoryArchetype::Guardian { .. } => 10,
            RepositoryArchetype::FreeSpirit => 11,
        }
    }
}

impl OrganizationArchetype {
    /// Its place in Table 4-6, from 1, The Free Spirit last.
    pub(crate) fn number(&self) -> u64 {
        match self {
            OrganizationArchetype::Explorer { .. } => 1,
            OrganizationArchetype::Hive { .. } => 2,
            OrganizationArchetype::Polyglot { .. } => 3,
            OrganizationArchetype::Specialist { .. } => 4,
            OrganizationArchetype::Forge { .. } => 5,
            OrganizationArchetype::Lighthouse { .. } => 6,
            OrganizationArchetype::Library { .. } => 7,
            OrganizationArchetype::Guardian { .. } => 8,
            OrganizationArchetype::FreeSpirit => 9,
        }
    }
}

/// A rule of Table 4-6, or of Table 4-10 for a Developer DNA (§4.24): the archetype it tells of
/// `F`, as of the time it is given, if it holds.
pub(crate) type Rule<F, A> = fn(&F, DateTimeUtc) -> Option<A>;

/// A rule of an organization's, for figures of any lifetime.
type OrganizationRule =
    for<'a> fn(&OrganizationFigures<'a>, DateTimeUtc) -> Option<OrganizationArchetype>;

/// A repository's personality as of `now`, from `figures`.
pub(crate) fn repository(
    figures: &RepositoryFigures,
    now: DateTimeUtc,
) -> Personality<RepositoryArchetype> {
    let held = REPOSITORY_RULES
        .iter()
        .filter_map(|rule| rule(figures, now))
        .collect();
    let mut scores = Vec::new();
    if let Some(weeks) = &figures.weeks
        && !weeks.is_empty()
    {
        scores.push(Score::Consistency {
            weeks: active(weeks),
            of: weeks.len() as u64,
        });
    }
    if let Some(contributors) = &figures.contributors {
        let commits: u64 = contributors.commits.iter().sum();
        let top = contributors.commits.iter().copied().max().unwrap_or(0);
        if commits >= MIN_COMMITS {
            scores.push(Score::Collaboration {
                others: commits - top,
                commits,
                whole: contributors.whole(),
            });
        }
    }
    if let Some(issues) = figures.issues.filter(enough_issues) {
        scores.push(Score::Upkeep {
            closed: issues.closed,
            issues: issues.open + issues.closed,
        });
    }
    personality(held, RepositoryArchetype::FreeSpirit, scores)
}

/// What an organization's dashboard has read of it.
pub(crate) struct OrganizationFigures<'a> {
    pub(crate) created_at: Option<DateTimeUtc>,
    /// Its repositories as its dashboard read them, those pushed to last first (FR-ORG-08).
    pub(crate) list: &'a List,
}

impl OrganizationFigures<'_> {
    /// Its repositories, as the stat cards count them.
    fn repositories(&self) -> impl Iterator<Item = &Value> {
        self.list.items.iter().filter(|item| item.is_object())
    }

    /// Its repositories as its repository table lists them (FR-ORG-03), of which shares are
    /// told.
    fn rows(&self) -> Vec<&Value> {
        self.list
            .items
            .iter()
            .filter(|item| repository_name(item).is_some())
            .collect()
    }

    /// Its rows, if a share of them is worth telling: of 4 or more, and of all of them
    /// (FR-ORG-08).
    fn shareable(&self) -> Option<Vec<&Value>> {
        let rows = self.rows();
        (!self.list.truncated && rows.len() >= MIN_REPOSITORIES).then_some(rows)
    }

    /// The sum of the repositories' `key`, such as `stargazers_count`.
    fn sum(&self, key: &str) -> u64 {
        self.repositories().fold(0, |sum, repository| {
            sum.saturating_add(repository.get(key).and_then(Value::as_u64).unwrap_or(0))
        })
    }
}

/// An organization's personality as of `now`, from `figures`.
pub(crate) fn organization(
    figures: &OrganizationFigures,
    now: DateTimeUtc,
) -> Personality<OrganizationArchetype> {
    let held = ORGANIZATION_RULES
        .iter()
        .filter_map(|rule| rule(figures, now))
        .collect();
    let mut scores = Vec::new();
    if let Some(rows) = figures.shareable() {
        let (pushed, of) = recently_pushed(&rows, now);
        if of > 0 {
            scores.push(Score::Activity {
                pushed,
                repositories: of,
            });
        }
        if let Some((language, count)) = language_counts(rows.iter().copied()).first() {
            scores.push(Score::Focus {
                language: (*language).to_owned(),
                count: *count as u64,
                repositories: rows.len() as u64,
            });
        }
    }
    personality(held, OrganizationArchetype::FreeSpirit, scores)
}

fn personality<A>(mut held: Vec<A>, none: A, scores: Vec<Score>) -> Personality<A> {
    let archetype = match held.is_empty() {
        true => none,
        false => held.remove(0),
    };
    Personality {
        archetype,
        also: held,
        scores,
    }
}

const REPOSITORY_RULES: [Rule<RepositoryFigures, RepositoryArchetype>; 10] = [
    // The Open Source Hero: 100 or more contributors.
    |figures, _| {
        let contributors = figures.contributors.as_ref()?.count?;
        (contributors >= HERO_CONTRIBUTORS)
            .then_some(RepositoryArchetype::OpenSourceHero { contributors })
    },
    // The Shipmaster: 12 or more releases in the last 52 weeks.
    |figures, _| {
        let Releases { count, more } = figures.releases?;
        (count >= SHIPMASTER_RELEASES).then_some(RepositoryArchetype::Shipmaster {
            releases: count,
            more,
        })
    },
    // The Night Owl: 30% or more of 20 or more commits from 22:00 to 06:00.
    |figures, _| {
        let (night, commits) = night(figures.hours.as_ref()?);
        (commits >= MIN_COMMITS && night * 10 >= commits * 3)
            .then_some(RepositoryArchetype::NightOwl { night, commits })
    },
    // The Weekend Warrior: 40% or more of 20 or more commits on Saturdays and Sundays.
    |figures, _| {
        let (weekend, commits) = weekend(figures.weekdays.as_ref()?);
        (commits >= MIN_COMMITS && weekend * 5 >= commits * 2)
            .then_some(RepositoryArchetype::WeekendWarrior { weekend, commits })
    },
    // The Polyglot: 5 or more languages with 5% or more of the code each.
    |figures, _| {
        let languages = figures.languages.as_ref()?;
        let many = languages
            .named
            .iter()
            .take(LANGUAGES)
            .filter(|bytes| languages.total > 0 && **bytes * 20 >= languages.total)
            .count();
        (many >= POLYGLOT_LANGUAGES).then_some(RepositoryArchetype::Polyglot {
            languages: many as u64,
        })
    },
    // The Lone Wolf: one contributor made 90% or more of 20 or more commits, of all of them.
    |figures, _| {
        let contributors = figures.contributors.as_ref().filter(|it| it.whole())?;
        let commits: u64 = contributors.commits.iter().sum();
        let top = contributors.commits.iter().copied().max()?;
        (commits >= MIN_COMMITS && top * 10 >= commits * 9)
            .then_some(RepositoryArchetype::LoneWolf { top, commits })
    },
    // The Machine: commits in 48 or more of the last 52 weeks.
    |figures, _| {
        let weeks = active(figures.weeks.as_ref()?);
        (weeks >= MACHINE_WEEKS).then_some(RepositoryArchetype::Machine { weeks })
    },
    // The Bug Hunter: 90% or more of 20 or more issues closed.
    |figures, _| {
        let Issues { open, closed } = figures.issues.filter(enough_issues)?;
        let issues = open + closed;
        (closed * 10 >= issues * 9).then_some(RepositoryArchetype::BugHunter { closed, issues })
    },
    // The Reviewer: 80% or more of 20 or more closed pull requests merged.
    |figures, _| {
        let Pulls { merged, closed } = figures.pulls?;
        let closed = merged + closed;
        (closed >= MIN_ISSUES && merged * 5 >= closed * 4)
            .then_some(RepositoryArchetype::Reviewer { merged, closed })
    },
    // The Guardian: not archived, created 5 years ago or more, and pushed to in the last 30
    // days.
    |figures, now| {
        let years = years(figures.created_at?, now)?;
        let recent = now - figures.pushed_at? < TimeDelta::days(RECENT_DAYS);
        (!figures.archived && recent).then_some(RepositoryArchetype::Guardian { years })
    },
];

const ORGANIZATION_RULES: [OrganizationRule; 8] = [
    // The Explorer: 10 or more repositories created in the last 52 weeks.
    |figures, now| {
        let created = figures
            .rows()
            .iter()
            .filter_map(|row| time(row, "created_at"))
            .filter(|created| now - *created < TimeDelta::days(WEEKS_DAYS))
            .count() as u64;
        (created >= EXPLORER_CREATED).then_some(OrganizationArchetype::Explorer { created })
    },
    // The Hive: half or more of 4 or more repositories pushed to in the last 30 days.
    |figures, now| {
        let (pushed, repositories) = recently_pushed(&figures.shareable()?, now);
        (repositories > 0 && pushed * 2 >= repositories).then_some(OrganizationArchetype::Hive {
            pushed,
            repositories,
        })
    },
    // The Polyglot: 5 or more primary languages among 4 or more repositories.
    |figures, _| {
        let rows = figures.shareable()?;
        let languages = language_counts(rows.iter().copied()).len();
        (languages >= ORGANIZATION_LANGUAGES).then_some(OrganizationArchetype::Polyglot {
            languages: languages as u64,
            repositories: rows.len() as u64,
        })
    },
    // The Specialist: half or more of 4 or more repositories mostly in one language; of
    // languages of as many, the first by name.
    |figures, _| {
        let rows = figures.shareable()?;
        let (language, count) = *language_counts(rows.iter().copied()).first()?;
        (count * 2 >= rows.len()).then(|| OrganizationArchetype::Specialist {
            language: language.to_owned(),
            count: count as u64,
            repositories: rows.len() as u64,
        })
    },
    // The Forge: 1,000 forks or more across its repositories.
    |figures, _| {
        let forks = figures.sum("forks_count");
        (forks >= FORGE_FORKS).then_some(OrganizationArchetype::Forge { forks })
    },
    // The Lighthouse: 1,000 stars or more across its repositories.
    |figures, _| {
        let stars = figures.sum("stargazers_count");
        (stars >= LIGHTHOUSE_STARS).then_some(OrganizationArchetype::Lighthouse { stars })
    },
    // The Library: 100 repositories or more.
    |figures, _| {
        let repositories = figures.repositories().count() as u64;
        (repositories >= LIBRARY_REPOSITORIES).then_some(OrganizationArchetype::Library {
            repositories,
            truncated: figures.list.truncated,
        })
    },
    // The Guardian: created 5 years ago or more, with a repository pushed to in the last 30
    // days.
    |figures, now| {
        let years = years(figures.created_at?, now)?;
        let (pushed, _) = recently_pushed(&figures.rows(), now);
        (pushed > 0).then_some(OrganizationArchetype::Guardian { years })
    },
];

/// The commits that `hours` of a punch card counts from 22:00 to 06:00, and in all.
pub(crate) fn night(hours: &[[u64; 24]; 7]) -> (u64, u64) {
    let commits = hours.iter().flatten().sum();
    let night = hours
        .iter()
        .map(|day| NIGHT.iter().map(|hour| day[*hour]).sum::<u64>())
        .sum();
    (night, commits)
}

/// The commits of `weekdays`, Sunday first, on Saturdays and Sundays, and in all.
pub(crate) fn weekend(weekdays: &[u64; 7]) -> (u64, u64) {
    (
        weekdays[0].saturating_add(weekdays[6]),
        weekdays.iter().sum(),
    )
}

/// How many of `weeks` had commits.
fn active(weeks: &[u64]) -> u64 {
    weeks.iter().filter(|commits| **commits > 0).count() as u64
}

fn enough_issues(issues: &Issues) -> bool {
    issues.open + issues.closed >= MIN_ISSUES
}

/// How many whole years before `now` a resource was `created`, if 5 or more.
pub(crate) fn years(created: DateTimeUtc, now: DateTimeUtc) -> Option<u64> {
    let days = (now - created).num_days();
    (days >= GUARDIAN_YEARS * YEAR_DAYS).then_some((days / YEAR_DAYS) as u64)
}

/// How many of `rows` were pushed to in the 30 days before `now`, and of how many GitHub
/// tells when they were, as the last-push chart counts them (FR-ORG-06).
fn recently_pushed(rows: &[&Value], now: DateTimeUtc) -> (u64, u64) {
    let pushes: Vec<DateTimeUtc> = rows
        .iter()
        .filter_map(|row| time(row, "pushed_at"))
        .collect();
    let recent = pushes
        .iter()
        .filter(|pushed| now - **pushed < TimeDelta::days(RECENT_DAYS))
        .count();
    (recent as u64, pushes.len() as u64)
}

/// The time of `data`'s member `key`, if it tells one.
fn time(data: &Value, key: &str) -> Option<DateTimeUtc> {
    text(data, key)?.parse().ok()
}

/// `part` of `whole` as a percent from 0 to 100, rounded half up, as the browser rounds it.
pub(crate) fn percent(part: u64, whole: u64) -> u64 {
    match whole {
        0 => 0,
        whole => (part.saturating_mul(200).saturating_add(whole)) / whole.saturating_mul(2),
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    /// 8 December 2026, at noon UTC.
    fn now() -> DateTimeUtc {
        "2026-12-08T12:00:00Z".parse().unwrap()
    }

    fn days_ago(days: i64) -> DateTimeUtc {
        now() - TimeDelta::days(days)
    }

    fn archetype(figures: &RepositoryFigures) -> RepositoryArchetype {
        repository(figures, now()).archetype
    }

    fn contributors(commits: &[u64], count: Option<u64>) -> Option<Contributors> {
        Some(Contributors {
            commits: commits.to_vec(),
            count,
        })
    }

    #[test]
    fn a_repository_without_figures_is_a_free_spirit_with_no_scores() {
        let personality = repository(&RepositoryFigures::default(), now());
        assert_eq!(personality.archetype, RepositoryArchetype::FreeSpirit);
        assert!(personality.also.is_empty());
        assert!(personality.scores.is_empty());
    }

    #[test]
    fn each_repository_archetype_holds_from_its_threshold() {
        let hero = |count| RepositoryFigures {
            contributors: contributors(&[50, 40], Some(count)),
            ..Default::default()
        };
        assert_eq!(
            archetype(&hero(100)),
            RepositoryArchetype::OpenSourceHero { contributors: 100 }
        );
        assert_eq!(archetype(&hero(99)), RepositoryArchetype::FreeSpirit);

        let shipmaster = |count, more| RepositoryFigures {
            releases: Some(Releases { count, more }),
            ..Default::default()
        };
        assert_eq!(
            archetype(&shipmaster(100, true)),
            RepositoryArchetype::Shipmaster {
                releases: 100,
                more: true
            }
        );
        assert_eq!(
            archetype(&shipmaster(11, false)),
            RepositoryArchetype::FreeSpirit
        );

        // 30% of 20 or more, from 22:00 to 06:00.
        let night_owl = |night: u64, day: u64| {
            let mut hours = [[0; 24]; 7];
            hours[3][23] = night;
            hours[3][12] = day;
            RepositoryFigures {
                hours: Some(hours),
                ..Default::default()
            }
        };
        assert_eq!(
            archetype(&night_owl(6, 14)),
            RepositoryArchetype::NightOwl {
                night: 6,
                commits: 20
            }
        );
        assert_eq!(
            archetype(&night_owl(5, 15)),
            RepositoryArchetype::FreeSpirit
        );
        assert_eq!(
            archetype(&night_owl(19, 0)),
            RepositoryArchetype::FreeSpirit
        );
        // 06:00 is morning.
        let mut morning = [[0; 24]; 7];
        morning[1][6] = 40;
        let figures = RepositoryFigures {
            hours: Some(morning),
            ..Default::default()
        };
        assert_eq!(archetype(&figures), RepositoryArchetype::FreeSpirit);

        let weekend = |days| RepositoryFigures {
            weekdays: Some(days),
            ..Default::default()
        };
        assert_eq!(
            archetype(&weekend([4, 3, 3, 3, 3, 0, 4])),
            RepositoryArchetype::WeekendWarrior {
                weekend: 8,
                commits: 20
            }
        );
        assert_eq!(
            archetype(&weekend([4, 3, 3, 3, 3, 1, 3])),
            RepositoryArchetype::FreeSpirit
        );

        // 5% each, of the languages that the chart names.
        let polyglot = |named: &[u64]| RepositoryFigures {
            languages: Some(Languages {
                named: named.to_vec(),
                total: 100,
            }),
            ..Default::default()
        };
        assert_eq!(
            archetype(&polyglot(&[60, 20, 5, 5, 5, 5])),
            RepositoryArchetype::Polyglot { languages: 6 }
        );
        assert_eq!(
            archetype(&polyglot(&[60, 20, 10, 5, 4, 1])),
            RepositoryArchetype::FreeSpirit
        );

        // 90% by one, of 20 or more commits, when all contributors are listed.
        let lone = |commits: &[u64], count| RepositoryFigures {
            contributors: contributors(commits, count),
            ..Default::default()
        };
        assert_eq!(
            archetype(&lone(&[18, 2], Some(2))),
            RepositoryArchetype::LoneWolf {
                top: 18,
                commits: 20
            }
        );
        assert_eq!(
            archetype(&lone(&[20], Some(1))),
            RepositoryArchetype::LoneWolf {
                top: 20,
                commits: 20
            }
        );
        assert_eq!(
            archetype(&lone(&[17, 3], Some(2))),
            RepositoryArchetype::FreeSpirit
        );
        assert_eq!(
            archetype(&lone(&[19], Some(1))),
            RepositoryArchetype::FreeSpirit
        );
        // Not when more are not listed, or GitHub does not say how many.
        assert_eq!(
            archetype(&lone(&[900, 1], Some(11))),
            RepositoryArchetype::FreeSpirit
        );
        assert_eq!(
            archetype(&lone(&[900, 1], None)),
            RepositoryArchetype::FreeSpirit
        );

        let machine = |active: usize| {
            let mut weeks = vec![0; 52];
            weeks[..active].fill(3);
            RepositoryFigures {
                weeks: Some(weeks),
                ..Default::default()
            }
        };
        assert_eq!(
            archetype(&machine(48)),
            RepositoryArchetype::Machine { weeks: 48 }
        );
        assert_eq!(archetype(&machine(47)), RepositoryArchetype::FreeSpirit);

        let bugs = |open, closed| RepositoryFigures {
            issues: Some(Issues { open, closed }),
            ..Default::default()
        };
        assert_eq!(
            archetype(&bugs(2, 18)),
            RepositoryArchetype::BugHunter {
                closed: 18,
                issues: 20
            }
        );
        assert_eq!(archetype(&bugs(3, 17)), RepositoryArchetype::FreeSpirit);
        assert_eq!(archetype(&bugs(0, 19)), RepositoryArchetype::FreeSpirit);

        let reviews = |merged, closed| RepositoryFigures {
            pulls: Some(Pulls { merged, closed }),
            ..Default::default()
        };
        assert_eq!(
            archetype(&reviews(16, 4)),
            RepositoryArchetype::Reviewer {
                merged: 16,
                closed: 20
            }
        );
        assert_eq!(archetype(&reviews(15, 5)), RepositoryArchetype::FreeSpirit);
        assert_eq!(archetype(&reviews(19, 0)), RepositoryArchetype::FreeSpirit);

        let guardian = |created, pushed, archived| RepositoryFigures {
            archived,
            created_at: Some(days_ago(created)),
            pushed_at: Some(days_ago(pushed)),
            ..Default::default()
        };
        assert_eq!(
            archetype(&guardian(5 * 365, 29, false)),
            RepositoryArchetype::Guardian { years: 5 }
        );
        assert_eq!(
            archetype(&guardian(9 * 365 + 200, 0, false)),
            RepositoryArchetype::Guardian { years: 9 }
        );
        assert_eq!(
            archetype(&guardian(5 * 365 - 1, 0, false)),
            RepositoryArchetype::FreeSpirit
        );
        assert_eq!(
            archetype(&guardian(5 * 365, 30, false)),
            RepositoryArchetype::FreeSpirit
        );
        assert_eq!(
            archetype(&guardian(5 * 365, 0, true)),
            RepositoryArchetype::FreeSpirit
        );
    }

    #[test]
    fn the_first_archetype_that_holds_wins_and_the_others_follow() {
        let figures = RepositoryFigures {
            archived: false,
            created_at: Some(days_ago(8 * 365)),
            pushed_at: Some(days_ago(1)),
            weeks: Some(vec![5; 52]),
            issues: Some(Issues {
                open: 1,
                closed: 99,
            }),
            releases: Some(Releases {
                count: 14,
                more: false,
            }),
            ..Default::default()
        };
        let personality = repository(&figures, now());
        assert_eq!(
            personality.archetype,
            RepositoryArchetype::Shipmaster {
                releases: 14,
                more: false
            }
        );
        assert_eq!(
            personality.also,
            vec![
                RepositoryArchetype::Machine { weeks: 52 },
                RepositoryArchetype::BugHunter {
                    closed: 99,
                    issues: 100
                },
                RepositoryArchetype::Guardian { years: 8 },
            ]
        );
    }

    #[test]
    fn a_repository_is_scored_on_what_is_known() {
        let mut weeks = vec![0; 52];
        weeks[..46].fill(2);
        let figures = RepositoryFigures {
            weeks: Some(weeks),
            contributors: contributors(&[60, 30, 10], Some(42)),
            issues: Some(Issues {
                open: 8,
                closed: 92,
            }),
            ..Default::default()
        };
        assert_eq!(
            repository(&figures, now()).scores,
            vec![
                Score::Consistency { weeks: 46, of: 52 },
                Score::Collaboration {
                    others: 40,
                    commits: 100,
                    whole: false
                },
                Score::Upkeep {
                    closed: 92,
                    issues: 100
                },
            ]
        );
        assert_eq!(Score::Consistency { weeks: 46, of: 52 }.percent(), 88);

        // Too few commits or issues to score.
        let few = RepositoryFigures {
            weeks: Some(Vec::new()),
            contributors: contributors(&[10, 9], Some(2)),
            issues: Some(Issues {
                open: 1,
                closed: 18,
            }),
            ..Default::default()
        };
        assert!(repository(&few, now()).scores.is_empty());
    }

    #[test]
    fn percents_are_rounded_half_up() {
        assert_eq!(percent(1, 8), 13);
        assert_eq!(percent(1, 3), 33);
        assert_eq!(percent(2, 3), 67);
        assert_eq!(percent(0, 0), 0);
        assert_eq!(percent(52, 52), 100);
    }

    /// An organization's repository, named `name`, with `fields`.
    fn row(name: &str, fields: Value) -> Value {
        let mut row = json!({ "name": name });
        row.as_object_mut()
            .unwrap()
            .extend(fields.as_object().unwrap().clone());
        row
    }

    fn at(days: i64) -> String {
        days_ago(days).to_rfc3339()
    }

    fn of_organization(
        rows: Vec<Value>,
        truncated: bool,
        created: Option<i64>,
    ) -> Personality<OrganizationArchetype> {
        let list = List {
            items: rows,
            truncated,
        };
        let figures = OrganizationFigures {
            created_at: created.map(days_ago),
            list: &list,
        };
        organization(&figures, now())
    }

    #[test]
    fn each_organization_archetype_holds_from_its_threshold() {
        let made = |count: usize, days: i64| -> Vec<Value> {
            (0..count)
                .map(|n| row(&format!("r{n}"), json!({ "created_at": at(days) })))
                .collect()
        };
        assert_eq!(
            of_organization(made(10, 363), true, None).archetype,
            OrganizationArchetype::Explorer { created: 10 }
        );
        assert_eq!(
            of_organization(made(10, 364), false, None).archetype,
            OrganizationArchetype::FreeSpirit
        );

        let pushed = |recent: usize, old: usize| -> Vec<Value> {
            (0..recent)
                .map(|n| row(&format!("new{n}"), json!({ "pushed_at": at(29) })))
                .chain((0..old).map(|n| row(&format!("old{n}"), json!({ "pushed_at": at(30) }))))
                .collect()
        };
        assert_eq!(
            of_organization(pushed(2, 2), false, None).archetype,
            OrganizationArchetype::Hive {
                pushed: 2,
                repositories: 4
            }
        );
        assert_eq!(
            of_organization(pushed(1, 3), false, None).archetype,
            OrganizationArchetype::FreeSpirit
        );
        // Not of a list cut short, nor of fewer than 4.
        assert_eq!(
            of_organization(pushed(4, 0), true, None).archetype,
            OrganizationArchetype::FreeSpirit
        );
        assert_eq!(
            of_organization(pushed(3, 0), false, None).archetype,
            OrganizationArchetype::FreeSpirit
        );

        let languages = |languages: &[&str]| -> Vec<Value> {
            languages
                .iter()
                .enumerate()
                .map(|(n, language)| row(&format!("r{n}"), json!({ "language": language })))
                .collect()
        };
        assert_eq!(
            of_organization(languages(&["Go", "Rust", "C", "Java", "Lua"]), false, None).archetype,
            OrganizationArchetype::Polyglot {
                languages: 5,
                repositories: 5
            }
        );
        assert_eq!(
            of_organization(languages(&["Rust", "Go", "Rust", "Go"]), false, None).archetype,
            OrganizationArchetype::Specialist {
                language: "Go".into(),
                count: 2,
                repositories: 4
            }
        );
        assert_eq!(
            of_organization(languages(&["Rust", "Go", "C", "Rust", "Lua"]), false, None).archetype,
            OrganizationArchetype::FreeSpirit
        );

        let starred = |key: &str, each: u64| -> Vec<Value> {
            (0..4)
                .map(|n| row(&format!("r{n}"), json!({ key: each })))
                .collect()
        };
        assert_eq!(
            of_organization(starred("forks_count", 250), false, None).archetype,
            OrganizationArchetype::Forge { forks: 1_000 }
        );
        assert_eq!(
            of_organization(starred("stargazers_count", 250), true, None).archetype,
            OrganizationArchetype::Lighthouse { stars: 1_000 }
        );
        assert_eq!(
            of_organization(starred("stargazers_count", 249), false, None).archetype,
            OrganizationArchetype::FreeSpirit
        );

        let many: Vec<Value> = (0..100).map(|n| row(&format!("r{n}"), json!({}))).collect();
        assert_eq!(
            of_organization(many, true, None).archetype,
            OrganizationArchetype::Library {
                repositories: 100,
                truncated: true
            }
        );

        let one = vec![row("r", json!({ "pushed_at": at(3) }))];
        assert_eq!(
            of_organization(one.clone(), false, Some(6 * 365)).archetype,
            OrganizationArchetype::Guardian { years: 6 }
        );
        assert_eq!(
            of_organization(one, false, Some(4 * 365)).archetype,
            OrganizationArchetype::FreeSpirit
        );
    }

    #[test]
    fn an_organization_is_scored_on_all_its_repositories() {
        let rows = vec![
            row("a", json!({ "language": "Rust", "pushed_at": at(1) })),
            row("b", json!({ "language": "Rust", "pushed_at": at(100) })),
            row("c", json!({ "language": "Go", "pushed_at": at(2) })),
            row("d", json!({ "pushed_at": at(400) })),
        ];
        assert_eq!(
            of_organization(rows.clone(), false, None).scores,
            vec![
                Score::Activity {
                    pushed: 2,
                    repositories: 4
                },
                Score::Focus {
                    language: "Rust".into(),
                    count: 2,
                    repositories: 4
                },
            ]
        );
        assert!(of_organization(rows, true, None).scores.is_empty());
    }
}
