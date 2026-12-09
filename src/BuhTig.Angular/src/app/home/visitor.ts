import { Component, computed, inject, input, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Account } from '../account/account';
import { TodayRepository } from '../explore/today';
import { Clock } from '../format/clock';
import { Icon } from '../icon/icon';
import { RecentRepository } from '../recent/recent';
import { Search } from '../search/search';
import { Seasons } from '../surprise/seasons';
import { Surprise } from '../surprise/surprise';
import { Wordmark } from '../wordmark/wordmark';
import { DEMO_PATH } from '../dashboard/tabs';
import {
  FEATURES,
  HEADLINE,
  LEDE,
  NOT_AFFILIATED,
  PLAY_DEMO_REVIEW,
  TRY,
  TRY_DEMO,
  playReviewOf,
} from './messages';
import { DEMO_REVIEW, inDecember, reviewPath } from './review';

/**
 * The visitor's home page (UI-02): BuhTig's wordmark, what it does, and the search box with "Show
 * dashboard", repositories to try that others opened here lately, or, when there are none, a demo
 * on sample data (FR-DEMO-01), and "Surprise me" (FR-SRCH-10), and in December, a year in review
 * to play (FR-HIGH-15). Below, the repository of the day (FR-EXPL-03), what BuhTig shows, and a
 * footer with About and Privacy, which says that BuhTig is not GitHub's (UI-08).
 */
@Component({
  selector: 'app-visitor-home',
  imports: [Account, Icon, RouterLink, Search, Surprise, TodayRepository, Wordmark],
  template: `
    <header class="site-hdr">
      <a class="brandmark" routerLink="/" aria-label="BuhTig home">BuhTig</a>
      <nav aria-label="Site">
        <a routerLink="/-/about">About</a>
        <a routerLink="/-/privacy">Privacy</a>
      </nav>
      <div class="hdr-right"><app-account /></div>
    </header>
    <main id="main" tabindex="-1">
      <section class="hero" aria-labelledby="hero-title">
        <app-wordmark [play]="entrance()" [season]="season()" />
        <h1 id="hero-title">{{ HEADLINE }}</h1>
        <p class="lede">{{ LEDE }}</p>
        <div class="hero-form">
          <app-search variant="hero" [focusOnDesktop]="true" />
        </div>
        <div class="hero-more">
          @if (tries().length > 0) {
            <span>{{ TRY }}</span>
            @for (repository of tries(); track repository.name) {
              <a [routerLink]="'/' + repository.name">{{ repository.name }}</a>
            }
          } @else if (recent()) {
            <a [routerLink]="DEMO_PATH"><app-icon name="sparkle" />{{ TRY_DEMO }}</a>
          }
          @defer (on immediate) {
            <app-surprise />
          }
        </div>
        @if (review(); as review) {
          <p class="hero-review">
            <a [routerLink]="review.link"><app-icon name="play" />{{ review.label }}</a>
          </p>
        }
      </section>
      <!-- Its code comes once the page has shown, apart from the home page's (NFR-PERF-01). -->
      @defer (on immediate) {
        <app-today />
      }
      <section class="features" aria-label="What BuhTig shows">
        @for (feature of FEATURES; track feature.title) {
          <div class="feature">
            <div class="f-icon"><app-icon [name]="feature.icon" /></div>
            <h2>{{ feature.title }}</h2>
            <p>{{ feature.text }}</p>
          </div>
        }
      </section>
    </main>
    <footer class="site-foot">
      <span class="brandmark" aria-hidden="true">BuhTig</span>
      <nav aria-label="About BuhTig">
        <a routerLink="/-/about">About</a>
        <a routerLink="/-/privacy">Privacy</a>
      </nav>
      <span>{{ NOT_AFFILIATED }}</span>
    </footer>
  `,
})
export class VisitorHome {
  /** What others opened here lately, once known. */
  readonly recent = input<RecentRepository[] | undefined>(undefined);
  /** Whether the wordmark makes its entrance. */
  readonly entrance = input(false);

  readonly search = viewChild.required(Search);

  /** The day the wordmark marks, if it marks one (FR-PLAY-04). */
  protected readonly season = inject(Seasons).season;

  private readonly clock = inject(Clock);

  /**
   * In December, a year in review to play (FR-HIGH-15): of the repository opened here last, or
   * else of the demo's organization, once what was opened here is known.
   */
  protected readonly review = computed(() => {
    const recent = this.recent();
    if (!inDecember(this.clock.now()) || recent === undefined) {
      return undefined;
    }
    const [last] = recent;
    return last
      ? { link: reviewPath('repository', last.name), label: playReviewOf(last.name) }
      : { link: DEMO_REVIEW, label: PLAY_DEMO_REVIEW };
  });

  /** The 3 repositories opened here last, to try. */
  protected tries(): RecentRepository[] {
    return (this.recent() ?? []).slice(0, 3);
  }

  protected readonly HEADLINE = HEADLINE;
  protected readonly LEDE = LEDE;
  protected readonly TRY = TRY;
  protected readonly TRY_DEMO = TRY_DEMO;
  protected readonly DEMO_PATH = DEMO_PATH;
  protected readonly FEATURES = FEATURES;
  protected readonly NOT_AFFILIATED = NOT_AFFILIATED;
}
