import {
  Commit,
  CommitActivity,
  Committers,
  Contributor,
  Contributors,
  DependencySources,
  HighlightedRepository,
  Highlights,
  Hours,
  IssueOrPullRequest,
  IssuesAndPullRequests,
  LanguageCounts,
  Languages,
  LastPush,
  ListedRelease,
  ListedRepository,
  Members,
  Organization,
  OrganizationHighlights,
  OrganizationStats,
  Releases,
  Repository,
  RepositoryDependencies,
  Stats,
  TopRepository,
  Week,
  YearCount,
} from '../dashboard/resources';
import { DEMO_ORGANIZATION } from '../dashboard/tabs';
import { busiestWeek, longestStreak, weekStart } from '../streaks/streaks';
import { sampleDependencies } from './packages';

// The demo's world (FR-DEMO-03): a made-up organization and its repositories and people, made
// in the browser from the fixed lists below, the same each time but for its dates, which are
// relative to today. Nothing of it is GitHub's: it has no links, no avatars, and no names of
// anyone. Its figures agree with one another, as GitHub's do, since the dashboards tell of
// them together: the organization's are those of its repositories, and each repository's
// tabs count the same commits, issues and releases.

const DAY = 24 * 60 * 60 * 1000;
const WEEK = 7 * DAY;
const WEEKS = 52;

/** The demo's organization, which `/-/demo` opens (FR-DEMO-02). */
export const SAMPLE_ORGANIZATION = DEMO_ORGANIZATION;

/** How busy a repository has been in the last 52 weeks. */
type Pace = 'record' | 'busy' | 'steady' | 'quiet' | 'none';

/** What the demo says of one of its repositories, from which the rest is made. */
interface Spec {
  name: string;
  description: string;
  /** Its primary language, unless it has none, and the others its code is in. */
  language: string | undefined;
  others: string[];
  topics: string[];
  stars: number;
  /** How many days ago it was created, and last pushed to. */
  created: number;
  pushed: number;
  pace: Pace;
  releases: number;
  license?: string;
  archived?: boolean;
  template?: boolean;
  fork?: boolean;
  /**
   * When its commits land, if not mostly on weekdays and in the daytime: mostly at weekends, or
   * at night, which its personality tells (§4.22).
   */
  rhythm?: 'weekend' | 'night';
  /** Whether its code is spread over its languages, rather than mostly in its primary one. */
  even?: boolean;
  /** Whether one contributor made nearly all of its commits. */
  solo?: boolean;
}

// prettier-ignore
const CATALOGUE: Spec[] = [
  { name: 'rocket', description: 'A tiny, fast HTTP router for edge runtimes.', language: 'TypeScript', others: ['JavaScript', 'CSS', 'Shell'], topics: ['typescript', 'edge', 'http', 'router'], stars: 12840, created: 2380, pushed: 0.1, pace: 'record', releases: 100, license: 'MIT' },
  { name: 'catapult', description: 'Launches builds across many machines at once.', language: 'Rust', others: ['Shell', 'Dockerfile'], topics: ['rust', 'build', 'distributed'], stars: 5320, created: 1490, pushed: 0.6, pace: 'busy', releases: 37, license: 'Apache-2.0' },
  { name: 'magnet', description: 'Pulls logs from everywhere into one place.', language: 'Go', others: ['Shell', 'Makefile'], topics: ['go', 'logging', 'observability'], stars: 3100, created: 1810, pushed: 2, pace: 'busy', releases: 24, license: 'Apache-2.0' },
  { name: 'anvil', description: 'Heavy-duty load testing. Archived: use catapult instead.', language: 'Go', others: ['Shell'], topics: ['go', 'load-testing'], stars: 2210, created: 3020, pushed: 640, pace: 'none', releases: 18, license: 'MIT', archived: true },
  { name: 'spring', description: 'Animation primitives for dashboards.', language: 'TypeScript', others: ['CSS'], topics: ['typescript', 'animation', 'ui'], stars: 1880, created: 1120, pushed: 5, pace: 'steady', releases: 21, license: 'MIT', rhythm: 'weekend' },
  { name: 'lantern', description: 'Lights up slow queries in your database.', language: 'Python', others: ['SQL', 'Shell'], topics: ['python', 'database', 'performance'], stars: 1420, created: 1300, pushed: 9, pace: 'steady', releases: 14, license: 'BSD-3-Clause' },
  { name: 'compass', description: 'Finds the shortest path through a dependency graph.', language: 'Rust', others: [], topics: ['rust', 'graphs', 'dependencies'], stars: 980, created: 990, pushed: 3, pace: 'busy', releases: 11, license: 'MIT' },
  { name: 'beacon', description: 'Health checks that page the right person.', language: 'Go', others: ['Dockerfile'], topics: ['go', 'monitoring'], stars: 760, created: 870, pushed: 18, pace: 'steady', releases: 9, license: 'Apache-2.0' },
  { name: 'ledger', description: 'An append-only store for audit events.', language: 'Rust', others: ['SQL'], topics: ['rust', 'storage', 'audit'], stars: 690, created: 720, pushed: 1, pace: 'busy', releases: 8, license: 'Apache-2.0' },
  { name: 'starter', description: 'A template for new Acme services.', language: 'TypeScript', others: ['Dockerfile', 'Shell'], topics: ['template', 'typescript'], stars: 640, created: 1010, pushed: 44, pace: 'quiet', releases: 0, license: 'MIT', template: true },
  { name: 'harbor', description: 'Container images, built and signed.', language: 'Go', others: ['Dockerfile', 'Shell'], topics: ['go', 'containers', 'supply-chain'], stars: 540, created: 610, pushed: 12, pace: 'steady', releases: 7, license: 'Apache-2.0' },
  { name: 'relay', description: 'Webhooks, queued and retried.', language: 'TypeScript', others: ['JavaScript'], topics: ['typescript', 'webhooks', 'queue'], stars: 430, created: 230, pushed: 0.8, pace: 'busy', releases: 6, license: 'MIT' },
  { name: 'prism', description: 'Design tokens for every theme.', language: 'TypeScript', others: ['CSS', 'JavaScript'], topics: ['design-system', 'tokens', 'css'], stars: 380, created: 540, pushed: 26, pace: 'steady', releases: 12, license: 'MIT' },
  { name: 'legacy-api', description: 'The first Acme API. Archived: see rocket.', language: 'Java', others: ['Shell'], topics: ['java', 'api'], stars: 310, created: 2900, pushed: 900, pace: 'none', releases: 31, license: 'Apache-2.0', archived: true },
  { name: 'orbit', description: 'The Acme mobile app.', language: 'Kotlin', others: ['Java'], topics: ['android', 'kotlin', 'mobile'], stars: 260, created: 680, pushed: 15, pace: 'steady', releases: 16 },
  { name: 'rocket-docs', description: 'The documentation site of rocket.', language: 'TypeScript', others: ['CSS', 'JavaScript'], topics: ['docs', 'rocket'], stars: 140, created: 1500, pushed: 4, pace: 'steady', releases: 0, license: 'CC-BY-4.0' },
  { name: 'old-cli', description: 'The command line tool before rocket had one. Archived.', language: 'Ruby', others: ['Shell'], topics: ['cli', 'ruby'], stars: 140, created: 2700, pushed: 1200, pace: 'none', releases: 12, license: 'MIT', archived: true },
  { name: 'parachute', description: 'Safe rollbacks for iOS releases.', language: 'Swift', others: [], topics: ['ios', 'swift', 'releases'], stars: 120, created: 420, pushed: 70, pace: 'quiet', releases: 4, license: 'MIT' },
  { name: 'toolbox', description: 'Scripts the team runs every day.', language: 'Shell', others: ['Python'], topics: ['scripts', 'automation'], stars: 85, created: 1900, pushed: 33, pace: 'quiet', releases: 0, solo: true },
  { name: 'benchmarks', description: 'Benchmarks of rocket and catapult, run each night.', language: 'Python', others: ['Shell'], topics: ['benchmarks', 'performance'], stars: 64, created: 800, pushed: 6, pace: 'steady', releases: 0, license: 'MIT', rhythm: 'night' },
  { name: 'website', description: 'The Acme website.', language: 'TypeScript', others: ['CSS', 'HTML', 'JavaScript', 'Shell'], topics: ['website'], stars: 52, created: 290, pushed: 8, pace: 'steady', releases: 0, even: true },
  { name: 'blueprint', description: 'Architecture decisions, written down.', language: undefined, others: [], topics: ['docs', 'architecture'], stars: 31, created: 1250, pushed: 120, pace: 'quiet', releases: 0, license: 'CC-BY-4.0' },
  { name: 'yaml-stream', description: 'A fork of a YAML parser, which reads as it streams.', language: 'Rust', others: [], topics: ['rust', 'yaml', 'parser'], stars: 12, created: 330, pushed: 160, pace: 'quiet', releases: 0, license: 'MIT', fork: true },
  { name: 'sandbox', description: 'A place to try things out.', language: 'JavaScript', others: ['HTML'], topics: [], stars: 9, created: 95, pushed: 40, pace: 'quiet', releases: 0 },
];

/** The made-up logins of the organization's members, as made from these, all of them. */
// prettier-ignore
const FIRST = ['ana', 'ben', 'chen', 'dara', 'eli', 'femi', 'gus', 'hana', 'ivo', 'jun', 'kai', 'lena', 'milo', 'nora', 'omar', 'pia', 'quinn', 'ravi', 'sara', 'tomas', 'uma', 'vik', 'wen', 'yara', 'zoe', 'ari', 'bo', 'cleo', 'dev', 'edda', 'finn'];
const SUFFIXES = ['-dev', '-codes', '-io', '-lab', '-hq', '-k', '-x', '42'];

// prettier-ignore
const VERBS = ['Fix', 'Add', 'Refactor', 'Update', 'Remove', 'Improve', 'Document', 'Speed up', 'Simplify', 'Support'];
// prettier-ignore
const OBJECTS = ['cache invalidation on reconnect', 'type exports for plugins', 'a flaky test of the router', 'dependency versions', 'the error for a missing config', 'edge cases of the streaming parser', 'the docs of the new API', 'memory use in large builds', 'the CI matrix', 'unused feature flags', 'retries of rate-limited calls', 'dark mode tokens', 'labels of charts', 'the release notes', 'cold starts'];
// prettier-ignore
const ISSUES = ['Crash when the config file is missing', 'Support custom themes', 'Clarify the install steps on Windows', 'Memory grows in long sessions', 'Add an option to turn off telemetry', 'Build fails on ARM64', 'Unclear error when a token expires', 'Export to CSV', 'Regression in the 2.x parser', 'Slow start with many plugins', 'Typo in the README', 'Flaky test of reconnecting'];
// prettier-ignore
const PULLS = ['Retry with backoff in the fetch client', 'Fix an off-by-one in paging', 'Refactor the plugin loader', 'Bump dependencies', 'Improve the docs of configuration', 'Add dark mode', 'Speed up cold starts', 'Remove deprecated flags', 'Support Windows paths', 'Add benchmarks of the parser'];

/** How often commits land on each day of the week, Sunday first, and in each hour of the day. */
const DAY_WEIGHTS = [0.25, 1.2, 1.3, 1.3, 1.2, 1, 0.3];
// prettier-ignore
const HOUR_WEIGHTS = [0.1, 0.05, 0.03, 0.02, 0.02, 0.05, 0.2, 0.5, 1, 1.4, 1.6, 1.5, 1, 1.3, 1.6, 1.6, 1.4, 1.1, 0.7, 0.5, 0.5, 0.4, 0.3, 0.2];
/** As often, of a repository whose rhythm is at weekends, or at night. */
const WEEKEND_DAY_WEIGHTS = [1.6, 0.5, 0.5, 0.5, 0.5, 0.6, 1.8];
// prettier-ignore
const NIGHT_HOUR_WEIGHTS = [1.4, 1.2, 1, 0.8, 0.6, 0.4, 0.1, 0.1, 0.1, 0.1, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.3, 0.4, 0.6, 1, 1.3];

/** All that the dashboards of one of the demo's repositories show of it. */
export interface SampleRepository {
  listed: ListedRepository;
  header: Repository;
  stats: Stats;
  activity: CommitActivity;
  languages: Languages;
  contributors: Contributors;
  issues: IssuesAndPullRequests;
  commits: Commit[];
  releases: Releases;
  highlights: Highlights;
  committers: Committers;
  hours: Hours;
  dependencies: RepositoryDependencies;
}

/** All that the demo's dashboards show, as of a time. */
export interface World {
  organization: Organization;
  stats: OrganizationStats;
  /** Those pushed to last first, as the server lists them. */
  repositories: ListedRepository[];
  languages: LanguageCounts;
  top: TopRepository[];
  lastPush: LastPush;
  createdPerYear: YearCount[];
  members: Members;
  highlights: OrganizationHighlights;
  dependencies: DependencySources;
  /** The repository named `name`, without the organization's, whatever its letter case. */
  repository(name: string): SampleRepository | undefined;
}

/** Whether `name` is the demo's organization, whatever its letter case. */
export function isSampleOrganization(name: string): boolean {
  return name.toLowerCase() === SAMPLE_ORGANIZATION;
}

/** Whether `owner/repo` is one of the demo's repositories, whatever its letter case. */
export function isSampleRepository(owner: string, repo: string): boolean {
  return isSampleOrganization(owner) && specOf(repo) !== undefined;
}

let made: { now: number; world: World } | undefined;

/** The demo's world as of `now`, the same each time for the same time. */
export function sampleWorld(now: number): World {
  if (made?.now !== now) {
    made = { now, world: makeWorld(now) };
  }
  return made.world;
}

function specOf(name: string): Spec | undefined {
  const wanted = name.toLowerCase();
  return CATALOGUE.find((spec) => spec.name === wanted);
}

function makeWorld(now: number): World {
  const thisWeek = weekStart(now);
  const starts = Array.from({ length: WEEKS }, (_, i) => thisWeek - (WEEKS - 1 - i) * WEEK);
  const logins = membersOf();
  const repositories = new Map(
    CATALOGUE.map((spec) => [spec.name, makeRepository(spec, now, starts, logins)]),
  );
  const all = [...repositories.values()];
  const listed = all
    .map(({ listed }) => listed)
    .sort((a, b) => (b.pushedAt?.getTime() ?? 0) - (a.pushedAt?.getTime() ?? 0));
  const languages = languageCounts(listed);
  return {
    organization: {
      login: SAMPLE_ORGANIZATION,
      avatarUrl: undefined,
      displayName: 'Acme Corp',
      description: "Rockets, anvils and other made-up tools: the sample data of BuhTig's demo.",
      location: undefined,
      website: undefined,
      createdAt: new Date(now - 3400 * DAY),
      verified: false,
    },
    stats: {
      repositories: listed.length,
      private: 0,
      internal: 0,
      stars: sum(listed.map(({ stars }) => stars)),
      forks: sum(listed.map(({ forks }) => forks)),
      openIssuesAndPullRequests: sum(listed.map((r) => r.openIssuesAndPullRequests)),
      topLanguage: languages.languages[0]?.name,
      truncated: false,
    },
    repositories: listed,
    languages,
    top: [...listed]
      .sort((a, b) => b.stars - a.stars || a.name.localeCompare(b.name))
      .slice(0, 10)
      .map(({ name, path, stars }) => ({ name, path, stars })),
    lastPush: lastPush(listed, now),
    createdPerYear: createdPerYear(all, now),
    members: {
      count: logins.length,
      members: logins
        .slice(0, 24)
        .map((login) => ({ login, avatarUrl: undefined, url: undefined })),
    },
    highlights: organizationHighlights(all, starts),
    dependencies: dependencySources(listed, now),
    repository: (name) => {
      const spec = specOf(name);
      return spec && repositories.get(spec.name);
    },
  };
}

/** The repositories whose packages the demo reads, which are those that the server would. */
function dependencySources(listed: ListedRepository[], now: number): DependencySources {
  return {
    repositories: listed
      .filter(
        ({ archived, fork, pushedAt }) =>
          !archived && !fork && pushedAt !== undefined && now - pushedAt.getTime() < WEEKS * WEEK,
      )
      .sort((a, b) => b.stars - a.stars || a.name.localeCompare(b.name))
      .map(({ name, path, visibility }) => ({ name, path, visibility })),
    atOnce: 25,
    of: listed.length,
    truncated: false,
  };
}

/** The members' logins, each once, in a made-up order. */
function membersOf(): string[] {
  const random = seeded('acme:members');
  return FIRST.map((first) => first + pick(random, SUFFIXES));
}

function makeRepository(spec: Spec, now: number, starts: number[], logins: string[]) {
  const random = (part: string) => seeded(`acme/${spec.name}:${part}`);
  const createdAt = now - spec.created * DAY;
  const pushedAt = now - spec.pushed * DAY;
  const counts = weeksOf(spec, starts, createdAt, pushedAt, random('weeks'));
  const weeks: Week[] = counts.map((commits, i) => ({ start: new Date(starts[i]), commits }));
  const total = sum(counts);
  const days = spec.rhythm === 'weekend' ? WEEKEND_DAY_WEIGHTS : DAY_WEIGHTS;
  const weekdays = spread(total, days, random('weekdays'));
  const figures = random('figures');
  const forks = Math.round(spec.stars * (0.03 + figures() * 0.15));
  const watchers = Math.max(1, Math.round(spec.stars * (0.006 + figures() * 0.02)));
  const root = Math.sqrt(spec.stars + 1);
  const openIssues = Math.round(root * (spec.archived ? 0.1 : 0.2 + figures() * 0.5));
  const openPullRequests = Math.round(root * (spec.archived ? 0 : 0.03 + figures() * 0.12));
  // About three in four to nineteen in twenty issues closed, and as many pull requests merged of
  // those closed, as of projects on GitHub: some more than nine in ten, which makes Bug Hunters.
  const closedIssues = Math.round(openIssues * (2 + figures() * 10) + root * 0.5);
  const merged = Math.round(root * (3 + figures() * 9));
  const unmerged = Math.round(merged * (0.08 + figures() * 0.4));
  const people = contributorsOf(spec, total, logins, random('people'));
  const releases = releasesOf(spec, createdAt, pushedAt, random('releases'));
  const name = `${SAMPLE_ORGANIZATION}/${spec.name}`;
  const latest = releases[0];
  const stats: Stats = {
    stars: spec.stars,
    forks,
    watchers,
    openIssues,
    openPullRequests,
    latestRelease: latest && { tag: latest.tag, publishedAt: latest.publishedAt, url: undefined },
  };
  return {
    listed: {
      name: spec.name,
      path: `/${name}`,
      description: spec.description,
      language: spec.language,
      stars: spec.stars,
      forks,
      openIssuesAndPullRequests: openIssues + openPullRequests,
      pushedAt: new Date(pushedAt),
      createdAt: new Date(createdAt),
      fork: spec.fork === true,
      archived: spec.archived === true,
      visibility: 'public',
      topics: spec.topics,
    },
    header: {
      name,
      ownerAvatarUrl: undefined,
      description: spec.description,
      visibility: 'public',
      archived: spec.archived === true,
      template: spec.template === true,
      fork: spec.fork === true,
      parent: undefined,
      topics: spec.topics,
      license: spec.license,
      defaultBranch: 'main',
      homepage: undefined,
      createdAt: new Date(createdAt),
      pushedAt: new Date(pushedAt),
    },
    stats,
    activity: { weeks, total, weekdays },
    languages: languagesOf(spec, random('languages')),
    contributors: people.contributors,
    issues: {
      issues: { open: openIssues, closed: closedIssues },
      pullRequests: { open: openPullRequests, merged, closed: unmerged },
      recent: recentOf(
        { openIssues, closedIssues, openPullRequests, merged, unmerged },
        people.logins,
        pushedAt,
        random('recent'),
      ),
    },
    commits: commitsOf(people.logins, pushedAt, random('commits')),
    releases: { releases: releases.slice(0, 5), count: releases.length },
    highlights: highlightsOf(weeks, total, weekdays, releases),
    committers: committersOf(people.logins, total, random('committers')),
    hours: hoursOf(spec, people.contributors.contributors, random('hours')),
    dependencies: sampleDependencies(spec.language, random('dependencies')),
  } satisfies SampleRepository;
}

/**
 * The commits of each of `starts`' weeks, at the repository's pace: none before it was created
 * or after it was last pushed to, and some in the week it was. A repository at a record pace is
 * on a streak of 17 weeks, its longest, and had its busiest week the last.
 */
function weeksOf(
  spec: Spec,
  starts: number[],
  createdAt: number,
  pushedAt: number,
  random: () => number,
): number[] {
  return starts.map((start, i) => {
    if (start > pushedAt || start + WEEK <= createdAt) {
      return 0;
    }
    const pushedThen = pushedAt < start + WEEK;
    let commits: number;
    switch (spec.pace) {
      case 'record':
        commits = [9, 21, 34].includes(i) ? 0 : i === WEEKS - 2 ? 61 : between(random, 14, 34);
        break;
      case 'busy':
        commits = random() < 0.08 ? 0 : between(random, 4, 22);
        break;
      case 'steady':
        commits = random() < 0.35 ? 0 : between(random, 1, 8);
        break;
      case 'quiet':
        commits = random() < 0.85 ? 0 : between(random, 1, 3);
        break;
      case 'none':
        commits = 0;
        break;
    }
    return pushedThen ? Math.max(1, commits) : commits;
  });
}

/** The languages of the repository's code, its primary language with the most bytes. */
function languagesOf(spec: Spec, random: () => number): Languages {
  if (spec.language === undefined) {
    return { languages: [], other: 0, total: 0 };
  }
  const total = Math.round(40_000 + Math.sqrt(spec.stars) * (20_000 + random() * 60_000));
  let left = total;
  const names = [spec.language, ...spec.others];
  // Spread evenly, each `1 / (i + 2)` of the whole, or else mostly in the primary language.
  const even = names.map((_, i) => 1 / (i + 2));
  const languages = names.map((name, i, all) => {
    const bytes =
      i === all.length - 1
        ? left
        : spec.even
          ? Math.round((total * even[i]) / sum(even))
          : Math.round(left * (i === 0 ? 0.6 + random() * 0.3 : 0.5 + random() * 0.3));
    left -= bytes;
    return { name, bytes };
  });
  return { languages: languages.sort((a, b) => b.bytes - a.bytes), other: 0, total };
}

/**
 * The repository's contributors, of all time, those with the most commits first, and the
 * logins of those who commit to it most, first, from among the members.
 */
function contributorsOf(
  spec: Spec,
  total: number,
  logins: string[],
  random: () => number,
): { contributors: Contributors; logins: string[] } {
  // One contributor makes nearly all commits of a solo repository, and one other a few.
  const count = spec.solo
    ? 2
    : Math.min(logins.length, Math.max(2, Math.round(Math.sqrt(spec.stars) / 2)));
  const chosen = shuffled(logins, random).slice(0, count);
  const all = Math.max(total, 20) * (2 + random() * 3);
  const others = spec.solo ? 30 : 1;
  const contributors: Contributor[] = chosen
    .map((login, i) => ({
      login,
      avatarUrl: undefined,
      url: undefined,
      commits: Math.max(1, Math.round(all / (i + 1.5) ** 1.3 / (i === 0 ? 1 : others))),
    }))
    .sort((a, b) => b.commits - a.commits || a.login.localeCompare(b.login));
  return {
    contributors: { contributors: contributors.slice(0, 10), tooLarge: false, count },
    logins: contributors.map(({ login }) => login),
  };
}

/** The repository's releases, the latest first, each numbered among them all. */
function releasesOf(
  spec: Spec,
  createdAt: number,
  pushedAt: number,
  random: () => number,
): ListedRelease[] {
  // As often as its pace has them, or often enough that all of them come after it was created.
  const pace = spec.pace === 'record' ? 18 : spec.pace === 'busy' ? 35 : 75;
  const every = Math.min(pace * DAY, (pushedAt - createdAt) / (spec.releases * 1.5));
  let at = pushedAt - random() * Math.min(6 * DAY, every);
  const releases: ListedRelease[] = [];
  for (let number = spec.releases; number > 0; number--) {
    const tag = tagOf(number);
    releases.push({
      tag,
      name: undefined,
      publishedAt: new Date(Math.max(at, createdAt)),
      url: undefined,
      prerelease: false,
      target: 'main',
      number,
    });
    at -= every * (0.6 + random() * 0.8);
  }
  return releases;
}

/** A semantic version for the `number`th release, which ever grows. */
function tagOf(number: number): string {
  const n = number - 1;
  return `v${1 + Math.floor(n / 40)}.${Math.floor((n % 40) / 8)}.${n % 8}`;
}

/** Up to 20 of the issues and pull requests, those updated last first. */
function recentOf(
  counts: {
    openIssues: number;
    closedIssues: number;
    openPullRequests: number;
    merged: number;
    unmerged: number;
  },
  logins: string[],
  pushedAt: number,
  random: () => number,
): IssueOrPullRequest[] {
  const issues = counts.openIssues + counts.closedIssues;
  const pulls = counts.openPullRequests + counts.merged + counts.unmerged;
  let number = issues + pulls;
  let at = pushedAt;
  const recent: IssueOrPullRequest[] = [];
  for (let i = 0; i < Math.min(20, number); i++) {
    const pull = random() < pulls / (issues + pulls);
    const open = random() < (pull ? 0.3 : 0.4);
    const state = open ? 'open' : pull && random() < 0.8 ? 'merged' : 'closed';
    recent.push({
      number: number--,
      title: pick(random, pull ? PULLS : ISSUES),
      kind: pull ? 'pull_request' : 'issue',
      state,
      author: pick(random, logins),
      createdAt: new Date(at - between(random, 1, 40) * DAY),
      updatedAt: new Date(at),
      url: undefined,
    });
    at -= random() * 3 * DAY;
  }
  return recent;
}

/** The latest 10 commits on the default branch, the last pushed first. */
function commitsOf(logins: string[], pushedAt: number, random: () => number): Commit[] {
  let at = pushedAt;
  return Array.from({ length: 10 }, () => {
    const commit: Commit = {
      sha: Array.from({ length: 40 }, () => Math.floor(random() * 16).toString(16)).join(''),
      message: `${pick(random, VERBS)} ${pick(random, OBJECTS)}`,
      author: logins[Math.min(logins.length - 1, Math.floor(random() ** 2 * logins.length))],
      authorAvatarUrl: undefined,
      committedAt: new Date(at),
      url: undefined,
    };
    at -= random() * 2 * DAY;
    return commit;
  });
}

/** The repository's last 52 weeks as its Highlights sum them up (FR-HIGH-02, FR-HIGH-04). */
function highlightsOf(
  weeks: Week[],
  total: number,
  weekdays: number[],
  releases: ListedRelease[],
): Highlights {
  const from = weeks[0].start;
  const run = longestStreak(weeks);
  const busiestDay = weekdays.indexOf(Math.max(...weekdays));
  const inPeriod = releases.filter((release) => release.publishedAt! >= from);
  const latest = inPeriod.find((release) => !release.prerelease);
  return {
    from,
    to: weeks[WEEKS - 1].start,
    commits: total,
    activeWeeks: weeks.filter(({ commits }) => commits > 0).length,
    busiestWeek: busiestWeek(weeks),
    weekdays,
    busiestWeekday: total > 0 ? { day: busiestDay, commits: weekdays[busiestDay] } : undefined,
    longestRun: run && { weeks: run.weeks, from: run.from, to: run.to },
    releases: {
      count: inPeriod.length,
      prereleases: inPeriod.filter((release) => release.prerelease).length,
      more: false,
      latest: latest && { tag: latest.tag, publishedAt: latest.publishedAt, url: undefined },
    },
  };
}

/**
 * Those who committed the most in the last 52 weeks, of the repository's contributors: fewer
 * commits than the commit activity, which counts merges too, as GitHub's figures do.
 */
function committersOf(logins: string[], total: number, random: () => number): Committers {
  const counted = Math.round(total * (0.85 + random() * 0.1));
  const authors = total === 0 ? 0 : Math.min(logins.length, Math.max(1, Math.round(total / 40)));
  const shares = Array.from({ length: authors }, (_, i) => 1 / (i + 1) ** 1.2);
  const commits = spread(counted, shares, random);
  const committers = logins
    .slice(0, authors)
    .map((login, i) => ({ login, avatarUrl: undefined, url: undefined, commits: commits[i] }))
    .filter(({ commits }) => commits > 0)
    .sort((a, b) => b.commits - a.commits || a.login.localeCompare(b.login));
  return {
    committers: committers.slice(0, 5),
    authors: committers.length,
    commits: sum(committers.map(({ commits }) => commits)),
    capped: false,
    tooLarge: false,
  };
}

/** When the contributors' commits were made, by day of the week and hour of the day. */
function hoursOf(spec: Spec, contributors: Contributor[], random: () => number): Hours {
  const commits = sum(contributors.map(({ commits }) => commits));
  const byDay = spread(
    commits,
    spec.rhythm === 'weekend' ? WEEKEND_DAY_WEIGHTS : DAY_WEIGHTS,
    random,
  );
  const hourWeights = spec.rhythm === 'night' ? NIGHT_HOUR_WEIGHTS : HOUR_WEIGHTS;
  const hours = byDay.map((count) => spread(count, hourWeights, random));
  let peak: Hours['peak'];
  hours.forEach((day, d) =>
    day.forEach((count, hour) => {
      if (count > 0 && (peak === undefined || count > peak.commits)) {
        peak = { day: d, hour, commits: count };
      }
    }),
  );
  const byHour = hourWeights.map((_, hour) => sum(hours.map((day) => day[hour])));
  const day = byDay.indexOf(Math.max(...byDay));
  const hour = byHour.indexOf(Math.max(...byHour));
  return {
    hours,
    commits,
    peak,
    busiestDay: commits > 0 ? { day, commits: byDay[day] } : undefined,
    busiestHour: commits > 0 ? { hour, commits: byHour[hour] } : undefined,
    tooLarge: false,
  };
}

/**
 * How many repositories have each primary language: the 8 of the most, most first, and of as
 * many the first by name, and the rest together as other.
 */
function languageCounts(repositories: ListedRepository[]): LanguageCounts {
  const counts = new Map<string, number>();
  for (const { language } of repositories) {
    if (language !== undefined) {
      counts.set(language, (counts.get(language) ?? 0) + 1);
    }
  }
  const sorted = [...counts]
    .map(([name, repositories]) => ({ name, repositories }))
    .sort((a, b) => b.repositories - a.repositories || a.name.localeCompare(b.name));
  return {
    languages: sorted.slice(0, 8),
    other: sum(sorted.slice(8).map(({ repositories }) => repositories)),
  };
}

/** How many repositories were last pushed to in each period up to `now`. */
function lastPush(repositories: ListedRepository[], now: number): LastPush {
  const pushes: LastPush = { last7Days: 0, last30Days: 0, last12Months: 0, older: 0 };
  for (const { pushedAt } of repositories) {
    const age = now - (pushedAt?.getTime() ?? 0);
    const period =
      age < 7 * DAY
        ? 'last7Days'
        : age < 30 * DAY
          ? 'last30Days'
          : age < 365 * DAY
            ? 'last12Months'
            : 'older';
    pushes[period] += 1;
  }
  return pushes;
}

/** How many repositories were created in each year, from the first's to this one, in UTC. */
function createdPerYear(repositories: SampleRepository[], now: number): YearCount[] {
  const years = repositories.map(({ header }) => header.createdAt!.getUTCFullYear());
  const first = Math.min(...years);
  const last = Math.max(...years, new Date(now).getUTCFullYear());
  return Array.from({ length: last - first + 1 }, (_, i) => ({
    year: first + i,
    repositories: years.filter((year) => year === first + i).length,
  }));
}

/**
 * The organization's last 52 weeks as its Highlights sum them up (FR-HIGH-06, FR-HIGH-07), as the
 * server does: the commits of the 25 most-starred of its repositories that are neither archived
 * nor forks and were pushed to in them, and the repositories created in them.
 */
function organizationHighlights(
  repositories: SampleRepository[],
  starts: number[],
): OrganizationHighlights {
  const from = starts[0];
  const candidates = repositories
    .filter(({ listed }) => !listed.archived && !listed.fork && listed.pushedAt!.getTime() >= from)
    .sort(
      (a, b) =>
        b.listed.stars - a.listed.stars ||
        b.listed.pushedAt!.getTime() - a.listed.pushedAt!.getTime() ||
        a.listed.name.localeCompare(b.listed.name),
    );
  const compared = candidates.slice(0, 25);
  const weeks: Week[] = starts.map((start, i) => ({
    start: new Date(start),
    commits: sum(compared.map(({ activity }) => activity.weeks[i].commits)),
  }));
  const highlighted = ({ listed }: SampleRepository): HighlightedRepository => ({
    name: listed.name,
    path: listed.path,
    visibility: listed.visibility,
  });
  const half = (repository: SampleRepository, first: boolean) =>
    sum(
      repository.activity.weeks
        .slice(first ? 0 : WEEKS / 2, first ? WEEKS / 2 : WEEKS)
        .map(({ commits }) => commits),
    );
  const active = compared
    .filter(({ activity }) => activity.total > 0)
    .sort(
      (a, b) => b.activity.total - a.activity.total || a.listed.name.localeCompare(b.listed.name),
    );
  const grown = compared
    .map((repository) => ({
      repository,
      before: half(repository, true),
      after: half(repository, false),
    }))
    .filter(({ before, after }) => after > before)
    .sort(
      (a, b) =>
        b.after - b.before - (a.after - a.before) ||
        b.after - a.after ||
        a.repository.listed.name.localeCompare(b.repository.listed.name),
    );
  const created = repositories
    .filter(({ header }) => header.createdAt!.getTime() >= from)
    .sort((a, b) => b.listed.stars - a.listed.stars || a.listed.name.localeCompare(b.listed.name));
  return {
    from: new Date(from),
    to: new Date(starts[WEEKS - 1]),
    compared: compared.length,
    of: candidates.length,
    truncated: false,
    commits: sum(weeks.map(({ commits }) => commits)),
    activeRepositories: active.length,
    weeks,
    busiestWeek: busiestWeek(weeks),
    mostActive: active
      .slice(0, 5)
      .map((repository) => ({ ...highlighted(repository), commits: repository.activity.total })),
    fastestGrowing: grown
      .slice(0, 5)
      .map(({ repository, before, after }) => ({ ...highlighted(repository), before, after })),
    newRepositories: {
      count: created.length,
      top: created
        .slice(0, 3)
        .map((repository) => ({ ...highlighted(repository), stars: repository.listed.stars })),
    },
  };
}

/** `total` shared out at random among as many parts as `weights`, as heavy as each weighs. */
function spread(total: number, weights: number[], random: () => number): number[] {
  const parts = weights.map(() => 0);
  const all = sum(weights);
  for (let i = 0; i < total; i++) {
    let at = random() * all;
    let part = 0;
    while (part < weights.length - 1 && at >= weights[part]) {
      at -= weights[part];
      part += 1;
    }
    parts[part] += 1;
  }
  return parts;
}

/** `items` in a made-up order. */
function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function sum(numbers: number[]): number {
  return numbers.reduce((total, number) => total + number, 0);
}

function pick<T>(random: () => number, items: readonly T[]): T {
  return items[Math.floor(random() * items.length)];
}

function between(random: () => number, low: number, high: number): number {
  return low + Math.floor(random() * (high - low + 1));
}

/** Numbers from 0 to 1 that look random, the same for the same `seed` (FNV-1a, mulberry32). */
function seeded(seed: string): () => number {
  let state = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    state = Math.imul(state ^ seed.charCodeAt(i), 16777619);
  }
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
