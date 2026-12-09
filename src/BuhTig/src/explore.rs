//! Explore (SRS §4.26): a page of what is busy among the repositories that this BuhTig knows,
//! at `/-/explore`, and a repository of the day, the same for everyone that day, which the
//! home pages show too.
//!
//! BuhTig knows only what people opened on it, so Explore tells only what the shared cache
//! holds, which is only public data (FR-DATA-04), however old, as "Surprise me" picks
//! (FR-PLAY-02). It asks GitHub nothing, counts towards no visitor's limit (FR-DATA-10), and
//! reads no session. It lists repositories, never who opened them, and keeps no count of
//! views (NFR-PRIV-02): what it keeps is the name of each day's repository, for 30 days, so
//! that the day's stays the day's and is not picked again soon. Operators may keep
//! repositories off it (FR-EXPL-05). In private mode there is none (FR-EXPL-06).

mod pick;
mod snapshot;

use std::collections::{BTreeSet, HashMap};
use std::sync::Arc;

use axum::extract::{RawQuery, State};
use axum::http::StatusCode;
use axum::response::Response;
use sea_orm::entity::prelude::{ChronoUtc, DateTimeUtc};
use sea_orm::sea_query::prelude::chrono::{Days, NaiveDate, TimeDelta};
use sea_orm::sea_query::{Expr, OnConflict};
use sea_orm::{ColumnTrait, DatabaseConnection, DbErr, EntityTrait, QueryFilter, QueryOrder, Set};
use serde_json::{Value, json};
use tokio::sync::Mutex;
use tracing::error;

use self::pick::Reason;
use self::snapshot::{Row, View};
use crate::cache::Cache;
use crate::card;
use crate::entity::explore_pick;
use crate::milestones::{Figure, Kind};
use crate::repositories::{self, respond, status};
use crate::surprise;

/// How many days a repository of the day is kept for, and not picked again for while others
/// may be (FR-EXPL-03): housekeeping deletes it then.
pub const KEPT_DAYS: i64 = pick::NO_REPEAT_DAYS;

/// How long what Explore read of the shared cache is shown for before it reads it anew:
/// every repository opened since shows up at most this late.
const REREAD: TimeDelta = TimeDelta::minutes(10);

pub struct Explore {
    cache: Arc<Cache>,
    db: DatabaseConnection,
    /// Owners and `owner/repo` names, in lowercase, that it never shows (FR-EXPL-05).
    hidden: BTreeSet<String>,
    /// What it read last, and when. Held while it reads anew, so that requests together wait
    /// for one read.
    memo: Mutex<Option<Memo>>,
}

struct Memo {
    read_at: DateTimeUtc,
    rows: Arc<Vec<Row>>,
}

/// The repository of the day, and why it is worth a look (FR-EXPL-03, FR-EXPL-04).
pub struct Today {
    pub day: NaiveDate,
    row: Row,
    reason: Reason,
}

impl Explore {
    pub fn new(cache: Arc<Cache>, db: DatabaseConnection, hidden: BTreeSet<String>) -> Explore {
        Explore {
            cache,
            db,
            hidden,
            memo: Mutex::new(None),
        }
    }

    /// The page of repositories that `query` asks for, as of `now`, as [`list`] answers.
    pub async fn list_at(&self, query: Option<&str>, now: DateTimeUtc) -> Result<Value, DbErr> {
        let rows = self.rows(now).await?;
        Ok(snapshot::page(&rows, &View::read(query), now.date_naive()))
    }

    /// The repository of the day of `now`, unless the shared cache holds none that may be.
    pub async fn today_at(&self, now: DateTimeUtc) -> Result<Option<Today>, DbErr> {
        let Some(row) = self.pick(now).await? else {
            return Ok(None);
        };
        let day = now.date_naive();
        let reason = match pick::told(&row, day) {
            Some(reason) => reason,
            None => match self.insight(&row).await {
                Some(insight) => Reason::Insight(insight),
                None => Reason::Stars(row.stars),
            },
        };
        Ok(Some(Today { day, row, reason }))
    }

    /// What it read of the shared cache, as of `now`: what it read last if that was in the
    /// last 10 minutes, on the same day, and else what it reads anew. If it cannot read anew,
    /// what it read last that day stands.
    async fn rows(&self, now: DateTimeUtc) -> Result<Arc<Vec<Row>>, DbErr> {
        let mut memo = self.memo.lock().await;
        if let Some(memo) = memo.as_ref() {
            let age = now - memo.read_at;
            let same_day = memo.read_at.date_naive() == now.date_naive();
            if age >= TimeDelta::zero() && age < REREAD && same_day {
                return Ok(memo.rows.clone());
            }
        }
        match snapshot::read(&self.cache, &self.hidden, now).await {
            Ok(rows) => {
                let rows = Arc::new(rows);
                *memo = Some(Memo {
                    read_at: now,
                    rows: rows.clone(),
                });
                Ok(rows)
            }
            Err(error) => match memo.as_ref() {
                Some(memo) if memo.read_at.date_naive() == now.date_naive() => {
                    error!("cannot read what Explore lists anew: {error}");
                    Ok(memo.rows.clone())
                }
                _ => Err(error),
            },
        }
    }

    /// The repository of the day of `now`: the one kept for the day, while the shared cache
    /// holds it and it is not hidden, and else one picked anew and kept, unless another
    /// instance kept one first.
    ///
    /// The one kept is looked for in the shared cache itself, not only in what this instance
    /// read of it, which may be older than the pick, or leave it out among more: so that no
    /// instance picks anew while the one kept is still there to show.
    async fn pick(&self, now: DateTimeUtc) -> Result<Option<Row>, DbErr> {
        let today = now.date_naive();
        let rows = self.rows(now).await?;
        let kept = match self.kept(today).await? {
            Some(kept) => kept,
            None => {
                let picked = self.picked(today).await?;
                let Some(chosen) = pick::choose(today, &rows, &picked) else {
                    return Ok(None);
                };
                let pick = explore_pick::ActiveModel {
                    day: Set(today),
                    name: Set(chosen.name.clone()),
                };
                explore_pick::Entity::insert(pick)
                    .on_conflict(
                        OnConflict::column(explore_pick::Column::Day)
                            .do_nothing()
                            .to_owned(),
                    )
                    .exec_without_returning(&self.db)
                    .await?;
                // Whichever instance kept one first, that one is the day's.
                let Some(kept) = self.kept(today).await? else {
                    return Ok(None);
                };
                kept
            }
        };
        if let Some(row) = self.row(&rows, &kept, now).await? {
            return Ok(Some(row));
        }
        // It has gone from the shared cache, or been hidden since.
        let picked = self.picked(today).await?;
        let Some(chosen) = pick::choose(today, &rows, &picked) else {
            return Ok(None);
        };
        explore_pick::Entity::update_many()
            .col_expr(explore_pick::Column::Name, Expr::value(chosen.name.clone()))
            .filter(explore_pick::Column::Day.eq(today))
            .filter(explore_pick::Column::Name.eq(kept))
            .exec(&self.db)
            .await?;
        match self.kept(today).await? {
            Some(kept) => self.row(&rows, &kept, now).await,
            None => Ok(None),
        }
    }

    /// The row of the repository `name`: from `rows`, or else as the shared cache holds it,
    /// unless it does not, or it is hidden.
    async fn row(&self, rows: &[Row], name: &str, now: DateTimeUtc) -> Result<Option<Row>, DbErr> {
        if let Some(row) = find(rows, name) {
            return Ok(Some(row.clone()));
        }
        snapshot::read_one(&self.cache, &self.hidden, name, now).await
    }

    /// The name of the repository kept for `day`, if one is.
    async fn kept(&self, day: NaiveDate) -> Result<Option<String>, DbErr> {
        let kept = explore_pick::Entity::find_by_id(day).one(&self.db).await?;
        Ok(kept.map(|kept| kept.name))
    }

    /// The repositories picked in the 30 days before `today`, by their names in lowercase, with
    /// the last day each was.
    async fn picked(&self, today: NaiveDate) -> Result<HashMap<String, NaiveDate>, DbErr> {
        let since = days_before(today, pick::NO_REPEAT_DAYS);
        let picks = explore_pick::Entity::find()
            .filter(explore_pick::Column::Day.gte(since))
            .filter(explore_pick::Column::Day.lt(today))
            .order_by_asc(explore_pick::Column::Day)
            .all(&self.db)
            .await?;
        Ok(picks
            .into_iter()
            .map(|pick| (pick.name.to_ascii_lowercase(), pick.day))
            .collect())
    }

    /// What "Surprise me" would tell of `row` (FR-PLAY-03), from what the shared cache holds
    /// of its commit activity and its punch card, however old, if anything.
    async fn insight(&self, row: &Row) -> Option<Value> {
        let (activity, card) = (
            repositories::activity(&row.name),
            repositories::punch_card_path(&row.name),
        );
        let (activity, card) = tokio::join!(
            self.cache.stored_shared(&activity),
            self.cache.stored_shared(&card),
        );
        let (activity, card) = match (activity, card) {
            (Ok(activity), Ok(card)) => (activity, card),
            (Err(error), _) | (_, Err(error)) => {
                error!("cannot read what to tell of the repository of the day: {error}");
                return None;
            }
        };
        let weeks = activity
            .and_then(|activity| repositories::activity_weeks(&activity.data))
            .unwrap_or_default();
        let hours = card.and_then(|card| repositories::punch_hours(&card.data));
        surprise::repository_insight(&weeks, hours.as_ref())
    }
}

/// The row of `rows` named `name`, whatever its case.
fn find<'a>(rows: &'a [Row], name: &str) -> Option<&'a Row> {
    rows.iter().find(|row| row.name.eq_ignore_ascii_case(name))
}

/// The day `days` days before `day`.
fn days_before(day: NaiveDate, days: i64) -> NaiveDate {
    let days = Days::new(u64::try_from(days).unwrap_or(0));
    day.checked_sub_days(days).unwrap_or(NaiveDate::MIN)
}

impl Today {
    /// `owner/repo`, as GitHub spells it.
    pub fn name(&self) -> &str {
        &self.row.name
    }

    /// `owner/repo` as the shared cache holds it, where its summary card is.
    pub fn held_as(&self) -> &str {
        &self.row.held_as
    }

    /// How the UI is told it,
    ///
    /// ```json
    /// {"day": "2026-12-09", "repository": {…}, "reason": {"kind": "commits", …}}
    /// ```
    ///
    /// with the repository as Explore lists it, and the reason as [`Reason::value`] tells it.
    fn value(&self) -> Value {
        json!({
            "day": self.day.to_string(),
            "repository": self.row.value(),
            "reason": self.reason.value(),
        })
    }

    /// Why it is worth a look, in a sentence, as a link preview tells it (FR-EXPL-07), such as
    /// "acme/rocket passed 1,000 stars on 2 Dec 2026." The UI tells it in its own words
    /// (`src/app/explore/messages.ts`).
    pub fn sentence(&self) -> String {
        let name = &self.row.name;
        let on = |day: NaiveDate| day.format(card::DAY).to_string();
        match &self.reason {
            Reason::Milestone(milestone) => match &milestone.kind {
                Kind::Anniversary { years } => format!(
                    "{name} turned {} old on {}.",
                    card::counted(u64::from(*years), "year", "years"),
                    on(milestone.day)
                ),
                Kind::Release { number, tag } => format!(
                    "{name} published its {} release, {tag}, on {}.",
                    card::ordinal(*number),
                    on(milestone.day)
                ),
                Kind::Passed { figure, round } => {
                    let (one, many) = match figure {
                        Figure::Repositories => ("repository", "repositories"),
                        Figure::Stars => ("star", "stars"),
                        Figure::Forks => ("fork", "forks"),
                        Figure::Contributors => ("contributor", "contributors"),
                    };
                    format!(
                        "{name} passed {} on {}.",
                        card::counted(*round, one, many),
                        on(milestone.day)
                    )
                }
            },
            Reason::Release(release) => {
                format!("{name} published {} on {}.", release.tag, on(release.day))
            }
            Reason::Commits(commits) => format!(
                "{name} had {} in the last 4 weeks.",
                card::counted(*commits, "commit", "commits")
            ),
            Reason::Insight(insight) => insight_sentence(name, insight),
            Reason::Stars(stars) => {
                format!("{name} has {}.", card::counted(*stars, "star", "stars"))
            }
        }
    }
}

/// What "Surprise me" tells of the repository `name` (FR-PLAY-03), in a sentence.
fn insight_sentence(name: &str, insight: &Value) -> String {
    let percent = || {
        let share = insight.get("share").and_then(Value::as_f64).unwrap_or(0.0);
        format!("{:.0}%", share * 100.0)
    };
    match insight.get("kind").and_then(Value::as_str) {
        Some("night") => format!(
            "{} of the commits to {name} were made between 22:00 and 06:00.",
            percent()
        ),
        Some("weekend") => format!(
            "{} of the commits to {name} were made on weekends.",
            percent()
        ),
        Some("weekday") => {
            let day = insight.get("day").and_then(Value::as_u64).unwrap_or(0);
            let day = card::weekday(u8::try_from(day % 7).unwrap_or(0), false);
            format!(
                "{} of the commits to {name} were made on {day}s.",
                percent()
            )
        }
        _ => {
            let commits = insight.get("commits").and_then(Value::as_u64).unwrap_or(0);
            format!(
                "The busiest week of {name} in the past year had {}.",
                card::counted(commits, "commit", "commits")
            )
        }
    }
}

/// `/-/api/explore`: a page of the repositories that the shared cache holds, in the order
/// and of the language that its query asks for, as [`snapshot::page`] tells it. 404 in
/// private mode, where there is no Explore (FR-EXPL-06), and 503 if the database cannot be
/// read.
pub async fn list(
    State(explore): State<Option<Arc<Explore>>>,
    RawQuery(query): RawQuery,
) -> Response {
    let Some(explore) = explore else {
        return status(StatusCode::NOT_FOUND);
    };
    match explore.list_at(query.as_deref(), ChronoUtc::now()).await {
        Ok(page) => respond(page),
        Err(error) => {
            error!("cannot read what Explore lists: {error}");
            status(StatusCode::SERVICE_UNAVAILABLE)
        }
    }
}

/// `/-/api/explore/today`: the repository of the day, as [`Today::value`] tells it, the same
/// for everyone all day. 404 while the shared cache holds none that may be, and in private
/// mode, and 503 if the database cannot be read.
pub async fn today(State(explore): State<Option<Arc<Explore>>>) -> Response {
    let Some(explore) = explore else {
        return status(StatusCode::NOT_FOUND);
    };
    match explore.today_at(ChronoUtc::now()).await {
        Ok(Some(today)) => respond(today.value()),
        Ok(None) => status(StatusCode::NOT_FOUND),
        Err(error) => {
            error!("cannot read the repository of the day: {error}");
            status(StatusCode::SERVICE_UNAVAILABLE)
        }
    }
}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use axum::body::to_bytes;
    use axum::http::header;
    use sea_orm::{ActiveModelTrait, PaginatorTrait};
    use url::Url;

    use super::*;
    use crate::config::{CacheConfig, DatabaseConfig, LimitsConfig, Secret};
    use crate::db;
    use crate::entity::cache_entry::{self, Scope};
    use crate::entity::{credential, user};
    use crate::github::stub::{Stub, answer, client};
    use crate::test_cluster::cluster;

    /// A Tuesday, 20 October 2026, at noon UTC: its week began on Sunday the 18th.
    fn now() -> DateTimeUtc {
        "2026-10-20T12:00:00Z".parse().unwrap()
    }

    fn later(minutes: i64) -> DateTimeUtc {
        now() + TimeDelta::minutes(minutes)
    }

    /// A shared cache on a database of its own, in front of a GitHub that is never to be
    /// asked anything.
    async fn setup() -> (Arc<Cache>, Arc<Stub>, DatabaseConnection) {
        let stub = Stub::new(|_| answer(500, &[], "{}"));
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
            db.clone(),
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
        (cache, stub, db)
    }

    fn explore(cache: &Arc<Cache>, db: &DatabaseConnection, hidden: &[&str]) -> Explore {
        let hidden = hidden
            .iter()
            .map(|name| name.to_ascii_lowercase())
            .collect();
        Explore::new(cache.clone(), db.clone(), hidden)
    }

    /// Puts `data` in `scope` under `key`, as GitHub gave it at `at`, with the round numbers
    /// it `passed`.
    async fn hold_in(
        db: &DatabaseConnection,
        scope: Scope,
        credential: Option<i64>,
        key: &str,
        data: Value,
        at: DateTimeUtc,
        passed: Option<Value>,
    ) {
        cache_entry::ActiveModel {
            scope: Set(scope.key()),
            resource_key: Set(key.to_owned()),
            user_id: Set(scope.user_id()),
            credential_id: Set(credential),
            data: Set(data),
            fetched_at: Set(at),
            expires_at: Set(at),
            etag: Set(None),
            passed: Set(passed),
            ..Default::default()
        }
        .insert(db)
        .await
        .unwrap();
    }

    async fn hold(db: &DatabaseConnection, key: &str, data: Value, at: DateTimeUtc) {
        hold_in(db, Scope::Shared, None, key, data, at, None).await;
    }

    fn repository(full_name: &str, stars: u64) -> Value {
        let owner = full_name.split_once('/').unwrap().0;
        json!({
            "full_name": full_name,
            "private": false,
            "visibility": "public",
            "owner": {"login": owner, "avatar_url": format!("https://avatars.example/{owner}")},
            "description": "Things",
            "language": "Rust",
            "stargazers_count": stars,
            "forks_count": 2,
            "pushed_at": "2026-10-19T08:00:00Z",
            "created_at": "2020-03-01T00:00:00Z",
        })
    }

    /// Commit activity with `commits` in each of the weeks starting on `sundays`.
    fn activity(sundays: &[&str], commits: u64) -> Value {
        let weeks: Vec<Value> = sundays
            .iter()
            .map(|sunday| {
                let start = sunday
                    .parse::<NaiveDate>()
                    .unwrap()
                    .and_time(Default::default())
                    .and_utc();
                json!({"week": start.timestamp(), "total": commits, "days": [0, commits, 0, 0, 0, 0, 0]})
            })
            .collect();
        Value::Array(weeks)
    }

    /// Public repositories `acme/r0` to `acme/r{count - 1}`, each with commits this week.
    async fn busy(db: &DatabaseConnection, count: usize) {
        for n in 0..count {
            let name = format!("acme/r{n}");
            hold(
                db,
                &format!("/repos/{name}"),
                repository(&name, 10),
                later(-60),
            )
            .await;
            let key = format!("/repos/{name}/stats/commit_activity");
            hold(db, &key, activity(&["2026-10-18"], 3), later(-60)).await;
        }
    }

    fn names(page: &Value) -> Vec<&str> {
        page["repositories"]
            .as_array()
            .unwrap()
            .iter()
            .map(|row| row["name"].as_str().unwrap())
            .collect()
    }

    async fn picks(db: &DatabaseConnection) -> Vec<(NaiveDate, String)> {
        explore_pick::Entity::find()
            .order_by_asc(explore_pick::Column::Day)
            .all(db)
            .await
            .unwrap()
            .into_iter()
            .map(|pick| (pick.day, pick.name))
            .collect()
    }

    /// FR-EXPL-01, FR-EXPL-02, FR-EXPL-06.
    #[tokio::test]
    async fn explore_lists_what_the_shared_cache_holds_public_and_asks_github_nothing() {
        let (cache, stub, db) = setup().await;
        // Opened as `/acme/rocket`, which GitHub spells `Acme/Rocket`, three years old
        // yesterday, past 1,000 stars on the 15th; and what is under it, read by GitHub's
        // names, as its dashboard reads them.
        let mut rocket = repository("Acme/Rocket", 1_200);
        rocket["created_at"] = json!("2023-10-19T09:00:00Z");
        let passed = json!({"stars": {"round": 1000, "at": "2026-10-15T09:00:00.000Z"}});
        hold_in(
            &db,
            Scope::Shared,
            None,
            "/repos/acme/rocket",
            rocket,
            later(-60),
            Some(passed),
        )
        .await;
        let weeks = [
            "2026-09-20",
            "2026-09-27",
            "2026-10-04",
            "2026-10-11",
            "2026-10-18",
        ];
        hold(
            &db,
            "/repos/Acme/Rocket/stats/commit_activity",
            activity(&weeks, 5),
            later(-60),
        )
        .await;
        hold(
            &db,
            "/repos/Acme/Rocket/releases/latest optional",
            json!({"found": true, "data": {"tag_name": "v2.0.0", "published_at": "2026-10-10T10:00:00Z"}}),
            later(-60),
        )
        .await;
        // Its 10th release, a milestone (FR-STRK-04).
        let releases: Vec<Value> = (0..10)
            .map(|n| {
                json!({"tag_name": format!("v{}.0.0", 2 - n.min(2)), "draft": false,
                       "published_at": format!("2026-10-{:02}T10:00:00Z", 10 - n)})
            })
            .collect();
        hold(
            &db,
            &format!(
                "/repos/Acme/Rocket/releases limit=100 fields={}",
                repositories::RELEASE_FIELDS.join(",")
            ),
            json!({"items": releases, "truncated": false}),
            later(-60),
        )
        .await;
        // One with nothing under it but what a token user's PAT read, which is theirs alone.
        hold(
            &db,
            "/repos/acme/plain",
            repository("acme/plain", 5),
            later(-30),
        )
        .await;
        let hubot = user::ActiveModel {
            github_id: Set(2),
            login: Set("hubot".to_owned()),
            name: Set(None),
            avatar_url: Set("https://avatars.githubusercontent.com/u/2".to_owned()),
            created_at: Set(now()),
            last_sign_in_at: Set(now()),
            ..Default::default()
        }
        .insert(&db)
        .await
        .unwrap();
        let pat = credential::ActiveModel {
            user_id: Set(hubot.id),
            kind: Set(credential::Kind::Pat),
            encrypted_value: Set(vec![1, 2, 3]),
            status: Set(Some(credential::PatStatus::Valid)),
            ..Default::default()
        }
        .insert(&db)
        .await
        .unwrap();
        let private = Scope::User(hubot.id);
        for (key, data) in [
            (
                "/repos/acme/plain/stats/commit_activity",
                activity(&["2026-10-18"], 9),
            ),
            ("/repos/acme/mine", repository("acme/mine", 1)),
        ] {
            hold_in(&db, private, Some(pat.id), key, data, later(-10), None).await;
        }
        // As a safeguard, nothing that GitHub marks private, nor what is not a repository.
        let mut secret = repository("acme/secret", 99_999);
        secret["private"] = json!(true);
        hold(&db, "/repos/acme/secret", secret, later(-5)).await;
        hold(
            &db,
            "/repos/acme/odd",
            json!({"full_name": "../evil"}),
            later(-5),
        )
        .await;

        let explore = explore(&cache, &db, &[]);
        let busy = explore.list_at(None, now()).await.unwrap();
        assert_eq!(names(&busy), ["Acme/Rocket"]);
        assert_eq!(
            busy["repositories"][0],
            json!({
                "name": "Acme/Rocket",
                "card": "acme/rocket",
                "owner_avatar_url": "https://avatars.example/Acme",
                "description": "Things",
                "language": "Rust",
                "stars": 1200,
                "forks": 2,
                "pushed_at": "2026-10-19T08:00:00Z",
                "as_of": "2026-10-20",
                // The 4 weeks from 27 September on.
                "commits": 20,
                "release": {"tag": "v2.0.0", "published_at": "2026-10-10T10:00:00Z"},
                "milestone": {"kind": "anniversary", "years": 3, "day": "2026-10-19"},
            })
        );
        let starred = explore.list_at(Some("sort=stars"), now()).await.unwrap();
        assert_eq!(names(&starred), ["Acme/Rocket", "acme/plain"]);
        assert_eq!(starred["repositories"][1]["commits"], Value::Null);
        let releases = explore.list_at(Some("sort=releases"), now()).await.unwrap();
        assert_eq!(names(&releases), ["Acme/Rocket"]);

        // Of the milestones, the release and the stars are told before its anniversary.
        let today = explore.today_at(now()).await.unwrap().unwrap();
        assert_eq!(today.name(), "Acme/Rocket");
        assert_eq!(today.held_as(), "acme/rocket");
        assert_eq!(
            today.value()["reason"],
            json!({"kind": "milestone", "milestone":
                   {"kind": "passed", "figure": "stars", "round": 1000, "day": "2026-10-15"}})
        );
        assert_eq!(
            today.sentence(),
            "Acme/Rocket passed 1,000 stars on 15 Oct 2026."
        );
        assert_eq!(stub.urls(), Vec::<String>::new());
    }

    /// FR-EXPL-03: everyone is shown the same repository all day, whatever is opened since,
    /// whichever instance serves them.
    #[tokio::test]
    async fn the_repository_of_the_day_is_kept_for_the_day() {
        let (cache, _, db) = setup().await;
        busy(&db, 8).await;
        let first = explore(&cache, &db, &[]);
        let picked = first.today_at(now()).await.unwrap().unwrap();
        let name = picked.name().to_owned();
        let other = explore(&cache, &db, &[]);
        assert_eq!(
            other.today_at(later(1)).await.unwrap().unwrap().name(),
            name
        );

        // More are opened, and read anew, but the day's stays the day's.
        for n in 8..40 {
            let name = format!("acme/r{n}");
            hold(
                &db,
                &format!("/repos/{name}"),
                repository(&name, 10),
                later(5),
            )
            .await;
        }
        let read_anew = first.today_at(later(30)).await.unwrap().unwrap();
        assert_eq!(read_anew.name(), name);
        assert_eq!(picks(&db).await, [(now().date_naive(), name.clone())]);

        // The next day has its own, which is not the one of the day before.
        let tomorrow = first.today_at(later(24 * 60)).await.unwrap().unwrap();
        assert_ne!(tomorrow.name(), name);
        assert_eq!(picks(&db).await.len(), 2);
    }

    /// FR-EXPL-03: a repository kept for the day is shown even by an instance that read the
    /// shared cache before it was opened, rather than picked anew.
    #[tokio::test]
    async fn the_day_s_repository_is_found_beyond_what_an_instance_read() {
        let (cache, _, db) = setup().await;
        busy(&db, 3).await;
        let explore = explore(&cache, &db, &[]);
        explore.list_at(None, now()).await.unwrap();
        hold(
            &db,
            "/repos/acme/late",
            repository("acme/late", 1),
            later(1),
        )
        .await;
        explore_pick::ActiveModel {
            day: Set(now().date_naive()),
            name: Set("Acme/Late".to_owned()),
        }
        .insert(&db)
        .await
        .unwrap();
        let today = explore.today_at(later(2)).await.unwrap().unwrap();
        assert_eq!(today.name(), "acme/late");
        assert_eq!(
            today.value()["reason"],
            json!({"kind": "stars", "stars": 1})
        );
        assert_eq!(
            picks(&db).await,
            [(now().date_naive(), "Acme/Late".to_owned())]
        );
    }

    /// FR-EXPL-03, FR-EXPL-05: one that has gone from the shared cache, or that the operator
    /// hides, is replaced.
    #[tokio::test]
    async fn a_repository_of_the_day_that_has_gone_or_is_hidden_is_replaced() {
        let (cache, _, db) = setup().await;
        busy(&db, 6).await;
        let explore_all = explore(&cache, &db, &[]);
        let first = explore_all.today_at(now()).await.unwrap().unwrap();
        let first = first.name().to_owned();
        cache_entry::Entity::delete_many()
            .filter(cache_entry::Column::ResourceKey.eq(format!("/repos/{first}")))
            .exec(&db)
            .await
            .unwrap();
        // Once what it read is read anew.
        let second = explore_all.today_at(later(11)).await.unwrap().unwrap();
        let second = second.name().to_owned();
        assert_ne!(second, first);
        assert_eq!(picks(&db).await, [(now().date_naive(), second.clone())]);

        let hiding = explore(&cache, &db, &[&second.to_ascii_uppercase()]);
        let third = hiding.today_at(later(12)).await.unwrap().unwrap();
        assert_ne!(third.name(), second);
        assert_ne!(third.name(), first);
        let listed = hiding.list_at(Some("sort=stars"), later(12)).await.unwrap();
        assert!(!names(&listed).contains(&second.as_str()), "{listed}");

        // An owner hides all of theirs.
        let none = explore(&cache, &db, &["ACME"]);
        assert!(none.today_at(later(13)).await.unwrap().is_none());
        assert_eq!(
            none.list_at(Some("sort=stars"), later(13)).await.unwrap()["total"],
            0
        );
    }

    #[tokio::test]
    async fn without_repositories_there_is_none_of_the_day() {
        let (cache, _, db) = setup().await;
        let explore = explore(&cache, &db, &[]);
        assert!(explore.today_at(now()).await.unwrap().is_none());
        let listed = explore.list_at(None, now()).await.unwrap();
        assert_eq!(
            listed,
            json!({"sort": "commits", "language": null, "page": 1, "pages": 0, "total": 0,
                   "languages": [], "repositories": []})
        );
        assert_eq!(explore_pick::Entity::find().count(&db).await.unwrap(), 0);
    }

    /// FR-EXPL-04: without anything else to tell, what "Surprise me" would.
    #[tokio::test]
    async fn the_repository_of_the_day_is_told_by_its_insight_or_its_stars() {
        let (cache, _, db) = setup().await;
        hold(
            &db,
            "/repos/acme/owl",
            repository("acme/owl", 7),
            later(-60),
        )
        .await;
        // Commits long ago, many of them at night.
        hold(
            &db,
            "/repos/acme/owl/stats/commit_activity",
            activity(&["2026-05-03"], 30),
            later(-60),
        )
        .await;
        hold(
            &db,
            "/repos/acme/owl/stats/punch_card",
            json!([[1, 23, 20], [2, 12, 10]]),
            later(-60),
        )
        .await;
        let today = explore(&cache, &db, &[])
            .today_at(now())
            .await
            .unwrap()
            .unwrap();
        assert_eq!(
            today.value()["reason"],
            json!({"kind": "insight", "insight": {"kind": "night", "share": 0.67}})
        );
        assert_eq!(
            today.sentence(),
            "67% of the commits to acme/owl were made between 22:00 and 06:00."
        );
    }

    async fn ask(response: Response) -> (StatusCode, Value) {
        assert_eq!(response.headers()[header::CACHE_CONTROL], "no-store");
        let status = response.status();
        let body = to_bytes(response.into_body(), usize::MAX).await.unwrap();
        (status, serde_json::from_slice(&body).unwrap_or(Value::Null))
    }

    /// FR-EXPL-06: a private instance has no Explore.
    #[tokio::test]
    async fn without_explore_there_is_nothing() {
        let (status, _) = ask(list(State(None), RawQuery(None)).await).await;
        assert_eq!(status, StatusCode::NOT_FOUND);
        let (status, _) = ask(today(State(None)).await).await;
        assert_eq!(status, StatusCode::NOT_FOUND);
    }

    /// As of the time now, whatever the day these tests run on.
    #[tokio::test]
    async fn explore_answers_the_ui() {
        let (cache, _, db) = setup().await;
        busy(&db, 2).await;
        let explore = Some(Arc::new(explore(&cache, &db, &[])));
        let query = RawQuery(Some("sort=stars".to_owned()));
        let (status, body) = ask(list(State(explore.clone()), query).await).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(names(&body), ["acme/r0", "acme/r1"]);
        let (status, body) = ask(today(State(explore)).await).await;
        assert_eq!(status, StatusCode::OK);
        let name = body["repository"]["name"].as_str().unwrap();
        assert!(["acme/r0", "acme/r1"].contains(&name), "{body}");
        assert_eq!(body["day"], ChronoUtc::now().date_naive().to_string());
    }
}
