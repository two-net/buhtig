import { Component, inject } from '@angular/core';
import { Dialog } from '../dialog/dialog';
import { KeyStyles } from '../styles/keys';
import { CharacterKeys } from './character-keys';
import { KeyList } from './key-list';
import { Keys } from './keys';
import { DONE, SHORTCUTS, SINGLE_KEYS } from './messages';

/**
 * The list of shortcuts (FR-KEY-04), in a dialog over any page, which `?` opens, as do the
 * command palette and the signed-in home page. Its first control turns the single-key shortcuts
 * on or off (FR-KEY-06), so that whoever opened it by mistake can turn off what did. It comes
 * with its own code, as the command palette does (NFR-PERF-02).
 */
@Component({
  selector: 'app-cheat-sheet',
  imports: [Dialog, KeyList, KeyStyles],
  template: `
    <app-key-styles />
    <app-dialog class="cheat-sheet" [heading]="SHORTCUTS" (closed)="close()">
      <p>
        <label class="check">
          <input
            type="checkbox"
            [checked]="singleKeys()"
            (change)="characterKeys.set(box.checked)"
            #box
          />
          <span>{{ SINGLE_KEYS }}</span>
        </label>
      </p>
      <app-key-list />
      <button actions type="button" class="btn" (click)="close()">{{ DONE }}</button>
    </app-dialog>
  `,
})
export class CheatSheet {
  private readonly keys = inject(Keys);
  protected readonly characterKeys = inject(CharacterKeys);
  protected readonly singleKeys = this.characterKeys.enabled;

  protected close(): void {
    this.keys.close();
  }

  protected readonly SHORTCUTS = SHORTCUTS;
  protected readonly SINGLE_KEYS = SINGLE_KEYS;
  protected readonly DONE = DONE;
}
