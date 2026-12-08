import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Share } from '../dashboard/share';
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
 * both sides, with a link to the comparison the other way round and Share, which offers the
 * comparison's summary card once both sides are public (FR-SHARE-15), then both sides, each with
 * its head or why it cannot be shown (FR-COMP-03, FR-COMP-07), side by side, or one above the
 * other below 1012 px (FR-COMP-10), and below them what the page compares of them.
 */
@Component({
  selector: 'app-compare-frame',
  imports: [CompareSide, DashboardStyles, Header, Icon, RouterLink, Share, TipHost],
  template: `
    @let both = followed().sides;
    <app-dashboard-styles />
    <app-tip />
    <app-header />
    <main id="main" class="page" tabindex="-1" [attr.aria-busy]="busy()">
      <div class="container">
        <div class="cmp-top">
          <h1>{{ heading() }}</h1>
          <div class="cmp-acts">
            <a class="btn ghost sm" [routerLink]="swapped()">
              <app-icon name="compare" />{{ SWAP }}
            </a>
            <app-share [kind]="kind()" [name]="names()" [card]="card()" />
          </div>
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

  /** What both sides are, as the URL names them. */
  protected readonly kind = computed(() => this.followed().sides[0].resource().kind);

  /** Both sides' names, as GitHub spells them once BuhTig knows. */
  protected readonly names = computed((): readonly [string, string] => {
    const [first, second] = this.followed().sides;
    return [first.name(), second.name()];
  });

  /**
   * Where the comparison's summary card is, once both sides show public resources: under the
   * names the page asked for, which the server cached them under (FR-SHARE-03, FR-SHARE-15).
   */
  protected readonly card = computed(() => {
    const { sides, both } = this.followed();
    const allPublic = sides.every((side) => {
      const summary = side.summary();
      return summary?.organization !== undefined || summary?.repository?.visibility === 'public';
    });
    return both() && allPublic
      ? comparisonPath(sides[0].resource(), sides[1].resource())
      : undefined;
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
