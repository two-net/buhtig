// What a profile says (§4.25), kept apart from its logic so that it can be translated
// (NFR-UX-07), in the words of its card (`src/BuhTig/src/card/profile.rs`), which its alternative
// text repeats word for word. Its lists name public repositories alone (FR-PROF-07).

import { exactDay, exactNumber, weekDate } from '../format/format';
import { Year } from './client';

/** A count in full, such as "1 review" or "1,234 reviews". */
function counted(count: number, one: string, many: string): string {
  return count === 1 ? `1 ${one}` : `${exactNumber(count)} ${many}`;
}

/** A day as the card writes it, in UTC, such as "14 Dec 2025". */
const cardDay = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

// The page, and what a visitor is asked.

/** FR-PROF-01: what the page is called, as its heading says. */
export const PROFILE = 'Your profile';
export const INTRO =
  'Your last 52 weeks on GitHub, in the manner of Highlights, with a passport of the public ' +
  'repositories you contributed to. Only you see it, unless you publish it.';
export const SIGN_IN_TO_SEE = 'Sign in to see your profile';
export const SIGN_IN_FIRST =
  'A profile is made from your own activity on GitHub, for you alone, and for anyone, once you ' +
  'publish it.';
export const SEE_DNA = 'See your Developer DNA';

/** What the page says while the profile loads, and when it fails. */
export const LOADING = 'Reading your activity on GitHub…';
export const FAILED = "BuhTig couldn't read your activity on GitHub. Try again in a moment.";
export const HELD = 'GitHub is limiting how fast BuhTig may ask. Try again in a few minutes.';
export const UNAVAILABLE = "BuhTig can't reach its database right now. Try again in a moment.";
export const TRY_AGAIN = 'Try again';

// The opt-in to count private contributions (FR-PROF-07), the same as the DNA's.

export const PRIVATE_WORK = 'Include private contributions';
export const PRIVATE_HELP =
  'Read with your personal access token. Your figures then count your private work, but no list ' +
  'names a private repository, and your published profile never shows it.';
export const TOKEN_REJECTED =
  'GitHub rejected your personal access token, so your profile shows public activity alone. ' +
  'Replace the token in Settings to include private contributions.';
export const TOKEN_NONE =
  'BuhTig has no working personal access token of yours, so your profile shows public activity ' +
  'alone.';

/** FR-PROF-07: private contributions that GitHub counted, but that the profile leaves out. */
export function restrictedText(count: number, includesPrivate: boolean): string {
  const contributions = counted(count, 'contribution', 'contributions');
  return includesPrivate
    ? `GitHub kept ${contributions} to private repositories from your token. A classic token ` +
        'with the read:user scope lets it tell of them.'
    : `${contributions} to private repositories ${count === 1 ? 'is' : 'are'} left out, as your ` +
        'profile is of public activity.';
}
export const PARTIAL = 'GitHub left some of your activity out, so some figures may be lower.';

/** As of when a profile is, such as "As of Dec 9, 2026". */
export function asOf(time: Date): string {
  return `As of ${exactDay(time)}`;
}

// The year (FR-PROF-03 to FR-PROF-05).

/** FR-PROF-01, FR-PROF-10: the heading of a year, such as "mona's year on GitHub". */
export function yearOf(login: string): string {
  return `${login}'s year on GitHub`;
}

/**
 * FR-PROF-01: the period a year covers, from the day its first week starts on to the day it was
 * read, such as "Dec 14, 2025 – Dec 9, 2026", as Highlights tell theirs.
 */
export function periodText(from: Date, to: Date): string {
  return `${weekDate(from)} – ${weekDate(to)}`;
}

/** FR-PROF-01: where a year comes from, as a screenshot of it shows it, as Highlights say it. */
export function madeWith(address: string): string {
  return `BuhTig · ${address}`;
}

/** UI-04: what a published profile's page is, in its title. */
export function profileOf(login: string): string {
  return `Profile of ${login}`;
}

export const YEAR_IN_FIGURES = 'The year in figures';
export const CONTRIBUTIONS = 'Contributions';
export const IN_52_WEEKS = 'In the last 52 weeks';
export const ACTIVE_WEEKS = 'Weeks with contributions';
export const OF_52 = 'of 52';
export const LONGEST_STREAK = 'Longest streak';
export const NONE = 'None';
export const PULLS = 'Pull requests';
export const REVIEWS = 'Reviews';
export const ISSUES = 'Issues';
export const RELEASES = 'Releases';
export const STAMPS = 'Passport stamps';
export const QUIET_YEAR = 'No contributions in the last 52 weeks.';

/** "week" or "weeks", as a count of them takes. */
export function weeksLabel(count: number): string {
  return count === 1 ? 'week' : 'weeks';
}

/** The weeks of a streak, by the days they start on. */
export function runOf(from: Date, to: Date): string {
  return from.getTime() === to.getTime()
    ? `Week of ${weekDate(from)}`
    : `Weeks of ${weekDate(from)} to ${weekDate(to)}`;
}

/**
 * How many pull requests were merged, of the latest that BuhTig read, such as "3 merged", or "60
 * of the latest 100 merged" when there were more.
 */
export function mergedText(merged: number, of: number, pulls: number): string {
  return of < pulls
    ? `${exactNumber(merged)} of the latest ${exactNumber(of)} merged`
    : `${exactNumber(merged)} merged`;
}

/** Releases, with a + if there were more than BuhTig counted. */
export function releasesText(releases: number, more: boolean): string {
  return `${exactNumber(releases)}${more ? '+' : ''}`;
}

/** Repositories, of which `owned` are their own and public, such as "12 public of their own". */
export function ownedText(owned: number): string {
  return `${exactNumber(owned)} public of their own`;
}

/** The weeks, as a column chart. */
export const CONTRIBUTIONS_PER_WEEK = 'Contributions per week';
export const NO_CONTRIBUTIONS = 'No contributions in the last 52 weeks.';
export const WEEKS_HEADERS = ['Week of', 'Contributions'] as const;
export function weekOf(start: Date): string {
  return `Week of ${weekDate(start)}`;
}
export function contributionsUnit(count: number): string {
  return count === 1 ? 'contribution' : 'contributions';
}
/** NFR-UX-04: the weeks in a sentence. */
export function weeksSummary(total: number, active: number, of: number): string {
  return `${counted(total, 'contribution', 'contributions')} in the last ${exactNumber(of)} weeks, in ${exactNumber(active)} of them.`;
}

/** FR-PROF-03: what assistive technology calls the streaks below the chart. */
export const STREAKS = 'Streaks';

/**
 * FR-PROF-03: the current streak, through this week or last, such as "Contributions 12 weeks in
 * a row, through this week", "52+ weeks" if it may have started before the 52 weeks.
 */
export function currentStreakText(
  streak: { weeks: number; open: boolean },
  thisWeek: boolean,
): string {
  const weeks = `${exactNumber(streak.weeks)}${streak.open ? '+' : ''} ${weeksLabel(streak.weeks)}`;
  return `Contributions ${weeks} in a row, through ${thisWeek ? 'this week' : 'last week'}`;
}

/** FR-PROF-03: the longest streak, such as "Longest streak: 18 weeks, weeks of … to …". */
export function longestStreakText(streak: { weeks: number; from: Date; to: Date }): string {
  const when =
    streak.from.getTime() === streak.to.getTime()
      ? `week of ${weekDate(streak.from)}`
      : `weeks of ${weekDate(streak.from)} to ${weekDate(streak.to)}`;
  return `${LONGEST_STREAK}: ${counted(streak.weeks, 'week', 'weeks')}, ${when}`;
}

/** The languages, as a split bar. */
export const LANGUAGES = 'Languages';
export const LANGUAGES_NOTE = "By commits, in each repository's primary language";
export const NO_LANGUAGES = 'No commits to repositories with a language in the last 52 weeks.';
export const OTHER = 'Other';
export const LANGUAGES_HEADERS = ['Language', 'Commits'] as const;
export function commitsUnit(count: number): string {
  return count === 1 ? 'commit' : 'commits';
}
/** NFR-UX-04: the languages in a sentence, such as "Commits in 3 languages, the most in Rust." */
export function languagesSummary(count: number, top: string): string {
  return count === 1
    ? `Commits in 1 language, ${top}.`
    : `Commits in ${exactNumber(count)} languages, the most in ${top}.`;
}

/** FR-PROF-04: their own repositories, most starred first. */
export const OWNED = 'Most starred repositories';
export const NO_OWNED = 'No public repositories of their own.';
/** Stars, such as "812 stars". */
export function stars(count: number): string {
  return counted(count, 'star', 'stars');
}

/** FR-PROF-04: others' repositories that they contributed to most, with their contributions. */
export const CONTRIBUTED = 'Contributed to most';
export const NO_CONTRIBUTED =
  "No contributions to others' public repositories in the last 52 weeks.";
/** The contributions to a repository, such as "30 commits, 4 pull requests, 5 issues". */
export function contributedText(repository: {
  commits: number;
  pulls: number;
  reviews: number;
  issues: number;
}): string {
  const parts = [
    [repository.commits, 'commit', 'commits'],
    [repository.pulls, 'pull request', 'pull requests'],
    [repository.reviews, 'review', 'reviews'],
    [repository.issues, 'issue', 'issues'],
  ] as const;
  return parts
    .filter(([count]) => count > 0)
    .map(([count, one, many]) => counted(count, one, many))
    .join(', ');
}

/** FR-PROF-05: their latest releases. */
export const LATEST_RELEASES = 'Latest releases';
export const NO_RELEASES = 'No releases of public repositories in the last 52 weeks.';

// The passport (FR-PROF-06).

export const PASSPORT = 'Passport';
export const PASSPORT_NOTE =
  'A stamp for each public repository contributed to in the last 52 weeks, with the day of the ' +
  'first contribution to it, in UTC.';
export const NO_STAMPS = 'No stamps: no contributions to public repositories in the last 52 weeks.';
export const OWN = 'Own';
export const UNDATED = 'Day not known';

/** The day of a stamp's first contribution, `YYYY-MM-DD` in UTC, such as "First on Dec 14, 2025". */
export function firstOn(day: string): string {
  return `First on ${weekDate(new Date(`${day}T00:00:00Z`))}`;
}

/** How many contributions a stamp is of, such as "12 contributions". */
export function stampContributions(count: number): string {
  return counted(count, 'contribution', 'contributions');
}

/** "Show all 40 stamps", past the first. */
export function showAll(count: number): string {
  return `Show all ${exactNumber(count)} stamps`;
}

/** NFR-UX-04: the passport in a sentence. */
export function passportSummary(count: number): string {
  return `${counted(count, 'stamp', 'stamps')}, the earliest first.`;
}

// Publishing it (FR-PROF-09), and its card (FR-SHARE-23).

export const PUBLISH = 'Publish your profile';
export const PUBLISH_HELP =
  'Anyone with its link then sees what this page shows of your public activity, and nothing ' +
  'private, with a card for link previews. It is listed nowhere and not indexed by search ' +
  'engines. It stays up to date as you open this page, until you stop publishing it.';
export const PUBLIC_ONLY =
  'Your published profile shows your public activity alone, whatever this page counts.';
export const PUBLISHED_LINK = 'Link to your profile';
export const UPDATE_NOW = 'Update now';
export const PUBLISHED = 'Profile published';
export const UPDATED = 'Profile updated';
export const UNPUBLISHED = 'Profile no longer published';
export const PUBLISH_FAILED = "BuhTig couldn't publish your profile. Try again in a moment.";
export const UNPUBLISH_FAILED =
  "BuhTig couldn't stop publishing your profile. Try again in a moment.";
export const NO_PUBLISHING =
  'This BuhTig is private, so no profile is published, and only you see yours.';

/** Since when the profile is published, and as of when it is. */
export function publishedSince(since: Date, asOfTime: Date): string {
  return `Published since ${exactDay(since)}. ${asOf(asOfTime)}.`;
}

export const YOUR_CARD = 'Your card';
export const CARD_HELP = 'Its card, as link previews of your published profile show it.';
export const CARD_MISSING = "BuhTig couldn't draw your card. Try again in a moment.";

/** The line that a post of a published profile says before its link. */
export function postLine(year: Year): string {
  return `My last 52 weeks on GitHub: ${counted(year.totals.contributions, 'contribution', 'contributions')}, ${counted(year.stamps.length, 'repository', 'repositories')} stamped.`;
}

/**
 * FR-SHARE-23: what a profile's card shows, in words, as the card's alternative text says it,
 * such as "Profile card of mona on GitHub, 14 Dec 2025 – 9 Dec 2026, the last 52 weeks: 361
 * contributions, in 52 of the weeks. Longest streak: 52 weeks. 4 pull requests. 6 reviews. 4
 * public repositories contributed to."
 */
export function profileAlt(year: Year): string {
  const from = cardDay.format(new Date(year.from));
  const to = cardDay.format(new Date(year.to));
  let alt =
    `Profile card of ${year.login} on GitHub, ${from} – ${to}, the last 52 weeks: ` +
    `${counted(year.totals.contributions, 'contribution', 'contributions')}, in ` +
    `${exactNumber(year.totals.weeks)} of the weeks.`;
  if (year.longest_run) {
    alt += ` ${LONGEST_STREAK}: ${counted(year.longest_run.weeks, 'week', 'weeks')}.`;
  }
  return (
    `${alt} ${counted(year.totals.pulls, 'pull request', 'pull requests')}. ` +
    `${counted(year.totals.reviews, 'review', 'reviews')}. ` +
    `${counted(year.stamps.length, 'public repository contributed to', 'public repositories contributed to')}.`
  );
}

/** The card's alternative text while the page counts private work, which the card does not. */
export function publicCardAlt(login: string): string {
  return `Profile card of ${login} on GitHub, of public activity alone.`;
}

// A published profile's page (FR-PROF-10).

export const NOT_PUBLISHED = 'No profile here';
export const NOT_PUBLISHED_TEXT =
  'No one publishes a profile at this address. Its owner may have stopped publishing it.';
export const MAKE_YOUR_OWN = 'See your own profile';
export const PUBLISHED_NOTE = 'Public activity alone, as its owner published it.';
