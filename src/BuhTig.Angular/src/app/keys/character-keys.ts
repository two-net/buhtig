import { Injectable, signal } from '@angular/core';

/**
 * Where the browser keeps that the user has turned single-key shortcuts off. It is named for `/`,
 * which it turned off alone at first, so that a choice made then still holds.
 */
const OFF = 'buhtig.slash-off';

/**
 * Whether the shortcuts of a single character are on: `/`, which focuses the search box
 * (FR-SRCH-07), `?`, which lists the shortcuts (FR-KEY-04), and `g` then a letter, which opens a
 * dashboard's tab (FR-KEY-05). Such a key is easy to press by mistake, as speech input may, so the
 * user can turn them all off at once, on the About page or in the list of shortcuts (FR-KEY-06,
 * WCAG 2.1.4). The browser keeps the choice, and BuhTig never sees it (NFR-PRIV-01).
 */
@Injectable({ providedIn: 'root' })
export class CharacterKeys {
  private readonly on = signal(isOn());
  readonly enabled = this.on.asReadonly();

  /**
   * Turns them on or off. The browser's storage may be unavailable, as in a private window, or
   * full; then the choice lasts until the page is loaded again.
   */
  set(on: boolean): void {
    this.on.set(on);
    try {
      if (on) {
        localStorage.removeItem(OFF);
      } else {
        localStorage.setItem(OFF, '');
      }
    } catch {
      // As said above.
    }
  }
}

/** Whether they are on, as they are unless the browser has kept that they are off. */
function isOn(): boolean {
  try {
    return localStorage.getItem(OFF) === null;
  } catch {
    return true;
  }
}
