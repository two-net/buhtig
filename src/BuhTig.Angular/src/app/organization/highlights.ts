import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Column, ColumnChart } from '../chart/columns';
import { Bar, BarChart } from '../chart/hbars';
import { ChartTable } from '../chart/table';
import { OrganizationData } from '../dashboard/data';
import { HighlightedRepository, OrganizationHighlights } from '../dashboard/resources';
import { dashboardLinks } from '../dashboard/links';
import { CompactNumber } from '../format/compact-number';
import { exactNumber, list, weekDate } from '../format/format';
import { HighlightsFrame } from '../highlights/frame';
import { PlayReview } from '../highlights/play';
import {
  ACTIVE_REPOSITORIES,
  BUSIEST_WEEK,
  COMMITS,
  COMMITS_PER_WEEK,
  FASTEST_GROWING,
  GROWTH,
  IN_52_WEEKS,
  MOST_ACTIVE,
  MOST_ACTIVE_HEADERS,
  NEW_REPOSITORIES,
  NONE,
  NONE_CREATED,
  NOTHING_COMPARED,
  NO_ACTIVE,
  NO_COMMITS_YET,
  NO_GROWTH,
  WEEKS_HEADERS,
  YEAR_IN_FIGURES,
  compared,
  growth,
  growthDescription,
  mostActiveDescription,
  mostStarred,
  ofCompared,
  truncatedHighlights,
  weeksDescription,
} from '../highlights/messages';
import { Icon } from '../icon/icon';
import { ticks } from '../repository/activity';
import { VISIBILITY } from '../repository/head';
import { commitsLabel, weekOf } from '../repository/messages';
import { Loader, emptyWhen } from '../widget/load';
import { Loaded, Widget } from '../widget/widget';
import { ready } from './overview';

/** A repository's name, and its visibility unless it is public (FR-ORG-09). */
export function named({ name, visibility }: HighlightedRepository): string {
  return visibility === 'public' ? name : `${name} · ${VISIBILITY[visibility]}`;
}

/** The Highlights of `loader`, once they have loaded. */
function loaded(loader: Loader<OrganizationHighlights>): OrganizationHighlights | undefined {
  return ready(loader.state());
}

/**
 * An organization's last 52 weeks in figures (FR-HIGH-07): the commits of the repositories
 * compared, how many of them had any, their busiest week, and the repositories created in them,
 * naming those with the most stars. Its summary says which repositories were compared
 * (FR-HIGH-06). The figures count up as the widget comes into view (FR-ANIM-05).
 */
@Component({
  selector: 'app-organization-year',
  imports: [CompactNumber, Icon, Loaded, Widget],
  template: `
    <app-widget
      [heading]="YEAR_IN_FIGURES"
      [empty]="NOTHING_COMPARED"
      emptyIcon="calendar"
      [summary]="summary()"
      [flush]="true"
    >
      <ng-template [appLoaded]="highlights" let-year>
        <dl class="stats hl-tiles four">
          <div class="stat">
            <dt><app-icon name="history" />{{ COMMITS }}</dt>
            <dd class="val"><app-compact-number [value]="year.commits" [countUp]="true" /></dd>
            <dd class="sub">{{ IN_52_WEEKS }}</dd>
          </div>
          <div class="stat">
            <dt><app-icon name="repo" />{{ ACTIVE_REPOSITORIES }}</dt>
            <dd class="val">
              <app-compact-number [value]="year.activeRepositories" [countUp]="true" />
            </dd>
            <dd class="sub">{{ ofCompared(year.compared) }}</dd>
          </div>
          <div class="stat">
            <dt><app-icon name="up" />{{ BUSIEST_WEEK }}</dt>
            @if (year.busiestWeek; as week) {
              <dd class="val"><app-compact-number [value]="week.commits" [countUp]="true" /></dd>
              <dd class="sub">{{ weekOf(week.start) }}</dd>
            } @else {
              <dd class="val">{{ NONE }}</dd>
              <dd class="sub">{{ NO_COMMITS_YET }}</dd>
            }
          </div>
          <div class="stat">
            <dt><app-icon name="sparkle" />{{ NEW_REPOSITORIES }}</dt>
            @let created = year.newRepositories;
            <dd class="val"><app-compact-number [value]="created.count" [countUp]="true" /></dd>
            @if (starred(); as starred) {
              <dd class="sub" [title]="starred">{{ starred }}</dd>
            } @else {
              <dd class="sub">{{ NONE_CREATED }}</dd>
            }
          </div>
        </dl>
      </ng-template>
    </app-widget>
  `,
})
export class OrganizationYear {
  private readonly data = inject(OrganizationData);

  protected readonly highlights = emptyWhen(
    this.data.highlights(),
    (year) => year.compared === 0 && year.newRepositories.count === 0,
  );

  protected readonly summary = computed(() => {
    const year = loaded(this.highlights);
    return year ? compared(year.compared, year.of) : undefined;
  });

  /** The new repositories with the most stars, by name. */
  protected readonly starred = computed(() => {
    const top = loaded(this.highlights)?.newRepositories.top ?? [];
    return top.length > 0 ? mostStarred(list(top.map(named))) : undefined;
  });

  protected readonly weekOf = weekOf;
  protected readonly ofCompared = ofCompared;
  protected readonly ACTIVE_REPOSITORIES = ACTIVE_REPOSITORIES;
  protected readonly BUSIEST_WEEK = BUSIEST_WEEK;
  protected readonly COMMITS = COMMITS;
  protected readonly IN_52_WEEKS = IN_52_WEEKS;
  protected readonly NEW_REPOSITORIES = NEW_REPOSITORIES;
  protected readonly NONE = NONE;
  protected readonly YEAR_IN_FIGURES = YEAR_IN_FIGURES;
  protected readonly NONE_CREATED = NONE_CREATED;
  protected readonly NOTHING_COMPARED = NOTHING_COMPARED;
  protected readonly NO_COMMITS_YET = NO_COMMITS_YET;
}

/**
 * The commits of an organization's repositories compared in each of its last 52 weeks, as a
 * chart of columns, with its months below (FR-HIGH-07). Its summary names the busiest week, and
 * its table lists every week, newest first (NFR-UX-04).
 */
@Component({
  selector: 'app-organization-weeks',
  imports: [ColumnChart, Loaded, Widget],
  template: `
    <app-widget
      [heading]="COMMITS_PER_WEEK"
      [empty]="NO_ACTIVE"
      emptyIcon="clock"
      [summary]="summary()"
      [table]="table()"
    >
      <ng-template [appLoaded]="highlights">
        <app-column-chart
          [columns]="columns()"
          [ticks]="ticks()"
          [unit]="commitsLabel"
          [summary]="summary() ?? ''"
          [height]="160"
        />
      </ng-template>
    </app-widget>
  `,
})
export class OrganizationWeeks {
  private readonly data = inject(OrganizationData);

  protected readonly highlights = emptyWhen(this.data.highlights(), (year) => year.commits === 0);

  private readonly weeks = computed(() => loaded(this.highlights)?.weeks ?? []);

  protected readonly columns = computed((): Column[] =>
    this.weeks().map((week) => ({ value: week.commits, label: weekOf(week.start) })),
  );

  protected readonly ticks = computed(() => ticks(this.weeks()));

  protected readonly summary = computed(() => {
    const year = loaded(this.highlights);
    return year?.busiestWeek ? weeksDescription(year.commits, year.busiestWeek) : undefined;
  });

  protected readonly table = computed((): ChartTable | undefined => {
    const weeks = this.weeks();
    return weeks.length > 0
      ? {
          headers: WEEKS_HEADERS,
          rows: [...weeks]
            .reverse()
            .map((week) => ({ label: weekDate(week.start), value: exactNumber(week.commits) })),
        }
      : undefined;
  });

  protected readonly commitsLabel = commitsLabel;
  protected readonly COMMITS_PER_WEEK = COMMITS_PER_WEEK;
  protected readonly NO_ACTIVE = NO_ACTIVE;
}

/**
 * The repositories of an organization with the most commits in its last 52 weeks, as bars, each
 * linking to its dashboard, with its visibility unless it is public (FR-HIGH-07, FR-ORG-09).
 */
@Component({
  selector: 'app-organization-most-active',
  imports: [BarChart, Loaded, Widget],
  template: `
    <app-widget
      [heading]="MOST_ACTIVE"
      [empty]="NO_ACTIVE"
      emptyIcon="repo"
      skeleton="bars"
      [summary]="summary()"
      [table]="table()"
    >
      <ng-template [appLoaded]="highlights">
        <app-bar-chart [bars]="bars()" [unit]="commitsLabel" [summary]="summary() ?? ''" />
      </ng-template>
    </app-widget>
  `,
})
export class OrganizationMostActive {
  private readonly data = inject(OrganizationData);
  private readonly links = dashboardLinks();
  protected readonly commitsLabel = commitsLabel;

  protected readonly highlights = emptyWhen(
    this.data.highlights(),
    (year) => year.mostActive.length === 0,
  );

  private readonly active = computed(() => loaded(this.highlights)?.mostActive ?? []);

  protected readonly bars = computed((): Bar[] =>
    this.active().map((repository) => ({
      label: named(repository),
      value: repository.commits,
      link: this.links.at(repository.path),
    })),
  );

  protected readonly summary = computed(() => {
    const [first] = this.active();
    return first ? mostActiveDescription(first.name, first.commits) : undefined;
  });

  protected readonly table = computed((): ChartTable | undefined => {
    const bars = this.bars();
    return bars.length > 0
      ? {
          headers: MOST_ACTIVE_HEADERS,
          rows: bars.map(({ label, value }) => ({ label, value: exactNumber(value) })),
        }
      : undefined;
  });

  protected readonly MOST_ACTIVE = MOST_ACTIVE;
  protected readonly NO_ACTIVE = NO_ACTIVE;
}

/**
 * The repositories of an organization whose commits grew the most from the first 26 of its last
 * 52 weeks to the last 26, each linking to its dashboard, with how many more it had, and how
 * many before and after, in text, and its visibility unless it is public (FR-HIGH-07,
 * FR-ORG-09). Those that grew the most first.
 */
@Component({
  selector: 'app-organization-fastest-growing',
  imports: [Icon, Loaded, RouterLink, Widget],
  template: `
    <app-widget
      [heading]="FASTEST_GROWING"
      [empty]="NO_GROWTH"
      emptyIcon="up"
      skeleton="list"
      [summary]="GROWTH"
      [flush]="true"
    >
      <ng-template [appLoaded]="highlights" let-year>
        <ul class="rows hl-growth stagger">
          @for (repository of year.fastestGrowing; track repository.name) {
            <li [style.--i]="$index">
              <app-icon name="up" />
              <a [routerLink]="links.at(repository.path)">{{ repository.name }}</a>
              @if (repository.visibility !== 'public') {
                <span class="label">{{ VISIBILITY[repository.visibility] }}</span>
              }
              <span class="hl-delta" aria-hidden="true">{{
                growth(repository.before, repository.after)
              }}</span>
              <span class="sr">{{ growthDescription(repository.before, repository.after) }}</span>
            </li>
          }
        </ul>
      </ng-template>
    </app-widget>
  `,
})
export class OrganizationFastestGrowing {
  private readonly data = inject(OrganizationData);
  protected readonly links = dashboardLinks();

  protected readonly highlights = emptyWhen(
    this.data.highlights(),
    (year) => year.fastestGrowing.length === 0,
  );

  protected readonly growth = growth;
  protected readonly growthDescription = growthDescription;
  protected readonly FASTEST_GROWING = FASTEST_GROWING;
  protected readonly GROWTH = GROWTH;
  protected readonly NO_GROWTH = NO_GROWTH;
  protected readonly VISIBILITY = VISIBILITY;
}

/**
 * An organization's Highlights (FR-HIGH-01): its last 52 weeks in figures, its commits per week,
 * its most active and fastest-growing repositories, in a panel that screenshots well, in light and
 * dark. When it has more repositories than BuhTig reads, it says so (FR-ORG-08). It loads only once
 * the panel shows (FR-HIGH-08): on its tab, or at the end of its year in review (FR-HIGH-10).
 */
@Component({
  selector: 'app-organization-highlights-panel',
  imports: [
    HighlightsFrame,
    Icon,
    OrganizationFastestGrowing,
    OrganizationMostActive,
    OrganizationWeeks,
    OrganizationYear,
  ],
  template: `
    <app-highlights-frame
      [name]="data.displayName()"
      [path]="path()"
      [from]="year()?.from"
      [to]="year()?.to"
    >
      @if (truncated(); as truncated) {
        <div class="notice" role="status">
          <app-icon name="info" />
          <div class="grow">{{ truncated }}</div>
        </div>
      }
      <app-organization-year />
      <app-organization-weeks />
      <div class="grid-2">
        <app-organization-most-active />
        <app-organization-fastest-growing />
      </div>
    </app-highlights-frame>
  `,
})
export class OrganizationHighlightsPanel {
  protected readonly data = inject(OrganizationData);
  private readonly highlights = this.data.highlights();

  private readonly links = dashboardLinks();
  protected readonly path = computed(() =>
    this.links.organization(this.data.login(), 'highlights'),
  );
  protected readonly year = computed(() => loaded(this.highlights));

  /** The notice of an organization with more repositories than BuhTig reads, if it has. */
  protected readonly truncated = computed(() =>
    this.year()?.truncated ? truncatedHighlights(this.data.displayName()) : undefined,
  );
}

/**
 * An organization's Highlights tab, at the path of its Insights on GitHub (FR-HIGH-01): a link to
 * their year in review (FR-HIGH-10), then their panel.
 */
@Component({
  selector: 'app-organization-highlights-tab',
  imports: [OrganizationHighlightsPanel, PlayReview],
  template: `
    <app-play-review [link]="review()" />
    <app-organization-highlights-panel />
  `,
})
export class OrganizationHighlightsTab {
  private readonly data = inject(OrganizationData);
  private readonly links = dashboardLinks();
  protected readonly review = computed(() => this.links.organization(this.data.login(), 'review'));
}
