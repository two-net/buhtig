import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Header } from '../header/header';
import { CharacterKeys } from '../keys/character-keys';
import { KeyList } from '../keys/key-list';
import { SINGLE_KEYS } from '../keys/messages';
import { PageStyles } from '../styles/styles';

/**
 * What BuhTig is, and that it is not GitHub's (§1.2, UI-08). It lists the keys that BuhTig
 * answers to (FR-KEY-04), and lets the user turn single-key shortcuts off (FR-KEY-06, WCAG 2.1.4).
 * It is open to everyone, even in private mode (FR-ACC-03), so that everyone can.
 */
@Component({
  selector: 'app-about',
  imports: [Header, KeyList, PageStyles, RouterLink],
  templateUrl: './about.html',
})
export class About {
  private readonly characterKeys = inject(CharacterKeys);

  protected readonly singleKeys = this.characterKeys.enabled;

  protected setSingleKeys(on: boolean): void {
    this.characterKeys.set(on);
  }

  protected readonly SINGLE_KEYS = SINGLE_KEYS;
}
