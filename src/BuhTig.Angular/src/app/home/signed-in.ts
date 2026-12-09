import { Component, computed, inject, input, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { catchError, map, of } from 'rxjs';
import { Avatar } from '../avatar/avatar';
import { Clock } from '../format/clock';
import { CompactNumber } from '../format/compact-number';
import { RelativeTime } from '../format/relative-time';
import { DEMO_PATH } from '../dashboard/tabs';
import { TodayRepository } from '../explore/today';
import { Header } from '../header/header';
import { Icon } from '../icon/icon';
import { RecentRepository } from '../recent/recent';
import { CharacterKeys } from '../keys/character-keys';
import { Keys, paletteKeys } from '../keys/keys';
import { ALL_SHORTCUTS, PALETTE, SHOW_ALL_SHORTCUTS } from '../keys/messages';
import { Search } from '../search/search';
import { Session } from '../session/session';
import { Seasons } from '../surprise/seasons';
import { HomeStyles } from '../styles/styles';
import { Personal } from '../shortcuts/personal';
import { pick } from '../shortcuts/pick';
import {
  FIND_DASHBOARD,
  KEYBOARD,
  LOOK_BACK,
  NOTHING_RECENT,
  NO_DASHBOARDS,
  NO_MATCHES,
  PINNED,
  PRIVATE_REPOSITORIES,
  RECENTLY_VIEWED,
  RECENT_HEADING,
  PROFILE_TEASER,
  SEE_DNA,
  SEE_PROFILE,
  SHORTCUTS_UNAVAILABLE,
  TOKEN_TEXTS,
  TOP_DASHBOARDS,
} from './signed-in-messages';
import { YEAR_IN_REVIEW, YOUR_PROFILE } from '../messages';
import { TRY_DEMO } from './messages';
import { DEMO_REVIEW, inDecember, reviewPath } from './review';

/**
 * The signed-in user's home page: their dashboards, pinned ones first, then those they opened
 * lately, which they can find by name (FR-SRCH-08); the search box; the public repositories
 * opened on this BuhTig lately, or, when there are none, a demo on sample data (FR-DEMO-01); and
 * what a personal access token would add, and the keys BuhTig answers to; and in December, years
 * in review to play (FR-HIGH-15); and beside them, the repository of the day (FR-EXPL-03).
 */
@Component({
  selector: 'app-signed-in-home',
  imports: [
    Avatar,
    CompactNumber,
    Header,
    HomeStyles,
    Icon,
    RelativeTime,
    RouterLink,
    Search,
    TodayRepository,
  ],
  templateUrl: './signed-in.html',
})
export class SignedInHome {
  private readonly session = inject(Session);
  private readonly keys = inject(Keys);

  /** The day the header's wordmark marks, if it marks one (FR-PLAY-04). */
  protected readonly season = inject(Seasons).season;

  /** What others opened here lately, once known. */
  readonly recent = input<RecentRepository[] | undefined>(undefined);

  readonly search = viewChild.required('dash', { read: Search });

  /** The user's dashboards, pins first, once the server says, or `null` if it cannot. */
  private readonly dashboards = toSignal(
    inject(Personal)
      .list()
      .pipe(
        map(({ pins, recent }) => pick(pins, recent)),
        catchError(() => of(null)),
      ),
  );

  protected readonly query = signal('');
  protected readonly shown = computed(() => {
    const query = this.query().trim().toLowerCase();
    return (this.dashboards() ?? []).filter((item) => item.name.toLowerCase().includes(query));
  });
  protected readonly empty = computed(() => {
    const dashboards = this.dashboards();
    if (dashboards === null) {
      return SHORTCUTS_UNAVAILABLE;
    }
    return dashboards === undefined || this.shown().length > 0
      ? undefined
      : dashboards.length === 0
        ? NO_DASHBOARDS
        : NO_MATCHES;
  });

  /** The colors of the feed's languages, those of the most repositories in the chart's colors. */
  protected readonly languageColor = computed(() => {
    const counts = new Map<string, number>();
    for (const { language } of this.recent() ?? []) {
      if (language) {
        counts.set(language, (counts.get(language) ?? 0) + 1);
      }
    }
    const ranked = [...counts.entries()].sort(([, a], [, b]) => b - a).slice(0, 8);
    const colors = new Map(ranked.map(([name], index) => [name, `var(--s${index + 1})`]));
    return (language: string) => colors.get(language) ?? 'var(--s-other)';
  });

  private readonly clock = inject(Clock);

  /**
   * In December, up to 3 years in review to play (FR-HIGH-15): of the user's dashboards, pinned
   * first, or else of the repositories opened here lately, or else of the demo's organization,
   * once those are known.
   */
  protected readonly reviews = computed(() => {
    if (!inDecember(this.clock.now())) {
      return [];
    }
    const dashboards = this.dashboards();
    if (dashboards === undefined) {
      return [];
    }
    if (dashboards !== null && dashboards.length > 0) {
      return dashboards
        .slice(0, 3)
        .map(({ kind, name }) => ({ link: reviewPath(kind, name), label: name }));
    }
    const recent = this.recent();
    if (recent === undefined) {
      return [];
    }
    return recent.length > 0
      ? recent
          .slice(0, 3)
          .map(({ name }) => ({ link: reviewPath('repository', name), label: name }))
      : [{ link: DEMO_REVIEW, label: TRY_DEMO }];
  });

  protected readonly token = computed(() => {
    const token = this.session.token();
    return !token ? 'none' : token.status;
  });
  protected readonly tokenText = computed(() => TOKEN_TEXTS[this.token()]);
  /** Whether to list the single-key shortcuts, which are on unless the user turned them off. */
  protected readonly singleKeys = inject(CharacterKeys).enabled;
  protected readonly paletteKeys = paletteKeys();

  /** Opens the list of every shortcut (FR-KEY-04). */
  protected showShortcuts(): void {
    this.keys.show('cheat-sheet');
  }

  protected readonly TOP_DASHBOARDS = TOP_DASHBOARDS;
  protected readonly FIND_DASHBOARD = FIND_DASHBOARD;
  protected readonly PINNED = PINNED;
  protected readonly RECENTLY_VIEWED = RECENTLY_VIEWED;
  protected readonly RECENT_HEADING = RECENT_HEADING;
  protected readonly NOTHING_RECENT = NOTHING_RECENT;
  protected readonly TRY_DEMO = TRY_DEMO;
  protected readonly DEMO_PATH = DEMO_PATH;
  protected readonly YOUR_PROFILE = YOUR_PROFILE;
  protected readonly PROFILE_TEASER = PROFILE_TEASER;
  protected readonly SEE_PROFILE = SEE_PROFILE;
  protected readonly SEE_DNA = SEE_DNA;
  protected readonly PRIVATE_REPOSITORIES = PRIVATE_REPOSITORIES;
  protected readonly KEYBOARD = KEYBOARD;
  protected readonly LOOK_BACK = LOOK_BACK;
  protected readonly YEAR_IN_REVIEW = YEAR_IN_REVIEW;
  protected readonly PALETTE = PALETTE;
  protected readonly ALL_SHORTCUTS = ALL_SHORTCUTS;
  protected readonly SHOW_ALL_SHORTCUTS = SHOW_ALL_SHORTCUTS;
}
