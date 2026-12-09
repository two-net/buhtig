import { Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Avatar } from '../avatar/avatar';
import { Share } from '../dashboard/share';
import { Clock } from '../format/clock';
import { CompactNumber } from '../format/compact-number';
import { exactNumber } from '../format/format';
import { Icon } from '../icon/icon';
import { milestoneText } from '../milestones/messages';
import { ExploredRepository } from './client';
import { asOf, releasedOn } from './messages';
import { commitsIn4Weeks } from './today-messages';

/**
 * One of the repositories that Explore lists (FR-EXPL-01): its owner's avatar, its name, linking
 * to its dashboard, its description, primary language, stars, forks, commits in the last 4 weeks,
 * latest release and milestone, and the day its figures are of (FR-EXPL-02); and its Share, which
 * shares its dashboard's link and card, not Explore's.
 */
@Component({
  selector: 'app-explored-row',
  imports: [Avatar, CompactNumber, Icon, RouterLink, Share],
  template: `
    @let shown = repository();
    <div class="t">
      <h3>
        <app-avatar [name]="owner()" [src]="shown.ownerAvatarUrl" [size]="20" />
        <a [routerLink]="'/' + shown.name">{{ shown.name }}</a>
      </h3>
      @if (shown.description; as description) {
        <p>{{ description }}</p>
      }
      <div class="rmeta">
        @if (shown.language; as language) {
          <span><span class="lang-dot" [style.background]="color()"></span>{{ language }}</span>
        }
        <span [title]="exactNumber(shown.stars) + ' stars'"
          ><app-icon name="star" /><app-compact-number [value]="shown.stars" [plain]="true"
        /></span>
        <span [title]="exactNumber(shown.forks) + ' forks'"
          ><app-icon name="fork" /><app-compact-number [value]="shown.forks" [plain]="true"
        /></span>
        @if (shown.commits !== undefined) {
          <span><app-icon name="pulse" />{{ commitsIn4Weeks(shown.commits) }}</span>
        }
        @if (shown.release; as release) {
          <span><app-icon name="tag" />{{ releasedOn(release.tag, release.publishedAt) }}</span>
        }
        @if (milestone(); as milestone) {
          <span><app-icon name="confetti" />{{ milestone }}</span>
        }
        <span class="explore-as-of">{{ asOf(shown.asOf) }}</span>
      </div>
    </div>
    <app-share
      kind="repository"
      [name]="shown.name"
      [card]="'/' + shown.card"
      [page]="'/' + shown.name"
      [milestone]="shown.milestone"
    />
  `,
  host: { class: 'repo-row explored-row' },
})
export class ExploredRow {
  private readonly clock = inject(Clock);

  readonly repository = input.required<ExploredRepository>();
  /** The color of its language's dot. */
  readonly color = input('var(--s-other)');

  protected readonly owner = computed(() => this.repository().name.split('/')[0]);

  protected readonly milestone = computed(() => {
    const milestone = this.repository().milestone;
    return milestone && milestoneText(milestone, this.clock.now());
  });

  protected readonly exactNumber = exactNumber;
  protected readonly commitsIn4Weeks = commitsIn4Weeks;
  protected readonly releasedOn = releasedOn;
  protected readonly asOf = asOf;
}
