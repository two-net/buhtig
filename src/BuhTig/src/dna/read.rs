//! What a Developer DNA reads of the user's own activity (FR-DNA-02): one GraphQL query for
//! the last 52 weeks of their contributions, their own repositories and their releases, and
//! their latest events, for when they pushed. Both are the user's own, cached in their own
//! scope ([`crate::cache::Cache::own_graphql`]).
//!
//! The public DNA is read with the credential they signed in with, which has no scopes, so
//! GitHub shows it only what anyone sees of them: contributions to private repositories are
//! counted, without their names, only if they show them on their profile, as
//! `restrictedContributionsCount` tells. Its shape keeps nothing private even so, whatever
//! GitHub answers.

use sea_orm::entity::prelude::DateTimeUtc;
use sea_orm::sea_query::prelude::chrono::{
    Datelike, Days, NaiveTime, SecondsFormat, TimeDelta, Timelike,
};
use serde_json::{Value, json};

use super::rules::{Contributed, Figures, Owned};
use crate::cache::Shape;
use crate::github::{Path, Query};
use crate::repositories::text;

/// How many releases of each of their own repositories the query reads, as it says.
const RELEASES: usize = 50;

/// How many of their latest events are read, of which their pushes tell when they work,
/// and the most GitHub lists, of the last 90 days.
pub(crate) const EVENTS: usize = 300;
pub(crate) const EVENT_FIELDS: [&str; 2] = ["type", "created_at"];
const EVENT_DAYS: i64 = 90;

/// How far the browser's time zone may be from UTC, in minutes, as JavaScript tells it, but
/// the other way round: from UTC−12:00 to UTC+14:00.
pub(crate) const OFFSETS: std::ops::RangeInclusive<i32> = -720..=840;

/// The query, whose variables are the period, `from` and `to`, and `privacy`, `PUBLIC` for
/// the public DNA or `null` for one with private work too. It reads the 100 repositories
/// that each kind of contribution went to the most, the most GitHub lists, the user's latest
/// 100 pull requests, their 100 own repositories last pushed to, not forks, with the latest
/// [`RELEASES`] of each, and their 5 most starred.
pub(crate) const QUERY: Query = Query::new(
    "dna",
    "query Dna($from: DateTime!, $to: DateTime!, $privacy: RepositoryPrivacy) { viewer { \
     login \
     contributionsCollection(from: $from, to: $to) { \
       restrictedContributionsCount \
       contributionCalendar { weeks { contributionDays { weekday contributionCount } } } \
       commitContributionsByRepository(maxRepositories: 100) { \
         contributions { totalCount } repository { ...repository } } \
       issueContributionsByRepository(maxRepositories: 100) { \
         contributions { totalCount } repository { ...repository } } \
       pullRequestContributionsByRepository(maxRepositories: 100) { \
         contributions { totalCount } repository { ...repository } } \
       pullRequestReviewContributionsByRepository(maxRepositories: 100) { \
         contributions { totalCount } repository { ...repository } } \
       pullRequestContributions(first: 100) { nodes { isRestricted pullRequest { merged \
         closingIssuesReferences { totalCount } repository { isPrivate } } } } \
     } \
     repositories(ownerAffiliations: OWNER, isFork: false, privacy: $privacy, first: 100, \
       orderBy: {field: PUSHED_AT, direction: DESC}) { nodes { isPrivate createdAt pushedAt \
       releases(first: 50, orderBy: {field: CREATED_AT, direction: DESC}) { nodes { \
         isDraft publishedAt } } } } \
     starred: repositories(ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC, \
       first: 5, orderBy: {field: STARGAZERS, direction: DESC}) { nodes { isPrivate \
       stargazerCount } } \
     } } \
     fragment repository on Repository { nameWithOwner isPrivate owner { login } \
       primaryLanguage { name } }",
);

/// What is kept of the public DNA: nothing private, however GitHub answered.
pub(crate) const PUBLIC: Shape = Shape {
    name: "dna-public-1",
    keep: public,
};

/// What is kept of a DNA with private work, as the user's PAT sees it: all of it.
pub(crate) const PRIVATE: Shape = Shape {
    name: "dna-private-1",
    keep: |data| data,
};

/// The kinds of contributions by repository, and what each counts.
const BY_REPOSITORY: [(&str, Kind); 4] = [
    ("commitContributionsByRepository", Kind::Commits),
    ("issueContributionsByRepository", Kind::Issues),
    ("pullRequestContributionsByRepository", Kind::Pulls),
    ("pullRequestReviewContributionsByRepository", Kind::Reviews),
];

#[derive(Clone, Copy)]
enum Kind {
    Commits,
    Issues,
    Pulls,
    Reviews,
}

/// The period of a DNA as of `now`: the last 52 weeks, from the Sunday that starts the first
/// of them, at midnight UTC, as GitHub's calendar starts its weeks, to `now`.
pub(crate) fn period(now: DateTimeUtc) -> (DateTimeUtc, DateTimeUtc) {
    let today = now.date_naive();
    let sunday = today - Days::new(u64::from(today.weekday().num_days_from_sunday()));
    let first = sunday - Days::new(51 * 7);
    (first.and_time(NaiveTime::MIN).and_utc(), now)
}

/// The query's variables for the period as of `now`, of public work alone unless `private`.
pub(crate) fn variables(now: DateTimeUtc, private: bool) -> Value {
    let (from, to) = period(now);
    let time = |at: DateTimeUtc| at.to_rfc3339_opts(SecondsFormat::Secs, true);
    json!({
        "from": time(from),
        "to": time(to),
        "privacy": if private { Value::Null } else { json!("PUBLIC") },
    })
}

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

/// What [`PUBLIC`] keeps of `data`: every repository, contribution and release of it that is
/// not shown as public left out.
fn public(mut data: Value) -> Value {
    let shown = |node: &Value, pointer: &str| node.pointer(pointer) == Some(&Value::Bool(false));
    if let Some(collection) = data.pointer_mut("/viewer/contributionsCollection") {
        for (key, _) in BY_REPOSITORY {
            if let Some(Value::Array(rows)) = collection.get_mut(key) {
                rows.retain(|row| shown(row, "/repository/isPrivate"));
            }
        }
        if let Some(Value::Array(nodes)) = collection.pointer_mut("/pullRequestContributions/nodes")
        {
            nodes.retain(|node| {
                shown(node, "/isRestricted") && shown(node, "/pullRequest/repository/isPrivate")
            });
        }
    }
    for key in ["/viewer/repositories/nodes", "/viewer/starred/nodes"] {
        if let Some(Value::Array(nodes)) = data.pointer_mut(key) {
            nodes.retain(|node| shown(node, "/isPrivate"));
        }
    }
    data
}

/// The items of `value`, if it is an array.
fn array(value: Option<&Value>) -> impl Iterator<Item = &Value> {
    value
        .and_then(Value::as_array)
        .map(|items| items.iter())
        .into_iter()
        .flatten()
}

/// The time of `data`'s member `key`, if it tells one.
fn time(data: &Value, key: &str) -> Option<DateTimeUtc> {
    text(data, key)?.parse().ok()
}

#[cfg(test)]
pub(crate) mod tests {
    use sea_orm::sea_query::prelude::chrono::{DateTime, Utc};

    use super::*;

    pub(crate) fn now() -> DateTimeUtc {
        "2026-12-09T12:00:00Z".parse::<DateTime<Utc>>().unwrap()
    }

    fn repository(name: &str, private: bool, language: Option<&str>) -> Value {
        json!({
            "nameWithOwner": name,
            "isPrivate": private,
            "owner": {"login": name.split('/').next().unwrap()},
            "primaryLanguage": language.map(|name| json!({"name": name})),
        })
    }

    fn row(count: u64, repository: Value) -> Value {
        json!({"contributions": {"totalCount": count}, "repository": repository})
    }

    /// An answer to the query, of mona, as GitHub gives it.
    pub(crate) fn answer() -> Value {
        let week = |counts: [u64; 7]| {
            json!({"contributionDays": counts.iter().enumerate().map(|(weekday, count)| {
                json!({"weekday": weekday, "contributionCount": count})
            }).collect::<Vec<_>>()})
        };
        let mut weeks = vec![week([0, 1, 1, 1, 1, 1, 2]); 51];
        // This week so far, to Wednesday.
        weeks.push(json!({"contributionDays": [
            {"weekday": 0, "contributionCount": 0},
            {"weekday": 1, "contributionCount": 3},
            {"weekday": 2, "contributionCount": 0},
            {"weekday": 3, "contributionCount": 1},
        ]}));
        let release =
            |published: &str, draft: bool| json!({"isDraft": draft, "publishedAt": published});
        json!({
            "viewer": {
                "login": "mona",
                "contributionsCollection": {
                    "restrictedContributionsCount": 7,
                    "contributionCalendar": {"weeks": weeks},
                    "commitContributionsByRepository": [
                        row(200, repository("mona/widget", false, Some("Rust"))),
                        row(40, repository("Mona/notes", false, None)),
                        row(30, repository("octo/engine", false, Some("Go"))),
                        row(99, repository("mona/secret", true, Some("C"))),
                    ],
                    "issueContributionsByRepository": [
                        row(5, repository("octo/engine", false, Some("Go"))),
                        row(3, repository("octo/docs", false, None)),
                    ],
                    "pullRequestContributionsByRepository": [
                        row(4, repository("octo/engine", false, Some("Go"))),
                    ],
                    "pullRequestReviewContributionsByRepository": [
                        row(6, repository("mona/widget", false, Some("Rust"))),
                    ],
                    "pullRequestContributions": {"nodes": [
                        {"isRestricted": false, "pullRequest": {"merged": true,
                            "closingIssuesReferences": {"totalCount": 2},
                            "repository": {"isPrivate": false}}},
                        {"isRestricted": false, "pullRequest": {"merged": false,
                            "closingIssuesReferences": {"totalCount": 1},
                            "repository": {"isPrivate": false}}},
                        {"isRestricted": false, "pullRequest": {"merged": true,
                            "closingIssuesReferences": {"totalCount": 0},
                            "repository": {"isPrivate": false}}},
                        {"isRestricted": false, "pullRequest": {"merged": true,
                            "closingIssuesReferences": {"totalCount": 1},
                            "repository": {"isPrivate": true}}},
                    ]},
                },
                "repositories": {"nodes": [
                    {"isPrivate": false, "createdAt": "2018-03-01T00:00:00Z",
                     "pushedAt": "2026-12-01T00:00:00Z", "releases": {"nodes": [
                        release("2026-11-01T00:00:00Z", false),
                        release("2026-10-01T00:00:00Z", true),
                        release("2025-12-14T00:00:01Z", false),
                        release("2025-12-13T23:59:59Z", false),
                     ]}},
                    {"isPrivate": true, "createdAt": "2015-01-01T00:00:00Z",
                     "pushedAt": "2026-12-08T00:00:00Z", "releases": {"nodes": [
                        release("2026-11-02T00:00:00Z", false),
                     ]}},
                ]},
                "starred": {"nodes": [
                    {"isPrivate": true, "stargazerCount": 9000},
                    {"isPrivate": false, "stargazerCount": 812},
                ]},
            },
        })
    }

    #[test]
    fn the_period_is_52_weeks_from_a_sunday() {
        // A Wednesday.
        let (from, to) = period(now());
        assert_eq!(from.to_rfc3339(), "2025-12-14T00:00:00+00:00");
        assert_eq!(from.weekday().num_days_from_sunday(), 0);
        assert_eq!(to, now());
        assert!(to - from < TimeDelta::days(365));
        // On a Sunday, the week that it starts is the last.
        let sunday = "2026-12-13T08:00:00Z".parse::<DateTime<Utc>>().unwrap();
        assert_eq!(period(sunday).0.to_rfc3339(), "2025-12-21T00:00:00+00:00");
        assert_eq!(
            variables(now(), false),
            json!({"from": "2025-12-14T00:00:00Z", "to": "2026-12-09T12:00:00Z",
                   "privacy": "PUBLIC"})
        );
        assert_eq!(variables(now(), true)["privacy"], Value::Null);
    }

    #[test]
    fn the_query_is_one_query_alone() {
        assert_eq!(QUERY.name(), "dna");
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
    fn the_public_shape_keeps_nothing_private() {
        let kept = (PUBLIC.keep)(answer());
        let collection = &kept["viewer"]["contributionsCollection"];
        let names: Vec<&str> = collection["commitContributionsByRepository"]
            .as_array()
            .unwrap()
            .iter()
            .map(|row| row["repository"]["nameWithOwner"].as_str().unwrap())
            .collect();
        assert_eq!(names, ["mona/widget", "Mona/notes", "octo/engine"]);
        assert_eq!(
            collection["pullRequestContributions"]["nodes"]
                .as_array()
                .unwrap()
                .len(),
            3
        );
        assert_eq!(
            kept["viewer"]["repositories"]["nodes"]
                .as_array()
                .unwrap()
                .len(),
            1
        );
        assert_eq!(
            kept["viewer"]["starred"]["nodes"].as_array().unwrap().len(),
            1
        );
        assert!(!kept.to_string().contains("mona/secret"));
        // What does not say it is public is not kept either.
        let unsure = json!({"viewer": {"repositories": {"nodes": [{"stargazerCount": 1}]}}});
        assert_eq!(
            (PUBLIC.keep)(unsure)["viewer"]["repositories"]["nodes"],
            json!([])
        );
        assert_eq!((PRIVATE.keep)(answer()), answer());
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
