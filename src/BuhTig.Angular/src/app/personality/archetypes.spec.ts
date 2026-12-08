import {
  CommitActivity,
  Contributors,
  Hours,
  IssuesAndPullRequests,
  Languages,
  ListedRepository,
  OrganizationStats,
} from '../dashboard/resources';
import {
  OrganizationArchetype,
  OrganizationFigures,
  RepositoryArchetype,
  RepositoryFigures,
  organizationNumber,
  organizationPersonality,
  percentOf,
  repositoryNumber,
  repositoryPersonality,
} from './archetypes';

// The same cases as `src/BuhTig/src/personality.rs`' tests, so that the dashboard and the
// archetype card tell the same personality (FR-SHARE-20).

const DAY = 24 * 60 * 60 * 1000;

/** 8 December 2026, at noon UTC. */
const NOW = Date.parse('2026-12-08T12:00:00Z');

const daysAgo = (days: number) => new Date(NOW - days * DAY);

const NONE: RepositoryFigures = {
  archived: false,
  createdAt: undefined,
  pushedAt: undefined,
  activity: undefined,
  hours: undefined,
  languages: undefined,
  contributors: undefined,
  issues: undefined,
  releases: undefined,
};

function archetype(figures: Partial<RepositoryFigures>): RepositoryArchetype {
  return repositoryPersonality({ ...NONE, ...figures }, NOW).archetype;
}

function activity(weeks: number[], weekdays?: number[]): CommitActivity {
  const start = new Date(NOW - 52 * 7 * DAY);
  return {
    weeks: weeks.map((commits) => ({ start, commits })),
    total: weeks.reduce((sum, commits) => sum + commits, 0),
    ...(weekdays ? { weekdays } : {}),
  };
}

function contributors(commits: number[], count: number | undefined): Contributors {
  return {
    contributors: commits.map((made, i) => ({
      login: `c${i}`,
      avatarUrl: undefined,
      url: undefined,
      commits: made,
    })),
    tooLarge: false,
    count,
  };
}

function issues(
  counts: { open: number; closed: number } | undefined,
  pulls?: { merged: number; closed: number },
): IssuesAndPullRequests {
  return {
    issues: counts,
    pullRequests: pulls && { open: 0, ...pulls },
    recent: [],
  };
}

/** A punch card with `night` commits at 23:00 on Sunday and `day` at 14:00 on Wednesday. */
function hours(night: number, day: number): Hours {
  const grid = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => 0));
  grid[0][23] = night;
  grid[3][14] = day;
  return {
    hours: grid,
    commits: night + day,
    peak: undefined,
    busiestDay: undefined,
    busiestHour: undefined,
    tooLarge: false,
  };
}

function languages(bytes: number[], other = 0): Languages {
  return {
    languages: bytes.map((made, i) => ({ name: `L${i}`, bytes: made })),
    other,
    total: bytes.reduce((sum, made) => sum + made, other),
  };
}

describe('repositoryPersonality (FR-ARCH-02, Table 4-6)', () => {
  it('is The Free Spirit, with no scores, when nothing is known', () => {
    expect(repositoryPersonality(NONE, NOW)).toEqual({
      archetype: { kind: 'free-spirit' },
      also: [],
      scores: [],
    });
  });

  it('holds each archetype from its threshold, and not below it', () => {
    const hero = (count: number) => archetype({ contributors: contributors([50, 40], count) }).kind;
    expect([hero(99), hero(100)]).toEqual(['free-spirit', 'open-source-hero']);

    const ships = (count: number, more = false) => archetype({ releases: { count, more } });
    expect(ships(11).kind).toBe('free-spirit');
    expect(ships(12, true)).toEqual({ kind: 'shipmaster', releases: 12, more: true });

    // 30% of 20 or more, at night.
    expect(archetype({ hours: hours(6, 14) })).toEqual({
      kind: 'night-owl',
      night: 6,
      commits: 20,
    });
    expect(archetype({ hours: hours(5, 14) }).kind).toBe('free-spirit');
    expect(archetype({ hours: hours(29, 70) }).kind).toBe('free-spirit');
    expect(archetype({ hours: hours(30, 70) }).kind).toBe('night-owl');

    // 40% of 20 or more, at weekends.
    const weekdays = (weekend: number, weekday: number) =>
      archetype({
        activity: activity([1], [weekend / 2, weekday, 0, 0, 0, 0, weekend / 2]),
      });
    expect(weekdays(8, 12)).toEqual({ kind: 'weekend-warrior', weekend: 8, commits: 20 });
    expect(weekdays(8, 13).kind).toBe('free-spirit');
    expect(weekdays(6, 9).kind).toBe('free-spirit');

    // 5 of the 8 languages named, with 5% or more each.
    expect(archetype({ languages: languages([60, 10, 10, 10, 10]) })).toEqual({
      kind: 'polyglot',
      languages: 5,
    });
    expect(archetype({ languages: languages([60, 10, 10, 10, 4], 6) }).kind).toBe('free-spirit');

    // 90% of 20 or more, of all its contributors.
    expect(archetype({ contributors: contributors([18, 2], 2) })).toEqual({
      kind: 'lone-wolf',
      top: 18,
      commits: 20,
    });
    expect(archetype({ contributors: contributors([17, 2], 2) }).kind).toBe('free-spirit');
    expect(archetype({ contributors: contributors([9, 1], 2) }).kind).toBe('free-spirit');
    // Not of those listed alone, nor when their count is not known.
    expect(archetype({ contributors: contributors([90, 5], 11) }).kind).toBe('free-spirit');
    expect(archetype({ contributors: contributors([90, 5], undefined) }).kind).toBe('free-spirit');
    expect(archetype({ contributors: contributors([90, 5], 10) }).kind).toBe('lone-wolf');

    const weeks = (active: number) =>
      archetype({ activity: activity(Array.from({ length: 52 }, (_, i) => (i < active ? 1 : 0))) });
    expect(weeks(48)).toEqual({ kind: 'machine', weeks: 48 });
    expect(weeks(47).kind).toBe('free-spirit');

    expect(archetype({ issues: issues({ open: 2, closed: 18 }) })).toEqual({
      kind: 'bug-hunter',
      closed: 18,
      issues: 20,
    });
    expect(archetype({ issues: issues({ open: 3, closed: 17 }) }).kind).toBe('free-spirit');
    expect(archetype({ issues: issues({ open: 1, closed: 18 }) }).kind).toBe('free-spirit');

    expect(archetype({ issues: issues(undefined, { merged: 16, closed: 4 }) })).toEqual({
      kind: 'reviewer',
      merged: 16,
      closed: 20,
    });
    expect(archetype({ issues: issues(undefined, { merged: 15, closed: 5 }) }).kind).toBe(
      'free-spirit',
    );

    const guardian = (created: number, pushed: number, archived = false) =>
      archetype({ createdAt: daysAgo(created), pushedAt: daysAgo(pushed), archived });
    expect(guardian(5 * 365, 29)).toEqual({ kind: 'guardian', years: 5 });
    expect(guardian(9 * 365 + 10, 0)).toEqual({ kind: 'guardian', years: 9 });
    expect(guardian(5 * 365 - 1, 0).kind).toBe('free-spirit');
    expect(guardian(5 * 365, 30).kind).toBe('free-spirit');
    expect(guardian(5 * 365, 0, true).kind).toBe('free-spirit');
  });

  it('is the first archetype that holds, with the others after it, in their order', () => {
    const personality = repositoryPersonality(
      {
        ...NONE,
        createdAt: daysAgo(6 * 365),
        pushedAt: daysAgo(1),
        activity: activity(Array.from({ length: 52 }, () => 3)),
        issues: issues({ open: 5, closed: 95 }),
        releases: { count: 12, more: false },
      },
      NOW,
    );
    expect(personality.archetype).toEqual({ kind: 'shipmaster', releases: 12, more: false });
    expect(personality.also).toEqual([
      { kind: 'machine', weeks: 52 },
      { kind: 'bug-hunter', closed: 95, issues: 100 },
      { kind: 'guardian', years: 6 },
    ]);
  });

  it('is scored on what is known, of enough to tell', () => {
    const personality = repositoryPersonality(
      {
        ...NONE,
        activity: activity(Array.from({ length: 52 }, (_, i) => (i % 4 === 0 ? 0 : 1))),
        contributors: contributors([60, 30, 10], 30),
        issues: issues({ open: 30, closed: 70 }),
      },
      NOW,
    );
    expect(personality.scores).toEqual([
      { kind: 'consistency', weeks: 39, of: 52 },
      { kind: 'collaboration', others: 40, commits: 100, whole: false },
      { kind: 'upkeep', closed: 70, issues: 100 },
    ]);
    // Too few commits by contributors, or issues, to score.
    const few = repositoryPersonality(
      {
        ...NONE,
        contributors: contributors([10, 9], 2),
        issues: issues({ open: 9, closed: 10 }),
      },
      NOW,
    );
    expect(few.scores).toEqual([]);
  });

  it('numbers each archetype by its place in the table', () => {
    expect(repositoryNumber({ kind: 'open-source-hero', contributors: 100 })).toBe(1);
    expect(repositoryNumber({ kind: 'machine', weeks: 50 })).toBe(7);
    expect(repositoryNumber({ kind: 'free-spirit' })).toBe(11);
    expect(organizationNumber({ kind: 'explorer', created: 10 })).toBe(1);
    expect(organizationNumber({ kind: 'free-spirit' })).toBe(9);
  });
});

describe('percentOf', () => {
  it('rounds half up, in whole numbers, as the server does', () => {
    expect([
      percentOf(0, 0),
      percentOf(1, 200),
      percentOf(1, 8),
      percentOf(41, 52),
      percentOf(2, 3),
      percentOf(1, 3),
      percentOf(5, 5),
    ]).toEqual([0, 1, 13, 79, 67, 33, 100]);
  });
});

function stats(figures: Partial<OrganizationStats> = {}): OrganizationStats {
  return {
    repositories: 4,
    private: 0,
    internal: 0,
    stars: 0,
    forks: 0,
    openIssuesAndPullRequests: 0,
    topLanguage: undefined,
    truncated: false,
    ...figures,
  };
}

function row(
  name: string,
  language: string | undefined,
  pushed: number | undefined,
  created?: number,
): ListedRepository {
  return {
    name,
    path: `/acme/${name}`,
    description: undefined,
    language,
    stars: 0,
    forks: 0,
    openIssuesAndPullRequests: 0,
    pushedAt: pushed === undefined ? undefined : daysAgo(pushed),
    createdAt: created === undefined ? undefined : daysAgo(created),
    fork: false,
    archived: false,
    visibility: 'public',
    topics: [],
  };
}

const ORGANIZATION: OrganizationFigures = {
  createdAt: undefined,
  stats: stats(),
  repositories: [
    row('a', 'Rust', 100),
    row('b', 'Go', 100),
    row('c', 'Python', 100),
    row('d', undefined, 100),
  ],
};

function organization(figures: Partial<OrganizationFigures>): OrganizationArchetype {
  return organizationPersonality({ ...ORGANIZATION, ...figures }, NOW).archetype;
}

describe('organizationPersonality (FR-ARCH-02, Table 4-6)', () => {
  it('holds each archetype from its threshold, and not below it', () => {
    expect(organization({}).kind).toBe('free-spirit');

    const created = (count: number, ago = 363) =>
      organization({
        repositories: Array.from({ length: count }, (_, i) => row(`r${i}`, undefined, 400, ago)),
      });
    expect(created(10)).toEqual({ kind: 'explorer', created: 10 });
    expect(created(9).kind).toBe('free-spirit');
    expect(created(10, 364).kind).toBe('free-spirit');

    // Half or more of 4 or more, of all of them.
    const pushed = [row('a', undefined, 29), row('b', undefined, 0), row('c', undefined, 30)];
    expect(organization({ repositories: [...pushed, row('d', undefined, undefined)] })).toEqual({
      kind: 'hive',
      pushed: 2,
      repositories: 3,
    });
    expect(
      organization({
        repositories: [...pushed, row('d', undefined, 99), row('e', undefined, 99)],
      }).kind,
    ).toBe('free-spirit');
    expect(
      organization({
        stats: stats({ truncated: true }),
        repositories: [...pushed, row('d', undefined, undefined)],
      }).kind,
    ).toBe('free-spirit');
    expect(organization({ repositories: pushed }).kind).toBe('free-spirit');

    const languages = ['Rust', 'Go', 'Python', 'C', 'Java'];
    expect(
      organization({ repositories: languages.map((language) => row(language, language, 100)) }),
    ).toEqual({ kind: 'polyglot', languages: 5, repositories: 5 });

    // Of languages of as many, the first by name, as the server compares names.
    expect(
      organization({
        repositories: [
          row('a', 'TypeScript', 100),
          row('b', 'TypeScript', 100),
          row('c', 'Go', 100),
          row('d', 'Go', 100),
        ],
      }),
    ).toEqual({ kind: 'specialist', language: 'Go', count: 2, repositories: 4 });

    expect(organization({ stats: stats({ forks: 1_000 }) })).toEqual({
      kind: 'forge',
      forks: 1_000,
    });
    expect(organization({ stats: stats({ forks: 999 }) }).kind).toBe('free-spirit');
    expect(organization({ stats: stats({ stars: 1_000 }) })).toEqual({
      kind: 'lighthouse',
      stars: 1_000,
    });
    expect(organization({ stats: stats({ repositories: 100, truncated: true }) })).toEqual({
      kind: 'library',
      repositories: 100,
      truncated: true,
    });
    expect(organization({ stats: stats({ repositories: 99 }) }).kind).toBe('free-spirit');

    expect(
      organization({
        createdAt: daysAgo(5 * 365),
        repositories: [row('a', undefined, 29)],
      }),
    ).toEqual({ kind: 'guardian', years: 5 });
    expect(
      organization({ createdAt: daysAgo(5 * 365), repositories: [row('a', undefined, 30)] }).kind,
    ).toBe('free-spirit');
  });

  it('is scored on all its repositories, of 4 or more', () => {
    const personality = organizationPersonality(
      {
        ...ORGANIZATION,
        repositories: [
          row('a', 'Rust', 1),
          row('b', 'Rust', 40),
          row('c', 'Go', 2),
          row('d', 'Rust', undefined),
        ],
      },
      NOW,
    );
    expect(personality.scores).toEqual([
      { kind: 'activity', pushed: 2, repositories: 3 },
      { kind: 'focus', language: 'Rust', count: 3, repositories: 4 },
    ]);
    expect(
      organizationPersonality({ ...ORGANIZATION, stats: stats({ truncated: true }) }, NOW).scores,
    ).toEqual([]);
  });
});
