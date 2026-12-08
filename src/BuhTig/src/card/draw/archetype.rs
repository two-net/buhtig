//! The SVG source of an archetype card (FR-SHARE-20), 1200 by 630 pixels, or 1080 by 1920 in
//! portrait: BuhTig's mark and wordmark, the resource's name, the archetype large, in the
//! accent, with its number among those of its set and that it is for fun, the figure that it
//! comes from, the other archetypes that hold, its emblem in a ring, and its scores, each as a
//! bar with its percent and its figure in words, above where the dashboard is and the day.
//!
//! The emblems are BuhTig's own art (CON-10), and say nothing that the archetype's name does
//! not; a bar says nothing that its percent does not (NFR-UX-05, FR-SHARE-05).

use std::fmt::Write;

use super::{At, Drawing, LARGE, PORTRAIT, PORTRAIT_HEIGHT, Sizes, Svg, fit, wrap};
use crate::card::archetype::{
    ALSO, Emblem, OrganizationPersonality, PERSONALITY, RepositoryPersonality, Told,
};
use crate::card::render::{HEIGHT, REGULAR, SEMIBOLD};
use crate::card::theme::Palette;
use crate::card::{AS_OF, Card, Layout};

/// Where an archetype card's name and footer sit.
pub(super) const LARGE_AT: At = At {
    title: 176.0,
    description: 0.0,
    figure: 0.0,
    figure_label: 0.0,
    label: 0.0,
    chart: 0.0,
    footer: 598.0,
    height: HEIGHT as f32,
};

const PORTRAIT_AT: At = At {
    title: 300.0,
    footer: 1840.0,
    height: PORTRAIT_HEIGHT,
    ..LARGE_AT
};

/// Where each part of the archetype sits, and its sizes, in a layout.
pub(super) struct Place {
    /// Whether its text is centered, as in portrait, rather than at the left, beside the
    /// emblem.
    pub(super) centered: bool,
    /// How wide its text may be.
    pub(super) text_width: f32,
    /// The baseline and size of its number and that it is for fun, and of that, if on a line
    /// of its own.
    pub(super) number: (f32, f32),
    pub(super) for_fun: Option<(f32, f32)>,
    /// The baseline of the archetype, and the sizes it is set at, the largest that fits.
    pub(super) name: f32,
    pub(super) names: &'static [f32],
    /// The first baseline of the figure, its size, how far apart its lines are, and how many.
    pub(super) line: (f32, f32, f32, usize),
    /// The baseline and size of the others that hold.
    pub(super) also: (f32, f32),
    /// The middle of the emblem's ring, its radius, and how wide its stroke is.
    pub(super) emblem: (f32, f32, f32, f32),
    pub(super) scores: Scores,
}

/// Where the scores sit: side by side, or one below the other.
pub(super) struct Scores {
    /// The first score's label's baseline.
    pub(super) top: f32,
    /// How far apart the scores are, in a column, or `None` if they are side by side.
    pub(super) row: Option<f32>,
    pub(super) label: f32,
    pub(super) percent: f32,
    /// How far below the label's baseline the bar is, and how tall.
    pub(super) bar: (f32, f32),
    /// How far below the label's baseline the figure is, its size, and how far apart its
    /// lines are.
    pub(super) figure: (f32, f32, f32),
}

pub(super) const LARGE_PLACE: Place = Place {
    centered: false,
    text_width: 700.0,
    number: (226.0, 22.0),
    for_fun: None,
    name: 304.0,
    names: &[64.0, 56.0, 48.0, 40.0],
    line: (352.0, 26.0, 34.0, 2),
    also: (436.0, 20.0),
    emblem: (1036.0, 304.0, 96.0, 4.0),
    scores: Scores {
        top: 492.0,
        row: None,
        label: 20.0,
        percent: 26.0,
        bar: (12.0, 10.0),
        figure: (44.0, 16.0, 20.0),
    },
};

const PORTRAIT_PLACE: Place = Place {
    centered: true,
    text_width: 920.0,
    number: (900.0, 32.0),
    for_fun: Some((946.0, 28.0)),
    name: 1060.0,
    names: &[112.0, 96.0, 80.0, 64.0],
    line: (1136.0, 40.0, 54.0, 3),
    also: (1310.0, 30.0),
    emblem: (540.0, 620.0, 190.0, 6.0),
    scores: Scores {
        top: 1400.0,
        row: Some(140.0),
        label: 34.0,
        percent: 40.0,
        bar: (24.0, 16.0),
        figure: (76.0, 28.0, 36.0),
    },
};

/// The room between scores side by side.
pub(super) const SCORE_GAP: f32 = 32.0;

/// The source of the card `card` of the repository's `personality`, in `palette` and `layout`.
pub(super) fn repository(
    card: &Card,
    personality: &RepositoryPersonality,
    palette: Palette,
    layout: Layout,
) -> Drawing {
    let mut svg = svg(palette, layout);
    let width = svg.header(PERSONALITY);
    svg.title(&format!("{}/", personality.owner), &personality.repo, width);
    svg.archetype(&personality.told(), place(layout));
    svg.footer(&card.address, &AS_OF.replace("{day}", &card.day));
    svg.finish()
}

/// The source of the card `card` of the organization's `personality`, in `palette` and
/// `layout`.
pub(super) fn organization(
    card: &Card,
    personality: &OrganizationPersonality,
    palette: Palette,
    layout: Layout,
) -> Drawing {
    let mut svg = svg(palette, layout);
    let width = svg.header(PERSONALITY);
    match &personality.name {
        Some(name) if name != &personality.login => {
            svg.title_then_muted(name, &personality.login, width);
        }
        _ => svg.title("", &personality.login, width),
    }
    svg.archetype(&personality.told(), place(layout));
    svg.footer(&card.address, &AS_OF.replace("{day}", &card.day));
    svg.finish()
}

fn place(layout: Layout) -> &'static Place {
    match layout {
        Layout::Portrait => &PORTRAIT_PLACE,
        Layout::Large | Layout::Compact | Layout::Trading => &LARGE_PLACE,
    }
}

/// A card's source in `palette`, large or in portrait, and still.
fn svg(palette: Palette, layout: Layout) -> Svg {
    let (sizes, at, layout): (&'static Sizes, At, Layout) = match layout {
        Layout::Portrait => (&PORTRAIT, PORTRAIT_AT, Layout::Portrait),
        Layout::Large | Layout::Compact | Layout::Trading => (&LARGE, LARGE_AT, Layout::Large),
    };
    Svg {
        out: String::with_capacity(12 * 1024),
        palette,
        sizes,
        at,
        layout,
        motion: None,
        marked: false,
    }
}

impl Svg {
    /// The archetype, with its number, its figure, the others that hold, its emblem and its
    /// scores, as `place` puts them.
    pub(super) fn archetype(&mut self, told: &Told, place: &Place) {
        let Palette {
            fg, muted, accent, ..
        } = self.palette;
        let margin = self.sizes.margin;
        let (x, anchor) = match place.centered {
            true => (self.sizes.width / 2.0, "middle"),
            false => (margin, "start"),
        };
        let width = place.text_width;
        self.emblem(told.emblem, place.emblem);

        let (y, size) = place.number;
        let number = match place.for_fun {
            Some(_) => told.number.clone(),
            None => format!("{} · {}", told.number, told.for_fun),
        };
        let shown = fit(&REGULAR, &number, size, width);
        self.text(x, y, size, 400, muted, anchor, &shown);
        if let Some((y, size)) = place.for_fun {
            let shown = fit(&REGULAR, told.for_fun, size, width);
            self.text(x, y, size, 400, muted, anchor, &shown);
        }

        let names = place.names;
        let size = names
            .iter()
            .copied()
            .find(|size| SEMIBOLD.width(told.name, *size) <= width)
            .unwrap_or(names[names.len() - 1]);
        let shown = fit(&SEMIBOLD, told.name, size, width);
        self.text(x, place.name, size, 600, accent, anchor, &shown);

        if let Some(line) = &told.line {
            let (top, size, apart, lines) = place.line;
            for (at, text) in wrap(&REGULAR, line, size, width, lines).iter().enumerate() {
                self.text(x, top + at as f32 * apart, size, 400, fg, anchor, text);
            }
        }

        if !told.also.is_empty() {
            let (y, size) = place.also;
            let also = format!("{ALSO} {}", told.also.join(", "));
            let shown = fit(&REGULAR, &also, size, width);
            self.text(x, y, size, 400, muted, anchor, &shown);
        }

        self.scores(&told.scores, &place.scores);
    }

    /// The emblem in a ring, both in the accent, around `(x, y)`.
    fn emblem(&mut self, emblem: Emblem, (x, y, radius, stroke): (f32, f32, f32, f32)) {
        let accent = self.palette.accent;
        let _ = write!(
            self.out,
            "<circle cx=\"{x}\" cy=\"{y}\" r=\"{radius}\" fill=\"none\" stroke=\"{accent}\" \
             stroke-width=\"{stroke}\"/>"
        );
        let size = radius * 1.15;
        self.icon(paths(emblem), x - size / 2.0, y - size / 2.0, size, accent);
    }

    /// Each score as its label and percent, a bar as long as the percent, and its figure in
    /// words below: side by side, or one below the other.
    fn scores(&mut self, scores: &[(&'static str, u64, Option<String>)], at: &Scores) {
        if scores.is_empty() {
            return;
        }
        let Palette {
            fg,
            muted,
            accent,
            border,
            ..
        } = self.palette;
        let (margin, inner) = (self.sizes.margin, self.sizes.inner());
        let count = scores.len() as f32;
        let width = match at.row {
            Some(_) => inner,
            None => (inner - SCORE_GAP * (count - 1.0)) / count,
        };
        for (index, (label, percent, figure)) in scores.iter().enumerate() {
            let (x, y) = match at.row {
                Some(row) => (margin, at.top + index as f32 * row),
                None => (margin + index as f32 * (width + SCORE_GAP), at.top),
            };
            let shown = format!("{percent}%");
            let room = width - SEMIBOLD.width(&shown, at.percent) - 16.0;
            let label = fit(&REGULAR, label, at.label, room);
            self.text(x, y, at.label, 400, muted, "start", &label);
            self.text(x + width, y, at.percent, 600, fg, "end", &shown);
            let (below, height) = at.bar;
            let top = y + below;
            let filled = width * (*percent).min(100) as f32 / 100.0;
            let _ = write!(
                self.out,
                "<rect x=\"{x}\" y=\"{top}\" width=\"{width}\" height=\"{height}\" \
                 rx=\"{}\" fill=\"{border}\"/>",
                height / 2.0
            );
            if filled > 0.0 {
                let _ = write!(
                    self.out,
                    "<rect x=\"{x}\" y=\"{top}\" width=\"{filled:.1}\" height=\"{height}\" \
                     rx=\"{}\" fill=\"{accent}\"/>",
                    height / 2.0
                );
            }
            if let Some(figure) = figure {
                let (below, size, apart) = at.figure;
                for (line, text) in wrap(&REGULAR, figure, size, width, 2).iter().enumerate() {
                    let y = y + below + line as f32 * apart;
                    self.text(x, y, size, 400, muted, "start", text);
                }
            }
        }
    }
}

/// The paths of `emblem`, on a grid of 24, as the UI draws them
/// (`src/app/personality/emblem.ts`).
fn paths(emblem: Emblem) -> &'static [&'static str] {
    match emblem {
        Emblem::Architect => emblems::ARCHITECT,
        Emblem::Hero => emblems::HERO,
        Emblem::Anchor => emblems::ANCHOR,
        Emblem::Moon => emblems::MOON,
        Emblem::Sun => emblems::SUN,
        Emblem::Globe => emblems::GLOBE,
        Emblem::Peak => emblems::PEAK,
        Emblem::Gear => emblems::GEAR,
        Emblem::Magnifier => emblems::MAGNIFIER,
        Emblem::Check => emblems::CHECK,
        Emblem::Shield => emblems::SHIELD,
        Emblem::Wind => emblems::WIND,
        Emblem::Compass => emblems::COMPASS,
        Emblem::Hive => emblems::HIVE,
        Emblem::Target => emblems::TARGET,
        Emblem::Anvil => emblems::ANVIL,
        Emblem::Lighthouse => emblems::LIGHTHOUSE,
        Emblem::Books => emblems::BOOKS,
    }
}

/// The archetypes' emblems, BuhTig's own (CON-10), as the UI draws them
/// (`src/app/personality/emblem.ts`), on a grid of 24.
mod emblems {
    pub const ARCHITECT: &[&str] = &[
        "M3.5 9.5L12 4l8.5 5.5z",
        "M6.5 9.5v8M10.2 9.5v8M13.8 9.5v8M17.5 9.5v8",
        "M4.5 17.5h15M3 20.5h18",
    ];
    pub const HERO: &[&str] = &[
        "M9.5 6a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0 -5 0",
        "M2.5 17.5a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0 -5 0",
        "M16.5 17.5a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0 -5 0",
        "M10.7 8.2l-4.4 7M13.3 8.2l4.4 7M7.5 17.5h9",
    ];
    pub const ANCHOR: &[&str] = &[
        "M10 5a2 2 0 1 0 4 0a2 2 0 1 0 -4 0",
        "M12 7v13.5M8 10.5h8",
        "M4.5 13.5a7.5 7.5 0 0 0 15 0M3 15l1.5-1.5L6 15M18 15l1.5-1.5L21 15",
    ];
    pub const MOON: &[&str] = &[
        "M19.5 14.5A8 8 0 1 1 9.5 4.5a6.5 6.5 0 0 0 10 10z",
        "M17 3l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6z",
    ];
    pub const SUN: &[&str] = &[
        "M8 12a4 4 0 1 0 8 0a4 4 0 1 0 -8 0",
        "M12 2.5V5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8\
         M16.9 7.1l1.8-1.8",
    ];
    pub const GLOBE: &[&str] = &[
        "M3.5 12a8.5 8.5 0 1 0 17 0a8.5 8.5 0 1 0 -17 0",
        "M12 3.5c-2.5 2.3-3.8 5.1-3.8 8.5s1.3 6.2 3.8 8.5M12 3.5c2.5 2.3 3.8 5.1 3.8 8.5s-1.3 6.2\
         -3.8 8.5",
        "M3.5 12h17M5.2 7.5h13.6M5.2 16.5h13.6",
    ];
    pub const PEAK: &[&str] = &[
        "M2.5 19.5l6.5-11 4 6.5 2.5-3.5 6 8z",
        "M15.5 5.5a2 2 0 1 0 4 0a2 2 0 1 0 -4 0",
    ];
    pub const GEAR: &[&str] = &[
        "M5.5 12a6.5 6.5 0 1 0 13 0a6.5 6.5 0 1 0 -13 0",
        "M9.5 12a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0 -5 0",
        "M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8\
         -1.8M16.6 7.4l1.8-1.8",
    ];
    pub const MAGNIFIER: &[&str] = &[
        "M4 10.5a6.5 6.5 0 1 0 13 0a6.5 6.5 0 1 0 -13 0",
        "M15.2 15.2l5.3 5.3",
        "M9 10.5a1.5 2 0 1 0 3 0a1.5 2 0 1 0 -3 0M7.8 9l1.4.6M13.2 9l-1.4.6M7.8 12.2l1.4-.6\
         M13.2 12.2l-1.4-.6",
    ];
    pub const CHECK: &[&str] = &[
        "M3.5 12a8.5 8.5 0 1 0 17 0a8.5 8.5 0 1 0 -17 0",
        "M8 12.3l2.7 2.7L16 9.5",
    ];
    pub const SHIELD: &[&str] = &[
        "M12 3l7.5 3v5.5c0 4.6-3.2 8.2-7.5 9.5-4.3-1.3-7.5-4.9-7.5-9.5V6z",
        "M12 7.5v9",
    ];
    pub const WIND: &[&str] = &[
        "M3 8.5h10.5a2.5 2.5 0 1 0-2.5-2.5",
        "M3 12.5h15a2.5 2.5 0 1 1-2.5 2.5",
        "M3 16.5h7",
    ];
    pub const COMPASS: &[&str] = &[
        "M3.5 12a8.5 8.5 0 1 0 17 0a8.5 8.5 0 1 0 -17 0",
        "M15.5 8.5l-2 5-5 2 2-5z",
    ];
    pub const HIVE: &[&str] = &[
        "M12 5.5l3.5 2v4l-3.5 2-3.5-2v-4z",
        "M8.5 11.5l3.5 2v4l-3.5 2-3.5-2v-4z",
        "M15.5 11.5l3.5 2v4l-3.5 2-3.5-2v-4z",
    ];
    pub const TARGET: &[&str] = &[
        "M3.5 12a8.5 8.5 0 1 0 17 0a8.5 8.5 0 1 0 -17 0",
        "M7 12a5 5 0 1 0 10 0a5 5 0 1 0 -10 0",
        "M10.5 12a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0 -3 0",
    ];
    pub const ANVIL: &[&str] = &[
        "M3.5 7.5h12c.5 2 2.5 3.5 5 3.5h-5.5l-1 3.5h-4L9 11H6.5c-1.7 0-3-1.3-3-3z",
        "M7.5 19h9M10 14.5L8.5 19M14 14.5l1.5 4.5",
    ];
    pub const LIGHTHOUSE: &[&str] = &[
        "M10 20.5l1-12h2l1 12z",
        "M10.5 8.5h3V6h-3zM11 6l1-1.5L13 6",
        "M15.5 6l4.5-1.5M15.5 8.5l4.5 1.5M8.5 6L4 4.5M8.5 8.5L4 10",
        "M6.5 20.5h11",
    ];
    pub const BOOKS: &[&str] = &[
        "M4.5 4.5h4v15h-4zM8.5 4.5h4v15h-4z",
        "M14 5.3l3.9-1 3.6 14.4-3.9 1z",
        "M4.5 8h8M4.5 16h8",
    ];
}
