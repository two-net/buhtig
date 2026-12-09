//! What a Developer DNA reads of the user's own activity (FR-DNA-02): their contributions,
//! their own repositories and their releases in the last 52 weeks, as [`crate::activity`]
//! reads them for their profile too, and their latest events, for when they pushed. Both are
//! the user's own, cached in their own scope ([`crate::cache::Cache::own_graphql`]).

use sea_orm::entity::prelude::DateTimeUtc;
use sea_orm::sea_query::prelude::chrono::{Datelike, TimeDelta, Timelike};
use serde_json::Value;

use super::rules::{Contributed, Figures, Owned};
use crate::activity::{BY_REPOSITORY, Kind, RELEASES, array, time};
use crate::github::Path;
use crate::repositories::text;

/// How many of their latest events are read, of which their pushes tell when they work,
/// and the most GitHub lists, of the last 90 days.
pub(crate) const EVENTS: usize = 300;
pub(crate) const EVENT_FIELDS: [&str; 2] = ["type", "created_at"];
const EVENT_DAYS: i64 = 90;

/// How far the browser's time zone may be from UTC, in minutes, as JavaScript tells it, but
/// the other way round: from UTC−12:00 to UTC+14:00.
pub(crate) const OFFSETS: std::ops::RangeInclusive<i32> = -720..=840;

/// The user's events, for when they pushed: of `login`, public alone unless `private`.
pub(crate) fn events(login: &str, private: bool) -> Option<Path> {
    match private {
        true => Path::new(["users", login, "events"]).ok(),
        false => Path::new(["users", login, "events", "public"]).ok(),
    }
}

/// What the query told: whose it is, and their figures but when they pushed.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Told {
    pub(crate) login: String,
    pub(crate) figures: Figures,
    /// Contributions to private repositories that GitHub counted, but did not show.
    pub(crate) restricted: u64,
    /// Whether GitHub left some of it out, with errors.
    pub(crate) partial: bool,
}

/// What `data`, the query's answer, tells, of the period that starts `from`. `None` if it
/// is not an answer to it.
pub(crate) fn told(data: &Value, from: DateTimeUtc) -> Option<Told> {
    let viewer = data.get("viewer")?;
    let login = text(viewer, "login")?.to_owned();
    let collection = viewer.get("contributionsCollection")?;
    let (weeks, weekdays) = calendar(collection);
    let mut repositories: Vec<Contributed> = Vec::new();
    for (key, kind) in BY_REPOSITORY {
        for row in array(collection.get(key)) {
            let Some(repository) = row.get("repository") else {
                continue;
            };
            let Some(name) = text(repository, "nameWithOwner") else {
                continue;
            };
            let count = row
                .pointer("/contributions/totalCount")
                .and_then(Value::as_u64)
                .unwrap_or(0);
            let at = match repositories.iter().position(|known| known.name == name) {
                Some(at) => at,
                None => {
                    let owner = repository.pointer("/owner/login").and_then(Value::as_str);
                    repositories.push(Contributed {
                        name: name.to_owned(),
                        own: owner.is_some_and(|owner| owner.eq_ignore_ascii_case(&login)),
                        public: repository.get("isPrivate") == Some(&Value::Bool(false)),
                        language: repository
                            .pointer("/primaryLanguage/name")
                            .and_then(Value::as_str)
                            .map(str::to_owned),
                        ..Contributed::default()
                    });
                    repositories.len() - 1
                }
            };
            let contributed = &mut repositories[at];
            match kind {
                Kind::Commits => contributed.commits += count,
                Kind::Issues => contributed.issues += count,
                Kind::Pulls => contributed.pulls += count,
                Kind::Reviews => contributed.reviews += count,
            }
        }
    }
    let fixes = array(collection.pointer("/pullRequestContributions/nodes"))
        .filter(|node| {
            node.pointer("/pullRequest/merged") == Some(&Value::Bool(true))
                && node
                    .pointer("/pullRequest/closingIssuesReferences/totalCount")
                    .and_then(Value::as_u64)
                    .is_some_and(|closed| closed > 0)
        })
        .count() as u64;
    let own = array(viewer.pointer("/repositories/nodes"));
    let mut releases = 0;
    let mut more_releases = false;
    let mut owned = Vec::new();
    for repository in own {
        let published: Vec<&Value> = array(repository.pointer("/releases/nodes")).collect();
        let recent = published
            .iter()
            .filter(|release| release.get("isDraft") == Some(&Value::Bool(false)))
            .filter(|release| time(release, "publishedAt").is_some_and(|at| at >= from))
            .count() as u64;
        releases += recent;
        // Every release read is of the period: there may be more.
        more_releases |= published.len() >= RELEASES && recent as usize == published.len();
        if let Some(created_at) = time(repository, "createdAt") {
            owned.push(Owned {
                created_at,
                pushed_at: time(repository, "pushedAt"),
            });
        }
    }
    let stars = array(viewer.pointer("/starred/nodes"))
        .filter(|node| node.get("isPrivate") == Some(&Value::Bool(false)))
        .filter_map(|node| node.get("stargazerCount")?.as_u64())
        .max();
    Some(Told {
        login,
        figures: Figures {
            weeks,
            weekdays,
            hours: None,
            repositories,
            fixes,
            releases,
            more_releases,
            stars,
            owned,
        },
        restricted: collection
            .get("restrictedContributionsCount")
            .and_then(Value::as_u64)
            .unwrap_or(0),
        partial: data.get("partial") == Some(&Value::Bool(true)),
    })
}

/// Contributions in each week of the calendar, oldest first, and on each day of the week,
/// Sunday first.
fn calendar(collection: &Value) -> (Vec<u64>, [u64; 7]) {
    let mut weekdays = [0; 7];
    let weeks = array(collection.pointer("/contributionCalendar/weeks"))
        .map(|week| {
            array(week.get("contributionDays"))
                .map(|day| {
                    let count = day
                        .get("contributionCount")
                        .and_then(Value::as_u64)
                        .unwrap_or(0);
                    if let Some(weekday) = day.get("weekday").and_then(Value::as_u64)
                        && let Some(sum) = weekdays.get_mut(weekday as usize)
                    {
                        *sum += count;
                    }
                    count
                })
                .sum()
        })
        .collect();
    (weeks, weekdays)
}

/// When the user pushed, of `events`, in the 90 days before `now`: by day of the week, Sunday
/// first, and hour, in the time zone `offset` minutes ahead of UTC.
pub(crate) fn hours(events: &[Value], offset: i32, now: DateTimeUtc) -> [[u64; 24]; 7] {
    let mut hours = [[0; 24]; 7];
    let shift = TimeDelta::minutes(i64::from(offset));
    for event in events {
        if text(event, "type") != Some("PushEvent") {
            continue;
        }
        let Some(at) = time(event, "created_at") else {
            continue;
        };
        if now - at > TimeDelta::days(EVENT_DAYS) || at > now {
            continue;
        }
        let local = at + shift;
        let day = local.weekday().num_days_from_sunday() as usize;
        hours[day][local.hour() as usize] += 1;
    }
    hours
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;
    use crate::activity::tests::{answer, now};
    use crate::activity::{PRIVATE, PUBLIC, period};

    #[test]
    fn events_are_of_public_work_unless_asked() {
        assert_eq!(
            events("mona", false).unwrap().to_string(),
            "/users/mona/events/public"
        );
        assert_eq!(
            events("mona", true).unwrap().to_string(),
            "/users/mona/events"
        );
    }

    #[test]
    fn the_answer_tells_the_figures() {
        let (from, _) = period(now());
        let public = told(&(PUBLIC.keep)(answer()), from).unwrap();
        assert_eq!(public.login, "mona");
        assert_eq!(public.restricted, 7);
        assert!(!public.partial);
        let figures = &public.figures;
        assert_eq!(figures.weeks.len(), 52);
        assert_eq!(figures.weeks[0], 7);
        assert_eq!(figures.weeks[51], 4);
        assert_eq!(figures.weekdays, [0, 54, 51, 52, 51, 51, 102]);
        assert_eq!(figures.contributions(), 361);
        assert_eq!(figures.commits(), 270);
        assert_eq!(figures.issues(), 8);
        assert_eq!(figures.pulls(), 4);
        assert_eq!(figures.reviews(), 6);
        assert_eq!(
            figures.repositories,
            [
                Contributed {
                    name: "mona/widget".to_owned(),
                    own: true,
                    public: true,
                    language: Some("Rust".to_owned()),
                    commits: 200,
                    reviews: 6,
                    ..Contributed::default()
                },
                Contributed {
                    name: "Mona/notes".to_owned(),
                    own: true,
                    public: true,
                    language: None,
                    commits: 40,
                    ..Contributed::default()
                },
                Contributed {
                    name: "octo/engine".to_owned(),
                    own: false,
                    public: true,
                    language: Some("Go".to_owned()),
                    commits: 30,
                    issues: 5,
                    pulls: 4,
                    ..Contributed::default()
                },
                Contributed {
                    name: "octo/docs".to_owned(),
                    own: false,
                    public: true,
                    language: None,
                    issues: 3,
                    ..Contributed::default()
                },
            ]
        );
        assert_eq!(
            figures.languages(),
            [("Rust".to_owned(), 200), ("Go".to_owned(), 30)]
        );
        // Merged, and closing issues.
        assert_eq!(figures.fixes, 1);
        // Published in the period, and not drafts.
        assert_eq!(figures.releases, 2);
        assert!(!figures.more_releases);
        assert_eq!(figures.stars, Some(812));
        assert_eq!(figures.owned.len(), 1);
        // With private work, all of it.
        let all = told(&(PRIVATE.keep)(answer()), from).unwrap();
        assert_eq!(all.figures.commits(), 369);
        assert_eq!(all.figures.releases, 3);
        assert_eq!(all.figures.fixes, 2);
        assert_eq!(all.figures.owned.len(), 2);
        assert_eq!(all.figures.stars, Some(812));
        assert!(told(&json!({"viewer": null}), from).is_none());
        let mut partial = answer();
        partial["partial"] = json!(true);
        assert!(told(&partial, from).unwrap().partial);
    }

    #[test]
    fn many_releases_may_be_more() {
        let (from, _) = period(now());
        let mut data = answer();
        data["viewer"]["repositories"]["nodes"][0]["releases"]["nodes"] = json!(vec![
            json!({"isDraft": false, "publishedAt": "2026-06-01T00:00:00Z"});
            50
        ]);
        let figures = told(&data, from).unwrap().figures;
        assert_eq!(figures.releases, 51);
        assert!(figures.more_releases);
    }

    #[test]
    fn pushes_are_binned_in_the_browsers_time_zone() {
        let event = |kind: &str, at: &str| json!({"type": kind, "created_at": at});
        let events = [
            // A Tuesday, 23:30 UTC: Wednesday 06:30 in UTC+7.
            event("PushEvent", "2026-12-08T23:30:00Z"),
            event("PushEvent", "2026-12-08T23:59:00Z"),
            // Not a push.
            event("WatchEvent", "2026-12-08T23:30:00Z"),
            // Over 90 days ago.
            event("PushEvent", "2026-09-09T11:00:00Z"),
            event("PushEvent", "nonsense"),
        ];
        let utc = hours(&events, 0, now());
        assert_eq!(utc[2][23], 2);
        assert_eq!(utc.iter().flatten().sum::<u64>(), 2);
        let bangkok = hours(&events, 420, now());
        assert_eq!(bangkok[3][6], 2);
        // Behind UTC, as in New York, UTC−5.
        let new_york = hours(&events, -300, now());
        assert_eq!(new_york[2][18], 2);
        assert!(OFFSETS.contains(&-720) && OFFSETS.contains(&840));
        assert!(!OFFSETS.contains(&841));
    }
}
