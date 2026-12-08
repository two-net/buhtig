import { Component, input } from '@angular/core';
import { Enter } from '../motion/entrance';
import { Load } from '../widget/load';
import { Emblem } from './emblem';
import { FOR_FUN, FOR_FUN_LABEL, PERSONALITY, Told, alsoText, meterText } from './messages';

/** What the Personality section shows: a personality, or `undefined` while its figures load. */
export interface Shown {
  told: Told | undefined;
}

/**
 * What the Personality section shows of figures whose parts are in `states` (FR-ARCH-06):
 * a skeleton while any part loads, or GitHub is still computing it (FR-REPO-10), so that the
 * personality never changes as the parts come; then what `tell` tells of those that loaded; and
 * nothing once all of them have failed.
 */
export function shownOf(states: readonly Load<unknown>[], tell: () => Told): Shown | undefined {
  if (states.some((state) => state.status === 'loading' || state.status === 'computing')) {
    return { told: undefined };
  }
  return states.some((state) => state.status === 'ready') ? { told: tell() } : undefined;
}

/** The data of `state`, if it has loaded. */
export function ready<T>(state: Load<T>): T | undefined {
  return state.status === 'ready' ? state.data : undefined;
}

/**
 * The Personality section of a dashboard's Overview sidebar (FR-ARCH-01), for everyone, marked
 * for fun: the archetype with its emblem and its number in the set, the figure it comes from,
 * the others that hold, and each score as a meter with its percent and its figure in words, never
 * by length or color alone (NFR-UX-05). Its words are interpolated, so that a language's name from
 * GitHub is escaped (NFR-SEC-03). It shows a skeleton until `told` is known, and fades in as it
 * enters, only where motion is welcome (§4.10). A Developer DNA's page shows it too (FR-DNA-05),
 * under its own heading, and with its own word that it is for fun.
 */
@Component({
  selector: 'app-personality',
  imports: [Emblem, Enter],
  template: `
    <section
      class="side-sec personality"
      aria-labelledby="personality-heading"
      appEnter="Personality"
      [appEnterReady]="told() !== undefined"
    >
      <h2 id="personality-heading">
        {{ heading() }} <span class="label">{{ FOR_FUN_LABEL }}</span>
      </h2>
      @if (told(); as told) {
        <div class="persona">
          <span class="persona-emblem"><app-emblem [name]="told.emblem" /></span>
          <div>
            <p class="persona-name">{{ told.name }}</p>
            <p class="muted small">{{ told.number }}</p>
          </div>
        </div>
        <p class="persona-line">{{ told.line }}</p>
        @if (told.also.length > 0) {
          <p class="muted small">{{ alsoText(told.also) }}</p>
        }
        @if (told.scores.length > 0) {
          <ul class="persona-scores">
            @for (score of told.scores; track score.label) {
              <li>
                <div class="persona-score">
                  <span>{{ score.label }}</span
                  >&ngsp;<strong>{{ score.percent }}%</strong>
                </div>
                <div
                  class="persona-meter"
                  role="meter"
                  aria-valuemin="0"
                  aria-valuemax="100"
                  [attr.aria-valuenow]="score.percent"
                  [attr.aria-valuetext]="meterText(score)"
                  [attr.aria-label]="score.label"
                >
                  <span [style.width.%]="score.percent"></span>
                </div>
                <p class="muted small">{{ score.figure }}</p>
              </li>
            }
          </ul>
        }
        <p class="muted small persona-fun">{{ note() }}</p>
      } @else {
        <div aria-hidden="true">
          <span class="skel line lg"></span>
          <span class="skel line"></span>
          <span class="skel line"></span>
        </div>
      }
    </section>
  `,
})
export class PersonalitySection {
  /** The personality to tell, unless its figures are still loading. */
  readonly told = input<Told | undefined>(undefined);
  /** Its heading. */
  readonly heading = input(PERSONALITY);
  /** That it is for fun, below it, and of what it is no measure. */
  readonly note = input(FOR_FUN);

  protected readonly alsoText = alsoText;
  protected readonly meterText = meterText;
  protected readonly FOR_FUN_LABEL = FOR_FUN_LABEL;
}
