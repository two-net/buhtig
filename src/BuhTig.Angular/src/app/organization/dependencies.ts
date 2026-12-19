import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { Subject, of, scan, switchMap, takeUntil } from 'rxjs';
import { OrganizationData } from '../dashboard/data';
import { DependencySources, RepositoryDependencies, Resources } from '../dashboard/resources';
import { Checks, NOT_CHECKED_YET, checking } from '../dependencies/checks';
import { PackageDownloads } from '../dependencies/downloads';
import { Coverage } from '../dependencies/export';
import {
  PackageRow,
  ReadRepository,
  knownOf,
  packagesOf,
  uncheckedIn,
  vulnerableIn,
} from '../dependencies/list';
import {
  ABOUT_DOWNLOADS,
  ACROSS_VERSIONS,
  CHECKING,
  COULD_NOT_CHECK,
  DEPENDENCIES,
  FROM_ADVISORIES,
  NAMED,
  NOT_CHECKED_VERSIONS,
  NO_SOURCES,
  PACKAGES,
  RANGES,
  REPOSITORIES_READ,
  SIGN_IN,
  TRY_AGAIN,
  VULNERABLE,
  couldNotRead,
  coverage,
  noReport,
  ofActive,
  partlyRead,
  read,
  readFromFiles,
  readMore,
  reading,
  showAll,
  signInToRead,
  truncated,
  waiting,
} from '../dependencies/messages';
import { PackageList } from '../dependencies/packages';
import { exactNumber } from '../format/format';
import { Icon } from '../icon/icon';
import { signInUrl } from '../session/session';
import { Load, Loader, emptyWhen, loading } from '../widget/load';
import { Loaded, Widget } from '../widget/widget';

/** How a repository's packages load, `undefined` once a visitor is told that none are held. */
type Read = Load<RepositoryDependencies | undefined>;

type Source = DependencySources['repositories'][number];

/**
 * An organization's Dependencies tab (§4.27): the packages that its repositories depend on, with
 * their versions, licenses and known vulnerabilities, and the repositories that use each.
 *
 * It reads the 25 most-starred active repositories, each on its own, so that the list fills in
 * as GitHub makes their reports and one that fails leaves the others, and 25 more each time the
 * user asks (FR-DEP-01). Once all it asked for have come, it has the server look up GitHub's
 * advisories of them (FR-DEP-06). What it has read it can save as CSV or SPDX (FR-DEP-08).
 *
 * A visitor sees what others have read, and is asked to sign in for the rest (FR-DEP-04).
 */
@Component({
  selector: 'app-organization-dependencies-tab',
  imports: [Icon, Loaded, NgTemplateOutlet, PackageDownloads, PackageList, Widget],
  templateUrl: './dependencies.html',
  styleUrl: '../dependencies/tab.css',
})
export class OrganizationDependenciesTab {
  protected readonly data = inject(OrganizationData);
  private readonly resources = inject(Resources);
  private readonly router = inject(Router);

  private readonly progress = viewChild<ElementRef<HTMLElement>>('progress');

  protected readonly sources = emptyWhen(
    this.data.dependencies(),
    ({ repositories }) => repositories.length === 0,
  );
  private readonly found = computed(() => {
    const state = this.sources.state();
    return state.status === 'ready' ? state.data : undefined;
  });
  private readonly active = computed(() => this.found()?.repositories ?? []);

  /** How each repository asked for so far loads, in the order asked for. */
  private readonly reads = signal<ReadonlyMap<Source, Read>>(new Map());
  /** Ends what is being read, as when the dashboard is refreshed or goes. */
  private readonly ended = new Subject<void>();

  /** The repositories whose packages are known. */
  protected readonly read = computed((): ReadRepository[] =>
    [...this.reads()].flatMap(([{ name, path }, state]) =>
      state.status === 'ready' && state.data?.available
        ? [{ name, path, packages: state.data.packages }]
        : [],
    ),
  );
  /** Those that a visitor may not have BuhTig read. */
  protected readonly unseen = computed(() =>
    this.named((state) => state.status === 'ready' && state.data === undefined),
  );
  protected readonly missing = computed(() =>
    this.named((state) => state.status === 'ready' && state.data?.available === false),
  );
  /** Those read from their own files, and which of them not from all (FR-DEP-10). */
  protected readonly fromFiles = computed(() =>
    this.named(
      (state) => state.status === 'ready' && state.data?.available === true && !!state.data.files,
    ),
  );
  protected readonly partly = computed(() =>
    this.named((state) => {
      const files = state.status === 'ready' && state.data?.available && state.data.files;
      return !!files && (files.unreadCount > 0 || files.truncated);
    }),
  );
  protected readonly failed = computed(() => this.named(({ status }) => status === 'error'));
  private readonly done = computed(
    () => this.named(({ status }) => status === 'ready' || status === 'error').length,
  );
  /** Whether all the repositories asked for have come, or failed. */
  protected readonly settled = computed(() => this.done() === this.reads().size);

  /** How many active repositories are left to ask for, and how many of them come next. */
  protected readonly left = computed(() => this.active().length - this.reads().size);
  protected readonly next = computed(() => Math.min(this.left(), this.found()?.atOnce ?? 0));

  /** How many times the advisories have been asked for again. */
  private readonly attempts = signal(0);
  /** The packages to look up once all have come: each time any have, and not before. */
  private readonly toCheck = computed(() => {
    this.attempts();
    const count = this.reads().size;
    return { repositories: this.read(), count, ready: count > 0 && this.settled() };
  });

  /**
   * What is known of the packages' vulnerabilities. What was found stays while more are looked
   * up, until the list starts anew.
   */
  protected readonly checks = toSignal(
    toObservable(this.toCheck).pipe(
      switchMap(({ repositories, count, ready }) => {
        if (count === 0) {
          return of(NOT_CHECKED_YET);
        }
        if (!ready) {
          return of<Partial<Checks>>({ checking: true, failed: false });
        }
        if (repositories.length === 0) {
          return of<Partial<Checks>>({ checking: false, failed: false });
        }
        return checking(this.resources.advisories(this.data.login(), count), (advisories) =>
          knownOf(advisories, repositories),
        );
      }),
      scan(
        (checks: Checks, change: Partial<Checks>) => ({ ...checks, ...change }),
        NOT_CHECKED_YET,
      ),
    ),
    { initialValue: NOT_CHECKED_YET },
  );
  /** Whether more may be found yet, also right as the repositories asked for change. */
  protected readonly checking = computed(
    () => this.checks().checking || !this.settled() || this.reads().size === 0,
  );

  protected readonly rows = computed(() =>
    packagesOf(this.read(), this.checks().known, this.checking()),
  );
  protected readonly vulnerable = computed(() => vulnerableIn(this.rows()));
  protected readonly unchecked = computed(() => uncheckedIn(this.rows()));
  /** Whether nothing more is on its way, so that a file holds all that was asked for. */
  protected readonly complete = computed(() => this.settled() && !this.checking());

  /** The packages, for the widgets that show them. */
  protected readonly packages: Loader<PackageRow[]> = {
    state: computed((): Load<PackageRow[]> => {
      const rows = this.rows();
      if (rows.length > 0) {
        return { status: 'ready', data: rows };
      }
      if (!this.settled() || this.reads().size === 0) {
        const preparing = this.named(({ status }) => status === 'computing').length > 0;
        return { status: preparing ? 'computing' : 'loading' };
      }
      return { status: 'empty' };
    }),
    retry: () => this.retry(),
  };

  protected readonly coverage = computed(() => {
    const found = this.found();
    return found && coverage(this.reads().size, found.repositories.length, found.of);
  });
  protected readonly status = computed(() => {
    if (this.settled()) {
      return read(this.rows().length, this.read().length);
    }
    const limited = this.named((state) => state.status === 'computing' && state.limited === true);
    return (limited.length > 0 ? waiting : reading)(this.done(), this.reads().size);
  });

  /** What the downloads hold, which they say. */
  protected readonly covered = computed((): Coverage => ({
    org: this.data.login(),
    read: this.read().length,
    active: this.active().length,
    fromFiles: this.fromFiles().length > 0,
  }));

  constructor() {
    // Anew for each list of the repositories, as when the dashboard is refreshed.
    effect(() => {
      const found = this.found();
      untracked(() => {
        this.ended.next();
        this.reads.set(new Map());
        this.start(found?.repositories.slice(0, found.atOnce) ?? []);
      });
    });
    inject(DestroyRef).onDestroy(() => this.ended.next());
  }

  /** Reads the next repositories (FR-DEP-01). */
  protected more(): void {
    if (!this.settled()) {
      return;
    }
    const asked = this.reads().size;
    this.start(this.active().slice(asked, asked + this.next()));
    if (this.left() === 0) {
      // The button goes, and the focus with it.
      this.progress()?.nativeElement.focus();
    }
  }

  /** Reads again what failed. */
  protected retry(): void {
    this.start(
      [...this.reads()].flatMap(([source, { status }]) => (status === 'error' ? [source] : [])),
    );
    this.progress()?.nativeElement.focus();
  }

  protected checkAgain(): void {
    this.attempts.update((count) => count + 1);
    this.progress()?.nativeElement.focus();
  }

  /** Where signing in starts, to come back to the tab (FR-AUTH-05). */
  protected signIn(): string {
    return signInUrl(this.router.url);
  }

  /** Reads the packages of `repositories`, each on its own. */
  private start(repositories: readonly Source[]): void {
    const org = this.data.login();
    const set = (source: Source, state: Read) =>
      this.reads.update((reads) => new Map(reads).set(source, state));
    repositories.forEach((source) => set(source, { status: 'loading' }));
    repositories.forEach((source) =>
      loading(this.resources.repositoryDependencies(org, source.name))
        .pipe(takeUntil(this.ended))
        .subscribe((state) => set(source, state)),
    );
  }

  /** The names of the repositories whose `state` is such. */
  private named(such: (state: Read) => boolean): string[] {
    return [...this.reads()].flatMap(([{ name }, state]) => (such(state) ? [name] : []));
  }

  protected readonly couldNotRead = couldNotRead;
  protected readonly exactNumber = (value: number) => exactNumber(value);
  protected readonly noReport = noReport;
  protected readonly ofActive = ofActive;
  protected readonly partlyRead = partlyRead;
  protected readonly readFromFiles = readFromFiles;
  protected readonly readMore = readMore;
  protected readonly showAll = showAll;
  protected readonly signInToRead = signInToRead;
  protected readonly truncated = truncated;
  protected readonly ABOUT_DOWNLOADS = ABOUT_DOWNLOADS;
  protected readonly ACROSS_VERSIONS = ACROSS_VERSIONS;
  protected readonly CHECKING = CHECKING;
  protected readonly COULD_NOT_CHECK = COULD_NOT_CHECK;
  protected readonly DEPENDENCIES = DEPENDENCIES;
  protected readonly FROM_ADVISORIES = FROM_ADVISORIES;
  protected readonly NAMED = NAMED;
  protected readonly NOT_CHECKED_VERSIONS = NOT_CHECKED_VERSIONS;
  protected readonly NO_SOURCES = NO_SOURCES;
  protected readonly PACKAGES = PACKAGES;
  protected readonly RANGES = RANGES;
  protected readonly REPOSITORIES_READ = REPOSITORIES_READ;
  protected readonly SIGN_IN = SIGN_IN;
  protected readonly TRY_AGAIN = TRY_AGAIN;
  protected readonly VULNERABLE = VULNERABLE;
}
