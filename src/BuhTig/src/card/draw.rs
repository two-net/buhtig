//! The SVG source of a summary card (FR-SHARE-02): BuhTig's mark and wordmark (CON-10), the
//! resource's name and description, its figures, and its commit activity or most-starred
//! repositories, above where its dashboard is. Its colors are a theme's, BuhTig's own or with
//! a reader's own colors ([`super::theme`]), each of which keeps its contrast (NFR-UX-02), and
//! every figure is said in words beside its icon, not by color alone (NFR-UX-05).
//!
//! A large card is 1200 by 630 pixels, a link preview's size, with each part in its place
//! whether or not there is anything to show there. A compact one is 800 pixels wide, the
//! width of a README's column, and as tall as what it shows (FR-SHARE-01).
//!
//! An animated card enters as the dashboard does (FR-SHARE-11): its numbers count up
//! (FR-ANIM-05), its chart draws in (FR-ANIM-06), and the rest fades in with a short stagger
//! (FR-ANIM-08), in under a second, once. The motion is CSS in the SVG, for the groups that
//! the source names, and none of it plays where reduced motion is asked for (FR-ANIM-10):
//! every part starts out as the still card shows it, and moves only by its keyframes.
//!
//! A comparison's card is drawn by [`compare`], with the same parts, the card of a
//! dashboard's Highlights by [`highlights`], large or in portrait, 1080 by 1920 pixels, and a
//! milestone card by [`milestone`], and an archetype card by [`archetype`], large or in
//! portrait, and a Developer DNA card by [`dna`], large or as a trading card, 750 by 1050
//! pixels.
//!
//! Text from GitHub is escaped (NFR-SEC-03), and cut to the room it has.

mod archetype;
mod compare;
mod dna;
mod highlights;
mod milestone;
mod profile;

use std::borrow::Cow;
use std::fmt::Write;

use super::render::{DISPLAY, Face, HEIGHT, REGULAR, SEMIBOLD, TEXT, WIDTH, WORDMARK};
use super::theme::{Color, Palette};
use super::{
    ACTIVITY_NONE, AS_OF, Card, FORKS, ISSUES, LANGUAGE, Layout, MOST_STARRED, ORGANIZATION,
    Organization, PULLS, RELEASE, REPOSITORIES, REPOSITORY, Release, Repository, STARS, Subject,
    activity, compact, released,
};

/// The most-starred repositories that an organization's card shows.
const TOP: usize = 5;

/// BuhTig's icons, as the UI draws them (`src/app/icon/icon.ts`), on a grid of 24.
mod icons {
    pub const STAR: &[&str] =
        &["M12 3.6l2.6 5.3 5.8.85-4.2 4.1 1 5.8L12 16.9l-5.2 2.75 1-5.8-4.2-4.1 5.8-.85z"];
    pub const FORK: &[&str] = &[
        "M4 5a2 2 0 1 0 4 0a2 2 0 1 0 -4 0",
        "M16 5a2 2 0 1 0 4 0a2 2 0 1 0 -4 0",
        "M10 19a2 2 0 1 0 4 0a2 2 0 1 0 -4 0",
        "M6 7v1.5a3 3 0 0 0 3 3h6a3 3 0 0 0 3-3V7M12 11.5V17",
    ];
    pub const ISSUE: &[&str] = &[
        "M3.5 12a8.5 8.5 0 1 0 17 0a8.5 8.5 0 1 0 -17 0",
        "M10.5 12a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0 -3 0",
    ];
    pub const PULL: &[&str] = &[
        "M4 5.5a2 2 0 1 0 4 0a2 2 0 1 0 -4 0",
        "M4 18.5a2 2 0 1 0 4 0a2 2 0 1 0 -4 0",
        "M16 18.5a2 2 0 1 0 4 0a2 2 0 1 0 -4 0",
        "M6 7.5v9M18 16.5V10a3 3 0 0 0-3-3h-4.5M12.5 4.5L10.2 7l2.3 2.5",
    ];
    pub const TAG: &[&str] = &[
        "M3.5 12.4V4.5a1 1 0 0 1 1-1h7.9l8.1 8.1-8.9 8.9z",
        "M6.7 8a1.3 1.3 0 1 0 2.6 0a1.3 1.3 0 1 0 -2.6 0",
    ];
    pub const REPO: &[&str] = &[
        "M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5zM5 19.5A1.5 1.5 0 0 0 6.5 21H19M9 7h6",
    ];
    pub const CODE: &[&str] = &["M8.5 7.5L4 12l4.5 4.5M15.5 7.5L20 12l-4.5 4.5M13.5 5.5l-3 13"];
    pub const PULSE: &[&str] = &["M3 12h4l2.5-6 5 12 2.5-6h4"];
    pub const HISTORY: &[&str] =
        &["M4.5 12a7.5 7.5 0 1 0 2.2-5.3L4.5 9M4.5 4.5V9H9M12 8v4.2l3 1.8"];
    pub const CALENDAR: &[&str] = &["M4 6.5h16v13.5H4zM4 10.5h16M8.5 4v4M15.5 4v4"];
    pub const UP: &[&str] = &["M7 14l5-5 5 5"];
    pub const EYE: &[&str] = &[
        "M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z",
        "M9.4 12a2.6 2.6 0 1 0 5.2 0a2.6 2.6 0 1 0 -5.2 0",
    ];
    pub const LOCATION: &[&str] = &[
        "M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z",
        "M9.7 10a2.3 2.3 0 1 0 4.6 0a2.3 2.3 0 1 0 -4.6 0",
    ];
    pub const CLOCK: &[&str] = &[
        "M3.5 12a8.5 8.5 0 1 0 17 0a8.5 8.5 0 1 0 -17 0",
        "M12 7.5V12l3 2",
    ];
    pub const SPARKLE: &[&str] = &[
        "M12 3.5l1.9 5.1 5.1 1.9-5.1 1.9L12 17.5l-1.9-5.1L5 10.5l5.1-1.9zM18.5 15.5l.8 2 2 .8-2 \
         .8-.8 2-.8-2-2-.8 2-.8z",
    ];
}

/// The sizes of a layout's parts, in pixels.
struct Sizes {
    width: f32,
    /// The room left and right of everything.
    margin: f32,
    /// The sizes a name is set at, the largest that fits it.
    titles: &'static [f32],
    description: f32,
    /// The most lines a description takes, and how far apart their baselines are.
    description_lines: usize,
    description_line: f32,
    /// A figure's value, the label below it, and its icon.
    value: f32,
    figure_label: f32,
    icon: f32,
    /// The room between figures.
    figure_gap: f32,
    /// The least room a figure with text for its value, such as a release's tag, is given.
    figure_min: f32,
    /// What the chart or the list below says.
    label: f32,
    /// The commit-activity chart's height.
    chart: f32,
    /// The text of a most-starred repository's pill, by which the rest of the pill is sized.
    pill: f32,
    footer: f32,
}

impl Sizes {
    /// The width that the card's content has.
    fn inner(&self) -> f32 {
        self.width - 2.0 * self.margin
    }

    /// How tall a pill is.
    fn pill_height(&self) -> f32 {
        self.pill * 2.0
    }
}

const LARGE: Sizes = Sizes {
    width: WIDTH as f32,
    margin: 64.0,
    titles: &[56.0, 48.0, 40.0],
    description: 26.0,
    description_lines: 3,
    description_line: 37.0,
    value: 40.0,
    figure_label: 20.0,
    icon: 32.0,
    figure_gap: 56.0,
    figure_min: 140.0,
    label: 20.0,
    chart: 50.0,
    pill: 22.0,
    footer: 20.0,
};

const COMPACT: Sizes = Sizes {
    width: 800.0,
    margin: 28.0,
    titles: &[30.0, 26.0, 22.0],
    description: 17.0,
    description_lines: 1,
    description_line: 24.0,
    value: 24.0,
    figure_label: 14.0,
    icon: 20.0,
    figure_gap: 32.0,
    figure_min: 100.0,
    label: 14.0,
    chart: 34.0,
    pill: 15.0,
    footer: 14.0,
};

/// A card in portrait, for stories on social apps, which Highlights alone come in
/// (FR-SHARE-16), as tall as [`PORTRAIT_HEIGHT`].
const PORTRAIT: Sizes = Sizes {
    width: 1080.0,
    margin: 80.0,
    titles: &[72.0, 60.0, 48.0],
    description: 32.0,
    description_lines: 3,
    description_line: 44.0,
    value: 72.0,
    figure_label: 30.0,
    icon: 40.0,
    figure_gap: 64.0,
    figure_min: 200.0,
    label: 30.0,
    chart: 300.0,
    pill: 30.0,
    footer: 26.0,
};

/// How tall a card in portrait is.
const PORTRAIT_HEIGHT: f32 = 1920.0;

/// A Developer DNA card in a trading card's proportions (FR-SHARE-22), as tall as
/// [`TRADING_HEIGHT`].
const TRADING: Sizes = Sizes {
    width: 750.0,
    margin: 48.0,
    titles: &[40.0, 34.0, 28.0],
    description: 22.0,
    description_lines: 2,
    description_line: 30.0,
    value: 32.0,
    figure_label: 16.0,
    icon: 26.0,
    figure_gap: 40.0,
    figure_min: 110.0,
    label: 16.0,
    chart: 40.0,
    pill: 18.0,
    footer: 18.0,
};

/// How tall a trading card is.
const TRADING_HEIGHT: f32 = 1050.0;

/// Where each part of a card sits: the baselines of its text, and the tops of the rest, and
/// how tall the card is.
struct At {
    title: f32,
    description: f32,
    figure: f32,
    figure_label: f32,
    label: f32,
    chart: f32,
    footer: f32,
    height: f32,
}

/// Where each part of a large card sits, whatever it shows.
const LARGE_AT: At = At {
    title: 176.0,
    description: 226.0,
    figure: 396.0,
    figure_label: 430.0,
    label: 488.0,
    chart: 504.0,
    footer: 598.0,
    height: HEIGHT as f32,
};

/// Where each part of a compact card sits: one below the other, leaving out those that it
/// has nothing for, the `below` of which is the chart's or the pills' height.
fn compact_at(description: bool, figures: bool, below: Option<f32>) -> At {
    let title = 54.0;
    // The last baseline or bottom drawn above.
    let mut y = title;
    let description_at = y + 31.0;
    if description {
        y = description_at;
    }
    let figure = y + 46.0;
    let figure_label = figure + 21.0;
    if figures {
        y = figure_label;
    }
    let label = y + 34.0;
    let chart = label + 10.0;
    if let Some(height) = below {
        y = chart + height;
    }
    let footer = y + 34.0;
    At {
        title,
        description: description_at,
        figure,
        figure_label,
        label,
        chart,
        footer,
        height: (footer + 22.0).ceil(),
    }
}

/// A card's SVG source, and the CSS of its entrance, if it has one.
pub(super) struct Drawing {
    pub(super) source: String,
    pub(super) style: Option<String>,
}

/// What a card shows, ready to be laid out.
struct Content<'a> {
    /// What the card is of, as a large card's top right says.
    kind: &'static str,
    title: Title<'a>,
    description: Option<Cow<'a, str>>,
    figures: Vec<Figure>,
    below: Option<Below<'a>>,
}

/// A resource's name, partly muted.
enum Title<'a> {
    /// The muted part first, as a repository's owner before its name.
    MutedFirst(String, &'a str),
    /// The muted part last, as an organization's login after its display name.
    MutedLast(&'a str, &'a str),
}

/// What is below the figures, with what it is: a chart of commits per week, or the most
/// starred repositories with their stars.
enum Below<'a> {
    Chart(String, &'a [u64]),
    Pills(&'static str, &'a [(String, u64)]),
}

/// The SVG source of `card` in `palette` and `layout`, with an entrance if it is `animated`.
pub(super) fn source(card: &Card, palette: Palette, layout: Layout, animated: bool) -> Drawing {
    let content = match &card.subject {
        Subject::Repository(repository) => repository_content(repository),
        Subject::Organization(organization) => organization_content(organization),
        // Large and still alone, as its query asks.
        Subject::Repositories(sides) => return compare::repositories(card, sides, palette),
        Subject::Organizations(sides) => return compare::organizations(card, sides, palette),
        // Large or in portrait, and still, as its query asks.
        Subject::RepositoryHighlights(year) => {
            return highlights::repository(card, year, palette, layout);
        }
        Subject::OrganizationHighlights(year) => {
            return highlights::organization(card, year, palette, layout);
        }
        // Large and still alone, as its query asks.
        Subject::RepositoryMilestone(milestone) => {
            return milestone::repository(card, milestone, palette);
        }
        Subject::OrganizationMilestone(milestone) => {
            return milestone::organization(card, milestone, palette);
        }
        // Large or in portrait, and still, as its query asks.
        Subject::RepositoryPersonality(personality) => {
            return archetype::repository(card, personality, palette, layout);
        }
        Subject::OrganizationPersonality(personality) => {
            return archetype::organization(card, personality, palette, layout);
        }
        // Large or as a trading card, and still, as its query asks.
        Subject::Dna(dna) => return dna::source(card, dna, palette, layout),
        // Large and still alone, as its query asks.
        Subject::Profile(year) => profile::content(year),
    };
    // A dashboard's card comes in no portrait, which its query cannot ask for.
    let layout = match layout {
        Layout::Portrait | Layout::Trading => Layout::Large,
        layout => layout,
    };
    let (sizes, at) = match layout {
        Layout::Large | Layout::Portrait | Layout::Trading => (&LARGE, LARGE_AT),
        Layout::Compact => {
            let below = content.below.as_ref().map(|below| match below {
                Below::Chart(..) => COMPACT.chart,
                Below::Pills(..) => COMPACT.pill_height(),
            });
            let at = compact_at(
                content.description.is_some(),
                !content.figures.is_empty(),
                below,
            );
            (&COMPACT, at)
        }
    };
    let mut svg = Svg {
        out: String::with_capacity(8 * 1024),
        palette,
        sizes,
        at,
        layout,
        motion: animated.then(Motion::default),
        marked: false,
    };
    let title_width = svg.header(content.kind);
    match &content.title {
        Title::MutedFirst(muted, name) => svg.title(muted, name, title_width),
        Title::MutedLast(name, muted) => svg.title_then_muted(name, muted, title_width),
    }
    svg.description(content.description.as_deref());
    svg.figures(content.figures);
    match content.below {
        Some(Below::Chart(label, weeks)) => {
            svg.label(&label);
            svg.sparkline(weeks);
        }
        Some(Below::Pills(label, top)) => {
            svg.label(label);
            svg.pills(top);
        }
        None => {}
    }
    svg.footer(&card.address, &AS_OF.replace("{day}", &card.day));
    svg.finish()
}

fn repository_content(repository: &Repository) -> Content<'_> {
    let mut figures = Vec::new();
    if let Some(stars) = repository.stars {
        figures.push(Figure::number(icons::STAR, stars, STARS));
    }
    if let Some(forks) = repository.forks {
        figures.push(Figure::number(icons::FORK, forks, FORKS));
    }
    if let Some(issues) = repository.issues {
        figures.push(Figure::number(icons::ISSUE, issues, ISSUES));
    }
    if let Some(pulls) = repository.pulls {
        figures.push(Figure::number(icons::PULL, pulls, PULLS));
    }
    if let Some(Release { tag, day }) = &repository.release {
        let mut labels = Vec::new();
        if let Some(day) = day {
            labels.push(released(day));
        }
        labels.push(RELEASE.to_owned());
        figures.push(Figure::text(icons::TAG, tag, labels));
    }
    let below = repository.weeks.as_deref().map(|weeks| {
        let commits: u64 = weeks.iter().sum();
        let label = match commits {
            0 => ACTIVITY_NONE.to_owned(),
            commits => activity(commits),
        };
        Below::Chart(label, weeks)
    });
    Content {
        kind: REPOSITORY,
        title: Title::MutedFirst(format!("{}/", repository.owner), &repository.repo),
        description: repository.description.as_deref().map(Cow::Borrowed),
        figures,
        below,
    }
}

fn organization_content(organization: &Organization) -> Content<'_> {
    let title = match &organization.name {
        Some(name) if name != &organization.login => Title::MutedLast(name, &organization.login),
        _ => Title::MutedFirst(String::new(), &organization.login),
    };
    let mut figures = Vec::new();
    if let Some(repositories) = &organization.repositories {
        let value = match repositories.truncated {
            true => format!("{}+", compact(repositories.count)),
            false => compact(repositories.count),
        };
        figures.push(Figure {
            icon: icons::REPO,
            value,
            count: Some(repositories.count),
            labels: vec![REPOSITORIES.to_owned()],
            flexible: false,
        });
    }
    if let Some(stars) = organization.stars {
        figures.push(Figure::number(icons::STAR, stars, STARS));
    }
    if let Some(language) = &organization.language {
        figures.push(Figure::text(
            icons::CODE,
            language,
            vec![LANGUAGE.to_owned()],
        ));
    }
    let top = &organization.top[..organization.top.len().min(TOP)];
    Content {
        kind: ORGANIZATION,
        title,
        description: organization.description.as_deref().map(Cow::Borrowed),
        figures,
        below: (!top.is_empty()).then_some(Below::Pills(MOST_STARRED, top)),
    }
}

/// One of a card's figures: its value beside its icon, and what it is below.
struct Figure {
    icon: &'static [&'static str],
    value: String,
    /// The number that its value shows, which counts up to it on an animated card.
    count: Option<u64>,
    /// What it is, in words, the first that fits.
    labels: Vec<String>,
    /// Whether its value is text that takes the room left, cut if it must be.
    flexible: bool,
}

impl Figure {
    fn number(icon: &'static [&'static str], value: u64, label: &str) -> Figure {
        Figure {
            icon,
            value: compact(value),
            count: Some(value),
            labels: vec![label.to_owned()],
            flexible: false,
        }
    }

    fn text(icon: &'static [&'static str], value: &str, labels: Vec<String>) -> Figure {
        Figure {
            icon,
            value: value.to_owned(),
            count: None,
            labels,
            flexible: true,
        }
    }

    /// What it shows as it counts up, if it does, on an animated card.
    fn frames(&self, animated: bool) -> Vec<String> {
        match (animated, self.count) {
            (true, Some(count)) => count_up(count, &self.value),
            _ => Vec::new(),
        }
    }
}

/// How many frames a number counts up in, at most, before it shows its value.
const FRAMES: usize = 8;

/// How long each frame of a count-up shows, in milliseconds: 800 in all (FR-ANIM-05).
const FRAME_MS: usize = 100;

/// How long the chart takes to draw in, in milliseconds (FR-ANIM-06).
const DRAW_MS: usize = 800;

/// How long a part takes to fade in, and how far apart parts in a row start, in
/// milliseconds (FR-ANIM-08).
const FADE_MS: usize = 300;
const STAGGER_MS: usize = 40;

/// What a number counting up to `value`, which is `shown` as such, shows in each of its
/// frames as a card writes numbers: easing out from 0, and up to the first that shows what
/// `value` does, which the value itself then shows. None for 0.
fn count_up(value: u64, shown: &str) -> Vec<String> {
    let mut frames = Vec::new();
    for frame in 0..FRAMES {
        let at = frame as f64 / FRAMES as f64;
        let eased = 1.0 - (1.0 - at).powi(3);
        // Floored, so that no frame shows more than the value.
        let frame = compact((value as f64 * eased).floor() as u64);
        if frame == shown {
            break;
        }
        frames.push(frame);
    }
    frames
}

/// What keeps an image still where its reader asks for reduced motion (FR-ANIM-10): every
/// part of it starts out as the still image shows it, so with no animation it is whole.
pub(super) const STILL: &str =
    "@media (prefers-reduced-motion:reduce){*{animation:none!important}}";

/// The entrance of an animated card, as it is written: the CSS for the groups that the
/// source puts what moves in, by their ids, which all start with `bt-` so as to be told
/// from any other.
#[derive(Default)]
struct Motion {
    css: String,
    /// How many figures count up, frames each are in, pills fade in, and texts fade in.
    counts: usize,
    frames: usize,
    pills: usize,
    texts: usize,
    /// The length of the chart's line, if it draws one.
    line: Option<f32>,
}

impl Motion {
    /// The CSS of the entrance: its keyframes, what plays them, and that nothing does where
    /// reduced motion is asked for.
    fn style(self) -> String {
        let mut style = String::from(
            "@keyframes bt-hide{from,to{visibility:hidden}}\
             @keyframes bt-show{from,to{visibility:visible}}\
             @keyframes bt-fade{from{opacity:0}}",
        );
        for frame in 0..self.frames {
            let _ = write!(
                style,
                "[id^=\"bt-f{frame}-\"] path{{animation:bt-show {FRAME_MS}ms {}ms}}",
                frame * FRAME_MS,
            );
        }
        if let Some(line) = self.line {
            // A little longer than the line, which the SVG writes rounded.
            let dash = line.ceil() + 2.0;
            let _ = write!(
                style,
                "@keyframes bt-draw{{from{{stroke-dasharray:{dash};stroke-dashoffset:{dash}}}\
                 to{{stroke-dasharray:{dash};stroke-dashoffset:0}}}}\
                 #bt-line path{{animation:bt-draw {DRAW_MS}ms ease-out}}\
                 #bt-area path{{animation:bt-fade {DRAW_MS}ms ease-in}}",
            );
        }
        style.push_str(&self.css);
        style.push_str(STILL);
        style
    }

    /// The id of the next figure that counts up, whose value hides while its `frames`
    /// show, one after the other.
    fn count(&mut self, frames: usize) -> usize {
        let count = self.counts;
        self.counts += 1;
        self.frames = self.frames.max(frames);
        if frames > 0 {
            let _ = write!(
                self.css,
                "#bt-v{count} path{{animation:bt-hide {}ms}}",
                frames * FRAME_MS,
            );
        }
        count
    }

    /// The id of what fades in next, of the `kind` of `bt-p` for pills, which fade in one
    /// after the other, or `bt-t` for texts.
    fn fade(&mut self, kind: &str) -> String {
        let (counter, delay) = match kind {
            "p" => {
                let delay = self.pills * STAGGER_MS;
                (&mut self.pills, delay)
            }
            _ => (&mut self.texts, 0),
        };
        let id = format!("bt-{kind}{counter}");
        *counter += 1;
        let _ = write!(
            self.css,
            "#{id}{{animation:bt-fade {FADE_MS}ms ease-out {delay}ms backwards}}",
        );
        id
    }
}

/// A card's SVG source, as it is written.
struct Svg {
    out: String,
    palette: Palette,
    sizes: &'static Sizes,
    at: At,
    layout: Layout,
    motion: Option<Motion>,
    /// Whether the parts that a browser brings in, one at a time, when it makes a video or a
    /// GIF of the card (FR-SHARE-21) are in groups with ids, though the card itself does not
    /// move: those of a Highlights card.
    marked: bool,
}

impl Svg {
    /// The source, with the card's size, which is known once all is written, and the CSS
    /// of its entrance, if it has one. Its background shades from top to bottom if its
    /// palette does.
    fn finish(self) -> Drawing {
        let (width, height) = (self.sizes.width, self.at.height);
        let mut source = String::with_capacity(self.out.len() + 512);
        let _ = write!(
            source,
            "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"{width}\" height=\"{height}\" \
             viewBox=\"0 0 {width} {height}\" font-family=\"'{TEXT}'\">",
        );
        let Palette {
            bg, bg_end, border, ..
        } = self.palette;
        match bg_end {
            Some(end) => {
                let _ = write!(
                    source,
                    "<linearGradient id=\"bt-bg\" x1=\"0\" y1=\"0\" x2=\"0\" y2=\"1\">\
                     <stop offset=\"0\" stop-color=\"{bg}\"/><stop offset=\"1\" \
                     stop-color=\"{end}\"/></linearGradient>\
                     <rect width=\"{width}\" height=\"{height}\" fill=\"url(#bt-bg)\"/>"
                );
            }
            None => {
                let _ = write!(
                    source,
                    "<rect width=\"{width}\" height=\"{height}\" fill=\"{bg}\"/>"
                );
            }
        }
        let _ = write!(
            source,
            "<rect x=\"1\" y=\"1\" width=\"{}\" height=\"{}\" fill=\"none\" stroke=\"{border}\" \
             stroke-width=\"2\"/>",
            width - 2.0,
            height - 2.0,
        );
        source.push_str(&self.out);
        source.push_str("</svg>");
        Drawing {
            source,
            style: self.motion.map(Motion::style),
        }
    }

    /// Text at `x`, on the baseline `y`, in the card's text face, escaped.
    #[expect(
        clippy::too_many_arguments,
        reason = "each is an attribute of the text"
    )]
    fn text(
        &mut self,
        x: f32,
        y: f32,
        size: f32,
        weight: u16,
        fill: Color,
        anchor: &str,
        text: &str,
    ) {
        let _ = write!(
            self.out,
            "<text x=\"{x}\" y=\"{y}\" font-size=\"{size}\" font-weight=\"{weight}\" \
             fill=\"{fill}\" text-anchor=\"{anchor}\">{}</text>",
            escape(text),
        );
    }

    /// `icon`, `size` pixels square, with its top left at `x`, `y`.
    fn icon(&mut self, icon: &[&str], x: f32, y: f32, size: f32, stroke: Color) {
        let scale = size / 24.0;
        let _ = write!(
            self.out,
            "<g transform=\"translate({x} {y}) scale({scale})\" fill=\"none\" stroke=\"{stroke}\" \
             stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\">"
        );
        for path in icon {
            let _ = write!(self.out, "<path d=\"{path}\"/>");
        }
        self.out.push_str("</g>");
    }

    /// Opens a group with the id that the entrance gives to what fades in next, of `kind`,
    /// on an animated card, and says whether it did.
    fn fade(&mut self, kind: &str) -> bool {
        let Some(motion) = &mut self.motion else {
            return false;
        };
        let id = motion.fade(kind);
        let _ = write!(self.out, "<g id=\"{id}\">");
        true
    }

    /// Opens a group with `id` on a card whose parts are marked for a browser to bring in
    /// (FR-SHARE-21), and says whether it did.
    fn mark(&mut self, id: &str) -> bool {
        if self.marked {
            let _ = write!(self.out, "<g id=\"{id}\">");
        }
        self.marked
    }

    /// BuhTig's mark and wordmark, and on a large card, what the card is of: what is left
    /// of the width for the name.
    fn header(&mut self, kind: &str) -> f32 {
        let Palette { accent, bg, fg, .. } = self.palette;
        let Sizes { margin, width, .. } = *self.sizes;
        match self.layout {
            // At the top left, and what the card is of at the top right.
            Layout::Large => {
                let size = 44.0;
                mark(&mut self.out, margin, 46.0, size, accent, bg);
                let _ = write!(
                    self.out,
                    "<text x=\"{}\" y=\"82\" font-family=\"'{DISPLAY}'\" font-size=\"36\" \
                     font-weight=\"800\" fill=\"{fg}\">BuhTig</text>",
                    margin + size + 14.0,
                );
                let muted = self.palette.muted;
                self.text(width - margin, 80.0, 24.0, 400, muted, "end", kind);
                self.sizes.inner()
            }
            // As on a large card, larger.
            Layout::Portrait => {
                let size = 64.0;
                mark(&mut self.out, margin, 80.0, size, accent, bg);
                let _ = write!(
                    self.out,
                    "<text x=\"{}\" y=\"132\" font-family=\"'{DISPLAY}'\" font-size=\"52\" \
                     font-weight=\"800\" fill=\"{fg}\">BuhTig</text>",
                    margin + size + 20.0,
                );
                let muted = self.palette.muted;
                self.text(width - margin, 128.0, 34.0, 400, muted, "end", kind);
                self.sizes.inner()
            }
            // As on a large card, smaller, for a narrower card.
            Layout::Trading => {
                let size = 40.0;
                mark(&mut self.out, margin, 42.0, size, accent, bg);
                let _ = write!(
                    self.out,
                    "<text x=\"{}\" y=\"74\" font-family=\"'{DISPLAY}'\" font-size=\"30\" \
                     font-weight=\"800\" fill=\"{fg}\">BuhTig</text>",
                    margin + size + 12.0,
                );
                let muted = self.palette.muted;
                self.text(width - margin, 72.0, 20.0, 400, muted, "end", kind);
                self.sizes.inner()
            }
            // Small, at the top right, beside the name.
            Layout::Compact => {
                let (size, wordmark) = (20.0, 18.0);
                let wordmark_width = WORDMARK.width("BuhTig", wordmark);
                let right = width - margin;
                let baseline = self.at.title - 5.0;
                let mark_x = right - wordmark_width - 6.0 - size;
                mark(&mut self.out, mark_x, baseline - 15.0, size, accent, bg);
                let _ = write!(
                    self.out,
                    "<text x=\"{right}\" y=\"{baseline}\" font-family=\"'{DISPLAY}'\" \
                     font-size=\"{wordmark}\" font-weight=\"800\" fill=\"{fg}\" \
                     text-anchor=\"end\">BuhTig</text>",
                );
                mark_x - margin - 24.0
            }
        }
    }

    /// The name, `muted` then `name`, at the largest size that fits `width`, cut if none
    /// does.
    fn title(&mut self, muted: &str, name: &str, width: f32) {
        let whole = format!("{muted}{name}");
        let size = self.title_size(&whole, width);
        let fitted = fit(&SEMIBOLD, &whole, size, width);
        let (first, second) = match fitted.char_indices().nth(muted.chars().count()) {
            Some((at, _)) => fitted.split_at(at),
            None => (fitted.as_str(), ""),
        };
        let _ = write!(
            self.out,
            "<text x=\"{}\" y=\"{}\" font-size=\"{size}\" font-weight=\"600\">\
             <tspan fill=\"{}\">{}</tspan><tspan fill=\"{}\">{}</tspan></text>",
            self.sizes.margin,
            self.at.title,
            self.palette.muted,
            escape(first),
            self.palette.fg,
            escape(second),
        );
    }

    /// The name, `name` then `muted` after a space, as [`Svg::title`] sets it.
    fn title_then_muted(&mut self, name: &str, muted: &str, width: f32) {
        let whole = format!("{name} {muted}");
        let size = self.title_size(&whole, width);
        let fitted = fit(&SEMIBOLD, &whole, size, width);
        let (first, second) = match fitted.char_indices().nth(name.chars().count()) {
            Some((at, _)) => fitted.split_at(at),
            None => (fitted.as_str(), ""),
        };
        let _ = write!(
            self.out,
            "<text x=\"{}\" y=\"{}\" font-size=\"{size}\" font-weight=\"600\" \
             xml:space=\"preserve\"><tspan fill=\"{}\">{}</tspan><tspan fill=\"{}\">{}</tspan>\
             </text>",
            self.sizes.margin,
            self.at.title,
            self.palette.fg,
            escape(first),
            self.palette.muted,
            escape(second),
        );
    }

    /// The largest of the layout's title sizes that `title` fits `width` at, or else the
    /// smallest.
    fn title_size(&self, title: &str, width: f32) -> f32 {
        let titles = self.sizes.titles;
        titles
            .iter()
            .copied()
            .find(|size| SEMIBOLD.width(title, *size) <= width)
            .unwrap_or(titles[titles.len() - 1])
    }

    fn description(&mut self, description: Option<&str>) {
        let Some(description) = description else {
            return;
        };
        let Sizes {
            margin,
            description: size,
            description_lines: lines,
            description_line: line_height,
            ..
        } = *self.sizes;
        let muted = self.palette.muted;
        let inner = self.sizes.inner();
        for (line, text) in wrap(&REGULAR, description, size, inner, lines)
            .iter()
            .enumerate()
        {
            let y = self.at.description + line as f32 * line_height;
            self.text(margin, y, size, 400, muted, "start", text);
        }
    }

    /// The figures in a row, as many as fit, those whose value is text in the room left.
    fn figures(&mut self, figures: Vec<Figure>) {
        let Sizes {
            margin,
            value: value_size,
            figure_label: label_size,
            icon: icon_size,
            figure_gap: gap,
            figure_min,
            ..
        } = *self.sizes;
        let inner = self.sizes.inner();
        let animated = self.motion.is_some();
        let indent = icon_size * 1.3125;
        // How wide a value is, as the widest of what it shows as it counts up too.
        let value_width = |value: &str, frames: &[String]| {
            frames
                .iter()
                .map(|frame| SEMIBOLD.width(frame, value_size))
                .fold(SEMIBOLD.width(value, value_size), f32::max)
        };
        let fixed: f32 = figures
            .iter()
            .filter(|figure| !figure.flexible)
            .map(|figure| {
                let label = figure
                    .labels
                    .first()
                    .map_or(0.0, |label| REGULAR.width(label, label_size));
                let frames = figure.frames(animated);
                (indent + value_width(&figure.value, &frames)).max(label)
            })
            .sum();
        let flexible = figures.iter().filter(|figure| figure.flexible).count();
        let gaps = gap * figures.len().saturating_sub(1) as f32;
        let room = match flexible {
            0 => 0.0,
            flexible => (inner - fixed - gaps) / flexible as f32,
        };
        let (y, label_y) = (self.at.figure, self.at.figure_label);
        let mut x = margin;
        for figure in figures {
            let width = match figure.flexible {
                true if room < figure_min => continue,
                true => room,
                false => inner,
            };
            let value = fit(&SEMIBOLD, &figure.value, value_size, width - indent);
            let label = figure
                .labels
                .iter()
                .find(|label| REGULAR.width(label, label_size) <= width)
                .or(figure.labels.last())
                .map(|label| fit(&REGULAR, label, label_size, width))
                .unwrap_or_default();
            let Palette { fg, muted, .. } = self.palette;
            self.icon(figure.icon, x, y - icon_size + 2.0, icon_size, muted);
            let frames = figure.frames(animated);
            let value_x = x + indent;
            let count = match (&mut self.motion, figure.count) {
                (Some(motion), Some(_)) => Some(motion.count(frames.len())),
                _ => None,
            };
            match count {
                Some(count) => {
                    for (at, frame) in frames.iter().enumerate() {
                        let _ = write!(
                            self.out,
                            "<g id=\"bt-f{at}-{count}\"><text x=\"{value_x}\" y=\"{y}\" \
                             font-size=\"{value_size}\" font-weight=\"600\" fill=\"{fg}\" \
                             visibility=\"hidden\">{}</text></g>",
                            escape(frame),
                        );
                    }
                    let _ = write!(self.out, "<g id=\"bt-v{count}\">");
                    self.text(value_x, y, value_size, 600, fg, "start", &value);
                    self.out.push_str("</g>");
                }
                None => {
                    let faded = self.fade("t");
                    self.text(value_x, y, value_size, 600, fg, "start", &value);
                    if faded {
                        self.out.push_str("</g>");
                    }
                }
            }
            self.text(x, label_y, label_size, 400, muted, "start", &label);
            let used =
                (indent + value_width(&value, &frames)).max(REGULAR.width(&label, label_size));
            x += used + gap;
        }
    }

    /// What the chart or the list below says.
    fn label(&mut self, label: &str) {
        let (margin, size) = (self.sizes.margin, self.sizes.label);
        let muted = self.palette.muted;
        self.text(margin, self.at.label, size, 400, muted, "start", label);
    }

    /// Commits per week as a line over the card's width, with the room under it filled.
    fn sparkline(&mut self, weeks: &[u64]) {
        let (margin, inner, height) = (self.sizes.margin, self.sizes.inner(), self.sizes.chart);
        let bottom = self.at.chart + height;
        let points = line_points(weeks, margin, bottom, inner, height);
        let line = path_of(&points);
        let series = self.palette.series;
        // Thicker on a taller chart, but no heavier than a portrait card's text.
        let stroke = (height * 0.06).clamp(2.0, 5.0);
        if let Some(motion) = &mut self.motion {
            motion.line = Some(length(&points));
        }
        // In groups that the entrance draws in, or that a browser does (FR-SHARE-21).
        let (area, drawn) = match self.motion.is_some() || self.marked {
            true => (
                ("<g id=\"bt-area\">", "</g>"),
                ("<g id=\"bt-line\">", "</g>"),
            ),
            false => (("", ""), ("", "")),
        };
        let _ = write!(
            self.out,
            "{}<path d=\"M{margin} {bottom} L{line} L{} {bottom}Z\" fill=\"{series}\" \
             fill-opacity=\"0.16\"/>{}\
             {}<path d=\"M{line}\" fill=\"none\" stroke=\"{series}\" stroke-width=\"{stroke}\" \
             stroke-linecap=\"round\" stroke-linejoin=\"round\"/>{}",
            area.0,
            margin + inner,
            area.1,
            drawn.0,
            drawn.1,
        );
    }

    /// Repositories with their stars, as pills in a row, as many as fit.
    fn pills(&mut self, repositories: &[(String, u64)]) {
        let (margin, inner, size) = (self.sizes.margin, self.sizes.inner(), self.sizes.pill);
        // In proportion to the text, as on a large card.
        let scale = size / 22.0;
        let (star, pad, height, gap) = (
            20.0 * scale,
            18.0 * scale,
            self.sizes.pill_height(),
            12.0 * scale,
        );
        let Palette {
            fg, muted, border, ..
        } = self.palette;
        let top = self.at.chart;
        let mut x = margin;
        for (name, stars) in repositories {
            let count = compact(*stars);
            let name_width = SEMIBOLD.width(name, size);
            let count_width = REGULAR.width(&count, size);
            let width = pad + name_width + 12.0 * scale + star + 6.0 * scale + count_width + pad;
            if x + width > margin + inner {
                break;
            }
            let faded = self.fade("p");
            let _ = write!(
                self.out,
                "<rect x=\"{x}\" y=\"{top}\" width=\"{width}\" height=\"{height}\" \
                 rx=\"{}\" fill=\"none\" stroke=\"{border}\" stroke-width=\"2\"/>",
                height / 2.0,
            );
            let baseline = top + 30.0 * scale;
            self.text(x + pad, baseline, size, 600, fg, "start", name);
            let star_x = x + pad + name_width + 12.0 * scale;
            self.icon(icons::STAR, star_x, top + 12.0 * scale, star, muted);
            let count_x = star_x + star + 6.0 * scale;
            self.text(count_x, baseline, size, 400, muted, "start", &count);
            if faded {
                self.out.push_str("</g>");
            }
            x += width + gap;
        }
    }

    /// Where the dashboard is, at the bottom left, and `when` at the bottom right.
    fn footer(&mut self, address: &str, when: &str) {
        let (margin, size) = (self.sizes.margin, self.sizes.footer);
        let muted = self.palette.muted;
        let right = self.sizes.width - margin;
        let when_width = REGULAR.width(when, size);
        let room = self.sizes.inner() - when_width - 32.0;
        let address = fit(&REGULAR, address, size, room);
        let y = self.at.footer;
        self.text(margin, y, size, 400, muted, "start", &address);
        self.text(right, y, size, 400, muted, "end", when);
    }
}

/// Commits per week as the points of a line from `x` to `x + width`, the busiest week
/// `height` above `bottom` and a week of none on it. No weeks lie flat on `bottom`, and one
/// week lies flat at its height.
pub(super) fn line_points(
    weeks: &[u64],
    x: f32,
    bottom: f32,
    width: f32,
    height: f32,
) -> Vec<(f32, f32)> {
    let most = weeks.iter().copied().max().unwrap_or(0).max(1) as f32;
    let step = width / weeks.len().saturating_sub(1).max(1) as f32;
    match weeks {
        [] => vec![(x, bottom), (x + width, bottom)],
        [only] => {
            let y = bottom - *only as f32 / most * height;
            vec![(x, y), (x + width, y)]
        }
        weeks => weeks
            .iter()
            .enumerate()
            .map(|(week, commits)| {
                (
                    x + week as f32 * step,
                    bottom - *commits as f32 / most * height,
                )
            })
            .collect(),
    }
}

/// `points` as the coordinates of a path's line, after its `M`: `x y Lx y…`.
pub(super) fn path_of(points: &[(f32, f32)]) -> String {
    let line: Vec<String> = points
        .iter()
        .map(|(x, y)| format!("{x:.1} {y:.1}"))
        .collect();
    line.join(" L")
}

/// The length of the line through `points`.
pub(super) fn length(points: &[(f32, f32)]) -> f32 {
    points
        .windows(2)
        .map(|pair| {
            let [(x0, y0), (x1, y1)] = [pair[0], pair[1]];
            (x1 - x0).hypot(y1 - y0)
        })
        .sum()
}

/// BuhTig's mark, as its favicon draws it, `size` pixels square with its top left at `x`,
/// `y`: a "B" in `bg` on a disc of `accent`.
pub(super) fn mark(out: &mut String, x: f32, y: f32, size: f32, accent: Color, bg: Color) {
    let _ = write!(
        out,
        "<g transform=\"translate({x} {y}) scale({})\">\
         <circle cx=\"16\" cy=\"16\" r=\"16\" fill=\"{accent}\"/>\
         <path d=\"M0 70V0H19.5A16 16 0 0 1 19.5 32H0M19.5 32H21.5A19 19 0 0 1 21.5 70H0\" \
         transform=\"translate(12 8.65) scale(0.21)\" fill=\"none\" stroke=\"{bg}\" \
         stroke-width=\"16.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></g>",
        size / 32.0,
    );
}

/// `text` as wide as `width` at most at `size`, cut with "…" if it is wider.
pub(super) fn fit(face: &Face, text: &str, size: f32, width: f32) -> String {
    if face.width(text, size) <= width {
        return text.to_owned();
    }
    let mut chars: Vec<char> = text.chars().collect();
    while chars.pop().is_some() {
        let cut: String = chars.iter().collect();
        let cut = format!("{}…", cut.trim_end());
        if face.width(&cut, size) <= width {
            return cut;
        }
    }
    "…".to_owned()
}

/// `text` in at most `lines` lines as wide as `width` at most at `size`, broken between
/// words where it can be, and the last line cut with "…" if the text goes on.
fn wrap(face: &Face, text: &str, size: f32, width: f32, lines: usize) -> Vec<String> {
    let mut wrapped = Vec::new();
    let mut rest = text.trim();
    while !rest.is_empty() && wrapped.len() < lines {
        if wrapped.len() + 1 == lines || face.width(rest, size) <= width {
            wrapped.push(fit(face, rest, size, width));
            break;
        }
        // The longest start that ends before a space and fits.
        let mut end = rest
            .char_indices()
            .filter(|(_, c)| *c == ' ')
            .map(|(at, _)| at)
            .take_while(|at| face.width(&rest[..*at], size) <= width)
            .last()
            .unwrap_or(0);
        if end == 0 {
            // A word longer than a line: as much of it as fits, at least a character.
            let first = rest.chars().next().map_or(1, char::len_utf8);
            end = rest
                .char_indices()
                .map(|(at, c)| at + c.len_utf8())
                .take_while(|end| face.width(&rest[..*end], size) <= width)
                .last()
                .unwrap_or(first);
        }
        wrapped.push(rest[..end].trim_end().to_owned());
        rest = rest[end..].trim_start();
    }
    wrapped
}

fn escape(text: &str) -> String {
    crate::preview::escape(text)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn text_is_cut_to_fit() {
        assert_eq!(fit(&REGULAR, "widget", 20.0, 1000.0), "widget");
        let cut = fit(&REGULAR, &"word ".repeat(50), 20.0, 300.0);
        assert!(cut.starts_with("word word") && cut.ends_with('…'), "{cut}");
        assert!(!cut.ends_with(" …"), "{cut}");
        assert!(REGULAR.width(&cut, 20.0) <= 300.0);
        assert_eq!(fit(&REGULAR, "widget", 20.0, 1.0), "…");
    }

    #[test]
    fn text_wraps_between_words() {
        let text = "A fast and small web framework, for all of us, and for everyone else too, \
                    with more words than three lines of it can hold";
        let lines = wrap(&REGULAR, text, 26.0, 400.0, 3);
        assert_eq!(lines.len(), 3, "{lines:?}");
        for line in &lines {
            assert!(REGULAR.width(line, 26.0) <= 400.0, "{line}");
            assert!(!line.starts_with(' ') && !line.ends_with(' '), "{line:?}");
        }
        assert!(lines[2].ends_with('…'), "{lines:?}");
        assert_eq!(lines[0].split(' ').next(), Some("A"));
        // Words are kept whole when they fit on a line.
        let joined = lines[..2].join(" ");
        assert!(text.starts_with(&joined), "{joined}");
        assert_eq!(wrap(&REGULAR, "short", 26.0, 400.0, 3), ["short"]);
        assert!(wrap(&REGULAR, "", 26.0, 400.0, 3).is_empty());
    }

    #[test]
    fn words_longer_than_a_line_are_broken() {
        let lines = wrap(&REGULAR, &"x".repeat(200), 26.0, 300.0, 2);
        assert_eq!(lines.len(), 2);
        assert!(lines[0].chars().all(|c| c == 'x'));
        assert!(lines[1].ends_with('…'));
    }

    /// FR-ANIM-05: numbers count up from 0, easing out, and never past their value.
    #[test]
    fn numbers_count_up_to_their_value() {
        // Easing out: the first steps are the largest. The 8th frame would show 12.3K, as
        // the value does, so the value shows instead.
        assert_eq!(
            count_up(12_345, "12.3K"),
            ["0", "4.1K", "7.1K", "9.3K", "10.8K", "11.7K", "12.2K"]
        );
        // A count-up ends as soon as a frame would show the value.
        assert_eq!(count_up(3, "3"), ["0", "0", "1", "2", "2", "2", "2", "2"]);
        assert_eq!(
            count_up(100, "100"),
            ["0", "33", "57", "75", "87", "94", "98", "99"]
        );
        assert!(count_up(0, "0").is_empty());
        // What counts up to a value written otherwise, as "1K+", shows every frame.
        assert_eq!(count_up(1000, "1K+").len(), FRAMES);
        let mut last = 0.0;
        for frame in count_up(999_999, "1M") {
            let value: f64 = frame.trim_end_matches('K').parse().unwrap();
            let value = if frame.ends_with('K') {
                value * 1000.0
            } else {
                value
            };
            assert!(value >= last, "{frame}");
            last = value;
        }
    }

    #[test]
    fn compact_cards_are_as_tall_as_what_they_show() {
        let all = compact_at(true, true, Some(COMPACT.chart));
        let none = compact_at(false, false, None);
        assert!(none.height < all.height);
        assert!(all.description < all.figure && all.figure_label < all.label);
        assert!(all.chart + COMPACT.chart < all.footer && all.footer < all.height);
        assert_eq!(
            compact_at(false, true, None).figure,
            compact_at(true, true, None).figure - (all.description - all.title)
        );
    }

    #[test]
    fn lines_are_measured() {
        assert_eq!(length(&[(0.0, 0.0), (3.0, 4.0), (3.0, 10.0)]), 11.0);
        assert_eq!(length(&[(0.0, 0.0)]), 0.0);
    }
}
