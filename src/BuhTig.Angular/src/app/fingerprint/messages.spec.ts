import { hourRange, list, weekDate } from '../format/format';
import { FingerprintFigures } from './figures';
import {
  altText,
  contributorsCaption,
  fileName,
  figuresLine,
  genomeAlt,
  keyRows,
  languagesCaption,
  weeksCaption,
} from './messages';

const DAY = 24 * 60 * 60 * 1000;
const START = Date.UTC(2025, 11, 7);
const WEEKS = Array.from({ length: 52 }, (_, index) => ({
  start: new Date(START + index * 7 * DAY),
  commits: index === 40 ? 100 : 10,
}));

const FIGURES: FingerprintFigures = {
  weeks: WEEKS,
  languages: {
    languages: [
      { name: 'Rust', bytes: 750 },
      { name: 'TypeScript', bytes: 250 },
    ],
    other: 0,
    total: 1000,
  },
  hours: Array.from({ length: 24 }, (_, hour) => (hour === 14 ? 9 : 1)),
  contributors: 1,
  contributorCommits: [610],
  releases: [new Date(START + 3 * DAY)],
  stars: 12_345,
  forks: 1,
  createdAt: new Date(Date.UTC(2021, 0, 1)),
};

const UNKNOWN: FingerprintFigures = {
  weeks: undefined,
  languages: undefined,
  hours: undefined,
  contributors: undefined,
  contributorCommits: undefined,
  releases: undefined,
  stars: undefined,
  forks: undefined,
  createdAt: undefined,
};

describe("A fingerprint's words (FR-FING-03, FR-FING-05)", () => {
  it('gives the figures behind each part in a sentence, as its text alternative', () => {
    expect(altText('acme/rocket', FIGURES, 1, 1)).toBe(
      'Fingerprint of acme/rocket, drawn from its figures: 52 rings for 610 commits over 52 weeks; ' +
        `colored by ${list(['Rust 75%', 'TypeScript 25%'])}; swelling most at ${hourRange(14)}; ` +
        '1 strand for 1 contributor; 1 release dot.',
    );
    expect(altText('acme/rocket', UNKNOWN, 1, 0)).toBe(
      'Fingerprint of acme/rocket, drawn from figures not known yet.',
    );
  });

  it('says which figure shaped which part, with its figures', () => {
    expect(keyRows(FIGURES, 1, 1)).toEqual([
      {
        label: 'Rings',
        value: `52 weeks of commits, a ring each, oldest innermost: 610 in all, 100 in the busiest, the week of ${weekDate(WEEKS[40].start)}.`,
      },
      {
        label: 'Twist',
        value: `When the commits came: each ring starts as far round as the share made before its week. Half were made by the week of ${weekDate(WEEKS[30].start)}.`,
      },
      {
        label: 'Colors',
        value: `Languages by bytes, largest first, clockwise from where each ring starts: ${list(['Rust 75%', 'TypeScript 25%'])}.`,
      },
      {
        label: 'Outline',
        value: `Commits by hour of the day, midnight at the top, in committers' local time: the rings swell most at ${hourRange(14)}.`,
      },
      { label: 'Strands', value: '1 contributor: 1 strand to a ring.' },
      {
        label: 'Dots',
        value:
          "1 release of the latest five in the last 52 weeks, a dot each on its week's ring, at the hour it was published (UTC).",
      },
    ]);
  });

  it('says of each part whose figure is not known how it is drawn', () => {
    expect(keyRows(UNKNOWN, 1, 0).map((row) => row.value)).toEqual([
      'Commit activity, not known: every ring is drawn alike.',
      'No commits to turn the rings by.',
      'Languages, not known: the rings are gray.',
      'Commits by hour of the day, not known: the rings are round.',
      'Contributors, not known: one strand to a ring.',
      'Releases, not known.',
    ]);
    const none = keyRows(
      {
        ...UNKNOWN,
        weeks: WEEKS.map((week) => ({ ...week, commits: 0 })),
        languages: { languages: [], other: 0, total: 0 },
        releases: [],
      },
      1,
      0,
    );
    expect(none.map((row) => row.value)).toEqual([
      'No commits in the last 52 weeks: each ring is a dotted hairline.',
      'No commits to turn the rings by.',
      'No code in any language: the rings are gray.',
      'Commits by hour of the day, not known: the rings are round.',
      'Contributors, not known: one strand to a ring.',
      'None of the latest releases came in the last 52 weeks.',
    ]);
  });

  it("labels the genome's rows in words, naming no one", () => {
    expect(languagesCaption(FIGURES)).toBe('Rust 75% · TypeScript 25%');
    expect(weeksCaption(FIGURES)).toBe('610 commits · busiest week 100');
    expect(contributorsCaption(FIGURES)).toBe('1 contributor');
    expect(
      contributorsCaption({ ...FIGURES, contributors: 40, contributorCommits: [9, 8, 7] }),
    ).toBe('40 contributors · top 3 by commits');
    expect(genomeAlt('acme/rocket', UNKNOWN)).toBe(
      'Genome of acme/rocket: languages, Not known; last 52 weeks, Not known; contributors, Not known.',
    );
  });

  it('says its stars, forks and year below the name, and names its files', () => {
    expect(figuresLine(FIGURES)).toBe('12.3K stars · 1 forks · since 2021');
    expect(figuresLine(UNKNOWN)).toBe('');
    expect(fileName('acme/rocket', 'poster', 'svg')).toBe('acme-rocket-fingerprint-poster.svg');
  });
});
