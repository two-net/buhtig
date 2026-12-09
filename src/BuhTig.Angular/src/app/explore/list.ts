import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { ExploredRepository, array, count, record, repositoryOf } from './client';

// Explore's list (FR-EXPL-01), which its page alone loads.

/** How Explore lists its repositories (FR-EXPL-01). */
export type Sort = 'commits' | 'releases' | 'stars';

export const SORTS: readonly Sort[] = ['commits', 'releases', 'stars'];

/** What Explore shows: how it lists, in which language, and which page. */
export interface View {
  sort: Sort;
  /** A language, or `undefined` for all of them. */
  language: string | undefined;
  /** From 1. */
  page: number;
}

/** A page of Explore's list. */
export interface ExploredPage {
  view: View;
  /** How many pages the list has, and how many repositories. */
  pages: number;
  total: number;
  /** The languages of the list as it is sorted, the most common first, with their counts. */
  languages: { name: string; count: number }[];
  repositories: ExploredRepository[];
}

/** What Explore's page shows when nothing in its URL says otherwise. */
export const DEFAULT_VIEW: View = { sort: 'commits', language: undefined, page: 1 };

/**
 * The public repositories that the shared cache holds, as Explore lists them, which the server reads
 * from the shared cache alone, never from GitHub, and not in private mode (FR-EXPL-06).
 */
@Injectable({ providedIn: 'root' })
export class ExploreList {
  private readonly http = inject(HttpClient);

  /** A page of the list, as `view` asks for it. */
  list(view: View): Observable<ExploredPage> {
    let params = new HttpParams().set('sort', view.sort).set('page', view.page);
    if (view.language !== undefined) {
      params = params.set('language', view.language);
    }
    return this.http
      .get<unknown>('/-/api/explore', { params })
      .pipe(map((answer) => pageOf(answer, view)));
  }
}

/** The view of an answer's list, as the server showed it, or `asked` where it does not say. */
function viewOf(answer: Record<string, unknown>, asked: View): View {
  const sort = SORTS.find((sort) => sort === answer['sort']) ?? asked.sort;
  const language = typeof answer['language'] === 'string' ? answer['language'] : undefined;
  const page = count(answer['page']) || asked.page;
  return { sort, language, page };
}

/** What the server answered for a page of the list, of what makes sense of it. */
export function pageOf(value: unknown, asked: View): ExploredPage {
  const answer = record(value) ?? {};
  const languages = array(answer['languages']).flatMap((value) => {
    const language = record(value);
    const name = language?.['name'];
    return typeof name === 'string' && name !== ''
      ? [{ name, count: count(language?.['count']) }]
      : [];
  });
  return {
    view: viewOf(answer, asked),
    pages: count(answer['pages']),
    total: count(answer['total']),
    languages,
    repositories: array(answer['repositories']).flatMap((value) => {
      const repository = repositoryOf(value);
      return repository ? [repository] : [];
    }),
  };
}

/** The query of `view` in a page's URL, without what is as it is by default. */
export function viewParams(view: View): Record<string, string | null> {
  return {
    sort: view.sort === DEFAULT_VIEW.sort ? null : view.sort,
    language: view.language ?? null,
    page: view.page === DEFAULT_VIEW.page ? null : `${view.page}`,
  };
}

/** The view that a page's URL asks for, of what makes sense of it. */
export function readView(params: { get(name: string): string | null }): View {
  const sort = SORTS.find((sort) => sort === params.get('sort')) ?? DEFAULT_VIEW.sort;
  const language = params.get('language') || undefined;
  const page = Number(params.get('page') ?? DEFAULT_VIEW.page);
  return {
    sort,
    language,
    page: Number.isSafeInteger(page) && page >= 1 ? page : DEFAULT_VIEW.page,
  };
}
