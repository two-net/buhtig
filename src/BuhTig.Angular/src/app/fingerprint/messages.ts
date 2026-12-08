// The words of a repository's fingerprint (§4.23), kept apart from its logic so that they can be
// translated (NFR-UX-07).

import { compactNumber, exactNumber, hourRange, list, percent, weekDate } from '../format/format';
import { fingerprintOf } from '../messages';
import type { FingerprintFigures } from './figures';

/** FR-FING-02: what the page says the picture is. */
export const INTRO =
  'A picture of this repository, drawn from its figures by fixed rules, so that the same figures always draw the same picture.';
export const FOR_FUN_LABEL = 'For fun';

/** FR-FING-04: the labelled band of its languages, activity and contributors. */
export const GENOME = 'Genome';
export const GENOME_NOTE =
  'Its languages, its last 52 weeks of commits and its contributors, as one band.';
export const GENOME_LABELS = {
  languages: 'Languages',
  weeks: '52 weeks',
  contributors: 'Contributors',
} as const;
export const NOT_KNOWN = 'Not known';

/** FR-FING-03, Table 4-8: which figure shaped which part. */
export const KEY = 'Which figure shaped which part';
export const KEY_HEADERS = ['Part', 'Drawn from'] as const;
export const PARTS = {
  rings: 'Rings',
  twist: 'Twist',
  colors: 'Colors',
  outline: 'Outline',
  strands: 'Strands',
  dots: 'Dots',
} as const;

/** FR-FING-06, Table 4-9: the downloads, and the sizes they come in. */
export const DOWNLOAD = 'Download';
export const SIZE = 'Size';
export const SIZE_NAMES = {
  readme: 'README banner',
  social: 'Social banner',
  phone: 'Phone wallpaper',
  desktop: 'Desktop wallpaper',
  poster: 'Poster',
} as const;
export const PREVIEW = 'Preview';
export const DRAWING = 'Drawing…';
export const DRAWN_HERE =
  "Drawn in your browser and sent to no one, in this page's light or dark theme.";
export const TOO_LARGE =
  "This browser couldn't draw a PNG this large. Download the SVG instead: it prints at any size.";
/** FR-DEMO-05: why sample data has none. */
export const NO_DOWNLOADS = 'There are no downloads of sample data.';

/** FR-FING-01: of whom there is none. */
export const PUBLIC_ONLY = 'A fingerprint is drawn only of a public repository.';
export const LOADING_FIGURES = 'Loading the figures to draw from…';

/** A number of things, as "1 strand" or "4 strands". */
function count(value: number, one: string, many: string): string {
  return `${exactNumber(value)} ${value === 1 ? one : many}`;
}

/** The size of an image, such as "1,280 × 320". */
export function sizeLabel(width: number, height: number): string {
  return `${exactNumber(width)} × ${exactNumber(height)}`;
}

/** The name a download is saved under, such as `owner-repo-fingerprint-poster.svg`. */
export function fileName(name: string, size: string, extension: 'png' | 'svg'): string {
  return `${name.replaceAll('/', '-')}-fingerprint-${size}.${extension}`;
}

/** The commits of all the weeks, and the busiest of them, if their activity is known. */
function weekly(figures: FingerprintFigures) {
  const weeks = figures.weeks;
  if (weeks === undefined || weeks.length === 0) {
    return undefined;
  }
  const total = weeks.reduce((sum, week) => sum + week.commits, 0);
  const busiest = weeks.reduce((most, week) => (week.commits > most.commits ? week : most));
  return { weeks, total, busiest };
}

/** Each language with its share, largest first, then "Other", such as "Rust 62.4%". */
function shares(figures: FingerprintFigures): string[] | undefined {
  const languages = figures.languages;
  if (languages === undefined || languages.total <= 0) {
    return undefined;
  }
  const named = languages.languages
    .filter((language) => language.bytes > 0)
    .map((language) => `${language.name} ${percent(language.bytes / languages.total)}`);
  return languages.other > 0
    ? [...named, `Other ${percent(languages.other / languages.total)}`]
    : named;
}

/** The hour of the day with the most commits, from midnight, if the punch card is known. */
function peakHour(figures: FingerprintFigures): number | undefined {
  const hours = figures.hours;
  if (hours === undefined) {
    return undefined;
  }
  const most = Math.max(...hours);
  return most > 0 ? hours.indexOf(most) : undefined;
}

/** Table 4-8, Rings: the commits of each week. */
export function ringsText(figures: FingerprintFigures): string {
  const known = weekly(figures);
  if (known === undefined) {
    return 'Commit activity, not known: every ring is drawn alike.';
  }
  if (known.total === 0) {
    return `No commits in the last ${known.weeks.length} weeks: each ring is a dotted hairline.`;
  }
  return `${known.weeks.length} weeks of commits, a ring each, oldest innermost: ${exactNumber(known.total)} in all, ${exactNumber(known.busiest.commits)} in the busiest, the week of ${weekDate(known.busiest.start)}.`;
}

/** Table 4-8, Twist: when in the weeks the commits came. */
export function twistText(figures: FingerprintFigures): string {
  const known = weekly(figures);
  if (known === undefined || known.total === 0) {
    return 'No commits to turn the rings by.';
  }
  let before = 0;
  const half = known.weeks.find((week) => (before += week.commits) * 2 >= known.total);
  return `When the commits came: each ring starts as far round as the share made before its week. Half were made by the week of ${weekDate((half ?? known.busiest).start)}.`;
}

/** Table 4-8, Colors: the languages, by bytes. */
export function colorsText(figures: FingerprintFigures): string {
  if (figures.languages === undefined) {
    return 'Languages, not known: the rings are gray.';
  }
  const named = shares(figures);
  return named === undefined
    ? 'No code in any language: the rings are gray.'
    : `Languages by bytes, largest first, clockwise from where each ring starts: ${list(named)}.`;
}

/** Table 4-8, Outline: the punch card's hours. */
export function outlineText(figures: FingerprintFigures): string {
  const hour = peakHour(figures);
  return hour === undefined
    ? 'Commits by hour of the day, not known: the rings are round.'
    : `Commits by hour of the day, midnight at the top, in committers' local time: the rings swell most at ${hourRange(hour)}.`;
}

/** Table 4-8, Strands: the contributors. */
export function strandsText(figures: FingerprintFigures, strands: number): string {
  const contributors = figures.contributors;
  return contributors === undefined
    ? 'Contributors, not known: one strand to a ring.'
    : `${count(contributors, 'contributor', 'contributors')}: ${count(strands, 'strand', 'strands')} to a ring.`;
}

/** Table 4-8, Dots: the latest releases. */
export function dotsText(figures: FingerprintFigures, dots: number): string {
  if (figures.releases === undefined) {
    return 'Releases, not known.';
  }
  return dots === 0
    ? 'None of the latest releases came in the last 52 weeks.'
    : `${count(dots, 'release', 'releases')} of the latest five in the last 52 weeks, a dot each on its week's ring, at the hour it was published (UTC).`;
}

/** Below the name on banners and the poster: its stars, its forks, and the year it began. */
export function figuresLine(figures: FingerprintFigures): string {
  const parts = [
    figures.stars === undefined ? undefined : `${compactNumber(figures.stars)} stars`,
    figures.forks === undefined ? undefined : `${compactNumber(figures.forks)} forks`,
    figures.createdAt === undefined ? undefined : `since ${figures.createdAt.getUTCFullYear()}`,
  ];
  return parts.filter((part) => part !== undefined).join(' · ');
}

/** FR-FING-04: what the genome's row of languages says. */
export function languagesCaption(figures: FingerprintFigures): string {
  const named = shares(figures);
  if (named === undefined) {
    return figures.languages === undefined ? NOT_KNOWN : 'No code';
  }
  return named.length > 3
    ? `${named.slice(0, 2).join(' · ')} · ${named.length - 2} more`
    : named.join(' · ');
}

/** FR-FING-04: what the genome's row of weeks says. */
export function weeksCaption(figures: FingerprintFigures): string {
  const known = weekly(figures);
  return known === undefined
    ? NOT_KNOWN
    : `${count(known.total, 'commit', 'commits')} · busiest week ${exactNumber(known.busiest.commits)}`;
}

/** FR-FING-04: what the genome's row of contributors says, naming no one. */
export function contributorsCaption(figures: FingerprintFigures): string {
  const contributors = figures.contributors;
  if (contributors === undefined) {
    return NOT_KNOWN;
  }
  const shown = figures.contributorCommits?.length ?? 0;
  return shown > 0 && shown < contributors
    ? `${count(contributors, 'contributor', 'contributors')} · top ${exactNumber(shown)} by commits`
    : count(contributors, 'contributor', 'contributors');
}

/** FR-FING-04: the genome's text alternative (NFR-UX-04). */
export function genomeAlt(name: string, figures: FingerprintFigures): string {
  return `Genome of ${name}: languages, ${languagesCaption(figures)}; last 52 weeks, ${weeksCaption(figures)}; contributors, ${contributorsCaption(figures)}.`;
}

/**
 * FR-FING-05: the picture's text alternative, in a sentence (NFR-UX-04), giving the figures
 * behind each part that is known.
 */
export function altText(
  name: string,
  figures: FingerprintFigures,
  strands: number,
  dots: number,
): string {
  const known = weekly(figures);
  const named = shares(figures);
  const hour = peakHour(figures);
  const clauses = [
    known === undefined
      ? undefined
      : `${count(known.weeks.length, 'ring', 'rings')} for ${count(known.total, 'commit', 'commits')} over ${count(known.weeks.length, 'week', 'weeks')}`,
    named === undefined ? undefined : `colored by ${list(named)}`,
    hour === undefined ? undefined : `swelling most at ${hourRange(hour)}`,
    figures.contributors === undefined
      ? undefined
      : `${count(strands, 'strand', 'strands')} for ${count(figures.contributors, 'contributor', 'contributors')}`,
    dots > 0 ? count(dots, 'release dot', 'release dots') : undefined,
  ].filter((clause) => clause !== undefined);
  return clauses.length === 0
    ? `${fingerprintOf(name)}, drawn from figures not known yet.`
    : `${fingerprintOf(name)}, drawn from its figures: ${clauses.join('; ')}.`;
}

/** FR-FING-03: the key, as rows of a table, each part with what it is drawn from. */
export function keyRows(
  figures: FingerprintFigures,
  strands: number,
  dots: number,
): { label: string; value: string }[] {
  return [
    { label: PARTS.rings, value: ringsText(figures) },
    { label: PARTS.twist, value: twistText(figures) },
    { label: PARTS.colors, value: colorsText(figures) },
    { label: PARTS.outline, value: outlineText(figures) },
    { label: PARTS.strands, value: strandsText(figures, strands) },
    { label: PARTS.dots, value: dotsText(figures, dots) },
  ];
}
