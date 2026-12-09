//! A profile that its user publishes (FR-PROF-09, FR-PROF-10): what their profile tells of
//! their public activity, as of when it was last read, at `/-/u/{login}`, until they stop
//! publishing it or delete their data (DR-04). A user publishes one at most.

use sea_orm::entity::prelude::*;

#[sea_orm::model]
#[derive(Clone, Debug, PartialEq, Eq, DeriveEntityModel)]
#[sea_orm(table_name = "profiles")]
pub struct Model {
    #[sea_orm(primary_key)]
    pub id: i64,
    #[sea_orm(unique)]
    pub user_id: i64,
    #[sea_orm(belongs_to, from = "user_id", to = "id", on_delete = "Cascade")]
    pub user: BelongsTo<super::user::Entity>,
    /// Their login, as GitHub spelled it when what it shows was read.
    pub login: String,
    /// Their login in lowercase, which its page is found by, whatever the case of its path.
    /// Not unique: GitHub lets a login that one user gave up be taken by another, who may
    /// publish theirs before the first signs in again.
    #[sea_orm(indexed)]
    pub login_key: String,
    /// What it shows, and nothing more (DR-01): `{"v": 1, "year": …, "as_of": …}`.
    #[sea_orm(column_type = "JsonBinary")]
    pub snapshot: Json,
    pub published_at: DateTimeUtc,
    pub updated_at: DateTimeUtc,
}

impl ActiveModelBehavior for ActiveModel {}
