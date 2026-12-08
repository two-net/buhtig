import { monthLabel } from '../format/format';
import { Tick } from './columns';

/**
 * The months under a chart of weeks, each with its `start`, where each month starts, all but each
 * quarter's first minor, as a repository's commit activity, an organization's Highlights and a
 * Developer DNA show them.
 */
export function ticks(weeks: readonly { start: Date }[]): Tick[] {
  return weeks.flatMap((week, index) => {
    const before = weeks[index - 1];
    const month = week.start.getUTCMonth();
    return before !== undefined && before.start.getUTCMonth() !== month
      ? [{ at: index, label: monthLabel(week.start), minor: month % 3 !== 0 }]
      : [];
  });
}
