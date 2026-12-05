import { Component, computed, inject, input, output } from '@angular/core';
import { Avatar } from '../avatar/avatar';
import { OrganizationData } from '../dashboard/data';
import { HeadActions } from '../dashboard/head-actions';
import { Organization } from '../dashboard/resources';
import { exactDay, exactNumber, exactTime } from '../format/format';
import { Clock } from '../format/clock';
import { Icon } from '../icon/icon';
import { isAnniversary, latest } from '../milestones/milestones';
import { organizationMilestonesOf } from '../milestones/of-dashboard';
import { Resource, dashboardPath } from '../search/parse';
import { Playful } from '../surprise/playful';
import { SeasonArt } from '../surprise/season';
import { ON_GITHUB_SINCE, VERIFIED, membersLabelOf } from './messages';

/**
 * An organization's head (FR-ORG-01): its avatar, display name and a badge when GitHub has
 * verified it, its description, how many members the viewer may see, its location and website,
 * and since when it is on GitHub. Then when its data was fetched, Refresh and Pin, Share, with its
 * summary card (FR-SHARE-06), and its latest milestone's while it is recent (FR-SHARE-17), and its
 * page on GitHub.
 *
 * On the day it turns a year older, in playful mode, the avatar wears a party hat, as the wordmark
 * does on BuhTig's own (FR-PLAY-04), for the eye alone: the Overview's callout says it in words.
 */
@Component({
  selector: 'app-organization-head',
  imports: [Avatar, HeadActions, Icon, SeasonArt],
  template: `
    @let shown = organization();
    <div class="orghead">
      <span class="party-at">
        <app-avatar class="org-av" [name]="shown.login" [src]="shown.avatarUrl" [size]="100" />
        @if (party()) {
          @defer (on immediate) {
            <app-season class="party" season="anniversary" />
          }
        }
      </span>
      <div class="oh-main">
        <div class="oh-title">
          <h1>{{ shown.displayName ?? shown.login }}</h1>
          @if (shown.verified) {
            <span class="label success"><app-icon name="verified" />{{ VERIFIED }}</span>
          }
        </div>
        @if (shown.description; as description) {
          <p class="oh-desc">{{ description }}</p>
        }
        <div class="rmeta">
          @if (members(); as members) {
            <span
              ><app-icon name="people" /><strong>{{ exactNumber(members.count) }}</strong
              >{{ membersLabelOf(members.count) }}</span
            >
          }
          @if (shown.location; as location) {
            <span><app-icon name="location" />{{ location }}</span>
          }
          @if (shown.website; as website) {
            <a [href]="website"><app-icon name="link" />{{ bare(website) }}</a>
          }
          @if (shown.createdAt; as createdAt) {
            <span
              ><app-icon name="calendar" />{{ ON_GITHUB_SINCE }}
              <time [attr.datetime]="createdAt.toISOString()" [title]="exactTime(createdAt)">{{
                exactDay(createdAt)
              }}</time></span
            >
          }
        </div>
      </div>
      <app-head-actions
        [resource]="resource()"
        [path]="'/' + shown.login"
        [card]="card()"
        [fetchedAt]="fetchedAt()"
        [roast]="roast()"
        [highlights]="highlights()"
        [milestone]="milestone()"
        (refreshed)="refreshed.emit()"
      />
    </div>
  `,
  styles: `
    .org-av ::ng-deep .av {
      width: 100%;
      height: 100%;
      border-radius: inherit;
    }
    .party-at {
      position: relative;
      display: inline-flex;
      flex: none;
    }
    .party {
      font-size: 80px;
    }
  `,
})
export class OrganizationHead {
  private readonly clock = inject(Clock);
  private readonly playful = inject(Playful).enabled;
  private readonly data = inject(OrganizationData);
  private readonly membersLoader = this.data.members();
  private readonly milestones = organizationMilestonesOf(this.data);

  readonly organization = input.required<Organization>();
  /** The organization as the dashboard asked for it, with its name as its URL had it. */
  readonly asked = input<Resource | undefined>(undefined);
  readonly fetchedAt = input<Date | undefined>(undefined);
  /** Whether to offer Roast or toast in playful mode, as on the Overview (FR-ROAST-01). */
  readonly roast = input(false);
  /** Whether the dashboard shows its Highlights, whose own card Share offers (FR-SHARE-16). */
  readonly highlights = input(false);
  readonly refreshed = output();

  protected readonly resource = computed((): Resource => ({
    kind: 'organization',
    org: this.organization().login,
  }));

  /**
   * Where the organization's summary card is, under the name the dashboard asked for, which the
   * server cached it under (FR-SHARE-03).
   */
  protected readonly card = computed(() => dashboardPath(this.asked() ?? this.resource()));

  /** The latest of its recent milestones, whose card Share offers. */
  protected readonly milestone = computed(() => latest(this.milestones() ?? []));

  /** Whether the avatar wears a party hat: in playful mode, on the organization's anniversary. */
  protected readonly party = computed(
    () => this.playful() && isAnniversary(this.organization().createdAt, this.clock.now()),
  );

  protected readonly members = computed(() => {
    const state = this.membersLoader.state();
    return state.status === 'ready' ? state.data : undefined;
  });

  /** A URL without its scheme or trailing slash, as GitHub shows websites. */
  protected bare(url: string): string {
    return url.replace(/^https?:\/\//, '').replace(/\/$/, '');
  }

  protected readonly exactNumber = exactNumber;
  protected readonly exactDay = exactDay;
  protected readonly exactTime = exactTime;
  protected readonly membersLabelOf = membersLabelOf;
  protected readonly ON_GITHUB_SINCE = ON_GITHUB_SINCE;
  protected readonly VERIFIED = VERIFIED;
}
