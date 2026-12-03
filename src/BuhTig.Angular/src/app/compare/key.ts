import { Component, input } from '@angular/core';

/**
 * The colors of a comparison's two sides, the first's and the second's (FR-COMP-03). They are
 * never all that tells the sides apart: the first is a solid line and the second a dashed one,
 * and each is named (NFR-UX-05).
 */
export const SIDE_COLORS = ['var(--s1)', 'var(--s2)'] as const;

/** Which side of a comparison: the first, or the second. */
export type SideIndex = 0 | 1;

/**
 * The mark of a side of a comparison, as its charts draw it (FR-COMP-03): a short solid line for
 * the first, a dashed one for the second. It is decoration: the side's name is always beside it.
 */
@Component({
  selector: 'app-side-key',
  template: `
    <svg viewBox="0 0 18 4" width="18" height="4" focusable="false">
      <line x1="1" y1="2" x2="17" y2="2" [class.dashed]="side() === 1" />
    </svg>
  `,
  host: { class: 'side-key', 'aria-hidden': 'true' },
})
export class SideKey {
  readonly side = input.required<SideIndex>();
}
