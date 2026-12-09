import { HttpClient, HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, of, throwError } from 'rxjs';
import { Figure } from '../dashboard/resources';
import { Milestone } from '../milestones/milestones';
import { dashboardPath, parse } from '../search/parse';
import { Insight, insightOf } from '../surprise/insight';

/**
 * A public repository that the shared cache holds, as Explore lists it (FR-EXPL-01), with its
 * figures as BuhTig last fetched them, however long ago (FR-EXPL-02).
 */
export interface ExploredRepository {
  /** `owner/repo`, as GitHub spells it. */
  name: string;
  /** `owner/repo` as the shared cache holds it, where its card is, below `/-/card/`. */
  card: string;
  /** An `https` URL. */
  ownerAvatarUrl: string | undefined;
  description: string | undefined;
  language: string | undefined;
  stars: number;
  forks: number;
  pushedAt: Date | undefined;
  /** The day, in UTC, that its figures were fetched. */
  asOf: Date;
  /** Its commits in the last 4 weeks, if what BuhTig holds of them covers those weeks. */
  commits: number | undefined;
  /** Its latest release, if it has one. */
  release: { tag: string; publishedAt: Date } | undefined;
  /** Its latest milestone of the last 30 days, if it has one (FR-STRK-07 to FR-STRK-09). */
  milestone: Milestone | undefined;
}

/** Why the repository of the day is worth a look, the first that holds (FR-EXPL-04). */
export type Reason =
  | { kind: 'milestone'; milestone: Milestone }
  | { kind: 'release'; tag: string; publishedAt: Date }
  | { kind: 'commits'; commits: number }
  | { kind: 'insight'; insight: Insight }
  | { kind: 'stars'; stars: number };

/** The repository of the day, the same for everyone on its day in UTC (FR-EXPL-03). */
export interface Today {
  day: Date;
  repository: ExploredRepository;
  reason: Reason;
}

/**
 * The repository of the day (FR-EXPL-03), which the server picks from the shared cache alone,
 * never from GitHub, and not in private mode (FR-EXPL-06). Apart from Explore's list
 * (`./list.ts`), so that the home pages load none of the list's code (NFR-PERF-02).
 */
@Injectable({ providedIn: 'root' })
export class ExploreClient {
  private readonly http = inject(HttpClient);

  /**
   * The repository of the day, or `null` if there is none, as when the shared cache holds no
   * public repository or the instance is private.
   */
  today(): Observable<Today | null> {
    return this.http.get<unknown>('/-/api/explore/today').pipe(
      map((answer) => todayOf(answer)),
      catchError((error: unknown) =>
        error instanceof HttpErrorResponse && error.status === HttpStatusCode.NotFound
          ? of(null)
          : throwError(() => error),
      ),
    );
  }
}

/** What the server answered for the repository of the day, if it makes sense of it. */
export function todayOf(value: unknown): Today | null {
  const answer = record(value);
  const day = date(answer?.['day']);
  const repository = repositoryOf(answer?.['repository']);
  const reason = reasonOf(answer?.['reason']);
  return day && repository && reason ? { day, repository, reason } : null;
}

/**
 * A repository as the server lists it, if it is one: of `owner/repo` itself, not of a URL or a
 * deeper path that `parse` would make one of.
 */
export function repositoryOf(value: unknown): ExploredRepository | undefined {
  const row = record(value);
  if (row === undefined) {
    return undefined;
  }
  const [name, card, asOf] = [row['name'], row['card'], date(row['as_of'])];
  if (typeof name !== 'string' || typeof card !== 'string' || !isRepository(name)) {
    return undefined;
  }
  if (!isRepository(card) || asOf === undefined) {
    return undefined;
  }
  const release = record(row['release']);
  const [tag, publishedAt] = [release?.['tag'], date(release?.['published_at'])];
  return {
    name,
    card,
    ownerAvatarUrl: https(row['owner_avatar_url']),
    description: text(row['description']),
    language: text(row['language']),
    stars: count(row['stars']),
    forks: count(row['forks']),
    pushedAt: date(row['pushed_at']),
    asOf,
    commits: Number.isInteger(row['commits']) ? count(row['commits']) : undefined,
    release:
      typeof tag === 'string' && tag !== '' && publishedAt ? { tag, publishedAt } : undefined,
    milestone: milestoneOf(row['milestone']),
  };
}

function isRepository(name: string): boolean {
  const parsed = parse(name);
  return (
    parsed.ok &&
    parsed.resource.kind === 'repository' &&
    dashboardPath(parsed.resource) === `/${name}`
  );
}

const FIGURES: readonly Figure[] = ['repositories', 'stars', 'forks', 'contributors'];

/** A milestone as the server tells it, if it is one, on its day at midnight UTC. */
export function milestoneOf(value: unknown): Milestone | undefined {
  const milestone = record(value);
  const day = date(milestone?.['day']);
  if (milestone === undefined || day === undefined) {
    return undefined;
  }
  switch (milestone['kind']) {
    case 'anniversary': {
      const years = count(milestone['years']);
      return years > 0 ? { kind: 'anniversary', years, day } : undefined;
    }
    case 'release': {
      const [number, tag] = [count(milestone['number']), milestone['tag']];
      return number > 0 && typeof tag === 'string' && tag !== ''
        ? { kind: 'release', number, tag, day }
        : undefined;
    }
    case 'passed': {
      const figure = FIGURES.find((figure) => figure === milestone['figure']);
      const round = count(milestone['round']);
      return figure && round > 0 ? { kind: 'passed', figure, round, day } : undefined;
    }
    default:
      return undefined;
  }
}

/** Why the repository of the day is worth a look, as the server tells it, if it says. */
function reasonOf(value: unknown): Reason | undefined {
  const reason = record(value);
  switch (reason?.['kind']) {
    case 'milestone': {
      const milestone = milestoneOf(reason['milestone']);
      return milestone && { kind: 'milestone', milestone };
    }
    case 'release': {
      const [tag, publishedAt] = [reason['tag'], date(reason['published_at'])];
      return typeof tag === 'string' && tag !== '' && publishedAt
        ? { kind: 'release', tag, publishedAt }
        : undefined;
    }
    case 'commits': {
      const commits = count(reason['commits']);
      return commits > 0 ? { kind: 'commits', commits } : undefined;
    }
    case 'insight': {
      const insight = insightOf(reason['insight']);
      return insight && { kind: 'insight', insight };
    }
    case 'stars':
      return { kind: 'stars', stars: count(reason['stars']) };
    default:
      return undefined;
  }
}

export function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

export function array(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** A whole number of things, or 0. */
export function count(value: unknown): number {
  return Number.isSafeInteger(value) && (value as number) >= 0 ? (value as number) : 0;
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function date(value: unknown): Date | undefined {
  const time = typeof value === 'string' ? new Date(value) : undefined;
  return time && !Number.isNaN(time.getTime()) ? time : undefined;
}

function https(value: unknown): string | undefined {
  try {
    return typeof value === 'string' && new URL(value).protocol === 'https:' ? value : undefined;
  } catch {
    return undefined;
  }
}
