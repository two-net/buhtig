import { monthDay } from '../format/format';
import { milestoneCardAlt, milestoneText } from './messages';
import {
  Milestone,
  RECENT_DAYS,
  anniversary,
  isAnniversary,
  latest,
  organizationMilestones,
  repositoryMilestones,
} from './milestones';

/** Midday UTC on 6 December 2026. */
const NOW = Date.UTC(2026, 11, 6, 12);
const DAY_MS = 24 * 60 * 60 * 1000;

/** Midnight UTC of the `date` of `month` of 2026, counting months from 1. */
function day(month: number, date: number, year = 2026): Date {
  return new Date(Date.UTC(year, month - 1, date));
}

describe('milestones', () => {
  describe('anniversaries (FR-STRK-07)', () => {
    it('are each whole year from the first, on the day in UTC, for 30 days', () => {
      const created = new Date('2016-12-06T23:30:00Z');
      expect(anniversary(created, NOW)).toEqual({
        kind: 'anniversary',
        years: 10,
        day: day(12, 6),
      });
      expect(anniversary(created, NOW + (RECENT_DAYS - 1) * DAY_MS)?.years).toBe(10);
      expect(anniversary(created, NOW + RECENT_DAYS * DAY_MS)).toBeUndefined();
      // Not the day before.
      expect(anniversary(created, NOW - DAY_MS)).toBeUndefined();
    });

    it('carry over the turn of the year', () => {
      const created = new Date('2020-12-20T08:00:00Z');
      expect(anniversary(created, Date.UTC(2027, 0, 5))).toEqual({
        kind: 'anniversary',
        years: 6,
        day: day(12, 20),
      });
    });

    it('begin at a year', () => {
      expect(anniversary(new Date('2026-12-01T00:00:00Z'), NOW)).toBeUndefined();
      expect(anniversary(new Date('2025-12-01T00:00:00Z'), NOW)?.years).toBe(1);
    });

    it('fall on 1 March in years without a 29 February', () => {
      const created = new Date('2024-02-29T12:00:00Z');
      expect(anniversary(created, Date.UTC(2027, 2, 1))?.day).toEqual(day(3, 1, 2027));
      expect(anniversary(created, Date.UTC(2027, 1, 28))).toBeUndefined();
      expect(anniversary(created, Date.UTC(2028, 1, 29))?.day).toEqual(day(2, 29, 2028));
    });

    it('are the day itself only on it, for the playful decoration (FR-PLAY-04)', () => {
      expect(isAnniversary(new Date('2016-12-06T00:00:00Z'), NOW)).toBe(true);
      expect(isAnniversary(new Date('2016-12-05T00:00:00Z'), NOW)).toBe(false);
      expect(isAnniversary(new Date('2026-12-06T00:00:00Z'), NOW)).toBe(false);
      expect(isAnniversary(undefined, NOW)).toBe(false);
    });
  });

  describe('of a repository (FR-STRK-07 to FR-STRK-09)', () => {
    it('are its anniversary, milestone releases and round figures passed lately, the latest first', () => {
      const milestones = repositoryMilestones(
        {
          createdAt: new Date('2016-11-20T00:00:00Z'),
          stats: {
            passed: {
              stars: { round: 1000, at: new Date('2026-12-02T09:00:00Z') },
              forks: { round: 100, at: new Date('2026-10-01T09:00:00Z') },
            },
          },
          contributors: {
            passed: { contributors: { round: 50, at: new Date('2026-12-02T10:00:00Z') } },
          },
          releases: {
            releases: [
              { tag: 'v3.0.1', number: 101, publishedAt: new Date('2026-12-05T10:00:00Z') },
              { tag: 'v3.0.0', number: 100, publishedAt: new Date('2026-12-01T10:00:00Z') },
              { tag: 'v2.0.0', number: 50, publishedAt: new Date('2026-09-01T10:00:00Z') },
              { tag: 'v1.0.0', number: undefined, publishedAt: new Date('2026-12-05T10:00:00Z') },
            ],
          },
        },
        NOW,
      );
      expect(milestones).toEqual([
        // Stars before contributors on one day.
        { kind: 'passed', figure: 'stars', round: 1000, day: day(12, 2) },
        { kind: 'passed', figure: 'contributors', round: 50, day: day(12, 2) },
        { kind: 'release', number: 100, tag: 'v3.0.0', day: day(12, 1) },
        { kind: 'anniversary', years: 10, day: day(11, 20) },
      ]);
      expect(latest(milestones)).toEqual(milestones[0]);
    });

    it('are none before anything that tells them is known', () => {
      expect(repositoryMilestones({ createdAt: undefined }, NOW)).toEqual([]);
    });

    it('put an anniversary, then a release, before figures on one day', () => {
      const on = new Date('2026-12-06T09:00:00Z');
      const milestones = repositoryMilestones(
        {
          createdAt: new Date('2025-12-06T00:00:00Z'),
          stats: { passed: { forks: { round: 100, at: on } } },
          releases: { releases: [{ tag: 'v1', number: 10, publishedAt: on }] },
        },
        NOW,
      );
      expect(milestones.map((milestone) => milestone.kind)).toEqual([
        'anniversary',
        'release',
        'passed',
      ]);
    });
  });

  it("of an organization are its anniversary, and its repositories' and stars' round figures", () => {
    expect(
      organizationMilestones(
        {
          createdAt: new Date('2006-12-03T00:00:00Z'),
          stats: {
            passed: {
              repositories: { round: 100, at: new Date('2026-12-03T00:00:00Z') },
              stars: { round: 50_000, at: new Date('2026-12-04T00:00:00Z') },
            },
          },
        },
        NOW,
      ),
    ).toEqual([
      { kind: 'passed', figure: 'stars', round: 50_000, day: day(12, 4) },
      { kind: 'anniversary', years: 20, day: day(12, 3) },
      { kind: 'passed', figure: 'repositories', round: 100, day: day(12, 3) },
    ]);
  });

  describe('as callouts (FR-STRK-06)', () => {
    it('tell an anniversary on the day, in the week after, then the day', () => {
      const tenth: Milestone = { kind: 'anniversary', years: 10, day: day(12, 6) };
      expect(milestoneText(tenth, NOW)).toBe('10 years old today');
      expect(milestoneText(tenth, NOW + 6 * DAY_MS)).toBe('10 years old this week');
      expect(milestoneText(tenth, NOW + 7 * DAY_MS)).toBe(`Turned 10 on ${monthDay(day(12, 6))}`);
      const first: Milestone = { kind: 'anniversary', years: 1, day: day(12, 6) };
      expect(milestoneText(first, NOW)).toBe('1 year old today');
    });

    it('tell a release and a figure passed, with their day', () => {
      const release: Milestone = { kind: 'release', number: 100, tag: 'v3.0.0', day: day(12, 1) };
      expect(milestoneText(release, NOW)).toBe(
        `100th release, v3.0.0, published on ${monthDay(day(12, 1))}`,
      );
      const stars: Milestone = { kind: 'passed', figure: 'stars', round: 1000, day: day(12, 6) };
      expect(milestoneText(stars, NOW)).toBe('Passed 1,000 stars today');
      const repositories: Milestone = {
        kind: 'passed',
        figure: 'repositories',
        round: 100,
        day: day(12, 2),
      };
      expect(milestoneText(repositories, NOW)).toBe(
        `Passed 100 repositories on ${monthDay(day(12, 2))}`,
      );
    });
  });

  it("say on the card what the server's title says (FR-SHARE-05, FR-SHARE-17)", () => {
    const at = day(12, 2);
    expect(
      milestoneCardAlt('repository', 'acme/rocket', {
        kind: 'passed',
        figure: 'stars',
        round: 1000,
        day: at,
      }),
    ).toBe(
      'Milestone card of the GitHub repository acme/rocket: 1,000 stars, passed on 2 Dec 2026.',
    );
    expect(
      milestoneCardAlt('organization', 'acme', {
        kind: 'passed',
        figure: 'stars',
        round: 1000,
        day: at,
      }),
    ).toBe(
      'Milestone card of the GitHub organization acme: 1,000 stars across its public ' +
        'repositories, passed on 2 Dec 2026.',
    );
    expect(
      milestoneCardAlt('organization', 'acme', {
        kind: 'passed',
        figure: 'repositories',
        round: 100,
        day: day(9, 30),
      }),
    ).toBe(
      'Milestone card of the GitHub organization acme: 100 public repositories, passed on 30 Sep ' +
        '2026.',
    );
    expect(
      milestoneCardAlt('repository', 'acme/rocket', { kind: 'anniversary', years: 10, day: at }),
    ).toBe(
      'Milestone card of the GitHub repository acme/rocket: 10 years on GitHub, on 2 Dec 2026.',
    );
    for (const [number, place] of [
      [100, '100th'],
      [1000, '1,000th'],
      [10, '10th'],
    ] as const) {
      expect(
        milestoneCardAlt('repository', 'acme/rocket', {
          kind: 'release',
          number,
          tag: 'v3',
          day: at,
        }),
      ).toBe(
        `Milestone card of the GitHub repository acme/rocket: its ${place} release, v3, published ` +
          'on 2 Dec 2026.',
      );
    }
  });
});
