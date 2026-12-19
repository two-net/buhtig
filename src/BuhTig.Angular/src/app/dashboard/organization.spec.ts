import { HttpRequest, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Location } from '@angular/common';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import type { MockInstance } from 'vitest';
import { routes } from '../app.routes';
import { Clock } from '../format/clock';
import { exactDay } from '../format/format';
import { RoastOrToast } from '../roast/tone';
import { Toasts } from '../toast/toasts';
import {
  NOT_FOUND_OR_PRIVATE,
  NO_SUCH_NAME,
  NO_USER_REPOSITORIES,
  OPEN_A_REPOSITORY,
  OPEN_ON_GITHUB,
  REFRESH,
  REFRESHED,
  SSO_REQUIRED,
  TRY_LATER,
  UNAVAILABLE,
  userAccount,
} from './messages';

describe('OrganizationDashboard', () => {
  const NOW = new Date('2026-10-22T12:00:00Z').getTime();
  let harness: RouterTestingHarness;
  let http: HttpTestingController;
  let router: Router;
  let navigate: MockInstance<Router['navigateByUrl']>;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes, withComponentInputBinding()),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: Clock, useValue: { now: signal(NOW) } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    harness = await RouterTestingHarness.create();
    navigate = vi.spyOn(router, 'navigateByUrl');
  });

  afterEach(() => {
    // Who is viewing is the header's own business, and what the parts of the organization show
    // and the rows' sparklines are the tabs' own, which these tests leave to them, as they leave
    // a signed-in user's pins and history to those that test them.
    http.match('/-/api/session');
    http.match('/-/api/shortcuts');
    http.match((request) => request.method === 'POST' && request.url.endsWith('/view'));
    http.match(isPart);
    http.match((request) => request.url.endsWith('/commit-activity'));
    // Whether a user published a profile is UserAccount's own business.
    http.match((request) => request.url.startsWith('/-/api/u/'));
    http.verify();
    localStorage.clear();
  });

  /** Whether `request` is for a part of an organization, such as `/-/api/organizations/org/stats`. */
  const isPart = (request: HttpRequest<unknown>) =>
    request.method === 'GET' && /^\/-\/api\/organizations\/[^/]+\/[^/]+$/.test(request.url);
  /** The parts of organizations asked for since last asked, as their URLs. */
  const parts = () => http.match(isPart).map((request) => request.request.url);

  /** All that the server says of `acme` for its head. */
  const ACME = {
    name: 'acme',
    fetched_at: '2026-10-22T11:58:00Z',
    avatar_url: 'https://avatars.githubusercontent.com/u/1?v=4',
    display_name: 'Acme Corp',
    description: 'We make everything',
    location: 'Springfield',
    website: 'https://acme.example/',
    created_at: '2015-03-01T10:00:00Z',
    verified: true,
  };
  /** What the server answers of each part of `acme`. */
  const PARTS: Record<string, object> = {
    stats: {
      repositories: 312,
      private: 0,
      internal: 0,
      stars: 900,
      forks: 40,
      open_issues_and_pull_requests: 7,
      top_language: 'TypeScript',
      truncated: false,
    },
    members: {
      count: 40,
      members: [{ login: 'mona', avatar_url: null, url: 'https://github.com/mona' }],
    },
    languages: {
      languages: [
        { name: 'TypeScript', repositories: 42 },
        { name: 'Rust', repositories: 7 },
      ],
      other: 3,
    },
    repositories: {
      repositories: [
        ['rocket', 'Rust'],
        ['widget', 'TypeScript'],
        ['gadget', 'Go'],
      ].map(([name, language]) => ({
        name,
        description: null,
        language,
        stars: 1,
        forks: 0,
        open_issues_and_pull_requests: 0,
        pushed_at: null,
        fork: false,
        archived: false,
        visibility: 'public',
      })),
    },
    'top-repositories': { repositories: [{ name: 'rocket', stars: 1 }] },
    'last-push': { last_7_days: 1, last_30_days: 1, last_12_months: 1, older: 0 },
    'created-per-year': { years: [{ year: 2020, repositories: 3 }] },
    highlights: {
      from: '2025-10-26',
      to: '2026-10-18',
      compared: 1,
      of: 1,
      truncated: false,
      commits: 4,
      active_repositories: 1,
      weeks: [{ week: '2026-10-18', commits: 4 }],
      busiest_week: { week: '2026-10-18', commits: 4 },
      most_active: [{ name: 'widget', visibility: 'public', commits: 4 }],
      fastest_growing: [{ name: 'widget', visibility: 'public', before: 0, after: 4 }],
      new_repositories: { count: 0, top: [] },
    },
  };

  const page = () => harness.routeNativeElement!;
  const main = () => page().querySelector('main')!;
  const heading = () => main().querySelector('h1')?.textContent?.trim();
  /** The text that `element` shows, without the tooltips that hover and focus show. */
  function shown(element: Element): string | undefined {
    const copy = element.cloneNode(true) as Element;
    copy.querySelectorAll('[role="tooltip"], .sr').forEach((hidden) => hidden.remove());
    return copy.textContent?.replace(/\s+/g, ' ').trim();
  }
  /** The tabs, as their labels, where they lead, whether current, and their counts. */
  const tabs = () =>
    [...page().querySelectorAll('.unav a')].map((tab) => [
      tab.querySelector('span')!.textContent?.trim(),
      tab.getAttribute('href'),
      tab.getAttribute('aria-current'),
      tab.querySelector('.counter') ? shown(tab.querySelector('.counter')!) : undefined,
    ]);
  const tab = (label: string) =>
    [...page().querySelectorAll<HTMLElement>('.unav a')].find(
      (tab) => tab.querySelector('span')!.textContent?.trim() === label,
    )!;
  /** The calls that moved the dashboard in place. */
  const moves = () =>
    navigate.mock.calls.filter(([, extras]) => extras?.replaceUrl).map(([url]) => url);

  /** Opens `url`, and answers what the server says of the organization `org` with `answer`. */
  async function open(url: string, org: string, answer: object = ACME): Promise<void> {
    await harness.navigateByUrl(url);
    http.expectOne(`/-/api/organizations/${org}`).flush(answer);
    await harness.fixture.whenStable();
  }

  /** Opens `url`, where the server says `status` of the organization `org`. */
  async function fail(url: string, org: string, status: number, body: object | null = null) {
    await harness.navigateByUrl(url);
    http.expectOne(`/-/api/organizations/${org}`).flush(body, { status, statusText: `${status}` });
    await harness.fixture.whenStable();
  }

  /** Answers each part of `org` asked for, with what `PARTS` says. */
  async function answerParts(org = 'acme'): Promise<string[]> {
    const asked = http.match(isPart);
    for (const request of asked) {
      const part = request.request.url.slice(`/-/api/organizations/${org}/`.length);
      request.flush(PARTS[part]);
    }
    await harness.fixture.whenStable();
    return asked.map((request) => request.request.url.split('/').pop()!);
  }

  async function session(user: object | null): Promise<void> {
    http.expectOne('/-/api/session').flush({ user, token: null });
    await harness.fixture.whenStable();
  }

  it('heads the dashboard with what the server says of the organization (FR-ORG-01)', async () => {
    await open('/acme', 'acme');
    await answerParts();
    const head = main().querySelector('app-organization-head')!;
    expect(heading()).toBe('Acme Corp');
    expect(head.querySelector('.label.success')!.textContent?.trim()).toBe('Verified');
    expect(head.querySelector('.oh-desc')!.textContent?.trim()).toBe('We make everything');
    expect(head.querySelector('img')!.getAttribute('src')).toBe(ACME.avatar_url);
    expect([...head.querySelectorAll('.rmeta > *')].map((item) => shown(item))).toEqual([
      '40 members',
      'Springfield',
      'acme.example',
      `On GitHub since ${exactDay(new Date(ACME.created_at))}`,
    ]);
    expect(head.querySelector('.rmeta a')!.getAttribute('href')).toBe('https://acme.example/');
    const github = [...head.querySelectorAll('a')].find(
      (link) => link.textContent?.trim() === OPEN_ON_GITHUB,
    )!;
    expect(github.getAttribute('href')).toBe('https://github.com/acme');
  });

  it("names an organization without a display name by its login, and leaves out what it doesn't say", async () => {
    await open('/acme', 'acme', { name: 'acme' });
    const head = main().querySelector('app-organization-head')!;
    expect(heading()).toBe('acme');
    expect(head.querySelector('.label, .oh-desc, img, .rmeta > *')).toBeNull();
  });

  it('stands a placeholder in for the head until the server says what it is', async () => {
    await harness.navigateByUrl('/acme');
    expect(main().getAttribute('aria-busy')).toBe('true');
    expect(main().querySelector('.orghead[aria-hidden="true"] .skel')).not.toBeNull();
    expect(main().querySelector('app-organization-head')).toBeNull();
    http.expectOne('/-/api/organizations/acme').flush(ACME);
    await harness.fixture.whenStable();
    expect(main().getAttribute('aria-busy')).toBe('false');
    expect(main().querySelector('.orghead[aria-hidden="true"]')).toBeNull();
  });

  it("has a header with the organization's crumb, and the search box filled in (UI-03)", async () => {
    await open('/acme', 'acme');
    const crumbs = [...page().querySelectorAll('nav[aria-label="Breadcrumb"] a')];
    expect(crumbs.map((crumb) => [crumb.textContent?.trim(), crumb.getAttribute('href')])).toEqual([
      ['acme', '/acme'],
    ]);
    expect(page().querySelector<HTMLInputElement>('header input')!.value).toBe('github.com/acme');
  });

  it('has tabs for its overview, highlights, repositories and people, with how many each has (FR-NAV-01)', async () => {
    await open('/acme', 'acme');
    expect(tabs()).toEqual([
      ['Overview', '/acme', 'page', undefined],
      ['Highlights', '/orgs/acme/insights', null, undefined],
      ['Repositories', '/orgs/acme/repositories', null, undefined],
      ['People', '/orgs/acme/people', null, undefined],
      ['Dependencies', '/orgs/acme/insights/dependencies', null, undefined],
      ['Universe', '/orgs/acme/universe', null, undefined],
    ]);
    expect(page().querySelector('.unav')!.getAttribute('aria-label')).toBe('Dashboard sections');
    await answerParts();
    expect(tabs()).toEqual([
      ['Overview', '/acme', 'page', undefined],
      ['Highlights', '/orgs/acme/insights', null, undefined],
      ['Repositories', '/orgs/acme/repositories', null, '312'],
      ['People', '/orgs/acme/people', null, '40'],
      ['Dependencies', '/orgs/acme/insights/dependencies', null, undefined],
      ['Universe', '/orgs/acme/universe', null, undefined],
    ]);
  });

  it('opens each tab at its own URL, as on GitHub (FR-NAV-02)', async () => {
    await open('/orgs/acme/people', 'acme');
    expect(tabs().map(([label, , current]) => [label, current])).toEqual([
      ['Overview', null],
      ['Highlights', null],
      ['Repositories', null],
      ['People', 'page'],
      ['Dependencies', null],
      ['Universe', null],
    ]);
    expect(main().querySelector('app-organization-people')).not.toBeNull();
    expect(main().querySelector('app-organization-overview')).toBeNull();

    await harness.navigateByUrl('/orgs/acme/repositories');
    expect(main().querySelector('app-organization-repositories-tab')).not.toBeNull();
    expect(tab('Repositories').getAttribute('aria-current')).toBe('page');

    await harness.navigateByUrl('/orgs/acme/insights');
    expect(main().querySelector('app-organization-highlights-tab')).not.toBeNull();
    expect(tab('Highlights').getAttribute('aria-current')).toBe('page');
  });

  it('loads Highlights only on their own tab, apart from the rest (FR-HIGH-08)', async () => {
    await harness.navigateByUrl('/orgs/acme/insights');
    expect(await answerParts()).toEqual(['stats', 'members', 'languages', 'highlights']);
    http.expectOne('/-/api/organizations/acme').flush(ACME);
    await harness.fixture.whenStable();
    expect(
      [...main().querySelectorAll('app-organization-most-active .hbar')].map((bar) =>
        bar.getAttribute('href'),
      ),
    ).toEqual(['/acme/widget']);

    tab('Overview').click();
    await vi.waitFor(() => expect(router.url).toBe('/acme'));
    await harness.fixture.whenStable();
    expect(parts()).not.toContain('/-/api/organizations/acme/highlights');
  });

  it('tells its Highlights as a story on a page of their own, asking for no more than they do (FR-HIGH-10)', async () => {
    await harness.navigateByUrl('/orgs/acme/insights/review');
    http.expectOne('/-/api/organizations/acme').flush(ACME);
    await harness.fixture.whenStable();
    await vi.waitFor(() => expect(page().querySelector('app-organization-review')).not.toBeNull());
    // What the Highlights tab asks for, and no more (FR-HIGH-14): theirs, and the tabs' counts.
    expect((await answerParts()).sort()).toEqual(['highlights', 'languages', 'members', 'stats']);
    expect(page().querySelector('app-header')).toBeNull();
    expect(page().querySelector('main#main app-story')).not.toBeNull();
    expect(page().querySelector('app-organization-overview')).toBeNull();
    expect(page().querySelector('.rv-close')?.getAttribute('href')).toBe('/orgs/acme/insights');
  });

  it('opens the story of Highlights it has loaded already, asking for them no more', async () => {
    await harness.navigateByUrl('/orgs/acme/insights');
    await answerParts();
    http.expectOne('/-/api/organizations/acme').flush(ACME);
    await harness.fixture.whenStable();
    expect(main().querySelector('.hl-play a')?.getAttribute('href')).toBe(
      '/orgs/acme/insights/review',
    );
    await harness.navigateByUrl('/orgs/acme/insights/review');
    await vi.waitFor(() => expect(page().querySelector('app-organization-review')).not.toBeNull());
    expect(parts()).toEqual([]);
    http.expectNone('/-/api/organizations/acme');
  });

  it("shares the card of the Highlights on their tab, and the dashboard's elsewhere (FR-SHARE-16)", async () => {
    /** The card that the Share dialog offers. */
    async function shared(): Promise<string | null | undefined> {
      [...page().querySelectorAll<HTMLButtonElement>('button')]
        .find((button) => button.textContent?.trim() === 'Share')!
        .click();
      await harness.fixture.whenStable();
      const card = page().querySelector('[role="dialog"] .share-card img')?.getAttribute('src');
      [...page().querySelectorAll<HTMLButtonElement>('[role="dialog"] button')]
        .find((button) => button.textContent?.trim() === 'Done')!
        .click();
      await harness.fixture.whenStable();
      return card;
    }

    await harness.navigateByUrl('/orgs/acme/insights');
    await answerParts();
    http.expectOne('/-/api/organizations/acme').flush(ACME);
    await harness.fixture.whenStable();
    expect(await shared()).toBe('/-/card/orgs/acme/insights?theme=light');

    tab('Overview').click();
    await vi.waitFor(() => expect(router.url).toBe('/acme'));
    await harness.fixture.whenStable();
    expect(await shared()).toBe('/-/card/acme?theme=light');
  });

  it("moves to GitHub's spelling of its name, on the same tab, in place (FR-NAV-04)", async () => {
    await open('/orgs/ACME/repositories', 'ACME');
    await vi.waitFor(() => expect(router.url).toBe('/orgs/acme/repositories'));
    expect(moves()).toEqual(['/orgs/acme/repositories']);
    await harness.fixture.whenStable();
    // The same organization, so nothing to ask again.
    http.expectNone('/-/api/organizations/acme');
    expect(tabs()[2][1]).toBe('/orgs/acme/repositories');
    expect(heading()).toBe('Acme Corp');
  });

  it("moves to GitHub's spelling of its name on the overview too", async () => {
    await open('/ACME', 'ACME');
    await vi.waitFor(() => expect(router.url).toBe('/acme'));
    expect(moves()).toEqual(['/acme']);
  });

  it('stays where it is when its name is spelled as GitHub spells it', async () => {
    await open('/acme', 'acme');
    // Another tab of the same organization, which it knows already.
    await harness.navigateByUrl('/orgs/acme/people');
    http.expectNone('/-/api/organizations/acme');
    expect(moves()).toEqual([]);
    expect(router.url).toBe('/orgs/acme/people');
  });

  describe("the Repositories tab's view in the URL (FR-NAV-07)", () => {
    /** The repositories listed, by name. */
    const names = () =>
      [...main().querySelectorAll('app-repository-row h3 a')].map((link) => link.textContent);

    /** Answers each part asked for, of whichever organization, with `repositories` as its list. */
    async function answerEach(repositories: object = PARTS['repositories']): Promise<void> {
      for (const request of http.match(isPart)) {
        const part = request.request.url.split('/').pop()!;
        request.flush(part === 'repositories' ? repositories : PARTS[part]);
      }
      await harness.fixture.whenStable();
    }

    it("opens a filtered GitHub link's view, and names it in BuhTig's words in its place", async () => {
      await open('/orgs/acme/repositories?q=lang%3Arust%20sort%3Astars', 'acme');
      await answerEach();
      await vi.waitFor(() =>
        expect(router.url).toBe('/orgs/acme/repositories?language=Rust&sort=stars'),
      );
      await harness.fixture.whenStable();
      expect(names()).toEqual(['rocket']);
      expect(main().querySelector<HTMLSelectElement>('select[aria-label="Sort"]')!.value).toBe(
        'stars',
      );
    });

    it("keeps the view as it moves to GitHub's spelling of the name, the list there first", async () => {
      await harness.navigateByUrl('/orgs/ACME/repositories?q=lang%3Arust');
      await answerEach();
      http.expectOne('/-/api/organizations/ACME').flush(ACME);
      await harness.fixture.whenStable();
      await vi.waitFor(() => expect(router.url).toBe('/orgs/acme/repositories?language=Rust'));
      expect(names()).toEqual(['rocket']);
    });

    it("keeps the view as it moves to GitHub's spelling of the name, the list there last", async () => {
      await open('/orgs/ACME/repositories?q=lang%3Arust', 'ACME');
      await vi.waitFor(() => expect(router.url).toBe('/orgs/acme/repositories?q=lang:rust'));
      await answerEach();
      await vi.waitFor(() => expect(router.url).toBe('/orgs/acme/repositories?language=Rust'));
      expect(names()).toEqual(['rocket']);
    });

    it("goes back to another organization's view as it was", async () => {
      // So that the router follows Back, as it does once the app has started.
      router.setUpLocationChangeListener();
      await open('/orgs/acme/repositories?language=Rust', 'acme');
      await answerEach();
      expect(names()).toEqual(['rocket']);
      // An organization with no repository in Rust.
      await open('/orgs/other/repositories?language=Go', 'other', { name: 'other' });
      await answerEach({
        repositories: [
          {
            name: 'gizmo',
            description: null,
            language: 'Go',
            stars: 1,
            forks: 0,
            open_issues_and_pull_requests: 0,
            pushed_at: null,
            fork: false,
            archived: false,
            visibility: 'public',
          },
        ],
      });
      expect(names()).toEqual(['gizmo']);
      expect(router.url).toBe('/orgs/other/repositories?language=Go');

      TestBed.inject(Location).back();
      await vi.waitFor(() => expect(router.url).toBe('/orgs/acme/repositories?language=Rust'));
      await harness.fixture.whenStable();
      http.match('/-/api/organizations/acme').forEach((request) => request.flush(ACME));
      await answerEach();
      expect(router.url).toBe('/orgs/acme/repositories?language=Rust');
      expect(names()).toEqual(['rocket']);
    });

    it('shares the view on the Repositories tab, and only there (FR-SHARE-06)', async () => {
      /** The link that the Share dialog offers. */
      async function shared(): Promise<string> {
        [...page().querySelectorAll<HTMLButtonElement>('button')]
          .find((button) => button.textContent?.trim() === 'Share')!
          .click();
        await harness.fixture.whenStable();
        const link = page().querySelector<HTMLInputElement>('[role="dialog"] input')!.value;
        [...page().querySelectorAll<HTMLButtonElement>('[role="dialog"] button')]
          .find((button) => button.textContent?.trim() === 'Done')!
          .click();
        await harness.fixture.whenStable();
        return link;
      }

      await open('/orgs/acme/repositories?q=rock&language=Rust', 'acme');
      await answerEach();
      expect(await shared()).toBe(`${location.origin}${location.pathname}?q=rock&language=Rust`);
      tab('People').click();
      await vi.waitFor(() => expect(router.url).toBe('/orgs/acme/people'));
      await harness.fixture.whenStable();
      expect(await shared()).toBe(`${location.origin}${location.pathname}`);
    });
  });

  it('loads each part of the organization once, as the first tab that shows it asks', async () => {
    await harness.navigateByUrl('/orgs/acme/people');
    // What the tabs count, and the colors of languages, first, then what the tab shows.
    expect(await answerParts()).toEqual(['stats', 'members', 'languages']);
    http.expectOne('/-/api/organizations/acme').flush(ACME);
    await harness.fixture.whenStable();
    expect(parts()).toEqual([]);

    tab('Overview').click();
    await vi.waitFor(() => expect(router.url).toBe('/acme'));
    await harness.fixture.whenStable();
    expect(await answerParts()).toEqual([
      'repositories',
      'top-repositories',
      'last-push',
      'created-per-year',
    ]);

    // Back and forth, what each tab shows is there at once, without asking again.
    tab('Repositories').click();
    await vi.waitFor(() => expect(router.url).toBe('/orgs/acme/repositories'));
    await harness.fixture.whenStable();
    expect(
      [...main().querySelectorAll('app-repository-row h3 a')].map((link) => link.textContent),
    ).toEqual(['gadget', 'rocket', 'widget']);
    tab('People').click();
    await vi.waitFor(() => expect(router.url).toBe('/orgs/acme/people'));
    await harness.fixture.whenStable();
    expect(main().querySelector('.people-grid a')!.textContent?.trim()).toBe('@mona');
    expect(parts()).toEqual([]);
    http.expectNone('/-/api/organizations/acme');
  });

  it('tells Roast or toast on the Overview from what it reads, asking for nothing more (FR-ROAST-05)', async () => {
    TestBed.inject(RoastOrToast).set('toast');
    await open('/acme', 'acme');
    expect(main().querySelector('app-roast-toggle button')?.getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(main().querySelector('.roast .skel')).not.toBeNull();
    expect(await answerParts()).toEqual([
      'stats',
      'members',
      'languages',
      'repositories',
      'top-repositories',
      'last-push',
      'created-per-year',
    ]);
    // 2 of its 3 repositories pushed to in the last 30 days, but too few to tell of.
    expect([...main().querySelectorAll('.roast-lines li')].map(shown)).toEqual([
      'Nothing to toast yet: no figure stands out.',
    ]);
    expect(parts()).toEqual([]);

    await harness.navigateByUrl('/orgs/acme/people');
    await harness.fixture.whenStable();
    expect(main().querySelector('app-organization-roast, app-roast-toggle')).toBeNull();
  });

  it('loads the parts of another organization as it moves there', async () => {
    await open('/acme', 'acme');
    await answerParts();
    await open('/other', 'other', { name: 'other' });
    expect(parts().sort()).toEqual(
      [
        'created-per-year',
        'languages',
        'last-push',
        'members',
        'repositories',
        'stats',
        'top-repositories',
      ].map((part) => `/-/api/organizations/other/${part}`),
    );
  });

  it('asks again for the organization, and each part it has loaded, on a refresh (FR-DATA-07)', async () => {
    await open('/acme', 'acme');
    await answerParts();
    await session({ login: 'mona', name: null, avatar_url: 'https://example.com/mona.png' });
    const refresh = [...main().querySelectorAll('button')].find(
      (button) => button.textContent?.trim() === REFRESH,
    )!;
    refresh.click();
    http
      .expectOne({ method: 'POST', url: '/-/api/organizations/acme/refresh' })
      .flush(null, { status: 204, statusText: 'No Content' });
    await harness.fixture.whenStable();
    // What it shows stays, dimmed, until the organization comes again.
    expect(main().classList).toContain('refreshing');
    expect(main().getAttribute('aria-busy')).toBe('true');
    expect(heading()).toBe('Acme Corp');
    http.expectOne('/-/api/organizations/acme').flush({ ...ACME, display_name: 'Acme Inc' });
    await harness.fixture.whenStable();
    expect(main().classList).not.toContain('refreshing');
    expect(heading()).toBe('Acme Inc');
    expect(
      TestBed.inject(Toasts)
        .toasts()
        .map((toast) => toast.message),
    ).toEqual([REFRESHED]);
    expect((await answerParts()).sort()).toEqual([
      'created-per-year',
      'languages',
      'last-push',
      'members',
      'repositories',
      'stats',
      'top-repositories',
    ]);
  });

  it('colors each language as its chart does, those of the most repositories first', async () => {
    await open('/acme', 'acme');
    await answerParts();
    const dots = [
      ...main().querySelectorAll<HTMLElement>(
        'section[aria-labelledby="recent-heading"] .lang-dot',
      ),
    ].map((dot) => [dot.parentElement!.textContent?.trim(), dot.style.background]);
    expect(dots).toEqual([
      ['Rust', 'var(--s2)'],
      ['TypeScript', 'var(--s1)'],
      ['Go', 'var(--s-other)'],
    ]);
  });

  it("offers a user's repositories when the name is a user's (FR-SRCH-06)", async () => {
    await fail('/mona', 'mona', 404);
    expect(main().querySelector('.sr')!.textContent).toBe('Loading…');
    http.expectOne('/-/api/accounts/mona').flush({ type: 'user', login: 'mona' });
    await harness.fixture.whenStable();
    http.expectOne('/-/api/users/mona/repositories').flush({
      repositories: [{ name: 'mona/dotfiles' }, { name: '../evil' }, { name: 'mona/blog' }],
    });
    await harness.fixture.whenStable();
    expect(heading()).toBe(userAccount('mona'));
    expect(main().textContent).toContain(OPEN_A_REPOSITORY);
    expect(
      [...main().querySelectorAll('a.chip')].map((chip) => [
        chip.textContent?.trim(),
        chip.getAttribute('href'),
      ]),
    ).toEqual([
      ['mona/dotfiles', '/mona/dotfiles'],
      ['mona/blog', '/mona/blog'],
    ]);
    const again = main().querySelector('a.btn')!;
    expect([again.textContent?.trim(), again.getAttribute('href')]).toEqual(['Search again', '/']);
    // Nothing of an organization's.
    expect(page().querySelector('.unav')).toBeNull();
    expect(main().querySelector('app-organization-overview')).toBeNull();
  });

  it('says when a user has no public repositories, or BuhTig cannot list them', async () => {
    await fail('/mona', 'mona', 404);
    http.expectOne('/-/api/accounts/mona').flush({ type: 'user', login: 'mona' });
    await harness.fixture.whenStable();
    http.expectOne('/-/api/users/mona/repositories').flush({ repositories: [] });
    await harness.fixture.whenStable();
    expect(main().textContent).toContain(NO_USER_REPOSITORIES);
    expect(main().querySelector('a.chip')).toBeNull();

    await fail('/octocat', 'octocat', 404);
    http.expectOne('/-/api/accounts/octocat').flush({ type: 'user', login: 'octocat' });
    await harness.fixture.whenStable();
    http
      .expectOne('/-/api/users/octocat/repositories')
      .flush(null, { status: 502, statusText: 'Bad Gateway' });
    await harness.fixture.whenStable();
    expect(heading()).toBe(userAccount('octocat'));
    expect(main().textContent).toContain(NO_USER_REPOSITORIES);
  });

  it('shows nothing of an organization that GitHub says is not there, or keeps from the viewer (FR-ACC-05)', async () => {
    await fail('/acme', 'acme', 404);
    http.expectOne('/-/api/accounts/acme').flush(null, { status: 404, statusText: 'Not Found' });
    // What the viewer can do about it depends on who they are.
    await session(null);
    expect(heading()).toBe(NOT_FOUND_OR_PRIVATE);
    expect(main().textContent).toContain('called acme');
    expect(page().querySelector('.unav')).toBeNull();
    expect(main().querySelector('app-organization-head, .orghead')).toBeNull();

    // Nor of one GitHub says is an organization after all.
    await fail('/other', 'other', 404);
    http.expectOne('/-/api/accounts/other').flush({ type: 'organization', login: 'other' });
    await harness.fixture.whenStable();
    expect(heading()).toBe(NOT_FOUND_OR_PRIVATE);
  });

  it('says when its name cannot be an organization’s, without asking what account it is (FR-SRCH-04)', async () => {
    await fail('/acme', 'acme', 400);
    expect(heading()).toBe(NO_SUCH_NAME);
    expect(page().querySelector('.unav')).toBeNull();
    http.expectNone('/-/api/accounts/acme');
  });

  it('says when it could not load the organization, and tries again (FR-DATA-05)', async () => {
    await fail('/acme', 'acme', 503);
    expect(heading()).toBe(UNAVAILABLE);
    expect(main().textContent).toContain(TRY_LATER);
    expect(page().querySelector('.unav')).toBeNull();
    main().querySelector<HTMLButtonElement>('app-failure button')!.click();
    await harness.fixture.whenStable();
    http.expectOne('/-/api/organizations/acme').flush(ACME);
    await harness.fixture.whenStable();
    expect(heading()).toBe('Acme Corp');
    expect(page().querySelector('.unav')).not.toBeNull();
  });

  it('shows none of what GitHub keeps from the viewer, and says why (FR-PAT-08)', async () => {
    await fail('/acme', 'acme', 403, { denied: 'sso', url: null });
    expect(main().querySelector('app-notices [role="alert"]')!.textContent).toContain(SSO_REQUIRED);
    expect(main().querySelector('app-organization-overview, .orghead')).toBeNull();
    // Its tabs are there, to lead to what it shows once the viewer has access.
    expect(page().querySelector('.unav')).not.toBeNull();
  });
});
