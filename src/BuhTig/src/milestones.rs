//! Milestones (SRS §4.17): a resource's anniversaries, the round figures it passed, and its
//! milestone releases, which its dashboard calls out (FR-STRK-07 to FR-STRK-09) and its
//! milestone card celebrates (FR-SHARE-17), from what the cache holds anyway, so that they
//! cost GitHub nothing.
//!
//! Anniversaries and releases carry their own dates. Stars, forks, contributors and an
//! organization's repositories do not: GitHub tells how many there are, not when there came
//! to be so many. So the cache keeps, with each entry that holds such a figure, the highest
//! round number that a fetch saw the figure pass, and when, as [`Passed`] (FR-STRK-08). A
//! figure is seen to pass a round number only if an earlier fetch of the same entry saw it
//! below: the first fetch of a repository with 12,000 stars sees none passed.
//!
//! The UI tells them by the same rules (`src/app/milestones/milestones.ts`), so that the
//! dashboard's callouts and the card never disagree.

use std::collections::BTreeMap;

use sea_orm::entity::prelude::DateTimeUtc;
use sea_orm::sea_query::prelude::chrono::{DateTime, Datelike, NaiveDate, SecondsFormat};
use serde_json::{Map, Value, json};

/// How many days a milestone stays recent, the day itself the first of them: the dashboard
/// calls it out, and Share offers its card, for as long (FR-STRK-09).
pub const RECENT_DAYS: i64 = 30;

/// A figure whose round numbers passed are kept (FR-STRK-08).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub enum Figure {
    /// An organization's public repositories, as its dashboard counts them.
    Repositories,
    /// A repository's stars, or an organization's in all.
    Stars,
    Forks,
    Contributors,
}

impl Figure {
    const ALL: [Figure; 4] = [
        Figure::Repositories,
        Figure::Stars,
        Figure::Forks,
        Figure::Contributors,
    ];

    /// Its name, in what the cache keeps and in what the UI is told.
    pub fn name(self) -> &'static str {
        match self {
            Figure::Repositories => "repositories",
            Figure::Stars => "stars",
            Figure::Forks => "forks",
            Figure::Contributors => "contributors",
        }
    }

    fn named(name: &str) -> Option<Figure> {
        Figure::ALL.into_iter().find(|figure| figure.name() == name)
    }

    /// The least round number that counts: 10 of what a project has few of, and 100 of the
    /// rest.
    fn least(self) -> u64 {
        match self {
            Figure::Repositories | Figure::Contributors => 10,
            Figure::Stars | Figure::Forks => 100,
        }
    }
}

/// A round number that a figure passed, and when a fetch first saw it past.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct Crossing {
    pub round: u64,
    pub at: DateTimeUtc,
}

/// The round numbers that the figures of a cache entry passed: of each, the highest, and
/// when a fetch first saw it past (FR-STRK-08). It is kept with the entry, as
/// `{"stars": {"round": 1000, "at": "2026-12-02T10:00:00.000Z"}}`, and the UI is told it so.
#[derive(Clone, Debug, Default, PartialEq, Eq, Hash)]
pub struct Passed(BTreeMap<Figure, Crossing>);

impl Passed {
    /// What `value` keeps, as [`Passed::value`] writes it, leaving out what it cannot read.
    pub fn read(value: Option<&Value>) -> Passed {
        let Some(Value::Object(object)) = value else {
            return Passed::default();
        };
        let crossings = object.iter().filter_map(|(name, crossing)| {
            let figure = Figure::named(name)?;
            let round = crossing.get("round")?.as_u64()?;
            let at = DateTime::parse_from_rfc3339(crossing.get("at")?.as_str()?).ok()?;
            Some((
                figure,
                Crossing {
                    round,
                    at: at.to_utc(),
                },
            ))
        });
        Passed(crossings.collect())
    }

    /// How it is kept, and how the UI is told it: `None` if no round number was passed.
    pub fn value(&self) -> Option<Value> {
        if self.0.is_empty() {
            return None;
        }
        let object: Map<String, Value> = self
            .0
            .iter()
            .map(|(figure, crossing)| {
                let at = crossing.at.to_rfc3339_opts(SecondsFormat::Millis, true);
                let crossing = json!({ "round": crossing.round, "at": at });
                (figure.name().to_owned(), crossing)
            })
            .collect();
        Some(Value::Object(object))
    }

    /// What the UI is told: `{}` if no round number was passed.
    pub fn answer(&self) -> Value {
        self.value().unwrap_or_else(|| json!({}))
    }

    /// Both, of each figure the higher round number passed, as of a repository's
    /// contributors, which its list and its count both tell.
    pub fn merged(mut self, other: &Passed) -> Passed {
        for (figure, crossing) in &other.0 {
            let kept = self.0.entry(*figure).or_insert(*crossing);
            if crossing.round > kept.round {
                *kept = *crossing;
            }
        }
        self
    }

    pub fn get(&self, figure: Figure) -> Option<Crossing> {
        self.0.get(&figure).copied()
    }
}

/// How the cache read an entry whose figures may pass round numbers.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Read {
    One,
    List,
    Count,
}

/// The figures of `data`, cached for the GitHub path of `segments` as `read` reads it, whose
/// round numbers passed are kept (FR-STRK-08):
///
/// - of a repository, `/repos/{owner}/{repo}`, its stars and forks;
/// - of a repository's contributors, `/repos/{owner}/{repo}/contributors`, how many there are,
///   counted, or listed if the list is whole;
/// - of an organization's repositories, `/orgs/{org}/repos`, how many there are and their
///   stars in all, as its dashboard counts them (FR-ORG-02), if the list is whole: unless it
///   lists them all, its figures cover those pushed to last, not the organization (FR-ORG-08).
///
/// Nothing of any other entry. A list is stored as `{"items": […], "truncated": false}`, and
/// a count as `{"count": 12}`.
pub fn figures(read: Read, segments: &[&str], data: &Value) -> Vec<(Figure, u64)> {
    let count = |key: &str| data.get(key).and_then(Value::as_u64);
    let whole = || {
        let items = data.get("items")?.as_array()?;
        (data.get("truncated")? == &Value::Bool(false)).then_some(items)
    };
    let listed = |items: &Vec<Value>| u64::try_from(items.len()).unwrap_or(u64::MAX);
    let mut figures = Vec::new();
    match (read, segments) {
        (Read::One, ["repos", _, _]) => {
            figures.extend(count("stargazers_count").map(|n| (Figure::Stars, n)));
            figures.extend(count("forks_count").map(|n| (Figure::Forks, n)));
        }
        (Read::Count, ["repos", _, _, "contributors"]) => {
            figures.extend(count("count").map(|n| (Figure::Contributors, n)));
        }
        (Read::List, ["repos", _, _, "contributors"]) => {
            figures.extend(whole().map(|items| (Figure::Contributors, listed(items))));
        }
        (Read::List, ["orgs", _, "repos"]) => {
            if let Some(items) = whole() {
                // As `organizations::figures` counts them.
                let repositories: Vec<&Value> =
                    items.iter().filter(|item| item.is_object()).collect();
                let stars = repositories.iter().fold(0u64, |sum, repository| {
                    let stars = repository.get("stargazers_count").and_then(Value::as_u64);
                    sum.saturating_add(stars.unwrap_or(0))
                });
                let count = u64::try_from(repositories.len()).unwrap_or(u64::MAX);
                figures.push((Figure::Repositories, count));
                figures.push((Figure::Stars, stars));
            }
        }
        _ => {}
    }
    figures
}

/// What an entry keeps of the round numbers passed, fetched anew at `now` with the figures
/// `after`, where it had the figures `before` and kept `kept`: of each figure, the highest
/// round number that it reaches now, if the figure was below it before, and above the one
/// kept, if any, so that a figure that goes down and up again past the same number is not
/// seen to pass it twice. What it does not pass anew stays as it was kept.
pub fn passed(
    before: &[(Figure, u64)],
    after: &[(Figure, u64)],
    kept: Passed,
    now: DateTimeUtc,
) -> Passed {
    let mut passed = kept;
    for &(figure, now_figure) in after {
        let Some(&(_, was)) = before.iter().find(|(known, _)| *known == figure) else {
            continue;
        };
        let Some(round) = round_at_or_below(now_figure, figure.least()) else {
            continue;
        };
        let higher = passed.get(figure).is_none_or(|kept| round > kept.round);
        if was < round && higher {
            passed.0.insert(figure, Crossing { round, at: now });
        }
    }
    passed
}

/// The highest round number that is `n` at most and `least` at least, if any: 1 or 5 times a
/// power of ten, as 100, 500, 1,000 or 5,000.
pub fn round_at_or_below(n: u64, least: u64) -> Option<u64> {
    let mut highest = None;
    let mut power: u64 = 1;
    loop {
        for round in [Some(power), power.checked_mul(5)] {
            match round {
                Some(round) if round <= n => {
                    if round >= least {
                        highest = Some(round);
                    }
                }
                _ => return highest,
            }
        }
        match power.checked_mul(10) {
            Some(next) => power = next,
            None => return highest,
        }
    }
}

/// Whether the `number`th release is a milestone (FR-STRK-04): 10, 25 or 50, or as many
/// times 10, 100 and so on, as the UI tells it (`src/app/streaks/streaks.ts`).
pub fn is_release_milestone(number: u64) -> bool {
    // 10, 100 and so on, each a multiple of 10, so that half of it is whole.
    let mut round: u64 = 10;
    while round <= number {
        let two_and_a_half = (round / 2).checked_mul(5);
        if number == round || Some(number) == two_and_a_half || Some(number) == round.checked_mul(5)
        {
            return true;
        }
        let Some(next) = round.checked_mul(10) else {
            return false;
        };
        round = next;
    }
    false
}

/// What a milestone is.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub enum Kind {
    /// The resource turned `years` old (FR-STRK-07).
    Anniversary { years: u32 },
    /// The repository published its `number`th release, tagged `tag` (FR-STRK-04).
    Release { number: u64, tag: String },
    /// A figure passed a round number (FR-STRK-08).
    Passed { figure: Figure, round: u64 },
}

impl Kind {
    /// Of milestones on one day, those that come first: an anniversary, then a release, then
    /// figures passed.
    fn rank(&self) -> u8 {
        match self {
            Kind::Anniversary { .. } => 0,
            Kind::Release { .. } => 1,
            Kind::Passed { figure, .. } => match figure {
                Figure::Repositories => 2,
                Figure::Stars => 3,
                Figure::Forks => 4,
                Figure::Contributors => 5,
            },
        }
    }
}

/// A milestone, on its day in UTC.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct Milestone {
    pub kind: Kind,
    pub day: NaiveDate,
}

impl Milestone {
    /// How the UI is told it, as `src/app/milestones/milestones.ts` reads it:
    /// `{"kind": "anniversary", "years": 10, "day": "2026-12-02"}`,
    /// `{"kind": "release", "number": 100, "tag": "v3.0.0", "day": …}` or
    /// `{"kind": "passed", "figure": "stars", "round": 1000, "day": …}`.
    pub fn value(&self) -> Value {
        let day = self.day.to_string();
        match &self.kind {
            Kind::Anniversary { years } => {
                json!({ "kind": "anniversary", "years": years, "day": day })
            }
            Kind::Release { number, tag } => {
                json!({ "kind": "release", "number": number, "tag": tag, "day": day })
            }
            Kind::Passed { figure, round } => {
                json!({ "kind": "passed", "figure": figure.name(), "round": round, "day": day })
            }
        }
    }
}

/// Whether a milestone on `day` is recent on `today`: on it, or on one of the
/// [`RECENT_DAYS`] that start with it.
pub fn is_recent(day: NaiveDate, today: NaiveDate) -> bool {
    (0..RECENT_DAYS).contains(&(today - day).num_days())
}

/// The anniversary of what was created at `created`, if one is recent on `today`: every
/// whole year from the first, on the month and day it was created, in UTC, and on 1 March in
/// the years without a 29 February (FR-STRK-07).
pub fn anniversary(created: DateTimeUtc, today: NaiveDate) -> Option<Milestone> {
    for year in [today.year(), today.year() - 1] {
        let day = NaiveDate::from_ymd_opt(year, created.month(), created.day())
            .or_else(|| NaiveDate::from_ymd_opt(year, 3, 1))?;
        let years = u32::try_from(year - created.year())
            .ok()
            .filter(|years| *years >= 1);
        if let Some(years) = years
            && is_recent(day, today)
        {
            return Some(Milestone {
                kind: Kind::Anniversary { years },
                day,
            });
        }
    }
    None
}

/// The milestones of a repository that are recent on `today`: its anniversary, if it was
/// created at `created`, the round numbers that its figures `passed`, and those of its
/// `releases` that are milestones, as the releases widget lists them, with their `number`
/// (FR-STRK-04, FR-REPO-08).
pub fn of_repository(
    created: Option<&str>,
    passed: &Passed,
    releases: &[Value],
    today: NaiveDate,
) -> Vec<Milestone> {
    let mut milestones = Vec::new();
    milestones.extend(
        created
            .and_then(timestamp)
            .and_then(|at| anniversary(at, today)),
    );
    for release in releases {
        let number = release.get("number").and_then(Value::as_u64);
        let tag = release.get("tag").and_then(Value::as_str);
        let day = release
            .get("published_at")
            .and_then(Value::as_str)
            .and_then(timestamp)
            .map(|at| at.date_naive());
        if let (Some(number), Some(tag), Some(day)) = (number, tag, day)
            && is_release_milestone(number)
            && is_recent(day, today)
        {
            let tag = tag.to_owned();
            milestones.push(Milestone {
                kind: Kind::Release { number, tag },
                day,
            });
        }
    }
    milestones.extend(passed_milestones(passed, today));
    milestones
}

/// The milestones of an organization that are recent on `today`: its anniversary, if it was
/// created at `created`, and the round numbers that its figures `passed`.
pub fn of_organization(created: Option<&str>, passed: &Passed, today: NaiveDate) -> Vec<Milestone> {
    let mut milestones = Vec::new();
    milestones.extend(
        created
            .and_then(timestamp)
            .and_then(|at| anniversary(at, today)),
    );
    milestones.extend(passed_milestones(passed, today));
    milestones
}

fn passed_milestones(passed: &Passed, today: NaiveDate) -> impl Iterator<Item = Milestone> {
    passed.0.iter().filter_map(move |(figure, crossing)| {
        let day = crossing.at.date_naive();
        is_recent(day, today).then_some(Milestone {
            kind: Kind::Passed {
                figure: *figure,
                round: crossing.round,
            },
            day,
        })
    })
}

/// Of `milestones`, the one that a card celebrates (FR-SHARE-17): the latest, and of those on
/// one day, an anniversary, then a release, then the repositories, stars, forks and
/// contributors passed.
pub fn latest(milestones: Vec<Milestone>) -> Option<Milestone> {
    milestones
        .into_iter()
        .max_by_key(|milestone| (milestone.day, std::cmp::Reverse(milestone.kind.rank())))
}

fn timestamp(text: &str) -> Option<DateTimeUtc> {
    DateTime::parse_from_rfc3339(text)
        .ok()
        .map(|at| at.to_utc())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn day(text: &str) -> NaiveDate {
        text.parse().unwrap()
    }

    fn at(text: &str) -> DateTimeUtc {
        timestamp(text).unwrap()
    }

    #[test]
    fn round_numbers_are_one_and_five_times_a_power_of_ten() {
        assert_eq!(round_at_or_below(99, 100), None);
        assert_eq!(round_at_or_below(100, 100), Some(100));
        assert_eq!(round_at_or_below(499, 100), Some(100));
        assert_eq!(round_at_or_below(500, 100), Some(500));
        assert_eq!(round_at_or_below(12_345, 100), Some(10_000));
        assert_eq!(round_at_or_below(9, 10), None);
        assert_eq!(round_at_or_below(10, 10), Some(10));
        assert_eq!(round_at_or_below(57, 10), Some(50));
        assert_eq!(
            round_at_or_below(u64::MAX, 100),
            Some(10_000_000_000_000_000_000)
        );
    }

    #[test]
    fn release_milestones_are_ten_twenty_five_and_fifty_times_a_power_of_ten() {
        let milestones: Vec<u64> = (1..=1000).filter(|n| is_release_milestone(*n)).collect();
        assert_eq!(milestones, [10, 25, 50, 100, 250, 500, 1000]);
        assert!(!is_release_milestone(0));
        assert!(is_release_milestone(2500));
        assert!(!is_release_milestone(u64::MAX));
    }

    #[test]
    fn figures_are_those_of_repositories_their_contributors_and_organizations() {
        let repository = json!({ "stargazers_count": 1000, "forks_count": 7 });
        assert_eq!(
            figures(Read::One, &["repos", "o", "r"], &repository),
            [(Figure::Stars, 1000), (Figure::Forks, 7)]
        );
        // What is under a repository is no repository.
        assert!(figures(Read::One, &["repos", "o", "r", "languages"], &repository).is_empty());
        let count = json!({ "count": 50 });
        assert_eq!(
            figures(Read::Count, &["repos", "o", "r", "contributors"], &count),
            [(Figure::Contributors, 50)]
        );
        let whole = json!({ "items": [{}, {}], "truncated": false });
        let part = json!({ "items": [{}, {}], "truncated": true });
        let contributors = ["repos", "o", "r", "contributors"];
        assert_eq!(
            figures(Read::List, &contributors, &whole),
            [(Figure::Contributors, 2)]
        );
        assert!(figures(Read::List, &contributors, &part).is_empty());
        let repositories = json!({
            "items": [{ "stargazers_count": 600 }, { "stargazers_count": 400 }, {}],
            "truncated": false,
        });
        assert_eq!(
            figures(Read::List, &["orgs", "o", "repos"], &repositories),
            [(Figure::Repositories, 3), (Figure::Stars, 1000)]
        );
        // Of the most recently pushed alone, its figures are not the organization's.
        let truncated = json!({ "items": [{ "stargazers_count": 600 }], "truncated": true });
        assert!(figures(Read::List, &["orgs", "o", "repos"], &truncated).is_empty());
        assert!(figures(Read::One, &["orgs", "o"], &json!({ "public_repos": 10 })).is_empty());
    }

    #[test]
    fn a_figure_passes_a_round_number_only_once_seen_below_it() {
        let now = at("2026-12-02T10:00:00Z");
        // A first fetch sees none passed.
        let first = passed(&[], &[(Figure::Stars, 12_000)], Passed::default(), now);
        assert_eq!(first, Passed::default());
        // Nor does one that stays below the next.
        let below = passed(
            &[(Figure::Stars, 990)],
            &[(Figure::Stars, 999)],
            Passed::default(),
            now,
        );
        assert_eq!(below, Passed::default());
        // The highest passed counts, when several are at once.
        let past = passed(
            &[(Figure::Stars, 490), (Figure::Forks, 20)],
            &[(Figure::Stars, 1_020), (Figure::Forks, 30)],
            Passed::default(),
            now,
        );
        assert_eq!(
            past.get(Figure::Stars),
            Some(Crossing {
                round: 1000,
                at: now
            })
        );
        assert_eq!(past.get(Figure::Forks), None);
        // Down below it and up again, it is not passed anew, and what was kept stays.
        let later = at("2026-12-20T10:00:00Z");
        let again = passed(
            &[(Figure::Stars, 999), (Figure::Forks, 99)],
            &[(Figure::Stars, 1_001), (Figure::Forks, 100)],
            past.clone(),
            later,
        );
        assert_eq!(again.get(Figure::Stars), past.get(Figure::Stars));
        assert_eq!(
            again.get(Figure::Forks),
            Some(Crossing {
                round: 100,
                at: later
            })
        );
        // A higher one is.
        let higher = passed(
            &[(Figure::Stars, 4_990)],
            &[(Figure::Stars, 5_000)],
            again,
            later,
        );
        assert_eq!(
            higher.get(Figure::Stars),
            Some(Crossing {
                round: 5000,
                at: later
            })
        );
    }

    #[test]
    fn what_is_passed_is_kept_as_json() {
        let now = at("2026-12-02T10:00:00Z");
        let kept = passed(
            &[(Figure::Contributors, 9)],
            &[(Figure::Contributors, 10)],
            Passed::default(),
            now,
        );
        let value = kept.value().unwrap();
        assert_eq!(
            value,
            json!({ "contributors": { "round": 10, "at": "2026-12-02T10:00:00.000Z" } })
        );
        assert_eq!(Passed::read(Some(&value)), kept);
        assert_eq!(Passed::read(None), Passed::default());
        assert_eq!(
            Passed::read(Some(&json!({ "nothing": {} }))),
            Passed::default()
        );
        assert_eq!(Passed::default().value(), None);
        assert_eq!(Passed::default().answer(), json!({}));
        let other = Passed::read(Some(&json!({
            "contributors": { "round": 50, "at": "2026-11-02T10:00:00Z" },
        })));
        assert_eq!(kept.clone().merged(&other), other);
        assert_eq!(other.clone().merged(&kept), other);
    }

    #[test]
    fn anniversaries_are_recent_for_thirty_days() {
        let created = at("2016-12-06T23:30:00Z");
        let years = |milestone: Option<Milestone>| match milestone?.kind {
            Kind::Anniversary { years } => Some(years),
            _ => None,
        };
        assert_eq!(years(anniversary(created, day("2026-12-05"))), None);
        assert_eq!(years(anniversary(created, day("2026-12-06"))), Some(10));
        assert_eq!(years(anniversary(created, day("2027-01-04"))), Some(10));
        assert_eq!(years(anniversary(created, day("2027-01-05"))), None);
        // Not before its first year.
        assert_eq!(years(anniversary(created, day("2016-12-20"))), None);
        // A 29 February falls on 1 March in other years.
        let leap = at("2024-02-29T12:00:00Z");
        assert_eq!(years(anniversary(leap, day("2025-02-28"))), None);
        let milestone = anniversary(leap, day("2025-03-01")).unwrap();
        assert_eq!(milestone.day, day("2025-03-01"));
        assert_eq!(years(anniversary(leap, day("2028-02-29"))), Some(4));
    }

    #[test]
    fn a_repositorys_recent_milestones_are_its_anniversary_releases_and_figures_passed() {
        let today = day("2026-12-06");
        let releases = [
            json!({ "tag": "v3.0.0", "number": 100, "published_at": "2026-12-01T09:00:00Z" }),
            json!({ "tag": "v2.9.0", "number": 99, "published_at": "2026-11-30T09:00:00Z" }),
            // A milestone, but long ago.
            json!({ "tag": "v2.4.0", "number": 50, "published_at": "2026-01-01T09:00:00Z" }),
        ];
        let passed = Passed::read(Some(&json!({
            "stars": { "round": 1000, "at": "2026-12-02T10:00:00Z" },
            "forks": { "round": 100, "at": "2026-10-02T10:00:00Z" },
        })));
        let milestones = of_repository(Some("2016-12-06T08:00:00Z"), &passed, &releases, today);
        assert_eq!(
            milestones,
            [
                Milestone {
                    kind: Kind::Anniversary { years: 10 },
                    day: day("2026-12-06"),
                },
                Milestone {
                    kind: Kind::Release {
                        number: 100,
                        tag: "v3.0.0".to_owned(),
                    },
                    day: day("2026-12-01"),
                },
                Milestone {
                    kind: Kind::Passed {
                        figure: Figure::Stars,
                        round: 1000,
                    },
                    day: day("2026-12-02"),
                },
            ]
        );
        assert_eq!(
            latest(milestones).map(|milestone| milestone.kind),
            Some(Kind::Anniversary { years: 10 })
        );
        assert!(of_repository(None, &Passed::default(), &[], today).is_empty());
    }

    #[test]
    fn of_milestones_on_one_day_an_anniversary_comes_first() {
        let today = day("2026-12-06");
        let passed = Passed::read(Some(&json!({
            "stars": { "round": 10000, "at": "2026-12-06T10:00:00Z" },
            "repositories": { "round": 100, "at": "2026-12-06T23:00:00Z" },
        })));
        let organization = of_organization(Some("2016-12-06T08:00:00Z"), &passed, today);
        assert_eq!(organization.len(), 3);
        assert_eq!(
            latest(organization).map(|milestone| milestone.kind),
            Some(Kind::Anniversary { years: 10 })
        );
        let figures = of_organization(Some("2016-01-01T08:00:00Z"), &passed, today);
        assert_eq!(
            latest(figures).map(|milestone| milestone.kind),
            Some(Kind::Passed {
                figure: Figure::Repositories,
                round: 100,
            })
        );
        assert_eq!(latest(Vec::new()), None);
    }
}
