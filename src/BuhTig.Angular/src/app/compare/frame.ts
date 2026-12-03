import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Header } from '../header/header';
import { Icon } from '../icon/icon';
import { DashboardStyles } from '../styles/styles';
import { TipHost } from '../tip/tip';
import { comparisonHeading, sameResource, SWAP } from './messages';
import { comparisonPath } from './route';
import { CompareSide } from './side';
import { Sides } from './sides';

/**
 * The page of a comparison (FR-COMP-01): the header with the search box, a heading that names
 * both sides, with a link to the comparison the other way round, then both sides, each with
 * its head or why it cannot be shown (FR-COMP-03, FR-COMP-07), side by side, or one above the
 * other below 1012 px (FR-COMP-10), and below them what the page compares of them.
 */
@Component({
  selector: 'app-compare-frame',
  imports: [CompareSide, DashboardStyles, Header, Icon, RouterLink, TipHost],
  template: `
    @let both = followed().sides;
    <app-dashboard-styles />
    <app-tip />
    <app-header />
    <main id="main" class="page" tabindex="-1" [attr.aria-busy]="busy()">
      <div class="container">
        <div class="cmp-top">
          <h1>{{ heading() }}</h1>
          <a class="btn ghost sm" [routerLink]="swapped()">
            <app-icon name="compare" />{{ SWAP }}
          </a>
        </div>
        @if (followed().same()) {
          <div class="notice warn" role="status">
            <app-icon name="info" />
            <div class="grow">{{ sameResource(both[0].name()) }}</div>
          </div>
        }
        <div class="cmp-sides">
          <app-compare-side [side]="both[0]" [index]="0" />
          <app-compare-side [side]="both[1]" [index]="1" />
        </div>
        <div class="stack-v cmp-body">
          <ng-content />
        </div>
      </div>
    </main>
  `,
})
export class CompareFrame {
  readonly followed = input.required<Sides>();

  protected readonly heading = computed(() => {
    const [first, second] = this.followed().sides;
    return comparisonHeading(first.name(), second.name());
  });

  /** The comparison of the same two, the other way round. */
  protected readonly swapped = computed(() => {
    const [first, second] = this.followed().sides;
    return comparisonPath(`/${second.name()}`, `/${first.name()}`);
  });

  protected readonly busy = computed(() =>
    this.followed().sides.some((side) => side.summary() === undefined),
  );

  protected readonly sameResource = sameResource;
  protected readonly SWAP = SWAP;
}
