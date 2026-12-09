import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  TestRequest,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Location } from '@angular/common';
import { Clock } from '../format/clock';
import { shareHeading } from '../dashboard/messages';
import { milestoneText } from '../milestones/messages';
import { milestoneOf } from './client';
import { ROCKET } from './testing';
import { ExplorePage } from './explore';
import {
  ALL_LANGUAGES,
  EXPLORE_HEADING,
  NOT_OFFERED,
  NOT_OFFERED_TEXT,
  SORTS,
  UNAVAILABLE,
  asOf,
  nothingListed,
  releasedOn,
} from './messages';
import { REPOSITORY_OF_THE_DAY } from './today-messages';

/** 22 October 2026, at noon UTC. */
const NOW = Date.UTC(2026, 9, 22, 12);

/** A page of the list, as the server answers it. */
function listed(overrides: object = {}): object {
  return {
    sort: 'commits',
    language: null,
    page: 1,
    pages: 1,
    total: 2,
    languages: [
      { name: 'Rust', count: 1 },
      { name: 'Go', count: 1 },
    ],
    repositories: [
      ROCKET,
      {
        ...ROCKET,
        name: 'octo/cat',
        card: 'octo/cat',
        language: 'Go',
        commits: 3,
        release: null,
        milestone: null,
      },
    ],
    ...overrides,
  };
}

describe('ExplorePage', () => {
  let harness: RouterTestingHarness;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '-/explore', component: ExplorePage }]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: Clock, useValue: { now: () => NOW } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    document.head.querySelector('meta[name="buhtig-access"]')?.remove();
  });

  async function visit(url: string): Promise<void> {
    harness = await RouterTestingHarness.create();
    // The router follows the history, as it does once the app has started.
    TestBed.inject(Router).setUpLocationChangeListener();
    await harness.navigateByUrl(url);
    // Who is viewing, which the header asks.
    http.match('/-/api/session').forEach((request) => request.flush({ user: null }));
    await harness.fixture.whenStable();
  }

  const main = () => harness.routeNativeElement!.querySelector('main') as HTMLElement;
  const text = () => main().textContent!.replace(/\s+/g, ' ');
  const list = (): TestRequest => http.expectOne((request) => request.url === '/-/api/explore');
  const rows = () =>
    [...main().querySelectorAll('.explore-list app-explored-row h3 a')].map((link) =>
      link.textContent?.trim(),
    );
  const sort = (label: string) =>
    [...main().querySelectorAll<HTMLLabelElement>('[role="radiogroup"] label')]
      .find((option) => option.textContent?.trim() === label)!
      .querySelector('input')!;
  const language = () => main().querySelector<HTMLSelectElement>('select')!;

  async function answer(request: TestRequest, body: object | null, status = 200): Promise<void> {
    request.flush(body, { status, statusText: `${status}` });
    await harness.fixture.whenStable();
  }

  it('lists what is busy on this BuhTig, each with its Share, and the repository of the day (FR-EXPL-01)', async () => {
    await visit('/-/explore');
    expect(main().querySelector('[aria-busy="true"]')).not.toBeNull();
    const asked = list();
    expect(asked.request.params.toString()).toBe('sort=commits&page=1');
    await answer(asked, listed());
    await answer(http.expectOne('/-/api/explore/today'), {
      day: '2026-10-22',
      repository: ROCKET,
      reason: { kind: 'commits', commits: 20 },
    });
    expect(main().querySelector('h1')!.textContent?.trim()).toBe(EXPLORE_HEADING);
    expect(rows()).toEqual(['Acme/Rocket', 'octo/cat']);
    expect(text()).toContain('2 repositories');
    expect(text()).toContain('20 commits in 4 weeks');
    expect(text()).toContain(releasedOn('v2.0.0', new Date(ROCKET.release.published_at)));
    expect(text()).toContain(milestoneText(milestoneOf(ROCKET.milestone)!, NOW));
    expect(text()).toContain(asOf(new Date(ROCKET.as_of)));
    const today = main().querySelector('.explore-today')!;
    expect(today.querySelector('h2')!.textContent?.trim()).toBe(REPOSITORY_OF_THE_DAY);
    expect(today.textContent).toContain('20 commits in the last 4 weeks.');
    // Each row shares its own dashboard, named for it.
    const shares = [...main().querySelectorAll('.explore-list app-share button')];
    expect(shares.map((share) => share.getAttribute('aria-label'))).toEqual([
      shareHeading('Acme/Rocket'),
      shareHeading('octo/cat'),
    ]);
    expect(sort(SORTS.commits).checked).toBe(true);
    expect([...language().options].map((option) => option.textContent?.trim())).toEqual([
      ALL_LANGUAGES,
      'Rust (1)',
      'Go (1)',
    ]);
  });

  it('keeps the view in the URL, each change a step in the history', async () => {
    await visit('/-/explore');
    await answer(list(), listed({ pages: 3, total: 45 }));
    http.match('/-/api/explore/today');
    const location = TestBed.inject(Location);

    sort(SORTS.stars).click();
    await harness.fixture.whenStable();
    expect(location.path()).toBe('/-/explore?sort=stars');
    let asked = list();
    expect(asked.request.params.toString()).toBe('sort=stars&page=1');
    await answer(asked, listed({ sort: 'stars', pages: 3, total: 45 }));

    language().value = 'Rust';
    language().dispatchEvent(new Event('change'));
    await harness.fixture.whenStable();
    expect(location.path()).toBe('/-/explore?sort=stars&language=Rust');
    asked = list();
    expect(asked.request.params.toString()).toBe('sort=stars&page=1&language=Rust');
    await answer(asked, listed({ sort: 'stars', language: 'Rust', pages: 3, total: 45 }));

    const next = [...main().querySelectorAll<HTMLButtonElement>('.pager button')].find(
      (button) => button.textContent?.trim() === 'Next',
    )!;
    next.click();
    await harness.fixture.whenStable();
    expect(location.path()).toBe('/-/explore?sort=stars&language=Rust&page=2');
    await answer(list(), listed({ sort: 'stars', language: 'Rust', page: 2, pages: 3 }));
    expect(main().querySelector('.pager [aria-current="page"]')!.getAttribute('aria-label')).toBe(
      'Page 2',
    );

    location.back();
    const router = TestBed.inject(Router);
    await vi.waitFor(() => expect(router.url).toBe('/-/explore?sort=stars&language=Rust'));
    await harness.fixture.whenStable();
    await answer(list(), listed({ sort: 'stars', language: 'Rust', pages: 3 }));
    expect(location.path()).toBe('/-/explore?sort=stars&language=Rust');
  });

  it('shows the view that a shared URL asks for', async () => {
    await visit('/-/explore?sort=releases&language=Go&page=2');
    const asked = list();
    expect(asked.request.params.toString()).toBe('sort=releases&page=2&language=Go');
    await answer(
      asked,
      listed({ sort: 'releases', language: 'Go', page: 2, pages: 2, repositories: [] }),
    );
    http.match('/-/api/explore/today');
    expect(sort(SORTS.releases).checked).toBe(true);
    expect(language().value).toBe('Go');
    expect(text()).toContain(nothingListed('releases', 'Go'));
  });

  it('says when the list is empty', async () => {
    await visit('/-/explore?sort=stars');
    await answer(
      list(),
      listed({ sort: 'stars', total: 0, pages: 0, languages: [], repositories: [] }),
    );
    await answer(http.expectOne('/-/api/explore/today'), null, 404);
    expect(text()).toContain(nothingListed('stars', undefined));
    expect(main().querySelector('.explore-today')).toBeNull();
  });

  it('says when it cannot list, and tries again (NFR-UX-06)', async () => {
    await visit('/-/explore');
    await answer(list(), null, 503);
    http.match('/-/api/explore/today');
    expect(main().querySelector('[role="alert"]')!.textContent).toContain(UNAVAILABLE);
    main().querySelector<HTMLButtonElement>('[role="alert"] button')!.click();
    await harness.fixture.whenStable();
    await answer(list(), listed());
    expect(rows()).toEqual(['Acme/Rocket', 'octo/cat']);
  });

  it('says that a private instance has no Explore, and asks it nothing (FR-EXPL-06)', async () => {
    const meta = document.createElement('meta');
    meta.name = 'buhtig-access';
    meta.content = 'private';
    document.head.append(meta);
    await visit('/-/explore');
    http.expectNone((request) => request.url.startsWith('/-/api/explore'));
    expect(main().querySelector('h1')!.textContent?.trim()).toBe(NOT_OFFERED);
    expect(text()).toContain(NOT_OFFERED_TEXT);
  });

  it('says so too when the server has no Explore', async () => {
    await visit('/-/explore');
    await answer(list(), null, 404);
    await answer(http.expectOne('/-/api/explore/today'), null, 404);
    expect(main().querySelector('h1')!.textContent?.trim()).toBe(NOT_OFFERED);
    expect(TestBed.inject(Router).url).toBe('/-/explore');
  });
});
