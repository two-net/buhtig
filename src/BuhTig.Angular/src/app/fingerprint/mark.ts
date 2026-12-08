import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { RepositoryData } from '../dashboard/data';
import { dashboardLinks } from '../dashboard/links';
import { fingerprintOf } from '../messages';
import { artScene } from './art';
import { drawnOf, markParts } from './figures';
import { PagePalette } from './page';
import { SceneView } from './scene-view';

/** Weeks to a ring of the small fingerprint, so that its 13 rings stay apart at its size. */
const GRAIN = 4;

/**
 * A repository's fingerprint, small, in its Overview's head (FR-FING-07): drawn from what the
 * Overview reads anyway, its punch card only as the cache holds it, coarser, a ring for every four
 * weeks, and leading to the fingerprint's page. Its link says what it is (NFR-UX-04). It holds its
 * place until every part has loaded or failed, so that the head does not move, and is gone once
 * all have failed.
 */
@Component({
  selector: 'app-fingerprint-mark',
  imports: [RouterLink, SceneView],
  template: `
    @if (scene(); as scene) {
      <a class="fp-mark" [routerLink]="link()" [attr.aria-label]="label()" [title]="label()">
        <app-scene [scene]="scene" />
      </a>
    } @else if (drawn().status === 'loading') {
      <span class="fp-mark skel" aria-hidden="true"></span>
    }
  `,
  styles: `
    :host {
      display: inline-flex;
      flex: none;
    }
    .fp-mark {
      display: block;
      width: 32px;
      height: 32px;
      overflow: hidden;
      border-radius: 50%;
    }
    a.fp-mark:hover {
      box-shadow: 0 0 0 2px var(--border);
    }
  `,
})
export class FingerprintMark {
  private readonly data = inject(RepositoryData);
  private readonly links = dashboardLinks();
  private readonly parts = markParts(this.data);
  private readonly palette = inject(PagePalette).current;

  protected readonly drawn = computed(() => drawnOf(this.data.repository(), this.parts));
  protected readonly scene = computed(() => {
    const drawn = this.drawn();
    return drawn.status === 'ready'
      ? artScene(drawn.figures, this.palette(), 64, GRAIN)
      : undefined;
  });
  protected readonly label = computed(() => fingerprintOf(this.data.name()));
  protected readonly link = computed(() => this.links.repository(this.data.name(), 'fingerprint'));
}
