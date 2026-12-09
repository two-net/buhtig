import { Component, computed, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Stamp } from './client';
import { OWN, UNDATED, firstOn, showAll, stampContributions } from './messages';

/** How many stamps show before "Show all". */
export const FIRST_STAMPS = 24;

/** The shapes a stamp is drawn in, as paths in a 48-unit square. */
const SHAPES = [
  // A circle.
  'M24 3a21 21 0 1 1 0 42a21 21 0 1 1 0-42z',
  // A square with round corners.
  'M10 4h28a6 6 0 0 1 6 6v28a6 6 0 0 1-6 6h-28a6 6 0 0 1-6-6v-28a6 6 0 0 1 6-6z',
  // A hexagon.
  'M24 3l18.2 10.5v21l-18.2 10.5l-18.2-10.5v-21z',
  // An octagon.
  'M16 3h16l13 13v16l-13 13h-16l-13-13v-16z',
] as const;

/** How many series colors there are to ink stamps with. */
const INKS = 8;

/** A 32-bit FNV-1a hash of `text`, the same for the same name each time. */
export function hash(text: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
}

/**
 * How the stamp of the repository `name` is drawn, the same for it each time, whatever its case:
 * its shape, its tilt, from −8° to 8°, and its ink, one of the series colors.
 */
export function stampArt(name: string): { shape: string; tilt: string; ink: string } {
  const value = hash(name.toLowerCase());
  return {
    shape: SHAPES[value % SHAPES.length],
    tilt: `${((value >>> 8) % 17) - 8}deg`,
    ink: `var(--s${((value >>> 16) % INKS) + 1})`,
  };
}

/**
 * A passport (FR-PROF-06): a stamp for each public repository contributed to in the last 52
 * weeks, the earliest first, as the server orders them, each with the repository's name, which
 * leads to its dashboard, the day of the first contribution to it in the period, in UTC, its
 * language and the contributions to it, and whether it is the user's own. Each is drawn in a shape,
 * tilt and ink of its name's, which are BuhTig's own (CON-10) and decoration alone: the words
 * say all. The first 24 show, then "Show all" shows the rest.
 */
@Component({
  selector: 'app-passport',
  imports: [RouterLink],
  template: `
    <ol class="passport">
      @for (stamp of shown(); track stamp.name) {
        @let art = artOf(stamp.name);
        <li class="stamp" [style.--ink]="art.ink" [style.--tilt]="art.tilt">
          <svg class="stamp-art" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
            <path [attr.d]="art.shape" />
          </svg>
          <a class="stamp-name" [routerLink]="'/' + stamp.name">{{ stamp.name }}</a>
          <span class="stamp-day">{{ first(stamp) }}</span>
          <span class="stamp-meta">
            @if (stamp.language) {
              <span>{{ stamp.language }}</span>
            }
            <span>{{ stampContributions(stamp.contributions) }}</span>
            @if (stamp.own) {
              <span class="label">{{ OWN }}</span>
            }
          </span>
        </li>
      }
    </ol>
    @if (hidden() > 0) {
      <div class="row">
        <button type="button" class="btn sm" (click)="all.set(true)">
          {{ showAll(stamps().length) }}
        </button>
      </div>
    }
  `,
})
export class Passport {
  readonly stamps = input.required<Stamp[]>();

  /** Whether all the stamps show, rather than the first. */
  protected readonly all = signal(false);

  protected readonly shown = computed(() =>
    this.all() ? this.stamps() : this.stamps().slice(0, FIRST_STAMPS),
  );

  protected readonly hidden = computed(() => this.stamps().length - this.shown().length);

  protected first(stamp: Stamp): string {
    return stamp.first ? firstOn(stamp.first) : UNDATED;
  }

  protected readonly artOf = stampArt;
  protected readonly stampContributions = stampContributions;
  protected readonly showAll = showAll;
  protected readonly OWN = OWN;
}
