import { Component, input } from '@angular/core';

/**
 * One row of a chart's table: what it is of, and its figure in full, or its figures, one for each
 * column after the first, as a chart that compares two resources has (FR-COMP-10).
 */
export type Row = { label: string; value: string } | { label: string; values: readonly string[] };

/** A chart's data as a table: the headers of its columns, two or more, and its rows. */
export interface ChartTable {
  headers: readonly [string, string, ...string[]];
  rows: Row[];
}

/**
 * A chart's data as a table, which shows in its place on request (NFR-UX-04). It needs none of
 * the chart's colors (NFR-UX-05).
 */
@Component({
  selector: 'app-data-table',
  template: `
    <div class="tbl-wrap dtable">
      <table class="tbl">
        <thead>
          <tr>
            @for (header of table().headers; track $index; let first = $first) {
              <th scope="col" [class.num]="!first">{{ header }}</th>
            }
          </tr>
        </thead>
        <tbody>
          @for (row of table().rows; track $index) {
            <tr>
              <th scope="row">{{ row.label }}</th>
              @for (value of figures(row); track $index) {
                <td class="num">{{ value }}</td>
              }
            </tr>
          }
        </tbody>
      </table>
    </div>
  `,
})
export class DataTable {
  readonly table = input.required<ChartTable>();

  protected figures(row: Row): readonly string[] {
    return 'values' in row ? row.values : [row.value];
  }
}
