import { FACES, LIGHT, LIGHT_SERIES } from '../picture/canvas';
import { Palette } from './art';
import { FingerprintFigures } from './figures';
import { genome } from './genome';
import { artScene } from './art';
import { Composition, SIZES, compose, genomeScene } from './layouts';
import { GENOME_LABELS, PARTS, keyRows } from './messages';
import { approximateWidth } from './page';
import { Scene, Shape } from './scene';

const DAY = 24 * 60 * 60 * 1000;
const START = Date.UTC(2025, 11, 7);
const PALETTE: Palette = { colors: LIGHT, series: LIGHT_SERIES };

const FIGURES: FingerprintFigures = {
  weeks: Array.from({ length: 52 }, (_, index) => ({
    start: new Date(START + index * 7 * DAY),
    commits: index % 5 === 0 ? 0 : index,
  })),
  languages: {
    languages: [
      { name: 'Rust', bytes: 500 },
      { name: 'TypeScript', bytes: 300 },
      { name: 'Shell', bytes: 100 },
      { name: 'Dockerfile', bytes: 50 },
    ],
    other: 50,
    total: 1000,
  },
  hours: Array.from({ length: 24 }, (_, hour) => (hour >= 22 || hour < 3 ? 30 : 4)),
  contributors: 48,
  contributorCommits: [400, 200, 100, 50, 25, 10, 8, 6, 4, 2],
  releases: [new Date(START + 40 * 7 * DAY)],
  stars: 12_345,
  forks: 678,
  createdAt: new Date(Date.UTC(2019, 4, 1)),
};

/** A name as long as GitHub allows, nearly. */
const LONG = `${'o'.repeat(39)}/${'r'.repeat(100)}`;

function composition(name: string, figures = FIGURES): Composition {
  return {
    figures,
    name,
    address: `buhtig.example/${name}/fingerprint`,
    palette: PALETTE,
    faces: FACES,
    measure: approximateWidth,
    key: keyRows(figures, 5, 1),
  };
}

type Text = Extract<Shape, { kind: 'text' }>;

function texts(scene: Scene | Shape[]): Text[] {
  const shapes = Array.isArray(scene) ? scene : scene.shapes;
  return shapes.filter((shape): shape is Text => shape.kind === 'text');
}

/** Where `text` starts and ends across, as it is set by the measure the pictures use. */
function across(text: Text): [number, number] {
  const width = approximateWidth(
    text.text,
    `${text.font.weight} ${text.font.size}px ${text.font.family}`,
  );
  const start =
    text.align === 'start' ? text.x : text.align === 'end' ? text.x - width : text.x - width / 2;
  return [start, start + width];
}

describe("A fingerprint's pictures (FR-FING-06, Table 4-9)", () => {
  it('comes in five sizes, the poster of 16 × 24 inches at 300 dpi', () => {
    expect(SIZES.map(({ id, width, height }) => [id, width, height])).toEqual([
      ['readme', 1280, 320],
      ['social', 1500, 500],
      ['phone', 1179, 2556],
      ['desktop', 3840, 2160],
      ['poster', 16 * 300, 24 * 300],
    ]);
  });

  for (const size of SIZES) {
    for (const name of ['acme/rocket', LONG]) {
      it(`keeps the ${size.id}'s text and shapes within it, of ${name.length > 20 ? 'a long name' : name}`, () => {
        const scene = compose(composition(name), size);
        expect([scene.width, scene.height]).toEqual([size.width, size.height]);
        expect(scene.background).toBe(LIGHT.bg);
        for (const text of texts(scene)) {
          const [from, to] = across(text);
          expect(from, text.text).toBeGreaterThanOrEqual(0);
          expect(to, text.text).toBeLessThanOrEqual(size.width);
          expect(text.y - text.font.size, text.text).toBeGreaterThanOrEqual(0);
          expect(text.y, text.text).toBeLessThanOrEqual(size.height);
        }
        for (const shape of scene.shapes) {
          if (shape.kind === 'lines') {
            for (const [x, y] of shape.lines.flat()) {
              expect(x).toBeGreaterThanOrEqual(0);
              expect(x).toBeLessThanOrEqual(size.width);
              expect(y).toBeGreaterThanOrEqual(0);
              expect(y).toBeLessThanOrEqual(size.height);
            }
          } else if (shape.kind === 'rect') {
            expect(shape.x + shape.width).toBeLessThanOrEqual(size.width + 0.001);
            expect(shape.y + shape.height).toBeLessThanOrEqual(size.height + 0.001);
          }
        }
      });
    }
  }

  it('says where each is from, and whose it is', () => {
    for (const size of SIZES) {
      const said = texts(compose(composition('acme/rocket'), size)).map((text) => text.text);
      expect(said).toContain('buhtig.example/acme/rocket/fingerprint');
      expect(said).toContain('acme/rocket');
    }
  });

  it('cuts a name too long short with an ellipsis', () => {
    const banner = texts(compose(composition(LONG), SIZES[0]));
    expect(banner.some((text) => text.text.startsWith('ooo') && text.text.endsWith('…'))).toBe(
      true,
    );
  });

  it('puts the genome on banners and the poster, and the key in words on the poster alone', () => {
    const said = (id: string) =>
      texts(
        compose(
          composition('acme/rocket'),
          SIZES.find((size) => size.id === id)!,
        ),
      ).map((text) => text.text);
    for (const id of ['readme', 'social', 'poster']) {
      expect(said(id)).toEqual(expect.arrayContaining(Object.values(GENOME_LABELS)));
      expect(said(id)).toContain('12.3K stars · 678 forks · since 2019');
    }
    for (const id of ['phone', 'desktop']) {
      expect(said(id)).not.toContain(GENOME_LABELS.languages);
    }
    expect(said('poster')).toEqual(expect.arrayContaining(Object.values(PARTS)));
    expect(said('readme')).not.toContain(PARTS.rings);
  });

  it('shows the fingerprint alone on a square, and the genome alone', () => {
    const art = artScene(FIGURES, PALETTE, 720);
    expect([art.width, art.height]).toEqual([720, 720]);
    expect(texts(art)).toEqual([]);
    const band = genomeScene(composition('acme/rocket'), 960, 216);
    expect(texts(band).map((text) => text.text)).toEqual(
      expect.arrayContaining(Object.values(GENOME_LABELS)),
    );
  });
});

describe("A fingerprint's genome (FR-FING-04)", () => {
  const box = { x: 10, y: 20, width: 900, height: 180 };

  it('labels each row, and says what it shows in words, naming no one', () => {
    const shapes = genome(FIGURES, PALETTE, FACES, approximateWidth, box);
    const said = texts(shapes).map((text) => text.text);
    expect(said).toEqual([
      GENOME_LABELS.languages,
      expect.stringMatching(/^Rust 50% · TypeScript 30% · 3 more$/),
      GENOME_LABELS.weeks,
      expect.stringMatching(/^1,\d{3} commits · busiest week 51$/),
      GENOME_LABELS.contributors,
      '48 contributors · top 10 by commits',
    ]);
  });

  it('draws a bar of each language in its share, a bar a week, and a bar of each top contributor', () => {
    const rects = genome(FIGURES, PALETTE, FACES, approximateWidth, box).filter(
      (shape) => shape.kind === 'rect',
    );
    // 4 languages and Other, 52 weeks, and 10 contributors.
    expect(rects).toHaveLength(5 + 52 + 10);
    expect(rects[0].kind === 'rect' && rects[0].fill).toBe(LIGHT_SERIES.colors[0]);
    expect(rects[4].kind === 'rect' && rects[4].fill).toBe(LIGHT_SERIES.other);
    for (const rect of rects) {
      if (rect.kind === 'rect') {
        expect(rect.x).toBeGreaterThanOrEqual(box.x);
        expect(rect.x + rect.width).toBeLessThanOrEqual(box.x + box.width + 0.001);
        expect(rect.y).toBeGreaterThanOrEqual(box.y);
        expect(rect.y + rect.height).toBeLessThanOrEqual(box.y + box.height);
      }
    }
  });

  it('says what is not known, and draws a rule for it', () => {
    const shapes = genome(
      {
        ...FIGURES,
        languages: undefined,
        weeks: undefined,
        contributors: undefined,
        contributorCommits: undefined,
      },
      PALETTE,
      FACES,
      approximateWidth,
      box,
    );
    expect(texts(shapes).map((text) => text.text)).toEqual([
      GENOME_LABELS.languages,
      'Not known',
      GENOME_LABELS.weeks,
      'Not known',
      GENOME_LABELS.contributors,
      'Not known',
    ]);
    expect(shapes.filter((shape) => shape.kind === 'rect')).toHaveLength(3);
  });
});
