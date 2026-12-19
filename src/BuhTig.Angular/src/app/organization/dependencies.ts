import { DOCUMENT, NgTemplateOutlet } from '@angular/common';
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
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { Subject, map, of, scan, switchMap, takeUntil } from 'rxjs';
import { Bar, BarChart } from '../chart/hbars';
import { ChartTable } from '../chart/table';
import { OrganizationData } from '../dashboard/data';
import { dashboardLinks } from '../dashboard/links';
import { DependencySources, RepositoryDependencies, Resources } from '../dashboard/resources';
import { Clock } from '../format/clock';
import { exactNumber } from '../format/format';
import { Icon } from '../icon/icon';
import { Motion } from '../motion/motion';
import { signInUrl } from '../session/session';
import { Load, Loader, emptyWhen, loading } from '../widget/load';
import { pagesAround } from '../widget/pages';
import { Loaded, Widget } from '../widget/widget';
import { Coverage, csvOf, documentId, fileName, save, spdxOf } from './dependencies-export';
import {
  Filter,
  Known,
  NO_FILTER,
  NO_LICENSE,
  PAGE_SIZE,
  PackageRow,
  ReadRepository,
  affectedBy,
  ecosystemsOf,
  filtered,
  knownOf,
  licensesOf,
  packagesOf,
} from './dependencies-list';
import {
  ABOUT_CHECKS,
  ABOUT_DOWNLOADS,
  ACROSS_VERSIONS,
  ALL_ECOSYSTEMS,
  ALL_LICENSES,
  ANY_VERSION,
  CHECKING,
  COLUMNS,
  COULD_NOT_CHECK,
  DEPENDENCIES,
  DIRECT_ONLY,
  DOWNLOAD_CSV,
  DOWNLOAD_SPDX,
  FIND_PACKAGE,
  FROM_ADVISORIES,
  LICENSES,
  LICENSES_HEADERS,
  NOT_CHECKED_VERSIONS,
  NOT_STATED,
  NO_MATCH,
  NO_PACKAGES,
  NO_SOURCES,
  OTHER_LICENSES,
  PACKAGES,
  RANGES,
  REPOSITORIES_READ,
  SEVERITY,
  SIGN_IN,
  TRY_AGAIN,
  VULNERABLE,
  VULNERABLE_ONLY,
  affects,
  checkText,
  couldNotRead,
  coverage,
  directness,
  ecosystemName,
  licenseName,
  licensesDescription,
  moreAdvisories,
  noReport,
  notChecked,
  ofActive,
  packagesLabel,
  read,
  readMore,
  reading,
  shownOf,
  signInToRead,
  truncated,
  versionCount,
} from './dependencies-messages';
import { repositoryCount } from './messages';

/** How many licenses the chart shows, before it puts the rest together. */
const LICENSES_SHOWN = 8;

/** How many versions and repositories a row lists before it folds them. */
const FEW = 3;

/** How a repository's packages load, `undefined` once a visitor is told that none are held. */
type Read = Load<RepositoryDependencies | undefined>;

type Source = DependencySources['repositories'][number];

/** What is known of the vulnerabilities of the packages read, and whether that is all of it. */
interface Checks {
  known: Known | undefined;
  /** Whether they are being looked up, or wait for repositories still being read. */
  checking: boolean;
  failed: boolean;
}

const NOT_CHECKED_YET: Checks = { known: undefined, checking: true, failed: false };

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
  imports: [BarChart, Icon, Loaded, NgTemplateOutlet, RouterLink, Widget],
  templateUrl: './dependencies.html',
  styles: `
    :host {
      display: grid;
      gap: 16px;
    }
    .about {
      padding: 12px 16px 16px;
      border-top: 1px solid var(--border-muted);
    }
    .progress:focus {
      outline: none;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 12px;
    }
    .actions:empty {
      display: none;
    }
    .about-checks {
      margin-bottom: 16px;
      color: var(--fg-muted);
      font-size: 12px;
    }
    .only {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      white-space: nowrap;
    }
    .tbl-wrap {
      margin-top: 12px;
    }
    .tbl td,
    .tbl tbody th {
      border-bottom-color: var(--border-muted);
      vertical-align: top;
    }
    .name {
      display: block;
      min-width: 12ch;
      font-weight: 600;
      overflow-wrap: anywhere;
    }
    .sub {
      display: block;
      color: var(--fg-muted);
      font-size: 12px;
    }
    .stat .sub {
      white-space: normal;
    }
    .nowrap {
      white-space: nowrap;
    }
    .flaws {
      min-width: 24ch;
    }
    .label.danger {
      border-color: var(--fg-danger);
      color: var(--fg-danger);
    }
    .plain {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .plain li {
      overflow-wrap: anywhere;
    }
    summary {
      cursor: pointer;
      white-space: nowrap;
    }
  `,
})
export class OrganizationDependenciesTab {
  protected readonly data = inject(OrganizationData);
  private readonly resources = inject(Resources);
  private readonly clock = inject(Clock);
  private readonly document = inject(DOCUMENT);
  private readonly motion = inject(Motion);
  private readonly router = inject(Router);

  private readonly progress = viewChild<ElementRef<HTMLElement>>('progress');
  private readonly top = viewChild<ElementRef<HTMLElement>>('top');

  /** Where its links lead: to GitHub's dashboards, or the demo's (FR-DEMO-02). */
  protected readonly links = dashboardLinks();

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
        return loading(this.resources.advisories(this.data.login(), count)).pipe(
          map((state): Partial<Checks> => {
            switch (state.status) {
              case 'ready':
                return {
                  known: knownOf(state.data, repositories),
                  checking: false,
                  failed: false,
                };
              case 'error':
                return { checking: false, failed: true };
              default:
                return { checking: true, failed: false };
            }
          }),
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
  protected readonly vulnerable = computed(
    () => this.rows().filter(({ advisories }) => advisories.length > 0).length,
  );
  protected readonly unchecked = computed(() =>
    this.rows().reduce((total, { unchecked }) => total + unchecked, 0),
  );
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
  protected readonly status = computed(() =>
    this.settled()
      ? read(this.rows().length, this.read().length)
      : reading(this.done(), this.reads().size),
  );

  protected readonly licenses = computed(() => licensesOf(this.rows()));
  protected readonly licensesSummary = computed(() => {
    const licenses = this.licenses();
    return licenses.length > 0 ? licensesDescription(licenses, this.rows().length) : '';
  });
  protected readonly licensesTable = computed((): ChartTable => ({
    headers: LICENSES_HEADERS,
    rows: this.licenses().map(({ license, packages }) => ({
      label: licenseName(license),
      value: exactNumber(packages),
    })),
  }));
  protected readonly licenseBars = computed((): Bar[] => {
    const stated = this.licenses().filter(({ license }) => license !== NO_LICENSE);
    const none = this.licenses().filter(({ license }) => license === NO_LICENSE);
    // As one more bar takes no more room than "Other licenses" would.
    const shown = stated.length > LICENSES_SHOWN + 1 ? LICENSES_SHOWN : stated.length;
    const others = stated.slice(shown).reduce((total, { packages }) => total + packages, 0);
    const color = 'var(--s-other)';
    return [
      ...stated
        .slice(0, shown)
        .map(({ license, packages }) => ({ label: license, value: packages })),
      ...(others > 0 ? [{ label: OTHER_LICENSES, value: others, color }] : []),
      ...none.map(({ packages }) => ({ label: NOT_STATED, value: packages, color })),
    ];
  });

  protected readonly ecosystems = computed(() => ecosystemsOf(this.rows()));

  /** What the user filters by. */
  private readonly chosen = signal<Filter>(NO_FILTER);
  /** That, without what none of the packages has any more, as after a refresh. */
  protected readonly filter = computed((): Filter => {
    const { ecosystem, license, ...filter } = this.chosen();
    return {
      ...filter,
      ecosystem: this.ecosystems().find((one) => one === ecosystem),
      license: this.licenses().find((one) => one.license === license)?.license,
    };
  });
  private readonly matching = computed(() => filtered(this.rows(), this.filter()));
  /** The page that the user goes to, from the first again as they filter. */
  private readonly index = linkedSignal({ source: this.chosen, computation: () => 0 });
  protected readonly page = computed(() => {
    const rows = this.matching();
    const count = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
    const index = Math.min(this.index(), count - 1);
    return { rows: rows.slice(index * PAGE_SIZE, (index + 1) * PAGE_SIZE), index, count };
  });
  protected readonly pages = computed(() => pagesAround(this.page().index, this.page().count));
  protected readonly shownNow = computed(() =>
    this.matching().length > 0
      ? shownOf(this.matching().length, this.page().index + 1, this.page().count)
      : '',
  );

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

  protected change(change: Partial<Filter>): void {
    this.chosen.update((filter) => ({ ...filter, ...change }));
  }

  /** Shows the page at `index`, from the top of the list. */
  protected go(index: number): void {
    this.index.set(index);
    this.top()?.nativeElement.scrollIntoView({
      block: 'start',
      behavior: this.motion.full() ? 'smooth' : 'auto',
    });
  }

  protected downloadCsv(): void {
    if (this.complete()) {
      const name = fileName(this.covered(), 'csv');
      save(this.document, csvOf(this.rows()), 'text/csv;charset=utf-8', name);
    }
  }

  protected downloadSpdx(): void {
    if (this.complete()) {
      const covered = this.covered();
      const made = spdxOf(this.rows(), covered, new Date(this.clock.now()), documentId());
      save(this.document, made, 'application/json', fileName(covered, 'spdx.json'));
    }
  }

  /** Where signing in starts, to come back to the tab (FR-AUTH-05). */
  protected signIn(): string {
    return signInUrl(this.router.url);
  }

  private covered(): Coverage {
    return {
      org: this.data.login(),
      read: this.read().length,
      active: this.active().length,
    };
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

  protected readonly affectedBy = affectedBy;
  protected readonly affects = affects;
  protected readonly checkText = checkText;
  protected readonly couldNotRead = couldNotRead;
  protected readonly directness = directness;
  protected readonly ecosystemName = ecosystemName;
  protected readonly exactNumber = (value: number) => exactNumber(value);
  protected readonly licenseName = licenseName;
  protected readonly moreAdvisories = moreAdvisories;
  protected readonly noReport = noReport;
  protected readonly notChecked = notChecked;
  protected readonly ofActive = ofActive;
  protected readonly packagesLabel = packagesLabel;
  protected readonly readMore = readMore;
  protected readonly repositoryCount = repositoryCount;
  protected readonly signInToRead = signInToRead;
  protected readonly truncated = truncated;
  protected readonly versionCount = versionCount;
  protected readonly ABOUT_CHECKS = ABOUT_CHECKS;
  protected readonly ABOUT_DOWNLOADS = ABOUT_DOWNLOADS;
  protected readonly ACROSS_VERSIONS = ACROSS_VERSIONS;
  protected readonly ALL_ECOSYSTEMS = ALL_ECOSYSTEMS;
  protected readonly ALL_LICENSES = ALL_LICENSES;
  protected readonly ANY_VERSION = ANY_VERSION;
  protected readonly CHECKING = CHECKING;
  protected readonly COLUMNS = COLUMNS;
  protected readonly COULD_NOT_CHECK = COULD_NOT_CHECK;
  protected readonly DEPENDENCIES = DEPENDENCIES;
  protected readonly DIRECT_ONLY = DIRECT_ONLY;
  protected readonly DOWNLOAD_CSV = DOWNLOAD_CSV;
  protected readonly DOWNLOAD_SPDX = DOWNLOAD_SPDX;
  protected readonly FEW = FEW;
  protected readonly FIND_PACKAGE = FIND_PACKAGE;
  protected readonly FROM_ADVISORIES = FROM_ADVISORIES;
  protected readonly LICENSES = LICENSES;
  protected readonly NOT_CHECKED_VERSIONS = NOT_CHECKED_VERSIONS;
  protected readonly NOT_STATED = NOT_STATED;
  protected readonly NO_MATCH = NO_MATCH;
  protected readonly NO_PACKAGES = NO_PACKAGES;
  protected readonly NO_SOURCES = NO_SOURCES;
  protected readonly PACKAGES = PACKAGES;
  protected readonly RANGES = RANGES;
  protected readonly REPOSITORIES_READ = REPOSITORIES_READ;
  protected readonly SEVERITY: Record<string, string> = SEVERITY;
  protected readonly SIGN_IN = SIGN_IN;
  protected readonly TRY_AGAIN = TRY_AGAIN;
  protected readonly VULNERABLE = VULNERABLE;
  protected readonly VULNERABLE_ONLY = VULNERABLE_ONLY;
}
