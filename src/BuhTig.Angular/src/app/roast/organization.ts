import { Component, computed, inject } from '@angular/core';
import { OrganizationData } from '../dashboard/data';
import { organizationLines } from './lines';
import { lineText } from './messages';
import { RoastPanel, ready, shownOf } from './panel';
import { RoastOrToast } from './tone';

/**
 * Roast or toast of an organization, atop its Overview in playful mode (FR-ROAST-01): up to 3
 * lines from what the Overview reads anyway, its stat cards, repositories and their last pushes,
 * so that it asks GitHub for nothing more (FR-ROAST-05).
 */
@Component({
  selector: 'app-organization-roast',
  imports: [RoastPanel],
  template: `
    @if (shown(); as shown) {
      <app-roast-panel [lines]="shown.lines" [name]="name()" />
    }
  `,
})
export class OrganizationRoast {
  private readonly data = inject(OrganizationData);
  private readonly tone = inject(RoastOrToast).shown;

  /** Its login, as GitHub spells it, which Share names (FR-ROAST-07). */
  protected readonly name = this.data.login;

  private readonly stats = this.data.stats();
  private readonly repositories = this.data.repositories();
  private readonly lastPush = this.data.lastPush();

  protected readonly shown = computed(() => {
    const states = [this.stats.state(), this.repositories.state(), this.lastPush.state()] as const;
    return shownOf(this.tone(), states, (tone) =>
      organizationLines(
        {
          stats: ready(states[0]),
          repositories: ready(states[1]),
          lastPush: ready(states[2]),
        },
        tone,
      ).map((line) => lineText(line, 0)),
    );
  });
}
