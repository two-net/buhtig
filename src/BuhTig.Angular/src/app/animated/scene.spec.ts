import {
  Gradient,
  GroupNode,
  PathNode,
  Unreadable,
  groupOf,
  lineLength,
  matrix,
  pathsOf,
  readScene,
} from './scene';

/**
 * A summary card in the glass theme as the server writes it with `?animate=1`, but for its paths'
 * data, cut short: what usvg makes of BuhTig's source, text as outlines.
 */
const CARD =
  '<svg role="img" aria-label="Summary card of acme/widget: 12,345 stars." width="1200" height="630" ' +
  'xmlns="http://www.w3.org/2000/svg"><title>Summary card of acme/widget: 12,345 stars.</title>' +
  '<style>#bt-v0 path{animation:bt-hide 700ms}</style>' +
  '<defs><linearGradient id="bt-bg" x1="0" y1="0" x2="0" y2="1" gradientUnits="userSpaceOnUse" ' +
  'gradientTransform="matrix(1200 0 0 630 0 0)"><stop offset="0" stop-color="#f5f8fc"/>' +
  '<stop offset="1" stop-color="#E1E9F5" stop-opacity="0.5"/></linearGradient></defs>' +
  '<path fill="url(#bt-bg)" stroke="none" d="M 0 0 L 1200 0 L 1200 630 L 0 630 Z"/>' +
  '<path fill="none" stroke="#c3d0e4" stroke-width="2" d="M 1 1 L 1199 1 L 1199 629 L 1 629 Z"/>' +
  '<g transform="matrix(1.375 0 0 1.375 64 46)"><path fill="#2b5fb4" stroke="none" ' +
  'd="M 32 16 C 32 24.84 24.84 32 16 32 Z"/><g transform="matrix(0.21 0 0 0.21 12 8.65)">' +
  '<path fill="none" stroke="#f5f8fc" stroke-width="16.5" stroke-linecap="round" ' +
  'stroke-linejoin="round" d="M 0 70 L 0 0 L 19.5 0 Z"/></g></g>' +
  '<g id="bt-f0-0"><g><path fill="#16233a" stroke="none" visibility="hidden" ' +
  'd="M 127.2 381.72 Q 127.2 386.32 126.24 389.6 Z"/></g></g>' +
  '<g id="bt-f1-0"><g><path fill="#16233a" stroke="none" visibility="hidden" ' +
  'd="M 128.16 389.88 L 124.44 389.8 Z"/></g></g>' +
  '<g id="bt-v0"><g><path fill="#16233a" stroke="none" d="M 121.64 396 L 116.6 396 Z"/></g></g>' +
  '<g id="bt-t0"><g><path fill="#16233a" stroke="none" d="M 700 396 L 710 396 Z"/></g></g>' +
  '<g id="bt-area"><path fill="#2a78d6" fill-opacity="0.16" stroke="none" ' +
  'd="M 64 554 L 64 554 L 85 541.5 L 106 529 L 106 554 Z"/></g>' +
  '<g id="bt-line"><path fill="none" stroke="#2a78d6" stroke-width="3" stroke-linecap="round" ' +
  'stroke-linejoin="round" d="M 64 554 L 67 550 L 70 554"/></g></svg>';

describe('reading a card to draw again (FR-SHARE-21)', () => {
  it('reads its size, its paths in order, and the ids of what moves', () => {
    const scene = readScene(CARD);
    expect([scene.width, scene.height]).toEqual([1200, 630]);
    expect([...scene.ids]).toEqual(['bt-f0-0', 'bt-f1-0', 'bt-v0', 'bt-t0', 'bt-area', 'bt-line']);
    const paths = pathsOf(scene.root);
    expect(paths).toHaveLength(10);
    // The title and the CSS are not drawn.
    expect(paths[0].d).toBe('M 0 0 L 1200 0 L 1200 630 L 0 630 Z');
  });

  it('reads how each path is filled and stroked, as SVG has it where it says nothing', () => {
    const [, border, mark, letter] = pathsOf(readScene(CARD).root);
    expect(border).toMatchObject({
      fill: undefined,
      stroke: '#c3d0e4',
      strokeWidth: 2,
      strokeOpacity: 1,
      lineCap: 'butt',
      lineJoin: 'miter',
      // SVG's, not a canvas's 10.
      miterLimit: 4,
      hidden: false,
    } satisfies Partial<PathNode>);
    expect(mark).toMatchObject({ fill: '#2b5fb4', stroke: undefined, fillOpacity: 1 });
    expect(letter).toMatchObject({ stroke: '#f5f8fc', lineCap: 'round', lineJoin: 'round' });
    const area = pathsOf(groupOf(readScene(CARD), 'bt-area')!)[0];
    expect(area.fillOpacity).toBe(0.16);
  });

  it('keeps the frames of a count-up hidden until they show', () => {
    const scene = readScene(CARD);
    expect(pathsOf(groupOf(scene, 'bt-f0-0')!).map((path) => path.hidden)).toEqual([true]);
    expect(pathsOf(groupOf(scene, 'bt-v0')!).map((path) => path.hidden)).toEqual([false]);
  });

  it('reads the transforms of groups', () => {
    const mark = readScene(CARD).root.children[2] as GroupNode;
    expect(mark.matrix).toEqual([1.375, 0, 0, 1.375, 64, 46]);
    expect((mark.children[1] as GroupNode).matrix).toEqual([0.21, 0, 0, 0.21, 12, 8.65]);
    expect(matrix('matrix(1,0,0,1,-3.5,2)')).toEqual([1, 0, 0, 1, -3.5, 2]);
  });

  it('reads a gradient across the card in the card’s own space', () => {
    const background = pathsOf(readScene(CARD).root)[0];
    expect(background.fill).toEqual({
      x1: 0,
      y1: 0,
      x2: 0,
      y2: 630,
      stops: [
        { offset: 0, color: '#f5f8fc' },
        { offset: 1, color: 'rgba(225, 233, 245, 0.5)' },
      ],
    } satisfies Gradient);
  });

  it('refuses what it does not draw, rather than draw it wrong', () => {
    const refused = [
      CARD.replace('<g id="bt-t0">', '<g id="bt-t0" clip-path="url(#c)">'),
      CARD.replace('<g id="bt-t0">', '<g id="bt-t0"><circle r="2"/>'),
      CARD.replace('matrix(1.375 0 0 1.375 64 46)', 'translate(64 46)'),
      CARD.replace('fill="url(#bt-bg)"', 'fill="url(#elsewhere)"'),
      CARD.replace('fill="#2b5fb4"', 'fill="steelblue"'),
      CARD.replace('M 0 70 L 0 0', 'M 0 70 A 1 1 0 0 1 0 0'),
      CARD.replace(
        'gradientTransform="matrix(1200 0 0 630 0 0)"',
        'gradientTransform="matrix(0 1 1 0 0 0)"',
      ),
      CARD.replace('width="1200"', 'width="1200" viewBox="0 0 600 315"'),
      CARD.replace('stroke-linejoin="round" d="M 0 70', 'stroke-linejoin="arcs" d="M 0 70'),
      '<html></html>',
      'not even XML',
    ];
    for (const svg of refused) {
      expect(() => readScene(svg), svg.slice(0, 80)).toThrow(Unreadable);
    }
    // A view box of its own size is no different.
    expect(() =>
      readScene(CARD.replace('width="1200"', 'width="1200" viewBox="0 0 1200 630"')),
    ).not.toThrow();
  });

  it('measures a line of straight segments, as a sparkline is', () => {
    expect(lineLength('M 0 0 L 3 4 L 3 10')).toBe(11);
    expect(lineLength('M 64 554 L 67 550 L 70 554')).toBe(10);
    expect(lineLength('')).toBe(0);
  });
});
