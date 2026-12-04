import { EnvironmentInjector, Injectable, afterNextRender, inject, signal } from '@angular/core';

/** What the keyboard opens over the page: the command palette, or the list of shortcuts. */
export type KeyDialog = 'palette' | 'cheat-sheet';

/**
 * Which of the keyboard's dialogs is open, if any: the command palette (FR-KEY-01) or the list of
 * shortcuts (FR-KEY-04). Their keys open them, and so may any page, as the signed-in home page's
 * "All shortcuts" does.
 */
@Injectable({ providedIn: 'root' })
export class Keys {
  private readonly injector = inject(EnvironmentInjector);
  private readonly open = signal<KeyDialog | undefined>(undefined);
  readonly shown = this.open.asReadonly();

  show(dialog: KeyDialog): void {
    this.open.set(dialog);
  }

  close(): void {
    this.open.set(undefined);
  }

  /**
   * Closes the dialog, then runs `command` once it is gone, so that focus is back where it was
   * before the dialog opened, as the command starts: a page it opens then moves focus to its
   * heading, as one opened with a link does (WCAG 2.4.3).
   */
  closeThen(command: () => void): void {
    this.close();
    afterNextRender(command, { injector: this.injector });
  }
}

/** Whether `target` takes text, so that a key typed there is meant for it. */
export function isField(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || target.matches('input, textarea, select'))
  );
}

/** Whether `target` is in a modal dialog, whose keys are its own. */
export function inDialog(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('[aria-modal="true"]') !== null;
}

/**
 * Whether `event` may be a shortcut of a single character, such as `/`: not typed in a text field
 * or a dialog, nor with Ctrl, Alt or ⌘, nor held down, nor while an input method composes text,
 * nor taken already (FR-KEY-06). Then it is the user's or their screen reader's.
 */
export function isSingleKey(event: KeyboardEvent): boolean {
  return (
    !(event.ctrlKey || event.metaKey || event.altKey) &&
    !event.repeat &&
    !event.isComposing &&
    !event.defaultPrevented &&
    !isField(event.target) &&
    !inDialog(event.target)
  );
}

/** Whether the browser runs on Apple's systems, whose keyboards have ⌘ where others have Ctrl. */
export function isApple(): boolean {
  if (typeof navigator === 'undefined') {
    return false;
  }
  const agent = navigator as Navigator & { userAgentData?: { platform?: string } };
  return /mac|iphone|ipad|ipod/i.test(agent.userAgentData?.platform || navigator.platform || '');
}

/**
 * Whether `event` is the command palette's key: ⌘K on Apple's systems, Ctrl+K elsewhere
 * (FR-KEY-01). It types nothing, so it works in a text field too. Ctrl+K on Apple's deletes to the
 * end of the line there, and is left to it. On a keyboard without Latin letters, it is the key
 * where K is.
 */
export function isPaletteKey(event: KeyboardEvent): boolean {
  const command = isApple() ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
  if (!command || event.altKey || event.shiftKey) {
    return false;
  }
  return /^[a-z]$/i.test(event.key) ? event.key.toLowerCase() === 'k' : event.code === 'KeyK';
}

/** The keys of the command palette, as the user's keyboard names them. */
export function paletteKeys(): string[] {
  return isApple() ? ['⌘', 'K'] : ['Ctrl', 'K'];
}
