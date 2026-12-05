# Themes of cards and badges

Each file here is one of BuhTig's themes for summary cards and badges (FR-SHARE-12), named
after it: `/-/card/{owner}/{repo}?theme=muted` is drawn in `muted.toml`. To propose a theme,
add its files in a pull request.

## A theme's file

```toml
# What the theme is for, in a line or two.
bg = "#f2efe9"      # the background
fg = "#3b3a37"      # the text
accent = "#54627f"  # BuhTig's mark, and the value of a badge, is drawn with it
muted = "#66625a"   # optional: muted text, as an owner's name; else mixed from fg and bg
border = "#d6d0c4"  # optional: the card's edge and its pills' outlines; else mixed too
series = "#54627f"  # optional: the commit chart; else the accent
bg_end = "#e1e9f5"  # optional: the background at the bottom, if it shades from bg
```

Colors are `"#rrggbb"`, in lowercase. Any other key is an error.

## What a theme must be

- **Legible.** The text, the muted text and the accent must each have a contrast of 4.5:1 at
  least with the background, and with every shade of it if it has `bg_end` (NFR-UX-02). The
  tests check this; `cargo test theme` runs them.
- **Light and dark.** Each theme comes in a light and a dark version, `{name}.toml` and
  `{name}-dark.toml`, so that a README can show the one that matches its reader's system.
  `light` and `dark` are the UI's own colors, and `scripts/themes.test.mjs` keeps them in step
  with `src/styles.css`.
- **BuhTig's own.** No theme copies, or is named after, GitHub's or anyone else's look, such as
  an editor's or a brand's palette (CON-10).
- **Opaque.** A card or badge can't know the page behind it, so a see-through background could
  not keep its contrast.

## Where else a theme goes

- `src/card/theme.rs`: add the files to `FILES`.
- `../BuhTig.Angular/src/app/dashboard/card-theme.ts`: add the name to `STYLES`.
- `../BuhTig.Angular/src/app/dashboard/messages.ts`: add its label to `THEMES`.
- `SRS.md`, FR-SHARE-12, and the README's Sharing section: name it.
