import { Component, inject, input, output } from '@angular/core';
import { RelativeTime } from '../format/relative-time';
import { Icon } from '../icon/icon';
import { RoastToggle } from '../roast/toggle';
import { Resource } from '../search/parse';
import { Playful } from '../surprise/playful';
import { CompareButton } from './compare-button';
import { SAMPLE_DATA } from './links';
import { OPEN_ON_GITHUB, UPDATED } from './messages';
import { Pin } from './pin';
import { Refresh } from './refresh';
import { Share } from './share';

/**
 * What a dashboard's head offers beside its resource: when its data was fetched (FR-DATA-06),
 * Refresh and Pin for signed-in users (FR-DATA-07, FR-PERS-02), Share, with its summary card for
 * a public resource (FR-SHARE-06), Compare, with another resource of its kind (FR-COMP-02), and
 * its page on GitHub. On the Overview in playful mode, Roast or toast too (FR-ROAST-01). On
 * sample data, Roast or toast alone, as the rest is GitHub's or the server's (FR-DEMO-05): they
 * are not there at all, as Pin asks the server for the user's pins as it comes.
 */
@Component({
  selector: 'app-head-actions',
  imports: [CompareButton, Icon, Pin, Refresh, RelativeTime, RoastToggle, Share],
  template: `
    <div class="actions">
      @if (!sample) {
        <div class="freshness">
          @if (fetchedAt(); as fetchedAt) {
            <span>{{ UPDATED }} <app-relative-time [value]="fetchedAt" /></span>
          }
          <app-refresh [resource]="resource()" (refreshed)="refreshed.emit()" />
        </div>
        <app-pin [resource]="resource()" />
        <app-share [kind]="resource().kind" [name]="path().slice(1)" [card]="card()" />
        <app-compare-button [resource]="resource()" />
      }
      @if (roast() && playful()) {
        <app-roast-toggle />
      }
      @if (!sample) {
        <a class="btn sm" [href]="'https://github.com' + path()">
          <app-icon name="external" />{{ OPEN_ON_GITHUB }}
        </a>
      }
    </div>
  `,
  styles: ':host { display: contents; }',
})
export class HeadActions {
  /** The dashboard's resource, with the names as GitHub spells them. */
  readonly resource = input.required<Resource>();
  /** The resource's path on GitHub, such as `/owner/repo`. */
  readonly path = input.required<string>();
  /**
   * The path of the dashboard whose summary card to offer, with the names as the dashboard asked
   * for them, or `undefined` if it has none to offer, as of a private repository.
   */
  readonly card = input<string | undefined>(undefined);
  readonly fetchedAt = input<Date | undefined>(undefined);
  /** Whether to offer Roast or toast in playful mode, as on the Overview (FR-ROAST-01). */
  readonly roast = input(false);
  readonly refreshed = output();

  protected readonly playful = inject(Playful).enabled;
  protected readonly sample = inject(SAMPLE_DATA);
  protected readonly UPDATED = UPDATED;
  protected readonly OPEN_ON_GITHUB = OPEN_ON_GITHUB;
}
