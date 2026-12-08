import { Context, LIGHT, drawPng, fit, measurer, pageColors, rule, wrap } from './canvas';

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

describe('measurer', () => {
  it('measures text in the font given', () => {
    const context = {
      font: '',
      measureText: (text: string) => ({ width: text.length * (context.font === 'big' ? 2 : 1) }),
    };
    const measure = measurer(context as unknown as Context);
    expect(measure('abc', 'big')).toBe(6);
    expect(measure('abc', 'small')).toBe(3);
  });
});

describe('rule', () => {
  it('draws a line of the color given across the image', () => {
    const calls: unknown[][] = [];
    const context = {
      strokeStyle: '',
      lineWidth: 1,
      beginPath: () => calls.push(['begin']),
      moveTo: (x: number, y: number) => calls.push(['move', x, y]),
      lineTo: (x: number, y: number) => calls.push(['line', x, y]),
      stroke: () => calls.push(['stroke']),
    };
    rule(context as unknown as Context, '#d1d9e0', 64, 1016, 190);
    expect(context.strokeStyle).toBe('#d1d9e0');
    expect(calls).toEqual([['begin'], ['move', 64, 190], ['line', 1016, 190], ['stroke']]);
  });
});

describe('pageColors', () => {
  it("reads the page's colors, and falls back to the light theme's", () => {
    const style = {
      getPropertyValue: (name: string) => (name === '--bg' ? ' #0d1117 ' : ''),
    } as CSSStyleDeclaration;
    expect(pageColors(style)).toEqual({ ...LIGHT, bg: '#0d1117' });
  });
});

describe('drawPng', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('draws at the size asked, in the browser, and gives the image as PNG', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const canvas = document.createElement('canvas');
    const context = {} as CanvasRenderingContext2D;
    vi.spyOn(canvas, 'getContext').mockReturnValue(context);
    vi.spyOn(canvas, 'toBlob').mockImplementation((callback, type) =>
      callback(new Blob(['png'], { type })),
    );
    const paint = vi.fn();
    const blob = await drawPng(canvas, 1080, 1920, paint);
    expect(blob.type).toBe('image/png');
    expect([canvas.width, canvas.height]).toEqual([1080, 1920]);
    expect(paint).toHaveBeenCalledWith(context, expect.objectContaining({ bg: LIGHT.bg }), {
      display: expect.stringContaining('BuhTig Display'),
      ui: expect.any(String),
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('fails where the browser cannot draw, or make the image', async () => {
    const canvas = document.createElement('canvas');
    vi.spyOn(canvas, 'getContext').mockReturnValue(null);
    await expect(drawPng(canvas, 10, 10, vi.fn())).rejects.toThrow();
    const other = document.createElement('canvas');
    vi.spyOn(other, 'getContext').mockReturnValue({} as CanvasRenderingContext2D);
    vi.spyOn(other, 'toBlob').mockImplementation((callback) => callback(null));
    await expect(drawPng(other, 10, 10, vi.fn())).rejects.toThrow();
  });
});
