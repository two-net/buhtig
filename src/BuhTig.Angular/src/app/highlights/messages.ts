// What Highlights say in sentences, kept apart from their logic so that it can be translated
// (NFR-UX-07).

import { hourOfWeek } from '../chart/messages';
import { exactNumber, hourRange, weekDate, weekdayName } from '../format/format';

/** FR-HIGH-01: the heading of a repository's or an organization's Highlights. */
export function highlightsOf(name: string): string {
  return `Highlights · ${name}`;
}

/**
 * FR-HIGH-01: the period Highlights cover, from the day the first week starts on to the last day
 * of the last week, or to today while that week goes on, such as "Oct 26, 2025 – Oct 24, 2026".
 */
export function period(from: Date, to: Date): string {
  return `${weekDate(from)} – ${weekDate(to)}`;
}

/** FR-HIGH-10: the link of Highlights to their story, one figure at a time. */
export const PLAY_REVIEW = 'Play the year in review';

/** FR-HIGH-10: the way back from the year in review to the Highlights it tells. */
export const BACK_TO_HIGHLIGHTS = 'Back to Highlights';

/** FR-HIGH-10: a year in review whose code could not load, as after a new release (NFR-UX-06). */
export const REVIEW_FAILED = "The year in review couldn't open. Go back to Highlights and try again.";

/** FR-HIGH-01: where Highlights come from, as a screenshot of them shows it. */
export function madeWith(address: string): string {
  return `BuhTig · ${address}`;
}

/** "commit" or "commits", as a count of them, such as 12, takes. */
function commitsLabel(count: number): string {
  return count === 1 ? 'commit' : 'commits';
}

/** A count of commits in full, such as "1,234 commits". */
function commitCount(count: number): string {
  return `${exactNumber(count)} ${commitsLabel(count)}`;
}

/** "week" or "weeks", as a count of them, such as 12, takes. */
export function weeksLabel(count: number): string {
  return count === 1 ? 'week' : 'weeks';
}

/** FR-HIGH-02, FR-HIGH-07: the tiles of a repository's or an organization's Highlights. */
export const YEAR_IN_FIGURES = 'The year in figures';

/** FR-HIGH-02: the tiles of a repository's Highlights. */
export const COMMITS = 'Commits';
export const ACTIVE_WEEKS = 'Weeks with commits';
export const BUSIEST_WEEK = 'Busiest week';
export const LONGEST_RUN = 'Longest streak';
export const RELEASES = 'Releases';
export const NONE = 'None';
export const IN_52_WEEKS = 'In the last 52 weeks';

/** FR-HIGH-02: how many of the 52 weeks had commits, after their count, such as "of 52". */
export const OF_52 = 'of 52';

/** FR-HIGH-02: the weeks of the longest run of weeks with commits, by the days they start on. */
export function runOf(from: Date, to: Date): string {
  return from.getTime() === to.getTime()
    ? `Week of ${weekDate(from)}`
    : `Weeks of ${weekDate(from)} to ${weekDate(to)}`;
}

/** FR-HIGH-02: a figure that there is none of, because no week had commits. */
export const NO_COMMITS_YET = 'No commits';

/** FR-HIGH-04: the releases that may be more than those counted, such as "100+". */
export function atLeast(count: number): string {
  return `${exactNumber(count)}+`;
}

/** FR-HIGH-04: how many of the releases were prereleases, such as "Including 2 pre-releases". */
export function prereleases(count: number): string {
  return `Including ${exactNumber(count)} ${count === 1 ? 'pre-release' : 'pre-releases'}`;
}

/** FR-HIGH-04: the newest release of the period that is not a prerelease. */
export const LATEST = 'Latest:';
export const NO_RELEASES = 'None published';

/** FR-HIGH-02: a repository with no commits and no releases in the period. */
export const QUIET_YEAR = 'No commits or releases in the last 52 weeks.';

/** FR-HIGH-02: the chart of commits by day of the week. */
export const WEEKDAYS = 'Commits by day of the week';
export const WEEKDAYS_HEADERS = ['Day', 'Commits'] as const;
export const NO_WEEKDAYS = "GitHub doesn't count this repository's commits by day.";

/**
 * NFR-UX-04: the chart of commits by day of the week in a sentence, such as "Tuesday had the most
 * commits in the last 52 weeks, as GitHub counts the days: 312 of 1,326 commits."
 */
export function weekdaysDescription(day: number, commits: number, total: number): string {
  return (
    `${weekdayName(day)} had the most commits in the last 52 weeks, as GitHub counts the days: ` +
    `${exactNumber(commits)} of ${commitCount(total)}.`
  );
}

/** FR-HIGH-03: the top committers of the period. */
export const TOP_COMMITTERS = 'Top committers';
export const COMMITTERS_HEADERS = ['Committer', 'Commits'] as const;
export const NO_COMMITTERS = 'No commits by GitHub accounts in the last 52 weeks.';
export const TOO_MANY_COMMITTERS =
  "GitHub doesn't count the commits of repositories this large by author.";

/**
 * NFR-UX-04: the top committers in a sentence, such as "The 5 GitHub accounts with the most
 * commits in the last 52 weeks, of 23 authors with 812 commits."
 */
export function committersDescription(
  shown: number,
  authors: number | undefined,
  commits: number | undefined,
): string {
  const accounts = shown === 1 ? 'The GitHub account' : `The ${exactNumber(shown)} GitHub accounts`;
  const of =
    authors !== undefined && commits !== undefined
      ? `, of ${exactNumber(authors)} ${authors === 1 ? 'author' : 'authors'} with ` +
        `${commitCount(commits)}`
      : '';
  return `${accounts} with the most commits in the last 52 weeks${of}.`;
}

/** FR-HIGH-03: why the committers' commits may be fewer than the Commits tile's. */
export const NO_MERGES = 'Merges and empty commits are left out, as GitHub counts authors.';

/** FR-HIGH-03: GitHub lists only the 100 authors with the most commits of all time. */
export const CAPPED =
  'GitHub lists only the 100 authors with the most commits of all time, so others may have ' +
  'committed in this period too.';

/** FR-HIGH-05: the punch card of a repository's commits. */
export const PEAK_HOURS = 'Peak hours';
export const ALL_TIME = "All time, in committers' local time";
export const HOURS_HEADERS = ['Hour of the week', 'Commits'] as const;
export const NO_HOURS = 'No commits yet.';
export const TOO_MANY_HOURS =
  "GitHub doesn't count the commits of repositories this large by hour.";

/**
 * NFR-UX-04: the punch card in a sentence, such as "Wednesday, 14:00–15:00 is the busiest hour of
 * the week, with 25 of all 456 commits, in committers' local time. The busiest day is Tuesday,
 * and the busiest hour of the day 14:00–15:00."
 */
export function hoursDescription(
  total: number,
  peak: { day: number; hour: number; commits: number },
  day: number | undefined,
  hour: number | undefined,
): string {
  const busiest =
    day !== undefined && hour !== undefined
      ? ` The busiest day is ${weekdayName(day)}, and the busiest hour of the day ` +
        `${hourRange(hour)}.`
      : '';
  return (
    `${hourOfWeek(peak.day, peak.hour)} is the busiest hour of the week, with ` +
    `${exactNumber(peak.commits)} of all ${commitCount(total)}, in committers' local time.` +
    busiest
  );
}

/** FR-HIGH-07: the tiles of an organization's Highlights. */
export const ACTIVE_REPOSITORIES = 'Active repositories';
export const NEW_REPOSITORIES = 'New repositories';

/** FR-HIGH-07: how many repositories were compared, after the count of active ones. */
export function ofCompared(compared: number): string {
  return `of ${exactNumber(compared)} compared`;
}

/** FR-HIGH-07: the new repositories with the most stars, such as "Most starred: gizmo". */
export function mostStarred(names: string): string {
  return `Most starred: ${names}`;
}
export const NONE_CREATED = 'None created';

/** FR-HIGH-06: which repositories' commits were compared. */
export function compared(count: number, of: number): string {
  const repositories = of === 1 ? 'repository' : 'repositories';
  return count === of
    ? `Compared all ${exactNumber(of)} ${repositories} that were pushed to in the last 52 ` +
        'weeks, leaving out archived repositories and forks.'
    : `Compared the ${exactNumber(count)} most-starred of the ${exactNumber(of)} ` +
        `${repositories} that were pushed to in the last 52 weeks, leaving out archived ` +
        'repositories and forks.';
}

/** FR-ORG-08, FR-HIGH-06: an organization with more repositories than BuhTig reads. */
export function truncatedHighlights(name: string): string {
  return (
    `${name} has more repositories than BuhTig reads. Highlights cover those most recently ` +
    'pushed to.'
  );
}

/** FR-HIGH-06: an organization with no repository to compare. */
export const NOTHING_COMPARED =
  'No repositories were pushed to in the last 52 weeks, leaving out archived repositories and ' +
  'forks.';

/** FR-HIGH-07: the weekly commits of the repositories compared. */
export const COMMITS_PER_WEEK = 'Commits per week';
export const WEEKS_HEADERS = ['Week of', 'Commits'] as const;

/**
 * NFR-UX-04: the weekly commits in a sentence, such as "5,120 commits in the last 52 weeks. The
 * busiest week was that of Mar 1, 2026, with 240 commits."
 */
export function weeksDescription(total: number, busiest: { start: Date; commits: number }): string {
  return (
    `${commitCount(total)} in the last 52 weeks. The busiest week was that of ` +
    `${weekDate(busiest.start)}, with ${commitCount(busiest.commits)}.`
  );
}

/** FR-HIGH-07: the repositories with the most commits. */
export const MOST_ACTIVE = 'Most active';
export const MOST_ACTIVE_HEADERS = ['Repository', 'Commits'] as const;
export const NO_ACTIVE = 'No commits to the repositories compared in the last 52 weeks.';

/** NFR-UX-04: the most active repositories in a sentence. */
export function mostActiveDescription(name: string, commits: number): string {
  return `${name} had the most commits in the last 52 weeks, ${exactNumber(commits)}.`;
}

/** FR-HIGH-07: the repositories whose commits grew the most. */
export const FASTEST_GROWING = 'Fastest-growing';
export const GROWTH = 'Commits in the last 26 weeks, against the 26 before.';
export const NO_GROWTH = 'None of the repositories compared had more commits than before.';

/** FR-HIGH-07: how a repository's commits grew, as shown, such as "+240 (100 → 340)". */
export function growth(before: number, after: number): string {
  return `+${exactNumber(after - before)} (${exactNumber(before)} → ${exactNumber(after)})`;
}

/** FR-HIGH-07, NFR-UX-04: how a repository's commits grew, as assistive technology reads it. */
export function growthDescription(before: number, after: number): string {
  return (
    `${exactNumber(after - before)} more commits: ${exactNumber(after)} in the last 26 weeks, ` +
    `against ${exactNumber(before)} in the 26 before.`
  );
}
