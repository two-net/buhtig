import { WritableSignal, signal } from '@angular/core';
import {
  CommitActivity,
  Contributors,
  Hours,
  Languages,
  Releases,
  Repository,
  Stats,
} from '../dashboard/resources';
import { Load, Loader } from '../widget/load';
import { FingerprintParts, drawnOf, figuresOf, retryFailed } from './figures';

const DAY = 24 * 60 * 60 * 1000;
const START = Date.UTC(2025, 11, 7);

const REPOSITORY = {
  name: 'acme/rocket',
  visibility: 'public',
  createdAt: new Date(Date.UTC(2019, 4, 1)),
} as Repository;

const STATS = { stars: 1234, forks: 56 } as Stats;

const ACTIVITY: CommitActivity = {
  weeks: Array.from({ length: 52 }, (_, index) => ({
    start: new Date(START + index * 7 * DAY),
    commits: index,
  })),
  total: 1326,
};

const LANGUAGES: Languages = { languages: [{ name: 'Rust', bytes: 9 }], other: 1, total: 10 };

const CONTRIBUTORS: Contributors = {
  contributors: [
    { login: 'alice', avatarUrl: undefined, url: undefined, commits: 60 },
    { login: 'bob', avatarUrl: undefined, url: undefined, commits: 40 },
  ],
  tooLarge: false,
  count: 23,
};

const RELEASES: Releases = {
  releases: [
    {
      tag: 'v2',
      publishedAt: new Date(START + 100 * DAY),
      url: undefined,
      name: undefined,
      prerelease: false,
      target: undefined,
      number: 2,
    },
    {
      tag: 'v1',
      publishedAt: undefined,
      url: undefined,
      name: undefined,
      prerelease: false,
      target: undefined,
      number: 1,
    },
  ],
  count: 2,
};

/** A punch card with commits at 9:00 on each weekday, and at 23:00 on Sunday. */
const HOURS: Hours = {
  hours: Array.from({ length: 7 }, (_, day) =>
    Array.from({ length: 24 }, (_, hour) =>
      hour === 9 && day > 0 && day < 6 ? 2 : day === 0 && hour === 23 ? 5 : 0,
    ),
  ),
  commits: 15,
  peak: undefined,
  busiestDay: undefined,
  busiestHour: undefined,
  tooLarge: false,
};

type States = { [K in keyof FingerprintParts]: WritableSignal<Load<never>> };

function parts(): { parts: FingerprintParts; states: States; retries: Record<string, number> } {
  const retries: Record<string, number> = {};
  const states = Object.fromEntries(
    ['stats', 'activity', 'languages', 'contributors', 'releases', 'hours'].map((key) => [
      key,
      signal<Load<never>>({ status: 'loading' }),
    ]),
  ) as States;
  const loaders = Object.fromEntries(
    Object.entries(states).map(([key, state]) => [
      key,
      { state, retry: () => (retries[key] = (retries[key] ?? 0) + 1) } satisfies Loader<never>,
    ]),
  ) as unknown as FingerprintParts;
  return { parts: loaders, states, retries };
}

function settle(states: States): void {
  const ready = (data: unknown) => ({ status: 'ready', data }) as Load<never>;
  states.stats.set(ready(STATS));
  states.activity.set(ready(ACTIVITY));
  states.languages.set(ready(LANGUAGES));
  states.contributors.set(ready(CONTRIBUTORS));
  states.releases.set(ready(RELEASES));
  states.hours.set(ready(HOURS));
}

describe('What a fingerprint is drawn from (FR-FING-01, FR-FING-03)', () => {
  it('reads each figure, the punch card summed by hour of the day, naming no contributor', () => {
    const { parts: loaded, states } = parts();
    settle(states);
    const figures = figuresOf(REPOSITORY, loaded);
    expect(figures.weeks).toBe(ACTIVITY.weeks);
    expect(figures.languages).toBe(LANGUAGES);
    expect(figures.hours).toHaveLength(24);
    expect(figures.hours?.[9]).toBe(10);
    expect(figures.hours?.[23]).toBe(5);
    expect(figures.hours?.[0]).toBe(0);
    expect(figures.contributors).toBe(23);
    expect(figures.contributorCommits).toEqual([60, 40]);
    expect(figures.releases).toEqual([RELEASES.releases[0].publishedAt]);
    expect([figures.stars, figures.forks, figures.createdAt]).toEqual([
      1234,
      56,
      REPOSITORY.createdAt,
    ]);
    expect(JSON.stringify(figures)).not.toContain('alice');
  });

  it('knows no punch card that GitHub does not count, nor one without commits', () => {
    const { parts: loaded, states } = parts();
    settle(states);
    states.hours.set({ status: 'ready', data: { ...HOURS, tooLarge: true } as never });
    expect(figuresOf(REPOSITORY, loaded).hours).toBeUndefined();
    states.hours.set({ status: 'ready', data: undefined as never });
    expect(figuresOf(REPOSITORY, loaded).hours).toBeUndefined();
    states.hours.set({ status: 'ready', data: { ...HOURS, commits: 0 } as never });
    expect(figuresOf(REPOSITORY, loaded).hours).toBeUndefined();
  });

  it('counts the contributors listed where GitHub does not say how many there are', () => {
    const { parts: loaded, states } = parts();
    settle(states);
    states.contributors.set({
      status: 'ready',
      data: { ...CONTRIBUTORS, count: undefined } as never,
    });
    expect(figuresOf(REPOSITORY, loaded).contributors).toBe(2);
    states.contributors.set({
      status: 'ready',
      data: { contributors: [], tooLarge: true, count: undefined } as never,
    });
    expect(figuresOf(REPOSITORY, loaded).contributors).toBeUndefined();
    expect(figuresOf(REPOSITORY, loaded).contributorCommits).toBeUndefined();
  });

  it('waits until every part has loaded or failed, through GitHub computing one', () => {
    const { parts: loaded, states } = parts();
    expect(drawnOf(REPOSITORY, loaded)).toEqual({ status: 'loading' });
    settle(states);
    expect(drawnOf(undefined, loaded)).toEqual({ status: 'loading' });
    states.hours.set({ status: 'computing' });
    expect(drawnOf(REPOSITORY, loaded)).toEqual({ status: 'loading' });
    states.hours.set({ status: 'error', failure: 'github' });
    const drawn = drawnOf(REPOSITORY, loaded);
    expect(drawn.status).toBe('ready');
    expect(drawn.status === 'ready' && drawn.figures.hours).toBeUndefined();
  });

  it('says why once every part has failed, and asks again for those that failed alone', () => {
    const { parts: loaded, states, retries } = parts();
    for (const state of Object.values(states)) {
      state.set({ status: 'error', failure: 'held' });
    }
    states.stats.set({ status: 'empty' });
    expect(drawnOf(REPOSITORY, loaded)).toEqual({ status: 'failed', failure: 'held' });
    retryFailed(loaded);
    expect(retries).toEqual({ activity: 1, languages: 1, contributors: 1, releases: 1, hours: 1 });
  });
});
