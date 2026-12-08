import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import { Component, computed, effect, inject, input } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { Observable, catchError, of, throwError } from 'rxjs';
import { Center } from '../center/center';
import { exactDay } from '../format/format';
import { Header } from '../header/header';
import { Icon } from '../icon/icon';
import { TITLES } from '../messages';
import { FOR_FUN_LABEL } from '../personality/messages';
import { DnaStyles } from '../styles/styles';
import { load } from '../widget/load';
import { DnaClient, SharedCard, sharedImageUrl } from './client';
import {
  FOR_FUN,
  INCLUDES_PRIVATE,
  MAKE_YOUR_OWN,
  NOT_SHARED,
  NOT_SHARED_TEXT,
  asOf,
  dnaAlt,
  dnaOf,
} from './messages';

/**
 * A shared Developer DNA card's page, at `/-/dna/{slug}` (FR-SHARE-22): the card, as its user
 * shared it, with its alternative text, that it is for fun, and a link for whoever sees it to make
 * their own. Anyone with its link may see it, and no one is to index it. Once its user stops
 * sharing it, or deletes their data, it says that no card is shared there.
 */
@Component({
  selector: 'app-shared-dna',
  imports: [Center, DnaStyles, Header, Icon, RouterLink],
  template: `
    <app-dna-styles />
    <app-header />
    <main id="main" class="page" tabindex="-1">
      @switch (state().status) {
        @case ('ready') {
          @if (card(); as card) {
            <div class="container dna-shared">
              <h1>
                {{ dnaOf(card.login) }} <span class="label">{{ FOR_FUN_LABEL }}</span>
              </h1>
              <div class="share-card dna-preview">
                <img [src]="image()" [alt]="alt()" width="1200" height="630" />
              </div>
              <p class="help">
                {{ FOR_FUN }}.
                @if (card.private) {
                  {{ INCLUDES_PRIVATE }}.
                }
                {{ asOf(card) }}.
              </p>
              <div class="row">
                <a class="btn primary" routerLink="/-/me/dna"
                  ><app-icon name="sparkle" />{{ MAKE_YOUR_OWN }}</a
                >
              </div>
            </div>
          } @else {
            <app-center icon="alert" [heading]="NOT_SHARED" [text]="NOT_SHARED_TEXT">
              <div class="row">
                <a class="btn primary" routerLink="/-/me/dna">{{ MAKE_YOUR_OWN }}</a>
              </div>
            </app-center>
          }
        }
        @case ('error') {
          <app-center icon="alert" [heading]="NOT_SHARED" [text]="NOT_SHARED_TEXT">
            <div class="row">
              <a class="btn primary" routerLink="/-/me/dna">{{ MAKE_YOUR_OWN }}</a>
            </div>
          </app-center>
        }
        @default {
          <div class="container dna-shared" aria-busy="true">
            <span class="skel line lg"></span>
            <div class="share-card dna-preview skel"></div>
          </div>
        }
      }
    </main>
  `,
})
export class SharedDna {
  private readonly client = inject(DnaClient);
  private readonly title = inject(Title);

  /** The card's slug, from its link. */
  readonly id = input.required<string>();

  /** The card, or `null` if no card is shared at its link. */
  protected readonly state = load((): Observable<SharedCard | null> =>
    this.client
      .shared(this.id())
      .pipe(
        catchError((error: unknown) =>
          error instanceof HttpErrorResponse && error.status === HttpStatusCode.NotFound
            ? of(null)
            : throwError(() => error),
        ),
      ),
  ).state;

  protected readonly card = computed(() => {
    const state = this.state();
    return state.status === 'ready' ? state.data : undefined;
  });

  protected readonly image = computed(() => sharedImageUrl(this.id(), 'large', 'svg'));

  protected readonly alt = computed(() => {
    const card = this.card();
    return card ? dnaAlt(card.login, card.dna, card.private) : '';
  });

  constructor() {
    // UI-04: the page's title names whose card it is, once that is known.
    effect(() => {
      const card = this.card();
      if (card) {
        this.title.setTitle(`${dnaOf(card.login)} · ${TITLES.home}`);
      }
    });
  }

  protected asOf(card: SharedCard): string {
    return asOf(new Date(card.as_of));
  }

  protected readonly dnaOf = dnaOf;
  protected readonly FOR_FUN = FOR_FUN;
  protected readonly FOR_FUN_LABEL = FOR_FUN_LABEL;
  protected readonly INCLUDES_PRIVATE = INCLUDES_PRIVATE;
  protected readonly MAKE_YOUR_OWN = MAKE_YOUR_OWN;
  protected readonly NOT_SHARED = NOT_SHARED;
  protected readonly NOT_SHARED_TEXT = NOT_SHARED_TEXT;
}
