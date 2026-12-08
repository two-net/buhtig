import { Provider, WritableSignal, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { OrganizationData, RepositoryData } from '../dashboard/data';
import { SAMPLE_DATA } from '../dashboard/links';
import {
  CommitActivity,
  IssuesAndPullRequests,
  LastPush,
  ListedRepository,
  OrganizationStats,
  Releases,
  Repository,
  Stats,
} from '../dashboard/resources';
import { Clock } from '../format/clock';
import { Playful } from '../surprise/playful';
import { Load } from '../widget/load';
import { OrganizationRoast } from './organization';
import { RepositoryRoast } from './repository';
import { RoastOrToast } from './tone';

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2026-10-22T12:00:00Z');

/** A part that loads as `state` says. */
const loader =
  <T>(state: WritableSignal<Load<T>>) =>
  () => ({ state, retry: () => {} });

describe('RepositoryRoast (FR-ROAST-01 to FR-ROAST-05)', () => {
  const repository = signal<Partial<Repository> | undefined>(undefined);
  const stats = signal<Load<Stats>>({ status: 'loading' });
  const issues = signal<Load<IssuesAndPullRequests>>({ status: 'loading' });
  const releases = signal<Load<Releases>>({ status: 'loading' });
  const activity = signal<Load<CommitActivity>>({ status: 'loading' });
  let fixture: ComponentFixture<RepositoryRoast>;

  /** A repository with a long backlog, that closes more pull requests than it merges. */
  const ISSUES: IssuesAndPullRequests = {
    issues: { open: 30, closed: 10 },
    pullRequests: { open: 0, merged: 2, closed: 30 },
    recent: [],
  };
  const STATS: Stats = {
    stars: 5,
    forks: 1,
    watchers: 0,
    openIssues: 30,
    openPullRequests: 0,
    latestRelease: undefined,
  };

  beforeEach(async () => {
    repository.set({ archived: false, pushedAt: new Date(NOW - DAY) });
    for (const state of [stats, issues, releases, activity] as const) {
      state.set({ status: 'loading' });
    }
    await create([]);
  });

  /** Roast or toast of the repository, turned on with Toast, as `providers` provide more. */
  async function create(providers: Provider[]): Promise<void> {
    TestBed.configureTestingModule({
      providers: [
        { provide: Clock, useValue: { now: signal(NOW) } },
        {
          provide: RepositoryData,
          useValue: {
            name: signal('acme/rocket'),
            repository,
            stats: loader(stats),
            issues: loader(issues),
            releases: loader(releases),
            activity: loader(activity),
          },
        },
        ...providers,
      ],
    });
    TestBed.inject(Playful).set(true);
    TestBed.inject(RoastOrToast).set('toast');
    fixture = TestBed.createComponent(RepositoryRoast);
    await fixture.whenStable();
  }

  afterEach(() => localStorage.clear());

  const element = () => fixture.nativeElement as HTMLElement;
  const lines = () =>
    [...element().querySelectorAll('.roast-lines li')].map((line) => line.textContent?.trim());
  const skeleton = () => element().querySelector('.roast .skel');
  const radio = (label: string) =>
    [...element().querySelectorAll<HTMLInputElement>('.seg input')].find(
      (input) => input.parentElement?.textContent?.trim() === label,
    )!;
  const button = (label: string) =>
    [...element().querySelectorAll<HTMLButtonElement>('.roast-acts button')].find(
      (button) => button.textContent?.trim() === label,
    );

  /** Every part loaded, with what this test says of each. */
  async function settle(): Promise<void> {
    stats.set({ status: 'ready', data: STATS });
    issues.set({ status: 'ready', data: ISSUES });
    releases.set({ status: 'ready', data: { releases: [], count: 0 } });
    activity.set({ status: 'ready', data: { weeks: [], total: 0 } });
    await fixture.whenStable();
  }

  it('heads its box, with Toast and Roast to choose from, Toast first', () => {
    expect(element().querySelector('.roast h2')?.textContent?.trim()).toBe('Roast or toast');
    const group = element().querySelector('.seg[role="radiogroup"]')!;
    expect(group.getAttribute('aria-label')).toBe('Tone');
    expect([...group.querySelectorAll('label')].map((label) => label.textContent?.trim())).toEqual([
      'Toast',
      'Roast',
    ]);
    expect(radio('Toast').checked).toBe(true);
  });

  it('shows a skeleton until every part has loaded, or GitHub has computed it (FR-REPO-10)', async () => {
    expect(skeleton()).not.toBeNull();
    stats.set({ status: 'ready', data: STATS });
    issues.set({ status: 'ready', data: ISSUES });
    releases.set({ status: 'ready', data: { releases: [], count: 0 } });
    activity.set({ status: 'computing' });
    await fixture.whenStable();
    expect([skeleton() !== null, lines()]).toEqual([true, []]);
    activity.set({ status: 'ready', data: { weeks: [], total: 0 } });
    await fixture.whenStable();
    expect(skeleton()).toBeNull();
    expect(lines()).toEqual(['Nothing to toast yet: no figure stands out.']);
  });

  it('waits for the head too, which says when it was last pushed to', async () => {
    repository.set(undefined);
    await settle();
    expect(skeleton()).not.toBeNull();
  });

  it('turns to Roast, which the browser keeps, and announces the new lines (NFR-UX-02)', async () => {
    await settle();
    radio('Roast').click();
    await fixture.whenStable();
    expect(TestBed.inject(RoastOrToast).tone()).toBe('roast');
    expect(localStorage.getItem('buhtig.roast-or-toast')).toBe('roast');
    expect(element().querySelector('.roast-lines')?.getAttribute('aria-live')).toBe('polite');
    expect(lines()).toEqual([
      'The backlog is winning: 30 issues open, 10 closed.',
      'Tough crowd: 6.3% of its closed pull requests were merged, 2 of 32.',
    ]);
  });

  it('tells what it can of the parts that loaded, and nothing once all have failed', async () => {
    stats.set({ status: 'error', failure: 'github' });
    issues.set({ status: 'ready', data: ISSUES });
    releases.set({ status: 'error', failure: 'github' });
    activity.set({ status: 'error', failure: 'held' });
    TestBed.inject(RoastOrToast).set('roast');
    await fixture.whenStable();
    expect(lines()).toHaveLength(2);
    issues.set({ status: 'error', failure: 'github' });
    await fixture.whenStable();
    expect(element().querySelector('.roast')).toBeNull();
  });

  it('offers Share once its lines are known (FR-ROAST-07)', async () => {
    expect(button('Share')).toBeUndefined();
    await settle();
    expect(button('Share')).toBeDefined();
    // Not to close, unless a link opened it.
    expect(button('Close')).toBeUndefined();
  });

  it('offers no Share on sample data (FR-DEMO-05)', async () => {
    fixture.destroy();
    TestBed.resetTestingModule();
    await create([{ provide: SAMPLE_DATA, useValue: true }]);
    await settle();
    expect(lines()).toEqual(['Nothing to toast yet: no figure stands out.']);
    expect(button('Share')).toBeUndefined();
  });

  it("shows a link's tone, out of playful mode, in the URL alone, and closes (FR-ROAST-08)", async () => {
    const router = TestBed.inject(Router);
    router.resetConfig([{ path: '**', children: [] }]);
    TestBed.inject(Playful).set(false);
    TestBed.inject(RoastOrToast).set(undefined);
    await settle();
    expect(element().querySelector('.roast')).toBeNull();
    await router.navigateByUrl('/acme/rocket?tone=roast');
    await fixture.whenStable();
    expect(radio('Roast').checked).toBe(true);
    expect(lines()).toEqual([
      'The backlog is winning: 30 issues open, 10 closed.',
      'Tough crowd: 6.3% of its closed pull requests were merged, 2 of 32.',
    ]);
    radio('Toast').click();
    await vi.waitFor(() => expect(router.url).toBe('/acme/rocket?tone=toast'));
    await fixture.whenStable();
    expect(radio('Toast').checked).toBe(true);
    expect(lines()).toEqual(['Nothing to toast yet: no figure stands out.']);
    expect(localStorage.length).toBe(0);
    const heading = document.createElement('h1');
    document.body.append(heading);
    button('Close')!.click();
    expect(document.activeElement).toBe(heading);
    await vi.waitFor(() => expect(router.url).toBe('/acme/rocket'));
    await fixture.whenStable();
    expect(element().querySelector('.roast')).toBeNull();
    heading.remove();
  });

  it('shows nothing once turned off, or out of playful mode (FR-PLAY-01)', async () => {
    await settle();
    TestBed.inject(Playful).set(false);
    await fixture.whenStable();
    expect(element().querySelector('.roast')).toBeNull();
    TestBed.inject(Playful).set(true);
    TestBed.inject(RoastOrToast).set(undefined);
    await fixture.whenStable();
    expect(element().querySelector('.roast')).toBeNull();
  });
});

describe('OrganizationRoast (FR-ROAST-01 to FR-ROAST-05)', () => {
  const stats = signal<Load<OrganizationStats>>({ status: 'loading' });
  const repositories = signal<Load<ListedRepository[]>>({ status: 'loading' });
  const lastPush = signal<Load<LastPush>>({ status: 'loading' });
  let fixture: ComponentFixture<OrganizationRoast>;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: OrganizationData,
          useValue: {
            login: signal('acme'),
            stats: loader(stats),
            repositories: loader(repositories),
            lastPush: loader(lastPush),
          },
        },
      ],
    });
    TestBed.inject(Playful).set(true);
    TestBed.inject(RoastOrToast).set('toast');
    fixture = TestBed.createComponent(OrganizationRoast);
    await fixture.whenStable();
  });

  afterEach(() => localStorage.clear());

  it('shows the names GitHub gives as text (NFR-SEC-03)', async () => {
    const name = '<img src=x onerror="alert(1)">';
    stats.set({
      status: 'ready',
      data: {
        repositories: 4,
        private: 0,
        internal: 0,
        stars: 0,
        forks: 0,
        openIssuesAndPullRequests: 0,
        topLanguage: name,
        truncated: false,
      },
    });
    repositories.set({
      status: 'ready',
      data: ['a', 'b', 'c', 'd'].map((repository, index) => ({
        name: repository,
        path: `/acme/${repository}`,
        description: undefined,
        language: index < 2 ? name : 'Go',
        stars: 0,
        forks: 0,
        openIssuesAndPullRequests: 0,
        pushedAt: undefined,
        createdAt: undefined,
        fork: false,
        archived: false,
        visibility: 'public',
        topics: [],
      })),
    });
    lastPush.set({ status: 'error', failure: 'github' });
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('.roast-lines li')?.textContent).toBe(
      `Speaks ${name}: 2 of its 4 repositories are written mostly in it.`,
    );
    expect(element.querySelector('img')).toBeNull();
  });
});
