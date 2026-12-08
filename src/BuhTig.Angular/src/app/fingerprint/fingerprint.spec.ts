import { WritableSignal, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { RepositoryData } from '../dashboard/data';
import { SAMPLE_DATA } from '../dashboard/links';
import {
  CommitActivity,
  Contributors,
  Hours,
  Languages,
  Releases,
  Repository,
  Stats,
} from '../dashboard/resources';
import { Load } from '../widget/load';
import { HELD } from '../widget/messages';
import { RepositoryFingerprint } from './fingerprint';
import {
  KEY,
  LOADING_FIGURES,
  NO_DOWNLOADS,
  PARTS,
  PUBLIC_ONLY,
  SIZE_NAMES,
  TOO_LARGE,
} from './messages';
import { TEXT_MEASURE, approximateWidth } from './page';

const DAY = 24 * 60 * 60 * 1000;
const START = Date.UTC(2025, 11, 7);

const REPOSITORY: Repository = {
  name: 'acme/rocket',
  ownerAvatarUrl: undefined,
  description: undefined,
  visibility: 'public',
  archived: false,
  template: false,
  fork: false,
  parent: undefined,
  topics: [],
  license: undefined,
  defaultBranch: 'main',
  homepage: undefined,
  createdAt: new Date(Date.UTC(2019, 4, 1)),
  pushedAt: undefined,
};

const DATA = {
  stats: { stars: 1234, forks: 56 } as Stats,
  activity: {
    weeks: Array.from({ length: 52 }, (_, index) => ({
      start: new Date(START + index * 7 * DAY),
      commits: index % 4,
    })),
    total: 78,
  } satisfies CommitActivity,
  languages: {
    languages: [
      { name: 'Rust', bytes: 700 },
      { name: '<b>Odd</b>', bytes: 300 },
    ],
    other: 0,
    total: 1000,
  } satisfies Languages,
  contributors: {
    contributors: [{ login: 'alice', avatarUrl: undefined, url: undefined, commits: 9 }],
    tooLarge: false,
    count: 3,
  } satisfies Contributors,
  releases: { releases: [], count: 0 } satisfies Releases,
  hours: {
    hours: Array.from({ length: 7 }, () =>
      Array.from({ length: 24 }, (_, hour) => (hour === 14 ? 5 : 1)),
    ),
    commits: 203,
    peak: undefined,
    busiestDay: undefined,
    busiestHour: undefined,
    tooLarge: false,
  } satisfies Hours,
};

type Part = keyof typeof DATA;

function words(element: Element | null | undefined): string | undefined {
  return element?.textContent?.replace(/\s+/g, ' ').trim();
}

describe('RepositoryFingerprint (FR-FING-02 to FR-FING-06)', () => {
  const repository = signal<Repository | undefined>(undefined);
  const states = Object.fromEntries(
    Object.keys(DATA).map((part) => [part, signal<Load<never>>({ status: 'loading' })]),
  ) as Record<Part, WritableSignal<Load<never>>>;
  const asked: Record<string, number> = {};
  const retried: Record<string, number> = {};

  function configure(sample = false) {
    repository.set(undefined);
    for (const key of Object.keys(asked)) {
      delete asked[key];
      delete retried[key];
    }
    for (const state of Object.values(states)) {
      state.set({ status: 'loading' });
    }
    const loader = (part: string) => () => {
      asked[part] = (asked[part] ?? 0) + 1;
      return {
        state: states[(part === 'heldHours' ? 'hours' : part) as Part],
        retry: () => (retried[part] = (retried[part] ?? 0) + 1),
      };
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: SAMPLE_DATA, useValue: sample },
        { provide: TEXT_MEASURE, useValue: approximateWidth },
        {
          provide: RepositoryData,
          useValue: {
            name: signal('acme/rocket'),
            repository,
            ...Object.fromEntries(
              [
                'stats',
                'activity',
                'languages',
                'contributors',
                'releases',
                'hours',
                'heldHours',
                'issues',
                'highlights',
              ].map((part) => [part, loader(part)]),
            ),
          },
        },
      ],
    });
  }

  function settle() {
    repository.set(REPOSITORY);
    for (const [part, data] of Object.entries(DATA)) {
      states[part as Part].set({ status: 'ready', data: data as never });
    }
  }

  async function render() {
    const fixture = TestBed.createComponent(RepositoryFingerprint);
    await fixture.whenStable();
    return { fixture, element: fixture.nativeElement as HTMLElement };
  }

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('reads what the dashboard reads, and the punch card, as Highlights do (FR-FING-03)', async () => {
    configure();
    const { fixture } = await render();
    expect(Object.keys(asked)).toEqual([]);
    repository.set(REPOSITORY);
    await fixture.whenStable();
    expect(Object.keys(asked).sort()).toEqual(
      ['activity', 'contributors', 'hours', 'languages', 'releases', 'stats'].sort(),
    );
  });

  it('holds its place until every part has loaded or failed, so that the picture never changes as they come', async () => {
    configure();
    const { fixture, element } = await render();
    expect(element.querySelector('[role="status"]')?.textContent).toBe(LOADING_FIGURES);
    expect(element.querySelector('svg')).toBeNull();
    settle();
    states.hours.set({ status: 'computing' });
    await fixture.whenStable();
    expect(element.querySelector('svg')).toBeNull();
    states.hours.set({ status: 'ready', data: DATA.hours as never });
    await fixture.whenStable();
    expect(element.querySelector('[role="status"]')).toBeNull();
    expect(element.querySelector('.fp-picture svg')).not.toBeNull();
  });

  it('shows the picture with its figures in words as its text alternative, and its genome (FR-FING-04, FR-FING-05)', async () => {
    configure();
    const { fixture, element } = await render();
    settle();
    await fixture.whenStable();
    const picture = element.querySelector('.fp-picture svg');
    expect(picture?.getAttribute('role')).toBe('img');
    expect(picture?.getAttribute('aria-label')).toMatch(
      /^Fingerprint of acme\/rocket, drawn from its figures: 52 rings for 78 commits over 52 weeks; .*2 strands for 3 contributors\.$/,
    );
    expect(picture?.querySelectorAll('path').length).toBe(52 * 2);
    const genome = element.querySelector('.fp-genome svg');
    expect(genome?.getAttribute('aria-label')).toMatch(
      /^Genome of acme\/rocket: languages, Rust 70%/,
    );
    // A name from GitHub is text, never markup (NFR-SEC-03).
    expect(element.querySelector('.fp-genome b')).toBeNull();
    expect(element.querySelector('#fp-alt')).toHaveProperty(
      'value',
      picture?.getAttribute('aria-label'),
    );
  });

  it('says which figure shaped which part, as a table (FR-FING-03)', async () => {
    configure();
    const { fixture, element } = await render();
    settle();
    await fixture.whenStable();
    expect(words(element.querySelector('.fp-side h3:last-of-type'))).toBe(KEY);
    const rows = [...element.querySelectorAll('tbody tr')].map((row) =>
      words(row.querySelector('th')),
    );
    expect(rows).toEqual(Object.values(PARTS));
    expect(words(element.querySelector('tbody'))).toContain('3 contributors: 2 strands to a ring.');
  });

  it('downloads the size chosen as SVG, written in the browser and sent to no one (FR-FING-06)', async () => {
    configure();
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const blobs: Blob[] = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
      blobs.push(blob as Blob);
      return 'blob:x';
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const clicked: HTMLAnchorElement[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push(this);
    });
    const { fixture, element } = await render();
    settle();
    await fixture.whenStable();
    const sizes = [...element.querySelectorAll<HTMLInputElement>('.fp-sizes input')];
    expect(sizes.map((input) => words(input.parentElement))).toEqual([
      `${SIZE_NAMES.readme} 1,280 × 320`,
      `${SIZE_NAMES.social} 1,500 × 500`,
      `${SIZE_NAMES.phone} 1,179 × 2,556`,
      `${SIZE_NAMES.desktop} 3,840 × 2,160`,
      `${SIZE_NAMES.poster} 4,800 × 7,200`,
    ]);
    expect(sizes[0].checked).toBe(true);
    sizes[4].click();
    await fixture.whenStable();
    expect(element.querySelector('.fp-preview svg')?.getAttribute('viewBox')).toBe('0 0 4800 7200');
    // The preview is for the eye alone: the picture above says it in words.
    expect(element.querySelector('.fp-preview svg')?.getAttribute('aria-hidden')).toBe('true');

    const [, svg] = element.querySelectorAll<HTMLButtonElement>('.share-acts button');
    svg.click();
    expect(clicked.map((link) => link.download)).toEqual(['acme-rocket-fingerprint-poster.svg']);
    const written = await blobs[0].text();
    expect(blobs[0].type).toBe('image/svg+xml');
    expect(written).toContain('<title id="title">Fingerprint of acme/rocket</title>');
    expect(written).toContain('width="4800" height="7200"');
    expect(written).toContain('&lt;b&gt;Odd&lt;/b&gt;');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('downloads it as PNG, or says it cannot where the browser cannot draw one so large', async () => {
    configure();
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const clicked: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push(this.download);
    });
    // A context that takes whatever is drawn.
    const context = new Proxy(
      {},
      { get: (_, key) => (key === 'measureText' ? () => ({ width: 1 }) : () => {}) },
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      context as CanvasRenderingContext2D,
    );
    const toBlob = vi
      .spyOn(HTMLCanvasElement.prototype, 'toBlob')
      .mockImplementation((callback, type) => callback(new Blob(['png'], { type })));
    const { fixture, element } = await render();
    settle();
    await fixture.whenStable();
    const [png] = element.querySelectorAll<HTMLButtonElement>('.share-acts button');
    png.click();
    await fixture.whenStable();
    await vi.waitFor(() => expect(clicked).toEqual(['acme-rocket-fingerprint-readme.png']));
    expect(element.textContent).not.toContain(TOO_LARGE);

    toBlob.mockImplementation((callback) => callback(null));
    png.click();
    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(element.querySelector('.fp-note[role="alert"]')?.textContent).toBe(TOO_LARGE);
    });
    expect(clicked).toHaveLength(1);
  });

  it('offers no downloads of sample data, but draws it (FR-DEMO-05)', async () => {
    configure(true);
    const { fixture, element } = await render();
    settle();
    await fixture.whenStable();
    expect(element.querySelector('.fp-picture svg')).not.toBeNull();
    expect(element.querySelector('.fp-sizes')).toBeNull();
    expect(element.querySelector('.share-acts')).toBeNull();
    expect(element.textContent).toContain(NO_DOWNLOADS);
  });

  it('says why once every part has failed, and asks again for them', async () => {
    configure();
    const { fixture, element } = await render();
    repository.set(REPOSITORY);
    for (const state of Object.values(states)) {
      state.set({ status: 'error', failure: 'held' });
    }
    await fixture.whenStable();
    expect(words(element.querySelector('[role="alert"] span'))).toBe(HELD);
    expect(words(element.querySelector('[role="alert"] button'))).toBe('Try again');
    element.querySelector<HTMLButtonElement>('[role="alert"] button')?.click();
    expect(Object.keys(retried).sort()).toEqual(
      ['activity', 'contributors', 'hours', 'languages', 'releases', 'stats'].sort(),
    );
  });

  it('draws none of a repository that is not public (FR-FING-01)', async () => {
    configure();
    const { fixture, element } = await render();
    repository.set({ ...REPOSITORY, visibility: 'private' });
    await fixture.whenStable();
    expect(element.textContent).toContain(PUBLIC_ONLY);
    expect(element.querySelector('app-scene')).toBeNull();
    expect(Object.keys(asked)).toEqual([]);
  });
});
