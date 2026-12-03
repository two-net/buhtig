import { UrlMatchResult, UrlMatcher, UrlSegment } from '@angular/router';
import { ACCOUNT, REPOSITORY, Resource, dashboardPath } from '../search/parse';

// Where comparisons are (FR-COMP-01), after GitHub's own `base...head`: two repositories at
// `/-/compare/{owner}/{repo}...{owner}/{repo}`, and two organizations at
// `/-/compare/{org}...{org}`. Apart from the comparisons' code, since the routes need them.

/** Two resources of a kind, as a comparison has them: the first, then the second. */
export type Sides = readonly [Resource, Resource];

/**
 * The path of the comparison of `first` with `second`, or of the dashboards at the paths
 * `first` and `second`, such as `/-/compare/owner/repo...other/repo`.
 */
export function comparisonPath(first: Resource | string, second: Resource | string): string {
  const name = (side: Resource | string) =>
    (typeof side === 'string' ? side : dashboardPath(side)).replace(/^\//, '');
  return `/-/compare/${name(first)}...${name(second)}`;
}

/**
 * The resources that the path below `/-/compare/` compares, by its `segments`, such as
 * `['owner', 'repo...other', 'repo']`, or `undefined` if it is no comparison's: a repository and
 * an organization, or a resource and itself, whatever the letter case of its names, are not
 * compared. Account names have no periods, but repository names may hold `...` themselves, so
 * the first repository's name ends at the last `...` before the second owner's. The server reads
 * the same paths, in `navigation.rs`.
 */
export function comparisonAt(segments: readonly string[]): Sides | undefined {
  let sides: Sides;
  if (segments.length === 1) {
    const [first, second] = split(segments[0], segments[0].indexOf('...'));
    if (!isAccountName(first) || !isAccountName(second)) {
      return undefined;
    }
    sides = [
      { kind: 'organization', org: first },
      { kind: 'organization', org: second },
    ];
  } else if (segments.length === 3) {
    const [owner, middle, repo] = segments;
    const [first, other] = split(middle, middle.lastIndexOf('...'));
    if (
      !isAccountName(owner) ||
      !isRepositoryName(first) ||
      !isAccountName(other) ||
      !isRepositoryName(repo)
    ) {
      return undefined;
    }
    sides = [
      { kind: 'repository', owner, repo: first },
      { kind: 'repository', owner: other, repo },
    ];
  } else {
    return undefined;
  }
  const [first, second] = sides.map((side) => dashboardPath(side).toLowerCase());
  return first === second ? undefined : sides;
}

/**
 * Matches a comparison of two resources of `kind` below `/-/compare/`, giving the parameters
 * `owner1`, `repo1`, `owner2` and `repo2` of two repositories, or `org1` and `org2` of two
 * organizations.
 */
export function comparisonMatcher(kind: Resource['kind']): UrlMatcher {
  return (segments: UrlSegment[]): UrlMatchResult | null => {
    const sides = comparisonAt(segments.map((segment) => segment.path));
    if (sides === undefined || sides[0].kind !== kind) {
      return null;
    }
    const posParams: Record<string, UrlSegment> = {};
    sides.forEach((side, index) => {
      const names: Record<string, string> =
        side.kind === 'repository' ? { owner: side.owner, repo: side.repo } : { org: side.org };
      for (const [name, value] of Object.entries(names)) {
        posParams[`${name}${index + 1}`] = new UrlSegment(value, {});
      }
    });
    return { consumed: segments, posParams };
  };
}

/** Whether `name` can be a GitHub account's, as the search box says (FR-SRCH-04). */
function isAccountName(name: string): boolean {
  return ACCOUNT.test(name);
}

/** Whether `name` can be a GitHub repository's, as the search box says (FR-SRCH-04). */
function isRepositoryName(name: string): boolean {
  return REPOSITORY.test(name) && name !== '.' && name !== '..';
}

/** `segment` cut around the `...` at `at`, or nothing either side if it has none there. */
function split(segment: string, at: number): [string, string] {
  return at < 0 ? ['', ''] : [segment.slice(0, at), segment.slice(at + '...'.length)];
}
