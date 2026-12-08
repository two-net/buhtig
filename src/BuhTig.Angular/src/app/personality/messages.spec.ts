import { OrganizationArchetype, RepositoryArchetype, Score } from './archetypes';
import {
  archetypeAlt,
  archetypePostLine,
  organizationLine,
  repositoryLine,
  scoreFigure,
  toldOrganization,
  toldRepository,
} from './messages';

describe('personality messages (FR-ARCH-03, NFR-UX-07)', () => {
  it('names the figure that each archetype comes from', () => {
    const repositories = (
      [
        { kind: 'open-source-hero', contributors: 1_204 },
        { kind: 'shipmaster', releases: 100, more: true },
        { kind: 'shipmaster', releases: 14, more: false },
        { kind: 'night-owl', night: 40, commits: 45 },
        { kind: 'weekend-warrior', weekend: 62, commits: 100 },
        { kind: 'polyglot', languages: 6 },
        { kind: 'lone-wolf', top: 95, commits: 100 },
        { kind: 'machine', weeks: 50 },
        { kind: 'bug-hunter', closed: 1_204, issues: 1_310 },
        { kind: 'reviewer', merged: 340, closed: 420 },
        { kind: 'guardian', years: 1 },
        { kind: 'guardian', years: 9 },
        { kind: 'free-spirit' },
      ] satisfies RepositoryArchetype[]
    ).map(repositoryLine);
    expect(repositories).toEqual([
      '1,204 contributors',
      '100+ releases in the last 52 weeks',
      '14 releases in the last 52 weeks',
      "89% of its commits made from 22:00 to 06:00, in committers' local time",
      '62% of its commits in the last 52 weeks made on a Saturday or a Sunday',
      '6 languages with 5% or more of its code each',
      '95% of its commits made by one contributor',
      'Commits in 50 of the last 52 weeks',
      '92% of its issues closed, 1,204 of 1,310',
      '81% of its closed pull requests merged, 340 of 420',
      'Created 1 year ago, and pushed to in the last 30 days',
      'Created 9 years ago, and pushed to in the last 30 days',
      'No one figure stands out',
    ]);
    const organizations = (
      [
        { kind: 'explorer', created: 12 },
        { kind: 'hive', pushed: 14, repositories: 20 },
        { kind: 'polyglot', languages: 7, repositories: 20 },
        { kind: 'specialist', language: 'Rust', count: 12, repositories: 20 },
        { kind: 'forge', forks: 3_200 },
        { kind: 'lighthouse', stars: 1 },
        { kind: 'library', repositories: 1_000, truncated: true },
        { kind: 'library', repositories: 140, truncated: false },
        { kind: 'guardian', years: 6 },
        { kind: 'free-spirit' },
      ] satisfies OrganizationArchetype[]
    ).map(organizationLine);
    expect(organizations).toEqual([
      '12 repositories created in the last 52 weeks',
      '14 of its 20 repositories pushed to in the last 30 days',
      'Its 20 repositories are written mostly in 7 languages',
      '12 of its 20 repositories are written mostly in Rust',
      '3,200 forks across its repositories',
      '1 star across its repositories',
      '1,000+ repositories',
      '140 repositories',
      'Created 6 years ago, with a repository pushed to in the last 30 days',
      'No one figure stands out',
    ]);
    const scores = (
      [
        { kind: 'consistency', weeks: 41, of: 52 },
        { kind: 'collaboration', others: 40, commits: 100, whole: false },
        { kind: 'collaboration', others: 5, commits: 100, whole: true },
        { kind: 'upkeep', closed: 10, issues: 100 },
        { kind: 'activity', pushed: 3, repositories: 4 },
        { kind: 'focus', language: 'Go', count: 2, repositories: 4 },
      ] satisfies Score[]
    ).map(scoreFigure);
    expect(scores).toEqual([
      '41 of the last 52 weeks with commits',
      '40 of 100 commits by others than the top contributor, of its top 10',
      '5 of 100 commits by others than the top contributor',
      '10 of 100 issues closed',
      '3 of 4 repositories pushed to in the last 30 days',
      '2 of 4 repositories mostly in Go',
    ]);
  });

  // As `archetype_cards_are_told_from_the_shared_cache_alone` and
  // `organization_archetypes_are_carded` in `src/BuhTig/src/card.rs` have the card's title.
  it('tells the alt text of the archetype card as the card does (FR-SHARE-05)', () => {
    const widget = toldRepository({
      archetype: { kind: 'night-owl', night: 40, commits: 45 },
      also: [
        { kind: 'polyglot', languages: 5 },
        { kind: 'lone-wolf', top: 95, commits: 100 },
      ],
      scores: [
        { kind: 'consistency', weeks: 41, of: 52 },
        { kind: 'collaboration', others: 5, commits: 100, whole: true },
        { kind: 'upkeep', closed: 10, issues: 100 },
      ],
    });
    expect(widget).toEqual({
      name: 'The Night Owl',
      number: 'No. 3 of 11',
      line: "89% of its commits made from 22:00 to 06:00, in committers' local time",
      emblem: 'moon',
      also: ['The Polyglot', 'The Lone Wolf'],
      scores: [
        { label: 'Consistency', percent: 79, figure: '41 of the last 52 weeks with commits' },
        {
          label: 'Collaboration',
          percent: 5,
          figure: '5 of 100 commits by others than the top contributor',
        },
        { label: 'Upkeep', percent: 10, figure: '10 of 100 issues closed' },
      ],
    });
    expect(archetypeAlt('repository Acme/Widget', widget)).toBe(
      'Personality card of the GitHub repository Acme/Widget, for fun, not a measure of ' +
        'quality: The Night Owl, No. 3 of 11. 89% of its commits made from 22:00 to 06:00, ' +
        "in committers' local time. Also The Polyglot and The Lone Wolf. Consistency 79%, " +
        '41 of the last 52 weeks with commits. Collaboration 5%, 5 of 100 commits by others ' +
        'than the top contributor. Upkeep 10%, 10 of 100 issues closed.',
    );
    const hooli = toldOrganization({
      archetype: { kind: 'lighthouse', stars: 1_099 },
      also: [],
      scores: [],
    });
    expect(archetypeAlt('organization Hooli', hooli)).toBe(
      'Personality card of the GitHub organization Hooli, for fun, not a measure of quality: ' +
        'The Lighthouse, No. 6 of 9. 1,099 stars across its repositories.',
    );
    const three = toldRepository({
      archetype: { kind: 'machine', weeks: 50 },
      also: [
        { kind: 'bug-hunter', closed: 92, issues: 100 },
        { kind: 'reviewer', merged: 90, closed: 100 },
        { kind: 'guardian', years: 6 },
      ],
      scores: [],
    });
    expect(archetypeAlt('repository acme/rocket', three)).toBe(
      'Personality card of the GitHub repository acme/rocket, for fun, not a measure of ' +
        'quality: The Machine, No. 7 of 11. Commits in 50 of the last 52 weeks. Also The Bug ' +
        'Hunter, The Reviewer and The Guardian.',
    );
  });

  it('begins a post with the archetype and its figure (FR-SHARE-20)', () => {
    const post = (archetype: RepositoryArchetype) =>
      archetypePostLine('acme/rocket', toldRepository({ archetype, also: [], scores: [] }));
    expect(post({ kind: 'machine', weeks: 50 })).toBe(
      'acme/rocket is The Machine: commits in 50 of the last 52 weeks',
    );
    expect(post({ kind: 'lone-wolf', top: 95, commits: 100 })).toBe(
      'acme/rocket is The Lone Wolf: 95% of its commits made by one contributor',
    );
    expect(post({ kind: 'free-spirit' })).toBe(
      'acme/rocket is The Free Spirit: no one figure stands out',
    );
  });
});
