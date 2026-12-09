//! What BuhTig reads of a signed-in user's own activity on GitHub in the last 52 weeks: one
//! GraphQL query (IF-01) for their contributions, the repositories they went to, and their
//! own repositories and releases, which both their Developer DNA (§4.24) and their profile
//! (§4.25) are told from. Both read the same entry of their own cache
//! ([`Cache::own_graphql`]), so that opening one and then the other asks GitHub once.
//!
//! Their public activity is read with the credential they signed in with, which has no
//! scopes, so GitHub shows it only what anyone sees of them: contributions to private
//! repositories are counted, without their names, only if they show them on their profile,
//! as `restrictedContributionsCount` tells. Its shape keeps nothing private even so, whatever
//! GitHub answers. Their private work is read with their PAT alone, as they opt in to it.

use axum::Json;
use axum::http::{StatusCode, header};
use axum::response::{IntoResponse, Response};
use sea_orm::entity::prelude::{ChronoUtc, DateTimeUtc};
use sea_orm::sea_query::prelude::chrono::{Datelike, Days, NaiveTime, SecondsFormat};
use serde_json::{Value, json};

use crate::cache::{Cache, Cached, Shape, Using, Viewer};
use crate::github::Query;
use crate::repositories::{data, status, text};

/// How many releases of each of their own repositories the query reads, as it says.
pub(crate) const RELEASES: usize = 50;

/// The query, whose variables are the period, `from` and `to`, and `privacy`, `PUBLIC` for
/// public work alone or `null` for private work too. It reads the 100 repositories that each
/// kind of contribution went to the most, the most GitHub lists, each with how many and
/// when the first of them was made; the user's latest 100 pull requests; their 100 own
/// repositories last pushed to, not forks, with the latest [`RELEASES`] of each; and their 6
/// most starred public ones, with how many public ones they have.
pub(crate) const QUERY: Query = Query::new(
    "activity",
    "query Activity($from: DateTime!, $to: DateTime!, $privacy: RepositoryPrivacy) { viewer { \
     login \
     contributionsCollection(from: $from, to: $to) { \
       restrictedContributionsCount \
       contributionCalendar { weeks { contributionDays { weekday contributionCount } } } \
       commitContributionsByRepository(maxRepositories: 100) { \
         contributions(first: 1, orderBy: {field: OCCURRED_AT, direction: ASC}) { \
           totalCount nodes { occurredAt } } repository { ...repository } } \
       issueContributionsByRepository(maxRepositories: 100) { \
         contributions(first: 1, orderBy: {direction: ASC}) { totalCount nodes { \
           occurredAt } } \
         repository { ...repository } } \
       pullRequestContributionsByRepository(maxRepositories: 100) { \
         contributions(first: 1, orderBy: {direction: ASC}) { totalCount nodes { \
           occurredAt } } \
         repository { ...repository } } \
       pullRequestReviewContributionsByRepository(maxRepositories: 100) { \
         contributions(first: 1, orderBy: {direction: ASC}) { totalCount nodes { \
           occurredAt } } \
         repository { ...repository } } \
       pullRequestContributions(first: 100) { nodes { isRestricted pullRequest { merged \
         closingIssuesReferences { totalCount } repository { isPrivate } } } } \
     } \
     repositories(ownerAffiliations: OWNER, isFork: false, privacy: $privacy, first: 100, \
       orderBy: {field: PUSHED_AT, direction: DESC}) { nodes { nameWithOwner isPrivate \
       createdAt pushedAt releases(first: 50, orderBy: {field: CREATED_AT, direction: DESC}) \
       { nodes { isDraft publishedAt tagName } } } } \
     starred: repositories(ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC, \
       first: 6, orderBy: {field: STARGAZERS, direction: DESC}) { totalCount nodes { \
       nameWithOwner isPrivate stargazerCount primaryLanguage { name } } } \
     } } \
     fragment repository on Repository { nameWithOwner isPrivate owner { login } \
       primaryLanguage { name } }",
);

/// What is kept of public work: nothing private, however GitHub answered.
pub(crate) const PUBLIC: Shape = Shape {
    name: "activity-public-1",
    keep: public,
};

/// What is kept of private work too, as the user's PAT sees it: all of it.
pub(crate) const PRIVATE: Shape = Shape {
    name: "activity-private-1",
    keep: |data| data,
};

/// The kinds of contributions by repository, and what each counts.
pub(crate) const BY_REPOSITORY: [(&str, Kind); 4] = [
    ("commitContributionsByRepository", Kind::Commits),
    ("issueContributionsByRepository", Kind::Issues),
    ("pullRequestContributionsByRepository", Kind::Pulls),
    ("pullRequestReviewContributionsByRepository", Kind::Reviews),
];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Kind {
    Commits,
    Issues,
    Pulls,
    Reviews,
}

/// The period as of `now`: the last 52 weeks, from the Sunday that starts the first of them,
/// at midnight UTC, as GitHub's calendar starts its weeks, to `now`.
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

/// What was read of the signed-in user's activity, and with which of their credentials.
pub(crate) struct Read {
    pub(crate) cached: Cached<Value>,
    pub(crate) using: Using,
}

/// The activity of the signed-in `viewer`, for `page`, of their public work alone, read with
/// the credential they signed in with, unless `private`, which reads their private work too
/// with their PAT: or the response that says why there is none, as [`failed`] tells it, and
/// 409 with `{"token": "none"}` when they have no valid PAT for private work.
pub(crate) async fn read(
    cache: &Cache,
    viewer: &Viewer,
    private: bool,
    page: &str,
) -> Result<Read, Response> {
    let using = match private {
        true => Using::Pat,
        false => Using::SignIn,
    };
    let variables = variables(ChronoUtc::now(), private);
    let shape = match private {
        true => PRIVATE,
        false => PUBLIC,
    };
    let answer = cache
        .own_graphql(viewer, using, page, QUERY, &variables, shape)
        .await;
    // Private work is read with a valid PAT alone.
    let Some(answer) = answer else {
        return Err(match viewer.user_id() {
            Some(_) => token("none"),
            None => status(StatusCode::UNAUTHORIZED),
        });
    };
    let cached = data(answer).map_err(|code| failed(code, private))?;
    Ok(Read { cached, using })
}

/// The response for activity that could not be read with private work, `kind` saying why:
/// 409 with `{"token": "none"}` when the user has no valid PAT, or `{"token": "rejected"}`
/// when GitHub rejects it, which is then marked invalid (FR-PAT-07). Never 401, which would
/// sign them out.
pub(crate) fn token(kind: &str) -> Response {
    (
        StatusCode::CONFLICT,
        [(header::CACHE_CONTROL, "no-store")],
        Json(json!({ "token": kind })),
    )
        .into_response()
}

/// The response for activity that could not be read, as [`data`] says why: 401 when GitHub
/// rejected the credential the user signed in with, who is then signed out, and 409 when it
/// rejected their PAT.
pub(crate) fn failed(code: StatusCode, private: bool) -> Response {
    match (code, private) {
        (StatusCode::UNAUTHORIZED, true) => token("rejected"),
        (code, _) => status(code),
    }
}

/// What [`PUBLIC`] keeps of `data`: every repository, contribution and release of it that is
/// not shown as public left out, with all that it tells of them.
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
pub(crate) fn array(value: Option<&Value>) -> impl Iterator<Item = &Value> {
    value
        .and_then(Value::as_array)
        .map(|items| items.iter())
        .into_iter()
        .flatten()
}

/// The time of `data`'s member `key`, if it tells one.
pub(crate) fn time(data: &Value, key: &str) -> Option<DateTimeUtc> {
    text(data, key)?.parse().ok()
}

#[cfg(test)]
pub(crate) mod tests {
    use sea_orm::sea_query::prelude::chrono::{DateTime, TimeDelta, Utc};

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

    /// A row of contributions to `repository`, `count` of them, the first at `first`.
    fn row(count: u64, first: &str, repository: Value) -> Value {
        json!({
            "contributions": {"totalCount": count, "nodes": [{"occurredAt": first}]},
            "repository": repository,
        })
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
        let release = |published: &str, draft: bool, tag: &str| json!({"isDraft": draft, "publishedAt": published, "tagName": tag});
        json!({
            "viewer": {
                "login": "mona",
                "contributionsCollection": {
                    "restrictedContributionsCount": 7,
                    "contributionCalendar": {"weeks": weeks},
                    "commitContributionsByRepository": [
                        row(200, "2025-12-15T08:00:00Z",
                            repository("mona/widget", false, Some("Rust"))),
                        row(40, "2026-03-02T08:00:00Z",
                            repository("Mona/notes", false, None)),
                        row(30, "2026-05-04T08:00:00Z",
                            repository("octo/engine", false, Some("Go"))),
                        row(99, "2025-12-14T08:00:00Z",
                            repository("mona/secret", true, Some("C"))),
                    ],
                    "issueContributionsByRepository": [
                        row(5, "2026-04-20T10:00:00Z",
                            repository("octo/engine", false, Some("Go"))),
                        row(3, "2026-09-01T10:00:00Z",
                            repository("octo/docs", false, None)),
                    ],
                    "pullRequestContributionsByRepository": [
                        row(4, "2026-06-01T10:00:00Z",
                            repository("octo/engine", false, Some("Go"))),
                    ],
                    "pullRequestReviewContributionsByRepository": [
                        row(6, "2026-01-10T10:00:00Z",
                            repository("mona/widget", false, Some("Rust"))),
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
                    {"nameWithOwner": "mona/widget", "isPrivate": false,
                     "createdAt": "2018-03-01T00:00:00Z",
                     "pushedAt": "2026-12-01T00:00:00Z", "releases": {"nodes": [
                        release("2026-11-01T00:00:00Z", false, "v2.0.0"),
                        release("2026-10-01T00:00:00Z", true, "v2.0.0-draft"),
                        release("2025-12-14T00:00:01Z", false, "v1.1.0"),
                        release("2025-12-13T23:59:59Z", false, "v1.0.0"),
                     ]}},
                    {"nameWithOwner": "mona/secret", "isPrivate": true,
                     "createdAt": "2015-01-01T00:00:00Z",
                     "pushedAt": "2026-12-08T00:00:00Z", "releases": {"nodes": [
                        release("2026-11-02T00:00:00Z", false, "v9"),
                     ]}},
                ]},
                "starred": {"totalCount": 3, "nodes": [
                    {"nameWithOwner": "mona/secret", "isPrivate": true, "stargazerCount": 9000,
                     "primaryLanguage": {"name": "C"}},
                    {"nameWithOwner": "mona/widget", "isPrivate": false, "stargazerCount": 812,
                     "primaryLanguage": {"name": "Rust"}},
                    {"nameWithOwner": "Mona/notes", "isPrivate": false, "stargazerCount": 3,
                     "primaryLanguage": null},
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
        assert_eq!(QUERY.name(), "activity");
        // A changed query keeps nothing of what an older one kept.
        assert_ne!(PUBLIC.name, "dna-public-1");
        assert_ne!(PRIVATE.name, "dna-private-1");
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
            2
        );
        // Nor its name, its first contribution, its releases or its language.
        let kept = kept.to_string();
        for private in ["mona/secret", "2025-12-14T08:00:00Z", "v9", "\"C\""] {
            assert!(!kept.contains(private), "{private}");
        }
        // What does not say it is public is not kept either.
        let unsure = json!({"viewer": {"repositories": {"nodes": [{"stargazerCount": 1}]}}});
        assert_eq!(
            (PUBLIC.keep)(unsure)["viewer"]["repositories"]["nodes"],
            json!([])
        );
        assert_eq!((PRIVATE.keep)(answer()), answer());
    }
}
