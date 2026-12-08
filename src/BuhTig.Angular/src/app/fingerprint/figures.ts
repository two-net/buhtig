import { RepositoryData } from '../dashboard/data';
import {
  CommitActivity,
  Contributors,
  Hours,
  Languages,
  Releases,
  Repository,
  Stats,
  Week,
} from '../dashboard/resources';
import { Failure, Load, Loader } from '../widget/load';

/**
 * What a repository's fingerprint is drawn from (FR-FING-01, Table 4-8), each `undefined` while
 * it is not known, as when its part failed to load.
 */
export interface FingerprintFigures {
  /** Its commits in each of the last 52 weeks, oldest first. */
  weeks: readonly Week[] | undefined;
  /** Its languages by bytes, which may be none. */
  languages: Languages | undefined;
  /**
   * Its commits in each hour of the day, from midnight, of all its history, summed over the days
   * of the week, from its punch card, unless GitHub counts none by hour.
   */
  hours: readonly number[] | undefined;
  /** How many contributors it has in all. */
  contributors: number | undefined;
  /** The commits of its top contributors, the most first, naming no one. */
  contributorCommits: readonly number[] | undefined;
  /** When its latest releases were published, up to five. */
  releases: readonly Date[] | undefined;
  stars: number | undefined;
  forks: number | undefined;
  createdAt: Date | undefined;
}

/** The parts of a repository's dashboard that its fingerprint reads (FR-FING-03, FR-FING-07). */
export interface FingerprintParts {
  stats: Loader<Stats>;
  activity: Loader<CommitActivity>;
  languages: Loader<Languages>;
  contributors: Loader<Contributors>;
  releases: Loader<Releases>;
  hours: Loader<Hours | undefined>;
}

/**
 * What the fingerprint's page reads (FR-FING-03): what the dashboard reads anyway, and its punch
 * card, which it asks GitHub for as Highlights do (FR-HIGH-08).
 */
export function pageParts(data: RepositoryData): FingerprintParts {
  return {
    stats: data.stats(),
    activity: data.activity(),
    languages: data.languages(),
    contributors: data.contributors(),
    releases: data.releases(),
    hours: data.hours(),
  };
}

/**
 * What the head's small fingerprint reads (FR-FING-07): what the Overview reads anyway, and its
 * punch card only as the cache holds it already, so that it asks GitHub for nothing more.
 */
export function markParts(data: RepositoryData): FingerprintParts {
  return {
    stats: data.stats(),
    activity: data.activity(),
    languages: data.languages(),
    contributors: data.contributors(),
    releases: data.releases(),
    hours: data.heldHours(),
  };
}

/** The data of `state`, if it has loaded. */
function ready<T>(state: Load<T>): T | undefined {
  return state.status === 'ready' ? state.data : undefined;
}

/** The figures of `repository`, from the states of its `parts`. */
export function figuresOf(
  repository: Repository | undefined,
  parts: FingerprintParts,
): FingerprintFigures {
  const activity = ready(parts.activity.state());
  const contributors = ready(parts.contributors.state());
  const hours = ready(parts.hours.state());
  const stats = ready(parts.stats.state());
  const listed = contributors?.tooLarge ? undefined : contributors?.contributors;
  return {
    weeks: activity?.weeks.length ? activity.weeks : undefined,
    languages: ready(parts.languages.state()),
    hours:
      hours === undefined || hours.tooLarge || hours.commits === 0
        ? undefined
        : Array.from({ length: 24 }, (_, hour) =>
            hours.hours.reduce((sum, day) => sum + (day[hour] ?? 0), 0),
          ),
    contributors: contributors?.count ?? listed?.length,
    contributorCommits: listed?.map((contributor) => contributor.commits),
    releases: ready(parts.releases.state())
      ?.releases.map((release) => release.publishedAt)
      .filter((date) => date !== undefined),
    stars: stats?.stars,
    forks: stats?.forks,
    createdAt: repository?.createdAt,
  };
}

/** What a fingerprint shows of its figures (FR-FING-03). */
export type Drawn =
  /** A placeholder: a part still loads, or GitHub still computes it (FR-REPO-10). */
  | { status: 'loading' }
  /** Why none is drawn: every part failed. */
  | { status: 'failed'; failure: Failure }
  | { status: 'ready'; figures: FingerprintFigures };

/**
 * What the fingerprint of `repository` shows of its `parts`: a placeholder until every one has
 * loaded or failed, so that the picture never changes as they come; then the picture of what is
 * known; or why none is, once every part has failed.
 */
export function drawnOf(repository: Repository | undefined, parts: FingerprintParts): Drawn {
  const states = Object.values(parts).map((part: Loader<unknown>) => part.state());
  if (
    repository === undefined ||
    states.some((state) => state.status === 'loading' || state.status === 'computing')
  ) {
    return { status: 'loading' };
  }
  if (!states.some((state) => state.status === 'ready')) {
    const failed = states.find((state) => state.status === 'error');
    return { status: 'failed', failure: failed?.status === 'error' ? failed.failure : 'github' };
  }
  return { status: 'ready', figures: figuresOf(repository, parts) };
}

/** Asks again for each of `parts` that failed. */
export function retryFailed(parts: FingerprintParts): void {
  for (const part of Object.values(parts) as Loader<unknown>[]) {
    if (part.state().status === 'error') {
      part.retry();
    }
  }
}
