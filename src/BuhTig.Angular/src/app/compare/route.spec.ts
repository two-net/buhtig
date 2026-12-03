import { UrlSegment } from '@angular/router';
import { comparisonAt, comparisonMatcher, comparisonPath } from './route';

/** The segments below `/-/compare/` of `path`, as the router gives them to a matcher. */
function segments(path: string): UrlSegment[] {
  return path
    .split('/')
    .filter((part) => part !== '')
    .map((part) => new UrlSegment(part, {}));
}

/** What the matcher of `kind` takes from `path`: its parameters, or `null` if it is not its. */
function match(kind: 'repository' | 'organization', path: string): Record<string, string> | null {
  const all = segments(path);
  const result = comparisonMatcher(kind)(all, undefined!, undefined!);
  if (result === null) {
    return null;
  }
  expect(result.consumed).toEqual(all);
  return Object.fromEntries(
    Object.entries(result.posParams ?? {}).map(([name, segment]) => [name, segment.path]),
  );
}

describe('comparisonAt (FR-COMP-01)', () => {
  const at = (path: string) => comparisonAt(path.split('/').filter((part) => part !== ''));

  it('compares two repositories, split as GitHub splits base...head', () => {
    expect(at('acme/widget...other/gadget')).toEqual([
      { kind: 'repository', owner: 'acme', repo: 'widget' },
      { kind: 'repository', owner: 'other', repo: 'gadget' },
    ]);
  });

  it("ends the first repository's name at the last ..., since account names have no periods", () => {
    expect(at('owner/dots.....other/repo')).toEqual([
      { kind: 'repository', owner: 'owner', repo: 'dots..' },
      { kind: 'repository', owner: 'other', repo: 'repo' },
    ]);
    expect(at('vercel/next.js...remix-run/remix.run')?.[0]).toEqual({
      kind: 'repository',
      owner: 'vercel',
      repo: 'next.js',
    });
  });

  it('compares two organizations', () => {
    expect(at('angular...vuejs')).toEqual([
      { kind: 'organization', org: 'angular' },
      { kind: 'organization', org: 'vuejs' },
    ]);
  });

  it('compares no repository with an organization, nor a resource with itself', () => {
    for (const path of [
      '',
      'acme',
      'acme...',
      '...acme',
      'acme..other',
      'acme/widget...other',
      'acme...other/gadget',
      'acme/widget/other/gadget',
      'acme/widget...other/gadget/issues',
      'acme...acme',
      'acme...ACME',
      'acme/widget...Acme/Widget',
      'acme/..',
      '-acme...other',
      'acme/widget....../gadget',
    ]) {
      expect(at(path), path).toBeUndefined();
    }
  });
});

describe('comparisonMatcher', () => {
  it('gives the names of two repositories to the repositories', () => {
    expect(match('repository', 'acme/widget...other/gadget')).toEqual({
      owner1: 'acme',
      repo1: 'widget',
      owner2: 'other',
      repo2: 'gadget',
    });
    expect(match('organization', 'acme/widget...other/gadget')).toBeNull();
  });

  it('gives the names of two organizations to the organizations', () => {
    expect(match('organization', 'angular...vuejs')).toEqual({ org1: 'angular', org2: 'vuejs' });
    expect(match('repository', 'angular...vuejs')).toBeNull();
  });
});

describe('comparisonPath', () => {
  it('puts the first side first, by resource or by its dashboard path', () => {
    expect(
      comparisonPath(
        { kind: 'repository', owner: 'acme', repo: 'widget' },
        { kind: 'repository', owner: 'other', repo: 'gadget' },
      ),
    ).toBe('/-/compare/acme/widget...other/gadget');
    expect(comparisonPath('/angular', '/vuejs')).toBe('/-/compare/angular...vuejs');
  });

  it('is read back as the two it was made of', () => {
    const path = comparisonPath('/owner/dots..', '/other/repo');
    expect(comparisonAt(path.split('/').slice(3))).toEqual([
      { kind: 'repository', owner: 'owner', repo: 'dots..' },
      { kind: 'repository', owner: 'other', repo: 'repo' },
    ]);
  });
});
