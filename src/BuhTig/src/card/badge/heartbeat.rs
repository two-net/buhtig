//! A repository's heartbeat (FR-SHARE-19): a badge of its commits per week of the last 12
//! weeks, as a line that spikes in busy weeks and lies flat in quiet ones, beside BuhTig's
//! mark, then its commits of the last 4 weeks in words. It shows at a glance whether a
//! project is alive. A repository that had no commits in those weeks, or that is archived,
//! has a flat line, and words that say which; one whose activity BuhTig does not have yet
//! has a dotted one, and words that say so. The words, and its title, always say what the
//! line shows, so the line is never all there is to it (NFR-UX-05).
//!
//! A line that has a beat beats gently, by CSS in the SVG: a gap sweeps along it from its
//! start to its end, as along a heart monitor's trace, a few times, and then the line rests.
//! It moves for under 5 seconds, as what moves of itself and cannot be paused must (WCAG
//! 2.2.2, NFR-UX-02), since a README's image cannot be. As on an animated card, the line
//! starts out whole, and only its keyframes move it, so none of it plays where reduced
//! motion is asked for (FR-ANIM-10), and none of it is there when `ui.animations` is off.

use std::fmt::Write;

use super::super::draw::{STILL, fit, length, line_points, path_of};
use super::super::render::SEMIBOLD;
use super::super::theme::Palette;
use super::{Badge, Colors, Figure, GAP, MARK, PAD, SIZE, VALUE_WIDTH, end, frame};

/// The room that the line has across: 6 pixels for each of 12 weeks, after the first.
const LINE_WIDTH: f32 = 66.0;

/// Where the line is at the busiest week, and at a week of none.
const LINE_TOP: f32 = 4.0;
const LINE_BOTTOM: f32 = 16.0;

/// How thick the line is.
const STROKE: f32 = 1.5;

/// The dots of a line that BuhTig does not have yet: dashes as long as this, with round
/// ends, and this far apart.
const DOTS: &str = "0.5 3";

/// The gap that sweeps along a beating line.
const SWEEP: f32 = 8.0;

/// How long one sweep takes, and how many there are: all of them in under 5 seconds.
const BEAT_MS: u32 = 1500;
const BEATS: u32 = 3;
const _: () = assert!(
    BEAT_MS * BEATS < 5000,
    "a heartbeat beats for under 5 seconds"
);

/// The SVG source of the heartbeat `badge`, in `palette` if it has one, or else in BuhTig's
/// colors, and the CSS of its beat, if it has one and may `animate`.
pub(super) fn source(
    badge: &Badge,
    palette: Option<&Palette>,
    animate: bool,
) -> (String, Option<String>) {
    let colors = palette.map_or_else(Colors::buhtig, Colors::of);
    let value = fit(&SEMIBOLD, &badge.figure.shown(), SIZE, VALUE_WIDTH);
    let line_x = PAD + MARK + GAP;
    let left = (line_x + LINE_WIDTH + PAD).ceil();
    let mut out = frame(left, &value, &colors);
    let (points, beats) = match &badge.figure {
        Figure::Pulse { weeks, .. } => (
            line_points(
                weeks,
                line_x,
                LINE_BOTTOM,
                LINE_WIDTH,
                LINE_BOTTOM - LINE_TOP,
            ),
            true,
        ),
        // Flat along the bottom, as weeks of no commits would be.
        _ => (
            line_points(&[], line_x, LINE_BOTTOM, LINE_WIDTH, 0.0),
            false,
        ),
    };
    let dots = match badge.figure {
        Figure::Unknown => format!(" stroke-dasharray=\"{DOTS}\""),
        _ => String::new(),
    };
    let style = (beats && animate).then(|| beat(length(&points)));
    let (open, close) = match style {
        Some(_) => ("<g id=\"bt-pulse\">", "</g>"),
        None => ("", ""),
    };
    let _ = write!(
        out,
        "{open}<path d=\"M{}\" fill=\"none\" stroke=\"{}\" stroke-width=\"{STROKE}\" \
         stroke-linecap=\"round\" stroke-linejoin=\"round\"{dots}/>{close}",
        path_of(&points),
        colors.line,
    );
    end(&mut out, left, &value, &colors);
    (out, style)
}

/// The CSS of the beat of a line `length` long: a gap that sweeps along it from its start
/// to its end, [`BEATS`] times, after which the line rests, whole, and none of it where
/// reduced motion is asked for.
///
/// The line is one dash and one gap: where the dash starts along the line moves from one
/// period before its start to its start, so the gap moves from before the line's start to
/// past its end.
fn beat(length: f32) -> String {
    // A little longer than the line, which the SVG writes rounded.
    let dash = length.ceil() + 2.0;
    let period = dash + SWEEP;
    format!(
        "@keyframes bt-beat{{\
         from{{stroke-dasharray:{dash} {SWEEP};stroke-dashoffset:{period}}}\
         to{{stroke-dasharray:{dash} {SWEEP};stroke-dashoffset:0}}}}\
         #bt-pulse path{{animation:bt-beat {BEAT_MS}ms linear {BEATS}}}{STILL}"
    )
}

#[cfg(test)]
mod tests {
    use super::super::Metric;
    use super::*;
    use crate::card::render;

    fn badge(figure: Figure) -> Badge {
        Badge {
            name: "Acme/Widget".to_owned(),
            metric: Metric::Heartbeat,
            figure,
        }
    }

    fn pulse() -> Figure {
        Figure::Pulse {
            weeks: vec![0, 1, 2, 3, 4, 0, 1, 2, 3, 4, 0, 1],
            recent: 8,
            busiest: "12 Oct 2025".to_owned(),
        }
    }

    /// FR-SHARE-19: a line with a beat spikes in its busy weeks, and beats for under 5
    /// seconds, and only where it may.
    #[test]
    fn a_pulse_beats_briefly() {
        let (source, style) = source(&badge(pulse()), None, true);
        let style = style.unwrap();
        assert!(
            source.contains("<g id=\"bt-pulse\"><path d=\"M"),
            "{source}"
        );
        // From the bottom, at a week of none, to the top, at the busiest.
        assert!(source.contains(&format!(" {LINE_BOTTOM:.1} L")), "{source}");
        assert!(source.contains(&format!(" {LINE_TOP:.1} L")), "{source}");
        assert!(style.contains(&format!("animation:bt-beat {BEAT_MS}ms linear {BEATS}")));
        assert!(style.ends_with(STILL), "{style}");
        render::svg(&source, &badge(pulse()).alt(), Some(&style)).unwrap();

        // Still, where animations are off.
        let (still, none) = super::source(&badge(pulse()), None, false);
        assert_eq!(none, None);
        assert!(!still.contains("bt-pulse"), "{still}");
    }

    /// FR-SHARE-19: a flat line has no beat, whether it may animate or not, and a line that
    /// is not known yet is dotted.
    #[test]
    fn flat_lines_do_not_beat() {
        for figure in [Figure::Quiet, Figure::Archived, Figure::Unknown] {
            let (source, style) = source(&badge(figure.clone()), None, true);
            assert_eq!(style, None, "{figure:?}");
            assert!(!source.contains("bt-pulse"), "{figure:?}: {source}");
            let flat = format!("{LINE_BOTTOM:.1} L");
            assert_eq!(source.matches(&flat).count(), 1, "{figure:?}: {source}");
            assert_eq!(
                source.contains("stroke-dasharray"),
                figure == Figure::Unknown,
                "{figure:?}: {source}"
            );
            render::svg(&source, &badge(figure).alt(), None).unwrap();
        }
    }

    /// The gap of the beat is past the line's end where it starts and where it ends, so the
    /// line is whole between sweeps.
    #[test]
    fn the_beat_starts_and_ends_whole() {
        let style = beat(70.4);
        assert!(
            style.contains("from{stroke-dasharray:73 8;stroke-dashoffset:81}"),
            "{style}"
        );
        assert!(
            style.contains("to{stroke-dasharray:73 8;stroke-dashoffset:0}"),
            "{style}"
        );
    }
}
