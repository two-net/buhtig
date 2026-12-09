//! What a profile tells of a user's last 52 weeks on GitHub (FR-PROF-02 to FR-PROF-06), from
//! what [`crate::activity`] read of them: their contributions per week and their longest
//! streak, their figures, the languages of the repositories they committed to, their own most
//! starred repositories and others' that they contributed to most, their latest releases,
//! and their passport, a stamp for each public repository they contributed to, with the day
//! of the first of their contributions to it in the 52 weeks.
//!
//! Their figures count what was read, with private work when they asked for it on their own
//! profile, but the lists name public repositories alone, so that their profile names nothing
//! private, whichever they read (FR-PROF-07).

use std::collections::HashMap;

use sea_orm::entity::prelude::DateTimeUtc;
use sea_orm::sea_query::prelude::chrono::{SecondsFormat, TimeDelta};
use serde_json::{Value, json};

use crate::activity::{BY_REPOSITORY, array, time};
use crate::dna::read::{Told, told};
use crate::dna::rules::Contributed;
use crate::repositories::{Week, date, longest_run, text};

/// How many languages a profile names, the others counted together, as a DNA does.
const LANGUAGES: usize = 8;

/// How many of their own repositories, and of others' repositories, a profile lists.
const REPOSITORIES: usize = 6;

/// How many of their latest releases a profile lists.
const RELEASES: usize = 5;

/// A user's year, as their profile shows it, and as it is kept once they publish it.
#[derive(Debug, PartialEq)]
pub(crate) struct Year {
    /// Whose, and what is read of them that the year does not show: contributions to private
    /// repositories that GitHub counted without naming them, and whether GitHub left some of
    /// it out.
    pub(crate) told: Told,
    /// Its period: from the Sunday that starts the first of its weeks to when it was read.
    pub(crate) from: DateTimeUtc,
    pub(crate) to: DateTimeUtc,
    /// The data it is told from.
    data: Value,
}

impl Year {
    /// The year that `data`, an answer to the query of [`crate::activity`], tells, of the
    /// period from `from` to `to`: `None` if it is not an answer to it.
    pub(crate) fn of(data: Value, from: DateTimeUtc, to: DateTimeUtc) -> Option<Year> {
        let told = told(&data, from)?;
        Some(Year {
            told,
            from,
            to,
            data,
        })
    }

    /// What its page shows, and its card: `{"login": …, "from": …, "to": …, "weeks": […],
    /// "longest_run": {"weeks": …, "from": …, "to": …} | null, "totals": {…}, "languages":
    /// […], "other_languages": …, "owned": […], "contributed": […], "releases": […],
    /// "stamps": […]}`, which is also what is kept of it once its user publishes it.
    pub(crate) fn to_json(&self) -> Value {
        let figures = &self.told.figures;
        let languages = figures.languages();
        let named = languages.len().min(LANGUAGES);
        let other: u64 = languages[named..].iter().map(|(_, commits)| commits).sum();
        let pulls = array(
            self.data
                .pointer("/viewer/contributionsCollection/pullRequestContributions/nodes"),
        );
        let (merged, read) = pulls.fold((0, 0), |(merged, read), node| {
            let was = node.pointer("/pullRequest/merged") == Some(&Value::Bool(true));
            (merged + u64::from(was), read + 1)
        });
        let starred = self.data.pointer("/viewer/starred");
        json!({
            "login": self.told.login,
            "from": iso(self.from),
            "to": iso(self.to),
            "weeks": figures.weeks,
            "longest_run": self.longest_run(),
            "totals": {
                "contributions": figures.contributions(),
                "weeks": figures.active_weeks(),
                "commits": figures.commits(),
                "pulls": figures.pulls(),
                "merged": merged,
                "merged_of": read,
                "reviews": figures.reviews(),
                "issues": figures.issues(),
                "releases": figures.releases,
                "more_releases": figures.more_releases,
                "repositories": figures.repositories.len(),
                "owned": starred
                    .and_then(|starred| starred.get("totalCount"))
                    .and_then(Value::as_u64),
            },
            "languages": languages[..named]
                .iter()
                .map(|(name, commits)| json!({"name": name, "commits": commits}))
                .collect::<Vec<_>>(),
            "other_languages": other,
            "owned": self.owned(),
            "contributed": self.contributed(),
            "releases": self.releases(),
            "stamps": self.stamps(),
        })
    }

    /// The longest run of weeks in a row with contributions, as Highlights tell one of
    /// commits (FR-HIGH-02): the latest of those as long, or `null` if no week had any.
    fn longest_run(&self) -> Value {
        let weeks: Vec<Week> = self
            .told
            .figures
            .weeks
            .iter()
            .enumerate()
            .map(|(at, count)| Week {
                start: self.from + TimeDelta::weeks(at as i64),
                commits: *count,
                days: None,
            })
            .collect();
        longest_run(&weeks)
    }

    /// Their most starred public repositories, the most starred first.
    fn owned(&self) -> Vec<Value> {
        array(self.data.pointer("/viewer/starred/nodes"))
            .filter(|node| node.get("isPrivate") == Some(&Value::Bool(false)))
            .filter_map(|node| {
                Some(json!({
                    "name": text(node, "nameWithOwner")?,
                    "language": node.pointer("/primaryLanguage/name").and_then(Value::as_str),
                    "stars": node.get("stargazerCount").and_then(Value::as_u64).unwrap_or(0),
                }))
            })
            .take(REPOSITORIES)
            .collect()
    }

    /// The public repositories of others that they contributed to most, with their
    /// contributions of each kind: the most first, and of as many, by name.
    fn contributed(&self) -> Vec<Value> {
        let mut others: Vec<&Contributed> = self
            .told
            .figures
            .repositories
            .iter()
            .filter(|repository| repository.public && !repository.own)
            .collect();
        others.sort_by(|a, b| {
            total(b)
                .cmp(&total(a))
                .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
        });
        others
            .into_iter()
            .take(REPOSITORIES)
            .map(|repository| {
                json!({
                    "name": repository.name,
                    "language": repository.language,
                    "commits": repository.commits,
                    "pulls": repository.pulls,
                    "reviews": repository.reviews,
                    "issues": repository.issues,
                })
            })
            .collect()
    }

    /// Their latest releases of the period, not drafts, of their own public repositories:
    /// the latest first.
    fn releases(&self) -> Vec<Value> {
        let mut releases: Vec<(DateTimeUtc, &str, &str)> = Vec::new();
        for repository in array(self.data.pointer("/viewer/repositories/nodes")) {
            if repository.get("isPrivate") != Some(&Value::Bool(false)) {
                continue;
            }
            let Some(name) = text(repository, "nameWithOwner") else {
                continue;
            };
            for release in array(repository.pointer("/releases/nodes")) {
                if release.get("isDraft") != Some(&Value::Bool(false)) {
                    continue;
                }
                let (Some(at), Some(tag)) =
                    (time(release, "publishedAt"), text(release, "tagName"))
                else {
                    continue;
                };
                if at >= self.from {
                    releases.push((at, name, tag));
                }
            }
        }
        releases.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.cmp(b.1)));
        releases
            .into_iter()
            .take(RELEASES)
            .map(|(at, repository, tag)| {
                json!({"repository": repository, "tag": tag, "published_at": iso(at)})
            })
            .collect()
    }

    /// The stamps of their passport: each public repository that they contributed to, with
    /// the day, in UTC, of the first of their contributions to it in the period, of any kind,
    /// and how many they made, the earliest first, and of one day, by name. A repository that
    /// GitHub dated none of is last.
    fn stamps(&self) -> Vec<Value> {
        let firsts = self.firsts();
        let mut stamps: Vec<(Option<DateTimeUtc>, &Contributed)> = self
            .told
            .figures
            .repositories
            .iter()
            .filter(|repository| repository.public)
            .map(|repository| (firsts.get(repository.name.as_str()).copied(), repository))
            .collect();
        stamps.sort_by(|(a, one), (b, other)| {
            match (a, b) {
                (Some(a), Some(b)) => a.date_naive().cmp(&b.date_naive()),
                (Some(_), None) => std::cmp::Ordering::Less,
                (None, Some(_)) => std::cmp::Ordering::Greater,
                (None, None) => std::cmp::Ordering::Equal,
            }
            .then_with(|| one.name.to_lowercase().cmp(&other.name.to_lowercase()))
        });
        stamps
            .into_iter()
            .map(|(first, repository)| {
                json!({
                    "name": repository.name,
                    "language": repository.language,
                    "first": first.map(date),
                    "contributions": repository.commits + repository.pulls
                        + repository.reviews + repository.issues,
                    "own": repository.own,
                })
            })
            .collect()
    }

    /// When the first contribution to each repository was made, of any kind, as GitHub dates
    /// the first of each kind.
    fn firsts(&self) -> HashMap<&str, DateTimeUtc> {
        let mut firsts: HashMap<&str, DateTimeUtc> = HashMap::new();
        let Some(collection) = self.data.pointer("/viewer/contributionsCollection") else {
            return firsts;
        };
        for (key, _) in BY_REPOSITORY {
            for row in array(collection.get(key)) {
                let Some(name) = row
                    .pointer("/repository/nameWithOwner")
                    .and_then(Value::as_str)
                else {
                    continue;
                };
                let Some(at) = array(row.pointer("/contributions/nodes"))
                    .filter_map(|node| time(node, "occurredAt"))
                    .min()
                else {
                    continue;
                };
                firsts
                    .entry(name)
                    .and_modify(|first| *first = (*first).min(at))
                    .or_insert(at);
            }
        }
        firsts
    }
}

/// All the contributions to `repository`.
fn total(repository: &Contributed) -> u64 {
    repository.commits + repository.pulls + repository.reviews + repository.issues
}

/// `at` as the UI is told times, as JavaScript's `Date.toISOString` writes them.
pub(crate) fn iso(at: DateTimeUtc) -> String {
    at.to_rfc3339_opts(SecondsFormat::Millis, true)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::activity::tests::{answer, now};
    use crate::activity::{PRIVATE, PUBLIC, period};

    fn year(data: Value) -> Value {
        let (from, to) = period(now());
        Year::of(data, from, to).unwrap().to_json()
    }

    #[test]
    fn a_year_tells_its_figures() {
        let year = year((PUBLIC.keep)(answer()));
        assert_eq!(year["login"], "mona");
        assert_eq!(year["from"], "2025-12-14T00:00:00.000Z");
        assert_eq!(year["to"], "2026-12-09T12:00:00.000Z");
        assert_eq!(year["weeks"].as_array().unwrap().len(), 52);
        // Every week had contributions.
        assert_eq!(
            year["longest_run"],
            json!({"weeks": 52, "from": "2025-12-14", "to": "2026-12-06"})
        );
        assert_eq!(
            year["totals"],
            json!({
                "contributions": 361, "weeks": 52, "commits": 270, "pulls": 4, "merged": 2,
                "merged_of": 3, "reviews": 6, "issues": 8, "releases": 2,
                "more_releases": false, "repositories": 4, "owned": 3,
            })
        );
        assert_eq!(
            year["languages"],
            json!([{"name": "Rust", "commits": 200}, {"name": "Go", "commits": 30}])
        );
        assert_eq!(
            year["owned"],
            json!([
                {"name": "mona/widget", "language": "Rust", "stars": 812},
                {"name": "Mona/notes", "language": null, "stars": 3},
            ])
        );
        // Others' alone, the most first.
        assert_eq!(
            year["contributed"],
            json!([
                {"name": "octo/engine", "language": "Go", "commits": 30, "pulls": 4,
                 "reviews": 0, "issues": 5},
                {"name": "octo/docs", "language": null, "commits": 0, "pulls": 0,
                 "reviews": 0, "issues": 3},
            ])
        );
        // In the period, and not drafts.
        assert_eq!(
            year["releases"],
            json!([
                {"repository": "mona/widget", "tag": "v2.0.0",
                 "published_at": "2026-11-01T00:00:00.000Z"},
                {"repository": "mona/widget", "tag": "v1.1.0",
                 "published_at": "2025-12-14T00:00:01.000Z"},
            ])
        );
    }

    #[test]
    fn a_passport_has_a_stamp_for_each_public_repository_first_come_first() {
        let year = year((PUBLIC.keep)(answer()));
        assert_eq!(
            year["stamps"],
            json!([
                // Committed to from 15 December, and reviewed in January.
                {"name": "mona/widget", "language": "Rust", "first": "2025-12-15",
                 "contributions": 206, "own": true},
                {"name": "Mona/notes", "language": null, "first": "2026-03-02",
                 "contributions": 40, "own": true},
                // Its first issue came before its first commit.
                {"name": "octo/engine", "language": "Go", "first": "2026-04-20",
                 "contributions": 39, "own": false},
                {"name": "octo/docs", "language": null, "first": "2026-09-01",
                 "contributions": 3, "own": false},
            ])
        );
    }

    #[test]
    fn private_work_counts_but_is_never_named() {
        let year = year((PRIVATE.keep)(answer()));
        // Its figures count it.
        assert_eq!(year["totals"]["commits"], 369);
        assert_eq!(year["totals"]["releases"], 3);
        assert_eq!(year["totals"]["merged"], 3);
        assert_eq!(year["languages"][1], json!({"name": "C", "commits": 99}));
        // Its lists do not name it.
        let lists = json!([
            year["owned"],
            year["contributed"],
            year["releases"],
            year["stamps"]
        ])
        .to_string();
        assert!(!lists.contains("secret"));
        assert!(!lists.contains("v9"));
        assert_eq!(year["stamps"].as_array().unwrap().len(), 4);
    }

    #[test]
    fn a_quiet_year_has_no_streak_and_no_stamps() {
        let mut data = (PUBLIC.keep)(answer());
        let collection = &mut data["viewer"]["contributionsCollection"];
        for (key, _) in BY_REPOSITORY {
            collection[key] = json!([]);
        }
        collection["contributionCalendar"] = json!({"weeks": []});
        let quiet = year(data);
        assert_eq!(quiet["longest_run"], Value::Null);
        assert_eq!(quiet["stamps"], json!([]));
        assert_eq!(quiet["totals"]["contributions"], 0);
        // Undated contributions still stamp, last.
        let mut data = (PUBLIC.keep)(answer());
        data["viewer"]["contributionsCollection"]["commitContributionsByRepository"][0]["contributions"]
            ["nodes"] = json!([]);
        data["viewer"]["contributionsCollection"]["pullRequestReviewContributionsByRepository"] =
            json!([]);
        let stamps = year(data)["stamps"].clone();
        assert_eq!(stamps[3]["name"], "mona/widget");
        assert_eq!(stamps[3]["first"], Value::Null);
        assert!(Year::of(json!({"viewer": null}), now(), now()).is_none());
    }
}
