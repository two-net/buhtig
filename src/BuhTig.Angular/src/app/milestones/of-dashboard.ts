import { Signal, computed, inject } from '@angular/core';
import { OrganizationData, RepositoryData } from '../dashboard/data';
import { Clock } from '../format/clock';
import { Load, Loader } from '../widget/load';
import { Milestone, organizationMilestones, repositoryMilestones } from './milestones';

/**
 * The recent milestones of the repository of a dashboard's `data`, the latest first, from what the
 * dashboard loads whatever its tab: its header, stat cards, contributors and releases, so that
 * they cost no request of their own. `undefined` until each of those has loaded or failed, so that
 * they are told once. Made where `inject` works, as in a field's initializer.
 */
export function repositoryMilestonesOf(data: RepositoryData): Signal<Milestone[] | undefined> {
  const clock = inject(Clock);
  const [stats, contributors, releases] = [data.stats(), data.contributors(), data.releases()];
  return computed(() => {
    const repository = data.repository();
    if (repository === undefined || [stats, contributors, releases].some(unsettled)) {
      return undefined;
    }
    return repositoryMilestones(
      {
        createdAt: repository.createdAt,
        stats: ready(stats.state()),
        contributors: ready(contributors.state()),
        releases: ready(releases.state()),
      },
      clock.now(),
    );
  });
}

/**
 * The recent milestones of the organization of a dashboard's `data`, the latest first, from its
 * header and its stat cards, as `repositoryMilestonesOf` tells a repository's.
 */
export function organizationMilestonesOf(data: OrganizationData): Signal<Milestone[] | undefined> {
  const clock = inject(Clock);
  const stats = data.stats();
  return computed(() => {
    const organization = data.organization();
    if (organization === undefined || unsettled(stats)) {
      return undefined;
    }
    return organizationMilestones(
      { createdAt: organization.createdAt, stats: ready(stats.state()) },
      clock.now(),
    );
  });
}

/** Whether `loader` has yet to load or fail. */
function unsettled(loader: Loader<unknown>): boolean {
  const status = loader.state().status;
  return status === 'loading' || status === 'computing';
}

function ready<T>(state: Load<T>): T | undefined {
  return state.status === 'ready' ? state.data : undefined;
}
