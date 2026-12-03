import { Component, computed, inject } from '@angular/core';
import { Bar, BarChart } from '../chart/hbars';
import { ChartTable } from '../chart/table';
import { RepositoryData } from '../dashboard/data';
import { exactNumber } from '../format/format';
import {
  CAPPED,
  COMMITTERS_HEADERS,
  NO_COMMITTERS,
  NO_MERGES,
  TOO_MANY_COMMITTERS,
  TOP_COMMITTERS,
  committersDescription,
} from '../highlights/messages';
import { Icon } from '../icon/icon';
import { commitsLabel } from './messages';
import { emptyWhen } from '../widget/load';
import { Loaded, Widget } from '../widget/widget';

/**
 * The GitHub accounts with the most commits to a repository in its last 52 weeks, as bars with
 * their avatars, each linking to their profile on GitHub (FR-HIGH-03). Below them, that merges
 * are left out, and when GitHub listed only the authors with the most commits of all time, that
 * others may have committed too. Its summary says how many authors there were in all, and its
 * table lists the committers (NFR-UX-04).
 */
@Component({
  selector: 'app-repository-top-committers',
  imports: [BarChart, Icon, Loaded, Widget],
  template: `
    <app-widget
      [heading]="TOP_COMMITTERS"
      [empty]="NO_COMMITTERS"
      emptyIcon="people"
      skeleton="bars"
      [summary]="summary()"
      [table]="table()"
    >
      <ng-template [appLoaded]="committers" let-committers>
        @if (committers.tooLarge) {
          <p class="w-state">
            <span>{{ TOO_MANY_COMMITTERS }}</span>
          </p>
        } @else {
          <app-bar-chart [bars]="bars()" [unit]="commitsLabel" [summary]="summary() ?? ''" />
          <p class="hl-note"><app-icon name="info" />{{ NO_MERGES }}</p>
          @if (committers.capped) {
            <p class="hl-note"><app-icon name="alert" />{{ CAPPED }}</p>
          }
        }
      </ng-template>
    </app-widget>
  `,
})
export class RepositoryTopCommitters {
  private readonly data = inject(RepositoryData);
  protected readonly commitsLabel = commitsLabel;

  protected readonly committers = emptyWhen(
    this.data.committers(),
    (committers) => committers.committers.length === 0 && !committers.tooLarge,
  );

  /** The committers, unless GitHub does not count the repository's commits by author. */
  private readonly listed = computed(() => {
    const state = this.committers.state();
    return state.status === 'ready' && !state.data.tooLarge ? state.data : undefined;
  });

  protected readonly bars = computed((): Bar[] =>
    (this.listed()?.committers ?? []).map((committer) => ({
      label: committer.login,
      value: committer.commits,
      href: committer.url,
      avatar: { name: committer.login, src: committer.avatarUrl },
    })),
  );

  protected readonly summary = computed(() => {
    const listed = this.listed();
    return listed
      ? committersDescription(listed.committers.length, listed.authors, listed.commits)
      : undefined;
  });

  protected readonly table = computed((): ChartTable | undefined => {
    const listed = this.listed();
    return listed
      ? {
          headers: COMMITTERS_HEADERS,
          rows: listed.committers.map(({ login, commits }) => ({
            label: `@${login}`,
            value: exactNumber(commits),
          })),
        }
      : undefined;
  });

  protected readonly TOP_COMMITTERS = TOP_COMMITTERS;
  protected readonly NO_COMMITTERS = NO_COMMITTERS;
  protected readonly NO_MERGES = NO_MERGES;
  protected readonly CAPPED = CAPPED;
  protected readonly TOO_MANY_COMMITTERS = TOO_MANY_COMMITTERS;
}
