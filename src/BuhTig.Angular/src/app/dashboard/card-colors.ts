import { Injectable, signal } from '@angular/core';
import { Colors, PARTS, isColor } from './card-theme';

/** Where the browser keeps the user's own colors for cards and badges (FR-SHARE-14). */
const COLORS = 'buhtig.card-colors';

/**
 * The colors of the user's own that the Share dialog last drew a card in (FR-SHARE-14), so that
 * it offers them again, on any dashboard. The browser keeps them, and BuhTig sees them only in
 * the URLs of the images drawn in them, which hold no more (NFR-PRIV-01).
 */
@Injectable({ providedIn: 'root' })
export class CardColors {
  private readonly kept = signal(stored());

  /** The colors kept, if the user chose some. */
  readonly colors = this.kept.asReadonly();

  /**
   * Keeps `colors`. The browser's storage may be unavailable, as in a private window, or full;
   * then they are kept until the page is loaded again.
   */
  set(colors: Colors): void {
    this.kept.set(colors);
    try {
      localStorage.setItem(COLORS, JSON.stringify(colors));
    } catch {
      // As said above.
    }
  }
}

/** The colors that the browser kept, unless it kept none that are colors. */
function stored(): Colors | undefined {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(COLORS) ?? 'null');
    if (typeof kept !== 'object' || kept === null) {
      return undefined;
    }
    const colors = kept as Record<string, unknown>;
    return PARTS.every((part) => isColor(colors[part]))
      ? {
          bg: colors['bg'] as string,
          fg: colors['fg'] as string,
          accent: colors['accent'] as string,
        }
      : undefined;
  } catch {
    return undefined;
  }
}
