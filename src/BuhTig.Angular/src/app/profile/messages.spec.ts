import { weekDate } from '../format/format';
import { year } from './testing';
import {
  contributedText,
  currentStreakText,
  firstOn,
  longestStreakText,
  mergedText,
  periodText,
  postLine,
  profileAlt,
  publicCardAlt,
  restrictedText,
  weeksSummary,
} from './messages';

describe('Profile messages', () => {
  it("tell the card's words, as the card says them (FR-SHARE-23)", () => {
    expect(profileAlt(year())).toBe(
      'Profile card of mona on GitHub, 14 Dec 2025 – 9 Dec 2026, the last 52 weeks: 361 ' +
        'contributions, in 52 of the weeks. Longest streak: 52 weeks. 4 pull requests. 6 ' +
        'reviews. 3 public repositories contributed to.',
    );
    const quiet = year({
      longest_run: null,
      stamps: [],
      totals: { ...year().totals, contributions: 1, weeks: 1, pulls: 1, reviews: 1 },
    });
    expect(profileAlt(quiet)).toBe(
      'Profile card of mona on GitHub, 14 Dec 2025 – 9 Dec 2026, the last 52 weeks: 1 ' +
        'contribution, in 1 of the weeks. 1 pull request. 1 review. 0 public repositories ' +
        'contributed to.',
    );
    expect(publicCardAlt('mona')).toBe('Profile card of mona on GitHub, of public activity alone.');
  });

  it('count in full, in the singular for one', () => {
    expect(weeksSummary(361, 52, 52)).toBe(
      '361 contributions in the last 52 weeks, in 52 of them.',
    );
    expect(mergedText(2, 3, 3)).toBe('2 merged');
    expect(mergedText(60, 100, 150)).toBe('60 of the latest 100 merged');
    expect(contributedText(year().contributed[0])).toBe('30 commits, 4 pull requests, 5 issues');
    expect(contributedText({ commits: 0, pulls: 1, reviews: 1, issues: 0 })).toBe(
      '1 pull request, 1 review',
    );
    expect(restrictedText(1, false)).toBe(
      '1 contribution to private repositories is left out, as your profile is of public activity.',
    );
    expect(postLine(year())).toBe(
      'My last 52 weeks on GitHub: 361 contributions, 3 repositories stamped.',
    );
  });

  it('tell days in UTC, as GitHub counts weeks (FR-PROF-03, FR-PROF-06)', () => {
    const day = (iso: string) => weekDate(new Date(iso));
    expect(firstOn('2025-12-15')).toBe(`First on ${day('2025-12-15T00:00:00Z')}`);
    // Late on the last day, in UTC, is still that day.
    expect(periodText(new Date('2025-12-14T00:00:00Z'), new Date('2026-12-09T23:30:00Z'))).toBe(
      `${day('2025-12-14T00:00:00Z')} – ${day('2026-12-09T00:00:00Z')}`,
    );
    const from = new Date('2026-03-01T00:00:00Z');
    const to = new Date('2026-06-28T00:00:00Z');
    expect(longestStreakText({ weeks: 18, from, to })).toBe(
      `Longest streak: 18 weeks, weeks of ${weekDate(from)} to ${weekDate(to)}`,
    );
    expect(currentStreakText({ weeks: 12, open: false }, true)).toBe(
      'Contributions 12 weeks in a row, through this week',
    );
    expect(currentStreakText({ weeks: 52, open: true }, false)).toBe(
      'Contributions 52+ weeks in a row, through last week',
    );
  });
});
