import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Avatar } from '../avatar/avatar';
import { FailurePage } from '../dashboard/failure';
import { UPDATED } from '../dashboard/messages';
import { NotFoundOrPrivate } from '../dashboard/not-found-or-private';
import { Notices } from '../dashboard/notices';
import { UserAccount } from '../dashboard/user-account';
import { RelativeTime } from '../format/relative-time';
import { VISIBILITY } from '../repository/head';
import { SideIndex, SideKey } from './key';
import { SIDES } from './messages';
import { Side } from './sides';

/**
 * One side of a comparison (FR-COMP-03): its resource's avatar and name, which leads to its
 * dashboard, a repository's visibility, its description, and when its data was fetched
 * (FR-DATA-06), after the notices that its dashboard would show (FR-DATA-05, FR-PAT-08), marked
 * by the line that marks the side in the comparison's charts.
 *
 * In its place, it says why it cannot show its resource, as its dashboard would (FR-COMP-07): that
 * GitHub says there is no such resource, which it says too of one that the viewer may not see,
 * and what the viewer can do (FR-ACC-05), that the name is a user's (FR-SRCH-06), or that BuhTig
 * could not load it (FR-DATA-05, FR-DATA-10).
 */
@Component({
  selector: 'app-compare-side',
  imports: [
    Avatar,
    FailurePage,
    NotFoundOrPrivate,
    Notices,
    RelativeTime,
    RouterLink,
    SideKey,
    UserAccount,
  ],
  template: `
    @let known = side().summary();
    @let asked = side().name();
    <section class="cmp-side" [attr.aria-label]="label()">
      @if (known?.invalid) {
        <app-not-found-or-private
          [name]="asked"
          [kind]="side().resource().kind"
          [invalid]="true"
          [compact]="true"
        />
      } @else if (known?.notFound) {
        @switch (side().account()) {
          @case ('user') {
            <app-user-account [login]="asked" [compact]="true" />
          }
          @case (undefined) {
            @if (side().resource().kind === 'organization') {
              <div class="cmp-head" aria-hidden="true"><span class="skel line lg"></span></div>
            } @else {
              <app-not-found-or-private
                [name]="asked"
                [kind]="side().resource().kind"
                [compact]="true"
              />
            }
          }
          @default {
            <app-not-found-or-private
              [name]="asked"
              [kind]="side().resource().kind"
              [compact]="true"
            />
          }
        }
      } @else if (known?.failure; as failure) {
        <app-failure [failure]="failure" [compact]="true" (retry)="side().retry()" />
      } @else {
        <app-notices
          [token]="false"
          [stale]="known?.stale"
          [fetchedAt]="known?.fetchedAt"
          [denied]="known?.denied"
        />
        @if (head(); as head) {
          <div class="cmp-head">
            <app-avatar [name]="head.owner" [src]="head.avatar" [size]="40" [round]="head.round" />
            <div class="cmp-title">
              <h2>
                <app-side-key [side]="index()" />
                <a [routerLink]="'/' + head.name">{{ head.name }}</a>
              </h2>
              @if (head.visibility; as visibility) {
                <span class="label">{{ VISIBILITY[visibility] }}</span>
              }
              @if (head.description; as description) {
                <p class="cmp-desc">{{ description }}</p>
              }
              @if (known?.fetchedAt; as fetchedAt) {
                <p class="freshness">{{ UPDATED }} <app-relative-time [value]="fetchedAt" /></p>
              }
            </div>
          </div>
        } @else if (!known?.denied) {
          <div class="cmp-head" aria-hidden="true">
            <span class="skel av-skel"></span>
            <span class="skel line lg head-skel"></span>
          </div>
        }
      }
    </section>
  `,
})
export class CompareSide {
  readonly side = input.required<Side>();
  readonly index = input.required<SideIndex>();

  protected readonly label = computed(() => `${SIDES[this.index()]}: ${this.side().name()}`);

  /** What the side's head shows of its resource, once BuhTig knows. */
  protected readonly head = computed(() => {
    const known = this.side().summary();
    const repository = known?.repository;
    if (repository !== undefined) {
      return {
        name: repository.name,
        owner: repository.name.split('/')[0],
        avatar: repository.ownerAvatarUrl,
        round: true,
        visibility: repository.visibility,
        description: repository.description,
      };
    }
    const organization = known?.organization;
    return organization === undefined
      ? undefined
      : {
          name: organization.login,
          owner: organization.login,
          avatar: organization.avatarUrl,
          round: false,
          visibility: undefined,
          description: organization.description,
        };
  });

  protected readonly VISIBILITY = VISIBILITY;
  protected readonly UPDATED = UPDATED;
}
