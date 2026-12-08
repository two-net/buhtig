// A fingerprint as what is drawn of it (FR-FING-01): shapes in pixels, which the page shows as
// SVG, the SVG download writes out, and a canvas paints for the PNG download (FR-FING-06), so
// that all three are one picture.

/** A point, in pixels from the top left. */
export type Point = readonly [number, number];

/** A face, at a size in pixels and a weight. */
export interface Font {
  family: string;
  size: number;
  weight: number;
}

/** One of the shapes of a scene, in the order they are drawn. */
export type Shape =
  | { kind: 'rect'; x: number; y: number; width: number; height: number; fill: string }
  /** Open lines through points, with round ends and joins, dashed if `dash` says how. */
  | {
      kind: 'lines';
      lines: readonly (readonly Point[])[];
      stroke: string;
      width: number;
      dash?: readonly [number, number];
    }
  /** A dot, outlined if `stroke` is given, as a release's is. */
  | {
      kind: 'circle';
      x: number;
      y: number;
      r: number;
      fill: string;
      stroke?: string;
      strokeWidth?: number;
    }
  /** Text from its baseline: from `x`, around it, or up to it, as `align` says. */
  | {
      kind: 'text';
      x: number;
      y: number;
      text: string;
      font: Font;
      fill: string;
      align: 'start' | 'middle' | 'end';
    };

/** A picture of `width` × `height` pixels on `background`. */
export interface Scene {
  width: number;
  height: number;
  background: string;
  shapes: readonly Shape[];
}

/** `value` to the hundredth of a pixel, as SVG writes it, so that a picture's SVG stays small. */
export function round(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

/** The path that draws `lines`, as an SVG `d` attribute: each line moves to its first point. */
export function pathData(lines: readonly (readonly Point[])[]): string {
  return lines
    .filter((line) => line.length > 0)
    .map((line) =>
      line.map(([x, y], index) => `${index === 0 ? 'M' : 'L'}${round(x)} ${round(y)}`).join(''),
    )
    .join('');
}

/** `text` with what XML gives meaning to escaped, as for a name from GitHub (NFR-SEC-03). */
export function escapeXml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

/** One shape as SVG. */
function shapeSvg(shape: Shape): string {
  switch (shape.kind) {
    case 'rect':
      return `<rect x="${round(shape.x)}" y="${round(shape.y)}" width="${round(shape.width)}" height="${round(shape.height)}" fill="${escapeXml(shape.fill)}"/>`;
    case 'lines': {
      const dash = shape.dash ? ` stroke-dasharray="${shape.dash.map(round).join(' ')}"` : '';
      return `<path d="${pathData(shape.lines)}" fill="none" stroke="${escapeXml(shape.stroke)}" stroke-width="${round(shape.width)}" stroke-linecap="round" stroke-linejoin="round"${dash}/>`;
    }
    case 'circle': {
      const stroke =
        shape.stroke === undefined
          ? ''
          : ` stroke="${escapeXml(shape.stroke)}" stroke-width="${round(shape.strokeWidth ?? 1)}"`;
      return `<circle cx="${round(shape.x)}" cy="${round(shape.y)}" r="${round(shape.r)}" fill="${escapeXml(shape.fill)}"${stroke}/>`;
    }
    case 'text':
      return `<text x="${round(shape.x)}" y="${round(shape.y)}" font-family="${escapeXml(shape.font.family)}" font-size="${round(shape.font.size)}" font-weight="${shape.font.weight}" fill="${escapeXml(shape.fill)}" text-anchor="${shape.align}">${escapeXml(shape.text)}</text>`;
  }
}

/**
 * `scene` as an SVG document, for the SVG download (FR-FING-06): an image whose title is `title`
 * and whose description is `alt`, its text alternative (NFR-UX-04). The same scene always gives
 * the same document, to the character.
 */
export function toSvg(scene: Scene, title: string, alt: string): string {
  const { width, height } = scene;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="title desc">`,
    `<title id="title">${escapeXml(title)}</title>`,
    `<desc id="desc">${escapeXml(alt)}</desc>`,
    `<rect width="${width}" height="${height}" fill="${escapeXml(scene.background)}"/>`,
    ...scene.shapes.map(shapeSvg),
    '</svg>',
    '',
  ].join('\n');
}
