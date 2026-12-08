import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RepositoryData } from '../dashboard/data';
import { Committers, Highlights, Hours } from '../dashboard/resources';
import { Clock } from '../format/clock';
import { compactNumber, exactNumber, weekdayName } from '../format/format';
import {
  NO_RELEASES,
  NO_WEEKDAYS,
  QUIET_YEAR,
  WEEKDAYS_HEADERS,
  highlightsOf,
  madeWith,
  period,
  runOf,
  weekdaysDescription,
  PLAY_REVIEW,
} from '../highlights/messages';
import { LeavingReview } from '../highlights/play';
import { Load } from '../widget/load';
import { FAILED } from '../widget/messages';
import { RepositoryHighlightsTab, RepositoryWeekdays, RepositoryYear } from './highlights';
import { weekOf } from './messages';

/** The last 52 weeks of `acme/widget`. */
const YEAR: Highlights = {
  from: new Date('2025-11-09'),
  to: new Date('2026-11-01'),
  commits: 12_345,
  activeWeeks: 51,
  busiestWeek: { start: new Date('2026-03-01'), commits: 240 },
  weekdays: [5, 3_000, 2_000, 4_000, 2_000, 1_330, 10],
  busiestWeekday: { day: 3, commits: 4_000 },
  longestRun: { weeks: 40, from: new Date('2026-01-25'), to: new Date('2026-11-01') },
  releases: {
    count: 7,
    prereleases: 2,
    more: false,
    latest: {
      tag: 'v2.1.0',
      publishedAt: new Date('2026-10-01T12:00:00Z'),
      url: 'https://github.com/acme/widget/releases/tag/v2.1.0',
    },
  },
};

/** A year without commits or releases. */
const QUIET: Highlights = {
  ...YEAR,
  commits: 0,
  activeWeeks: 0,
  busiestWeek: undefined,
  weekdays: [0, 0, 0, 0, 0, 0, 0],
  busiestWeekday: undefined,
  longestRun: undefined,
  releases: { count: 0, prereleases: 0, more: false, latest: undefined },
};

/** The text that `element` shows, without the tooltips that hover and focus show. */
function shown(element: Element): string | undefined {
  const copy = element.cloneNode(true) as Element;
  copy.querySelectorAll('[role="tooltip"]').forEach((tooltip) => tooltip.remove());
  return copy.textContent?.replace(/\s+/g, ' ').trim();
}

describe("A repository's Highlights", () => {
  const highlights = signal<Load<Highlights>>({ status: 'loading' });
  const committers = signal<Load<Committers>>({ status: 'loading' });
  const hours = signal<Load<Hours>>({ status: 'loading' });
  const retry = vi.fn();

  beforeEach(() => {
    highlights.set({ status: 'loading' });
    committers.set({ status: 'loading' });
    hours.set({ status: 'loading' });
    retry.mockClear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: Clock, useValue: { now: signal(Date.parse('2026-12-03T12:00:00Z')) } },
        {
          provide: RepositoryData,
          useValue: {
            name: signal('acme/widget'),
            repository: signal(undefined),
            highlights: () => ({ state: highlights, retry }),
            committers: () => ({ state: committers, retry: () => {} }),
            hours: () => ({ state: hours, retry: () => {} }),
          },
        },
      ],
    });
  });

  async function answer(fixture: ComponentFixture<unknown>, data: Highlights): Promise<void> {
    highlights.set({ status: 'ready', data });
    await fixture.whenStable();
  }

  describe('in figures', () => {
    let fixture: ComponentFixture<RepositoryYear>;

    beforeEach(async () => {
      fixture = TestBed.createComponent(RepositoryYear);
      await fixture.whenStable();
    });

    const element = () => fixture.nativeElement as HTMLElement;
    /** Each tile's name, then its figures. */
    const tiles = () =>
      [...element().querySelectorAll('.stat')].map((tile) => [...tile.children].map(shown));

    it("tell the year's commits, weeks with commits, busiest week and longest run (FR-HIGH-02)", async () => {
      expect(element().querySelector('.skel')).not.toBeNull();
      await answer(fixture, YEAR);
      expect(tiles().slice(0, 4)).toEqual([
        ['Commits', compactNumber(12_345), 'In the last 52 weeks'],
        ['Weeks with commits', '51 of 52'],
        ['Busiest week', '240', weekOf(YEAR.busiestWeek!.start)],
        ['Longest streak', '40 weeks', runOf(YEAR.longestRun!.from, YEAR.longestRun!.to)],
      ]);
      // The exact figure on hover and focus (UI-06).
      expect(element().querySelector('.stat [role="tooltip"]')?.textContent).toBe(
        exactNumber(12_345),
      );
    });

    it('tell the releases of the year, and link the latest to its page on GitHub (FR-HIGH-04)', async () => {
      await answer(fixture, YEAR);
      expect(tiles()[4]).toEqual(['Releases', '7', 'Including 2 pre-releases', 'Latest: v2.1.0']);
      expect(element().querySelector('.stat a')?.getAttribute('href')).toBe(
        YEAR.releases.latest!.url,
      );

      await answer(fixture, {
        ...YEAR,
        releases: { count: 100, prereleases: 0, more: true, latest: undefined },
      });
      expect(tiles()[4]).toEqual(['Releases', '100+']);
    });

    it('say what there is none of in a year with releases but no commits', async () => {
      await answer(fixture, { ...QUIET, releases: { ...YEAR.releases, latest: undefined } });
      expect(tiles().slice(2)).toEqual([
        ['Busiest week', 'None', 'No commits'],
        ['Longest streak', 'None', 'No commits'],
        ['Releases', '7', 'Including 2 pre-releases'],
      ]);
      await answer(fixture, { ...YEAR, releases: { ...QUIET.releases } });
      expect(tiles()[4]).toEqual(['Releases', '0', NO_RELEASES]);
    });

    it('say when the year had neither commits nor releases', async () => {
      await answer(fixture, QUIET);
      expect(element().querySelector('.w-state span')?.textContent).toBe(QUIET_YEAR);
      expect(element().querySelector('.stat')).toBeNull();
    });

    it('say when they failed to load, and try again (FR-REPO-09)', async () => {
      highlights.set({ status: 'error', failure: 'github' });
      await fixture.whenStable();
      expect(element().querySelector('.w-state span')?.textContent).toBe(FAILED);
      element().querySelector('button')!.click();
      expect(retry).toHaveBeenCalledOnce();
    });
  });

  describe('by day of the week', () => {
    let fixture: ComponentFixture<RepositoryWeekdays>;

    beforeEach(async () => {
      fixture = TestBed.createComponent(RepositoryWeekdays);
      await fixture.whenStable();
    });

    const element = () => fixture.nativeElement as HTMLElement;
    const bars = () =>
      [...element().querySelectorAll('.hbar')].map((bar) => [
        bar.querySelector('.lab')?.textContent?.trim(),
        bar.querySelector('b')?.textContent,
      ]);
    const summary = () => element().querySelector('.w-sub')?.textContent?.trim();

    it('chart the commits of each day from Sunday, as GitHub counts the days (FR-HIGH-02)', async () => {
      await answer(fixture, YEAR);
      expect(bars()).toEqual(
        YEAR.weekdays!.map((commits, day) => [weekdayName(day), compactNumber(commits)]),
      );
      expect(summary()).toBe(weekdaysDescription(3, 4_000, 12_345));
      expect(element().querySelector('.hbars')?.getAttribute('aria-label')).toBe(summary());
    });

    it('list them as a table (NFR-UX-04)', async () => {
      await answer(fixture, YEAR);
      element().querySelector<HTMLButtonElement>('.w-head button')!.click();
      await fixture.whenStable();
      const rows = [...element().querySelectorAll('tr')].map((row) =>
        [...row.children].map((cell) => cell.textContent?.trim()),
      );
      expect(rows[0]).toEqual([...WEEKDAYS_HEADERS]);
      expect(rows[4]).toEqual([weekdayName(3), '4,000']);
      expect(rows.length).toBe(8);
    });

    it("say when GitHub didn't count the commits by day, or there were none", async () => {
      await answer(fixture, { ...YEAR, weekdays: undefined, busiestWeekday: undefined });
      expect(element().querySelector('.w-state span')?.textContent).toBe(NO_WEEKDAYS);
      await answer(fixture, QUIET);
      expect(element().querySelector('.w-state span')?.textContent).toBe(QUIET_YEAR);
      expect(element().querySelector('.hbars')).toBeNull();
    });
  });

  describe('tab', () => {
    let fixture: ComponentFixture<RepositoryHighlightsTab>;

    beforeEach(async () => {
      fixture = TestBed.createComponent(RepositoryHighlightsTab);
      await fixture.whenStable();
    });

    const element = () => fixture.nativeElement as HTMLElement;

    it('lays out each part in a frame, with the period once known (FR-HIGH-01)', async () => {
      expect(element().querySelector('.hl-title')?.textContent?.trim()).toBe(
        highlightsOf('acme/widget'),
      );
      expect(element().querySelector('.hl-period')).toBeNull();
      expect(element().querySelector('.hl-foot')?.textContent?.trim()).toBe(
        madeWith(`${location.host}/acme/widget/pulse`),
      );
      expect(
        [...element().querySelectorAll('.w-head h2')].map((heading) => heading.textContent),
      ).toEqual([
        'The year in figures',
        'Commits by day of the week',
        'Top committers',
        'Peak hours',
      ]);

      await answer(fixture, YEAR);
      expect(element().querySelector('.hl-period')?.textContent?.trim()).toBe(
        period(YEAR.from!, new Date('2026-11-07')),
      );
    });

    it('links to their year in review, outside the panel (FR-HIGH-10)', () => {
      const link = element().querySelector<HTMLAnchorElement>('.hl-play a');
      expect(link?.textContent?.trim()).toBe(PLAY_REVIEW);
      expect(link?.getAttribute('href')).toBe('/acme/widget/pulse/review');
      expect(link?.closest('.hl')).toBeNull();
      expect(document.activeElement).not.toBe(link);
    });

    it('gives focus back to that link as the year in review closes', async () => {
      fixture.destroy();
      TestBed.inject(LeavingReview).leave();
      fixture = TestBed.createComponent(RepositoryHighlightsTab);
      document.body.append(fixture.nativeElement);
      await fixture.whenStable();
      expect(document.activeElement).toBe(element().querySelector('.hl-play a'));
      fixture.nativeElement.remove();
      // Only once.
      expect(TestBed.inject(LeavingReview).take()).toBe(false);
    });
  });
});
