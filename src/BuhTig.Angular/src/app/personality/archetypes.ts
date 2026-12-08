import {
  CommitActivity,
  Contributors,
  Hours,
  IssuesAndPullRequests,
  Languages,
  ListedRepository,
  OrganizationStats,
} from '../dashboard/resources';

// A repository's or an organization's personality (§4.22): an archetype, such as The Machine or
// The Shipmaster, and a few scores from 0 to 100%, told for fun from the figures that its
// dashboard reads anyway. The archetype is the first of Table 4-6 that holds, the rarest first,
// and the others that hold come after it, so that the same figures on the same day always give
// the same personality (FR-ARCH-02). Each archetype and score names the figure it comes from, so
// that it can be checked (FR-ARCH-03), and none names or singles out an account: when commits
// were made is the project's rhythm (FR-ARCH-04).
//
// The archetype card tells it by the same rules, on the server (`src/BuhTig/src/personality.rs`),
// from what the shared cache holds, so that the two agree (FR-SHARE-20): keep them alike. Shares
// are compared in whole numbers, never in floating point, so that both sides round alike.

/** A repository's archetype, with the figures it comes from (Table 4-6), in its order. */
export type RepositoryArchetype =
  /** It has `contributors` contributors. */
  | { kind: 'open-source-hero'; contributors: number }
  /** It published `releases` releases in the last 52 weeks, or more if `more`. */
  | { kind: 'shipmaster'; releases: number; more: boolean }
  /** `night` of its `commits` were made from 22:00 to 06:00, in committers' local time. */
  | { kind: 'night-owl'; night: number; commits: number }
  /** `weekend` of its `commits` in the last 52 weeks were made on Saturdays and Sundays. */
  | { kind: 'weekend-warrior'; weekend: number; commits: number }
  /** `languages` languages each have 5% or more of its code. */
  | { kind: 'polyglot'; languages: number }
  /** One contributor made `top` of its `commits`, naming no one. */
  | { kind: 'lone-wolf'; top: number; commits: number }
  /** It had commits in `weeks` of the last 52 weeks. */
  | { kind: 'machine'; weeks: number }
  /** `closed` of its `issues` are closed. */
  | { kind: 'bug-hunter'; closed: number; issues: number }
  /** `merged` of its `closed` pull requests were merged. */
  | { kind: 'reviewer'; merged: number; closed: number }
  /** It was created `years` years ago, and has been pushed to lately. */
  | { kind: 'guardian'; years: number }
  /** None of the others holds. */
  | { kind: 'free-spirit' };

/** An organization's archetype, with the figures it comes from (Table 4-6), in its order. */
export type OrganizationArchetype =
  /** It created `created` repositories in the last 52 weeks. */
  | { kind: 'explorer'; created: number }
  /** `pushed` of its `repositories` were pushed to in the last 30 days. */
  | { kind: 'hive'; pushed: number; repositories: number }
  /** Its `repositories` are written mostly in `languages` languages. */
  | { kind: 'polyglot'; languages: number; repositories: number }
  /** `count` of its `repositories` are written mostly in `language`. */
  | { kind: 'specialist'; language: string; count: number; repositories: number }
  /** Its repositories have `forks` forks. */
  | { kind: 'forge'; forks: number }
  /** Its repositories have `stars` stars. */
  | { kind: 'lighthouse'; stars: number }
  /** It has `repositories` repositories, or more if `truncated` (FR-ORG-08). */
  | { kind: 'library'; repositories: number; truncated: boolean }
  /** It was created `years` years ago, and a repository of it has been pushed to lately. */
  | { kind: 'guardian'; years: number }
  /** None of the others holds. */
  | { kind: 'free-spirit' };

/** A score from 0 to 100%, with the figures it comes from (Table 4-7). */
export type Score =
  /** `weeks` of the last `of` weeks had commits. */
  | { kind: 'consistency'; weeks: number; of: number }
  /**
   * `others` of the `commits` of the contributors listed were made by others than the one with
   * the most, of all its contributors if `whole`, or else of the 10 with the most.
   */
  | { kind: 'collaboration'; others: number; commits: number; whole: boolean }
  /** `closed` of its `issues` are closed. */
  | { kind: 'upkeep'; closed: number; issues: number }
  /** `pushed` of an organization's `repositories` were pushed to in the last 30 days. */
  | { kind: 'activity'; pushed: number; repositories: number }
  /** `count` of its `repositories` are written mostly in `language`, its top language. */
  | { kind: 'focus'; language: string; count: number; repositories: number };

/**
 * A resource's personality: its archetype, the others that hold, in their order, and its scores,
 * each only once its figure is known.
 */
export interface Personality<A> {
  archetype: A;
  also: A[];
  scores: Score[];
}

/** What a repository's Overview has read of it, each part unless it has not, or could not. */
export interface RepositoryFigures {
  archived: boolean;
  createdAt: Date | undefined;
  pushedAt: Date | undefined;
  activity: CommitActivity | undefined;
  /** Its punch card, only if the cache holds it fresh, as once Highlights fetched it (FR-ARCH-05). */
  hours: Hours | undefined;
  languages: Languages | undefined;
  contributors: Contributors | undefined;
  issues: IssuesAndPullRequests | undefined;
  /** The releases published in the last 52 weeks, as Highlights count them (FR-HIGH-04). */
  releases: { count: number; more: boolean } | undefined;
}

/** What an organization's Overview has read of it, each part unless it has not, or could not. */
export interface OrganizationFigures {
  createdAt: Date | undefined;
  stats: OrganizationStats | undefined;
  repositories: ListedRepository[] | undefined;
}

/** How many archetypes a repository may have, The Free Spirit with them, as "No. 7 of 11". */
export const REPOSITORY_ARCHETYPES = 11;
/** How many archetypes an organization may have. */
export const ORGANIZATION_ARCHETYPES = 9;

const DAY_MS = 24 * 60 * 60 * 1000;

/** The hours of the night, from 22:00 to 06:00, in each committer's local time. */
const NIGHT = [22, 23, 0, 1, 2, 3, 4, 5];

/**
 * The fewest commits, issues or closed pull requests that a share of them is told of, lest a
 * handful make a rhythm, as in FR-PLAY-03 and Table 4-4.
 */
const MIN_COMMITS = 20;
const MIN_ISSUES = 20;
/** The fewest of an organization's repositories that a share of them is told of. */
const MIN_REPOSITORIES = 4;
/** How many contributors a repository's widget lists, all of them if it has no more. */
const CONTRIBUTORS = 10;
/** How many of the languages a repository's chart names (FR-REPO-04). */
const LANGUAGES = 8;

const YEAR_DAYS = 365;
const RECENT_DAYS = 30;
/** The days of the last 52 weeks. */
const WEEKS_DAYS = 52 * 7;
const GUARDIAN_YEARS = 5;

// A repository's thresholds (Table 4-6).
const HERO_CONTRIBUTORS = 100;
const SHIPMASTER_RELEASES = 12;
const POLYGLOT_LANGUAGES = 5;
const MACHINE_WEEKS = 48;

// An organization's.
const EXPLORER_CREATED = 10;
const ORGANIZATION_LANGUAGES = 5;
const FORGE_FORKS = 1_000;
const LIGHTHOUSE_STARS = 1_000;
const LIBRARY_REPOSITORIES = 100;

type Rule<T, A> = (figures: T, now: number) => A | undefined;

/** A repository's personality as of `now`, from `figures`. */
export function repositoryPersonality(
  figures: RepositoryFigures,
  now: number,
): Personality<RepositoryArchetype> {
  const held = heldOf(REPOSITORY_RULES, figures, now);
  const scores: Score[] = [];
  const weeks = figures.activity?.weeks.map((week) => week.commits);
  if (weeks !== undefined && weeks.length > 0) {
    scores.push({ kind: 'consistency', weeks: active(weeks), of: weeks.length });
  }
  const contributors = contributorsOf(figures.contributors);
  if (contributors !== undefined) {
    const commits = sum(contributors.commits);
    const top = Math.max(0, ...contributors.commits);
    if (commits >= MIN_COMMITS) {
      scores.push({
        kind: 'collaboration',
        others: commits - top,
        commits,
        whole: contributors.whole,
      });
    }
  }
  const issues = enoughIssues(figures.issues);
  if (issues !== undefined) {
    scores.push({ kind: 'upkeep', closed: issues.closed, issues: issues.open + issues.closed });
  }
  return personality(held, { kind: 'free-spirit' }, scores);
}

/** An organization's personality as of `now`, from `figures`. */
export function organizationPersonality(
  figures: OrganizationFigures,
  now: number,
): Personality<OrganizationArchetype> {
  const held = heldOf(ORGANIZATION_RULES, figures, now);
  const scores: Score[] = [];
  const rows = shareable(figures);
  if (rows !== undefined) {
    const { pushed, of } = recentlyPushed(rows, now);
    if (of > 0) {
      scores.push({ kind: 'activity', pushed, repositories: of });
    }
    const [top] = languageCounts(rows);
    if (top !== undefined) {
      scores.push({
        kind: 'focus',
        language: top.language,
        count: top.count,
        repositories: rows.length,
      });
    }
  }
  return personality(held, { kind: 'free-spirit' }, scores);
}

/** The score, from 0 to 100, rounded half up. */
export function scorePercent(score: Score): number {
  switch (score.kind) {
    case 'consistency':
      return percentOf(score.weeks, score.of);
    case 'collaboration':
      return percentOf(score.others, score.commits);
    case 'upkeep':
      return percentOf(score.closed, score.issues);
    case 'activity':
      return percentOf(score.pushed, score.repositories);
    case 'focus':
      return percentOf(score.count, score.repositories);
  }
}

/** `part` of `whole` as a whole percent from 0 to 100, rounded half up, as the server rounds it. */
export function percentOf(part: number, whole: number): number {
  return whole === 0 ? 0 : Math.floor((part * 200 + whole) / (whole * 2));
}

/** Its place in Table 4-6, from 1, The Free Spirit last. */
export function repositoryNumber(archetype: RepositoryArchetype): number {
  return REPOSITORY_ORDER.indexOf(archetype.kind) + 1;
}

/** Its place in Table 4-6, from 1, The Free Spirit last. */
export function organizationNumber(archetype: OrganizationArchetype): number {
  return ORGANIZATION_ORDER.indexOf(archetype.kind) + 1;
}

const REPOSITORY_ORDER: RepositoryArchetype['kind'][] = [
  'open-source-hero',
  'shipmaster',
  'night-owl',
  'weekend-warrior',
  'polyglot',
  'lone-wolf',
  'machine',
  'bug-hunter',
  'reviewer',
  'guardian',
  'free-spirit',
];

const ORGANIZATION_ORDER: OrganizationArchetype['kind'][] = [
  'explorer',
  'hive',
  'polyglot',
  'specialist',
  'forge',
  'lighthouse',
  'library',
  'guardian',
  'free-spirit',
];

function heldOf<T, A>(rules: Rule<T, A>[], figures: T, now: number): A[] {
  return rules.flatMap((rule) => {
    const archetype = rule(figures, now);
    return archetype === undefined ? [] : [archetype];
  });
}

function personality<A>(held: A[], none: A, scores: Score[]): Personality<A> {
  const [archetype = none, ...also] = held;
  return { archetype, also, scores };
}

const REPOSITORY_RULES: Rule<RepositoryFigures, RepositoryArchetype>[] = [
  // The Open Source Hero: 100 or more contributors.
  ({ contributors }) => {
    const count = contributorsOf(contributors)?.count;
    return count !== undefined && count >= HERO_CONTRIBUTORS
      ? { kind: 'open-source-hero', contributors: count }
      : undefined;
  },
  // The Shipmaster: 12 or more releases in the last 52 weeks.
  ({ releases }) =>
    releases !== undefined && releases.count >= SHIPMASTER_RELEASES
      ? { kind: 'shipmaster', releases: releases.count, more: releases.more }
      : undefined,
  // The Night Owl: 30% or more of 20 or more commits from 22:00 to 06:00.
  ({ hours }) => {
    if (hours === undefined) {
      return undefined;
    }
    const { night, commits } = nightOf(hours.hours);
    return commits >= MIN_COMMITS && night * 10 >= commits * 3
      ? { kind: 'night-owl', night, commits }
      : undefined;
  },
  // The Weekend Warrior: 40% or more of 20 or more commits on Saturdays and Sundays.
  ({ activity }) => {
    const days = activity?.weekdays;
    if (days === undefined) {
      return undefined;
    }
    const weekend = days[0] + days[6];
    const commits = sum(days);
    return commits >= MIN_COMMITS && weekend * 5 >= commits * 2
      ? { kind: 'weekend-warrior', weekend, commits }
      : undefined;
  },
  // The Polyglot: 5 or more languages with 5% or more of the code each.
  ({ languages }) => {
    if (languages === undefined) {
      return undefined;
    }
    const { total } = languages;
    const many = languages.languages
      .slice(0, LANGUAGES)
      .filter((language) => total > 0 && language.bytes * 20 >= total).length;
    return many >= POLYGLOT_LANGUAGES ? { kind: 'polyglot', languages: many } : undefined;
  },
  // The Lone Wolf: one contributor made 90% or more of 20 or more commits, of all of them.
  ({ contributors }) => {
    const listed = contributorsOf(contributors);
    if (listed === undefined || !listed.whole || listed.commits.length === 0) {
      return undefined;
    }
    const commits = sum(listed.commits);
    const top = Math.max(...listed.commits);
    return commits >= MIN_COMMITS && top * 10 >= commits * 9
      ? { kind: 'lone-wolf', top, commits }
      : undefined;
  },
  // The Machine: commits in 48 or more of the last 52 weeks.
  ({ activity }) => {
    if (activity === undefined) {
      return undefined;
    }
    const weeks = active(activity.weeks.map((week) => week.commits));
    return weeks >= MACHINE_WEEKS ? { kind: 'machine', weeks } : undefined;
  },
  // The Bug Hunter: 90% or more of 20 or more issues closed.
  ({ issues }) => {
    const counts = enoughIssues(issues);
    if (counts === undefined) {
      return undefined;
    }
    const all = counts.open + counts.closed;
    return counts.closed * 10 >= all * 9
      ? { kind: 'bug-hunter', closed: counts.closed, issues: all }
      : undefined;
  },
  // The Reviewer: 80% or more of 20 or more closed pull requests merged.
  ({ issues }) => {
    const pulls = issues?.pullRequests;
    if (pulls === undefined) {
      return undefined;
    }
    const closed = pulls.merged + pulls.closed;
    return closed >= MIN_ISSUES && pulls.merged * 5 >= closed * 4
      ? { kind: 'reviewer', merged: pulls.merged, closed }
      : undefined;
  },
  // The Guardian: not archived, created 5 years ago or more, and pushed to in the last 30 days.
  ({ archived, createdAt, pushedAt }, now) => {
    const years = yearsSince(createdAt, now);
    return years !== undefined && !archived && recent(pushedAt, now)
      ? { kind: 'guardian', years }
      : undefined;
  },
];

const ORGANIZATION_RULES: Rule<OrganizationFigures, OrganizationArchetype>[] = [
  // The Explorer: 10 or more repositories created in the last 52 weeks.
  ({ repositories }, now) => {
    const created = (repositories ?? []).filter(
      ({ createdAt }) => createdAt !== undefined && now - createdAt.getTime() < WEEKS_DAYS * DAY_MS,
    ).length;
    return created >= EXPLORER_CREATED ? { kind: 'explorer', created } : undefined;
  },
  // The Hive: half or more of 4 or more repositories pushed to in the last 30 days.
  (figures, now) => {
    const rows = shareable(figures);
    if (rows === undefined) {
      return undefined;
    }
    const { pushed, of } = recentlyPushed(rows, now);
    return of > 0 && pushed * 2 >= of ? { kind: 'hive', pushed, repositories: of } : undefined;
  },
  // The Polyglot: 5 or more primary languages among 4 or more repositories.
  (figures) => {
    const rows = shareable(figures);
    const languages = rows === undefined ? 0 : languageCounts(rows).length;
    return rows !== undefined && languages >= ORGANIZATION_LANGUAGES
      ? { kind: 'polyglot', languages, repositories: rows.length }
      : undefined;
  },
  // The Specialist: half or more of 4 or more repositories mostly in one language; of languages
  // of as many, the first by name.
  (figures) => {
    const rows = shareable(figures);
    const [top] = rows === undefined ? [] : languageCounts(rows);
    return rows !== undefined && top !== undefined && top.count * 2 >= rows.length
      ? {
          kind: 'specialist',
          language: top.language,
          count: top.count,
          repositories: rows.length,
        }
      : undefined;
  },
  // The Forge: 1,000 forks or more across its repositories.
  ({ stats }) =>
    stats !== undefined && stats.forks >= FORGE_FORKS
      ? { kind: 'forge', forks: stats.forks }
      : undefined,
  // The Lighthouse: 1,000 stars or more across its repositories.
  ({ stats }) =>
    stats !== undefined && stats.stars >= LIGHTHOUSE_STARS
      ? { kind: 'lighthouse', stars: stats.stars }
      : undefined,
  // The Library: 100 repositories or more.
  ({ stats }) =>
    stats !== undefined && stats.repositories >= LIBRARY_REPOSITORIES
      ? { kind: 'library', repositories: stats.repositories, truncated: stats.truncated }
      : undefined,
  // The Guardian: created 5 years ago or more, with a repository pushed to in the last 30 days.
  ({ createdAt, repositories }, now) => {
    const years = yearsSince(createdAt, now);
    const { pushed } = recentlyPushed(repositories ?? [], now);
    return years !== undefined && pushed > 0 ? { kind: 'guardian', years } : undefined;
  },
];

/** A repository's contributors' commits, the most first, and whether all of them are listed. */
function contributorsOf(
  contributors: Contributors | undefined,
): { commits: number[]; count: number | undefined; whole: boolean } | undefined {
  if (contributors === undefined || contributors.tooLarge) {
    return undefined;
  }
  const { count } = contributors;
  return {
    commits: contributors.contributors.map((contributor) => contributor.commits),
    count,
    whole: count !== undefined && count <= CONTRIBUTORS,
  };
}

/** A repository's issues, if there are 20 or more. */
function enoughIssues(issues: IssuesAndPullRequests | undefined) {
  const counts = issues?.issues;
  return counts !== undefined && counts.open + counts.closed >= MIN_ISSUES ? counts : undefined;
}

/** The commits of a punch card's `hours` from 22:00 to 06:00, and in all. */
function nightOf(hours: number[][]): { night: number; commits: number } {
  let night = 0;
  let commits = 0;
  for (const day of hours) {
    for (const [hour, made] of day.entries()) {
      commits += made;
      if (NIGHT.includes(hour)) {
        night += made;
      }
    }
  }
  return { night, commits };
}

/** How many of `weeks` had commits. */
function active(weeks: number[]): number {
  return weeks.filter((commits) => commits > 0).length;
}

function sum(numbers: number[]): number {
  return numbers.reduce((total, number) => total + number, 0);
}

/** How many whole years before `now` a resource was created, if 5 or more. */
function yearsSince(createdAt: Date | undefined, now: number): number | undefined {
  if (createdAt === undefined) {
    return undefined;
  }
  const days = Math.trunc((now - createdAt.getTime()) / DAY_MS);
  return days >= GUARDIAN_YEARS * YEAR_DAYS ? Math.floor(days / YEAR_DAYS) : undefined;
}

/** Whether `pushedAt` was in the 30 days before `now`. */
function recent(pushedAt: Date | undefined, now: number): boolean {
  return pushedAt !== undefined && now - pushedAt.getTime() < RECENT_DAYS * DAY_MS;
}

/** The repositories that an organization's shares are of, unless too few, or not all. */
function shareable({ stats, repositories }: OrganizationFigures): ListedRepository[] | undefined {
  return stats?.truncated === false &&
    repositories !== undefined &&
    repositories.length >= MIN_REPOSITORIES
    ? repositories
    : undefined;
}

/**
 * How many of `rows` were pushed to in the 30 days before `now`, and of how many it is known when
 * they were, as the last-push chart counts them (FR-ORG-06).
 */
function recentlyPushed(rows: ListedRepository[], now: number): { pushed: number; of: number } {
  const pushes = rows.filter((row) => row.pushedAt !== undefined);
  return {
    pushed: pushes.filter((row) => recent(row.pushedAt, now)).length,
    of: pushes.length,
  };
}

/**
 * How many of `rows` have each primary language, that of the most first, and of those with as
 * many the first by name, compared as the server compares them, code unit by code unit.
 */
function languageCounts(rows: ListedRepository[]): { language: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const { language } of rows) {
    if (language !== undefined) {
      counts.set(language, (counts.get(language) ?? 0) + 1);
    }
  }
  return [...counts]
    .map(([language, count]) => ({ language, count }))
    .sort(
      (a, b) =>
        b.count - a.count || (a.language < b.language ? -1 : a.language > b.language ? 1 : 0),
    );
}
