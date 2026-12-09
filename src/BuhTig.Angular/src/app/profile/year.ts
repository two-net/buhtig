import { Component, DOCUMENT, Signal, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Column, ColumnChart } from '../chart/columns';
import { Segment, SplitBar } from '../chart/stack';
import { ChartTable } from '../chart/table';
import { ticks } from '../chart/ticks';
import { Clock } from '../format/clock';
import { CompactNumber } from '../format/compact-number';
import { exactNumber } from '../format/format';
import { RelativeTime } from '../format/relative-time';
import { Icon, IconName } from '../icon/icon';
import { currentStreak, weekStart } from '../streaks/streaks';
import { Load, Loader, emptyWhen } from '../widget/load';
import { Loaded, Widget } from '../widget/widget';
import { Year } from './client';
import {
  CONTRIBUTED,
  CONTRIBUTIONS,
  CONTRIBUTIONS_PER_WEEK,
  LANGUAGES,
  LANGUAGES_HEADERS,
  LANGUAGES_NOTE,
  LATEST_RELEASES,
  LONGEST_STREAK,
  NONE,
  NO_CONTRIBUTED,
  NO_CONTRIBUTIONS,
  NO_LANGUAGES,
  NO_OWNED,
  NO_RELEASES,
  NO_STAMPS,
  OF_52,
  OTHER,
  OWNED,
  PASSPORT,
  PASSPORT_NOTE,
  PULLS,
  QUIET_YEAR,
  RELEASES,
  REVIEWS,
  STREAKS,
  WEEKS_HEADERS,
  YEAR_IN_FIGURES,
  commitsUnit,
  contributedText,
  contributionsUnit,
  currentStreakText,
  languagesSummary,
  longestStreakText,
  madeWith,
  mergedText,
  passportSummary,
  periodText,
  releasesText,
  runOf,
  stars,
  weekOf,
  weeksLabel,
  weeksSummary,
  yearOf,
} from './messages';
import { Passport } from './passport';

/** How many series colors there are, one for each language shown. */
const SERIES = 8;

/** A week, in milliseconds. */
const WEEK_MS = 7 * 24 * 60 * 60 * 1_000;

/** The fewest weeks in a row with contributions that make a current streak worth telling. */
const MIN_STREAK = 2;

/** `data`, loaded already, as a widget takes it. */
function loaded<T>(data: Signal<T>): Loader<T> {
  return {
    state: computed((): Load<T> => ({ status: 'ready', data: data() })),
    retry: () => undefined,
  };
}

/**
 * A user's last 52 weeks on GitHub, as their profile tells them, in the manner of Highlights
 * (FR-PROF-01), in a panel laid out as theirs is, to screenshot well, with its heading, the period
 * it covers and where it comes from, on their own page and on the page of the profile they
 * published alike: their
 * figures, which count up as they come into view; their contributions per week, with their
 * longest streak and the one they are on as of when the year was read (FR-PROF-03); their
 * languages, and lists of their own most starred repositories and of others' they contributed to
 * most, each with its figures (FR-PROF-04); their latest releases (FR-PROF-05); and their passport (FR-PROF-06). Each chart
 * says what it shows in a sentence, and shows its data as a table on request (NFR-UX-04).
 *
 * Its lists name public repositories alone, as the server tells them, and link to their
 * dashboards. Text from GitHub is only ever text (NFR-SEC-03).
 */
@Component({
  selector: 'app-profile-year',
  imports: [
    ColumnChart,
    CompactNumber,
    Icon,
    Loaded,
    Passport,
    RelativeTime,
    RouterLink,
    SplitBar,
    Widget,
  ],
  template: `
    <header class="hl-head">
      <h2 class="hl-title"><app-icon name="sparkle" />{{ heading() }}</h2>
      <p class="hl-period"><app-icon name="calendar" />{{ period() }}</p>
    </header>
    <div class="stack-v">
      <app-widget
        [heading]="YEAR_IN_FIGURES"
        [empty]="QUIET_YEAR"
        emptyIcon="calendar"
        [flush]="true"
      >
        <ng-template [appLoaded]="figures" let-year>
          @let totals = year.totals;
          <dl class="stats hl-tiles">
            <div class="stat">
              <dt><app-icon name="pulse" />{{ CONTRIBUTIONS }}</dt>
              <dd class="val">
                <app-compact-number [value]="totals.contributions" [countUp]="true" />
              </dd>
              <dd class="sub">{{ exactNumber(totals.weeks) }} {{ OF_52 }} {{ weeksLabel(52) }}</dd>
            </div>
            <div class="stat">
              <dt><app-icon name="calendar" />{{ LONGEST_STREAK }}</dt>
              @if (longest(); as run) {
                <dd class="val">
                  <app-compact-number [value]="run.weeks" [countUp]="true" />
                  <span class="unit">{{ weeksLabel(run.weeks) }}</span>
                </dd>
                <dd class="sub" [title]="runOf(run.from, run.to)">
                  {{ runOf(run.from, run.to) }}
                </dd>
              } @else {
                <dd class="val">{{ NONE }}</dd>
              }
            </div>
            <div class="stat">
              <dt><app-icon name="pr" />{{ PULLS }}</dt>
              <dd class="val"><app-compact-number [value]="totals.pulls" [countUp]="true" /></dd>
              @if (totals.merged_of > 0) {
                <dd class="sub">{{ mergedText(totals.merged, totals.merged_of, totals.pulls) }}</dd>
              }
            </div>
            <div class="stat">
              <dt><app-icon name="eye" />{{ REVIEWS }}</dt>
              <dd class="val">
                <app-compact-number [value]="totals.reviews" [countUp]="true" />
              </dd>
            </div>
            <div class="stat">
              <dt><app-icon name="tag" />{{ RELEASES }}</dt>
              <dd class="val">
                @if (totals.more_releases) {
                  {{ releasesText(totals.releases, true) }}
                } @else {
                  <app-compact-number [value]="totals.releases" [countUp]="true" />
                }
              </dd>
            </div>
          </dl>
        </ng-template>
      </app-widget>

      <app-widget
        [heading]="CONTRIBUTIONS_PER_WEEK"
        [empty]="NO_CONTRIBUTIONS"
        emptyIcon="calendar"
        [summary]="weeksSummary()"
        [table]="weeksTable()"
      >
        <ng-template [appLoaded]="weeks">
          <app-column-chart
            [columns]="columns()"
            [ticks]="ticks()"
            [unit]="contributionsUnit"
            [summary]="weeksSummary()"
          />
        </ng-template>
        @if (streaks().length > 0) {
          <ul class="callouts" footer [attr.aria-label]="STREAKS">
            @for (streak of streaks(); track streak.text) {
              <li><app-icon [name]="streak.icon" />{{ streak.text }}</li>
            }
          </ul>
        }
      </app-widget>

      <div class="grid-2">
        <app-widget
          [heading]="LANGUAGES"
          [empty]="NO_LANGUAGES"
          emptyIcon="code"
          skeleton="stack"
          [summary]="languagesSummary()"
          [table]="languagesTable()"
        >
          <ng-template [appLoaded]="languages">
            <p class="hl-note"><app-icon name="code" />{{ LANGUAGES_NOTE }}</p>
            <app-split-bar
              [segments]="segments()"
              [unit]="commitsUnit"
              [summary]="languagesSummary() ?? ''"
            />
          </ng-template>
        </app-widget>

        <app-widget
          [heading]="LATEST_RELEASES"
          [empty]="NO_RELEASES"
          emptyIcon="tag"
          skeleton="list"
          [flush]="true"
        >
          <ng-template [appLoaded]="releases" let-year>
            <ul class="rows stagger" [attr.aria-label]="LATEST_RELEASES">
              @for (release of year.releases; track $index) {
                <li [style.--i]="$index">
                  <app-icon class="lead" name="tag" />
                  <div class="t">
                    <a class="ttl" [routerLink]="'/' + release.repository">{{
                      release.repository
                    }}</a>
                    <div class="m">
                      <span>{{ release.tag }}</span>
                      <app-relative-time [value]="date(release.published_at)" />
                    </div>
                  </div>
                </li>
              }
            </ul>
          </ng-template>
        </app-widget>
      </div>

      <div class="grid-2">
        <app-widget
          [heading]="OWNED"
          [empty]="NO_OWNED"
          emptyIcon="star"
          skeleton="list"
          [flush]="true"
        >
          <ng-template [appLoaded]="owned" let-year>
            <ul class="rows stagger" [attr.aria-label]="OWNED">
              @for (repository of year.owned; track repository.name) {
                <li [style.--i]="$index">
                  <app-icon class="lead" name="repo" />
                  <div class="t">
                    <a class="ttl" [routerLink]="'/' + repository.name">{{ repository.name }}</a>
                    <div class="m">
                      <span><app-icon name="star" />{{ stars(repository.stars) }}</span>
                      @if (repository.language) {
                        <span>{{ repository.language }}</span>
                      }
                    </div>
                  </div>
                </li>
              }
            </ul>
          </ng-template>
        </app-widget>

        <app-widget
          [heading]="CONTRIBUTED"
          [empty]="NO_CONTRIBUTED"
          emptyIcon="people"
          skeleton="list"
          [flush]="true"
        >
          <ng-template [appLoaded]="contributed" let-year>
            <ul class="rows stagger" [attr.aria-label]="CONTRIBUTED">
              @for (repository of year.contributed; track repository.name) {
                <li [style.--i]="$index">
                  <app-icon class="lead" name="repo" />
                  <div class="t">
                    <a class="ttl" [routerLink]="'/' + repository.name">{{ repository.name }}</a>
                    <div class="m">
                      <span>{{ contributedText(repository) }}</span>
                      @if (repository.language) {
                        <span>{{ repository.language }}</span>
                      }
                    </div>
                  </div>
                </li>
              }
            </ul>
          </ng-template>
        </app-widget>
      </div>

      <app-widget
        [heading]="PASSPORT"
        [empty]="NO_STAMPS"
        emptyIcon="location"
        [summary]="passportSummary()"
      >
        <ng-template [appLoaded]="passport" let-year>
          <p class="hl-note"><app-icon name="location" />{{ PASSPORT_NOTE }}</p>
          <app-passport [stamps]="year.stamps" />
        </ng-template>
      </app-widget>
    </div>
    <footer class="hl-foot">{{ footer() }}</footer>
  `,
  host: { class: 'hl' },
})
export class ProfileYear {
  private readonly clock = inject(Clock);
  private readonly location = inject(DOCUMENT).location;

  /** The year, as the server tells it. */
  readonly year = input.required<Year>();
  /** Where it is shown, as its frame says where it comes from, such as `/-/u/mona`. */
  readonly path = input.required<string>();
  /** When it was read. Its current streak is as of then, as is its period's end. */
  readonly asOf = input.required<Date>();
  /** Whether it is shown to its user, whose current streak goes on as of now. */
  readonly own = input(false);

  protected readonly heading = computed(() => yearOf(this.year().login));
  protected readonly from = computed(() => new Date(this.year().from));

  /** Each week's start, Sunday at 00:00 UTC, from the period's. */
  private readonly starts = computed(() => {
    const from = this.from().getTime();
    return this.year().weeks.map((commits, index) => ({
      start: new Date(from + index * WEEK_MS),
      commits,
    }));
  });

  /** From the first week's Sunday to when it was read. */
  protected readonly period = computed(() => periodText(this.from(), this.asOf()));

  protected readonly footer = computed(() => madeWith(`${this.location.host}${this.path()}`));

  private readonly data = loaded(this.year);

  protected readonly figures = emptyWhen(
    this.data,
    (year) => year.totals.contributions === 0 && year.totals.releases === 0,
  );

  protected readonly longest = computed(() => {
    const run = this.year().longest_run;
    return run ? { weeks: run.weeks, from: new Date(run.from), to: new Date(run.to) } : undefined;
  });

  // The weeks.

  protected readonly weeks = emptyWhen(this.data, (year) => year.totals.contributions === 0);

  protected readonly columns = computed((): Column[] =>
    this.starts().map((week) => ({ value: week.commits, label: weekOf(week.start) })),
  );

  protected readonly ticks = computed(() => ticks(this.starts()));

  protected readonly weeksSummary = computed(() => {
    const year = this.year();
    return weeksSummary(year.totals.contributions, year.totals.weeks, year.weeks.length);
  });

  protected readonly weeksTable = computed((): ChartTable => ({
    headers: WEEKS_HEADERS,
    rows: this.starts().map((week) => ({
      label: weekOf(week.start),
      value: exactNumber(week.commits),
    })),
  }));

  /**
   * The streak that the weeks end with, as of when they were read, or now, on its user's own
   * page, and the longest, unless it is the same.
   */
  protected readonly streaks = computed(() => {
    const now = this.own() ? this.clock.now() : this.asOf().getTime();
    const current = currentStreak(this.starts(), now);
    const longest = this.longest();
    const shown: { icon: IconName; text: string }[] = [];
    if (current && current.weeks >= MIN_STREAK) {
      shown.push({
        icon: 'pulse',
        text: currentStreakText(current, current.to.getTime() >= weekStart(now)),
      });
    }
    if (longest && longest.to.getTime() !== current?.to.getTime()) {
      shown.push({ icon: 'history', text: longestStreakText(longest) });
    }
    return shown;
  });

  // The languages.

  protected readonly languages = emptyWhen(
    this.data,
    (year) => year.languages.length === 0 && year.other_languages === 0,
  );

  protected readonly segments = computed((): Segment[] => {
    const year = this.year();
    const segments = year.languages.map((language, index) => ({
      label: language.name,
      value: language.commits,
      color: `var(--s${(index % SERIES) + 1})`,
    }));
    if (year.other_languages > 0) {
      segments.push({ label: OTHER, value: year.other_languages, color: 'var(--s-other)' });
    }
    return segments;
  });

  protected readonly languagesSummary = computed(() => {
    const year = this.year();
    const top = year.languages[0];
    return top ? languagesSummary(year.languages.length, top.name) : undefined;
  });

  protected readonly languagesTable = computed((): ChartTable => ({
    headers: LANGUAGES_HEADERS,
    rows: this.segments().map((segment) => ({
      label: segment.label,
      value: exactNumber(segment.value),
    })),
  }));

  // The releases.

  protected readonly releases = emptyWhen(this.data, (year) => year.releases.length === 0);

  // Their own repositories, and others'.

  protected readonly owned = emptyWhen(this.data, (year) => year.owned.length === 0);

  protected readonly contributed = emptyWhen(this.data, (year) => year.contributed.length === 0);

  // The passport.

  protected readonly passport = emptyWhen(this.data, (year) => year.stamps.length === 0);

  protected readonly passportSummary = computed(() => passportSummary(this.year().stamps.length));

  protected date(time: string): Date {
    return new Date(time);
  }

  protected readonly exactNumber = exactNumber;
  protected readonly mergedText = mergedText;
  protected readonly releasesText = releasesText;
  protected readonly runOf = runOf;
  protected readonly weeksLabel = weeksLabel;
  protected readonly commitsUnit = commitsUnit;
  protected readonly contributionsUnit = contributionsUnit;
  protected readonly stars = stars;
  protected readonly contributedText = contributedText;
  protected readonly CONTRIBUTED = CONTRIBUTED;
  protected readonly CONTRIBUTIONS = CONTRIBUTIONS;
  protected readonly CONTRIBUTIONS_PER_WEEK = CONTRIBUTIONS_PER_WEEK;
  protected readonly LANGUAGES = LANGUAGES;
  protected readonly LANGUAGES_NOTE = LANGUAGES_NOTE;
  protected readonly LATEST_RELEASES = LATEST_RELEASES;
  protected readonly LONGEST_STREAK = LONGEST_STREAK;
  protected readonly NONE = NONE;
  protected readonly NO_CONTRIBUTED = NO_CONTRIBUTED;
  protected readonly NO_CONTRIBUTIONS = NO_CONTRIBUTIONS;
  protected readonly NO_LANGUAGES = NO_LANGUAGES;
  protected readonly NO_OWNED = NO_OWNED;
  protected readonly NO_RELEASES = NO_RELEASES;
  protected readonly NO_STAMPS = NO_STAMPS;
  protected readonly OF_52 = OF_52;
  protected readonly OWNED = OWNED;
  protected readonly PASSPORT = PASSPORT;
  protected readonly PASSPORT_NOTE = PASSPORT_NOTE;
  protected readonly PULLS = PULLS;
  protected readonly QUIET_YEAR = QUIET_YEAR;
  protected readonly RELEASES = RELEASES;
  protected readonly REVIEWS = REVIEWS;
  protected readonly STREAKS = STREAKS;
  protected readonly YEAR_IN_FIGURES = YEAR_IN_FIGURES;
}
