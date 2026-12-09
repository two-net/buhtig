import {
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  linkedSignal,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, ParamMap, Router } from '@angular/router';
import { OrganizationData } from '../dashboard/data';
import { ListedRepository } from '../dashboard/resources';
import { TabView } from '../dashboard/tab-view';
import { exactNumber } from '../format/format';
import { Icon } from '../icon/icon';
import { Motion } from '../motion/motion';
import { emptyWhen } from '../widget/load';
import { Loaded, Widget } from '../widget/widget';
import {
  ALL_LANGUAGES,
  FIND_REPOSITORY,
  NO_REPOSITORIES,
  SORTS,
  TYPES,
  listed,
  noMatch,
} from './messages';
import { RepositoryRow } from './repository-row';
import { pagesAround } from '../widget/pages';
import { RepositoryType, Sort, languagesOf, matches, pageOf, sorted } from './table';
import { View, readView, resolveView, sameParams, viewParams, viewQuery } from './view';

/**
 * An organization's Repositories tab (FR-ORG-03): its repositories, found by name, filtered by
 * type and primary language, in the order the user picks, 25 to a page, each with what GitHub
 * says of it and its recent commits. Each opens its dashboard. How many match, and which page
 * shows, is announced as it changes.
 *
 * The URL keeps the view, so that a link opens it, and Back and Forward go back to the views
 * before (FR-NAV-07). Each choice of a filter, an order or a page is a step of the history, and
 * so is each search, but not each letter of it.
 */
@Component({
  selector: 'app-organization-repositories-tab',
  imports: [Icon, Loaded, RepositoryRow, Widget],
  templateUrl: './repositories.html',
  styles: `
    .panel {
      padding-top: 8px;
    }
    .panel ::ng-deep .w {
      border: 0;
    }
    .panel ::ng-deep .w-head {
      display: none;
    }
    .panel ::ng-deep .w-body {
      padding: 0;
    }
  `,
})
export class OrganizationRepositoriesTab {
  private readonly data = inject(OrganizationData);
  private readonly motion = inject(Motion);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly tabView = inject(TabView, { optional: true });
  private readonly search = viewChild<ElementRef<HTMLInputElement>>('search');

  protected readonly repositories = emptyWhen(
    this.data.repositories(),
    (repositories) => repositories.length === 0,
  );

  private readonly all = computed((): ListedRepository[] => {
    const state = this.repositories.state();
    return state.status === 'ready' ? state.data : [];
  });

  /** The query of the page's URL. */
  private readonly query = toSignal(this.route.queryParamMap, { requireSync: true });

  /**
   * The view that the URL asks for. It stays the one the user last chose while the URL says the
   * same, as it does once it has caught up with their choice, so that what they type in the
   * search box stays as they typed it.
   */
  protected readonly view = linkedSignal<ParamMap, View>({
    source: this.query,
    computation: (params, previous) =>
      previous && sameParams(params, viewParams(previous.value))
        ? previous.value
        : readView(params),
  });

  protected readonly languages = computed(() => languagesOf(this.all()));
  protected readonly hasHidden = computed(() =>
    this.all().some((repository) => repository.visibility !== 'public'),
  );
  protected readonly types = computed(() =>
    (Object.keys(TYPES) as RepositoryType[]).filter(
      (type) => this.hasHidden() || (type !== 'public' && type !== 'private'),
    ),
  );

  /** The view as the list can show it, of the languages and types it offers. */
  protected readonly shown = computed(() =>
    resolveView(this.view(), this.languages(), this.types()),
  );

  protected readonly matching = computed(() =>
    sorted(
      this.all().filter((repository) => matches(repository, this.shown())),
      this.shown().sort,
    ),
  );
  protected readonly page = computed(() => pageOf(this.matching(), this.shown().index));
  protected readonly pages = computed(() => pagesAround(this.page().index, this.page().count));

  protected readonly status = computed(() => {
    const count = this.matching().length;
    const page = this.page();
    return count > 0 ? listed(count, this.shown().name.trim(), page.index + 1, page.count) : '';
  });

  protected readonly noMatch = computed(() => noMatch(this.data.displayName()));

  /** How many moves to another URL of the tab's are on their way. */
  private readonly writing = signal(0);
  /** The view that the search box last made, which the next letter typed replaces in the history. */
  private typed: View | undefined;

  constructor() {
    // Once the list is there, the URL names the view it shows, in BuhTig's words, and nothing
    // else: not what names the default, nor what the list cannot show, such as a language that
    // none of the repositories has or a page past the last. It is the same page, so the URL is
    // replaced in the history.
    effect(() => {
      if (this.writing() > 0 || this.repositories.state().status !== 'ready') {
        return;
      }
      const shown = { ...this.shown(), index: this.page().index };
      if (!sameParams(this.query(), viewParams(shown))) {
        untracked(() => {
          this.view.set(shown);
          this.write(shown, true);
        });
      }
    });
    // A link to the page opens the same view (FR-SHARE-06).
    effect(() => this.tabView?.query.set(viewQuery(this.view())));
    inject(DestroyRef).onDestroy(() => this.tabView?.query.set(''));
  }

  /**
   * Finds the repositories whose names hold `name`. The first letter typed is a step of the
   * history, and the next ones replace it, while the view is the one they make.
   */
  protected find(name: string): void {
    this.typed = this.change({ name }, this.view() === this.typed);
  }

  protected setType(type: string): void {
    this.change({ type: type as RepositoryType });
  }

  protected setLanguage(language: string): void {
    this.change({ language: language || undefined });
  }

  protected setSort(sort: string): void {
    this.change({ sort: sort as Sort });
  }

  /** Shows the page at `index`, from the top of the list. */
  protected go(index: number): void {
    this.change({ index });
    this.search()?.nativeElement.scrollIntoView({
      block: 'start',
      behavior: this.motion.full() ? 'smooth' : 'auto',
    });
  }

  /**
   * Shows the view with `change`, from its first page unless `change` names another, and moves to
   * its URL, in place of the URL in the history if `replace`. Returns the view.
   */
  private change(change: Partial<View>, replace = false): View {
    const view = { ...this.view(), index: 0, ...change };
    this.view.set(view);
    this.write(view, replace);
    return view;
  }

  /** Moves to the URL of `view`, in place of the URL in the history if `replaceUrl`. */
  private write(view: View, replaceUrl: boolean): void {
    const queryParams = viewParams(view);
    if (sameParams(this.query(), queryParams)) {
      return;
    }
    this.writing.update((count) => count + 1);
    void this.router
      .navigate([], { relativeTo: this.route, queryParams, replaceUrl })
      .finally(() => this.writing.update((count) => count - 1));
  }

  protected readonly page1 = (index: number) => exactNumber(index + 1);
  protected readonly TYPES = TYPES;
  protected readonly SORTS = SORTS;
  protected readonly sortKeys = Object.keys(SORTS) as Sort[];
  protected readonly ALL_LANGUAGES = ALL_LANGUAGES;
  protected readonly FIND_REPOSITORY = FIND_REPOSITORY;
  protected readonly NO_REPOSITORIES = NO_REPOSITORIES;
}
