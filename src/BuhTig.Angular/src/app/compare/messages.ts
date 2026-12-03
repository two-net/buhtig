// What a comparison says, kept apart from its logic so that it can be translated (NFR-UX-07). It
// gives both sides' figures and how far apart they are, and never calls either side better
// (FR-COMP-06).

import { LastPush } from '../dashboard/resources';
import { exactNumber, percent } from '../format/format';
import { commitsLabel } from '../repository/messages';

/** UI-04, FR-COMP-01: a comparison's title, such as "owner/repo vs other/repo · BuhTig". */
export function comparisonTitle(first: string, second: string): string {
  return `${first} vs ${second} · BuhTig`;
}

/** UI-04, FR-COMP-01: what a comparison is of, as its heading says, such as "a/b vs c/d". */
export function comparisonHeading(first: string, second: string): string {
  return `${first} vs ${second}`;
}

/** FR-COMP-01: the link to the comparison of the same two, the other way round. */
export const SWAP = 'Swap sides';

/** What each side is, for assistive technology, as the line that marks it shows (FR-COMP-03). */
export const SIDES = ['First side', 'Second side'] as const;

/** FR-COMP-01: both sides turned out to be one, as when one was renamed into the other. */
export function sameResource(name: string): string {
  return `Both sides are ${name}, as GitHub names them now. Compare it with another instead.`;
}

/** Said once both sides have loaded, or one cannot be shown, for assistive technology. */
export function comparisonLoaded(first: string, second: string): string {
  return `Comparison of ${first} and ${second} loaded.`;
}
export function comparisonIncomplete(first: string, second: string): string {
  return `Comparison of ${first} and ${second}: one side can't be shown.`;
}

/** FR-COMP-04, FR-COMP-05: the pairs of figures, and what each pair is of. */
export const FIGURES = 'Figures';
export const REPOSITORY_FIGURES = {
  stars: 'Stars',
  forks: 'Forks',
  watchers: 'Watching',
  openIssues: 'Open issues',
  openPullRequests: 'Open pull requests',
  latestRelease: 'Latest release',
} as const;
export const ORGANIZATION_FIGURES = {
  repositories: 'Repositories',
  stars: 'Total stars',
  forks: 'Total forks',
  topLanguage: 'Top language',
} as const;
export const DIFFERENCE = 'Difference';
export const SAME = 'Same';
export const NONE = 'None';
export const NO_RELEASES = 'No releases yet';

/** FR-COMP-04: both commit activities on one chart. */
export const COMMIT_ACTIVITY = 'Commit activity';
export const NO_COMMITS_EITHER =
  'Neither repository has commits to its default branch in the last year.';

/** A count of commits in full, such as "1,234 commits". */
function commits(count: number): string {
  return `${exactNumber(count)} ${commitsLabel(count)}`;
}

/**
 * NFR-UX-04: both commit activities in a sentence, such as "In the last 52 weeks, a/b had 1,234
 * commits to its default branch and c/d had 987, 247 apart."
 */
export function activityComparison(
  first: { name: string; total: number },
  second: { name: string; total: number },
): string {
  if (first.total === second.total) {
    return (
      `In the last 52 weeks, ${first.name} and ${second.name} each had ` +
      `${commits(first.total)} to their default branches.`
    );
  }
  return (
    `In the last 52 weeks, ${first.name} had ${commits(first.total)} to its default branch and ` +
    `${second.name} had ${exactNumber(second.total)}, ` +
    `${exactNumber(Math.abs(first.total - second.total))} apart.`
  );
}

/** NFR-UX-04: the headers of the commit-activity chart's table, of its weeks and both sides. */
export function activityHeaders(first: string, second: string): [string, string, string] {
  return ['Week of', first, second];
}

/** FR-COMP-04: each side's languages. */
export const LANGUAGES = 'Languages';
export const NO_LANGUAGES = 'No languages detected';
export const NO_LANGUAGES_EITHER = 'Neither repository has languages detected.';
export const OTHER = 'Other';

/**
 * NFR-UX-04: both sides' languages in a sentence, from each one's language with the most code and
 * its share of the code, of 1, if it has any. Such as "Most of a/b's code is TypeScript, 62.4%,
 * and most of c/d's is Rust, 91%."
 */
export function languagesComparison(
  first: { name: string; top: { name: string; share: number } | undefined },
  second: { name: string; top: { name: string; share: number } | undefined },
): string {
  const most = (side: typeof first) =>
    side.top === undefined
      ? `${side.name} has no languages detected`
      : `${side.name}'s largest share of code is ${side.top.name}, ${percent(side.top.share)}`;
  return `${most(first)}, and ${most(second)}.`;
}

/** NFR-UX-04: the headers of the languages' table, of each language and both sides' shares. */
export function languagesHeaders(first: string, second: string): [string, string, string] {
  return ['Language', first, second];
}

/** FR-COMP-05: both organizations' repositories by last push. */
export const LAST_PUSH = 'Last push';
export const NO_REPOSITORIES_EITHER = 'Neither organization has repositories.';

/**
 * NFR-UX-04: both organizations' last pushes in a sentence, by the shares of their repositories
 * pushed to in the last 30 days. Such as "30% of acme's repositories were pushed to in the last
 * 30 days, and 25% of other's."
 */
export function lastPushComparison(
  first: { name: string; lastPush: LastPush },
  second: { name: string; lastPush: LastPush },
): string {
  const recent = ({ lastPush }: typeof first) => {
    const total = lastPush.last7Days + lastPush.last30Days + lastPush.last12Months + lastPush.older;
    return percent(total === 0 ? 0 : (lastPush.last7Days + lastPush.last30Days) / total);
  };
  return (
    `${recent(first)} of ${first.name}'s repositories were pushed to in the last 30 days, ` +
    `and ${recent(second)} of ${second.name}'s.`
  );
}

/** NFR-UX-04: the headers of the last-push chart's table. */
export function lastPushHeaders(first: string, second: string): [string, string, string] {
  return ['Last push', first, second];
}

/** FR-COMP-05: a count of repositories with its share of all, such as "12 (30%)". */
export function countAndShare(count: number, share: number): string {
  return `${exactNumber(count)} (${percent(share)})`;
}
