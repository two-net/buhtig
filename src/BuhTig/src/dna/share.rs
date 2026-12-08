//! A shared Developer DNA card (FR-DNA-08, FR-SHARE-22): what the card showed when its user
//! shared it, and nothing more (DR-01), kept at a link that no one can guess until they stop
//! sharing it or delete their data (DR-04). Sharing again keeps the link, and shows the DNA
//! as of then.

use sea_orm::entity::prelude::{ChronoUtc, DateTimeUtc};
use sea_orm::sea_query::prelude::chrono::SecondsFormat;
use sea_orm::{
    ActiveModelTrait, ColumnTrait, DatabaseConnection, DbErr, EntityTrait, QueryFilter, Set,
};
use serde_json::{Value, json};

use super::rules::Dna;
use crate::card::{DnaCard, Frame};
use crate::crypto::{is_slug, random_slug};
use crate::entity::dna_card;

/// The version of what a shared card keeps, which a card that keeps something else is not.
const VERSION: u64 = 1;

/// What a shared card shows: whose DNA it is, the DNA, whether it counts private
/// contributions, and when it is as of.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Snapshot {
    pub(crate) login: String,
    pub(crate) dna: Dna,
    pub(crate) private: bool,
    pub(crate) as_of: DateTimeUtc,
}

impl Snapshot {
    fn to_json(&self) -> Value {
        json!({
            "v": VERSION,
            "login": self.login,
            "dna": self.dna.to_json(),
            "private": self.private,
            "as_of": self.as_of.to_rfc3339_opts(SecondsFormat::Millis, true),
        })
    }

    /// The snapshot that [`Snapshot::to_json`] gave `json`, if it is one of this version.
    fn from_json(json: &Value) -> Option<Snapshot> {
        if json.get("v")?.as_u64()? != VERSION {
            return None;
        }
        Some(Snapshot {
            login: json.get("login")?.as_str()?.to_owned(),
            dna: Dna::from_json(json.get("dna")?)?,
            private: json.get("private")?.as_bool()?,
            as_of: json.get("as_of")?.as_str()?.parse().ok()?,
        })
    }
}

/// A card as it is shared: its link's slug, its frame and theme, and what it shows.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Shared {
    pub(crate) slug: String,
    pub(crate) frame: Frame,
    pub(crate) theme: String,
    pub(crate) snapshot: Snapshot,
    pub(crate) updated_at: DateTimeUtc,
}

impl Shared {
    /// What its user is told of it: its slug, frame and theme, whether it counts private
    /// contributions, and when they last shared it.
    pub(crate) fn to_json(&self) -> Value {
        json!({
            "slug": self.slug,
            "frame": self.frame.name(),
            "theme": self.theme,
            "private": self.snapshot.private,
            "updated_at": self.updated_at.to_rfc3339_opts(SecondsFormat::Millis, true),
        })
    }

    /// The card that it shows.
    pub(crate) fn card(&self) -> DnaCard {
        DnaCard {
            login: self.snapshot.login.clone(),
            dna: self.snapshot.dna.clone(),
            private: self.snapshot.private,
            frame: self.frame,
        }
    }

    /// What anyone with its link is told of it, for its page.
    pub(crate) fn public_json(&self) -> Value {
        let snapshot = &self.snapshot;
        json!({
            "login": snapshot.login,
            "dna": snapshot.dna.to_json(),
            "private": snapshot.private,
            "as_of": snapshot.as_of.to_rfc3339_opts(SecondsFormat::Millis, true),
            "frame": self.frame.name(),
            "theme": self.theme,
        })
    }
}

/// The card that `row` keeps, if it can be read: `None`, and an error logged, if not.
fn shared(row: dna_card::Model) -> Option<Shared> {
    let frame = Frame::named(&row.frame);
    let snapshot = Snapshot::from_json(&row.snapshot);
    match (frame, snapshot) {
        (Some(frame), Some(snapshot)) => Some(Shared {
            slug: row.slug,
            frame,
            theme: row.theme,
            snapshot,
            updated_at: row.updated_at,
        }),
        _ => {
            tracing::error!(id = row.id, "cannot read a shared Developer DNA card");
            None
        }
    }
}

/// The card that `user_id` shares, if they share one.
pub(crate) async fn of_user(
    db: &DatabaseConnection,
    user_id: i64,
) -> Result<Option<Shared>, DbErr> {
    let row = dna_card::Entity::find()
        .filter(dna_card::Column::UserId.eq(user_id))
        .one(db)
        .await?;
    Ok(row.and_then(shared))
}

/// The card shared at `slug`, if there is one.
pub(crate) async fn at(db: &DatabaseConnection, slug: &str) -> Result<Option<Shared>, DbErr> {
    if !is_slug(slug) {
        return Ok(None);
    }
    let row = dna_card::Entity::find()
        .filter(dna_card::Column::Slug.eq(slug))
        .one(db)
        .await?;
    Ok(row.and_then(shared))
}

/// Shares `snapshot` of `user_id`'s DNA, in `frame` and `theme`, at the link they shared it at
/// before, if they did, or else at a new one.
pub(crate) async fn share(
    db: &DatabaseConnection,
    user_id: i64,
    frame: Frame,
    theme: &str,
    snapshot: Snapshot,
) -> Result<Shared, DbErr> {
    let now = ChronoUtc::now();
    let before = dna_card::Entity::find()
        .filter(dna_card::Column::UserId.eq(user_id))
        .one(db)
        .await?;
    let row = match before {
        Some(row) => {
            let mut row: dna_card::ActiveModel = row.into();
            row.frame = Set(frame.name().to_owned());
            row.theme = Set(theme.to_owned());
            row.snapshot = Set(snapshot.to_json());
            row.updated_at = Set(now);
            row.update(db).await?
        }
        None => {
            dna_card::ActiveModel {
                user_id: Set(user_id),
                slug: Set(random_slug()),
                frame: Set(frame.name().to_owned()),
                theme: Set(theme.to_owned()),
                snapshot: Set(snapshot.to_json()),
                created_at: Set(now),
                updated_at: Set(now),
                ..Default::default()
            }
            .insert(db)
            .await?
        }
    };
    Ok(Shared {
        slug: row.slug,
        frame,
        theme: row.theme,
        snapshot,
        updated_at: row.updated_at,
    })
}

/// Stops sharing `user_id`'s card, if they share one: its link leads nowhere from now on.
pub(crate) async fn stop(db: &DatabaseConnection, user_id: i64) -> Result<(), DbErr> {
    dna_card::Entity::delete_many()
        .filter(dna_card::Column::UserId.eq(user_id))
        .exec(db)
        .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::dna::rules::{Archetype, Score};

    #[test]
    fn a_snapshot_is_kept_and_read_back() {
        let snapshot = Snapshot {
            login: "mona".to_owned(),
            dna: Dna {
                archetype: Archetype::NightOwl {
                    night: 9,
                    pushes: 20,
                },
                also: vec![Archetype::FreeSpirit],
                scores: vec![Score::Consistency { weeks: 1, of: 52 }],
            },
            private: true,
            as_of: "2026-12-09T12:00:00.123Z".parse().unwrap(),
        };
        let json = snapshot.to_json();
        assert_eq!(json["v"], 1);
        assert_eq!(json["as_of"], "2026-12-09T12:00:00.123Z");
        // It keeps what the card shows, and nothing else.
        let mut keys: Vec<&String> = json.as_object().unwrap().keys().collect();
        keys.sort();
        assert_eq!(keys, ["as_of", "dna", "login", "private", "v"]);
        assert_eq!(Snapshot::from_json(&json), Some(snapshot));
        let mut later = json.clone();
        later["v"] = json!(2);
        assert_eq!(Snapshot::from_json(&later), None);
        assert_eq!(Snapshot::from_json(&json!({})), None);
    }
}
