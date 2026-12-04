import { InjectionToken, inject } from '@angular/core';
import { Crumb } from '../header/header';
import { SAMPLE_DATA_LABEL } from '../messages';
import {
  DEMO_PATH,
  OrganizationTab,
  RepositoryTab,
  organizationTabPath,
  repositoryTabPath,
} from './tabs';

/**
 * Whether the dashboards show sample data, made up in the browser, as the demo's do
 * (FR-DEMO-02), rather than what BuhTig reads of GitHub. The demo's routes provide it.
 */
export const SAMPLE_DATA = new InjectionToken<boolean>('SAMPLE_DATA', {
  providedIn: 'root',
  factory: () => false,
});

/** Where a dashboard's links lead: to dashboards of its own kind, of GitHub's or the demo's. */
export interface DashboardLinks {
  /** Whether the dashboard shows sample data (FR-DEMO-02). */
  readonly sample: boolean;
  /** The URL of the dashboard's page at `path`, a dashboard's path such as `/owner/repo`. */
  at(path: string): string;
  /** The URL of the repository `name`'s `tab`, such as `/owner/repo/issues`. */
  repository(name: string, tab?: RepositoryTab): string;
  /** The URL of the organization `org`'s `tab`, such as `/orgs/org/people`. */
  organization(org: string, tab?: OrganizationTab): string;
  /** The breadcrumbs that come before the dashboard's own: the demo's, in the demo. */
  readonly crumbs: Crumb[];
}

/**
 * Where the links of a dashboard lead, as of the dashboards of the demo, which stay within it
 * (FR-DEMO-02), or else of GitHub's. Called where `inject` works, as in a constructor.
 */
export function dashboardLinks(): DashboardLinks {
  const sample = inject(SAMPLE_DATA);
  const base = sample ? DEMO_PATH : '';
  return {
    sample,
    at: (path) => base + path,
    repository: (name, tab = 'overview') => base + repositoryTabPath(name, tab),
    organization: (org, tab = 'overview') => base + organizationTabPath(org, tab),
    crumbs: sample ? [{ label: SAMPLE_DATA_LABEL, link: DEMO_PATH }] : [],
  };
}
