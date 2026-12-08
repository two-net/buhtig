import { WritableSignal, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { OrganizationData, RepositoryData } from '../dashboard/data';
import {
  CommitActivity,
  Contributors,
  Highlights,
  Hours,
  IssuesAndPullRequests,
  Languages,
  ListedRepository,
  Organization,
  OrganizationStats,
  Repository,
} from '../dashboard/resources';
import { Clock } from '../format/clock';
import { Load } from '../widget/load';
import { OrganizationPersonality } from './organization';
import { RepositoryPersonality } from './repository';

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2026-12-08T12:00:00Z');

const REPOSITORY: Repository = {
  name: 'acme/widget',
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
  createdAt: new Date(NOW - 400 * DAY),
  pushedAt: new Date(NOW - DAY),
};

/** 50 of the last 52 weeks with commits. */
const ACTIVITY: CommitActivity = {
  weeks: Array.from({ length: 52 }, (_, i) => ({
    start: new Date(NOW - (52 - i) * 7 * DAY),
    commits: i < 2 ? 0 : 3,
  })),
  total: 150,
  weekdays: [0, 30, 30, 30, 30, 30, 0],
};

const ISSUES: IssuesAndPullRequests = {
  issues: { open: 8, closed: 92 },
  pullRequests: { open: 1, merged: 10, closed: 10 },
  recent: [],
};

const CONTRIBUTORS: Contributors = {
  contributors: [
    { login: 'alice', avatarUrl: undefined, url: undefined, commits: 60 },
    { login: 'bob', avatarUrl: undefined, url: undefined, commits: 40 },
  ],
  tooLarge: false,
  count: 2,
};

const HIGHLIGHTS = {
  releases: { count: 3, prereleases: 0, more: false, latest: undefined },
} as Highlights;

function words(element: Element | null | undefined): string | undefined {
  return element?.textContent?.replace(/\s+/g, ' ').trim();
}

describe('RepositoryPersonality (FR-ARCH-01, FR-ARCH-06)', () => {
  const repository = signal<Repository | undefined>(undefined);
  const parts = {
    activity: signal<Load<CommitActivity>>({ status: 'loading' }),
    languages: signal<Load<Languages>>({ status: 'loading' }),
    contributors: signal<Load<Contributors>>({ status: 'loading' }),
    issues: signal<Load<IssuesAndPullRequests>>({ status: 'loading' }),
    highlights: signal<Load<Highlights>>({ status: 'loading' }),
    heldHours: signal<Load<Hours | undefined>>({ status: 'loading' }),
  };
  const loader = (state: WritableSignal<Load<never>>) => () => ({ state, retry: () => {} });

  beforeEach(() => {
    repository.set(undefined);
    for (const part of Object.values(parts)) {
      part.set({ status: 'loading' });
    }
    TestBed.configureTestingModule({
      providers: [
        { provide: Clock, useValue: { now: signal(NOW) } },
        {
          provide: RepositoryData,
          useValue: {
            name: signal('acme/widget'),
            repository,
            ...Object.fromEntries(
              Object.entries(parts).map(([key, state]) => [
                key,
                loader(state as WritableSignal<Load<never>>),
              ]),
            ),
          },
        },
      ],
    });
  });

  async function render() {
    const fixture = TestBed.createComponent(RepositoryPersonality);
    await fixture.whenStable();
    return fixture;
  }

  function settle() {
    repository.set(REPOSITORY);
    parts.activity.set({ status: 'ready', data: ACTIVITY });
    parts.languages.set({ status: 'error', failure: 'github' });
    parts.contributors.set({ status: 'ready', data: CONTRIBUTORS });
    parts.issues.set({ status: 'ready', data: ISSUES });
    parts.highlights.set({ status: 'ready', data: HIGHLIGHTS });
    parts.heldHours.set({ status: 'ready', data: undefined });
  }

  it('shows a skeleton until every part has loaded or failed, so that it never changes as they come', async () => {
    const fixture = await render();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelectorAll('.personality .skel')).toHaveLength(3);
    settle();
    parts.issues.set({ status: 'computing' });
    await fixture.whenStable();
    expect(element.querySelector('.persona')).toBeNull();
    parts.issues.set({ status: 'ready', data: ISSUES });
    await fixture.whenStable();
    expect(element.querySelector('.persona')).not.toBeNull();
  });

  it('tells its archetype, the others that hold, and each score in words, from what loaded', async () => {
    settle();
    const fixture = await render();
    const element = fixture.nativeElement as HTMLElement;
    const section = element.querySelector('section.personality')!;
    expect(words(section.querySelector('h2'))).toBe('Personality For fun');
    expect(words(section.querySelector('.persona-name'))).toBe('The Machine');
    expect(words(section.querySelector('.persona .muted'))).toBe('No. 7 of 11');
    // The Machine's emblem, a gear, of 3 paths.
    expect(section.querySelectorAll('.persona-emblem path')).toHaveLength(3);
    expect(words(section.querySelector('.persona-line'))).toBe(
      'Commits in 50 of the last 52 weeks',
    );
    expect(words(section.querySelector('.persona-line + .muted'))).toBe('Also: The Bug Hunter');
    const meters = [...section.querySelectorAll('[role="meter"]')];
    expect(
      meters.map((meter) => [
        meter.getAttribute('aria-label'),
        meter.getAttribute('aria-valuenow'),
        meter.getAttribute('aria-valuetext'),
      ]),
    ).toEqual([
      ['Consistency', '96', '96%, 50 of the last 52 weeks with commits'],
      ['Collaboration', '40', '40%, 40 of 100 commits by others than the top contributor'],
      ['Upkeep', '92', '92%, 92 of 100 issues closed'],
    ]);
    expect([...section.querySelectorAll('.persona-score')].map(words)).toEqual([
      'Consistency 96%',
      'Collaboration 40%',
      'Upkeep 92%',
    ]);
    expect(words(section.querySelector('.persona-fun'))).toBe('For fun, not a measure of quality');
    // It names no one.
    expect(section.textContent).not.toMatch(/alice|bob/);
  });

  it('tells of its nights once its punch card is held', async () => {
    settle();
    const night = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => 0));
    night[2][23] = 40;
    night[2][14] = 10;
    parts.heldHours.set({
      status: 'ready',
      data: {
        hours: night,
        commits: 50,
        peak: undefined,
        busiestDay: undefined,
        busiestHour: undefined,
        tooLarge: false,
      },
    });
    const fixture = await render();
    const element = fixture.nativeElement as HTMLElement;
    expect(words(element.querySelector('.persona-name'))).toBe('The Night Owl');
    expect(words(element.querySelector('.persona-line + .muted'))).toBe(
      'Also: The Machine, The Bug Hunter',
    );
  });

  it('shows nothing once all its parts have failed', async () => {
    repository.set(REPOSITORY);
    for (const part of Object.values(parts)) {
      part.set({ status: 'error', failure: 'github' });
    }
    const fixture = await render();
    expect((fixture.nativeElement as HTMLElement).querySelector('section')).toBeNull();
  });
});

describe('OrganizationPersonality (FR-ARCH-01)', () => {
  const row = (name: string, language: string, pushed: number): ListedRepository => ({
    name,
    path: `/acme/${name}`,
    description: undefined,
    language,
    stars: 0,
    forks: 0,
    openIssuesAndPullRequests: 0,
    pushedAt: new Date(NOW - pushed * DAY),
    createdAt: undefined,
    fork: false,
    archived: false,
    visibility: 'public',
    topics: [],
  });
  const stats: OrganizationStats = {
    repositories: 4,
    private: 0,
    internal: 0,
    stars: 10,
    forks: 1,
    openIssuesAndPullRequests: 0,
    topLanguage: 'Rust',
    truncated: false,
  };
  const organization: Organization = {
    login: 'acme',
    avatarUrl: undefined,
    displayName: 'Acme',
    description: undefined,
    location: undefined,
    website: undefined,
    createdAt: new Date(NOW - 7 * 365 * DAY),
    verified: false,
  };

  it('tells its archetype and scores from its stat cards and repositories', async () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: Clock, useValue: { now: signal(NOW) } },
        {
          provide: OrganizationData,
          useValue: {
            login: signal('acme'),
            organization: signal(organization),
            stats: () => ({ state: signal({ status: 'ready', data: stats }), retry: () => {} }),
            repositories: () => ({
              state: signal({
                status: 'ready',
                data: [
                  row('a', 'Rust', 1),
                  row('b', 'Rust', 2),
                  row('c', 'Go', 90),
                  row('d', 'Rust', 90),
                ],
              }),
              retry: () => {},
            }),
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(OrganizationPersonality);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    expect(words(element.querySelector('.persona-name'))).toBe('The Hive');
    expect(words(element.querySelector('.persona .muted'))).toBe('No. 2 of 9');
    expect(words(element.querySelector('.persona-line'))).toBe(
      '2 of its 4 repositories pushed to in the last 30 days',
    );
    expect(words(element.querySelector('.persona-line + .muted'))).toBe(
      'Also: The Specialist, The Guardian',
    );
    expect(
      [...element.querySelectorAll('[role="meter"]')].map((meter) =>
        meter.getAttribute('aria-valuetext'),
      ),
    ).toEqual([
      '50%, 2 of 4 repositories pushed to in the last 30 days',
      '75%, 3 of 4 repositories mostly in Rust',
    ]);
  });
});
