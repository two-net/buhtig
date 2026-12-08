//! The SVG source of a Developer DNA card (FR-SHARE-22), 1200 by 630 pixels, or 750 by 1050
//! as a trading card: its frame, BuhTig's mark and wordmark, the user's login, their
//! archetype as an archetype card tells one ([`super::archetype`]), with its number, that it is
//! for fun, its figure, the others that hold, its emblem and the scores, and below, when it is
//! as of, whether it counts private contributions, and where to make one's own.
//!
//! Its frame is drawn in its theme's colors, around what the card says, in the room outside
//! its margins, so that it changes none of it, nor how legible it is (NFR-UX-02, NFR-UX-05).

use std::fmt::Write;

use super::archetype::{LARGE_AT, LARGE_PLACE, Place, Scores};
use super::{At, Drawing, LARGE, SEMIBOLD, Svg, TRADING, TRADING_HEIGHT, escape, fit};
use crate::card::dna::{DNA, DnaCard, Frame, PRIVATE, make_your_own};
use crate::card::render::REGULAR;
use crate::card::theme::Palette;
use crate::card::{AS_OF, Card, Layout};

/// Where a trading card's login and footer sit.
const TRADING_AT: At = At {
    title: 150.0,
    footer: 1008.0,
    height: TRADING_HEIGHT,
    ..LARGE_AT
};

/// The baseline of a trading card's line of when it is as of, above its footer.
const TRADING_AS_OF: f32 = 978.0;

/// Where each part of a trading card's archetype sits: centered, under its emblem, and its
/// scores one below the other.
const TRADING_PLACE: Place = Place {
    centered: true,
    text_width: 654.0,
    number: (420.0, 22.0),
    for_fun: Some((450.0, 20.0)),
    name: 512.0,
    names: &[56.0, 48.0, 40.0, 34.0],
    line: (556.0, 24.0, 32.0, 2),
    also: (634.0, 20.0),
    emblem: (375.0, 270.0, 96.0, 4.0),
    scores: Scores {
        top: 690.0,
        row: Some(86.0),
        label: 20.0,
        percent: 24.0,
        bar: (12.0, 10.0),
        figure: (42.0, 16.0, 20.0),
    },
};

/// The source of the DNA card `card` of `dna`, in `palette` and `layout`, large unless it is
/// a trading card.
pub(super) fn source(card: &Card, dna: &DnaCard, palette: Palette, layout: Layout) -> Drawing {
    let trading = layout == Layout::Trading;
    let (sizes, at, place, layout) = match trading {
        true => (&TRADING, TRADING_AT, &TRADING_PLACE, Layout::Trading),
        false => (&LARGE, LARGE_AT, &LARGE_PLACE, Layout::Large),
    };
    let mut svg = Svg {
        out: String::with_capacity(12 * 1024),
        palette,
        sizes,
        at,
        layout,
        motion: None,
        marked: false,
    };
    svg.frame(dna.frame);
    let width = svg.header(DNA);
    match trading {
        true => svg.centered_login(&dna.login),
        false => svg.title("@", &dna.login, width),
    }
    svg.archetype(&dna.told(), place);
    let mut when = AS_OF.replace("{day}", &card.day);
    if dna.private {
        when = format!("{PRIVATE} · {when}");
    }
    let make_your_own = make_your_own(&card.address);
    match trading {
        true => {
            let (middle, size, inner) = (svg.sizes.width / 2.0, svg.sizes.footer, sizes.inner());
            let muted = svg.palette.muted;
            let when = fit(&REGULAR, &when, size, inner);
            svg.text(middle, TRADING_AS_OF, size, 400, muted, "middle", &when);
            let mine = fit(&REGULAR, &make_your_own, size, inner);
            svg.text(middle, svg.at.footer, size, 400, muted, "middle", &mine);
        }
        false => svg.footer(&make_your_own, &when),
    }
    svg.finish()
}

impl Svg {
    /// The login, after a muted "@", centered, at the largest of the layout's title sizes
    /// that fits.
    fn centered_login(&mut self, login: &str) {
        let width = self.sizes.inner();
        let whole = format!("@{login}");
        let size = self.title_size(&whole, width);
        let fitted = fit(&SEMIBOLD, &whole, size, width);
        let name = fitted.strip_prefix('@').unwrap_or(&fitted);
        let _ = write!(
            self.out,
            "<text x=\"{}\" y=\"{}\" font-size=\"{size}\" font-weight=\"600\" \
             text-anchor=\"middle\"><tspan fill=\"{}\">@</tspan><tspan fill=\"{}\">{}</tspan>\
             </text>",
            self.sizes.width / 2.0,
            self.at.title,
            self.palette.muted,
            self.palette.fg,
            escape(name),
        );
    }

    /// `frame`, around the card, in its margins.
    fn frame(&mut self, frame: Frame) {
        let Palette {
            accent,
            series,
            border,
            fg,
            muted,
            ..
        } = self.palette;
        let (width, height) = (self.sizes.width, self.at.height);
        // A rectangle `inset` in from each side.
        let rect = |inset: f32| (inset, inset, width - 2.0 * inset, height - 2.0 * inset);
        match frame {
            Frame::Classic => {
                let (x, y, w, h) = rect(12.0);
                let _ = write!(
                    self.out,
                    "<rect x=\"{x}\" y=\"{y}\" width=\"{w}\" height=\"{h}\" rx=\"20\" \
                     fill=\"none\" stroke=\"{accent}\" stroke-width=\"4\"/>"
                );
                let (x, y, w, h) = rect(22.0);
                let _ = write!(
                    self.out,
                    "<rect x=\"{x}\" y=\"{y}\" width=\"{w}\" height=\"{h}\" rx=\"12\" \
                     fill=\"none\" stroke=\"{border}\" stroke-width=\"1.5\"/>"
                );
            }
            Frame::Holo => {
                // A sheen across the accent, through the theme's text and muted text, which
                // differ from it in every theme, and its charts' color.
                let _ = write!(
                    self.out,
                    "<linearGradient id=\"bt-holo\" x1=\"0\" y1=\"0\" x2=\"1\" y2=\"1\">\
                     <stop offset=\"0\" stop-color=\"{accent}\"/>\
                     <stop offset=\"0.18\" stop-color=\"{muted}\"/>\
                     <stop offset=\"0.36\" stop-color=\"{accent}\"/>\
                     <stop offset=\"0.5\" stop-color=\"{fg}\"/>\
                     <stop offset=\"0.64\" stop-color=\"{series}\"/>\
                     <stop offset=\"0.82\" stop-color=\"{muted}\"/>\
                     <stop offset=\"1\" stop-color=\"{accent}\"/></linearGradient>"
                );
                let (x, y, w, h) = rect(10.0);
                let _ = write!(
                    self.out,
                    "<rect x=\"{x}\" y=\"{y}\" width=\"{w}\" height=\"{h}\" rx=\"22\" \
                     fill=\"none\" stroke=\"url(#bt-holo)\" stroke-width=\"8\"/>"
                );
                let (x, y, w, h) = rect(24.0);
                let _ = write!(
                    self.out,
                    "<rect x=\"{x}\" y=\"{y}\" width=\"{w}\" height=\"{h}\" rx=\"12\" \
                     fill=\"none\" stroke=\"url(#bt-holo)\" stroke-width=\"1.5\" \
                     stroke-opacity=\"0.6\"/>"
                );
            }
            Frame::Retro => {
                let (x, y, w, h) = rect(11.0);
                let _ = write!(
                    self.out,
                    "<rect x=\"{x}\" y=\"{y}\" width=\"{w}\" height=\"{h}\" fill=\"none\" \
                     stroke=\"{accent}\" stroke-width=\"10\"/>"
                );
                let (x, y, w, h) = rect(26.0);
                let _ = write!(
                    self.out,
                    "<rect x=\"{x}\" y=\"{y}\" width=\"{w}\" height=\"{h}\" fill=\"none\" \
                     stroke=\"{series}\" stroke-width=\"2\" stroke-dasharray=\"8 6\"/>"
                );
            }
            Frame::Blueprint => {
                let inset = 18.0;
                let (x, y, w, h) = rect(inset);
                let _ = write!(
                    self.out,
                    "<rect x=\"{x}\" y=\"{y}\" width=\"{w}\" height=\"{h}\" fill=\"none\" \
                     stroke=\"{border}\" stroke-width=\"1.5\"/>"
                );
                // Ticks every 24 pixels along each side, inwards, every fifth longer.
                let mut ticks = String::new();
                let tick = |at: usize| if at.is_multiple_of(5) { 10.0 } else { 5.0 };
                let (right, bottom) = (width - inset, height - inset);
                for (at, x) in steps(inset, right).enumerate() {
                    let long = tick(at);
                    let _ = write!(ticks, "M{x} {inset}v{long}M{x} {bottom}v-{long}");
                }
                for (at, y) in steps(inset, bottom).enumerate() {
                    let long = tick(at);
                    let _ = write!(ticks, "M{inset} {y}h{long}M{right} {y}h-{long}");
                }
                let _ = write!(
                    self.out,
                    "<path d=\"{ticks}\" fill=\"none\" stroke=\"{border}\" stroke-width=\"1\"/>"
                );
                // A cross at each corner.
                let mut crosses = String::new();
                for (x, y) in [
                    (inset, inset),
                    (right, inset),
                    (inset, bottom),
                    (right, bottom),
                ] {
                    let _ = write!(crosses, "M{} {y}h20M{x} {}v20", x - 10.0, y - 10.0);
                }
                let _ = write!(
                    self.out,
                    "<path d=\"{crosses}\" fill=\"none\" stroke=\"{accent}\" stroke-width=\"2\"/>"
                );
            }
        }
    }
}

/// The places from `start` to `end`, 24 pixels apart, but the first and the last, which are
/// the corners'.
fn steps(start: f32, end: f32) -> impl Iterator<Item = f32> {
    let count = ((end - start) / 24.0).floor() as usize;
    (1..count).map(move |step| start + step as f32 * 24.0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::card::render;
    use crate::card::theme;
    use crate::card::{Subject, draw};
    use crate::dna::rules::{Archetype, Dna, Score};

    fn dna(frame: Frame, private: bool) -> DnaCard {
        DnaCard {
            login: "mona".to_owned(),
            dna: Dna {
                archetype: Archetype::OpenSourceHero {
                    others: 1_204,
                    work: 1_310,
                },
                also: vec![
                    Archetype::WeekendWarrior {
                        weekend: 400,
                        contributions: 900,
                    },
                    Archetype::Machine { weeks: 50, of: 52 },
                    Archetype::Explorer { repositories: 40 },
                ],
                scores: vec![
                    Score::Consistency { weeks: 50, of: 52 },
                    Score::Exploration {
                        others: 800,
                        commits: 1_000,
                    },
                    Score::Collaboration {
                        others: 1_204,
                        work: 1_310,
                    },
                ],
            },
            private,
            frame,
        }
    }

    fn card(dna: DnaCard) -> Card {
        Card {
            subject: Subject::Dna(Box::new(dna)),
            address: "buhtig.example.com/-/me/dna".to_owned(),
            day: "9 Dec 2026".to_owned(),
        }
    }

    #[test]
    fn dna_cards_come_in_every_frame_layout_and_theme() {
        for frame in Frame::ALL {
            for layout in [Layout::Large, Layout::Trading] {
                for (name, palette) in theme::all() {
                    let card = card(dna(frame, true));
                    let drawing = draw::source(&card, *palette, layout, false);
                    let source = &drawing.source;
                    assert!(drawing.style.is_none());
                    let size = match layout {
                        Layout::Trading => "width=\"750\" height=\"1050\"",
                        _ => "width=\"1200\" height=\"630\"",
                    };
                    assert!(source.contains(size), "{frame:?} {layout:?} {name}");
                    for text in [
                        "Developer DNA",
                        "mona",
                        "The Open Source Hero",
                        "No. 4 of 13",
                    ] {
                        assert!(source.contains(text), "{text} in {frame:?} {layout:?}");
                    }
                    assert!(source.contains("Make your own: buhtig.example.com/-/me/dna"));
                    assert!(source.contains("Includes private contributions"));
                    assert!(source.contains("As of 9 Dec 2026"));
                    // It renders, in a light theme and a dark one that shades.
                    if ["light", "glass-dark"].contains(name) {
                        render::png(source).unwrap();
                    }
                }
            }
        }
    }

    #[test]
    fn the_for_fun_line_fits_whole() {
        for layout in [Layout::Large, Layout::Trading] {
            let source = draw::source(
                &card(dna(Frame::Classic, false)),
                theme::light(),
                layout,
                false,
            )
            .source;
            assert!(
                source.contains("For fun, not an assessment of skill<"),
                "{layout:?}"
            );
            assert!(!source.contains("Includes private contributions"));
            // The figures of the archetype, whole, on two lines at most.
            assert!(source.contains("92% of commits, pull requests and reviews"));
        }
    }

    #[test]
    fn a_login_is_escaped() {
        let mut odd = dna(Frame::Blueprint, false);
        odd.login = "<mona>".to_owned();
        for layout in [Layout::Large, Layout::Trading] {
            let source = draw::source(&card(odd.clone()), theme::light(), layout, false).source;
            assert!(source.contains("&lt;mona&gt;"));
            assert!(!source.contains("<mona>"));
        }
    }
}
