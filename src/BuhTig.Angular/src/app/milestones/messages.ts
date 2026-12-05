// What milestones say, kept apart from their logic so that it can be translated (NFR-UX-07). The
// milestone card says the same in the server's words (`src/BuhTig/src/card/milestone.rs`).

import { Figure } from '../dashboard/resources';
import { exactNumber, monthDay } from '../format/format';
import { milestone as releaseMilestone } from '../streaks/messages';
import { Milestone, daysSince } from './milestones';

/** FR-STRK-07 to FR-STRK-09: what assistive technology calls a dashboard's milestone callouts. */
export const MILESTONES = 'Milestones';

/**
 * A figure's round number, such as "1,000 stars", or as the card writes it, such as "1,000 public
 * repositories", since it shows public data alone.
 */
function counted(figure: Figure, round: number, card = false): string {
  const nouns: Record<Figure, [string, string]> = {
    repositories: card
      ? ['public repository', 'public repositories']
      : ['repository', 'repositories'],
    stars: ['star', 'stars'],
    forks: ['fork', 'forks'],
    contributors: ['contributor', 'contributors'],
  };
  const [one, many] = nouns[figure];
  return `${card ? cardNumber(round) : exactNumber(round)} ${round === 1 ? one : many}`;
}

/** When a milestone was reached, as a callout tells it: "today", or such as "on Dec 3". */
function on(day: Date, now: number): string {
  return daysSince(day, now) === 0 ? 'today' : `on ${monthDay(day)}`;
}

/**
 * FR-STRK-07 to FR-STRK-09: a recent milestone as a dashboard calls it out as of `now`, such as
 * "10 years old today", "10 years old this week" in the week after, then "Turned 10 on Dec 3";
 * "100th release, v3.0.0, published on Dec 1"; or "Passed 1,000 stars today".
 */
export function milestoneText(milestone: Milestone, now: number): string {
  switch (milestone.kind) {
    case 'anniversary': {
      const { years, day } = milestone;
      const days = daysSince(day, now);
      const old = `${exactNumber(years)} ${years === 1 ? 'year' : 'years'} old`;
      return days === 0
        ? `${old} today`
        : days < 7
          ? `${old} this week`
          : `Turned ${exactNumber(years)} on ${monthDay(day)}`;
    }
    case 'release':
      return `${releaseMilestone(milestone.number)}, ${milestone.tag}, published ${on(milestone.day, now)}`;
    case 'passed':
      return `Passed ${counted(milestone.figure, milestone.round)} ${on(milestone.day, now)}`;
  }
}

const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

/** A day in UTC as the card writes it, such as "2 Dec 2026", whatever the browser's language. */
function cardDay(day: Date): string {
  return `${day.getUTCDate()} ${MONTHS[day.getUTCMonth()]} ${day.getUTCFullYear()}`;
}

/** A number as the card writes it, with commas between thousands, such as "1,000". */
function cardNumber(value: number): string {
  return exactNumber(value, 'en-US');
}

/** A place as the card writes it, such as "22nd" or "100th". */
function cardOrdinal(value: number): string {
  const teen = value % 100 >= 11 && value % 100 <= 13;
  const suffix = teen ? 'th' : (['th', 'st', 'nd', 'rd'][value % 10] ?? 'th');
  return `${cardNumber(value)}${suffix}`;
}

/**
 * FR-SHARE-05, FR-SHARE-17: what the milestone card of the resource `name` of `kind` shows, as the
 * server says it in the card's title, such as "Milestone card of the GitHub repository
 * acme/rocket: 1,000 stars, passed on 2 Dec 2026."
 */
export function milestoneCardAlt(
  kind: 'repository' | 'organization',
  name: string,
  milestone: Milestone,
): string {
  const day = cardDay(milestone.day);
  let what: string;
  switch (milestone.kind) {
    case 'anniversary': {
      const years = milestone.years;
      what = `${cardNumber(years)} ${years === 1 ? 'year' : 'years'} on GitHub, on ${day}`;
      break;
    }
    case 'release':
      what = `its ${cardOrdinal(milestone.number)} release, ${milestone.tag}, published on ${day}`;
      break;
    case 'passed': {
      const across =
        kind === 'organization' && milestone.figure === 'stars'
          ? ' across its public repositories'
          : '';
      what = `${counted(milestone.figure, milestone.round, true)}${across}, passed on ${day}`;
      break;
    }
  }
  return `Milestone card of the GitHub ${kind} ${name}: ${what}.`;
}

/** FR-SHARE-17: the choice between a dashboard's summary card and its milestone card. */
export const CARD_CHOICE = 'Card to share';
export const DASHBOARD_CARD = 'Dashboard';
export const MILESTONE_CARD = 'Milestone';

/** FR-SHARE-17: a milestone that has no card, as when the server holds no recent one. */
export const NO_MILESTONE_CARD =
  'No milestone card of this dashboard right now. Cards show only public data that BuhTig ' +
  'fetched without a personal access token, and private instances have none.';
