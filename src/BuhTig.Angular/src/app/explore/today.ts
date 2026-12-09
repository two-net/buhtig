import { Component, DOCUMENT, computed, inject, input } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { catchError, map, of } from 'rxjs';
import { Avatar } from '../avatar/avatar';
import { Clock } from '../format/clock';
import { CompactNumber } from '../format/compact-number';
import { Icon } from '../icon/icon';
import { ExploreClient, Today } from './client';
import {
  MORE_ON_EXPLORE,
  PICKED_HERE,
  REPOSITORY_OF_THE_DAY,
  commitsIn4Weeks,
  reasonText,
} from './today-messages';
import { exploreOffered } from './offered';

/** Where the repository of the day shows: on the visitor's home page, or beside the signed-in's. */
export type TodayVariant = 'hero' | 'aside';

let count = 0;

/**
 * The repository of the day (FR-EXPL-03), on the home pages (UI-02, FR-SRCH-08): the same for
 * everyone on the day, from the public repositories opened on this BuhTig, with why it is worth a
 * look (FR-EXPL-04), its figures as BuhTig last fetched them, and a link to Explore. It is drawn in
 * HTML, with no card image, so that the home page fetches none (NFR-PERF-02). While it loads, a
 * placeholder holds its place; without one, as when nothing has been opened here, or the server
 * cannot say, it shows nothing. A private instance asks for none (FR-EXPL-06).
 */
@Component({
  selector: 'app-today',
  imports: [Avatar, CompactNumber, Icon, RouterLink],
  template: `
    @if (today(); as today) {
      <section
        class="today"
        [class.aside-card]="variant() === 'aside'"
        [class.hero-today]="variant() === 'hero'"
        [attr.aria-labelledby]="id"
      >
        <h2 [id]="id">{{ REPOSITORY_OF_THE_DAY }}</h2>
        <div class="today-name">
          <app-avatar
            [name]="today.repository.name.split('/')[0]"
            [src]="today.repository.ownerAvatarUrl"
            [size]="variant() === 'hero' ? 32 : 20"
          />
          <a [routerLink]="'/' + today.repository.name">{{ today.repository.name }}</a>
        </div>
        <p class="today-why">{{ reason() }}</p>
        @if (variant() === 'hero' && today.repository.description; as description) {
          <p class="today-desc">{{ description }}</p>
        }
        <div class="rmeta">
          @if (today.repository.language; as language) {
            <span
              ><span class="lang-dot" [style.background]="'var(--s1)'"></span>{{ language }}</span
            >
          }
          <span
            ><app-icon name="star" /><app-compact-number
              [value]="today.repository.stars"
              [plain]="true"
          /></span>
          @if (variant() === 'hero') {
            <span
              ><app-icon name="fork" /><app-compact-number
                [value]="today.repository.forks"
                [plain]="true"
            /></span>
            @if (today.repository.commits; as commits) {
              <span>{{ commitsIn4Weeks(commits) }}</span>
            }
          }
        </div>
        <p class="today-note">
          {{ PICKED_HERE }}
          <a routerLink="/-/explore">{{ MORE_ON_EXPLORE }}</a>
        </p>
      </section>
    } @else if (today() === undefined) {
      <div
        class="today today-skel"
        [class.aside-card]="variant() === 'aside'"
        [class.hero-today]="variant() === 'hero'"
        aria-hidden="true"
      ></div>
    }
  `,
  styles: `
    :host {
      display: contents;
    }
    .today h2 {
      font-size: 14px;
      font-weight: 600;
    }
    .today-name {
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
      margin-top: 8px;
    }
    .today-name a {
      overflow-wrap: anywhere;
      font-weight: 600;
    }
    .today-why {
      margin: 8px 0 0;
    }
    .today-desc {
      margin: 8px 0 0;
      color: var(--fg-muted);
    }
    .rmeta {
      margin-top: 8px;
    }
    .today-note {
      margin: 12px 0 0;
      color: var(--fg-muted);
      font-size: 12px;
    }
    .hero-today {
      max-width: 720px;
      margin: 40px auto 0;
      padding: 20px 24px;
      border: 1px solid var(--border);
      border-radius: 6px;
    }
    .hero-today h2 {
      color: var(--fg-muted);
      font-size: 12px;
      letter-spacing: 0.04em;
      text-transform: uppercase;
    }
    .hero-today .today-name a {
      font-size: 20px;
    }
    .hero-today .today-why {
      font-size: 16px;
    }
    @media (max-width: 760px) {
      .hero-today {
        margin: 32px 16px 0;
      }
    }
    .today-skel {
      height: 168px;
      background: linear-gradient(90deg, var(--skel) 0%, var(--skel-hi) 40%, var(--skel) 80%) 0 0 /
        300% 100%;
      animation: shimmer 1.4s linear infinite;
    }
    .today-skel.hero-today {
      height: 196px;
      border-color: transparent;
    }
  `,
})
export class TodayRepository {
  private readonly clock = inject(Clock);

  readonly variant = input<TodayVariant>('hero');

  protected readonly id = `today-${count++}`;

  /**
   * The repository of the day: `undefined` while it loads, and `null` once there is none to show,
   * as on a private instance, which asks for none.
   */
  protected readonly today = toSignal(
    exploreOffered(inject(DOCUMENT))
      ? inject(ExploreClient)
          .today()
          .pipe(
            map((today): Today | null => today),
            catchError(() => of(null)),
          )
      : of(null),
  );

  protected readonly reason = computed(() => {
    const today = this.today();
    return today ? reasonText(today.reason, this.clock.now()) : '';
  });

  protected readonly commitsIn4Weeks = commitsIn4Weeks;
  protected readonly REPOSITORY_OF_THE_DAY = REPOSITORY_OF_THE_DAY;
  protected readonly PICKED_HERE = PICKED_HERE;
  protected readonly MORE_ON_EXPLORE = MORE_ON_EXPLORE;
}
