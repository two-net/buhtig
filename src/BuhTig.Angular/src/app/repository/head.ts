import { Component, computed, inject, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Avatar } from '../avatar/avatar';
import { RepositoryData } from '../dashboard/data';
import { HeadActions } from '../dashboard/head-actions';
import { dashboardLinks } from '../dashboard/links';
import { readyData, repositoryShareLine } from '../dashboard/post';
import { CommitActivity, Highlights, Repository } from '../dashboard/resources';
import { FingerprintMark } from '../fingerprint/mark';
import { Clock } from '../format/clock';
import { Icon } from '../icon/icon';
import { isAnniversary, latest } from '../milestones/milestones';
import { repositoryMilestonesOf } from '../milestones/of-dashboard';
import { RepositoryParts, repositoryParts, shownRepository } from '../personality/repository';
import { Resource, dashboardPath } from '../search/parse';
import { SeasonArt } from '../surprise/season';
import { Loader } from '../widget/load';

/** What a repository's visibility is called. */
export const VISIBILITY = { public: 'Public', private: 'Private', internal: 'Internal' } as const;

/**
 * A repository's head (FR-REPO-01): the owner's avatar and the repository's name, badges for
 * its visibility, and for Archived and Template, and for Fork, with a link from Fork to the
 * parent's dashboard. Then when its data was fetched, Refresh and Pin, Share, with its summary card
 * if it is public (FR-SHARE-06), and its latest milestone's while it is recent (FR-SHARE-17), and a
 * line to post with it (FR-SHARE-18), and its page on GitHub. On the Overview, its fingerprint,
 * small, leads to its page (FR-FING-07).
 *
 * On the day it turns a year older, the avatar wears a party hat, as the wordmark does on BuhTig's
 * own (FR-PLAY-04), for the eye alone: the Overview's callout says it in words.
 */
@Component({
  selector: 'app-repository-head',
  imports: [Avatar, FingerprintMark, HeadActions, Icon, RouterLink, SeasonArt],
  template: `
    @let shown = repository();
    <div class="repohead">
      <div class="title">
        <span class="party-at">
          <app-avatar [name]="owner()" [src]="shown.ownerAvatarUrl" [size]="24" [round]="true" />
          @if (party()) {
            @defer (on immediate) {
              <app-season class="party" season="anniversary" />
            }
          }
        </span>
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
        @if (mark()) {
          <app-fingerprint-mark />
        }
      </div>
      <app-head-actions
        [resource]="resource()"
        [path]="'/' + shown.name"
        [card]="card()"
        [fetchedAt]="fetchedAt()"
        [roast]="roast()"
        [highlights]="highlights()"
        [milestone]="milestone()"
        [archetype]="archetype()"
        [line]="line()"
        (refreshed)="refreshed.emit()"
        (shared)="shared()"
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
  styles: `
    .party-at {
      position: relative;
      display: inline-flex;
      flex: none;
    }
    .party {
      font-size: 40px;
    }
  `,
})
export class RepositoryHead {
  private readonly clock = inject(Clock);
  private readonly data = inject(RepositoryData, { optional: true });
  private readonly milestones = this.data ? repositoryMilestonesOf(this.data) : undefined;

  protected readonly links = dashboardLinks();
  readonly repository = input.required<Repository>();
  /** The repository as the dashboard asked for it, with the names as its URL had them. */
  readonly asked = input<Resource | undefined>(undefined);
  readonly fetchedAt = input<Date | undefined>(undefined);
  /** Whether to offer Roast or toast, as on the Overview (FR-ROAST-01). */
  readonly roast = input(false);
  /** Whether the dashboard shows its Highlights, whose own card Share offers (FR-SHARE-16). */
  readonly highlights = input(false);
  /** Whether to show its fingerprint, small, as on the Overview (FR-FING-07). */
  readonly fingerprint = input(false);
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

  /**
   * Whether the head shows the repository's fingerprint, small, leading to its page: on the
   * Overview, of a public repository, in a dashboard (FR-FING-07).
   */
  protected readonly mark = computed(
    () => this.fingerprint() && this.data !== null && this.repository().visibility === 'public',
  );

  /** The latest of its recent milestones, whose card Share offers, if it is public. */
  protected readonly milestone = computed(() =>
    this.card() === undefined ? undefined : latest(this.milestones?.() ?? []),
  );

  /** Whether the avatar wears a party hat: on the repository's anniversary. */
  protected readonly party = computed(() =>
    isAnniversary(this.repository().createdAt, this.clock.now()),
  );

  /** Its stars, which the dashboard loads whatever its tab. */
  private readonly stats = this.data?.stats();
  /**
   * Its commit activity and Highlights, which the line that Share posts tells of, once Share has
   * opened, so that no tab loads them for it alone until then.
   */
  private readonly activity = signal<Loader<CommitActivity> | undefined>(undefined);
  private readonly highlightsLoader = signal<Loader<Highlights> | undefined>(undefined);

  /**
   * The line that Share posts with the link, if it is public (FR-SHARE-18): of its Highlights, on
   * them, or else of its stars and commits, as far as they have loaded.
   */
  protected readonly line = computed(() =>
    this.card() === undefined
      ? undefined
      : repositoryShareLine(this.repository().name, {
          stats: readyData(this.stats?.state()),
          activity: readyData(this.activity()?.state()),
          highlights: this.highlights() ? readyData(this.highlightsLoader()?.state()) : undefined,
        }),
  );

  /**
   * What its personality reads, whose archetype card Share offers (FR-SHARE-20), once Share has
   * opened, so that no tab loads them for it alone until then.
   */
  private readonly personalityParts = signal<RepositoryParts | undefined>(undefined);

  /** Its personality, if it is public, once all that it reads has loaded or failed. */
  protected readonly archetype = computed(() => {
    const parts = this.personalityParts();
    return parts === undefined || this.card() === undefined
      ? undefined
      : shownRepository(this.repository(), parts, this.clock.now())?.told;
  });

  /**
   * Loads what the line tells, as Share opens, unless a tab has already, and what the personality
   * reads, but not on the Highlights, where Share offers their own card instead.
   */
  protected shared(): void {
    if (this.data === null || this.card() === undefined) {
      return;
    }
    if (this.highlights()) {
      this.activity.set(this.data.activity());
      this.highlightsLoader.set(this.data.highlights());
      return;
    }
    const parts = repositoryParts(this.data);
    this.personalityParts.set(parts);
    this.activity.set(parts.activity);
  }

  protected readonly VISIBILITY = VISIBILITY;
}
