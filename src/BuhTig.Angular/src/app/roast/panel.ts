import { Component, inject, input } from '@angular/core';
import { Icon } from '../icon/icon';
import { Enter } from '../motion/entrance';
import { Load } from '../widget/load';
import { ROAST_OR_TOAST, TONE, TONES } from './messages';
import { RoastOrToast, Tone } from './tone';

/** What a Roast or toast box shows: its lines, or `undefined` while their figures load. */
export interface Shown {
  lines: string[] | undefined;
}

/**
 * What a Roast or toast box shows of figures whose parts are in `states`, in `tone`
 * (FR-ROAST-05): nothing while it is off, or once all the parts have failed; a skeleton while any
 * part loads, or GitHub is still computing it (FR-REPO-10), so that the lines never change as the
 * parts come; and then the lines that `tell` tells of those that loaded.
 */
export function shownOf(
  tone: Tone | undefined,
  states: readonly Load<unknown>[],
  tell: (tone: Tone) => string[],
): Shown | undefined {
  if (tone === undefined) {
    return undefined;
  }
  if (states.some((state) => state.status === 'loading' || state.status === 'computing')) {
    return { lines: undefined };
  }
  return states.some((state) => state.status === 'ready') ? { lines: tell(tone) } : undefined;
}

/** The data of `state`, if it has loaded. */
export function ready<T>(state: Load<T>): T | undefined {
  return state.status === 'ready' ? state.data : undefined;
}

/**
 * The box of Roast or toast atop a dashboard's Overview (FR-ROAST-01): its `lines`, a skeleton
 * until they are known, and the choice of Toast or Roast (FR-ROAST-02). The lines are text alone
 * (NFR-UX-05), interpolated, so that names from GitHub in them are escaped (NFR-SEC-03), and a new
 * tone's are announced (NFR-UX-02). They fade in as the box enters, only where motion is welcome
 * (§4.10).
 */
@Component({
  selector: 'app-roast-panel',
  imports: [Enter, Icon],
  template: `
    <section
      class="Box roast"
      aria-labelledby="roast-heading"
      appEnter="Roast or toast"
      [appEnterReady]="lines() !== undefined"
    >
      <div class="Box-header">
        <h2 class="Box-title" id="roast-heading">
          <app-icon name="sparkle" />{{ ROAST_OR_TOAST }}
        </h2>
        <div class="seg" role="radiogroup" [attr.aria-label]="TONE">
          @for (option of TONES; track option.tone) {
            <label>
              <input
                type="radio"
                name="roast-tone"
                [value]="option.tone"
                [checked]="tone() === option.tone"
                (change)="choose(option.tone)"
              />{{ option.label }}
            </label>
          }
        </div>
      </div>
      @if (lines(); as lines) {
        <ul class="roast-lines" aria-live="polite">
          @for (line of lines; track $index) {
            <li>{{ line }}</li>
          }
        </ul>
      } @else {
        <div class="pad" aria-hidden="true"><span class="skel line roast-skel"></span></div>
      }
    </section>
  `,
})
export class RoastPanel {
  private readonly roast = inject(RoastOrToast);

  /** The lines to tell, unless they are not known yet. */
  readonly lines = input<string[] | undefined>(undefined);

  protected readonly tone = this.roast.tone;

  protected choose(tone: Tone): void {
    this.roast.set(tone);
  }

  protected readonly ROAST_OR_TOAST = ROAST_OR_TOAST;
  protected readonly TONE = TONE;
  protected readonly TONES = TONES;
}
