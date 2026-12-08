import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Playful } from '../surprise/playful';

/** Where the browser keeps the tone of Roast or toast, while it is on (FR-ROAST-01). */
const TONE = 'buhtig.roast-or-toast';

/** The query parameter of a link that shares Roast or toast in a tone (FR-ROAST-08). */
export const TONE_PARAMETER = 'tone';

/** What Roast or toast says of a dashboard's resource: praise, or a tease (FR-ROAST-02). */
export type Tone = 'toast' | 'roast';

/**
 * Roast or toast (FR-ROAST-01): off unless the user turns it on, on a dashboard in playful mode
 * (FR-PLAY-01). It starts with Toast, and Roast is a further choice (FR-ROAST-02). The browser
 * keeps the choice, and BuhTig never sees it (NFR-PRIV-01). With playful mode off, nothing of it
 * shows, but the choice stays for when it is on again.
 *
 * A link that shares it, with `?tone=toast` or `?tone=roast` (FR-ROAST-08), shows it in that tone
 * whether or not playful mode is on, and keeps nothing in the browser: its tone is the URL's, and
 * choosing another changes the URL alone.
 */
@Injectable({ providedIn: 'root' })
export class RoastOrToast {
  private readonly playful = inject(Playful).enabled;
  private readonly router = inject(Router);
  private readonly chosen = signal(stored());

  /** The tone chosen, if Roast or toast is on, whether or not playful mode is. */
  readonly tone = this.chosen.asReadonly();

  /** The tone that the URL shares, if it shares one (FR-ROAST-08). */
  readonly linked = computed(() =>
    toneOf(
      this.router.lastSuccessfulNavigation()?.finalUrl?.queryParamMap.get(TONE_PARAMETER) ?? null,
    ),
  );

  /**
   * The tone that dashboards show: the URL's, if it shares one, or else the one chosen, if Roast
   * or toast is on and so is playful mode.
   */
  readonly shown = computed(() => this.linked() ?? (this.playful() ? this.chosen() : undefined));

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

  /**
   * Shows `tone`: in the URL, if it shares a tone, so that the browser keeps nothing of a link
   * opened (FR-ROAST-08), or else as the tone chosen.
   */
  choose(tone: Tone): void {
    if (this.linked() === undefined) {
      this.set(tone);
    } else {
      this.link(tone);
    }
  }

  /** Takes the tone out of the URL, if it shares one, as a link's box closes (FR-ROAST-08). */
  unlink(): void {
    if (this.linked() !== undefined) {
      this.link(null);
    }
  }

  /**
   * The URL with `tone` as the tone it shares, or none, in place of this one in the history, so
   * that Back does not step through tones.
   */
  private link(tone: Tone | null): void {
    const url = this.router.parseUrl(this.router.url);
    const params = { ...url.queryParams };
    if (tone === null) {
      delete params[TONE_PARAMETER];
    } else {
      params[TONE_PARAMETER] = tone;
    }
    url.queryParams = params;
    void this.router.navigateByUrl(url, { replaceUrl: true });
  }
}

/** `value` as a tone, if it is one. */
function toneOf(value: string | null): Tone | undefined {
  return value === 'toast' || value === 'roast' ? value : undefined;
}

/** The tone that the browser kept, unless it kept none it knows. */
function stored(): Tone | undefined {
  try {
    return toneOf(localStorage.getItem(TONE));
  } catch {
    return undefined;
  }
}
