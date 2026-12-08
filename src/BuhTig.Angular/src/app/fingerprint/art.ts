import { Colors, Series } from '../picture/canvas';
import { FingerprintFigures } from './figures';
import { Point, Scene, Shape } from './scene';

// A repository's fingerprint (FR-FING-01): rings drawn from its figures by the fixed rules of
// Table 4-8. Nothing in it is random, and nothing comes of the clock, so that the same figures
// always draw the same picture.

/** The colors a fingerprint is drawn in: the page's, in its light or dark theme (UI-07). */
export interface Palette {
  colors: Colors;
  series: Series;
}

const TAU = 2 * Math.PI;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** How many weeks the rings are of, when their activity is not known. */
const WEEKS = 52;
/** Points on each ring, one every quarter of an hour round the clock. */
export const POINTS = 96;
/** Where the innermost ring is, and the outermost, from the middle, of the picture's radius. */
const INNER = 0.2;
const OUTER = 0.84;
/** How far the rings swell, and shrink, at most, round the clock (Outline). */
const SWELL = 0.14;

/** Strands to a ring for so many contributors (Table 4-8): 1, 2–3, 4–9, 10–29, 30 or more. */
export function strandsFor(contributors: number | undefined): number {
  if (contributors === undefined) {
    return 1;
  }
  return [2, 4, 10, 30].filter((least) => contributors >= least).length + 1;
}

/** The commits of each ring, oldest first, of `grain` weeks each, if they are known. */
export function ringCommits(figures: FingerprintFigures, grain = 1): number[] | undefined {
  const weeks = figures.weeks;
  if (weeks === undefined) {
    return undefined;
  }
  const rings: number[] = [];
  for (let start = 0; start < weeks.length; start += grain) {
    rings.push(weeks.slice(start, start + grain).reduce((sum, week) => sum + week.commits, 0));
  }
  return rings;
}

/** The arcs of each ring (Table 4-8, Colors): each language's share and color, largest first. */
export function arcs(
  figures: FingerprintFigures,
  palette: Palette,
): { share: number; color: string }[] {
  const languages = figures.languages;
  if (languages === undefined || languages.total <= 0) {
    return [{ share: 1, color: palette.colors.muted }];
  }
  const named = languages.languages
    .filter((language) => language.bytes > 0)
    .map((language, rank) => ({
      share: language.bytes / languages.total,
      color: palette.series.colors[rank] ?? palette.series.other,
    }));
  return languages.other > 0
    ? [...named, { share: languages.other / languages.total, color: palette.series.other }]
    : named;
}

/**
 * How far the rings swell at each angle round the clock, from -1 to 1 (Table 4-8, Outline): by
 * the commits of the hour of the day there, less those of the average hour, as a smooth curve
 * through the middle of each hour. Round, at 0, where the punch card is not known.
 */
export function outline(figures: FingerprintFigures): (angle: number) => number {
  const hours = figures.hours;
  const most = hours === undefined ? 0 : Math.max(...hours);
  if (hours === undefined || most <= 0) {
    return () => 0;
  }
  const shares = hours.map((commits) => commits / most);
  const mean = shares.reduce((sum, share) => sum + share, 0) / shares.length;
  const offsets = shares.map((share) => share - mean);
  const at = (hour: number) => offsets[((hour % 24) + 24) % 24];
  return (angle) => {
    // Hours from the middle of the first, round the clock.
    const position = ((((angle / TAU) * 24 - 0.5) % 24) + 24) % 24;
    const hour = Math.floor(position);
    const t = position - hour;
    // A Catmull-Rom spline through the hours' middles.
    const [p0, p1, p2, p3] = [at(hour - 1), at(hour), at(hour + 1), at(hour + 2)];
    return (
      0.5 *
      (2 * p1 +
        (p2 - p0) * t +
        (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t +
        (3 * p1 - p0 - 3 * p2 + p3) * t * t * t)
    );
  };
}

/** When the latest releases came, as the index of their week among `figures.weeks`, in order. */
export function releaseWeeks(figures: FingerprintFigures): { week: number; date: Date }[] {
  const weeks = figures.weeks;
  if (weeks === undefined || figures.releases === undefined) {
    return [];
  }
  const first = weeks[0].start.getTime();
  return figures.releases
    .map((date) => ({ week: Math.floor((date.getTime() - first) / WEEK_MS), date }))
    .filter(({ week }) => week >= 0 && week < weeks.length);
}

/** Where on a picture centred at `cx`, `cy` the point `radius` out at `angle` is, from the top. */
function at(cx: number, cy: number, radius: number, angle: number): Point {
  return [cx + radius * Math.sin(angle), cy - radius * Math.cos(angle)];
}

/** Where the fingerprint goes, and how finely its rings are drawn. */
export interface Placing {
  cx: number;
  cy: number;
  /** How far from the middle the picture reaches, its swells and dots too. */
  radius: number;
  /** Weeks to a ring: 1, or 4 for the head's small one, so that its rings stay apart. */
  grain?: number;
}

/**
 * The fingerprint of `figures` (FR-FING-01), as shapes in `palette`, at `placing`, by Table 4-8:
 * - Rings: a ring a week, oldest innermost, heavier the more commits it had, with the square root
 *   of them; a week without any is a dotted hairline.
 * - Twist: each ring starts as far round as the share of the commits made before its week.
 * - Colors: each ring is cut into arcs, a language's each, in proportion to its bytes, largest
 *   first, clockwise, in the series' colors, and "Other" in its gray last.
 * - Outline: the rings swell at the hours of the day with more commits, midnight at the top.
 * - Strands: each ring is of 1 to 5 strands side by side, for its contributors.
 * - Dots: a dot on the ring of each of the latest releases' weeks, at the hour it came, in UTC.
 */
export function art(figures: FingerprintFigures, palette: Palette, placing: Placing): Shape[] {
  const { cx, cy, radius } = placing;
  const grain = placing.grain ?? 1;
  const commits = ringCommits(figures, grain);
  const rings = commits?.length ?? Math.ceil(WEEKS / grain);
  const total = commits?.reduce((sum, ring) => sum + ring, 0) ?? 0;
  const most = commits === undefined ? 0 : Math.max(0, ...commits);
  const inner = radius * INNER;
  const gap = rings > 1 ? (radius * (OUTER - INNER)) / (rings - 1) : radius * (OUTER - INNER);
  const band = gap * 0.9;
  const strands = strandsFor(figures.contributors);
  const swell = outline(figures);
  const cuts = arcs(figures, palette);
  const step = TAU / POINTS;
  /** How far out the ring of `base` is at `angle`, offset by `offset` within its band. */
  const reach = (base: number, offset: number, angle: number) =>
    (base + offset) * (1 + SWELL * swell(angle));

  const shapes: Shape[] = [];
  let before = 0;
  for (let ring = 0; ring < rings; ring++) {
    const made = commits?.[ring];
    const base = inner + gap * ring;
    const start = total > 0 ? (TAU * before) / total : 0;
    before += made ?? 0;
    const quiet = made === 0;
    // Unknown, a ring is of middling weight; quiet, a hairline.
    const weight = made === undefined ? 0.5 : most > 0 ? 0.2 + 0.8 * Math.sqrt(made / most) : 0;
    const count = quiet ? 1 : strands;
    const width = quiet ? band * 0.15 : (band / count) * 0.8 * weight;
    const offsets = Array.from({ length: count }, (_, strand) =>
      count === 1 ? 0 : band * ((strand + 0.5) / count - 0.5),
    );
    let from = start;
    for (const { share, color } of cuts) {
      const to = from + TAU * share;
      // The arc's ends, and each point of the clock between them.
      const angles = [from];
      for (let point = Math.floor(from / step) + 1; point * step < to; point++) {
        angles.push(point * step);
      }
      angles.push(to);
      shapes.push({
        kind: 'lines',
        lines: offsets.map((offset) =>
          angles.map((angle) => at(cx, cy, reach(base, offset, angle), angle)),
        ),
        stroke: color,
        width,
        ...(quiet ? { dash: [band * 0.01, band * 0.6] as const } : {}),
      });
      from = to;
    }
  }

  const dot = Math.max(gap * 1.1, radius * 0.018);
  for (const { week, date } of releaseWeeks(figures)) {
    const angle = (TAU * (date.getUTCHours() + date.getUTCMinutes() / 60)) / 24;
    const [x, y] = at(cx, cy, reach(inner + gap * Math.floor(week / grain), 0, angle), angle);
    shapes.push({
      kind: 'circle',
      x,
      y,
      r: dot,
      fill: palette.colors.fg,
      stroke: palette.colors.bg,
      strokeWidth: dot * 0.4,
    });
  }
  return shapes;
}

/** The fingerprint alone, on a square of `side` pixels, as the page and the head show it. */
export function artScene(
  figures: FingerprintFigures,
  palette: Palette,
  side: number,
  grain = 1,
): Scene {
  return {
    width: side,
    height: side,
    background: palette.colors.bg,
    shapes: art(figures, palette, { cx: side / 2, cy: side / 2, radius: side / 2, grain }),
  };
}
