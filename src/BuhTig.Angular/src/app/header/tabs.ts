import { Component, computed, inject, input } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { CompactNumber } from '../format/compact-number';
import { Icon, IconName } from '../icon/icon';
import { Command, Commands } from '../keys/commands';
import { goTo } from '../keys/messages';
import { Announcer } from '../live/announcer';

/** One of a dashboard's tabs, as its tab bar shows it. */
export interface Tab {
  label: string;
  icon: IconName;
  link: string;
  /** Whether it is the tab shown. */
  current: boolean;
  /** How many items it has, such as open issues, once known. */
  count?: number;
  /** The letter that opens it after `g` (FR-KEY-05). */
  key?: string;
}

/**
 * A dashboard's tabs, below the header (UI-03), each a link to its own URL (FR-NAV-01), with the
 * one shown underlined and marked as the current page, and how many items each has, once known.
 *
 * While they are shown, the command palette offers each (FR-KEY-02), and `g` then its letter
 * opens it (FR-KEY-05). Since that moves focus nowhere, the tab opened is announced.
 */
@Component({
  selector: 'app-tabs',
  imports: [CompactNumber, Icon, RouterLink],
  template: `
    <nav class="unav" aria-label="Dashboard sections">
      @for (tab of tabs(); track tab.link) {
        <a [routerLink]="tab.link" [attr.aria-current]="tab.current ? 'page' : null">
          <app-icon [name]="tab.icon" /><span>{{ tab.label }}</span>
          @if (tab.count !== undefined) {
            <span class="counter"><app-compact-number [value]="tab.count" [plain]="true" /></span>
          }
        </a>
      }
    </nav>
  `,
  styles: ':host { display: contents; }',
})
export class Tabs {
  private readonly router = inject(Router);
  private readonly announcer = inject(Announcer);

  readonly tabs = input.required<Tab[]>();

  constructor() {
    inject(Commands).offer(
      computed(() =>
        this.tabs().map((tab): Command => ({
          id: `tab:${tab.link}`,
          label: goTo(tab.label),
          group: 'tabs',
          icon: tab.icon,
          keys: tab.key === undefined ? undefined : ['g', tab.key],
          current: tab.current,
          run: () => this.open(tab),
        })),
      ),
    );
  }

  private open(tab: Tab): void {
    if (!tab.current) {
      void this.router.navigateByUrl(tab.link);
      this.announcer.announce(tab.label);
    }
  }
}
