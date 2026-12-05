import { Figure, PassedFigures } from '../dashboard/resources';
import { isMilestone } from '../streaks/streaks';

// Anniversaries, milestone releases and round figures passed (FR-STRK-07 to FR-STRK-09), by the
// rules that the server's milestone card follows too (`src/BuhTig/src/milestones.rs`), so that
// what the dashboard calls out and what the card celebrates agree.

/** How many days a milestone is recent for, from its day on, as callouts and Share tell it. */
export const RECENT_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

/** A whole number of years since something was created, and the day it turned so old. */
export interface Anniversary {
  kind: 'anniversary';
  years: number;
  day: Date;
}

/** A milestone, and the day it was reached, at midnight UTC. */
export type Milestone =
  | Anniversary
  | { kind: 'release'; number: number; tag: string; day: Date }
  | { kind: 'passed'; figure: Figure; round: number; day: Date };

/** Midnight UTC of the day of `time`, in milliseconds since the epoch. */
function dayOf(time: number): number {
  const day = new Date(time);
  return Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate());
}

/** How many days the day of `now` is after `day`, in UTC: 0 on the day itself. */
export function daysSince(day: Date, now: number): number {
  return Math.round((dayOf(now) - dayOf(day.getTime())) / DAY_MS);
}

/** Whether `day` is recent as of `now`: on it, or one of the 29 days after it. */
export function isRecent(day: Date, now: number): boolean {
  const days = daysSince(day, now);
  return days >= 0 && days < RECENT_DAYS;
}

/**
 * The anniversary of what was created at `created`, if one is recent as of `now` (FR-STRK-07):
 * every whole year from the first, on the month and day it was created, in UTC, and on 1 March in
 * the years without a 29 February.
 */
export function anniversary(created: Date, now: number): Anniversary | undefined {
  const year = new Date(now).getUTCFullYear();
  for (const on of [year, year - 1]) {
    // A 29 February that the year has not rolls over to 1 March.
    const day = new Date(Date.UTC(on, created.getUTCMonth(), created.getUTCDate()));
    const years = on - created.getUTCFullYear();
    if (years >= 1 && isRecent(day, now)) {
      return { kind: 'anniversary', years, day };
    }
  }
  return undefined;
}

/** Whether `created` turns a whole number of years old on the day of `now`, in UTC. */
export function isAnniversary(created: Date | undefined, now: number): boolean {
  const turned = created && anniversary(created, now);
  return turned !== undefined && daysSince(turned.day, now) === 0;
}

/** What tells a repository's milestones, as far as its dashboard has loaded it. */
export interface RepositoryFigures {
  createdAt: Date | undefined;
  /** The round numbers its stars and forks passed. */
  stats?: { passed?: PassedFigures };
  /** The round number its contributors passed. */
  contributors?: { passed?: PassedFigures };
  /** Its latest releases, as the releases widget lists them, with their places (FR-REPO-08). */
  releases?: { releases: { tag: string; publishedAt: Date | undefined; number?: number }[] };
}

/**
 * The milestones of a repository that are recent as of `now`, the latest first (FR-STRK-07 to
 * FR-STRK-09): its anniversary, those of its latest releases that are milestones (FR-STRK-04), and
 * the round numbers that its stars, forks and contributors passed.
 */
export function repositoryMilestones(figures: RepositoryFigures, now: number): Milestone[] {
  const milestones: Milestone[] = [];
  const turned = figures.createdAt && anniversary(figures.createdAt, now);
  if (turned) {
    milestones.push(turned);
  }
  for (const release of figures.releases?.releases ?? []) {
    const { number, tag, publishedAt } = release;
    if (number !== undefined && isMilestone(number) && publishedAt) {
      const day = new Date(dayOf(publishedAt.getTime()));
      if (isRecent(day, now)) {
        milestones.push({ kind: 'release', number, tag, day });
      }
    }
  }
  milestones.push(...passed(merged(figures.stats?.passed, figures.contributors?.passed), now));
  return sorted(milestones);
}

/** What tells an organization's milestones, as far as its dashboard has loaded it. */
export interface OrganizationFigures {
  createdAt: Date | undefined;
  /** The round numbers its repositories and their stars passed. */
  stats?: { passed?: PassedFigures };
}

/**
 * The milestones of an organization that are recent as of `now`, the latest first (FR-STRK-07,
 * FR-STRK-08): its anniversary, and the round numbers that its repositories and their stars
 * passed.
 */
export function organizationMilestones(figures: OrganizationFigures, now: number): Milestone[] {
  const turned = figures.createdAt && anniversary(figures.createdAt, now);
  return sorted([...(turned ? [turned] : []), ...passed(figures.stats?.passed, now)]);
}

/**
 * Of `milestones`, the one that the milestone card celebrates (FR-SHARE-17): the latest, and of
 * those on one day, an anniversary, then a release, then the repositories, stars, forks and
 * contributors passed.
 */
export function latest(milestones: Milestone[]): Milestone | undefined {
  return sorted(milestones)[0];
}

/** The order of milestones on one day. */
function rank(milestone: Milestone): number {
  switch (milestone.kind) {
    case 'anniversary':
      return 0;
    case 'release':
      return 1;
    case 'passed':
      return 2 + FIGURES.indexOf(milestone.figure);
  }
}

/** The figures whose round numbers are milestones, in their order on one day. */
const FIGURES: Figure[] = ['repositories', 'stars', 'forks', 'contributors'];

/** `milestones`, the latest first, and on one day, in their order. */
function sorted(milestones: Milestone[]): Milestone[] {
  return [...milestones].sort((a, b) => b.day.getTime() - a.day.getTime() || rank(a) - rank(b));
}

/** The round numbers of `figures` passed, each the higher of the two where both say one. */
function merged(...figures: (PassedFigures | undefined)[]): PassedFigures {
  const all: PassedFigures = {};
  for (const passed of figures) {
    for (const figure of FIGURES) {
      const crossing = passed?.[figure];
      if (crossing && crossing.round > (all[figure]?.round ?? 0)) {
        all[figure] = crossing;
      }
    }
  }
  return all;
}

/** The round numbers of `figures` passed lately, as of `now`. */
function passed(figures: PassedFigures | undefined, now: number): Milestone[] {
  return FIGURES.flatMap((figure): Milestone[] => {
    const crossing = figures?.[figure];
    if (crossing === undefined) {
      return [];
    }
    const day = new Date(dayOf(crossing.at.getTime()));
    return isRecent(day, now) ? [{ kind: 'passed', figure, round: crossing.round, day }] : [];
  });
}
