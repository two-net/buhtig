import { hourOfWeek } from '../chart/messages';
import {
  Committers,
  Highlights,
  Hours,
  OrganizationHighlights,
} from '../dashboard/resources';
import { list, weekdayName } from '../format/format';
import { weekOf } from '../repository/messages';
import { streakOf } from './messages';
import { coverSlide, organizationSlides, repositorySlides, yearOf } from './slides';

/** Midnight UTC of a day. */
const day = (year: number, month: number, date: number) => new Date(Date.UTC(year, month - 1, date));

/** The Sunday that the last of 52 weeks from the Sunday `from` starts on. */
const lastWeek = (from: Date) => new Date(from.getTime() + 51 * 7 * 24 * 60 * 60 * 1_000);

/** The last 52 weeks of `acme/widget`. */
const YEAR: Highlights = {
  from: day(2025, 11, 9),
  to: day(2026, 11, 1),
  commits: 12_345,
  activeWeeks: 51,
  busiestWeek: { start: day(2026, 3, 1), commits: 240 },
  weekdays: [5, 3_000, 2_000, 4_000, 2_000, 1_330, 10],
  busiestWeekday: { day: 3, commits: 4_000 },
  longestRun: { weeks: 40, from: day(2026, 1, 25), to: day(2026, 11, 1) },
  releases: {
    count: 7,
    prereleases: 2,
    more: false,
    latest: {
      tag: 'v2.1.0',
      publishedAt: new Date('2026-10-01T12:00:00Z'),
      url: 'https://github.com/acme/widget/releases/tag/v2.1.0',
    },
  },
};

/** A year without commits or releases. */
const QUIET: Highlights = {
  ...YEAR,
  commits: 0,
  activeWeeks: 0,
  busiestWeek: undefined,
  weekdays: [0, 0, 0, 0, 0, 0, 0],
  busiestWeekday: undefined,
  longestRun: undefined,
  releases: { count: 0, prereleases: 0, more: false, latest: undefined },
};

const COMMITTERS: Committers = {
  committers: [{ login: 'octocat', avatarUrl: '', commits: 900 } as never],
  authors: 42,
  commits: 11_800,
  capped: false,
  tooLarge: false,
};

const HOURS: Hours = {
  hours: [],
  commits: 20_000,
  peak: { day: 2, hour: 14, commits: 310 },
  busiestDay: { day: 2, commits: 4_100 },
  busiestHour: { hour: 14, commits: 1_900 },
  tooLarge: false,
};

/** The last 52 weeks of the repositories of `acme`. */
const ORGANIZATION: OrganizationHighlights = {
  from: day(2025, 11, 9),
  to: day(2026, 11, 1),
  compared: 25,
  of: 112,
  truncated: false,
  commits: 5_340,
  activeRepositories: 21,
  weeks: [],
  busiestWeek: { start: day(2026, 3, 1), commits: 240 },
  mostActive: [
    { name: 'widget', path: '/acme/widget', visibility: 'public', commits: 1_200 },
    { name: 'vault', path: '/acme/vault', visibility: 'private', commits: 300 },
  ],
  fastestGrowing: [
    { name: 'gadget', path: '/acme/gadget', visibility: 'internal', before: 100, after: 340 },
  ],
  newRepositories: {
    count: 4,
    top: [
      { name: 'gizmo', path: '/acme/gizmo', visibility: 'public', stars: 30 },
      { name: 'secret', path: '/acme/secret', visibility: 'private', stars: 2 },
    ],
  },
};

describe('A year in review', () => {
  describe('names the year of the 52 weeks (FR-HIGH-11)', () => {
    it('when at most 3 of their days fall outside it', () => {
      // Jan 4, 2026 to Jan 2, 2027: 2 days of 2027.
      expect(yearOf(day(2026, 1, 4), lastWeek(day(2026, 1, 4)))).toBe(2026);
      // Dec 29, 2024 to Dec 27, 2025: 3 days of 2024.
      expect(yearOf(day(2024, 12, 29), lastWeek(day(2024, 12, 29)))).toBe(2025);
      // Jan 3, 2027 to Jan 1, 2028: 1 day of 2028.
      expect(yearOf(day(2027, 1, 3), lastWeek(day(2027, 1, 3)))).toBe(2027);
    });

    it('but not when more do, as through December, nor when the weeks are not known', () => {
      // Dec 28, 2025 to Dec 26, 2026: 4 days of 2025.
      expect(yearOf(day(2025, 12, 28), lastWeek(day(2025, 12, 28)))).toBeUndefined();
      // Dec 14, 2025 to Dec 12, 2026, as in December.
      expect(yearOf(day(2025, 12, 14), lastWeek(day(2025, 12, 14)))).toBeUndefined();
      expect(yearOf(YEAR.from, YEAR.to)).toBeUndefined();
      expect(yearOf(undefined, YEAR.to)).toBeUndefined();
      expect(yearOf(YEAR.from, undefined)).toBeUndefined();
    });
  });

  it('opens on the name, the year or else the dates, as the panel says them', () => {
    expect(coverSlide('acme/widget', 2026, 'Jan 4, 2026 – Jan 2, 2027')).toEqual({
      id: 'cover',
      label: 'acme/widget',
      figure: '2026 in review',
      context: ['Jan 4, 2026 – Jan 2, 2027'],
    });
    expect(coverSlide('acme/widget', undefined, 'Dec 14, 2025 – Dec 8, 2026')).toEqual({
      id: 'cover',
      label: 'acme/widget',
      figure: 'Year in review',
      context: ['Dec 14, 2025 – Dec 8, 2026'],
    });
    expect(coverSlide('acme/widget', undefined, undefined).context).toEqual(['The last 52 weeks']);
  });

  describe("of a repository's Highlights", () => {
    it('tells each figure, in order, a slide each', () => {
      expect(repositorySlides(YEAR, COMMITTERS, HOURS)).toEqual([
        {
          id: 'commits',
          label: 'Commits',
          figure: '12,345 commits',
          context: ['In 51 of the last 52 weeks'],
        },
        {
          id: 'week',
          label: 'Busiest week',
          figure: weekOf(YEAR.busiestWeek!.start),
          context: ['240 commits, its busiest week of 52'],
        },
        {
          id: 'day',
          label: 'Busiest day',
          figure: weekdayName(3),
          context: [
            '4,000 commits in the last 52 weeks, more than on any other day',
            'As GitHub counts days',
          ],
        },
        {
          id: 'streak',
          label: 'Longest streak',
          figure: '40 weeks in a row',
          context: [streakOf(YEAR.longestRun!.from, YEAR.longestRun!.to)],
        },
        {
          id: 'authors',
          label: 'Authors',
          figure: '42 authors',
          context: [
            'Made 11,800 commits in the last 52 weeks',
            'Merges and empty commits left out, as GitHub counts authors',
          ],
        },
        {
          id: 'releases',
          label: 'Releases',
          figure: '7 releases',
          context: ['Including 2 pre-releases', 'The latest: v2.1.0'],
        },
        {
          id: 'hour',
          label: 'Peak hour',
          figure: hourOfWeek(2, 14),
          context: [
            '310 commits at that hour, the most of the week',
            "Over all its history, in each committer's local time",
          ],
        },
      ]);
    });

    it('names no one, though its Highlights list who made the most commits', () => {
      const text = JSON.stringify(repositorySlides(YEAR, COMMITTERS, HOURS));
      expect(text).not.toContain('octocat');
    });

    it('says how many authors there are at least, when GitHub lists only some', () => {
      const [authors] = repositorySlides(QUIET, { ...COMMITTERS, capped: true }, undefined).filter(
        ({ id }) => id === 'authors',
      );
      expect(authors.figure).toBe('42+ authors');
      expect(authors.context).toContain(
        'GitHub lists only the 100 authors with the most commits of all time',
      );
    });

    it('says how many releases there are at least, when GitHub lists only the latest', () => {
      const [releases] = repositorySlides(
        { ...YEAR, releases: { count: 100, prereleases: 0, more: true, latest: undefined } },
        undefined,
        undefined,
      ).filter(({ id }) => id === 'releases');
      expect(releases).toEqual({ id: 'releases', label: 'Releases', figure: '100+ releases', context: [] });
    });

    it('leaves out each figure that is not known or is none, but its commits', () => {
      const ids = (slides: { id: string }[]) => slides.map(({ id }) => id);
      expect(ids(repositorySlides(QUIET, undefined, undefined))).toEqual(['commits']);
      expect(repositorySlides(QUIET, undefined, undefined)[0]).toEqual({
        id: 'commits',
        label: 'Commits',
        figure: 'No commits',
        context: ['In none of the last 52 weeks'],
      });
      // Parts that failed, or that GitHub does not count for the largest repositories.
      expect(ids(repositorySlides(YEAR, undefined, undefined))).toEqual([
        'commits',
        'week',
        'day',
        'streak',
        'releases',
      ]);
      expect(
        ids(
          repositorySlides(
            YEAR,
            { ...COMMITTERS, tooLarge: true },
            { ...HOURS, tooLarge: true },
          ),
        ),
      ).not.toContain('authors');
      expect(ids(repositorySlides(YEAR, { ...COMMITTERS, authors: undefined }, HOURS))).not.toContain(
        'authors',
      );
      expect(ids(repositorySlides(YEAR, { ...COMMITTERS, authors: 0 }, HOURS))).not.toContain(
        'authors',
      );
      expect(ids(repositorySlides(YEAR, COMMITTERS, { ...HOURS, peak: undefined }))).not.toContain(
        'hour',
      );
      // Authors whose commits GitHub does not count say only how many they are.
      const [authors] = repositorySlides(YEAR, { ...COMMITTERS, commits: undefined }, HOURS).filter(
        ({ id }) => id === 'authors',
      );
      expect(authors.context).toEqual([
        'Merges and empty commits left out, as GitHub counts authors',
      ]);
    });

    it('counts 1 in the singular', () => {
      const slides = repositorySlides(
        {
          ...YEAR,
          commits: 1,
          activeWeeks: 1,
          longestRun: { weeks: 1, from: day(2026, 3, 1), to: day(2026, 3, 1) },
          releases: { count: 1, prereleases: 1, more: false, latest: undefined },
        },
        { ...COMMITTERS, authors: 1, commits: 1 },
        undefined,
      );
      expect(slides.map(({ figure }) => figure)).toEqual([
        '1 commit',
        weekOf(YEAR.busiestWeek!.start),
        weekdayName(3),
        '1 week',
        '1 author',
        '1 release',
      ]);
      expect(slides[0].context).toEqual(['In 1 of the last 52 weeks']);
      expect(slides[3].context).toEqual([streakOf(day(2026, 3, 1), day(2026, 3, 1))]);
      expect(slides[5].context).toEqual(['Including 1 pre-release']);
    });
  });

  describe("of an organization's Highlights", () => {
    it('tells each figure, in order, a slide each, and marks repositories that are not public', () => {
      expect(organizationSlides(ORGANIZATION)).toEqual([
        {
          id: 'commits',
          label: 'Commits',
          figure: '5,340 commits',
          context: [
            'Across the 25 most-starred of its 112 repositories pushed to in the last 52 weeks',
            'Archived repositories and forks left out',
          ],
        },
        {
          id: 'week',
          label: 'Busiest week',
          figure: weekOf(ORGANIZATION.busiestWeek!.start),
          context: ['240 commits across its repositories, its busiest week of 52'],
        },
        {
          id: 'most-active',
          label: 'Most active',
          figure: 'widget',
          context: ['1,200 commits, the most of its repositories compared'],
        },
        {
          id: 'growing',
          label: 'Fastest-growing',
          figure: 'gadget · Internal',
          context: ['From 100 commits in the first 26 of the 52 weeks to 340 in the last 26'],
        },
        {
          id: 'new',
          label: 'New repositories',
          figure: '4 new repositories',
          context: [
            'Created in the last 52 weeks',
            `The most starred: ${list(['gizmo', 'secret · Private'])}`,
          ],
        },
      ]);
    });

    it('says when it compared all, or only those pushed to most recently', () => {
      const [all] = organizationSlides({ ...ORGANIZATION, compared: 1, of: 1 });
      expect(all.context[0]).toBe('Across its 1 repository pushed to in the last 52 weeks');
      const [truncated] = organizationSlides({ ...ORGANIZATION, truncated: true });
      expect(truncated.context).toContain(
        'Of those it pushed to most recently, as BuhTig reads no more',
      );
    });

    it('leaves out each figure it has none of, but its commits', () => {
      const slides = organizationSlides({
        ...ORGANIZATION,
        commits: 0,
        busiestWeek: undefined,
        mostActive: [],
        fastestGrowing: [],
        newRepositories: { count: 0, top: [] },
      });
      expect(slides.map(({ id }) => id)).toEqual(['commits']);
      expect(slides[0].figure).toBe('No commits');
      const [, , , , created] = organizationSlides({
        ...ORGANIZATION,
        newRepositories: { count: 1, top: [] },
      });
      expect(created).toEqual({
        id: 'new',
        label: 'New repositories',
        figure: '1 new repository',
        context: ['Created in the last 52 weeks'],
      });
    });
  });
});
