//! Summary cards of dashboards (FR-SHARE-01 to FR-SHARE-05, FR-SHARE-11): an image of a
//! repository's or an organization's headline figures, at `/-/card/{owner}/{repo}` or
//! `/-/card/{org}`, that people can post or put in a README, and that is its dashboard's
//! link-preview image (FR-NAV-06). A card is 1200 by 630 pixels, in the light theme, as an
//! SVG, with all its figures, unless its query asks otherwise:
//!
//! - `?theme=dark` for the dark theme, or another of BuhTig's themes ([`theme`]), such as
//!   `contrast`, `muted` or `glass`, each also dark, as `contrast-dark`;
//! - `?bg=0d1117&fg=e6edf3&accent=2f81f7` for colors of the reader's own, in place of the
//!   theme's, if they are legible together;
//! - `?format=png` for a PNG, for the sites that take no SVG;
//! - `?layout=compact` for a card 800 pixels wide, a README's column's width, and as tall as
//!   what it shows;
//! - `?show=stars,forks` for some of its figures alone;
//! - `?animate=1` for an SVG that enters as the dashboard does, its numbers counting up and
//!   its chart drawing in, unless `ui.animations` is off.
//!
//! A card tells what the shared cache holds (FR-DATA-04), so public data alone, of a resource
//! opened on this BuhTig, however long ago (FR-SHARE-03). It reads only what its figures
//! need, through the [`Refresher`] that badges read theirs through, which asks GitHub again
//! for what is no longer fresh, at most once per `cache.ttl`, so that a card in a README
//! stays up to date. While it cannot, the card shows what it last had, "as of" the day of
//! the oldest of it. A private resource has no card, and nor has one that only a PAT read,
//! nor is there any in private mode. With `sharing.embeds` off, a card shows only what is
//! fresh, and serving it never asks GitHub, as for a link preview ([`crate::preview`]).
//!
//! Cards are drawn in process (CON-06), in [`render`], which costs some CPU, so no more
//! than [`RENDERS`] are drawn at once, and the last [`MEMO`] that were drawn are kept, to
//! be served again while what they show has not changed (NFR-CAP-01), whatever their
//! layout and figures. Those in colors of a reader's own, of which there may be many more,
//! are kept apart, the last [`CUSTOM_MEMO`] of them, so that they never push out the others.
//!
//! A comparison of two repositories, or of two organizations, has a card too (FR-SHARE-15), at
//! `/-/card/-/compare/{owner}/{repo}...{owner}/{repo}` or `/-/card/-/compare/{org}...{org}`,
//! which cannot be a dashboard's, since `-` is no account's name. It is its link-preview image
//! (FR-COMP-09), and shows both sides' figures in pairs, as the comparison does, and how far
//! apart they are, never which side is better (FR-COMP-06). It is read as each side's own card
//! is, from what the shared cache holds of both, and has no card if either side has none. It
//! comes in the large layout alone, still, with all its figures, in any theme or colors and
//! as an SVG or a PNG.
//!
//! A dashboard's Highlights have a card too (FR-SHARE-16), at the path of their tab under
//! `/-/card`, `/-/card/{owner}/{repo}/pulse` or `/-/card/orgs/{org}/insights`, which is their
//! tab's link-preview image while it exists. It comes large or, with `?layout=portrait`,
//! 1080 by 1920 pixels, for stories, still and with all its figures, in any theme or colors and
//! as an SVG or a PNG. It shows only what the shared cache holds fresh, and never asks GitHub
//! ([`highlights`]).
//!
//! A dashboard has a milestone card too while a milestone of it is recent (FR-SHARE-17), at
//! `/-/card/-/milestone/{owner}/{repo}` or `/-/card/-/milestone/{org}`, which celebrates the
//! latest. It comes large and still alone, in any theme or colors and as an SVG or a PNG, from
//! what the shared cache holds, however old, and never asks GitHub ([`milestone`]).
//!
//! A dashboard has an archetype card too (FR-SHARE-20), at `/-/card/-/archetype/{owner}/{repo}`
//! or `/-/card/-/archetype/{org}`, which tells its personality (§4.22), for fun. It comes large
//! or in portrait, still, in any theme or colors and as an SVG or a PNG. It shows only what
//! the shared cache holds fresh, and never asks GitHub ([`archetype`]).
//!
//! A Developer DNA has a card too (FR-SHARE-22), which its user previews on their own page, at
//! `/-/api/me/dna/card`, and may share, at `/-/card/-/dna/{slug}`, from what it showed when they
//! shared it ([`crate::dna`]). It comes large or, with `?layout=card`, 750 by 1050 pixels, a
//! trading card's proportions, in a frame and one of BuhTig's themes, still, as an SVG or a
//! PNG ([`dna`]). So has a profile (FR-SHARE-23), at `/-/api/me/profile/card`, and once its
//! user publishes it, at `/-/card/-/u/{login}`, from what was published ([`crate::profile`]),
//! large, in one of BuhTig's themes, still, as an SVG or a PNG ([`profile`]). Both are drawn
//! apart from the others, by [`UserImages`], in private mode too, where only their users see
//! them.
//!
//! Public repositories' [`badge`]s, which other sites show, are drawn here too, alike.

mod archetype;
pub mod badge;
mod dna;
mod draw;
mod highlights;
mod milestone;
mod profile;
pub mod refresh;
mod render;
mod theme;

// What Explore's link previews say as the cards do (FR-EXPL-07).
pub(crate) use highlights::weekday;
pub(crate) use milestone::ordinal;

pub(crate) use render::{HEIGHT, WIDTH};

use std::collections::VecDeque;
use std::fmt::Write;
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use axum::body::Bytes;
use axum::extract::{Path, RawQuery, State};
use axum::http::{HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};
use sea_orm::entity::prelude::{ChronoUtc, DateTimeUtc};
use sea_orm::sea_query::prelude::chrono::DateTime;
use serde_json::Value;
use tokio::sync::Semaphore;
use tracing::error;
use url::Url;

use crate::accounts::is_account_name;
use crate::cache::Cache;
use crate::navigation::{self, Comparison, Dashboard, Tab};
use crate::preview::summary;
use crate::repositories::{self, is_repository_name, names, status, text};
use crate::{github, organizations};
use refresh::{Read, Refresher, Resource};
use render::drawable;
use theme::{Asked, Palette};

pub use dna::{DnaCard, Frame};
pub use profile::ProfileCard;

/// Where cards are, before their dashboard's path.
const PREFIX: &str = "/-/card";

/// The most cards drawn at once.
const RENDERS: usize = 2;

/// How many of the cards last drawn in BuhTig's themes are kept.
const MEMO: usize = 64;

/// How many of the cards last drawn in colors of a reader's own are kept, apart from those.
const CUSTOM_MEMO: usize = 16;

/// How many cards of users' own activity, of Developer DNAs and profiles, are kept once
/// drawn, apart from the others (FR-SHARE-22, FR-SHARE-23).
const USER_MEMO: usize = 16;

/// How long those who fetch a shared Developer DNA card, or a published profile's, may keep
/// it, in seconds: briefly, and not while they fetch it again, so that one that its user
/// stops sharing is soon gone (FR-SHARE-22, FR-SHARE-23).
const SHARED_MAX_AGE: u64 = 5 * 60;

/// The longest that those who fetch a card or a badge may keep it, if `cache.ttl` is
/// longer.
const MAX_AGE: Duration = Duration::from_secs(5 * 60);

/// How long, in seconds, those who fetch a card or a badge may keep it when it shows what
/// is not fresh, or not all that it would: briefly, so that they soon ask again.
const STALE_MAX_AGE: u64 = 60;

/// How long, in seconds, a cache that may no longer keep a card or a badge may still serve
/// it while it fetches it again, as GitHub's image proxy may for a README: a day, so that a
/// README shows its last images at once rather than waits for them.
const REVALIDATE: u64 = 24 * 60 * 60;

/// The figures of a repository's card, by their names in `?show=` (FR-SHARE-02): its stars,
/// forks, open issues and pull requests, latest release, and commit activity.
const REPOSITORY_FIGURES: [&str; 6] = ["stars", "forks", "issues", "pulls", "release", "activity"];

/// The figures of an organization's card: its number of public repositories, their total
/// stars and top language, and the most starred of them.
const ORGANIZATION_FIGURES: [&str; 4] = ["repositories", "stars", "language", "top"];

// What cards say, kept apart from how they are drawn so that it can be translated
// (NFR-UX-07).

const REPOSITORY: &str = "Repository";
const ORGANIZATION: &str = "Organization";
const STARS: &str = "Stars";
const FORKS: &str = "Forks";
const ISSUES: &str = "Open issues";
const PULLS: &str = "Open pull requests";
const RELEASE: &str = "Latest release";
const REPOSITORIES: &str = "Public repositories";
const LANGUAGE: &str = "Top language";
const MOST_STARRED: &str = "Most starred";
const ACTIVITY_NONE: &str = "No commits in the last 52 weeks";
/// When what the card shows is from, with `{day}` for the day, such as "1 Dec 2026".
const AS_OF: &str = "As of {day}";

// What a comparison's card says besides, in the comparison's own words
// (`src/app/compare/messages.ts`), none of which calls either side better (FR-COMP-06).

const COMPARISON: &str = "Comparison";
/// Between the two names, as the comparison's title has it (UI-04).
const VS: &str = "vs";
const DIFFERENCE: &str = "Difference";
/// What a pair of counts that are the same says in place of their difference.
const SAME: &str = "Same";
const TOTAL_STARS: &str = "Total stars";
const TOTAL_FORKS: &str = "Total forks";
const COMMITS: &str = "Commits, last 52 weeks";
const COMMITS_PER_WEEK: &str = "Commits per week, last 52 weeks";
const NO_RELEASES: &str = "No releases yet";
/// What a side without a top language shows.
const NONE: &str = "None";

/// The label of a latest release made on `day`.
fn released(day: &str) -> String {
    format!("Latest release, {day}")
}

/// What a repository's commit-activity chart shows, for `commits` in all.
fn activity(commits: u64) -> String {
    format!(
        "{} in the last 52 weeks",
        counted(commits, "commit", "commits")
    )
}

/// What a link preview's image shows of the repository `name` (FR-NAV-06, FR-SHARE-05),
/// before BuhTig reads what its card shows.
pub(crate) fn repository_preview_alt(name: &str) -> String {
    format!(
        "Summary card of the GitHub repository {name}: its stars, forks, open issues and pull \
         requests, latest release, and commit activity."
    )
}

/// What a link preview's image shows of the organization `name`, as
/// [`repository_preview_alt`] says it.
pub(crate) fn organization_preview_alt(name: &str) -> String {
    format!(
        "Summary card of the GitHub organization {name}: its public repositories, their stars \
         and top language, and the most starred of them."
    )
}

/// What a link preview's image shows of `comparison`, of the resources `first` and `second`,
/// as [`repository_preview_alt`] says it.
pub(crate) fn comparison_preview_alt(
    comparison: &Comparison<'_>,
    first: &str,
    second: &str,
) -> String {
    match comparison {
        Comparison::Repositories(_) => format!(
            "Summary card of the GitHub repositories {first} and {second}, side by side: their \
             stars, forks, open issues and pull requests, latest releases, and commit activity."
        ),
        Comparison::Organizations(_) => format!(
            "Summary card of the GitHub organizations {first} and {second}, side by side: their \
             public repositories, total stars and forks, and top languages."
        ),
    }
}

/// What a repository's card shows, in words (FR-SHARE-05).
fn repository_alt(repository: &Repository) -> String {
    let name = format!("{}/{}", repository.owner, repository.repo);
    alt(
        &format!("the GitHub repository {name}"),
        &repository_parts(repository, false),
    )
}

/// What a card shows of `repository`, in words, and that it has made no release if it is
/// `compared`, as a comparison's card shows it.
fn repository_parts(repository: &Repository, compared: bool) -> Vec<String> {
    let mut parts = Vec::new();
    if let Some(stars) = repository.stars {
        parts.push(counted(stars, "star", "stars"));
    }
    if let Some(forks) = repository.forks {
        parts.push(counted(forks, "fork", "forks"));
    }
    if let Some(issues) = repository.issues {
        parts.push(counted(issues, "open issue", "open issues"));
    }
    if let Some(pulls) = repository.pulls {
        parts.push(counted(pulls, "open pull request", "open pull requests"));
    }
    match &repository.release {
        Some(release) => parts.push(match &release.day {
            Some(day) => format!("latest release {} of {day}", release.tag),
            None => format!("latest release {}", release.tag),
        }),
        None if compared && repository.unreleased => parts.push("no releases yet".to_owned()),
        None => {}
    }
    if let Some(weeks) = &repository.weeks {
        parts.push(activity(weeks.iter().sum()));
    }
    parts
}

/// What an organization's card shows, in words (FR-SHARE-05).
fn organization_alt(organization: &Organization) -> String {
    alt(
        &format!("the GitHub organization {}", organization.login),
        &organization_parts(organization, false),
    )
}

/// What a card shows of `organization`, in words: if it is `compared`, as a comparison's
/// card shows it, with its forks and without its most-starred repositories.
fn organization_parts(organization: &Organization, compared: bool) -> Vec<String> {
    let mut parts = Vec::new();
    if let Some(repositories) = &organization.repositories {
        let count = counted(
            repositories.count,
            "public repository",
            "public repositories",
        );
        parts.push(match repositories.truncated {
            true => format!("over {count}"),
            false => count,
        });
    }
    if let Some(stars) = organization.stars {
        parts.push(format!("{} in all", counted(stars, "star", "stars")));
    }
    if compared && let Some(forks) = organization.forks {
        parts.push(format!("{} in all", counted(forks, "fork", "forks")));
    }
    match &organization.language {
        Some(language) => parts.push(format!("mostly in {language}")),
        None if compared && organization.repositories.is_some() => {
            parts.push("no top language".to_owned());
        }
        None => {}
    }
    if !compared && !organization.top.is_empty() {
        let top: Vec<&str> = organization
            .top
            .iter()
            .map(|(name, _)| name.as_str())
            .collect();
        parts.push(format!("most starred: {}", top.join(", ")));
    }
    parts
}

/// What a comparison's card shows, in words (FR-SHARE-05): both sides' figures, each side's
/// after its name, and never which is better (FR-COMP-06).
fn comparison_alt(kind: &str, sides: [(String, Vec<String>); 2]) -> String {
    let [(first, _), (second, _)] = &sides;
    let mut alt = format!("Summary card of the GitHub {kind} {first} and {second}, side by side.");
    for (name, parts) in &sides {
        if !parts.is_empty() {
            let _ = write!(alt, " {name}: {}.", listed(parts));
        }
    }
    alt
}

/// That the card is of `subject`, and shows `parts`.
fn alt(subject: &str, parts: &[String]) -> String {
    match parts {
        [] => format!("Summary card of {subject}."),
        parts => format!("Summary card of {subject}: {}.", listed(parts)),
    }
}

/// `parts` in a list, as "a", "a and b", or "a, b, and c".
fn listed(parts: &[String]) -> String {
    match parts {
        [] => String::new(),
        [only] => only.clone(),
        [first, last] => format!("{first} and {last}"),
        [first @ .., last] => format!("{}, and {last}", first.join(", ")),
    }
}

/// `count` with its `one` or `many` noun, as "1 star" or "1,234 stars".
pub(crate) fn counted(count: u64, one: &str, many: &str) -> String {
    match count {
        1 => format!("1 {one}"),
        count => format!("{} {many}", grouped(count)),
    }
}

/// `number` with its thousands apart, as "12,345".
fn grouped(number: u64) -> String {
    let digits = number.to_string();
    let mut grouped = String::with_capacity(digits.len() + digits.len() / 3);
    for (at, digit) in digits.chars().enumerate() {
        if at > 0 && (digits.len() - at).is_multiple_of(3) {
            grouped.push(',');
        }
        grouped.push(digit);
    }
    grouped
}

/// `number` compactly, as the UI shows large numbers (UI-06): "999", "1.2K", "12.3K",
/// "1.5M", with one decimal at most.
fn compact(number: u64) -> String {
    const UNITS: [&str; 4] = ["K", "M", "B", "T"];
    if number < 1000 {
        return number.to_string();
    }
    let mut value = number as f64;
    for unit in UNITS {
        value /= 1000.0;
        let rounded = (value * 10.0).round() / 10.0;
        if rounded < 1000.0 || unit == UNITS[UNITS.len() - 1] {
            let shown = format!("{rounded:.1}");
            let shown = shown.strip_suffix(".0").unwrap_or(&shown);
            return format!("{shown}{unit}");
        }
    }
    unreachable!("the last unit takes any number")
}

/// The kind of image a card is served as.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Format {
    Svg,
    Png,
}

impl Format {
    fn content_type(self) -> &'static str {
        match self {
            Format::Svg => "image/svg+xml",
            Format::Png => "image/png",
        }
    }
}

/// How a card is laid out: as large as a link preview, or compact, for a README, or, for
/// Highlights alone, in portrait, for stories on social apps (FR-SHARE-16), or, for a
/// Developer DNA alone, in a trading card's proportions (FR-SHARE-22).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Layout {
    Large,
    Compact,
    Portrait,
    Trading,
}

impl Layout {
    /// The layout of a Developer DNA card that `name` names: `large` or `card`.
    pub fn of_dna(name: &str) -> Option<Layout> {
        match name {
            "large" => Some(Layout::Large),
            "card" => Some(Layout::Trading),
            _ => None,
        }
    }
}

impl Format {
    /// The format that `name` names: `svg` or `png`.
    pub fn named(name: &str) -> Option<Format> {
        match name {
            "svg" => Some(Format::Svg),
            "png" => Some(Format::Png),
            _ => None,
        }
    }
}

/// Whether `name` names one of BuhTig's themes, such as `dark`, which a Developer DNA card
/// may be drawn in (FR-SHARE-22).
pub fn is_theme(name: &str) -> bool {
    theme::named(name).is_some()
}

/// Which of its figures a card shows (FR-SHARE-02), of those its kind of resource has.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Show(u8);

impl Show {
    const ALL: Show = Show(u8::MAX);

    /// The figures that `list` names, such as `stars,forks`, of `figures`, in any order:
    /// `None` if it names none, or one that is not among them.
    fn of(list: &str, figures: &[&str]) -> Option<Show> {
        let mut shown = 0;
        for name in list.split(',') {
            let at = figures.iter().position(|figure| *figure == name)?;
            shown |= 1 << at;
        }
        Some(Show(shown))
    }

    /// Whether it shows `figure`, of `figures`.
    fn shows(self, figures: &[&str], figure: &str) -> bool {
        let at = figures.iter().position(|known| *known == figure);
        debug_assert!(at.is_some(), "a card has no figure {figure}");
        at.is_some_and(|at| self.0 & (1 << at) != 0)
    }
}

/// What a card's query asks for.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Options {
    palette: Palette,
    /// Whether its colors are, some of them, the reader's own.
    custom: bool,
    format: Format,
    layout: Layout,
    show: Show,
    animate: bool,
}

/// How a card is drawn.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
struct Look {
    palette: Palette,
    /// Whether its colors are, some of them, the reader's own.
    custom: bool,
    format: Format,
    layout: Layout,
    /// Whether it enters with motion, as an SVG.
    animated: bool,
}

/// What a card shows.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
struct Card {
    subject: Subject,
    /// Where its dashboard is, without the scheme, such as
    /// `buhtig.example.com/owner/repo`.
    address: String,
    /// The day that the oldest of what it shows is from, such as "1 Dec 2026".
    day: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
enum Subject {
    Repository(Repository),
    Organization(Organization),
    /// A comparison's two repositories, the first first (FR-SHARE-15).
    Repositories(Box<[Repository; 2]>),
    /// A comparison's two organizations.
    Organizations(Box<[Organization; 2]>),
    /// A repository's Highlights (FR-SHARE-16).
    RepositoryHighlights(Box<highlights::RepositoryHighlights>),
    /// An organization's Highlights.
    OrganizationHighlights(Box<highlights::OrganizationHighlights>),
    /// A repository's latest recent milestone (FR-SHARE-17).
    RepositoryMilestone(Box<milestone::RepositoryMilestone>),
    /// An organization's latest recent milestone.
    OrganizationMilestone(Box<milestone::OrganizationMilestone>),
    /// A repository's personality (FR-SHARE-20).
    RepositoryPersonality(Box<archetype::RepositoryPersonality>),
    /// An organization's personality.
    OrganizationPersonality(Box<archetype::OrganizationPersonality>),
    /// A user's Developer DNA (FR-SHARE-22).
    Dna(Box<DnaCard>),
    /// A user's profile (FR-SHARE-23).
    Profile(Box<ProfileCard>),
}

/// What a repository's card shows, with the names as GitHub spells them, of which only
/// the name is sure to be known: of its figures, those it is to show that it has.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
struct Repository {
    owner: String,
    repo: String,
    description: Option<String>,
    stars: Option<u64>,
    forks: Option<u64>,
    issues: Option<u64>,
    pulls: Option<u64>,
    release: Option<Release>,
    /// Whether GitHub said that it has made no release, which a comparison's card tells, and
    /// a dashboard's leaves out.
    unreleased: bool,
    /// Commits in each of the last 52 weeks, oldest first.
    weeks: Option<Vec<u64>>,
}

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
struct Release {
    tag: String,
    /// When it was published, such as "2 Nov 2026".
    day: Option<String>,
}

/// What an organization's card shows, of its public repositories as its dashboard reads
/// them (FR-ORG-02), as [`Repository`] has it.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
struct Organization {
    login: String,
    /// Its display name, if it has one.
    name: Option<String>,
    description: Option<String>,
    repositories: Option<Count>,
    /// Their stars in all.
    stars: Option<u64>,
    /// Their forks in all, which a comparison's card shows, and a dashboard's does not.
    forks: Option<u64>,
    language: Option<String>,
    /// The most starred, the most first, with their stars.
    top: Vec<(String, u64)>,
}

/// How many public repositories an organization has.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
struct Count {
    count: u64,
    /// Whether it has more than BuhTig reads (FR-ORG-08).
    truncated: bool,
}

/// How old what a card shows is: whether all that it needs is fresh, and when GitHub gave
/// the oldest of it.
struct Age {
    fresh: bool,
    oldest: DateTimeUtc,
}

impl Age {
    fn of<T>(read: &Read<T>) -> Age {
        Age {
            fresh: read.fresh,
            oldest: read.fetched_at,
        }
    }

    /// The age of what two cards show, as one card that shows both.
    fn join(self, other: Age) -> Age {
        Age {
            fresh: self.fresh && other.fresh,
            oldest: self.oldest.min(other.oldest),
        }
    }

    /// Counts in a `read` of what the card needs, of which it may have none.
    fn add<T>(&mut self, read: Option<&Read<T>>) {
        match read {
            Some(read) => {
                self.fresh &= read.fresh;
                self.oldest = self.oldest.min(read.fetched_at);
            }
            None => self.fresh = false,
        }
    }
}

/// What `read` reads, if it is `wanted`: `None` if it is not, and `Some(None)` if it reads
/// nothing.
async fn wanted<T>(wanted: bool, read: impl Future<Output = Option<T>>) -> Option<Option<T>> {
    match wanted {
        true => Some(read.await),
        false => None,
    }
}

/// Images drawn in process, such as cards and badges, each `K` once while it is among the
/// last drawn, and no more than [`RENDERS`] at once (NFR-CAP-01). Those in colors of a
/// reader's own are kept apart from those in BuhTig's themes, so that however many there
/// are, they never push out those that READMEs show (FR-SHARE-13).
struct Drawer<K, V> {
    renders: Semaphore,
    /// The images last drawn in BuhTig's themes.
    themed: Memo<K, V>,
    /// The images last drawn in colors of a reader's own.
    custom: Memo<K, V>,
}

impl<K: Clone + PartialEq + Send + 'static, V: Clone + Send + 'static> Drawer<K, V> {
    /// A drawer that keeps the last `themed` images drawn in BuhTig's themes, and the last
    /// `custom` drawn in colors of a reader's own.
    fn new(themed: usize, custom: usize) -> Drawer<K, V> {
        Drawer {
            renders: Semaphore::new(RENDERS),
            themed: Memo::new(themed),
            custom: Memo::new(custom),
        }
    }

    /// The image of `key`, in colors of a reader's own if it is `custom`, drawn by `draw`
    /// unless it was lately, or why it cannot be.
    async fn image(
        &self,
        key: K,
        custom: bool,
        draw: impl FnOnce(&K) -> Result<V, String> + Send + 'static,
    ) -> Result<V, String> {
        let memo = match custom {
            true => &self.custom,
            false => &self.themed,
        };
        if let Some(image) = memo.drawn(&key) {
            return Ok(image);
        }
        let _permit = self.renders.acquire().await.expect("never closed");
        // Another request may have drawn it while this one waited.
        if let Some(image) = memo.drawn(&key) {
            return Ok(image);
        }
        let drawing = key.clone();
        let image = tokio::task::spawn_blocking(move || draw(&drawing))
            .await
            .map_err(|error| error.to_string())??;
        memo.keep(key, image.clone());
        Ok(image)
    }
}

/// The images last drawn, `size` of them at most.
struct Memo<K, V> {
    size: usize,
    /// The last last.
    drawn: Mutex<VecDeque<(K, V)>>,
}

impl<K: PartialEq, V: Clone> Memo<K, V> {
    fn new(size: usize) -> Memo<K, V> {
        Memo {
            size,
            drawn: Mutex::new(VecDeque::with_capacity(size)),
        }
    }

    /// The image of `key`, if it was drawn lately, which is then the last drawn.
    fn drawn(&self, key: &K) -> Option<V> {
        let mut drawn = self.drawn.lock().unwrap_or_else(PoisonError::into_inner);
        let at = drawn.iter().position(|(drawn, _)| drawn == key)?;
        let entry = drawn.remove(at)?;
        let image = entry.1.clone();
        drawn.push_back(entry);
        Some(image)
    }

    /// Keeps the image of `key`, in place of the one drawn longest ago if there are `size`.
    fn keep(&self, key: K, image: V) {
        let mut drawn = self.drawn.lock().unwrap_or_else(PoisonError::into_inner);
        if drawn.len() == self.size {
            drawn.pop_front();
        }
        drawn.push_back((key, image));
    }

    /// How many images it keeps.
    #[cfg(test)]
    fn len(&self) -> usize {
        self.drawn
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .len()
    }
}

/// A card as drawn: its image, and the Content Security Policy under which its own CSS
/// applies, if it has any.
#[derive(Clone)]
struct Drawn {
    image: Bytes,
    policy: Option<HeaderValue>,
}

pub struct Cards {
    refresher: Arc<Refresher>,
    /// Where BuhTig is reached, which a card's footer names.
    public_url: Url,
    /// Whether cards may move, as `ui.animations` says (FR-ANIM-10).
    animations: bool,
    drawer: Drawer<(Card, Look), Drawn>,
}

impl Cards {
    /// Cards of what `refresher` reads, that move when asked to if `animations` are on.
    pub fn new(refresher: Arc<Refresher>, public_url: Url, animations: bool) -> Cards {
        Cards {
            refresher,
            public_url,
            animations,
            drawer: Drawer::new(MEMO, CUSTOM_MEMO),
        }
    }

    /// The card of the repository `owner/repo` that `show`s some of its figures, and whether
    /// all it needs is fresh, if the shared cache holds the repository. Names must be
    /// checked.
    async fn repository(&self, owner: &str, repo: &str, show: Show) -> Option<(Card, bool)> {
        let (repository, age) = self.read_repository(owner, repo, show).await?;
        let name = format!("{}/{}", repository.owner, repository.repo);
        let card = self.card(&name, Subject::Repository(repository), age.oldest);
        Some((card, age.fresh))
    }

    /// The card of the organization `org`, as [`Cards::repository`] has a repository's, if
    /// the shared cache holds it: as its dashboard reads it, or else as the search box read
    /// it before it opened the dashboard (FR-SRCH-06), as a link preview has it.
    async fn organization(&self, org: &str, show: Show) -> Option<(Card, bool)> {
        let (organization, age) = self.read_organization(org, show).await?;
        let login = organization.login.clone();
        let card = self.card(&login, Subject::Organization(organization), age.oldest);
        Some((card, age.fresh))
    }

    /// The card of `comparison` (FR-SHARE-15), with all the figures that its sides' own
    /// cards have, read as those cards read them, so that it shares what they ask GitHub for,
    /// and whether all it needs is fresh. `None` unless the shared cache holds both sides,
    /// and if both are one, as when a repository was renamed into the other (FR-COMP-01).
    async fn comparison(&self, comparison: &Comparison<'_>) -> Option<(Card, bool)> {
        let [first, second] = comparison.sides();
        // A side that is not held makes the card cost GitHub nothing, for the other too.
        if !(self.holds(first).await && self.holds(second).await) {
            return None;
        }
        let (subject, names, age) = match comparison {
            Comparison::Repositories(_) => {
                let read = async |side: &Dashboard<'_>| match *side {
                    Dashboard::Repository { owner, repo } => {
                        self.read_repository(owner, repo, Show::ALL).await
                    }
                    Dashboard::Organization { .. } => None,
                };
                // Boxed, as each is as large as a card's own reads.
                let (first, second) = tokio::join!(Box::pin(read(first)), Box::pin(read(second)));
                let ((first, first_age), (second, second_age)) = (first?, second?);
                let names = [&first, &second].map(|side| format!("{}/{}", side.owner, side.repo));
                let subject = Subject::Repositories(Box::new([first, second]));
                (subject, names, first_age.join(second_age))
            }
            Comparison::Organizations(_) => {
                let read = async |side: &Dashboard<'_>| match *side {
                    Dashboard::Organization { org } => self.read_organization(org, Show::ALL).await,
                    Dashboard::Repository { .. } => None,
                };
                let (first, second) = tokio::join!(Box::pin(read(first)), Box::pin(read(second)));
                let ((first, first_age), (second, second_age)) = (first?, second?);
                let names = [&first, &second].map(|side| side.login.clone());
                let subject = Subject::Organizations(Box::new([first, second]));
                (subject, names, first_age.join(second_age))
            }
        };
        let [first, second] = &names;
        if first.eq_ignore_ascii_case(second) {
            return None;
        }
        let path = navigation::comparison_path(first, second);
        let card = self.card(&path[1..], subject, age.oldest);
        Some((card, age.fresh))
    }

    /// The card of the Highlights of `dashboard` (FR-SHARE-16), if the shared cache holds all
    /// that it needs, fresh, which it never asks GitHub for, so all that it shows is fresh.
    /// Names must be checked.
    async fn highlights(&self, dashboard: &Dashboard<'_>) -> Option<(Card, bool)> {
        let cache = self.refresher.cache();
        let (subject, age) = highlights::read(cache, dashboard, ChronoUtc::now()).await?;
        // Where the tab is, by the names GitHub gave.
        let path = match &subject {
            Subject::RepositoryHighlights(year) => {
                Tab::Highlights.path(&format!("/{}/{}", year.owner, year.repo))
            }
            Subject::OrganizationHighlights(year) => {
                Tab::OrganizationHighlights.path(&format!("/{}", year.login))
            }
            _ => return None,
        };
        let card = self.card(&path[1..], subject, age.oldest);
        Some((card, age.fresh))
    }

    /// The milestone card of `dashboard` (FR-SHARE-17), if the shared cache holds its
    /// resource and a milestone of it is recent on `now`, from what it holds, however old,
    /// which it never asks GitHub for. What it shows carries its own day, so it is fresh, and
    /// its day is the milestone's. Names must be checked.
    async fn milestone(&self, dashboard: &Dashboard<'_>, now: DateTimeUtc) -> Option<(Card, bool)> {
        let cache = self.refresher.cache();
        let (subject, path) = milestone::read(cache, dashboard, now).await?;
        let day = match &subject {
            Subject::RepositoryMilestone(milestone) => milestone.milestone.day,
            Subject::OrganizationMilestone(milestone) => milestone.milestone.day,
            _ => return None,
        };
        let card = Card {
            day: day.format(DAY).to_string(),
            ..self.card(&path[1..], subject, now)
        };
        Some((card, true))
    }

    /// The archetype card of `dashboard` (FR-SHARE-20), if the shared cache holds all that it
    /// needs, fresh, which it never asks GitHub for, so all that it shows is fresh. Names must
    /// be checked.
    async fn archetype(&self, dashboard: &Dashboard<'_>) -> Option<(Card, bool)> {
        let cache = self.refresher.cache();
        let (subject, age) = archetype::read(cache, dashboard, ChronoUtc::now()).await?;
        // Where the dashboard is, by the names GitHub gave.
        let path = match &subject {
            Subject::RepositoryPersonality(personality) => {
                format!("{}/{}", personality.owner, personality.repo)
            }
            Subject::OrganizationPersonality(personality) => personality.login.clone(),
            _ => return None,
        };
        let card = self.card(&path, subject, age.oldest);
        Some((card, age.fresh))
    }

    /// Whether the shared cache holds the resource of `dashboard`, as its card reads it,
    /// without asking GitHub.
    async fn holds(&self, dashboard: &Dashboard<'_>) -> bool {
        let own = dashboard.path();
        let held = async |segments: &[&str]| match github::Path::new(segments.iter().copied()) {
            Ok(path) => self.refresher.held(&own, &path).await,
            Err(_) => None,
        };
        match *dashboard {
            Dashboard::Repository { owner, repo } => held(&["repos", owner, repo]).await.is_some(),
            // As its dashboard read it, or as the search box did, if it is an organization:
            // a user has no dashboard (FR-SRCH-06).
            Dashboard::Organization { org } => {
                held(&["orgs", org]).await.is_some()
                    || held(&["users", org]).await.is_some_and(|data| {
                        data.get("type").and_then(Value::as_str) == Some("Organization")
                    })
            }
        }
    }

    /// What the card of the repository `owner/repo` that `show`s some of its figures shows,
    /// and how old that is, as [`Cards::repository`] has it.
    async fn read_repository(
        &self,
        owner: &str,
        repo: &str,
        show: Show,
    ) -> Option<(Repository, Age)> {
        let refresher = &self.refresher;
        let dashboard = format!("/{owner}/{repo}");
        let path = github::Path::new(["repos", owner, repo]).ok()?;
        let read = refresher
            .subject(&dashboard, Resource::Repository, &path)
            .await?;
        let data = &read.data;
        let name = data
            .get("full_name")
            .and_then(Value::as_str)
            .filter(|name| names(name).is_some())?;
        let shows = |figure| show.shows(&REPOSITORY_FIGURES, figure);
        // What is under it is read by the names GitHub gave, as the dashboard reads it, and
        // only for the figures shown, so that a card that needs less costs GitHub less.
        let (pulls, latest, activity) = (
            repositories::open_pulls(name),
            repositories::latest_release(name),
            repositories::activity(name),
        );
        let (pulls, latest, activity) = tokio::join!(
            wanted(
                shows("issues") || shows("pulls"),
                refresher.one(&dashboard, Resource::Pulls, &pulls),
            ),
            wanted(
                shows("release"),
                refresher.optional(&dashboard, Resource::Release, &latest),
            ),
            wanted(
                shows("activity"),
                refresher.one(&dashboard, Resource::Activity, &activity),
            ),
        );
        let mut age = Age::of(&read);
        // GitHub read that there is no latest release, rather than failed to.
        let unreleased = matches!(&latest, Some(Some(latest)) if latest.data.is_none());
        if let Some(pulls) = &pulls {
            age.add(pulls.as_ref());
        }
        if let Some(latest) = &latest {
            age.add(latest.as_ref());
        }
        if let Some(activity) = &activity {
            age.add(activity.as_ref());
        }
        let open_pulls = pulls
            .flatten()
            .and_then(|pulls| repositories::total(&pulls.data));
        let release = latest
            .flatten()
            .and_then(|latest| latest.data)
            .as_ref()
            .and_then(repositories::release)
            .and_then(|release| {
                Some(Release {
                    tag: drawable(release.get("tag")?.as_str()?)?,
                    day: release
                        .get("published_at")
                        .and_then(Value::as_str)
                        .and_then(day_of),
                })
            });
        let weeks = activity
            .flatten()
            .as_ref()
            .and_then(|activity| repositories::weeks(&activity.data))
            .map(|weeks| {
                weeks
                    .iter()
                    .filter_map(|week| week.get("commits")?.as_u64())
                    .collect()
            });
        let (owner, repo) = names(name)?;
        let count = |figure, key| match shows(figure) {
            true => data.get(key).and_then(Value::as_u64),
            false => None,
        };
        let repository = Repository {
            owner: owner.to_owned(),
            repo: repo.to_owned(),
            description: described(data, "description"),
            stars: count("stars", "stargazers_count"),
            forks: count("forks", "forks_count"),
            issues: match shows("issues") {
                true => open_pulls.and_then(|pulls| repositories::open_issues(data, pulls)),
                false => None,
            },
            pulls: open_pulls.filter(|_| shows("pulls")),
            release,
            unreleased,
            weeks,
        };
        Some((repository, age))
    }

    /// What the card of the organization `org` that `show`s some of its figures shows, and
    /// how old that is, as [`Cards::organization`] has it.
    async fn read_organization(&self, org: &str, show: Show) -> Option<(Organization, Age)> {
        let refresher = &self.refresher;
        let dashboard = format!("/{org}");
        let path = github::Path::new(["orgs", org]).ok()?;
        let (read, about) = match refresher
            .subject(&dashboard, Resource::Organization, &path)
            .await
        {
            Some(read) => (read, "description"),
            None => {
                // Users have no dashboards (FR-SRCH-06), as what is held tells, so that
                // asking for one's card costs GitHub nothing.
                let is_organization =
                    |data: &Value| data.get("type").and_then(Value::as_str) == Some("Organization");
                let path = github::Path::new(["users", org]).ok()?;
                if !is_organization(&refresher.held(&dashboard, &path).await?) {
                    return None;
                }
                let read = refresher
                    .one(&dashboard, Resource::Organization, &path)
                    .await
                    .filter(|read| is_organization(&read.data))?;
                // GitHub gives an organization's description as its `bio` here.
                (read, "bio")
            }
        };
        let data = &read.data;
        let login = organizations::login(data)?;
        let shows = |figure| show.shows(&ORGANIZATION_FIGURES, figure);
        let mut age = Age::of(&read);
        let mut organization = Organization {
            login: login.to_owned(),
            name: described(data, "name"),
            description: described(data, about),
            repositories: None,
            stars: None,
            forks: None,
            language: None,
            top: Vec::new(),
        };
        // Every figure is of its repositories.
        if ORGANIZATION_FIGURES.iter().any(|figure| shows(figure)) {
            let list = refresher
                .list_of(
                    &dashboard,
                    Resource::Repositories,
                    &organizations::repositories_path(login),
                    refresher.cache().org_repositories(),
                    &organizations::REPOSITORY_FIELDS,
                )
                .await;
            age.add(list.as_ref());
            if let Some(list) = list.map(|list| list.data) {
                let figures = organizations::figures(&list);
                if shows("repositories") {
                    organization.repositories = Some(Count {
                        count: figures["repositories"].as_u64().unwrap_or(0),
                        truncated: figures["truncated"].as_bool().unwrap_or(false),
                    });
                }
                if shows("stars") {
                    organization.stars = Some(figures["stars"].as_u64().unwrap_or(0));
                    // Of the same list, for a comparison's card.
                    organization.forks = Some(figures["forks"].as_u64().unwrap_or(0));
                }
                if shows("language") {
                    organization.language = figures["top_language"].as_str().and_then(drawable);
                }
                if shows("top") {
                    let top = organizations::top(&list);
                    organization.top = top["repositories"]
                        .as_array()
                        .map(|top| {
                            top.iter()
                                .filter_map(|repository| {
                                    let name = repository.get("name")?.as_str()?;
                                    let stars = repository.get("stars")?.as_u64()?;
                                    Some((name.to_owned(), stars))
                                })
                                .collect()
                        })
                        .unwrap_or_default();
                }
            }
        }
        Some((organization, age))
    }

    /// A card of `subject`, whose dashboard is at `/{name}`, as of `when`.
    fn card(&self, name: &str, subject: Subject, when: DateTimeUtc) -> Card {
        let host = self.public_url.host_str().unwrap_or_default();
        let port = self
            .public_url
            .port()
            .map(|port| format!(":{port}"))
            .unwrap_or_default();
        Card {
            subject,
            address: format!("{host}{port}/{name}"),
            day: when.format(DAY).to_string(),
        }
    }

    /// `card` as an image, drawn as `options` ask unless it was lately, or 404 if there is
    /// none. Those who fetch it may keep it as a badge, the shorter if not all it needs is
    /// fresh.
    async fn serve(&self, card: Option<(Card, bool)>, options: Options) -> Response {
        let Some((card, fresh)) = card else {
            return status(StatusCode::NOT_FOUND);
        };
        let look = Look {
            palette: options.palette,
            custom: options.custom,
            format: options.format,
            layout: options.layout,
            animated: options.animate && self.animations,
        };
        let drawn = self
            .drawer
            .image((card, look), look.custom, |(card, look)| draw(card, *look))
            .await;
        match drawn {
            Ok(Drawn { image, policy }) => {
                let max_age = max_age(self.refresher.ttl(), fresh);
                image_response(look.format.content_type(), max_age, image, policy)
            }
            Err(error) => {
                error!("cannot draw a summary card: {error}");
                status(StatusCode::INTERNAL_SERVER_ERROR)
            }
        }
    }
}

/// What a link preview says of the page of a shared Developer DNA card of `card`: its title,
/// its description, and its image's alternative text (FR-SHARE-22).
pub(crate) fn dna_preview(card: &DnaCard) -> (String, String, String) {
    dna::preview(card)
}

/// What a link preview says of the page of the profile that `card` shows, once its user
/// publishes it: its title, its description, and its image's alternative text (FR-SHARE-23).
pub(crate) fn profile_preview(card: &ProfileCard) -> (String, String, String) {
    profile::preview(card)
}

/// Cards of users' own activity, of Developer DNAs (FR-SHARE-22) and profiles (FR-SHARE-23),
/// drawn as other cards are, but apart from them, since they are in private mode too, where
/// there are no others, for their users' own previews.
pub struct UserImages {
    /// Where BuhTig is reached, where a card's viewers may make their own.
    public_url: Url,
    drawer: Drawer<(Card, Look), Drawn>,
}

/// How a card of a user's own activity is served: to its user alone, as their preview, or to
/// whoever has its link, once they share it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Audience {
    Owner,
    Shared,
}

impl UserImages {
    pub fn new(public_url: Url) -> UserImages {
        UserImages {
            public_url,
            // None in colors of a reader's own, which these cards never are in, but a memo of
            // none would keep all.
            drawer: Drawer::new(USER_MEMO, 1),
        }
    }

    /// The Developer DNA card `card`, as of `when`, drawn in BuhTig's `theme`, as an image of
    /// `format` in `layout`, for `audience`, as [`UserImages::serve`] serves it. It says that
    /// its viewers may make their own at `/-/me/dna`.
    pub async fn dna(
        &self,
        card: DnaCard,
        when: DateTimeUtc,
        theme: &str,
        format: Format,
        layout: Layout,
        audience: Audience,
    ) -> Response {
        let subject = Subject::Dna(Box::new(card));
        self.serve(subject, "/-/me/dna", when, theme, format, layout, audience)
            .await
    }

    /// The profile card `card`, as of `when`, drawn large in BuhTig's `theme`, as an image of
    /// `format`, for `audience`, as [`UserImages::serve`] serves it. It says where the profile
    /// is published, at `/-/u/{login}`.
    pub async fn profile(
        &self,
        card: ProfileCard,
        when: DateTimeUtc,
        theme: &str,
        format: Format,
        audience: Audience,
    ) -> Response {
        let path = format!("/-/u/{}", card.login);
        let subject = Subject::Profile(Box::new(card));
        self.serve(subject, &path, when, theme, format, Layout::Large, audience)
            .await
    }

    /// The card of `subject`, at `path` on BuhTig, as of `when`, drawn in BuhTig's `theme`, as
    /// an image of `format` in `layout`, for `audience`: 404 if there is no such theme. Its
    /// user's preview is kept by no one, and a shared card briefly, by anyone, though no
    /// search engine is to index it.
    #[expect(clippy::too_many_arguments, reason = "each says how the card is drawn")]
    async fn serve(
        &self,
        subject: Subject,
        path: &str,
        when: DateTimeUtc,
        theme: &str,
        format: Format,
        layout: Layout,
        audience: Audience,
    ) -> Response {
        let Some(palette) = theme::named(theme) else {
            return status(StatusCode::NOT_FOUND);
        };
        let host = self.public_url.host_str().unwrap_or_default();
        let port = self
            .public_url
            .port()
            .map(|port| format!(":{port}"))
            .unwrap_or_default();
        let card = Card {
            subject,
            address: format!("{host}{port}{path}"),
            day: when.format(DAY).to_string(),
        };
        let look = Look {
            palette,
            custom: false,
            format,
            layout,
            animated: false,
        };
        let drawn = self
            .drawer
            .image((card, look), false, |(card, look)| draw(card, *look))
            .await;
        let Drawn { image, policy } = match drawn {
            Ok(drawn) => drawn,
            Err(error) => {
                error!("cannot draw a card of a user's own activity: {error}");
                return status(StatusCode::INTERNAL_SERVER_ERROR);
            }
        };
        let mut response = image_response(format.content_type(), 0, image, policy);
        let headers = response.headers_mut();
        match audience {
            Audience::Owner => {
                headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
            }
            Audience::Shared => {
                headers.insert(
                    header::CACHE_CONTROL,
                    HeaderValue::from_str(&format!("public, max-age={SHARED_MAX_AGE}"))
                        .expect("a header value"),
                );
                headers.insert("x-robots-tag", HeaderValue::from_static("noindex"));
            }
        }
        response
    }
}

/// `card` drawn as `look` says.
fn draw(card: &Card, look: Look) -> Result<Drawn, String> {
    let drawing = draw::source(card, look.palette, look.layout, look.animated);
    match look.format {
        Format::Svg => {
            let style = drawing.style.as_deref();
            Ok(Drawn {
                image: Bytes::from(render::svg(&drawing.source, &card.alt(), style)?),
                policy: style.map(render::policy),
            })
        }
        Format::Png => Ok(Drawn {
            image: Bytes::from(render::png(&drawing.source)?),
            policy: None,
        }),
    }
}

/// How long, in seconds, those who fetch an image of what the cache holds may keep it: no
/// longer than it stays fresh, `ttl`, and not over [`MAX_AGE`], or [`STALE_MAX_AGE`] if it
/// shows what is not `fresh`.
fn max_age(ttl: Duration, fresh: bool) -> u64 {
    let max_age = ttl.min(MAX_AGE).as_secs();
    match fresh {
        true => max_age,
        false => max_age.min(STALE_MAX_AGE),
    }
}

/// `image`, of `content_type`, which those who fetch it may keep for `max_age` seconds, and
/// serve for [`REVALIDATE`] more while they fetch it again, under its own `policy`, if it
/// has one.
fn image_response(
    content_type: &'static str,
    max_age: u64,
    image: Bytes,
    policy: Option<HeaderValue>,
) -> Response {
    let mut response = (
        [
            (header::CONTENT_TYPE, content_type.to_owned()),
            (
                header::CACHE_CONTROL,
                format!("public, max-age={max_age}, stale-while-revalidate={REVALIDATE}"),
            ),
        ],
        image,
    )
        .into_response();
    if let Some(policy) = policy {
        response
            .headers_mut()
            .insert(header::CONTENT_SECURITY_POLICY, policy);
    }
    response
}

impl Card {
    /// What it shows, in words (FR-SHARE-05).
    fn alt(&self) -> String {
        match &self.subject {
            Subject::Repository(repository) => repository_alt(repository),
            Subject::Organization(organization) => organization_alt(organization),
            Subject::Repositories(sides) => comparison_alt(
                "repositories",
                sides.each_ref().map(|side| {
                    let name = format!("{}/{}", side.owner, side.repo);
                    (name, repository_parts(side, true))
                }),
            ),
            Subject::Organizations(sides) => comparison_alt(
                "organizations",
                sides
                    .each_ref()
                    .map(|side| (side.login.clone(), organization_parts(side, true))),
            ),
            Subject::RepositoryHighlights(year) => highlights::repository_alt(year),
            Subject::OrganizationHighlights(year) => highlights::organization_alt(year),
            Subject::RepositoryMilestone(milestone) => milestone::repository_alt(milestone),
            Subject::OrganizationMilestone(milestone) => milestone::organization_alt(milestone),
            Subject::RepositoryPersonality(personality) => archetype::repository_alt(personality),
            Subject::OrganizationPersonality(personality) => {
                archetype::organization_alt(personality)
            }
            Subject::Dna(card) => dna::alt(card),
            Subject::Profile(card) => profile::alt(card),
        }
    }
}

/// How a card writes a day, such as "1 Dec 2026".
pub(crate) const DAY: &str = "%-d %b %Y";

/// The day of the timestamp `at`, as a card writes it.
fn day_of(at: &str) -> Option<String> {
    DateTime::parse_from_rfc3339(at)
        .ok()
        .map(|at| at.format(DAY).to_string())
}

/// The text of `data`'s member `key`, on one line, as much as the card's fonts can draw,
/// if it has any.
fn described(data: &Value, key: &str) -> Option<String> {
    text(data, key)
        .map(summary)
        .and_then(|text| drawable(&text))
}

/// The URL of the PNG card of the dashboard at `path`, such as `/owner/repo`, of the
/// comparison at `path`, such as `/-/compare/owner/repo...other/repo`, or of the Highlights
/// at `path`, such as `/owner/repo/pulse`, as a link preview's image: in the light theme,
/// since chat tools show it on their own background.
pub(crate) fn image_url(public_url: &Url, path: &str) -> Option<Url> {
    public_url.join(&format!("{PREFIX}{path}?format=png")).ok()
}

/// Whether the Highlights of `dashboard` have a card now (FR-SHARE-16), as a link preview of
/// their tab tells before it shows it, from the same reads, which never ask GitHub. Names
/// must be checked.
pub(crate) async fn has_highlights(cache: &Arc<Cache>, dashboard: &Dashboard<'_>) -> bool {
    highlights::read(cache, dashboard, ChronoUtc::now())
        .await
        .is_some()
}

/// What a link preview's image shows of the Highlights of `dashboard`, whose resource GitHub
/// names `name`, as [`repository_preview_alt`] says it of a dashboard.
pub(crate) fn highlights_preview_alt(dashboard: &Dashboard<'_>, name: &str) -> String {
    match dashboard {
        Dashboard::Repository { .. } => highlights::repository_preview_alt(name),
        Dashboard::Organization { .. } => highlights::organization_preview_alt(name),
    }
}

/// What a card's query asks for, of a resource whose card has `figures`: light, SVG, large,
/// with all of them and still, unless it says otherwise. `None` if it asks for what there is
/// not, such as a theme or a figure, for colors that are not legible together, or for a PNG
/// that moves. Other parameters are let be, such as those that README authors add to have
/// an image fetched anew.
fn options(query: Option<&str>, figures: &[&str]) -> Option<Options> {
    let mut asked = Asked::default();
    let mut options = Options {
        palette: theme::light(),
        custom: false,
        format: Format::Svg,
        layout: Layout::Large,
        show: Show::ALL,
        animate: false,
    };
    for (key, value) in url::form_urlencoded::parse(query.unwrap_or_default().as_bytes()) {
        if asked.read(&key, &value)? {
            continue;
        }
        match (key.as_ref(), value.as_ref()) {
            ("format", "svg") => options.format = Format::Svg,
            ("format", "png") => options.format = Format::Png,
            ("layout", "large") => options.layout = Layout::Large,
            ("layout", "compact") => options.layout = Layout::Compact,
            ("layout", "portrait") => options.layout = Layout::Portrait,
            ("animate", "0") => options.animate = false,
            ("animate", "1") => options.animate = true,
            ("show", list) => options.show = Show::of(list, figures)?,
            ("format" | "layout" | "animate", _) => return None,
            _ => {}
        }
    }
    options.palette = asked.palette()?;
    options.custom = asked.custom();
    // A PNG cannot move.
    (!(options.animate && options.format == Format::Png)).then_some(options)
}

/// `/-/card/{owner}/{repo}`: the card of a repository's dashboard, as an image, or 404 if
/// there is none, as in private mode. A name that cannot be a repository's, or a query
/// that asks for what there is not, is 400.
pub async fn repository(
    State(cards): State<Option<Arc<Cards>>>,
    Path((owner, repo)): Path<(String, String)>,
    RawQuery(query): RawQuery,
) -> Response {
    let Some(cards) = cards else {
        return status(StatusCode::NOT_FOUND);
    };
    let Some(options) = dashboard_options(query.as_deref(), &REPOSITORY_FIGURES) else {
        return status(StatusCode::BAD_REQUEST);
    };
    if !is_account_name(&owner) || !is_repository_name(&repo) {
        return status(StatusCode::BAD_REQUEST);
    }
    let card = cards.repository(&owner, &repo, options.show).await;
    cards.serve(card, options).await
}

/// What a dashboard's card's query asks for, as [`options`] reads it: of its own layouts, so
/// not in portrait, which only Highlights come in.
fn dashboard_options(query: Option<&str>, figures: &[&str]) -> Option<Options> {
    options(query, figures)
        .filter(|options| matches!(options.layout, Layout::Large | Layout::Compact))
}

/// `/-/card/-/compare/{owner}/{repo}...{owner}/{repo}` or `/-/card/-/compare/{org}...{org}`:
/// the card of a comparison (FR-SHARE-15), as [`repository`] serves a dashboard's, 404 if
/// either side has none or both are one. It comes large, still and with all its figures
/// alone, so a query that asks for another layout, an entrance or some figures is 400, as is
/// a path that is no comparison's (FR-COMP-01).
pub async fn comparison(
    State(cards): State<Option<Arc<Cards>>>,
    Path(sides): Path<String>,
    RawQuery(query): RawQuery,
) -> Response {
    let Some(cards) = cards else {
        return status(StatusCode::NOT_FOUND);
    };
    let Some(options) = options(query.as_deref(), &[])
        .filter(|options| options.layout == Layout::Large && !options.animate)
    else {
        return status(StatusCode::BAD_REQUEST);
    };
    let path = format!("/-/compare/{sides}");
    let Some(comparison) = navigation::comparison_at(&path) else {
        return status(StatusCode::BAD_REQUEST);
    };
    let card = cards.comparison(&comparison).await;
    cards.serve(card, options).await
}

/// `/-/card/{org}`: the card of an organization's dashboard, as [`repository`] serves a
/// repository's.
pub async fn organization(
    State(cards): State<Option<Arc<Cards>>>,
    Path(org): Path<String>,
    RawQuery(query): RawQuery,
) -> Response {
    let Some(cards) = cards else {
        return status(StatusCode::NOT_FOUND);
    };
    let Some(options) = dashboard_options(query.as_deref(), &ORGANIZATION_FIGURES) else {
        return status(StatusCode::BAD_REQUEST);
    };
    if !is_account_name(&org) {
        return status(StatusCode::BAD_REQUEST);
    }
    let card = cards.organization(&org, options.show).await;
    cards.serve(card, options).await
}

/// `/-/card/{owner}/{repo}/pulse`: the card of a repository's Highlights (FR-SHARE-16), as
/// [`repository`] serves a dashboard's, or 404 unless the shared cache holds all that it
/// needs, fresh, as when no one has opened the Highlights lately. It comes large or in
/// portrait, still and with all its figures, so a query that asks for the compact layout, an
/// entrance or some figures is 400.
pub async fn repository_highlights(
    State(cards): State<Option<Arc<Cards>>>,
    Path((owner, repo)): Path<(String, String)>,
    RawQuery(query): RawQuery,
) -> Response {
    let Some(cards) = cards else {
        return status(StatusCode::NOT_FOUND);
    };
    let Some(options) = highlights_options(query.as_deref()) else {
        return status(StatusCode::BAD_REQUEST);
    };
    if !is_account_name(&owner) || !is_repository_name(&repo) {
        return status(StatusCode::BAD_REQUEST);
    }
    let dashboard = Dashboard::Repository {
        owner: &owner,
        repo: &repo,
    };
    let card = cards.highlights(&dashboard).await;
    cards.serve(card, options).await
}

/// `/-/card/orgs/{org}/insights`: the card of an organization's Highlights, as
/// [`repository_highlights`] serves a repository's.
pub async fn organization_highlights(
    State(cards): State<Option<Arc<Cards>>>,
    Path(org): Path<String>,
    RawQuery(query): RawQuery,
) -> Response {
    let Some(cards) = cards else {
        return status(StatusCode::NOT_FOUND);
    };
    let Some(options) = highlights_options(query.as_deref()) else {
        return status(StatusCode::BAD_REQUEST);
    };
    if !is_account_name(&org) {
        return status(StatusCode::BAD_REQUEST);
    }
    let card = cards
        .highlights(&Dashboard::Organization { org: &org })
        .await;
    cards.serve(card, options).await
}

/// `/-/card/-/milestone/{owner}/{repo}`: the milestone card of a repository (FR-SHARE-17), as
/// [`repository`] serves a dashboard's card, or 404 unless the shared cache holds the
/// repository and a milestone of it is recent. It comes large, still and with all it shows
/// alone, so a query that asks for another layout, an entrance or some figures is 400.
pub async fn repository_milestone(
    State(cards): State<Option<Arc<Cards>>>,
    Path((owner, repo)): Path<(String, String)>,
    RawQuery(query): RawQuery,
) -> Response {
    let Some(cards) = cards else {
        return status(StatusCode::NOT_FOUND);
    };
    let Some(options) = milestone_options(query.as_deref()) else {
        return status(StatusCode::BAD_REQUEST);
    };
    if !is_account_name(&owner) || !is_repository_name(&repo) {
        return status(StatusCode::BAD_REQUEST);
    }
    let dashboard = Dashboard::Repository {
        owner: &owner,
        repo: &repo,
    };
    let card = cards.milestone(&dashboard, ChronoUtc::now()).await;
    cards.serve(card, options).await
}

/// `/-/card/-/milestone/{org}`: the milestone card of an organization, as
/// [`repository_milestone`] serves a repository's.
pub async fn organization_milestone(
    State(cards): State<Option<Arc<Cards>>>,
    Path(org): Path<String>,
    RawQuery(query): RawQuery,
) -> Response {
    let Some(cards) = cards else {
        return status(StatusCode::NOT_FOUND);
    };
    let Some(options) = milestone_options(query.as_deref()) else {
        return status(StatusCode::BAD_REQUEST);
    };
    if !is_account_name(&org) {
        return status(StatusCode::BAD_REQUEST);
    }
    let dashboard = Dashboard::Organization { org: &org };
    let card = cards.milestone(&dashboard, ChronoUtc::now()).await;
    cards.serve(card, options).await
}

/// `/-/card/-/archetype/{owner}/{repo}`: the archetype card of a repository (FR-SHARE-20), as
/// [`repository`] serves a dashboard's card, or 404 unless the shared cache holds the
/// repository and its commit activity, fresh, as when no one has opened its dashboard lately.
/// It comes large or in portrait, still and with all it shows, as a card of Highlights does,
/// so a query that asks for the compact layout, an entrance or some figures is 400.
pub async fn repository_archetype(
    State(cards): State<Option<Arc<Cards>>>,
    Path((owner, repo)): Path<(String, String)>,
    RawQuery(query): RawQuery,
) -> Response {
    let Some(cards) = cards else {
        return status(StatusCode::NOT_FOUND);
    };
    let Some(options) = highlights_options(query.as_deref()) else {
        return status(StatusCode::BAD_REQUEST);
    };
    if !is_account_name(&owner) || !is_repository_name(&repo) {
        return status(StatusCode::BAD_REQUEST);
    }
    let dashboard = Dashboard::Repository {
        owner: &owner,
        repo: &repo,
    };
    let card = cards.archetype(&dashboard).await;
    cards.serve(card, options).await
}

/// `/-/card/-/archetype/{org}`: the archetype card of an organization, as
/// [`repository_archetype`] serves a repository's, or 404 unless the shared cache holds the
/// organization and its repositories, fresh.
pub async fn organization_archetype(
    State(cards): State<Option<Arc<Cards>>>,
    Path(org): Path<String>,
    RawQuery(query): RawQuery,
) -> Response {
    let Some(cards) = cards else {
        return status(StatusCode::NOT_FOUND);
    };
    let Some(options) = highlights_options(query.as_deref()) else {
        return status(StatusCode::BAD_REQUEST);
    };
    if !is_account_name(&org) {
        return status(StatusCode::BAD_REQUEST);
    }
    let card = cards
        .archetype(&Dashboard::Organization { org: &org })
        .await;
    cards.serve(card, options).await
}

/// What the query of a milestone card asks for, as [`options`] reads it: large and still, as
/// a comparison's card is.
fn milestone_options(query: Option<&str>) -> Option<Options> {
    options(query, &[]).filter(|options| options.layout == Layout::Large && !options.animate)
}

/// What the query of a card of Highlights asks for, as [`options`] reads it: large or in
/// portrait, still, with all its figures.
fn highlights_options(query: Option<&str>) -> Option<Options> {
    options(query, &[]).filter(|options| {
        matches!(options.layout, Layout::Large | Layout::Portrait) && !options.animate
    })
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::{AtomicBool, Ordering};

    use axum::http::{HeaderMap, HeaderValue};
    use resvg::tiny_skia::Pixmap;
    use sea_orm::entity::prelude::ChronoUtc;
    use sea_orm::sea_query::Expr;
    use sea_orm::sea_query::prelude::chrono::{Days, Months, TimeDelta};
    use sea_orm::{ColumnTrait, DatabaseConnection, EntityTrait, QueryFilter};

    use crate::preview::escape;

    use super::*;
    use crate::cache::{Cache, Viewer};
    use crate::config::{CacheConfig, DatabaseConfig, LimitsConfig, Secret};
    use crate::db;
    use crate::entity::cache_entry;
    use crate::github::stub::{Stub, answer, client};
    use crate::milestones::{Figure, Kind, Milestone};
    use crate::test_cluster::cluster;
    use crate::visitors::Visitor;
    use badge::Badges;

    /// The first week of the stub's commit activity, a Sunday.
    pub(super) const WEEK: i64 = 1_730_592_000;

    const MINUTE: Duration = Duration::from_secs(60);
    const HOUR: Duration = Duration::from_secs(60 * 60);

    /// A stub GitHub with a repository that has all a card shows, others with less, and an
    /// organization. Like GitHub, it ignores the case of names.
    pub(super) fn github() -> Arc<Stub> {
        Stub::new(answers)
    }

    /// How the stub GitHub of [`github`] answers `request`.
    pub(super) fn answers(
        request: &axum::http::Request<Bytes>,
    ) -> Result<axum::http::Response<Bytes>, github::Error> {
        {
            let path = request.uri().path().to_ascii_lowercase();
            let query = request.uri().query().unwrap_or_default().to_owned();
            match path.as_str() {
                "/repos/acme/widget" | "/repositories/42" => answer(
                    200,
                    &[],
                    r#"{"full_name": "Acme/Widget", "private": false,
                        "description": " <b>\"Widgets\" & 'more'</b>\n\tfor all 🚀",
                        "stargazers_count": 12345, "forks_count": 678,
                        "open_issues_count": 100, "subscribers_count": 9}"#,
                ),
                "/search/issues" if query.contains("Acme%2FWidget") => {
                    answer(200, &[], r#"{"total_count": 10, "items": []}"#)
                }
                "/repos/acme/widget/releases/latest" => answer(
                    200,
                    &[],
                    r#"{"tag_name": "v1.2.3", "published_at": "2026-11-02T10:00:00Z",
                        "html_url": "https://github.com/Acme/Widget/releases/tag/v1.2.3"}"#,
                ),
                // Each week's commits all on its Monday.
                "/repos/acme/widget/stats/commit_activity" => {
                    let weeks: Vec<String> = (0..52)
                        .map(|week| {
                            let start = WEEK + week * 7 * 24 * 60 * 60;
                            let total = week % 5;
                            format!(
                                r#"{{"week": {start}, "total": {total},
                                     "days": [0, {total}, 0, 0, 0, 0, 0]}}"#
                            )
                        })
                        .collect();
                    answer(200, &[], &format!("[{}]", weeks.join(",")))
                }
                // What its Highlights read besides: two releases in the period, one of them a
                // prerelease, and one before it, and a punch card that peaks on Wednesdays
                // at 14:00, and its contributors, whom no card names.
                "/repos/acme/widget/releases" => answer(
                    200,
                    &[],
                    r#"[{"tag_name": "v1.3.0-rc.1", "name": "RC", "draft": false,
                         "prerelease": true, "published_at": "2025-10-01T10:00:00Z"},
                        {"tag_name": "v1.2.3", "name": "1.2.3", "draft": false,
                         "prerelease": false, "published_at": "2025-09-02T10:00:00Z"},
                        {"tag_name": "v1.0.0", "name": "1.0.0", "draft": false,
                         "prerelease": false, "published_at": "2024-01-01T10:00:00Z"}]"#,
                ),
                "/repos/acme/widget/stats/punch_card" => {
                    answer(200, &[], "[[0, 0, 1], [3, 14, 25], [2, 9, 10], [6, 23, 4]]")
                }
                "/repos/acme/widget/stats/contributors" => answer(
                    200,
                    &[],
                    &format!(
                        r#"[{{"author": {{"login": "alice-the-committer"}}, "total": 9,
                             "weeks": [{{"w": {WEEK}, "a": 1, "d": 1, "c": 9}}]}}]"#
                    ),
                ),
                // An organization whose two repositories were pushed to lately, by the
                // clock: `search`, whose commits grew from 1 a week to 3 in the period's
                // last 26 weeks, and `mail`, created this week, with 1 a week.
                "/orgs/hooli" => answer(
                    200,
                    &[],
                    r#"{"login": "Hooli", "type": "Organization", "name": "Hooli XYZ"}"#,
                ),
                "/orgs/hooli/repos" => {
                    let now = ChronoUtc::now().to_rfc3339();
                    answer(
                        200,
                        &[],
                        &format!(
                            r#"[{{"name": "search", "full_name": "Hooli/search",
                                 "stargazers_count": 90, "pushed_at": "{now}",
                                 "created_at": "2015-01-01T00:00:00Z"}},
                                {{"name": "mail", "full_name": "Hooli/mail",
                                 "stargazers_count": 10, "pushed_at": "{now}",
                                 "created_at": "{now}"}},
                                {{"name": "old", "full_name": "Hooli/old", "archived": true,
                                 "stargazers_count": 999, "pushed_at": "{now}",
                                 "created_at": "2015-01-01T00:00:00Z"}}]"#
                        ),
                    )
                }
                path @ ("/repos/hooli/search/stats/commit_activity"
                | "/repos/hooli/mail/stats/commit_activity") => {
                    let first = repositories::period_from(repositories::week_of(ChronoUtc::now()));
                    let weeks: Vec<String> = (0..52)
                        .map(|week| {
                            let start = (first + TimeDelta::weeks(week)).timestamp();
                            let total = match (path.contains("search"), week >= 26) {
                                (true, true) => 3,
                                _ => 1,
                            };
                            format!(r#"{{"week": {start}, "total": {total}, "days": []}}"#)
                        })
                        .collect();
                    answer(200, &[], &format!("[{}]", weeks.join(",")))
                }
                "/repos/acme/plain" => answer(
                    200,
                    &[],
                    r#"{"full_name": "Acme/plain", "stargazers_count": 1, "forks_count": 0,
                        "open_issues_count": 0}"#,
                ),
                // Renamed to Acme/Widget.
                "/repos/acme/gadget" => answer(
                    301,
                    &[("location", "https://api.github.com/repositories/42")],
                    r#"{"message": "Moved Permanently"}"#,
                ),
                // As many forks as Acme/Widget, and no release.
                "/repos/acme/gizmo" => answer(
                    200,
                    &[],
                    r#"{"full_name": "Acme/Gizmo", "private": false, "description": "Gizmos.",
                        "stargazers_count": 345, "forks_count": 678,
                        "open_issues_count": 20}"#,
                ),
                "/search/issues" if query.contains("Acme%2FGizmo") => {
                    answer(200, &[], r#"{"total_count": 5, "items": []}"#)
                }
                "/repos/acme/gizmo/stats/commit_activity" => {
                    let weeks: Vec<String> = (0..52)
                        .map(|week| {
                            let start = WEEK + week * 7 * 24 * 60 * 60;
                            format!(r#"{{"week": {start}, "total": {}, "days": []}}"#, week % 3)
                        })
                        .collect();
                    answer(200, &[], &format!("[{}]", weeks.join(",")))
                }
                "/repos/acme/faraway" => answer(
                    200,
                    &[],
                    r#"{"full_name": "Acme/faraway", "description": "一个快速的 parser"}"#,
                ),
                "/orgs/acme" => answer(
                    200,
                    &[],
                    r#"{"login": "Acme", "type": "Organization", "name": "Acme Inc",
                        "description": "We make widgets."}"#,
                ),
                "/orgs/acme/repos" => answer(
                    200,
                    &[],
                    r#"[{"name": "widget", "full_name": "Acme/widget", "language": "Rust",
                         "stargazers_count": 12345, "forks_count": 10},
                        {"name": "gadget", "full_name": "Acme/gadget", "language": "Rust",
                         "stargazers_count": 99, "forks_count": 1},
                        {"name": "docs", "full_name": "Acme/docs", "language": "HTML",
                         "stargazers_count": 0, "forks_count": 0}]"#,
                ),
                "/orgs/globex" => answer(
                    200,
                    &[],
                    r#"{"login": "Globex", "type": "Organization", "name": "Globex Corporation",
                        "description": "We make engines."}"#,
                ),
                "/orgs/globex/repos" => answer(
                    200,
                    &[],
                    r#"[{"name": "engine", "full_name": "Globex/engine", "language": "Go",
                         "stargazers_count": 500, "forks_count": 678},
                        {"name": "tools", "full_name": "Globex/tools", "language": "Python",
                         "stargazers_count": 0, "forks_count": 0}]"#,
                ),
                "/users/plain" => answer(
                    200,
                    &[],
                    r#"{"login": "Plain", "type": "Organization", "bio": null}"#,
                ),
                "/users/octocat" => answer(
                    200,
                    &[],
                    r#"{"login": "octocat", "type": "User", "bio": "A cat."}"#,
                ),
                _ => answer(404, &[], r#"{"message": "Not Found"}"#),
            }
        }
    }

    /// How a test's cards are set up.
    struct Setup {
        /// How long the cache keeps data fresh.
        ttl: Duration,
        /// How often cards may ask GitHub for each resource that is not fresh, or `None` if
        /// never, as with `sharing.embeds` off.
        every: Option<Duration>,
        /// Whether cards may move, as `ui.animations` says.
        animations: bool,
    }

    impl Setup {
        /// Cards that keep up to date, from a cache that keeps data fresh for `ttl`.
        fn fresh_for(ttl: Duration) -> Setup {
            Setup {
                ttl,
                every: Some(ttl),
                animations: true,
            }
        }
    }

    /// Cards from a cache on a database of its own, in front of `stub`, as `setup` says.
    async fn cards_with(stub: &Arc<Stub>, setup: Setup) -> (Cards, Arc<Cache>, DatabaseConnection) {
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
            Arc::new(client(stub)),
            &CacheConfig {
                ttl: setup.ttl,
                retention: Duration::from_secs(30 * 24 * 60 * 60),
            },
            &LimitsConfig {
                org_repositories: 1000,
                visitor_fetches_per_hour: 30,
            },
        ));
        let refresher = Refresher::new(
            cache.clone(),
            setup.every.unwrap_or(setup.ttl),
            setup.every.is_some(),
        );
        let public_url = Url::parse("https://buhtig.example.com").unwrap();
        let cards = Cards::new(Arc::new(refresher), public_url, setup.animations);
        (cards, cache, db)
    }

    /// Cards that keep up to date, from a cache that keeps data fresh for `ttl`.
    async fn cards(stub: &Arc<Stub>, ttl: Duration) -> (Cards, Arc<Cache>) {
        let (cards, cache, _) = cards_with(stub, Setup::fresh_for(ttl)).await;
        (cards, cache)
    }

    pub(super) fn visitor() -> Viewer {
        Viewer::Visitor(Visitor::of(
            "203.0.113.1".parse().unwrap(),
            &HeaderMap::new(),
        ))
    }

    /// A signed-in user without a PAT, whose dashboards fill the shared cache.
    pub(super) fn signed_in() -> Viewer {
        Viewer::SignedIn {
            user_id: 1,
            sign_in: Secret::new("gho_alice".to_owned()),
        }
    }

    /// Reads what a visitor's dashboard of the repository at `/{owner}/{repo}` reads, into
    /// the shared cache: the repository, and if `all`, what its stat cards and its
    /// commit-activity chart read under it too.
    pub(super) async fn view_repository(cache: &Cache, owner: &str, repo: &str, all: bool) {
        view_repository_as(cache, &visitor(), owner, repo, all).await;
    }

    /// Reads what the dashboard of `viewer` reads, as [`view_repository`] does.
    pub(super) async fn view_repository_as(
        cache: &Cache,
        viewer: &Viewer,
        owner: &str,
        repo: &str,
        all: bool,
    ) {
        let dashboard = format!("/{owner}/{repo}");
        let path = github::Path::new(["repos", owner, repo]).unwrap();
        let data = cache.get(viewer, &dashboard, &path).await.unwrap();
        if !all {
            return;
        }
        let crate::cache::Outcome::Data(data) = data else {
            panic!("no repository");
        };
        let name = data.data["full_name"].as_str().unwrap().to_owned();
        let pulls = repositories::open_pulls(&name);
        cache.get(viewer, &dashboard, &pulls).await.unwrap();
        let latest = repositories::latest_release(&name);
        cache
            .get_optional(viewer, &dashboard, &latest)
            .await
            .unwrap();
        let activity = repositories::activity(&name);
        cache.get(viewer, &dashboard, &activity).await.unwrap();
    }

    /// Reads what a visitor's dashboard of the organization `org` reads, into the shared
    /// cache: the organization, and its repositories by the login GitHub gave.
    async fn view_organization(cache: &Cache, org: &str) {
        let dashboard = format!("/{org}");
        let path = github::Path::new(["orgs", org]).unwrap();
        let crate::cache::Outcome::Data(data) =
            cache.get(&visitor(), &dashboard, &path).await.unwrap()
        else {
            panic!("no organization");
        };
        let login = data.data["login"].as_str().unwrap().to_owned();
        cache
            .get_list_of(
                &visitor(),
                &dashboard,
                &organizations::repositories_path(&login),
                cache.org_repositories(),
                &organizations::REPOSITORY_FIELDS,
            )
            .await
            .unwrap();
    }

    fn today() -> String {
        ChronoUtc::now().format(DAY).to_string()
    }

    fn repository_card(card: Option<(Card, bool)>) -> Repository {
        match card.map(|(card, _)| card.subject) {
            Some(Subject::Repository(repository)) => repository,
            other => panic!("not a repository's card: {other:?}"),
        }
    }

    /// What Acme/Widget's card shows of all its figures.
    fn widget() -> Repository {
        Repository {
            owner: "Acme".to_owned(),
            repo: "Widget".to_owned(),
            description: Some("<b>\"Widgets\" & 'more'</b> for all".to_owned()),
            stars: Some(12345),
            forks: Some(678),
            issues: Some(90),
            pulls: Some(10),
            release: Some(Release {
                tag: "v1.2.3".to_owned(),
                day: Some("2 Nov 2026".to_owned()),
            }),
            unreleased: false,
            weeks: Some((0..52).map(|week| week % 5).collect()),
        }
    }

    /// The options of a query of a repository's card.
    fn asked(query: &str) -> Options {
        options(Some(query), &REPOSITORY_FIGURES).unwrap()
    }

    /// The card of `owner/repo` that `query` asks for, as `/-/card/{owner}/{repo}` serves it.
    async fn card(
        cards: &Arc<Cards>,
        owner: &str,
        repo: &str,
        query: &str,
    ) -> (StatusCode, HeaderMap, Bytes) {
        let names = (owner.to_owned(), repo.to_owned());
        let query = (!query.is_empty()).then(|| query.to_owned());
        body(repository(State(Some(cards.clone())), Path(names), RawQuery(query)).await).await
    }

    #[tokio::test]
    async fn repositories_are_carded_from_the_shared_cache_alone() {
        let stub = github();
        let (cards, cache) = cards(&stub, Duration::from_secs(15 * 60)).await;
        view_repository(&cache, "acme", "widget", true).await;
        let read = stub.urls();
        let (card, fresh) = cards.repository("acme", "widget", Show::ALL).await.unwrap();
        assert!(fresh);
        assert_eq!(card.address, "buhtig.example.com/Acme/Widget");
        assert_eq!(card.day, today());
        assert_eq!(card.subject, Subject::Repository(widget()));
        assert_eq!(
            card.alt(),
            "Summary card of the GitHub repository Acme/Widget: 12,345 stars, 678 forks, \
             90 open issues, 10 open pull requests, latest release v1.2.3 of 2 Nov 2026, and \
             101 commits in the last 52 weeks."
        );
        // What is fresh costs GitHub nothing.
        assert_eq!(stub.urls(), read);
    }

    /// FR-SHARE-02: a card shows the figures that its query chooses, and reads no more.
    #[tokio::test]
    async fn cards_show_the_figures_chosen() {
        let stub = github();
        let (cards, cache) = cards(&stub, Duration::from_secs(15 * 60)).await;
        view_repository(&cache, "acme", "widget", false).await;
        let read = stub.urls();
        let show = Show::of("forks,stars", &REPOSITORY_FIGURES).unwrap();
        let (card, fresh) = cards.repository("acme", "widget", show).await.unwrap();
        assert!(fresh);
        assert_eq!(
            card.alt(),
            "Summary card of the GitHub repository Acme/Widget: 12,345 stars and 678 forks."
        );
        assert_eq!(stub.urls(), read);

        let show = Show::of("issues", &REPOSITORY_FIGURES).unwrap();
        let issues = repository_card(cards.repository("acme", "widget", show).await);
        assert_eq!(
            (issues.stars, issues.issues, issues.pulls),
            (None, Some(90), None)
        );
        assert_eq!(
            stub.urls()[read.len()..],
            [
                "https://api.github.com/search/issues?q=repo%3AAcme%2FWidget+is%3Apr+is%3Aopen&per_page=1"
            ]
        );

        view_organization(&cache, "acme").await;
        let show = Show::of("top,stars", &ORGANIZATION_FIGURES).unwrap();
        let (card, _) = cards.organization("acme", show).await.unwrap();
        assert_eq!(
            card.alt(),
            "Summary card of the GitHub organization Acme: 12,444 stars in all and most \
             starred: widget, gadget."
        );
    }

    /// FR-SHARE-10: with embeds off, a card shows only what is fresh, and asks GitHub
    /// nothing.
    #[tokio::test]
    async fn without_embeds_what_is_not_fresh_is_left_out() {
        let stub = github();
        let setup = Setup {
            every: None,
            ..Setup::fresh_for(Duration::from_secs(15 * 60))
        };
        let (cards, cache, _db) = cards_with(&stub, setup).await;
        view_repository(&cache, "acme", "plain", false).await;
        view_repository(&cache, "acme", "widget", false).await;
        let read = stub.urls();
        let (plain, fresh) = cards.repository("acme", "plain", Show::ALL).await.unwrap();
        assert_eq!(
            plain.alt(),
            "Summary card of the GitHub repository Acme/plain: 1 star and 0 forks."
        );
        // It misses figures that it would show.
        assert!(!fresh);
        let widget = repository_card(cards.repository("acme", "widget", Show::ALL).await);
        assert_eq!(widget.stars, Some(12345));
        assert_eq!(
            (widget.pulls, widget.release, widget.weeks),
            (None, None, None)
        );
        assert_eq!(stub.urls(), read);
    }

    /// FR-SHARE-10: with embeds off, a card is only of what the shared cache holds fresh.
    #[tokio::test]
    async fn without_embeds_only_what_the_shared_cache_holds_fresh_is_carded() {
        let stub = github();
        let setup = Setup {
            every: None,
            ..Setup::fresh_for(Duration::from_secs(15 * 60))
        };
        let (cards, cache, _db) = cards_with(&stub, setup).await;
        view_repository(&cache, "acme", "widget", true).await;
        let path = github::Path::new(["users", "octocat"]).unwrap();
        cache.get(&visitor(), "/octocat", &path).await.unwrap();
        let read = stub.urls();
        // Never opened, or a user, which has no dashboard (FR-SRCH-06).
        assert_eq!(cards.repository("acme", "plain", Show::ALL).await, None);
        assert_eq!(cards.organization("acme", Show::ALL).await, None);
        assert_eq!(cards.organization("octocat", Show::ALL).await, None);
        assert_eq!(stub.urls(), read);

        let setup = Setup {
            every: None,
            ..Setup::fresh_for(Duration::ZERO)
        };
        let (stale, cache, _db) = cards_with(&stub, setup).await;
        view_repository(&cache, "acme", "widget", true).await;
        let read = stub.urls();
        assert_eq!(stale.repository("acme", "widget", Show::ALL).await, None);
        assert_eq!(stub.urls(), read);
    }

    /// FR-SHARE-03: a card of what no one opened here costs GitHub nothing.
    #[tokio::test]
    async fn what_was_never_opened_has_no_card_and_costs_github_nothing() {
        let stub = github();
        let (cards, cache) = cards(&stub, Duration::ZERO).await;
        let path = github::Path::new(["users", "octocat"]).unwrap();
        cache.get(&visitor(), "/octocat", &path).await.unwrap();
        let read = stub.urls();
        assert_eq!(cards.repository("acme", "widget", Show::ALL).await, None);
        assert_eq!(cards.organization("acme", Show::ALL).await, None);
        // A user has no dashboard (FR-SRCH-06).
        assert_eq!(cards.organization("octocat", Show::ALL).await, None);
        assert_eq!(stub.urls(), read);
    }

    /// FR-SHARE-03: a README's card asks GitHub once per `cache.ttl` for each resource it
    /// shows, however often and in whatever look it is shown, and no visitor's limit holds
    /// it back.
    #[tokio::test]
    async fn cards_are_refreshed_once_per_resource_per_ttl() {
        let stub = github();
        // Nothing the cache holds stays fresh, and cards ask again once an hour.
        let setup = Setup {
            every: Some(HOUR),
            ..Setup::fresh_for(Duration::ZERO)
        };
        let (cards, cache, _db) = cards_with(&stub, setup).await;
        let cards = Arc::new(cards);
        view_repository_as(&cache, &signed_in(), "acme", "widget", false).await;
        let seeded = stub.urls().len();
        let (status, headers, _) = card(&cards, "acme", "widget", "layout=compact").await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(
            headers[header::CACHE_CONTROL],
            "public, max-age=300, stale-while-revalidate=86400"
        );
        // The repository, and what it was never read with: its pull requests, its latest
        // release, and its commit activity.
        assert_eq!(stub.urls().len(), seeded + 4, "{:#?}", stub.urls());
        for query in ["", "theme=dark", "format=png", "layout=compact&animate=1"] {
            for _ in 0..5 {
                let (status, headers, _) = card(&cards, "acme", "widget", query).await;
                assert_eq!(status, StatusCode::OK, "{query}");
                // What is not fresh is kept only briefly.
                assert_eq!(
                    headers[header::CACHE_CONTROL],
                    "public, max-age=60, stale-while-revalidate=86400"
                );
            }
        }
        assert_eq!(stub.urls().len(), seeded + 4);
        let (card, fresh) = cards.repository("acme", "widget", Show::ALL).await.unwrap();
        assert_eq!(card.subject, Subject::Repository(widget()));
        assert!(!fresh);
    }

    /// FR-SHARE-03, FR-SHARE-08: cards and badges ask GitHub for what they show once per
    /// `cache.ttl` together, and a card that needs less asks for less.
    #[tokio::test]
    async fn cards_and_badges_share_their_fetches() {
        let stub = github();
        let setup = Setup {
            every: Some(HOUR),
            ..Setup::fresh_for(Duration::ZERO)
        };
        let (cards, cache, _db) = cards_with(&stub, setup).await;
        let badges = Arc::new(Badges::new(cards.refresher.clone(), true));
        let cards = Arc::new(cards);
        view_repository_as(&cache, &signed_in(), "acme", "widget", true).await;
        let seeded = stub.urls().len();
        let (status, _, _) = card(&cards, "acme", "widget", "show=stars,forks").await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(stub.urls().len(), seeded + 1);
        for file in [
            "stars.svg",
            "commits.svg",
            "release.svg",
            "pulls.svg",
            "heartbeat.svg",
        ] {
            let names = ("acme".to_owned(), "widget".to_owned(), file.to_owned());
            let response =
                badge::repository(State(Some(badges.clone())), Path(names), RawQuery(None)).await;
            assert_eq!(response.status(), StatusCode::OK, "{file}");
        }
        let (status, _, _) = card(&cards, "acme", "widget", "").await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(stub.urls().len(), seeded + 4, "{:#?}", stub.urls());
    }

    /// FR-SHARE-03, FR-DATA-05: while GitHub fails, a card shows what it last had, as of the
    /// day of the oldest of it.
    #[tokio::test]
    async fn the_last_figures_are_shown_as_of_their_day_while_github_fails() {
        let down = Arc::new(AtomicBool::new(false));
        let stub = Stub::new({
            let down = down.clone();
            move |request| match down.load(Ordering::SeqCst) {
                true => answer(502, &[], ""),
                false => answers(request),
            }
        });
        let setup = Setup {
            every: Some(HOUR),
            ..Setup::fresh_for(Duration::from_secs(15 * 60))
        };
        let (cards, cache, db) = cards_with(&stub, setup).await;
        let cards = Arc::new(cards);
        view_repository_as(&cache, &signed_in(), "acme", "widget", true).await;
        // The repository was read two days ago, and its commit activity three.
        let ago = |days| ChronoUtc::now() - TimeDelta::days(days);
        for (key, days) in [("/repos/acme/widget", 2), ("%/stats/commit_activity", 3)] {
            cache_entry::Entity::update_many()
                .col_expr(cache_entry::Column::FetchedAt, Expr::value(ago(days)))
                .col_expr(cache_entry::Column::ExpiresAt, Expr::value(ago(days)))
                .filter(cache_entry::Column::ResourceKey.like(key))
                .exec(&db)
                .await
                .unwrap();
        }
        down.store(true, Ordering::SeqCst);
        let seeded = stub.urls().len();
        for _ in 0..3 {
            let (status, headers, _) = card(&cards, "acme", "widget", "format=png").await;
            assert_eq!(status, StatusCode::OK);
            assert_eq!(
                headers[header::CACHE_CONTROL],
                "public, max-age=60, stale-while-revalidate=86400"
            );
        }
        // The repository and its commit activity, once each.
        assert_eq!(stub.urls().len(), seeded + 2);
        let (card, fresh) = cards.repository("acme", "widget", Show::ALL).await.unwrap();
        assert_eq!(card.subject, Subject::Repository(widget()));
        assert_eq!(card.day, ago(3).format(DAY).to_string());
        assert!(!fresh);
    }

    /// FR-SHARE-03, FR-DATA-11.
    #[tokio::test]
    async fn the_reserve_holds_cards_back() {
        // Visitors' rate limit, which cards share, has less than a tenth left.
        let stub = Stub::new(|request| {
            let mut response = answers(request)?;
            let reset = (ChronoUtc::now().timestamp() + 3600).to_string();
            for (name, value) in [
                ("x-ratelimit-limit", "5000"),
                ("x-ratelimit-remaining", "100"),
                ("x-ratelimit-reset", &reset),
                ("x-ratelimit-resource", "core"),
            ] {
                response
                    .headers_mut()
                    .insert(name, HeaderValue::from_str(value).unwrap());
            }
            Ok(response)
        });
        let setup = Setup {
            every: Some(HOUR),
            ..Setup::fresh_for(Duration::ZERO)
        };
        let (cards, cache, _db) = cards_with(&stub, setup).await;
        let cards = Arc::new(cards);
        view_repository_as(&cache, &signed_in(), "acme", "widget", true).await;
        let seeded = stub.urls().len();
        // A card asks as a visitor does, so the repository's answer tells how much visitors
        // have left, and from then on, until the reset, cards show what the cache holds.
        let (status, headers, _) = card(&cards, "acme", "widget", "").await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(
            headers[header::CACHE_CONTROL],
            "public, max-age=60, stale-while-revalidate=86400"
        );
        assert_eq!(stub.urls().len(), seeded + 1);
        let (card, _) = cards.repository("acme", "widget", Show::ALL).await.unwrap();
        assert_eq!(card.subject, Subject::Repository(widget()));
    }

    /// FR-SHARE-03, FR-DATA-04: a repository made private since it was opened loses its card.
    #[tokio::test]
    async fn repositories_made_private_lose_their_card() {
        let private = Arc::new(AtomicBool::new(false));
        let stub = Stub::new({
            let private = private.clone();
            move |request| {
                let path = request.uri().path().to_ascii_lowercase();
                match (path.as_str(), private.load(Ordering::SeqCst)) {
                    ("/repos/acme/widget", true) => answer(
                        200,
                        &[],
                        r#"{"full_name": "Acme/Widget", "private": true,
                            "stargazers_count": 12345}"#,
                    ),
                    _ => answers(request),
                }
            }
        });
        let (cards, cache) = cards(&stub, Duration::ZERO).await;
        let cards = Arc::new(cards);
        view_repository_as(&cache, &signed_in(), "acme", "widget", true).await;
        private.store(true, Ordering::SeqCst);
        let (status, headers, _) = card(&cards, "acme", "widget", "").await;
        assert_eq!(status, StatusCode::NOT_FOUND);
        assert_eq!(headers[header::CACHE_CONTROL], "no-store");
    }

    #[tokio::test]
    async fn organizations_are_carded_with_their_public_repositories() {
        let stub = github();
        let (cards, cache) = cards(&stub, Duration::from_secs(15 * 60)).await;
        view_organization(&cache, "acme").await;
        let (card, fresh) = cards.organization("acme", Show::ALL).await.unwrap();
        assert!(fresh);
        assert_eq!(card.address, "buhtig.example.com/Acme");
        assert_eq!(
            card.subject,
            Subject::Organization(Organization {
                login: "Acme".to_owned(),
                name: Some("Acme Inc".to_owned()),
                description: Some("We make widgets.".to_owned()),
                repositories: Some(Count {
                    count: 3,
                    truncated: false,
                }),
                stars: Some(12444),
                forks: Some(11),
                language: Some("Rust".to_owned()),
                top: vec![("widget".to_owned(), 12345), ("gadget".to_owned(), 99)],
            })
        );
        assert_eq!(
            card.alt(),
            "Summary card of the GitHub organization Acme: 3 public repositories, 12,444 \
             stars in all, mostly in Rust, and most starred: widget, gadget."
        );
    }

    /// As the search box reads them, before it opens their dashboards.
    #[tokio::test]
    async fn organizations_are_carded_as_the_search_box_read_them() {
        let stub = github();
        let setup = Setup {
            every: None,
            ..Setup::fresh_for(Duration::from_secs(15 * 60))
        };
        let (cards, cache, _db) = cards_with(&stub, setup).await;
        let path = github::Path::new(["users", "plain"]).unwrap();
        cache.get(&visitor(), "/plain", &path).await.unwrap();
        let (card, _) = cards.organization("plain", Show::ALL).await.unwrap();
        assert_eq!(
            card.subject,
            Subject::Organization(Organization {
                login: "Plain".to_owned(),
                name: None,
                description: None,
                repositories: None,
                stars: None,
                forks: None,
                language: None,
                top: Vec::new(),
            })
        );
        assert_eq!(card.alt(), "Summary card of the GitHub organization Plain.");
    }

    #[tokio::test]
    async fn descriptions_the_fonts_cannot_draw_are_left_out() {
        let stub = github();
        let (cards, cache) = cards(&stub, Duration::from_secs(15 * 60)).await;
        view_repository(&cache, "acme", "faraway", false).await;
        let card = repository_card(cards.repository("acme", "faraway", Show::ALL).await);
        assert_eq!(card.description, None);
    }

    /// What Acme/Gizmo's card shows of all its figures: no release, which a comparison tells.
    fn gizmo() -> Repository {
        Repository {
            owner: "Acme".to_owned(),
            repo: "Gizmo".to_owned(),
            description: Some("Gizmos.".to_owned()),
            stars: Some(345),
            forks: Some(678),
            issues: Some(15),
            pulls: Some(5),
            release: None,
            unreleased: true,
            weeks: Some((0..52).map(|week| week % 3).collect()),
        }
    }

    /// The comparison at `path`, which must be one.
    fn compared(path: &str) -> Comparison<'_> {
        navigation::comparison_at(path).unwrap()
    }

    /// The card of the comparison of `sides`, such as `acme...globex`, that `query` asks for,
    /// as `/-/card/-/compare/{sides}` serves it.
    async fn comparison_card(
        cards: &Arc<Cards>,
        sides: &str,
        query: &str,
    ) -> (StatusCode, HeaderMap, Bytes) {
        let query = (!query.is_empty()).then(|| query.to_owned());
        let sides = Path(sides.to_owned());
        body(comparison(State(Some(cards.clone())), sides, RawQuery(query)).await).await
    }

    /// FR-SHARE-15: a comparison of repositories is carded from what the shared cache holds of
    /// both, with all that their own cards show, and what a comparison tells besides, and
    /// says both sides' figures in words, never which is better (FR-COMP-06).
    #[tokio::test]
    async fn comparisons_of_repositories_are_carded_from_the_shared_cache() {
        let stub = github();
        let (cards, cache) = cards(&stub, Duration::from_secs(15 * 60)).await;
        view_repository(&cache, "acme", "widget", true).await;
        view_repository(&cache, "acme", "gizmo", true).await;
        let read = stub.urls();
        let comparison = compared("/-/compare/acme/widget...acme/gizmo");
        let (card, fresh) = cards.comparison(&comparison).await.unwrap();
        assert!(fresh);
        assert_eq!(
            card.address,
            "buhtig.example.com/-/compare/Acme/Widget...Acme/Gizmo"
        );
        assert_eq!(card.day, today());
        assert_eq!(
            card.subject,
            Subject::Repositories(Box::new([widget(), gizmo()]))
        );
        let alt = card.alt();
        assert_eq!(
            alt,
            "Summary card of the GitHub repositories Acme/Widget and Acme/Gizmo, side by side. \
             Acme/Widget: 12,345 stars, 678 forks, 90 open issues, 10 open pull requests, \
             latest release v1.2.3 of 2 Nov 2026, and 101 commits in the last 52 weeks. \
             Acme/Gizmo: 345 stars, 678 forks, 15 open issues, 5 open pull requests, no \
             releases yet, and 51 commits in the last 52 weeks."
        );
        for word in [
            "better", "winner", "leader", "more", "fewer", "ahead", "behind",
        ] {
            assert!(!alt.contains(word), "{word}: {alt}");
        }
        // The other way round, the other side is first.
        let comparison = compared("/-/compare/acme/gizmo...acme/widget");
        let (card, _) = cards.comparison(&comparison).await.unwrap();
        assert_eq!(
            card.subject,
            Subject::Repositories(Box::new([gizmo(), widget()]))
        );
        assert_eq!(stub.urls(), read);
    }

    /// FR-SHARE-15: a comparison of organizations shows their total forks too, which their
    /// own cards do not, from the lists those read.
    #[tokio::test]
    async fn comparisons_of_organizations_are_carded_with_their_forks() {
        let stub = github();
        let (cards, cache) = cards(&stub, Duration::from_secs(15 * 60)).await;
        view_organization(&cache, "acme").await;
        view_organization(&cache, "globex").await;
        let read = stub.urls();
        let comparison = compared("/-/compare/acme...globex");
        let (card, fresh) = cards.comparison(&comparison).await.unwrap();
        assert!(fresh);
        assert_eq!(card.address, "buhtig.example.com/-/compare/Acme...Globex");
        let Subject::Organizations(sides) = &card.subject else {
            panic!("not a comparison of organizations: {:?}", card.subject);
        };
        let [acme, globex] = &**sides;
        assert_eq!((acme.stars, acme.forks), (Some(12444), Some(11)));
        assert_eq!(
            (globex.repositories.as_ref(), globex.forks),
            (
                Some(&Count {
                    count: 2,
                    truncated: false
                }),
                Some(678)
            )
        );
        assert_eq!(globex.language.as_deref(), Some("Go"));
        assert_eq!(
            card.alt(),
            "Summary card of the GitHub organizations Acme and Globex, side by side. Acme: 3 \
             public repositories, 12,444 stars in all, 11 forks in all, and mostly in Rust. \
             Globex: 2 public repositories, 500 stars in all, 678 forks in all, and mostly in Go."
        );
        assert_eq!(stub.urls(), read);
    }

    /// FR-SHARE-15, FR-SHARE-03: a comparison has a card only if both sides have one, and
    /// asking for one with a side that has none costs GitHub nothing, for the other side too,
    /// however old what the cache holds of it.
    #[tokio::test]
    async fn comparisons_have_no_card_unless_both_sides_have_one() {
        let stub = github();
        let (stale, cache) = cards(&stub, Duration::ZERO).await;
        view_repository(&cache, "acme", "widget", true).await;
        view_organization(&cache, "acme").await;
        let path = github::Path::new(["users", "octocat"]).unwrap();
        cache.get(&visitor(), "/octocat", &path).await.unwrap();
        let read = stub.urls();
        for path in [
            // Never opened here.
            "/-/compare/acme/widget...acme/plain",
            "/-/compare/acme/plain...acme/widget",
            "/-/compare/acme...globex",
            // A user has no dashboard (FR-SRCH-06).
            "/-/compare/acme...octocat",
            "/-/compare/octocat...acme",
        ] {
            assert_eq!(stale.comparison(&compared(path)).await, None, "{path}");
        }
        assert_eq!(stub.urls(), read);

        // Both sides turn out to be one, as when a repository was renamed into the other.
        let (fresh, cache) = cards(&stub, Duration::from_secs(15 * 60)).await;
        view_repository(&cache, "acme", "widget", true).await;
        view_repository(&cache, "acme", "gadget", true).await;
        let comparison = compared("/-/compare/acme/gadget...acme/widget");
        assert_eq!(fresh.comparison(&comparison).await, None);
    }

    /// FR-SHARE-15, FR-SHARE-03: a comparison's card asks GitHub for what its sides show once
    /// per `cache.ttl`, as their own cards do, and shares those fetches with them.
    #[tokio::test]
    async fn comparison_cards_share_their_sides_fetches() {
        let stub = github();
        let setup = Setup {
            every: Some(HOUR),
            ..Setup::fresh_for(Duration::ZERO)
        };
        let (cards, cache, _db) = cards_with(&stub, setup).await;
        let cards = Arc::new(cards);
        view_repository_as(&cache, &signed_in(), "acme", "widget", true).await;
        view_repository_as(&cache, &signed_in(), "acme", "gizmo", true).await;
        let seeded = stub.urls().len();
        let sides = "acme/widget...acme/gizmo";
        let (status, headers, _) = comparison_card(&cards, sides, "").await;
        assert_eq!(status, StatusCode::OK);
        // All that it shows was just asked for.
        assert_eq!(
            headers[header::CACHE_CONTROL],
            "public, max-age=300, stale-while-revalidate=86400"
        );
        // Each side's repository, pull requests, latest release and commit activity.
        assert_eq!(stub.urls().len(), seeded + 8, "{:#?}", stub.urls());
        for query in ["theme=dark", "format=png"] {
            let (status, _, _) = comparison_card(&cards, sides, query).await;
            assert_eq!(status, StatusCode::OK, "{query}");
        }
        for repo in ["widget", "gizmo"] {
            let (status, _, _) = card(&cards, "acme", repo, "").await;
            assert_eq!(status, StatusCode::OK, "{repo}");
        }
        assert_eq!(stub.urls().len(), seeded + 8);
    }

    /// FR-SHARE-15, FR-SHARE-04, FR-COMP-03: a comparison's card is 1200 by 630, as an SVG or
    /// a PNG, in any theme, with its text as outlines and the second side's line dashed.
    #[tokio::test]
    async fn comparison_cards_are_drawn_large_in_any_theme() {
        let stub = github();
        let (cards, cache) = cards(&stub, Duration::from_secs(15 * 60)).await;
        let cards = Arc::new(cards);
        view_repository(&cache, "acme", "widget", true).await;
        view_repository(&cache, "acme", "gizmo", true).await;
        view_organization(&cache, "acme").await;
        view_organization(&cache, "globex").await;
        let comparison = compared("/-/compare/acme/widget...acme/gizmo");
        let alt = cards.comparison(&comparison).await.unwrap().0.alt();
        let (status, headers, svg) = comparison_card(&cards, "acme/widget...acme/gizmo", "").await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(headers[header::CONTENT_TYPE], "image/svg+xml");
        assert!(!headers.contains_key(header::CONTENT_SECURITY_POLICY));
        let svg = String::from_utf8(svg.to_vec()).unwrap();
        assert!(svg.contains("width=\"1200\" height=\"630\""), "{svg}");
        assert!(
            svg.contains(&format!("<title>{}</title>", escape(&alt))),
            "{svg}"
        );
        assert!(!svg.contains("<text") && !svg.contains("<style"), "{svg}");
        // The second side's key, and its line on the chart.
        assert_eq!(svg.matches("stroke-dasharray").count(), 2, "{svg}");

        for (sides, query, background) in [
            ("acme/widget...acme/gizmo", "format=png", [255, 255, 255]),
            (
                "acme/widget...acme/gizmo",
                "format=png&theme=dark",
                [13, 17, 23],
            ),
            ("acme...globex", "format=png&theme=dark", [13, 17, 23]),
            (
                "acme...globex",
                "format=png&bg=0d1117&fg=e6edf3&accent=2f81f7",
                [13, 17, 23],
            ),
        ] {
            let (status, headers, png) = comparison_card(&cards, sides, query).await;
            assert_eq!(status, StatusCode::OK, "{sides}?{query}");
            assert_eq!(headers[header::CONTENT_TYPE], "image/png");
            let png = Pixmap::decode_png(&png).unwrap();
            assert_eq!((png.width(), png.height()), (1200, 630));
            let pixel = png.pixel(8, 8).unwrap();
            assert_eq!(
                [pixel.red(), pixel.green(), pixel.blue()],
                background,
                "{sides}?{query}"
            );
        }
        // Organizations have no chart.
        let (_, _, svg) = comparison_card(&cards, "acme...globex", "").await;
        let svg = String::from_utf8(svg.to_vec()).unwrap();
        assert_eq!(svg.matches("stroke-dasharray").count(), 1, "{svg}");
    }

    /// FR-SHARE-15: a comparison's card comes large, still and with all its figures alone, of
    /// a comparison's path alone, and there is none in private mode.
    #[tokio::test]
    async fn comparison_cards_that_name_nothing_are_bad_requests() {
        let stub = github();
        let (cards, cache) = cards(&stub, Duration::from_secs(15 * 60)).await;
        let cards = Arc::new(cards);
        view_organization(&cache, "acme").await;
        view_organization(&cache, "globex").await;
        let read = stub.urls();
        for query in [
            "layout=compact",
            "animate=1",
            "show=stars",
            "show=",
            "theme=sepia",
            "format=gif",
            "bg=ffffff&fg=777777",
        ] {
            let (status, _, _) = comparison_card(&cards, "acme...globex", query).await;
            assert_eq!(status, StatusCode::BAD_REQUEST, "{query}");
        }
        let query = "layout=large&animate=0&theme=contrast-dark&format=png&v=2";
        let (status, _, _) = comparison_card(&cards, "acme...globex", query).await;
        assert_eq!(status, StatusCode::OK);
        for sides in [
            "acme",
            "acme...",
            "acme...acme",
            "Acme...acme",
            "acme...globex/",
            "acme/widget...acme",
            "acme/widget...acme/widget",
            "-acme...globex",
            "acme..globex",
        ] {
            let (status, _, _) = comparison_card(&cards, sides, "").await;
            assert_eq!(status, StatusCode::BAD_REQUEST, "{sides}");
        }
        let (status, headers, _) = comparison_card(&cards, "acme...initech", "").await;
        assert_eq!(status, StatusCode::NOT_FOUND);
        assert_eq!(headers[header::CACHE_CONTROL], "no-store");
        let private = comparison(
            State(None),
            Path("acme...globex".to_owned()),
            RawQuery(None),
        )
        .await;
        assert_eq!(private.status(), StatusCode::NOT_FOUND);
        assert_eq!(stub.urls(), read);
    }

    /// Reads what a visitor's Highlights of the repository at `/{owner}/{repo}` read besides
    /// what its dashboard does, into the shared cache: its releases and its punch card.
    async fn view_repository_highlights(cache: &Cache, owner: &str, repo: &str) {
        let dashboard = format!("/{owner}/{repo}");
        let path = github::Path::new(["repos", owner, repo]).unwrap();
        let crate::cache::Outcome::Data(data) =
            cache.get(&visitor(), &dashboard, &path).await.unwrap()
        else {
            panic!("no repository");
        };
        let name = data.data["full_name"].as_str().unwrap().to_owned();
        cache
            .get_list_of(
                &visitor(),
                &dashboard,
                &repositories::releases_path(&name),
                repositories::RELEASE_PAGE,
                &repositories::RELEASE_FIELDS,
            )
            .await
            .unwrap();
        let punch_card = repositories::punch_card_path(&name);
        cache
            .get(&visitor(), &dashboard, &punch_card)
            .await
            .unwrap();
    }

    /// Reads the commit activity of each of the repositories `compared`, as `owner/repo`,
    /// as a visitor's Highlights of the organization `org` read them.
    async fn view_compared(cache: &Cache, org: &str, compared: &[&str]) {
        for name in compared {
            let activity = repositories::activity(name);
            cache
                .get(&visitor(), &format!("/{org}"), &activity)
                .await
                .unwrap();
        }
    }

    /// The card of the Highlights at `path`, such as `/owner/repo/pulse`, that `query` asks
    /// for, as `/-/card{path}` serves it.
    async fn highlights_card(
        cards: &Arc<Cards>,
        path: &str,
        query: &str,
    ) -> (StatusCode, HeaderMap, Bytes) {
        let query = (!query.is_empty()).then(|| query.to_owned());
        let segments: Vec<&str> = path[1..].split('/').collect();
        let response = match segments.as_slice() {
            ["orgs", org, "insights"] => {
                let org = Path((*org).to_owned());
                organization_highlights(State(Some(cards.clone())), org, RawQuery(query)).await
            }
            [owner, repo, "pulse"] => {
                let names = Path(((*owner).to_owned(), (*repo).to_owned()));
                repository_highlights(State(Some(cards.clone())), names, RawQuery(query)).await
            }
            _ => panic!("no Highlights at {path}"),
        };
        body(response).await
    }

    /// What the card of the Highlights of `dashboard` shows of a repository's.
    async fn repository_year(
        cards: &Cards,
        dashboard: &Dashboard<'_>,
    ) -> highlights::RepositoryHighlights {
        match cards
            .highlights(dashboard)
            .await
            .map(|(card, _)| card.subject)
        {
            Some(Subject::RepositoryHighlights(year)) => *year,
            other => panic!("not a repository's Highlights: {other:?}"),
        }
    }

    /// FR-SHARE-16: a repository's Highlights are carded from what the shared cache holds of
    /// what their tab reads, by the functions that tell the tab, and never cost GitHub
    /// anything. What the cache does not hold is left out.
    #[tokio::test]
    async fn highlights_of_repositories_are_carded_from_the_shared_cache() {
        let stub = github();
        let (cards, cache) = cards(&stub, Duration::from_secs(15 * 60)).await;
        let cards = Arc::new(cards);
        let widget = Dashboard::Repository {
            owner: "acme",
            repo: "widget",
        };
        // Its dashboard was opened, but not its Highlights: what its commit activity tells.
        view_repository(&cache, "acme", "widget", true).await;
        let read = stub.urls();
        let (card, fresh) = cards.highlights(&widget).await.unwrap();
        assert!(fresh);
        assert_eq!(card.address, "buhtig.example.com/Acme/Widget/pulse");
        assert_eq!(card.day, today());
        let year = repository_year(&cards, &widget).await;
        let expected = highlights::RepositoryHighlights {
            owner: "Acme".to_owned(),
            repo: "Widget".to_owned(),
            period: highlights::Period {
                from: "3 Nov 2024".to_owned(),
                to: "1 Nov 2025".to_owned(),
            },
            commits: 101,
            active_weeks: 41,
            weeks: (0..52).map(|week| week % 5).collect(),
            busiest_week: Some(highlights::Busiest {
                day: "12 Oct 2025".to_owned(),
                commits: 4,
            }),
            busiest_day: Some((1, 101)),
            streak: Some(highlights::Streak {
                weeks: 4,
                from: "21 Sep 2025".to_owned(),
                to: "12 Oct 2025".to_owned(),
            }),
            releases: None,
            peak: None,
        };
        assert_eq!(year, expected);
        // Its Highlights were opened: their releases and punch card too.
        view_repository_highlights(&cache, "acme", "widget").await;
        let read_too = stub.urls();
        assert!(read_too.len() > read.len());
        let year = repository_year(&cards, &widget).await;
        let releases = highlights::Releases {
            count: 2,
            prereleases: 1,
            more: false,
            latest: Some("v1.2.3".to_owned()),
        };
        let peak = highlights::Peak { day: 3, hour: 14 };
        assert_eq!(year.releases, Some(releases));
        assert_eq!(year.peak, Some(peak));
        let (status, headers, svg) = highlights_card(&cards, "/acme/widget/pulse", "").await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(headers[header::CONTENT_TYPE], "image/svg+xml");
        assert_eq!(
            headers[header::CACHE_CONTROL],
            "public, max-age=300, stale-while-revalidate=86400"
        );
        let svg = String::from_utf8(svg.to_vec()).unwrap();
        let said = "Summary card of the Highlights of the GitHub repository Acme/Widget, from 3 \
                    Nov 2024 to 1 Nov 2025: 101 commits, in 41 of 52 weeks; the busiest week \
                    that of 12 Oct 2025, with 4 commits; the busiest day of the week Monday";
        assert!(svg.contains(&escape(said)), "{svg}");
        assert!(
            svg.contains(
                "2 releases, including 1 pre-release, the latest v1.2.3; the peak hour \
                          Wednesday, 14:00–15:00"
            ),
            "{svg}"
        );
        assert_eq!(stub.urls(), read_too);
    }

    /// FR-SHARE-16: the card of Highlights names no account, though the shared cache holds
    /// their top committers.
    #[tokio::test]
    async fn highlights_cards_name_no_account() {
        let stub = github();
        let (cards, cache) = cards(&stub, Duration::from_secs(15 * 60)).await;
        let cards = Arc::new(cards);
        view_repository(&cache, "acme", "widget", true).await;
        view_repository_highlights(&cache, "acme", "widget").await;
        let contributors = github::Path::new(["repos", "Acme", "Widget", "stats", "contributors"]);
        cache
            .get(&visitor(), "/acme/widget", &contributors.unwrap())
            .await
            .unwrap();
        for query in ["", "layout=portrait"] {
            let (status, _, svg) = highlights_card(&cards, "/acme/widget/pulse", query).await;
            assert_eq!(status, StatusCode::OK);
            let svg = String::from_utf8(svg.to_vec()).unwrap();
            assert!(!svg.contains("alice"), "{svg}");
        }
    }

    /// FR-SHARE-16: Highlights are carded only while the shared cache holds what they need
    /// fresh, and their card never asks GitHub, even when cards may.
    #[tokio::test]
    async fn highlights_cards_never_ask_github() {
        let stub = github();
        let (cards, cache, db) =
            cards_with(&stub, Setup::fresh_for(Duration::from_secs(15 * 60))).await;
        let cards = Arc::new(cards);
        // Never opened.
        let (status, headers, _) = highlights_card(&cards, "/acme/widget/pulse", "").await;
        assert_eq!(status, StatusCode::NOT_FOUND);
        assert_eq!(headers[header::CACHE_CONTROL], "no-store");
        assert!(stub.urls().is_empty());
        view_repository(&cache, "acme", "widget", true).await;
        view_repository_highlights(&cache, "acme", "widget").await;
        let (status, _, _) = highlights_card(&cards, "/acme/widget/pulse", "").await;
        assert_eq!(status, StatusCode::OK);
        // Its punch card is no longer fresh: the card leaves its peak hour out.
        let ago = ChronoUtc::now() - TimeDelta::days(2);
        let backdate = async |key: &str| {
            cache_entry::Entity::update_many()
                .col_expr(cache_entry::Column::FetchedAt, Expr::value(ago))
                .col_expr(cache_entry::Column::ExpiresAt, Expr::value(ago))
                .filter(cache_entry::Column::ResourceKey.like(key))
                .exec(&db)
                .await
                .unwrap();
        };
        backdate("%/stats/punch_card").await;
        let widget = Dashboard::Repository {
            owner: "acme",
            repo: "widget",
        };
        let year = repository_year(&cards, &widget).await;
        assert_eq!(year.peak, None);
        assert!(year.releases.is_some());
        // Nor its commit activity: there is no card, and still no question to GitHub.
        backdate("%/stats/commit_activity").await;
        let read = stub.urls();
        let (status, _, _) = highlights_card(&cards, "/acme/widget/pulse", "format=png").await;
        assert_eq!(status, StatusCode::NOT_FOUND);
        assert!(cards.highlights(&widget).await.is_none());
        assert_eq!(stub.urls(), read);
        // Nor what is only in a PAT user's cache.
        let gizmo = Dashboard::Repository {
            owner: "acme",
            repo: "gizmo",
        };
        let token_user = Viewer::TokenUser {
            user_id: 1,
            credential_id: 1,
            pat: Secret::new("ghp_alice".to_owned()),
            sign_in: Secret::new("gho_alice".to_owned()),
        };
        view_repository_as(&cache, &token_user, "acme", "gizmo", true).await;
        assert!(cards.highlights(&gizmo).await.is_none());
    }

    /// FR-SHARE-16, FR-DATA-04: a repository made private loses the card of its Highlights
    /// once anyone's dashboard reads it again, though its commit activity is still fresh.
    #[tokio::test]
    async fn highlights_of_repositories_made_private_lose_their_card() {
        let private = Arc::new(AtomicBool::new(false));
        let stub = Stub::new({
            let private = private.clone();
            move |request| {
                let path = request.uri().path().to_ascii_lowercase();
                match (path.as_str(), private.load(Ordering::SeqCst)) {
                    ("/repos/acme/widget", true) => {
                        answer(200, &[], r#"{"full_name": "Acme/Widget", "private": true}"#)
                    }
                    _ => answers(request),
                }
            }
        });
        let (cards, cache, db) =
            cards_with(&stub, Setup::fresh_for(Duration::from_secs(15 * 60))).await;
        let cards = Arc::new(cards);
        view_repository(&cache, "acme", "widget", true).await;
        let (status, _, _) = highlights_card(&cards, "/acme/widget/pulse", "").await;
        assert_eq!(status, StatusCode::OK);
        private.store(true, Ordering::SeqCst);
        let ago = ChronoUtc::now() - TimeDelta::minutes(20);
        cache_entry::Entity::update_many()
            .col_expr(cache_entry::Column::ExpiresAt, Expr::value(ago))
            .filter(cache_entry::Column::ResourceKey.like("/repos/acme/widget"))
            .exec(&db)
            .await
            .unwrap();
        let path = github::Path::new(["repos", "acme", "widget"]).unwrap();
        let read = cache.get(&visitor(), "/acme/widget", &path).await;
        assert!(
            matches!(
                read,
                Err(crate::cache::Error::GitHub(github::Error::NotFound))
            ),
            "{read:?}"
        );
        let (status, headers, _) = highlights_card(&cards, "/acme/widget/pulse", "").await;
        assert_eq!(status, StatusCode::NOT_FOUND);
        assert_eq!(headers[header::CACHE_CONTROL], "no-store");
    }

    /// FR-SHARE-16, FR-HIGH-08: an organization's Highlights need the commit activity of
    /// every repository that they compare, as their tab waits for all.
    #[tokio::test]
    async fn organization_highlights_need_every_compared_repository() {
        let stub = github();
        let (cards, cache) = cards(&stub, Duration::from_secs(15 * 60)).await;
        let cards = Arc::new(cards);
        let hooli = Dashboard::Organization { org: "hooli" };
        view_organization(&cache, "hooli").await;
        view_compared(&cache, "hooli", &["Hooli/search"]).await;
        assert!(cards.highlights(&hooli).await.is_none());
        view_compared(&cache, "hooli", &["Hooli/mail"]).await;
        let read = stub.urls();
        let (card, fresh) = cards.highlights(&hooli).await.unwrap();
        assert!(fresh);
        assert_eq!(card.address, "buhtig.example.com/orgs/Hooli/insights");
        let Subject::OrganizationHighlights(year) = card.subject else {
            panic!("not an organization's Highlights");
        };
        assert_eq!(
            (year.login.as_str(), year.name.as_deref()),
            ("Hooli", Some("Hooli XYZ"))
        );
        // The archived repository is not compared.
        assert_eq!((year.commits, year.compared, year.of), (104 + 52, 2, 2));
        let names: Vec<&str> = year
            .most_active
            .iter()
            .map(|active| active.name.as_str())
            .collect();
        assert_eq!(names, ["search", "mail"]);
        let grown = highlights::Grown {
            name: "search".to_owned(),
            before: 26,
            after: 78,
        };
        assert_eq!(year.fastest_growing, [grown]);
        assert_eq!(year.created, 1);
        assert_eq!(year.busiest_week.map(|week| week.commits), Some(4));
        for query in ["", "layout=portrait&format=png&theme=dark"] {
            let (status, _, _) = highlights_card(&cards, "/orgs/hooli/insights", query).await;
            assert_eq!(status, StatusCode::OK, "{query}");
        }
        assert_eq!(stub.urls(), read);
    }

    /// FR-SHARE-16: Highlights come large, 1200 by 630 pixels, or in portrait, 1080 by 1920,
    /// as SVGs or PNGs, in any theme.
    #[tokio::test]
    async fn highlights_cards_come_large_or_in_portrait() {
        let stub = github();
        let (cards, cache) = cards(&stub, Duration::from_secs(15 * 60)).await;
        let cards = Arc::new(cards);
        view_repository(&cache, "acme", "widget", true).await;
        for (query, width, height) in [
            ("", 1200, 630),
            ("layout=large", 1200, 630),
            ("layout=portrait", 1080, 1920),
        ] {
            let (status, _, svg) = highlights_card(&cards, "/acme/widget/pulse", query).await;
            assert_eq!(status, StatusCode::OK, "{query}");
            let svg = String::from_utf8(svg.to_vec()).unwrap();
            let size = format!("width=\"{width}\" height=\"{height}\"");
            assert!(svg.contains(&size), "{svg}");
            let query = format!("{query}&format=png&theme=glass-dark");
            let (status, headers, png) =
                highlights_card(&cards, "/acme/widget/pulse", &query).await;
            assert_eq!(status, StatusCode::OK, "{query}");
            assert_eq!(headers[header::CONTENT_TYPE], "image/png");
            let png = Pixmap::decode_png(&png).unwrap();
            assert_eq!((png.width(), png.height()), (width, height));
        }
    }

    /// FR-SHARE-16: Highlights come in no compact layout, of no choice of figures, and with
    /// no entrance, and no other card comes in portrait.
    #[tokio::test]
    async fn highlights_cards_that_name_nothing_are_bad_requests() {
        let stub = github();
        let (cards, cache) = cards(&stub, Duration::from_secs(15 * 60)).await;
        let cards = Arc::new(cards);
        view_repository(&cache, "acme", "widget", true).await;
        view_organization(&cache, "acme").await;
        view_organization(&cache, "globex").await;
        let read = stub.urls();
        for query in [
            "layout=compact",
            "layout=wide",
            "animate=1",
            "show=stars",
            "show=",
            "theme=sepia",
            "format=gif",
            "bg=ffffff&fg=777777",
        ] {
            for path in ["/acme/widget/pulse", "/orgs/acme/insights"] {
                let (status, _, _) = highlights_card(&cards, path, query).await;
                assert_eq!(status, StatusCode::BAD_REQUEST, "{path}?{query}");
            }
        }
        let query = "layout=portrait&animate=0&theme=contrast-dark&format=png&v=2";
        let (status, _, _) = highlights_card(&cards, "/acme/widget/pulse", query).await;
        assert_eq!(status, StatusCode::OK);
        for path in [
            "/-acme/widget/pulse",
            "/acme/wid get/pulse",
            "/orgs/-acme/insights",
        ] {
            let (status, _, _) = highlights_card(&cards, path, "").await;
            assert_eq!(status, StatusCode::BAD_REQUEST, "{path}");
        }
        let (status, _, _) = card(&cards, "acme", "widget", "layout=portrait").await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
        let response = organization(
            State(Some(cards.clone())),
            Path("acme".to_owned()),
            RawQuery(Some("layout=portrait".to_owned())),
        )
        .await;
        assert_eq!(response.status(), StatusCode::BAD_REQUEST);
        let (status, _, _) = comparison_card(&cards, "acme...globex", "layout=portrait").await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
        let private = repository_highlights(
            State(None),
            Path(("acme".to_owned(), "widget".to_owned())),
            RawQuery(None),
        )
        .await;
        assert_eq!(private.status(), StatusCode::NOT_FOUND);
        let private =
            organization_highlights(State(None), Path("acme".to_owned()), RawQuery(None)).await;
        assert_eq!(private.status(), StatusCode::NOT_FOUND);
        assert_eq!(stub.urls(), read);
    }

    /// A stub GitHub with what that of [`github`] has, and besides, a repository, Acme/Party,
    /// and an organization, Party, that both turned 10 three days ago, the repository with
    /// 100 releases, the 100th published yesterday.
    fn party() -> Arc<Stub> {
        Stub::new(|request| {
            let now = ChronoUtc::now();
            let created = (now - TimeDelta::days(3))
                .checked_sub_months(Months::new(120))
                .unwrap()
                .to_rfc3339();
            match request.uri().path().to_ascii_lowercase().as_str() {
                "/repos/acme/party" => answer(
                    200,
                    &[],
                    &format!(
                        r#"{{"full_name": "Acme/Party", "private": false,
                             "created_at": "{created}", "stargazers_count": 1001,
                             "forks_count": 3}}"#
                    ),
                ),
                "/repos/acme/party/releases" => {
                    let releases: Vec<String> = (0..100)
                        .map(|newer| {
                            let published = (now - TimeDelta::days(1 + newer)).to_rfc3339();
                            format!(
                                r#"{{"tag_name": "v1.{}", "draft": false,
                                     "published_at": "{published}"}}"#,
                                99 - newer
                            )
                        })
                        .collect();
                    answer(200, &[], &format!("[{}]", releases.join(",")))
                }
                "/orgs/party" => answer(
                    200,
                    &[],
                    &format!(
                        r#"{{"login": "Party", "type": "Organization", "name": "Party People",
                             "created_at": "{created}"}}"#
                    ),
                ),
                "/orgs/party/repos" => answer(200, &[], "[]"),
                _ => answers(request),
            }
        })
    }

    /// Reads the releases that a visitor's dashboard of Acme/Party reads, into the shared
    /// cache.
    async fn view_releases(cache: &Cache) {
        cache
            .get_list_of(
                &visitor(),
                "/acme/party",
                &repositories::releases_path("Acme/Party"),
                repositories::RELEASE_PAGE,
                &repositories::RELEASE_FIELDS,
            )
            .await
            .unwrap();
    }

    /// Keeps with the entries whose keys are `like` that `figure` passed `round` at `at`, as a
    /// fetch would have.
    async fn pass(db: &DatabaseConnection, like: &str, figure: &str, round: u64, at: DateTimeUtc) {
        let passed = serde_json::json!({ figure: { "round": round, "at": at.to_rfc3339() } });
        cache_entry::Entity::update_many()
            .col_expr(cache_entry::Column::Passed, Expr::value(passed))
            .filter(cache_entry::Column::ResourceKey.like(like))
            .exec(db)
            .await
            .unwrap();
    }

    /// The milestone that the card of `dashboard` celebrates now, if it has one.
    async fn milestone_of(cards: &Cards, dashboard: &Dashboard<'_>) -> Option<Milestone> {
        let card = cards.milestone(dashboard, ChronoUtc::now()).await;
        match card.map(|(card, _)| card.subject) {
            Some(Subject::RepositoryMilestone(milestone)) => Some(milestone.milestone),
            Some(Subject::OrganizationMilestone(milestone)) => Some(milestone.milestone),
            None => None,
            Some(other) => panic!("not a milestone card: {other:?}"),
        }
    }

    /// The milestone card of the dashboard at `/{path}` that `query` asks for, as
    /// `/-/card/-/milestone/{path}` serves it.
    async fn milestone_card(
        cards: &Arc<Cards>,
        path: &str,
        query: &str,
    ) -> (StatusCode, HeaderMap, Bytes) {
        let query = (!query.is_empty()).then(|| query.to_owned());
        let response = match path.split_once('/') {
            Some((owner, repo)) => {
                let names = Path((owner.to_owned(), repo.to_owned()));
                repository_milestone(State(Some(cards.clone())), names, RawQuery(query)).await
            }
            None => {
                let org = Path(path.to_owned());
                organization_milestone(State(Some(cards.clone())), org, RawQuery(query)).await
            }
        };
        body(response).await
    }

    /// FR-SHARE-17: a repository's milestone card celebrates the latest of its recent
    /// milestones, from what the shared cache holds, however old, and never asks GitHub.
    #[tokio::test]
    async fn milestones_are_carded_from_the_shared_cache_alone() {
        let stub = party();
        let (cards, cache, db) =
            cards_with(&stub, Setup::fresh_for(Duration::from_secs(15 * 60))).await;
        let cards = Arc::new(cards);
        let party = Dashboard::Repository {
            owner: "acme",
            repo: "party",
        };
        // Never opened.
        let (status, headers, _) = milestone_card(&cards, "acme/party", "").await;
        assert_eq!(status, StatusCode::NOT_FOUND);
        assert_eq!(headers[header::CACHE_CONTROL], "no-store");
        assert!(stub.urls().is_empty());

        // Opened, but not its releases: its anniversary.
        view_repository(&cache, "acme", "party", false).await;
        let today = ChronoUtc::now().date_naive();
        let anniversary = milestone_of(&cards, &party).await.unwrap();
        assert_eq!(anniversary.kind, Kind::Anniversary { years: 10 });
        assert!(anniversary.day < today);
        // With its releases: its 100th, published since.
        view_releases(&cache).await;
        let release = milestone_of(&cards, &party).await.unwrap();
        let tag = "v1.99".to_owned();
        assert_eq!(release.kind, Kind::Release { number: 100, tag });
        assert_eq!(release.day, today - Days::new(1));
        // Its stars passed 1,000 today, as a fetch kept it: that, which is the latest, however
        // old what is held.
        pass(&db, "/repos/acme/party", "stars", 1000, ChronoUtc::now()).await;
        let ago = ChronoUtc::now() - TimeDelta::days(2);
        cache_entry::Entity::update_many()
            .col_expr(cache_entry::Column::FetchedAt, Expr::value(ago))
            .col_expr(cache_entry::Column::ExpiresAt, Expr::value(ago))
            .exec(&db)
            .await
            .unwrap();
        let read = stub.urls();
        let stars = milestone_of(&cards, &party).await.unwrap();
        let figure = Figure::Stars;
        assert_eq!(
            stars.kind,
            Kind::Passed {
                figure,
                round: 1000
            }
        );

        let (status, headers, image) = milestone_card(&cards, "acme/party", "format=png").await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(headers[header::CONTENT_TYPE], "image/png");
        assert_eq!(
            headers[header::CACHE_CONTROL],
            "public, max-age=300, stale-while-revalidate=86400"
        );
        assert!(image.starts_with(b"\x89PNG"));
        let pixmap = Pixmap::decode_png(&image).unwrap();
        assert_eq!((pixmap.width(), pixmap.height()), (WIDTH, HEIGHT));
        let (status, _, svg) = milestone_card(&cards, "acme/party", "theme=dark").await;
        assert_eq!(status, StatusCode::OK);
        let svg = String::from_utf8(svg.to_vec()).unwrap();
        let alt = format!(
            "Milestone card of the GitHub repository Acme/Party: 1,000 stars, passed on {}.",
            today.format(DAY)
        );
        assert!(svg.contains(&format!("<title>{alt}</title>")), "{svg}");
        assert_eq!(stub.urls(), read);

        // A repository with no recent milestone has no card.
        view_repository(&cache, "acme", "widget", true).await;
        let widget = Dashboard::Repository {
            owner: "acme",
            repo: "widget",
        };
        assert_eq!(milestone_of(&cards, &widget).await, None);
        let (status, _, _) = milestone_card(&cards, "acme/widget", "").await;
        assert_eq!(status, StatusCode::NOT_FOUND);
        // Nor has one that only a PAT user's cache holds.
        let token_user = Viewer::TokenUser {
            user_id: 1,
            credential_id: 1,
            pat: Secret::new("ghp_alice".to_owned()),
            sign_in: Secret::new("gho_alice".to_owned()),
        };
        let (cards, cache) = self::cards(&stub, Duration::from_secs(15 * 60)).await;
        view_repository_as(&cache, &token_user, "acme", "party", false).await;
        assert_eq!(milestone_of(&cards, &party).await, None);
    }

    /// FR-SHARE-17: an organization's milestone card celebrates its anniversary, or the round
    /// numbers that its repositories and their stars passed, the latest first.
    #[tokio::test]
    async fn organization_milestones_are_carded() {
        let stub = party();
        let (cards, cache, db) =
            cards_with(&stub, Setup::fresh_for(Duration::from_secs(15 * 60))).await;
        let cards = Arc::new(cards);
        let party = Dashboard::Organization { org: "party" };
        view_organization(&cache, "party").await;
        let anniversary = milestone_of(&cards, &party).await.unwrap();
        assert_eq!(anniversary.kind, Kind::Anniversary { years: 10 });
        let (status, _, svg) = milestone_card(&cards, "party", "").await;
        assert_eq!(status, StatusCode::OK);
        let svg = String::from_utf8(svg.to_vec()).unwrap();
        let alt = format!(
            "Milestone card of the GitHub organization Party: 10 years on GitHub, on {}.",
            anniversary.day.format(DAY)
        );
        assert!(svg.contains(&format!("<title>{alt}</title>")), "{svg}");

        pass(
            &db,
            "/orgs/Party/repos%",
            "repositories",
            100,
            ChronoUtc::now(),
        )
        .await;
        let passed = milestone_of(&cards, &party).await.unwrap();
        let figure = Figure::Repositories;
        assert_eq!(passed.kind, Kind::Passed { figure, round: 100 });
        // Long ago, it is no longer recent.
        let long_ago = ChronoUtc::now() - TimeDelta::days(40);
        pass(&db, "/orgs/Party/repos%", "stars", 10_000, long_ago).await;
        assert_eq!(milestone_of(&cards, &party).await, Some(anniversary));

        // Acme was never seen to turn any age.
        view_organization(&cache, "acme").await;
        let (status, _, _) = milestone_card(&cards, "acme", "").await;
        assert_eq!(status, StatusCode::NOT_FOUND);
    }

    #[tokio::test]
    async fn milestone_cards_that_name_nothing_are_bad_requests() {
        let stub = party();
        let (cards, cache) = cards(&stub, Duration::from_secs(15 * 60)).await;
        let cards = Arc::new(cards);
        view_repository(&cache, "acme", "party", false).await;
        view_organization(&cache, "party").await;
        let read = stub.urls();
        for query in [
            "layout=compact",
            "layout=portrait",
            "layout=wide",
            "animate=1",
            "show=stars",
            "theme=sepia",
            "format=gif",
            "bg=ffffff&fg=777777",
        ] {
            for path in ["acme/party", "party"] {
                let (status, _, _) = milestone_card(&cards, path, query).await;
                assert_eq!(status, StatusCode::BAD_REQUEST, "{path}?{query}");
            }
        }
        let query = "layout=large&animate=0&theme=glass-dark&format=png&v=2";
        const COLORS: &str = "bg=0d1117&fg=e6edf3&accent=2f81f7";
        for path in ["acme/party", "party"] {
            let (status, _, _) = milestone_card(&cards, path, query).await;
            assert_eq!(status, StatusCode::OK, "{path}");
            let (status, _, _) = milestone_card(&cards, path, COLORS).await;
            assert_eq!(status, StatusCode::OK, "{path}");
        }
        for path in ["-acme/party", "acme/par ty", "-party"] {
            let (status, _, _) = milestone_card(&cards, path, "").await;
            assert_eq!(status, StatusCode::BAD_REQUEST, "{path}");
        }
        let private = repository_milestone(
            State(None),
            Path(("acme".to_owned(), "party".to_owned())),
            RawQuery(None),
        )
        .await;
        assert_eq!(private.status(), StatusCode::NOT_FOUND);
        let private =
            organization_milestone(State(None), Path("party".to_owned()), RawQuery(None)).await;
        assert_eq!(private.status(), StatusCode::NOT_FOUND);
        assert_eq!(stub.urls(), read);
    }

    pub(super) async fn body(response: Response) -> (StatusCode, HeaderMap, Bytes) {
        let (parts, body) = response.into_parts();
        let body = axum::body::to_bytes(body, usize::MAX).await.unwrap();
        (parts.status, parts.headers, body)
    }

    #[tokio::test]
    async fn cards_are_drawn_as_svgs_and_pngs_in_either_theme() {
        let stub = github();
        let (cards, cache) = cards(&stub, Duration::from_secs(15 * 60)).await;
        view_repository(&cache, "acme", "widget", true).await;
        let card = cards.repository("acme", "widget", Show::ALL).await;
        let alt = card.as_ref().unwrap().0.alt();

        let (status, headers, svg) = body(cards.serve(card.clone(), asked("")).await).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(headers[header::CONTENT_TYPE], "image/svg+xml");
        assert_eq!(
            headers[header::CACHE_CONTROL],
            "public, max-age=300, stale-while-revalidate=86400"
        );
        // Its own policy is BuhTig's, which the app adds (NFR-SEC-06).
        assert!(!headers.contains_key(header::CONTENT_SECURITY_POLICY));
        let svg = String::from_utf8(svg.to_vec()).unwrap();
        assert!(
            svg.contains(&format!("<title>{}</title>", escape(&alt))),
            "{svg}"
        );
        // The text is outlines, so nothing from GitHub is in it as markup, and it is still.
        assert!(!svg.contains("<text") && !svg.contains("<b>"), "{svg}");
        assert!(!svg.contains("<style"), "{svg}");

        for (query, background) in [
            ("format=png", [255, 255, 255]),
            ("format=png&theme=dark", [13, 17, 23]),
        ] {
            let (status, headers, png) = body(cards.serve(card.clone(), asked(query)).await).await;
            assert_eq!(status, StatusCode::OK);
            assert_eq!(headers[header::CONTENT_TYPE], "image/png");
            let png = Pixmap::decode_png(&png).unwrap();
            assert_eq!((png.width(), png.height()), (1200, 630));
            let pixel = png.pixel(8, 8).unwrap();
            assert_eq!(
                [pixel.red(), pixel.green(), pixel.blue()],
                background,
                "{query}"
            );
        }
        assert_eq!(cards.drawer.themed.len(), 3);
    }

    /// FR-SHARE-12 and FR-SHARE-13: a card is drawn in any of BuhTig's themes, or in colors
    /// of the reader's own, which are kept apart from the others.
    #[tokio::test]
    async fn cards_are_drawn_in_each_theme_and_in_colors_of_one_s_own() {
        let stub = github();
        let (cards, cache) = cards(&stub, Duration::from_secs(15 * 60)).await;
        view_repository(&cache, "acme", "widget", true).await;
        let card = cards.repository("acme", "widget", Show::ALL).await;
        // The color at the top left, and at the bottom left, within the border.
        let corners = async |query: &str| {
            let (status, _, png) = body(cards.serve(card.clone(), asked(query)).await).await;
            assert_eq!(status, StatusCode::OK, "{query}");
            let png = Pixmap::decode_png(&png).unwrap();
            [8, png.height() - 8].map(|y| {
                let pixel = png.pixel(8, y).unwrap();
                format!(
                    "#{:02x}{:02x}{:02x}",
                    pixel.red(),
                    pixel.green(),
                    pixel.blue()
                )
            })
        };
        for (name, palette) in theme::all() {
            let [top, bottom] = corners(&format!("format=png&theme={name}")).await;
            assert_eq!(top, palette.bg.to_string(), "{name}");
            match palette.bg_end {
                // It shades from top to bottom, nearly all the way.
                Some(end) => assert_ne!(bottom, top, "{name}: {end}"),
                None => assert_eq!(bottom, top, "{name}"),
            }
        }
        assert_eq!(cards.drawer.themed.len(), theme::all().len());
        assert_eq!(cards.drawer.custom.len(), 0);
        let own = "format=png&theme=glass&bg=0d1117&fg=e6edf3&accent=2f81f7";
        assert_eq!(corners(own).await, ["#0d1117", "#0d1117"]);
        // The theme's accent stays, which must read on the reader's background too.
        assert_eq!(
            options(Some("bg=0d1117&fg=e6edf3"), &REPOSITORY_FIGURES),
            None
        );
        let query = asked("theme=dark&bg=161b22&fg=e6edf3");
        let (_, _, svg) = body(cards.serve(card.clone(), query).await).await;
        let svg = String::from_utf8(svg.to_vec()).unwrap();
        assert!(svg.contains("#161b22") && svg.contains("#e6edf3"), "{svg}");
        assert!(svg.contains("#4493f8"), "{svg}");
        assert_eq!(cards.drawer.themed.len(), theme::all().len());
        assert_eq!(cards.drawer.custom.len(), 2);
    }

    /// FR-SHARE-01: a compact card is a README's column's width, and as tall as what it
    /// shows.
    #[tokio::test]
    async fn compact_cards_are_as_tall_as_what_they_show() {
        let stub = github();
        let (cards, cache) = cards(&stub, Duration::from_secs(15 * 60)).await;
        let cards = Arc::new(cards);
        view_repository(&cache, "acme", "widget", true).await;
        let size = |png: Bytes| {
            let png = Pixmap::decode_png(&png).unwrap();
            (png.width(), png.height())
        };
        let (_, _, all) = card(&cards, "acme", "widget", "layout=compact&format=png").await;
        let (width, all) = size(all);
        assert_eq!(width, 800);
        let query = "layout=compact&format=png&show=stars,forks";
        let (_, _, some) = card(&cards, "acme", "widget", query).await;
        let (width, some) = size(some);
        assert_eq!(width, 800);
        assert!(some < all && all < 300, "{some} {all}");
        // As the SVG says too.
        let (_, _, svg) = card(&cards, "acme", "widget", "layout=compact").await;
        let svg = String::from_utf8(svg.to_vec()).unwrap();
        assert!(
            svg.contains(&format!("width=\"800\" height=\"{all}\"")),
            "{svg}"
        );
        // The large card stays the size of a link preview, whatever it shows.
        let (_, _, large) = card(&cards, "acme", "widget", "show=stars&format=png").await;
        assert_eq!(size(large), (1200, 630));
    }

    /// FR-SHARE-11: an animated card's numbers count up and its chart draws in, by CSS that
    /// its own policy lets apply, unless motion is off.
    #[tokio::test]
    async fn animated_cards_count_up_and_draw_in() {
        let stub = github();
        let (cards, cache) = cards(&stub, Duration::from_secs(15 * 60)).await;
        let cards = Arc::new(cards);
        view_repository(&cache, "acme", "widget", true).await;
        let (status, headers, svg) = card(&cards, "acme", "widget", "animate=1").await;
        assert_eq!(status, StatusCode::OK);
        let svg = String::from_utf8(svg.to_vec()).unwrap();
        let style = svg
            .split_once("<style>")
            .and_then(|(_, rest)| rest.split_once("</style>"))
            .map(|(style, _)| style)
            .unwrap_or_else(|| panic!("no style: {svg}"));
        assert_eq!(
            headers[header::CONTENT_SECURITY_POLICY],
            render::policy(style)
        );
        assert!(
            style.ends_with("@media (prefers-reduced-motion:reduce){*{animation:none!important}}"),
            "{style}"
        );
        for part in [
            "#bt-v0 path",
            "[id^=\"bt-f1-\"] path",
            "#bt-line path",
            "#bt-t0",
        ] {
            assert!(style.contains(part), "{part}: {style}");
        }
        // Each number counts up in frames that are hidden but while they play, and the
        // values that they count up to, and the chart, keep their ids.
        // The stars, 12.3K, count up in 7 frames, the 8th of which would show 12.3K, and the
        // forks, 678, in 8.
        assert!(!svg.contains("bt-f7-0"), "{svg}");
        for id in [
            "bt-v0", "bt-v3", "bt-f0-0", "bt-f6-0", "bt-f7-1", "bt-line", "bt-area", "bt-t0",
        ] {
            assert!(svg.contains(&format!("<g id=\"{id}\"")), "{id}: {svg}");
        }
        assert!(svg.contains("visibility=\"hidden\""), "{svg}");
        // Still, it is the card without them.
        let (_, headers, still) = card(&cards, "acme", "widget", "animate=0").await;
        let still = String::from_utf8(still.to_vec()).unwrap();
        assert!(
            !still.contains("<style") && !still.contains("bt-"),
            "{still}"
        );
        assert!(!headers.contains_key(header::CONTENT_SECURITY_POLICY));
        let (_, _, again) = card(&cards, "acme", "widget", "").await;
        assert_eq!(again, still.as_bytes());

        // FR-ANIM-10: an operator may keep cards still.
        let setup = Setup {
            animations: false,
            ..Setup::fresh_for(Duration::from_secs(15 * 60))
        };
        let (cards, cache, _db) = cards_with(&stub, setup).await;
        let cards = Arc::new(cards);
        view_repository(&cache, "acme", "widget", true).await;
        let (status, headers, svg) = card(&cards, "acme", "widget", "animate=1").await;
        assert_eq!(status, StatusCode::OK);
        assert!(!svg.windows(6).any(|part| part == b"<style"));
        assert!(!headers.contains_key(header::CONTENT_SECURITY_POLICY));
    }

    /// FR-SHARE-16, FR-SHARE-21: a Highlights card marks each of its figures, and its commits
    /// per week, for a browser to bring in one at a time, but does not move: it has no CSS,
    /// and no policy of its own.
    #[tokio::test]
    async fn highlights_cards_mark_their_figures_but_do_not_move() {
        let stub = github();
        let (cards, cache) = cards(&stub, Duration::from_secs(15 * 60)).await;
        let cards = Arc::new(cards);
        view_repository(&cache, "acme", "widget", true).await;
        for query in ["", "layout=portrait"] {
            let (status, headers, svg) = highlights_card(&cards, "/acme/widget/pulse", query).await;
            assert_eq!(status, StatusCode::OK, "{query}");
            let svg = String::from_utf8(svg.to_vec()).unwrap();
            for id in ["bt-h0", "bt-h1", "bt-area", "bt-line"] {
                assert!(svg.contains(&format!("<g id=\"{id}\"")), "{id}: {svg}");
            }
            assert!(!svg.contains("<style"), "{svg}");
            assert!(!headers.contains_key(header::CONTENT_SECURITY_POLICY));
        }
    }

    /// FR-SHARE-21: the cards that a browser draws again, frame by frame, to make a video or a
    /// GIF, keep to the little of SVG that it draws (`animated/scene.ts` in the UI): groups,
    /// paths and a gradient, in the forms that usvg writes them. Should usvg write anything
    /// else, this fails before a browser does.
    #[tokio::test]
    async fn cards_drawn_again_in_the_browser_keep_to_what_it_draws() {
        use resvg::usvg::roxmltree::Document;

        const ATTRIBUTES: [(&str, &[&str]); 8] = [
            ("svg", &["width", "height", "viewBox", "role", "aria-label"]),
            ("title", &[]),
            ("style", &[]),
            ("defs", &[]),
            (
                "linearGradient",
                &[
                    "id",
                    "x1",
                    "y1",
                    "x2",
                    "y2",
                    "gradientUnits",
                    "gradientTransform",
                ],
            ),
            ("stop", &["offset", "stop-color", "stop-opacity"]),
            ("g", &["id", "transform", "opacity"]),
            (
                "path",
                &[
                    "d",
                    "fill",
                    "fill-opacity",
                    "stroke",
                    "stroke-opacity",
                    "stroke-width",
                    "stroke-linecap",
                    "stroke-linejoin",
                    "stroke-miterlimit",
                    "visibility",
                ],
            ),
        ];
        let check = |what: &str, svg: &[u8]| {
            let svg = std::str::from_utf8(svg).unwrap();
            let document = Document::parse(svg).unwrap_or_else(|error| panic!("{what}: {error}"));
            let ids: Vec<&str> = document
                .descendants()
                .filter_map(|node| node.attribute("id"))
                .collect();
            for node in document.descendants().filter(|node| node.is_element()) {
                let name = node.tag_name().name();
                let Some((_, allowed)) = ATTRIBUTES.iter().find(|(element, _)| *element == name)
                else {
                    panic!("{what}: <{name}> is not drawn");
                };
                for attribute in node.attributes() {
                    let (key, value) = (attribute.name(), attribute.value());
                    assert!(
                        allowed.contains(&key),
                        "{what}: <{name} {key}> is not drawn"
                    );
                    match key {
                        "transform" | "gradientTransform" => assert!(
                            value.starts_with("matrix(") && value.ends_with(')'),
                            "{what}: {key}=\"{value}\""
                        ),
                        "gradientUnits" => assert_eq!(value, "userSpaceOnUse", "{what}"),
                        "d" => assert!(
                            value.chars().all(|c| "MLQCZ0123456789.- ".contains(c)),
                            "{what}: d=\"{value}\""
                        ),
                        "fill" | "stroke" => {
                            let paint = value
                                .strip_prefix("url(#")
                                .and_then(|id| id.strip_suffix(')'));
                            match paint {
                                Some(id) => assert!(ids.contains(&id), "{what}: {value}"),
                                None => assert!(
                                    value == "none"
                                        || (value.len() == 7
                                            && value.starts_with('#')
                                            && value[1..].chars().all(|c| c.is_ascii_hexdigit())),
                                    "{what}: {key}=\"{value}\""
                                ),
                            }
                        }
                        "stop-color" => assert!(
                            value.len() == 7 && value.starts_with('#'),
                            "{what}: {value}"
                        ),
                        _ => {}
                    }
                }
            }
        };
        let stub = github();
        let (cards, cache) = cards(&stub, Duration::from_secs(15 * 60)).await;
        let cards = Arc::new(cards);
        view_repository(&cache, "acme", "widget", true).await;
        view_organization(&cache, "acme").await;
        let looks = [
            "theme=light",
            "theme=glass-dark",
            "theme=glass",
            "bg=0d1117&fg=e6edf3&accent=2f81f7",
        ];
        for look in looks {
            for layout in ["", "&layout=compact"] {
                let query = format!("{look}{layout}&animate=1");
                let (status, _, svg) = card(&cards, "acme", "widget", &query).await;
                assert_eq!(status, StatusCode::OK, "{query}");
                check(&format!("acme/widget?{query}"), &svg);
                let response = organization(
                    State(Some(cards.clone())),
                    Path("acme".to_owned()),
                    RawQuery(Some(query.clone())),
                )
                .await;
                let (status, _, svg) = body(response).await;
                assert_eq!(status, StatusCode::OK, "{query}");
                check(&format!("acme?{query}"), &svg);
            }
            for layout in ["", "&layout=portrait"] {
                let query = format!("{look}{layout}");
                let (status, _, svg) = highlights_card(&cards, "/acme/widget/pulse", &query).await;
                assert_eq!(status, StatusCode::OK, "{query}");
                check(&format!("acme/widget/pulse?{query}"), &svg);
            }
        }
        // An organization's Highlights, with their lists.
        view_organization(&cache, "hooli").await;
        view_compared(&cache, "hooli", &["Hooli/search", "Hooli/mail"]).await;
        for query in [
            "theme=glass",
            "layout=portrait&bg=0d1117&fg=e6edf3&accent=2f81f7",
        ] {
            let (status, _, svg) = highlights_card(&cards, "/orgs/hooli/insights", query).await;
            assert_eq!(status, StatusCode::OK, "{query}");
            let svg_text = String::from_utf8(svg.to_vec()).unwrap();
            assert!(svg_text.contains("<g id=\"bt-h4\""), "{svg_text}");
            check(&format!("orgs/hooli/insights?{query}"), &svg);
        }
    }

    #[tokio::test]
    async fn queries_that_ask_for_what_there_is_not_are_bad_requests() {
        let stub = github();
        let (cards, cache) = cards(&stub, Duration::from_secs(15 * 60)).await;
        let cards = Arc::new(cards);
        view_repository(&cache, "acme", "widget", true).await;
        for query in [
            "theme=sepia",
            "bg=0D1117",
            "fg=777777",
            "layout=tiny",
            "show=stars,watchers",
            "show=top",
            "show=",
            "animate=yes",
            "animate=1&format=png",
        ] {
            let (status, _, _) = card(&cards, "acme", "widget", query).await;
            assert_eq!(status, StatusCode::BAD_REQUEST, "{query}");
        }
        let query = Some("show=forks".to_owned());
        let response = organization(
            State(Some(cards.clone())),
            Path("acme".to_owned()),
            RawQuery(query),
        )
        .await;
        assert_eq!(response.status(), StatusCode::BAD_REQUEST);
    }

    #[tokio::test]
    async fn cards_that_were_drawn_are_served_again() {
        let stub = github();
        let (cards, cache) = cards(&stub, MINUTE).await;
        view_organization(&cache, "acme").await;
        let card = cards.organization("acme", Show::ALL).await;
        let png = asked("format=png&theme=dark");
        let (_, headers, first) = body(cards.serve(card.clone(), png).await).await;
        assert_eq!(
            headers[header::CACHE_CONTROL],
            "public, max-age=60, stale-while-revalidate=86400"
        );
        let (_, _, again) = body(cards.serve(card.clone(), png).await).await;
        assert_eq!(first, again);
        assert_eq!(cards.drawer.themed.len(), 1);
        let (status, headers, _) = body(cards.serve(None, png).await).await;
        assert_eq!(status, StatusCode::NOT_FOUND);
        assert_eq!(headers[header::CACHE_CONTROL], "no-store");
    }

    #[tokio::test]
    async fn only_the_cards_last_drawn_are_kept() {
        let stub = github();
        let (cards, _) = cards(&stub, MINUTE).await;
        let card = |day: usize| Card {
            subject: Subject::Organization(Organization {
                login: "Acme".to_owned(),
                name: None,
                description: None,
                repositories: None,
                stars: None,
                forks: None,
                language: None,
                top: Vec::new(),
            }),
            address: String::new(),
            day: day.to_string(),
        };
        let look = Look {
            palette: theme::light(),
            custom: false,
            format: Format::Svg,
            layout: Layout::Large,
            animated: false,
        };
        let drawn = Drawn {
            image: Bytes::new(),
            policy: None,
        };
        let themed = &cards.drawer.themed;
        for day in 0..=MEMO {
            themed.keep((card(day), look), drawn.clone());
        }
        assert!(themed.drawn(&(card(0), look)).is_none());
        assert!(themed.drawn(&(card(1), look)).is_some());
        // That one is now the last drawn, so it stays when another is kept.
        themed.keep((card(MEMO + 1), look), drawn.clone());
        assert!(themed.drawn(&(card(1), look)).is_some());
        assert!(themed.drawn(&(card(2), look)).is_none());
        // However many cards in colors of readers' own are drawn, fewer are kept, and none
        // of those in BuhTig's themes is pushed out.
        let own = |blue: usize| Look {
            palette: theme::light()
                .with(
                    Some(theme::Color::parse(&format!("ffff{blue:02x}")).unwrap()),
                    None,
                    None,
                )
                .unwrap(),
            custom: true,
            ..look
        };
        for blue in 0..=CUSTOM_MEMO {
            cards
                .drawer
                .custom
                .keep((card(0), own(blue)), drawn.clone());
        }
        assert_eq!(cards.drawer.custom.len(), CUSTOM_MEMO);
        assert!(cards.drawer.custom.drawn(&(card(0), own(0))).is_none());
        assert_eq!(themed.len(), MEMO);
        assert!(themed.drawn(&(card(1), look)).is_some());
    }

    #[test]
    fn queries_choose_how_a_card_looks_and_what_it_shows() {
        assert_eq!(
            options(None, &REPOSITORY_FIGURES),
            Some(Options {
                palette: theme::light(),
                custom: false,
                format: Format::Svg,
                layout: Layout::Large,
                show: Show::ALL,
                animate: false,
            })
        );
        assert_eq!(asked("theme=dark").palette, theme::named("dark").unwrap());
        let png = asked("format=png&theme=light&v=2");
        assert_eq!((png.palette, png.format), (theme::light(), Format::Png));
        // Any of BuhTig's themes, and colors of the reader's own on top of one.
        assert_eq!(
            asked("theme=glass-dark").palette,
            theme::named("glass-dark").unwrap()
        );
        assert!(!asked("theme=contrast").custom);
        let own = asked("bg=0d1117&fg=e6edf3&accent=2f81f7&layout=compact");
        assert!(own.custom);
        assert_eq!(own.palette.bg.to_string(), "#0d1117");
        assert_eq!(own.layout, Layout::Compact);
        let accent = asked("accent=ff9e64&theme=dark");
        assert_eq!(accent.palette.bg, theme::named("dark").unwrap().bg);
        assert_eq!(accent.palette.accent.to_string(), "#ff9e64");
        assert_eq!(asked("layout=compact").layout, Layout::Compact);
        assert!(asked("animate=1").animate);
        assert!(!asked("animate=1&animate=0").animate);
        // Figures in any order, and as often as they like.
        let show = asked("show=activity,stars,stars").show;
        assert_eq!(show, asked("show=stars,activity").show);
        assert!(show.shows(&REPOSITORY_FIGURES, "stars"));
        assert!(show.shows(&REPOSITORY_FIGURES, "activity"));
        assert!(!show.shows(&REPOSITORY_FIGURES, "forks"));
        // The last `show` counts, as the last of any parameter does.
        assert_eq!(
            asked("show=forks&show=stars").show,
            Show::of("stars", &REPOSITORY_FIGURES).unwrap()
        );
        assert!(options(Some("show=top,language"), &ORGANIZATION_FIGURES).is_some());
        for query in [
            "theme=sepia",
            "format=gif",
            "theme=Dark",
            "theme=glass-light",
            "bg=0D1117",
            "bg=#0d1117",
            "fg=fff",
            "fg=777777",
            "accent=ffd60a",
            "theme=dark&bg=ffffff",
            "layout=Compact",
            "show=Stars",
            "show=stars,,forks",
            "show=top",
            "animate=true",
            "animate=1&format=png",
            "format=png&animate=1",
        ] {
            assert_eq!(options(Some(query), &REPOSITORY_FIGURES), None, "{query}");
        }
        assert_eq!(options(Some("show=forks"), &ORGANIZATION_FIGURES), None);
    }

    #[test]
    fn numbers_are_shown_compactly_and_said_in_full() {
        let compacted: Vec<String> = [
            0, 999, 1000, 1234, 12_345, 99_950, 999_949, 999_950, 1_500_000,
        ]
        .into_iter()
        .map(compact)
        .collect();
        assert_eq!(
            compacted,
            [
                "0", "999", "1K", "1.2K", "12.3K", "100K", "999.9K", "1M", "1.5M"
            ]
        );
        assert_eq!(compact(u64::MAX), "18446744.1T");
        assert_eq!(grouped(0), "0");
        assert_eq!(grouped(123), "123");
        assert_eq!(grouped(1234), "1,234");
        assert_eq!(grouped(1_234_567), "1,234,567");
        assert_eq!(counted(1, "star", "stars"), "1 star");
        assert_eq!(counted(0, "star", "stars"), "0 stars");
    }

    #[test]
    fn days_are_written_short() {
        assert_eq!(
            day_of("2026-11-02T10:00:00Z").as_deref(),
            Some("2 Nov 2026")
        );
        assert_eq!(day_of("yesterday"), None);
    }

    #[test]
    fn link_previews_show_the_png_card() {
        let public_url = Url::parse("https://buhtig.example.com").unwrap();
        assert_eq!(
            image_url(&public_url, "/acme/next.js").unwrap().as_str(),
            "https://buhtig.example.com/-/card/acme/next.js?format=png"
        );
        assert_eq!(
            image_url(&public_url, "/-/compare/acme/next.js...acme/widget")
                .unwrap()
                .as_str(),
            "https://buhtig.example.com/-/card/-/compare/acme/next.js...acme/widget?format=png"
        );
    }

    /// The stub GitHub of [`github`], with Acme/Widget's punch card mostly at night, one
    /// contributor who made 95 of its 100 commits, and five languages of 5% or more each.
    fn characterful() -> Arc<Stub> {
        Stub::new(|request| {
            let path = request.uri().path().to_ascii_lowercase();
            match path.as_str() {
                "/repos/acme/widget/stats/punch_card" => {
                    answer(200, &[], "[[0, 23, 30], [1, 2, 10], [3, 14, 5]]")
                }
                "/repos/acme/widget/contributors" => answer(
                    200,
                    &[],
                    r#"[{"login": "alice-the-committer", "contributions": 95},
                        {"login": "bob-the-builder", "contributions": 5}]"#,
                ),
                "/repos/acme/widget/languages" => answer(
                    200,
                    &[],
                    r#"{"Rust": 600, "TypeScript": 100, "HTML": 100, "CSS": 100,
                        "Shell": 100}"#,
                ),
                _ => answers(request),
            }
        })
    }

    /// Reads what a visitor's Overview of `owner/repo` reads besides its head and stat
    /// cards, into the shared cache: its languages, its contributors, and its issues and pull
    /// requests by state.
    async fn view_repository_overview(cache: &Cache, owner: &str, repo: &str) {
        let dashboard = format!("/{owner}/{repo}");
        let path = github::Path::new(["repos", owner, repo]).unwrap();
        let crate::cache::Outcome::Data(data) =
            cache.get(&visitor(), &dashboard, &path).await.unwrap()
        else {
            panic!("no repository");
        };
        let name = data.data["full_name"].as_str().unwrap().to_owned();
        let languages = repositories::path_under(&name, &["languages"]);
        cache.get(&visitor(), &dashboard, &languages).await.unwrap();
        let contributors = repositories::path_under(&name, &["contributors"]);
        cache
            .get_list(
                &visitor(),
                &dashboard,
                &contributors,
                repositories::CONTRIBUTORS,
            )
            .await
            .unwrap();
        for qualifiers in [
            repositories::CLOSED_ISSUES,
            repositories::MERGED_PULLS,
            repositories::CLOSED_PULLS,
        ] {
            let search = repositories::search(&name, qualifiers);
            cache.get(&visitor(), &dashboard, &search).await.unwrap();
        }
    }

    /// The archetype card at `/-/card/-/archetype/{path}`, such as `acme/widget`, that `query`
    /// asks for.
    async fn archetype_card(
        cards: &Arc<Cards>,
        path: &str,
        query: &str,
    ) -> (StatusCode, HeaderMap, Bytes) {
        let query = (!query.is_empty()).then(|| query.to_owned());
        let response = match path.split_once('/') {
            Some((owner, repo)) => {
                let names = Path((owner.to_owned(), repo.to_owned()));
                repository_archetype(State(Some(cards.clone())), names, RawQuery(query)).await
            }
            None => {
                let org = Path(path.to_owned());
                organization_archetype(State(Some(cards.clone())), org, RawQuery(query)).await
            }
        };
        body(response).await
    }

    /// What the archetype card of `dashboard` tells of a repository's personality.
    async fn repository_personality(
        cards: &Cards,
        dashboard: &Dashboard<'_>,
    ) -> crate::personality::Personality<crate::personality::RepositoryArchetype> {
        match cards
            .archetype(dashboard)
            .await
            .map(|(card, _)| card.subject)
        {
            Some(Subject::RepositoryPersonality(personality)) => personality.personality,
            other => panic!("not a repository's personality: {other:?}"),
        }
    }

    /// FR-SHARE-20, FR-ARCH-05: a repository's archetype card tells its personality from what
    /// the shared cache holds fresh of what its Overview read, and of its nights only once its
    /// Highlights have read its punch card. It never asks GitHub, and is 404 without the
    /// repository and its commit activity.
    #[tokio::test]
    async fn archetype_cards_are_told_from_the_shared_cache_alone() {
        use crate::personality::{RepositoryArchetype, Score};

        let stub = characterful();
        let (cards, cache, db) =
            cards_with(&stub, Setup::fresh_for(Duration::from_secs(15 * 60))).await;
        let cards = Arc::new(cards);
        let widget = Dashboard::Repository {
            owner: "acme",
            repo: "widget",
        };
        // Never opened.
        let (status, headers, _) = archetype_card(&cards, "acme/widget", "").await;
        assert_eq!(status, StatusCode::NOT_FOUND);
        assert_eq!(headers[header::CACHE_CONTROL], "no-store");
        assert!(stub.urls().is_empty());

        // Its head and stat cards alone: a free spirit, of 41 weeks with commits.
        view_repository(&cache, "acme", "widget", true).await;
        let read = stub.urls();
        let (card, fresh) = cards.archetype(&widget).await.unwrap();
        assert!(fresh);
        assert_eq!(card.address, "buhtig.example.com/Acme/Widget");
        assert_eq!(card.day, today());
        let consistency = Score::Consistency { weeks: 41, of: 52 };
        assert_eq!(
            repository_personality(&cards, &widget).await,
            crate::personality::Personality {
                archetype: RepositoryArchetype::FreeSpirit,
                also: Vec::new(),
                scores: vec![consistency.clone()],
            }
        );

        // Its Overview: its languages and its one contributor.
        view_repository_overview(&cache, "acme", "widget").await;
        let read_too = stub.urls();
        let personality = repository_personality(&cards, &widget).await;
        assert_eq!(
            personality.archetype,
            RepositoryArchetype::Polyglot { languages: 5 }
        );
        let lone_wolf = RepositoryArchetype::LoneWolf {
            top: 95,
            commits: 100,
        };
        assert_eq!(personality.also, std::slice::from_ref(&lone_wolf));
        assert_eq!(
            personality.scores,
            [
                consistency,
                Score::Collaboration {
                    others: 5,
                    commits: 100,
                    whole: true,
                },
                Score::Upkeep {
                    closed: 10,
                    issues: 100,
                },
            ]
        );

        // Its Highlights: its nights.
        view_repository_highlights(&cache, "acme", "widget").await;
        let after_highlights = stub.urls();
        let personality = repository_personality(&cards, &widget).await;
        assert_eq!(
            personality.archetype,
            RepositoryArchetype::NightOwl {
                night: 40,
                commits: 45,
            }
        );
        assert_eq!(
            personality.also,
            [RepositoryArchetype::Polyglot { languages: 5 }, lone_wolf]
        );
        let (card, _) = cards.archetype(&widget).await.unwrap();
        assert_eq!(
            card.alt(),
            "Personality card of the GitHub repository Acme/Widget, for fun, not a measure of \
             quality: The Night Owl, No. 3 of 11. 89% of its commits made from 22:00 to 06:00, \
             in committers' local time. Also The Polyglot and The Lone Wolf. Consistency 79%, \
             41 of the last 52 weeks with commits. Collaboration 5%, 5 of 100 commits by others \
             than the top contributor. Upkeep 10%, 10 of 100 issues closed."
        );
        for query in ["", "layout=portrait", "format=png&theme=dark"] {
            let (status, _, image) = archetype_card(&cards, "acme/widget", query).await;
            assert_eq!(status, StatusCode::OK, "{query}");
            assert!(!image.is_empty());
        }

        // Its punch card is no longer fresh: it is told no more of its nights.
        let ago = ChronoUtc::now() - TimeDelta::days(2);
        let backdate = async |key: &str| {
            cache_entry::Entity::update_many()
                .col_expr(cache_entry::Column::FetchedAt, Expr::value(ago))
                .col_expr(cache_entry::Column::ExpiresAt, Expr::value(ago))
                .filter(cache_entry::Column::ResourceKey.like(key))
                .exec(&db)
                .await
                .unwrap();
        };
        backdate("%/stats/punch_card").await;
        let personality = repository_personality(&cards, &widget).await;
        assert_eq!(
            personality.archetype,
            RepositoryArchetype::Polyglot { languages: 5 }
        );
        // Nor its commit activity: there is no card.
        backdate("%/stats/commit_activity").await;
        let (status, _, _) = archetype_card(&cards, "acme/widget", "format=png").await;
        assert_eq!(status, StatusCode::NOT_FOUND);
        assert!(cards.archetype(&widget).await.is_none());
        // Telling it never asked GitHub.
        assert!(read.iter().all(|url| read_too.contains(url)));
        assert_eq!(stub.urls(), after_highlights);

        // Nor is what is only in a PAT user's cache carded.
        let gizmo = Dashboard::Repository {
            owner: "acme",
            repo: "gizmo",
        };
        let token_user = Viewer::TokenUser {
            user_id: 1,
            credential_id: 1,
            pat: Secret::new("ghp_alice".to_owned()),
            sign_in: Secret::new("gho_alice".to_owned()),
        };
        view_repository_as(&cache, &token_user, "acme", "gizmo", true).await;
        assert!(cards.archetype(&gizmo).await.is_none());
    }

    /// FR-SHARE-20: an organization's archetype card tells its personality from its
    /// repositories, and is 404 until its dashboard has read them.
    #[tokio::test]
    async fn organization_archetypes_are_carded() {
        use crate::personality::{OrganizationArchetype, Personality};

        let stub = github();
        let (cards, cache) = cards(&stub, Duration::from_secs(15 * 60)).await;
        let cards = Arc::new(cards);
        let (status, _, _) = archetype_card(&cards, "hooli", "").await;
        assert_eq!(status, StatusCode::NOT_FOUND);
        view_organization(&cache, "hooli").await;
        let read = stub.urls();
        let (card, fresh) = cards
            .archetype(&Dashboard::Organization { org: "hooli" })
            .await
            .unwrap();
        assert!(fresh);
        assert_eq!(card.address, "buhtig.example.com/Hooli");
        let Subject::OrganizationPersonality(personality) = &card.subject else {
            panic!("not an organization's personality");
        };
        assert_eq!(
            (personality.login.as_str(), personality.name.as_deref()),
            ("Hooli", Some("Hooli XYZ"))
        );
        // Three repositories are too few for shares of them.
        assert_eq!(
            personality.personality,
            Personality {
                archetype: OrganizationArchetype::Lighthouse { stars: 1_099 },
                also: Vec::new(),
                scores: Vec::new(),
            }
        );
        assert_eq!(
            card.alt(),
            "Personality card of the GitHub organization Hooli, for fun, not a measure of \
             quality: The Lighthouse, No. 6 of 9. 1,099 stars across its repositories."
        );
        for query in ["", "layout=portrait&format=png&theme=glass-dark"] {
            let (status, _, _) = archetype_card(&cards, "hooli", query).await;
            assert_eq!(status, StatusCode::OK, "{query}");
        }
        assert_eq!(stub.urls(), read);
    }

    /// FR-SHARE-20: archetype cards come large, 1200 by 630 pixels, or in portrait, 1080 by
    /// 1920, as SVGs or PNGs, and name no account, though a contributor made most commits.
    #[tokio::test]
    async fn archetype_cards_come_large_or_in_portrait_and_name_no_account() {
        let stub = characterful();
        let (cards, cache) = cards(&stub, Duration::from_secs(15 * 60)).await;
        let cards = Arc::new(cards);
        view_repository(&cache, "acme", "widget", true).await;
        view_repository_overview(&cache, "acme", "widget").await;
        view_repository_highlights(&cache, "acme", "widget").await;
        for (query, width, height) in [
            ("", 1200, 630),
            ("layout=large", 1200, 630),
            ("layout=portrait", 1080, 1920),
        ] {
            let (status, _, svg) = archetype_card(&cards, "acme/widget", query).await;
            assert_eq!(status, StatusCode::OK, "{query}");
            let svg = String::from_utf8(svg.to_vec()).unwrap();
            let size = format!("width=\"{width}\" height=\"{height}\"");
            assert!(svg.contains(&size), "{svg}");
            for said in ["The Night Owl", "No. 3 of 11", "Consistency", "79%"] {
                assert!(svg.contains(said), "{said} in {svg}");
            }
            for account in ["alice", "bob"] {
                assert!(!svg.contains(account), "{account} in {svg}");
            }
            let query = format!("{query}&format=png&theme=glass-dark");
            let (status, headers, png) = archetype_card(&cards, "acme/widget", &query).await;
            assert_eq!(status, StatusCode::OK, "{query}");
            assert_eq!(headers[header::CONTENT_TYPE], "image/png");
            let png = Pixmap::decode_png(&png).unwrap();
            assert_eq!((png.width(), png.height()), (width, height));
        }
    }

    /// FR-SHARE-20: archetype cards come in no compact layout, of no choice of figures, and
    /// with no entrance.
    #[tokio::test]
    async fn archetype_cards_that_name_nothing_are_bad_requests() {
        let stub = github();
        let (cards, cache) = cards(&stub, Duration::from_secs(15 * 60)).await;
        let cards = Arc::new(cards);
        view_repository(&cache, "acme", "widget", true).await;
        view_organization(&cache, "acme").await;
        let read = stub.urls();
        for query in [
            "layout=compact",
            "layout=wide",
            "animate=1",
            "show=stars",
            "show=",
            "theme=sepia",
            "format=gif",
            "bg=ffffff&fg=777777",
        ] {
            for path in ["acme/widget", "acme"] {
                let (status, _, _) = archetype_card(&cards, path, query).await;
                assert_eq!(status, StatusCode::BAD_REQUEST, "{path}?{query}");
            }
        }
        for path in ["-/widget", "acme/.."] {
            let (status, _, _) = archetype_card(&cards, path, "").await;
            assert_eq!(status, StatusCode::BAD_REQUEST, "{path}");
        }
        let (status, _, _) = archetype_card(&cards, "-", "").await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
        assert_eq!(stub.urls(), read);
    }
}
