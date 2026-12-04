//! A summary card's SVG source, drawn as the SVG and the PNG that BuhTig serves, in process
//! (CON-06, FR-SHARE-04). Its text is set in fonts that BuhTig embeds, and the SVG has it as
//! outlines, so a card looks the same wherever it is shown, with no fonts from the host,
//! which has none, or from the viewer:
//!
//! - BuhTig's display face, Bricolage Grotesque 96pt ExtraBold, for the wordmark, as the
//!   UI has it (`src/fonts/buhtig-display.woff2`), cut down to the letters of "BuhTig";
//! - Noto Sans, Regular and SemiBold, for the rest, cut down to Latin, Greek and Cyrillic.
//!
//! Both are under the SIL Open Font License, beside them in `fonts/`. Noto Sans is from
//! its release v2.015 (<https://github.com/notofonts/latin-greek-cyrillic>), unhinted. Both
//! were cut with fontTools:
//!
//! ```sh
//! pyftsubset NotoSans-Regular.ttf --unicodes=U+0020-007E,U+00A0-024F,U+02B0-036F,\
//! U+0370-03FF,U+0400-052F,U+1E00-1EFF,U+2000-206F,U+2070-209F,U+20A0-20CF,U+2100-214F,\
//! U+2190-21FF,U+2212,U+2215,U+FEFF,U+FFFD --layout-features=kern,liga,mark,mkmk,ccmp,locl,calt \
//! --no-hinting --desubroutinize --name-IDs='*' --name-languages='*' \
//! --output-file=NotoSans-Regular.ttf   # and the same for NotoSans-SemiBold.ttf
//! pyftsubset buhtig-display.ttf --text=BuhTig --layout-features=kern --no-hinting \
//! --name-IDs='*' --output-file=BuhTigDisplay.ttf   # from the .woff2, decompressed
//! ```

use std::sync::{Arc, OnceLock};

use axum::http::HeaderValue;
use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use resvg::tiny_skia::{Pixmap, Transform};
use resvg::usvg::{self, fontdb};
use skrifa::instance::{LocationRef, Size};
use skrifa::{FontRef, MetadataProvider};

use crate::crypto;
use crate::preview::escape;

/// A card's width, in pixels: that of the images that link previews show largest.
pub(crate) const WIDTH: u32 = 1200;

/// A card's height, in pixels.
pub(crate) const HEIGHT: u32 = 630;

/// The family of a card's text.
pub(super) const TEXT: &str = "Noto Sans";

/// The family of the wordmark, as its font names it. It must be quoted in `font-family`,
/// since "96pt" is no CSS identifier.
pub(super) const DISPLAY: &str = "Bricolage Grotesque 96pt ExtraBold";

const DISPLAY_FONT: &[u8] = include_bytes!("../../fonts/BuhTigDisplay.ttf");

/// A face of [`TEXT`], to measure text with.
pub(super) struct Face(&'static [u8]);

/// [`TEXT`] at its regular weight, 400.
pub(super) const REGULAR: Face = Face(include_bytes!("../../fonts/NotoSans-Regular.ttf"));

/// [`TEXT`] at its semibold weight, 600.
pub(super) const SEMIBOLD: Face = Face(include_bytes!("../../fonts/NotoSans-SemiBold.ttf"));

/// [`DISPLAY`], which has the letters of "BuhTig" alone.
pub(super) const WORDMARK: Face = Face(DISPLAY_FONT);

impl Face {
    fn font(&self) -> FontRef<'static> {
        FontRef::new(self.0).expect("the fonts BuhTig embeds are valid")
    }

    /// Whether the face has a glyph for `c`.
    pub(super) fn draws(&self, c: char) -> bool {
        self.font().charmap().map(c).is_some()
    }

    /// How wide `text` is at `size` pixels, a little wider than drawn, if anything: its
    /// glyphs' advances, without kerning, which mostly narrows text.
    pub(super) fn width(&self, text: &str, size: f32) -> f32 {
        let font = self.font();
        let charmap = font.charmap();
        let metrics = font.glyph_metrics(Size::new(size), LocationRef::default());
        text.chars()
            .filter_map(|c| charmap.map(c))
            .filter_map(|glyph| metrics.advance_width(glyph))
            .sum()
    }
}

/// `text` without the characters that the card's fonts cannot draw, so that it shows no
/// boxes in their place, or `None` if that would leave out a letter or a digit, as of a
/// script the fonts lack, or leave nothing: what would be left would not say the same.
/// Symbols, such as emoji, are only left out.
pub(super) fn drawable(text: &str) -> Option<String> {
    let mut kept = String::with_capacity(text.len());
    for c in text.chars() {
        if REGULAR.draws(c) && SEMIBOLD.draws(c) {
            kept.push(c);
        } else if c.is_alphanumeric() {
            return None;
        }
    }
    let kept = kept.split_whitespace().collect::<Vec<_>>().join(" ");
    (!kept.is_empty()).then_some(kept)
}

/// The fonts that cards are drawn with, and no others.
fn fonts() -> Arc<fontdb::Database> {
    static FONTS: OnceLock<Arc<fontdb::Database>> = OnceLock::new();
    FONTS
        .get_or_init(|| {
            let mut fonts = fontdb::Database::new();
            for font in [DISPLAY_FONT, REGULAR.0, SEMIBOLD.0] {
                fonts.load_font_data(font.to_vec());
            }
            fonts.set_sans_serif_family(TEXT);
            Arc::new(fonts)
        })
        .clone()
}

/// `source` as drawn, with BuhTig's fonts. It reads no files: a card's source refers to
/// nothing outside itself.
fn tree(source: &str) -> Result<usvg::Tree, String> {
    let options = usvg::Options {
        font_family: TEXT.to_owned(),
        fontdb: fonts(),
        ..usvg::Options::default()
    };
    usvg::Tree::from_str(source, &options).map_err(|error| error.to_string())
}

/// `source` as an SVG whose text is outlines, which says what it shows as `alt`, both to
/// assistive technology and as its title (FR-SHARE-05), with `style` as its CSS, if it has
/// any: usvg keeps no `<style>` of its own, though it keeps the ids of groups, which CSS
/// may then name.
pub(super) fn svg(source: &str, alt: &str, style: Option<&str>) -> Result<Vec<u8>, String> {
    // To the hundredth of a pixel, which is plenty, rather than to 8 decimals, and on as
    // few lines as can be: an SVG of outlines is large enough.
    let options = usvg::WriteOptions {
        coordinates_precision: 2,
        transforms_precision: 4,
        indent: usvg::Indent::None,
        ..usvg::WriteOptions::default()
    };
    let svg = tree(source)?.to_string(&options);
    titled(&svg, alt, style)
        .map(String::into_bytes)
        .ok_or_else(|| "the SVG has no root element".to_owned())
}

/// `source` as a PNG, of the size that it says.
pub(super) fn png(source: &str) -> Result<Vec<u8>, String> {
    let tree = tree(source)?;
    let size = tree.size().to_int_size();
    let mut pixmap = Pixmap::new(size.width(), size.height()).ok_or("an image has no size")?;
    resvg::render(&tree, Transform::default(), &mut pixmap.as_mut());
    pixmap.encode_png().map_err(|error| error.to_string())
}

/// `svg` with `alt` as its accessible name and its title, and `style`, if any, as its CSS,
/// at the start of its root element. `style` must be text that needs no escaping, which
/// BuhTig's own CSS is.
fn titled(svg: &str, alt: &str, style: Option<&str>) -> Option<String> {
    let start = svg.find("<svg")?;
    let end = start + svg[start..].find('>')?;
    if svg[..end].ends_with('/') {
        return None;
    }
    let alt = escape(alt);
    let style = style
        .map(|style| format!("<style>{style}</style>"))
        .unwrap_or_default();
    Some(format!(
        "{}<svg role=\"img\" aria-label=\"{alt}\"{}><title>{alt}</title>{style}{}",
        &svg[..start],
        &svg[start + "<svg".len()..end],
        &svg[end + 1..],
    ))
}

/// The Content Security Policy of an SVG whose CSS is `style` (FR-SHARE-11): that CSS alone,
/// by its hash, rather than BuhTig's pages' policy, which allows no style in the document
/// itself (NFR-SEC-06). Nothing else may load.
pub(super) fn policy(style: &str) -> HeaderValue {
    let hash = STANDARD.encode(crypto::sha256(style.as_bytes()));
    HeaderValue::try_from(format!("default-src 'none'; style-src 'sha256-{hash}'"))
        .expect("base64 is a header")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_wordmark_and_the_text_have_their_own_fonts() {
        let fonts = fonts();
        let families: Vec<&str> = fonts
            .faces()
            .flat_map(|face| face.families.iter().map(|(family, _)| family.as_str()))
            .collect();
        assert!(families.contains(&DISPLAY), "{families:?}");
        assert!(families.contains(&TEXT), "{families:?}");
        assert_eq!(fonts.len(), 3);
    }

    #[test]
    fn text_is_measured() {
        assert_eq!(REGULAR.width("", 20.0), 0.0);
        let one = REGULAR.width("widget", 20.0);
        assert!(one > 40.0 && one < 80.0, "{one}");
        assert!((REGULAR.width("widget", 40.0) - 2.0 * one).abs() < 0.01);
        assert!(SEMIBOLD.width("widget", 20.0) > one);
    }

    #[test]
    fn what_the_fonts_cannot_draw_is_left_out() {
        assert_eq!(
            drawable("Fast ⚡️ and small 🚀"),
            Some("Fast and small".to_owned())
        );
        assert_eq!(
            drawable("Ελληνικά, русский, Tiếng Việt"),
            Some("Ελληνικά, русский, Tiếng Việt".to_owned())
        );
        // Letters of other scripts would leave words out.
        assert_eq!(drawable("A 快速 parser"), None);
        assert_eq!(drawable("🚀"), None);
        assert_eq!(drawable(" "), None);
    }

    #[test]
    fn svgs_say_what_they_show() {
        assert_eq!(
            titled("<svg width=\"1\">\n<path/></svg>", "A & <b>", None).unwrap(),
            "<svg role=\"img\" aria-label=\"A &amp; &lt;b&gt;\" width=\"1\">\
             <title>A &amp; &lt;b&gt;</title>\n<path/></svg>"
        );
        assert_eq!(
            titled("<svg>\n<path/></svg>", "A", Some("path{fill:red}")).unwrap(),
            "<svg role=\"img\" aria-label=\"A\"><title>A</title><style>path{fill:red}</style>\
             \n<path/></svg>"
        );
        assert_eq!(titled("<svg/>", "A", None), None);
        assert_eq!(titled("<path/>", "A", None), None);
    }

    /// `text` at 40 pixels in `family`, as an SVG of outlines.
    fn outlines(family: &str, text: &str) -> String {
        let source = format!(
            "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"{WIDTH}\" height=\"{HEIGHT}\">\
             <text x=\"10\" y=\"50\" font-family=\"{family}\" font-size=\"40\">{text}</text>\
             </svg>"
        );
        String::from_utf8(svg(&source, "A card", None).unwrap()).unwrap()
    }

    #[test]
    fn text_becomes_outlines() {
        let svg = outlines(TEXT, "widget");
        assert!(!svg.contains("<text"), "{svg}");
        assert!(svg.contains("<path"), "{svg}");
    }

    #[test]
    fn the_wordmark_is_set_in_the_display_face() {
        let display = outlines(&format!("'{DISPLAY}'"), "BuhTig");
        assert_ne!(display, outlines(TEXT, "BuhTig"));
        // Unquoted, the family is no CSS one, and the text falls back to Noto Sans.
        assert_eq!(outlines(DISPLAY, "BuhTig"), outlines(TEXT, "BuhTig"));
    }

    #[test]
    fn pngs_are_the_size_of_a_card() {
        let source = format!(
            "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"{WIDTH}\" height=\"{HEIGHT}\">\
             <rect width=\"10\" height=\"10\" fill=\"#0969da\"/></svg>"
        );
        let png = Pixmap::decode_png(&png(&source).unwrap()).unwrap();
        assert_eq!((png.width(), png.height()), (WIDTH, HEIGHT));
        let pixel = png.pixel(5, 5).unwrap();
        assert_eq!(
            [pixel.red(), pixel.green(), pixel.blue()],
            [0x09, 0x69, 0xda]
        );
    }
}
