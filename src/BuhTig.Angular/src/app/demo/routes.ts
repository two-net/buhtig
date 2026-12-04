import { Routes, UrlMatcher, UrlSegment } from '@angular/router';
import { SAMPLE_DATA } from '../dashboard/links';
import { Resources } from '../dashboard/resources';
import { organizationMatcher, repositoryMatcher } from '../dashboard/tabs';
import { organizationTitle, repositoryTitle } from '../dashboard/titles';
import { TITLES } from '../messages';
import { DemoResources } from './resources';
import { SAMPLE_ORGANIZATION, isSampleOrganization, isSampleRepository } from './world';

/**
 * The demo (FR-DEMO-02): the dashboards and their tabs, below `/-/demo`, at the paths that they
 * have of GitHub's, such as `/-/demo/orgs/acme/repositories`, on sample data that they read in
 * place of what BuhTig reads of GitHub. Only the sample's names are dashboards there: any other is
 * not a page, rather than one that GitHub does not find, as the demo asks GitHub of none.
 */
export const DEMO_ROUTES: Routes = [
  {
    path: '',
    providers: [
      { provide: Resources, useClass: DemoResources },
      { provide: SAMPLE_DATA, useValue: true },
    ],
    children: [
      { path: '', pathMatch: 'full', redirectTo: SAMPLE_ORGANIZATION },
      {
        matcher: sample(organizationMatcher, ({ org }) => isSampleOrganization(org.path)),
        loadComponent: () =>
          import('../dashboard/organization').then((module) => module.OrganizationDashboard),
        title: organizationTitle(true),
      },
      {
        matcher: sample(repositoryMatcher, ({ owner, repo }) =>
          isSampleRepository(owner.path, repo.path),
        ),
        loadComponent: () =>
          import('../dashboard/repository').then((module) => module.RepositoryDashboard),
        title: repositoryTitle(true),
      },
      {
        path: '**',
        loadComponent: () => import('../not-found/not-found').then((module) => module.NotFound),
        title: TITLES.notFound,
      },
    ],
  },
];

/** What `matcher` matches, of the sample's names alone, as `isSample` tells of its parameters. */
function sample(
  matcher: UrlMatcher,
  isSample: (params: Record<string, UrlSegment>) => boolean,
): UrlMatcher {
  return (segments, group, route) => {
    const match = matcher(segments, group, route);
    return match && isSample(match.posParams ?? {}) ? match : null;
  };
}
