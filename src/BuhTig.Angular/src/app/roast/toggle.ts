import { Component, computed, inject } from '@angular/core';
import { Icon } from '../icon/icon';
import { ROAST_OR_TOAST } from './messages';
import { RoastOrToast } from './tone';

/**
 * The toggle of Roast or toast in a dashboard's head (FR-ROAST-01), which turns it on with Toast
 * (FR-ROAST-02), or off.
 */
@Component({
  selector: 'app-roast-toggle',
  imports: [Icon],
  template: `
    <button type="button" class="btn ghost sm" [attr.aria-pressed]="on()" (click)="toggle()">
      <app-icon name="sparkle" />{{ ROAST_OR_TOAST }}
    </button>
  `,
  styles: ':host { display: contents; }',
})
export class RoastToggle {
  private readonly roast = inject(RoastOrToast);

  protected readonly on = computed(() => this.roast.tone() !== undefined);

  protected toggle(): void {
    this.roast.set(this.on() ? undefined : 'toast');
  }

  protected readonly ROAST_OR_TOAST = ROAST_OR_TOAST;
}
