import { Injector, Signal, runInInjectionContext } from '@angular/core';
import { Loader } from '../widget/load';
import {
  CommitActivity,
  Commit,
  Committers,
  Contributors,
  DependencySources,
  Highlights,
  Hours,
  IssuesAndPullRequests,
  LanguageCounts,
  Languages,
  LastPush,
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
  YearCount,
} from './resources';

/**
 * What a repository's dashboard knows of it, for its tabs: each part loads once for the
 * dashboard, as the first tab that shows it asks for it, and again on a refresh (FR-DATA-07).
 * Each is asked for where `inject` works, as in a field's initializer.
 */
export abstract class RepositoryData {
  /** `owner/repo`, as GitHub spells it once the dashboard knows, or else as the URL has it. */
  abstract readonly name: Signal<string>;
  /** What the dashboard's head shows of it, once known. */
  abstract readonly repository: Signal<Repository | undefined>;
  abstract readonly stats: () => Loader<Stats>;
  abstract readonly activity: () => Loader<CommitActivity>;
  abstract readonly languages: () => Loader<Languages>;
  abstract readonly contributors: () => Loader<Contributors>;
  abstract readonly issues: () => Loader<IssuesAndPullRequests>;
  abstract readonly commits: () => Loader<Commit[]>;
  abstract readonly releases: () => Loader<Releases>;
  abstract readonly highlights: () => Loader<Highlights>;
  abstract readonly committers: () => Loader<Committers>;
  abstract readonly hours: () => Loader<Hours>;
  /**
   * Its punch card, but only as the cache holds it already, `undefined` if it does not, which
   * asks GitHub for nothing (FR-ARCH-05); once `hours` is asked for in the dashboard, that.
   */
  abstract readonly heldHours: () => Loader<Hours | undefined>;
  /** The packages that it depends on, `undefined` for a visitor when no one has read them. */
  abstract readonly dependencies: () => Loader<RepositoryDependencies | undefined>;
}

/** What an organization's dashboard knows of it, for its tabs, as `RepositoryData` does. */
export abstract class OrganizationData {
  /** Its login, as GitHub spells it once the dashboard knows, or else as the URL has it. */
  abstract readonly login: Signal<string>;
  /** The name it goes by, or else its login. */
  abstract readonly displayName: Signal<string>;
  /** What the dashboard's head shows of it, once known. */
  abstract readonly organization: Signal<Organization | undefined>;
  abstract readonly stats: () => Loader<OrganizationStats>;
  abstract readonly repositories: () => Loader<ListedRepository[]>;
  abstract readonly languages: () => Loader<LanguageCounts>;
  abstract readonly topRepositories: () => Loader<TopRepository[]>;
  abstract readonly lastPush: () => Loader<LastPush>;
  abstract readonly createdPerYear: () => Loader<YearCount[]>;
  abstract readonly members: () => Loader<Members>;
  abstract readonly highlights: () => Loader<OrganizationHighlights>;
  /** The repositories whose packages can be read, which its Dependencies tab reads. */
  abstract readonly dependencies: () => Loader<DependencySources>;
  /**
   * Total 26-week commits for `repo` when already cached, or `undefined` if not yet read
   * (FR-UNIV-05). Never initiates a network request.
   */
  cachedActivity?(repo: string): number | undefined;
  /**
   * The color of each primary language on the dashboard, those of the most repositories in the
   * chart's colors, in order, and the others in the gray of "Other".
   */
  abstract readonly languageColor: Signal<(language: string) => string>;
}

/**
 * `make`, made once, as it is first asked for, where `injector` gives what it needs, so that
 * what it loads lasts as long as `injector`'s component.
 */
export function once<T>(injector: Injector, make: () => T): () => T {
  let made: { value: T } | undefined;
  return () => (made ??= { value: runInInjectionContext(injector, make) }).value;
}

/** Whether two names are the same name, whatever their letter case, as GitHub's are. */
export function sameName(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}
