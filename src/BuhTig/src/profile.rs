//! A signed-in user's profile (§4.25): their last 52 weeks on GitHub as a year in review, in
//! the manner of Highlights, with a passport of the public repositories they contributed to,
//! at `/-/me`. It is told from what [`crate::activity`] reads of them, as their Developer DNA
//! is, from the same entry of their own cache (FR-PROF-02).
//!
//! It is of their public work alone, read with the credential they signed in with, unless
//! they have a valid PAT and ask for their private work too, which their figures then count
//! but their lists never name (FR-PROF-07).
//!
//! Nothing of it is shown to anyone else until they publish it (FR-PROF-09): then what it
//! tells of their public work, and nothing more, is kept for `/-/u/{login}` ([`publish`]),
//! and brought up to date each time they open their own and it is read anew, until they stop
//! publishing it or delete their data. A published profile is no one's to index, and is
//! listed nowhere. In private mode, nothing is published.

mod publish;
mod read;

use std::sync::Arc;

use axum::extract::{Path, RawQuery, State};
use axum::http::{HeaderValue, StatusCode};
use axum::response::Response;
use sea_orm::DatabaseConnection;
use sea_orm::entity::prelude::DateTimeUtc;
use serde_json::json;
use tracing::{error, warn};

use crate::activity;
use crate::cache::{Cache, Viewer};
use crate::card::{Audience, Format, ProfileCard, UserImages, is_theme};
use crate::repositories::{respond, stale, status};
use publish::Published;
use read::{Year, iso};

/// The page that a profile is read for, as the cache tells what it fetches for.
const PAGE: &str = "/-/me";

/// The theme that a card is drawn in unless it asks for another.
const THEME: &str = "light";

pub struct Profiles {
    cache: Arc<Cache>,
    db: DatabaseConnection,
    images: Arc<UserImages>,
    /// Whether profiles may be published: not in private mode.
    publishing: bool,
}

impl Profiles {
    /// Profiles of what `cache` reads, whose cards `images` draws, and which may be published
    /// if `publishing`.
    pub fn new(
        cache: Arc<Cache>,
        db: DatabaseConnection,
        images: Arc<UserImages>,
        publishing: bool,
    ) -> Profiles {
        Profiles {
            cache,
            db,
            images,
            publishing,
        }
    }

    /// The year of the signed-in `viewer`, of their private work too if `private`, or the
    /// response that says why there is none.
    async fn read(&self, viewer: &Viewer, private: bool) -> Result<Reading, Response> {
        let activity::Read { cached, .. } =
            activity::read(&self.cache, viewer, private, PAGE).await?;
        // Of the weeks that it was read for, which may be a week before these.
        let (from, to) = activity::period(cached.fetched_at);
        let stale = stale(&cached);
        let as_of = cached.fetched_at;
        let Some(year) = Year::of(cached.data, from, to) else {
            warn!("GitHub answered a profile's query with no viewer");
            return Err(status(StatusCode::BAD_GATEWAY));
        };
        Ok(Reading {
            year,
            as_of,
            stale,
            private,
        })
    }

    /// The profile that the signed-in user `user_id` publishes, if they do, brought up to
    /// `reading` if it is of their public work, read anew, whole, and newer than what it
    /// shows (FR-PROF-09).
    async fn published(
        &self,
        user_id: i64,
        reading: &Reading,
    ) -> Result<Option<Published>, sea_orm::DbErr> {
        let published = publish::of_user(&self.db, user_id).await?;
        let Some(published) = published else {
            return Ok(None);
        };
        if !reading.renews(&published) {
            return Ok(Some(published));
        }
        let login = &reading.year.told.login;
        let year = reading.year.to_json();
        publish::update(&self.db, user_id, login, &year, reading.as_of).await
    }
}

/// The profile that is published at `/-/u/{login}`, if one is, as its page's link preview
/// tells it.
pub(crate) async fn published_card(db: &DatabaseConnection, login: &str) -> Option<ProfileCard> {
    match publish::at(db, login).await {
        Ok(published) => published.and_then(|published| published.card()),
        Err(error) => {
            error!("cannot read a published profile: {error}");
            None
        }
    }
}

/// A year as read, with what it was read from.
struct Reading {
    year: Year,
    /// When GitHub gave it.
    as_of: DateTimeUtc,
    stale: Option<&'static str>,
    private: bool,
}

impl Reading {
    /// Whether what `published` shows is to be brought up to this reading (FR-PROF-09): only
    /// if it is of public work alone, read anew, whole, and newer.
    fn renews(&self, published: &Published) -> bool {
        !self.private
            && self.stale.is_none()
            && !self.year.told.partial
            && self.as_of > published.as_of
    }
}

/// Whether `query` asks for private work, with `private=1`: `None` if it asks for it
/// otherwise than with `0` or `1`. Other parameters are let be.
fn private(query: Option<&str>) -> Option<bool> {
    let mut private = false;
    for (key, value) in url::form_urlencoded::parse(query.unwrap_or_default().as_bytes()) {
        if key == "private" {
            private = match value.as_ref() {
                "0" => false,
                "1" => true,
                _ => return None,
            };
        }
    }
    Some(private)
}

/// The theme and format that the query of a card asks for, the light theme and SVG unless
/// it says otherwise: `None` if it asks for a theme or a format that there is not, or, if
/// `strict`, for anything else, since what a published profile's card shows is its user's
/// alone to choose.
fn look(query: Option<&str>, strict: bool) -> Option<(String, Format)> {
    let (mut theme, mut format) = (THEME.to_owned(), Format::Svg);
    for (key, value) in url::form_urlencoded::parse(query.unwrap_or_default().as_bytes()) {
        match key.as_ref() {
            "theme" if is_theme(&value) => theme = value.into_owned(),
            "format" => format = Format::named(&value)?,
            _ if strict => return None,
            "theme" => return None,
            _ => {}
        }
    }
    Some((theme, format))
}

/// `GET /-/api/me/profile?private=…`: the signed-in user's profile, `{"year": …, "fetched_at":
/// …, "stale": …, "private": …, "restricted": …, "partial": …, "publishing": …, "published":
/// {"path": …, "as_of": …, "published_at": …, "updated_at": …} | null}`, of their private
/// work too if `private=1`, which needs a valid PAT. When they publish it, and this reads
/// their public work anew, it brings what they publish up to date. 401 for a visitor, 400 for
/// a `private` of neither `0` nor `1`, 409 when private work cannot be read with a PAT, and
/// else as a dashboard's data is.
pub async fn own(
    State(profiles): State<Arc<Profiles>>,
    viewer: Viewer,
    RawQuery(query): RawQuery,
) -> Response {
    let Some(user_id) = viewer.user_id() else {
        return status(StatusCode::UNAUTHORIZED);
    };
    let Some(private) = private(query.as_deref()) else {
        return status(StatusCode::BAD_REQUEST);
    };
    let reading = match profiles.read(&viewer, private).await {
        Ok(reading) => reading,
        Err(response) => return response,
    };
    let published = match profiles.publishing {
        true => match profiles.published(user_id, &reading).await {
            Ok(published) => published,
            Err(error) => {
                error!("cannot read a published profile: {error}");
                return status(StatusCode::SERVICE_UNAVAILABLE);
            }
        },
        false => None,
    };
    respond(json!({
        "year": reading.year.to_json(),
        "fetched_at": iso(reading.as_of),
        "stale": reading.stale,
        "private": reading.private,
        "restricted": reading.year.told.restricted,
        "partial": reading.year.told.partial,
        "publishing": profiles.publishing,
        "published": published.as_ref().map(Published::to_json),
    }))
}

/// `GET /-/api/me/profile/card?theme=…&format=…`: the card of the signed-in user's profile,
/// of their public work alone, as they would publish it, in one of BuhTig's themes, as an
/// SVG or a PNG, for them alone. 400 for what there is not, and else as [`own`].
pub async fn card(
    State(profiles): State<Arc<Profiles>>,
    viewer: Viewer,
    RawQuery(query): RawQuery,
) -> Response {
    if viewer.user_id().is_none() {
        return status(StatusCode::UNAUTHORIZED);
    }
    let Some((theme, format)) = look(query.as_deref(), false) else {
        return status(StatusCode::BAD_REQUEST);
    };
    let reading = match profiles.read(&viewer, false).await {
        Ok(reading) => reading,
        Err(response) => return response,
    };
    let Some(card) = ProfileCard::of(&reading.year.to_json()) else {
        error!("cannot tell a profile's card");
        return status(StatusCode::INTERNAL_SERVER_ERROR);
    };
    profiles
        .images
        .profile(card, reading.as_of, &theme, format, Audience::Owner)
        .await
}

/// `PUT /-/api/me/profile/publish`: publishes the signed-in user's profile, of their public
/// work alone, as it is read now, or brings it up to date if they publish it already, at
/// `/-/u/{login}` (FR-PROF-09). It answers where it is published, as [`own`] tells it. 401 for
/// a visitor, 404 in private mode, and else as [`own`].
///
/// It changes state, so it is no GET, and other origins' pages cannot send it
/// ([`crate::security`], NFR-SEC-02).
pub async fn publish(State(profiles): State<Arc<Profiles>>, viewer: Viewer) -> Response {
    let Some(user_id) = viewer.user_id() else {
        return status(StatusCode::UNAUTHORIZED);
    };
    if !profiles.publishing {
        return status(StatusCode::NOT_FOUND);
    }
    // Public work alone, whatever they see of their own.
    let reading = match profiles.read(&viewer, false).await {
        Ok(reading) => reading,
        Err(response) => return response,
    };
    let login = &reading.year.told.login;
    let year = reading.year.to_json();
    match publish::publish(&profiles.db, user_id, login, &year, reading.as_of).await {
        Ok(Some(published)) => respond(published.to_json()),
        Ok(None) => status(StatusCode::INTERNAL_SERVER_ERROR),
        Err(error) => {
            error!("cannot publish a profile: {error}");
            status(StatusCode::SERVICE_UNAVAILABLE)
        }
    }
}

/// `DELETE /-/api/me/profile/publish`: stops publishing the signed-in user's profile, if they
/// publish one, whose page is then not found, at once. 204 once it is gone, 401 for a
/// visitor, and 404 in private mode. It is protected as [`publish`] is.
pub async fn unpublish(State(profiles): State<Arc<Profiles>>, viewer: Viewer) -> Response {
    let Some(user_id) = viewer.user_id() else {
        return status(StatusCode::UNAUTHORIZED);
    };
    if !profiles.publishing {
        return status(StatusCode::NOT_FOUND);
    }
    match publish::stop(&profiles.db, user_id).await {
        Ok(()) => status(StatusCode::NO_CONTENT),
        Err(error) => {
            error!("cannot stop publishing a profile: {error}");
            status(StatusCode::SERVICE_UNAVAILABLE)
        }
    }
}

/// `GET /-/api/u/{login}`: the profile published at `/-/u/{login}`, for its page, to anyone:
/// `{"year": …, "as_of": …}`, which no one is to index. It never asks GitHub. 404 if no
/// profile is published there, and in private mode.
pub async fn shown(State(profiles): State<Arc<Profiles>>, Path(login): Path<String>) -> Response {
    if !profiles.publishing {
        return status(StatusCode::NOT_FOUND);
    }
    match publish::at(&profiles.db, &login).await {
        Ok(Some(published)) => {
            let mut response = respond(published.public_json());
            response
                .headers_mut()
                .insert("x-robots-tag", HeaderValue::from_static("noindex"));
            response
        }
        Ok(None) => status(StatusCode::NOT_FOUND),
        Err(error) => {
            error!("cannot read a published profile: {error}");
            status(StatusCode::SERVICE_UNAVAILABLE)
        }
    }
}

/// `GET /-/card/-/u/{login}?theme=…&format=…`: the card of the profile published at
/// `/-/u/{login}`, as an image, in one of BuhTig's themes, as an SVG or a PNG (FR-SHARE-23).
/// Those who fetch it may keep it briefly, and no one is to index it. 404 if no profile is
/// published there, and in private mode, and 400 for a query that asks for anything else.
pub async fn image(
    State(profiles): State<Arc<Profiles>>,
    Path(login): Path<String>,
    RawQuery(query): RawQuery,
) -> Response {
    if !profiles.publishing {
        return status(StatusCode::NOT_FOUND);
    }
    let Some((theme, format)) = look(query.as_deref(), true) else {
        return status(StatusCode::BAD_REQUEST);
    };
    match publish::at(&profiles.db, &login).await {
        Ok(Some(published)) => match published.card() {
            Some(card) => {
                profiles
                    .images
                    .profile(card, published.as_of, &theme, format, Audience::Shared)
                    .await
            }
            None => status(StatusCode::NOT_FOUND),
        },
        Ok(None) => status(StatusCode::NOT_FOUND),
        Err(error) => {
            error!("cannot read a published profile: {error}");
            status(StatusCode::SERVICE_UNAVAILABLE)
        }
    }
}

#[cfg(test)]
mod tests {
    use serde_json::Value;

    use super::*;
    use crate::activity::tests::{answer, now};
    use crate::activity::{PRIVATE, PUBLIC};
    use sea_orm::sea_query::prelude::chrono::TimeDelta;

    fn reading(data: Value, as_of: DateTimeUtc, private: bool) -> Reading {
        let (from, to) = activity::period(as_of);
        Reading {
            year: Year::of(data, from, to).unwrap(),
            as_of,
            stale: None,
            private,
        }
    }

    /// FR-PROF-09: a published profile is brought up to date by its user's public work alone,
    /// read anew and whole, and never told older than it was.
    #[test]
    fn a_published_profile_is_renewed_by_fresh_public_work_alone() {
        let before = now() - TimeDelta::hours(1);
        let published = Published {
            login: "mona".to_owned(),
            year: Value::Null,
            as_of: before,
            published_at: before,
            updated_at: before,
        };
        let public = reading((PUBLIC.keep)(answer()), now(), false);
        assert!(public.renews(&published));
        // Private work, though it is newer.
        assert!(!reading((PRIVATE.keep)(answer()), now(), true).renews(&published));
        // What was read before, or as long ago.
        assert!(!reading((PUBLIC.keep)(answer()), before, false).renews(&published));
        // What the cache served because GitHub could not be asked.
        let stale = Reading {
            stale: Some("github"),
            ..reading((PUBLIC.keep)(answer()), now(), false)
        };
        assert!(!stale.renews(&published));
        // What GitHub gave only some of.
        let mut partial = reading((PUBLIC.keep)(answer()), now(), false);
        partial.year.told.partial = true;
        assert!(!partial.renews(&published));
    }

    #[test]
    fn a_profile_is_asked_for_with_private_work_or_without() {
        assert_eq!(private(None), Some(false));
        assert_eq!(private(Some("private=1&t=1")), Some(true));
        assert_eq!(private(Some("private=0")), Some(false));
        assert_eq!(private(Some("private=yes")), None);
    }

    #[test]
    fn a_cards_query_asks_for_its_theme_and_format() {
        assert_eq!(look(None, true), Some(("light".to_owned(), Format::Svg)));
        assert_eq!(
            look(Some("theme=glass-dark&format=png"), true),
            Some(("glass-dark".to_owned(), Format::Png))
        );
        // Its user's own may carry others, as to have a cache fetch it anew.
        assert_eq!(
            look(Some("theme=dark&t=1"), false),
            Some(("dark".to_owned(), Format::Svg))
        );
        for wrong in ["theme=neon", "theme=0d1117", "format=gif"] {
            assert_eq!(look(Some(wrong), false), None, "{wrong}");
            assert_eq!(look(Some(wrong), true), None, "{wrong}");
        }
        for other in ["t=1", "layout=portrait", "animate=1", "bg=0d1117"] {
            assert_eq!(look(Some(other), true), None, "{other}");
        }
    }
}
