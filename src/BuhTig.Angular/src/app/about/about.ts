import { Component, inject } from '@angular/core';
import { Shortcut } from '../search/shortcut';
import { Header } from '../header/header';
import { PageStyles } from '../styles/styles';
import { Playful } from '../surprise/playful';

/**
 * What BuhTig is, and that it is not GitHub's (§1.2, UI-08). It names the keys that BuhTig
 * answers to, and lets the user turn `/` off (WCAG 2.1.4), and playful mode on (FR-PLAY-01). It
 * is open to everyone, even in private mode (FR-ACC-03), so that everyone can.
 */
@Component({
  selector: 'app-about',
  imports: [Header, PageStyles],
  templateUrl: './about.html',
})
export class About {
  private readonly shortcut = inject(Shortcut);
  private readonly playfulMode = inject(Playful);

  protected readonly slash = this.shortcut.enabled;
  protected readonly playful = this.playfulMode.enabled;

  protected setSlash(on: boolean): void {
    this.shortcut.set(on);
  }

  protected setPlayful(on: boolean): void {
    this.playfulMode.set(on);
  }
}
