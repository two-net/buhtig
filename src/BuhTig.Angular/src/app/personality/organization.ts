import { Component, computed, inject } from '@angular/core';
import { OrganizationData } from '../dashboard/data';
import { ListedRepository, Organization, OrganizationStats } from '../dashboard/resources';
import { Clock } from '../format/clock';
import { Loader } from '../widget/load';
import { organizationPersonality } from './archetypes';
import { toldOrganization } from './messages';
import { PersonalitySection, Shown, ready, shownOf } from './section';

/** The parts of an organization's dashboard that its personality reads. */
export interface OrganizationParts {
  stats: Loader<OrganizationStats>;
  repositories: Loader<ListedRepository[]>;
}

/**
 * The parts of `data` that an organization's personality reads: what its Overview reads anyway,
 * its stat cards and repositories, so that it asks GitHub for nothing more.
 */
export function organizationParts(data: OrganizationData): OrganizationParts {
  return { stats: data.stats(), repositories: data.repositories() };
}

/** What the personality of `organization` shows of its `parts`, as of `now`, as `shownOf` says. */
export function shownOrganization(
  organization: Organization | undefined,
  parts: OrganizationParts,
  now: number,
): Shown | undefined {
  const states = [parts.stats.state(), parts.repositories.state()] as const;
  return shownOf(
    // Its head too, which tells when it was created.
    organization === undefined ? [{ status: 'loading' }] : states,
    () =>
      toldOrganization(
        organizationPersonality(
          {
            createdAt: organization?.createdAt,
            stats: ready(states[0]),
            repositories: ready(states[1]),
          },
          now,
        ),
      ),
  );
}

/** An organization's personality, in its Overview's sidebar (FR-ARCH-01), as `organizationParts` reads it. */
@Component({
  selector: 'app-organization-personality',
  imports: [PersonalitySection],
  template: `
    @if (shown(); as shown) {
      <app-personality [told]="shown.told" />
    }
  `,
})
export class OrganizationPersonality {
  private readonly data = inject(OrganizationData);
  private readonly clock = inject(Clock);
  private readonly parts = organizationParts(this.data);

  protected readonly shown = computed(() =>
    shownOrganization(this.data.organization(), this.parts, this.clock.now()),
  );
}
