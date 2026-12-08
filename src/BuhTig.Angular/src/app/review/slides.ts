// The slides of a year in review (FR-HIGH-11): one figure of a dashboard's Highlights each, with
// what makes it a figure worth telling, made from what the Highlights loaded, and no more.

import { hourOfWeek } from '../chart/messages';
import {
  Committers,
  Highlights,
  Hours,
  OrganizationHighlights,
} from '../dashboard/resources';
import { list, weekdayName } from '../format/format';
import { named } from '../organization/highlights';
import { weekOf } from '../repository/messages';
import {
  ALL_TIME,
  AS_GITHUB_COUNTS_DAYS,
  AUTHORS,
  BUSIEST_DAY,
  BUSIEST_WEEK,
  CAPPED,
  COMMITS,
  CREATED_IN_52_WEEKS,
  FASTEST_GROWING,
  FORKS_LEFT_OUT,
  LAST_52_WEEKS,
  LONGEST_STREAK,
  MOST_ACTIVE,
  NEW_REPOSITORIES,
  NO_COMMITS,
  NO_MERGES,
  PEAK_HOUR,
  RELEASES,
  TRUNCATED,
  acrossCompared,
  authorsCount,
  authorsMade,
  busiestDayOf,
  busiestWeekAcross,
  busiestWeekOf,
  commitCount,
  grewFrom,
  inARow,
  latestRelease,
  mostCommits,
  mostStarredOf,
  newRepositories,
  peakHourOf,
  prereleasesOf,
  releasesCount,
  reviewOf,
  streakOf,
  weeksWithCommits,
} from './messages';

/** One slide of a year in review: one figure, and what it says of it. */
export interface Slide {
  /** What it is of, for its file's name and its tests, such as `week`. */
  id: string;
  /** What the figure is of, above it, such as "Busiest week". */
  label: string;
  /** The figure, large, as text (NFR-UX-02), such as "Week of Mar 1, 2026". */
  figure: string;
  /** What it says of the figure, below it, line by line. */
  context: string[];
}

/** How long a day is, in milliseconds. */
const DAY_MS = 24 * 60 * 60 * 1_000;

/**
 * FR-HIGH-11: the year that the 52 weeks from the Sunday `from` to the week that starts on `to`
 * are, if they are one: if at most 3 of their days, counted in UTC as GitHub counts weeks, fall
 * outside it. Of 52 weeks of 7 days, that is so of about one in a year, whose first Sunday is
 * between Dec 29 and Jan 4. Otherwise, or when either is not known, none.
 */
export function yearOf(from: Date | undefined, to: Date | undefined): number | undefined {
  if (from === undefined || to === undefined) {
    return undefined;
  }
  const first = from.getTime();
  const last = to.getTime() + 6 * DAY_MS;
  if (last < first) {
    return undefined;
  }
  const year = new Date((first + last) / 2).getUTCFullYear();
  const start = Math.max(first, Date.UTC(year, 0, 1));
  const end = Math.min(last, Date.UTC(year, 11, 31));
  const days = Math.round((last - first) / DAY_MS) + 1;
  const inside = end < start ? 0 : Math.round((end - start) / DAY_MS) + 1;
  return days - inside <= 3 ? year : undefined;
}

/**
 * FR-HIGH-11: the slide that opens the story: the resource's name, and "2026 in review" when the
 * 52 weeks are that year's (`year`), or else the story's name with the period's dates, as the
 * panel says them.
 */
export function coverSlide(name: string, year: number | undefined, period: string | undefined): Slide {
  return {
    id: 'cover',
    label: name,
    figure: reviewOf(year),
    context: [period ?? LAST_52_WEEKS],
  };
}

/**
 * FR-HIGH-11: the slides of a repository's figures, in their order: its commits; its busiest week
 * and day; its longest streak; how many authors made its commits, naming none; its releases; and
 * its peak hour, of all its history. A slide whose figure is not known, as of a part that failed,
 * or that has none, is left out, but for its commits, which say so.
 */
export function repositorySlides(
  year: Highlights,
  committers: Committers | undefined,
  hours: Hours | undefined,
): Slide[] {
  const slides: Slide[] = [
    {
      id: 'commits',
      label: COMMITS,
      figure: year.commits === 0 ? NO_COMMITS : commitCount(year.commits),
      context: [weeksWithCommits(year.activeWeeks)],
    },
  ];
  if (year.busiestWeek && year.busiestWeek.commits > 0) {
    slides.push({
      id: 'week',
      label: BUSIEST_WEEK,
      figure: weekOf(year.busiestWeek.start),
      context: [busiestWeekOf(year.busiestWeek.commits)],
    });
  }
  if (year.busiestWeekday && year.busiestWeekday.commits > 0) {
    slides.push({
      id: 'day',
      label: BUSIEST_DAY,
      figure: weekdayName(year.busiestWeekday.day),
      context: [busiestDayOf(year.busiestWeekday.commits), AS_GITHUB_COUNTS_DAYS],
    });
  }
  if (year.longestRun && year.longestRun.weeks > 0) {
    slides.push({
      id: 'streak',
      label: LONGEST_STREAK,
      figure: inARow(year.longestRun.weeks),
      context: [streakOf(year.longestRun.from, year.longestRun.to)],
    });
  }
  if (
    committers &&
    !committers.tooLarge &&
    committers.authors !== undefined &&
    committers.authors > 0
  ) {
    slides.push({
      id: 'authors',
      label: AUTHORS,
      figure: authorsCount(committers.authors, committers.capped),
      context: [
        ...(committers.commits === undefined ? [] : [authorsMade(committers.commits)]),
        committers.capped ? CAPPED : NO_MERGES,
      ],
    });
  }
  if (year.releases.count > 0) {
    const { count, more, prereleases, latest } = year.releases;
    slides.push({
      id: 'releases',
      label: RELEASES,
      figure: releasesCount(count, more),
      context: [
        ...(prereleases > 0 ? [prereleasesOf(prereleases)] : []),
        ...(latest ? [latestRelease(latest.tag)] : []),
      ],
    });
  }
  if (hours && !hours.tooLarge && hours.peak && hours.peak.commits > 0) {
    slides.push({
      id: 'hour',
      label: PEAK_HOUR,
      figure: hourOfWeek(hours.peak.day, hours.peak.hour),
      context: [peakHourOf(hours.peak.commits), ALL_TIME],
    });
  }
  return slides;
}

/**
 * FR-HIGH-11: the slides of an organization's figures, in their order: the commits of its
 * repositories compared; their busiest week; the repository with the most commits, and that
 * whose commits grew the most; and the repositories it created. A slide whose figure it has
 * none of is left out, but for its commits, which say so.
 */
export function organizationSlides(year: OrganizationHighlights): Slide[] {
  const slides: Slide[] = [
    {
      id: 'commits',
      label: COMMITS,
      figure: year.commits === 0 ? NO_COMMITS : commitCount(year.commits),
      context: [
        acrossCompared(year.compared, year.of),
        FORKS_LEFT_OUT,
        ...(year.truncated ? [TRUNCATED] : []),
      ],
    },
  ];
  if (year.busiestWeek && year.busiestWeek.commits > 0) {
    slides.push({
      id: 'week',
      label: BUSIEST_WEEK,
      figure: weekOf(year.busiestWeek.start),
      context: [busiestWeekAcross(year.busiestWeek.commits)],
    });
  }
  const [active] = year.mostActive;
  if (active && active.commits > 0) {
    slides.push({
      id: 'most-active',
      label: MOST_ACTIVE,
      figure: named(active),
      context: [mostCommits(active.commits)],
    });
  }
  const [growing] = year.fastestGrowing;
  if (growing) {
    slides.push({
      id: 'growing',
      label: FASTEST_GROWING,
      figure: named(growing),
      context: [grewFrom(growing.before, growing.after)],
    });
  }
  if (year.newRepositories.count > 0) {
    const top = year.newRepositories.top.map(named);
    slides.push({
      id: 'new',
      label: NEW_REPOSITORIES,
      figure: newRepositories(year.newRepositories.count),
      context: [CREATED_IN_52_WEEKS, ...(top.length > 0 ? [mostStarredOf(list(top))] : [])],
    });
  }
  return slides;
}
