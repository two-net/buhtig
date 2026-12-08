import { ActivatedRouteSnapshot } from '@angular/router';
import { YEAR_IN_REVIEW, dashboardTitle } from '../messages';
import { ORGANIZATION_TABS, REPOSITORY_TABS, TabInfo } from './tabs';

/**
 * The name of the page `tab` of a dashboard whose tabs are `tabs`: its tab's label, or the year in
 * review of its Highlights (FR-HIGH-10), which no tab shows.
 */
function pageLabel<T extends string>(tabs: TabInfo<T>[], tab: string | null): string | undefined {
  return tab === 'review' ? YEAR_IN_REVIEW : tabs.find((info) => info.tab === tab)?.label;
}

/**
 * The title of a repository's dashboard: "{owner}/{repo} · BuhTig", after the tab's name unless
 * it is the overview, such as "Issues · owner/repo · BuhTig" or "Year in review · owner/repo ·
 * BuhTig" (UI-04), with the names as GitHub spells them once the dashboard has moved to its
 * canonical URL (FR-NAV-04). One of `sample`
 * data says so, such as "Issues · acme/rocket · Sample data · BuhTig" (FR-DEMO-04).
 */
export function repositoryTitle(sample = false) {
  return (route: ActivatedRouteSnapshot): string => {
    const params = route.paramMap;
    const label = pageLabel(REPOSITORY_TABS, params.get('tab'));
    return dashboardTitle(`${params.get('owner')}/${params.get('repo')}`, label, sample);
  };
}

/**
 * The title of an organization's dashboard: "{org} · BuhTig", after the tab's name unless it is
 * the overview (UI-04). One of `sample` data says so, as a repository's does (FR-DEMO-04).
 */
export function organizationTitle(sample = false) {
  return (route: ActivatedRouteSnapshot): string => {
    const params = route.paramMap;
    const label = pageLabel(ORGANIZATION_TABS, params.get('tab'));
    return dashboardTitle(params.get('org') ?? '', label, sample);
  };
}
