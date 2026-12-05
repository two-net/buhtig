/**
 * The themes that summary cards and badges come in (FR-SHARE-12): BuhTig's own, in styles that
 * each have a light and a dark version, as the server's files in `src/BuhTig/themes/` name them,
 * which `scripts/themes.test.mjs` keeps these in step with; and colors of a user's own
 * (FR-SHARE-13), which the server draws only if they are legible together, as this tells before
 * it is asked.
 */

/** A style of BuhTig's themes, each in a light and a dark version. */
export type Style = 'default' | 'contrast' | 'muted' | 'glass';

/** BuhTig's styles, as the Share dialog offers them. */
export const STYLES: readonly Style[] = ['default', 'contrast', 'muted', 'glass'];

/** Whether a theme is for light pages or dark ones. */
export type Mode = 'light' | 'dark';

/** The name of the theme of `style` in `mode`, as `?theme=` takes it, such as `contrast-dark`. */
export function themeName(style: Style, mode: Mode): string {
  if (style === 'default') {
    return mode;
  }
  return mode === 'dark' ? `${style}-dark` : style;
}

/** Colors of a user's own, each as six lowercase hexadecimal digits, such as `0d1117`. */
export interface Colors {
  /** The background. */
  bg: string;
  /** The text. */
  fg: string;
  /** The accent, which BuhTig's mark is drawn in, and a badge's figure is written on. */
  accent: string;
}

/** The colors that the user may choose of their own, in the order the editor offers them. */
export const PARTS: readonly (keyof Colors)[] = ['bg', 'fg', 'accent'];

/** The light and the dark themes' colors, as the server's files have them, to start from. */
export const SEEDS: Readonly<Record<Mode, Colors>> = {
  light: { bg: 'ffffff', fg: '1f2328', accent: '0969da' },
  dark: { bg: '0d1117', fg: 'f0f6fc', accent: '4493f8' },
};

/** The least contrast between the background and what is drawn on it (WCAG 2.2, 1.4.3). */
export const LEAST_CONTRAST = 4.5;

/** A color as the server takes it: six lowercase hexadecimal digits. */
const HEX = /^[0-9a-f]{6}$/;

/**
 * `text` as a color, as the server takes it, if it is six hexadecimal digits, in either case and
 * with a `#` or not, such as `#0D1117`.
 */
export function color(text: string): string | undefined {
  const hex = text.trim().replace(/^#/, '').toLowerCase();
  return HEX.test(hex) ? hex : undefined;
}

/** Whether `value` is a color as the server takes it, and as `Colors` holds one. */
export function isColor(value: unknown): value is string {
  return typeof value === 'string' && HEX.test(value);
}

/** The relative luminance of `hex`, from 0 for black to 1 for white (WCAG 2.2). */
function luminance(hex: string): number {
  const [red, green, blue] = [0, 2, 4].map((at) => {
    const channel = parseInt(hex.slice(at, at + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** The contrast between the colors `a` and `b`, from 1 to 21 (WCAG 2.2). */
export function contrast(a: string, b: string): number {
  const [lighter, darker] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (lighter + 0.05) / (darker + 0.05);
}

/** That a color of `colors` reads too little on their background, at `contrast`. */
export interface Illegible {
  part: 'fg' | 'accent';
  contrast: number;
}

/**
 * Which of `colors`, if any, has too little contrast with their background for the server to draw
 * them: the text, or else the accent. The server mixes muted text that keeps its contrast from the
 * text and the background, so it is never what is wrong.
 */
export function illegible(colors: Colors): Illegible | undefined {
  for (const part of ['fg', 'accent'] as const) {
    const ratio = contrast(colors[part], colors.bg);
    if (ratio < LEAST_CONTRAST) {
      return { part, contrast: ratio };
    }
  }
  return undefined;
}

/** What asks for `colors` in an image's URL, such as `bg=0d1117&fg=e6edf3&accent=2f81f7`. */
export function colorQuery(colors: Colors): string {
  return PARTS.map((part) => `${part}=${colors[part]}`).join('&');
}
