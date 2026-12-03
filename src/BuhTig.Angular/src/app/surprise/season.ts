import { Component, inject, input } from '@angular/core';
import { Motion } from '../motion/motion';
import { Season } from './seasons';

/** Pieces of confetti: where each is, in percent of the wordmark, and how far it is turned. */
const CONFETTI = [
  [-7, 10, 20],
  [3, -24, -35],
  [13, 98, 50],
  [24, -28, 10],
  [37, 106, -20],
  [50, -32, 65],
  [62, 102, 30],
  [74, -26, -50],
  [86, 100, 15],
  [97, -20, 40],
  [106, 28, -25],
  [-10, 72, 55],
  [109, 80, 5],
  [31, -14, 80],
] as const;

/**
 * What the wordmark wears on a day it marks, in playful mode (FR-PLAY-04), drawn for BuhTig
 * (CON-10): confetti at the turn of the year, a party hat on its anniversary, and braces around
 * it on Programmers' Day. It is decoration alone, so assistive technology skips it, and the
 * pointer goes through it (FR-ANIM-11). It sits over the wordmark, which keeps its place. It
 * comes in with a short entrance (≤ 800 ms) only where motion is welcome (FR-ANIM-10).
 */
@Component({
  selector: 'app-season',
  template: `
    @switch (season()) {
      @case ('new-year') {
        @for (piece of CONFETTI; track $index) {
          <i
            class="bit"
            [style.left.%]="piece[0]"
            [style.top.%]="piece[1]"
            [style.rotate.deg]="piece[2]"
            [style.--i]="$index"
          ></i>
        }
      }
      @case ('anniversary') {
        <svg class="hat" viewBox="0 0 24 30">
          <path class="cone" d="M3 28L12 7l9 21z" />
          <path class="band" d="M7.3 18h9.4M5.2 23h13.6" />
          <circle class="pom" cx="12" cy="5" r="3" />
        </svg>
      }
      @case ('programmers-day') {
        <span class="brace open">&#123;</span><span class="brace close">&#125;</span>
      }
    }
  `,
  styles: `
    :host {
      position: absolute;
      inset: 0;
      pointer-events: none;
    }
    .bit {
      position: absolute;
      width: 0.07em;
      height: 0.15em;
      border-radius: 0.02em;
      background: #4493f8;
      translate: -50% -50%;
    }
    .bit:nth-child(4n + 2) {
      width: 0.09em;
      height: 0.09em;
      border-radius: 50%;
      background: #f778ba;
    }
    .bit:nth-child(4n + 3) {
      background: #e3b341;
    }
    .bit:nth-child(4n) {
      background: #3fb950;
    }
    .hat {
      position: absolute;
      left: -0.1em;
      top: -0.3em;
      width: 0.36em;
      rotate: -18deg;
    }
    .cone {
      fill: #8957e5;
    }
    .band {
      fill: none;
      stroke: #f0f6fc;
      stroke-width: 1.6;
    }
    .pom {
      fill: #e3b341;
    }
    .brace {
      position: absolute;
      top: 0;
      color: #4493f8;
      font-weight: 500;
    }
    .open {
      right: 100%;
      margin-right: 0.06em;
    }
    .close {
      left: 100%;
      margin-left: 0.06em;
    }
    :host(.play) .bit {
      animation: drop 0.5s var(--ease) both;
      animation-delay: calc(var(--i) * 20ms);
    }
    :host(.play) .hat {
      animation: hat 0.45s 0.3s var(--ease) both;
    }
    :host(.play) .open {
      animation: open 0.45s 0.3s var(--ease) both;
    }
    :host(.play) .close {
      animation: close 0.45s 0.3s var(--ease) both;
    }
    @keyframes drop {
      from {
        opacity: 0;
        transform: translateY(-0.4em);
      }
    }
    @keyframes hat {
      from {
        opacity: 0;
        transform: translateY(-0.3em) scale(0.6);
      }
    }
    @keyframes open {
      from {
        opacity: 0;
        transform: translateX(0.25em);
      }
    }
    @keyframes close {
      from {
        opacity: 0;
        transform: translateX(-0.25em);
      }
    }
  `,
  host: { 'aria-hidden': 'true', '[class.play]': 'motion.full()' },
})
export class SeasonArt {
  protected readonly motion = inject(Motion);

  readonly season = input.required<Season>();

  protected readonly CONFETTI = CONFETTI;
}
