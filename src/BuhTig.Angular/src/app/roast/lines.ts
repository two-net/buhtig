import {
  CommitActivity,
  IssuesAndPullRequests,
  LastPush,
  ListedRepository,
  OrganizationStats,
  Releases,
  Stats,
} from '../dashboard/resources';
import { currentStreak } from '../streaks/streaks';
import { Tone } from './tone';

/**
 * One line of Roast or toast, with the figures it tells (FR-ROAST-03, Table 4-4). The browser
 * words it (NFR-UX-07). No line names a person: each tells of the resource alone (FR-ROAST-04).
 */
export type Line =
  // A repository's toasts.
  /** `closed` of its `total` issues are closed. */
  | { kind: 'closes'; closed: number; total: number }
  /** `merged` of its `total` closed pull requests were merged. */
  | { kind: 'merges'; merged: number; total: number }
  /** Its `releases` latest releases came `apart` milliseconds apart, on average. */
  | { kind: 'ships'; releases: number; apart: number }
  /** It has had commits `weeks` weeks in a row, through this week or last, or more if `open`. */
  | { kind: 'streak'; weeks: number; open: boolean }
  /** The `share` of its commits in the last 52 weeks made from Monday to Friday. */
  | { kind: 'weekday'; share: number }
  /** It has `stars` stars. */
  | { kind: 'starred'; stars: number }
  /** It had commits in `weeks` of the last 52 weeks. */
  | { kind: 'steady'; weeks: number }
  /** It has made `releases` releases in all. */
  | { kind: 'released'; releases: number }
  /** It was created long ago, at `createdAt`, and has been pushed to lately. */
  | { kind: 'enduring'; createdAt: Date }
  // A repository's roasts.
  /** It has more issues `open` than `closed`. */
  | { kind: 'backlog'; open: number; closed: number }
  /** Only `merged` of its `total` closed pull requests were merged. */
  | { kind: 'tough'; merged: number; total: number }
  /** Its latest release came out long ago, at `publishedAt`, and it has been pushed to since. */
  | { kind: 'pending'; publishedAt: Date }
  /** The `share` of its commits in the last 52 weeks made on a Saturday or a Sunday. */
  | { kind: 'weekend'; share: number }
  /** It was last pushed to long ago, at `pushedAt`. */
  | { kind: 'resting'; pushedAt: Date }
  /** It has more `forks` than `stars`. */
  | { kind: 'forked'; forks: number; stars: number }
  /** It has `open` pull requests open, more than the `merged` it has merged. */
  | { kind: 'waiting'; open: number; merged: number }
  /** It has made no release, of `commits` in the last 52 weeks. */
  | { kind: 'unreleased'; commits: number }
  /** It had commits in only `weeks` of the last 52 weeks, a year or more after it was created. */
  | { kind: 'quiet'; weeks: number }
  // An organization's toasts.
  /** `pushed` of its `repositories` were pushed to in the last 30 days. */
  | { kind: 'busy'; pushed: number; repositories: number }
  /** `count` of its `repositories` are written mostly in `language`. */
  | { kind: 'language'; language: string; count: number; repositories: number }
  /**
   * Its repositories have `stars` stars, or, if it has more than BuhTig reads, the `repositories`
   * pushed to last do (FR-ORG-08).
   */
  | { kind: 'stars'; stars: number; repositories: number; truncated: boolean }
  /** Its repositories have `forks` forks, or the `repositories` pushed to last do, as `stars`. */
  | { kind: 'spread'; forks: number; repositories: number; truncated: boolean }
  /** Its `repositories` are written mostly in `languages` languages, as many as they have. */
  | { kind: 'polyglot'; languages: number; repositories: number }
  // An organization's roasts.
  /** `older` of its `repositories` were last pushed to more than a year ago. */
  | { kind: 'attic'; older: number; repositories: number }
  /** `archived` of its `repositories` are archived. */
  | { kind: 'archived'; archived: number; repositories: number }
  /** `forks` of its `repositories` are forks. */
  | { kind: 'forks'; forks: number; repositories: number }
  /** `undescribed` of its `repositories` have no description. */
  | { kind: 'undescribed'; undescribed: number; repositories: number }
  /** `starless` of its `repositories` have no stars. */
  | { kind: 'starless'; starless: number; repositories: number }
  /** Nothing of the `tone` holds, which claims no figure. */
  | { kind: 'nothing'; tone: Tone };

/** The most lines that Roast or toast tells (FR-ROAST-03). */
export const MAX_LINES = 3;

const DAY_MS = 24 * 60 * 60 * 1000;

/** The fewest issues, or closed pull requests, whose shares are worth telling. */
const MIN_ISSUES = 20;
/** The fewest commits whose shares by day are worth telling, as in FR-PLAY-03. */
const MIN_COMMITS = 20;
/** The fewest repositories of an organization whose shares are worth telling, as in FR-PLAY-03. */
const MIN_REPOSITORIES = 4;
/** The fewest releases whose pace is worth telling. */
const MIN_RELEASES = 3;
/** The fewest weeks in a row with commits worth a toast. */
const MIN_STREAK_WEEKS = 12;
/** The fewest forks worth a roast for outnumbering stars. */
const MIN_FORKS = 10;
/** The fewest stars of a repository or an organization worth a toast. */
const MIN_STARS = 1_000;
/** The fewest forks of an organization worth a toast. */
const MIN_ORGANIZATION_FORKS = 1_000;
/** The fewest of the 52 weeks with commits worth a toast for keeping steady. */
const MIN_STEADY_WEEKS = 40;
/** The most of the 52 weeks with commits, but one, for a quiet year. */
const MAX_QUIET_WEEKS = 4;
/** The fewest releases in all worth a toast. */
const MIN_RELEASES_IN_ALL = 25;
/** The fewest commits in the 52 weeks worth a roast for making no release. */
const MIN_UNRELEASED_COMMITS = 100;
/** The fewest years since a repository was created worth a toast for going on. */
const MIN_YEARS = 5;
/** The fewest primary languages of an organization's repositories worth a toast. */
const MIN_LANGUAGES = 5;

/** What a repository's Overview has read of it, each part unless it has not. */
export interface RepositoryFigures {
  archived: boolean;
  createdAt: Date | undefined;
  pushedAt: Date | undefined;
  stats: Stats | undefined;
  issues: IssuesAndPullRequests | undefined;
  releases: Releases | undefined;
  activity: CommitActivity | undefined;
}

/** What an organization's Overview has read of it, each part unless it has not. */
export interface OrganizationFigures {
  stats: OrganizationStats | undefined;
  repositories: ListedRepository[] | undefined;
  lastPush: LastPush | undefined;
}

type Rule<T> = (figures: T, now: number) => Line | undefined;

/**
 * The lines of `tone` about a repository as of `now`: the first 3 rules of the tone that hold, in
 * the order of Table 4-4, or else the one line that says none does (FR-ROAST-03). The same
 * figures on the same day give the same lines.
 */
export function repositoryLines(figures: RepositoryFigures, tone: Tone, now: number): Line[] {
  return lines(tone === 'toast' ? REPOSITORY_TOASTS : REPOSITORY_ROASTS, figures, tone, now);
}

/** The lines of `tone` about an organization, as `repositoryLines` tells a repository's. */
export function organizationLines(figures: OrganizationFigures, tone: Tone): Line[] {
  return lines(tone === 'toast' ? ORGANIZATION_TOASTS : ORGANIZATION_ROASTS, figures, tone, 0);
}

function lines<T>(rules: Rule<T>[], figures: T, tone: Tone, now: number): Line[] {
  const held: Line[] = [];
  for (const rule of rules) {
    const line = rule(figures, now);
    if (line !== undefined) {
      held.push(line);
      if (held.length === MAX_LINES) {
        break;
      }
    }
  }
  return held.length > 0 ? held : [{ kind: 'nothing', tone }];
}

/** The commits of the last 52 weeks by day, Sunday first, and in all, if worth telling. */
function weekdays(
  activity: CommitActivity | undefined,
): { days: number[]; total: number } | undefined {
  const days = activity?.weekdays;
  const total = days?.reduce((sum, commits) => sum + commits, 0) ?? 0;
  return days !== undefined && total >= MIN_COMMITS ? { days, total } : undefined;
}

/** A repository's closed pull requests, merged or not, if worth telling. */
function closedPulls(issues: IssuesAndPullRequests | undefined) {
  const pulls = issues?.pullRequests;
  const total = pulls ? pulls.merged + pulls.closed : 0;
  return pulls && total >= MIN_ISSUES ? { merged: pulls.merged, total } : undefined;
}

/** How many of the 52 weeks had commits, if the activity loaded. */
function weeksWithCommits(activity: CommitActivity | undefined): number | undefined {
  return activity?.weeks.filter((week) => week.commits > 0).length;
}

/** A repository's issues, if worth telling. */
function issueCounts(issues: IssuesAndPullRequests | undefined) {
  const counts = issues?.issues;
  return counts && counts.open + counts.closed >= MIN_ISSUES ? counts : undefined;
}

const REPOSITORY_TOASTS: Rule<RepositoryFigures>[] = [
  // Closes what it opens: 80% or more of 20 or more issues closed.
  ({ issues }) => {
    const counts = issueCounts(issues);
    const total = counts ? counts.open + counts.closed : 0;
    return counts && counts.closed * 5 >= total * 4
      ? { kind: 'closes', closed: counts.closed, total }
      : undefined;
  },
  // Merges help: 70% or more of 20 or more closed pull requests merged.
  ({ issues }) => {
    const pulls = closedPulls(issues);
    return pulls && pulls.merged * 10 >= pulls.total * 7 ? { kind: 'merges', ...pulls } : undefined;
  },
  // Ships often: 3 or more of its latest releases, about a month apart or less on average, the
  // latest in the last 2 months.
  ({ releases }, now) => {
    const listed = releases?.releases ?? [];
    const dates = listed.flatMap((release) => (release.publishedAt ? [release.publishedAt] : []));
    if (dates.length < MIN_RELEASES || dates.length < listed.length) {
      return undefined;
    }
    const times = dates.map((date) => date.getTime());
    const newest = Math.max(...times);
    const apart = (newest - Math.min(...times)) / (times.length - 1);
    return apart <= 31 * DAY_MS && now - newest <= 62 * DAY_MS
      ? { kind: 'ships', releases: times.length, apart }
      : undefined;
  },
  // On a roll: commits 12 weeks in a row or more, through this week or last, as FR-STRK-01
  // tells it.
  ({ activity, archived }, now) => {
    const streak = archived || !activity ? undefined : currentStreak(activity.weeks, now);
    return streak && streak.weeks >= MIN_STREAK_WEEKS
      ? { kind: 'streak', weeks: streak.weeks, open: streak.open }
      : undefined;
  },
  // A weekday rhythm: 95% or more of 20 or more commits from Monday to Friday.
  ({ activity }) => {
    const counted = weekdays(activity);
    const weekdaysOnly = counted ? counted.total - counted.days[0] - counted.days[6] : 0;
    return counted && weekdaysOnly * 20 >= counted.total * 19
      ? { kind: 'weekday', share: weekdaysOnly / counted.total }
      : undefined;
  },
  // Well starred: 1,000 stars or more.
  ({ stats }) =>
    stats && stats.stars >= MIN_STARS ? { kind: 'starred', stars: stats.stars } : undefined,
  // Steady: commits in 40 or more of the 52 weeks.
  ({ activity }) => {
    const weeks = weeksWithCommits(activity);
    return weeks !== undefined && weeks >= MIN_STEADY_WEEKS ? { kind: 'steady', weeks } : undefined;
  },
  // A seasoned shipper: 25 releases or more in all.
  ({ releases }) =>
    releases && releases.count >= MIN_RELEASES_IN_ALL
      ? { kind: 'released', releases: releases.count }
      : undefined,
  // Still going: not archived, created 5 years ago or more, and pushed to in the last 30 days.
  ({ archived, createdAt, pushedAt }, now) =>
    !archived &&
    createdAt &&
    pushedAt &&
    now - createdAt.getTime() >= MIN_YEARS * 365 * DAY_MS &&
    now - pushedAt.getTime() <= 30 * DAY_MS
      ? { kind: 'enduring', createdAt }
      : undefined,
];

const REPOSITORY_ROASTS: Rule<RepositoryFigures>[] = [
  // The backlog is winning: more of 20 or more issues open than closed.
  ({ issues }) => {
    const counts = issueCounts(issues);
    return counts && counts.open > counts.closed
      ? { kind: 'backlog', open: counts.open, closed: counts.closed }
      : undefined;
  },
  // A tough crowd: 30% or less of 20 or more closed pull requests merged.
  ({ issues }) => {
    const pulls = closedPulls(issues);
    return pulls && pulls.merged * 10 <= pulls.total * 3 ? { kind: 'tough', ...pulls } : undefined;
  },
  // Release pending: its latest release a year old or more, and a push 30 days or more after it.
  ({ releases, pushedAt }, now) => {
    const published = releases?.releases[0]?.publishedAt;
    return published &&
      pushedAt &&
      now - published.getTime() >= 365 * DAY_MS &&
      pushedAt.getTime() - published.getTime() >= 30 * DAY_MS
      ? { kind: 'pending', publishedAt: published }
      : undefined;
  },
  // A weekend project: 40% or more of 20 or more commits on Saturdays and Sundays, as in
  // FR-PLAY-03.
  ({ activity }) => {
    const counted = weekdays(activity);
    const weekend = counted ? counted.days[0] + counted.days[6] : 0;
    return counted && weekend * 5 >= counted.total * 2
      ? { kind: 'weekend', share: weekend / counted.total }
      : undefined;
  },
  // Resting: not archived, and last pushed to a year ago or more.
  ({ archived, pushedAt }, now) =>
    !archived && pushedAt && now - pushedAt.getTime() >= 365 * DAY_MS
      ? { kind: 'resting', pushedAt }
      : undefined,
  // More forks than stars, of 10 forks or more.
  ({ stats }) =>
    stats && stats.forks > stats.stars && stats.forks >= MIN_FORKS
      ? { kind: 'forked', forks: stats.forks, stars: stats.stars }
      : undefined,
  // Pull requests piling up: more of 20 or more open than merged.
  ({ issues }) => {
    const pulls = issues?.pullRequests;
    return pulls && pulls.open + pulls.merged >= MIN_ISSUES && pulls.open > pulls.merged
      ? { kind: 'waiting', open: pulls.open, merged: pulls.merged }
      : undefined;
  },
  // No release yet: not one release, of 100 or more commits in the 52 weeks.
  ({ releases, activity }) =>
    releases && releases.count === 0 && activity && activity.total >= MIN_UNRELEASED_COMMITS
      ? { kind: 'unreleased', commits: activity.total }
      : undefined,
  // A quiet year: created a year ago or more, not archived, and commits in 1 to 4 of the 52
  // weeks, so that a new repository is not teased for weeks before it was.
  ({ activity, archived, createdAt }, now) => {
    const yearOld = createdAt !== undefined && now - createdAt.getTime() >= 365 * DAY_MS;
    const weeks = archived || !yearOld ? undefined : weeksWithCommits(activity);
    return weeks !== undefined && weeks > 0 && weeks <= MAX_QUIET_WEEKS
      ? { kind: 'quiet', weeks }
      : undefined;
  },
];

/** The repositories that the organization's shares are of, unless they are too few to tell. */
function shareable(figures: OrganizationFigures): ListedRepository[] | undefined {
  const listed = figures.repositories;
  return figures.stats?.truncated === false && listed && listed.length >= MIN_REPOSITORIES
    ? listed
    : undefined;
}

/** The repositories of `pushes` in all, if they are worth telling shares of. */
function pushed(figures: OrganizationFigures): (LastPush & { total: number }) | undefined {
  const pushes = figures.lastPush;
  const total = pushes
    ? pushes.last7Days + pushes.last30Days + pushes.last12Months + pushes.older
    : 0;
  return pushes && figures.stats?.truncated === false && total >= MIN_REPOSITORIES
    ? { ...pushes, total }
    : undefined;
}

const ORGANIZATION_TOASTS: Rule<OrganizationFigures>[] = [
  // Busy: half or more of 4 or more repositories pushed to in the last 30 days.
  (figures) => {
    const pushes = pushed(figures);
    const recent = pushes ? pushes.last7Days + pushes.last30Days : 0;
    return pushes && recent * 2 >= pushes.total
      ? { kind: 'busy', pushed: recent, repositories: pushes.total }
      : undefined;
  },
  // Speaks a language: half or more of 4 or more repositories mostly in one, as in FR-PLAY-03.
  // Of languages of as many, the first by name.
  (figures) => {
    const listed = shareable(figures);
    if (!listed) {
      return undefined;
    }
    const counts = new Map<string, number>();
    for (const { language } of listed) {
      if (language) {
        counts.set(language, (counts.get(language) ?? 0) + 1);
      }
    }
    const [top] = [...counts].sort(([a, m], [b, n]) => n - m || (a < b ? -1 : a > b ? 1 : 0));
    return top && top[1] * 2 >= listed.length
      ? { kind: 'language', language: top[0], count: top[1], repositories: listed.length }
      : undefined;
  },
  // Well starred: 1,000 stars or more across its repositories.
  ({ stats }) =>
    stats && stats.stars >= MIN_STARS
      ? {
          kind: 'stars',
          stars: stats.stars,
          repositories: stats.repositories,
          truncated: stats.truncated,
        }
      : undefined,
  // Widely forked: 1,000 forks or more across its repositories, as well starred tells stars.
  ({ stats }) =>
    stats && stats.forks >= MIN_ORGANIZATION_FORKS
      ? {
          kind: 'spread',
          forks: stats.forks,
          repositories: stats.repositories,
          truncated: stats.truncated,
        }
      : undefined,
  // Polyglot: 5 or more primary languages among 4 or more repositories.
  (figures) => {
    const listed = shareable(figures);
    const languages = new Set(listed?.flatMap(({ language }) => (language ? [language] : [])));
    return listed && languages.size >= MIN_LANGUAGES
      ? { kind: 'polyglot', languages: languages.size, repositories: listed.length }
      : undefined;
  },
];

const ORGANIZATION_ROASTS: Rule<OrganizationFigures>[] = [
  // The attic is full: half or more of 4 or more repositories last pushed to over a year ago.
  (figures) => {
    const pushes = pushed(figures);
    return pushes && pushes.older * 2 >= pushes.total
      ? { kind: 'attic', older: pushes.older, repositories: pushes.total }
      : undefined;
  },
  // Quiet shelves: 30% or more of 4 or more repositories archived.
  (figures) => {
    const listed = shareable(figures);
    const archived = listed?.filter((repository) => repository.archived).length ?? 0;
    return listed && archived * 10 >= listed.length * 3
      ? { kind: 'archived', archived, repositories: listed.length }
      : undefined;
  },
  // Borrowed shelves: 40% or more of 4 or more repositories forks.
  (figures) => {
    const listed = shareable(figures);
    const forks = listed?.filter((repository) => repository.fork).length ?? 0;
    return listed && forks * 5 >= listed.length * 2
      ? { kind: 'forks', forks, repositories: listed.length }
      : undefined;
  },
  // Untold stories: 40% or more of 4 or more repositories with no description.
  (figures) => {
    const listed = shareable(figures);
    const undescribed = listed?.filter((repository) => !repository.description?.trim()).length ?? 0;
    return listed && undescribed * 5 >= listed.length * 2
      ? { kind: 'undescribed', undescribed, repositories: listed.length }
      : undefined;
  },
  // Stars are scarce: half or more of 4 or more repositories with no stars.
  (figures) => {
    const listed = shareable(figures);
    const starless = listed?.filter((repository) => repository.stars === 0).length ?? 0;
    return listed && starless * 2 >= listed.length
      ? { kind: 'starless', starless, repositories: listed.length }
      : undefined;
  },
];
