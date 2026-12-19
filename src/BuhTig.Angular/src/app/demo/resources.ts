import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import { Injectable, inject, signal, untracked } from '@angular/core';
import { Observable, of, throwError } from 'rxjs';
import {
  Advisories,
  Commit,
  CommitActivity,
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
  OrganizationHighlights,
  OrganizationStats,
  Refreshed,
  Releases,
  RepositoryDependencies,
  Resources,
  Stats,
  Summary,
  TopRepository,
  YearCount,
} from '../dashboard/resources';
import { Clock } from '../format/clock';
import { Resource } from '../search/parse';
import { sampleAdvisories } from './packages';
import { SampleRepository, World, isSampleOrganization, sampleWorld } from './world';

/**
 * What the demo's dashboards know of their repositories and organization, in place of what
 * BuhTig reads of GitHub (FR-DEMO-03): the sample data of the demo's world, made in the browser.
 * It asks the server for nothing, so that nothing of the demo is cached or counts towards a
 * visitor's limit (FR-DATA-10), and GitHub hears nothing of it. Each method is one of
 * `Resources`', so that the dashboards show the demo's data as they show GitHub's.
 */
@Injectable()
export class DemoResources implements Pick<Resources, keyof Resources> {
  /** The world as of when the demo opened, whose dates stay put while it is open. */
  private readonly world: World = sampleWorld(untracked(inject(Clock).now));

  /** The demo is never refreshed. */
  readonly refreshes = signal(0).asReadonly();

  summary(resource: Resource): Observable<Summary> {
    const known: Summary = {
      path: undefined,
      fetchedAt: undefined,
      repository: undefined,
      organization: undefined,
      denied: undefined,
      notFound: false,
      invalid: false,
      stale: undefined,
      failure: undefined,
    };
    if (resource.kind === 'organization') {
      return of(
        isSampleOrganization(resource.org)
          ? {
              ...known,
              path: `/${this.world.organization.login}`,
              organization: this.world.organization,
            }
          : { ...known, notFound: true },
      );
    }
    const repository = this.repository(resource.owner, resource.repo);
    return of(
      repository
        ? { ...known, path: `/${repository.header.name}`, repository: repository.header }
        : { ...known, notFound: true },
    );
  }

  refresh(): Observable<Refreshed> {
    return of({ status: 'failed' });
  }

  stats(owner: string, repo: string): Observable<Stats> {
    return this.part(owner, repo, ({ stats }) => stats);
  }

  organizationStats(org: string): Observable<OrganizationStats> {
    return this.whole(org, ({ stats }) => stats);
  }

  organizationRepositories(org: string): Observable<ListedRepository[]> {
    return this.whole(org, ({ repositories }) => repositories);
  }

  organizationLanguages(org: string): Observable<LanguageCounts> {
    return this.whole(org, ({ languages }) => languages);
  }

  topRepositories(org: string): Observable<TopRepository[]> {
    return this.whole(org, ({ top }) => top);
  }

  lastPush(org: string): Observable<LastPush> {
    return this.whole(org, ({ lastPush }) => lastPush);
  }

  createdPerYear(org: string): Observable<YearCount[]> {
    return this.whole(org, ({ createdPerYear }) => createdPerYear);
  }

  dependencySources(org: string): Observable<DependencySources> {
    return this.whole(org, ({ dependencies }) => dependencies);
  }

  repositoryDependencies(org: string, repo: string): Observable<RepositoryDependencies> {
    return this.part(org, repo, ({ dependencies }) => dependencies);
  }

  dependencies(owner: string, repo: string): Observable<RepositoryDependencies> {
    return this.part(owner, repo, ({ dependencies }) => dependencies);
  }

  repositoryAdvisories(owner: string, repo: string): Observable<Advisories> {
    return this.part(owner, repo, ({ listed, dependencies }) =>
      sampleAdvisories([{ name: listed.name, packages: dependencies.packages }]),
    );
  }

  advisories(org: string, repositories: number): Observable<Advisories> {
    return this.whole(org, (world) =>
      sampleAdvisories(
        world.dependencies.repositories.slice(0, repositories).map(({ name }) => ({
          name,
          packages: world.repository(name)?.dependencies.packages ?? [],
        })),
      ),
    );
  }

  members(org: string): Observable<Members> {
    return this.whole(org, ({ members }) => members);
  }

  commitActivity(owner: string, repo: string): Observable<CommitActivity> {
    return this.part(owner, repo, ({ activity }) => activity);
  }

  languages(owner: string, repo: string): Observable<Languages> {
    return this.part(owner, repo, ({ languages }) => languages);
  }

  contributors(owner: string, repo: string): Observable<Contributors> {
    return this.part(owner, repo, ({ contributors }) => contributors);
  }

  issues(owner: string, repo: string): Observable<IssuesAndPullRequests> {
    return this.part(owner, repo, ({ issues }) => issues);
  }

  commits(owner: string, repo: string): Observable<Commit[]> {
    return this.part(owner, repo, ({ commits }) => commits);
  }

  releases(owner: string, repo: string): Observable<Releases> {
    return this.part(owner, repo, ({ releases }) => releases);
  }

  highlights(owner: string, repo: string): Observable<Highlights> {
    return this.part(owner, repo, ({ highlights }) => highlights);
  }

  committers(owner: string, repo: string): Observable<Committers> {
    return this.part(owner, repo, ({ committers }) => committers);
  }

  hours(owner: string, repo: string): Observable<Hours> {
    return this.part(owner, repo, ({ hours }) => hours);
  }

  /** The demo holds all its data, its punch cards too. */
  heldHours(owner: string, repo: string): Observable<Hours | undefined> {
    return this.hours(owner, repo);
  }

  organizationHighlights(org: string): Observable<OrganizationHighlights> {
    return this.whole(org, ({ highlights }) => highlights);
  }

  /** A row's commit activity, without the days of the week, as the server gives it. */
  organizationActivity(org: string, repo: string): Observable<CommitActivity> {
    return this.part(org, repo, ({ activity }) => ({
      weeks: activity.weeks,
      total: activity.total,
    }));
  }

  /** Returns cached 26-week commit activity for sample repositories without extra requests. */
  cachedOrganizationActivity(org: string, repo: string): number | undefined {
    const found = this.repository(org, repo);
    if (!found) return undefined;
    return found.activity.weeks.slice(-26).reduce((sum, week) => sum + week.commits, 0);
  }

  /** The demo has no accounts but its organization, whose dashboard asks no more of it. */
  accountType(): Observable<'user' | 'organization' | undefined> {
    return of(undefined);
  }

  userRepositories(): Observable<string[]> {
    return of([]);
  }

  private repository(owner: string, repo: string): SampleRepository | undefined {
    return isSampleOrganization(owner) ? this.world.repository(repo) : undefined;
  }

  /** What `read` gives of the organization `org`, which is not found unless it is the demo's. */
  private whole<T>(org: string, read: (world: World) => T): Observable<T> {
    return isSampleOrganization(org) ? of(read(this.world)) : notFound();
  }

  /** What `read` gives of the repository `owner/repo`, which is not found unless it is the demo's. */
  private part<T>(owner: string, repo: string, read: (repository: SampleRepository) => T) {
    const repository = this.repository(owner, repo);
    return repository ? of(read(repository)) : notFound<T>();
  }
}

/** What the server would answer of a resource that is not there. */
function notFound<T>(): Observable<T> {
  return throwError(() => new HttpErrorResponse({ status: HttpStatusCode.NotFound }));
}
