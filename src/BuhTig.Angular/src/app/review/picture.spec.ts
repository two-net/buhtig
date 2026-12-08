import { Context } from '../picture/canvas';
import { HEIGHT, Picture, WIDTH, draw, figureRows, paint } from './picture';
import { Slide } from './slides';

/** A canvas's context that records what is drawn, and sets each character half its size wide. */
class Recorder {
  fillStyle: string | CanvasGradient | CanvasPattern = '';
  strokeStyle: string | CanvasGradient | CanvasPattern = '';
  lineWidth = 1;
  font = '';
  textAlign: CanvasTextAlign = 'start';
  textBaseline: CanvasTextBaseline = 'alphabetic';
  readonly texts: { text: string; font: string; align: CanvasTextAlign; x: number; y: number }[] =
    [];
  readonly fillRect = vi.fn();
  readonly beginPath = vi.fn();
  readonly moveTo = vi.fn();
  readonly lineTo = vi.fn();
  readonly stroke = vi.fn();

  fillText(text: string, x: number, y: number): void {
    this.texts.push({ text, font: this.font, align: this.textAlign, x, y });
  }

  measureText(text: string): TextMetrics {
    return { width: width(text, this.font) } as TextMetrics;
  }
}

/** How wide `text` is in `font`, as the recorder sets it. */
function width(text: string, font: string): number {
  return text.length * Number(/(\d+)px/.exec(font)?.[1] ?? 10) * 0.5;
}

/** The size of `font`, in pixels. */
function size(font: string): number {
  return Number(/(\d+)px/.exec(font)?.[1]);
}

const WEEK: Slide = {
  id: 'week',
  label: 'Busiest week',
  figure: 'Week of Mar 1, 2026',
  context: ['240 commits, its busiest week of 52'],
};

const SLIDES: Slide[] = [
  { id: 'cover', label: 'acme/rocket', figure: 'Year in review', context: ['Dec 14, 2025 – Dec 8, 2026'] },
  { id: 'commits', label: 'Commits', figure: '12,345 commits', context: ['In 51 of the last 52 weeks'] },
  WEEK,
];

const PICTURE: Picture = {
  name: 'acme/rocket',
  period: 'Dec 14, 2025 – Dec 8, 2026',
  index: 3,
  total: 4,
  address: 'buhtig.example/acme/rocket/pulse/review',
  slide: WEEK,
};

describe("A year in review's images (FR-HIGH-13)", () => {
  it('are of a story, as the portrait Highlights card is', () => {
    expect([WIDTH, HEIGHT]).toEqual([1080, 1920]);
  });

  it("draw a slide's figure large, what it is of and what it says, and where it is from", () => {
    const context = new Recorder();
    paint(context as unknown as Context, PICTURE);
    expect(context.texts.map(({ text }) => text)).toEqual([
      'BuhTig',
      'Year in review',
      'acme/rocket',
      'Busiest week',
      'Week of Mar 1, 2026',
      '240 commits, its busiest week of 52',
      '3 of 4',
      'Dec 14, 2025 – Dec 8, 2026',
      'BuhTig · buhtig.example/acme/rocket/pulse/review',
    ]);
    const figure = context.texts.find(({ text }) => text === 'Week of Mar 1, 2026')!;
    const others = context.texts.filter((text) => text !== figure);
    expect(others.every(({ font }) => size(font) < size(figure.font))).toBe(true);
    // Each in the image, between its margins.
    for (const { text, font, align, x, y } of context.texts) {
      const left = align === 'right' ? x - width(text, font) : x;
      expect(left).toBeGreaterThanOrEqual(96);
      expect(left + width(text, font)).toBeLessThanOrEqual(WIDTH - 96);
      expect(y).toBeGreaterThan(0);
      expect(y).toBeLessThan(HEIGHT);
    }
  });

  it('set a figure in a row, or else 2, as large as it fits, and as small as it must', () => {
    expect(figureRows('12,345 commits', width)).toEqual({ size: 112, rows: ['12,345 commits'] });
    const long = figureRows('Wednesdays, 2 PM – 3 PM, the busiest of all', width);
    expect(long.rows.length).toBeLessThanOrEqual(2);
    expect(long.size).toBeLessThan(figureRows('12,345 commits', width).size);
    for (const row of long.rows) {
      expect(width(row, `700 ${long.size}px`)).toBeLessThanOrEqual(WIDTH - 2 * 96);
    }
    const longest = figureRows('a-very-long-repository-name-that-goes-on '.repeat(4).trim(), width);
    expect(longest.size).toBe(56);
    expect(longest.rows.length).toBeGreaterThan(2);
    for (const row of longest.rows) {
      expect(width(row, `700 ${longest.size}px`)).toBeLessThanOrEqual(WIDTH - 2 * 96);
    }
  });

  it("of the story's end sum up its figures, but its cover, a row each", () => {
    const context = new Recorder();
    paint(context as unknown as Context, {
      ...PICTURE,
      index: 4,
      slide: undefined,
      slides: SLIDES.slice(1),
    });
    const texts = context.texts.map(({ text }) => text);
    expect(texts.slice(3, 7)).toEqual([
      'Commits',
      '12,345 commits',
      'Busiest week',
      'Week of Mar 1, 2026',
    ]);
    expect(texts).not.toContain('In 51 of the last 52 weeks');
    expect(texts).toContain('4 of 4');
    const ys = context.texts.slice(3, 7).map(({ y }) => y);
    expect(ys).toEqual([...ys].sort((a, b) => a - b));
  });

  it('shorten a name too long for the image', () => {
    const context = new Recorder();
    const name = 'an-organization-with-a-long-name/and-a-repository-with-a-longer-one-still';
    paint(context as unknown as Context, { ...PICTURE, name });
    const drawn = context.texts[2];
    expect(drawn.text).not.toBe(name);
    expect(drawn.text.endsWith('…')).toBe(true);
    expect(width(drawn.text, drawn.font)).toBeLessThanOrEqual(WIDTH - 2 * 96);
  });

  it('are drawn in the browser, and given as PNG', async () => {
    const canvas = document.createElement('canvas');
    const context = new Recorder();
    vi.spyOn(canvas, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D);
    vi.spyOn(canvas, 'toBlob').mockImplementation((callback, type) =>
      callback(new Blob(['png'], { type })),
    );
    const blob = await draw(canvas, PICTURE);
    expect(blob.type).toBe('image/png');
    expect([canvas.width, canvas.height]).toEqual([WIDTH, HEIGHT]);
    expect(context.texts.map(({ text }) => text)).toContain('Week of Mar 1, 2026');
    vi.restoreAllMocks();
  });
});
