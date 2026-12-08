// How a card comes in, frame by frame, when the browser makes a video or a GIF of it
// (FR-SHARE-21): a summary card as its SVG does with `?animate=1`, by the same timings as the
// server's CSS (FR-SHARE-11, `src/BuhTig/src/card/draw.rs`), and a Highlights card one figure at a
// time, its commits per week last. Each starts still for a moment, so that a feed that plays it
// shows it from the start, and ends on the card whole, for a while, before it loops.
import { Scene, groupOf, lineLength, pathsOf } from './scene';

/** How a group looks at a moment: hidden or shown, faded, risen, or its line drawn so far. */
export interface Look {
  /** Whether its paths are hidden, or shown though hidden until then, as frames of a count-up. */
  visible?: boolean;
  /** How opaque it is, from 0 to 1, as a whole. */
  opacity?: number;
  /** How far below its place it still is, in pixels. */
  drop?: number;
  /** Its line, dashed to show `length - offset` of it from its start. */
  dash?: { length: number; offset: number };
}

/** How each group that moves looks, by its id. */
export type Looks = ReadonlyMap<string, Look>;

/** How a card comes in: for how long, until its motion ends, and how it looks at each moment. */
export interface Timeline {
  /** How long it plays, in milliseconds, the hold at its end included. */
  duration: number;
  /** When its motion ends, and its end holds. */
  still: number;
  looks(at: number): Looks;
}

/** How long a card stays as it starts, and as it ends, in milliseconds. */
export const LEAD_MS = 400;
export const HOLD_MS = 3000;

/** The server's timings of a card's entrance (`draw.rs`), in milliseconds. */
const FRAME_MS = 100;
const DRAW_MS = 800;
const FADE_MS = 300;
const STAGGER_MS = 40;

/** How far apart the figures of a Highlights card come in, one after the other. */
export const FIGURE_MS = 500;

/** CSS's `ease-out` and `ease-in`. */
export const easeOut = cubicBezier(0, 0, 0.58, 1);
export const easeIn = cubicBezier(0.42, 0, 1, 1);

/** How a summary card comes in, as its SVG with `?animate=1` does (FR-SHARE-11). */
export function summary(scene: Scene): Timeline {
  const ids = [...scene.ids];
  // The frames of each number's count-up, by its figure, and its texts and pills.
  const frames = new Map<number, number>();
  for (const id of ids) {
    const match = /^bt-f(\d+)-(\d+)$/.exec(id);
    if (match !== null) {
      const [frame, figure] = [Number(match[1]), Number(match[2])];
      frames.set(figure, Math.max(frames.get(figure) ?? 0, frame + 1));
    }
  }
  const texts = ids.filter((id) => /^bt-t\d+$/.test(id));
  const pills = ids.filter((id) => /^bt-p\d+$/.test(id));
  const dash = lineDash(scene);
  const motion = Math.max(
    dash === undefined ? 0 : DRAW_MS,
    Math.max(0, ...frames.values()) * FRAME_MS,
    texts.length > 0 ? FADE_MS : 0,
    pills.length > 0 ? FADE_MS + (pills.length - 1) * STAGGER_MS : 0,
  );
  return {
    duration: LEAD_MS + motion + HOLD_MS,
    still: LEAD_MS + motion,
    looks(at) {
      const t = Math.max(0, at - LEAD_MS);
      const looks = new Map<string, Look>();
      for (const id of ids) {
        const frame = /^bt-f(\d+)-\d+$/.exec(id);
        if (frame !== null) {
          // Each frame shows for its 100 ms, and is hidden otherwise, as it is written.
          const from = Number(frame[1]) * FRAME_MS;
          looks.set(id, { visible: t >= from && t < from + FRAME_MS });
        }
        const value = /^bt-v(\d+)$/.exec(id);
        if (value !== null) {
          // The value hides while its frames show.
          looks.set(id, { visible: t >= (frames.get(Number(value[1])) ?? 0) * FRAME_MS });
        }
      }
      texts.forEach((id) => looks.set(id, { opacity: fade(t, 0, FADE_MS) }));
      // Pills one after the other, `bt-p0` first.
      pills.forEach((id) =>
        looks.set(id, { opacity: fade(t, Number(id.slice(4)) * STAGGER_MS, FADE_MS) }),
      );
      if (dash !== undefined) {
        drawIn(looks, dash, t);
      }
      return looks;
    },
  };
}

/**
 * How a Highlights card comes in: each of its figures, `bt-h0` and on, fades in as it rises to
 * its place, one after the other, and then its commits per week draw in, if it has them.
 */
export function highlights(scene: Scene): Timeline {
  const figures = [...scene.ids]
    .filter((id) => /^bt-h\d+$/.test(id))
    .sort((a, b) => Number(a.slice(4)) - Number(b.slice(4)));
  const dash = lineDash(scene);
  // A little, in proportion to the card.
  const rise = Math.round(scene.width / 100);
  const line = figures.length * FIGURE_MS;
  const motion = dash === undefined ? Math.max(0, line - FIGURE_MS + FADE_MS) : line + DRAW_MS;
  return {
    duration: LEAD_MS + motion + HOLD_MS,
    still: LEAD_MS + motion,
    looks(at) {
      const t = Math.max(0, at - LEAD_MS);
      const looks = new Map<string, Look>();
      figures.forEach((id, index) => {
        const shown = fade(t, index * FIGURE_MS, FADE_MS);
        looks.set(id, { opacity: shown, drop: rise * (1 - shown) });
      });
      if (dash !== undefined) {
        drawIn(looks, dash, t - line);
      }
      return looks;
    },
  };
}

/** How the line and the area under it look, `t` milliseconds after they start to draw in. */
function drawIn(looks: Map<string, Look>, length: number, t: number): void {
  const progress = Math.min(1, Math.max(0, t / DRAW_MS));
  // Once drawn, the line is whole, as when its animation has ended.
  looks.set(
    'bt-line',
    progress < 1 ? { dash: { length, offset: length * (1 - easeOut(progress)) } } : {},
  );
  looks.set('bt-area', { opacity: easeIn(progress) });
}

/** How far in a fade is, from 0 to 1, eased out, at `t`, of one that starts at `from` for `ms`. */
function fade(t: number, from: number, ms: number): number {
  return easeOut(Math.min(1, Math.max(0, (t - from) / ms)));
}

/** The dash that draws a card's sparkline in: a little longer than it, as the server's is. */
function lineDash(scene: Scene): number | undefined {
  const line = groupOf(scene, 'bt-line');
  if (line === undefined) {
    return undefined;
  }
  const length = pathsOf(line).reduce((total, path) => total + lineLength(path.d), 0);
  return Math.ceil(length) + 2;
}

/**
 * CSS's `cubic-bezier(x1, y1, x2, y2)`: how far along a change is, from 0 to 1, at `x` of its
 * time, from 0 to 1.
 */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number): (x: number) => number {
  const at = (p1: number, p2: number, s: number) =>
    3 * p1 * s * (1 - s) ** 2 + 3 * p2 * s ** 2 * (1 - s) + s ** 3;
  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    // The curve's parameter where it is at `x`, by halving: x grows with it.
    let [low, high] = [0, 1];
    for (let step = 0; step < 32; step++) {
      const middle = (low + high) / 2;
      if (at(x1, x2, middle) < x) low = middle;
      else high = middle;
    }
    return at(y1, y2, (low + high) / 2);
  };
}
