import { Component, computed, input } from '@angular/core';
import { CompactNumber } from '../format/compact-number';
import { compactNumber, exactNumber } from '../format/format';
import { Icon, IconName } from '../icon/icon';
import { Enter } from '../motion/entrance';
import { SideKey } from './key';
import { DIFFERENCE, FIGURES, SAME } from './messages';

/** One side's figure of a pair: a count, or else a text, such as a release's tag. */
export interface Figure {
  count?: number;
  text?: string;
  /** Where the text links to, such as the release's page on GitHub (FR-REPO-12). */
  url?: string;
  /** What is said below it, such as when the release was published. */
  sub?: string;
}

/** A pair of figures, one of each side, such as both repositories' stars. */
export interface Pair {
  label: string;
  icon: IconName;
  figures: readonly [Figure, Figure];
}

/**
 * A comparison's figures in pairs (FR-COMP-04, FR-COMP-05): for each, both sides' figures, each
 * marked by its side's line, and how far apart two counts are, or that they are the same, with
 * neither called the better (FR-COMP-06). Counts count up as the box comes into view
 * (FR-ANIM-05), and show in full on hover or focus.
 */
@Component({
  selector: 'app-pair-cards',
  imports: [CompactNumber, Enter, Icon, SideKey],
  template: `
    <section class="Box" aria-labelledby="pairs-heading" appEnter="Comparison figures">
      <div class="Box-header">
        <h2 class="Box-title" id="pairs-heading">{{ FIGURES }}</h2>
        @if (note(); as note) {
          <span class="muted small">{{ note }}</span>
        }
      </div>
      <dl class="pairs" [class.four]="shown().length === 4">
        @for (pair of shown(); track pair.label) {
          <div class="pair">
            <dt><app-icon [name]="pair.icon" />{{ pair.label }}</dt>
            @for (figure of pair.figures; track $index) {
              <dd class="pair-val">
                <app-side-key [side]="$index === 0 ? 0 : 1" />
                <span class="visually-hidden">{{ names()[$index] }}: </span>
                @if (figure.count !== undefined) {
                  <app-compact-number [value]="figure.count" [countUp]="true" />
                } @else if (figure.url) {
                  <a [href]="figure.url">{{ figure.text }}</a>
                } @else {
                  <span>{{ figure.text }}</span>
                }
                @if (figure.sub) {
                  <span class="pair-sub"> {{ figure.sub }}</span>
                }
              </dd>
            }
            @if (pair.difference; as difference) {
              <dd class="pair-diff" [title]="difference.exact">{{ difference.text }}</dd>
            }
          </div>
        }
      </dl>
    </section>
  `,
})
export class PairCards {
  readonly pairs = input.required<readonly Pair[]>();
  /** The sides' names, as assistive technology says them before each figure. */
  readonly names = input.required<readonly [string, string]>();
  /** What the figures cover, if not all, said beside the heading. */
  readonly note = input<string | undefined>(undefined);

  /** The pairs, with how far apart each pair of counts is. */
  protected readonly shown = computed(() =>
    this.pairs().map((pair) => {
      const [first, second] = pair.figures.map((figure) => figure.count);
      if (first === undefined || second === undefined) {
        return { ...pair, difference: undefined };
      }
      const apart = Math.abs(first - second);
      return {
        ...pair,
        difference:
          apart === 0
            ? { text: SAME, exact: SAME }
            : { text: `${DIFFERENCE} ${compactNumber(apart)}`, exact: exactNumber(apart) },
      };
    }),
  );

  protected readonly FIGURES = FIGURES;
}
