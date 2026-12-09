//! The repository of the day (FR-EXPL-03), and the line that tells why it is worth a look
//! (FR-EXPL-04).
//!
//! Which repository is the day's is told by a hash of the day and of each name, so that
//! every instance that reads the same rows picks the same one. It is kept once picked, so
//! that what is opened later that day cannot change it ([`super::Explore`]).

use std::collections::HashMap;

use sea_orm::sea_query::prelude::chrono::NaiveDate;
use serde_json::{Value, json};

use super::snapshot::{Release, Row};
use crate::crypto;
use crate::milestones::{Kind, Milestone};

/// How many days a repository of the day is not picked again for, while others may be.
pub(super) const NO_REPEAT_DAYS: i64 = 30;

/// Why a repository is worth a look, the first that holds of those below.
#[derive(Clone, Debug, PartialEq)]
pub(super) enum Reason {
    /// A recent milestone: a milestone release, or a round number passed, before anything
    /// else; or an anniversary, after its commits.
    Milestone(Milestone),
    /// Its latest release, published in the last 30 days.
    Release(Release),
    /// Its commits in the last 4 weeks.
    Commits(u64),
    /// What "Surprise me" would tell of it (FR-PLAY-03), from its commit activity and its
    /// punch card.
    Insight(Value),
    /// Its stars, when nothing else is told.
    Stars(u64),
}

impl Reason {
    /// How the UI is told it,
    ///
    /// ```json
    /// {"kind": "milestone", "milestone": {"kind": "passed", …}}
    /// {"kind": "release", "tag": "v1.0.0", "published_at": …}
    /// {"kind": "commits", "commits": 42}
    /// {"kind": "insight", "insight": {"kind": "night", "share": 0.34}}
    /// {"kind": "stars", "stars": 1234}
    /// ```
    pub(super) fn value(&self) -> Value {
        match self {
            Reason::Milestone(milestone) => {
                json!({ "kind": "milestone", "milestone": milestone.value() })
            }
            Reason::Release(release) => json!({
                "kind": "release",
                "tag": release.tag,
                "published_at": release.published_at,
            }),
            Reason::Commits(commits) => json!({ "kind": "commits", "commits": commits }),
            Reason::Insight(insight) => json!({ "kind": "insight", "insight": insight }),
            Reason::Stars(stars) => json!({ "kind": "stars", "stars": stars }),
        }
    }
}

/// What `row` tells of itself on `today`, the first that holds: a milestone release or a
/// round number passed, a release, commits in the last 4 weeks, or an anniversary. `None` if
/// none does, when what is worth a look must be read apart.
pub(super) fn told(row: &Row, today: NaiveDate) -> Option<Reason> {
    if let Some(milestone) = row.own_milestone() {
        return Some(Reason::Milestone(milestone));
    }
    if let Some(release) = row.recent_release(today) {
        return Some(Reason::Release(release.clone()));
    }
    if let Some(commits) = row.commits.filter(|commits| *commits > 0) {
        return Some(Reason::Commits(commits));
    }
    let anniversary = row
        .milestones
        .iter()
        .find(|milestone| matches!(milestone.kind, Kind::Anniversary { .. }));
    anniversary.cloned().map(Reason::Milestone)
}

/// The repository of `today`, of `rows`, which were not picked on the days `picked`, by
/// their names in lowercase: never a fork nor an archived repository, and one picked in the
/// last 30 days only if all others were, the one picked longest ago. Of the others, those that
/// tell something of themselves first, and of those, the one whose hash of the day and name
/// is the least. `None` if none may be picked.
pub(super) fn choose<'a>(
    today: NaiveDate,
    rows: &'a [Row],
    picked: &HashMap<String, NaiveDate>,
) -> Option<&'a Row> {
    let hash = |row: &Row| {
        let seed = format!("{today} {}", row.name.to_ascii_lowercase());
        crypto::sha256(seed.as_bytes())
    };
    let last_picked = |row: &Row| picked.get(&row.name.to_ascii_lowercase()).copied();
    let eligible: Vec<&Row> = rows
        .iter()
        .filter(|row| !row.fork && !row.archived)
        .collect();
    let fresh: Vec<&Row> = eligible
        .iter()
        .copied()
        .filter(|row| last_picked(row).is_none_or(|day| (today - day).num_days() >= NO_REPEAT_DAYS))
        .collect();
    if fresh.is_empty() {
        return eligible
            .into_iter()
            .min_by_key(|row| (last_picked(row), hash(row)));
    }
    let telling: Vec<&Row> = fresh
        .iter()
        .copied()
        .filter(|row| told(row, today).is_some())
        .collect();
    let pool = if telling.is_empty() { fresh } else { telling };
    pool.into_iter().min_by_key(|row| hash(row))
}

#[cfg(test)]
mod tests {
    use super::super::snapshot::sample;
    use super::*;
    use sea_orm::sea_query::prelude::chrono::Days;

    use crate::milestones::Figure;

    fn day(text: &str) -> NaiveDate {
        text.parse().unwrap()
    }

    fn today() -> NaiveDate {
        day("2026-10-20")
    }

    fn anniversary() -> Milestone {
        Milestone {
            kind: Kind::Anniversary { years: 3 },
            day: day("2026-10-19"),
        }
    }

    fn passed() -> Milestone {
        Milestone {
            kind: Kind::Passed {
                figure: Figure::Stars,
                round: 1_000,
            },
            day: day("2026-10-02"),
        }
    }

    fn release(published: &str) -> Release {
        Release {
            tag: "v2.0.0".to_owned(),
            published_at: format!("{published}T10:00:00Z"),
            day: day(published),
        }
    }

    /// FR-EXPL-04.
    #[test]
    fn reasons_come_in_their_order() {
        let mut row = Row {
            commits: Some(42),
            release: Some(release("2026-10-10")),
            milestones: vec![anniversary(), passed()],
            ..sample("acme/rocket")
        };
        assert_eq!(told(&row, today()), Some(Reason::Milestone(passed())));
        row.milestones = vec![anniversary()];
        assert_eq!(
            told(&row, today()),
            Some(Reason::Release(release("2026-10-10")))
        );
        row.release = Some(release("2026-09-01"));
        assert_eq!(told(&row, today()), Some(Reason::Commits(42)));
        row.commits = Some(0);
        assert_eq!(told(&row, today()), Some(Reason::Milestone(anniversary())));
        row.milestones.clear();
        assert_eq!(told(&row, today()), None);
    }

    #[test]
    fn reasons_are_told_to_the_ui_as_they_are() {
        assert_eq!(
            Reason::Release(release("2026-10-10")).value(),
            json!({"kind": "release", "tag": "v2.0.0", "published_at": "2026-10-10T10:00:00Z"})
        );
        assert_eq!(
            Reason::Milestone(passed()).value(),
            json!({
                "kind": "milestone",
                "milestone": {"kind": "passed", "figure": "stars", "round": 1000, "day": "2026-10-02"},
            })
        );
        assert_eq!(
            Reason::Insight(json!({"kind": "night", "share": 0.34})).value(),
            json!({"kind": "insight", "insight": {"kind": "night", "share": 0.34}})
        );
        assert_eq!(
            Reason::Commits(3).value(),
            json!({"kind": "commits", "commits": 3})
        );
        assert_eq!(
            Reason::Stars(7).value(),
            json!({"kind": "stars", "stars": 7})
        );
    }

    fn rows(count: usize) -> Vec<Row> {
        (0..count)
            .map(|n| Row {
                commits: Some(1),
                ..sample(&format!("acme/r{n}"))
            })
            .collect()
    }

    fn chosen<'a>(rows: &'a [Row], on: NaiveDate, picked: &HashMap<String, NaiveDate>) -> &'a str {
        choose(on, rows, picked)
            .map(|row| row.name.as_str())
            .unwrap()
    }

    #[test]
    fn the_pick_is_the_same_for_the_same_day_and_rows() {
        let rows = rows(20);
        let none = HashMap::new();
        let first = chosen(&rows, today(), &none);
        let mut reversed = rows.clone();
        reversed.reverse();
        assert_eq!(chosen(&reversed, today(), &none), first);
        // Whatever the case of its name, which GitHub ignores.
        let shouting: Vec<Row> = rows
            .iter()
            .map(|row| Row {
                name: row.name.to_ascii_uppercase(),
                ..row.clone()
            })
            .collect();
        assert!(chosen(&shouting, today(), &none).eq_ignore_ascii_case(first));
        // Days apart pick apart, now and then.
        let days: std::collections::HashSet<&str> = (1..=10)
            .map(|n| chosen(&rows, today() + Days::new(n), &none))
            .collect();
        assert!(days.len() > 1, "{days:?}");
    }

    #[test]
    fn those_with_something_to_tell_come_first() {
        let mut rows: Vec<Row> = (0..20).map(|n| sample(&format!("acme/r{n}"))).collect();
        rows[13].commits = Some(4);
        assert_eq!(chosen(&rows, today(), &HashMap::new()), "acme/r13");
        // Without any, any of them.
        rows[13].commits = None;
        assert!(choose(today(), &rows, &HashMap::new()).is_some());
    }

    #[test]
    fn forks_and_archived_repositories_are_never_picked() {
        let rows = vec![
            Row {
                fork: true,
                ..rows(1)[0].clone()
            },
            Row {
                archived: true,
                ..sample("acme/old")
            },
        ];
        assert_eq!(choose(today(), &rows, &HashMap::new()), None);
        assert_eq!(choose(today(), &[], &HashMap::new()), None);
    }

    #[test]
    fn none_is_picked_again_within_30_days_while_others_may_be() {
        let rows = rows(3);
        let mut picked = HashMap::new();
        let first = chosen(&rows, today(), &picked).to_owned();
        picked.insert(first.clone(), day("2026-09-21"));
        let second = chosen(&rows, today(), &picked).to_owned();
        assert_ne!(second, first);
        picked.insert(second.clone(), day("2026-10-19"));
        let third = chosen(&rows, today(), &picked).to_owned();
        assert_ne!(third, first);
        assert_ne!(third, second);
        // Once all were, the one picked longest ago.
        picked.insert(third, day("2026-10-01"));
        assert_eq!(chosen(&rows, today(), &picked), first);
        // And 30 days on, it may be again.
        picked.insert(first.clone(), day("2026-09-20"));
        assert_eq!(chosen(&rows, today(), &picked), first);
    }
}
