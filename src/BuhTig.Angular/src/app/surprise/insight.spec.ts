import { exactNumber, hourLabel, weekDate } from '../format/format';
import { insightOf } from './insight';
import { insightText } from './messages';

describe('insightOf', () => {
  it('reads each kind that the server tells', () => {
    expect(insightOf({ kind: 'night', share: 0.34 })).toEqual({ kind: 'night', share: 0.34 });
    expect(insightOf({ kind: 'weekend', share: 1 })).toEqual({ kind: 'weekend', share: 1 });
    expect(insightOf({ kind: 'weekday', day: 2, share: 0.4 })).toEqual({
      kind: 'weekday',
      day: 2,
      share: 0.4,
    });
    expect(insightOf({ kind: 'busiest_week', week: '2026-03-01', commits: 142 })).toEqual({
      kind: 'busiest_week',
      week: new Date(Date.UTC(2026, 2, 1)),
      commits: 142,
    });
    expect(insightOf({ kind: 'language', language: 'Go', share: 0.7 })).toEqual({
      kind: 'language',
      language: 'Go',
      share: 0.7,
    });
  });

  it('reads nothing that is not one', () => {
    for (const value of [
      undefined,
      null,
      'night',
      { kind: 'night' },
      { kind: 'night', share: 1.5 },
      { kind: 'weekday', day: 7, share: 0.4 },
      { kind: 'weekday', day: 1.5, share: 0.4 },
      { kind: 'busiest_week', week: 'soon', commits: 3 },
      { kind: 'busiest_week', week: '2026-03-01', commits: 0 },
      { kind: 'language', language: '', share: 0.7 },
      { kind: 'stars', share: 0.5 },
    ]) {
      expect(insightOf(value)).toBeUndefined();
    }
  });
});

describe('insightText (NFR-UX-07)', () => {
  const text = (value: unknown) => insightText(insightOf(value)!).replace(/\s/g, ' ');

  it("tells each in a line, in the browser's own formats", () => {
    const plain = (text: string) => text.replace(/\s/g, ' ');
    const march = plain(weekDate(new Date(Date.UTC(2026, 2, 1))));
    expect(text({ kind: 'night', share: 0.34 })).toBe(
      plain(
        `Night owls: 34% of its commits were made between ${hourLabel(22)} and ${hourLabel(6)}, in each committer's own time.`,
      ),
    );
    expect(text({ kind: 'weekend', share: 0.45 })).toBe(
      'Weekend project? 45% of its commits in the past year landed on a Saturday or a Sunday.',
    );
    expect(text({ kind: 'weekday', day: 2, share: 0.33 })).toBe(
      'Tuesday is its day: 33% of its commits in the past year landed on one.',
    );
    expect(text({ kind: 'busiest_week', week: '2026-03-01', commits: 1420 })).toBe(
      `Its busiest week of the past year began ${march}, with ${exactNumber(1420)} commits.`,
    );
    expect(text({ kind: 'busiest_week', week: '2026-03-01', commits: 1 })).toBe(
      `Its busiest week of the past year began ${march}, with 1 commit.`,
    );
    expect(text({ kind: 'language', language: 'Go', share: 0.7 })).toBe(
      '70% of its repositories are written mostly in Go.',
    );
  });
});
