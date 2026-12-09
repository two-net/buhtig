// What Explore's page says (§4.26), kept apart from its logic so that it can be translated
// (NFR-UX-07), and from what the repository of the day says on the home pages too
// (`./today-messages.ts`). It tells what is on this BuhTig alone, never what is busy on GitHub
// (FR-EXPL-01).

import { exactNumber, monthDay, weekDate } from '../format/format';
import type { Sort } from './list';

export const EXPLORE_HEADING = 'Explore this BuhTig';

export const EXPLORE_LEDE =
  'Public repositories that people opened on this BuhTig, with their figures as it last fetched ' +
  'them. It lists repositories alone, never who opened them, and counts no views.';

/** FR-EXPL-01: how the list may be sorted. */
export const SORT = 'Sort by';
export const SORTS: Record<Sort, string> = {
  commits: 'Commits in 4 weeks',
  releases: 'Releases & milestones',
  stars: 'Stars',
};

export const LANGUAGE = 'Language';
export const ALL_LANGUAGES = 'All languages';
export const LIST = 'Repositories opened on this BuhTig';
export const PAGES = 'Pages';
export const PREVIOUS = 'Previous';
export const NEXT = 'Next';

export function pageLabel(page: number): string {
  return `Page ${exactNumber(page)}`;
}

/** How many repositories the list holds, as it is sorted and filtered. */
export function counted(total: number): string {
  return total === 1 ? '1 repository' : `${exactNumber(total)} repositories`;
}

/** A repository's latest release, such as "v2.0.0, Oct 10". */
export function releasedOn(tag: string, publishedAt: Date): string {
  return `${tag}, ${monthDay(publishedAt)}`;
}

/** FR-EXPL-02: the day a repository's figures were fetched, however long ago. */
export function asOf(day: Date): string {
  return `As of ${weekDate(day)}`;
}

/** What the list says when it holds nothing, as it is sorted, in `language` if it is filtered. */
export function nothingListed(sort: Sort, language: string | undefined): string {
  if (language !== undefined) {
    return `None of the repositories opened on this BuhTig in ${language}, as they are sorted.`;
  }
  switch (sort) {
    case 'commits':
      return 'None of the repositories opened on this BuhTig had commits in the last 4 weeks.';
    case 'releases':
      return 'None of the repositories opened on this BuhTig had a release or a milestone in the last 30 days.';
    case 'stars':
      return 'No public repository has been opened on this BuhTig yet. Open one, and it is listed here.';
  }
}

/** FR-EXPL-06: what a private instance says of Explore, which it has not. */
export const NOT_OFFERED = 'No Explore here';
export const NOT_OFFERED_TEXT =
  'This BuhTig is private, so it lists none of the repositories that its users opened.';

/** What Explore says when the server cannot list (NFR-UX-06). */
export const UNAVAILABLE = 'Explore cannot be shown right now. Try again in a moment.';
export const TRY_AGAIN = 'Try again';
