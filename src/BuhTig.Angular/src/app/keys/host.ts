import { Component, DestroyRef, inject } from '@angular/core';
import { CharacterKeys } from './character-keys';
import { CheatSheet } from './cheat-sheet';
import { Commands } from './commands';
import { Keys, inDialog, isPaletteKey, isSingleKey } from './keys';
import { Palette } from './palette';

/** How long `g` waits for the letter of a tab (FR-KEY-05). */
export const SEQUENCE_MS = 1500;

/** Keys that are only held with others, which leave a sequence waiting. */
const MODIFIERS = ['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'AltGraph'];

/**
 * The keys that BuhTig answers to on every page, once for the whole app, and the dialogs they
 * open over it (§4.21): ⌘K or Ctrl+K opens the command palette (FR-KEY-01), `?` the list of
 * shortcuts (FR-KEY-04), and `g` then a letter a tab of the dashboard shown (FR-KEY-05). `?` and
 * `g` are left to a text field, to a dialog and to the user's screen reader, and are off while
 * the user has turned single-key shortcuts off (FR-KEY-06). Whatever key it does not answer to
 * goes on as if it were not there.
 *
 * The dialogs come with their own code, loaded as one first opens, apart from the home page's
 * (NFR-PERF-02).
 */
@Component({
  selector: 'app-keys',
  imports: [CheatSheet, Palette],
  template: `
    @switch (shown()) {
      @case ('palette') {
        @defer (on immediate) {
          <app-palette />
        }
      }
      @case ('cheat-sheet') {
        @defer (on immediate) {
          <app-cheat-sheet />
        }
      }
    }
  `,
  host: { '(document:keydown)': 'press($event)' },
})
export class KeyHost {
  private readonly keys = inject(Keys);
  private readonly singleKeys = inject(CharacterKeys).enabled;
  private readonly commands = inject(Commands);

  protected readonly shown = this.keys.shown;

  /** Whether `g` was pressed, and waits for the next key, until this timer goes off. */
  private waiting: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stopWaiting());
  }

  protected press(event: KeyboardEvent): void {
    if (isPaletteKey(event)) {
      this.stopWaiting();
      this.togglePalette(event);
      return;
    }
    if (MODIFIERS.includes(event.key)) {
      return;
    }
    const after = this.waiting !== undefined;
    this.stopWaiting();
    if (!this.singleKeys() || !isSingleKey(event)) {
      return;
    }
    if (after) {
      const command = this.commands.withKeys('g', event.key);
      if (command !== undefined) {
        event.preventDefault();
        if (!command.current && !command.disabled) {
          command.run();
        }
        return;
      }
    }
    if (event.key === '?') {
      event.preventDefault();
      this.keys.show('cheat-sheet');
    } else if (event.key === 'g' && this.commands.startsWith('g')) {
      event.preventDefault();
      this.waiting = setTimeout(() => (this.waiting = undefined), SEQUENCE_MS);
    }
  }

  /**
   * Opens the palette, or closes it if it is open: from anywhere, and in place of the list of
   * shortcuts, but not over another dialog, whose keys are its own.
   */
  private togglePalette(event: KeyboardEvent): void {
    const shown = this.shown();
    if (shown === undefined && inDialog(event.target)) {
      return;
    }
    event.preventDefault();
    if (shown === 'palette') {
      this.keys.close();
    } else {
      this.keys.show('palette');
    }
  }

  private stopWaiting(): void {
    clearTimeout(this.waiting);
    this.waiting = undefined;
  }
}
