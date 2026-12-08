import { Context, Painter } from './paint';
import { readScene } from './scene';
import { Looks } from './timeline';

/** What a recorder saw drawn: a fill or a stroke, of which path, in what state. */
interface Drawn {
  op: 'fill' | 'stroke' | 'image';
  d?: string;
  style?: unknown;
  alpha: number;
  dash?: number[];
  dashOffset?: number;
  miterLimit?: number;
  lineWidth?: number;
  /** The translation it was drawn at. */
  at: [number, number];
}

/** A canvas's 2D context that records what is drawn on it, and where. */
class Recorder {
  globalAlpha = 1;
  fillStyle: unknown = '';
  strokeStyle: unknown = '';
  lineWidth = 1;
  lineCap: CanvasLineCap = 'butt';
  lineJoin: CanvasLineJoin = 'miter';
  miterLimit = 10;
  lineDashOffset = 0;
  readonly drawn: Drawn[] = [];
  readonly canvas = { id: Symbol('canvas') } as unknown as HTMLCanvasElement;
  private dash: number[] = [];
  private matrix = [1, 0, 0, 1, 0, 0];
  private readonly stack: { matrix: number[]; alpha: number }[] = [];
  readonly clearRect = vi.fn();

  constructor(private readonly name = 'card') {}

  save(): void {
    this.stack.push({ matrix: [...this.matrix], alpha: this.globalAlpha });
  }
  restore(): void {
    const top = this.stack.pop()!;
    this.matrix = top.matrix;
    this.globalAlpha = top.alpha;
  }
  setTransform(a: number | DOMMatrix2DInit, b = 0, c = 0, d = 1, e = 0, f = 0): void {
    this.matrix = typeof a === 'number' ? [a, b, c, d, e, f] : [a.a!, a.b!, a.c!, a.d!, a.e!, a.f!];
  }
  getTransform(): DOMMatrix {
    const [a, b, c, d, e, f] = this.matrix;
    return { a, b, c, d, e, f } as DOMMatrix;
  }
  transform(a: number, b: number, c: number, d: number, e: number, f: number): void {
    const [a0, b0, c0, d0, e0, f0] = this.matrix;
    this.matrix = [
      a0 * a + c0 * b,
      b0 * a + d0 * b,
      a0 * c + c0 * d,
      b0 * c + d0 * d,
      a0 * e + c0 * f + e0,
      b0 * e + d0 * f + f0,
    ];
  }
  translate(x: number, y: number): void {
    this.transform(1, 0, 0, 1, x, y);
  }
  setLineDash(dash: number[]): void {
    this.dash = dash;
  }
  createLinearGradient(x1: number, y1: number, x2: number, y2: number): CanvasGradient {
    const stops: [number, string][] = [];
    return {
      line: [x1, y1, x2, y2],
      stops,
      addColorStop: (o: number, c: string) => stops.push([o, c]),
    } as unknown as CanvasGradient;
  }
  fill(path: Path2D): void {
    this.record('fill', path, this.fillStyle);
  }
  stroke(path: Path2D): void {
    this.record('stroke', path, this.strokeStyle);
  }
  drawImage(image: CanvasImageSource): void {
    this.drawn.push({
      op: 'image',
      style: image,
      alpha: this.globalAlpha,
      at: [this.matrix[4], this.matrix[5]],
    });
  }
  private record(op: 'fill' | 'stroke', path: Path2D, style: unknown): void {
    this.drawn.push({
      op,
      d: (path as unknown as { d: string }).d,
      style,
      alpha: this.globalAlpha,
      at: [this.matrix[4], this.matrix[5]],
      ...(op === 'stroke'
        ? {
            dash: [...this.dash],
            dashOffset: this.lineDashOffset,
            miterLimit: this.miterLimit,
            lineWidth: this.lineWidth,
          }
        : {}),
    });
  }
  toString(): string {
    return this.name;
  }
}

/** A stand-in for `Path2D`, which jsdom has not, that keeps its data. */
const makePath = (d: string) => ({ d }) as unknown as Path2D;

const SVG =
  '<svg width="100" height="50" xmlns="http://www.w3.org/2000/svg">' +
  '<path fill="#ffffff" stroke="none" d="M 0 0 L 100 0 L 100 50 Z"/>' +
  '<g id="bt-f0-0"><g><path fill="#111111" stroke="none" visibility="hidden" d="M 1 1 Z"/></g></g>' +
  '<g id="bt-v0"><path fill="#111111" stroke="none" d="M 2 2 Z"/></g>' +
  '<g id="bt-h0" transform="matrix(2 0 0 2 10 0)"><path fill="none" stroke="#222222" stroke-width="1.7" d="M 3 3 L 4 4"/>' +
  '<path fill="#333333" fill-opacity="0.5" stroke="none" d="M 5 5 Z"/></g>' +
  '<g id="bt-line"><path fill="none" stroke="#2a78d6" stroke-width="3" d="M 0 40 L 10 40"/></g></svg>';

describe('drawing a card as it looks at a moment (FR-SHARE-21)', () => {
  const scene = readScene(SVG);

  function paint(looks: Looks, layer?: Recorder): Recorder {
    const context = new Recorder();
    new Painter(scene, context as unknown as Context, layer as unknown as Context, makePath).paint(
      looks,
    );
    return context;
  }

  it('draws what is shown as the card has it, and not what is hidden', () => {
    const drawn = paint(new Map());
    expect(drawn.drawn.map((each) => [each.op, each.d])).toEqual([
      ['fill', 'M 0 0 L 100 0 L 100 50 Z'],
      ['fill', 'M 2 2 Z'],
      ['stroke', 'M 3 3 L 4 4'],
      ['fill', 'M 5 5 Z'],
      ['stroke', 'M 0 40 L 10 40'],
    ]);
    const [, , icon, faint, line] = drawn.drawn;
    // In the group's place, with SVG's miter limit, and its paths' own opacity.
    expect(icon).toMatchObject({
      at: [10, 0],
      miterLimit: 4,
      lineWidth: 1.7,
      style: '#222222',
      dash: [],
    });
    expect(faint.alpha).toBe(0.5);
    expect(line.at).toEqual([0, 0]);
  });

  it('shows the frame of a count-up while its value is hidden', () => {
    const looks: Looks = new Map([
      ['bt-f0-0', { visible: true }],
      ['bt-v0', { visible: false }],
    ]);
    expect(paint(looks).drawn.map((each) => each.d)).toContain('M 1 1 Z');
    expect(paint(looks).drawn.map((each) => each.d)).not.toContain('M 2 2 Z');
  });

  it('draws a line in part, dashed, and then whole again', () => {
    const looks: Looks = new Map([['bt-line', { dash: { length: 12, offset: 9 } }]]);
    const context = paint(looks);
    expect(context.drawn.at(-1)).toMatchObject({ op: 'stroke', dash: [12], dashOffset: 9 });
    // The dash is gone for what is drawn after it.
    expect(context.lineDashOffset).toBe(0);
  });

  it('lowers a group, and leaves out one wholly faded', () => {
    const lowered = paint(new Map([['bt-h0', { drop: 7 }]]));
    expect(lowered.drawn[2].at).toEqual([10, 7]);
    const gone = paint(new Map([['bt-h0', { opacity: 0 }]]));
    expect(gone.drawn.map((each) => each.d)).not.toContain('M 3 3 L 4 4');
  });

  it('fades a group as one, on a layer, as SVG does', () => {
    const layer = new Recorder('layer');
    const context = paint(new Map([['bt-h0', { opacity: 0.25 }]]), layer);
    // The group, whole, on the layer, cleared first, in the group's place.
    expect(layer.clearRect).toHaveBeenCalledWith(0, 0, 100, 50);
    expect(layer.drawn.map((each) => [each.d, each.alpha, each.at])).toEqual([
      ['M 3 3 L 4 4', 1, [10, 0]],
      ['M 5 5 Z', 0.5, [10, 0]],
    ]);
    // And then on the card, at its opacity, where the layer is.
    const image = context.drawn.find((each) => each.op === 'image');
    expect(image).toMatchObject({ style: layer.canvas, alpha: 0.25, at: [0, 0] });
  });

  it('fades each path of a group without a layer', () => {
    const context = paint(new Map([['bt-h0', { opacity: 0.25 }]]));
    expect(context.drawn.filter((each) => each.d === 'M 5 5 Z').map((each) => each.alpha)).toEqual([
      0.125,
    ]);
  });

  it('fills a gradient in the card’s space', () => {
    const glass = readScene(
      '<svg width="10" height="20" xmlns="http://www.w3.org/2000/svg"><defs>' +
        '<linearGradient id="g" x1="0" y1="0" x2="0" y2="1" gradientUnits="userSpaceOnUse" ' +
        'gradientTransform="matrix(10 0 0 20 0 0)"><stop offset="0" stop-color="#000000"/>' +
        '<stop offset="1" stop-color="#ffffff"/></linearGradient></defs>' +
        '<path fill="url(#g)" stroke="none" d="M 0 0 L 10 0 L 10 20 Z"/></svg>',
    );
    const context = new Recorder();
    new Painter(glass, context as unknown as Context, undefined, makePath).paint(new Map());
    expect(context.drawn[0].style).toMatchObject({
      line: [0, 0, 0, 20],
      stops: [
        [0, '#000000'],
        [1, '#ffffff'],
      ],
    });
  });

  it('makes each path once, however often it draws', () => {
    const make = vi.fn(makePath);
    const painter = new Painter(scene, new Recorder() as unknown as Context, undefined, make);
    painter.paint(new Map());
    painter.paint(new Map([['bt-f0-0', { visible: true }]]));
    expect(make).toHaveBeenCalledTimes(6);
  });
});
