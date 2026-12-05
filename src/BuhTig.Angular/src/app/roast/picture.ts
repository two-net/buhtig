import { TONES, pictureFooter } from './messages';
import type { Tone } from './tone';

/**
 * What an image of Roast or toast shows (FR-ROAST-09): the lines shown, of a resource, in a tone,
 * as told on a day, and where they are from.
 */
export interface Picture {
  /** The resource's name, as GitHub spells it, such as `owner/repo`. */
  name: string;
  tone: Tone;
  lines: string[];
  /** The day the lines were told, such as "Dec 5, 2026". */
  day: string;
  /** Where the dashboard is, without its scheme, such as `buhtig.example/owner/repo`. */
  address: string;
}

/** The size of the image, a link preview's, as a summary card is (FR-SHARE-01). */
export const WIDTH = 1200;
export const HEIGHT = 630;

/** The image's margins. */
const PAD_X = 64;
const PAD_Y = 56;
/** The room that a line's bullet takes before its text. */
const BULLET = 36;
/** Where the lines go: below the name's rule, above the footer's. */
const LINES_TOP = 214;
const LINES_BOTTOM = 524;
/** The sizes the lines may take, the largest first, until they fit. */
const LINE_SIZES = [40, 38, 36, 34, 32, 30, 28, 26, 24, 22];
/** The sizes the name may take, the largest first, until it fits. */
const NAME_SIZES = [48, 44, 40, 36, 32, 28];

/** The colors of the image: the page's, in its light or dark theme (UI-07). */
export interface Colors {
  bg: string;
  fg: string;
  muted: string;
  accent: string;
  border: string;
}

/** The faces of the image: BuhTig's display face for the wordmark, the page's for text. */
export interface Faces {
  display: string;
  ui: string;
}

/** The page's light theme, where the page says no other. */
const LIGHT: Colors = {
  bg: '#ffffff',
  fg: '#1f2328',
  muted: '#59636e',
  accent: '#0969da',
  border: '#d1d9e0',
};

const FACES: Faces = {
  display: "'BuhTig Display', ui-rounded, system-ui, sans-serif",
  ui: "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'Noto Sans', Helvetica, Arial, sans-serif",
};

/** How wide `text` is, set in `font`, as a canvas would set it. */
export type Measure = (text: string, font: string) => number;

/** Where the lines go, and at what size (FR-ROAST-09). */
export interface Layout {
  /** The size of the lines' text, in pixels. */
  size: number;
  /** The height of each row of text. */
  leading: number;
  /** Each line's rows, as wrapped, and where its first row's middle is. */
  lines: { rows: string[]; y: number }[];
}

/** The font of the lines at `size`. */
function lineFont(size: number, faces: Faces): string {
  return `400 ${size}px ${faces.ui}`;
}

/** The height of a row of the lines at `size`, and the room between two lines. */
function spacing(size: number): { leading: number; gap: number } {
  return { leading: Math.round(size * 1.35), gap: Math.round(size * 0.6) };
}

/**
 * Where `lines` go: at the largest size at which, wrapped at word breaks, they fit between the
 * rules, or else at the smallest, each in as many rows as it takes, and together in the middle of
 * the room.
 */
export function layout(lines: string[], measure: Measure, faces: Faces = FACES): Layout {
  const room = LINES_BOTTOM - LINES_TOP;
  const sizes = LINE_SIZES.map((size) => ({ size, ...wrapAt(lines, size, measure, faces) }));
  const { size, wrapped, height } =
    sizes.find((option) => option.height <= room) ?? sizes[sizes.length - 1];
  const { leading, gap } = spacing(size);
  let y = LINES_TOP + Math.max(0, (room - height) / 2) + leading / 2;
  return {
    size,
    leading,
    lines: wrapped.map((rows) => {
      const placed = { rows, y };
      y += rows.length * leading + gap;
      return placed;
    }),
  };
}

/** `lines` wrapped at `size`, and how tall they are together. */
function wrapAt(
  lines: string[],
  size: number,
  measure: Measure,
  faces: Faces,
): { wrapped: string[][]; height: number } {
  const font = lineFont(size, faces);
  const width = WIDTH - 2 * PAD_X - BULLET;
  const wrapped = lines.map((line) => wrap(line, width, (text) => measure(text, font)));
  const rows = wrapped.reduce((sum, line) => sum + line.length, 0);
  const { leading, gap } = spacing(size);
  return { wrapped, height: rows * leading + Math.max(0, lines.length - 1) * gap };
}

/**
 * `text` in rows no wider than `width`, broken between words, or within a word too long for a row
 * of its own.
 */
export function wrap(text: string, width: number, measure: (text: string) => number): string[] {
  const rows: string[] = [];
  let row = '';
  for (const word of text.split(/\s+/).filter((part) => part !== '')) {
    const longer = row === '' ? word : `${row} ${word}`;
    if (measure(longer) <= width) {
      row = longer;
      continue;
    }
    if (row !== '') {
      rows.push(row);
    }
    row = '';
    // A word too long for a row, broken where it must be.
    let rest = word;
    while (measure(rest) > width) {
      let end = rest.length - 1;
      while (end > 1 && measure(rest.slice(0, end)) > width) {
        end--;
      }
      rows.push(rest.slice(0, end));
      rest = rest.slice(end);
    }
    row = rest;
  }
  if (row !== '') {
    rows.push(row);
  }
  return rows;
}

/** `text`, cut short with an ellipsis if need be, so as to be no wider than `width`. */
export function fit(text: string, width: number, measure: (text: string) => number): string {
  if (measure(text) <= width) {
    return text;
  }
  let end = text.length;
  while (end > 0 && measure(`${text.slice(0, end)}…`) > width) {
    end--;
  }
  return `${text.slice(0, end)}…`;
}

/** What of a canvas's 2D context drawing the image needs, so that tests can stand in for it. */
export type Context = Pick<
  CanvasRenderingContext2D,
  | 'fillStyle'
  | 'strokeStyle'
  | 'lineWidth'
  | 'font'
  | 'textAlign'
  | 'textBaseline'
  | 'fillRect'
  | 'fillText'
  | 'measureText'
  | 'beginPath'
  | 'moveTo'
  | 'lineTo'
  | 'arcTo'
  | 'closePath'
  | 'stroke'
>;

/**
 * Draws `picture` on `context`, of `WIDTH` × `HEIGHT`: BuhTig's wordmark and the tone, in words
 * (NFR-UX-05), atop the resource's name; the lines, each after a bullet; and a footer with the
 * day they were told and where they are from. Text is drawn as text, never read as markup
 * (NFR-SEC-03).
 */
export function paint(
  context: Context,
  picture: Picture,
  colors: Colors = LIGHT,
  faces: Faces = FACES,
): void {
  const measure: Measure = (text, font) => {
    context.font = font;
    return context.measureText(text).width;
  };
  const right = WIDTH - PAD_X;

  context.fillStyle = colors.bg;
  context.fillRect(0, 0, WIDTH, HEIGHT);
  context.textBaseline = 'middle';

  // The wordmark, and the tone in a pill at the right.
  context.textAlign = 'left';
  context.fillStyle = colors.fg;
  context.font = `800 40px ${faces.display}`;
  context.fillText('BuhTig', PAD_X, PAD_Y + 22);
  const tone = TONES.find((option) => option.tone === picture.tone)?.label ?? picture.tone;
  const toneFont = `600 24px ${faces.ui}`;
  const toneWidth = measure(tone, toneFont) + 36;
  context.strokeStyle = colors.accent;
  context.lineWidth = 2;
  pill(context, right - toneWidth, PAD_Y + 2, toneWidth, 40, 20);
  context.stroke();
  context.fillStyle = colors.accent;
  context.textAlign = 'center';
  context.fillText(tone, right - toneWidth / 2, PAD_Y + 22);

  // The resource's name, as large as fits.
  context.textAlign = 'left';
  context.fillStyle = colors.fg;
  const nameSize =
    NAME_SIZES.find((size) => measure(picture.name, nameFont(size, faces)) <= right - PAD_X) ??
    NAME_SIZES[NAME_SIZES.length - 1];
  const name = fit(picture.name, right - PAD_X, (text) => measure(text, nameFont(nameSize, faces)));
  context.font = nameFont(nameSize, faces);
  context.fillText(name, PAD_X, 142);
  rule(context, colors.border, 190);

  // The lines.
  const placed = layout(picture.lines, measure, faces);
  context.font = lineFont(placed.size, faces);
  for (const { rows, y } of placed.lines) {
    context.fillStyle = colors.accent;
    context.fillText('•', PAD_X + 4, y);
    context.fillStyle = colors.fg;
    rows.forEach((row, index) => context.fillText(row, PAD_X + BULLET, y + index * placed.leading));
  }

  // The footer: the day, and where the lines are from.
  rule(context, colors.border, 548);
  const footerFont = `400 22px ${faces.ui}`;
  context.font = footerFont;
  context.fillStyle = colors.muted;
  const day = pictureFooter(picture.day);
  context.fillText(day, PAD_X, 588);
  context.textAlign = 'right';
  const room = right - PAD_X - measure(day, footerFont) - 32;
  context.fillText(
    fit(picture.address, room, (text) => measure(text, footerFont)),
    right,
    588,
  );
}

function nameFont(size: number, faces: Faces): string {
  return `600 ${size}px ${faces.ui}`;
}

/** A rule across the image at `y`. */
function rule(context: Context, color: string, y: number): void {
  context.strokeStyle = color;
  context.lineWidth = 2;
  context.beginPath();
  context.moveTo(PAD_X, y);
  context.lineTo(WIDTH - PAD_X, y);
  context.stroke();
}

/** The outline of a pill at `x`, `y`, `width` × `height`, with corners of `radius`. */
function pill(
  context: Context,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  context.beginPath();
  context.moveTo(x + radius, y);
  context.arcTo(x + width, y, x + width, y + height, radius);
  context.arcTo(x + width, y + height, x, y + height, radius);
  context.arcTo(x, y + height, x, y, radius);
  context.arcTo(x, y, x + width, y, radius);
  context.closePath();
}

/** The page's colors, from its custom properties, in its light or dark theme (UI-07). */
export function pageColors(style: CSSStyleDeclaration): Colors {
  const read = (property: string, fallback: string) =>
    style.getPropertyValue(property).trim() || fallback;
  return {
    bg: read('--bg', LIGHT.bg),
    fg: read('--fg', LIGHT.fg),
    muted: read('--fg-muted', LIGHT.muted),
    accent: read('--fg-accent', LIGHT.accent),
    border: read('--border', LIGHT.border),
  };
}

/** The page's faces, from its custom properties. */
export function pageFaces(style: CSSStyleDeclaration): Faces {
  return {
    display: style.getPropertyValue('--display').trim() || FACES.display,
    ui: style.getPropertyValue('--ui').trim() || FACES.ui,
  };
}

/**
 * Draws `picture` on `canvas`, in the page's colors and faces, once BuhTig's display face has
 * loaded, and gives it as PNG (FR-ROAST-09). It is drawn in the browser, and sent to no one.
 */
export async function draw(canvas: HTMLCanvasElement, picture: Picture): Promise<Blob> {
  const context = canvas.getContext('2d');
  if (context === null) {
    throw new Error('This browser cannot draw on a canvas.');
  }
  const document = canvas.ownerDocument;
  const style = getComputedStyle(document.documentElement);
  const faces = pageFaces(style);
  try {
    await document.fonts?.load(`800 40px ${faces.display}`);
  } catch {
    // The wordmark falls back to the faces after BuhTig's.
  }
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  paint(context, picture, pageColors(style), faces);
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('The image could not be made.'))),
      'image/png',
    ),
  );
}
