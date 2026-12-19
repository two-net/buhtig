import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  ElementRef,
  computed,
  inject,
  input,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { Bar, BarChart } from '../chart/hbars';
import { ChartTable } from '../chart/table';
import { dashboardLinks } from '../dashboard/links';
import { exactNumber } from '../format/format';
import { Icon } from '../icon/icon';
import { Motion } from '../motion/motion';
import { repositoryCount } from '../organization/messages';
import { Loader } from '../widget/load';
import { pagesAround } from '../widget/pages';
import { Loaded, Widget } from '../widget/widget';
import {
  Filter,
  NO_FILTER,
  NO_LICENSE,
  PAGE_SIZE,
  PackageRow,
  affectedBy,
  ecosystemsOf,
  filtered,
  licensesOf,
} from './list';
import {
  ABOUT_CHECKS,
  ALL_ECOSYSTEMS,
  ALL_LICENSES,
  ANY_VERSION,
  COLUMNS,
  DIRECT_ONLY,
  FIND_PACKAGE,
  LICENSES,
  LICENSES_HEADERS,
  NOT_STATED,
  NO_MATCH,
  NO_PACKAGES,
  OTHER_LICENSES,
  PACKAGES,
  SEVERITY,
  VULNERABLE_ONLY,
  affects,
  checkText,
  directness,
  ecosystemName,
  licenseName,
  licensesDescription,
  moreAdvisories,
  notChecked,
  packagesLabel,
  shownOf,
  versionCount,
} from './messages';

/** How many licenses the chart shows, before it puts the rest together. */
const LICENSES_SHOWN = 8;

/** How many versions and repositories a row lists before it folds them. */
const FEW = 3;

/**
 * The packages that a Dependencies tab has read, for a repository's and an organization's alike
 * (FR-DEP-05, FR-DEP-09): a chart of their licenses, and the list of them, to filter, with what
 * is known of their vulnerabilities, and the repositories that use each, unless it is of one.
 */
@Component({
  selector: 'app-package-list',
  imports: [BarChart, Icon, Loaded, NgTemplateOutlet, RouterLink, Widget],
  templateUrl: './packages.html',
  styleUrl: './packages.css',
})
export class PackageList {
  private readonly motion = inject(Motion);
  private readonly top = viewChild<ElementRef<HTMLElement>>('top');

  readonly packages = input.required<Loader<PackageRow[]>>();
  /** Whether more may be found yet of their vulnerabilities. */
  readonly checking = input.required<boolean>();
  /** Whether it tells which repositories use each. */
  readonly usedBy = input(true);

  /** Where its links lead: to GitHub's dashboards, or the demo's (FR-DEMO-02). */
  protected readonly links = dashboardLinks();

  protected readonly rows = computed((): PackageRow[] => {
    const state = this.packages().state();
    return state.status === 'ready' ? state.data : [];
  });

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

  protected readonly exactNumber = (value: number) => exactNumber(value);
  protected readonly affectedBy = affectedBy;
  protected readonly repositoryCount = repositoryCount;
  protected readonly affects = affects;
  protected readonly checkText = checkText;
  protected readonly directness = directness;
  protected readonly ecosystemName = ecosystemName;
  protected readonly licenseName = licenseName;
  protected readonly moreAdvisories = moreAdvisories;
  protected readonly notChecked = notChecked;
  protected readonly packagesLabel = packagesLabel;
  protected readonly versionCount = versionCount;
  protected readonly ABOUT_CHECKS = ABOUT_CHECKS;
  protected readonly ALL_ECOSYSTEMS = ALL_ECOSYSTEMS;
  protected readonly ALL_LICENSES = ALL_LICENSES;
  protected readonly ANY_VERSION = ANY_VERSION;
  protected readonly COLUMNS = COLUMNS;
  protected readonly DIRECT_ONLY = DIRECT_ONLY;
  protected readonly FIND_PACKAGE = FIND_PACKAGE;
  protected readonly LICENSES = LICENSES;
  protected readonly NOT_STATED = NOT_STATED;
  protected readonly NO_MATCH = NO_MATCH;
  protected readonly NO_PACKAGES = NO_PACKAGES;
  protected readonly PACKAGES = PACKAGES;
  protected readonly VULNERABLE_ONLY = VULNERABLE_ONLY;
  protected readonly FEW = FEW;
  protected readonly SEVERITY: Record<string, string> = SEVERITY;
}
