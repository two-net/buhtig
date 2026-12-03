import { Component, Signal, computed, inject, input } from '@angular/core';
import { ActivatedRouteSnapshot, Routes } from '@angular/router';
import { Observable } from 'rxjs';
import { Tick } from '../chart/columns';
import { Line, LineChart } from '../chart/lines';
import { PairedBars, PairedRow } from '../chart/paired-bars';
import { Segment, SplitBar } from '../chart/stack';
import { ChartTable } from '../chart/table';
import { sameName } from '../dashboard/data';
import {
  CommitActivity,
  Languages,
  LastPush,
  OrganizationStats,
  Release,
  Resources,
  Stats,
} from '../dashboard/resources';
import { Clock } from '../format/clock';
import { exactNumber, percent, relativeTime, weekDate } from '../format/format';
import { Icon } from '../icon/icon';
import {
  LAST_PUSH as PERIODS,
  NO_LANGUAGE,
  PUBLIC_ONLY,
  hiddenCount,
  pushedLast,
} from '../organization/messages';
import { ticks } from '../repository/activity';
import { bytesLabel, commitsLabel, languagesDescription, weekOf } from '../repository/messages';
import { Resource } from '../search/parse';
import { Loader, both, emptyWhen, load } from '../widget/load';
import { FAILED } from '../widget/messages';
import { TITLES } from '../messages';
import { Loaded, Widget } from '../widget/widget';
import { CompareFrame } from './frame';
import { SideKey } from './key';
import {
  COMMIT_ACTIVITY,
  LANGUAGES,
  LAST_PUSH,
  NONE,
  NO_COMMITS_EITHER,
  NO_LANGUAGES,
  NO_LANGUAGES_EITHER,
  NO_RELEASES,
  NO_REPOSITORIES_EITHER,
  ORGANIZATION_FIGURES,
  OTHER,
  REPOSITORY_FIGURES,
  activityComparison,
  activityHeaders,
  comparisonTitle,
  countAndShare,
  languagesComparison,
  languagesHeaders,
  lastPushComparison,
  lastPushHeaders,
} from './messages';
import { Figure, Pair, PairCards } from './pairs';
import { comparisonMatcher } from './route';
import { Side, followSides } from './sides';

/** The first side's figure and the second's, of a widget's pair of loaders. */
type Two<T> = readonly [T, T];

/** How many weeks a comparison's commit activity shows, as a dashboard's does (FR-REPO-03). */
const WEEKS = 52;

/**
 * The colors of the languages of a comparison of repositories, a language the same on both
 * sides, after those of the sides themselves, and the color of all the others.
 */
const LANGUAGE_COLORS = ['--s3', '--s4', '--s5', '--s6', '--s7', '--s8'].map((s) => `var(${s})`);
const OTHER_COLOR = 'var(--s-other)';

/**
 * Two repositories side by side, at `/-/compare/{owner}/{repo}...{owner}/{repo}` (FR-COMP-01):
 * their figures in pairs, both commit activities on one chart, and each one's languages
 * (FR-COMP-04), once both are shown (FR-COMP-07). Each loads as its dashboard does, and from
 * the same cache (FR-COMP-08).
 */
@Component({
  selector: 'app-repository-comparison',
  imports: [CompareFrame, Icon, LineChart, Loaded, PairCards, SideKey, SplitBar, Widget],
  template: `
    <app-compare-frame [followed]="followed">
      @if (followed.both()) {
        @switch (stats.state().status) {
          @case ('ready') {
            <app-pair-cards [pairs]="pairs()" [names]="names()" />
          }
          @case ('error') {
            <section class="Box">
              <div class="pad">
                <div class="w-state">
                  <app-icon name="alert" /><span>{{ FAILED }}</span>
                  <button type="button" class="btn sm" (click)="stats.retry()">
                    <app-icon name="refresh" />Try again
                  </button>
                </div>
              </div>
            </section>
          }
          @default {
            <div class="Box pad" aria-hidden="true">
              <span class="skel block pairs-skel"></span>
            </div>
          }
        }
        <app-widget
          [heading]="COMMIT_ACTIVITY"
          [empty]="NO_COMMITS_EITHER"
          emptyIcon="clock"
          [summary]="activitySummary()"
          [table]="activityTable()"
        >
          <ng-template [appLoaded]="activity">
            <app-line-chart
              [lines]="weekly().lines"
              [labels]="weekly().labels"
              [ticks]="weekly().ticks"
              [unit]="commitsLabel"
              [summary]="activitySummary()"
            />
          </ng-template>
        </app-widget>
        <app-widget
          [heading]="LANGUAGES"
          [empty]="NO_LANGUAGES_EITHER"
          emptyIcon="code"
          skeleton="stack"
          [summary]="languagesSummary()"
          [table]="languagesTable()"
        >
          <ng-template [appLoaded]="languages">
            <div class="cmp-bars">
              @for (side of languageBars(); track $index) {
                <div>
                  <div class="sublabel">
                    <span><app-side-key [side]="$index === 0 ? 0 : 1" />{{ side.name }}</span>
                  </div>
                  @if (side.segments.length > 0) {
                    <app-split-bar
                      [unit]="bytesLabel"
                      [segments]="side.segments"
                      [summary]="side.summary"
                    />
                  } @else {
                    <p class="muted small">{{ NO_LANGUAGES }}</p>
                  }
                </div>
              }
            </div>
          </ng-template>
        </app-widget>
      }
    </app-compare-frame>
  `,
})
export class RepositoryComparison {
  private readonly resources = inject(Resources);
  private readonly clock = inject(Clock);

  /** The repositories' names, as the URL has them. */
  readonly owner1 = input.required<string>();
  readonly repo1 = input.required<string>();
  readonly owner2 = input.required<string>();
  readonly repo2 = input.required<string>();

  private readonly first = repository(this.owner1, this.repo1);
  private readonly second = repository(this.owner2, this.repo2);

  protected readonly followed = followSides(this.first, this.second);
  protected readonly names = computed(() => names(this.followed.sides));

  protected readonly stats = this.pair((owner, repo) => this.resources.stats(owner, repo));
  protected readonly bytesLabel = bytesLabel;
  protected readonly commitsLabel = commitsLabel;
  protected readonly activity = emptyWhen(
    this.pair((owner, repo) => this.resources.commitActivity(owner, repo)),
    ([a, b]) => a.total === 0 && b.total === 0,
  );
  protected readonly languages = emptyWhen(
    this.pair((owner, repo) => this.resources.languages(owner, repo)),
    ([a, b]) => a.total === 0 && b.total === 0,
  );

  protected readonly pairs = computed((): Pair[] => {
    const stats = ready(this.stats);
    if (stats === undefined) {
      return [];
    }
    const counts = (label: string, icon: Pair['icon'], figure: (stats: Stats) => number): Pair => ({
      label,
      icon,
      figures: [{ count: figure(stats[0]) }, { count: figure(stats[1]) }],
    });
    const now = this.clock.now();
    const release = (release: Release | undefined): Figure =>
      release === undefined
        ? { text: NONE, sub: NO_RELEASES }
        : {
            text: release.tag,
            url: release.url,
            sub: release.publishedAt ? relativeTime(release.publishedAt, now) : undefined,
          };
    const labels = REPOSITORY_FIGURES;
    return [
      counts(labels.stars, 'star', (s) => s.stars),
      counts(labels.forks, 'fork', (s) => s.forks),
      counts(labels.watchers, 'eye', (s) => s.watchers),
      counts(labels.openIssues, 'issue', (s) => s.openIssues),
      counts(labels.openPullRequests, 'pr', (s) => s.openPullRequests),
      {
        label: labels.latestRelease,
        icon: 'tag',
        figures: [release(stats[0].latestRelease), release(stats[1].latestRelease)],
      },
    ];
  });

  /** Both activities over the same weeks, aligned by when each week starts. */
  protected readonly weekly = computed(() => {
    const activity = ready(this.activity);
    return activity === undefined
      ? { lines: [] as Line[], labels: [] as string[], ticks: [] as Tick[], starts: [] as Date[] }
      : alignWeeks(activity, this.names());
  });

  protected readonly activitySummary = computed(() => {
    const activity = ready(this.activity);
    const [first, second] = this.names();
    return activity === undefined
      ? ''
      : activityComparison(
          { name: first, total: activity[0].total },
          { name: second, total: activity[1].total },
        );
  });

  protected readonly activityTable = computed((): ChartTable | undefined => {
    const { lines, starts } = this.weekly();
    if (starts.length === 0) {
      return undefined;
    }
    const [first, second] = this.names();
    const figure = (value: number | undefined) => (value === undefined ? '–' : exactNumber(value));
    return {
      headers: activityHeaders(first, second),
      rows: starts
        .map((start, index) => ({
          label: weekDate(start),
          values: lines.map((line) => figure(line.values[index])),
        }))
        .reverse(),
    };
  });

  /** Which color each language has, the same on both sides, by its shares of both together. */
  private readonly languageColors = computed(() => {
    const languages = ready(this.languages);
    const shares = new Map<string, number>();
    for (const side of languages ?? []) {
      for (const { name, bytes } of side.languages) {
        shares.set(name, (shares.get(name) ?? 0) + (side.total > 0 ? bytes / side.total : 0));
      }
    }
    const ranked = [...shares].sort(([, a], [, b]) => b - a).map(([name]) => name);
    return new Map(ranked.slice(0, LANGUAGE_COLORS.length).map((n, i) => [n, LANGUAGE_COLORS[i]]));
  });

  protected readonly languageBars = computed(() => {
    const languages = ready(this.languages) ?? [];
    const colors = this.languageColors();
    return languages.map((side, index) => {
      const segments: Segment[] = [];
      let other = side.other;
      for (const { name, bytes } of side.languages) {
        const color = colors.get(name);
        if (color === undefined) {
          other += bytes;
        } else {
          segments.push({ label: name, value: bytes, color });
        }
      }
      if (other > 0) {
        segments.push({ label: OTHER, value: other, color: OTHER_COLOR });
      }
      return {
        name: this.names()[index],
        segments,
        summary:
          side.total > 0
            ? languagesDescription(
                side.languages.map(({ name, bytes }) => ({ name, share: bytes / side.total })),
              )
            : NO_LANGUAGES,
      };
    });
  });

  protected readonly languagesSummary = computed(() => {
    const languages = ready(this.languages);
    const [first, second] = this.names();
    return languages === undefined
      ? ''
      : languagesComparison(
          { name: first, top: topLanguage(languages[0]) },
          { name: second, top: topLanguage(languages[1]) },
        );
  });

  protected readonly languagesTable = computed((): ChartTable | undefined => {
    const languages = ready(this.languages);
    if (languages === undefined) {
      return undefined;
    }
    const [first, second] = this.names();
    const shares = languages.map(
      (side) =>
        new Map(
          side.languages.map(({ name, bytes }) => [name, side.total ? bytes / side.total : 0]),
        ),
    );
    const named = [...new Set(languages.flatMap((side) => side.languages.map((l) => l.name)))];
    const combined = (name: string) => shares.reduce((sum, side) => sum + (side.get(name) ?? 0), 0);
    named.sort((a, b) => combined(b) - combined(a));
    const share = (value: number | undefined) => (value ? percent(value) : '–');
    const rows = named.map((name) => ({
      label: name,
      values: shares.map((side) => share(side.get(name))),
    }));
    if (languages.some((side) => side.other > 0)) {
      rows.push({
        label: OTHER,
        values: languages.map((side) => share(side.total ? side.other / side.total : 0)),
      });
    }
    return { headers: languagesHeaders(first, second), rows };
  });

  /**
   * A part of both repositories, loaded with the comparison, and again on each refresh, or when
   * the comparison moves to others, each as its dashboard loads it.
   */
  private pair<T>(request: (owner: string, repo: string) => Observable<T>): Loader<[T, T]> {
    const side = (resource: Signal<Resource>) =>
      load(() => {
        this.resources.refreshes();
        const current = resource();
        return current.kind === 'repository'
          ? request(current.owner, current.repo)
          : request('', '');
      });
    return both(side(this.first), side(this.second));
  }

  protected readonly FAILED = FAILED;
  protected readonly COMMIT_ACTIVITY = COMMIT_ACTIVITY;
  protected readonly NO_COMMITS_EITHER = NO_COMMITS_EITHER;
  protected readonly LANGUAGES = LANGUAGES;
  protected readonly NO_LANGUAGES = NO_LANGUAGES;
  protected readonly NO_LANGUAGES_EITHER = NO_LANGUAGES_EITHER;
}

/**
 * Two organizations side by side, at `/-/compare/{org}...{org}` (FR-COMP-01): their figures in
 * pairs, and their repositories by last push on one chart (FR-COMP-05), once both are shown
 * (FR-COMP-07). Each loads as its dashboard does, and from the same cache (FR-COMP-08).
 */
@Component({
  selector: 'app-organization-comparison',
  imports: [CompareFrame, Icon, Loaded, PairCards, PairedBars, Widget],
  template: `
    <app-compare-frame [followed]="followed">
      @if (followed.both()) {
        @switch (stats.state().status) {
          @case ('ready') {
            <app-pair-cards [pairs]="pairs()" [names]="names()" />
          }
          @case ('error') {
            <section class="Box">
              <div class="pad">
                <div class="w-state">
                  <app-icon name="alert" /><span>{{ FAILED }}</span>
                  <button type="button" class="btn sm" (click)="stats.retry()">
                    <app-icon name="refresh" />Try again
                  </button>
                </div>
              </div>
            </section>
          }
          @default {
            <div class="Box pad" aria-hidden="true">
              <span class="skel block pairs-skel"></span>
            </div>
          }
        }
        <app-widget
          [heading]="LAST_PUSH"
          [empty]="NO_REPOSITORIES_EITHER"
          emptyIcon="repo"
          skeleton="bars"
          [summary]="lastPushSummary()"
          [table]="lastPushTable()"
        >
          <ng-template [appLoaded]="lastPush">
            <app-paired-bars [rows]="lastPushRows()" [summary]="lastPushSummary()" />
          </ng-template>
        </app-widget>
      }
    </app-compare-frame>
  `,
})
export class OrganizationComparison {
  private readonly resources = inject(Resources);

  /** The organizations' names, as the URL has them. */
  readonly org1 = input.required<string>();
  readonly org2 = input.required<string>();

  private readonly first = organization(this.org1);
  private readonly second = organization(this.org2);

  protected readonly followed = followSides(this.first, this.second);
  protected readonly names = computed(() => names(this.followed.sides));

  protected readonly stats = this.pair((org) => this.resources.organizationStats(org));
  protected readonly lastPush = emptyWhen(
    this.pair((org) => this.resources.lastPush(org)),
    ([a, b]) => repositories(a) === 0 && repositories(b) === 0,
  );

  protected readonly pairs = computed((): Pair[] => {
    const stats = ready(this.stats);
    if (stats === undefined) {
      return [];
    }
    const counts = (
      label: string,
      icon: Pair['icon'],
      figure: (stats: OrganizationStats) => number,
    ): Pair => ({
      label,
      icon,
      figures: [{ count: figure(stats[0]) }, { count: figure(stats[1]) }],
    });
    const covered = (stats: OrganizationStats) => {
      const hidden = stats.private + stats.internal;
      const notes = [hidden > 0 ? hiddenCount(hidden) : PUBLIC_ONLY];
      if (stats.truncated) {
        notes.unshift(pushedLast(stats.repositories));
      }
      return notes.join(' · ');
    };
    const labels = ORGANIZATION_FIGURES;
    const repositories = counts(labels.repositories, 'repo', (s) => s.repositories);
    return [
      {
        ...repositories,
        figures: [
          { ...repositories.figures[0], sub: covered(stats[0]) },
          { ...repositories.figures[1], sub: covered(stats[1]) },
        ],
      },
      counts(labels.stars, 'star', (s) => s.stars),
      counts(labels.forks, 'fork', (s) => s.forks),
      {
        label: labels.topLanguage,
        icon: 'code',
        figures: [
          { text: stats[0].topLanguage ?? NO_LANGUAGE },
          { text: stats[1].topLanguage ?? NO_LANGUAGE },
        ],
      },
    ];
  });

  protected readonly lastPushRows = computed((): PairedRow[] => {
    const pushes = ready(this.lastPush);
    if (pushes === undefined) {
      return [];
    }
    const value = (side: LastPush, period: keyof LastPush) => {
      const total = repositories(side);
      const share = total > 0 ? side[period] / total : 0;
      return { share, text: countAndShare(side[period], share) };
    };
    return periods().map((period) => ({
      label: PERIODS[period],
      values: [value(pushes[0], period), value(pushes[1], period)],
    }));
  });

  protected readonly lastPushSummary = computed(() => {
    const pushes = ready(this.lastPush);
    const [first, second] = this.names();
    return pushes === undefined
      ? ''
      : lastPushComparison(
          { name: first, lastPush: pushes[0] },
          { name: second, lastPush: pushes[1] },
        );
  });

  protected readonly lastPushTable = computed((): ChartTable | undefined => {
    const rows = this.lastPushRows();
    if (rows.length === 0) {
      return undefined;
    }
    const [first, second] = this.names();
    return {
      headers: lastPushHeaders(first, second),
      rows: rows.map((row) => ({ label: row.label, values: row.values.map((v) => v.text) })),
    };
  });

  /**
   * A part of both organizations, loaded with the comparison, and again on each refresh, or when
   * the comparison moves to others, each as its dashboard loads it.
   */
  private pair<T>(request: (org: string) => Observable<T>): Loader<[T, T]> {
    const side = (resource: Signal<Resource>) =>
      load(() => {
        this.resources.refreshes();
        const current = resource();
        return request(current.kind === 'organization' ? current.org : '');
      });
    return both(side(this.first), side(this.second));
  }

  protected readonly FAILED = FAILED;
  protected readonly LAST_PUSH = LAST_PUSH;
  protected readonly NO_REPOSITORIES_EITHER = NO_REPOSITORIES_EITHER;
}

/** The repository that `owner` and `repo` name, the same whatever the letter case of its names. */
function repository(owner: Signal<string>, repo: Signal<string>): Signal<Resource> {
  return computed<Resource>(() => ({ kind: 'repository', owner: owner(), repo: repo() }), {
    equal: (a, b) =>
      a.kind === 'repository' &&
      b.kind === 'repository' &&
      sameName(a.owner, b.owner) &&
      sameName(a.repo, b.repo),
  });
}

/** The organization that `org` names, the same whatever the letter case of its name. */
function organization(org: Signal<string>): Signal<Resource> {
  return computed<Resource>(() => ({ kind: 'organization', org: org() }), {
    equal: (a, b) =>
      a.kind === 'organization' && b.kind === 'organization' && sameName(a.org, b.org),
  });
}

function names(sides: readonly [Side, Side]): [string, string] {
  return [sides[0].name(), sides[1].name()];
}

/** The data of `loader`, once it has loaded. */
function ready<T>(loader: Loader<T>): T | undefined {
  const state = loader.state();
  return state.status === 'ready' ? state.data : undefined;
}

/**
 * Both repositories' commits per week, over the last 52 weeks that either has, each week in its
 * place by when it starts, as the two may have been fetched in different weeks. A week that one
 * of them lacks is a gap in its line; one that has no weeks at all has no commits in any.
 */
export function alignWeeks(
  activity: Two<CommitActivity>,
  [first, second]: readonly [string, string],
): { lines: Line[]; labels: string[]; ticks: Tick[]; starts: Date[] } {
  const times = [
    ...new Set(activity.flatMap((side) => side.weeks.map((week) => week.start.getTime()))),
  ]
    .sort((a, b) => a - b)
    .slice(-WEEKS);
  const starts = times.map((time) => new Date(time));
  const lines = activity.map((side, index): Line => {
    const commits = new Map(side.weeks.map((week) => [week.start.getTime(), week.commits]));
    return {
      name: index === 0 ? first : second,
      values: times.map((time) => commits.get(time) ?? (side.weeks.length === 0 ? 0 : undefined)),
    };
  });
  return {
    lines,
    labels: starts.map(weekOf),
    ticks: ticks(starts.map((start) => ({ start, commits: 0 }))),
    starts,
  };
}

/** A repository's language with the most code, and its share of the code, if it has any. */
function topLanguage(languages: Languages): { name: string; share: number } | undefined {
  const top = [...languages.languages].sort((a, b) => b.bytes - a.bytes)[0];
  return top === undefined || languages.total === 0
    ? undefined
    : { name: top.name, share: top.bytes / languages.total };
}

/** The periods of the last-push chart, most recent first (FR-ORG-06). */
function periods(): (keyof LastPush)[] {
  return Object.keys(PERIODS) as (keyof LastPush)[];
}

/** How many repositories an organization's last pushes count. */
function repositories(lastPush: LastPush): number {
  return lastPush.last7Days + lastPush.last30Days + lastPush.last12Months + lastPush.older;
}

/**
 * The routes of comparisons below `/-/compare/` (FR-COMP-01), each kind's with its page and its
 * title, "{a} vs {b} · BuhTig" (UI-04), with the names as GitHub spells them once the comparison
 * has moved to its canonical URL. Any other path there is not found (FR-NAV-03).
 */
export const COMPARISON_ROUTES: Routes = [
  {
    matcher: comparisonMatcher('repository'),
    component: RepositoryComparison,
    title: (route: ActivatedRouteSnapshot) => {
      const params = route.paramMap;
      return comparisonTitle(
        `${params.get('owner1')}/${params.get('repo1')}`,
        `${params.get('owner2')}/${params.get('repo2')}`,
      );
    },
  },
  {
    matcher: comparisonMatcher('organization'),
    component: OrganizationComparison,
    title: (route: ActivatedRouteSnapshot) =>
      comparisonTitle(route.paramMap.get('org1') ?? '', route.paramMap.get('org2') ?? ''),
  },
  // Nothing else below `/-/compare/` is a page, nor `/-/compare` itself.
  {
    path: '**',
    loadComponent: () => import('../not-found/not-found').then((module) => module.NotFound),
    title: TITLES.notFound,
  },
];
