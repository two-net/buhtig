import { HttpRequest, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import type { MockInstance } from 'vitest';
import { routes } from '../app.routes';
import {
  KEEP_EXPLORING,
  NOT_FOUND_OR_PRIVATE,
  SHARE,
  comparisonCardAlt,
  shareHeading,
  userAccount,
} from '../dashboard/messages';
import { Clock } from '../format/clock';
import { Announcer } from '../live/announcer';
import { PUBLIC_ONLY, hiddenCount } from '../organization/messages';
import {
  SWAP,
  activityComparison,
  comparisonIncomplete,
  comparisonLoaded,
  lastPushComparison,
  sameResource,
} from './messages';
import { alignWeeks } from './compare';

describe('Comparisons (FR-COMP-01)', () => {
  const now = new Date('2026-10-22T12:04:30Z').getTime();
  let harness: RouterTestingHarness;
  let http: HttpTestingController;
  let router: Router;
  let navigateByUrl: MockInstance<Router['navigateByUrl']>;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes, withComponentInputBinding()),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: Clock, useValue: { now: signal(now) } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    navigateByUrl = vi.spyOn(router, 'navigateByUrl');
    harness = await RouterTestingHarness.create();
  });

  afterEach(() => {
    // Who is viewing is the header's business; what a user's account offers is UserAccount's.
    http.match('/-/api/session');
    http.match('/-/api/shortcuts');
    http.match((request) => request.url.startsWith('/-/api/users/'));
    http.match((request) => request.url.startsWith('/-/api/u/'));
    http.match(isPart);
    http.verify();
  });

  const page = () => harness.routeNativeElement!;
  const main = () => page().querySelector('main')!;
  const sides = () => [...page().querySelectorAll('app-compare-side')];
  /** Where the comparison moved itself to, in place of the URL it was at. */
  const moves = () =>
    navigateByUrl.mock.calls.filter(([, extras]) => extras?.replaceUrl).map(([url]) => `${url}`);
  /** Whether `request` is for a part of a repository or an organization, such as its stats. */
  const isPart = (request: HttpRequest<unknown>) =>
    request.method === 'GET' &&
    /^\/-\/api\/(repositories\/[^/]+|organizations)\/[^/]+\/[^/]+$/.test(request.url);
  /** The text that `element` shows, in one line, without the tooltips that hover and focus show. */
  function text(element: Element | null | undefined): string | undefined {
    if (!element) {
      return undefined;
    }
    const copy = element.cloneNode(true) as Element;
    copy.querySelectorAll('[role="tooltip"], .sr').forEach((hidden) => hidden.remove());
    return copy.textContent?.replace(/\s+/g, ' ').trim();
  }

  /** What the server says of each repository for its head. */
  const HEADS: Record<string, object> = {
    'acme/widget': {
      name: 'acme/widget',
      fetched_at: '2026-10-22T12:00:00.000Z',
      description: 'Widgets for everyone',
      visibility: 'public',
    },
    'other/gadget': {
      name: 'other/gadget',
      fetched_at: '2026-10-22T11:00:00.000Z',
      visibility: 'private',
    },
  };

  /** What the server says of each part of each repository. */
  const PARTS: Record<string, Record<string, object>> = {
    'acme/widget': {
      stats: {
        stars: 12_345,
        forks: 20,
        watchers: 3,
        open_issues: 12,
        open_pull_requests: 3,
        latest_release: {
          tag: 'v2.1.0',
          published_at: '2026-10-01T00:00:00Z',
          url: 'https://github.com/acme/widget/releases/tag/v2.1.0',
        },
      },
      'commit-activity': {
        weeks: [
          { week: '2026-10-04', commits: 4 },
          { week: '2026-10-11', commits: 42 },
        ],
      },
      languages: {
        languages: [
          { name: 'Rust', bytes: 900 },
          { name: 'Go', bytes: 50 },
        ],
        other: 50,
      },
    },
    'other/gadget': {
      stats: {
        stars: 345,
        forks: 20,
        watchers: 1,
        open_issues: 0,
        open_pull_requests: 1,
        latest_release: null,
      },
      'commit-activity': {
        weeks: [
          { week: '2026-10-11', commits: 10 },
          { week: '2026-10-18', commits: 0 },
        ],
      },
      languages: {
        languages: [
          { name: 'TypeScript', bytes: 300 },
          { name: 'Rust', bytes: 100 },
        ],
        other: 0,
      },
    },
  };

  /** Answers the question about the head of `name` with `answer`, as the server does. */
  async function head(name: string, answer: object | null, status = 200): Promise<void> {
    const kind = name.includes('/') ? 'repositories' : 'organizations';
    http.expectOne(`/-/api/${kind}/${name}`).flush(answer, { status, statusText: `${status}` });
    await harness.fixture.whenStable();
  }

  /** Answers each part asked for since, from `parts` by its URL's names, and says which. */
  async function answerParts(
    parts: Record<string, Record<string, object>> = PARTS,
  ): Promise<string[]> {
    const answered = http.match(isPart).map((request) => {
      const segments = request.request.url.split('/');
      const part = segments.pop()!;
      const name = segments.slice(4).join('/');
      request.flush(parts[name][part]);
      return `${name} ${part}`;
    });
    await harness.fixture.whenStable();
    return answered.sort();
  }

  async function open(url: string): Promise<void> {
    await harness.navigateByUrl(url);
    await harness.fixture.whenStable();
  }

  /** Opens the comparison's Share dialog, and gives the card it offers, if any (FR-SHARE-15). */
  async function share(): Promise<HTMLImageElement | null> {
    [...page().querySelectorAll<HTMLButtonElement>('.cmp-top button')]
      .find((button) => button.textContent?.trim() === SHARE)!
      .click();
    await harness.fixture.whenStable();
    return page().querySelector<HTMLImageElement>('.share-card img');
  }

  /** What the server says of `other/gadget`'s head once it is public. */
  const PUBLIC_GADGET = { ...HEADS['other/gadget'], visibility: 'public' };

  describe('of repositories (FR-COMP-04)', () => {
    it('loads both sides as their dashboards do, all at once, from the same places (FR-COMP-08)', async () => {
      await open('/-/compare/acme/widget...other/gadget');
      expect(main().getAttribute('aria-busy')).toBe('true');
      await head('acme/widget', HEADS['acme/widget']);
      await head('other/gadget', HEADS['other/gadget']);
      expect(main().getAttribute('aria-busy')).toBe('false');
      expect(await answerParts()).toEqual([
        'acme/widget commit-activity',
        'acme/widget languages',
        'acme/widget stats',
        'other/gadget commit-activity',
        'other/gadget languages',
        'other/gadget stats',
      ]);
      // Neither is in a signed-in user's history (FR-PERS-01).
      http.expectNone((request) => request.method === 'POST');
    });

    it('names both sides, each marked by its line, linked to its dashboard (FR-COMP-03)', async () => {
      await open('/-/compare/acme/widget...other/gadget');
      await head('acme/widget', HEADS['acme/widget']);
      await head('other/gadget', HEADS['other/gadget']);
      expect(text(page().querySelector('h1'))).toBe('acme/widget vs other/gadget');
      expect(page().querySelectorAll('h1')).toHaveLength(1);
      expect(
        sides().map((side) => [
          side.querySelector('section')?.getAttribute('aria-label'),
          side.querySelector('h2 a')?.getAttribute('href'),
          side.querySelector('app-side-key line')?.classList.contains('dashed'),
          text(side.querySelector('.label')),
          text(side.querySelector('.freshness')),
        ]),
      ).toEqual([
        ['First side: acme/widget', '/acme/widget', false, 'Public', 'Updated 4 minutes ago'],
        ['Second side: other/gadget', '/other/gadget', true, 'Private', 'Updated 1 hour ago'],
      ]);
      expect(text(sides()[0].querySelector('.cmp-desc'))).toBe('Widgets for everyone');
      const swap = [...page().querySelectorAll('a')].find((a) => text(a) === SWAP);
      expect(swap?.getAttribute('href')).toBe('/-/compare/other/gadget...acme/widget');
    });

    it('pairs their figures, with how far apart they are, and calls neither better (FR-COMP-06)', async () => {
      await open('/-/compare/acme/widget...other/gadget');
      await head('acme/widget', HEADS['acme/widget']);
      await head('other/gadget', HEADS['other/gadget']);
      expect(page().querySelector('app-pair-cards')).toBeNull();
      await answerParts();
      const pairs = [...page().querySelectorAll('.pair')].map((pair) => [
        text(pair.querySelector('dt')),
        ...[...pair.querySelectorAll('.pair-val')].map(text),
        text(pair.querySelector('.pair-diff')),
      ]);
      expect(pairs).toEqual([
        ['Stars', 'acme/widget: 12.3K', 'other/gadget: 345', 'Difference 12K'],
        ['Forks', 'acme/widget: 20', 'other/gadget: 20', 'Same'],
        ['Watching', 'acme/widget: 3', 'other/gadget: 1', 'Difference 2'],
        ['Open issues', 'acme/widget: 12', 'other/gadget: 0', 'Difference 12'],
        ['Open pull requests', 'acme/widget: 3', 'other/gadget: 1', 'Difference 2'],
        [
          'Latest release',
          'acme/widget: v2.1.0 3 weeks ago',
          'other/gadget: None No releases yet',
          undefined,
        ],
      ]);
      expect(page().querySelector('.pairs')!.classList).not.toContain('four');
      expect(page().querySelector('.pair a')?.getAttribute('href')).toBe(
        'https://github.com/acme/widget/releases/tag/v2.1.0',
      );
      expect(main().textContent).not.toMatch(/better|winner|leads|ahead/i);
    });

    it('shows both commit activities on one chart, said and tabled for both (NFR-UX-04)', async () => {
      await open('/-/compare/acme/widget...other/gadget');
      await head('acme/widget', HEADS['acme/widget']);
      await head('other/gadget', HEADS['other/gadget']);
      await answerParts();
      const widget = [...page().querySelectorAll('app-widget')].find((w) =>
        text(w.querySelector('h2'))?.startsWith('Commit activity'),
      )!;
      const summary = activityComparison(
        { name: 'acme/widget', total: 46 },
        { name: 'other/gadget', total: 10 },
      );
      expect(widget.querySelector('.plot')?.getAttribute('aria-label')).toContain(summary);
      expect(widget.querySelectorAll('polyline.dashed').length).toBeGreaterThan(0);
      expect([...widget.querySelectorAll('.line-legend li')].map(text)).toEqual([
        'acme/widget',
        'other/gadget',
      ]);
    });

    it("shows each side's languages, a language in the same color on both", async () => {
      await open('/-/compare/acme/widget...other/gadget');
      await head('acme/widget', HEADS['acme/widget']);
      await head('other/gadget', HEADS['other/gadget']);
      await answerParts();
      const bars = [...page().querySelectorAll('.cmp-bars > div')];
      const legend = (bar: Element) =>
        [...bar.querySelectorAll('.legend li')].map((item) => [
          text(item.querySelector('.nm')),
          item.querySelector<HTMLElement>('.sw')?.style.background,
        ]);
      expect(bars.map((bar) => text(bar.querySelector('.sublabel')))).toEqual([
        'acme/widget',
        'other/gadget',
      ]);
      // Rust has the largest shares of both together, then TypeScript, then Go.
      expect(legend(bars[0])).toEqual([
        ['Rust', 'var(--s3)'],
        ['Go', 'var(--s5)'],
        ['Other', 'var(--s-other)'],
      ]);
      expect(legend(bars[1])).toEqual([
        ['TypeScript', 'var(--s4)'],
        ['Rust', 'var(--s3)'],
      ]);
    });
  });

  describe('of a side that cannot be shown (FR-COMP-07)', () => {
    it('shows nothing of one GitHub says is not there, and compares nothing', async () => {
      await open('/-/compare/acme/widget...owner/secret');
      await head('acme/widget', HEADS['acme/widget']);
      await head('owner/secret', null, 404);
      await answerParts({ ...PARTS, 'owner/secret': PARTS['other/gadget'] });
      // What the viewer can do about it depends on who they are.
      http.expectOne('/-/api/session').flush({ user: null });
      await harness.fixture.whenStable();
      expect(text(sides()[1].querySelector('h2'))).toBe(NOT_FOUND_OR_PRIVATE);
      expect(text(sides()[1])).toContain('Sign in');
      expect(sides()[1].querySelector('.cmp-head, .label, .freshness')).toBeNull();
      // Still one heading of the page, and the other side as it is.
      expect(page().querySelectorAll('h1')).toHaveLength(1);
      expect(sides()[0].querySelector('h2 a')?.getAttribute('href')).toBe('/acme/widget');
      expect(page().querySelector('app-pair-cards, app-widget')).toBeNull();
    });

    it('says why a side could not be loaded, as when visitors may fetch no more (FR-DATA-10)', async () => {
      await open('/-/compare/acme/widget...other/gadget');
      await head('acme/widget', HEADS['acme/widget']);
      await head('other/gadget', null, 429);
      expect(text(sides()[1].querySelector('app-failure h2'))).toBe(KEEP_EXPLORING);
      expect(page().querySelector('app-pair-cards, app-widget')).toBeNull();
    });

    it('says when both sides turned out to be one, as when one was renamed into the other', async () => {
      await open('/-/compare/acme/old...acme/widget');
      await head('acme/old', { name: 'acme/widget' });
      await head('acme/widget', HEADS['acme/widget']);
      await harness.fixture.whenStable();
      expect(text(page().querySelector('.notice'))).toBe(sameResource('acme/widget'));
      expect(page().querySelector('app-pair-cards, app-widget')).toBeNull();
      expect(router.url).toBe('/-/compare/acme/old...acme/widget');
    });
  });

  describe('shared (FR-SHARE-15)', () => {
    it('offers the card of public repositories, under the names the page asked for', async () => {
      await open('/-/compare/ACME/Widget...Other/Gadget');
      await head('ACME/Widget', HEADS['acme/widget']);
      await head('Other/Gadget', PUBLIC_GADGET);
      await vi.waitFor(() => expect(router.url).toBe('/-/compare/acme/widget...other/gadget'));
      await answerParts({
        ...PARTS,
        'ACME/Widget': PARTS['acme/widget'],
        'Other/Gadget': PARTS['other/gadget'],
      });
      const card = await share();
      expect(text(page().querySelector('[role="dialog"] h2'))).toBe(
        shareHeading('acme/widget vs other/gadget'),
      );
      // Where the server cached both sides.
      expect(card?.getAttribute('src')).toBe(
        '/-/card/-/compare/ACME/Widget...Other/Gadget?theme=light',
      );
      expect(card?.alt).toBe(comparisonCardAlt('repository', 'acme/widget', 'other/gadget'));
    });

    it('offers the link alone while a side is private, or cannot be shown', async () => {
      await open('/-/compare/acme/widget...other/gadget');
      await head('acme/widget', HEADS['acme/widget']);
      await head('other/gadget', HEADS['other/gadget']);
      await answerParts();
      expect(await share()).toBeNull();
      expect(page().querySelector('[role="dialog"] input')).not.toBeNull();

      await open('/-/compare/acme/widget...owner/secret');
      await head('owner/secret', null, 404);
      await answerParts({ ...PARTS, 'owner/secret': PARTS['other/gadget'] });
      http.match('/-/api/session');
      expect(await share()).toBeNull();
    });
  });

  it('moves to the names as GitHub spells them, in place, asking nothing anew', async () => {
    await open('/-/compare/ACME/Widget...Other/Gadget');
    await head('ACME/Widget', HEADS['acme/widget']);
    await head('Other/Gadget', HEADS['other/gadget']);
    await vi.waitFor(() => expect(router.url).toBe('/-/compare/acme/widget...other/gadget'));
    await harness.fixture.whenStable();
    expect(moves().at(-1)).toBe('/-/compare/acme/widget...other/gadget');
    http.expectNone((request) => request.url.endsWith('/acme/widget'));
    http.expectNone((request) => request.url.endsWith('/other/gadget'));
  });

  it('tells assistive technology once, when both sides have settled', async () => {
    const announce = vi.spyOn(TestBed.inject(Announcer), 'announce');
    await open('/-/compare/acme/widget...other/gadget');
    await head('acme/widget', HEADS['acme/widget']);
    expect(announce).not.toHaveBeenCalled();
    await head('other/gadget', HEADS['other/gadget']);
    expect(announce).toHaveBeenCalledExactlyOnceWith(
      comparisonLoaded('acme/widget', 'other/gadget'),
    );

    // The same page, which knows acme/widget already.
    await open('/-/compare/acme/widget...owner/secret');
    await head('owner/secret', null, 404);
    expect(announce).toHaveBeenLastCalledWith(comparisonIncomplete('acme/widget', 'owner/secret'));
    expect(announce).toHaveBeenCalledTimes(2);
  });

  describe('of organizations (FR-COMP-05)', () => {
    const ORGS: Record<string, Record<string, object>> = {
      acme: {
        stats: {
          repositories: 20,
          private: 2,
          internal: 0,
          stars: 900,
          forks: 40,
          open_issues_and_pull_requests: 7,
          top_language: 'TypeScript',
          truncated: false,
        },
        'last-push': { last_7_days: 10, last_30_days: 0, last_12_months: 5, older: 5 },
      },
      other: {
        stats: {
          repositories: 4,
          private: 0,
          internal: 0,
          stars: 900,
          forks: 4,
          open_issues_and_pull_requests: 0,
          top_language: null,
          truncated: false,
        },
        'last-push': { last_7_days: 1, last_30_days: 0, last_12_months: 0, older: 3 },
      },
    };

    it('pairs their figures, and their repositories by last push as shares of each', async () => {
      await open('/-/compare/acme...other');
      await head('acme', { name: 'acme', fetched_at: '2026-10-22T12:00:00Z' });
      await head('other', { name: 'other', fetched_at: '2026-10-22T12:00:00Z' });
      expect(await answerParts(ORGS)).toEqual([
        'acme last-push',
        'acme stats',
        'other last-push',
        'other stats',
      ]);
      expect(text(page().querySelector('h1'))).toBe('acme vs other');
      expect(
        [...page().querySelectorAll('.pair')].map((pair) => [
          text(pair.querySelector('dt')),
          ...[...pair.querySelectorAll('.pair-val')].map(text),
          text(pair.querySelector('.pair-diff')),
        ]),
      ).toEqual([
        ['Repositories', `acme: 20 ${hiddenCount(2)}`, `other: 4 ${PUBLIC_ONLY}`, 'Difference 16'],
        ['Total stars', 'acme: 900', 'other: 900', 'Same'],
        ['Total forks', 'acme: 40', 'other: 4', 'Difference 36'],
        ['Top language', 'acme: TypeScript', 'other: None', undefined],
      ]);
      // Four figures fill four columns, or two, and leave no card alone on a row.
      expect(page().querySelector('.pairs')!.classList).toContain('four');
      const chart = page().querySelector('.pbars')!;
      expect(chart.getAttribute('aria-label')).toBe(
        lastPushComparison(
          {
            name: 'acme',
            lastPush: { last7Days: 10, last30Days: 0, last12Months: 5, older: 5 },
          },
          { name: 'other', lastPush: { last7Days: 1, last30Days: 0, last12Months: 0, older: 3 } },
        ),
      );
      expect(
        [...chart.querySelectorAll('.pbar-row')].map((row) => [
          text(row.querySelector('.pbar-lab')),
          ...[...row.querySelectorAll('.pbar b')].map(text),
        ]),
      ).toEqual([
        ['Last 7 days', '10 (50%)', '1 (25%)'],
        ['Last 30 days', '0 (0%)', '0 (0%)'],
        ['Last 12 months', '5 (25%)', '0 (0%)'],
        ['Older', '5 (25%)', '3 (75%)'],
      ]);
    });

    it('offers their card to share (FR-SHARE-15)', async () => {
      await open('/-/compare/acme...other');
      await head('acme', { name: 'acme', fetched_at: '2026-10-22T12:00:00Z' });
      await head('other', { name: 'other', fetched_at: '2026-10-22T12:00:00Z' });
      await answerParts(ORGS);
      const card = await share();
      expect(card?.getAttribute('src')).toBe('/-/card/-/compare/acme...other?theme=light');
      expect(card?.alt).toBe(comparisonCardAlt('organization', 'acme', 'other'));
    });

    it("says of a side that is a user's account that it is (FR-SRCH-06)", async () => {
      await open('/-/compare/acme...mona');
      await head('acme', { name: 'acme', fetched_at: '2026-10-22T12:00:00Z' });
      await head('mona', null, 404);
      http.expectOne('/-/api/accounts/mona').flush({ type: 'user', login: 'mona' });
      await harness.fixture.whenStable();
      expect(text(sides()[1].querySelector('h2'))).toBe(userAccount('mona'));
      expect(page().querySelector('app-pair-cards, app-widget')).toBeNull();
    });
  });
});

describe('alignWeeks', () => {
  const week = (day: string, commits: number) => ({ start: new Date(`${day}T00:00:00Z`), commits });

  it('puts each week in its place by when it starts, a week one side lacks a gap in its line', () => {
    const aligned = alignWeeks(
      [
        { weeks: [week('2026-10-04', 4), week('2026-10-11', 42)], total: 46 },
        { weeks: [week('2026-10-11', 10), week('2026-10-18', 0)], total: 10 },
      ],
      ['a/b', 'c/d'],
    );
    expect(aligned.starts.map((start) => start.toISOString().slice(0, 10))).toEqual([
      '2026-10-04',
      '2026-10-11',
      '2026-10-18',
    ]);
    expect(aligned.lines).toEqual([
      { name: 'a/b', values: [4, 42, undefined] },
      { name: 'c/d', values: [undefined, 10, 0] },
    ]);
  });

  it('takes a side without weeks as one without commits', () => {
    const aligned = alignWeeks(
      [
        { weeks: [week('2026-10-04', 4)], total: 4 },
        { weeks: [], total: 0 },
      ],
      ['a/b', 'c/d'],
    );
    expect(aligned.lines[1].values).toEqual([0]);
  });

  it('shows the last 52 weeks that either side has', () => {
    const weeks = Array.from({ length: 53 }, (_, index) => ({
      start: new Date(Date.UTC(2025, 0, 5 + 7 * index)),
      commits: index,
    }));
    const aligned = alignWeeks(
      [
        { weeks: weeks.slice(0, 52), total: 0 },
        { weeks: weeks.slice(1), total: 0 },
      ],
      ['a/b', 'c/d'],
    );
    expect(aligned.starts).toHaveLength(52);
    expect(aligned.lines[0].values.at(-1)).toBeUndefined();
    expect(aligned.lines[1].values[0]).toBe(1);
  });
});
