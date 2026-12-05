// What Roast or toast says (§4.19), kept apart from its logic so that it can be translated
// (NFR-UX-07). Each line names the figure it comes from, so that it can be checked, and tells of
// the project, never of a person (FR-ROAST-04).

import { duration, exactNumber, percent, relativeTime, weekdayName } from '../format/format';
import type { Line } from './lines';
import type { Picture } from './picture';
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

/** FR-ROAST-08: what closes the box of a link that shares it. */
export const CLOSE = 'Close';

/** FR-ROAST-07: the heading of the dialog that shares the lines of `name`. */
export function shareLinesHeading(name: string): string {
  return `Share Roast or toast of ${name}`;
}

/** FR-ROAST-07: what the dialog says of the link that it shares. */
export const LINK_NOTE =
  'Whoever opens the link gets the lines that the figures give then, which may differ from these.';

/** FR-ROAST-09: the image of the lines, as the dialog heads it, and what it says of it. */
export const IMAGE = 'Image';
export const IMAGE_NOTE =
  'Drawn in your browser. It goes nowhere unless you copy or download it, and send it.';
export const IMAGE_COPIED = 'Image copied';
export const IMAGE_COPY_FAILED = "BuhTig couldn't copy the image. Download it instead.";
export const IMAGE_FAILED = "BuhTig couldn't draw the image in this browser.";

/** FR-ROAST-09: the image's alt text, to copy, so that whoever posts the image can give it. */
export const ALT_TEXT = 'Alt text';
export const COPY_ALT_TEXT = 'Copy alt text';
export const ALT_TEXT_COPIED = 'Alt text copied';
export const ALT_TEXT_COPY_FAILED =
  "BuhTig couldn't copy the alt text. Select it and copy it yourself.";

/** FR-ROAST-09: the footer of the image, with the day that its lines were told. */
export function pictureFooter(day: string): string {
  return `${ROAST_OR_TOAST} · ${day}`;
}

/** FR-ROAST-09: what the image says, in text, as its alt text (NFR-UX-02). */
export function pictureAlt(picture: Picture): string {
  const tone = TONES.find((option) => option.tone === picture.tone)?.label ?? picture.tone;
  return (
    `${ROAST_OR_TOAST} of ${picture.name}, in ${tone}, on ${picture.day}: ` +
    `${picture.lines.join(' ')} From BuhTig, at ${picture.address}.`
  );
}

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
    case 'starred':
      return `Well starred: ${count(line.stars, 'star', 'stars')}.`;
    case 'steady':
      return `Steady: commits in ${exactNumber(line.weeks)} of the last 52 weeks.`;
    case 'released':
      return `A seasoned shipper: ${count(line.releases, 'release', 'releases')}.`;
    case 'enduring':
      return `Still going: created ${relativeTime(line.createdAt, now)}, and pushed to in the last 30 days.`;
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
    case 'waiting':
      return `Pull requests are piling up: ${exactNumber(line.open)} open, ${exactNumber(line.merged)} merged.`;
    case 'unreleased':
      return `No release yet? ${count(line.commits, 'commit', 'commits')} in the last 52 weeks, and not one release.`;
    case 'quiet':
      return `A quiet year: commits in only ${exactNumber(line.weeks)} of the last 52 weeks.`;
    case 'busy':
      return `Busy: ${exactNumber(line.pushed)} of its ${exactNumber(line.repositories)} repositories were pushed to in the last 30 days.`;
    case 'language':
      return `Speaks ${line.language}: ${exactNumber(line.count)} of its ${exactNumber(line.repositories)} repositories are written mostly in it.`;
    case 'stars':
      return line.truncated
        ? `Well starred: ${count(line.stars, 'star', 'stars')} across the ${exactNumber(line.repositories)} repositories pushed to last.`
        : `Well starred: ${count(line.stars, 'star', 'stars')} across its repositories.`;
    case 'spread':
      return line.truncated
        ? `Widely forked: ${count(line.forks, 'fork', 'forks')} across the ${exactNumber(line.repositories)} repositories pushed to last.`
        : `Widely forked: ${count(line.forks, 'fork', 'forks')} across its repositories.`;
    case 'polyglot':
      return `Polyglot: its ${exactNumber(line.repositories)} repositories are written mostly in ${exactNumber(line.languages)} different languages.`;
    case 'attic':
      return `The attic is full: ${exactNumber(line.older)} of its ${exactNumber(line.repositories)} repositories haven't been pushed to in a year.`;
    case 'archived':
      return `Quiet shelves: ${exactNumber(line.archived)} of its ${exactNumber(line.repositories)} repositories are archived.`;
    case 'forks':
      return `Borrowed shelves: ${exactNumber(line.forks)} of its ${exactNumber(line.repositories)} repositories are forks.`;
    case 'undescribed':
      return `Untold stories: ${exactNumber(line.undescribed)} of its ${exactNumber(line.repositories)} repositories have no description.`;
    case 'starless':
      return `Stars are scarce: ${exactNumber(line.starless)} of its ${exactNumber(line.repositories)} repositories have none yet.`;
    case 'nothing':
      return line.tone === 'toast'
        ? 'Nothing to toast yet: no figure stands out.'
        : 'Nothing to roast: its figures hold up.';
  }
}
