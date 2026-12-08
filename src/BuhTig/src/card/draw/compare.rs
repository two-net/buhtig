//! The SVG source of a comparison's card (FR-SHARE-15), 1200 by 630 pixels, with the parts of
//! a large card: BuhTig's mark and wordmark, both names, the figures of both sides in pairs,
//! each side in a column under its name and its line, a solid one for the first and a dashed
//! one for the second (FR-COMP-03), how far apart each pair of counts is, and both
//! repositories' commit activities on one scale, above where the comparison is.
//!
//! It never says which side is better, in words, marks or colors (FR-COMP-06): both sides are
//! drawn alike, in the same colors, but for their lines, and a difference has no sign.

use std::fmt::Write;

use super::{Drawing, LARGE, LARGE_AT, Svg, fit, icons};
use crate::card::render::{REGULAR, SEMIBOLD};
use crate::card::theme::Palette;
use crate::card::{
    AS_OF, COMMITS, COMMITS_PER_WEEK, COMPARISON, Card, DIFFERENCE, FORKS, ISSUES, LANGUAGE,
    Layout, NO_RELEASES, NONE, Organization, PULLS, RELEASE, REPOSITORIES, Release, Repository,
    SAME, STARS, TOTAL_FORKS, TOTAL_STARS, VS, compact,
};

/// The sizes that both names are set at, the largest that fits them.
const TITLES: [f32; 3] = [48.0, 40.0, 34.0];

/// The baselines of the names, and of the columns' heads, and where the line below them is.
const TITLE: f32 = 156.0;
const HEAD: f32 = 210.0;
const RULE: f32 = 228.0;

/// The baseline of the first pair, how far apart pairs are above a chart, and else, and how
/// many there are at most.
const ROW: f32 = 264.0;
const ROW_STEP: f32 = 37.0;
const ROW_STEP_UNCHARTED: f32 = 50.0;
const ROWS: usize = 6;

/// What the chart says, and its top and height.
const CHART_LABEL: f32 = 486.0;
const CHART: f32 = 498.0;
const CHART_HEIGHT: f32 = 54.0;

/// Where what a pair is of starts, after its icon, and where each side's column starts, and
/// how wide it is. The difference ends at the right margin.
const LABEL_X: f32 = 98.0;
const COLUMNS: [f32; 2] = [392.0, 664.0];
const COLUMN: f32 = 252.0;

/// The sizes of the columns' heads, of what a pair is of, its icon, a figure, what follows it,
/// a figure that a side has not, and the difference.
const HEAD_SIZE: f32 = 24.0;
const LABEL: f32 = 20.0;
const ICON: f32 = 22.0;
const VALUE: f32 = 26.0;
const AFTER: f32 = 18.0;
const ABSENT: f32 = 22.0;
const APART: f32 = 22.0;

/// How long the line that marks a side is, and the room after it.
const KEY: f32 = 28.0;
const KEY_GAP: f32 = 10.0;

/// The width of the lines that mark the sides and draw their commits, and the dashes of the
/// second side's, in the key and on the chart.
const STROKE: f32 = 3.0;
const KEY_DASHES: &str = "6 4";
const CHART_DASHES: &str = "10 7";

/// One side's figure of a pair.
enum Cell {
    /// A count, written compactly, as "12.3K", or as at least that many, as "1K+".
    Count { count: u64, more: bool },
    /// Text, such as a release's tag, and what is said after it, such as its day.
    Text(String, Option<String>),
    /// That the side has none, such as no release.
    Absent(&'static str),
}

/// Both sides' figures of a kind, such as their stars.
struct Pair {
    icon: &'static [&'static str],
    label: &'static str,
    cells: [Cell; 2],
}

impl Pair {
    /// A pair of the counts that `count` reads of `sides`, if both have one.
    fn counts<T>(
        icon: &'static [&'static str],
        label: &'static str,
        sides: &[T; 2],
        count: impl Fn(&T) -> Option<u64>,
    ) -> Option<Pair> {
        let [first, second] = sides;
        let more = false;
        Some(Pair {
            icon,
            label,
            cells: [
                Cell::Count {
                    count: count(first)?,
                    more,
                },
                Cell::Count {
                    count: count(second)?,
                    more,
                },
            ],
        })
    }

    /// How far apart its counts are, or that they are the same, without saying which is
    /// the larger. Nothing for text, or for a count that may be more than it says.
    fn difference(&self) -> Option<String> {
        match &self.cells {
            [
                Cell::Count {
                    count: first,
                    more: false,
                },
                Cell::Count {
                    count: second,
                    more: false,
                },
            ] => Some(match first.abs_diff(*second) {
                0 => SAME.to_owned(),
                apart => compact(apart),
            }),
            _ => None,
        }
    }
}

/// The source of the card of `card`, which compares the repositories `sides`.
pub(super) fn repositories(card: &Card, sides: &[Repository; 2], palette: Palette) -> Drawing {
    let mut pairs = Vec::new();
    pairs.extend(Pair::counts(icons::STAR, STARS, sides, |side| side.stars));
    pairs.extend(Pair::counts(icons::FORK, FORKS, sides, |side| side.forks));
    pairs.extend(Pair::counts(icons::ISSUE, ISSUES, sides, |side| {
        side.issues
    }));
    pairs.extend(Pair::counts(icons::PULL, PULLS, sides, |side| side.pulls));
    let release = |side: &Repository| match &side.release {
        Some(Release { tag, day }) => Some(Cell::Text(tag.clone(), day.clone())),
        None if side.unreleased => Some(Cell::Absent(NO_RELEASES)),
        None => None,
    };
    let [first, second] = sides;
    if let (Some(first), Some(second)) = (release(first), release(second)) {
        pairs.push(Pair {
            icon: icons::TAG,
            label: RELEASE,
            cells: [first, second],
        });
    }
    pairs.extend(Pair::counts(icons::PULSE, COMMITS, sides, |side| {
        side.weeks.as_ref().map(|weeks| weeks.iter().sum())
    }));
    let names = sides
        .each_ref()
        .map(|side| format!("{}/{}", side.owner, side.repo));
    let weeks = first.weeks.as_deref().zip(second.weeks.as_deref());
    let mut svg = svg(palette);
    svg.header(COMPARISON);
    svg.names(&names[0], &names[1]);
    svg.heads(&names, &pairs);
    svg.pairs(&pairs, weeks.is_some());
    if let Some((first, second)) = weeks {
        let (margin, muted) = (LARGE.margin, svg.palette.muted);
        svg.text(
            margin,
            CHART_LABEL,
            LABEL,
            400,
            muted,
            "start",
            COMMITS_PER_WEEK,
        );
        svg.lines([first, second]);
    }
    svg.footer(&card.address, &AS_OF.replace("{day}", &card.day));
    svg.finish()
}

/// The source of the card of `card`, which compares the organizations `sides`.
pub(super) fn organizations(card: &Card, sides: &[Organization; 2], palette: Palette) -> Drawing {
    let mut pairs = Vec::new();
    let [first, second] = sides;
    if let (Some(first), Some(second)) = (&first.repositories, &second.repositories) {
        let cell = |count: u64, more: bool| Cell::Count { count, more };
        pairs.push(Pair {
            icon: icons::REPO,
            label: REPOSITORIES,
            cells: [
                cell(first.count, first.truncated),
                cell(second.count, second.truncated),
            ],
        });
    }
    pairs.extend(Pair::counts(icons::STAR, TOTAL_STARS, sides, |side| {
        side.stars
    }));
    pairs.extend(Pair::counts(icons::FORK, TOTAL_FORKS, sides, |side| {
        side.forks
    }));
    // A side whose repositories are known, none of which has a language, has none.
    let language = |side: &Organization| match &side.language {
        Some(language) => Some(Cell::Text(language.clone(), None)),
        None => side.repositories.as_ref().map(|_| Cell::Absent(NONE)),
    };
    if (first.language.is_some() || second.language.is_some())
        && let (Some(first), Some(second)) = (language(first), language(second))
    {
        pairs.push(Pair {
            icon: icons::CODE,
            label: LANGUAGE,
            cells: [first, second],
        });
    }
    let names = sides.each_ref().map(|side| side.login.clone());
    let mut svg = svg(palette);
    svg.header(COMPARISON);
    svg.names(&names[0], &names[1]);
    svg.heads(&names, &pairs);
    svg.pairs(&pairs, false);
    svg.footer(&card.address, &AS_OF.replace("{day}", &card.day));
    svg.finish()
}

/// A large card's source in `palette`, still.
fn svg(palette: Palette) -> Svg {
    Svg {
        out: String::with_capacity(8 * 1024),
        palette,
        sizes: &LARGE,
        at: LARGE_AT,
        layout: Layout::Large,
        motion: None,
        marked: false,
    }
}

impl Svg {
    /// Both names, with "vs" muted between them, at the largest size that fits the card's
    /// width, each cut to the room the other leaves it if none does.
    fn names(&mut self, first: &str, second: &str) {
        let width = self.sizes.inner();
        let vs = format!(" {VS} ");
        let size = TITLES
            .into_iter()
            .find(|size| SEMIBOLD.width(&format!("{first}{vs}{second}"), *size) <= width)
            .unwrap_or(TITLES[TITLES.len() - 1]);
        let room = width - SEMIBOLD.width(&vs, size);
        let widths = [first, second].map(|name| SEMIBOLD.width(name, size));
        // The shorter name whole, if it takes half the room at most, and the other in the rest.
        let rooms = match widths {
            [first, _] if first <= room / 2.0 => [first, room - first],
            [_, second] if second <= room / 2.0 => [room - second, second],
            _ => [room / 2.0; 2],
        };
        let first = fit(&SEMIBOLD, first, size, rooms[0]);
        let second = fit(&SEMIBOLD, second, size, rooms[1]);
        let Palette { fg, muted, .. } = self.palette;
        let _ = write!(
            self.out,
            "<text x=\"{}\" y=\"{TITLE}\" font-size=\"{size}\" font-weight=\"600\" \
             xml:space=\"preserve\"><tspan fill=\"{fg}\">{}</tspan><tspan fill=\"{muted}\">{}\
             </tspan><tspan fill=\"{fg}\">{}</tspan></text>",
            self.sizes.margin,
            super::escape(&first),
            super::escape(&vs),
            super::escape(&second),
        );
    }

    /// Above each side's column, its line and its name, and above the differences, what they
    /// are, if any of `pairs` has one, then a line below them all.
    fn heads(&mut self, names: &[String; 2], pairs: &[Pair]) {
        let Palette {
            fg, muted, border, ..
        } = self.palette;
        let (margin, right) = (self.sizes.margin, self.sizes.width - self.sizes.margin);
        for (side, (name, x)) in names.iter().zip(COLUMNS).enumerate() {
            self.key(x, HEAD - 8.0, side);
            let name = fit(&SEMIBOLD, name, HEAD_SIZE, COLUMN - KEY - KEY_GAP);
            self.text(x + KEY + KEY_GAP, HEAD, HEAD_SIZE, 600, fg, "start", &name);
        }
        if pairs.iter().any(|pair| pair.difference().is_some()) {
            self.text(right, HEAD, LABEL, 400, muted, "end", DIFFERENCE);
        }
        let _ = write!(
            self.out,
            "<path d=\"M{margin} {RULE}H{right}\" fill=\"none\" stroke=\"{border}\" \
             stroke-width=\"2\"/>"
        );
    }

    /// The line that marks the `side` of a comparison, from `x` at the height `y`: solid for
    /// the first, dashed for the second, as the comparison's own key draws them.
    fn key(&mut self, x: f32, y: f32, side: usize) {
        let series = self.palette.series;
        let dashes = match side {
            0 => String::new(),
            _ => format!(" stroke-dasharray=\"{KEY_DASHES}\""),
        };
        let _ = write!(
            self.out,
            "<path d=\"M{x} {y}H{}\" fill=\"none\" stroke=\"{series}\" \
             stroke-width=\"{STROKE}\"{dashes}/>",
            x + KEY,
        );
    }

    /// The pairs, one to a row: their icon and what they are of, both sides' figures in their
    /// columns, and how far apart they are at the right. They are closer together if a
    /// chart is `below` them.
    fn pairs(&mut self, pairs: &[Pair], below: bool) {
        let Palette { muted, .. } = self.palette;
        let (margin, right) = (self.sizes.margin, self.sizes.width - self.sizes.margin);
        let step = match below {
            true => ROW_STEP,
            false => ROW_STEP_UNCHARTED,
        };
        for (row, pair) in pairs.iter().take(ROWS).enumerate() {
            let y = ROW + row as f32 * step;
            self.icon(pair.icon, margin, y - ICON + 3.0, ICON, muted);
            let label = fit(&REGULAR, pair.label, LABEL, COLUMNS[0] - LABEL_X - 16.0);
            self.text(LABEL_X, y, LABEL, 400, muted, "start", &label);
            for (cell, x) in pair.cells.iter().zip(COLUMNS) {
                self.cell(cell, x, y);
            }
            if let Some(difference) = pair.difference() {
                self.text(right, y, APART, 400, muted, "end", &difference);
            }
        }
    }

    /// One side's figure of a pair, at `x` on the baseline `y`, cut to its column.
    fn cell(&mut self, cell: &Cell, x: f32, y: f32) {
        let Palette { fg, muted, .. } = self.palette;
        match cell {
            Cell::Count { count, more } => {
                let value = match more {
                    true => format!("{}+", compact(*count)),
                    false => compact(*count),
                };
                self.text(x, y, VALUE, 600, fg, "start", &value);
            }
            Cell::Text(text, after) => {
                let value = fit(&SEMIBOLD, text, VALUE, COLUMN);
                self.text(x, y, VALUE, 600, fg, "start", &value);
                let end = x + SEMIBOLD.width(&value, VALUE) + 10.0;
                if let Some(after) = after
                    && end + REGULAR.width(after, AFTER) <= x + COLUMN
                {
                    self.text(end, y, AFTER, 400, muted, "start", after);
                }
            }
            Cell::Absent(text) => {
                let text = fit(&REGULAR, text, ABSENT, COLUMN);
                self.text(x, y, ABSENT, 400, muted, "start", &text);
            }
        }
    }

    /// Both sides' commits per week over the card's width, on one scale, as lines without
    /// the room under them filled, so that neither looks the heavier: the first solid and
    /// the second dashed. The latest weeks of both are at the right.
    fn lines(&mut self, sides: [&[u64]; 2]) {
        let (left, width) = (self.sizes.margin, self.sizes.inner());
        let bottom = CHART + CHART_HEIGHT;
        let most = sides.iter().flat_map(|weeks| weeks.iter()).copied().max();
        let most = most.unwrap_or(0).max(1) as f32;
        let weeks = sides.iter().map(|weeks| weeks.len()).max().unwrap_or(0);
        let step = width / weeks.saturating_sub(1).max(1) as f32;
        let y = |commits: u64| bottom - commits as f32 / most * CHART_HEIGHT;
        let series = self.palette.series;
        for (side, commits) in sides.into_iter().enumerate() {
            let points: Vec<(f32, f32)> = match commits {
                [] => vec![(left, bottom), (left + width, bottom)],
                [only] => vec![(left, y(*only)), (left + width, y(*only))],
                commits => {
                    let later = weeks - commits.len();
                    commits
                        .iter()
                        .enumerate()
                        .map(|(week, count)| (left + (later + week) as f32 * step, y(*count)))
                        .collect()
                }
            };
            let line: Vec<String> = points
                .iter()
                .map(|(x, y)| format!("{x:.1} {y:.1}"))
                .collect();
            let ends = match side {
                0 => "stroke-linecap=\"round\"".to_owned(),
                _ => format!("stroke-linecap=\"butt\" stroke-dasharray=\"{CHART_DASHES}\""),
            };
            let _ = write!(
                self.out,
                "<path d=\"M{}\" fill=\"none\" stroke=\"{series}\" stroke-width=\"{STROKE}\" \
                 stroke-linejoin=\"round\" {ends}/>",
                line.join(" L"),
            );
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::card::theme;

    /// The names' source, as [`Svg::names`] writes it for `first` and `second`.
    fn names(first: &str, second: &str) -> String {
        let mut svg = svg(theme::light());
        svg.names(first, second);
        svg.out
    }

    #[test]
    fn names_that_fit_are_set_large_and_whole() {
        let source = names("facebook/react", "vuejs/core");
        assert!(source.contains("font-size=\"48\""), "{source}");
        assert!(
            source.contains(">facebook/react<") && source.contains("> vs <"),
            "{source}"
        );
        assert!(source.contains(">vuejs/core<"), "{source}");
    }

    /// A short name stays whole, and a long one takes the rest of the room, cut.
    #[test]
    fn long_names_share_the_width() {
        let long = format!("acme/{}", "x".repeat(80));
        for (first, second) in [(long.as_str(), "acme/widget"), ("acme/widget", &long)] {
            let source = names(first, second);
            assert!(source.contains("font-size=\"34\""), "{source}");
            assert!(source.contains(">acme/widget<"), "{source}");
            assert!(source.contains("x…<"), "{source}");
        }
        let source = names(&long, &long);
        assert_eq!(source.matches("x…<").count(), 2, "{source}");
    }

    #[test]
    fn differences_have_no_sign() {
        let pair = |first, second| {
            Pair::counts(icons::STAR, STARS, &[first, second], |count| Some(*count))
                .unwrap()
                .difference()
        };
        assert_eq!(pair(12_345, 345).as_deref(), Some("12K"));
        assert_eq!(pair(345, 12_345).as_deref(), Some("12K"));
        assert_eq!(pair(678, 678).as_deref(), Some(SAME));
        // Of counts that may be more than they say, there is none.
        let more = Pair {
            icon: icons::REPO,
            label: REPOSITORIES,
            cells: [
                Cell::Count {
                    count: 1000,
                    more: true,
                },
                Cell::Count {
                    count: 3,
                    more: false,
                },
            ],
        };
        assert_eq!(more.difference(), None);
    }
}
