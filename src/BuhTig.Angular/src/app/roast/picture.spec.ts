import { pictureAlt } from './messages';
import { Context, HEIGHT, Picture, WIDTH, draw, fit, layout, paint, wrap } from './picture';

/** A canvas's context that records what is drawn, and sets each character half its size wide. */
class Recorder {
  fillStyle: string | CanvasGradient | CanvasPattern = '';
  strokeStyle: string | CanvasGradient | CanvasPattern = '';
  lineWidth = 1;
  font = '';
  textAlign: CanvasTextAlign = 'start';
  textBaseline: CanvasTextBaseline = 'alphabetic';
  readonly texts: { text: string; font: string; fill: string; x: number; y: number }[] = [];
  readonly fillRect = vi.fn();
  readonly beginPath = vi.fn();
  readonly moveTo = vi.fn();
  readonly lineTo = vi.fn();
  readonly arcTo = vi.fn();
  readonly closePath = vi.fn();
  readonly stroke = vi.fn();

  fillText(text: string, x: number, y: number): void {
    this.texts.push({ text, font: this.font, fill: String(this.fillStyle), x, y });
  }

  measureText(text: string): TextMetrics {
    return { width: width(text, this.font) } as TextMetrics;
  }
}

/** How wide `text` is in `font`, as the recorder sets it. */
function width(text: string, font: string): number {
  return text.length * Number(/(\d+)px/.exec(font)?.[1] ?? 10) * 0.5;
}

const PICTURE: Picture = {
  name: 'acme/rocket',
  tone: 'toast',
  lines: [
    'Closes what it opens: 92% of its issues are closed, 1,204 of 1,310.',
    'Says yes to help: 81% of its closed pull requests were merged, 340 of 420.',
  ],
  day: 'Dec 5, 2026',
  address: 'buhtig.example/acme/rocket',
};

describe('wrap', () => {
  const chars = (text: string) => text.length;

  it('breaks text between words, into rows no wider than asked', () => {
    expect(wrap('the backlog is  winning', 12, chars)).toEqual(['the backlog', 'is winning']);
    expect(wrap('short', 12, chars)).toEqual(['short']);
    expect(wrap('', 12, chars)).toEqual([]);
  });

  it('breaks a word too long for a row of its own', () => {
    expect(wrap('a supercalifragilistic word', 8, chars)).toEqual([
      'a',
      'supercal',
      'ifragili',
      'stic',
      'word',
    ]);
  });
});

describe('fit', () => {
  const chars = (text: string) => text.length;

  it('cuts text short with an ellipsis only if it must', () => {
    expect(fit('acme/rocket', 11, chars)).toBe('acme/rocket');
    expect(fit('acme/rocket', 8, chars)).toBe('acme/ro…');
  });
});

describe('layout (FR-ROAST-09)', () => {
  it('sets a few short lines at the largest size, in the middle of their room', () => {
    const placed = layout(['One line.'], width);
    expect(placed.size).toBe(40);
    expect(placed.lines).toHaveLength(1);
    expect(placed.lines[0].rows).toEqual(['One line.']);
    // Between the rules at 214 and 524.
    expect(placed.lines[0].y).toBeCloseTo((214 + 524) / 2);
  });

  it('sets long lines smaller until they fit, each row no wider than the room', () => {
    const long = Array<string>(3).fill('Lorem ipsum dolor sit amet, '.repeat(6).trim());
    const placed = layout(long, width);
    expect(placed.size).toBeLessThan(40);
    const font = `400 ${placed.size}px`;
    for (const { rows } of placed.lines) {
      for (const row of rows) {
        expect(width(row, font)).toBeLessThanOrEqual(1200 - 2 * 64 - 36);
      }
    }
    const ys = placed.lines.map((line) => line.y);
    expect(ys).toEqual([...ys].sort((a, b) => a - b));
    const last = placed.lines[placed.lines.length - 1];
    expect(last.y + (last.rows.length - 1) * placed.leading).toBeLessThan(524);
    // The words, all of them, in their order.
    expect(placed.lines.map(({ rows }) => rows.join(' '))).toEqual(long);
  });
});

describe('paint (FR-ROAST-09)', () => {
  it('draws the wordmark, the tone in words, the name, the lines and where they are from', () => {
    const context = new Recorder();
    paint(context as unknown as Context, PICTURE);
    const texts = context.texts.map(({ text }) => text);
    expect(texts.slice(0, 3)).toEqual(['BuhTig', 'Toast', 'acme/rocket']);
    expect(context.texts[0].font).toContain("'BuhTig Display'");
    expect(texts.filter((text) => text === '•')).toHaveLength(2);
    expect(texts.join(' ')).toContain('Closes what it opens: 92% of its issues are closed');
    expect(texts.slice(-2)).toEqual(['Roast or toast · Dec 5, 2026', 'buhtig.example/acme/rocket']);
    expect(context.fillRect).toHaveBeenCalledWith(0, 0, WIDTH, HEIGHT);
  });

  it('says Roast for a roast, and draws names from GitHub as text (NFR-SEC-03)', () => {
    const context = new Recorder();
    const name = '<img src=x onerror="alert(1)">';
    paint(context as unknown as Context, {
      ...PICTURE,
      tone: 'roast',
      lines: [`Speaks ${name}: 2 of its 4 repositories are written mostly in it.`],
    });
    const texts = context.texts.map(({ text }) => text);
    expect(texts[1]).toBe('Roast');
    expect(texts.join(' ')).toContain(name);
  });

  it('draws in the colors asked for', () => {
    const context = new Recorder();
    paint(context as unknown as Context, PICTURE, {
      bg: '#0d1117',
      fg: '#f0f6fc',
      muted: '#9198a1',
      accent: '#4493f8',
      border: '#3d444d',
    });
    const fills = new Set(context.texts.map(({ fill }) => fill));
    expect(fills).toEqual(new Set(['#f0f6fc', '#4493f8', '#9198a1']));
  });

  it('cuts a name too long for the image short, at its smallest size', () => {
    const context = new Recorder();
    paint(context as unknown as Context, {
      ...PICTURE,
      name: 'a'.repeat(39) + '/' + 'b'.repeat(100),
    });
    const name = context.texts[2];
    expect(name.text.endsWith('…')).toBe(true);
    expect(name.font).toContain('28px');
    expect(width(name.text, name.font)).toBeLessThanOrEqual(1200 - 2 * 64);
  });
});

describe('pictureAlt (FR-ROAST-09, NFR-UX-02)', () => {
  it('says all that the image shows', () => {
    expect(pictureAlt(PICTURE)).toBe(
      'Roast or toast of acme/rocket, in Toast, on Dec 5, 2026: ' +
        'Closes what it opens: 92% of its issues are closed, 1,204 of 1,310. ' +
        'Says yes to help: 81% of its closed pull requests were merged, 340 of 420. ' +
        'From BuhTig, at buhtig.example/acme/rocket.',
    );
  });
});

describe('draw (FR-ROAST-09)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('draws in the browser, and gives the image as PNG, asking no one for anything', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const context = new Recorder();
    const canvas = document.createElement('canvas');
    vi.spyOn(canvas, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D);
    const toBlob = vi
      .spyOn(canvas, 'toBlob')
      .mockImplementation((callback, type) => callback(new Blob(['png'], { type })));
    const blob = await draw(canvas, PICTURE);
    expect(blob.type).toBe('image/png');
    expect(toBlob).toHaveBeenCalledWith(expect.any(Function), 'image/png');
    expect([canvas.width, canvas.height]).toEqual([WIDTH, HEIGHT]);
    expect(context.texts.map(({ text }) => text)).toContain('acme/rocket');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('fails where the browser cannot draw', async () => {
    const canvas = document.createElement('canvas');
    vi.spyOn(canvas, 'getContext').mockReturnValue(null);
    await expect(draw(canvas, PICTURE)).rejects.toThrow();
  });
});
