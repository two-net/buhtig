import { Component, DOCUMENT, inject, input } from '@angular/core';
import { SAMPLE_DATA } from '../dashboard/links';
import { Icon } from '../icon/icon';
import { Enter } from '../motion/entrance';
import { Load } from '../widget/load';
import { CLOSE, ROAST_OR_TOAST, TONE, TONES } from './messages';
import { RoastShare } from './share';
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
 *
 * Once the lines are known, Share offers them as a link and an image (FR-ROAST-07), but not on
 * sample data (FR-DEMO-05). A box that a link opened, sharing a tone (FR-ROAST-08), can be closed,
 * which takes the tone out of the URL; focus then goes to the dashboard's heading, lest it be lost
 * with the box.
 */
@Component({
  selector: 'app-roast-panel',
  imports: [Enter, Icon, RoastShare],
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
        <div class="roast-acts">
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
          @if (!sample) {
            @if (lines(); as lines) {
              @if (tone(); as tone) {
                <app-roast-share [name]="name()" [tone]="tone" [lines]="lines" />
              }
            }
          }
          @if (linked()) {
            <button type="button" class="btn ghost sm" (click)="close()">
              <app-icon name="x" />{{ CLOSE }}
            </button>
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
  private readonly document = inject(DOCUMENT);

  /** The lines to tell, unless they are not known yet. */
  readonly lines = input<string[] | undefined>(undefined);
  /** The resource's name, as GitHub spells it, such as `owner/repo`, which Share names. */
  readonly name = input.required<string>();

  protected readonly tone = this.roast.shown;
  protected readonly linked = this.roast.linked;
  protected readonly sample = inject(SAMPLE_DATA);

  protected choose(tone: Tone): void {
    this.roast.choose(tone);
  }

  protected close(): void {
    this.roast.unlink();
    const heading =
      this.document.querySelector<HTMLElement>('h1') ??
      this.document.querySelector<HTMLElement>('main');
    if (heading !== null) {
      if (!heading.hasAttribute('tabindex')) {
        heading.setAttribute('tabindex', '-1');
      }
      heading.focus();
    }
  }

  protected readonly ROAST_OR_TOAST = ROAST_OR_TOAST;
  protected readonly TONE = TONE;
  protected readonly TONES = TONES;
  protected readonly CLOSE = CLOSE;
}
