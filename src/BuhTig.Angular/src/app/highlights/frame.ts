import { DOCUMENT } from '@angular/common';
import { Component, computed, inject, input } from '@angular/core';
import { Clock } from '../format/clock';
import { Icon } from '../icon/icon';
import { highlightsOf, madeWith, period } from './messages';

/** How long a week is, in milliseconds. */
const WEEK_MS = 7 * 24 * 60 * 60 * 1_000;

/**
 * The panel that a repository's or an organization's Highlights are laid out in, to screenshot
 * well, in light and dark (FR-HIGH-01): their heading, with the name and the period they cover,
 * then what they show, and below, where they come from, as BuhTig's address of them.
 */
@Component({
  selector: 'app-highlights-frame',
  imports: [Icon],
  template: `
    <header class="hl-head">
      <h2 class="hl-title"><app-icon name="sparkle" />{{ heading() }}</h2>
      @if (covered(); as covered) {
        <p class="hl-period"><app-icon name="calendar" />{{ covered }}</p>
      }
    </header>
    <div class="stack-v"><ng-content /></div>
    <footer class="hl-foot">{{ footer() }}</footer>
  `,
  host: { class: 'hl' },
})
export class HighlightsFrame {
  private readonly clock = inject(Clock);
  private readonly location = inject(DOCUMENT).location;

  /** `owner/repo`, or the organization's name. */
  readonly name = input.required<string>();
  /** The path of the Highlights, such as `/owner/repo/pulse`. */
  readonly path = input.required<string>();
  /** The Sunday the first week starts on, and the last, once known. */
  readonly from = input<Date | undefined>(undefined);
  readonly to = input<Date | undefined>(undefined);

  protected readonly heading = computed(() => highlightsOf(this.name()));

  /** From the first week's Sunday to the last week's Saturday, or today, if that is earlier. */
  protected readonly covered = computed(() => {
    const from = this.from();
    const to = this.to();
    if (from === undefined || to === undefined) {
      return undefined;
    }
    const end = Math.min(to.getTime() + WEEK_MS - 1, this.clock.now());
    return period(from, new Date(Math.max(end, to.getTime())));
  });

  protected readonly footer = computed(() => madeWith(`${this.location.host}${this.path()}`));
}
