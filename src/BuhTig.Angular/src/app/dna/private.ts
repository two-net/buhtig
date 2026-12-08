import { Injectable, computed, inject, signal } from '@angular/core';
import { Session } from '../session/session';

/** Where the browser keeps that the user counts their private contributions (FR-DNA-04). */
const KEY = 'buhtig.dna-private';

/** Whether the browser keeps that the user chose to count private contributions. */
function stored(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    // The browser's storage may be unavailable, as in a private window.
    return false;
  }
}

/**
 * Whether a Developer DNA counts the user's private contributions (FR-DNA-04): off unless they
 * turn it on, and offered only while they have a valid personal access token, which reads them.
 * The browser keeps the choice, and BuhTig never sees it but in what it is asked.
 */
@Injectable({ providedIn: 'root' })
export class PrivateWork {
  private readonly session = inject(Session);
  private readonly chosen = signal(stored());

  /** Whether the user may count private contributions: they have a valid token. */
  readonly offered = computed(() => this.session.token()?.status === 'valid');

  /** Whether the user chose to, whether or not they may. */
  readonly on = this.chosen.asReadonly();

  /** Whether a DNA is to count private contributions: offered, and chosen. */
  readonly asked = computed(() => this.offered() && this.chosen());

  /**
   * Counts private contributions, or no longer does. The browser's storage may be unavailable,
   * or full; then the choice lasts until the page is loaded again.
   */
  set(on: boolean): void {
    this.chosen.set(on);
    try {
      if (on) {
        localStorage.setItem(KEY, '1');
      } else {
        localStorage.removeItem(KEY);
      }
    } catch {
      // As said above.
    }
  }
}
