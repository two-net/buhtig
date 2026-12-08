//! The SVG source of a milestone card (FR-SHARE-17), 1200 by 630 pixels: BuhTig's mark and
//! wordmark, the resource's name, the milestone large, in the accent, and what it is of below
//! it, with confetti at the right, above where the dashboard is and the milestone's day.
//!
//! The confetti is BuhTig's own art (CON-10) and says nothing: what the card celebrates is in
//! its words, which its title says too (NFR-UX-05, FR-SHARE-05).

use std::fmt::Write;

use super::{At, Drawing, LARGE, Svg, fit};
use crate::card::milestone::{
    MILESTONE, OrganizationMilestone, RepositoryMilestone, headline, subline,
};
use crate::card::render::{HEIGHT, REGULAR, SEMIBOLD};
use crate::card::theme::{Color, Palette};
use crate::card::{Card, Layout};
use crate::milestones::Milestone;

/// Where a milestone card's name and footer sit, as on a dashboard's large card. It has no
/// description, figures or chart.
const AT: At = At {
    title: 176.0,
    description: 0.0,
    figure: 0.0,
    figure_label: 0.0,
    label: 0.0,
    chart: 0.0,
    footer: 598.0,
    height: HEIGHT as f32,
};

/// The sizes that the milestone is set at, the largest that fits.
const HEADLINES: [f32; 4] = [112.0, 96.0, 80.0, 64.0];
/// The baselines of the milestone and of what it is of, and the size of that.
const HEADLINE_Y: f32 = 356.0;
const SUBLINE_Y: f32 = 424.0;
const SUBLINE: f32 = 32.0;
/// How wide the milestone and what it is of may be, left of the confetti.
const TEXT_WIDTH: f32 = 720.0;

/// A piece of confetti: where its middle is, its shape, how far it is turned, and whether it
/// is in the accent or in the muted text's color.
struct Piece {
    x: f32,
    y: f32,
    shape: Shape,
    turn: f32,
    accent: bool,
}

enum Shape {
    Strip,
    Square,
    Dot,
}

const fn piece(x: f32, y: f32, shape: Shape, turn: f32, accent: bool) -> Piece {
    Piece {
        x,
        y,
        shape,
        turn,
        accent,
    }
}

/// The confetti, at the right of the card, below the name and above the footer.
const CONFETTI: [Piece; 18] = [
    piece(866.0, 252.0, Shape::Strip, 20.0, true),
    piece(936.0, 236.0, Shape::Dot, 0.0, false),
    piece(1004.0, 264.0, Shape::Square, 35.0, true),
    piece(1082.0, 242.0, Shape::Strip, -25.0, false),
    piece(1124.0, 304.0, Shape::Dot, 0.0, true),
    piece(892.0, 316.0, Shape::Square, -15.0, false),
    piece(962.0, 334.0, Shape::Strip, 60.0, true),
    piece(1044.0, 320.0, Shape::Dot, 0.0, false),
    piece(1112.0, 374.0, Shape::Strip, 15.0, true),
    piece(854.0, 394.0, Shape::Dot, 0.0, true),
    piece(924.0, 414.0, Shape::Strip, -40.0, false),
    piece(1002.0, 396.0, Shape::Square, 10.0, true),
    piece(1074.0, 434.0, Shape::Dot, 0.0, false),
    piece(872.0, 474.0, Shape::Square, 45.0, false),
    piece(952.0, 490.0, Shape::Dot, 0.0, true),
    piece(1032.0, 474.0, Shape::Strip, -60.0, true),
    piece(1104.0, 508.0, Shape::Square, -30.0, false),
    piece(992.0, 536.0, Shape::Dot, 0.0, false),
];

/// The source of the card `card` of the repository's `milestone`, in `palette`.
pub(super) fn repository(
    card: &Card,
    milestone: &RepositoryMilestone,
    palette: Palette,
) -> Drawing {
    let mut svg = svg(palette);
    let width = svg.header(MILESTONE);
    svg.title(&format!("{}/", milestone.owner), &milestone.repo, width);
    svg.celebrate(&milestone.milestone, false);
    svg.footer(&card.address, &card.day);
    svg.finish()
}

/// The source of the card `card` of the organization's `milestone`, in `palette`.
pub(super) fn organization(
    card: &Card,
    milestone: &OrganizationMilestone,
    palette: Palette,
) -> Drawing {
    let mut svg = svg(palette);
    let width = svg.header(MILESTONE);
    match &milestone.name {
        Some(name) if name != &milestone.login => {
            svg.title_then_muted(name, &milestone.login, width);
        }
        _ => svg.title("", &milestone.login, width),
    }
    svg.celebrate(&milestone.milestone, true);
    svg.footer(&card.address, &card.day);
    svg.finish()
}

/// A card's source in `palette`, large and still.
fn svg(palette: Palette) -> Svg {
    Svg {
        out: String::with_capacity(8 * 1024),
        palette,
        sizes: &LARGE,
        at: AT,
        layout: Layout::Large,
        motion: None,
        marked: false,
    }
}

impl Svg {
    /// The confetti, and the milestone large, with what it is of below it.
    fn celebrate(&mut self, milestone: &Milestone, organization: bool) {
        self.confetti();
        let Palette { accent, muted, .. } = self.palette;
        let margin = self.sizes.margin;
        let headline = headline(&milestone.kind);
        let size = HEADLINES
            .into_iter()
            .find(|size| SEMIBOLD.width(&headline, *size) <= TEXT_WIDTH)
            .unwrap_or(HEADLINES[HEADLINES.len() - 1]);
        let shown = fit(&SEMIBOLD, &headline, size, TEXT_WIDTH);
        self.text(margin, HEADLINE_Y, size, 600, accent, "start", &shown);
        if let Some(subline) = subline(milestone, organization) {
            let shown = fit(&REGULAR, &subline, SUBLINE, TEXT_WIDTH);
            self.text(margin, SUBLINE_Y, SUBLINE, 400, muted, "start", &shown);
        }
    }

    fn confetti(&mut self) {
        let Palette { accent, muted, .. } = self.palette;
        for piece in &CONFETTI {
            let fill: Color = if piece.accent { accent } else { muted };
            let Piece { x, y, turn, .. } = *piece;
            let _ = match piece.shape {
                Shape::Strip => write!(
                    self.out,
                    "<rect x=\"-6\" y=\"-14\" width=\"12\" height=\"28\" rx=\"3\" fill=\"{fill}\" \
                     transform=\"translate({x} {y}) rotate({turn})\"/>"
                ),
                Shape::Square => write!(
                    self.out,
                    "<rect x=\"-7\" y=\"-7\" width=\"14\" height=\"14\" rx=\"2\" fill=\"{fill}\" \
                     transform=\"translate({x} {y}) rotate({turn})\"/>"
                ),
                Shape::Dot => write!(
                    self.out,
                    "<circle cx=\"{x}\" cy=\"{y}\" r=\"7\" fill=\"{fill}\"/>"
                ),
            };
        }
    }
}
