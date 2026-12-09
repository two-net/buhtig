import { Location } from '@angular/common';
import { Component, computed, effect, inject, input } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { Avatar, avatarOf } from '../avatar/avatar';
import { Center } from '../center/center';
import { Header } from '../header/header';
import { Icon } from '../icon/icon';
import { TITLES } from '../messages';
import { ProfileStyles } from '../styles/styles';
import { TipHost } from '../tip/tip';
import { load } from '../widget/load';
import { ProfileClient, publishedPath } from './client';
import {
  MAKE_YOUR_OWN,
  NOT_PUBLISHED,
  NOT_PUBLISHED_TEXT,
  PUBLISHED_NOTE,
  asOf,
  profileOf,
  yearOf,
} from './messages';
import { ProfileYear } from './year';

/**
 * A published profile's page, at `/-/u/{login}` (FR-PROF-10): what its owner published of their
 * public activity, as of when it was read for them, with their avatar, and a link for whoever sees
 * it to see their own. It never asks GitHub. Anyone may see it, it is listed nowhere, and no one
 * is to index it. Until its owner publishes it, and once they stop, it says that no profile is
 * published there.
 */
@Component({
  selector: 'app-published-profile',
  imports: [Avatar, Center, Header, Icon, ProfileStyles, ProfileYear, RouterLink, TipHost],
  template: `
    <app-profile-styles />
    <app-header />
    <app-tip />
    <main id="main" class="page" tabindex="-1">
      @switch (state().status) {
        @case ('ready') {
          @if (published(); as published) {
            <div class="container profile">
              <div class="profile-head">
                <app-avatar
                  [name]="published.year.login"
                  [src]="avatar()"
                  [size]="48"
                  [round]="true"
                />
                <div class="grow">
                  <h1>{{ yearOf(published.year.login) }}</h1>
                  <p class="help">{{ PUBLISHED_NOTE }} {{ asOf(published.as_of) }}.</p>
                </div>
              </div>
              <app-profile-year
                [year]="published.year"
                [path]="path()"
                [asOf]="date(published.as_of)"
              />
              <div class="row">
                <a class="btn primary" routerLink="/-/me"
                  ><app-icon name="user" />{{ MAKE_YOUR_OWN }}</a
                >
              </div>
            </div>
          } @else {
            <app-center icon="user" [heading]="NOT_PUBLISHED" [text]="NOT_PUBLISHED_TEXT">
              <div class="row">
                <a class="btn primary" routerLink="/-/me">{{ MAKE_YOUR_OWN }}</a>
              </div>
            </app-center>
          }
        }
        @case ('error') {
          <app-center icon="user" [heading]="NOT_PUBLISHED" [text]="NOT_PUBLISHED_TEXT">
            <div class="row">
              <a class="btn primary" routerLink="/-/me">{{ MAKE_YOUR_OWN }}</a>
            </div>
          </app-center>
        }
        @default {
          <div class="container profile" aria-busy="true">
            <span class="skel line lg"></span>
            <div class="skel profile-skel"></div>
          </div>
        }
      }
    </main>
  `,
})
export class PublishedProfilePage {
  private readonly client = inject(ProfileClient);
  private readonly title = inject(Title);
  private readonly location = inject(Location);

  /** Whose profile it is, from its link, in whatever case. */
  readonly login = input.required<string>();

  /** The profile, or `null` if none is published at its link. */
  protected readonly state = load(() => this.client.published(this.login())).state;

  protected readonly published = computed(() => {
    const state = this.state();
    return state.status === 'ready' ? state.data : undefined;
  });

  /** Where it is, under the login as GitHub spells it. */
  protected readonly path = computed(() =>
    publishedPath(this.published()?.year.login ?? this.login()),
  );

  protected readonly avatar = computed(() => avatarOf(this.published()?.year.login ?? '', 48));

  constructor() {
    effect(() => {
      const published = this.published();
      if (published) {
        // UI-04: the page's title names whose profile it is, once that is known.
        this.title.setTitle(`${profileOf(published.year.login)} · ${TITLES.home}`);
        // Its address spells the login as GitHub does, as the server's preview does.
        if (this.location.path() !== this.path()) {
          this.location.replaceState(this.path());
        }
      }
    });
  }

  protected asOf(time: string): string {
    return asOf(new Date(time));
  }

  protected date(time: string): Date {
    return new Date(time);
  }

  protected readonly yearOf = yearOf;
  protected readonly MAKE_YOUR_OWN = MAKE_YOUR_OWN;
  protected readonly NOT_PUBLISHED = NOT_PUBLISHED;
  protected readonly NOT_PUBLISHED_TEXT = NOT_PUBLISHED_TEXT;
  protected readonly PUBLISHED_NOTE = PUBLISHED_NOTE;
}
