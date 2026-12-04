//! "Surprise me" on the home page, which opens the dashboard of a random public repository
//! or organization from the shared cache, and is hidden while it holds none (FR-SRCH-10).
//! In playful mode, the dashboard it opens greets the visitor with one line about it, from
//! what the shared cache holds of it (FR-PLAY-03).
//!
//! Nothing here asks GitHub for anything, so none of it counts towards a visitor's limit
//! (FR-DATA-10), and the browser, not BuhTig, remembers what it has opened (NFR-PRIV-02).

use std::sync::Arc;

use axum::Json;
use axum::extract::{Path, State};
use axum::http::{StatusCode, header};
use axum::response::{IntoResponse, Response};
use serde_json::{Value, json};
use tracing::error;

use crate::accounts::is_account_name;
use crate::cache::Cache;
use crate::github::List;
use crate::organizations::{REPOSITORY_FIELDS, language_counts, repositories_path};
use crate::repositories::{
    self, Week, activity_weeks, busiest_week, busiest_weekday, is_repository_name, punch_hours,
    weekdays,
};

/// How many repositories, and how many organizations, the home page may pick from, so that
/// the browser can pass over those it has opened lately (FR-SRCH-10).
const REPOSITORIES: usize = 12;
const ORGANIZATIONS: usize = 4;

/// The fewest commits that a share of them is told of, lest a handful make a habit.
const MIN_COMMITS: u64 = 20;

/// The hours of the night, from 22:00 to 06:00, in each committer's local time.
const NIGHT: [usize; 8] = [22, 23, 0, 1, 2, 3, 4, 5];

/// The least share of commits made at night, on weekends, or on the busiest day of the week,
/// and of repositories in the top language, that is worth telling. Each is well above what
/// an even spread gives: a third of the hours, two sevenths of the days, a seventh.
const NIGHT_SHARE: f64 = 0.3;
const WEEKEND_SHARE: f64 = 0.4;
const WEEKDAY_SHARE: f64 = 0.3;
const LANGUAGE_SHARE: f64 = 0.5;

/// The fewest repositories whose languages tell of an organization.
const MIN_REPOSITORIES: usize = 4;

/// `/-/api/surprise`: what "Surprise me" may open, in no order, a different pick each time,
///
/// ```json
/// {"picks": [{"kind": "repository", "name": "owner/repo", "language": "Rust" | null},
///            {"kind": "organization", "name": "org"}]}
/// ```
///
/// with up to 12 repositories and 4 organizations, named as GitHub names them, or 404 while
/// the shared cache holds neither.
pub async fn pick(State(cache): State<Arc<Cache>>) -> Response {
    let (repositories, organizations) = tokio::join!(
        cache.random_repositories(REPOSITORIES),
        cache.random_organizations(ORGANIZATIONS),
    );
    let (repositories, organizations) = match (repositories, organizations) {
        (Ok(repositories), Ok(organizations)) => (repositories, organizations),
        (Err(error), _) | (_, Err(error)) => {
            error!("cannot pick a repository or an organization to surprise with: {error}");
            return status(StatusCode::SERVICE_UNAVAILABLE);
        }
    };
    if repositories.is_empty() && organizations.is_empty() {
        return status(StatusCode::NOT_FOUND);
    }
    let picks: Vec<Value> = repositories
        .into_iter()
        .map(|repository| {
            json!({
                "kind": "repository",
                "name": repository.name,
                "language": repository.language,
            })
        })
        .chain(
            organizations
                .into_iter()
                .map(|login| json!({ "kind": "organization", "name": login })),
        )
        .collect();
    respond(json!({ "picks": picks }))
}

/// `/-/api/surprise/{owner}/{repo}`: one line's worth about the repository, by its name as
/// GitHub spells it, for the dashboard that "Surprise me" opened in playful mode
/// (FR-PLAY-03),
///
/// ```json
/// {"insight": {"kind": "night", "share": 0.34}
///           | {"kind": "weekend", "share": 0.45}
///           | {"kind": "weekday", "day": 2, "share": 0.33}
///           | {"kind": "busiest_week", "week": "2026-03-01", "commits": 142}}
/// ```
///
/// The first that holds is told: of all its commits, the share made at night, in each
/// committer's local time, from its punch card (FR-HIGH-05); then of its commit activity
/// (FR-REPO-03), the share made on weekends, or on its busiest day of the week, Sunday `0`,
/// as GitHub counts days (FR-HIGH-02); and else the week of the most commits, as
/// Highlights name it. A share is rounded to hundredths, and told only of 20 commits or
/// more.
///
/// It reads only what the shared cache holds, however old, and asks GitHub nothing: 404
/// when it holds nothing to tell, and 400 for a name that cannot be a repository's.
pub async fn repository(
    State(cache): State<Arc<Cache>>,
    Path((owner, repo)): Path<(String, String)>,
) -> Response {
    if !is_account_name(&owner) || !is_repository_name(&repo) {
        return status(StatusCode::BAD_REQUEST);
    }
    let name = format!("{owner}/{repo}");
    let (activity, card) = (
        repositories::activity(&name),
        repositories::punch_card_path(&name),
    );
    let (activity, card) = tokio::join!(cache.stored_shared(&activity), cache.stored_shared(&card));
    let (activity, card) = match (activity, card) {
        (Ok(activity), Ok(card)) => (activity.map(|it| it.data), card.map(|it| it.data)),
        (Err(error), _) | (_, Err(error)) => {
            error!("cannot read what to tell of a repository: {error}");
            return status(StatusCode::SERVICE_UNAVAILABLE);
        }
    };
    let weeks = activity
        .as_ref()
        .and_then(activity_weeks)
        .unwrap_or_default();
    let hours = card.as_ref().and_then(punch_hours);
    found(repository_insight(&weeks, hours.as_ref()))
}

/// `/-/api/surprise/{org}`: one line's worth about the organization, by its login as
/// GitHub spells it, as for a repository,
///
/// ```json
/// {"insight": {"kind": "language", "language": "Go", "share": 0.7}}
/// ```
///
/// the share of its repositories, of 4 or more, whose primary language is the one of the
/// most, when it is half of them or more, from the list that its dashboard read whole
/// (FR-ORG-04). 404 when the shared cache holds nothing to tell, and 400 for a name that
/// cannot be an account's.
pub async fn organization(State(cache): State<Arc<Cache>>, Path(org): Path<String>) -> Response {
    if !is_account_name(&org) {
        return status(StatusCode::BAD_REQUEST);
    }
    let list = cache
        .stored_shared_list_of(
            &repositories_path(&org),
            cache.org_repositories(),
            &REPOSITORY_FIELDS,
        )
        .await;
    match list {
        Ok(list) => found(
            list.map(|list| list.data)
                .as_ref()
                .and_then(organization_insight),
        ),
        Err(error) => {
            error!("cannot read what to tell of an organization: {error}");
            status(StatusCode::SERVICE_UNAVAILABLE)
        }
    }
}

/// What [`repository`] tells of a repository's `weeks` of commit activity and the `hours`
/// of its punch card, if any.
fn repository_insight(weeks: &[Week], hours: Option<&[[u64; 24]; 7]>) -> Option<Value> {
    if let Some(hours) = hours {
        let commits: u64 = hours.iter().flatten().sum();
        let night: u64 = hours
            .iter()
            .map(|day| NIGHT.iter().map(|hour| day[*hour]).sum::<u64>())
            .sum();
        if let Some(share) = share(night, commits).filter(|share| *share >= NIGHT_SHARE) {
            return Some(json!({ "kind": "night", "share": share }));
        }
    }
    if let Some(days) = weekdays(weeks) {
        let commits: u64 = days.iter().sum();
        let weekend = days[0].saturating_add(days[6]);
        if let Some(share) = share(weekend, commits).filter(|share| *share >= WEEKEND_SHARE) {
            return Some(json!({ "kind": "weekend", "share": share }));
        }
        if let Some((day, most)) = busiest_weekday(&days)
            && let Some(share) = share(most, commits).filter(|share| *share >= WEEKDAY_SHARE)
        {
            return Some(json!({ "kind": "weekday", "day": day, "share": share }));
        }
    }
    busiest_week(weeks).map(|week| {
        json!({
            "kind": "busiest_week",
            "week": repositories::date(week.start),
            "commits": week.commits,
        })
    })
}

/// What [`organization`] tells of an organization's `list` of repositories, if any. Not of
/// a list that stops short of them all, of which a share would be wrong (FR-ORG-08).
fn organization_insight(list: &List) -> Option<Value> {
    if list.truncated {
        return None;
    }
    let repositories: Vec<&Value> = list.items.iter().filter(|item| item.is_object()).collect();
    if repositories.len() < MIN_REPOSITORIES {
        return None;
    }
    let (language, count) = *language_counts(repositories.iter().copied()).first()?;
    let share = fraction(count as f64, repositories.len() as f64);
    (share >= LANGUAGE_SHARE)
        .then(|| json!({ "kind": "language", "language": language, "share": share }))
}

/// `part` of `whole` commits, rounded to hundredths, if they are enough to tell of.
fn share(part: u64, whole: u64) -> Option<f64> {
    (whole >= MIN_COMMITS).then(|| fraction(part as f64, whole as f64))
}

/// `part` of `whole`, rounded to hundredths.
fn fraction(part: f64, whole: f64) -> f64 {
    (part / whole * 100.0).round() / 100.0
}

fn found(insight: Option<Value>) -> Response {
    match insight {
        Some(insight) => respond(json!({ "insight": insight })),
        None => status(StatusCode::NOT_FOUND),
    }
}

fn respond(body: Value) -> Response {
    ([(header::CACHE_CONTROL, "no-store")], Json(body)).into_response()
}

fn status(status: StatusCode) -> Response {
    (status, [(header::CACHE_CONTROL, "no-store")]).into_response()
}

#[cfg(test)]
mod tests {
    use std::collections::HashMap;
    use std::time::Duration;

    use axum::http::HeaderMap;
    use sea_orm::entity::prelude::DateTimeUtc;
    use url::Url;

    use super::*;
    use crate::cache::{Outcome, Viewer};
    use crate::config::{CacheConfig, DatabaseConfig, LimitsConfig, Secret};
    use crate::db;
    use crate::github;
    use crate::github::stub::{Stub, answer, client};
    use crate::test_cluster::cluster;
    use crate::visitors::Visitor;

    /// A Sunday, at midnight UTC, as GitHub's weeks start: 18 October 2026.
    const SUNDAY: i64 = 1_792_281_600;

    /// A cache on a database of its own, in front of a stub GitHub that answers each path
    /// of `answers` with its body, and any other with 404.
    async fn cache(answers: &[(&str, String)]) -> (Arc<Cache>, Arc<Stub>) {
        let answers: HashMap<String, String> = answers
            .iter()
            .map(|(path, body)| ((*path).to_owned(), body.clone()))
            .collect();
        let stub = Stub::new(move |request| match answers.get(request.uri().path()) {
            Some(body) => answer(200, &[], body),
            None => answer(404, &[], r#"{"message": "Not Found"}"#),
        });
        let cluster = cluster();
        let database = cluster.create_database();
        let db = db::connect(&DatabaseConfig {
            url: Secret::new(Url::parse(&cluster.url(&database)).unwrap()),
            max_connections: 5,
        })
        .await
        .unwrap();
        db::migrate(&db).await.unwrap();
        let cache = Arc::new(Cache::new(
            db,
            Arc::new(client(&stub)),
            &CacheConfig {
                ttl: Duration::from_secs(15 * 60),
                retention: Duration::from_secs(30 * 24 * 60 * 60),
            },
            &LimitsConfig {
                org_repositories: 1000,
                visitor_fetches_per_hour: 30,
            },
        ));
        (cache, stub)
    }

    fn visitor() -> Viewer {
        Viewer::Visitor(Visitor::of(
            "203.0.113.1".parse().unwrap(),
            &HeaderMap::new(),
        ))
    }

    /// Has a visitor's dashboard `dashboard` read `segments` from GitHub, into the shared
    /// cache.
    async fn read(cache: &Cache, dashboard: &str, segments: &[&str]) {
        let path = github::Path::new(segments.iter().copied()).unwrap();
        let read = cache.get(&visitor(), dashboard, &path).await;
        assert!(matches!(read, Ok(Outcome::Data(_))), "{read:?}");
    }

    /// The status and the body of `response`, which is never kept.
    async fn answered(response: Response) -> (StatusCode, Option<Value>) {
        assert_eq!(response.headers()[header::CACHE_CONTROL], "no-store");
        let status = response.status();
        let body = axum::body::to_bytes(response.into_body(), usize::MAX)
            .await
            .unwrap();
        (status, serde_json::from_slice(&body).ok())
    }

    async fn ask(cache: &Arc<Cache>) -> (StatusCode, Option<Value>) {
        answered(pick(State(cache.clone())).await).await
    }

    async fn ask_about_repository(
        cache: &Arc<Cache>,
        owner: &str,
        repo: &str,
    ) -> (StatusCode, Option<Value>) {
        let path = Path((owner.to_owned(), repo.to_owned()));
        answered(repository(State(cache.clone()), path).await).await
    }

    async fn ask_about_organization(cache: &Arc<Cache>, org: &str) -> (StatusCode, Option<Value>) {
        answered(organization(State(cache.clone()), Path(org.to_owned())).await).await
    }

    /// GitHub's commit activity of 52 weeks, each with `days`.
    fn activity(days: [u64; 7]) -> String {
        let weeks: Vec<Value> = (0..52)
            .map(|week| {
                json!({
                    "week": SUNDAY - (51 - week) * 7 * 24 * 60 * 60,
                    "total": days.iter().sum::<u64>(),
                    "days": days,
                })
            })
            .collect();
        Value::from(weeks).to_string()
    }

    /// Weeks of commit activity, as [`activity_weeks`] reads them, of `commits` each and of
    /// `days`, if GitHub counted them.
    fn weeks(commits: &[u64], days: Option<[u64; 7]>) -> Vec<Week> {
        let count = i64::try_from(commits.len()).unwrap();
        commits
            .iter()
            .zip(0..)
            .map(|(commits, week)| Week {
                start: DateTimeUtc::from_timestamp(SUNDAY - (count - 1 - week) * 604_800, 0)
                    .unwrap(),
                commits: *commits,
                days,
            })
            .collect()
    }

    /// A punch card's hours, with `commits` in each of `hours` of each day.
    fn hours(hours: &[usize], commits: u64) -> [[u64; 24]; 7] {
        let mut card = [[0; 24]; 7];
        for day in &mut card {
            for hour in hours {
                day[*hour] = commits;
            }
        }
        card
    }

    #[tokio::test]
    async fn picks_are_repositories_and_organizations_someone_viewed() {
        let (cache, _) = cache(&[
            (
                "/repos/owner/repo",
                r#"{"full_name": "owner/repo", "private": false, "language": "Rust"}"#.into(),
            ),
            ("/orgs/acme", r#"{"login": "Acme"}"#.into()),
        ])
        .await;
        assert_eq!(ask(&cache).await, (StatusCode::NOT_FOUND, None));

        read(&cache, "/owner/repo", &["repos", "owner", "repo"]).await;
        assert_eq!(
            ask(&cache).await,
            (
                StatusCode::OK,
                Some(json!({"picks": [
                    {"kind": "repository", "name": "owner/repo", "language": "Rust"},
                ]}))
            )
        );

        read(&cache, "/acme", &["orgs", "acme"]).await;
        assert_eq!(
            ask(&cache).await,
            (
                StatusCode::OK,
                Some(json!({"picks": [
                    {"kind": "repository", "name": "owner/repo", "language": "Rust"},
                    {"kind": "organization", "name": "Acme"},
                ]}))
            )
        );
    }

    #[tokio::test]
    async fn what_is_told_is_read_from_the_shared_cache_alone() {
        let lists = r#"[
            {"name": "a", "full_name": "acme/a", "language": "Rust"},
            {"name": "b", "full_name": "acme/b", "language": "Rust"},
            {"name": "c", "full_name": "acme/c", "language": "Rust"},
            {"name": "d", "full_name": "acme/d", "language": "Go"}]"#;
        let (cache, stub) = cache(&[
            (
                "/repos/owner/repo/stats/commit_activity",
                activity([1, 0, 0, 0, 0, 0, 1]),
            ),
            ("/orgs/acme/repos", lists.into()),
        ])
        .await;

        // Nothing is cached yet, and GitHub is not asked.
        assert_eq!(
            ask_about_repository(&cache, "owner", "repo").await,
            (StatusCode::NOT_FOUND, None)
        );
        assert_eq!(
            ask_about_organization(&cache, "acme").await,
            (StatusCode::NOT_FOUND, None)
        );
        assert_eq!(stub.urls(), Vec::<String>::new());

        read(
            &cache,
            "/owner/repo",
            &["repos", "owner", "repo", "stats", "commit_activity"],
        )
        .await;
        let list = cache
            .get_list_of(
                &visitor(),
                "/acme",
                &repositories_path("acme"),
                cache.org_repositories(),
                &REPOSITORY_FIELDS,
            )
            .await;
        assert!(matches!(list, Ok(Outcome::Data(_))), "{list:?}");
        let asked = stub.urls().len();

        assert_eq!(
            ask_about_repository(&cache, "owner", "repo").await,
            (
                StatusCode::OK,
                Some(json!({"insight": {"kind": "weekend", "share": 1.0}}))
            )
        );
        assert_eq!(
            ask_about_organization(&cache, "acme").await,
            (
                StatusCode::OK,
                Some(json!({"insight": {"kind": "language", "language": "Rust", "share": 0.75}}))
            )
        );
        // By the name as GitHub spells it, as the cache keeps it.
        assert_eq!(
            ask_about_repository(&cache, "Owner", "Repo").await,
            (StatusCode::NOT_FOUND, None)
        );
        assert_eq!(stub.urls().len(), asked);

        // Names that cannot be a repository's or an account's.
        assert_eq!(
            ask_about_repository(&cache, "-owner", "repo").await,
            (StatusCode::BAD_REQUEST, None)
        );
        assert_eq!(
            ask_about_repository(&cache, "owner", "..").await,
            (StatusCode::BAD_REQUEST, None)
        );
        assert_eq!(
            ask_about_organization(&cache, "-acme").await,
            (StatusCode::BAD_REQUEST, None)
        );
    }

    #[test]
    fn a_repository_is_told_of_by_the_first_habit_that_stands_out() {
        let weekend = Some([3, 1, 1, 1, 1, 1, 2]);
        let tuesday = Some([0, 1, 4, 1, 1, 1, 0]);
        let even = Some([0, 1, 1, 1, 1, 1, 0]);
        let weekend_only = Some([1, 0, 0, 0, 0, 0, 1]);

        // Night owls: from 22:00 to 06:00, a third of the hours, or more.
        let night = hours(&[22, 23, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13], 1);
        assert_eq!(
            repository_insight(&weeks(&[10; 4], weekend), Some(&night)),
            Some(json!({"kind": "night", "share": 0.5}))
        );
        let day = hours(&[9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 21, 22], 1);
        assert_eq!(
            repository_insight(&weeks(&[10; 4], weekend), Some(&day)),
            Some(json!({"kind": "weekend", "share": 0.5}))
        );

        // Then weekends, or the busiest day of the week.
        assert_eq!(
            repository_insight(&weeks(&[8; 4], tuesday), None),
            Some(json!({"kind": "weekday", "day": 2, "share": 0.5}))
        );
        assert_eq!(
            repository_insight(&weeks(&[1, 9, 5, 9, 2], even), None),
            Some(json!({"kind": "busiest_week", "week": "2026-10-11", "commits": 9}))
        );

        // Fewer than 20 commits make no habit, but still a busiest week.
        assert_eq!(
            repository_insight(&weeks(&[0, 3, 0, 2], weekend_only), Some(&hours(&[23], 1))),
            Some(json!({"kind": "busiest_week", "week": "2026-10-04", "commits": 3}))
        );

        // Weeks that GitHub did not count by day, and a repository without commits.
        assert_eq!(
            repository_insight(&weeks(&[10; 4], None), None),
            Some(json!({"kind": "busiest_week", "week": "2026-10-18", "commits": 10}))
        );
        assert_eq!(repository_insight(&weeks(&[0; 52], even), None), None);
        assert_eq!(repository_insight(&[], Some(&hours(&[], 0))), None);
    }

    #[test]
    fn an_organization_is_told_of_by_a_language_of_half_its_repositories() {
        let list = |languages: &[Value], truncated| List {
            items: languages
                .iter()
                .map(|language| json!({ "language": language }))
                .collect(),
            truncated,
        };
        let go = json!("Go");
        let rust = json!("Rust");
        assert_eq!(
            organization_insight(&list(
                &[go.clone(), go.clone(), rust.clone(), Value::Null],
                false
            )),
            Some(json!({"kind": "language", "language": "Go", "share": 0.5}))
        );
        // Fewer than half, too few repositories, or not all of them.
        assert_eq!(
            organization_insight(&list(
                &[go.clone(), rust.clone(), Value::Null, Value::Null],
                false
            )),
            None
        );
        assert_eq!(
            organization_insight(&list(&[go.clone(), go.clone(), go.clone()], false)),
            None
        );
        assert_eq!(
            organization_insight(&list(&[go.clone(), go.clone(), go.clone(), go], true)),
            None
        );
        assert_eq!(
            organization_insight(&list(&[const { Value::Null }; 4], false)),
            None
        );
    }
}
