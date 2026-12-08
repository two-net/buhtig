import { HttpClient, HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, throwError } from 'rxjs';
import { Computing } from '../widget/load';

/**
 * A Developer DNA's archetype (Table 4-10), with the figures it comes from and its place in the
 * set, as the server tells it. The server alone tells which holds (FR-DNA-03), and the page words
 * them (`./messages.ts`).
 */
export type Archetype = { number: number } & (
  | { kind: 'architect'; stars: number; commits: number }
  | { kind: 'shipmaster'; releases: number; more: boolean }
  | { kind: 'reviewer'; reviews: number; pulls: number }
  | { kind: 'open-source-hero'; others: number; work: number }
  | { kind: 'bug-hunter'; issues: number; fixes: number }
  | { kind: 'night-owl'; night: number; pushes: number }
  | { kind: 'polyglot'; languages: number }
  | { kind: 'weekend-warrior'; weekend: number; contributions: number }
  | { kind: 'machine'; weeks: number; of: number }
  | { kind: 'explorer'; repositories: number }
  | { kind: 'guardian'; years: number }
  | { kind: 'lone-wolf'; own: number; work: number }
  | { kind: 'free-spirit' }
);

/** A Developer DNA's score (Table 4-11), with its figures, and its percent of them. */
export type Score = { percent: number } & (
  | { kind: 'consistency'; weeks: number; of: number }
  | { kind: 'exploration'; others: number; commits: number }
  | { kind: 'collaboration'; others: number; work: number }
);

/** A Developer DNA: its archetype, the others that hold, its scores, and how many there are. */
export interface Dna {
  archetype: Archetype;
  also: Archetype[];
  scores: Score[];
  of: number;
}

/** The card that the user shares, as the server tells them of it (FR-SHARE-22). */
export interface Shared {
  slug: string;
  frame: string;
  theme: string;
  /** Whether it counts private contributions. */
  private: boolean;
  /** When they last shared it, which is when it is as of. */
  updated_at: string;
}

/** The signed-in user's DNA, and what it comes from, over the last 52 weeks (FR-DNA-02). */
export interface Reading {
  login: string;
  /** Its period. */
  from: string;
  to: string;
  /** Contributions in each week, Sunday to Saturday, oldest first, the last this week. */
  weeks: number[];
  /** Contributions on each day of the week, Sunday first. */
  weekdays: number[];
  /**
   * Pushes in the last 90 days by day of the week, Sunday first, and hour of the day, in the
   * time zone `offset` minutes ahead of UTC, or `null` if GitHub could not tell them.
   */
  hours: number[][] | null;
  offset: number;
  /** Commits by the primary language of their repositories, most first, up to 8. */
  languages: { name: string; commits: number }[];
  /** Commits in repositories of other languages. */
  other_languages: number;
  totals: {
    contributions: number;
    commits: number;
    pulls: number;
    reviews: number;
    issues: number;
    releases: number;
    /** Whether there were more releases than BuhTig counted. */
    more_releases: boolean;
    repositories: number;
    pushes: number | null;
  };
  dna: Dna;
  /** When GitHub gave the oldest of what it comes from. */
  fetched_at: string;
  /** Why it is saved data, if GitHub failed (FR-DATA-05). */
  stale: 'held' | 'github' | null;
  /** Whether it counts private contributions (FR-DNA-04). */
  private: boolean;
  /** Contributions to private repositories that GitHub counted, but kept hidden. */
  restricted: number;
  /** Whether GitHub left some of it out. */
  partial: boolean;
  /** Whether this BuhTig lets users share their card at a link, which private instances do not. */
  sharing: boolean;
  shared: Shared | null;
}

/** A shared card, as anyone with its link is told of it (FR-SHARE-22). */
export interface SharedCard {
  login: string;
  dna: Dna;
  private: boolean;
  as_of: string;
  frame: string;
  theme: string;
}

/** What the user asks of their DNA: their time zone, and whether to count private work. */
export interface Ask {
  /** Minutes ahead of UTC, as the browser's time zone is now. */
  offset: number;
  private: boolean;
}

/** How a card is drawn: its frame (Table 4-12), its theme, and its layout. */
export interface Look {
  frame: Frame;
  theme: string;
  layout: Layout;
}

/** The frames of Table 4-12, in the order the page offers them. */
export const FRAMES = ['classic', 'holo', 'retro', 'blueprint'] as const;
export type Frame = (typeof FRAMES)[number];

/** A card large, as a link preview shows it, or as a trading card. */
export type Layout = 'large' | 'card';

/**
 * Why private contributions could not be read (FR-DNA-04): the user has no valid personal access
 * token, or GitHub rejected it, which the server has marked invalid.
 */
export class TokenProblem extends Error {
  constructor(readonly kind: 'none' | 'rejected') {
    super(`token ${kind}`);
  }
}

/** The offset of the browser's time zone at `now`, in minutes ahead of UTC, as the server takes it. */
export function offsetAt(now: Date): number {
  return Math.min(840, Math.max(-720, -now.getTimezoneOffset()));
}

/** The query that asks for `ask`. */
function query(ask: Ask): string {
  return `offset=${ask.offset}${ask.private ? '&private=1' : ''}`;
}

/** Where the user's own card is drawn, for them alone, in `look`, as `format`. */
export function cardUrl(ask: Ask, look: Look, format: 'svg' | 'png'): string {
  return (
    `/-/api/me/dna/card?${query(ask)}&frame=${look.frame}` +
    `&theme=${encodeURIComponent(look.theme)}&layout=${look.layout}&format=${format}`
  );
}

/** Where the card shared at `slug` is, as an image that anyone with its link may see. */
export function sharedImageUrl(slug: string, layout: Layout, format: 'svg' | 'png'): string {
  return `/-/card/-/dna/${encodeURIComponent(slug)}?format=${format}${layout === 'card' ? '&layout=card' : ''}`;
}

/** The page of the card shared at `slug`, as its link is shared. */
export function sharedPath(slug: string): string {
  return `/-/dna/${encodeURIComponent(slug)}`;
}

/**
 * A signed-in user's Developer DNA (§4.24), which the server reads for them alone, from their own
 * activity, and the card of it that they may share (FR-SHARE-22).
 */
@Injectable({ providedIn: 'root' })
export class DnaClient {
  private readonly http = inject(HttpClient);

  /**
   * The user's DNA, as `ask` asks it. It fails with `TokenProblem` when private work cannot be
   * read, and with `Computing` while GitHub computes what it comes from.
   */
  read(ask: Ask): Observable<Reading> {
    return this.http
      .get<Reading | null>(`/-/api/me/dna?${query(ask)}`, { observe: 'response' })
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

  /**
   * Shares the card of the user's DNA, as it is now, in `look`, at the link they shared it at
   * before, if they did. It answers the card as shared.
   */
  share(ask: Ask, look: Pick<Look, 'frame' | 'theme'>): Observable<Shared> {
    return this.http
      .put<Shared>('/-/api/me/dna/share', { ...ask, ...look })
      .pipe(catchError((error: unknown) => throwError(() => tokenProblem(error) ?? error)));
  }

  /** Stops sharing the user's card, whose link then leads nowhere. */
  unshare(): Observable<void> {
    return this.http.delete<void>('/-/api/me/dna/share');
  }

  /** What the card shared at `slug` shows. It fails with a 404 if no card is shared there. */
  shared(slug: string): Observable<SharedCard> {
    return this.http.get<SharedCard>(`/-/api/dna/${encodeURIComponent(slug)}`);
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
