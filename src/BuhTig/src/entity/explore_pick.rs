//! The repository of the day that Explore picked (FR-EXPL-03): one row a day, so that
//! everyone is shown the same repository all day, whichever instance serves them and however
//! often BuhTig restarts, and so that none is picked again within 30 days. It keeps a public
//! repository's name and nothing else, nothing of who was shown it, or when (NFR-PRIV-02).
//! Housekeeping deletes the rows of days more than 30 days ago.

use sea_orm::entity::prelude::*;

#[sea_orm::model]
#[derive(Clone, Debug, PartialEq, Eq, DeriveEntityModel)]
#[sea_orm(table_name = "explore_picks")]
pub struct Model {
    /// The day, in UTC (DR-06).
    #[sea_orm(primary_key, auto_increment = false)]
    pub day: Date,
    /// The repository, `owner/repo` as GitHub spelled it when it was picked.
    pub name: String,
}

impl ActiveModelBehavior for ActiveModel {}
