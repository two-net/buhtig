// What a Developer DNA says (§4.24), kept apart from its logic so that it can be translated
// (NFR-UX-07), in the words of its card (`src/BuhTig/src/card/dna.rs`), which its alternative
// text repeats word for word. Each archetype and score names the figure it comes from, so that it
// can be checked, and none names a repository or an account but the user's own.

import { hourOfWeek } from '../chart/messages';
import { exactDay, exactNumber, weekDate } from '../format/format';
import type { EmblemName } from '../personality/emblem';
import { Told, listed, numberText } from '../personality/messages';
import { percentOf } from '../personality/archetypes';
import { Archetype, Dna, Frame, Layout, Score } from './client';

/** FR-DNA-01: what it is called, as the page's heading and the card's top say. */
export const DNA = 'Developer DNA';
/** FR-DNA-01: that it is for fun, and no assessment of the developer. */
export const FOR_FUN = 'For fun, not an assessment of skill';
/** That a DNA counts private contributions (FR-DNA-04), as its card says too. */
export const INCLUDES_PRIVATE = 'Includes private contributions';

/** FR-DNA-01: what the page is, below its heading. */
export const INTRO =
  'Who you are on GitHub, as your own activity in the last 52 weeks tells it: an archetype from ' +
  'a set of 13, and a few scores, each with the figure it comes from. Only you see it, unless ' +
  'you share its card.';

/** FR-DNA-01: what a visitor is asked, as a DNA is only ever a signed-in user's own. */
export const SIGN_IN_TO_SEE = 'Sign in to see your Developer DNA';
export const SIGN_IN_FIRST =
  'A Developer DNA is made from your own activity on GitHub, for you alone, and for those you ' +
  'share its card with.';

/** The section of the archetype and its scores. */
export const ARCHETYPE = 'Your archetype';

/** What the page says while the DNA loads, and when it fails. */
export const LOADING = 'Reading your activity on GitHub…';
export const FAILED = "BuhTig couldn't read your activity on GitHub. Try again in a moment.";
export const HELD = 'GitHub is limiting how fast BuhTig may ask. Try again in a few minutes.';
export const UNAVAILABLE = "BuhTig can't reach its database right now. Try again in a moment.";
export const TRY_AGAIN = 'Try again';

/** Count of `count`, such as "1 star" or "1,204 stars", as the card counts. */
function counted(count: number, one: string, many: string): string {
  return count === 1 ? `1 ${one}` : `${exactNumber(count)} ${many}`;
}

/** Each archetype's name (Table 4-10). */
const NAMES: Record<Archetype['kind'], string> = {
  architect: 'The Architect',
  shipmaster: 'The Shipmaster',
  reviewer: 'The Reviewer',
  'open-source-hero': 'The Open Source Hero',
  'bug-hunter': 'The Bug Hunter',
  'night-owl': 'The Night Owl',
  polyglot: 'The Polyglot',
  'weekend-warrior': 'The Weekend Warrior',
  machine: 'The Machine',
  explorer: 'The Explorer',
  guardian: 'The Guardian',
  'lone-wolf': 'The Lone Wolf',
  'free-spirit': 'The Free Spirit',
};

/** Each archetype's emblem, BuhTig's own art, as its card draws it (CON-10). */
const EMBLEMS: Record<Archetype['kind'], EmblemName> = {
  architect: 'architect',
  shipmaster: 'anchor',
  reviewer: 'check',
  'open-source-hero': 'hero',
  'bug-hunter': 'magnifier',
  'night-owl': 'moon',
  polyglot: 'globe',
  'weekend-warrior': 'sun',
  machine: 'gear',
  explorer: 'compass',
  guardian: 'shield',
  'lone-wolf': 'peak',
  'free-spirit': 'wind',
};

/** An archetype, by its name. */
export function archetypeName(archetype: Archetype): string {
  return NAMES[archetype.kind];
}

/**
 * The figure that an archetype comes from, in words, such as "Contributions in 50 of the last 52
 * weeks".
 */
export function dnaLine(archetype: Archetype): string {
  switch (archetype.kind) {
    case 'architect':
      return `${counted(archetype.stars, 'star', 'stars')} on a repository of their own, and ${counted(archetype.commits, 'commit', 'commits')} to their own repositories`;
    case 'shipmaster':
      return `${exactNumber(archetype.releases)}${archetype.more ? '+' : ''} releases published in the last 52 weeks`;
    case 'reviewer':
      return `${exactNumber(archetype.reviews)} pull requests reviewed, and ${exactNumber(archetype.pulls)} opened`;
    case 'open-source-hero':
      return `${percentOf(archetype.others, archetype.work)}% of commits, pull requests and reviews in others' public repositories, ${exactNumber(archetype.others)} of ${exactNumber(archetype.work)}`;
    case 'bug-hunter':
      return `${counted(archetype.issues, 'issue opened', 'issues opened')}, and ${counted(archetype.fixes, 'pull request', 'pull requests')} that closed issues`;
    case 'night-owl':
      return `${percentOf(archetype.night, archetype.pushes)}% of pushes in the last 90 days made from 22:00 to 06:00, local time`;
    case 'polyglot':
      return `${exactNumber(archetype.languages)} languages with 5% or more of commits each`;
    case 'weekend-warrior':
      return `${percentOf(archetype.weekend, archetype.contributions)}% of contributions in the last 52 weeks made on a Saturday or a Sunday`;
    case 'machine':
      return `Contributions in ${exactNumber(archetype.weeks)} of the last ${exactNumber(archetype.of)} weeks`;
    case 'explorer':
      return `Contributions to ${counted(archetype.repositories, 'repository', 'repositories')} in the last 52 weeks`;
    case 'guardian':
      return `A repository of their own created ${counted(archetype.years, 'year', 'years')} ago, pushed to in the last 30 days`;
    case 'lone-wolf':
      return `${percentOf(archetype.own, archetype.work)}% of commits, pull requests and reviews in their own repositories, ${exactNumber(archetype.own)} of ${exactNumber(archetype.work)}`;
    case 'free-spirit':
      return 'No one figure stands out';
  }
}

/** What each score is of (Table 4-11). */
const SCORE_LABELS: Record<Score['kind'], string> = {
  consistency: 'Consistency',
  exploration: 'Exploration',
  collaboration: 'Collaboration',
};

/**
 * The figure that a score comes from, in words, such as "46 of the last 52 weeks with
 * contributions".
 */
export function scoreFigure(score: Score): string {
  switch (score.kind) {
    case 'consistency':
      return `${exactNumber(score.weeks)} of the last ${exactNumber(score.of)} weeks with contributions`;
    case 'exploration':
      return `${exactNumber(score.others)} of ${exactNumber(score.commits)} commits outside the busiest repository`;
    case 'collaboration':
      return `${exactNumber(score.others)} of ${exactNumber(score.work)} commits, pull requests and reviews in others' repositories`;
  }
}

/** A DNA, in words, as the Personality section tells it. */
export function toldDna(dna: Dna): Told {
  const { archetype, also, scores } = dna;
  return {
    name: archetypeName(archetype),
    number: numberText(archetype.number, dna.of),
    line: dnaLine(archetype),
    emblem: EMBLEMS[archetype.kind],
    also: also.map(archetypeName),
    scores: scores.map((score) => ({
      label: SCORE_LABELS[score.kind],
      percent: score.percent,
      figure: scoreFigure(score),
    })),
  };
}

/**
 * FR-SHARE-22: what the card of `login`'s DNA shows, in words, as the card itself says it, such as
 * "Developer DNA card of mona on GitHub, for fun, not an assessment of skill: The Night Owl, No. 6
 * of 13. 40% of pushes … . Also The Machine. Consistency 88%, 46 of the last 52 weeks with
 * contributions."
 */
export function dnaAlt(login: string, dna: Dna, includesPrivate: boolean): string {
  const told = toldDna(dna);
  let alt =
    `Developer DNA card of ${login} on GitHub, for fun, not an assessment of skill: ` +
    `${told.name}, ${told.number}. ${told.line}.`;
  if (told.also.length > 0) {
    alt += ` Also ${listed(told.also)}.`;
  }
  for (const score of told.scores) {
    alt += ` ${score.label} ${score.percent}%, ${score.figure}.`;
  }
  if (includesPrivate) {
    alt += ` ${INCLUDES_PRIVATE}.`;
  }
  return alt;
}

/**
 * FR-SHARE-22: the line that a post of a shared card begins with, such as "My Developer DNA: The
 * Machine, contributions in 50 of the last 52 weeks".
 */
export function dnaPostLine(dna: Dna): string {
  const told = toldDna(dna);
  // Its first word lowered, unless it is a name or a number.
  const line = /^[A-Z][a-z]/.test(told.line)
    ? told.line[0].toLowerCase() + told.line.slice(1)
    : told.line;
  return `My ${DNA}: ${told.name}, ${line}`;
}

// The opt-in to count private contributions (FR-DNA-04).

export const PRIVATE_WORK = 'Include private contributions';
export const PRIVATE_HELP =
  'Read with your personal access token, which GitHub tells of private contributions only with ' +
  'the read:user scope. Off, your DNA is of public activity alone.';
export const PRIVATE_WARNING =
  'A card that you share then shows figures of your private work, though never the names of its ' +
  'repositories.';
export const TOKEN_REJECTED =
  'GitHub rejected your personal access token, so your DNA shows public activity alone. ' +
  'Replace the token in Settings to include private contributions.';
export const TOKEN_NONE =
  'BuhTig has no working personal access token of yours, so your DNA shows public activity alone.';

// What the page says of what its DNA comes from.

/** FR-DNA-04: private contributions that GitHub counted, but that the DNA leaves out. */
export function restrictedText(count: number, includesPrivate: boolean): string {
  const contributions = counted(count, 'contribution', 'contributions');
  return includesPrivate
    ? `GitHub kept ${contributions} to private repositories from your token. A classic token ` +
        'with the read:user scope lets it tell of them.'
    : `${contributions} to private repositories ${count === 1 ? 'is' : 'are'} left out, as your ` +
        'DNA is of public activity.';
}
export const PARTIAL = 'GitHub left some of your activity out, so some figures may be lower.';

/** The figures, as stat cards. */
export const TOTALS = 'In the last 52 weeks';
export const TOTAL_LABELS = {
  contributions: 'Contributions',
  commits: 'Commits',
  pulls: 'Pull requests',
  reviews: 'Reviews',
  issues: 'Issues',
  repositories: 'Repositories',
} as const;
export const RELEASES = 'Releases';
/** Releases, with a + if there were more than BuhTig counted. */
export function releasesText(releases: number, more: boolean): string {
  return `${exactNumber(releases)}${more ? '+' : ''}`;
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

/** The hours of pushes, as a punch card (OI-11). */
export const WHEN_YOU_PUSH = 'When you push';
export function pushesNote(zone: string): string {
  return `Pushes in the last 90 days, in your time zone, ${zone}`;
}
export const NO_PUSHES = 'No pushes in the last 90 days.';
export const HOURS_UNKNOWN = "GitHub didn't tell BuhTig when you pushed.";
export const HOURS_HEADERS = ['Hour of the week', 'Pushes'] as const;
export function pushesUnit(count: number): string {
  return count === 1 ? 'push' : 'pushes';
}
/** NFR-UX-04: the punch card in a sentence. */
export function pushesSummary(pushes: number, day: number, hour: number): string {
  return `${counted(pushes, 'push', 'pushes')} in the last 90 days, the most on ${hourOfWeek(day, hour)}.`;
}

/** A time zone `offset` minutes ahead of UTC, such as "UTC", "UTC+7" or "UTC−5:30". */
export function zoneText(offset: number): string {
  if (offset === 0) {
    return 'UTC';
  }
  const minutes = Math.abs(offset);
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return `UTC${offset > 0 ? '+' : '−'}${hours}${rest ? `:${String(rest).padStart(2, '0')}` : ''}`;
}

/** As of when the DNA is, such as "As of Dec 9, 2026". */
export function asOf(time: Date): string {
  return `As of ${exactDay(time)}`;
}

// The card, and sharing it (FR-SHARE-22).

export const YOUR_CARD = 'Your card';
export const CARD_HELP =
  'Download it, or share it at a link that lasts until you stop sharing it. A shared card keeps ' +
  'what it shows as of when you share it, and nothing else.';
export const FRAME = 'Frame of the card';
export const FRAMES: Record<Frame, string> = {
  classic: 'Classic',
  holo: 'Holo',
  retro: 'Retro',
  blueprint: 'Blueprint',
};
export const CARD_THEME = 'Theme of the card';
export const CARD_MODE = 'Light or dark card';
export const CARD_LAYOUT = 'Layout of the card';
export const LAYOUTS: Record<Layout, string> = { large: 'Large', card: 'Trading card' };
export const CARD_MISSING = "BuhTig couldn't draw your card. Try again in a moment.";
export const SHARE_LINK = 'Share a link';
export const SHARE_AGAIN = 'Update shared card';
export const STOP_SHARING = 'Stop sharing';
export const SHARED_LINK = 'Link to your shared card';
export function sharedSince(day: string): string {
  return `Shared as of ${day}. Sharing again keeps the link, and shows your DNA as it is then.`;
}
export const SHARED_PRIVATE =
  'Your shared card includes private contributions: those with its link see their figures, ' +
  'though never the names of their repositories.';
export const SHARED = 'Card shared';
export const SHARE_FAILED = "BuhTig couldn't share your card. Try again in a moment.";
export const STOPPED = 'Card no longer shared';
export const STOP_FAILED = "BuhTig couldn't stop sharing your card. Try again in a moment.";
export const NO_SHARING =
  'This BuhTig is private, so cards cannot be shared at a link. Download yours instead.';

// A shared card's page.

/** UI-04: the title of a shared card's page, such as "Developer DNA of mona". */
export function dnaOf(login: string): string {
  return `${DNA} of ${login}`;
}
export const MAKE_YOUR_OWN = 'Make your own Developer DNA';
export const NOT_SHARED = 'No card here';
export const NOT_SHARED_TEXT =
  'No Developer DNA card is shared at this link. Its user may have stopped sharing it.';
