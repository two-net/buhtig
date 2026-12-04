import {
  CommitActivity,
  IssuesAndPullRequests,
  ListedRelease,
  ListedRepository,
  OrganizationStats,
  Stats,
} from '../dashboard/resources';
import {
  Line,
  MAX_LINES,
  OrganizationFigures,
  RepositoryFigures,
  organizationLines,
  repositoryLines,
} from './lines';
import { lineText } from './messages';

const DAY = 24 * 60 * 60 * 1000;

/** Thursday 2026-10-22, at noon UTC: in the week from Sunday 2026-10-18, which goes on. */
const NOW = Date.parse('2026-10-22T12:00:00Z');

/** A repository of which nothing is known but that it was pushed to yesterday. */
const QUIET: RepositoryFigures = {
  archived: false,
  pushedAt: new Date(NOW - DAY),
  stats: undefined,
  issues: undefined,
  releases: undefined,
  activity: undefined,
};

function stats(stars: number, forks: number): Stats {
  return {
    stars,
    forks,
    watchers: 0,
    openIssues: 0,
    openPullRequests: 0,
    latestRelease: undefined,
  };
}

function issues(
  counts: { open: number; closed: number } | undefined,
  pulls?: { merged: number; closed: number },
): IssuesAndPullRequests {
  return {
    issues: counts,
    pullRequests: pulls ? { open: 0, ...pulls } : undefined,
    recent: [],
  };
}

/** Releases published `daysAgo`, the latest first, or undated for `undefined`. */
function releases(...daysAgo: (number | undefined)[]) {
  return {
    releases: daysAgo.map((days, index): ListedRelease => ({
      tag: `v${index}`,
      name: undefined,
      publishedAt: days === undefined ? undefined : new Date(NOW - days * DAY),
      url: undefined,
      prerelease: false,
      target: undefined,
      number: undefined,
    })),
    count: daysAgo.length,
  };
}

/** 52 weeks to this one, the last with `commits`, oldest first, and the commits by day. */
function activity(commits: number[], weekdays?: number[]): CommitActivity {
  const all = [...Array<number>(52 - commits.length).fill(0), ...commits];
  return {
    weeks: all.map((count, week) => ({
      start: new Date(Date.UTC(2025, 9, 26 + 7 * week)),
      commits: count,
    })),
    total: all.reduce((sum, count) => sum + count, 0),
    ...(weekdays ? { weekdays } : {}),
  };
}

const toasts = (figures: Partial<RepositoryFigures>) =>
  repositoryLines({ ...QUIET, ...figures }, 'toast', NOW);
const roasts = (figures: Partial<RepositoryFigures>) =>
  repositoryLines({ ...QUIET, ...figures }, 'roast', NOW);
const kinds = (lines: Line[]) => lines.map((line) => line.kind);

describe('repositoryLines (FR-ROAST-03, Table 4-4)', () => {
  it('says that nothing stands out when nothing holds, in either tone', () => {
    expect(toasts({})).toEqual([{ kind: 'nothing', tone: 'toast' }]);
    expect(roasts({})).toEqual([{ kind: 'nothing', tone: 'roast' }]);
  });

  it('toasts a repository that closes 80% or more of 20 or more issues', () => {
    expect(toasts({ issues: issues({ open: 4, closed: 16 }) })).toEqual([
      { kind: 'closes', closed: 16, total: 20 },
    ]);
    expect(kinds(toasts({ issues: issues({ open: 5, closed: 19 }) }))).toEqual(['nothing']);
    expect(kinds(toasts({ issues: issues({ open: 3, closed: 16 }) }))).toEqual(['nothing']);
    // Issues turned off on GitHub.
    expect(kinds(toasts({ issues: issues(undefined) }))).toEqual(['nothing']);
  });

  it('toasts one that merges 70% or more of 20 or more closed pull requests', () => {
    expect(toasts({ issues: issues(undefined, { merged: 14, closed: 6 }) })).toEqual([
      { kind: 'merges', merged: 14, total: 20 },
    ]);
    expect(kinds(toasts({ issues: issues(undefined, { merged: 13, closed: 7 }) }))).toEqual([
      'nothing',
    ]);
    expect(kinds(toasts({ issues: issues(undefined, { merged: 19, closed: 0 }) }))).toEqual([
      'nothing',
    ]);
  });

  it('toasts one whose 3 or more latest releases came a month apart or less, the latest lately', () => {
    expect(toasts({ releases: releases(10, 30, 50) })).toEqual([
      { kind: 'ships', releases: 3, apart: 20 * DAY },
    ]);
    expect(kinds(toasts({ releases: releases(10, 41, 72) }))).toEqual(['ships']);
    expect(kinds(toasts({ releases: releases(10, 42, 74) }))).toEqual(['nothing']);
    expect(kinds(toasts({ releases: releases(63, 70, 80) }))).toEqual(['nothing']);
    expect(kinds(toasts({ releases: releases(10, 20) }))).toEqual(['nothing']);
    // Of releases it cannot date, it cannot tell the pace.
    expect(kinds(toasts({ releases: releases(10, undefined, 20, 30) }))).toEqual(['nothing']);
  });

  it('toasts one with commits 12 weeks in a row or more, unless archived (FR-STRK-01)', () => {
    expect(toasts({ activity: activity(Array(12).fill(1)) })).toEqual([
      { kind: 'streak', weeks: 12, open: false },
    ]);
    expect(toasts({ activity: activity(Array(52).fill(1)) })).toEqual([
      { kind: 'streak', weeks: 52, open: true },
    ]);
    expect(kinds(toasts({ activity: activity(Array(11).fill(1)) }))).toEqual(['nothing']);
    expect(kinds(toasts({ activity: activity(Array(12).fill(1)), archived: true }))).toEqual([
      'nothing',
    ]);
  });

  it('toasts one with 95% or more of 20 or more commits made Monday to Friday', () => {
    const weekdays = (days: number[]) => activity([days.reduce((a, b) => a + b)], days);
    expect(toasts({ activity: weekdays([1, 19, 20, 20, 20, 20, 0]) })).toEqual([
      { kind: 'weekday', share: 0.99 },
    ]);
    expect(kinds(toasts({ activity: weekdays([3, 19, 20, 20, 20, 15, 3]) }))).toEqual(['nothing']);
    expect(kinds(toasts({ activity: weekdays([0, 19, 0, 0, 0, 0, 0]) }))).toEqual(['nothing']);
    // GitHub did not count them by day.
    expect(kinds(toasts({ activity: activity([100]) }))).toEqual(['nothing']);
  });

  it('roasts one with more of 20 or more issues open than closed', () => {
    expect(roasts({ issues: issues({ open: 11, closed: 10 }) })).toEqual([
      { kind: 'backlog', open: 11, closed: 10 },
    ]);
    expect(kinds(roasts({ issues: issues({ open: 10, closed: 10 }) }))).toEqual(['nothing']);
    expect(kinds(roasts({ issues: issues({ open: 19, closed: 0 }) }))).toEqual(['nothing']);
  });

  it('roasts one that merges 30% or less of 20 or more closed pull requests', () => {
    expect(roasts({ issues: issues(undefined, { merged: 6, closed: 14 }) })).toEqual([
      { kind: 'tough', merged: 6, total: 20 },
    ]);
    expect(kinds(roasts({ issues: issues(undefined, { merged: 7, closed: 13 }) }))).toEqual([
      'nothing',
    ]);
  });

  it('roasts one whose latest release is a year old, pushed to a month or more after it', () => {
    const published = new Date(NOW - 400 * DAY);
    expect(roasts({ releases: releases(400), pushedAt: new Date(NOW - 300 * DAY) })).toEqual([
      { kind: 'pending', publishedAt: published },
    ]);
    expect(kinds(roasts({ releases: releases(400), pushedAt: new Date(NOW - 370 * DAY) }))).toEqual(
      ['pending', 'resting'],
    );
    expect(kinds(roasts({ releases: releases(400), pushedAt: new Date(NOW - 371 * DAY) }))).toEqual(
      ['resting'],
    );
    expect(kinds(roasts({ releases: releases(364), pushedAt: new Date(NOW - DAY) }))).toEqual([
      'nothing',
    ]);
  });

  it('roasts one with 40% or more of 20 or more commits made on weekends, as a project', () => {
    const weekdays = (days: number[]) => activity([days.reduce((a, b) => a + b)], days);
    expect(roasts({ activity: weekdays([10, 6, 6, 6, 6, 6, 10]) })).toEqual([
      { kind: 'weekend', share: 0.4 },
    ]);
    expect(kinds(roasts({ activity: weekdays([10, 6, 6, 6, 6, 7, 9]) }))).toEqual(['nothing']);
    expect(kinds(roasts({ activity: weekdays([10, 0, 0, 0, 0, 0, 9]) }))).toEqual(['nothing']);
  });

  it('roasts one last pushed to a year ago or more, unless archived', () => {
    const pushedAt = new Date(NOW - 365 * DAY);
    expect(roasts({ pushedAt })).toEqual([{ kind: 'resting', pushedAt }]);
    expect(kinds(roasts({ pushedAt, archived: true }))).toEqual(['nothing']);
    expect(kinds(roasts({ pushedAt: new Date(NOW - 364 * DAY) }))).toEqual(['nothing']);
    expect(kinds(roasts({ pushedAt: undefined }))).toEqual(['nothing']);
  });

  it('roasts one with more forks than stars, of 10 forks or more', () => {
    expect(roasts({ stats: stats(9, 10) })).toEqual([{ kind: 'forked', forks: 10, stars: 9 }]);
    expect(kinds(roasts({ stats: stats(10, 10) }))).toEqual(['nothing']);
    expect(kinds(roasts({ stats: stats(0, 9) }))).toEqual(['nothing']);
  });

  it('tells at most 3 lines, in the order of the rules', () => {
    const all: Partial<RepositoryFigures> = {
      stats: stats(0, 100),
      issues: issues({ open: 30, closed: 0 }, { merged: 0, closed: 30 }),
      releases: releases(800),
      pushedAt: new Date(NOW - 400 * DAY),
      activity: activity([50], [25, 0, 0, 0, 0, 0, 25]),
    };
    expect(kinds(roasts(all))).toEqual(['backlog', 'tough', 'pending']);
    expect(MAX_LINES).toBe(3);
    const praised: Partial<RepositoryFigures> = {
      issues: issues({ open: 0, closed: 30 }, { merged: 30, closed: 0 }),
      releases: releases(1, 2, 3),
      activity: activity(Array(20).fill(5), [0, 20, 20, 20, 20, 20, 0]),
    };
    expect(kinds(toasts(praised))).toEqual(['closes', 'merges', 'ships']);
    expect(kinds(toasts({ ...praised, issues: undefined }))).toEqual([
      'ships',
      'streak',
      'weekday',
    ]);
    // The same figures on the same day, the same lines.
    expect(toasts(praised)).toEqual(toasts(praised));
  });
});

const ORGANIZATION: OrganizationStats = {
  repositories: 10,
  private: 0,
  internal: 0,
  stars: 0,
  forks: 0,
  openIssuesAndPullRequests: 0,
  topLanguage: undefined,
  truncated: false,
};

/** Repositories, each as `made` makes it of its index. */
function repositories(
  count: number,
  made: (index: number) => Partial<ListedRepository> = () => ({}),
): ListedRepository[] {
  return Array.from({ length: count }, (_, index) => ({
    name: `r${index}`,
    path: `/acme/r${index}`,
    description: undefined,
    language: undefined,
    stars: 0,
    forks: 0,
    openIssuesAndPullRequests: 0,
    pushedAt: undefined,
    fork: false,
    archived: false,
    visibility: 'public',
    topics: [],
    ...made(index),
  }));
}

const ORG: OrganizationFigures = {
  stats: ORGANIZATION,
  repositories: repositories(10),
  lastPush: { last7Days: 0, last30Days: 0, last12Months: 10, older: 0 },
};

const orgToasts = (figures: Partial<OrganizationFigures>) =>
  organizationLines({ ...ORG, ...figures }, 'toast');
const orgRoasts = (figures: Partial<OrganizationFigures>) =>
  organizationLines({ ...ORG, ...figures }, 'roast');

describe('organizationLines (FR-ROAST-03, Table 4-4)', () => {
  it('says that nothing stands out when nothing holds, in either tone', () => {
    expect(orgToasts({})).toEqual([{ kind: 'nothing', tone: 'toast' }]);
    expect(orgRoasts({})).toEqual([{ kind: 'nothing', tone: 'roast' }]);
  });

  it('toasts one with half or more of 4 or more repositories pushed to in the last 30 days', () => {
    expect(
      orgToasts({ lastPush: { last7Days: 1, last30Days: 1, last12Months: 2, older: 0 } }),
    ).toEqual([{ kind: 'busy', pushed: 2, repositories: 4 }]);
    expect(
      kinds(orgToasts({ lastPush: { last7Days: 1, last30Days: 1, last12Months: 1, older: 0 } })),
    ).toEqual(['nothing']);
    expect(
      kinds(orgToasts({ lastPush: { last7Days: 1, last30Days: 0, last12Months: 3, older: 0 } })),
    ).toEqual(['nothing']);
  });

  it('toasts one with half or more of 4 or more repositories in one language, the first by name of as many', () => {
    const languages = (...names: (string | undefined)[]) =>
      repositories(names.length, (index) => ({ language: names[index] }));
    expect(orgToasts({ repositories: languages('Rust', 'Go', 'Rust', undefined) })).toEqual([
      { kind: 'language', language: 'Rust', count: 2, repositories: 4 },
    ]);
    expect(orgToasts({ repositories: languages('Rust', 'Go', 'Rust', 'Go') })).toEqual([
      { kind: 'language', language: 'Go', count: 2, repositories: 4 },
    ]);
    expect(kinds(orgToasts({ repositories: languages('Rust', 'Go', 'C', 'Zig', 'Rust') }))).toEqual(
      ['nothing'],
    );
    expect(kinds(orgToasts({ repositories: languages('Rust', 'Rust', 'Go') }))).toEqual([
      'nothing',
    ]);
  });

  it('toasts one with 1,000 stars or more, saying so of those it read when it has more', () => {
    expect(orgToasts({ stats: { ...ORGANIZATION, stars: 1_000 } })).toEqual([
      { kind: 'stars', stars: 1_000, repositories: 10, truncated: false },
    ]);
    expect(
      orgToasts({ stats: { ...ORGANIZATION, stars: 5_000, repositories: 1_000, truncated: true } }),
    ).toEqual([{ kind: 'stars', stars: 5_000, repositories: 1_000, truncated: true }]);
    expect(kinds(orgToasts({ stats: { ...ORGANIZATION, stars: 999 } }))).toEqual(['nothing']);
  });

  it('roasts one with half or more of 4 or more repositories untouched for a year', () => {
    expect(
      orgRoasts({ lastPush: { last7Days: 1, last30Days: 0, last12Months: 1, older: 2 } }),
    ).toEqual([{ kind: 'attic', older: 2, repositories: 4 }]);
    expect(
      kinds(orgRoasts({ lastPush: { last7Days: 2, last30Days: 0, last12Months: 1, older: 1 } })),
    ).toEqual(['nothing']);
  });

  it('roasts one with 30% or more of 4 or more repositories archived, or 40% forks', () => {
    expect(
      orgRoasts({ repositories: repositories(10, (index) => ({ archived: index < 3 })) }),
    ).toEqual([{ kind: 'archived', archived: 3, repositories: 10 }]);
    expect(
      kinds(orgRoasts({ repositories: repositories(10, (index) => ({ archived: index < 2 })) })),
    ).toEqual(['nothing']);
    expect(orgRoasts({ repositories: repositories(10, (index) => ({ fork: index < 4 })) })).toEqual(
      [{ kind: 'forks', forks: 4, repositories: 10 }],
    );
    expect(
      kinds(orgRoasts({ repositories: repositories(10, (index) => ({ fork: index < 3 })) })),
    ).toEqual(['nothing']);
  });

  it('tells no shares of an organization with more repositories than it reads (FR-ORG-08)', () => {
    const truncated: Partial<OrganizationFigures> = {
      stats: { ...ORGANIZATION, truncated: true },
      repositories: repositories(10, () => ({ archived: true, fork: true, language: 'Rust' })),
      lastPush: { last7Days: 5, last30Days: 0, last12Months: 0, older: 5 },
    };
    expect(kinds(orgToasts(truncated))).toEqual(['nothing']);
    expect(kinds(orgRoasts(truncated))).toEqual(['nothing']);
    // Nor when it cannot tell, its stat cards having failed.
    expect(kinds(orgRoasts({ ...truncated, stats: undefined }))).toEqual(['nothing']);
  });
});

describe('lineText (FR-ROAST-03, NFR-UX-07)', () => {
  it('names the figure each line comes from', () => {
    const texts = (
      [
        { kind: 'closes', closed: 1_204, total: 1_310 },
        { kind: 'merges', merged: 340, total: 420 },
        { kind: 'ships', releases: 5, apart: 21 * DAY },
        { kind: 'streak', weeks: 52, open: true },
        { kind: 'weekday', share: 0.97 },
        { kind: 'backlog', open: 412, closed: 380 },
        { kind: 'tough', merged: 31, total: 140 },
        { kind: 'pending', publishedAt: new Date(NOW - 800 * DAY) },
        { kind: 'weekend', share: 0.62 },
        { kind: 'resting', pushedAt: new Date(NOW - 1_100 * DAY) },
        { kind: 'forked', forks: 120, stars: 1 },
        { kind: 'busy', pushed: 14, repositories: 20 },
        { kind: 'language', language: 'Rust', count: 12, repositories: 20 },
        { kind: 'stars', stars: 12_400, repositories: 20, truncated: false },
        { kind: 'stars', stars: 1_000_000, repositories: 1_000, truncated: true },
        { kind: 'attic', older: 11, repositories: 18 },
        { kind: 'archived', archived: 6, repositories: 15 },
        { kind: 'forks', forks: 8, repositories: 15 },
        { kind: 'nothing', tone: 'toast' },
        { kind: 'nothing', tone: 'roast' },
      ] satisfies Line[]
    ).map((line) => lineText(line, NOW));
    expect(texts).toEqual([
      'Closes what it opens: 91.9% of its issues are closed, 1,204 of 1,310.',
      'Says yes to help: 81% of its closed pull requests were merged, 340 of 420.',
      'Ships often: its 5 latest releases came about 3 weeks apart.',
      'On a roll: commits 52+ weeks in a row.',
      'A weekday rhythm: 97% of its commits in the last 52 weeks landed Monday to Friday.',
      'The backlog is winning: 412 issues open, 380 closed.',
      'Tough crowd: 22.1% of its closed pull requests were merged, 31 of 140.',
      'Release pending? Its latest release came out 2 years ago, and it has been pushed to since.',
      'Weekend project? 62% of its commits in the last 52 weeks landed on a Saturday or a Sunday.',
      'Resting, not retired? It was last pushed to 3 years ago.',
      'More forks than stars: 120 forks, 1 star.',
      'Busy: 14 of its 20 repositories were pushed to in the last 30 days.',
      'Speaks Rust: 12 of its 20 repositories are written mostly in it.',
      'Well starred: 12,400 stars across its repositories.',
      'Well starred: 1,000,000 stars across the 1,000 repositories pushed to last.',
      "The attic is full: 11 of its 18 repositories haven't been pushed to in a year.",
      'Quiet shelves: 6 of its 15 repositories are archived.',
      'Borrowed shelves: 8 of its 15 repositories are forks.',
      'Nothing to toast yet: no figure stands out.',
      'Nothing to roast: its figures hold up.',
    ]);
  });
});
