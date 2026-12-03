import { Week } from '../dashboard/resources';
import {
  MIN_STREAK,
  busiestWeek,
  currentStreak,
  isMilestone,
  longestStreak,
  milestoneOf,
  recordWeek,
  weekStart,
} from './streaks';

const WEEK = 7 * 24 * 60 * 60 * 1000;
/** Sunday 2026-11-29, at midnight UTC, which starts the week of `NOW`. */
const THIS_WEEK = Date.UTC(2026, 10, 29);
/** Thursday 2026-12-03, at noon UTC. */
const NOW = Date.UTC(2026, 11, 3, 12);

/** Weeks with as many `commits` each, oldest first, the last starting `last`. */
function weeks(commits: number[], last = THIS_WEEK): Week[] {
  return commits.map((count, index) => ({
    start: new Date(last - (commits.length - 1 - index) * WEEK),
    commits: count,
  }));
}

/** The day that `time` falls on, in UTC, such as "2026-11-29". */
const day = (time: Date | number | undefined) =>
  time === undefined ? undefined : new Date(time).toISOString().slice(0, 10);

/** The days a streak's weeks start on, and how many there are, as the specs compare them. */
const span = (streak: { weeks: number; from: Date; to: Date; open: boolean } | undefined) =>
  streak && { weeks: streak.weeks, from: day(streak.from), to: day(streak.to), open: streak.open };

describe('weekStart', () => {
  it('is the Sunday at midnight UTC that starts the week, as GitHub counts weeks', () => {
    expect(day(weekStart(NOW))).toBe('2026-11-29');
    expect(weekStart(THIS_WEEK)).toBe(THIS_WEEK);
    expect(day(weekStart(THIS_WEEK - 1))).toBe('2026-11-22');
    // Into the year before.
    expect(day(weekStart(Date.UTC(2026, 0, 1, 12)))).toBe('2025-12-28');
  });
});

describe('longestStreak', () => {
  it('is none without commits', () => {
    expect(longestStreak([])).toBeUndefined();
    expect(longestStreak(weeks([0, 0, 0]))).toBeUndefined();
  });

  it('is the latest of the longest, as the server tells Highlights (FR-HIGH-02)', () => {
    // The server's own case: four runs of two weeks, from Sunday 2026-01-04.
    const year = weeks([4, 4, 0, 2, 9, 0, 9, 1, 0, 3, 3], Date.UTC(2026, 2, 15));
    expect(span(longestStreak(year))).toEqual({
      weeks: 2,
      from: '2026-03-08',
      to: '2026-03-15',
      open: false,
    });
    expect(span(longestStreak(weeks([1, 1, 1, 0, 1, 1])))).toMatchObject({ weeks: 3 });
  });

  it('is broken by a week that GitHub left out', () => {
    const year = weeks([1, 1, 1]);
    year[2] = { ...year[2], start: new Date(THIS_WEEK + WEEK) };
    expect(span(longestStreak(year))).toMatchObject({ weeks: 2, to: '2026-11-22' });
  });

  it('may have started before the 52 weeks, when it starts with them', () => {
    expect(span(longestStreak(weeks(Array(52).fill(1))))).toMatchObject({ weeks: 52, open: true });
    // GitHub's history of a repository that is newer than 52 weeks starts with it.
    expect(span(longestStreak(weeks(Array(20).fill(1))))).toMatchObject({
      weeks: 20,
      open: false,
    });
  });
});

describe('currentStreak (FR-STRK-01)', () => {
  it('runs through the week in progress when it has commits', () => {
    expect(span(currentStreak(weeks([0, 1, 2, 3, 4, 5]), NOW))).toEqual({
      weeks: 5,
      from: '2026-11-01',
      to: '2026-11-29',
      open: false,
    });
  });

  it('is not broken by the week in progress while it has no commits', () => {
    expect(span(currentStreak(weeks([0, 1, 2, 3, 4, 5, 0]), NOW))).toEqual({
      weeks: 5,
      from: '2026-10-25',
      to: '2026-11-22',
      open: false,
    });
    // From the first moment of the week to its last.
    expect(span(currentStreak(weeks([1, 1, 0]), THIS_WEEK))).toMatchObject({ weeks: 2 });
    expect(span(currentStreak(weeks([1, 1, 0]), THIS_WEEK + WEEK - 1))).toMatchObject({
      weeks: 2,
    });
  });

  it('is broken by a week without commits once it ends', () => {
    expect(currentStreak(weeks([1, 1, 0]), THIS_WEEK + WEEK)).toBeUndefined();
    expect(currentStreak(weeks([1, 1, 0, 0]), NOW)).toBeUndefined();
  });

  it('runs through last week when the weeks end there, the week in progress unknown', () => {
    expect(span(currentStreak(weeks([1, 1, 1], THIS_WEEK - WEEK), NOW))).toMatchObject({
      weeks: 3,
      to: '2026-11-22',
    });
    expect(currentStreak(weeks([1, 1, 0], THIS_WEEK - WEEK), NOW)).toBeUndefined();
  });

  it('is unknown when the weeks end before last week', () => {
    expect(currentStreak(weeks([1, 1, 1], THIS_WEEK - 2 * WEEK), NOW)).toBeUndefined();
    // Though the longest is still known.
    expect(longestStreak(weeks([1, 1, 1], THIS_WEEK - 2 * WEEK))).toBeDefined();
  });

  it('takes weeks that start later than the browser thinks as the week in progress', () => {
    expect(span(currentStreak(weeks([1, 1, 0], THIS_WEEK + WEEK), NOW))).toMatchObject({
      weeks: 2,
      to: '2026-11-29',
    });
  });

  it('is broken by a week that GitHub left out', () => {
    const year = weeks([1, 1, 1, 1]);
    year[0] = { ...year[0], start: new Date(year[0].start.getTime() - WEEK) };
    expect(span(currentStreak(year, NOW))).toMatchObject({ weeks: 3 });
    // Even the week before the week in progress.
    const gap = weeks([1, 0]);
    gap[0] = { ...gap[0], start: new Date(THIS_WEEK - 2 * WEEK) };
    expect(currentStreak(gap, NOW)).toBeUndefined();
  });

  it('may have started before the 52 weeks, when it starts with them', () => {
    expect(span(currentStreak(weeks(Array(52).fill(1)), NOW))).toMatchObject({
      weeks: 52,
      open: true,
    });
    expect(span(currentStreak(weeks([...Array(51).fill(1), 0]), NOW))).toMatchObject({
      weeks: 51,
      open: true,
    });
  });

  it('is none without weeks or commits', () => {
    expect(currentStreak([], NOW)).toBeUndefined();
    expect(currentStreak(weeks([0]), NOW)).toBeUndefined();
  });

  it('is told from 4 weeks', () => {
    expect(MIN_STREAK).toBe(4);
  });
});

describe('busiestWeek', () => {
  it('is the latest of the busiest, as the server tells Highlights (FR-HIGH-02)', () => {
    const year = weeks([4, 4, 0, 2, 9, 0, 9, 1, 0, 3, 3], Date.UTC(2026, 2, 15));
    expect(day(busiestWeek(year)?.start)).toBe('2026-02-15');
    expect(busiestWeek(weeks([0, 0]))).toBeUndefined();
  });
});

describe('recordWeek (FR-STRK-02)', () => {
  /** 8 weeks with a commit each, then 4 with 2, as the latest of `weeks` follow. */
  const before = (latest: number[]) => weeks([...Array(8).fill(1), 2, 2, 2, 2, ...latest]);

  it('is the busiest week, while it is one of the last 4', () => {
    expect(day(recordWeek(before([9]), NOW)?.start)).toBe('2026-11-29');
    expect(day(recordWeek(before([9, 0, 0, 0]), NOW)?.start)).toBe('2026-11-08');
    expect(recordWeek(before([9, 0, 0, 0, 0]), NOW)).toBeUndefined();
  });

  it('is no record when another week had as many', () => {
    expect(recordWeek(before([2]), NOW)).toBeUndefined();
    expect(recordWeek([...weeks([9], THIS_WEEK - 20 * WEEK), ...before([9])], NOW)).toBeUndefined();
  });

  it('is no record unless 8 weeks before it had commits', () => {
    expect(day(recordWeek(weeks([...Array(8).fill(1), 5]), NOW)?.start)).toBe('2026-11-29');
    expect(recordWeek(weeks([0, ...Array(7).fill(1), 5]), NOW)).toBeUndefined();
  });

  it('is none without commits', () => {
    expect(recordWeek(weeks([0, 0]), NOW)).toBeUndefined();
  });
});

describe('isMilestone (FR-STRK-04)', () => {
  it('is the 10th, 25th and 50th release, and as many times 10, 100 and so on', () => {
    const milestones = [10, 25, 50, 100, 250, 500, 1_000, 2_500, 5_000, 10_000];
    expect(milestones.every(isMilestone)).toBe(true);
    expect(
      [undefined, 0, 1, 5, 9, 11, 20, 24, 75, 99, 101, 150, 200, 1_001, 2.5].some(isMilestone),
    ).toBe(false);
  });

  it('marks a release that is one, by its place', () => {
    expect(milestoneOf({ number: 100 })).toBe('100th release');
    expect(milestoneOf({ number: 1_000 })).toBe('1,000th release');
    expect(milestoneOf({ number: 99 })).toBeUndefined();
    expect(milestoneOf({ number: undefined })).toBeUndefined();
  });
});
