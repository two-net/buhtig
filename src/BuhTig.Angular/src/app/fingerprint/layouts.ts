import { Faces, Measure, fit, wrap } from '../picture/canvas';
import { Palette, art } from './art';
import { FingerprintFigures } from './figures';
import { Box, fontString, genome } from './genome';
import { figuresLine } from './messages';
import { Font, Scene, Shape } from './scene';

/** The sizes a fingerprint downloads in (FR-FING-06, Table 4-9). */
export type SizeId = 'readme' | 'social' | 'phone' | 'desktop' | 'poster';

export interface Size {
  id: SizeId;
  width: number;
  height: number;
}

/** Table 4-9: each size, in pixels, the poster's 16 × 24 inches at 300 dpi. */
export const SIZES: readonly Size[] = [
  { id: 'readme', width: 1280, height: 320 },
  { id: 'social', width: 1500, height: 500 },
  { id: 'phone', width: 1179, height: 2556 },
  { id: 'desktop', width: 3840, height: 2160 },
  { id: 'poster', width: 4800, height: 7200 },
];

/** What a picture shows besides the fingerprint, and how it measures its words. */
export interface Composition {
  figures: FingerprintFigures;
  /** `owner/repo`. */
  name: string;
  /** Where the page is, without its scheme, such as `buhtig.example/owner/repo/fingerprint`. */
  address: string;
  palette: Palette;
  faces: Faces;
  measure: Measure;
  /** The key in words, a row for each part (Table 4-8), for the poster. */
  key: readonly { label: string; value: string }[];
}

/** The genome alone, on `width` × `height` pixels, as the page shows it (FR-FING-04). */
export function genomeScene(composition: Composition, width: number, height: number): Scene {
  const { figures, palette, faces, measure } = composition;
  return {
    width,
    height,
    background: palette.colors.bg,
    shapes: genome(figures, palette, faces, measure, { x: 0, y: 0, width, height }),
  };
}

/** Text from its baseline, fitted to `width` with an ellipsis if need be. */
function line(
  composition: Composition,
  text: string,
  font: Font,
  fill: string,
  x: number,
  y: number,
  width: number,
  align: 'start' | 'middle' | 'end',
): Shape {
  const fitted = fit(text, width, (part) => composition.measure(part, fontString(font)));
  return { kind: 'text', x, y, text: fitted, font, fill, align };
}

/**
 * A banner, for a README or a social profile: the fingerprint on the left; the name, its figures
 * and the genome on the right; and where it is from, at the foot.
 */
function banner(composition: Composition, size: Size): Shape[] {
  const { width, height } = size;
  const { palette, faces } = composition;
  const { colors } = palette;
  const margin = height * 0.1;
  const radius = height / 2 - margin;
  const left = height;
  const room = width - left - margin;
  const name: Font = { family: faces.display, size: height * 0.11, weight: 800 };
  const small: Font = { family: faces.ui, size: height * 0.055, weight: 400 };
  const foot: Font = { family: faces.ui, size: height * 0.045, weight: 400 };
  const nameY = margin + name.size * 0.8;
  const lineY = nameY + small.size * 1.6;
  const footY = height - margin * 0.6;
  const shapes: Shape[] = [
    ...art(composition.figures, palette, { cx: margin + radius, cy: height / 2, radius }),
    line(composition, composition.name, name, colors.fg, left, nameY, room, 'start'),
    line(
      composition,
      figuresLine(composition.figures),
      small,
      colors.muted,
      left,
      lineY,
      room,
      'start',
    ),
  ];
  const box: Box = { x: left, y: lineY + small.size, width: room, height: 0 };
  box.height = footY - foot.size * 1.4 - box.y;
  shapes.push(...genome(composition.figures, palette, faces, composition.measure, box));
  shapes.push(
    line(composition, composition.address, foot, colors.muted, width - margin, footY, room, 'end'),
  );
  return shapes;
}

/** A wallpaper, for a phone or a desktop: the fingerprint in the middle, the name small below. */
function wallpaper(composition: Composition, size: Size): Shape[] {
  const { width, height } = size;
  const { palette, faces } = composition;
  const { colors } = palette;
  const short = Math.min(width, height);
  const name: Font = { family: faces.ui, size: short * 0.026, weight: 600 };
  const foot: Font = { family: faces.ui, size: short * 0.02, weight: 400 };
  const room = width - short * 0.2;
  return [
    ...art(composition.figures, palette, { cx: width / 2, cy: height / 2, radius: short * 0.36 }),
    line(
      composition,
      composition.name,
      name,
      colors.fg,
      width / 2,
      height - short * 0.12,
      room,
      'middle',
    ),
    line(
      composition,
      composition.address,
      foot,
      colors.muted,
      width / 2,
      height - short * 0.08,
      room,
      'middle',
    ),
  ];
}

/**
 * A poster: the fingerprint large; the name and its figures; the genome; the key, which figure
 * shaped which part, in words (Table 4-8); and where it is from, at the foot.
 */
function poster(composition: Composition, size: Size): Shape[] {
  const { width, height } = size;
  const { palette, faces, measure } = composition;
  const { colors } = palette;
  const margin = width * 0.08;
  const room = width - 2 * margin;
  const radius = room / 2;
  const name: Font = { family: faces.display, size: width * 0.045, weight: 800 };
  const small: Font = { family: faces.ui, size: width * 0.02, weight: 400 };
  const part: Font = { family: faces.ui, size: width * 0.011, weight: 600 };
  const said: Font = { family: faces.ui, size: width * 0.011, weight: 400 };
  const foot: Font = { family: faces.ui, size: width * 0.01, weight: 400 };
  const shapes: Shape[] = [
    ...art(composition.figures, palette, { cx: width / 2, cy: margin + radius, radius }),
  ];
  let y = margin + 2 * radius + margin * 0.5 + name.size * 0.8;
  shapes.push(line(composition, composition.name, name, colors.fg, width / 2, y, room, 'middle'));
  y += small.size * 1.8;
  shapes.push(
    line(
      composition,
      figuresLine(composition.figures),
      small,
      colors.muted,
      width / 2,
      y,
      room,
      'middle',
    ),
  );
  y += small.size;
  const genomeBox: Box = { x: margin, y, width: room, height: width * 0.14 };
  shapes.push(...genome(composition.figures, palette, faces, measure, genomeBox));
  y = genomeBox.y + genomeBox.height + said.size;
  const column = width * 0.12;
  for (const row of composition.key) {
    y += said.size * 1.5;
    shapes.push(
      line(composition, row.label, part, colors.fg, margin, y, column - said.size, 'start'),
    );
    const rows = wrap(row.value, room - column, (text) => measure(text, fontString(said)));
    rows.forEach((text, index) => {
      shapes.push({
        kind: 'text',
        x: margin + column,
        y: y + index * said.size * 1.35,
        text,
        font: said,
        fill: colors.muted,
        align: 'start',
      });
    });
    y += (rows.length - 1) * said.size * 1.35;
  }
  shapes.push(
    line(
      composition,
      composition.address,
      foot,
      colors.muted,
      width / 2,
      height - margin * 0.4,
      room,
      'middle',
    ),
  );
  return shapes;
}

/** The picture of `composition` at `size` (FR-FING-06, Table 4-9). */
export function compose(composition: Composition, size: Size): Scene {
  const shapes =
    size.id === 'readme' || size.id === 'social'
      ? banner(composition, size)
      : size.id === 'poster'
        ? poster(composition, size)
        : wallpaper(composition, size);
  return {
    width: size.width,
    height: size.height,
    background: composition.palette.colors.bg,
    shapes,
  };
}
