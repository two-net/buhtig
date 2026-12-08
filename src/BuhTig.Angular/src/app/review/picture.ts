import { YEAR_IN_REVIEW } from '../messages';
import {
  Colors,
  Context,
  FACES,
  Faces,
  LIGHT,
  Measure,
  drawPng,
  fit,
  measurer,
  rule,
  wrap,
} from '../picture/canvas';
import { madeWith, position } from './messages';
import { Slide } from './slides';

/**
 * What the image of a slide of a year in review shows (FR-HIGH-13): its figure, or, of the slide
 * that ends the story, all of them, of a resource, over a period, and where they are from. It
 * names no account, as the slides name none.
 */
export interface Picture {
  /** The resource's name, as GitHub spells it, such as `owner/repo`. */
  name: string;
  /** The period's dates, or the year they are, as the story's cover says them. */
  period: string;
  /** Where the slide is among them, from 1, and how many there are. */
  index: number;
  total: number;
  /** Where the year in review is, without its scheme, such as `buhtig.example/owner/repo/pulse/review`. */
  address: string;
  /** The slide's figure, or, for the slide that ends the story, `slides`, each of them. */
  slide?: Slide;
  slides?: Slide[];
}

/** The size of the image, a story's, as the portrait Highlights card is (FR-SHARE-16). */
export const WIDTH = 1080;
export const HEIGHT = 1920;

/** The image's margins, and the width between them. */
const PAD_X = 96;
const RIGHT = WIDTH - PAD_X;
const ROOM = RIGHT - PAD_X;
/** Where its header and its footer end and begin, by their rules. */
const HEAD_RULE = 210;
const FOOT_RULE = 1690;
/** The sizes the figure may take, the largest first, until it fits in 2 rows at most. */
const FIGURE_SIZES = [168, 148, 128, 112, 96, 84, 72, 64, 56];
/** The smallest size at which a figure in one row is better than in two larger. */
const ONE_ROW = 72;
/** The sizes the name may take, the largest first, until it fits. */
const NAME_SIZES = [56, 50, 44, 40, 36, 32];

/** The font of text of `weight` at `size`, in the page's face. */
function font(weight: number, size: number, faces: Faces): string {
  return `${weight} ${size}px ${faces.ui}`;
}

/**
 * The figure in rows: in one, at the largest size at which it fits, unless that is under
 * `ONE_ROW`; or else in 2 at the largest at which they fit; or else at the smallest, in as many as
 * it takes.
 */
export function figureRows(
  figure: string,
  measure: Measure,
  faces: Faces = FACES,
): { size: number; rows: string[] } {
  const options = FIGURE_SIZES.map((size) => ({
    size,
    rows: wrap(figure, ROOM, (text) => measure(text, font(700, size, faces))),
  }));
  return (
    options.find((option) => option.rows.length === 1 && option.size >= ONE_ROW) ??
    options.find((option) => option.rows.length <= 2) ??
    options[options.length - 1]
  );
}

/**
 * Draws the image of `picture` on `context`, of `WIDTH` × `HEIGHT`: BuhTig's wordmark and the
 * story's name atop the resource's name; the slide's figure large, with what it is of above it and
 * what it says of it below, or, for the slide that ends the story, each figure in a row; and a
 * footer with the period, where the slide is among them, and where it is from. Text is drawn as
 * text, never read as markup (NFR-SEC-03).
 */
export function paint(
  context: Context,
  picture: Picture,
  colors: Colors = LIGHT,
  faces: Faces = FACES,
): void {
  const measure = measurer(context);

  context.fillStyle = colors.bg;
  context.fillRect(0, 0, WIDTH, HEIGHT);
  context.textBaseline = 'middle';

  // The wordmark, and the story's name at the right.
  context.textAlign = 'left';
  context.fillStyle = colors.fg;
  context.font = `800 56px ${faces.display}`;
  context.fillText('BuhTig', PAD_X, 130);
  context.textAlign = 'right';
  context.fillStyle = colors.accent;
  context.font = font(600, 36, faces);
  context.fillText(YEAR_IN_REVIEW, RIGHT, 130);
  rule(context, colors.border, PAD_X, RIGHT, HEAD_RULE);

  // The resource's name, as large as fits.
  context.textAlign = 'left';
  context.fillStyle = colors.fg;
  const nameSize =
    NAME_SIZES.find((size) => measure(picture.name, font(600, size, faces)) <= ROOM) ??
    NAME_SIZES[NAME_SIZES.length - 1];
  const name = fit(picture.name, ROOM, (text) => measure(text, font(600, nameSize, faces)));
  context.font = font(600, nameSize, faces);
  context.fillText(name, PAD_X, 310);

  if (picture.slides !== undefined) {
    paintRows(context, picture.slides, colors, faces);
  } else if (picture.slide !== undefined) {
    paintFigure(context, picture.slide, colors, faces);
  }

  // The footer: the period, where the slide is, and where it is from.
  rule(context, colors.border, PAD_X, RIGHT, FOOT_RULE);
  const small = font(400, 32, faces);
  context.font = small;
  context.fillStyle = colors.muted;
  context.textAlign = 'right';
  const at = position(picture.index, picture.total);
  context.fillText(at, RIGHT, 1760);
  context.textAlign = 'left';
  const room = ROOM - measure(at, small) - 32;
  context.fillText(fit(picture.period, room, (text) => measure(text, small)), PAD_X, 1760);
  context.fillText(
    fit(madeWith(picture.address), ROOM, (text) => measure(text, small)),
    PAD_X,
    1830,
  );
}

/** A slide's figure, large, in the middle, with what it is of above it, and what it says below. */
function paintFigure(context: Context, slide: Slide, colors: Colors, faces: Faces): void {
  const measure = measurer(context);
  const { size, rows } = figureRows(slide.figure, measure, faces);
  const leading = Math.round(size * 1.12);
  const contextFont = font(400, 40, faces);
  const contextLeading = 56;
  const lines = slide.context.flatMap((line) =>
    wrap(line, ROOM, (text) => measure(text, contextFont)),
  );
  // The label, the figure and its lines, together in the middle of the room between the rules.
  const height = 64 + rows.length * leading + 48 + lines.length * contextLeading;
  let y = Math.max(420, (HEAD_RULE + FOOT_RULE) / 2 - height / 2 + 60);

  context.textAlign = 'left';
  context.fillStyle = colors.accent;
  context.font = font(600, 44, faces);
  context.fillText(fit(slide.label, ROOM, (text) => measure(text, context.font)), PAD_X, y);
  y += 64 + leading / 2;

  context.fillStyle = colors.fg;
  context.font = font(700, size, faces);
  for (const row of rows) {
    context.fillText(row, PAD_X, y);
    y += leading;
  }
  y += 48 - leading / 2 + contextLeading / 2;

  context.fillStyle = colors.muted;
  context.font = contextFont;
  for (const line of lines) {
    context.fillText(line, PAD_X, y);
    y += contextLeading;
  }
}

/** Each slide's figure in a row, what it is of above it, as the story's last slide sums them up. */
function paintRows(context: Context, slides: Slide[], colors: Colors, faces: Faces): void {
  const measure = measurer(context);
  const top = 440;
  const step = Math.min(150, (FOOT_RULE - 60 - top) / Math.max(1, slides.length));
  const labelFont = font(400, 34, faces);
  const figureFont = font(700, 52, faces);
  context.textAlign = 'left';
  slides.forEach((slide, index) => {
    const y = top + index * step;
    context.fillStyle = colors.muted;
    context.font = labelFont;
    context.fillText(fit(slide.label, ROOM, (text) => measure(text, labelFont)), PAD_X, y);
    context.fillStyle = colors.fg;
    context.font = figureFont;
    context.fillText(fit(slide.figure, ROOM, (text) => measure(text, figureFont)), PAD_X, y + 56);
  });
}

/**
 * Draws `picture` on `canvas`, in the page's colors and faces, once BuhTig's display face has
 * loaded, and gives it as PNG (FR-HIGH-13). It is drawn in the browser, and sent to no one.
 */
export function draw(canvas: HTMLCanvasElement, picture: Picture): Promise<Blob> {
  return drawPng(canvas, WIDTH, HEIGHT, (context, colors, faces) =>
    paint(context, picture, colors, faces),
  );
}
