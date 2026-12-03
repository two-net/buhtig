/**
 * One line's worth about a repository or an organization, from what the shared cache holds of
 * it, as the server picks it (FR-PLAY-03). The browser words it (NFR-UX-07).
 */
export type Insight =
  /** The share of its commits made from 22:00 to 06:00, in each committer's local time. */
  | { kind: 'night'; share: number }
  /** The share of its commits in the past year made on a Saturday or a Sunday. */
  | { kind: 'weekend'; share: number }
  /** The share of its commits in the past year made on its busiest day, Sunday `0`. */
  | { kind: 'weekday'; day: number; share: number }
  /** The week of the past year with the most commits, from its Sunday at midnight UTC. */
  | { kind: 'busiest_week'; week: Date; commits: number }
  /** The share of an organization's repositories whose primary language is `language`. */
  | { kind: 'language'; language: string; share: number };

const share = (value: unknown): value is number =>
  typeof value === 'number' && value >= 0 && value <= 1;

/** What the server answered as an insight, if it is one. */
export function insightOf(value: unknown): Insight | undefined {
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }
  const answer = value as Record<string, unknown>;
  switch (answer['kind']) {
    case 'night':
    case 'weekend':
      return share(answer['share']) ? { kind: answer['kind'], share: answer['share'] } : undefined;
    case 'weekday': {
      const day = answer['day'];
      return share(answer['share']) &&
        Number.isInteger(day) &&
        (day as number) >= 0 &&
        (day as number) < 7
        ? { kind: 'weekday', day: day as number, share: answer['share'] }
        : undefined;
    }
    case 'busiest_week': {
      const week = typeof answer['week'] === 'string' ? new Date(answer['week']) : undefined;
      const commits = answer['commits'];
      return week &&
        !Number.isNaN(week.getTime()) &&
        Number.isInteger(commits) &&
        (commits as number) > 0
        ? { kind: 'busiest_week', week, commits: commits as number }
        : undefined;
    }
    case 'language': {
      const language = answer['language'];
      return share(answer['share']) && typeof language === 'string' && language !== ''
        ? { kind: 'language', language, share: answer['share'] }
        : undefined;
    }
    default:
      return undefined;
  }
}
