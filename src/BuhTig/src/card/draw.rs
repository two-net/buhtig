//! The SVG source of a summary card (FR-SHARE-02): BuhTig's mark and wordmark (CON-10), the
//! resource's name and description, its figures, and its commit activity or most-starred
//! repositories, above where its dashboard is. Its colors are the UI's, light or dark
//! (`src/styles.css`), whose contrast `scripts/palette.test.mjs` checks (NFR-UX-02), and
//! every figure is said in words beside its icon, not by color alone (NFR-UX-05).
//!
//! Text from GitHub is escaped (NFR-SEC-03), and cut to the room it has.

use std::fmt::Write;

use super::render::{DISPLAY, Face, HEIGHT, REGULAR, SEMIBOLD, TEXT, WIDTH};
use super::{
    ACTIVITY_NONE, AS_OF, Card, FORKS, ISSUES, LANGUAGE, MOST_STARRED, ORGANIZATION, Organization,
    PULLS, RELEASE, REPOSITORIES, REPOSITORY, Release, Repository, STARS, Subject, Theme, activity,
    compact, released,
};

/// The room left and right of everything.
const MARGIN: f32 = 64.0;

/// The width that the card's content has.
const INNER: f32 = WIDTH as f32 - 2.0 * MARGIN;

/// The sizes a name is set at, the largest that fits it.
const TITLE_SIZES: [f32; 3] = [56.0, 48.0, 40.0];

/// The most lines a description takes.
const DESCRIPTION_LINES: usize = 3;

/// The room between figures.
const FIGURE_GAP: f32 = 56.0;

/// The least room a figure with text for its value, such as a release's tag, is given.
const FIGURE_MIN: f32 = 140.0;

/// The most-starred repositories that an organization's card shows.
const TOP: usize = 5;

/// A theme's colors, from the UI's (`src/styles.css`).
pub(super) struct Palette {
    /// `--bg`.
    pub(super) bg: &'static str,
    /// `--fg`.
    pub(super) fg: &'static str,
    /// `--fg-muted`.
    pub(super) muted: &'static str,
    /// `--border`.
    pub(super) border: &'static str,
    /// `--fg-accent`, which BuhTig's mark is on, as in the favicon.
    pub(super) accent: &'static str,
    /// `--s1`, the first of the charts' series.
    pub(super) series: &'static str,
}

pub(super) const LIGHT: Palette = Palette {
    bg: "#ffffff",
    fg: "#1f2328",
    muted: "#59636e",
    border: "#d1d9e0",
    accent: "#0969da",
    series: "#2a78d6",
};

const DARK: Palette = Palette {
    bg: "#0d1117",
    fg: "#f0f6fc",
    muted: "#9198a1",
    border: "#3d444d",
    accent: "#4493f8",
    series: "#3987e5",
};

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
}

/// The SVG source of `card` in `theme`.
pub(super) fn source(card: &Card, theme: Theme) -> String {
    let mut svg = Svg::new(match theme {
        Theme::Light => &LIGHT,
        Theme::Dark => &DARK,
    });
    match &card.subject {
        Subject::Repository(repository) => repository_card(&mut svg, repository),
        Subject::Organization(organization) => organization_card(&mut svg, organization),
    }
    svg.footer(&card.address, &AS_OF.replace("{day}", &card.day));
    svg.finish()
}

fn repository_card(svg: &mut Svg, repository: &Repository) {
    svg.header(REPOSITORY);
    svg.title(&format!("{}/", repository.owner), &repository.repo);
    svg.description(repository.description.as_deref());
    let mut figures = Vec::new();
    if let Some(stars) = repository.stars {
        figures.push(Figure::number(icons::STAR, stars, STARS));
    }
    if let Some(forks) = repository.forks {
        figures.push(Figure::number(icons::FORK, forks, FORKS));
    }
    if let Some(open) = &repository.open {
        figures.push(Figure::number(icons::ISSUE, open.issues, ISSUES));
        figures.push(Figure::number(icons::PULL, open.pulls, PULLS));
    }
    if let Some(Release { tag, day }) = &repository.release {
        let mut labels = Vec::new();
        if let Some(day) = day {
            labels.push(released(day));
        }
        labels.push(RELEASE.to_owned());
        figures.push(Figure::text(icons::TAG, tag, labels));
    }
    svg.figures(figures);
    if let Some(weeks) = &repository.weeks {
        let commits: u64 = weeks.iter().sum();
        let label = match commits {
            0 => ACTIVITY_NONE.to_owned(),
            commits => activity(commits),
        };
        svg.label(&label);
        svg.sparkline(weeks);
    }
}

fn organization_card(svg: &mut Svg, organization: &Organization) {
    svg.header(ORGANIZATION);
    match &organization.name {
        Some(name) if name != &organization.login => {
            svg.title_then_muted(name, &organization.login);
        }
        _ => svg.title("", &organization.login),
    }
    svg.description(organization.description.as_deref());
    let Some(repositories) = &organization.repositories else {
        return;
    };
    let count = match repositories.truncated {
        true => format!("{}+", compact(repositories.count)),
        false => compact(repositories.count),
    };
    let mut figures = vec![
        Figure {
            icon: icons::REPO,
            value: count,
            labels: vec![REPOSITORIES.to_owned()],
            flexible: false,
        },
        Figure::number(icons::STAR, repositories.stars, STARS),
    ];
    if let Some(language) = &repositories.language {
        figures.push(Figure::text(
            icons::CODE,
            language,
            vec![LANGUAGE.to_owned()],
        ));
    }
    svg.figures(figures);
    if !repositories.top.is_empty() {
        svg.label(MOST_STARRED);
        svg.pills(&repositories.top[..repositories.top.len().min(TOP)]);
    }
}

/// One of a card's figures: its value beside its icon, and what it is below.
struct Figure {
    icon: &'static [&'static str],
    value: String,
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
            labels: vec![label.to_owned()],
            flexible: false,
        }
    }

    fn text(icon: &'static [&'static str], value: &str, labels: Vec<String>) -> Figure {
        Figure {
            icon,
            value: value.to_owned(),
            labels,
            flexible: true,
        }
    }
}

/// Where each part of a card sits: the baselines of its text, and the tops of the rest.
mod at {
    pub const WORDMARK: f32 = 82.0;
    pub const MARK: f32 = 46.0;
    pub const TITLE: f32 = 176.0;
    pub const DESCRIPTION: f32 = 226.0;
    pub const DESCRIPTION_LINE: f32 = 37.0;
    pub const FIGURE: f32 = 396.0;
    pub const FIGURE_LABEL: f32 = 430.0;
    pub const LABEL: f32 = 488.0;
    pub const CHART: f32 = 504.0;
    pub const CHART_HEIGHT: f32 = 50.0;
    pub const FOOTER: f32 = 598.0;
}

/// A card's SVG source, as it is written.
struct Svg {
    out: String,
    palette: &'static Palette,
}

impl Svg {
    fn new(palette: &'static Palette) -> Svg {
        let mut out = String::with_capacity(8 * 1024);
        let _ = write!(
            out,
            "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"{WIDTH}\" height=\"{HEIGHT}\" \
             viewBox=\"0 0 {WIDTH} {HEIGHT}\" font-family=\"'{TEXT}'\">\
             <rect width=\"{WIDTH}\" height=\"{HEIGHT}\" fill=\"{}\"/>\
             <rect x=\"1\" y=\"1\" width=\"{}\" height=\"{}\" fill=\"none\" stroke=\"{}\" \
             stroke-width=\"2\"/>",
            palette.bg,
            WIDTH - 2,
            HEIGHT - 2,
            palette.border,
        );
        Svg { out, palette }
    }

    fn finish(mut self) -> String {
        self.out.push_str("</svg>");
        self.out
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
        fill: &str,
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
    fn icon(&mut self, icon: &[&str], x: f32, y: f32, size: f32, stroke: &str) {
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

    /// BuhTig's mark, as its favicon draws it, and its wordmark, at the top left, and what
    /// the card is of at the top right.
    fn header(&mut self, kind: &str) {
        let Palette { accent, bg, fg, .. } = self.palette;
        let size = 44.0;
        mark(&mut self.out, MARGIN, at::MARK, size, accent, bg);
        let _ = write!(
            self.out,
            "<text x=\"{}\" y=\"{}\" font-family=\"'{DISPLAY}'\" font-size=\"36\" \
             font-weight=\"800\" fill=\"{fg}\">BuhTig</text>",
            MARGIN + size + 14.0,
            at::WORDMARK,
        );
        let muted = self.palette.muted;
        self.text(
            WIDTH as f32 - MARGIN,
            at::WORDMARK - 2.0,
            24.0,
            400,
            muted,
            "end",
            kind,
        );
    }

    /// The name, `muted` then `name`, at the largest size that fits it, cut if none does.
    fn title(&mut self, muted: &str, name: &str) {
        let whole = format!("{muted}{name}");
        let size = title_size(&whole);
        let fitted = fit(&SEMIBOLD, &whole, size, INNER);
        let (first, second) = match fitted.char_indices().nth(muted.chars().count()) {
            Some((at, _)) => fitted.split_at(at),
            None => (fitted.as_str(), ""),
        };
        let _ = write!(
            self.out,
            "<text x=\"{MARGIN}\" y=\"{}\" font-size=\"{size}\" font-weight=\"600\">\
             <tspan fill=\"{}\">{}</tspan><tspan fill=\"{}\">{}</tspan></text>",
            at::TITLE,
            self.palette.muted,
            escape(first),
            self.palette.fg,
            escape(second),
        );
    }

    /// The name, `name` then `muted` after a space, as [`Svg::title`] sets it.
    fn title_then_muted(&mut self, name: &str, muted: &str) {
        let whole = format!("{name} {muted}");
        let size = title_size(&whole);
        let fitted = fit(&SEMIBOLD, &whole, size, INNER);
        let (first, second) = match fitted.char_indices().nth(name.chars().count()) {
            Some((at, _)) => fitted.split_at(at),
            None => (fitted.as_str(), ""),
        };
        let _ = write!(
            self.out,
            "<text x=\"{MARGIN}\" y=\"{}\" font-size=\"{size}\" font-weight=\"600\" \
             xml:space=\"preserve\"><tspan fill=\"{}\">{}</tspan><tspan fill=\"{}\">{}</tspan>\
             </text>",
            at::TITLE,
            self.palette.fg,
            escape(first),
            self.palette.muted,
            escape(second),
        );
    }

    fn description(&mut self, description: Option<&str>) {
        let Some(description) = description else {
            return;
        };
        let size = 26.0;
        let muted = self.palette.muted;
        for (line, text) in wrap(&REGULAR, description, size, INNER, DESCRIPTION_LINES)
            .iter()
            .enumerate()
        {
            let y = at::DESCRIPTION + line as f32 * at::DESCRIPTION_LINE;
            self.text(MARGIN, y, size, 400, muted, "start", text);
        }
    }

    /// The figures in a row, as many as fit, those whose value is text in the room left.
    fn figures(&mut self, figures: Vec<Figure>) {
        let (value_size, label_size, icon_size) = (40.0, 20.0, 32.0);
        let indent = icon_size + 10.0;
        let fixed: f32 = figures
            .iter()
            .filter(|figure| !figure.flexible)
            .map(|figure| {
                let label = figure
                    .labels
                    .first()
                    .map_or(0.0, |label| REGULAR.width(label, label_size));
                (indent + SEMIBOLD.width(&figure.value, value_size)).max(label)
            })
            .sum();
        let flexible = figures.iter().filter(|figure| figure.flexible).count();
        let gaps = FIGURE_GAP * figures.len().saturating_sub(1) as f32;
        let room = match flexible {
            0 => 0.0,
            flexible => (INNER - fixed - gaps) / flexible as f32,
        };
        let mut x = MARGIN;
        for figure in figures {
            let width = match figure.flexible {
                true if room < FIGURE_MIN => continue,
                true => room,
                false => INNER,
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
            self.icon(
                figure.icon,
                x,
                at::FIGURE - icon_size + 2.0,
                icon_size,
                muted,
            );
            self.text(x + indent, at::FIGURE, value_size, 600, fg, "start", &value);
            self.text(x, at::FIGURE_LABEL, label_size, 400, muted, "start", &label);
            let used = (indent + SEMIBOLD.width(&value, value_size))
                .max(REGULAR.width(&label, label_size));
            x += used + FIGURE_GAP;
        }
    }

    /// What the chart or the list below says.
    fn label(&mut self, label: &str) {
        let muted = self.palette.muted;
        self.text(MARGIN, at::LABEL, 20.0, 400, muted, "start", label);
    }

    /// Commits per week as a line over the card's width, with the room under it filled.
    fn sparkline(&mut self, weeks: &[u64]) {
        let bottom = at::CHART + at::CHART_HEIGHT;
        let most = weeks.iter().copied().max().unwrap_or(0).max(1) as f32;
        let step = INNER / weeks.len().saturating_sub(1).max(1) as f32;
        let points: Vec<(f32, f32)> = match weeks {
            [] => vec![(MARGIN, bottom), (MARGIN + INNER, bottom)],
            [only] => {
                let y = bottom - *only as f32 / most * at::CHART_HEIGHT;
                vec![(MARGIN, y), (MARGIN + INNER, y)]
            }
            weeks => weeks
                .iter()
                .enumerate()
                .map(|(week, commits)| {
                    (
                        MARGIN + week as f32 * step,
                        bottom - *commits as f32 / most * at::CHART_HEIGHT,
                    )
                })
                .collect(),
        };
        let line: Vec<String> = points
            .iter()
            .map(|(x, y)| format!("{x:.1} {y:.1}"))
            .collect();
        let line = line.join(" L");
        let series = self.palette.series;
        let _ = write!(
            self.out,
            "<path d=\"M{MARGIN} {bottom} L{line} L{} {bottom}Z\" fill=\"{series}\" \
             fill-opacity=\"0.16\"/>\
             <path d=\"M{line}\" fill=\"none\" stroke=\"{series}\" stroke-width=\"3\" \
             stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
            MARGIN + INNER,
        );
    }

    /// Repositories with their stars, as pills in a row, as many as fit.
    fn pills(&mut self, repositories: &[(String, u64)]) {
        let (size, star, pad, height) = (22.0, 20.0, 18.0, 44.0);
        let Palette {
            fg, muted, border, ..
        } = self.palette;
        let mut x = MARGIN;
        for (name, stars) in repositories {
            let count = compact(*stars);
            let name_width = SEMIBOLD.width(name, size);
            let count_width = REGULAR.width(&count, size);
            let width = pad + name_width + 12.0 + star + 6.0 + count_width + pad;
            if x + width > MARGIN + INNER {
                break;
            }
            let _ = write!(
                self.out,
                "<rect x=\"{x}\" y=\"{}\" width=\"{width}\" height=\"{height}\" \
                 rx=\"{}\" fill=\"none\" stroke=\"{border}\" stroke-width=\"2\"/>",
                at::CHART,
                height / 2.0,
            );
            let baseline = at::CHART + 30.0;
            self.text(x + pad, baseline, size, 600, fg, "start", name);
            let star_x = x + pad + name_width + 12.0;
            self.icon(icons::STAR, star_x, at::CHART + 12.0, star, muted);
            self.text(
                star_x + star + 6.0,
                baseline,
                size,
                400,
                muted,
                "start",
                &count,
            );
            x += width + 12.0;
        }
    }

    /// Where the dashboard is, at the bottom left, and `when` at the bottom right.
    fn footer(&mut self, address: &str, when: &str) {
        let size = 20.0;
        let muted = self.palette.muted;
        let right = WIDTH as f32 - MARGIN;
        let when_width = REGULAR.width(when, size);
        let address = fit(&REGULAR, address, size, INNER - when_width - 32.0);
        self.text(MARGIN, at::FOOTER, size, 400, muted, "start", &address);
        self.text(right, at::FOOTER, size, 400, muted, "end", when);
    }
}

/// BuhTig's mark, as its favicon draws it, `size` pixels square with its top left at `x`,
/// `y`: a "B" in `bg` on a disc of `accent`.
pub(super) fn mark(out: &mut String, x: f32, y: f32, size: f32, accent: &str, bg: &str) {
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

/// The largest of [`TITLE_SIZES`] that `title` fits at, or else the smallest.
fn title_size(title: &str) -> f32 {
    TITLE_SIZES
        .into_iter()
        .find(|size| SEMIBOLD.width(title, *size) <= INNER)
        .unwrap_or(TITLE_SIZES[TITLE_SIZES.len() - 1])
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
}
