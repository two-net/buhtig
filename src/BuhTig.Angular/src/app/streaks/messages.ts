// What streaks and milestones say, kept apart from their logic so that it can be translated
// (NFR-UX-07). They say "weeks with commits", not "active weeks": commit activity counts the
// default branch alone.

import { exactNumber, weekDate } from '../format/format';

/** A count of weeks, `+` after it if there may be more, such as "12 weeks" or "52+ weeks". */
function weeks(count: number, more = false): string {
  return `${exactNumber(count)}${more ? '+' : ''} ${count === 1 ? 'week' : 'weeks'}`;
}

/** A count of commits in full, such as "1,234 commits". */
function commits(count: number): string {
  return `${exactNumber(count)} ${count === 1 ? 'commit' : 'commits'}`;
}

/** FR-STRK-01: what assistive technology calls the callouts of the commit-activity widget. */
export const CALLOUTS = 'Streaks and records';

/**
 * FR-STRK-01: the current streak, through this week or last, and whether it is the longest in
 * the last 52 weeks, such as "Commits 12 weeks in a row, through this week: the longest in the
 * last 52 weeks". One that may have started before them says so, as "52+ weeks", and is the
 * longest.
 */
export function currentStreakText(
  streak: { weeks: number; open: boolean },
  thisWeek: boolean,
  longest: boolean,
): string {
  const through = thisWeek ? 'this week' : 'last week';
  const most = longest && !streak.open ? ': the longest in the last 52 weeks' : '';
  return `Commits ${weeks(streak.weeks, streak.open)} in a row, through ${through}${most}`;
}

/**
 * FR-STRK-02: a record week, such as "Busiest week of the last 52: 142 commits, week of Nov 22,
 * 2026", or "142 commits this week so far" while the week goes on.
 */
export function recordWeekText(week: { start: Date; commits: number }, thisWeek: boolean): string {
  const when = thisWeek ? ' this week so far' : `, week of ${weekDate(week.start)}`;
  return `Busiest week of the last 52: ${commits(week.commits)}${when}`;
}

/**
 * FR-STRK-03: the longest streak, by the days its weeks start on, such as "Longest streak in the
 * last 52 weeks: 18 weeks, weeks of Mar 1, 2026 to Jun 28, 2026".
 */
export function longestStreakText(streak: { weeks: number; from: Date; to: Date }): string {
  return (
    `Longest streak in the last 52 weeks: ${weeks(streak.weeks)}, ` +
    `weeks of ${weekDate(streak.from)} to ${weekDate(streak.to)}`
  );
}

/**
 * FR-STRK-05: an organization's repository on a streak, as its row marks it, such as "12-week
 * streak".
 */
export function streakMarker(streak: { weeks: number; open: boolean }): string {
  return streak.open
    ? `${exactNumber(streak.weeks)}+ week streak`
    : `${exactNumber(streak.weeks)}-week streak`;
}

const ordinals = new Intl.PluralRules('en-US', { type: 'ordinal' });
const SUFFIXES: Partial<Record<Intl.LDMLPluralRule, string>> = { one: 'st', two: 'nd', few: 'rd' };

/** FR-STRK-04: a release that is a milestone, by its place, such as "100th release". */
export function milestone(number: number): string {
  return `${exactNumber(number)}${SUFFIXES[ordinals.select(number)] ?? 'th'} release`;
}
