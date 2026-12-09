import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import { Component, DOCUMENT, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { NEVER, Observable, catchError, of, throwError } from 'rxjs';
import { Center } from '../center/center';
import { Clock } from '../format/clock';
import { exactNumber } from '../format/format';
import { Header } from '../header/header';
import { Icon } from '../icon/icon';
import { pagesAround } from '../widget/pages';
import { ExploreStyles } from '../styles/styles';
import { load } from '../widget/load';
import { ExploreClient } from './client';
import {
  ExploreList,
  ExploredPage,
  SORTS as SORT_KEYS,
  Sort,
  View,
  readView,
  viewParams,
} from './list';
import {
  ALL_LANGUAGES,
  EXPLORE_HEADING,
  EXPLORE_LEDE,
  LANGUAGE,
  LIST,
  NEXT,
  NOT_OFFERED,
  NOT_OFFERED_TEXT,
  PAGES,
  PREVIOUS,
  SORT,
  SORTS,
  TRY_AGAIN,
  UNAVAILABLE,
  counted,
  nothingListed,
  pageLabel,
} from './messages';
import { exploreOffered } from './offered';
import { PICKED_HERE, REPOSITORY_OF_THE_DAY, reasonText } from './today-messages';
import { ExploredRow } from './row';

/** How many of the languages listed get colors of their own; the others share one. */
const COLORED = 8;

/**
 * Explore, at `/-/explore` (§4.26): the repository of the day (FR-EXPL-03), and the public
 * repositories that people opened on this BuhTig, as the shared cache holds them however old
 * (FR-EXPL-02), by their commits in the last 4 weeks, their recent releases and milestones, or
 * their stars, in one language or all, 20 to a page (FR-EXPL-01). Each comes with its Share. The
 * view is kept in the URL, each change a step in the history, so that it can be shared and gone
 * back to. A private instance has no Explore, and says so (FR-EXPL-06).
 */
@Component({
  selector: 'app-explore',
  imports: [Center, ExploreStyles, ExploredRow, Header, Icon],
  template: `
    <app-explore-styles />
    <app-header />
    <main id="main" class="page" tabindex="-1">
      @if (offered()) {
        <div class="container explore">
          <h1>{{ EXPLORE_HEADING }}</h1>
          <p class="explore-lede">{{ EXPLORE_LEDE }}</p>

          @if (today(); as today) {
            <section class="explore-today" aria-labelledby="explore-today-heading">
              <h2 id="explore-today-heading">{{ REPOSITORY_OF_THE_DAY }}</h2>
              <p class="explore-why">{{ reasonText(today.reason, now()) }}</p>
              <app-explored-row
                [repository]="today.repository"
                [color]="color(today.repository.language)"
              />
              <p class="explore-note">{{ PICKED_HERE }}</p>
            </section>
          }

          <section class="explore-list" [attr.aria-label]="LIST">
            <div class="filters">
              <div class="seg" role="radiogroup" [attr.aria-label]="SORT">
                @for (sort of sorts; track sort) {
                  <label>
                    <input
                      type="radio"
                      name="explore-sort"
                      [value]="sort"
                      [checked]="view().sort === sort"
                      (change)="change({ sort })"
                    />{{ SORTS[sort] }}
                  </label>
                }
              </div>
              <select
                #language
                class="select"
                [attr.aria-label]="LANGUAGE"
                (change)="change({ language: language.value || undefined })"
              >
                <option value="" [selected]="shown().language === undefined">
                  {{ ALL_LANGUAGES }}
                </option>
                @for (option of languages(); track option.name) {
                  <option [value]="option.name" [selected]="shown().language === option.name">
                    {{ option.name }} ({{ exactNumber(option.count) }})
                  </option>
                }
              </select>
            </div>
            @switch (list.state().status) {
              @case ('ready') {
                @if (page(); as page) {
                  <p class="count-note" aria-live="polite">{{ counted(page.total) }}</p>
                  <ul class="rows repo-list" [attr.aria-label]="LIST">
                    @for (repository of page.repositories; track repository.name) {
                      <li>
                        <app-explored-row
                          [repository]="repository"
                          [color]="color(repository.language)"
                        />
                      </li>
                    } @empty {
                      <li class="empty-note">
                        {{ nothingListed(page.view.sort, page.view.language) }}
                      </li>
                    }
                  </ul>
                  @if (page.pages > 1) {
                    <nav class="pager" [attr.aria-label]="PAGES">
                      <button
                        type="button"
                        [disabled]="page.view.page <= 1"
                        (click)="go(page.view.page - 1)"
                      >
                        <app-icon name="chevl" />{{ PREVIOUS }}
                      </button>
                      @for (item of pagesOf(page); track $index) {
                        @if (item === 'gap') {
                          <span class="gap" aria-hidden="true">…</span>
                        } @else {
                          <button
                            type="button"
                            [attr.aria-current]="item + 1 === page.view.page ? 'page' : null"
                            [attr.aria-label]="pageLabel(item + 1)"
                            (click)="go(item + 1)"
                          >
                            {{ exactNumber(item + 1) }}
                          </button>
                        }
                      }
                      <button
                        type="button"
                        [disabled]="page.view.page >= page.pages"
                        (click)="go(page.view.page + 1)"
                      >
                        {{ NEXT }}<app-icon name="chevr" />
                      </button>
                    </nav>
                  }
                }
              }
              @case ('error') {
                <div class="explore-failed" role="alert">
                  <p>{{ UNAVAILABLE }}</p>
                  <button type="button" class="btn sm" (click)="list.retry()">
                    <app-icon name="refresh" />{{ TRY_AGAIN }}
                  </button>
                </div>
              }
              @default {
                <ul class="rows repo-list" aria-busy="true" [attr.aria-label]="LIST">
                  @for (row of skeleton; track row) {
                    <li class="explore-skel">
                      <span class="skel line lg"></span>
                      <span class="skel line"></span>
                      <span class="skel line thin"></span>
                    </li>
                  }
                </ul>
              }
            }
          </section>
        </div>
      } @else {
        <app-center icon="lock" [heading]="NOT_OFFERED" [text]="NOT_OFFERED_TEXT" />
      }
    </main>
  `,
})
export class ExplorePage {
  private readonly client = inject(ExploreClient);
  private readonly lists = inject(ExploreList);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly clock = inject(Clock);

  /** Whether the instance offers Explore, as the page says before anything asks the server. */
  private readonly offeredHere = exploreOffered(inject(DOCUMENT));

  /** The query of the page's URL. */
  private readonly query = toSignal(this.route.queryParamMap, { requireSync: true });

  /** The view that the URL asks for. */
  protected readonly view = computed(() => readView(this.query()));

  /**
   * A page of the list, as the view asks for it, or `null` if the server has no Explore, as a
   * private instance has not.
   */
  protected readonly list = load((): Observable<ExploredPage | null> => {
    const view = this.view();
    return this.offeredHere
      ? this.lists
          .list(view)
          .pipe(
            catchError((error: unknown) =>
              error instanceof HttpErrorResponse && error.status === HttpStatusCode.NotFound
                ? of(null)
                : throwError(() => error),
            ),
          )
      : NEVER;
  });

  protected readonly page = computed(() => {
    const state = this.list.state();
    return state.status === 'ready' ? state.data : undefined;
  });

  /** Whether Explore is offered: not on a private instance, nor once the server says it has none. */
  protected readonly offered = computed(() => {
    const state = this.list.state();
    return this.offeredHere && !(state.status === 'ready' && state.data === null);
  });

  /** The view as the list shows it, as the server answered it once it has. */
  protected readonly shown = computed((): View => this.page()?.view ?? this.view());

  /** The languages to choose from, as the list is sorted, the most common first. */
  protected readonly languages = computed(() => {
    const languages = this.page()?.languages ?? [];
    const language = this.view().language;
    // One asked for in the URL stays to be chosen while its page loads.
    return language === undefined || languages.some(({ name }) => name === language)
      ? languages
      : [...languages, { name: language, count: 0 }];
  });

  /** The repository of the day, once known, or `null` if there is none. */
  protected readonly today = toSignal(
    this.offeredHere ? this.client.today().pipe(catchError(() => of(null))) : of(null),
  );

  /** The colors of the languages listed, those of the most repositories in the chart's colors. */
  private readonly colors = computed(
    () =>
      new Map(
        (this.page()?.languages ?? [])
          .slice(0, COLORED)
          .map(({ name }, index) => [name, `var(--s${index + 1})`]),
      ),
  );

  protected color(language: string | undefined): string {
    return (language && this.colors().get(language)) || 'var(--s-other)';
  }

  protected now(): number {
    return this.clock.now();
  }

  protected pagesOf(page: ExploredPage): (number | 'gap')[] {
    return pagesAround(page.view.page - 1, page.pages);
  }

  /** Shows the view with `change`, from its first page, as a step in the history. */
  protected change(change: Partial<View>): void {
    this.navigate({ ...this.shown(), page: 1, ...change });
  }

  /** Shows page `page`, from 1, of the view. */
  protected go(page: number): void {
    this.navigate({ ...this.shown(), page });
  }

  private navigate(view: View): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: viewParams(view) });
  }

  protected readonly sorts: readonly Sort[] = SORT_KEYS;
  protected readonly skeleton = [0, 1, 2, 3, 4];
  protected readonly exactNumber = exactNumber;
  protected readonly counted = counted;
  protected readonly nothingListed = nothingListed;
  protected readonly pageLabel = pageLabel;
  protected readonly reasonText = reasonText;
  protected readonly ALL_LANGUAGES = ALL_LANGUAGES;
  protected readonly EXPLORE_HEADING = EXPLORE_HEADING;
  protected readonly EXPLORE_LEDE = EXPLORE_LEDE;
  protected readonly LANGUAGE = LANGUAGE;
  protected readonly LIST = LIST;
  protected readonly NEXT = NEXT;
  protected readonly NOT_OFFERED = NOT_OFFERED;
  protected readonly NOT_OFFERED_TEXT = NOT_OFFERED_TEXT;
  protected readonly PAGES = PAGES;
  protected readonly PICKED_HERE = PICKED_HERE;
  protected readonly PREVIOUS = PREVIOUS;
  protected readonly REPOSITORY_OF_THE_DAY = REPOSITORY_OF_THE_DAY;
  protected readonly SORT = SORT;
  protected readonly SORTS = SORTS;
  protected readonly TRY_AGAIN = TRY_AGAIN;
  protected readonly UNAVAILABLE = UNAVAILABLE;
}
