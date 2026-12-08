import { Component, computed, inject } from '@angular/core';
import { NEVER, catchError, throwError } from 'rxjs';
import { Center } from '../center/center';
import { hourOfWeek } from '../chart/messages';
import { Column, ColumnChart } from '../chart/columns';
import { PunchCard } from '../chart/punch-card';
import { Segment, SplitBar } from '../chart/stack';
import { ChartTable } from '../chart/table';
import { ticks } from '../chart/ticks';
import { staleData } from '../dashboard/messages';
import { Clock } from '../format/clock';
import { exactNumber, relativeTime } from '../format/format';
import { Header } from '../header/header';
import { Icon } from '../icon/icon';
import { FOR_FUN_LABEL } from '../personality/messages';
import { PersonalitySection } from '../personality/section';
import { Session, signInUrl } from '../session/session';
import { DnaStyles } from '../styles/styles';
import { TipHost } from '../tip/tip';
import { Toasts } from '../toast/toasts';
import { emptyWhen, load } from '../widget/load';
import { Loaded, Widget } from '../widget/widget';
import { Ask, DnaClient, Reading, TokenProblem, offsetAt } from './client';
import {
  ARCHETYPE,
  CONTRIBUTIONS_PER_WEEK,
  DNA,
  FAILED,
  FOR_FUN,
  HELD,
  HOURS_HEADERS,
  HOURS_UNKNOWN,
  INTRO,
  LANGUAGES,
  LANGUAGES_HEADERS,
  LANGUAGES_NOTE,
  LOADING,
  NO_CONTRIBUTIONS,
  NO_LANGUAGES,
  NO_PUSHES,
  OTHER,
  PARTIAL,
  PRIVATE_HELP,
  PRIVATE_WARNING,
  PRIVATE_WORK,
  RELEASES,
  SIGN_IN_FIRST,
  SIGN_IN_TO_SEE,
  TOKEN_NONE,
  TOKEN_REJECTED,
  TOTALS,
  TOTAL_LABELS,
  TRY_AGAIN,
  UNAVAILABLE,
  WEEKS_HEADERS,
  WHEN_YOU_PUSH,
  asOf,
  commitsUnit,
  contributionsUnit,
  languagesSummary,
  pushesNote,
  pushesSummary,
  pushesUnit,
  releasesText,
  restrictedText,
  toldDna,
  weekOf,
  weeksSummary,
  zoneText,
} from './messages';
import { DnaPicker } from './picker';
import { PrivateWork } from './private';

/** How many series colors there are, one for each language shown. */
const SERIES = 8;

/**
 * The signed-in user's Developer DNA, at `/-/me/dna` (§4.24): their archetype from the set of
 * Table 4-10, the others that hold, and their scores (Table 4-11), each with the figure it comes
 * from, for fun, not an assessment of skill (FR-DNA-01); then what it comes from, of the last 52
 * weeks: their figures, their contributions week by week, their commits by language, and when
 * they push, in the browser's time zone (FR-DNA-02); and its card, to download or share
 * (FR-SHARE-22). It is only ever the user's own, and visitors are asked to sign in (FR-DNA-01).
 *
 * It is of public activity, unless a user with a valid personal access token chooses to count
 * their private contributions too (FR-DNA-04). When GitHub rejects the token, the page says so,
 * and shows public activity alone.
 */
@Component({
  selector: 'app-dna',
  imports: [
    Center,
    ColumnChart,
    DnaPicker,
    DnaStyles,
    Header,
    Icon,
    Loaded,
    PersonalitySection,
    PunchCard,
    SplitBar,
    TipHost,
    Widget,
  ],
  templateUrl: './dna.html',
})
export class DnaPage {
  private readonly session = inject(Session);
  private readonly client = inject(DnaClient);
  private readonly clock = inject(Clock);
  private readonly toasts = inject(Toasts);
  protected readonly privateWork = inject(PrivateWork);

  protected readonly user = this.session.user;
  protected readonly signIn = signInUrl('/-/me/dna');

  /** The browser's time zone, as the page opens, in minutes ahead of UTC. */
  private readonly offset = offsetAt(new Date());

  /** What is asked of the DNA: the browser's time zone, and private work if chosen. */
  protected readonly ask = computed((): Ask => ({
    offset: this.offset,
    private: this.privateWork.asked(),
  }));

  /**
   * The DNA, asked for once a user is known to be signed in, and never for a visitor, and again
   * whenever what is asked changes.
   */
  private readonly dna = load(() =>
    !this.user()
      ? NEVER
      : this.client.read(this.ask()).pipe(
          catchError((error: unknown) => {
            if (error instanceof TokenProblem) {
              this.tokenFailed(error);
            }
            return throwError(() => error);
          }),
        ),
  );

  protected readonly state = this.dna.state;
  protected readonly reading = computed(() => {
    const state = this.state();
    return state.status === 'ready' ? state.data : undefined;
  });

  /** Why the DNA failed to load, in words. */
  protected readonly failed = computed(() => {
    const state = this.state();
    if (state.status !== 'error') {
      return undefined;
    }
    return state.failure === 'held' ? HELD : state.failure === 'unavailable' ? UNAVAILABLE : FAILED;
  });

  protected readonly told = computed(() => {
    const reading = this.reading();
    return reading ? toldDna(reading.dna) : undefined;
  });

  /** How long ago the DNA's figures were fetched, if they are saved data (FR-DATA-05). */
  protected readonly staleAge = computed(() => {
    const reading = this.reading();
    return reading?.stale
      ? relativeTime(new Date(reading.fetched_at), this.clock.now())
      : undefined;
  });

  protected readonly asOf = computed(() => {
    const reading = this.reading();
    return reading ? asOf(new Date(reading.fetched_at)) : '';
  });

  /** The figures, as stat cards. */
  protected readonly totals = computed(() => {
    const totals = this.reading()?.totals;
    if (!totals) {
      return [];
    }
    return [
      { label: TOTAL_LABELS.contributions, value: exactNumber(totals.contributions) },
      { label: TOTAL_LABELS.commits, value: exactNumber(totals.commits) },
      { label: TOTAL_LABELS.pulls, value: exactNumber(totals.pulls) },
      { label: TOTAL_LABELS.reviews, value: exactNumber(totals.reviews) },
      { label: TOTAL_LABELS.issues, value: exactNumber(totals.issues) },
      { label: RELEASES, value: releasesText(totals.releases, totals.more_releases) },
      { label: TOTAL_LABELS.repositories, value: exactNumber(totals.repositories) },
    ];
  });

  // The weeks.

  protected readonly weeks = emptyWhen(this.dna, (reading) => reading.totals.contributions === 0);

  /** Each week's start, Sunday at 00:00 UTC, from the period's. */
  private readonly starts = computed(() => {
    const reading = this.reading();
    if (!reading) {
      return [];
    }
    const from = new Date(reading.from).getTime();
    return reading.weeks.map((_, index) => ({ start: new Date(from + index * 7 * 86_400_000) }));
  });

  protected readonly columns = computed((): Column[] => {
    const reading = this.reading();
    return (reading?.weeks ?? []).map((value, index) => ({
      value,
      label: weekOf(this.starts()[index].start),
    }));
  });

  protected readonly ticks = computed(() => ticks(this.starts()));

  protected readonly weeksSummary = computed(() => {
    const reading = this.reading();
    if (!reading) {
      return undefined;
    }
    const active = reading.weeks.filter((week) => week > 0).length;
    return weeksSummary(reading.totals.contributions, active, reading.weeks.length);
  });

  protected readonly weeksTable = computed((): ChartTable | undefined => {
    const reading = this.reading();
    return reading
      ? {
          headers: WEEKS_HEADERS,
          rows: reading.weeks.map((week, index) => ({
            label: weekOf(this.starts()[index].start),
            value: exactNumber(week),
          })),
        }
      : undefined;
  });

  protected readonly contributionsUnit = contributionsUnit;

  // The languages.

  protected readonly languages = emptyWhen(
    this.dna,
    (reading) => reading.languages.length === 0 && reading.other_languages === 0,
  );

  protected readonly segments = computed((): Segment[] => {
    const reading = this.reading();
    if (!reading) {
      return [];
    }
    const segments = reading.languages.map((language, index) => ({
      label: language.name,
      value: language.commits,
      color: `var(--s${(index % SERIES) + 1})`,
    }));
    if (reading.other_languages > 0) {
      segments.push({ label: OTHER, value: reading.other_languages, color: 'var(--s-other)' });
    }
    return segments;
  });

  protected readonly languagesSummary = computed(() => {
    const reading = this.reading();
    const top = reading?.languages[0];
    return top ? languagesSummary(reading.languages.length, top.name) : undefined;
  });

  protected readonly languagesTable = computed((): ChartTable | undefined => {
    const segments = this.segments();
    return segments.length > 0
      ? {
          headers: LANGUAGES_HEADERS,
          rows: segments.map((segment) => ({
            label: segment.label,
            value: exactNumber(segment.value),
          })),
        }
      : undefined;
  });

  protected readonly commitsUnit = commitsUnit;

  // The hours.

  protected readonly hours = emptyWhen(
    this.dna,
    (reading) => reading.hours === null || (reading.totals.pushes ?? 0) === 0,
  );

  protected readonly noHours = computed(() =>
    this.reading()?.hours === null ? HOURS_UNKNOWN : NO_PUSHES,
  );

  protected readonly zone = computed(() => zoneText(this.reading()?.offset ?? 0));

  /** The hour of the week with the most pushes, the earliest of those with as many. */
  private readonly peak = computed(() => {
    const hours = this.reading()?.hours;
    let peak: { day: number; hour: number; pushes: number } | undefined;
    hours?.forEach((day, index) =>
      day.forEach((pushes, hour) => {
        if (pushes > (peak?.pushes ?? 0)) {
          peak = { day: index, hour, pushes };
        }
      }),
    );
    return peak;
  });

  protected readonly hoursSummary = computed(() => {
    const peak = this.peak();
    const pushes = this.reading()?.totals.pushes;
    return peak && pushes ? pushesSummary(pushes, peak.day, peak.hour) : undefined;
  });

  protected readonly hoursTable = computed((): ChartTable | undefined => {
    const hours = this.reading()?.hours;
    return hours
      ? {
          headers: HOURS_HEADERS,
          rows: hours.flatMap((day, index) =>
            day.flatMap((pushes, hour) =>
              pushes > 0 ? [{ label: hourOfWeek(index, hour), value: exactNumber(pushes) }] : [],
            ),
          ),
        }
      : undefined;
  });

  protected readonly pushesUnit = pushesUnit;

  /**
   * Takes note that private work could not be read: the token is no longer valid, so that the
   * DNA is asked again of public activity alone, and the user is told why.
   */
  private tokenFailed(problem: TokenProblem): void {
    const token = this.session.token();
    if (token) {
      this.session.setToken({ ...token, status: 'invalid' });
    }
    this.toasts.show(problem.kind === 'rejected' ? TOKEN_REJECTED : TOKEN_NONE, 'alert');
  }

  protected retry(): void {
    this.dna.retry();
  }

  protected togglePrivate(event: Event): void {
    this.privateWork.set((event.target as HTMLInputElement).checked);
  }

  protected readonly restrictedText = restrictedText;
  protected readonly pushesNote = pushesNote;
  protected readonly staleData = staleData;
  protected readonly DNA = DNA;
  protected readonly INTRO = INTRO;
  protected readonly FOR_FUN = FOR_FUN;
  protected readonly FOR_FUN_LABEL = FOR_FUN_LABEL;
  protected readonly ARCHETYPE = ARCHETYPE;
  protected readonly SIGN_IN_TO_SEE = SIGN_IN_TO_SEE;
  protected readonly SIGN_IN_FIRST = SIGN_IN_FIRST;
  protected readonly PRIVATE_WORK = PRIVATE_WORK;
  protected readonly PRIVATE_HELP = PRIVATE_HELP;
  protected readonly PRIVATE_WARNING = PRIVATE_WARNING;
  protected readonly LOADING = LOADING;
  protected readonly TRY_AGAIN = TRY_AGAIN;
  protected readonly PARTIAL = PARTIAL;
  protected readonly TOTALS = TOTALS;
  protected readonly CONTRIBUTIONS_PER_WEEK = CONTRIBUTIONS_PER_WEEK;
  protected readonly NO_CONTRIBUTIONS = NO_CONTRIBUTIONS;
  protected readonly LANGUAGES = LANGUAGES;
  protected readonly LANGUAGES_NOTE = LANGUAGES_NOTE;
  protected readonly NO_LANGUAGES = NO_LANGUAGES;
  protected readonly WHEN_YOU_PUSH = WHEN_YOU_PUSH;
}
