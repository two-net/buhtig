import { Component, computed, inject } from '@angular/core';
import { hourOfWeek } from '../chart/messages';
import { PunchCard } from '../chart/punch-card';
import { ChartTable } from '../chart/table';
import { RepositoryData } from '../dashboard/data';
import { exactNumber } from '../format/format';
import {
  ALL_TIME,
  HOURS_HEADERS,
  NO_HOURS,
  PEAK_HOURS,
  TOO_MANY_HOURS,
  hoursDescription,
} from '../highlights/messages';
import { Icon } from '../icon/icon';
import { commitsLabel } from './messages';
import { emptyWhen } from '../widget/load';
import { Loaded, Widget } from '../widget/widget';

/**
 * When a repository's commits are made, by day of the week and hour of the day, as a punch card
 * (FR-HIGH-05). These are of all its history, in the time zone of each commit, as it says. Its
 * summary names the peak hour, the busiest day and the busiest hour, and its table lists each
 * hour of the week that had commits (NFR-UX-04).
 */
@Component({
  selector: 'app-repository-hours',
  imports: [Icon, Loaded, PunchCard, Widget],
  template: `
    <app-widget
      [heading]="PEAK_HOURS"
      [empty]="NO_HOURS"
      emptyIcon="clock"
      [summary]="summary()"
      [table]="table()"
    >
      <ng-template [appLoaded]="hours" let-hours>
        @if (hours.tooLarge) {
          <p class="w-state">
            <span>{{ TOO_MANY_HOURS }}</span>
          </p>
        } @else {
          <p class="hl-note"><app-icon name="clock" />{{ ALL_TIME }}</p>
          <app-punch-card
            [values]="hours.hours"
            [unit]="commitsLabel"
            [summary]="summary() ?? ''"
          />
        }
      </ng-template>
    </app-widget>
  `,
})
export class RepositoryHours {
  private readonly data = inject(RepositoryData);
  protected readonly commitsLabel = commitsLabel;

  protected readonly hours = emptyWhen(
    this.data.hours(),
    (hours) => hours.commits === 0 && !hours.tooLarge,
  );

  /** The hours, unless GitHub does not count the repository's commits by hour. */
  private readonly counted = computed(() => {
    const state = this.hours.state();
    return state.status === 'ready' && !state.data.tooLarge ? state.data : undefined;
  });

  protected readonly summary = computed(() => {
    const hours = this.counted();
    return hours?.peak
      ? hoursDescription(hours.commits, hours.peak, hours.busiestDay?.day, hours.busiestHour?.hour)
      : undefined;
  });

  protected readonly table = computed((): ChartTable | undefined => {
    const hours = this.counted();
    return hours
      ? {
          headers: HOURS_HEADERS,
          rows: hours.hours.flatMap((day, index) =>
            day.flatMap((commits, hour) =>
              commits > 0 ? [{ label: hourOfWeek(index, hour), value: exactNumber(commits) }] : [],
            ),
          ),
        }
      : undefined;
  });

  protected readonly PEAK_HOURS = PEAK_HOURS;
  protected readonly ALL_TIME = ALL_TIME;
  protected readonly NO_HOURS = NO_HOURS;
  protected readonly TOO_MANY_HOURS = TOO_MANY_HOURS;
}
