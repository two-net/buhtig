import { UrlMatchResult, UrlSegment } from '@angular/router';
import { IconName } from '../icon/icon';

// A dashboard's tabs, each at the path of the matching page on GitHub, so that replacing
// `github.com` with BuhTig's host in a GitHub link opens the matching tab (FR-NAV-02). Apart
// from the dashboard's code, since the routes need them.

/**
 * Where the demo's dashboards are, on sample data (FR-DEMO-02): below it, each at the path that
 * a dashboard of GitHub's would have.
 */
export const DEMO_PATH = '/-/demo';

/** The name of the demo's organization, whose repositories the sample data makes up (FR-DEMO-03). */
export const DEMO_ORGANIZATION = 'acme';

/**
 * The tabs of a repository's dashboard, and the year in review of its Highlights (FR-HIGH-10) and
 * its fingerprint (FR-FING-02), pages of the dashboard that its tab bar does not show.
 */
export type RepositoryTab =
  | 'overview'
  | 'activity'
  | 'highlights'
  | 'review'
  | 'fingerprint'
  | 'issues'
  | 'pulls'
  | 'contributors'
  | 'releases'
  | 'dependencies';

/** The tabs of an organization's dashboard, and the year in review of its Highlights. */
export type OrganizationTab =
  | 'overview'
  | 'highlights'
  | 'review'
  | 'repositories'
  | 'people'
  | 'dependencies'
  | 'universe';

/** Where each of a repository's tabs is, below `/{owner}/{repo}`, as on GitHub. */
const REPOSITORY_PATHS: Record<RepositoryTab, string> = {
  overview: '',
  activity: 'activity',
  highlights: 'pulse',
  review: 'pulse/review',
  fingerprint: 'fingerprint',
  issues: 'issues',
  pulls: 'pulls',
  contributors: 'graphs/contributors',
  releases: 'releases',
  dependencies: 'network/dependencies',
};

/**
 * Where each of an organization's tabs but its overview is, below `/orgs/{org}`, as on GitHub:
 * Highlights at the path of its Insights, and Dependencies at that of its insights into them.
 */
const ORGANIZATION_PATHS: Record<Exclude<OrganizationTab, 'overview'>, string> = {
  highlights: 'insights',
  review: 'insights/review',
  repositories: 'repositories',
  people: 'people',
  dependencies: 'insights/dependencies',
  universe: 'universe',
};

/** A tab, as a dashboard's tab bar shows it. */
export interface TabInfo<T extends string> {
  tab: T;
  label: string;
  icon: IconName;
  /**
   * The letter that opens it after `g` (FR-KEY-05, Table 4-5): GitHub's own where it has the
   * same page, as `i` for Issues and `p` for Pull requests, and otherwise its label's first.
   */
  key: string;
}

export const REPOSITORY_TABS: TabInfo<RepositoryTab>[] = [
  { tab: 'overview', label: 'Overview', icon: 'repo', key: 'o' },
  { tab: 'activity', label: 'Activity', icon: 'pulse', key: 'a' },
  { tab: 'highlights', label: 'Highlights', icon: 'sparkle', key: 'h' },
  { tab: 'issues', label: 'Issues', icon: 'issue', key: 'i' },
  { tab: 'pulls', label: 'Pull requests', icon: 'pr', key: 'p' },
  { tab: 'contributors', label: 'Contributors', icon: 'people', key: 'c' },
  { tab: 'releases', label: 'Releases', icon: 'tag', key: 'r' },
  { tab: 'dependencies', label: 'Dependencies', icon: 'package', key: 'd' },
];

export const ORGANIZATION_TABS: TabInfo<OrganizationTab>[] = [
  { tab: 'overview', label: 'Overview', icon: 'home', key: 'o' },
  { tab: 'highlights', label: 'Highlights', icon: 'sparkle', key: 'h' },
  { tab: 'repositories', label: 'Repositories', icon: 'repo', key: 'r' },
  { tab: 'people', label: 'People', icon: 'people', key: 'p' },
  { tab: 'dependencies', label: 'Dependencies', icon: 'package', key: 'd' },
  { tab: 'universe', label: 'Universe', icon: 'universe', key: 'u' },
];

/** The path of a repository's `tab`, such as `/owner/repo/graphs/contributors`. */
export function repositoryTabPath(name: string, tab: RepositoryTab): string {
  const below = REPOSITORY_PATHS[tab];
  return below ? `/${name}/${below}` : `/${name}`;
}

/** The path of an organization's `tab`, such as `/orgs/org/people`, or `/org` for its overview. */
export function organizationTabPath(org: string, tab: OrganizationTab): string {
  return tab === 'overview' ? `/${org}` : `/orgs/${org}/${ORGANIZATION_PATHS[tab]}`;
}

/** The tab of a repository's dashboard at `below`, the path below `/{owner}/{repo}`. */
function repositoryTabAt(below: string): RepositoryTab | undefined {
  return (Object.keys(REPOSITORY_PATHS) as RepositoryTab[]).find(
    (tab) => REPOSITORY_PATHS[tab] === below,
  );
}

/**
 * Matches a repository's dashboard, at `/{owner}/{repo}` or one of its tabs, giving the
 * parameters `owner`, `repo` and `tab`. Other paths below it are the server's to redirect.
 */
export function repositoryMatcher(segments: UrlSegment[]): UrlMatchResult | null {
  const [owner, repo, ...below] = segments;
  if (repo === undefined || owner.path === '-' || owner.path.toLowerCase() === 'orgs') {
    return null;
  }
  const tab = repositoryTabAt(below.map((segment) => segment.path).join('/'));
  return tab === undefined
    ? null
    : { consumed: segments, posParams: { owner, repo, tab: new UrlSegment(tab, {}) } };
}

/**
 * Matches an organization's dashboard, at `/{org}` or one of its tabs below `/orgs/{org}`, such
 * as `/orgs/{org}/people` or `/orgs/{org}/insights/review`, whatever the letter case of `orgs`
 * and the tab, giving the parameters `org` and `tab`.
 */
export function organizationMatcher(segments: UrlSegment[]): UrlMatchResult | null {
  if (segments.length === 1 && segments[0].path !== '-') {
    return {
      consumed: segments,
      posParams: { org: segments[0], tab: new UrlSegment('overview', {}) },
    };
  }
  const [orgs, org, ...below] = segments;
  if (org === undefined || below.length === 0 || orgs.path.toLowerCase() !== 'orgs') {
    return null;
  }
  const path = below.map((segment) => segment.path.toLowerCase()).join('/');
  const tab = (Object.keys(ORGANIZATION_PATHS) as (keyof typeof ORGANIZATION_PATHS)[]).find(
    (name) => ORGANIZATION_PATHS[name] === path,
  );
  return tab === undefined
    ? null
    : { consumed: segments, posParams: { org, tab: new UrlSegment(tab, {}) } };
}

/**
 * Which dashboard `url` is of, whatever its tab and the letter case of its names, such as
 * `repository:owner/repo`, or which comparison, such as `comparison:-/compare/a/b...c/d`
 * (FR-COMP-01), or `undefined` for a page that is neither's. A comparison that moves to its
 * names as GitHub spells them stays the same page. A dashboard of the demo, below `/-/demo`, is
 * another than GitHub's of the same name, such as `demo:organization:acme` (FR-DEMO-02).
 */
export function dashboardOf(url: string): string | undefined {
  const segments = url.split(/[?#]/)[0].split('/').filter(Boolean);
  const [first, second] = segments;
  if (first === '-' && second === 'demo') {
    const dashboard = dashboardOf(`/${segments.slice(2).join('/')}`);
    return dashboard && `demo:${dashboard}`;
  }
  if (first === undefined || first === '-') {
    return second === 'compare' ? `comparison:${segments.join('/').toLowerCase()}` : undefined;
  }
  // `/orgs` alone is the dashboard of an organization of that name, as the routes take it.
  if (first.toLowerCase() === 'orgs' && second !== undefined) {
    return `organization:${second.toLowerCase()}`;
  }
  return second === undefined
    ? `organization:${first.toLowerCase()}`
    : `repository:${first.toLowerCase()}/${second.toLowerCase()}`;
}
