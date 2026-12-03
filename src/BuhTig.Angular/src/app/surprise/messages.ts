/**
 * What "Surprise me" says (FR-SRCH-10), and what the dashboard it opens tells of its resource in
 * playful mode (FR-PLAY-03), kept apart from their logic so that it can be translated (NFR-UX-07).
 */
import { exactNumber, hourLabel, percent, weekDate, weekdayName } from '../format/format';
import type { Insight } from './insight';

export const SURPRISE_ME = 'Surprise me';

/** The label of "Surprise me" when what it opens is a repository in `language`. */
export function surpriseIn(language: string): string {
  return `Surprise me in ${language}`;
}

function commits(count: number): string {
  return count === 1 ? '1 commit' : `${exactNumber(count)} commits`;
}

/** One line about a repository or organization, from what BuhTig has cached of it. */
export function insightText(insight: Insight): string {
  switch (insight.kind) {
    case 'night':
      return `Night owls: ${percent(insight.share)} of its commits were made between ${hourLabel(22)} and ${hourLabel(6)}, in each committer's own time.`;
    case 'weekend':
      return `Weekend project? ${percent(insight.share)} of its commits in the past year landed on a Saturday or a Sunday.`;
    case 'weekday':
      return `${weekdayName(insight.day)} is its day: ${percent(insight.share)} of its commits in the past year landed on one.`;
    case 'busiest_week':
      return `Its busiest week of the past year began ${weekDate(insight.week)}, with ${commits(insight.commits)}.`;
    case 'language':
      return `${percent(insight.share)} of its repositories are written mostly in ${insight.language}.`;
  }
}
