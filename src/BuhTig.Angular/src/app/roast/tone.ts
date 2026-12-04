import { Injectable, computed, inject, signal } from '@angular/core';
import { Playful } from '../surprise/playful';

/** Where the browser keeps the tone of Roast or toast, while it is on (FR-ROAST-01). */
const TONE = 'buhtig.roast-or-toast';

/** What Roast or toast says of a dashboard's resource: praise, or a tease (FR-ROAST-02). */
export type Tone = 'toast' | 'roast';

/**
 * Roast or toast (FR-ROAST-01): off unless the user turns it on, on a dashboard in playful mode
 * (FR-PLAY-01). It starts with Toast, and Roast is a further choice (FR-ROAST-02). The browser
 * keeps the choice, and BuhTig never sees it (NFR-PRIV-01). With playful mode off, nothing of it
 * shows, but the choice stays for when it is on again.
 */
@Injectable({ providedIn: 'root' })
export class RoastOrToast {
  private readonly playful = inject(Playful).enabled;
  private readonly chosen = signal(stored());

  /** The tone chosen, if Roast or toast is on, whether or not playful mode is. */
  readonly tone = this.chosen.asReadonly();

  /** The tone that dashboards show, if Roast or toast is on and so is playful mode. */
  readonly shown = computed(() => (this.playful() ? this.chosen() : undefined));

  /**
   * Turns Roast or toast on with `tone`, or off. Off, the tone is forgotten, so that it starts
   * with Toast again. The browser's storage may be unavailable, as in a private window, or
   * full; then the choice lasts until the page is loaded again.
   */
  set(tone: Tone | undefined): void {
    this.chosen.set(tone);
    try {
      if (tone) {
        localStorage.setItem(TONE, tone);
      } else {
        localStorage.removeItem(TONE);
      }
    } catch {
      // As said above.
    }
  }
}

/** The tone that the browser kept, unless it kept none it knows. */
function stored(): Tone | undefined {
  try {
    const tone = localStorage.getItem(TONE);
    return tone === 'toast' || tone === 'roast' ? tone : undefined;
  } catch {
    return undefined;
  }
}
