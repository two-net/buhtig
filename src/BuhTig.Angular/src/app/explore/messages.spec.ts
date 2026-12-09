import { monthDay, weekDate } from '../format/format';
import * as messages from './messages';
import { SORTS, asOf, counted, nothingListed, releasedOn } from './messages';
import * as todayMessages from './today-messages';
import { commitsIn4Weeks, reasonText } from './today-messages';

describe('Explore’s words', () => {
  /** 22 October 2026, at noon UTC. */
  const NOW = Date.UTC(2026, 9, 22, 12);

  it('tells why the repository of the day is worth a look (FR-EXPL-04)', () => {
    const day = new Date('2026-10-15T00:00:00Z');
    expect(
      reasonText(
        { kind: 'milestone', milestone: { kind: 'passed', figure: 'stars', round: 1000, day } },
        NOW,
      ),
    ).toBe(`Passed 1,000 stars on ${monthDay(day)}.`);
    expect(
      reasonText(
        {
          kind: 'milestone',
          milestone: { kind: 'release', number: 10, tag: 'v2.0.0', day },
        },
        NOW,
      ),
    ).toBe(`10th release, v2.0.0, published on ${monthDay(day)}.`);
    expect(
      reasonText(
        { kind: 'release', tag: 'v1.2.0', publishedAt: new Date('2026-10-10T10:00:00Z') },
        NOW,
      ),
    ).toBe(`Released v1.2.0 on ${monthDay(new Date('2026-10-10T10:00:00Z'))}.`);
    expect(reasonText({ kind: 'commits', commits: 1 }, NOW)).toBe('1 commit in the last 4 weeks.');
    expect(reasonText({ kind: 'commits', commits: 1234 }, NOW)).toBe(
      '1,234 commits in the last 4 weeks.',
    );
    expect(reasonText({ kind: 'insight', insight: { kind: 'night', share: 0.67 } }, NOW)).toContain(
      '67% of its commits',
    );
    expect(reasonText({ kind: 'stars', stars: 1 }, NOW)).toBe('Starred once on GitHub.');
    expect(reasonText({ kind: 'stars', stars: 4200 }, NOW)).toBe('4,200 stars on GitHub.');
  });

  it('tells each row’s figures, and the day they are of (FR-EXPL-02)', () => {
    expect(commitsIn4Weeks(0)).toBe('0 commits in 4 weeks');
    expect(commitsIn4Weeks(1)).toBe('1 commit in 4 weeks');
    // Days in UTC, whatever the browser's time zone.
    const released = new Date('2026-10-10T23:30:00Z');
    expect(releasedOn('v2.0.0', released)).toBe(`v2.0.0, ${monthDay(released)}`);
    expect(monthDay(released)).toMatch(/10/);
    const fetched = new Date('2026-10-20T00:00:00Z');
    expect(asOf(fetched)).toBe(`As of ${weekDate(fetched)}`);
    expect(counted(1)).toBe('1 repository');
    expect(counted(2000)).toBe('2,000 repositories');
  });

  it('says why the list is empty, as it is sorted and filtered', () => {
    expect(nothingListed('commits', undefined)).toContain('last 4 weeks');
    expect(nothingListed('releases', undefined)).toContain('last 30 days');
    expect(nothingListed('stars', undefined)).toContain('No public repository');
    expect(nothingListed('stars', 'Rust')).toContain('in Rust');
    expect(Object.keys(SORTS)).toEqual(['commits', 'releases', 'stars']);
  });

  it('tells what is on this BuhTig, never what trends on GitHub (FR-EXPL-01)', () => {
    const NOW = Date.UTC(2026, 9, 22);
    const words = [
      ...[...Object.values(messages), ...Object.values(todayMessages)].filter(
        (value) => typeof value === 'string',
      ),
      ...Object.values(SORTS),
      nothingListed('commits', undefined),
      nothingListed('releases', undefined),
      nothingListed('stars', undefined),
      reasonText({ kind: 'stars', stars: 5 }, NOW),
    ];
    for (const word of words) {
      expect(word).not.toMatch(/trend/i);
    }
    expect(messages.EXPLORE_HEADING).toContain('this BuhTig');
    expect(todayMessages.PICKED_HERE).toContain('on this BuhTig');
  });
});
