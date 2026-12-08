import { readScene } from './scene';
import {
  FIGURE_MS,
  HOLD_MS,
  LEAD_MS,
  cubicBezier,
  easeIn,
  easeOut,
  highlights,
  summary,
} from './timeline';

/** A card of `width` × 630 with empty groups of `ids`, and a line of 10 pixels if it has `bt-line`. */
function card(ids: string[], width = 1200): string {
  const groups = ids
    .map((id) =>
      id === 'bt-line'
        ? `<g id="${id}"><path fill="none" stroke="#000000" d="M 0 0 L 6 8"/></g>`
        : `<g id="${id}"><path fill="#000000" stroke="none" d="M 0 0 L 1 1 Z"/></g>`,
    )
    .join('');
  return `<svg width="${width}" height="630" xmlns="http://www.w3.org/2000/svg">${groups}</svg>`;
}

describe('a summary card coming in (FR-SHARE-11, FR-SHARE-21)', () => {
  // Stars count up in 3 frames, forks in 2; a release fades in; two pills fade in, 40 ms apart.
  const scene = readScene(
    card([
      'bt-f0-0',
      'bt-f1-0',
      'bt-f2-0',
      'bt-v0',
      'bt-f0-1',
      'bt-f1-1',
      'bt-v1',
      'bt-t0',
      'bt-p0',
      'bt-p1',
      'bt-area',
      'bt-line',
    ]),
  );
  const timeline = summary(scene);

  it('starts still, moves for as long as its line draws in, and holds its end', () => {
    expect(timeline.still).toBe(LEAD_MS + 800);
    expect(timeline.duration).toBe(LEAD_MS + 800 + HOLD_MS);
  });

  it('starts as its SVG does: the count-ups at their first frame, the rest not in yet', () => {
    for (const at of [0, LEAD_MS / 2, LEAD_MS]) {
      const looks = timeline.looks(at);
      expect(looks.get('bt-f0-0')).toEqual({ visible: true });
      expect(looks.get('bt-f1-0')).toEqual({ visible: false });
      expect(looks.get('bt-v0')).toEqual({ visible: false });
      expect(looks.get('bt-t0')).toEqual({ opacity: 0 });
      expect(looks.get('bt-area')).toEqual({ opacity: 0 });
      expect(looks.get('bt-line')).toEqual({ dash: { length: 12, offset: 12 } });
    }
  });

  it('shows each frame of a count-up for 100 ms, and then the value', () => {
    const shown = (at: number, id: string) => timeline.looks(LEAD_MS + at).get(id)?.visible;
    expect([99, 100, 199, 200, 299, 300].map((at) => shown(at, 'bt-f1-0'))).toEqual([
      false,
      true,
      true,
      false,
      false,
      false,
    ]);
    expect([299, 300].map((at) => shown(at, 'bt-v0'))).toEqual([false, true]);
    // The forks, in 2 frames, show theirs sooner.
    expect([199, 200].map((at) => shown(at, 'bt-v1'))).toEqual([false, true]);
  });

  it('fades texts in over 300 ms, and pills 40 ms apart', () => {
    const opacity = (at: number, id: string) => timeline.looks(LEAD_MS + at).get(id)?.opacity;
    expect(opacity(150, 'bt-t0')).toBeCloseTo(easeOut(0.5));
    expect(opacity(300, 'bt-t0')).toBe(1);
    expect(opacity(40, 'bt-p1')).toBe(0);
    expect(opacity(190, 'bt-p1')).toBeCloseTo(easeOut(0.5));
  });

  it('draws its line in over 800 ms, easing out, and then whole, its area fading in', () => {
    const looks = (at: number) => timeline.looks(LEAD_MS + at);
    expect(looks(400).get('bt-line')?.dash?.offset).toBeCloseTo(12 * (1 - easeOut(0.5)));
    expect(looks(400).get('bt-area')?.opacity).toBeCloseTo(easeIn(0.5));
    expect(looks(800).get('bt-line')).toEqual({});
    expect(looks(800).get('bt-area')).toEqual({ opacity: 1 });
    // And so it ends.
    expect(timeline.looks(timeline.duration).get('bt-v0')).toEqual({ visible: true });
  });

  it('lasts as long as its slowest part, without a line', () => {
    const pills = summary(readScene(card(['bt-p0', 'bt-p1', 'bt-p2', 'bt-t0'])));
    expect(pills.still).toBe(LEAD_MS + 300 + 2 * 40);
    const counts = summary(readScene(card(['bt-f7-0', 'bt-v0'])));
    expect(counts.still).toBe(LEAD_MS + 800);
  });
});

describe('a Highlights card coming in, one figure at a time (FR-SHARE-21)', () => {
  const scene = readScene(card(['bt-h1', 'bt-h0', 'bt-h2', 'bt-area', 'bt-line']));
  const timeline = highlights(scene);

  it('brings its figures in one after the other, in order, and then its line', () => {
    expect(timeline.still).toBe(LEAD_MS + 3 * FIGURE_MS + 800);
    const looks = (at: number) => timeline.looks(LEAD_MS + at);
    const opacities = (at: number) =>
      ['bt-h0', 'bt-h1', 'bt-h2'].map((id) => looks(at).get(id)?.opacity);
    expect(opacities(0)).toEqual([0, 0, 0]);
    expect(opacities(300)).toEqual([1, 0, 0]);
    expect(opacities(FIGURE_MS + 300)).toEqual([1, 1, 0]);
    expect(opacities(2 * FIGURE_MS + 300)).toEqual([1, 1, 1]);
    // Each rises to its place as it fades in, a hundredth of the card's width.
    expect(looks(0).get('bt-h0')?.drop).toBe(12);
    expect(looks(300).get('bt-h0')?.drop).toBe(0);
    // The line waits for the figures.
    expect(looks(3 * FIGURE_MS - 1).get('bt-line')?.dash?.offset).toBe(12);
    expect(looks(3 * FIGURE_MS + 800).get('bt-line')).toEqual({});
  });

  it('of an organization, which has no line, ends with its last figure', () => {
    const organization = highlights(readScene(card(['bt-h0', 'bt-h1'], 1080)));
    expect(organization.still).toBe(LEAD_MS + FIGURE_MS + 300);
    expect(organization.looks(LEAD_MS).get('bt-h0')?.drop).toBe(11);
    expect(organization.looks(organization.still).get('bt-h1')).toEqual({ opacity: 1, drop: 0 });
  });
});

describe('easing as CSS does', () => {
  it('starts at 0, ends at 1, and is CSS’s ease-out and ease-in between', () => {
    expect([easeOut(0), easeOut(1), easeIn(-1), easeIn(2)]).toEqual([0, 1, 0, 1]);
    // ease-out is ahead of linear, and ease-in behind it.
    expect(easeOut(0.5)).toBeGreaterThan(0.5);
    expect(easeIn(0.5)).toBeLessThan(0.5);
    expect(easeOut(0.5)).toBeCloseTo(1 - easeIn(0.5), 6);
    expect(cubicBezier(0, 0, 1, 1)(0.3)).toBeCloseTo(0.3, 6);
  });
});
