import { Component, computed, inject, input } from '@angular/core';
import { Clock } from '../format/clock';
import { Icon, IconName } from '../icon/icon';
import { MILESTONES, milestoneText } from './messages';
import { Milestone } from './milestones';

/** The icon beside each kind of milestone, which says nothing that its text does not. */
function iconOf(milestone: Milestone): IconName {
  switch (milestone.kind) {
    case 'anniversary':
      return 'party';
    case 'release':
      return 'tag';
    case 'passed':
      return (
        { repositories: 'repo', stars: 'star', forks: 'fork', contributors: 'people' } as const
      )[milestone.figure];
  }
}

/**
 * The callouts of a dashboard's recent milestones, the latest first (FR-STRK-07 to FR-STRK-09),
 * in text, with an icon that only decorates it (FR-STRK-06). Nothing shows until they are known,
 * so that they appear once, all together, and nothing if there are none.
 */
@Component({
  selector: 'app-milestone-callouts',
  imports: [Icon],
  template: `
    @if (callouts().length > 0) {
      <ul class="callouts milestones" [attr.aria-label]="MILESTONES">
        @for (callout of callouts(); track callout.text) {
          <li><app-icon [name]="callout.icon" />{{ callout.text }}</li>
        }
      </ul>
    }
  `,
  styles: ':host { display: contents; }',
})
export class MilestoneCallouts {
  private readonly clock = inject(Clock);

  /** The recent milestones, the latest first, or `undefined` until they are known. */
  readonly milestones = input<Milestone[] | undefined>(undefined);

  protected readonly callouts = computed(() =>
    (this.milestones() ?? []).map((milestone) => ({
      icon: iconOf(milestone),
      text: milestoneText(milestone, this.clock.now()),
    })),
  );

  protected readonly MILESTONES = MILESTONES;
}
