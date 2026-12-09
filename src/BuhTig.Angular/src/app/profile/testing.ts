// What the profile's specs share. Nothing in the app imports it, so none of it is built into it.

import { Year } from './client';

/** A year as the server tells it: Mona's, of public activity. */
export function year(changes: Partial<Year> = {}): Year {
  return {
    login: 'mona',
    from: '2025-12-14T00:00:00.000Z',
    to: '2026-12-09T12:00:00.000Z',
    weeks: [...Array<number>(51).fill(7), 4],
    longest_run: { weeks: 52, from: '2025-12-14', to: '2026-12-06' },
    totals: {
      contributions: 361,
      weeks: 52,
      commits: 270,
      pulls: 4,
      merged: 2,
      merged_of: 3,
      reviews: 6,
      issues: 8,
      releases: 2,
      more_releases: false,
      repositories: 4,
      owned: 3,
    },
    languages: [
      { name: 'Rust', commits: 200 },
      { name: '<b>Go</b>', commits: 30 },
    ],
    other_languages: 0,
    owned: [
      { name: 'mona/widget', language: 'Rust', stars: 812 },
      { name: 'Mona/notes', language: null, stars: 1 },
    ],
    contributed: [
      { name: 'octo/engine', language: 'Go', commits: 30, pulls: 4, reviews: 0, issues: 5 },
    ],
    releases: [
      { repository: 'mona/widget', tag: 'v2.0.0', published_at: '2026-11-01T00:00:00.000Z' },
    ],
    stamps: [
      { name: 'mona/widget', language: 'Rust', first: '2025-12-15', contributions: 206, own: true },
      { name: 'octo/engine', language: 'Go', first: '2026-04-20', contributions: 39, own: false },
      { name: 'octo/docs', language: null, first: null, contributions: 3, own: false },
    ],
    ...changes,
  };
}
