import { Archetype, Dna } from './client';
import {
  archetypeName,
  dnaAlt,
  dnaLine,
  dnaPostLine,
  restrictedText,
  scoreFigure,
  toldDna,
  zoneText,
} from './messages';

describe('Developer DNA messages', () => {
  const DNA: Dna = {
    archetype: { kind: 'machine', number: 9, weeks: 50, of: 52 },
    also: [
      { kind: 'explorer', number: 10, repositories: 20 },
      { kind: 'lone-wolf', number: 12, own: 9, work: 10 },
    ],
    scores: [{ kind: 'consistency', percent: 96, weeks: 50, of: 52 }],
    of: 13,
  };

  it('tells each archetype with the figure it comes from, as the card does', () => {
    // As `src/BuhTig/src/card/dna.rs` tells them.
    expect(dnaLine({ kind: 'architect', number: 1, stars: 1_204, commits: 1 })).toBe(
      '1,204 stars on a repository of their own, and 1 commit to their own repositories',
    );
    expect(dnaLine({ kind: 'shipmaster', number: 2, releases: 50, more: true })).toBe(
      '50+ releases published in the last 52 weeks',
    );
    expect(dnaLine({ kind: 'night-owl', number: 6, night: 1, pushes: 8 })).toBe(
      '13% of pushes in the last 90 days made from 22:00 to 06:00, local time',
    );
    expect(dnaLine({ kind: 'bug-hunter', number: 5, issues: 24, fixes: 1 })).toBe(
      '24 issues opened, and 1 pull request that closed issues',
    );
    expect(dnaLine({ kind: 'guardian', number: 11, years: 7 })).toBe(
      'A repository of their own created 7 years ago, pushed to in the last 30 days',
    );
    expect(scoreFigure({ kind: 'collaboration', percent: 83, others: 1_000, work: 1_200 })).toBe(
      "1,000 of 1,200 commits, pull requests and reviews in others' repositories",
    );
    expect(dnaLine({ kind: 'free-spirit', number: 13 })).toBe('No one figure stands out');
  });

  it('names every archetype, and gives each an emblem', () => {
    const archetypes: Archetype[] = [
      { kind: 'architect', number: 1, stars: 500, commits: 100 },
      { kind: 'shipmaster', number: 2, releases: 12, more: false },
      { kind: 'reviewer', number: 3, reviews: 50, pulls: 10 },
      { kind: 'open-source-hero', number: 4, others: 50, work: 100 },
      { kind: 'bug-hunter', number: 5, issues: 20, fixes: 5 },
      { kind: 'night-owl', number: 6, night: 6, pushes: 20 },
      { kind: 'polyglot', number: 7, languages: 5 },
      { kind: 'weekend-warrior', number: 8, weekend: 20, contributions: 50 },
      { kind: 'machine', number: 9, weeks: 48, of: 52 },
      { kind: 'explorer', number: 10, repositories: 15 },
      { kind: 'guardian', number: 11, years: 1 },
      { kind: 'lone-wolf', number: 12, own: 45, work: 50 },
      { kind: 'free-spirit', number: 13 },
    ];
    const names = archetypes.map(archetypeName);
    expect(new Set(names).size).toBe(13);
    for (const archetype of archetypes) {
      const told = toldDna({ archetype, also: [], scores: [], of: 13 });
      expect(told.emblem).toBeTruthy();
      expect(told.number).toBe(`No. ${archetype.number} of 13`);
      expect(told.line).not.toContain('undefined');
      expect(told.line).not.toContain('NaN');
    }
    expect(dnaLine(archetypes[10])).toBe(
      'A repository of their own created 1 year ago, pushed to in the last 30 days',
    );
  });

  it('says all that the card shows, word for word as the card does (FR-SHARE-22)', () => {
    // As `the_alt_text_says_all_the_card_shows` in `src/BuhTig/src/card/dna.rs`.
    expect(dnaAlt('mona', DNA, true)).toBe(
      'Developer DNA card of mona on GitHub, for fun, not an assessment of skill: The Machine, ' +
        'No. 9 of 13. Contributions in 50 of the last 52 weeks. Also The Explorer and The Lone ' +
        'Wolf. Consistency 96%, 50 of the last 52 weeks with contributions. Includes private ' +
        'contributions.',
    );
    expect(dnaAlt('mona', { ...DNA, also: [], scores: [] }, false)).toBe(
      'Developer DNA card of mona on GitHub, for fun, not an assessment of skill: The Machine, ' +
        'No. 9 of 13. Contributions in 50 of the last 52 weeks.',
    );
  });

  it('tells the DNA as the Personality section does', () => {
    expect(toldDna(DNA)).toEqual({
      name: 'The Machine',
      number: 'No. 9 of 13',
      line: 'Contributions in 50 of the last 52 weeks',
      emblem: 'gear',
      also: ['The Explorer', 'The Lone Wolf'],
      scores: [
        {
          label: 'Consistency',
          percent: 96,
          figure: '50 of the last 52 weeks with contributions',
        },
      ],
    });
  });

  it('posts the archetype and its figure', () => {
    expect(dnaPostLine(DNA)).toBe(
      'My Developer DNA: The Machine, contributions in 50 of the last 52 weeks',
    );
    expect(dnaPostLine({ ...DNA, archetype: { kind: 'polyglot', number: 7, languages: 6 } })).toBe(
      'My Developer DNA: The Polyglot, 6 languages with 5% or more of commits each',
    );
  });

  it('names time zones by their offset from UTC', () => {
    expect(zoneText(0)).toBe('UTC');
    expect(zoneText(420)).toBe('UTC+7');
    expect(zoneText(-300)).toBe('UTC−5');
    expect(zoneText(330)).toBe('UTC+5:30');
    expect(zoneText(-570)).toBe('UTC−9:30');
  });

  it('says what private contributions are left out (FR-DNA-04)', () => {
    expect(restrictedText(1, false)).toBe(
      '1 contribution to private repositories is left out, as your DNA is of public activity.',
    );
    expect(restrictedText(70, false)).toBe(
      '70 contributions to private repositories are left out, as your DNA is of public activity.',
    );
    expect(restrictedText(70, true)).toBe(
      'GitHub kept 70 contributions to private repositories from your token. A classic token ' +
        'with the read:user scope lets it tell of them.',
    );
  });
});
