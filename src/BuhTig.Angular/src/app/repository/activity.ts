import { Component, computed, inject, input } from '@angular/core';
import { Column, ColumnChart, Tick } from '../chart/columns';
import { ChartTable } from '../chart/table';
import { RepositoryData } from '../dashboard/data';
import { Week } from '../dashboard/resources';
import { Clock } from '../format/clock';
import { exactNumber, monthLabel, weekDate } from '../format/format';
import { Icon, IconName } from '../icon/icon';
import {
  CALLOUTS,
  currentStreakText,
  longestStreakText,
  recordWeekText,
} from '../streaks/messages';
import {
  MIN_STREAK,
  currentStreak,
  longestStreak,
  recordWeek,
  weekStart,
} from '../streaks/streaks';
import { emptyWhen } from '../widget/load';
import { Loaded, Widget } from '../widget/widget';
import {
  ACTIVITY_HEADERS,
  NO_RECENT_COMMITS,
  NO_RECENT_COMMITS_ARCHIVED,
  activityDescription,
  commitsLabel,
  weekOf,
} from './messages';

/**
 * A repository's commits per week to its default branch over the last 52 weeks, as a chart of
 * columns, with its months below (FR-REPO-03). Pointing at a week tells its commits. Its summary
 * says what it shows in all, and its table lists every week's commits, newest first (NFR-UX-04).
 *
 * Below the chart, callouts tell its current streak of weeks with commits and a record week that
 * is recent, and, with `longest`, its longest streak (FR-STRK-01 to FR-STRK-03), in text, which
 * stays as the table shows.
 */
@Component({
  selector: 'app-repository-activity',
  imports: [ColumnChart, Icon, Loaded, Widget],
  template: `
    <app-widget
      heading="Commit activity"
      [empty]="empty()"
      emptyIcon="clock"
      [summary]="summary()"
      [table]="table()"
    >
      <ng-template [appLoaded]="activity" let-activity>
        <app-column-chart
          [columns]="columns()"
          [ticks]="ticks()"
          [unit]="commitsLabel"
          [summary]="summary()"
          [height]="height()"
        />
      </ng-template>
      @if (callouts().length > 0) {
        <ul class="callouts" footer [attr.aria-label]="CALLOUTS">
          @for (callout of callouts(); track callout.text) {
            <li><app-icon [name]="callout.icon" />{{ callout.text }}</li>
          }
        </ul>
      }
    </app-widget>
  `,
})
export class RepositoryActivity {
  private readonly data = inject(RepositoryData);
  private readonly clock = inject(Clock);

  /** How high the chart is, in pixels. */
  readonly height = input(180);
  /** Whether the callouts tell the longest streak too, as the Activity tab's do (FR-STRK-03). */
  readonly longest = input(false);

  protected readonly activity = emptyWhen(this.data.activity(), (activity) => activity.total === 0);
  protected readonly commitsLabel = commitsLabel;

  private readonly ready = computed(() => {
    const state = this.activity.state();
    return state.status === 'ready' ? state.data : undefined;
  });

  protected readonly empty = computed(() =>
    this.data.repository()?.archived ? NO_RECENT_COMMITS_ARCHIVED : NO_RECENT_COMMITS,
  );

  protected readonly columns = computed((): Column[] =>
    (this.ready()?.weeks ?? []).map((week) => ({ value: week.commits, label: weekOf(week.start) })),
  );

  protected readonly ticks = computed(() => ticks(this.ready()?.weeks ?? []));

  protected readonly summary = computed(() => {
    const activity = this.ready();
    return activity ? activityDescription(activity, this.data.repository()?.defaultBranch) : '';
  });

  protected readonly table = computed((): ChartTable | undefined => {
    const activity = this.ready();
    return activity
      ? {
          headers: ACTIVITY_HEADERS,
          rows: [...activity.weeks]
            .reverse()
            .map((week) => ({ label: weekDate(week.start), value: exactNumber(week.commits) })),
        }
      : undefined;
  });

  protected readonly callouts = computed(() => {
    const activity = this.ready();
    return activity
      ? callouts(activity.weeks, this.clock.now(), {
          archived: this.data.repository()?.archived === true,
          longest: this.longest(),
        })
      : [];
  });

  protected readonly CALLOUTS = CALLOUTS;
}

/** One of the callouts below a commit-activity chart. */
export interface Callout {
  icon: IconName;
  text: string;
}

/**
 * What the callouts below a chart of `weeks` tell as of `now` (FR-STRK-01 to FR-STRK-03): the
 * current streak, unless the repository is `archived`, since it cannot go on; a record week, when
 * it is recent; and the longest streak, if asked for and other than the current one.
 */
export function callouts(
  weeks: Week[],
  now: number,
  { archived, longest: withLongest }: { archived: boolean; longest: boolean },
): Callout[] {
  const thisWeek = weekStart(now);
  const longest = longestStreak(weeks);
  const current = archived ? undefined : currentStreak(weeks, now);
  const record = recordWeek(weeks, now);
  const shown: Callout[] = [];
  const isLongest = current !== undefined && current.to.getTime() === longest?.to.getTime();
  if (current !== undefined && current.weeks >= MIN_STREAK) {
    shown.push({
      icon: 'pulse',
      text: currentStreakText(current, current.to.getTime() >= thisWeek, isLongest),
    });
  }
  if (record !== undefined) {
    shown.push({ icon: 'up', text: recordWeekText(record, record.start.getTime() >= thisWeek) });
  }
  if (withLongest && longest !== undefined && longest.weeks >= MIN_STREAK && !isLongest) {
    shown.push({ icon: 'history', text: longestStreakText(longest) });
  }
  return shown;
}

/**
 * The months under a chart of `weeks`, where each starts, all but each quarter's first minor, as
 * an organization's Highlights show them too.
 */
export function ticks(weeks: Week[]): Tick[] {
  return weeks.flatMap((week, index) => {
    const before = weeks[index - 1];
    const month = week.start.getUTCMonth();
    return before !== undefined && before.start.getUTCMonth() !== month
      ? [{ at: index, label: monthLabel(week.start), minor: month % 3 !== 0 }]
      : [];
  });
}
