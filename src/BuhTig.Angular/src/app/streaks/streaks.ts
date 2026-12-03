import { ListedRelease, Week } from '../dashboard/resources';
import { milestone } from './messages';

/** A week, in milliseconds, as GitHub counts weeks: from Sunday at midnight UTC. */
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** How many weeks GitHub's commit activity gives, which the chart shows (FR-REPO-03). */
const WEEKS = 52;

/**
 * The fewest weeks in a row with commits that make a streak worth telling, on a repository's
 * dashboard as on an organization's rows (FR-STRK-01, FR-STRK-05).
 */
export const MIN_STREAK = 4;

/** How many of the latest weeks, the one in progress among them, a record week is recent in. */
const RECENT_WEEKS = 4;

/** How many earlier weeks with commits a record week needs, lest a new repository's 3rd be one. */
const RECORD_AFTER = 8;

/** Weeks in a row with commits. */
export interface Streak {
  weeks: number;
  /** The Sunday its first week starts on, at midnight UTC. */
  from: Date;
  /** The Sunday its last week starts on, at midnight UTC. */
  to: Date;
  /** Whether it starts with the first of the 52 weeks, so that it may have started earlier. */
  open: boolean;
}

/** The Sunday at midnight UTC that starts the week of `now`, as GitHub's weeks start. */
export function weekStart(now: number): number {
  const day = new Date(now);
  return Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate() - day.getUTCDay());
}

/**
 * The longest streak of `weeks`, oldest first, the latest of those as long, as Highlights tell it
 * (FR-HIGH-02), unless no week had commits. Weeks follow one another only a week apart.
 */
export function longestStreak(weeks: Week[]): Streak | undefined {
  let longest: { first: number; last: number } | undefined;
  let first: number | undefined;
  weeks.forEach((week, index) => {
    if (week.commits === 0) {
      first = undefined;
      return;
    }
    if (first === undefined || !follows(weeks[index - 1], week)) {
      first = index;
    }
    // The latest of the longest, so `>=`.
    if (longest === undefined || index - first >= longest.last - longest.first) {
      longest = { first, last: index };
    }
  });
  return longest && streak(weeks, longest.first, longest.last);
}

/**
 * The streak that `weeks`, oldest first, end with as of `now` (FR-STRK-01), unless they end
 * without one. The week in progress does not end it until it is over, with or without commits.
 * Weeks that end before last week leave what came since unknown, so they have none.
 */
export function currentStreak(weeks: Week[], now: number): Streak | undefined {
  const thisWeek = weekStart(now);
  let last = weeks.length - 1;
  const latest = weeks[last];
  if (latest === undefined) {
    return undefined;
  }
  const start = latest.start.getTime();
  // At or after the start of this week, as when the browser's clock runs behind GitHub's.
  if (start >= thisWeek) {
    if (latest.commits === 0) {
      last -= 1;
      const before = weeks[last];
      if (before === undefined || start - before.start.getTime() !== WEEK_MS) {
        return undefined;
      }
    }
  } else if (start !== thisWeek - WEEK_MS) {
    return undefined;
  }
  if (weeks[last].commits === 0) {
    return undefined;
  }
  let first = last;
  while (first > 0 && follows(weeks[first - 1], weeks[first])) {
    first -= 1;
  }
  return streak(weeks, first, last);
}

/** The week of `weeks` with the most commits, the latest of those with as many, as Highlights. */
export function busiestWeek(weeks: Week[]): Week | undefined {
  return weeks.reduce<Week | undefined>(
    (busiest, week) =>
      week.commits > 0 && (busiest === undefined || week.commits >= busiest.commits)
        ? week
        : busiest,
    undefined,
  );
}

/**
 * The busiest of `weeks` when it is a record that is news as of `now` (FR-STRK-02): no other week
 * had as many commits, it is one of the last 4, the week in progress among them, and at least 8
 * weeks before it had commits.
 */
export function recordWeek(weeks: Week[], now: number): Week | undefined {
  const busiest = busiestWeek(weeks);
  if (busiest === undefined) {
    return undefined;
  }
  const start = busiest.start.getTime();
  const recent = start >= weekStart(now) - (RECENT_WEEKS - 1) * WEEK_MS;
  const unbeaten = weeks.every((week) => week === busiest || week.commits < busiest.commits);
  const before = weeks.filter((week) => week.commits > 0 && week.start.getTime() < start).length;
  return recent && unbeaten && before >= RECORD_AFTER ? busiest : undefined;
}

/**
 * Whether the `number`th release is a milestone (FR-STRK-04): 10, 25 or 50, or as many times 10,
 * 100 and so on.
 */
export function isMilestone(number: number | undefined): boolean {
  if (number === undefined || !Number.isInteger(number)) {
    return false;
  }
  for (let round = 10; round <= number; round *= 10) {
    if (number === round || number === round * 2.5 || number === round * 5) {
      return true;
    }
  }
  return false;
}

/** What marks `release` as a milestone, such as "100th release", if it is one (FR-STRK-04). */
export function milestoneOf(release: Pick<ListedRelease, 'number'>): string | undefined {
  return isMilestone(release.number) ? milestone(release.number!) : undefined;
}

/** Whether `week` follows `before` in a streak: a week after it, which had commits. */
function follows(before: Week | undefined, week: Week): boolean {
  return (
    before !== undefined &&
    before.commits > 0 &&
    week.start.getTime() - before.start.getTime() === WEEK_MS
  );
}

/** The streak of `weeks` from the `first`th to the `last`th. */
function streak(weeks: Week[], first: number, last: number): Streak {
  return {
    weeks: last - first + 1,
    from: weeks[first].start,
    to: weeks[last].start,
    open: first === 0 && weeks.length >= WEEKS,
  };
}
