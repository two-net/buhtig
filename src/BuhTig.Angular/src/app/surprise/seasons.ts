import type { IconName } from '../icon/icon';
import { Injectable, signal } from '@angular/core';

/** A day that the wordmark marks (FR-PLAY-04). */
export type Season = 'new-year' | 'anniversary' | 'programmers-day';

/** The year of BuhTig's first commit, on 20 October: its anniversaries start the year after. */
const BORN = 2026;

/** The day of the year of Programmers' Day: 256, 2⁸, the 13th of September or the 12th in leap years. */
const PROGRAMMERS_DAY = 256;

/**
 * The season of `date`, by the browser's own date, if it is one: the turn of the year, from 31
 * December to 2 January; BuhTig's anniversary, 20 October, from 2027; and Programmers' Day, the
 * 256th day of the year.
 */
export function seasonOn(date: Date): Season | undefined {
  const year = date.getFullYear();
  const month = date.getMonth();
  const day = date.getDate();
  if ((month === 11 && day === 31) || (month === 0 && day <= 2)) {
    return 'new-year';
  }
  if (month === 9 && day === 20 && year > BORN) {
    return 'anniversary';
  }
  const ofYear = (Date.UTC(year, month, day) - Date.UTC(year, 0, 0)) / 86_400_000;
  return ofYear === PROGRAMMERS_DAY ? 'programmers-day' : undefined;
}

/** The season of the day the page was loaded on, if it is one (FR-PLAY-04). */
@Injectable({ providedIn: 'root' })
export class Seasons {
  readonly season = signal(seasonOn(new Date())).asReadonly();
}

/** The icon that marks each season beside the header's wordmark, on the signed-in home page. */
export const SEASON_ICONS = {
  'new-year': 'confetti',
  anniversary: 'party',
  'programmers-day': 'braces',
} as const satisfies Record<Season, IconName>;
