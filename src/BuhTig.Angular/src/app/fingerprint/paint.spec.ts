import { PathContext } from '../picture/canvas';
import { draw, paint } from './paint';
import { Scene } from './scene';

/** A canvas's context that records what is drawn. */
class Recorder {
  fillStyle: string | CanvasGradient | CanvasPattern = '';
  strokeStyle: string | CanvasGradient | CanvasPattern = '';
  lineWidth = 1;
  lineCap: CanvasLineCap = 'butt';
  lineJoin: CanvasLineJoin = 'miter';
  font = '';
  textAlign: CanvasTextAlign = 'start';
  textBaseline: CanvasTextBaseline = 'alphabetic';
  readonly calls: string[] = [];
  readonly texts: { text: string; font: string; align: CanvasTextAlign; fill: unknown }[] = [];
  readonly dashes: number[][] = [];

  fillRect(x: number, y: number, width: number, height: number): void {
    this.calls.push(`fillRect ${this.fillStyle} ${x} ${y} ${width} ${height}`);
  }
  beginPath(): void {
    this.calls.push('beginPath');
  }
  moveTo(x: number, y: number): void {
    this.calls.push(`moveTo ${x} ${y}`);
  }
  lineTo(x: number, y: number): void {
    this.calls.push(`lineTo ${x} ${y}`);
  }
  arc(x: number, y: number, r: number): void {
    this.calls.push(`arc ${x} ${y} ${r}`);
  }
  closePath(): void {
    this.calls.push('closePath');
  }
  stroke(): void {
    this.calls.push(`stroke ${this.strokeStyle} ${this.lineWidth}`);
  }
  fill(): void {
    this.calls.push(`fill ${this.fillStyle}`);
  }
  setLineDash(dash: number[]): void {
    this.dashes.push(dash);
  }
  fillText(text: string): void {
    this.texts.push({ text, font: this.font, align: this.textAlign, fill: this.fillStyle });
  }
  measureText(text: string): TextMetrics {
    return { width: text.length * 5 } as TextMetrics;
  }
  arcTo(): void {}
}

const SCENE: Scene = {
  width: 400,
  height: 200,
  background: '#ffffff',
  shapes: [
    { kind: 'rect', x: 1, y: 2, width: 3, height: 4, fill: '#2a78d6' },
    {
      kind: 'lines',
      lines: [
        [
          [0, 0],
          [10, 20],
        ],
        [
          [5, 5],
          [6, 6],
        ],
      ],
      stroke: '#eb6834',
      width: 1.5,
    },
    {
      kind: 'lines',
      lines: [
        [
          [1, 1],
          [2, 2],
        ],
      ],
      stroke: '#8e949c',
      width: 0.2,
      dash: [0.05, 3],
    },
    { kind: 'circle', x: 50, y: 60, r: 4, fill: '#1f2328', stroke: '#ffffff', strokeWidth: 1.6 },
    {
      kind: 'text',
      x: 200,
      y: 60,
      text: 'acme/rocket',
      font: { family: 'BuhTig Display', size: 30, weight: 800 },
      fill: '#1f2328',
      align: 'middle',
    },
    {
      kind: 'text',
      x: 390,
      y: 190,
      text: 'buhtig.example',
      font: { family: 'system-ui', size: 12, weight: 400 },
      fill: '#59636e',
      align: 'end',
    },
  ],
};

describe("A fingerprint's PNG (FR-FING-06)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('paints every shape of the scene, in order, as its SVG draws it', () => {
    const recorder = new Recorder();
    paint(recorder as unknown as PathContext, SCENE);
    expect(recorder.lineCap).toBe('round');
    expect(recorder.lineJoin).toBe('round');
    expect(recorder.calls).toEqual([
      'fillRect #ffffff 0 0 400 200',
      'fillRect #2a78d6 1 2 3 4',
      'beginPath',
      'moveTo 0 0',
      'lineTo 10 20',
      'moveTo 5 5',
      'lineTo 6 6',
      'stroke #eb6834 1.5',
      'beginPath',
      'moveTo 1 1',
      'lineTo 2 2',
      'stroke #8e949c 0.2',
      'beginPath',
      'arc 50 60 4',
      'closePath',
      'fill #1f2328',
      'stroke #ffffff 1.6',
    ]);
    expect(recorder.dashes).toEqual([[], [0.05, 3], []]);
    expect(recorder.texts).toEqual([
      { text: 'acme/rocket', font: '800 30px BuhTig Display', align: 'center', fill: '#1f2328' },
      { text: 'buhtig.example', font: '400 12px system-ui', align: 'right', fill: '#59636e' },
    ]);
  });

  it('draws at the size of the scene, in the browser, and gives it as PNG, sending it to no one', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const canvas = document.createElement('canvas');
    const recorder = new Recorder();
    vi.spyOn(canvas, 'getContext').mockReturnValue(recorder as unknown as CanvasRenderingContext2D);
    vi.spyOn(canvas, 'toBlob').mockImplementation((callback, type) =>
      callback(new Blob(['png'], { type })),
    );
    const blob = await draw(canvas, SCENE);
    expect(blob.type).toBe('image/png');
    expect([canvas.width, canvas.height]).toEqual([400, 200]);
    expect(recorder.texts.map((text) => text.text)).toEqual(['acme/rocket', 'buhtig.example']);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('fails where the browser cannot draw one so large', async () => {
    const canvas = document.createElement('canvas');
    vi.spyOn(canvas, 'getContext').mockReturnValue(
      new Recorder() as unknown as CanvasRenderingContext2D,
    );
    vi.spyOn(canvas, 'toBlob').mockImplementation((callback) => callback(null));
    await expect(draw(canvas, SCENE)).rejects.toThrow();
  });
});
