import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { niceMax } from '../chart/columns';
import { RepositoryData } from '../dashboard/data';
import { Commit, CommitActivity, Repository } from '../dashboard/resources';
import { Clock } from '../format/clock';
import { exactNumber, monthLabel, weekDate } from '../format/format';
import {
  CALLOUTS,
  currentStreakText,
  longestStreakText,
  recordWeekText,
} from '../streaks/messages';
import { Load } from '../widget/load';
import { RepositoryActivity } from './activity';
import { RepositoryActivityTab } from './activity-tab';
import { RepositoryCommits } from './commits';
import {
  ACTIVITY_HEADERS,
  NO_RECENT_COMMITS,
  NO_RECENT_COMMITS_ARCHIVED,
  activityDescription,
} from './messages';

@Component({
  imports: [RepositoryActivity],
  template: `<app-repository-activity [longest]="longest()" />`,
})
class Host {
  readonly longest = signal(false);
}

/** 52 weeks from Sunday 2025-10-26, each with as many commits as weeks before it. */
const WEEKS = Array.from({ length: 52 }, (_, week) => ({
  start: new Date(Date.UTC(2025, 9, 26 + 7 * week)),
  commits: week,
}));

/** The commits of all the weeks: 0 + 1 + … + 51. */
const ACTIVITY: CommitActivity = { weeks: WEEKS, total: (51 * 52) / 2 };

/** Thursday 2026-10-22, at noon UTC: in the last of the weeks, which goes on. */
const NOW = Date.parse('2026-10-22T12:00:00Z');

/** The weeks, each with as many `commits`. */
function activityOf(commits: number[]): CommitActivity {
  return {
    weeks: WEEKS.map(({ start }, index) => ({ start, commits: commits[index] })),
    total: commits.reduce((total, count) => total + count, 0),
  };
}

describe('RepositoryActivity', () => {
  const activity = signal<Load<CommitActivity>>({ status: 'loading' });
  const repository = signal<Partial<Repository> | undefined>(undefined);
  const now = signal(NOW);
  let fixture: ComponentFixture<Host>;

  beforeEach(async () => {
    activity.set({ status: 'loading' });
    repository.set(undefined);
    now.set(NOW);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: Clock, useValue: { now } },
        {
          provide: RepositoryData,
          useValue: { repository, activity: () => ({ state: activity, retry: () => {} }) },
        },
      ],
    });
    fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
  });

  const element = () => fixture.nativeElement as HTMLElement;
  const summary = () => element().querySelector('.w-sub')?.textContent?.trim();
  const message = () => element().querySelector('.w-state')?.textContent?.trim();
  const callouts = () =>
    [...element().querySelectorAll('.callouts li')].map((item) => item.textContent?.trim());

  async function answer(data: CommitActivity): Promise<void> {
    activity.set({ status: 'ready', data });
    await fixture.whenStable();
  }

  it('charts the commits of each week, scaled to the busiest (FR-REPO-03)', async () => {
    expect(element().querySelector('h2')?.textContent?.trim()).toBe('Commit activity');
    expect(element().querySelector('.colchart')).toBeNull();
    await answer(ACTIVITY);
    const columns = [...element().querySelectorAll<HTMLElement>('.col')];
    expect(columns).toHaveLength(52);
    // Against a round figure at least as high as the busiest week's 51.
    const heights = columns.map((column) => column.style.getPropertyValue('--h'));
    expect([heights[0], heights[51]]).toEqual([
      '0.00%',
      `${((51 / niceMax(51)) * 100).toFixed(2)}%`,
    ]);
  });

  it('labels each month where it starts, all but the quarters minor', async () => {
    await answer(ACTIVITY);
    const months = [...element().querySelectorAll('.xaxis span')];
    // From November 2025, on Sunday the 2nd, to October 2026, on Sunday the 4th.
    expect(months.map((month) => month.textContent)).toEqual(
      [10, 11, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((month) =>
        monthLabel(new Date(Date.UTC(2025, month, 15))),
      ),
    );
    expect(months.map((month) => month.classList.contains('minor'))).toEqual([
      true,
      true,
      false,
      true,
      true,
      false,
      true,
      true,
      false,
      true,
      true,
      false,
    ]);
  });

  it('says what it shows in a sentence, to the default branch once known (NFR-UX-04)', async () => {
    await answer(ACTIVITY);
    expect(summary()).toBe(activityDescription(ACTIVITY, undefined));
    expect(summary()).toBe(
      `${exactNumber(ACTIVITY.total)} commits in the last 52 weeks. The busiest week was that ` +
        `of ${weekDate(WEEKS[51].start)}, with 51 commits.`,
    );
    repository.set({ defaultBranch: 'main' });
    await fixture.whenStable();
    expect(summary()).toBe(activityDescription(ACTIVITY, 'main'));
    expect(element().querySelector('.plot')?.getAttribute('aria-label')).toContain(summary());
  });

  it("shows each week's commits in a table on request, newest first", async () => {
    await answer(ACTIVITY);
    element().querySelector<HTMLButtonElement>('.w-head button')!.click();
    await fixture.whenStable();
    const rows = [...element().querySelectorAll('tr')].map((row) =>
      [...row.children].map((cell) => cell.textContent?.trim()),
    );
    expect(rows).toHaveLength(53);
    expect(rows[0]).toEqual([...ACTIVITY_HEADERS]);
    expect(rows[1]).toEqual([weekDate(WEEKS[51].start), '51']);
    expect(rows[52]).toEqual([weekDate(WEEKS[0].start), '0']);
    expect(element().querySelector('.colchart')).toBeNull();
  });

  it('says when there were no commits in the last year, and why if archived (FR-REPO-11)', async () => {
    await answer({ weeks: WEEKS.map(({ start }) => ({ start, commits: 0 })), total: 0 });
    expect(message()).toBe(NO_RECENT_COMMITS);
    expect(element().querySelector('.colchart, button')).toBeNull();
    repository.set({ archived: true });
    await fixture.whenStable();
    expect(message()).toBe(NO_RECENT_COMMITS_ARCHIVED);
    // Nor a streak or a record (FR-STRK-06).
    expect(element().querySelector('.callouts')).toBeNull();
  });

  describe('callouts', () => {
    /** 10 weeks of 2 commits, from that of 2026-05-24, then 5 of 1, to the week in progress. */
    const TWO_STREAKS = activityOf([
      ...Array(30).fill(0),
      ...Array(10).fill(2),
      ...Array(7).fill(0),
      ...Array(5).fill(1),
    ]);

    it('tell the current streak, the longest, and a record week in progress (FR-STRK-01, FR-STRK-02)', async () => {
      await answer(ACTIVITY);
      expect(callouts()).toEqual([
        currentStreakText({ weeks: 51, open: false }, true, true),
        recordWeekText(WEEKS[51], true),
      ]);
      expect(callouts()).toEqual([
        'Commits 51 weeks in a row, through this week: the longest in the last 52 weeks',
        'Busiest week of the last 52: 51 commits this week so far',
      ]);
      // In text, each with an icon, as a list that assistive technology names (NFR-UX-05).
      const list = element().querySelector('ul.callouts')!;
      expect(list.getAttribute('aria-label')).toBe(CALLOUTS);
      expect(list.querySelectorAll('li app-icon')).toHaveLength(2);
    });

    it('tell a streak through last week while the week in progress has no commits yet', async () => {
      // As many commits as before, but none yet in the week in progress.
      await answer(activityOf([...WEEKS.slice(0, 51).map((week) => week.commits), 0]));
      expect(callouts()).toEqual([
        currentStreakText({ weeks: 50, open: false }, false, true),
        recordWeekText(WEEKS[50], false),
      ]);
      expect(callouts()).toEqual([
        'Commits 50 weeks in a row, through last week: the longest in the last 52 weeks',
        `Busiest week of the last 52: 50 commits, week of ${weekDate(WEEKS[50].start)}`,
      ]);
    });

    it('tell the longest streak too on the Activity tab, unless it is the current one (FR-STRK-03)', async () => {
      await answer(TWO_STREAKS);
      expect(callouts()).toEqual([currentStreakText({ weeks: 5, open: false }, true, false)]);
      fixture.componentInstance.longest.set(true);
      await fixture.whenStable();
      expect(callouts()).toEqual([
        currentStreakText({ weeks: 5, open: false }, true, false),
        longestStreakText({ weeks: 10, from: WEEKS[30].start, to: WEEKS[39].start }),
      ]);
      await answer(ACTIVITY);
      expect(callouts()).toHaveLength(2);
      expect(callouts()[0]).toBe(currentStreakText({ weeks: 51, open: false }, true, true));
    });

    it('leave out the current streak of an archived repository, which cannot go on', async () => {
      repository.set({ archived: true });
      fixture.componentInstance.longest.set(true);
      await answer(ACTIVITY);
      expect(callouts()).toEqual([
        recordWeekText(WEEKS[51], true),
        longestStreakText({ weeks: 51, from: WEEKS[1].start, to: WEEKS[51].start }),
      ]);
    });

    it('leave out streaks under 4 weeks, and weeks that are no longer recent', async () => {
      await answer(activityOf([...Array(49).fill(0), 1, 1, 1]));
      expect(element().querySelector('.callouts')).toBeNull();
      // A month on, GitHub's weeks unchanged in the cache: no current streak, no recent record.
      now.set(Date.parse('2026-11-22T12:00:00Z'));
      await answer(ACTIVITY);
      expect(element().querySelector('.callouts')).toBeNull();
    });

    it('show only once the chart does, and stay while its table shows', async () => {
      expect(element().querySelector('.callouts')).toBeNull();
      activity.set({ status: 'computing' });
      await fixture.whenStable();
      expect(element().querySelector('.callouts')).toBeNull();
      await answer(ACTIVITY);
      element().querySelector<HTMLButtonElement>('.w-head button')!.click();
      await fixture.whenStable();
      expect(element().querySelector('table')).not.toBeNull();
      expect(callouts()).toHaveLength(2);
    });
  });
});

describe('RepositoryActivityTab', () => {
  it('shows the commit activity, taller, with its longest streak, and the 10 latest commits', async () => {
    const commits: Commit[] = Array.from({ length: 12 }, (_, index) => ({
      sha: `${index}`.padStart(7, '0'),
      message: `Commit ${index}`,
      author: undefined,
      authorAvatarUrl: undefined,
      committedAt: undefined,
      url: undefined,
    }));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: RepositoryData,
          useValue: {
            name: signal('acme/widget'),
            repository: signal(undefined),
            activity: () => ({
              state: signal({ status: 'ready', data: ACTIVITY }),
              retry: () => {},
            }),
            commits: () => ({ state: signal({ status: 'ready', data: commits }), retry: () => {} }),
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(RepositoryActivityTab);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const shown = fixture.debugElement.query(By.directive(RepositoryActivity)).componentInstance;
    expect([shown.height(), shown.longest()]).toEqual([240, true]);
    expect(fixture.debugElement.query(By.directive(RepositoryCommits))).not.toBeNull();
    expect(element.querySelectorAll('app-repository-commits li')).toHaveLength(10);
    expect(element.querySelector('app-repository-commits .Box-footer')).toBeNull();
  });
});
