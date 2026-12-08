// What a year in review says, the story of a dashboard's Highlights one figure at a time
// (FR-HIGH-10 to FR-HIGH-15), kept apart from its logic so that it can be translated (NFR-UX-07).
// Its name, which titles need too, is in the main bundle's messages.

import { exactNumber, weekDate } from '../format/format';
import { YEAR_IN_REVIEW } from '../messages';

/** "commit" or "commits", as a count of them, such as 12, takes, after the count in full. */
export function commitCount(count: number): string {
  return `${exactNumber(count)} ${count === 1 ? 'commit' : 'commits'}`;
}

/**
 * FR-HIGH-11: what the cover calls the story: "2026 in review" when the 52 weeks are that year's,
 * and else its name alone, beside the period's dates.
 */
export function reviewOf(year: number | undefined): string {
  return year === undefined ? YEAR_IN_REVIEW : `${year} in review`;
}

/** FR-HIGH-11: what the cover says when the period's dates are not known. */
export const LAST_52_WEEKS = 'The last 52 weeks';

/** NFR-UX-02: what the story is, as assistive technology names it. */
export function reviewLabel(name: string): string {
  return `${YEAR_IN_REVIEW} of ${name}`;
}

/** WAI-ARIA: what the story and each of its slides are, as assistive technology says them. */
export const CAROUSEL = 'carousel';
export const SLIDE = 'slide';

/** NFR-UX-02: a slide, as assistive technology names it, such as "3 of 8: Busiest week". */
export function slideLabel(index: number, total: number, label: string): string {
  return `${position(index, total)}: ${label}`;
}

/** Where a slide is among them, such as "3 of 8". */
export function position(index: number, total: number): string {
  return `${exactNumber(index)} of ${exactNumber(total)}`;
}

/** FR-HIGH-12: the story's controls. */
export const PLAY = 'Play';
export const PAUSE = 'Pause';
export const PREVIOUS = 'Previous';
export const NEXT = 'Next';
export const CLOSE = 'Close';
export const SLIDES = 'Slides';
export const DOWNLOAD = 'Download image';

/** FR-HIGH-12: what Play does, for those who hover it. */
export const PLAY_HINT = 'Move on every few seconds, until paused';

/** FR-HIGH-13: the name of a slide's image when downloaded, such as `acme-rocket-year-in-review-3.png`. */
export function imageName(name: string, index: number): string {
  return `${name.replaceAll('/', '-')}-year-in-review-${index}.png`;
}

/** FR-HIGH-14: while the story waits for the Highlights it tells, and why it cannot tell them. */
export const PREPARING = 'Preparing the year in review…';
export { BACK_TO_HIGHLIGHTS } from '../highlights/messages';
export const CANNOT_LOAD =
  "The year in review couldn't load. Go back to Highlights and open it again in a moment.";

/** FR-HIGH-11: the slide that ends the story, on the whole panel. */
export const ALL_HIGHLIGHTS = 'All the Highlights';

/** FR-HIGH-11: what each slide is of, above its figure. */
export const COMMITS = 'Commits';
export const BUSIEST_WEEK = 'Busiest week';
export const BUSIEST_DAY = 'Busiest day';
export const LONGEST_STREAK = 'Longest streak';
export const AUTHORS = 'Authors';
export const RELEASES = 'Releases';
export const PEAK_HOUR = 'Peak hour';
export const MOST_ACTIVE = 'Most active';
export const FASTEST_GROWING = 'Fastest-growing';
export const NEW_REPOSITORIES = 'New repositories';

/** FR-HIGH-11: a figure of none, such as "No commits". */
export const NO_COMMITS = 'No commits';

/** FR-HIGH-11: how many of the 52 weeks had commits, such as "In 46 of the last 52 weeks". */
export function weeksWithCommits(weeks: number): string {
  return weeks === 0
    ? 'In none of the last 52 weeks'
    : `In ${exactNumber(weeks)} of the last 52 weeks`;
}

/** FR-HIGH-11: the busiest of the 52 weeks, such as "87 commits, its busiest week of 52". */
export function busiestWeekOf(commits: number): string {
  return `${commitCount(commits)}, its busiest week of 52`;
}

/** FR-HIGH-11: the busiest week of an organization's repositories compared. */
export function busiestWeekAcross(commits: number): string {
  return `${commitCount(commits)} across its repositories, its busiest week of 52`;
}

/** FR-HIGH-11: the busiest day of the week, after its name. */
export function busiestDayOf(commits: number): string {
  return `${commitCount(commits)} in the last 52 weeks, more than on any other day`;
}
export const AS_GITHUB_COUNTS_DAYS = 'As GitHub counts days';

/** FR-HIGH-11: the longest run of weeks with commits, such as "18 weeks in a row". */
export function inARow(weeks: number): string {
  return weeks === 1 ? '1 week' : `${exactNumber(weeks)} weeks in a row`;
}

/** FR-HIGH-11: the weeks of the longest run, by the days they start on. */
export function streakOf(from: Date, to: Date): string {
  return from.getTime() === to.getTime()
    ? `With commits in the week of ${weekDate(from)}`
    : `With commits every week from ${weekDate(from)} to ${weekDate(to)}`;
}

/**
 * FR-HIGH-11: how many authors made commits, and no one by name, such as "42 authors", or "100+
 * authors" when GitHub lists only those with the most commits of all time.
 */
export function authorsCount(authors: number, capped: boolean): string {
  return `${exactNumber(authors)}${capped ? '+' : ''} ${authors === 1 ? 'author' : 'authors'}`;
}

/** FR-HIGH-11: what the authors made, as GitHub counts them. */
export function authorsMade(commits: number): string {
  return `Made ${commitCount(commits)} in the last 52 weeks`;
}
export const NO_MERGES = 'Merges and empty commits left out, as GitHub counts authors';
export const CAPPED = 'GitHub lists only the 100 authors with the most commits of all time';

/** FR-HIGH-11: the releases of the period, such as "12 releases", or "100+ releases". */
export function releasesCount(count: number, more: boolean): string {
  return `${exactNumber(count)}${more ? '+' : ''} ${count === 1 ? 'release' : 'releases'}`;
}

/** FR-HIGH-11: how many of them were prereleases. */
export function prereleasesOf(count: number): string {
  return `Including ${exactNumber(count)} ${count === 1 ? 'pre-release' : 'pre-releases'}`;
}

/** FR-HIGH-11: the latest release that was not a prerelease. */
export function latestRelease(tag: string): string {
  return `The latest: ${tag}`;
}

/** FR-HIGH-11: the busiest hour of the week, which covers all of a repository's history. */
export function peakHourOf(commits: number): string {
  return `${commitCount(commits)} at that hour, the most of the week`;
}
export const ALL_TIME = "Over all its history, in each committer's local time";

/** FR-HIGH-11: which of an organization's repositories were compared, such as "Across 25 of 140 repositories". */
export function acrossCompared(compared: number, of: number): string {
  return compared === of
    ? `Across its ${exactNumber(of)} ${of === 1 ? 'repository' : 'repositories'} pushed to in the last 52 weeks`
    : `Across the ${exactNumber(compared)} most-starred of its ${exactNumber(of)} repositories ` +
        'pushed to in the last 52 weeks';
}
export const FORKS_LEFT_OUT = 'Archived repositories and forks left out';
export const TRUNCATED = 'Of those it pushed to most recently, as BuhTig reads no more';

/** FR-HIGH-11: the repository with the most commits. */
export function mostCommits(commits: number): string {
  return `${commitCount(commits)}, the most of its repositories compared`;
}

/** FR-HIGH-11: how the fastest-growing repository's commits grew. */
export function grewFrom(before: number, after: number): string {
  return (
    `From ${commitCount(before)} in the first 26 of the 52 weeks to ` +
    `${exactNumber(after)} in the last 26`
  );
}

/** FR-HIGH-11: the repositories created in the period, such as "14 new repositories". */
export function newRepositories(count: number): string {
  return `${exactNumber(count)} new ${count === 1 ? 'repository' : 'repositories'}`;
}
export const CREATED_IN_52_WEEKS = 'Created in the last 52 weeks';

/** FR-HIGH-11: the most starred of the new repositories. */
export function mostStarredOf(names: string): string {
  return `The most starred: ${names}`;
}

/** FR-HIGH-13: the footer of a slide's image: where it is from. */
export function madeWith(address: string): string {
  return `BuhTig · ${address}`;
}
