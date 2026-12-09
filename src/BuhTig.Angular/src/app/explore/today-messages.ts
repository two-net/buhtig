// What the repository of the day says (FR-EXPL-03, FR-EXPL-04), on the home pages and on Explore's,
// kept apart from its logic so that it can be translated (NFR-UX-07), and from what Explore's page
// alone says (`./messages.ts`), so that the home pages load none of it (NFR-PERF-02). It tells what
// is on this BuhTig alone, never what is busy on GitHub (FR-EXPL-01), and the server says the same
// in its link preview (`src/BuhTig/src/explore.rs`).

import { exactNumber, monthDay } from '../format/format';
import { milestoneText } from '../milestones/messages';
import { insightText } from '../surprise/messages';
import type { Reason } from './client';

export const REPOSITORY_OF_THE_DAY = 'Repository of the day';

/** What the repository of the day is, wherever it shows. */
export const PICKED_HERE =
  'Picked each day from the public repositories opened on this BuhTig, the same for everyone.';

/** The link from the repository of the day to Explore. */
export const MORE_ON_EXPLORE = 'More on Explore';

function commits(count: number): string {
  return count === 1 ? '1 commit' : `${exactNumber(count)} commits`;
}

/** FR-EXPL-02: a repository's commits in the last 4 weeks. */
export function commitsIn4Weeks(count: number): string {
  return `${commits(count)} in 4 weeks`;
}

/**
 * FR-EXPL-04: why the repository of the day is worth a look, as of `now`, such as "Passed 1,000
 * stars on Oct 15", "Released v2.0.0 on Oct 10", "42 commits in the last 4 weeks", or what
 * "Surprise me" would tell of it.
 */
export function reasonText(reason: Reason, now: number): string {
  switch (reason.kind) {
    case 'milestone':
      return `${milestoneText(reason.milestone, now)}.`;
    case 'release':
      return `Released ${reason.tag} on ${monthDay(reason.publishedAt)}.`;
    case 'commits':
      return `${commits(reason.commits)} in the last 4 weeks.`;
    case 'insight':
      return insightText(reason.insight);
    case 'stars':
      return reason.stars === 1
        ? 'Starred once on GitHub.'
        : `${exactNumber(reason.stars)} stars on GitHub.`;
  }
}
