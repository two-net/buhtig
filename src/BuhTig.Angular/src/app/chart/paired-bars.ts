import { Component, computed, input } from '@angular/core';

/** One of a pair of bars: its share of its own whole, of 1, and its figure as said beside it. */
export interface PairedValue {
  share: number;
  text: string;
}

/** One row of paired bars, such as a period of last pushes, with its two figures. */
export interface PairedRow {
  label: string;
  values: readonly [PairedValue, PairedValue];
}

/**
 * Pairs of horizontal bars, one row for each thing compared, such as a period of last pushes,
 * with the first side's bar above the second's, both on one scale, as two organizations'
 * repositories by last push are compared (FR-COMP-05). Each bar is its side's share of its own
 * whole, so that sides of different sizes compare, and its figure is said beside it. The first
 * side's bars are solid and the second's hatched, so that color is not all that tells them apart
 * (NFR-UX-05). The bars grow as the widget around it makes its entrance (FR-ANIM-06).
 *
 * Assistive technology reads its summary, and the widget around it shows its data as a table on
 * request (NFR-UX-04).
 */
@Component({
  selector: 'app-paired-bars',
  template: `
    <div class="pbars" role="img" [attr.aria-label]="summary()">
      @for (row of bars(); track row.label; let i = $index) {
        <div class="pbar-row" aria-hidden="true">
          <span class="pbar-lab">{{ row.label }}</span>
          <div class="pbar-pair">
            @for (bar of row.values; track $index) {
              <div class="pbar" [class.second]="$index === 1">
                <i [style.--w]="bar.width" [style.--i]="i"></i>
                <b>{{ bar.text }}</b>
              </div>
            }
          </div>
        </div>
      }
    </div>
  `,
  styles: ':host { display: block; }',
})
export class PairedBars {
  readonly rows = input.required<readonly PairedRow[]>();
  /** What the chart shows, in a sentence, as assistive technology reads it. */
  readonly summary = input.required<string>();

  /** The rows, with each bar's width as a share of the largest share of either side. */
  protected readonly bars = computed(() => {
    const rows = this.rows();
    const largest = Math.max(0, ...rows.flatMap((row) => row.values.map((value) => value.share)));
    return rows.map((row) => ({
      label: row.label,
      values: row.values.map((value) => ({
        text: value.text,
        width: largest > 0 ? (value.share / largest).toFixed(4) : '0',
      })),
    }));
  });
}
