import { Component, input } from '@angular/core';
import { SeasonArt } from '../surprise/season';
import { Season } from '../surprise/seasons';

/**
 * BuhTig's wordmark, its own (CON-10): "GitHub" turned around, set large in BuhTig's display face
 * above a faint reflection of itself. Assistive technology reads it as "BuhTig".
 *
 * When it is to `play`, as on the first home page of a browser session (FR-ANIM-01), its letters
 * flip into place one after another, and the reflection fades in after them, within 800 ms.
 *
 * On a day it marks, in playful mode, it wears that `season`'s decoration (FR-PLAY-04), which
 * loads apart from the home page, as soon as the page is shown (FR-PLAY-06).
 */
@Component({
  selector: 'app-wordmark',
  imports: [SeasonArt],
  template: `
    <span class="letters" aria-hidden="true">
      @for (letter of letters; track $index) {
        <span class="ch" [style.--i]="$index">{{ letter }}</span>
      }
      @if (season(); as season) {
        @defer (on immediate) {
          <app-season [season]="season" />
        }
      }
    </span>
    <span class="mirror-wrap" aria-hidden="true"><span class="mirror">BuhTig</span></span>
  `,
  styleUrl: './wordmark.css',
  host: { role: 'img', 'aria-label': 'BuhTig', '[class.play]': 'play()' },
})
export class Wordmark {
  /** Whether its letters make their entrance. */
  readonly play = input(false);
  /** The day it marks, if any. */
  readonly season = input<Season | undefined>(undefined);

  protected readonly letters = [...'BuhTig'];
}
