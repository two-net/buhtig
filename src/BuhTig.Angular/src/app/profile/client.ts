import { HttpClient, HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, of, throwError } from 'rxjs';
import { Computing } from '../widget/load';

/**
 * A stamp of a passport (FR-PROF-06): a public repository contributed to in the last 52 weeks,
 * with the day, in UTC, of the first contribution to it of the period, as `YYYY-MM-DD`, or `null`
 * if GitHub dated none, and whether it is the user's own.
 */
export interface Stamp {
  name: string;
  language: string | null;
  first: string | null;
  contributions: number;
  own: boolean;
}

/**
 * A user's last 52 weeks on GitHub, as their profile tells them (FR-PROF-02 to FR-PROF-06). Its
 * figures may count private work, on its user's own page alone, but its lists name public
 * repositories alone (FR-PROF-07).
 */
export interface Year {
  login: string;
  /** The Sunday its first week starts on, and when it was read. */
  from: string;
  to: string;
  /** Contributions in each week, Sunday to Saturday, oldest first, the last this week. */
  weeks: number[];
  /** The longest run of weeks with contributions, the latest of those as long. */
  longest_run: { weeks: number; from: string; to: string } | null;
  totals: {
    contributions: number;
    /** Weeks with contributions. */
    weeks: number;
    commits: number;
    pulls: number;
    /** How many of the latest pull requests, up to 100, were merged, and how many were read. */
    merged: number;
    merged_of: number;
    reviews: number;
    issues: number;
    releases: number;
    more_releases: boolean;
    repositories: number;
    /** Public repositories of their own, if GitHub said. */
    owned: number | null;
  };
  /** Commits by the primary language of their repositories, most first, up to 8. */
  languages: { name: string; commits: number }[];
  other_languages: number;
  /** Their most starred public repositories. */
  owned: { name: string; language: string | null; stars: number }[];
  /** Others' public repositories that they contributed to most. */
  contributed: {
    name: string;
    language: string | null;
    commits: number;
    pulls: number;
    reviews: number;
    issues: number;
  }[];
  /** Their latest releases of the period, of their own public repositories. */
  releases: { repository: string; tag: string; published_at: string }[];
  stamps: Stamp[];
}

/** A published profile, as its user is told of it (FR-PROF-09). */
export interface Publication {
  /** Where it is, such as `/-/u/mona`. */
  path: string;
  /** When what it shows was read. */
  as_of: string;
  published_at: string;
  updated_at: string;
}

/** The signed-in user's profile, and what it was read from (FR-PROF-01). */
export interface OwnProfile {
  year: Year;
  /** When GitHub gave it. */
  fetched_at: string;
  /** Why it is saved data, if GitHub failed (FR-DATA-05). */
  stale: 'held' | 'github' | null;
  /** Whether it counts private contributions (FR-PROF-07). */
  private: boolean;
  /** Contributions to private repositories that GitHub counted, but kept hidden. */
  restricted: number;
  /** Whether GitHub left some of it out. */
  partial: boolean;
  /** Whether this BuhTig lets users publish their profile, which private instances do not. */
  publishing: boolean;
  published: Publication | null;
}

/** A published profile, as anyone is told of it (FR-PROF-10). */
export interface PublishedProfile {
  year: Year;
  as_of: string;
}

/**
 * Why private contributions could not be read (FR-PROF-07): the user has no valid personal access
 * token, or GitHub rejected it, which the server has marked invalid, as for a Developer DNA.
 */
export class TokenProblem extends Error {
  constructor(readonly kind: 'none' | 'rejected') {
    super(`token ${kind}`);
  }
}

/** Where the user's own card is drawn, for them alone, in `theme`, as `format`. */
export function cardUrl(theme: string, format: 'svg' | 'png'): string {
  return `/-/api/me/profile/card?theme=${encodeURIComponent(theme)}&format=${format}`;
}

/** The page of the profile published by `login`. */
export function publishedPath(login: string): string {
  return `/-/u/${encodeURIComponent(login)}`;
}

/** Where the card of the profile published by `login` is, as an image that anyone may see. */
export function publishedImageUrl(login: string, format: 'svg' | 'png'): string {
  return `/-/card${publishedPath(login)}?format=${format}`;
}

/**
 * A signed-in user's profile (§4.25), which the server reads for them alone, and publishes at
 * their login once they ask it to (FR-PROF-09).
 */
@Injectable({ providedIn: 'root' })
export class ProfileClient {
  private readonly http = inject(HttpClient);

  /**
   * The user's profile, of their private work too if `privately`. It fails with `TokenProblem`
   * when private work cannot be read, and with `Computing` while GitHub computes it.
   */
  read(privately: boolean): Observable<OwnProfile> {
    return this.http
      .get<OwnProfile | null>(`/-/api/me/profile${privately ? '?private=1' : ''}`, {
        observe: 'response',
      })
      .pipe(
        map((response) => {
          if (response.status === HttpStatusCode.Accepted || response.body === null) {
            throw new Computing();
          }
          return response.body;
        }),
        catchError((error: unknown) => throwError(() => tokenProblem(error) ?? error)),
      );
  }

  /** Publishes the user's profile, of their public work as it is now, or brings it up to date. */
  publish(): Observable<Publication> {
    return this.http.put<Publication>('/-/api/me/profile/publish', {});
  }

  /** Stops publishing the user's profile, whose page is then not found. */
  unpublish(): Observable<void> {
    return this.http.delete<void>('/-/api/me/profile/publish');
  }

  /** The profile published by `login`, or `null` if none is. */
  published(login: string): Observable<PublishedProfile | null> {
    return this.http
      .get<PublishedProfile>(`/-/api/u/${encodeURIComponent(login)}`)
      .pipe(
        catchError((error: unknown) =>
          error instanceof HttpErrorResponse && error.status === HttpStatusCode.NotFound
            ? of(null)
            : throwError(() => error),
        ),
      );
  }
}

/** The `TokenProblem` that `error` is, if it is the server's 409. */
function tokenProblem(error: unknown): TokenProblem | undefined {
  if (error instanceof HttpErrorResponse && error.status === HttpStatusCode.Conflict) {
    const kind = (error.error as { token?: unknown } | null)?.token;
    return new TokenProblem(kind === 'rejected' ? 'rejected' : 'none');
  }
  return undefined;
}
