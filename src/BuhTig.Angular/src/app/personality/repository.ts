import { Component, computed, inject } from '@angular/core';
import { RepositoryData } from '../dashboard/data';
import {
  CommitActivity,
  Contributors,
  Highlights,
  Hours,
  IssuesAndPullRequests,
  Languages,
  Repository,
} from '../dashboard/resources';
import { Clock } from '../format/clock';
import { Loader } from '../widget/load';
import { repositoryPersonality } from './archetypes';
import { toldRepository } from './messages';
import { PersonalitySection, Shown, ready, shownOf } from './section';

/** The parts of a repository's dashboard that its personality reads. */
export interface RepositoryParts {
  activity: Loader<CommitActivity>;
  languages: Loader<Languages>;
  contributors: Loader<Contributors>;
  issues: Loader<IssuesAndPullRequests>;
  highlights: Loader<Highlights>;
  hours: Loader<Hours | undefined>;
}

/**
 * The parts of `data` that a repository's personality reads (FR-ARCH-05): what its Overview reads
 * anyway, its commit activity, languages, contributors, and issues and pull requests, with the sum
 * of its Highlights, which the server reckons from what the Overview has read, for its releases of
 * the last 52 weeks, and its punch card only as the cache holds it already, as once its Highlights
 * have fetched it; so that it asks GitHub for nothing more.
 */
export function repositoryParts(data: RepositoryData): RepositoryParts {
  return {
    activity: data.activity(),
    languages: data.languages(),
    contributors: data.contributors(),
    issues: data.issues(),
    highlights: data.highlights(),
    hours: data.heldHours(),
  };
}

/** What the personality of `repository` shows of its `parts`, as of `now`, as `shownOf` says. */
export function shownRepository(
  repository: Repository | undefined,
  parts: RepositoryParts,
  now: number,
): Shown | undefined {
  const states = [
    parts.activity.state(),
    parts.languages.state(),
    parts.contributors.state(),
    parts.issues.state(),
    parts.highlights.state(),
    parts.hours.state(),
  ] as const;
  return shownOf(
    // Its head too, which tells whether it is archived, and when it was created and pushed to.
    repository === undefined ? [{ status: 'loading' }] : states,
    () =>
      toldRepository(
        repositoryPersonality(
          {
            archived: repository?.archived === true,
            createdAt: repository?.createdAt,
            pushedAt: repository?.pushedAt,
            activity: ready(states[0]),
            languages: ready(states[1]),
            contributors: ready(states[2]),
            issues: ready(states[3]),
            releases: ready(states[4])?.releases,
            hours: ready(states[5]),
          },
          now,
        ),
      ),
  );
}

/** A repository's personality, in its Overview's sidebar (FR-ARCH-01), as `repositoryParts` reads it. */
@Component({
  selector: 'app-repository-personality',
  imports: [PersonalitySection],
  template: `
    @if (shown(); as shown) {
      <app-personality [told]="shown.told" />
    }
  `,
})
export class RepositoryPersonality {
  private readonly data = inject(RepositoryData);
  private readonly clock = inject(Clock);
  private readonly parts = repositoryParts(this.data);

  protected readonly shown = computed(() =>
    shownRepository(this.data.repository(), this.parts, this.clock.now()),
  );
}
