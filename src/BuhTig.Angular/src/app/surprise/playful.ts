import { Injectable, signal } from '@angular/core';

/** Where the browser keeps that the user has turned playful mode on. */
const ON = 'buhtig.playful';

/**
 * Playful mode (FR-PLAY-01): off unless the user turns it on, on the About page. It adds a line
 * about what "Surprise me" opens, and touches on a few dates; off, nothing changes. The browser
 * keeps the choice, and BuhTig never sees it (NFR-PRIV-01).
 */
@Injectable({ providedIn: 'root' })
export class Playful {
  private readonly on = signal(isOn());
  readonly enabled = this.on.asReadonly();

  /**
   * Turns playful mode on or off. The browser's storage may be unavailable, as in a private
   * window, or full; then the choice lasts until the page is loaded again.
   */
  set(on: boolean): void {
    this.on.set(on);
    try {
      if (on) {
        localStorage.setItem(ON, '');
      } else {
        localStorage.removeItem(ON);
      }
    } catch {
      // As said above.
    }
  }
}

/** Whether playful mode is on, as it is only once the browser has kept that it is. */
function isOn(): boolean {
  try {
    return localStorage.getItem(ON) !== null;
  } catch {
    return false;
  }
}
