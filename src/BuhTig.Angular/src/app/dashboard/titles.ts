import { ActivatedRouteSnapshot } from '@angular/router';
import { dashboardTitle } from '../messages';
import { ORGANIZATION_TABS, REPOSITORY_TABS } from './tabs';

/**
 * The title of a repository's dashboard: "{owner}/{repo} · BuhTig", after the tab's name unless
 * it is the overview, such as "Issues · owner/repo · BuhTig" (UI-04), with the names as GitHub
 * spells them once the dashboard has moved to its canonical URL (FR-NAV-04). One of `sample`
 * data says so, such as "Issues · acme/rocket · Sample data · BuhTig" (FR-DEMO-04).
 */
export function repositoryTitle(sample = false) {
  return (route: ActivatedRouteSnapshot): string => {
    const params = route.paramMap;
    const tab = REPOSITORY_TABS.find(({ tab }) => tab === params.get('tab'));
    return dashboardTitle(`${params.get('owner')}/${params.get('repo')}`, tab?.label, sample);
  };
}

/**
 * The title of an organization's dashboard: "{org} · BuhTig", after the tab's name unless it is
 * the overview (UI-04). One of `sample` data says so, as a repository's does (FR-DEMO-04).
 */
export function organizationTitle(sample = false) {
  return (route: ActivatedRouteSnapshot): string => {
    const params = route.paramMap;
    const tab = ORGANIZATION_TABS.find(({ tab }) => tab === params.get('tab'));
    return dashboardTitle(params.get('org') ?? '', tab?.label, sample);
  };
}
