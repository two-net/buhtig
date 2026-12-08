//! A signed-in user's Developer DNA (§4.24): the shape of their own work on GitHub over the
//! last 52 weeks, its rhythm, its languages, and whose code it went to, told for fun as an
//! archetype, such as The Night Owl, and a few scores, each with the figures it comes from
//! (FR-DNA-03), and a card of it in a collectible card's frame, which they may share.
//!
//! A DNA is only ever its user's own, at `/-/me/dna`: no one can ask for anyone else's
//! (FR-DNA-01). It is of their public work alone, as anyone sees it on GitHub, read with the
//! credential they signed in with, unless they have a valid PAT and ask for their private
//! work too (FR-DNA-04). Both are kept in their own cache, apart from everyone's, the one with
//! private work with their PAT, so that it goes when the PAT does (FR-PAT-05).
//!
//! Nothing of it is public until they share its card (FR-DNA-08): then what the card shows,
//! and nothing more, is kept at a link of its own ([`share`]), until they stop sharing it or
//! delete their data. A shared card is no one's to index. In private mode, nothing is shared.
//!
//! Only the server tells a DNA, by [`rules`], and the browser words it, as the card does.

mod read;
pub(crate) mod rules;
mod share;

use std::sync::Arc;

use axum::Json;
use axum::extract::{Path, RawQuery, State};
use axum::http::{HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};
use sea_orm::DatabaseConnection;
use sea_orm::entity::prelude::{ChronoUtc, DateTimeUtc};
use sea_orm::sea_query::prelude::chrono::SecondsFormat;
use serde_json::{Value, json};
use tracing::{error, warn};
use url::Url;

use crate::cache::{Cache, Using, Viewer};
use crate::card::{Audience, DnaCard, DnaImages, Format, Frame, Layout, is_theme};
use crate::repositories::{data, respond, stale, status};
use share::{Shared, Snapshot};

/// The page that a DNA is read for, as the cache tells what it fetches for.
const PAGE: &str = "/-/me/dna";

/// How many languages the page names, of those that the user's commits went to, the others
/// counted together.
const LANGUAGES: usize = 8;

/// The theme that a card is drawn in unless it asks for another.
const THEME: &str = "light";

pub struct Dna {
    cache: Arc<Cache>,
    db: DatabaseConnection,
    images: DnaImages,
    /// Whether cards may be shared: not in private mode.
    sharing: bool,
}

impl Dna {
    /// DNAs of what `cache` reads, whose cards say that viewers may make their own at
    /// `public_url`, and may be shared if `sharing`.
    pub fn new(cache: Arc<Cache>, db: DatabaseConnection, public_url: Url, sharing: bool) -> Dna {
        Dna {
            cache,
            db,
            images: DnaImages::new(public_url),
            sharing,
        }
    }

    /// The DNA of the signed-in `viewer`, as `ask` asks for it, or the response that says why
    /// there is none.
    async fn read(&self, viewer: &Viewer, ask: Ask) -> Result<Reading, Response> {
        let using = match ask.private {
            true => Using::Pat,
            false => Using::SignIn,
        };
        let now = ChronoUtc::now();
        let (from, _) = read::period(now);
        let variables = read::variables(now, ask.private);
        let shape = match ask.private {
            true => read::PRIVATE,
            false => read::PUBLIC,
        };
        let answer = self
            .cache
            .own_graphql(viewer, using, PAGE, read::QUERY, &variables, shape)
            .await;
        // Private work is read with a valid PAT alone.
        let Some(answer) = answer else {
            return Err(match viewer.user_id() {
                Some(_) => token("none"),
                None => status(StatusCode::UNAUTHORIZED),
            });
        };
        let cached = data(answer).map_err(|code| failed(code, ask.private))?;
        let Some(mut told) = read::told(&cached.data, from) else {
            warn!("GitHub answered a Developer DNA's query with no viewer");
            return Err(status(StatusCode::BAD_GATEWAY));
        };
        let mut as_of = cached.fetched_at;
        // When they pushed, without which no rule of it holds, but the others do.
        if let Some(path) = read::events(&told.login, ask.private)
            && let Some(listed) = self
                .cache
                .own_list_of(
                    viewer,
                    using,
                    PAGE,
                    &path,
                    read::EVENTS,
                    &read::EVENT_FIELDS,
                )
                .await
        {
            match data(listed) {
                Ok(events) => {
                    told.figures.hours = Some(read::hours(&events.data.items, ask.offset, now));
                    as_of = as_of.min(events.fetched_at);
                }
                Err(StatusCode::UNAUTHORIZED) => {
                    return Err(failed(StatusCode::UNAUTHORIZED, ask.private));
                }
                Err(code) => warn!(%code, "cannot read when a user pushed, for their DNA"),
            }
        }
        let dna = rules::dna(&told.figures, now);
        Ok(Reading {
            stale: stale(&cached),
            told,
            dna,
            as_of,
            from,
            to: now,
            ask,
        })
    }
}

/// The card shared at `slug`, if there is one, as its page's link preview tells it.
pub(crate) async fn shared_card(db: &DatabaseConnection, slug: &str) -> Option<DnaCard> {
    match share::at(db, slug).await {
        Ok(shared) => shared.map(|shared| shared.card()),
        Err(error) => {
            error!("cannot read a shared Developer DNA card: {error}");
            None
        }
    }
}

/// What a request asks of a DNA: in which time zone, `offset` minutes ahead of UTC, to tell
/// when they pushed, and whether with private work too.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
struct Ask {
    offset: i32,
    private: bool,
}

/// What a request asks of a card of a DNA, besides.
#[derive(Clone, Debug, PartialEq, Eq)]
struct Look {
    frame: Frame,
    theme: String,
    layout: Layout,
    format: Format,
}

impl Default for Look {
    fn default() -> Look {
        Look {
            frame: Frame::Classic,
            theme: THEME.to_owned(),
            layout: Layout::Large,
            format: Format::Svg,
        }
    }
}

/// What `query` asks, of the DNA and of its card: `None` if it asks for what there is not,
/// such as an offset out of range, or a theme of a reader's own colors. Other parameters
/// are let be.
fn asked(query: Option<&str>) -> Option<(Ask, Look)> {
    let mut ask = Ask::default();
    let mut look = Look::default();
    for (key, value) in url::form_urlencoded::parse(query.unwrap_or_default().as_bytes()) {
        let value = value.as_ref();
        match key.as_ref() {
            "offset" => {
                ask.offset = value
                    .parse()
                    .ok()
                    .filter(|offset| read::OFFSETS.contains(offset))?;
            }
            "private" => ask.private = flag(value)?,
            "frame" => look.frame = Frame::named(value)?,
            "theme" if is_theme(value) => look.theme = value.to_owned(),
            "theme" => return None,
            "layout" => look.layout = Layout::of_dna(value)?,
            "format" => look.format = Format::named(value)?,
            _ => {}
        }
    }
    Some((ask, look))
}

/// `0` or `1`, as a query says no or yes.
fn flag(value: &str) -> Option<bool> {
    match value {
        "0" => Some(false),
        "1" => Some(true),
        _ => None,
    }
}

/// A DNA as read, with what it was read from.
struct Reading {
    told: read::Told,
    dna: rules::Dna,
    /// When GitHub gave the oldest of what it was read from.
    as_of: DateTimeUtc,
    stale: Option<&'static str>,
    /// Its period.
    from: DateTimeUtc,
    to: DateTimeUtc,
    ask: Ask,
}

impl Reading {
    /// What the page shows of it, and of the card that its user shares, if they do, and
    /// whether they may share one.
    fn to_json(&self, shared: Option<&Shared>, sharing: bool) -> Value {
        let figures = &self.told.figures;
        let languages = figures.languages();
        let named = languages.len().min(LANGUAGES);
        let other: u64 = languages[named..].iter().map(|(_, commits)| commits).sum();
        let time = |at: DateTimeUtc| at.to_rfc3339_opts(SecondsFormat::Millis, true);
        json!({
            "login": self.told.login,
            "from": time(self.from),
            "to": time(self.to),
            "weeks": figures.weeks,
            "weekdays": figures.weekdays,
            "hours": figures.hours,
            "offset": self.ask.offset,
            "languages": languages[..named]
                .iter()
                .map(|(name, commits)| json!({"name": name, "commits": commits}))
                .collect::<Vec<_>>(),
            "other_languages": other,
            "totals": {
                "contributions": figures.contributions(),
                "commits": figures.commits(),
                "pulls": figures.pulls(),
                "reviews": figures.reviews(),
                "issues": figures.issues(),
                "releases": figures.releases,
                "more_releases": figures.more_releases,
                "repositories": figures.repositories.len(),
                "pushes": figures.hours.map(|hours| hours.iter().flatten().sum::<u64>()),
            },
            "dna": self.dna.to_json(),
            "fetched_at": time(self.as_of),
            "stale": self.stale,
            "private": self.ask.private,
            "restricted": self.told.restricted,
            "partial": self.told.partial,
            "sharing": sharing,
            "shared": shared.map(Shared::to_json),
        })
    }

    /// The card of it, in `frame`.
    fn card(&self, frame: Frame) -> DnaCard {
        DnaCard {
            login: self.told.login.clone(),
            dna: self.dna.clone(),
            private: self.ask.private,
            frame,
        }
    }
}

/// The response for a DNA that could not be read with private work, `kind` saying why: 409
/// with `{"token": "none"}` when the user has no valid PAT, or `{"token": "rejected"}` when
/// GitHub rejects it, which is then marked invalid (FR-PAT-07). Never 401, which would sign
/// them out.
fn token(kind: &str) -> Response {
    (
        StatusCode::CONFLICT,
        [(header::CACHE_CONTROL, "no-store")],
        Json(json!({ "token": kind })),
    )
        .into_response()
}

/// The response for a DNA that could not be read, as [`data`] says why: 401 when GitHub
/// rejected the credential the user signed in with, who is then signed out, and 409 when it
/// rejected their PAT.
fn failed(code: StatusCode, private: bool) -> Response {
    match (code, private) {
        (StatusCode::UNAUTHORIZED, true) => token("rejected"),
        (code, _) => status(code),
    }
}

/// `GET /-/api/me/dna?offset=…&private=…`: the signed-in user's DNA, and what it comes from,
/// with their pushes told in the time zone `offset` minutes ahead of UTC, and of their
/// private work too if `private=1`, which needs a valid PAT. 401 for a visitor, 400 for an
/// offset out of range, 409 when private work cannot be read with a PAT, and else as a
/// dashboard's data is ([`data`]).
pub async fn own(
    State(dna): State<Arc<Dna>>,
    viewer: Viewer,
    RawQuery(query): RawQuery,
) -> Response {
    let Some(user_id) = viewer.user_id() else {
        return status(StatusCode::UNAUTHORIZED);
    };
    let Some((ask, _)) = asked(query.as_deref()) else {
        return status(StatusCode::BAD_REQUEST);
    };
    let reading = match dna.read(&viewer, ask).await {
        Ok(reading) => reading,
        Err(response) => return response,
    };
    let shared = match dna.sharing {
        true => match share::of_user(&dna.db, user_id).await {
            Ok(shared) => shared,
            Err(error) => {
                error!("cannot read a shared Developer DNA card: {error}");
                return status(StatusCode::SERVICE_UNAVAILABLE);
            }
        },
        false => None,
    };
    respond(reading.to_json(shared.as_ref(), dna.sharing))
}

/// `GET /-/api/me/dna/card?frame=…&theme=…&layout=…&format=…`, with `offset` and `private`
/// as [`own`] takes them: the card of the signed-in user's DNA, as they would share it, in
/// one of the frames of Table 4-12, one of BuhTig's themes, large or as a trading card
/// (`layout=card`), as an SVG or a PNG, for them alone. 400 for what there is not.
pub async fn card(
    State(dna): State<Arc<Dna>>,
    viewer: Viewer,
    RawQuery(query): RawQuery,
) -> Response {
    if viewer.user_id().is_none() {
        return status(StatusCode::UNAUTHORIZED);
    }
    let Some((ask, look)) = asked(query.as_deref()) else {
        return status(StatusCode::BAD_REQUEST);
    };
    let reading = match dna.read(&viewer, ask).await {
        Ok(reading) => reading,
        Err(response) => return response,
    };
    let card = reading.card(look.frame);
    dna.images
        .serve(
            card,
            reading.as_of,
            &look.theme,
            look.format,
            look.layout,
            Audience::Owner,
        )
        .await
}

/// `PUT /-/api/me/dna/share` with `{"frame": …, "theme": …, "offset": …, "private": …}`, each
/// as [`card`] takes it: shares the card of the signed-in user's DNA, as it is now, at the link
/// they shared it at before, if they did (FR-SHARE-22). It answers the card as shared:
/// `{"slug": …, "frame": …, "theme": …, "private": …, "updated_at": …}`. 401 for a visitor,
/// 404 in private mode, 400 for what there is not, and else as [`own`].
///
/// It changes state, so it is no GET, and other origins' pages cannot send it
/// ([`crate::security`], NFR-SEC-02).
pub async fn share(
    State(dna): State<Arc<Dna>>,
    viewer: Viewer,
    Json(body): Json<Value>,
) -> Response {
    let Some(user_id) = viewer.user_id() else {
        return status(StatusCode::UNAUTHORIZED);
    };
    if !dna.sharing {
        return status(StatusCode::NOT_FOUND);
    }
    let Some((ask, look)) = body_asks(&body) else {
        return status(StatusCode::BAD_REQUEST);
    };
    let reading = match dna.read(&viewer, ask).await {
        Ok(reading) => reading,
        Err(response) => return response,
    };
    let snapshot = Snapshot {
        login: reading.told.login.clone(),
        dna: reading.dna.clone(),
        private: ask.private,
        as_of: reading.as_of,
    };
    match share::share(&dna.db, user_id, look.frame, &look.theme, snapshot).await {
        Ok(shared) => respond(shared.to_json()),
        Err(error) => {
            error!("cannot share a Developer DNA card: {error}");
            status(StatusCode::SERVICE_UNAVAILABLE)
        }
    }
}

/// What the body of a request to share asks, as [`asked`] reads a query.
fn body_asks(body: &Value) -> Option<(Ask, Look)> {
    let body = body.as_object()?;
    let mut ask = Ask::default();
    let mut look = Look::default();
    if let Some(offset) = body.get("offset") {
        ask.offset = offset
            .as_i64()
            .and_then(|offset| i32::try_from(offset).ok())
            .filter(|offset| read::OFFSETS.contains(offset))?;
    }
    if let Some(private) = body.get("private") {
        ask.private = private.as_bool()?;
    }
    if let Some(frame) = body.get("frame") {
        look.frame = Frame::named(frame.as_str()?)?;
    }
    if let Some(theme) = body.get("theme") {
        let theme = theme.as_str().filter(|theme| is_theme(theme))?;
        look.theme = theme.to_owned();
    }
    Some((ask, look))
}

/// `DELETE /-/api/me/dna/share`: stops sharing the signed-in user's card, if they share one,
/// whose link then leads nowhere. 204 once it is gone, 401 for a visitor, and 404 in private
/// mode. It is protected as [`share`] is.
pub async fn unshare(State(dna): State<Arc<Dna>>, viewer: Viewer) -> Response {
    let Some(user_id) = viewer.user_id() else {
        return status(StatusCode::UNAUTHORIZED);
    };
    if !dna.sharing {
        return status(StatusCode::NOT_FOUND);
    }
    match share::stop(&dna.db, user_id).await {
        Ok(()) => status(StatusCode::NO_CONTENT),
        Err(error) => {
            error!("cannot stop sharing a Developer DNA card: {error}");
            status(StatusCode::SERVICE_UNAVAILABLE)
        }
    }
}

/// `GET /-/api/dna/{slug}`: what the card shared at `slug` shows, for its page, to anyone with
/// its link: `{"login": …, "dna": …, "private": …, "as_of": …, "frame": …, "theme": …}`, which
/// no one is to index. 404 if no card is shared there, and in private mode.
pub async fn shared(State(dna): State<Arc<Dna>>, Path(slug): Path<String>) -> Response {
    if !dna.sharing {
        return status(StatusCode::NOT_FOUND);
    }
    match share::at(&dna.db, &slug).await {
        Ok(Some(shared)) => {
            let mut response = respond(shared.public_json());
            response
                .headers_mut()
                .insert("x-robots-tag", HeaderValue::from_static("noindex"));
            response
        }
        Ok(None) => status(StatusCode::NOT_FOUND),
        Err(error) => {
            error!("cannot read a shared Developer DNA card: {error}");
            status(StatusCode::SERVICE_UNAVAILABLE)
        }
    }
}

/// `GET /-/card/-/dna/{slug}?format=…&layout=…`: the card shared at `slug`, as an image, in the
/// frame and theme its user chose, large or as a trading card (`layout=card`), as an SVG or a
/// PNG. Those who fetch it may keep it briefly, and no one is to index it. 404 if no card is
/// shared there, and in private mode, and 400 for a query that asks for anything else.
pub async fn image(
    State(dna): State<Arc<Dna>>,
    Path(slug): Path<String>,
    RawQuery(query): RawQuery,
) -> Response {
    if !dna.sharing {
        return status(StatusCode::NOT_FOUND);
    }
    let Some((format, layout)) = shared_look(query.as_deref()) else {
        return status(StatusCode::BAD_REQUEST);
    };
    match share::at(&dna.db, &slug).await {
        Ok(Some(shared)) => {
            let when = shared.snapshot.as_of;
            dna.images
                .serve(
                    shared.card(),
                    when,
                    &shared.theme,
                    format,
                    layout,
                    Audience::Shared,
                )
                .await
        }
        Ok(None) => status(StatusCode::NOT_FOUND),
        Err(error) => {
            error!("cannot read a shared Developer DNA card: {error}");
            status(StatusCode::SERVICE_UNAVAILABLE)
        }
    }
}

/// The format and layout that the query of a shared card asks for, SVG and large unless it
/// says otherwise: `None` if it asks for anything else, since what it shows is its user's
/// choice alone.
fn shared_look(query: Option<&str>) -> Option<(Format, Layout)> {
    let (mut format, mut layout) = (Format::Svg, Layout::Large);
    for (key, value) in url::form_urlencoded::parse(query.unwrap_or_default().as_bytes()) {
        match key.as_ref() {
            "format" => format = Format::named(&value)?,
            "layout" => layout = Layout::of_dna(&value)?,
            _ => return None,
        }
    }
    Some((format, layout))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn queries_ask_for_what_there_is() {
        assert_eq!(asked(None), Some((Ask::default(), Look::default())));
        let (ask, look) = asked(Some(
            "offset=-420&private=1&frame=holo&theme=glass-dark&layout=card&format=png&t=1",
        ))
        .unwrap();
        assert_eq!(
            ask,
            Ask {
                offset: -420,
                private: true
            }
        );
        assert_eq!(
            look,
            Look {
                frame: Frame::Holo,
                theme: "glass-dark".to_owned(),
                layout: Layout::Trading,
                format: Format::Png,
            }
        );
        for wrong in [
            "offset=841",
            "offset=-721",
            "offset=1.5",
            "private=yes",
            "frame=gold",
            "theme=0d1117",
            "layout=portrait",
            "layout=compact",
            "format=gif",
        ] {
            assert_eq!(asked(Some(wrong)), None, "{wrong}");
        }
    }

    #[test]
    fn bodies_ask_as_queries_do() {
        assert_eq!(
            body_asks(&json!({})),
            Some((Ask::default(), Look::default()))
        );
        let (ask, look) = body_asks(&json!({
            "frame": "retro", "theme": "dark", "offset": 840, "private": false,
        }))
        .unwrap();
        assert_eq!(ask.offset, 840);
        assert_eq!((look.frame, look.theme.as_str()), (Frame::Retro, "dark"));
        for wrong in [
            json!([]),
            json!({"offset": 900}),
            json!({"offset": "60"}),
            json!({"private": 1}),
            json!({"frame": "gold"}),
            json!({"theme": "neon"}),
        ] {
            assert_eq!(body_asks(&wrong), None, "{wrong}");
        }
    }

    #[test]
    fn a_shared_cards_query_asks_for_its_format_and_layout_alone() {
        assert_eq!(shared_look(None), Some((Format::Svg, Layout::Large)));
        assert_eq!(
            shared_look(Some("format=png&layout=card")),
            Some((Format::Png, Layout::Trading))
        );
        for wrong in [
            "theme=dark",
            "frame=holo",
            "t=1",
            "format=gif",
            "layout=portrait",
        ] {
            assert_eq!(shared_look(Some(wrong)), None, "{wrong}");
        }
    }
}
