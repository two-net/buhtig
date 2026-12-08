// Where the home pages invite people to look back in December (FR-HIGH-15): the year in review
// of a dashboard, or else of the demo's organization.

import {
  DEMO_ORGANIZATION,
  DEMO_PATH,
  organizationTabPath,
  repositoryTabPath,
} from '../dashboard/tabs';

/** Whether it is December where the browser is, when the home pages offer a year in review. */
export function inDecember(now: number): boolean {
  return new Date(now).getMonth() === 11;
}

/** Where the year in review of the repository or organization `name` is. */
export function reviewPath(kind: 'repository' | 'organization', name: string): string {
  return kind === 'repository'
    ? repositoryTabPath(name, 'review')
    : organizationTabPath(name, 'review');
}

/** Where the demo's year in review is, of its organization, on sample data (FR-DEMO-01). */
export const DEMO_REVIEW = DEMO_PATH + organizationTabPath(DEMO_ORGANIZATION, 'review');
