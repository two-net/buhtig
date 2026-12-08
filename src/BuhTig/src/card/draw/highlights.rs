//! The SVG source of the card of a dashboard's Highlights (FR-SHARE-16): large, 1200 by 630
//! pixels, or in portrait, 1080 by 1920, for stories on social apps. It has BuhTig's mark and
//! wordmark, the resource's name and the period, the figures of the year in tiles, as the tab
//! has them, each with its icon, what it is, and a note below it, and then a repository's
//! commits per week, or an organization's most active and fastest-growing repositories, above
//! where the Highlights are.
//!
//! A tile that the card has no figure for is left out, and those after it take its place, so
//! that no gap shows. Every figure is said in words beside its icon, not by color alone
//! (NFR-UX-05), and the card names no account.

use super::{At, Drawing, LARGE, PORTRAIT, PORTRAIT_HEIGHT, Sizes, Svg, fit, icons};
use crate::card::highlights::{
    ALL_TIME, AS_GITHUB_COUNTS_DAYS, BUSIEST_DAY, BUSIEST_WEEK, Busiest, COMMITS, COMMITS_PER_WEEK,
    FASTEST_GROWING, HIGHLIGHTS, IN_52_WEEKS, LONGEST_RUN, MOST_ACTIVE, NEW_REPOSITORIES,
    NO_ACTIVE, NO_COMMITS, NO_GROWTH, NO_RELEASES, NONE, OrganizationHighlights, PEAK_HOUR, Peak,
    Period, RELEASES, Releases, RepositoryHighlights, at_least, commits_label, compared, growth,
    hour_range, in_weeks, latest, prereleases, run_of, week_of, weekday, weeks_label,
};
use crate::card::render::{Face, HEIGHT, REGULAR, SEMIBOLD};
use crate::card::theme::Palette;
use crate::card::{AS_OF, Card, Layout, compact, grouped};

/// How many repositories each of an organization's lists shows at most, as the tab does.
const ROWS: usize = 5;

/// Where the parts of a card of Highlights sit in a layout, and how large they are, besides
/// what its [`Sizes`] say.
struct Grid {
    sizes: &'static Sizes,
    /// The baselines of the name, of what the chart is, and of the footer, the chart's top,
    /// and the card's height.
    at: At,
    /// The baseline of the period, below the name, and its size.
    period: f32,
    period_size: f32,
    /// How many tiles a row has, and the room between them.
    columns: usize,
    gap: f32,
    /// The baseline of the first row's labels, and how far apart rows are.
    row: f32,
    row_step: f32,
    /// How far below a tile's label the baselines of its value and its note are, and of what
    /// follows its note, if a tile has room for a line of it.
    value_below: f32,
    note_below: f32,
    then_below: Option<f32>,
    /// The sizes of a tile's icon, label, value, the unit after its value, and note.
    icon: f32,
    label: f32,
    value: f32,
    unit: f32,
    note: f32,
    /// Whether an organization's two lists are side by side, or else one below the other,
    /// the baseline of the first's heading, how far below the heading its first row is, how
    /// far apart rows are, how far apart the headings of lists one below the other are, and
    /// the size of a row's text.
    side_by_side: bool,
    list: f32,
    list_below: f32,
    list_step: f32,
    list_apart: f32,
    list_size: f32,
}

impl Grid {
    /// How wide a tile is.
    fn column(&self) -> f32 {
        let columns = self.columns as f32;
        (self.sizes.inner() - self.gap * (columns - 1.0)) / columns
    }
}

/// Where the parts of a card of Highlights sit in `layout`: large, or in portrait. There is
/// no compact one, which its query cannot ask for.
fn grid(layout: Layout) -> Grid {
    match layout {
        Layout::Portrait => Grid {
            sizes: &PORTRAIT,
            at: At {
                title: 300.0,
                description: 0.0,
                figure: 0.0,
                figure_label: 0.0,
                label: 1300.0,
                chart: 1330.0,
                footer: 1840.0,
                height: PORTRAIT_HEIGHT,
            },
            period: 366.0,
            period_size: 34.0,
            columns: 2,
            gap: 48.0,
            row: 500.0,
            row_step: 250.0,
            value_below: 86.0,
            note_below: 134.0,
            then_below: Some(172.0),
            icon: 34.0,
            label: 30.0,
            value: 72.0,
            unit: 32.0,
            note: 26.0,
            side_by_side: false,
            list: 1010.0,
            list_below: 62.0,
            list_step: 58.0,
            list_apart: 420.0,
            list_size: 32.0,
        },
        Layout::Large | Layout::Compact | Layout::Trading => Grid {
            sizes: &LARGE,
            at: At {
                title: 156.0,
                description: 0.0,
                figure: 0.0,
                figure_label: 0.0,
                label: 492.0,
                chart: 504.0,
                footer: 598.0,
                height: HEIGHT as f32,
            },
            period: 198.0,
            period_size: 24.0,
            columns: 3,
            gap: 32.0,
            row: 256.0,
            row_step: 120.0,
            value_below: 46.0,
            note_below: 76.0,
            then_below: None,
            icon: 22.0,
            label: 20.0,
            value: 40.0,
            unit: 20.0,
            note: 18.0,
            side_by_side: true,
            list: 382.0,
            list_below: 38.0,
            list_step: 33.0,
            list_apart: 0.0,
            list_size: 21.0,
        },
    }
}

/// One figure of the year: its icon and what it is, its value, and a note below it.
struct Tile {
    icon: &'static [&'static str],
    label: &'static str,
    /// Its value, in the words that fit the most room first.
    values: Vec<String>,
    /// What follows its value, smaller, such as "commits".
    unit: Option<&'static str>,
    /// What is said below it, in the words that fit the most room first, if anything.
    notes: Vec<String>,
    /// What follows its note, on a line of its own where a tile has room for one, or else
    /// after the note if it fits there.
    then: Option<String>,
}

impl Tile {
    /// A tile of a figure that there is none of, as when no week had commits.
    fn none(icon: &'static [&'static str], label: &'static str) -> Tile {
        Tile {
            icon,
            label,
            values: vec![NONE.to_owned()],
            unit: None,
            notes: vec![NO_COMMITS.to_owned()],
            then: None,
        }
    }

    fn busiest_week(week: Option<&Busiest>) -> Tile {
        match week {
            Some(week) => Tile {
                icon: icons::UP,
                label: BUSIEST_WEEK,
                values: vec![compact(week.commits)],
                unit: Some(commits_label(week.commits)),
                notes: vec![week_of(&week.day)],
                then: None,
            },
            None => Tile::none(icons::UP, BUSIEST_WEEK),
        }
    }

    /// The words of its note's line, those that fit the most room first: with what follows
    /// it on the same line first, unless that has a line of its own.
    fn note_line(&self, then_below: Option<f32>) -> Vec<String> {
        match (&self.then, self.notes.first(), then_below) {
            (Some(then), Some(note), None) => {
                let mut then_chars = then.chars();
                let then: String = then_chars
                    .next()
                    .map(|first| first.to_lowercase().chain(then_chars).collect())
                    .unwrap_or_default();
                let mut line = vec![format!("{note} · {then}")];
                line.extend(self.notes.iter().cloned());
                line
            }
            _ => self.notes.clone(),
        }
    }
}

/// A list of an organization's repositories, by their names, each with a figure.
struct Listed {
    icon: &'static [&'static str],
    heading: &'static str,
    rows: Vec<(String, String)>,
    /// What it says when it has none.
    empty: &'static str,
}

/// The source of the card `card` of the repository's Highlights `year`, in `palette` and
/// `layout`.
pub(super) fn repository(
    card: &Card,
    year: &RepositoryHighlights,
    palette: Palette,
    layout: Layout,
) -> Drawing {
    let grid = grid(layout);
    let mut svg = svg(palette, &grid, layout);
    let width = svg.header(HIGHLIGHTS);
    svg.title(&format!("{}/", year.owner), &year.repo, width);
    svg.period(&grid, &year.period);
    svg.tiles(&grid, &repository_tiles(year));
    svg.label(COMMITS_PER_WEEK);
    svg.sparkline(&year.weeks);
    svg.footer(&card.address, &AS_OF.replace("{day}", &card.day));
    svg.finish()
}

/// The tiles of the repository's Highlights `year`, but those that it has no figure for.
fn repository_tiles(year: &RepositoryHighlights) -> Vec<Tile> {
    let mut tiles = vec![
        Tile {
            icon: icons::HISTORY,
            label: COMMITS,
            values: vec![compact(year.commits)],
            unit: None,
            notes: vec![in_weeks(year.active_weeks)],
            then: None,
        },
        Tile::busiest_week(year.busiest_week.as_ref()),
    ];
    match year.busiest_day {
        Some((day, commits)) => {
            tiles.push(Tile {
                icon: icons::CALENDAR,
                label: BUSIEST_DAY,
                values: vec![
                    weekday(day, false).to_owned(),
                    weekday(day, true).to_owned(),
                ],
                unit: None,
                notes: vec![format!("{} {}", grouped(commits), commits_label(commits))],
                then: Some(AS_GITHUB_COUNTS_DAYS.to_owned()),
            });
        }
        None if year.commits == 0 => tiles.push(Tile::none(icons::CALENDAR, BUSIEST_DAY)),
        // GitHub did not count some week's commits by day.
        None => {}
    }
    tiles.push(match &year.streak {
        Some(streak) => Tile {
            icon: icons::PULSE,
            label: LONGEST_RUN,
            values: vec![grouped(streak.weeks)],
            unit: Some(weeks_label(streak.weeks)),
            notes: vec![run_of(&streak.from, &streak.to)],
            then: None,
        },
        None => Tile::none(icons::PULSE, LONGEST_RUN),
    });
    if let Some(releases) = &year.releases {
        tiles.push(releases_tile(releases));
    }
    if let Some(Peak { day, hour }) = year.peak {
        let (long, short) = (weekday(day, false), weekday(day, true));
        tiles.push(Tile {
            icon: icons::CLOCK,
            label: PEAK_HOUR,
            values: vec![
                format!("{long}, {}", hour_range(hour)),
                format!("{short} {}", hour_range(hour)),
                format!("{short} {hour:02}:00"),
            ],
            unit: None,
            notes: vec![ALL_TIME.to_owned()],
            then: None,
        });
    }
    tiles
}

fn releases_tile(releases: &Releases) -> Tile {
    let value = match releases.more {
        true => at_least(releases.count),
        false => compact(releases.count),
    };
    let latest = releases.latest.as_deref().map(latest);
    let prereleases = (releases.prereleases > 0).then(|| prereleases(releases.prereleases));
    let (notes, then) = match (latest, prereleases) {
        (Some(latest), prereleases) => (vec![latest], prereleases),
        (None, Some(prereleases)) => (vec![prereleases], None),
        (None, None) if releases.count == 0 => (vec![NO_RELEASES.to_owned()], None),
        (None, None) => (Vec::new(), None),
    };
    Tile {
        icon: icons::TAG,
        label: RELEASES,
        values: vec![value],
        unit: None,
        notes,
        then,
    }
}

/// The source of the card `card` of the organization's Highlights `year`, in `palette` and
/// `layout`.
pub(super) fn organization(
    card: &Card,
    year: &OrganizationHighlights,
    palette: Palette,
    layout: Layout,
) -> Drawing {
    let grid = grid(layout);
    let tiles = [
        Tile {
            icon: icons::HISTORY,
            label: COMMITS,
            values: vec![compact(year.commits)],
            unit: None,
            notes: compared(year.compared, year.of).into(),
            then: None,
        },
        Tile::busiest_week(year.busiest_week.as_ref()),
        Tile {
            icon: icons::SPARKLE,
            label: NEW_REPOSITORIES,
            values: vec![compact(year.created)],
            unit: None,
            notes: vec![IN_52_WEEKS.to_owned()],
            then: None,
        },
    ];
    let lists = [
        Listed {
            icon: icons::PULSE,
            heading: MOST_ACTIVE,
            rows: year
                .most_active
                .iter()
                .map(|active| {
                    let commits = format!(
                        "{} {}",
                        grouped(active.commits),
                        commits_label(active.commits)
                    );
                    (active.name.clone(), commits)
                })
                .collect(),
            empty: NO_ACTIVE,
        },
        Listed {
            icon: icons::UP,
            heading: FASTEST_GROWING,
            rows: year
                .fastest_growing
                .iter()
                .map(|grown| (grown.name.clone(), growth(grown.before, grown.after)))
                .collect(),
            empty: NO_GROWTH,
        },
    ];
    let mut svg = svg(palette, &grid, layout);
    let width = svg.header(HIGHLIGHTS);
    match &year.name {
        Some(name) if name != &year.login => svg.title_then_muted(name, &year.login, width),
        _ => svg.title("", &year.login, width),
    }
    svg.period(&grid, &year.period);
    svg.tiles(&grid, &tiles);
    svg.lists(&grid, &lists, tiles.len());
    svg.footer(&card.address, &AS_OF.replace("{day}", &card.day));
    svg.finish()
}

/// A card's source in `palette`, laid out by `grid` in `layout`, still.
fn svg(palette: Palette, grid: &Grid, layout: Layout) -> Svg {
    let at = &grid.at;
    Svg {
        out: String::with_capacity(12 * 1024),
        palette,
        sizes: grid.sizes,
        at: At {
            title: at.title,
            description: at.description,
            figure: at.figure,
            figure_label: at.figure_label,
            label: at.label,
            chart: at.chart,
            footer: at.footer,
            height: at.height,
        },
        layout: match layout {
            Layout::Portrait => Layout::Portrait,
            Layout::Large | Layout::Compact | Layout::Trading => Layout::Large,
        },
        motion: None,
        marked: true,
    }
}

/// The first of `texts` that is as wide as `width` at most at `size`, or else the last, cut.
fn first_fit(face: &Face, texts: &[String], size: f32, width: f32) -> String {
    texts
        .iter()
        .find(|text| face.width(text, size) <= width)
        .or(texts.last())
        .map(|text| fit(face, text, size, width))
        .unwrap_or_default()
}

impl Svg {
    /// The period that the Highlights cover, below the name.
    fn period(&mut self, grid: &Grid, period: &Period) {
        let (margin, muted) = (self.sizes.margin, self.palette.muted);
        let text = fit(
            &REGULAR,
            &period.text(),
            grid.period_size,
            self.sizes.inner(),
        );
        self.text(
            margin,
            grid.period,
            grid.period_size,
            400,
            muted,
            "start",
            &text,
        );
    }

    /// The `tiles` in rows of the grid's columns, each in the room of one, and in a group of
    /// its own, `bt-h0` and on, for a browser to bring in one at a time (FR-SHARE-21).
    fn tiles(&mut self, grid: &Grid, tiles: &[Tile]) {
        let Palette { fg, muted, .. } = self.palette;
        let width = grid.column();
        for (at, tile) in tiles.iter().enumerate() {
            let marked = self.mark(&format!("bt-h{at}"));
            let (column, row) = (at % grid.columns, at / grid.columns);
            let x = self.sizes.margin + column as f32 * (width + grid.gap);
            let y = grid.row + row as f32 * grid.row_step;
            self.icon(tile.icon, x, y - grid.icon * 0.86, grid.icon, muted);
            let indent = grid.icon * 1.4;
            let label = fit(&REGULAR, tile.label, grid.label, width - indent);
            self.text(x + indent, y, grid.label, 400, muted, "start", &label);
            let space = grid.unit * 0.35;
            let unit_width = tile
                .unit
                .map_or(0.0, |unit| space + REGULAR.width(unit, grid.unit));
            let value = first_fit(&SEMIBOLD, &tile.values, grid.value, width - unit_width);
            let value_y = y + grid.value_below;
            self.text(x, value_y, grid.value, 600, fg, "start", &value);
            if let Some(unit) = tile.unit {
                let unit_x = x + SEMIBOLD.width(&value, grid.value) + space;
                self.text(unit_x, value_y, grid.unit, 400, muted, "start", unit);
            }
            let line = tile.note_line(grid.then_below);
            if !line.is_empty() {
                let note = first_fit(&REGULAR, &line, grid.note, width);
                let note_y = y + grid.note_below;
                self.text(x, note_y, grid.note, 400, muted, "start", &note);
            }
            if let (Some(then), Some(below)) = (&tile.then, grid.then_below) {
                let then = fit(&REGULAR, then, grid.note, width);
                self.text(x, y + below, grid.note, 400, muted, "start", &then);
            }
            if marked {
                self.out.push_str("</g>");
            }
        }
    }

    /// An organization's `lists`, side by side or one below the other, each under its icon
    /// and heading: a repository to a row, its name at the left and its figure at the right,
    /// or what the list says when it has none. Each is in a group of its own, numbered on
    /// from `first`, after the tiles, for a browser to bring in (FR-SHARE-21).
    fn lists(&mut self, grid: &Grid, lists: &[Listed], first: usize) {
        let Palette { fg, muted, .. } = self.palette;
        let (margin, inner) = (self.sizes.margin, self.sizes.inner());
        let width = match grid.side_by_side {
            true => (inner - grid.gap) / 2.0,
            false => inner,
        };
        let size = grid.list_size;
        for (index, list) in lists.iter().enumerate() {
            let (x, top) = match grid.side_by_side {
                true => (margin + index as f32 * (width + grid.gap), grid.list),
                false => (margin, grid.list + index as f32 * grid.list_apart),
            };
            let marked = self.mark(&format!("bt-h{}", first + index));
            self.icon(list.icon, x, top - grid.icon * 0.86, grid.icon, muted);
            let indent = grid.icon * 1.4;
            let heading = fit(&REGULAR, list.heading, grid.label, width - indent);
            self.text(x + indent, top, grid.label, 400, muted, "start", &heading);
            let below = top + grid.list_below;
            if list.rows.is_empty() {
                let empty = fit(&REGULAR, list.empty, size, width);
                self.text(x, below, size, 400, muted, "start", &empty);
            } else {
                for (row, (name, figure)) in list.rows.iter().take(ROWS).enumerate() {
                    let y = below + row as f32 * grid.list_step;
                    let figure_width = REGULAR.width(figure, size);
                    self.text(x + width, y, size, 400, muted, "end", figure);
                    let name = fit(&SEMIBOLD, name, size, width - figure_width - size);
                    self.text(x, y, size, 600, fg, "start", &name);
                }
            }
            if marked {
                self.out.push_str("</g>");
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::card::highlights::{Active, Streak};
    use crate::card::theme;
    use crate::card::{Subject, highlights};

    fn period() -> Period {
        Period {
            from: "7 Dec 2025".to_owned(),
            to: "5 Dec 2026".to_owned(),
        }
    }

    fn year() -> RepositoryHighlights {
        RepositoryHighlights {
            owner: "acme".to_owned(),
            repo: "widget".to_owned(),
            period: period(),
            commits: 1234,
            active_weeks: 48,
            weeks: (0..52).collect(),
            busiest_week: Some(Busiest {
                day: "3 Mar 2026".to_owned(),
                commits: 87,
            }),
            busiest_day: Some((3, 312)),
            streak: Some(Streak {
                weeks: 21,
                from: "2 Mar 2026".to_owned(),
                to: "20 Jul 2026".to_owned(),
            }),
            releases: Some(Releases {
                count: 6,
                prereleases: 2,
                more: false,
                latest: Some("v2.1.0".to_owned()),
            }),
            peak: Some(Peak { day: 3, hour: 14 }),
        }
    }

    fn card(subject: Subject) -> Card {
        Card {
            subject,
            address: "buhtig.example.com/acme/widget/pulse".to_owned(),
            day: "5 Dec 2026".to_owned(),
        }
    }

    fn source(year: RepositoryHighlights, layout: Layout) -> String {
        let card = card(Subject::RepositoryHighlights(Box::new(year.clone())));
        repository(&card, &year, theme::light(), layout).source
    }

    #[test]
    fn cards_are_large_or_in_portrait() {
        let large = source(year(), Layout::Large);
        assert!(
            large.starts_with("<svg") && large.contains("width=\"1200\" height=\"630\""),
            "{large}"
        );
        let portrait = source(year(), Layout::Portrait);
        assert!(
            portrait.contains("width=\"1080\" height=\"1920\""),
            "{portrait}"
        );
        for source in [&large, &portrait] {
            for said in [
                ">Highlights<",
                ">widget<",
                ">7 Dec 2025 – 5 Dec 2026<",
                ">Busiest week<",
                ">Wednesday<",
                ">21<",
                ">Weeks of 2 Mar 2026 to 20 Jul 2026<",
                ">All time, in committers&#39; local time<",
                ">Commits per week<",
                ">As of 5 Dec 2026<",
            ] {
                assert!(source.contains(said), "{said} in {source}");
            }
        }
        // What follows a note has a line of its own in portrait, and else follows it if it
        // fits.
        for said in [
            ">312 commits · as GitHub counts days<",
            ">Latest: v2.1.0 · including 2 pre-releases<",
        ] {
            assert!(large.contains(said), "{said} in {large}");
        }
        for said in [
            ">312 commits<",
            ">As GitHub counts days<",
            ">Latest: v2.1.0<",
            ">Including 2 pre-releases<",
        ] {
            assert!(portrait.contains(said), "{said} in {portrait}");
        }
    }

    /// The ids of the groups in `source`, in order.
    fn marks(source: &str) -> Vec<&str> {
        source
            .split("<g id=\"")
            .skip(1)
            .map(|rest| &rest[..rest.find('"').unwrap()])
            .collect()
    }

    /// FR-SHARE-21: each figure is in a group of its own, and the commits per week after
    /// them, for a browser to bring in one at a time, though the card does not move: it has
    /// no CSS.
    #[test]
    fn figures_are_marked_for_a_browser_to_bring_in() {
        let year = year();
        let card = card(Subject::RepositoryHighlights(Box::new(year.clone())));
        for layout in [Layout::Large, Layout::Portrait] {
            let drawing = repository(&card, &year, theme::light(), layout);
            assert_eq!(
                marks(&drawing.source),
                [
                    "bt-h0", "bt-h1", "bt-h2", "bt-h3", "bt-h4", "bt-h5", "bt-area", "bt-line"
                ],
                "{layout:?}"
            );
            assert_eq!(
                drawing.source.matches("<g").count(),
                drawing.source.matches("</g>").count()
            );
            assert!(drawing.style.is_none(), "{layout:?}");
        }
    }

    /// FR-HIGH-05: the peak hour's note, which says that it covers all time in each
    /// committer's local time, fits its tile whole in either layout.
    #[test]
    fn the_peak_hour_says_what_it_covers_whole() {
        for layout in [Layout::Large, Layout::Portrait] {
            let grid = grid(layout);
            assert!(
                REGULAR.width(ALL_TIME, grid.note) <= grid.column(),
                "{layout:?}"
            );
        }
    }

    /// A tile with no figure is left out, and those after it move up: the releases and the
    /// peak hour, when the cache holds neither fresh, and the busiest day when GitHub did
    /// not count days.
    #[test]
    fn tiles_left_out_leave_no_gap() {
        let all = repository_tiles(&year());
        let labels: Vec<&str> = all.iter().map(|tile| tile.label).collect();
        assert_eq!(
            labels,
            [
                COMMITS,
                BUSIEST_WEEK,
                BUSIEST_DAY,
                LONGEST_RUN,
                RELEASES,
                PEAK_HOUR
            ]
        );
        let some = RepositoryHighlights {
            busiest_day: None,
            releases: None,
            peak: None,
            ..year()
        };
        let labels: Vec<&str> = repository_tiles(&some)
            .iter()
            .map(|tile| tile.label)
            .collect();
        assert_eq!(labels, [COMMITS, BUSIEST_WEEK, LONGEST_RUN]);
        let source = source(some, Layout::Large);
        assert!(!source.contains(">Releases<") && !source.contains(">Peak hour<"));
        // And they are marked on from the first, with no gap either (FR-SHARE-21).
        assert_eq!(
            marks(&source),
            ["bt-h0", "bt-h1", "bt-h2", "bt-area", "bt-line"]
        );
        // The longest streak takes the third column of the first row.
        let grid = grid(Layout::Large);
        let third = format!(
            "x=\"{}\" y=\"{}\"",
            LARGE.margin + 2.0 * (grid.column() + grid.gap) + grid.icon * 1.4,
            grid.row
        );
        assert!(
            source.contains(&format!("{third} font-size=\"20\"")),
            "{source}"
        );
    }

    /// A quiet year has none of the figures that need commits, rather than leaving them
    /// out.
    #[test]
    fn a_quiet_year_says_so() {
        let quiet = RepositoryHighlights {
            commits: 0,
            active_weeks: 0,
            weeks: vec![0; 52],
            busiest_week: None,
            busiest_day: None,
            streak: None,
            releases: Some(Releases {
                count: 0,
                prereleases: 0,
                more: false,
                latest: None,
            }),
            peak: None,
            ..year()
        };
        let source = source(quiet, Layout::Large);
        assert_eq!(source.matches(">No commits<").count(), 3, "{source}");
        assert!(source.contains(">None published<"), "{source}");
    }

    #[test]
    fn long_names_are_cut() {
        let long = RepositoryHighlights {
            repo: "x".repeat(120),
            ..year()
        };
        for layout in [Layout::Large, Layout::Portrait] {
            let source = source(long.clone(), layout);
            assert!(source.contains("x…<"), "{source}");
        }
    }

    #[test]
    fn organizations_list_their_most_active_and_fastest_growing() {
        let year = OrganizationHighlights {
            login: "acme".to_owned(),
            name: Some("Acme Corp".to_owned()),
            period: period(),
            commits: 5120,
            compared: 25,
            of: 40,
            weeks: vec![1; 52],
            busiest_week: None,
            most_active: (0..5)
                .map(|at| Active {
                    name: format!("repo-{at}"),
                    commits: 1000 - at,
                })
                .collect(),
            fastest_growing: Vec::new(),
            created: 3,
        };
        let card = card(Subject::OrganizationHighlights(Box::new(year.clone())));
        for layout in [Layout::Large, Layout::Portrait] {
            let source = organization(&card, &year, theme::light(), layout).source;
            // In the words that fit the tile.
            assert!(
                source.contains(">In the 25 most-starred of 40 pushed to<")
                    || source.contains(">In 25 of 40 repositories<"),
                "{source}"
            );
            for said in [
                ">Acme Corp<",
                ">5.1K<",
                ">Most active<",
                ">repo-0<",
                ">1,000 commits<",
                ">repo-4<",
                ">Fastest-growing<",
                ">None had more commits than before<",
                ">New repositories<",
            ] {
                assert!(source.contains(said), "{said} in {source}");
            }
            assert!(!source.contains(">Commits per week<"), "{source}");
            // Its tiles, then its lists, the empty one too, each closed (FR-SHARE-21).
            assert_eq!(
                marks(&source),
                ["bt-h0", "bt-h1", "bt-h2", "bt-h3", "bt-h4"]
            );
            assert_eq!(source.matches("<g").count(), source.matches("</g>").count());
        }
        let alt = highlights::organization_alt(&year);
        assert!(alt.contains("repo-4 (996)"), "{alt}");
    }
}
