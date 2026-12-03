import { Component, input, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Account } from '../account/account';
import { Icon } from '../icon/icon';
import { Search } from '../search/search';
import { SEASON_ICONS, Season } from '../surprise/seasons';

/** A step of the breadcrumbs, such as a repository's owner. */
export interface Crumb {
  label: string;
  /** The path it leads to. */
  link: string;
}

/**
 * The header of every page but the visitor's home page (UI-03): the wordmark, leading home, the
 * breadcrumbs of a dashboard, the search box, filled in with the dashboard's resource, and "Sign
 * in" or the avatar menu. A dashboard's tabs go below, as its content.
 */
@Component({
  selector: 'app-header',
  imports: [Account, Icon, RouterLink, Search],
  template: `
    <header class="app-hdr">
      <div class="hdr-bar">
        <!-- prettier-ignore -->
        <a class="brandmark" routerLink="/" aria-label="BuhTig home">BuhTig@if (season(); as season) {<app-icon class="season" [name]="SEASON_ICONS[season]" />}</a>
        @if (crumbs().length > 0) {
          <nav class="crumbs" aria-label="Breadcrumb">
            @for (crumb of crumbs(); track crumb.link; let first = $first) {
              @if (!first) {
                <span class="slash" aria-hidden="true">/</span>
              }
              <a [routerLink]="crumb.link">{{ crumb.label }}</a>
            }
          </nav>
        }
        <div class="hdr-search">
          <app-search variant="header" [prefill]="prefill()" [slash]="slash()" />
        </div>
        <div class="hdr-right"><app-account /></div>
      </div>
      <ng-content />
    </header>
  `,
  styles: `
    :host {
      display: contents;
    }
    .season {
      --icon: 14px;
      margin-left: 2px;
      color: var(--fg-done);
      vertical-align: top;
    }
  `,
})
export class Header {
  readonly crumbs = input<Crumb[]>([]);
  /** What the search box holds until the user edits it. */
  readonly prefill = input('');
  /** Whether `/` focuses its search box, unless the page has another. */
  readonly slash = input(true);
  /**
   * The day that a mark beside the wordmark celebrates, as on the signed-in home page in playful
   * mode (FR-PLAY-04). It is decoration, which assistive technology skips.
   */
  readonly season = input<Season | undefined>(undefined);

  protected readonly SEASON_ICONS = SEASON_ICONS;

  readonly search = viewChild.required(Search);
}
