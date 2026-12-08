import { Scene, escapeXml, pathData, round, toSvg } from './scene';

const SCENE: Scene = {
  width: 1280,
  height: 320,
  background: '#ffffff',
  shapes: [
    { kind: 'rect', x: 1, y: 2.345, width: 30, height: 4, fill: '#2a78d6' },
    {
      kind: 'lines',
      lines: [
        [
          [0, 0],
          [10.004, 20.126],
        ],
        [[5, 5]],
        [],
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
      x: 320,
      y: 60,
      text: '<b>"Acme" & co\'s</b>/rocket',
      font: { family: "'BuhTig Display', sans-serif", size: 35.2, weight: 800 },
      fill: '#1f2328',
      align: 'start',
    },
  ],
};

describe("A fingerprint's SVG (FR-FING-06)", () => {
  it('writes each number to the hundredth of a pixel', () => {
    expect([round(1), round(2.345), round(10.004), round(-0.001), round(1 / 3)]).toEqual([
      '1',
      '2.35',
      '10',
      '0',
      '0.33',
    ]);
    expect(pathData(SCENE.shapes[1].kind === 'lines' ? SCENE.shapes[1].lines : [])).toBe(
      'M0 0L10 20.13M5 5',
    );
  });

  it('is an image with a title and its text alternative, the same for the same scene', () => {
    const svg = toSvg(SCENE, 'Fingerprint of acme/rocket', 'Drawn from its figures.');
    expect(svg).toBe(
      toSvg(structuredClone(SCENE), 'Fingerprint of acme/rocket', 'Drawn from its figures.'),
    );
    const document = new DOMParser().parseFromString(svg, 'image/svg+xml');
    const root = document.documentElement;
    expect(root.querySelector('parsererror')).toBeNull();
    expect(root.getAttribute('width')).toBe('1280');
    expect(root.getAttribute('height')).toBe('320');
    expect(root.getAttribute('viewBox')).toBe('0 0 1280 320');
    expect(root.getAttribute('role')).toBe('img');
    expect(root.querySelector('title')?.textContent).toBe('Fingerprint of acme/rocket');
    expect(root.querySelector('desc')?.textContent).toBe('Drawn from its figures.');
  });

  it('draws every shape, in order, on its background', () => {
    const svg = toSvg(SCENE, 'x', 'y');
    const root = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement;
    expect([...root.children].map((element) => element.tagName)).toEqual([
      'title',
      'desc',
      'rect',
      'rect',
      'path',
      'path',
      'circle',
      'text',
    ]);
    const [background, rect] = root.querySelectorAll('rect');
    expect(background.getAttribute('fill')).toBe('#ffffff');
    expect(rect.getAttribute('y')).toBe('2.35');
    const [solid, dotted] = root.querySelectorAll('path');
    expect(solid.getAttribute('stroke-dasharray')).toBeNull();
    expect(dotted.getAttribute('stroke-dasharray')).toBe('0.05 3');
    expect(solid.getAttribute('stroke-linecap')).toBe('round');
    expect(root.querySelector('circle')?.getAttribute('stroke-width')).toBe('1.6');
  });

  it('escapes a name from GitHub as text, never markup (NFR-SEC-03)', () => {
    const svg = toSvg(SCENE, '<script>', '"quoted" & more');
    expect(svg).not.toContain('<b>');
    expect(svg).not.toContain('<script>');
    const root = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement;
    const text = root.querySelector('text');
    expect(text?.textContent).toBe('<b>"Acme" & co\'s</b>/rocket');
    expect(text?.getAttribute('font-family')).toBe("'BuhTig Display', sans-serif");
    expect(text?.getAttribute('text-anchor')).toBe('start');
    expect(root.querySelector('title')?.textContent).toBe('<script>');
    expect(escapeXml(`<&>"'`)).toBe('&lt;&amp;&gt;&quot;&apos;');
  });
});
