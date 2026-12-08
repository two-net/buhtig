import { Component, computed, input } from '@angular/core';

/**
 * The emblems of a personality's archetypes (§4.22), BuhTig's own art (CON-10), on a 24-unit grid,
 * path for path as the archetype card draws them (`src/BuhTig/src/card/draw/archetype.rs`). They
 * are apart from BuhTig's icons, which every page loads, as only the dashboards show them.
 */
const EMBLEMS = {
  /** A Developer DNA's alone (Table 4-10). */
  architect: [
    'M3.5 9.5L12 4l8.5 5.5z',
    'M6.5 9.5v8M10.2 9.5v8M13.8 9.5v8M17.5 9.5v8',
    'M4.5 17.5h15M3 20.5h18',
  ],
  hero: [
    'M9.5 6a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0 -5 0',
    'M2.5 17.5a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0 -5 0',
    'M16.5 17.5a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0 -5 0',
    'M10.7 8.2l-4.4 7M13.3 8.2l4.4 7M7.5 17.5h9',
  ],
  anchor: [
    'M10 5a2 2 0 1 0 4 0a2 2 0 1 0 -4 0',
    'M12 7v13.5M8 10.5h8',
    'M4.5 13.5a7.5 7.5 0 0 0 15 0M3 15l1.5-1.5L6 15M18 15l1.5-1.5L21 15',
  ],
  moon: [
    'M19.5 14.5A8 8 0 1 1 9.5 4.5a6.5 6.5 0 0 0 10 10z',
    'M17 3l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6z',
  ],
  sun: [
    'M8 12a4 4 0 1 0 8 0a4 4 0 1 0 -8 0',
    'M12 2.5V5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8',
  ],
  globe: [
    'M3.5 12a8.5 8.5 0 1 0 17 0a8.5 8.5 0 1 0 -17 0',
    'M12 3.5c-2.5 2.3-3.8 5.1-3.8 8.5s1.3 6.2 3.8 8.5M12 3.5c2.5 2.3 3.8 5.1 3.8 8.5s-1.3 6.2-3.8 8.5',
    'M3.5 12h17M5.2 7.5h13.6M5.2 16.5h13.6',
  ],
  peak: ['M2.5 19.5l6.5-11 4 6.5 2.5-3.5 6 8z', 'M15.5 5.5a2 2 0 1 0 4 0a2 2 0 1 0 -4 0'],
  gear: [
    'M5.5 12a6.5 6.5 0 1 0 13 0a6.5 6.5 0 1 0 -13 0',
    'M9.5 12a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0 -5 0',
    'M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8',
  ],
  magnifier: [
    'M4 10.5a6.5 6.5 0 1 0 13 0a6.5 6.5 0 1 0 -13 0',
    'M15.2 15.2l5.3 5.3',
    'M9 10.5a1.5 2 0 1 0 3 0a1.5 2 0 1 0 -3 0M7.8 9l1.4.6M13.2 9l-1.4.6M7.8 12.2l1.4-.6M13.2 12.2l-1.4-.6',
  ],
  check: ['M3.5 12a8.5 8.5 0 1 0 17 0a8.5 8.5 0 1 0 -17 0', 'M8 12.3l2.7 2.7L16 9.5'],
  shield: ['M12 3l7.5 3v5.5c0 4.6-3.2 8.2-7.5 9.5-4.3-1.3-7.5-4.9-7.5-9.5V6z', 'M12 7.5v9'],
  wind: ['M3 8.5h10.5a2.5 2.5 0 1 0-2.5-2.5', 'M3 12.5h15a2.5 2.5 0 1 1-2.5 2.5', 'M3 16.5h7'],
  compass: ['M3.5 12a8.5 8.5 0 1 0 17 0a8.5 8.5 0 1 0 -17 0', 'M15.5 8.5l-2 5-5 2 2-5z'],
  hive: [
    'M12 5.5l3.5 2v4l-3.5 2-3.5-2v-4z',
    'M8.5 11.5l3.5 2v4l-3.5 2-3.5-2v-4z',
    'M15.5 11.5l3.5 2v4l-3.5 2-3.5-2v-4z',
  ],
  target: [
    'M3.5 12a8.5 8.5 0 1 0 17 0a8.5 8.5 0 1 0 -17 0',
    'M7 12a5 5 0 1 0 10 0a5 5 0 1 0 -10 0',
    'M10.5 12a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0 -3 0',
  ],
  anvil: [
    'M3.5 7.5h12c.5 2 2.5 3.5 5 3.5h-5.5l-1 3.5h-4L9 11H6.5c-1.7 0-3-1.3-3-3z',
    'M7.5 19h9M10 14.5L8.5 19M14 14.5l1.5 4.5',
  ],
  lighthouse: [
    'M10 20.5l1-12h2l1 12z',
    'M10.5 8.5h3V6h-3zM11 6l1-1.5L13 6',
    'M15.5 6l4.5-1.5M15.5 8.5l4.5 1.5M8.5 6L4 4.5M8.5 8.5L4 10',
    'M6.5 20.5h11',
  ],
  books: [
    'M4.5 4.5h4v15h-4zM8.5 4.5h4v15h-4z',
    'M14 5.3l3.9-1 3.6 14.4-3.9 1z',
    'M4.5 8h8M4.5 16h8',
  ],
} satisfies Record<string, string[]>;

export type EmblemName = keyof typeof EMBLEMS;

/**
 * An archetype's emblem, drawn as BuhTig's icons are, 16 px square unless `--icon` says otherwise,
 * in the color of the text around it. It is decoration: the archetype is always named beside it.
 */
@Component({
  selector: 'app-emblem',
  template: `
    <svg viewBox="0 0 24 24" focusable="false">
      @for (path of paths(); track $index) {
        <path [attr.d]="path" />
      }
    </svg>
  `,
  styles: `
    :host {
      display: inline-flex;
      flex: none;
      width: var(--icon, 16px);
      height: var(--icon, 16px);
    }
    svg {
      width: 100%;
      height: 100%;
      fill: none;
      stroke: currentColor;
      stroke-width: 1.7;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
  `,
  host: { 'aria-hidden': 'true' },
})
export class Emblem {
  readonly name = input.required<EmblemName>();

  protected readonly paths = computed(() => EMBLEMS[this.name()]);
}
