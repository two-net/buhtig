// What Roast or toast says (§4.19), kept apart from its logic so that it can be translated
// (NFR-UX-07). Each line names the figure it comes from, so that it can be checked, and tells of
// the project, never of a person (FR-ROAST-04).

import { duration, exactNumber, percent, relativeTime, weekdayName } from '../format/format';
import type { Line } from './lines';
import type { Tone } from './tone';

/** FR-ROAST-01: its name, as its toggle and its box are headed. */
export const ROAST_OR_TOAST = 'Roast or toast';

/** FR-ROAST-02: what assistive technology calls the choice of its tone. */
export const TONE = 'Tone';

/** FR-ROAST-02: the tones to choose from, Toast first. */
export const TONES: { tone: Tone; label: string }[] = [
  { tone: 'toast', label: 'Toast' },
  { tone: 'roast', label: 'Roast' },
];

/** A count of things in full, such as "1 star" or "1,234 stars". */
function count(value: number, one: string, many: string): string {
  return `${exactNumber(value)} ${value === 1 ? one : many}`;
}

/** `part` of `whole` as a share, such as "92%". */
function share(part: number, whole: number): string {
  return percent(part / whole);
}

/** FR-ROAST-03: one line of Roast or toast, as of `now`, as Table 4-4 words it. */
export function lineText(line: Line, now: number): string {
  switch (line.kind) {
    case 'closes':
      return `Closes what it opens: ${share(line.closed, line.total)} of its issues are closed, ${exactNumber(line.closed)} of ${exactNumber(line.total)}.`;
    case 'merges':
      return `Says yes to help: ${share(line.merged, line.total)} of its closed pull requests were merged, ${exactNumber(line.merged)} of ${exactNumber(line.total)}.`;
    case 'ships':
      return `Ships often: its ${exactNumber(line.releases)} latest releases came about ${duration(line.apart)} apart.`;
    case 'streak':
      return `On a roll: commits ${exactNumber(line.weeks)}${line.open ? '+' : ''} weeks in a row.`;
    case 'weekday':
      return `A weekday rhythm: ${percent(line.share)} of its commits in the last 52 weeks landed ${weekdayName(1)} to ${weekdayName(5)}.`;
    case 'backlog':
      return `The backlog is winning: ${count(line.open, 'issue', 'issues')} open, ${exactNumber(line.closed)} closed.`;
    case 'tough':
      return `Tough crowd: ${share(line.merged, line.total)} of its closed pull requests were merged, ${exactNumber(line.merged)} of ${exactNumber(line.total)}.`;
    case 'pending':
      return `Release pending? Its latest release came out ${relativeTime(line.publishedAt, now)}, and it has been pushed to since.`;
    case 'weekend':
      return `Weekend project? ${percent(line.share)} of its commits in the last 52 weeks landed on a ${weekdayName(6)} or a ${weekdayName(0)}.`;
    case 'resting':
      return `Resting, not retired? It was last pushed to ${relativeTime(line.pushedAt, now)}.`;
    case 'forked':
      return `More forks than stars: ${count(line.forks, 'fork', 'forks')}, ${count(line.stars, 'star', 'stars')}.`;
    case 'busy':
      return `Busy: ${exactNumber(line.pushed)} of its ${exactNumber(line.repositories)} repositories were pushed to in the last 30 days.`;
    case 'language':
      return `Speaks ${line.language}: ${exactNumber(line.count)} of its ${exactNumber(line.repositories)} repositories are written mostly in it.`;
    case 'stars':
      return line.truncated
        ? `Well starred: ${count(line.stars, 'star', 'stars')} across the ${exactNumber(line.repositories)} repositories pushed to last.`
        : `Well starred: ${count(line.stars, 'star', 'stars')} across its repositories.`;
    case 'attic':
      return `The attic is full: ${exactNumber(line.older)} of its ${exactNumber(line.repositories)} repositories haven't been pushed to in a year.`;
    case 'archived':
      return `Quiet shelves: ${exactNumber(line.archived)} of its ${exactNumber(line.repositories)} repositories are archived.`;
    case 'forks':
      return `Borrowed shelves: ${exactNumber(line.forks)} of its ${exactNumber(line.repositories)} repositories are forks.`;
    case 'nothing':
      return line.tone === 'toast'
        ? 'Nothing to toast yet: no figure stands out.'
        : 'Nothing to roast: its figures hold up.';
  }
}
