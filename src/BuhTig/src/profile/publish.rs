//! A published profile (FR-PROF-09, FR-PROF-10): what its user's profile told of their public
//! activity when it was last read for them, and nothing more (DR-01), at `/-/u/{login}`, until
//! they stop publishing it or delete their data (DR-04). It is kept up to date as its user
//! opens their own profile, and never told older than it was.

use sea_orm::entity::prelude::{ChronoUtc, DateTimeUtc};
use sea_orm::{
    ActiveModelTrait, ColumnTrait, DatabaseConnection, DbErr, EntityTrait, QueryFilter, QueryOrder,
    Set,
};
use serde_json::{Value, json};

use super::read::iso;
use crate::card::ProfileCard;
use crate::entity::{profile, user};

/// The version of what a published profile keeps, which one that keeps something else is
/// not.
const VERSION: u64 = 1;

/// A published profile: whose it is, what it shows, when that is as of, and when its user
/// first published it and last changed it.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Published {
    pub(crate) login: String,
    /// The year, as [`super::read::Year::to_json`] tells it.
    pub(crate) year: Value,
    pub(crate) as_of: DateTimeUtc,
    pub(crate) published_at: DateTimeUtc,
    pub(crate) updated_at: DateTimeUtc,
}

impl Published {
    /// Where it is published, such as `/-/u/mona`.
    pub(crate) fn path(&self) -> String {
        format!("/-/u/{}", self.login)
    }

    /// What its user is told of it: where it is, and when what it shows is as of, when they
    /// published it, and when it last changed.
    pub(crate) fn to_json(&self) -> Value {
        json!({
            "path": self.path(),
            "as_of": iso(self.as_of),
            "published_at": iso(self.published_at),
            "updated_at": iso(self.updated_at),
        })
    }

    /// What anyone is told of it, for its page: `{"year": …, "as_of": …}`.
    pub(crate) fn public_json(&self) -> Value {
        json!({"year": self.year, "as_of": iso(self.as_of)})
    }

    /// Its card, if its year can be told as one.
    pub(crate) fn card(&self) -> Option<ProfileCard> {
        ProfileCard::of(&self.year)
    }
}

/// What a published profile keeps of `year`, as of `as_of`.
fn snapshot(year: &Value, as_of: DateTimeUtc) -> Value {
    json!({"v": VERSION, "year": year, "as_of": iso(as_of)})
}

/// The profile that `row` keeps, if it can be read: `None`, and an error logged, if not.
fn published(row: profile::Model) -> Option<Published> {
    let snapshot = &row.snapshot;
    let read = || -> Option<(Value, DateTimeUtc)> {
        if snapshot.get("v")?.as_u64()? != VERSION {
            return None;
        }
        let year = snapshot.get("year")?.clone();
        ProfileCard::of(&year)?;
        Some((year, snapshot.get("as_of")?.as_str()?.parse().ok()?))
    };
    match read() {
        Some((year, as_of)) => Some(Published {
            login: row.login,
            year,
            as_of,
            published_at: row.published_at,
            updated_at: row.updated_at,
        }),
        None => {
            tracing::error!(id = row.id, "cannot read a published profile");
            None
        }
    }
}

/// The profile that `user_id` publishes, if they publish one.
pub(crate) async fn of_user(
    db: &DatabaseConnection,
    user_id: i64,
) -> Result<Option<Published>, DbErr> {
    let row = profile::Entity::find()
        .filter(profile::Column::UserId.eq(user_id))
        .one(db)
        .await?;
    Ok(row.and_then(published))
}

/// The profile published at `/-/u/{login}`, whatever the case of `login`, if one is: of a
/// user who is still known by that login when they sign in, so that one who has renamed
/// themselves on GitHub is no longer found by their old login. Of two, as when a login that
/// one user gave up was taken by another, the latest to change.
pub(crate) async fn at(db: &DatabaseConnection, login: &str) -> Result<Option<Published>, DbErr> {
    let key = login.to_lowercase();
    let rows = profile::Entity::find()
        .filter(profile::Column::LoginKey.eq(&key))
        .order_by_desc(profile::Column::UpdatedAt)
        .all(db)
        .await?;
    for row in rows {
        let owner = user::Entity::find_by_id(row.user_id).one(db).await?;
        if owner.is_some_and(|owner| owner.login.to_lowercase() == key) {
            return Ok(published(row));
        }
    }
    Ok(None)
}

/// Publishes `year`, as of `as_of`, of `user_id`, whose login is `login`, or keeps what they
/// published if it is newer: the profile as it is then published.
pub(crate) async fn publish(
    db: &DatabaseConnection,
    user_id: i64,
    login: &str,
    year: &Value,
    as_of: DateTimeUtc,
) -> Result<Option<Published>, DbErr> {
    let now = ChronoUtc::now();
    let before = profile::Entity::find()
        .filter(profile::Column::UserId.eq(user_id))
        .one(db)
        .await?;
    let row = match before {
        Some(row) if published(row.clone()).is_some_and(|before| before.as_of > as_of) => row,
        Some(row) => {
            let mut row: profile::ActiveModel = row.into();
            row.login = Set(login.to_owned());
            row.login_key = Set(login.to_lowercase());
            row.snapshot = Set(snapshot(year, as_of));
            row.updated_at = Set(now);
            row.update(db).await?
        }
        None => {
            profile::ActiveModel {
                user_id: Set(user_id),
                login: Set(login.to_owned()),
                login_key: Set(login.to_lowercase()),
                snapshot: Set(snapshot(year, as_of)),
                published_at: Set(now),
                updated_at: Set(now),
                ..Default::default()
            }
            .insert(db)
            .await?
        }
    };
    Ok(published(row))
}

/// Brings the profile that `user_id` publishes, if they still do, up to `year`, as of
/// `as_of`, of their login `login`, which is newer than what it shows: the profile as it is
/// then. It never publishes one, so that a profile that its user stops publishing as it is
/// read stays unpublished.
pub(crate) async fn update(
    db: &DatabaseConnection,
    user_id: i64,
    login: &str,
    year: &Value,
    as_of: DateTimeUtc,
) -> Result<Option<Published>, DbErr> {
    let result = profile::Entity::update_many()
        .col_expr(profile::Column::Login, login.into())
        .col_expr(profile::Column::LoginKey, login.to_lowercase().into())
        .col_expr(profile::Column::Snapshot, snapshot(year, as_of).into())
        .col_expr(profile::Column::UpdatedAt, ChronoUtc::now().into())
        .filter(profile::Column::UserId.eq(user_id))
        .exec(db)
        .await?;
    match result.rows_affected {
        0 => Ok(None),
        _ => of_user(db, user_id).await,
    }
}

/// Stops publishing `user_id`'s profile, if they publish one: its page is not found from now
/// on.
pub(crate) async fn stop(db: &DatabaseConnection, user_id: i64) -> Result<(), DbErr> {
    profile::Entity::delete_many()
        .filter(profile::Column::UserId.eq(user_id))
        .exec(db)
        .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_snapshot_keeps_the_year_and_when_it_is_as_of_alone() {
        let year = json!({"login": "mona"});
        let as_of: DateTimeUtc = "2026-12-09T12:00:00.123Z".parse().unwrap();
        let kept = snapshot(&year, as_of);
        let mut keys: Vec<&String> = kept.as_object().unwrap().keys().collect();
        keys.sort();
        assert_eq!(keys, ["as_of", "v", "year"]);
        assert_eq!(kept["as_of"], "2026-12-09T12:00:00.123Z");
    }
}
