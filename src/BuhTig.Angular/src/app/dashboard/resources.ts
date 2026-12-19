import { HttpClient, HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Observable, catchError, map, of, tap } from 'rxjs';
import { Resource, dashboardPath, parse } from '../search/parse';
import { Computing, Failure, failureOf } from '../widget/load';
import { organizationUrl, repositoryUrl, resourceUrl } from './urls';

/** What a dashboard learns of its repository or organization before its widgets load. */
export interface Summary {
  /**
   * The dashboard's path with the names as GitHub spells them (FR-NAV-04), and with the new
   * names of a repository that was renamed or transferred (FR-NAV-05). `undefined` when the
   * server's answer names no such resource.
   */
  path: string | undefined;
  /** When BuhTig fetched the resource from GitHub (FR-DATA-06), unless the server says not. */
  fetchedAt: Date | undefined;
  /** What a repository's header shows, unless the resource is none, or the answer names none. */
  repository: Repository | undefined;
  /** What an organization's header shows, unless the resource is none, or the answer names none. */
  organization: Organization | undefined;
  /** Why GitHub keeps the resource from the viewer's credential, when it does (FR-PAT-08). */
  denied: Denied | undefined;
  /**
   * Whether GitHub says there is no such resource, which it says too of one that the viewer's
   * credential may not see (FR-ACC-05).
   */
  notFound: boolean;
  /**
   * Whether the name cannot be a GitHub account's or repository's, as the server says without
   * asking GitHub (FR-SRCH-04), as of a URL typed by hand.
   */
  invalid: boolean;
  /**
   * Why the data is older than `cache.ttl`, if it is (FR-DATA-05): GitHub failed, or the server
   * asks GitHub for no more for visitors for now (FR-DATA-10, FR-DATA-11).
   */
  stale: Stale | undefined;
  /** Why BuhTig could show nothing of the resource, if it could not, and has nothing saved. */
  failure: Failure | undefined;
}

/** Why a dashboard shows saved data, older than `cache.ttl`. */
export type Stale = 'held' | 'github';

/** What came of a request to refresh a dashboard (FR-DATA-07). */
export type Refreshed =
  | { status: 'refreshed' }
  /** It was refreshed less than a minute ago, and may be again from `until`, if known. */
  | { status: 'too-soon'; until: Date | undefined }
  | { status: 'failed' };

/**
 * Why GitHub keeps a resource from the viewer's credential (FR-PAT-08): an organization requires
 * it to be authorized for single sign-on, at `url` if GitHub says where, or does not let the
 * user's personal access token in, as when it requires owners to approve fine-grained tokens.
 */
export type Denied = { reason: 'sso'; url: string | undefined } | { reason: 'token' };

/** What a repository's header shows of it (FR-REPO-01). What GitHub does not say is left out. */
export interface Repository {
  /** `owner/repo`, as GitHub spells it. */
  name: string;
  /** An `https` URL. */
  ownerAvatarUrl: string | undefined;
  description: string | undefined;
  visibility: 'public' | 'private' | 'internal';
  archived: boolean;
  template: boolean;
  fork: boolean;
  /** The `owner/repo` of the repository that a fork was forked from. */
  parent: string | undefined;
  topics: string[];
  license: string | undefined;
  defaultBranch: string | undefined;
  /** An `http` or `https` URL, the only kinds BuhTig links to (NFR-SEC-03). */
  homepage: string | undefined;
  createdAt: Date | undefined;
  pushedAt: Date | undefined;
}

/** What an organization's header shows of it (FR-ORG-01). What GitHub does not say is left out. */
export interface Organization {
  /** Its login, as GitHub spells it. */
  login: string;
  /** An `https` URL. */
  avatarUrl: string | undefined;
  /** The name it goes by, if it gives one. */
  displayName: string | undefined;
  description: string | undefined;
  location: string | undefined;
  /** An `http` or `https` URL, the only kinds BuhTig links to (NFR-SEC-03). */
  website: string | undefined;
  createdAt: Date | undefined;
  /** Whether GitHub has verified it. */
  verified: boolean;
}

/** What an organization's stat cards show (FR-ORG-02), of the repositories the viewer may see. */
export interface OrganizationStats {
  repositories: number;
  /** Those of the repositories that are private, which only a token user sees (FR-ORG-09). */
  private: number;
  /** Those of the repositories that are internal, which only a token user sees (FR-ORG-09). */
  internal: number;
  stars: number;
  forks: number;
  /** Issues and pull requests together, as GitHub counts them. */
  openIssuesAndPullRequests: number;
  /** The primary language of the most repositories, unless none has one. */
  topLanguage: string | undefined;
  /**
   * Whether the organization has more repositories than BuhTig reads, so that the figures are
   * of those pushed to most recently, `repositories` of them (FR-ORG-08).
   */
  truncated: boolean;
  /** The round numbers that `repositories` and `stars` passed, unless the server does not say. */
  passed?: PassedFigures;
}

/** A figure whose round numbers are milestones (FR-STRK-08). */
export type Figure = 'repositories' | 'stars' | 'forks' | 'contributors';

/** The highest round number that a figure passed, and when BuhTig first saw it past it. */
export interface Passed {
  round: number;
  at: Date;
}

/** The round numbers that a resource's figures passed, of those that passed any (FR-STRK-08). */
export type PassedFigures = Partial<Record<Figure, Passed>>;

/** One of an organization's repositories, as its repository table lists it (FR-ORG-03). */
export interface ListedRepository {
  /** Its name, without the organization's, as GitHub spells it. */
  name: string;
  /** The path of its dashboard. */
  path: string;
  description: string | undefined;
  /** Its primary language, if it has one. */
  language: string | undefined;
  stars: number;
  forks: number;
  /** Issues and pull requests together, as GitHub counts them. */
  openIssuesAndPullRequests: number;
  pushedAt: Date | undefined;
  /** When it was created, which tells an organization's personality (§4.22). */
  createdAt: Date | undefined;
  fork: boolean;
  archived: boolean;
  /** Only a token user sees private and internal ones (FR-ORG-09). */
  visibility: 'public' | 'private' | 'internal';
  topics: string[];
}

/** How many of an organization's repositories have each primary language (FR-ORG-04). */
export interface LanguageCounts {
  /** The 8 languages of the most repositories, most first. */
  languages: LanguageCount[];
  /** The repositories of all the other languages together, which are "Other". */
  other: number;
}

export interface LanguageCount {
  name: string;
  repositories: number;
}

/** One of the 10 repositories of an organization with the most stars (FR-ORG-05). */
export interface TopRepository {
  /** Its name, without the organization's, as GitHub spells it. */
  name: string;
  /** The path of its dashboard. */
  path: string;
  stars: number;
}

/**
 * How many of an organization's repositories were last pushed to in each period (FR-ORG-06).
 * Each counts in one alone: `last30Days` are those pushed to within 30 days but not within 7,
 * and so on.
 */
export interface LastPush {
  last7Days: number;
  last30Days: number;
  last12Months: number;
  older: number;
}

/** How many of an organization's repositories were created in a year, in UTC (FR-ORG-06). */
export interface YearCount {
  year: number;
  repositories: number;
}

/** The members of an organization that the viewer may see (FR-ORG-07). */
export interface Members {
  /** How many there are. */
  count: number;
  /** Up to 24 of them, in the order GitHub gives them. */
  members: Member[];
}

export interface Member {
  login: string;
  /** An `https` URL. */
  avatarUrl: string | undefined;
  /** Their page on GitHub, which the server tells or else their login gives; none in the demo. */
  url: string | undefined;
}

/** What a repository's stat cards show (FR-REPO-02). */
export interface Stats {
  stars: number;
  forks: number;
  /** Those who get the repository's notifications, not its stargazers. */
  watchers: number;
  /** Issues alone, though GitHub counts pull requests as issues too. */
  openIssues: number;
  openPullRequests: number;
  /** The release GitHub marks as the latest, if there is one. */
  latestRelease: Release | undefined;
  /** The round numbers that `stars` and `forks` passed, unless the server does not say. */
  passed?: PassedFigures;
}

export interface Release {
  tag: string;
  publishedAt: Date | undefined;
  /** Its page on GitHub (FR-REPO-12). */
  url: string | undefined;
}

/** A repository's commits in each of the last 52 weeks, oldest first (FR-REPO-03). */
export interface CommitActivity {
  weeks: Week[];
  /** The commits of all the weeks together. */
  total: number;
  /**
   * The commits of all the weeks on each day of the week, Sunday first, as GitHub counts days,
   * unless the server does not say, as when GitHub did not count them so (FR-ROAST-03).
   */
  weekdays?: number[];
}

export interface Week {
  /** The Sunday it starts on, at midnight UTC, as GitHub counts weeks. */
  start: Date;
  commits: number;
}

/** How much of a repository's code is in each language (FR-REPO-04). */
export interface Languages {
  /** The 8 with the most code, in bytes, most first. */
  languages: Language[];
  /** The bytes of all the others together, which are "Other". */
  other: number;
  /** The bytes of all of them together. */
  total: number;
}

export interface Language {
  name: string;
  bytes: number;
}

/** A repository's top contributors (FR-REPO-05). */
export interface Contributors {
  /** Up to 10, those with the most commits first. */
  contributors: Contributor[];
  /** Whether GitHub does not list them, as for its largest repositories. */
  tooLarge: boolean;
  /** How many contributors it has in all, unless GitHub does not say. */
  count: number | undefined;
  /** The round number that `count` passed, unless the server does not say. */
  passed?: PassedFigures;
}

export interface Contributor {
  login: string;
  /** An `https` URL. */
  avatarUrl: string | undefined;
  /**
   * Their page on GitHub (FR-REPO-12), which the server tells or else their login gives; none in
   * the demo.
   */
  url: string | undefined;
  commits: number;
}

/** A repository's issues and pull requests (FR-REPO-06). */
export interface IssuesAndPullRequests {
  /** Its issues in each state, unless the repository has turned them off on GitHub. */
  issues: { open: number; closed: number } | undefined;
  /**
   * Its pull requests in each state, `closed` being those closed without being merged, unless
   * the repository has turned them off on GitHub.
   */
  pullRequests: { open: number; merged: number; closed: number } | undefined;
  /** Up to 20, those updated last first. */
  recent: IssueOrPullRequest[];
}

export interface IssueOrPullRequest {
  number: number;
  title: string;
  kind: 'issue' | 'pull_request';
  /** Only a pull request is `merged`. One that is `closed` was not. */
  state: 'open' | 'closed' | 'merged';
  /** The login of whoever opened it. */
  author: string | undefined;
  /** When it was opened. */
  createdAt: Date | undefined;
  /** When it last changed. */
  updatedAt: Date | undefined;
  /** Its page on GitHub (FR-REPO-12). */
  url: string | undefined;
}

/** One of the latest commits on a repository's default branch (FR-REPO-07). */
export interface Commit {
  sha: string;
  /** The first line of its message, unless it has none. */
  message: string | undefined;
  /** Its author's GitHub login, or else the name the commit gives. */
  author: string | undefined;
  /** Its author's avatar, an `https` URL, if they have a GitHub account. */
  authorAvatarUrl: string | undefined;
  /** When it was committed, which for a commit merged from elsewhere is when it landed. */
  committedAt: Date | undefined;
  /** Its page on GitHub (FR-REPO-12). */
  url: string | undefined;
}

/** One of a repository's latest releases (FR-REPO-08), which is never a draft. */
export interface ListedRelease extends Release {
  /** Its name, unless it only repeats the tag. */
  name: string | undefined;
  prerelease: boolean;
  /** The branch or commit it was made from. */
  target: string | undefined;
  /**
   * Its place among the repository's releases, oldest first, drafts left out, unless the server
   * cannot tell, for its milestones (FR-STRK-04).
   */
  number: number | undefined;
}

/** A repository's latest releases (FR-REPO-08). */
export interface Releases {
  /** Up to 5, the latest first. */
  releases: ListedRelease[];
  /** How many releases it has in all. */
  count: number;
}

/**
 * A repository's last 52 weeks, as its Highlights sum them up (FR-HIGH-02, FR-HIGH-04): the
 * weeks of its commit-activity chart (FR-REPO-03), and the releases published in them.
 */
export interface Highlights {
  /** The Sunday the first week starts on, at midnight UTC, unless the server does not say. */
  from: Date | undefined;
  /** The Sunday the last week starts on, at midnight UTC, unless the server does not say. */
  to: Date | undefined;
  commits: number;
  /** How many of the 52 weeks had any commits. */
  activeWeeks: number;
  /** The week with the most commits, the latest of those with as many, unless none had any. */
  busiestWeek: Week | undefined;
  /** The commits on each day of the week, Sunday first, unless GitHub did not count them so. */
  weekdays: number[] | undefined;
  /** The day of the week with the most commits, 0 for Sunday, unless none had any. */
  busiestWeekday: { day: number; commits: number } | undefined;
  /** The most weeks in a row with commits, the latest of as many, unless none had any. */
  longestRun: { weeks: number; from: Date; to: Date } | undefined;
  releases: {
    /** The releases published in the period, drafts left out. */
    count: number;
    /** How many of them were prereleases. */
    prereleases: number;
    /** Whether there may be more than `count`, as when GitHub listed only the latest 100. */
    more: boolean;
    /** The newest of them that is not a prerelease, if any. */
    latest: Release | undefined;
  };
}

/** The GitHub accounts with the most commits in a repository's last 52 weeks (FR-HIGH-03). */
export interface Committers {
  /** Up to 5, those with the most commits first. */
  committers: Contributor[];
  /** How many authors had commits in the period, unless GitHub does not say. */
  authors: number | undefined;
  /**
   * How many commits they had, which may be fewer than the commit-activity chart's: GitHub
   * counts neither merges nor empty commits here.
   */
  commits: number | undefined;
  /**
   * Whether GitHub listed as many authors as it lists, those with the most commits of all time,
   * so that others may have had commits in the period too.
   */
  capped: boolean;
  /** Whether GitHub does not count the commits of the repository by author, as for its largest. */
  tooLarge: boolean;
}

/**
 * When a repository's commits were made, by day of the week and hour of the day, over all its
 * history, in the time zone of each commit (FR-HIGH-05).
 */
export interface Hours {
  /** 7 days, Sunday first, of 24 hours each, from midnight: the commits made in each. */
  hours: number[][];
  commits: number;
  /** The hour of the week with the most commits, the first of as many, unless none had any. */
  peak: { day: number; hour: number; commits: number } | undefined;
  busiestDay: { day: number; commits: number } | undefined;
  busiestHour: { hour: number; commits: number } | undefined;
  /** Whether GitHub does not count the commits of the repository by hour, as for its largest. */
  tooLarge: boolean;
}

/** One of an organization's repositories, as its Highlights name it (FR-HIGH-07). */
export interface HighlightedRepository {
  /** Its name, without the organization's, as GitHub spells it. */
  name: string;
  /** The path of its dashboard. */
  path: string;
  /** Only a token user sees private and internal ones (FR-ORG-09). */
  visibility: 'public' | 'private' | 'internal';
}

/**
 * An organization's last 52 weeks, as its Highlights sum them up (FR-HIGH-06, FR-HIGH-07): the
 * commits of the most-starred of its repositories, and the repositories created in them.
 */
export interface OrganizationHighlights {
  /** The Sunday the first week starts on, at midnight UTC, unless the server does not say. */
  from: Date | undefined;
  /** The Sunday the last week starts on, at midnight UTC, unless the server does not say. */
  to: Date | undefined;
  /** How many repositories' commits were compared, the most-starred of `of`. */
  compared: number;
  /** How many repositories could have been: neither archived nor forks, and pushed to lately. */
  of: number;
  /** Whether the organization has more repositories than BuhTig reads (FR-ORG-08). */
  truncated: boolean;
  /** The commits of the repositories compared. */
  commits: number;
  /** How many of them had any. */
  activeRepositories: number;
  /** Their commits in each week, oldest first. */
  weeks: Week[];
  busiestWeek: Week | undefined;
  /** Up to 5, those with the most commits first. */
  mostActive: (HighlightedRepository & { commits: number })[];
  /**
   * Up to 5 whose commits grew from the first 26 weeks, `before`, to the last 26, `after`, those
   * that grew the most first.
   */
  fastestGrowing: (HighlightedRepository & { before: number; after: number })[];
  /** The repositories created in the period, and the 3 with the most stars of them. */
  newRepositories: { count: number; top: (HighlightedRepository & { stars: number })[] };
}

/** The server's answer about a repository or an organization. */
interface Answer {
  name: string;
  fetched_at?: string;
  stale?: string | null;
  repository?: RepositoryAnswer;
  organization?: OrganizationAnswer;
}

/** The server's answer about a repository, for its header. */
interface RepositoryAnswer {
  name: string;
  fetched_at?: string;
  stale?: string | null;
  owner_avatar_url?: string | null;
  description?: string | null;
  visibility?: string;
  archived?: boolean;
  template?: boolean;
  fork?: boolean;
  parent?: string | null;
  topics?: string[];
  license?: string | null;
  default_branch?: string | null;
  homepage?: string | null;
  created_at?: string | null;
  pushed_at?: string | null;
}

/** The server's answer about an organization, for its header. */
interface OrganizationAnswer {
  name: string;
  fetched_at?: string;
  stale?: string | null;
  avatar_url?: string | null;
  display_name?: string | null;
  description?: string | null;
  location?: string | null;
  website?: string | null;
  created_at?: string | null;
  verified?: boolean;
}

/** The server's answer about an organization, for its stat cards. */
interface OrganizationStatsAnswer {
  repositories: number;
  private: number;
  internal: number;
  stars: number;
  forks: number;
  open_issues_and_pull_requests: number;
  top_language: string | null;
  truncated: boolean;
  passed?: PassedAnswer;
}

/** The server's answer of the round numbers that figures passed (FR-STRK-08). */
type PassedAnswer = Partial<Record<string, { round: number; at: string } | null>> | null;

/** The server's answer about an organization, for its repository table. */
interface OrganizationRepositoriesAnswer {
  repositories: {
    name: string;
    description: string | null;
    language: string | null;
    stars: number;
    forks: number;
    open_issues_and_pull_requests: number;
    pushed_at: string | null;
    created_at?: string | null;
    fork: boolean;
    archived: boolean;
    visibility: string;
    topics?: string[];
  }[];
}

/** The server's answer about an organization, for its top-repositories chart. */
interface TopRepositoriesAnswer {
  repositories: { name: string; stars: number }[];
}

/** The server's answer about an organization, for its last-push chart. */
interface LastPushAnswer {
  last_7_days: number;
  last_30_days: number;
  last_12_months: number;
  older: number;
}

/** The server's answer about an organization, for its created-per-year chart. */
interface CreatedPerYearAnswer {
  years: YearCount[];
}

/** The server's answer about an organization, for its members widget. */
interface MembersAnswer {
  count: number;
  members: {
    login: string;
    avatar_url: string | null;
    url: string | null;
  }[];
}

/** The server's answer about a repository, for its stat cards. */
interface StatsAnswer {
  stars: number;
  forks: number;
  watchers: number;
  open_issues: number;
  open_pull_requests: number;
  latest_release: { tag: string; published_at: string | null; url: string | null } | null;
  passed?: PassedAnswer;
}

/** The server's answer about a repository, for its commit-activity chart. */
interface CommitActivityAnswer {
  weeks: { week: string; commits: number }[];
  /** Absent from an organization's repository's, for its sparkline. */
  weekdays?: number[] | null;
}

/** The server's answer about a repository, for its languages chart. */
interface LanguagesAnswer {
  languages: Language[];
  other: number;
}

/** The server's answer about a repository, for its top contributors. */
interface ContributorsAnswer {
  contributors: {
    login: string;
    avatar_url: string | null;
    url: string | null;
    commits: number;
  }[];
  too_large: boolean;
  count?: number | null;
  passed?: PassedAnswer;
}

/** The server's answer about a repository, for its issues and pull requests. */
interface IssuesAnswer {
  issues: { open: number; closed: number } | null;
  pull_requests: { open: number; merged: number; closed: number } | null;
  recent: {
    number: number;
    title: string;
    kind: string;
    state: string;
    author: string | null;
    created_at: string | null;
    updated_at?: string | null;
    url: string | null;
  }[];
}

/** The server's answer about a repository, for its recent commits. */
interface CommitsAnswer {
  commits: {
    sha: string;
    message: string | null;
    author: string | null;
    author_avatar_url?: string | null;
    committed_at: string | null;
    url: string | null;
  }[];
}

/** The server's answer about a repository, for its releases. */
interface ReleasesAnswer {
  releases: {
    tag: string;
    name: string | null;
    published_at: string | null;
    prerelease: boolean;
    url: string | null;
    target?: string | null;
    number?: number | null;
  }[];
  count?: number;
}

/** A week of commits, as the server's answers tell one. */
interface WeekAnswer {
  week: string;
  commits: number;
}

/** The server's answer about a repository, for its Highlights. */
interface HighlightsAnswer {
  from: string;
  to: string;
  commits: number;
  active_weeks: number;
  busiest_week: WeekAnswer | null;
  weekdays: number[] | null;
  busiest_weekday: { day: number; commits: number } | null;
  longest_run: { weeks: number; from: string; to: string } | null;
  releases: {
    count: number;
    prereleases: number;
    more: boolean;
    latest: { tag: string; published_at: string | null; url: string | null } | null;
  };
}

/** The server's answer about a repository, for the top committers of its Highlights. */
interface CommittersAnswer {
  committers: ContributorsAnswer['contributors'];
  authors: number | null;
  commits: number | null;
  capped: boolean;
  too_large: boolean;
}

/** The server's answer about a repository, for the peak hours of its Highlights. */
interface HoursAnswer {
  hours: number[][];
  commits: number;
  peak: { day: number; hour: number; commits: number } | null;
  busiest_day: { day: number; commits: number } | null;
  busiest_hour: { hour: number; commits: number } | null;
  too_large: boolean;
}

/** One of an organization's repositories, as the server's answer for its Highlights names it. */
interface HighlightedAnswer {
  name: string;
  visibility: string;
}

/** The server's answer about an organization, for its Highlights. */
/** The repositories of an organization whose packages can be read (FR-DEP-01). */
export interface DependencySources {
  /** In the order to read them in, the most-starred first. */
  repositories: Pick<ListedRepository, 'name' | 'path' | 'visibility'>[];
  /** How many to read at first, and more at a time. */
  atOnce: number;
  /** How many repositories the organization has, of any kind. */
  of: number;
  /** Whether it has more than BuhTig reads (FR-ORG-08). */
  truncated: boolean;
}

/** A version of a package that a repository depends on, as GitHub's report of it tells. */
export interface Dependency {
  /** The type of the package's URL, such as `npm`, `cargo` or `pypi`. */
  ecosystem: string;
  name: string;
  /** A range where the repository names no one version, or `undefined` where it names none. */
  version: string | undefined;
  license: string | undefined;
  /** Whether the repository names it itself, or `undefined` where the report does not tell. */
  direct: boolean | undefined;
  /** Whether GitHub's advisories can be looked up for that version. */
  checkable: boolean;
}

/** The files of a repository's own that name packages (FR-DEP-10), by their paths. */
export interface DependencyFiles {
  /** Those that its packages were read from. */
  read: string[];
  /** The first of those that BuhTig could not read, and how many there are. */
  unread: string[];
  unreadCount: number;
  /** Whether GitHub listed only some of the repository's files. */
  truncated: boolean;
}

/** What a repository depends on (FR-DEP-02). */
export interface RepositoryDependencies {
  /** Whether GitHub has a report of it that the viewer may see, or files of its own tell. */
  available: boolean;
  /** What its packages were read from, where GitHub gave no report (FR-DEP-10). */
  files?: DependencyFiles;
  packages: Dependency[];
}

export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'unknown';

/** A version of a package, by its ecosystem and name. */
export interface PackageVersion {
  ecosystem: string;
  name: string;
  version: string;
}

/** A security advisory that affects a version of a package (FR-DEP-06). */
export interface Advisory extends PackageVersion {
  id: string;
  severity: Severity;
  summary: string | undefined;
  /** Its page on GitHub. */
  url: string | undefined;
  /** The first version without the flaw, where the advisory names one alone. */
  patched: string | undefined;
}

/** What is known of the security of the packages read. */
export interface Advisories {
  /** The names of the repositories whose packages were looked up. */
  repositories: string[];
  advisories: Advisory[];
  /** The versions of theirs that could have been looked up, but were not this time. */
  unchecked: PackageVersion[];
}

interface DependencySourcesAnswer {
  repositories: { name: string; visibility: string }[];
  at_once: number;
  of: number;
  truncated: boolean;
}

interface RepositoryDependenciesAnswer {
  available: boolean;
  files?: { read: string[]; unread: string[]; unread_count: number; truncated: boolean } | null;
  packages: {
    ecosystem: string;
    name: string;
    version: string | null;
    license: string | null;
    direct: boolean | null;
    checkable: boolean;
  }[];
}

interface AdvisoriesAnswer {
  repositories: string[];
  advisories: (PackageVersion & {
    id: string | null;
    severity: string;
    summary: string | null;
    url: string | null;
    patched: string | null;
  })[];
  unchecked: PackageVersion[];
}

interface OrganizationHighlightsAnswer {
  from: string;
  to: string;
  compared: number;
  of: number;
  truncated: boolean;
  commits: number;
  active_repositories: number;
  weeks: WeekAnswer[];
  busiest_week: WeekAnswer | null;
  most_active: (HighlightedAnswer & { commits: number })[];
  fastest_growing: (HighlightedAnswer & { before: number; after: number })[];
  new_repositories: { count: number; top: (HighlightedAnswer & { stars: number })[] };
}

/** What BuhTig knows of repositories and organizations as a whole. */
@Injectable({ providedIn: 'root' })
export class Resources {
  private readonly http = inject(HttpClient);

  private readonly refreshCount = signal(0);
  private readonly activityCache = new Map<string, number>();

  /**
   * How many times the viewer has refreshed a dashboard, so that what the dashboard shows is
   * asked for again each time (FR-DATA-07).
   */
  readonly refreshes = this.refreshCount.asReadonly();

  /**
   * Total 26-week commits for `org/repo` if already fetched by the repository list, or `undefined`
   * when not yet cached (FR-UNIV-05). Makes no network requests.
   */
  cachedOrganizationActivity(org: string, repo: string): number | undefined {
    return this.activityCache.get(`${org.toLowerCase()}/${repo.toLowerCase()}`);
  }

  /**
   * What BuhTig knows of `resource`: what it is, or that GitHub says there is no such resource,
   * or keeps it from the viewer's credential, or that its name cannot be one, or why BuhTig
   * cannot tell now.
   */
  summary(resource: Resource): Observable<Summary> {
    const answer: Observable<Answer> =
      resource.kind === 'repository'
        ? this.http
            .get<RepositoryAnswer>(repositoryUrl(resource.owner, resource.repo))
            .pipe(map((repository) => ({ ...repository, repository })))
        : this.http
            .get<OrganizationAnswer>(organizationUrl(resource.org))
            .pipe(map((organization) => ({ ...organization, organization })));
    return answer.pipe(
      map(({ name, fetched_at, stale, repository, organization }): Summary => {
        const path = canonicalPath(name, resource.kind);
        return {
          path,
          fetchedAt: date(fetched_at),
          stale: stale === 'held' || stale === 'github' ? stale : undefined,
          failure: undefined,
          repository:
            repository !== undefined && path !== undefined ? header(repository) : undefined,
          organization:
            organization !== undefined && path !== undefined
              ? organizationHeader(organization)
              : undefined,
          denied: undefined,
          notFound: false,
          invalid: false,
        };
      }),
      catchError((error: unknown) => {
        const denied = deniedBy(error);
        const status = error instanceof HttpErrorResponse ? error.status : undefined;
        const notFound = status === HttpStatusCode.NotFound;
        const invalid = status === HttpStatusCode.BadRequest;
        return of<Summary>({
          path: undefined,
          fetchedAt: undefined,
          repository: undefined,
          organization: undefined,
          denied,
          notFound,
          invalid,
          stale: undefined,
          failure: denied || notFound || invalid ? undefined : failureOf(error),
        });
      }),
    );
  }

  /**
   * Asks the server to fetch `resource`'s dashboard from GitHub anew, which only signed-in
   * users may, once a minute (FR-DATA-07, FR-ACC-02). Once it has, what the dashboard shows is
   * asked for again.
   */
  refresh(resource: Resource): Observable<Refreshed> {
    return this.http.post(`${resourceUrl(resource)}/refresh`, null).pipe(
      tap(() => {
        this.activityCache.clear();
        this.refreshCount.update((count) => count + 1);
      }),
      map((): Refreshed => ({ status: 'refreshed' })),
      catchError((error: unknown) =>
        of<Refreshed>(
          error instanceof HttpErrorResponse && error.status === HttpStatusCode.TooManyRequests
            ? { status: 'too-soon', until: date((error.error as { until?: string } | null)?.until) }
            : { status: 'failed' },
        ),
      ),
    );
  }

  /** The figures of the stat cards of the repository `owner/repo`, which fail as it does. */
  stats(owner: string, repo: string): Observable<Stats> {
    return this.http.get<StatsAnswer>(`${repositoryUrl(owner, repo)}/stats`).pipe(
      map((stats) => {
        const release = stats.latest_release;
        return {
          stars: stats.stars,
          forks: stats.forks,
          watchers: stats.watchers,
          openIssues: stats.open_issues,
          openPullRequests: stats.open_pull_requests,
          latestRelease: release
            ? {
                tag: release.tag,
                publishedAt: date(release.published_at),
                url: link(release.url, ['https:']),
              }
            : undefined,
          ...passedOf(stats.passed),
        };
      }),
    );
  }

  /** The figures of the stat cards of the organization `org`, which fail as it does. */
  organizationStats(org: string): Observable<OrganizationStats> {
    return this.http.get<OrganizationStatsAnswer>(`${organizationUrl(org)}/stats`).pipe(
      map((stats) => ({
        repositories: stats.repositories,
        private: stats.private,
        internal: stats.internal,
        stars: stats.stars,
        forks: stats.forks,
        openIssuesAndPullRequests: stats.open_issues_and_pull_requests,
        topLanguage: stats.top_language || undefined,
        truncated: stats.truncated === true,
        ...passedOf(stats.passed),
      })),
    );
  }

  /**
   * The repositories of the organization `org` that its repository table lists, pushed to most
   * recently first, which fail as `organizationStats` does. Any that the server gives a name no
   * repository can have is left out.
   */
  organizationRepositories(org: string): Observable<ListedRepository[]> {
    return this.http
      .get<OrganizationRepositoriesAnswer>(`${organizationUrl(org)}/repositories`)
      .pipe(
        map(({ repositories }) =>
          repositories.flatMap((repository): ListedRepository[] => {
            const path = canonicalPath(`${org}/${repository.name}`, 'repository');
            if (path === undefined) {
              return [];
            }
            const visibility = repository.visibility;
            return [
              {
                name: repository.name,
                path,
                description: repository.description || undefined,
                language: repository.language || undefined,
                stars: repository.stars,
                forks: repository.forks,
                openIssuesAndPullRequests: repository.open_issues_and_pull_requests,
                pushedAt: date(repository.pushed_at),
                createdAt: date(repository.created_at),
                fork: repository.fork === true,
                archived: repository.archived === true,
                visibility:
                  visibility === 'private' || visibility === 'internal' ? visibility : 'public',
                topics: (repository.topics ?? []).filter((topic) => typeof topic === 'string'),
              },
            ];
          }),
        ),
      );
  }

  /**
   * How many of the repositories of the organization `org` have each primary language, which
   * fails as `organizationStats` does.
   */
  organizationLanguages(org: string): Observable<LanguageCounts> {
    return this.http.get<LanguageCounts>(`${organizationUrl(org)}/languages`);
  }

  /**
   * The repositories of the organization `org` with the most stars, most first, which fail as
   * `organizationStats` does. Any that the server gives a name no repository can have is left
   * out.
   */
  topRepositories(org: string): Observable<TopRepository[]> {
    return this.http.get<TopRepositoriesAnswer>(`${organizationUrl(org)}/top-repositories`).pipe(
      map(({ repositories }) =>
        repositories.flatMap(({ name, stars }): TopRepository[] => {
          const path = canonicalPath(`${org}/${name}`, 'repository');
          return path !== undefined ? [{ name, path, stars }] : [];
        }),
      ),
    );
  }

  /**
   * How many of the repositories of the organization `org` were last pushed to in each period,
   * which fails as `organizationStats` does.
   */
  lastPush(org: string): Observable<LastPush> {
    return this.http.get<LastPushAnswer>(`${organizationUrl(org)}/last-push`).pipe(
      map((answer) => ({
        last7Days: answer.last_7_days,
        last30Days: answer.last_30_days,
        last12Months: answer.last_12_months,
        older: answer.older,
      })),
    );
  }

  /**
   * How many of the repositories of the organization `org` were created in each year, oldest
   * first, which fails as `organizationStats` does.
   */
  createdPerYear(org: string): Observable<YearCount[]> {
    return this.http
      .get<CreatedPerYearAnswer>(`${organizationUrl(org)}/created-per-year`)
      .pipe(map(({ years }) => years));
  }

  /** The members of the organization `org` that the viewer may see, which fail as `organizationStats` does. */
  members(org: string): Observable<Members> {
    return this.http.get<MembersAnswer>(`${organizationUrl(org)}/members`).pipe(
      map((answer) => ({
        count: answer.count,
        members: answer.members.map((member) => ({
          login: member.login,
          avatarUrl: link(member.avatar_url, ['https:']),
          url: link(member.url, ['https:']) ?? profileOf(member.login),
        })),
      })),
    );
  }

  /**
   * The commit activity of the repository `owner/repo`, which fails with `Computing` while
   * GitHub is still computing it (FR-REPO-10), and otherwise as `stats` does.
   */
  commitActivity(owner: string, repo: string): Observable<CommitActivity> {
    return this.part<CommitActivityAnswer>(owner, repo, 'commit-activity').pipe(map(activity));
  }

  /** The languages of the repository `owner/repo`, which fail as `commitActivity` does. */
  languages(owner: string, repo: string): Observable<Languages> {
    return this.part<LanguagesAnswer>(owner, repo, 'languages').pipe(
      map(({ languages, other }) => ({
        languages,
        other,
        total: languages.reduce((total, language) => total + language.bytes, other),
      })),
    );
  }

  /** The top contributors of the repository `owner/repo`, which fail as `commitActivity` does. */
  contributors(owner: string, repo: string): Observable<Contributors> {
    return this.part<ContributorsAnswer>(owner, repo, 'contributors').pipe(
      map((answer) => ({
        contributors: answer.contributors.map((contributor) => ({
          login: contributor.login,
          avatarUrl: link(contributor.avatar_url, ['https:']),
          url: link(contributor.url, ['https:']) ?? profileOf(contributor.login),
          commits: contributor.commits,
        })),
        tooLarge: answer.too_large === true,
        count: typeof answer.count === 'number' ? answer.count : undefined,
        ...passedOf(answer.passed),
      })),
    );
  }

  /**
   * The issues and pull requests of the repository `owner/repo`, which fail as `commitActivity`
   * does.
   */
  issues(owner: string, repo: string): Observable<IssuesAndPullRequests> {
    return this.part<IssuesAnswer>(owner, repo, 'issues').pipe(
      map((answer): IssuesAndPullRequests => ({
        issues: answer.issues ?? undefined,
        pullRequests: answer.pull_requests ?? undefined,
        recent: answer.recent.map((item) => ({
          number: item.number,
          title: item.title,
          kind: item.kind === 'pull_request' ? 'pull_request' : 'issue',
          state: item.state === 'closed' || item.state === 'merged' ? item.state : 'open',
          author: item.author || undefined,
          createdAt: date(item.created_at),
          updatedAt: date(item.updated_at),
          url: link(item.url, ['https:']),
        })),
      })),
    );
  }

  /** The latest commits of the repository `owner/repo`, which fail as `commitActivity` does. */
  commits(owner: string, repo: string): Observable<Commit[]> {
    return this.part<CommitsAnswer>(owner, repo, 'commits').pipe(
      map(({ commits }) =>
        commits.map((commit) => ({
          sha: commit.sha,
          message: commit.message || undefined,
          author: commit.author || undefined,
          authorAvatarUrl: link(commit.author_avatar_url, ['https:']),
          committedAt: date(commit.committed_at),
          url: link(commit.url, ['https:']),
        })),
      ),
    );
  }

  /** The latest releases of the repository `owner/repo`, which fail as `commitActivity` does. */
  releases(owner: string, repo: string): Observable<Releases> {
    return this.part<ReleasesAnswer>(owner, repo, 'releases').pipe(
      map((answer) => {
        const releases = answer.releases.map((release) => ({
          tag: release.tag,
          name: release.name || undefined,
          publishedAt: date(release.published_at),
          prerelease: release.prerelease === true,
          url: link(release.url, ['https:']),
          target: release.target || undefined,
          number: typeof release.number === 'number' ? release.number : undefined,
        }));
        return { releases, count: Math.max(answer.count ?? 0, releases.length) };
      }),
    );
  }

  /**
   * The Highlights of the repository `owner/repo`'s last 52 weeks (FR-HIGH-02, FR-HIGH-04), which
   * fail as `commitActivity` does.
   */
  highlights(owner: string, repo: string): Observable<Highlights> {
    return this.part<HighlightsAnswer>(owner, repo, 'highlights').pipe(
      map((answer): Highlights => {
        const run = answer.longest_run;
        const runFrom = date(run?.from);
        const runTo = date(run?.to);
        const latest = answer.releases.latest;
        return {
          from: date(answer.from),
          to: date(answer.to),
          commits: answer.commits,
          activeWeeks: answer.active_weeks,
          busiestWeek: week(answer.busiest_week),
          weekdays:
            Array.isArray(answer.weekdays) &&
            answer.weekdays.length === 7 &&
            answer.weekdays.every((commits) => typeof commits === 'number')
              ? answer.weekdays
              : undefined,
          busiestWeekday: day(answer.busiest_weekday),
          longestRun:
            run && runFrom && runTo ? { weeks: run.weeks, from: runFrom, to: runTo } : undefined,
          releases: {
            count: answer.releases.count,
            prereleases: answer.releases.prereleases,
            more: answer.releases.more === true,
            latest: latest
              ? {
                  tag: latest.tag,
                  publishedAt: date(latest.published_at),
                  url: link(latest.url, ['https:']),
                }
              : undefined,
          },
        };
      }),
    );
  }

  /**
   * The top committers of the repository `owner/repo`'s last 52 weeks (FR-HIGH-03), which fail as
   * `commitActivity` does.
   */
  committers(owner: string, repo: string): Observable<Committers> {
    return this.part<CommittersAnswer>(owner, repo, 'highlights/committers').pipe(
      map((answer) => ({
        committers: answer.committers.map((committer) => ({
          login: committer.login,
          avatarUrl: link(committer.avatar_url, ['https:']),
          url: link(committer.url, ['https:']),
          commits: committer.commits,
        })),
        authors: typeof answer.authors === 'number' ? answer.authors : undefined,
        commits: typeof answer.commits === 'number' ? answer.commits : undefined,
        capped: answer.capped === true,
        tooLarge: answer.too_large === true,
      })),
    );
  }

  /**
   * When the commits of the repository `owner/repo` were made, over all its history
   * (FR-HIGH-05), which fails as `commitActivity` does.
   */
  hours(owner: string, repo: string): Observable<Hours> {
    return this.part<HoursAnswer>(owner, repo, 'highlights/hours').pipe(map(hoursOf));
  }

  /**
   * When the commits of the repository `owner/repo` were made, as `hours` tells it, but only if
   * the viewer's cache holds it fresh, as once its Highlights fetched it, and otherwise
   * `undefined`: the server asks GitHub for nothing (FR-ARCH-05). It fails as `commitActivity`
   * does.
   */
  heldHours(owner: string, repo: string): Observable<Hours | undefined> {
    return this.http
      .get<HoursAnswer>(`${repositoryUrl(owner, repo)}/highlights/hours`, {
        params: { held: '1' },
        observe: 'response',
      })
      .pipe(
        map((response) =>
          response.status === HttpStatusCode.NoContent || response.body === null
            ? undefined
            : hoursOf(response.body),
        ),
      );
  }

  /**
   * The Highlights of the organization `org`'s last 52 weeks (FR-HIGH-06, FR-HIGH-07), which
   * fail with `Computing` while GitHub computes the commit activity of any repository compared
   * (FR-REPO-10), and otherwise as `organizationStats` does. Any repository that the server
   * gives a name no repository can have is left out.
   */
  organizationHighlights(org: string): Observable<OrganizationHighlights> {
    return this.computed<OrganizationHighlightsAnswer>(`${organizationUrl(org)}/highlights`).pipe(
      map((answer): OrganizationHighlights => ({
        from: date(answer.from),
        to: date(answer.to),
        compared: answer.compared,
        of: answer.of,
        truncated: answer.truncated === true,
        commits: answer.commits,
        activeRepositories: answer.active_repositories,
        weeks: activity({ weeks: answer.weeks }).weeks,
        busiestWeek: week(answer.busiest_week),
        mostActive: answer.most_active.flatMap((repository) =>
          highlighted(org, repository, { commits: repository.commits }),
        ),
        fastestGrowing: answer.fastest_growing.flatMap((repository) =>
          highlighted(org, repository, { before: repository.before, after: repository.after }),
        ),
        newRepositories: {
          count: answer.new_repositories.count,
          top: answer.new_repositories.top.flatMap((repository) =>
            highlighted(org, repository, { stars: repository.stars }),
          ),
        },
      })),
    );
  }

  /**
   * The commit activity of the repository `repo` of the organization `org`, for a row of its
   * repository list, which fails as `commitActivity` does. It counts as a load of the
   * organization's dashboard (FR-DATA-10).
   */
  organizationActivity(org: string, repo: string): Observable<CommitActivity> {
    return this.computed<CommitActivityAnswer>(
      `${organizationUrl(org)}/repositories/${encodeURIComponent(repo)}/commit-activity`,
    ).pipe(
      map(activity),
      tap((result) => {
        const commits26w = result.weeks.slice(-26).reduce((sum, week) => sum + week.commits, 0);
        this.activityCache.set(`${org.toLowerCase()}/${repo.toLowerCase()}`, commits26w);
      }),
    );
  }

  /**
   * The repositories of the organization `org` whose packages can be read (FR-DEP-01), which
   * fails as `organizationStats` does. Any that the server gives a name no repository can have
   * is left out.
   */
  dependencySources(org: string): Observable<DependencySources> {
    return this.http.get<DependencySourcesAnswer>(`${organizationUrl(org)}/dependencies`).pipe(
      map((answer) => ({
        repositories: answer.repositories.flatMap(({ name, visibility }) => {
          const path = canonicalPath(`${org}/${name}`, 'repository');
          return path === undefined
            ? []
            : [
                {
                  name,
                  path,
                  visibility:
                    visibility === 'private' || visibility === 'internal' ? visibility : 'public',
                } as const,
              ];
        }),
        atOnce: answer.at_once,
        of: answer.of,
        truncated: answer.truncated === true,
      })),
    );
  }

  /**
   * What the repository `repo` of the organization `org` depends on (FR-DEP-02), or `undefined`
   * when a visitor asks and no one who signed in has read it lately (FR-DEP-04). It fails with
   * `Computing` while GitHub makes its report (FR-REPO-10).
   */
  repositoryDependencies(
    org: string,
    repo: string,
  ): Observable<RepositoryDependencies | undefined> {
    return this.computed<RepositoryDependenciesAnswer | null>(
      `${organizationUrl(org)}/repositories/${encodeURIComponent(repo)}/dependencies`,
    ).pipe(map(dependenciesOf));
  }

  /**
   * What the repository `owner/repo` depends on, for its own dashboard (FR-DEP-09), as
   * `repositoryDependencies` tells it, but of any repository that the viewer may see.
   */
  dependencies(owner: string, repo: string): Observable<RepositoryDependencies | undefined> {
    return this.part<RepositoryDependenciesAnswer | null>(owner, repo, 'dependencies').pipe(
      map(dependenciesOf),
    );
  }

  /**
   * The security advisories of the packages of the first `repositories` of the organization
   * `org`'s that have been read (FR-DEP-06).
   */
  advisories(org: string, repositories: number): Observable<Advisories> {
    return this.http
      .get<AdvisoriesAnswer>(`${organizationUrl(org)}/advisories`, { params: { repositories } })
      .pipe(map(advisoriesOf));
  }

  /** The security advisories of the packages of the repository `owner/repo`, once read. */
  repositoryAdvisories(owner: string, repo: string): Observable<Advisories> {
    return this.part<AdvisoriesAnswer>(owner, repo, 'advisories').pipe(map(advisoriesOf));
  }

  /**
   * Whether `name` is a user's account rather than an organization's (FR-SRCH-06), or `undefined`
   * when BuhTig cannot tell, as when there is no such account.
   */
  accountType(name: string): Observable<'user' | 'organization' | undefined> {
    return this.http.get<{ type: string }>(`/-/api/accounts/${encodeURIComponent(name)}`).pipe(
      map(({ type }) => (type === 'user' || type === 'organization' ? type : undefined)),
      catchError(() => of(undefined)),
    );
  }

  /**
   * Some of the repositories of the user `login`, `owner/repo`, those pushed to last first, to
   * suggest in place of a dashboard of the user (FR-SRCH-06). Any that the server gives a name no
   * repository can have is left out.
   */
  userRepositories(login: string): Observable<string[]> {
    return this.http
      .get<{
        repositories: { name: string }[];
      }>(`/-/api/users/${encodeURIComponent(login)}/repositories`)
      .pipe(
        map(({ repositories }) =>
          repositories.flatMap(({ name }) =>
            canonicalPath(name, 'repository') !== undefined ? [name] : [],
          ),
        ),
      );
  }

  /**
   * The server's answer about `part` of the repository `owner/repo`, such as its languages,
   * which fails with `Computing` while GitHub is still computing it (FR-REPO-10).
   */
  private part<T>(owner: string, repo: string, part: string): Observable<T> {
    return this.computed<T>(`${repositoryUrl(owner, repo)}/${part}`);
  }

  /**
   * The server's answer at `url`, which fails with `Computing` while GitHub computes it, or takes
   * no more requests for as long as `Retry-After` says.
   */
  private computed<T>(url: string): Observable<T> {
    return this.http.get<T>(url, { observe: 'response' }).pipe(
      map((response) => {
        if (response.status === HttpStatusCode.Accepted) {
          const seconds = Number(response.headers.get('Retry-After') ?? undefined);
          throw new Computing(seconds > 0 ? seconds * 1000 : undefined);
        }
        return response.body as T;
      }),
    );
  }
}

/** What a repository depends on, as the server's `answer` tells, which a visitor may get none of. */
function dependenciesOf(
  answer: RepositoryDependenciesAnswer | null,
): RepositoryDependencies | undefined {
  return answer === null
    ? undefined
    : {
        available: answer.available === true,
        files: answer.files
          ? {
              read: answer.files.read,
              unread: answer.files.unread,
              unreadCount: answer.files.unread_count,
              truncated: answer.files.truncated === true,
            }
          : undefined,
        packages: answer.packages.map((dependency) => ({
          ecosystem: dependency.ecosystem,
          name: dependency.name,
          version: dependency.version ?? undefined,
          license: dependency.license ?? undefined,
          direct: dependency.direct ?? undefined,
          checkable: dependency.checkable === true,
        })),
      };
}

function advisoriesOf({ repositories, advisories, unchecked }: AdvisoriesAnswer): Advisories {
  return {
    repositories,
    advisories: advisories.map(({ ecosystem, name, version, ...advisory }) => ({
      ecosystem,
      name,
      version,
      id: advisory.id ?? '',
      severity: SEVERITIES.find((severity) => severity === advisory.severity) ?? 'unknown',
      summary: advisory.summary || undefined,
      url: link(advisory.url, ['https:']),
      patched: advisory.patched || undefined,
    })),
    unchecked,
  };
}

/** The severities that GitHub gives advisories, the most severe first. */
export const SEVERITIES: readonly Severity[] = ['critical', 'high', 'medium', 'low', 'unknown'];

/** When a repository's commits were made, as the server's `answer` tells it (FR-HIGH-05). */
function hoursOf(answer: HoursAnswer): Hours {
  // 7 days of 24 hours, whatever the answer has.
  const hours = Array.from({ length: 7 }, (_, day) =>
    Array.from({ length: 24 }, (_, hour) => {
      const commits = answer.hours?.[day]?.[hour];
      return typeof commits === 'number' && commits > 0 ? commits : 0;
    }),
  );
  const peak = answer.peak;
  const hour = answer.busiest_hour;
  return {
    hours,
    commits: answer.commits,
    peak:
      peak && isDay(peak.day) && isHour(peak.hour)
        ? { day: peak.day, hour: peak.hour, commits: peak.commits }
        : undefined,
    busiestDay: day(answer.busiest_day),
    busiestHour: hour && isHour(hour.hour) ? { hour: hour.hour, commits: hour.commits } : undefined,
    tooLarge: answer.too_large === true,
  };
}

/** The commit activity that the server describes as `answer`. */
function activity(answer: CommitActivityAnswer): CommitActivity {
  const weeks = answer.weeks.flatMap(({ week, commits }) => {
    const start = date(week);
    return start !== undefined ? [{ start, commits }] : [];
  });
  const total = weeks.reduce((total, week) => total + week.commits, 0);
  const weekdays = answer.weekdays;
  return Array.isArray(weekdays) &&
    weekdays.length === 7 &&
    weekdays.every((commits) => Number.isInteger(commits) && commits >= 0)
    ? { weeks, total, weekdays }
    : { weeks, total };
}

/**
 * The repository of the organization `org` that the server describes as `answer`, with its
 * `figures`, unless the server gives it a name no repository can have.
 */
function highlighted<T extends object>(
  org: string,
  answer: HighlightedAnswer,
  figures: T,
): (HighlightedRepository & T)[] {
  const path = canonicalPath(`${org}/${answer.name}`, 'repository');
  const visibility = answer.visibility;
  return path === undefined
    ? []
    : [
        {
          name: answer.name,
          path,
          visibility: visibility === 'private' || visibility === 'internal' ? visibility : 'public',
          ...figures,
        },
      ];
}

/** The week that the server describes as `answer`, if it tells one it can date. */
function week(answer: WeekAnswer | null | undefined): Week | undefined {
  const start = date(answer?.week);
  return answer && start ? { start, commits: answer.commits } : undefined;
}

/** The day of the week that the server describes as `answer`, if it tells one. */
function day(
  answer: { day: number; commits: number } | null | undefined,
): { day: number; commits: number } | undefined {
  return answer && isDay(answer.day) ? { day: answer.day, commits: answer.commits } : undefined;
}

/** Whether `day` is a day of the week, from 0 for Sunday to 6 for Saturday. */
function isDay(day: unknown): day is number {
  return Number.isInteger(day) && (day as number) >= 0 && (day as number) < 7;
}

/** Whether `hour` is an hour of the day, from 0 for midnight to 23. */
function isHour(hour: unknown): hour is number {
  return Number.isInteger(hour) && (hour as number) >= 0 && (hour as number) < 24;
}

/** Why GitHub keeps a resource from the viewer, if `error` is the server's word that it does. */
function deniedBy(error: unknown): Denied | undefined {
  if (!(error instanceof HttpErrorResponse) || error.status !== HttpStatusCode.Forbidden) {
    return undefined;
  }
  const answer: { denied?: unknown; url?: string | null } | null = error.error;
  switch (answer?.denied) {
    case 'sso': {
      const url = link(answer.url, ['https:']);
      return { reason: 'sso', url: url && new URL(url).host === 'github.com' ? url : undefined };
    }
    case 'token':
      return { reason: 'token' };
    default:
      return undefined;
  }
}

/**
 * The path of the dashboard of `name`, an `owner/repo` or an `org` as the server gives it, if
 * it is one of a resource of `kind`, and nothing that `parse` would make one of, such as a URL.
 */
function canonicalPath(name: string, kind: Resource['kind']): string | undefined {
  const parsed = parse(name);
  const path = `/${name}`;
  return parsed.ok && parsed.resource.kind === kind && dashboardPath(parsed.resource) === path
    ? path
    : undefined;
}

function header(answer: RepositoryAnswer): Repository {
  const visibility = answer.visibility;
  const parent = answer.parent ?? undefined;
  return {
    name: answer.name,
    ownerAvatarUrl: link(answer.owner_avatar_url, ['https:']),
    description: answer.description || undefined,
    visibility: visibility === 'private' || visibility === 'internal' ? visibility : 'public',
    archived: answer.archived === true,
    template: answer.template === true,
    fork: answer.fork === true,
    parent:
      parent !== undefined && canonicalPath(parent, 'repository') !== undefined
        ? parent
        : undefined,
    topics: (answer.topics ?? []).filter((topic) => typeof topic === 'string'),
    license: answer.license || undefined,
    defaultBranch: answer.default_branch || undefined,
    homepage: link(answer.homepage, ['http:', 'https:']),
    createdAt: date(answer.created_at),
    pushedAt: date(answer.pushed_at),
  };
}

function organizationHeader(answer: OrganizationAnswer): Organization {
  return {
    login: answer.name,
    avatarUrl: link(answer.avatar_url, ['https:']),
    displayName: answer.display_name || undefined,
    description: answer.description || undefined,
    location: answer.location || undefined,
    website: link(answer.website, ['http:', 'https:']),
    createdAt: date(answer.created_at),
    verified: answer.verified === true,
  };
}

/** The time `text` tells, if it tells one. */
/**
 * The round numbers that figures passed, as `{ passed }`, of those that the server tells in full,
 * or nothing if it tells none, as an older server would not.
 */
function passedOf(answer: PassedAnswer | undefined): { passed?: PassedFigures } {
  if (typeof answer !== 'object' || answer === null) {
    return {};
  }
  const passed: PassedFigures = {};
  for (const figure of ['repositories', 'stars', 'forks', 'contributors'] as const) {
    const crossing = answer[figure];
    const at = date(crossing?.at);
    if (crossing && Number.isSafeInteger(crossing.round) && at) {
      passed[figure] = { round: crossing.round, at };
    }
  }
  return { passed };
}

function date(text: string | null | undefined): Date | undefined {
  const time = new Date(text ?? NaN);
  return isNaN(time.getTime()) ? undefined : time;
}

/** The profile on GitHub of the account `login`, of which the server gives no link. */
function profileOf(login: string): string {
  return `https://github.com/${encodeURIComponent(login)}`;
}

/** `text` if it is an absolute URL with one of `protocols`, such as `https:`. */
function link(text: string | null | undefined, protocols: string[]): string | undefined {
  try {
    return text && protocols.includes(new URL(text).protocol) ? text : undefined;
  } catch {
    return undefined;
  }
}
