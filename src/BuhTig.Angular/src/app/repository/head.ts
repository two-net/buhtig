import { Component, computed, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Avatar } from '../avatar/avatar';
import { HeadActions } from '../dashboard/head-actions';
import { dashboardLinks } from '../dashboard/links';
import { Repository } from '../dashboard/resources';
import { Icon } from '../icon/icon';
import { Resource, dashboardPath } from '../search/parse';

/** What a repository's visibility is called. */
export const VISIBILITY = { public: 'Public', private: 'Private', internal: 'Internal' } as const;

/**
 * A repository's head (FR-REPO-01): the owner's avatar and the repository's name, badges for
 * its visibility, and for Archived and Template, and for Fork, with a link from Fork to the
 * parent's dashboard. Then when its data was fetched, Refresh and Pin, Share, with its summary card
 * if it is public (FR-SHARE-06), and its page on GitHub.
 */
@Component({
  selector: 'app-repository-head',
  imports: [Avatar, HeadActions, Icon, RouterLink],
  template: `
    @let shown = repository();
    <div class="repohead">
      <div class="title">
        <app-avatar [name]="owner()" [src]="shown.ownerAvatarUrl" [size]="24" [round]="true" />
        <h1>
          <a [routerLink]="links.repository(shown.name)">{{ repo() }}</a>
        </h1>
        <span class="label">{{ VISIBILITY[shown.visibility] }}</span>
        @if (shown.archived) {
          <span class="label attention"><app-icon name="archive" />Archived</span>
        }
        @if (shown.template) {
          <span class="label"><app-icon name="template" />Template</span>
        }
      </div>
      <app-head-actions
        [resource]="resource()"
        [path]="'/' + shown.name"
        [card]="card()"
        [fetchedAt]="fetchedAt()"
        [roast]="roast()"
        [highlights]="highlights()"
        (refreshed)="refreshed.emit()"
      />
      @if (shown.parent; as parent) {
        <div class="forked">
          <app-icon name="fork" />Forked from
          <a [routerLink]="links.repository(parent)">{{ parent }}</a>
        </div>
      } @else if (shown.fork) {
        <div class="forked"><app-icon name="fork" />Fork</div>
      }
    </div>
  `,
})
export class RepositoryHead {
  protected readonly links = dashboardLinks();
  readonly repository = input.required<Repository>();
  /** The repository as the dashboard asked for it, with the names as its URL had them. */
  readonly asked = input<Resource | undefined>(undefined);
  readonly fetchedAt = input<Date | undefined>(undefined);
  /** Whether to offer Roast or toast in playful mode, as on the Overview (FR-ROAST-01). */
  readonly roast = input(false);
  /** Whether the dashboard shows its Highlights, whose own card Share offers (FR-SHARE-16). */
  readonly highlights = input(false);
  readonly refreshed = output();

  protected readonly owner = computed(() => this.repository().name.split('/')[0]);
  protected readonly repo = computed(() => this.repository().name.split('/')[1]);
  protected readonly resource = computed((): Resource => ({
    kind: 'repository',
    owner: this.owner(),
    repo: this.repo(),
  }));

  /**
   * Where the repository's summary card is, if it is public: under the names the dashboard asked
   * for, which the server cached it under (FR-SHARE-03).
   */
  protected readonly card = computed(() =>
    this.repository().visibility === 'public'
      ? dashboardPath(this.asked() ?? this.resource())
      : undefined,
  );

  protected readonly VISIBILITY = VISIBILITY;
}
