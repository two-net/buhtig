import { Component, computed, inject } from '@angular/core';
import { RepositoryData } from '../dashboard/data';
import { Clock } from '../format/clock';
import { repositoryLines } from './lines';
import { lineText } from './messages';
import { RoastPanel, ready, shownOf } from './panel';
import { RoastOrToast } from './tone';

/**
 * Roast or toast of a repository, atop its Overview in playful mode (FR-ROAST-01): up to 3
 * lines from what the Overview reads anyway, its head, stat cards, issues and pull requests,
 * releases and commit activity, so that it asks GitHub for nothing more (FR-ROAST-05).
 */
@Component({
  selector: 'app-repository-roast',
  imports: [RoastPanel],
  template: `
    @if (shown(); as shown) {
      <app-roast-panel [lines]="shown.lines" [name]="name()" />
    }
  `,
})
export class RepositoryRoast {
  private readonly data = inject(RepositoryData);
  private readonly clock = inject(Clock);
  private readonly tone = inject(RoastOrToast).shown;

  /** `owner/repo`, as GitHub spells it, which Share names (FR-ROAST-07). */
  protected readonly name = this.data.name;

  private readonly stats = this.data.stats();
  private readonly issues = this.data.issues();
  private readonly releases = this.data.releases();
  private readonly activity = this.data.activity();

  protected readonly shown = computed(() => {
    const repository = this.data.repository();
    const states = [
      this.stats.state(),
      this.issues.state(),
      this.releases.state(),
      this.activity.state(),
    ] as const;
    const now = this.clock.now();
    return shownOf(
      this.tone(),
      // Its head too, which tells whether it is archived, and when it was created and last
      // pushed to.
      repository === undefined ? [{ status: 'loading' }] : states,
      (tone) =>
        repositoryLines(
          {
            archived: repository?.archived === true,
            createdAt: repository?.createdAt,
            pushedAt: repository?.pushedAt,
            stats: ready(states[0]),
            issues: ready(states[1]),
            releases: ready(states[2]),
            activity: ready(states[3]),
          },
          tone,
          now,
        ).map((line) => lineText(line, now)),
    );
  });
}
