import { LIGHT, LIGHT_SERIES } from '../picture/canvas';
import { Palette, art, arcs, outline, releaseWeeks, ringCommits, strandsFor } from './art';
import { FingerprintFigures } from './figures';
import { Point, Shape, toSvg } from './scene';

const TAU = 2 * Math.PI;
const DAY = 24 * 60 * 60 * 1000;
const WEEK = 7 * DAY;
/** A Sunday, at midnight UTC, as GitHub's weeks start. */
const START = Date.UTC(2025, 11, 7);
const PALETTE: Palette = { colors: LIGHT, series: LIGHT_SERIES };
const PLACING = { cx: 500, cy: 500, radius: 500 };

/** 52 weeks, every 13th without commits, the others of 1 to 23. */
const WEEKS = Array.from({ length: 52 }, (_, index) => ({
  start: new Date(START + index * WEEK),
  commits: index % 13 === 0 ? 0 : ((index * 7) % 23) + 1,
}));

const FIGURES: FingerprintFigures = {
  weeks: WEEKS,
  languages: {
    languages: [
      { name: 'Rust', bytes: 600 },
      { name: 'TypeScript', bytes: 300 },
    ],
    other: 100,
    total: 1000,
  },
  // Most at 14:00, busy in office hours.
  hours: Array.from({ length: 24 }, (_, hour) =>
    hour === 14 ? 50 : hour >= 9 && hour < 18 ? 20 : 2,
  ),
  contributors: 12,
  contributorCommits: [60, 30, 10],
  releases: [
    // On a Tuesday at 15:30 UTC, in the 11th week.
    new Date(START + 10 * WEEK + 2 * DAY + 15.5 * 60 * 60 * 1000),
    // Before the 52 weeks.
    new Date(START - 3 * WEEK),
  ],
  stars: 1234,
  forks: 56,
  createdAt: new Date(Date.UTC(2019, 4, 1)),
};

const UNKNOWN: FingerprintFigures = {
  weeks: undefined,
  languages: undefined,
  hours: undefined,
  contributors: undefined,
  contributorCommits: undefined,
  releases: undefined,
  stars: undefined,
  forks: undefined,
  createdAt: undefined,
};

type Lines = Extract<Shape, { kind: 'lines' }>;

function lines(shapes: Shape[]): Lines[] {
  return shapes.filter((shape): shape is Lines => shape.kind === 'lines');
}

/** How far `point` is from the middle, and at what angle clockwise from the top. */
function polar([x, y]: Point): { distance: number; angle: number } {
  const dx = x - PLACING.cx;
  const dy = PLACING.cy - y;
  return { distance: Math.hypot(dx, dy), angle: (Math.atan2(dx, dy) + TAU) % TAU };
}

describe("A fingerprint's rules (FR-FING-01, Table 4-8)", () => {
  it('draws the same picture of the same figures, to the character', () => {
    const copy: FingerprintFigures = structuredClone(FIGURES);
    const first = art(FIGURES, PALETTE, PLACING);
    expect(art(copy, PALETTE, PLACING)).toEqual(first);
    const scene = { width: 1000, height: 1000, background: LIGHT.bg, shapes: first };
    expect(toSvg({ ...scene, shapes: art(copy, PALETTE, PLACING) }, 'x', 'y')).toBe(
      toSvg(scene, 'x', 'y'),
    );
  });

  it('draws a ring a week, oldest innermost, cut into arcs of its languages', () => {
    const shapes = lines(art(FIGURES, PALETTE, PLACING));
    // 52 rings of 3 arcs: Rust, TypeScript and Other.
    expect(shapes).toHaveLength(52 * 3);
    // Round, so that their places compare whatever angle each starts at.
    const round = lines(art({ ...FIGURES, hours: undefined }, PALETTE, PLACING));
    const distance = (ring: number) => polar(round[ring * 3].lines[0][0]).distance;
    for (let ring = 1; ring < 52; ring++) {
      expect(distance(ring)).toBeGreaterThan(distance(ring - 1));
    }
    expect(shapes.slice(0, 3).map((shape) => shape.stroke)).toEqual([
      LIGHT_SERIES.colors[0],
      LIGHT_SERIES.colors[1],
      LIGHT_SERIES.other,
    ]);
  });

  it('cuts each arc in proportion to its bytes, from where the ring starts', () => {
    const shapes = lines(art(FIGURES, PALETTE, PLACING));
    // The first week's ring starts at the top, as no commits came before it.
    const rust = shapes[0].lines[0];
    expect(polar(rust[0]).angle).toBeCloseTo(0, 6);
    expect(polar(rust[rust.length - 1]).angle).toBeCloseTo(0.6 * TAU, 6);
    const typescript = shapes[1].lines[0];
    expect(polar(typescript[typescript.length - 1]).angle).toBeCloseTo(0.9 * TAU, 6);
  });

  it('turns each ring by the share of the commits made before its week (Twist)', () => {
    const shapes = lines(art(FIGURES, PALETTE, PLACING));
    const total = WEEKS.reduce((sum, week) => sum + week.commits, 0);
    for (const ring of [1, 5, 30, 51]) {
      const before = WEEKS.slice(0, ring).reduce((sum, week) => sum + week.commits, 0);
      const start = polar(shapes[ring * 3].lines[0][0]).angle;
      expect(start).toBeCloseTo(((TAU * before) / total) % TAU, 6);
    }
  });

  it('draws a week without commits as a dotted hairline of one strand, the others heavier the busier', () => {
    const shapes = lines(art(FIGURES, PALETTE, PLACING));
    const ring = (index: number) => shapes[index * 3];
    expect(ring(0).dash).toBeDefined();
    expect(ring(0).lines).toHaveLength(1);
    expect(ring(13).dash).toBeDefined();
    expect(ring(1).dash).toBeUndefined();
    // 12 contributors give 4 strands.
    expect(ring(1).lines).toHaveLength(4);
    const busiest = WEEKS.reduce(
      (most, week, index) => (week.commits > WEEKS[most].commits ? index : most),
      1,
    );
    const quietest = WEEKS.reduce(
      (least, week, index) =>
        week.commits > 0 && week.commits < WEEKS[least].commits ? index : least,
      1,
    );
    expect(ring(busiest).width).toBeGreaterThan(ring(quietest).width);
    // Told apart by its dots, not its width, which strands may be thinner than.
    expect(ring(quietest).dash).toBeUndefined();
  });

  it('gives 1 to 5 strands for 1, 2 to 3, 4 to 9, 10 to 29, and 30 or more contributors', () => {
    expect(
      [undefined, 0, 1, 2, 3, 4, 9, 10, 29, 30, 5000].map((contributors) =>
        strandsFor(contributors),
      ),
    ).toEqual([1, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5]);
  });

  it('swells the rings at the hours of the day with more commits, midnight at the top (Outline)', () => {
    const swell = outline(FIGURES);
    const atHour = (hour: number) => swell((TAU * (hour + 0.5)) / 24);
    expect(atHour(14)).toBeGreaterThan(atHour(10));
    expect(atHour(10)).toBeGreaterThan(atHour(3));
    expect(atHour(3)).toBeLessThan(0);
    // Smooth, and round the clock.
    expect(swell(0)).toBeCloseTo(swell(TAU), 9);

    const shapes = lines(art(FIGURES, PALETTE, PLACING));
    const outer = [0, 1, 2].flatMap((arc) => shapes[51 * 3 + arc].lines[0]);
    const reach = (hour: number) =>
      Math.max(
        ...outer
          .map(polar)
          .filter(({ angle }) => Math.abs(angle - (TAU * (hour + 0.5)) / 24) < TAU / 96)
          .map(({ distance }) => distance),
      );
    expect(reach(14)).toBeGreaterThan(reach(3));
  });

  it('draws the rings round where the punch card is not known', () => {
    const round = lines(art({ ...FIGURES, hours: undefined }, PALETTE, PLACING));
    for (const shape of round.slice(0, 6)) {
      const distances = shape.lines[0].map((point) => polar(point).distance);
      for (const distance of distances) {
        expect(distance).toBeCloseTo(distances[0], 6);
      }
    }
  });

  it('dots the ring of each release in the 52 weeks, at the hour it came in UTC', () => {
    expect(releaseWeeks(FIGURES).map(({ week }) => week)).toEqual([10]);
    const dots = art(FIGURES, PALETTE, PLACING).filter((shape) => shape.kind === 'circle');
    expect(dots).toHaveLength(1);
    const [dot] = dots;
    const { angle, distance } = polar([dot.x, dot.y]);
    expect(angle).toBeCloseTo((TAU * 15.5) / 24, 6);
    const ring = lines(art(FIGURES, PALETTE, PLACING))[10 * 3].lines;
    const inner = Math.min(...ring.flat().map((point) => polar(point).distance));
    const outer = Math.max(...ring.flat().map((point) => polar(point).distance));
    expect(distance).toBeGreaterThan(inner * 0.8);
    expect(distance).toBeLessThan(outer * 1.2);
  });

  it('changes only the part of a figure that changes', () => {
    const base = art(FIGURES, PALETTE, PLACING);
    // Stars, forks and age are not drawn, only said.
    expect(art({ ...FIGURES, stars: 1, forks: 0, createdAt: undefined }, PALETTE, PLACING)).toEqual(
      base,
    );
    // Other languages change the colors and the arcs, not the rings' places.
    const rust = art(
      { ...FIGURES, languages: { languages: [{ name: 'Rust', bytes: 1 }], other: 0, total: 1 } },
      PALETTE,
      PLACING,
    );
    expect(lines(rust)).toHaveLength(52);
    expect(polar(lines(rust)[7].lines[0][0])).toEqual(polar(lines(base)[7 * 3].lines[0][0]));
  });

  it('stays within its radius, its swells and dots too', () => {
    for (const figures of [FIGURES, UNKNOWN, { ...FIGURES, contributors: 5000 }]) {
      for (const shape of art(figures, PALETTE, PLACING)) {
        const points: Point[] =
          shape.kind === 'lines'
            ? shape.lines.flat()
            : shape.kind === 'circle'
              ? [[shape.x, shape.y]]
              : [];
        for (const point of points) {
          const extra =
            shape.kind === 'lines' ? shape.width / 2 : shape.kind === 'circle' ? shape.r : 0;
          expect(polar(point).distance + extra).toBeLessThanOrEqual(PLACING.radius);
        }
      }
    }
  });

  it('draws figures not known alike: 52 gray, round rings, and no dots', () => {
    const shapes = art(UNKNOWN, PALETTE, PLACING);
    expect(shapes).toHaveLength(52);
    expect(
      lines(shapes).every((shape) => shape.stroke === LIGHT.muted && shape.lines.length === 1),
    ).toBe(true);
    expect(arcs(UNKNOWN, PALETTE)).toEqual([{ share: 1, color: LIGHT.muted }]);
  });

  it('draws coarser for the head, a ring for every four weeks', () => {
    expect(ringCommits(FIGURES, 4)).toHaveLength(13);
    expect(ringCommits(FIGURES, 4)?.[0]).toBe(
      WEEKS.slice(0, 4).reduce((sum, week) => sum + week.commits, 0),
    );
    expect(lines(art(FIGURES, PALETTE, { ...PLACING, grain: 4 }))).toHaveLength(13 * 3);
  });
});
