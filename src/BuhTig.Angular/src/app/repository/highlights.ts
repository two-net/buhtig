import { Component, computed, inject } from '@angular/core';
import { Bar, BarChart } from '../chart/hbars';
import { ChartTable } from '../chart/table';
import { RepositoryData } from '../dashboard/data';
import { dashboardLinks } from '../dashboard/links';
import { CompactNumber } from '../format/compact-number';
import { exactNumber, weekdayName } from '../format/format';
import { HighlightsFrame } from '../highlights/frame';
import { PlayReview } from '../highlights/play';
import {
  ACTIVE_WEEKS,
  BUSIEST_WEEK,
  COMMITS,
  IN_52_WEEKS,
  LATEST,
  LONGEST_RUN,
  NONE,
  NO_COMMITS_YET,
  NO_RELEASES,
  NO_WEEKDAYS,
  OF_52,
  QUIET_YEAR,
  RELEASES,
  WEEKDAYS,
  WEEKDAYS_HEADERS,
  YEAR_IN_FIGURES,
  atLeast,
  prereleases,
  runOf,
  weekdaysDescription,
  weeksLabel,
} from '../highlights/messages';
import { Icon } from '../icon/icon';
import { emptyWhen } from '../widget/load';
import { Loaded, Widget } from '../widget/widget';
import { RepositoryHours } from './hours';
import { commitsLabel, weekOf } from './messages';
import { RepositoryTopCommitters } from './top-committers';

/**
 * A repository's last 52 weeks in figures (FR-HIGH-02, FR-HIGH-04): its commits, how many weeks
 * had any, its busiest week, its longest run of weeks with commits, and the releases it
 * published, with how many were prereleases and the latest. The figures count up as the widget
 * comes into view (FR-ANIM-05).
 */
@Component({
  selector: 'app-repository-year',
  imports: [CompactNumber, Icon, Loaded, Widget],
  template: `
    <app-widget
      [heading]="YEAR_IN_FIGURES"
      [empty]="QUIET_YEAR"
      emptyIcon="calendar"
      [flush]="true"
    >
      <ng-template [appLoaded]="highlights" let-year>
        <dl class="stats hl-tiles">
          <div class="stat">
            <dt><app-icon name="history" />{{ COMMITS }}</dt>
            <dd class="val"><app-compact-number [value]="year.commits" [countUp]="true" /></dd>
            <dd class="sub">{{ IN_52_WEEKS }}</dd>
          </div>
          <div class="stat">
            <dt><app-icon name="calendar" />{{ ACTIVE_WEEKS }}</dt>
            <dd class="val">
              <app-compact-number [value]="year.activeWeeks" [countUp]="true" />
              <span class="unit">{{ OF_52 }}</span>
            </dd>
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
            <dt><app-icon name="pulse" />{{ LONGEST_RUN }}</dt>
            @if (year.longestRun; as run) {
              <dd class="val">
                <app-compact-number [value]="run.weeks" [countUp]="true" />
                <span class="unit">{{ weeksLabel(run.weeks) }}</span>
              </dd>
              <dd class="sub" [title]="runOf(run.from, run.to)">{{ runOf(run.from, run.to) }}</dd>
            } @else {
              <dd class="val">{{ NONE }}</dd>
              <dd class="sub">{{ NO_COMMITS_YET }}</dd>
            }
          </div>
          <div class="stat">
            <dt><app-icon name="tag" />{{ RELEASES }}</dt>
            @let releases = year.releases;
            <dd class="val">
              @if (releases.more) {
                {{ atLeast(releases.count) }}
              } @else {
                <app-compact-number [value]="releases.count" [countUp]="true" />
              }
            </dd>
            @if (releases.prereleases > 0) {
              <dd class="sub">{{ prereleases(releases.prereleases) }}</dd>
            }
            @if (releases.latest; as latest) {
              <dd class="sub">
                {{ LATEST }}
                @if (latest.url; as url) {
                  <a [href]="url">{{ latest.tag }}</a>
                } @else {
                  {{ latest.tag }}
                }
              </dd>
            } @else if (releases.count === 0) {
              <dd class="sub">{{ NO_RELEASES }}</dd>
            }
          </div>
        </dl>
      </ng-template>
    </app-widget>
  `,
})
export class RepositoryYear {
  private readonly data = inject(RepositoryData);

  protected readonly highlights = emptyWhen(
    this.data.highlights(),
    (year) => year.commits === 0 && year.releases.count === 0,
  );

  protected readonly weekOf = weekOf;
  protected readonly runOf = runOf;
  protected readonly weeksLabel = weeksLabel;
  protected readonly atLeast = atLeast;
  protected readonly prereleases = prereleases;
  protected readonly ACTIVE_WEEKS = ACTIVE_WEEKS;
  protected readonly BUSIEST_WEEK = BUSIEST_WEEK;
  protected readonly COMMITS = COMMITS;
  protected readonly IN_52_WEEKS = IN_52_WEEKS;
  protected readonly LATEST = LATEST;
  protected readonly LONGEST_RUN = LONGEST_RUN;
  protected readonly NONE = NONE;
  protected readonly YEAR_IN_FIGURES = YEAR_IN_FIGURES;
  protected readonly NO_COMMITS_YET = NO_COMMITS_YET;
  protected readonly NO_RELEASES = NO_RELEASES;
  protected readonly OF_52 = OF_52;
  protected readonly QUIET_YEAR = QUIET_YEAR;
  protected readonly RELEASES = RELEASES;
}

/**
 * A repository's commits in its last 52 weeks by day of the week, as GitHub counts the days,
 * as bars (FR-HIGH-02). Its summary names the busiest day, and its table lists them all
 * (NFR-UX-04).
 */
@Component({
  selector: 'app-repository-weekdays',
  imports: [BarChart, Loaded, Widget],
  template: `
    <app-widget
      [heading]="WEEKDAYS"
      [empty]="empty()"
      emptyIcon="calendar"
      skeleton="bars"
      [summary]="summary()"
      [table]="table()"
    >
      <ng-template [appLoaded]="weekdays">
        <app-bar-chart [bars]="bars()" [unit]="commitsLabel" [summary]="summary()" />
      </ng-template>
    </app-widget>
  `,
})
export class RepositoryWeekdays {
  private readonly data = inject(RepositoryData);
  protected readonly commitsLabel = commitsLabel;

  protected readonly weekdays = emptyWhen(
    this.data.highlights(),
    (year) => year.weekdays === undefined || year.commits === 0,
  );

  private readonly year = computed(() => {
    const state = this.weekdays.state();
    return state.status === 'ready' ? state.data : undefined;
  });

  /** No commits, or none that GitHub counted by day. */
  protected readonly empty = computed(() => {
    const state = this.data.highlights().state();
    return state.status === 'ready' && state.data.commits > 0 ? NO_WEEKDAYS : QUIET_YEAR;
  });

  protected readonly bars = computed((): Bar[] =>
    (this.year()?.weekdays ?? []).map((commits, day) => ({
      label: weekdayName(day),
      value: commits,
    })),
  );

  protected readonly summary = computed(() => {
    const year = this.year();
    const busiest = year?.busiestWeekday;
    return year && busiest ? weekdaysDescription(busiest.day, busiest.commits, year.commits) : '';
  });

  protected readonly table = computed((): ChartTable | undefined => {
    const bars = this.bars();
    return bars.length > 0
      ? {
          headers: WEEKDAYS_HEADERS,
          rows: bars.map(({ label, value }) => ({ label, value: exactNumber(value) })),
        }
      : undefined;
  });

  protected readonly WEEKDAYS = WEEKDAYS;
}

/**
 * A repository's Highlights (FR-HIGH-01): its last 52 weeks in figures, its commits by day of the
 * week, its top committers of the period, and when its commits are made, in a panel that
 * screenshots well, in light and dark. Each part loads apart from the others, and only once the
 * panel shows (FR-HIGH-08). Its tab shows it, and so does the end of its year in review
 * (FR-HIGH-10).
 */
@Component({
  selector: 'app-repository-highlights-panel',
  imports: [
    HighlightsFrame,
    RepositoryHours,
    RepositoryTopCommitters,
    RepositoryWeekdays,
    RepositoryYear,
  ],
  template: `
    <app-highlights-frame
      [name]="data.name()"
      [path]="path()"
      [from]="year()?.from"
      [to]="year()?.to"
    >
      <app-repository-year />
      <div class="grid-2">
        <app-repository-weekdays />
        <app-repository-top-committers />
      </div>
      <app-repository-hours />
    </app-highlights-frame>
  `,
})
export class RepositoryHighlightsPanel {
  protected readonly data = inject(RepositoryData);
  private readonly highlights = this.data.highlights();

  private readonly links = dashboardLinks();
  protected readonly path = computed(() => this.links.repository(this.data.name(), 'highlights'));
  protected readonly year = computed(() => {
    const state = this.highlights.state();
    return state.status === 'ready' ? state.data : undefined;
  });
}

/**
 * A repository's Highlights tab, at the path of its Pulse on GitHub (FR-HIGH-01): a link to their
 * year in review (FR-HIGH-10), then their panel.
 */
@Component({
  selector: 'app-repository-highlights-tab',
  imports: [PlayReview, RepositoryHighlightsPanel],
  template: `
    <app-play-review [link]="review()" />
    <app-repository-highlights-panel />
  `,
})
export class RepositoryHighlightsTab {
  private readonly data = inject(RepositoryData);
  private readonly links = dashboardLinks();
  protected readonly review = computed(() => this.links.repository(this.data.name(), 'review'));
}
