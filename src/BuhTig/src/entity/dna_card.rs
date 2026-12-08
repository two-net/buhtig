//! A Developer DNA card that its user shares (FR-DNA-08, FR-SHARE-22): what the card shows,
//! as of when they shared it, at a link of its own, until they stop sharing it or delete
//! their data (DR-04). A user shares one at most, and sharing again keeps its link.

use sea_orm::entity::prelude::*;

#[sea_orm::model]
#[derive(Clone, Debug, PartialEq, Eq, DeriveEntityModel)]
#[sea_orm(table_name = "dna_cards")]
pub struct Model {
    #[sea_orm(primary_key)]
    pub id: i64,
    #[sea_orm(unique)]
    pub user_id: i64,
    #[sea_orm(belongs_to, from = "user_id", to = "id", on_delete = "Cascade")]
    pub user: BelongsTo<super::user::Entity>,
    /// What its link names it by, 22 random characters, of base64url.
    #[sea_orm(unique)]
    pub slug: String,
    /// Its frame, such as `holo`, and the theme it is drawn in, such as `dark`.
    pub frame: String,
    pub theme: String,
    /// What it shows, and nothing more (DR-01): `{"v": 1, "login": …, "dna": …,
    /// "private": …, "as_of": …}`.
    #[sea_orm(column_type = "JsonBinary")]
    pub snapshot: Json,
    pub created_at: DateTimeUtc,
    pub updated_at: DateTimeUtc,
}

impl ActiveModelBehavior for ActiveModel {}
