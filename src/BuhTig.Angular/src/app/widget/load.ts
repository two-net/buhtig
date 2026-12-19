import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import { Signal, computed, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { Observable, catchError, concat, map, of, startWith, switchMap, timer } from 'rxjs';

/**
 * Where a widget's data is: on its way, still being computed by GitHub, missing, failed, or
 * there (FR-REPO-09, FR-REPO-10).
 */
export type Load<T> =
  | { status: 'loading' }
  /** `limited` while GitHub takes no more requests for now, and the widget waits until it does. */
  | { status: 'computing'; limited?: true }
  | { status: 'empty' }
  | { status: 'error'; failure: Failure }
  | { status: 'ready'; data: T };

/**
 * Why a widget's data failed to load, for the widget to say what the user can do (NFR-UX-06):
 * - `held`: the server asks GitHub for no more for visitors for now, since the visitor has
 *   loaded as many dashboards as they may, or visitors together nearly have (FR-DATA-10,
 *   FR-DATA-11).
 * - `unavailable`: the server cannot reach its database.
 * - `github`: GitHub failed, or took too long to compute the data (FR-REPO-10), or anything
 *   else did.
 */
export type Failure = 'held' | 'unavailable' | 'github';

/** A widget's data as it loads, and a way to load it again after a failure. */
export interface Loader<T> {
  readonly state: Signal<Load<T>>;
  retry(): void;
}

/**
 * `loader`, but empty when `isEmpty` says that its data holds nothing for the widget that shows
 * it, as when another widget shows the same data and has something to show.
 */
export function emptyWhen<T>(loader: Loader<T>, isEmpty: (data: T) => boolean): Loader<T> {
  return {
    state: computed(() => {
      const state = loader.state();
      return state.status === 'ready' && isEmpty(state.data) ? { status: 'empty' } : state;
    }),
    retry: () => loader.retry(),
  };
}

/**
 * The data of `first` and `second` together, as for a widget that compares two resources
 * (FR-COMP-04): loading, or being computed, while either is, failed while either has, with the
 * first's failure first, and ready once both are. Trying again tries again what failed alone.
 * Empty data is none: `load` it with no `isEmpty`, and use `emptyWhen` on the pair instead.
 */
export function both<A, B>(first: Loader<A>, second: Loader<B>): Loader<[A, B]> {
  return {
    state: computed((): Load<[A, B]> => {
      const [a, b] = [first.state(), second.state()];
      for (const state of [a, b]) {
        if (state.status === 'error') {
          return state;
        }
      }
      for (const status of ['loading', 'computing', 'empty'] as const) {
        if (a.status === status || b.status === status) {
          return { status };
        }
      }
      return a.status === 'ready' && b.status === 'ready'
        ? { status: 'ready', data: [a.data, b.data] }
        : { status: 'loading' };
    }),
    retry: () => {
      for (const loader of [first, second]) {
        if (loader.state().status === 'error') {
          loader.retry();
        }
      }
    },
  };
}

/**
 * What a widget's request fails with while GitHub is still computing its data, as it computes a
 * repository's statistics. The widget then asks again (FR-REPO-10): after `retryAfter`
 * milliseconds when GitHub takes no more requests until then (FR-DEP-02).
 */
export class Computing extends Error {
  constructor(readonly retryAfter?: number) {
    super();
  }
}

/**
 * How long a widget waits each time before it asks again for data that GitHub is still
 * computing: longer each time, and 60 seconds in all (FR-REPO-10). After that it fails.
 */
export const RECHECK_MS = [1_000, 2_000, 4_000, 8_000, 15_000, 30_000];

/**
 * How many times a widget waits for GitHub to take requests again, besides. GitHub's limits that
 * are waited for last about a minute, and what else waits may use up the next one too.
 */
export const MAX_LIMITED = 10;

/**
 * Loads a widget's data with `request`, apart from the other widgets', so that its failure
 * is its own and they go on to show theirs (FR-REPO-09). Data that `isEmpty` says holds
 * nothing, such as a repository's without commits, is shown as empty, not as a failure
 * (FR-REPO-11). While GitHub is still computing the data, it is asked for again
 * (FR-REPO-10).
 *
 * `request` is made again whenever a signal it reads changes, as when the dashboard moves to
 * another repository. It is called where `inject` works, as in a field's initializer.
 */
export function load<T>(
  request: () => Observable<T>,
  isEmpty: (data: T) => boolean = () => false,
): Loader<T> {
  const attempts = signal(0);
  const attempt = computed(() => {
    attempts();
    return request();
  });
  const state = toSignal(toObservable(attempt).pipe(switchMap((data) => loading(data, isEmpty))), {
    initialValue: { status: 'loading' },
  });
  return { state, retry: () => attempts.update((count) => count + 1) };
}

/**
 * What `data` comes to as it loads, once it is subscribed to, as `load` shows it, for what loads
 * any number of them, as an organization's packages are read repository by repository.
 */
export function loading<T>(
  data: Observable<T>,
  isEmpty: (data: T) => boolean = () => false,
): Observable<Load<T>> {
  return answer(data, isEmpty, 0, 0).pipe(startWith<Load<T>>({ status: 'loading' }));
}

/**
 * What `data` comes to, once it has been asked for after `rechecks` waits for GitHub to compute
 * it, and `limited` waits for GitHub to take requests again.
 */
function answer<T>(
  data: Observable<T>,
  isEmpty: (data: T) => boolean,
  rechecks: number,
  limited: number,
): Observable<Load<T>> {
  return data.pipe(
    map((data): Load<T> => (isEmpty(data) ? { status: 'empty' } : { status: 'ready', data })),
    catchError((error: unknown) => {
      if (error instanceof Computing) {
        if (error.retryAfter !== undefined && limited < MAX_LIMITED) {
          return concat(
            of<Load<T>>({ status: 'computing', limited: true }),
            timer(error.retryAfter).pipe(
              switchMap(() => answer(data, isEmpty, rechecks, limited + 1)),
            ),
          );
        }
        if (error.retryAfter === undefined && rechecks < RECHECK_MS.length) {
          return concat(
            of<Load<T>>({ status: 'computing' }),
            timer(RECHECK_MS[rechecks]).pipe(
              switchMap(() => answer(data, isEmpty, rechecks + 1, limited)),
            ),
          );
        }
      }
      return of<Load<T>>({ status: 'error', failure: failureOf(error) });
    }),
  );
}

/** Why a request failed with `error`, as the server's status says. */
export function failureOf(error: unknown): Failure {
  if (!(error instanceof HttpErrorResponse)) {
    return 'github';
  }
  switch (error.status) {
    case HttpStatusCode.TooManyRequests:
      return 'held';
    case HttpStatusCode.ServiceUnavailable:
      return 'unavailable';
    default:
      return 'github';
  }
}
