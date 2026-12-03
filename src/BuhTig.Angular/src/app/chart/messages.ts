// What charts say of themselves, kept apart from their logic so that it can be translated
// (NFR-UX-07).

import { hourRange, weekdayName } from '../format/format';

/** NFR-UX-04: what shows a chart's data as a table, and what shows the chart again. */
export const SHOW_TABLE = 'Show table';
export const SHOW_CHART = 'Show chart';

/** NFR-UX-03: how to read a chart of columns from the keyboard, after what it shows. */
export const READ_WITH_KEYS = 'Use the arrow keys to read each value.';

/** NFR-UX-04: how to read a punch card from the keyboard, after what it shows. */
export const READ_GRID_WITH_KEYS =
  'Use the arrow keys to read each value: left and right for the hours, up and down for the days.';

/** FR-HIGH-05: an hour of the week, such as "Wednesday, 14:00–15:00". */
export function hourOfWeek(day: number, hour: number): string {
  return `${weekdayName(day)}, ${hourRange(hour)}`;
}
