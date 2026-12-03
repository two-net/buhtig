import { Pick, choose, picksOf } from './choose';

describe('choose (FR-SRCH-10)', () => {
  const repo = (name: string, language?: string): Pick =>
    language === undefined ? { kind: 'repository', name } : { kind: 'repository', name, language };
  const org = (name: string): Pick => ({ kind: 'organization', name });

  /** Draws `values` one after another, and then the highest that there can be. */
  const draws =
    (...values: number[]) =>
    () =>
      values.shift() ?? 0.999;

  it('chooses nothing of nothing', () => {
    expect(choose([], [])).toBeUndefined();
  });

  it('chooses a repository at random, of those it has not opened lately', () => {
    const picks = [repo('a/one'), repo('b/two'), repo('c/three')];
    expect(choose(picks, [], draws(0))).toEqual({ pick: picks[0] });
    expect(choose(picks, [], draws(0.5))).toEqual({ pick: picks[1] });
    expect(choose(picks, ['a/one', 'b/two'], draws(0))).toEqual({ pick: picks[2] });
    // Whatever the case it was opened in.
    expect(choose(picks, ['c/three', 'a/one'], draws(0))).toEqual({ pick: picks[1] });
    expect(choose([repo('A/One')], ['b/two'], draws(0))).toEqual({ pick: repo('A/One') });
  });

  it('now and then chooses an organization', () => {
    const picks = [repo('a/one'), org('acme'), org('hubot')];
    // One time in 4.
    expect(choose(picks, [], draws(0.24, 0.5))).toEqual({ pick: picks[2] });
    expect(choose(picks, [], draws(0.25, 0))).toEqual({ pick: picks[0] });
    // Always, once every repository has been opened.
    expect(choose(picks, ['a/one'], draws(0))).toEqual({ pick: picks[1] });
  });

  it('chooses the one opened longest ago once it has opened them all', () => {
    const picks = [repo('a/one'), org('acme'), repo('b/two')];
    expect(choose(picks, ['x/old', 'b/two', 'a/one', 'acme'], draws(0))).toEqual({
      pick: picks[2],
    });
  });

  it("now and then names a repository's language", () => {
    const rust = repo('a/one', 'Rust');
    // One time in 3.
    expect(choose([rust], [], draws(0, 0.33))).toEqual({ pick: rust, language: 'Rust' });
    expect(choose([rust], [], draws(0, 0.34))).toEqual({ pick: rust });
    // Not of a repository without one, nor of an organization.
    expect(choose([repo('a/one')], [], draws(0, 0))).toEqual({ pick: repo('a/one') });
    expect(choose([org('acme')], [], draws(0, 0))).toEqual({ pick: org('acme') });
  });
});

describe('picksOf', () => {
  it('reads what the server picked, of what can be picked', () => {
    expect(
      picksOf([
        { kind: 'repository', name: 'owner/repo', language: 'Rust' },
        { kind: 'repository', name: 'owner/plain', language: null },
        { kind: 'organization', name: 'acme' },
        { kind: 'organization', name: 'acme/repo' },
        { kind: 'repository', name: 'owner' },
        { kind: 'user', name: 'octocat' },
        { kind: 'repository', name: '' },
        'owner/repo',
        null,
      ]),
    ).toEqual([
      { kind: 'repository', name: 'owner/repo', language: 'Rust' },
      { kind: 'repository', name: 'owner/plain' },
      { kind: 'organization', name: 'acme' },
    ]);
    expect(picksOf(undefined)).toEqual([]);
    expect(picksOf({ name: 'owner/repo' })).toEqual([]);
  });
});
