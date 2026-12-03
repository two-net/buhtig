import { Injectable } from '@angular/core';

/** Where the browser keeps what "Surprise me" has opened lately. */
const KEY = 'buhtig.surprised';

/** How many of what "Surprise me" opened the browser remembers. */
export const REMEMBERED = 50;

/**
 * What "Surprise me" has opened lately, so that it comes up again only once there is nothing else
 * (FR-SRCH-10): up to 50 names, in lowercase, the latest last. The browser keeps them, and BuhTig
 * never sees them (NFR-PRIV-01). Where the browser keeps nothing, as in a private window, they
 * last until the page is loaded again.
 */
@Injectable({ providedIn: 'root' })
export class Seen {
  private names = read();

  list(): readonly string[] {
    return this.names;
  }

  /** Remembers that `name`, in lowercase, has been opened. */
  remember(name: string): void {
    const seen = name.toLowerCase();
    this.names = [...this.names.filter((other) => other !== seen), seen].slice(-REMEMBERED);
    try {
      localStorage.setItem(KEY, JSON.stringify(this.names));
    } catch {
      // As said above.
    }
  }
}

/** What the browser has kept, of what it can have. */
function read(): string[] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(kept)
      ? kept.filter((name): name is string => typeof name === 'string').slice(-REMEMBERED)
      : [];
  } catch {
    return [];
  }
}
