// What images drawn in the browser share: Roast or toast's (FR-ROAST-09), the slides of a year
// in review (FR-HIGH-13) and a repository's fingerprint (FR-FING-06). They are drawn on a canvas, in the page's colors and faces, and sent to
// no one; the page offers them to copy or download, but never shows them from an address of the
// browser's own making, which its Content Security Policy forbids (NFR-SEC-06).

/** The colors of an image: the page's, in its light or dark theme (UI-07). */
export interface Colors {
  bg: string;
  fg: string;
  muted: string;
  accent: string;
  border: string;
}

/** The faces of an image: BuhTig's display face for the wordmark, the page's for text. */
export interface Faces {
  display: string;
  ui: string;
}

/** The page's light theme, where the page says no other. */
export const LIGHT: Colors = {
  bg: '#ffffff',
  fg: '#1f2328',
  muted: '#59636e',
  accent: '#0969da',
  border: '#d1d9e0',
};

/** The page's faces, where the page says no other. */
export const FACES: Faces = {
  display: "'BuhTig Display', ui-rounded, system-ui, sans-serif",
  ui: "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'Noto Sans', Helvetica, Arial, sans-serif",
};

/** The series of charts, in order, and the gray of "Other": the page's, in its theme (UI-07). */
export interface Series {
  colors: readonly string[];
  other: string;
}

/** The page's series in its light theme, where the page says no other, as `styles.css` has them. */
export const LIGHT_SERIES: Series = {
  colors: ['#2a78d6', '#eb6834', '#1aa775', '#c68600', '#d97399', '#008300', '#6250d6', '#e34948'],
  other: '#8e949c',
};

/** How wide `text` is, set in `font`, as a canvas would set it. */
export type Measure = (text: string, font: string) => number;

/** What of a canvas's 2D context drawing an image needs, so that tests can stand in for it. */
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

/** What drawing curves and dots needs of a canvas's 2D context besides, as a fingerprint does. */
export type PathContext = Context &
  Pick<CanvasRenderingContext2D, 'arc' | 'fill' | 'lineCap' | 'lineJoin' | 'setLineDash'>;

/** How `context` measures text, in the font given. */
export function measurer(context: Context): Measure {
  return (text, font) => {
    context.font = font;
    return context.measureText(text).width;
  };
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

/** A rule of `color` from `from` to `to` across an image, at `y`. */
export function rule(context: Context, color: string, from: number, to: number, y: number): void {
  context.strokeStyle = color;
  context.lineWidth = 2;
  context.beginPath();
  context.moveTo(from, y);
  context.lineTo(to, y);
  context.stroke();
}

/** The outline of a pill at `x`, `y`, `width` × `height`, with corners of `radius`. */
export function pill(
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

/** The page's series of charts, from its custom properties, in its light or dark theme (UI-07). */
export function pageSeries(style: CSSStyleDeclaration): Series {
  const read = (property: string, fallback: string) =>
    style.getPropertyValue(property).trim() || fallback;
  return {
    colors: LIGHT_SERIES.colors.map((color, index) => read(`--s${index + 1}`, color)),
    other: read('--s-other', LIGHT_SERIES.other),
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
 * Draws an image of `width` × `height` on `canvas` with `paint`, in the page's colors and faces,
 * once BuhTig's display face has loaded, and gives it as PNG. It is drawn in the browser, and
 * sent to no one.
 */
export async function drawPng(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
  paint: (context: CanvasRenderingContext2D, colors: Colors, faces: Faces) => void,
): Promise<Blob> {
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
  canvas.width = width;
  canvas.height = height;
  paint(context, pageColors(style), faces);
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('The image could not be made.'))),
      'image/png',
    ),
  );
}
