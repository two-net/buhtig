// What a personality says (§4.22), kept apart from its logic so that it can be translated
// (NFR-UX-07), in the words of the archetype card (`src/BuhTig/src/card/archetype.rs`). Each
// archetype and score names the figure it comes from, so that it can be checked (FR-ARCH-03), and
// none names an account (FR-ARCH-04).

import { exactNumber } from '../format/format';
import {
  ORGANIZATION_ARCHETYPES,
  OrganizationArchetype,
  Personality,
  REPOSITORY_ARCHETYPES,
  RepositoryArchetype,
  Score,
  organizationNumber,
  percentOf,
  repositoryNumber,
  scorePercent,
} from './archetypes';
import type { EmblemName } from './emblem';

/** FR-ARCH-01: the section's heading, and that it is for fun beside it. */
export const PERSONALITY = 'Personality';
export const FOR_FUN_LABEL = 'For fun';
/** FR-ARCH-01: that it is for fun, and no measure of the project. */
export const FOR_FUN = 'For fun, not a measure of quality';
/** Before the other archetypes that hold. */
export const ALSO = 'Also:';

/** FR-SHARE-20: the archetype card, as Share offers it beside the dashboard's own. */
export const ARCHETYPE_CARD = 'Archetype';

/** FR-SHARE-20: an archetype that has no card, as when what it reads is no longer fresh. */
export const NO_ARCHETYPE_CARD =
  'No archetype card of this dashboard right now. Cards show only public data that BuhTig ' +
  'fetched lately without a personal access token, and private instances have none. Try again ' +
  'once its Overview has loaded.';

/** The archetype's place among those that its kind of resource may have, such as "No. 7 of 11". */
export function numberText(number: number, of: number): string {
  return `No. ${number} of ${of}`;
}

/** What The Free Spirit says, which names no figure. */
const NO_FIGURE = 'No one figure stands out';

const REPOSITORY_NAMES: Record<RepositoryArchetype['kind'], string> = {
  'open-source-hero': 'The Open Source Hero',
  shipmaster: 'The Shipmaster',
  'night-owl': 'The Night Owl',
  'weekend-warrior': 'The Weekend Warrior',
  polyglot: 'The Polyglot',
  'lone-wolf': 'The Lone Wolf',
  machine: 'The Machine',
  'bug-hunter': 'The Bug Hunter',
  reviewer: 'The Reviewer',
  guardian: 'The Guardian',
  'free-spirit': 'The Free Spirit',
};

const ORGANIZATION_NAMES: Record<OrganizationArchetype['kind'], string> = {
  explorer: 'The Explorer',
  hive: 'The Hive',
  polyglot: 'The Polyglot',
  specialist: 'The Specialist',
  forge: 'The Forge',
  lighthouse: 'The Lighthouse',
  library: 'The Library',
  guardian: 'The Guardian',
  'free-spirit': 'The Free Spirit',
};

/** Each archetype's emblem, BuhTig's own art, as its card draws it (CON-10). */
const REPOSITORY_EMBLEMS: Record<RepositoryArchetype['kind'], EmblemName> = {
  'open-source-hero': 'hero',
  shipmaster: 'anchor',
  'night-owl': 'moon',
  'weekend-warrior': 'sun',
  polyglot: 'globe',
  'lone-wolf': 'peak',
  machine: 'gear',
  'bug-hunter': 'magnifier',
  reviewer: 'check',
  guardian: 'shield',
  'free-spirit': 'wind',
};

const ORGANIZATION_EMBLEMS: Record<OrganizationArchetype['kind'], EmblemName> = {
  explorer: 'compass',
  hive: 'hive',
  polyglot: 'globe',
  specialist: 'target',
  forge: 'anvil',
  lighthouse: 'lighthouse',
  library: 'books',
  guardian: 'shield',
  'free-spirit': 'wind',
};

/** `count` of `one` or `many`, such as "1 star" or "1,234 stars". */
function counted(count: number, one: string, many: string): string {
  return count === 1 ? `1 ${one}` : `${exactNumber(count)} ${many}`;
}

/** The figure that a repository's archetype comes from, in words. */
export function repositoryLine(archetype: RepositoryArchetype): string {
  switch (archetype.kind) {
    case 'open-source-hero':
      return counted(archetype.contributors, 'contributor', 'contributors');
    case 'shipmaster':
      return `${exactNumber(archetype.releases)}${archetype.more ? '+' : ''} releases in the last 52 weeks`;
    case 'night-owl':
      return `${percentOf(archetype.night, archetype.commits)}% of its commits made from 22:00 to 06:00, in committers' local time`;
    case 'weekend-warrior':
      return `${percentOf(archetype.weekend, archetype.commits)}% of its commits in the last 52 weeks made on a Saturday or a Sunday`;
    case 'polyglot':
      return `${exactNumber(archetype.languages)} languages with 5% or more of its code each`;
    case 'lone-wolf':
      return `${percentOf(archetype.top, archetype.commits)}% of its commits made by one contributor`;
    case 'machine':
      return `Commits in ${exactNumber(archetype.weeks)} of the last 52 weeks`;
    case 'bug-hunter':
      return `${percentOf(archetype.closed, archetype.issues)}% of its issues closed, ${exactNumber(archetype.closed)} of ${exactNumber(archetype.issues)}`;
    case 'reviewer':
      return `${percentOf(archetype.merged, archetype.closed)}% of its closed pull requests merged, ${exactNumber(archetype.merged)} of ${exactNumber(archetype.closed)}`;
    case 'guardian':
      return `Created ${counted(archetype.years, 'year', 'years')} ago, and pushed to in the last 30 days`;
    case 'free-spirit':
      return NO_FIGURE;
  }
}

/** The figure that an organization's archetype comes from, in words. */
export function organizationLine(archetype: OrganizationArchetype): string {
  switch (archetype.kind) {
    case 'explorer':
      return `${counted(archetype.created, 'repository', 'repositories')} created in the last 52 weeks`;
    case 'hive':
      return `${exactNumber(archetype.pushed)} of its ${exactNumber(archetype.repositories)} repositories pushed to in the last 30 days`;
    case 'polyglot':
      return `Its ${exactNumber(archetype.repositories)} repositories are written mostly in ${exactNumber(archetype.languages)} languages`;
    case 'specialist':
      return `${exactNumber(archetype.count)} of its ${exactNumber(archetype.repositories)} repositories are written mostly in ${archetype.language}`;
    case 'forge':
      return `${counted(archetype.forks, 'fork', 'forks')} across its repositories`;
    case 'lighthouse':
      return `${counted(archetype.stars, 'star', 'stars')} across its repositories`;
    case 'library':
      return archetype.truncated
        ? `${exactNumber(archetype.repositories)}+ repositories`
        : counted(archetype.repositories, 'repository', 'repositories');
    case 'guardian':
      return `Created ${counted(archetype.years, 'year', 'years')} ago, with a repository pushed to in the last 30 days`;
    case 'free-spirit':
      return NO_FIGURE;
  }
}

const SCORE_LABELS: Record<Score['kind'], string> = {
  consistency: 'Consistency',
  collaboration: 'Collaboration',
  upkeep: 'Upkeep',
  activity: 'Activity',
  focus: 'Focus',
};

/** The figure that a score comes from, in words. None names an account. */
export function scoreFigure(score: Score): string {
  switch (score.kind) {
    case 'consistency':
      return `${exactNumber(score.weeks)} of the last ${exactNumber(score.of)} weeks with commits`;
    case 'collaboration':
      return `${exactNumber(score.others)} of ${exactNumber(score.commits)} commits by others than the top contributor${score.whole ? '' : ', of its top 10'}`;
    case 'upkeep':
      return `${exactNumber(score.closed)} of ${exactNumber(score.issues)} issues closed`;
    case 'activity':
      return `${exactNumber(score.pushed)} of ${exactNumber(score.repositories)} repositories pushed to in the last 30 days`;
    case 'focus':
      return `${exactNumber(score.count)} of ${exactNumber(score.repositories)} repositories mostly in ${score.language}`;
  }
}

/** A personality as the section and Share tell it, whatever its resource, in words. */
export interface Told {
  name: string;
  number: string;
  line: string;
  emblem: EmblemName;
  /** The names of the other archetypes that hold. */
  also: string[];
  scores: { label: string; percent: number; figure: string }[];
}

/** A repository's personality, in words. */
export function toldRepository(personality: Personality<RepositoryArchetype>): Told {
  const { archetype, also, scores } = personality;
  return {
    name: REPOSITORY_NAMES[archetype.kind],
    number: numberText(repositoryNumber(archetype), REPOSITORY_ARCHETYPES),
    line: repositoryLine(archetype),
    emblem: REPOSITORY_EMBLEMS[archetype.kind],
    also: also.map((other) => REPOSITORY_NAMES[other.kind]),
    scores: toldScores(scores),
  };
}

/** An organization's personality, in words. */
export function toldOrganization(personality: Personality<OrganizationArchetype>): Told {
  const { archetype, also, scores } = personality;
  return {
    name: ORGANIZATION_NAMES[archetype.kind],
    number: numberText(organizationNumber(archetype), ORGANIZATION_ARCHETYPES),
    line: organizationLine(archetype),
    emblem: ORGANIZATION_EMBLEMS[archetype.kind],
    also: also.map((other) => ORGANIZATION_NAMES[other.kind]),
    scores: toldScores(scores),
  };
}

function toldScores(scores: Score[]): Told['scores'] {
  return scores.map((score) => ({
    label: SCORE_LABELS[score.kind],
    percent: scorePercent(score),
    figure: scoreFigure(score),
  }));
}

/** The other archetypes that hold, after "Also:". */
export function alsoText(also: string[]): string {
  return `${ALSO} ${also.join(', ')}`;
}

/** What assistive technology says of a score's meter, such as "79%, 41 of the last 52 weeks…". */
export function meterText(score: Told['scores'][number]): string {
  return `${score.percent}%, ${score.figure}`;
}

/**
 * FR-SHARE-05: what the archetype card of `of`, such as "repository acme/rocket", shows, in words,
 * as the card's own title says it.
 */
export function archetypeAlt(of: string, told: Told): string {
  let alt =
    `Personality card of the GitHub ${of}, for fun, not a measure of quality: ` +
    `${told.name}, ${told.number}. ${told.line}.`;
  if (told.also.length > 0) {
    alt += ` Also ${listed(told.also)}.`;
  }
  for (const score of told.scores) {
    alt += ` ${score.label} ${score.percent}%, ${score.figure}.`;
  }
  return alt;
}

/**
 * FR-SHARE-20: the line that a post of the archetype card begins with, such as "acme/rocket is The
 * Machine: commits in 50 of the last 52 weeks".
 */
export function archetypePostLine(name: string, told: Told): string {
  // Its first word lowered, unless it is a name or a number.
  const line = /^[A-Z][a-z]/.test(told.line)
    ? told.line[0].toLowerCase() + told.line.slice(1)
    : told.line;
  return `${name} is ${told.name}: ${line}`;
}

/** `names` as a list in words, such as "A, B and C", as the card's title lists them. */
export function listed(names: string[]): string {
  return names.length > 1
    ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
    : names.join('');
}
