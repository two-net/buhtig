import { HttpClient } from '@angular/common/http';
import { Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { catchError, map, of } from 'rxjs';
import { Icon } from '../icon/icon';
import { Arrival } from './arrival';
import { Chosen, Pick, choose, picksOf, seenAs } from './choose';
import { SURPRISE_ME, surpriseIn } from './messages';
import { Seen } from './seen';

/**
 * "Surprise me", on the visitor's home page: it opens the dashboard of a public repository or
 * organization that BuhTig has cached, picked at random, other than those it opened lately, which
 * the browser remembers (FR-SRCH-10, UI-02). Now and then its label names the language of the
 * repository it opens. It is there only while the cache holds one.
 */
@Component({
  selector: 'app-surprise',
  imports: [Icon],
  template: `
    @if (chosen(); as chosen) {
      <button type="button" (click)="open(chosen.pick)">
        <app-icon name="sparkle" />{{ label(chosen) }}
      </button>
    }
  `,
  styles: ':host { display: contents; }',
})
export class Surprise {
  private readonly seen = inject(Seen);
  private readonly arrival = inject(Arrival);

  /**
   * What to open, chosen as the page loads: `undefined` until the server has picked, and while
   * the cache holds nothing, or when the server cannot say, which hides the button.
   */
  protected readonly chosen = toSignal(
    inject(HttpClient)
      .get<{ picks?: unknown }>('/-/api/surprise')
      .pipe(
        map((answer) => choose(picksOf(answer?.picks), this.seen.list())),
        catchError(() => of(undefined)),
      ),
  );

  protected label(chosen: Chosen): string {
    return chosen.language === undefined ? SURPRISE_ME : surpriseIn(chosen.language);
  }

  protected open(pick: Pick): void {
    this.seen.remember(seenAs(pick));
    this.arrival.open(pick);
  }
}
