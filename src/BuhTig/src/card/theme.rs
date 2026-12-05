//! The colors that cards and badges are drawn in (FR-SHARE-12, FR-SHARE-13): one of BuhTig's
//! own themes, chosen with `?theme=`, or a theme with colors of the reader's own, given with
//! `?bg=`, `?fg=` and `?accent=` as six lowercase hexadecimal digits, such as `0d1117`.
//!
//! BuhTig's themes are data files in `themes/`, one per theme, named after it, so that anyone
//! may propose one in a pull request (`themes/README.md`). Each comes in a light and a dark
//! version, `{name}` and `{name}-dark`, but the first two, `light` and `dark`, which are the
//! UI's own colors.
//!
//! Every theme, and every set of colors of a reader's own, keeps a contrast of 4.5:1 at least
//! between its background and each color drawn on it (NFR-UX-02): its text, its muted text,
//! and its accent, which BuhTig's mark is drawn in, and which a badge's value is written on.
//! Colors that would not are refused. What a card or a badge says is said in words, never by
//! color alone (NFR-UX-05), so a theme can change no meaning.

use std::fmt;
use std::sync::LazyLock;

use toml::{Table, Value};

/// The least contrast between a background and what is drawn on it (WCAG 2.2, 1.4.3).
const CONTRAST: f64 = 4.5;

/// BuhTig's themes, by name, from their files in `themes/`.
const FILES: [(&str, &str); 8] = [
    ("light", include_str!("../../themes/light.toml")),
    ("dark", include_str!("../../themes/dark.toml")),
    ("contrast", include_str!("../../themes/contrast.toml")),
    (
        "contrast-dark",
        include_str!("../../themes/contrast-dark.toml"),
    ),
    ("muted", include_str!("../../themes/muted.toml")),
    ("muted-dark", include_str!("../../themes/muted-dark.toml")),
    ("glass", include_str!("../../themes/glass.toml")),
    ("glass-dark", include_str!("../../themes/glass-dark.toml")),
];

/// The share of the way from the text's color to the background's that muted text is drawn
/// at, at most, in colors of a reader's own.
const MUTED: f64 = 0.45;

/// The share of the way from the text's color to the background's that borders are drawn at,
/// in colors of a reader's own: lines that only frame what is said.
const BORDER: f64 = 0.8;

/// A color, as red, green and blue.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub(super) struct Color([u8; 3]);

impl Color {
    pub(super) const WHITE: Color = Color([255; 3]);

    /// The color of six lowercase hexadecimal digits, such as `0d1117`, and of nothing else,
    /// so that each color is written one way alone, and an image in it has one URL.
    pub(super) fn parse(hex: &str) -> Option<Color> {
        let digits = hex.as_bytes();
        if digits.len() != 6
            || !digits
                .iter()
                .all(|d| matches!(d, b'0'..=b'9' | b'a'..=b'f'))
        {
            return None;
        }
        let channel = |at: usize| u8::from_str_radix(&hex[at..at + 2], 16).ok();
        Some(Color([channel(0)?, channel(2)?, channel(4)?]))
    }

    /// Its relative luminance, from 0 for black to 1 for white (WCAG 2.2).
    pub(super) fn luminance(self) -> f64 {
        let linear = |channel: u8| {
            let value = f64::from(channel) / 255.0;
            match value <= 0.040_45 {
                true => value / 12.92,
                false => ((value + 0.055) / 1.055).powf(2.4),
            }
        };
        let [red, green, blue] = self.0.map(linear);
        0.2126 * red + 0.7152 * green + 0.0722 * blue
    }

    /// The contrast between it and `other`, from 1 to 21 (WCAG 2.2).
    pub(super) fn contrast(self, other: Color) -> f64 {
        let (a, b) = (self.luminance(), other.luminance());
        (a.max(b) + 0.05) / (a.min(b) + 0.05)
    }

    /// The color `share` of the way from it to `other`, as SVG blends colors.
    fn towards(self, other: Color, share: f64) -> Color {
        let mut mixed = [0; 3];
        for (at, channel) in mixed.iter_mut().enumerate() {
            let (from, to) = (f64::from(self.0[at]), f64::from(other.0[at]));
            *channel = (from + (to - from) * share).round() as u8;
        }
        Color(mixed)
    }
}

/// As SVG writes it, such as `#0d1117`.
impl fmt::Display for Color {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let [red, green, blue] = self.0;
        write!(f, "#{red:02x}{green:02x}{blue:02x}")
    }
}

/// A theme's colors, as the UI names its own (`src/styles.css`).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub(super) struct Palette {
    /// `--bg`, at the top of a card if it has `bg_end`.
    pub(super) bg: Color,
    /// The background at the bottom of a card, if it shades from `bg`.
    pub(super) bg_end: Option<Color>,
    /// `--fg`.
    pub(super) fg: Color,
    /// `--fg-muted`.
    pub(super) muted: Color,
    /// `--border`.
    pub(super) border: Color,
    /// `--fg-accent`, which BuhTig's mark is on, as in the favicon.
    pub(super) accent: Color,
    /// `--s1`, the first of the charts' series.
    pub(super) series: Color,
}

impl Palette {
    /// Whether each color drawn on its background has a contrast of [`CONTRAST`] with it at
    /// least, wherever the background shades to, or else which does not.
    pub(super) fn check(&self) -> Result<(), String> {
        let backgrounds: Vec<Color> = match self.bg_end {
            // SVG blends a shade channel by channel, so it is checked along the way too.
            Some(end) => (0..=10)
                .map(|step| self.bg.towards(end, f64::from(step) / 10.0))
                .collect(),
            None => vec![self.bg],
        };
        for (name, color) in [
            ("text", self.fg),
            ("muted text", self.muted),
            ("accent", self.accent),
        ] {
            for background in &backgrounds {
                let contrast = color.contrast(*background);
                if contrast < CONTRAST {
                    return Err(format!(
                        "the {name}, {color}, has a contrast of {contrast:.2}:1 with the \
                         background, {background}"
                    ));
                }
            }
        }
        Ok(())
    }

    /// It with a reader's own colors in place of its `bg`, `fg` and `accent`, of those given,
    /// if they are legible together. Its muted text and its borders are mixed again from its
    /// background and its text if either changes, and it is then flat; its charts take the
    /// accent if it changes.
    pub(super) fn with(
        self,
        bg: Option<Color>,
        fg: Option<Color>,
        accent: Option<Color>,
    ) -> Option<Palette> {
        let mut palette = self;
        if bg.is_some() || fg.is_some() {
            palette.bg = bg.unwrap_or(self.bg);
            palette.fg = fg.unwrap_or(self.fg);
            palette.bg_end = None;
            palette.muted = muted(palette.fg, palette.bg);
            palette.border = palette.fg.towards(palette.bg, BORDER);
        }
        if let Some(accent) = accent {
            palette.accent = accent;
            palette.series = accent;
        }
        palette.check().ok().map(|()| palette)
    }
}

/// The muted text of `fg` on `bg`: as far towards `bg` as [`MUTED`], and as it may be while
/// it keeps its contrast with it. `fg` itself does if anything does.
fn muted(fg: Color, bg: Color) -> Color {
    (0..=9)
        .rev()
        .map(|step| fg.towards(bg, MUTED * f64::from(step) / 9.0))
        .find(|muted| muted.contrast(bg) >= CONTRAST)
        .unwrap_or(fg)
}

/// BuhTig's themes, by name.
static NAMED: LazyLock<Vec<(&'static str, Palette)>> = LazyLock::new(|| {
    FILES
        .iter()
        .map(|(name, file)| {
            let palette = parse(file).unwrap_or_else(|error| panic!("themes/{name}.toml: {error}"));
            (*name, palette)
        })
        .collect()
});

/// BuhTig's theme `name`, if it has one of that name.
pub(super) fn named(name: &str) -> Option<Palette> {
    NAMED
        .iter()
        .find(|(named, _)| *named == name)
        .map(|(_, palette)| *palette)
}

/// BuhTig's themes, by name.
#[cfg(test)]
pub(super) fn all() -> &'static [(&'static str, Palette)] {
    &NAMED
}

/// The light theme, which cards are drawn in unless they ask for another.
pub(super) fn light() -> Palette {
    named("light").expect("BuhTig has a light theme")
}

/// The theme of a theme's `file`: its `bg`, `fg` and `accent`, and its `muted`, `border`,
/// `series` and `bg_end` if it gives them, as `"#rrggbb"`, of which the first three are mixed
/// as for a reader's own colors if not, and the series is the accent. It must be legible.
fn parse(file: &str) -> Result<Palette, String> {
    let mut table: Table = file.parse().map_err(|error| format!("{error}"))?;
    let mut take = |key: &str| -> Result<Option<Color>, String> {
        match table.remove(key) {
            None => Ok(None),
            Some(Value::String(color)) => color
                .strip_prefix('#')
                .and_then(Color::parse)
                .map(Some)
                .ok_or_else(|| format!("{key} is not a color as \"#rrggbb\": {color}")),
            Some(other) => Err(format!("{key} is not a color as \"#rrggbb\": {other}")),
        }
    };
    let required =
        |color: Option<Color>, key: &str| color.ok_or_else(|| format!("{key} is missing"));
    let bg = required(take("bg")?, "bg")?;
    let fg = required(take("fg")?, "fg")?;
    let accent = required(take("accent")?, "accent")?;
    let palette = Palette {
        bg,
        bg_end: take("bg_end")?,
        fg,
        muted: take("muted")?.unwrap_or_else(|| muted(fg, bg)),
        border: take("border")?.unwrap_or_else(|| fg.towards(bg, BORDER)),
        accent,
        series: take("series")?.unwrap_or(accent),
    };
    if let Some(key) = table.keys().next() {
        return Err(format!("{key} is not a key of a theme"));
    }
    palette.check()?;
    Ok(palette)
}

/// What a card's or a badge's query asks of its colors: a theme of BuhTig's, and colors of
/// the reader's own in place of some of its own (FR-SHARE-12, FR-SHARE-13).
#[derive(Clone, Copy, Debug, Default)]
pub(super) struct Asked {
    theme: Option<Palette>,
    bg: Option<Color>,
    fg: Option<Color>,
    accent: Option<Color>,
}

impl Asked {
    /// Reads the parameter `key`, of `value`, if it is one of colors: whether it is, or
    /// `None` if it asks for what there is not, such as a theme that BuhTig has not, or a
    /// color not written as six lowercase hexadecimal digits. The last of each counts.
    pub(super) fn read(&mut self, key: &str, value: &str) -> Option<bool> {
        match key {
            "theme" => self.theme = Some(named(value)?),
            "bg" => self.bg = Some(Color::parse(value)?),
            "fg" => self.fg = Some(Color::parse(value)?),
            "accent" => self.accent = Some(Color::parse(value)?),
            _ => return Some(false),
        }
        Some(true)
    }

    /// Whether it asks for any colors.
    pub(super) fn any(&self) -> bool {
        self.theme.is_some() || self.custom()
    }

    /// Whether it asks for colors of the reader's own.
    pub(super) fn custom(&self) -> bool {
        self.bg.is_some() || self.fg.is_some() || self.accent.is_some()
    }

    /// The colors asked for, in the light theme unless another is asked for, or `None` if
    /// they are not legible together.
    pub(super) fn palette(&self) -> Option<Palette> {
        let theme = self.theme.unwrap_or_else(light);
        match self.custom() {
            true => theme.with(self.bg, self.fg, self.accent),
            false => Some(theme),
        }
    }
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeSet;
    use std::fs;

    use super::*;

    fn color(hex: &str) -> Color {
        Color::parse(hex).unwrap()
    }

    /// FR-SHARE-12: each file in `themes/` is a theme of BuhTig's, which comes in a light and
    /// a dark version, and is legible.
    #[test]
    fn every_theme_file_is_a_legible_theme() {
        let folder = concat!(env!("CARGO_MANIFEST_DIR"), "/themes");
        let files: BTreeSet<String> = fs::read_dir(folder)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().into_string().unwrap())
            .filter_map(|file| file.strip_suffix(".toml").map(str::to_owned))
            .collect();
        let listed: BTreeSet<String> = FILES.iter().map(|(name, _)| (*name).to_owned()).collect();
        assert_eq!(files, listed, "each file in themes/ is listed in FILES");
        for (name, file) in FILES {
            assert_eq!(
                fs::read_to_string(format!("{folder}/{name}.toml")).unwrap(),
                file
            );
            let palette = parse(file).unwrap_or_else(|error| panic!("{name}: {error}"));
            assert_eq!(named(name), Some(palette));
            assert!(
                name.split('-').all(|part| {
                    !part.is_empty() && part.bytes().all(|b| b.is_ascii_lowercase())
                }),
                "{name}"
            );
            let twin = match name {
                "light" => "dark".to_owned(),
                "dark" => "light".to_owned(),
                name => match name.strip_suffix("-dark") {
                    Some(light) => light.to_owned(),
                    None => format!("{name}-dark"),
                },
            };
            assert!(named(&twin).is_some(), "{name} has no twin, {twin}");
        }
        assert_eq!(named("sepia"), None);
        assert_eq!(named("Dark"), None);
    }

    /// The light and dark themes are the UI's, as cards had them before there were others.
    #[test]
    fn light_and_dark_are_the_ui_s() {
        let light = light();
        assert_eq!(
            [
                light.bg,
                light.fg,
                light.muted,
                light.border,
                light.accent,
                light.series
            ]
            .map(|color| color.to_string()),
            [
                "#ffffff", "#1f2328", "#59636e", "#d1d9e0", "#0969da", "#2a78d6"
            ]
        );
        let dark = named("dark").unwrap();
        assert_eq!(dark.bg.to_string(), "#0d1117");
        assert_eq!(light.bg_end, None);
        assert!(named("glass").unwrap().bg_end.is_some());
    }

    #[test]
    fn theme_files_say_what_is_wrong_with_them() {
        let wrong = |file: &str| parse(file).unwrap_err();
        let colors = "bg = \"#ffffff\"\nfg = \"#000000\"\naccent = \"#0b3fbf\"\n";
        assert!(parse(colors).is_ok());
        assert!(wrong("fg = \"#000000\"\naccent = \"#0b3fbf\"").contains("bg is missing"));
        assert!(wrong(&format!("{colors}glow = \"#ffffff\"")).contains("glow is not a key"));
        assert!(wrong(&format!("{colors}muted = \"#FFFFFF\"")).contains("muted is not a color"));
        assert!(wrong(&format!("{colors}border = \"ffffff\"")).contains("border is not a color"));
        assert!(wrong(&format!("{colors}series = 1")).contains("series is not a color"));
        assert!(wrong("bg = \"#ffffff\"\nfg = \"#777777\"\naccent = \"#0b3fbf\"").contains("text"));
        assert!(parse("bg = [").is_err());
        // What a file does not give is mixed.
        let palette = parse(colors).unwrap();
        assert_eq!(palette.series, palette.accent);
        assert!(palette.muted.contrast(palette.bg) >= CONTRAST);
        assert_ne!(palette.muted, palette.fg);
    }

    /// FR-SHARE-13: a color is six lowercase hexadecimal digits, and nothing else.
    #[test]
    fn colors_are_six_lowercase_hexadecimal_digits() {
        assert_eq!(color("0d1117").to_string(), "#0d1117");
        assert_eq!(color("ffffff").0, [255, 255, 255]);
        for hex in [
            "0D1117", "#0d1117", "fff", "0d11170", "0d111", "zzzzzz", "", "0d 117",
        ] {
            assert_eq!(Color::parse(hex), None, "{hex}");
        }
    }

    /// NFR-UX-02: contrasts are as WCAG reckons them.
    #[test]
    fn contrasts_are_as_wcag_reckons_them() {
        let (black, white) = (color("000000"), color("ffffff"));
        assert!((black.contrast(white) - 21.0).abs() < 1e-9);
        assert_eq!(white.contrast(white), 1.0);
        assert_eq!(black.contrast(white), white.contrast(black));
        // The grays either side of 4.5:1 on white.
        assert!(color("767676").contrast(white) >= CONTRAST);
        assert!(color("777777").contrast(white) < CONTRAST);
    }

    /// FR-SHARE-13: colors of a reader's own replace a theme's, and are refused unless each
    /// color drawn on the background keeps its contrast with it.
    #[test]
    fn readers_colors_replace_a_theme_s_if_they_are_legible() {
        let (light, dark) = (light(), named("dark").unwrap());
        let own = light
            .with(
                Some(color("0d1117")),
                Some(color("e6edf3")),
                Some(color("2f81f7")),
            )
            .unwrap();
        assert_eq!(
            (own.bg, own.fg, own.accent),
            (color("0d1117"), color("e6edf3"), color("2f81f7"))
        );
        assert_eq!(own.series, own.accent);
        assert!(own.muted.contrast(own.bg) >= CONTRAST);
        assert_ne!(own.muted, own.fg, "muted text is muted when it can be");
        assert_ne!(own.border, light.border);
        // Some of them, on a theme: the rest are the theme's.
        let accent = dark.with(None, None, Some(color("ff9e64"))).unwrap();
        assert_eq!(
            (accent.bg, accent.fg, accent.muted),
            (dark.bg, dark.fg, dark.muted)
        );
        assert_eq!(accent.series, color("ff9e64"));
        // Shading is the theme's own, and a background of the reader's own is flat.
        let glass = named("glass").unwrap();
        assert_eq!(
            glass
                .with(None, None, Some(color("1d4ed8")))
                .unwrap()
                .bg_end,
            glass.bg_end
        );
        assert_eq!(
            glass
                .with(Some(color("ffffff")), None, None)
                .unwrap()
                .bg_end,
            None
        );
        // Text, or an accent, that would not read on the background.
        assert_eq!(light.with(None, Some(color("777777")), None), None);
        assert_eq!(light.with(None, None, Some(color("ffd60a"))), None);
        assert_eq!(dark.with(Some(color("ffffff")), None, None), None);
        assert_eq!(
            light.with(Some(color("000000")), Some(color("000000")), None),
            None
        );
    }

    /// Muted text that is mixed keeps its contrast, whatever the colors it is mixed from.
    #[test]
    fn muted_text_keeps_its_contrast() {
        let levels = [0x00, 0x22, 0x55, 0x77, 0x99, 0xbb, 0xdd, 0xff];
        for bg in levels {
            for fg in levels {
                for tint in [[1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 1, 1]] {
                    let (bg, fg) = (
                        Color([bg; 3]),
                        Color(tint.map(|t| if t == 1 { fg } else { 0x80 })),
                    );
                    if fg.contrast(bg) < CONTRAST {
                        continue;
                    }
                    let muted = muted(fg, bg);
                    assert!(muted.contrast(bg) >= CONTRAST, "{fg} on {bg}: {muted}");
                }
            }
        }
    }

    #[test]
    fn queries_ask_for_a_theme_and_colors() {
        let asked = |query: &[(&str, &str)]| {
            let mut asked = Asked::default();
            for (key, value) in query {
                asked.read(key, value)?;
            }
            Some(asked)
        };
        let none = asked(&[("format", "png")]).unwrap();
        assert!(!none.any());
        assert_eq!(none.palette(), Some(light()));
        let dark = asked(&[("theme", "dark")]).unwrap();
        assert!(dark.any() && !dark.custom());
        assert_eq!(dark.palette(), named("dark"));
        let own = asked(&[("theme", "dark"), ("accent", "ff9e64")]).unwrap();
        assert!(own.custom());
        assert_eq!(own.palette().unwrap().accent, color("ff9e64"));
        assert_eq!(asked(&[("theme", "sepia")]).map(|_| ()), None);
        assert_eq!(asked(&[("bg", "0D1117")]).map(|_| ()), None);
        assert_eq!(asked(&[("fg", "777777")]).unwrap().palette(), None);
    }
}
