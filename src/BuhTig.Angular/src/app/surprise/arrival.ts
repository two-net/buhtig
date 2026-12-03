import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, firstValueFrom, map, of } from 'rxjs';
import { Toasts } from '../toast/toasts';
import { Pick } from './choose';
import { Insight, insightOf } from './insight';
import { insightText } from './messages';
import { Playful } from './playful';

/** How long a line about what "Surprise me" opened stays, to be read. */
export const INSIGHT_MS = 6_000;

/**
 * How "Surprise me" opens what it picked: its dashboard, and in playful mode, once that is open,
 * one line about it from what BuhTig has cached of it, which costs GitHub nothing (FR-PLAY-03).
 * The line is a toast, which assistive technology announces, and only while the dashboard is
 * still open. It is a service of its own, since the home page goes as the dashboard comes.
 */
@Injectable({ providedIn: 'root' })
export class Arrival {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly toasts = inject(Toasts);
  private readonly playful = inject(Playful);

  open(pick: Pick): void {
    const path = `/${pick.name}`;
    const insight = this.playful.enabled() ? this.insight(pick) : undefined;
    const opened = this.router.navigateByUrl(path);
    if (insight === undefined) {
      return;
    }
    void Promise.all([opened, insight]).then(([arrived, insight]) => {
      if (arrived && insight !== undefined && this.router.url.split(/[?#]/)[0] === path) {
        this.toasts.show(insightText(insight), 'sparkle', INSIGHT_MS);
      }
    });
  }

  /** What there is to tell of `pick`, if anything. */
  private insight(pick: Pick): Promise<Insight | undefined> {
    const names = pick.name.split('/').map(encodeURIComponent).join('/');
    return firstValueFrom(
      this.http.get<{ insight?: unknown }>(`/-/api/surprise/${names}`).pipe(
        map((answer) => insightOf(answer?.insight)),
        catchError(() => of(undefined)),
      ),
    );
  }
}
