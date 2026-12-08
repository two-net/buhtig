// A card as the server draws it (FR-SHARE-04), read from its SVG, so that the browser can draw it
// again on a canvas, frame by frame, to make a video or a GIF of it (FR-SHARE-21). The server
// writes its text as outlines, in a little of SVG: groups, paths and a gradient, which is all this
// reads; anything else is an error, which the server's tests keep from happening
// (`cards_drawn_again_in_the_browser_keep_to_what_it_draws` in `src/BuhTig/src/card.rs`).

/** An affine matrix, as SVG's `matrix(a b c d e f)` and a canvas's `transform()` take it. */
export type Matrix = readonly [number, number, number, number, number, number];

/** A gradient along a line, from its first stop to its last, in the user space it fills. */
export interface Gradient {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  stops: readonly { offset: number; color: string }[];
}

/** What fills or strokes a path: a color, as CSS writes it, or a gradient. */
export type Paint = string | Gradient;

export interface PathNode {
  kind: 'path';
  /** The path's data, of absolute `M`, `L`, `Q`, `C` and `Z` alone. */
  d: string;
  fill?: Paint;
  fillOpacity: number;
  stroke?: Paint;
  strokeOpacity: number;
  strokeWidth: number;
  lineCap: CanvasLineCap;
  lineJoin: CanvasLineJoin;
  miterLimit: number;
  /** Whether it is hidden until shown, as a count-up's frames are. */
  hidden: boolean;
}

export interface GroupNode {
  kind: 'group';
  id?: string;
  matrix?: Matrix;
  opacity: number;
  children: readonly SceneNode[];
}

export type SceneNode = PathNode | GroupNode;

/** A card: its size, what it draws, in order, and the ids of the groups that move. */
export interface Scene {
  width: number;
  height: number;
  root: GroupNode;
  ids: ReadonlySet<string>;
}

/** The attributes that each element may have, as the server writes them. */
const ALLOWED: Readonly<Record<string, readonly string[]>> = {
  svg: ['width', 'height', 'viewBox', 'role', 'aria-label', 'xmlns'],
  title: [],
  style: [],
  defs: [],
  linearGradient: ['id', 'x1', 'y1', 'x2', 'y2', 'gradientUnits', 'gradientTransform'],
  stop: ['offset', 'stop-color', 'stop-opacity'],
  g: ['id', 'transform', 'opacity'],
  path: [
    'd',
    'fill',
    'fill-opacity',
    'stroke',
    'stroke-opacity',
    'stroke-width',
    'stroke-linecap',
    'stroke-linejoin',
    'stroke-miterlimit',
    'visibility',
  ],
};

const LINE_CAPS: readonly CanvasLineCap[] = ['butt', 'round', 'square'];
const LINE_JOINS: readonly CanvasLineJoin[] = ['miter', 'round', 'bevel'];

/** A card's SVG that this cannot draw, as one the server no longer writes so. */
export class Unreadable extends Error {
  override readonly name = 'Unreadable';
}

/** The scene of the SVG `text`, or an error if it has anything that this does not draw. */
export function readScene(text: string, parser: DOMParser = new DOMParser()): Scene {
  const document = parser.parseFromString(text, 'image/svg+xml');
  const svg = document.documentElement;
  if (svg.localName !== 'svg' || document.getElementsByTagName('parsererror').length > 0) {
    throw new Unreadable('not an SVG');
  }
  check(svg);
  const width = number(svg, 'width');
  const height = number(svg, 'height');
  const viewBox = svg.getAttribute('viewBox');
  if (
    viewBox !== null &&
    viewBox
      .trim()
      .split(/[\s,]+/)
      .map(Number)
      .join(' ') !== `0 0 ${width} ${height}`
  ) {
    throw new Unreadable(`a view box of its own: ${viewBox}`);
  }
  const gradients = new Map<string, Gradient>();
  for (const element of Array.from(svg.getElementsByTagName('linearGradient'))) {
    gradients.set(attribute(element, 'id'), gradient(element));
  }
  const ids = new Set<string>();
  const root: GroupNode = { kind: 'group', opacity: 1, children: children(svg, gradients, ids) };
  return { width, height, root, ids };
}

/** The paths and groups below `parent`, in the order they are drawn, and their ids. */
function children(
  parent: Element,
  gradients: Map<string, Gradient>,
  ids: Set<string>,
): SceneNode[] {
  const nodes: SceneNode[] = [];
  for (const element of Array.from(parent.children)) {
    check(element);
    switch (element.localName) {
      case 'g': {
        const id = element.getAttribute('id') ?? undefined;
        if (id !== undefined) {
          ids.add(id);
        }
        const transform = element.getAttribute('transform');
        nodes.push({
          kind: 'group',
          id,
          matrix: transform === null ? undefined : matrix(transform),
          opacity: optional(element, 'opacity', 1),
          children: children(element, gradients, ids),
        });
        break;
      }
      case 'path':
        nodes.push(path(element, gradients));
        break;
      // What is not drawn, or is read where it is used.
      case 'title':
      case 'style':
      case 'defs':
        break;
      default:
        throw new Unreadable(`<${element.localName}> where it is not drawn`);
    }
  }
  return nodes;
}

function path(element: Element, gradients: Map<string, Gradient>): PathNode {
  const d = attribute(element, 'd');
  if (!/^[MLQCZ0-9.\-\s]*$/.test(d)) {
    throw new Unreadable(`a path it cannot draw: ${d.slice(0, 40)}`);
  }
  const lineCap = element.getAttribute('stroke-linecap') ?? 'butt';
  const lineJoin = element.getAttribute('stroke-linejoin') ?? 'miter';
  if (!LINE_CAPS.includes(lineCap as CanvasLineCap)) {
    throw new Unreadable(`a line cap of ${lineCap}`);
  }
  if (!LINE_JOINS.includes(lineJoin as CanvasLineJoin)) {
    throw new Unreadable(`a line join of ${lineJoin}`);
  }
  const visibility = element.getAttribute('visibility') ?? 'visible';
  if (visibility !== 'visible' && visibility !== 'hidden') {
    throw new Unreadable(`a visibility of ${visibility}`);
  }
  return {
    kind: 'path',
    d,
    // SVG fills black where nothing says otherwise; the server always says.
    fill: paint(element.getAttribute('fill') ?? '#000000', gradients),
    fillOpacity: optional(element, 'fill-opacity', 1),
    stroke: paint(element.getAttribute('stroke') ?? 'none', gradients),
    strokeOpacity: optional(element, 'stroke-opacity', 1),
    strokeWidth: optional(element, 'stroke-width', 1),
    lineCap: lineCap as CanvasLineCap,
    lineJoin: lineJoin as CanvasLineJoin,
    // SVG's, which usvg leaves out, rather than a canvas's 10.
    miterLimit: optional(element, 'stroke-miterlimit', 4),
    hidden: visibility === 'hidden',
  };
}

/** What `value` fills or strokes with: nothing, a color, or a gradient that the card defines. */
function paint(value: string, gradients: Map<string, Gradient>): Paint | undefined {
  if (value === 'none') {
    return undefined;
  }
  const url = /^url\(#([^)]+)\)$/.exec(value);
  if (url !== null) {
    const gradient = gradients.get(url[1]);
    if (gradient === undefined) {
      throw new Unreadable(`no gradient ${url[1]}`);
    }
    return gradient;
  }
  return color(value);
}

/**
 * A gradient, along one axis, in user space, from its end points through its transform, which
 * usvg writes for a gradient across a shape's box.
 */
function gradient(element: Element): Gradient {
  check(element);
  if ((element.getAttribute('gradientUnits') ?? 'userSpaceOnUse') !== 'userSpaceOnUse') {
    throw new Unreadable('a gradient across its shape');
  }
  const [x1, y1, x2, y2] = ['x1', 'y1', 'x2', 'y2'].map((name) => number(element, name));
  const transform = element.getAttribute('gradientTransform');
  const [a, b, c, d, e, f] = transform === null ? [1, 0, 0, 1, 0, 0] : matrix(transform);
  if (b !== 0 || c !== 0) {
    throw new Unreadable('a gradient that turns');
  }
  const stops = Array.from(element.children).map((stop) => {
    check(stop);
    if (stop.localName !== 'stop') {
      throw new Unreadable(`<${stop.localName}> in a gradient`);
    }
    const opacity = optional(stop, 'stop-opacity', 1);
    const rgb = color(attribute(stop, 'stop-color'));
    return { offset: number(stop, 'offset'), color: opacity === 1 ? rgb : withAlpha(rgb, opacity) };
  });
  return { x1: a * x1 + e, y1: d * y1 + f, x2: a * x2 + e, y2: d * y2 + f, stops };
}

/** `matrix(a b c d e f)`, as usvg writes every transform. */
export function matrix(value: string): Matrix {
  const match = /^matrix\(([^)]*)\)$/.exec(value.trim());
  const numbers =
    match?.[1]
      .trim()
      .split(/[\s,]+/)
      .map(Number) ?? [];
  if (numbers.length !== 6 || numbers.some((n) => !Number.isFinite(n))) {
    throw new Unreadable(`a transform it cannot read: ${value}`);
  }
  return numbers as unknown as Matrix;
}

/** A color as the server writes it, `#rrggbb`. */
function color(value: string): string {
  if (!/^#[0-9a-fA-F]{6}$/.test(value)) {
    throw new Unreadable(`a color it cannot read: ${value}`);
  }
  return value.toLowerCase();
}

/** `#rrggbb` with an opacity, as CSS writes it. */
function withAlpha(rgb: string, alpha: number): string {
  const channel = (at: number) => parseInt(rgb.slice(at, at + 2), 16);
  return `rgba(${channel(1)}, ${channel(3)}, ${channel(5)}, ${alpha})`;
}

/** That `element` has no attribute that its kind may not have. */
function check(element: Element): void {
  const allowed = ALLOWED[element.localName];
  if (allowed === undefined) {
    throw new Unreadable(`<${element.localName}> where it is not drawn`);
  }
  for (const { name } of Array.from(element.attributes)) {
    if (!allowed.includes(name) && !name.startsWith('xmlns')) {
      throw new Unreadable(`<${element.localName} ${name}>, which it does not draw`);
    }
  }
}

function attribute(element: Element, name: string): string {
  const value = element.getAttribute(name);
  if (value === null) {
    throw new Unreadable(`<${element.localName}> without ${name}`);
  }
  return value;
}

function number(element: Element, name: string): number {
  const value = Number(attribute(element, name));
  if (!Number.isFinite(value)) {
    throw new Unreadable(`<${element.localName} ${name}> is not a number`);
  }
  return value;
}

function optional(element: Element, name: string, fallback: number): number {
  return element.hasAttribute(name) ? number(element, name) : fallback;
}

/** How long a path of straight lines is, from its `M` and `L` points, as a sparkline's is. */
export function lineLength(d: string): number {
  let length = 0;
  let at: [number, number] | undefined;
  for (const [, command, x, y] of d.matchAll(/([ML])\s*(-?[\d.]+)\s+(-?[\d.]+)/g)) {
    const point: [number, number] = [Number(x), Number(y)];
    if (command === 'L' && at !== undefined) {
      length += Math.hypot(point[0] - at[0], point[1] - at[1]);
    }
    at = point;
  }
  return length;
}

/** The paths below `node`, in order. */
export function pathsOf(node: SceneNode): PathNode[] {
  return node.kind === 'path' ? [node] : node.children.flatMap(pathsOf);
}

/** The group with `id` in `scene`, if it has one. */
export function groupOf(scene: Scene, id: string): GroupNode | undefined {
  const find = (node: SceneNode): GroupNode | undefined =>
    node.kind === 'path'
      ? undefined
      : node.id === id
        ? node
        : node.children.reduce<GroupNode | undefined>(
            (found, child) => found ?? find(child),
            undefined,
          );
  return find(scene.root);
}
