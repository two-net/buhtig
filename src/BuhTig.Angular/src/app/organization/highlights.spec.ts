import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { OrganizationData } from '../dashboard/data';
import { OrganizationHighlights } from '../dashboard/resources';
import { Clock } from '../format/clock';
import { compactNumber, list } from '../format/format';
import {
  MOST_ACTIVE_HEADERS,
  NOTHING_COMPARED,
  NO_ACTIVE,
  NO_GROWTH,
  compared,
  growth,
  growthDescription,
  highlightsOf,
  madeWith,
  mostActiveDescription,
  mostStarred,
  period,
  truncatedHighlights,
  weeksDescription,
  PLAY_REVIEW,
} from '../highlights/messages';
import { weekOf } from '../repository/messages';
import { LeavingReview } from '../highlights/play';
import { Load } from '../widget/load';
import {
  OrganizationFastestGrowing,
  OrganizationHighlightsTab,
  OrganizationMostActive,
  OrganizationWeeks,
  OrganizationYear,
} from './highlights';

/** 52 weeks from the Sunday `from`, with `commits` in each but the busiest. */
function weeks(from: string, commits: number): { start: Date; commits: number }[] {
  return Array.from({ length: 52 }, (_, week) => ({
    start: new Date(Date.parse(from) + week * 7 * 24 * 60 * 60 * 1_000),
    commits: week === 30 ? 240 : commits,
  }));
}

/** The last 52 weeks of the organization `acme`. */
const YEAR: OrganizationHighlights = {
  from: new Date('2025-11-09'),
  to: new Date('2026-11-01'),
  compared: 25,
  of: 112,
  truncated: false,
  commits: 5_340,
  activeRepositories: 21,
  weeks: weeks('2025-11-09', 100),
  busiestWeek: { start: weeks('2025-11-09', 100)[30].start, commits: 240 },
  mostActive: [
    { name: 'widget', path: '/acme/widget', visibility: 'public', commits: 1_200 },
    { name: 'vault', path: '/acme/vault', visibility: 'private', commits: 300 },
  ],
  fastestGrowing: [
    { name: 'gadget', path: '/acme/gadget', visibility: 'public', before: 100, after: 340 },
    { name: 'vault', path: '/acme/vault', visibility: 'internal', before: 0, after: 12 },
  ],
  newRepositories: {
    count: 4,
    top: [
      { name: 'gizmo', path: '/acme/gizmo', visibility: 'public', stars: 30 },
      { name: 'secret', path: '/acme/secret', visibility: 'private', stars: 2 },
    ],
  },
};

/** The text that `element` shows, without the tooltips that hover and focus show. */
function shown(element: Element): string | undefined {
  const copy = element.cloneNode(true) as Element;
  copy.querySelectorAll('[role="tooltip"]').forEach((tooltip) => tooltip.remove());
  return copy.textContent?.replace(/\s+/g, ' ').trim();
}

describe("An organization's Highlights", () => {
  const highlights = signal<Load<OrganizationHighlights>>({ status: 'loading' });

  beforeEach(() => {
    highlights.set({ status: 'loading' });
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: Clock, useValue: { now: signal(Date.parse('2026-12-03T12:00:00Z')) } },
        {
          provide: OrganizationData,
          useValue: {
            login: signal('acme'),
            displayName: signal('Acme'),
            highlights: () => ({ state: highlights, retry: () => {} }),
          },
        },
      ],
    });
  });

  async function answer(fixture: ComponentFixture<unknown>, data: OrganizationHighlights) {
    highlights.set({ status: 'ready', data });
    await fixture.whenStable();
  }

  describe('in figures', () => {
    let fixture: ComponentFixture<OrganizationYear>;

    beforeEach(async () => {
      fixture = TestBed.createComponent(OrganizationYear);
      await fixture.whenStable();
    });

    const element = () => fixture.nativeElement as HTMLElement;
    const tiles = () =>
      [...element().querySelectorAll('.stat')].map((tile) => [...tile.children].map(shown));

    it("tell the year's commits, active and new repositories, and busiest week (FR-HIGH-07)", async () => {
      await answer(fixture, YEAR);
      expect(tiles()).toEqual([
        ['Commits', compactNumber(5_340), 'In the last 52 weeks'],
        ['Active repositories', '21', 'of 25 compared'],
        ['Busiest week', '240', weekOf(YEAR.busiestWeek!.start)],
        ['New repositories', '4', mostStarred(list(['gizmo', 'secret · Private']))],
      ]);
    });

    it('say which repositories were compared (FR-HIGH-06)', async () => {
      await answer(fixture, YEAR);
      expect(element().querySelector('.w-sub')?.textContent?.trim()).toBe(compared(25, 112));
      expect(compared(3, 3)).toContain('all 3');
    });

    it('say when there was nothing to compare, nor any repository new', async () => {
      await answer(fixture, {
        ...YEAR,
        compared: 0,
        of: 0,
        newRepositories: { count: 0, top: [] },
      });
      expect(element().querySelector('.w-state span')?.textContent).toBe(NOTHING_COMPARED);
    });
  });

  describe('per week', () => {
    let fixture: ComponentFixture<OrganizationWeeks>;

    beforeEach(async () => {
      fixture = TestBed.createComponent(OrganizationWeeks);
      await fixture.whenStable();
    });

    const element = () => fixture.nativeElement as HTMLElement;

    it('chart the commits of each week, with the months below, and the busiest named', async () => {
      await answer(fixture, YEAR);
      expect(element().querySelectorAll('.col').length).toBe(52);
      expect(element().querySelectorAll('.xaxis span').length).toBeGreaterThan(10);
      expect(element().querySelector('.w-sub')?.textContent?.trim()).toBe(
        weeksDescription(5_340, YEAR.busiestWeek!),
      );
    });

    it('list the weeks as a table, newest first (NFR-UX-04)', async () => {
      await answer(fixture, YEAR);
      element().querySelector<HTMLButtonElement>('.w-head button')!.click();
      await fixture.whenStable();
      expect(element().querySelectorAll('tbody tr').length).toBe(52);
      expect(element().querySelector('tbody tr td:last-child')?.textContent?.trim()).toBe('100');
    });

    it('say when there were no commits', async () => {
      await answer(fixture, { ...YEAR, commits: 0, busiestWeek: undefined });
      expect(element().querySelector('.w-state span')?.textContent).toBe(NO_ACTIVE);
    });
  });

  describe('most active', () => {
    let fixture: ComponentFixture<OrganizationMostActive>;

    beforeEach(async () => {
      fixture = TestBed.createComponent(OrganizationMostActive);
      await fixture.whenStable();
    });

    const element = () => fixture.nativeElement as HTMLElement;

    it('chart the repositories with the most commits, linking to their dashboards (FR-HIGH-07)', async () => {
      await answer(fixture, YEAR);
      expect(
        [...element().querySelectorAll('.hbar')].map((bar) => [
          bar.querySelector('.lab')?.textContent?.trim(),
          bar.querySelector('b')?.textContent,
          bar.getAttribute('href'),
        ]),
      ).toEqual([
        ['widget', compactNumber(1_200), '/acme/widget'],
        // Its visibility in words, not by color (FR-ORG-09, NFR-UX-05).
        ['vault · Private', '300', '/acme/vault'],
      ]);
      expect(element().querySelector('.w-sub')?.textContent?.trim()).toBe(
        mostActiveDescription('widget', 1_200),
      );
      element().querySelector<HTMLButtonElement>('.w-head button')!.click();
      await fixture.whenStable();
      expect(
        [...element().querySelectorAll('tr')].map((row) =>
          [...row.children].map((cell) => cell.textContent?.trim()),
        ),
      ).toEqual([[...MOST_ACTIVE_HEADERS], ['widget', '1,200'], ['vault · Private', '300']]);
    });

    it('say when none had commits', async () => {
      await answer(fixture, { ...YEAR, mostActive: [] });
      expect(element().querySelector('.w-state span')?.textContent).toBe(NO_ACTIVE);
    });
  });

  describe('fastest-growing', () => {
    let fixture: ComponentFixture<OrganizationFastestGrowing>;

    beforeEach(async () => {
      fixture = TestBed.createComponent(OrganizationFastestGrowing);
      await fixture.whenStable();
    });

    const element = () => fixture.nativeElement as HTMLElement;

    it('list the repositories whose commits grew the most, in text (FR-HIGH-07)', async () => {
      await answer(fixture, YEAR);
      const rows = [...element().querySelectorAll('.hl-growth li')];
      expect(
        rows.map((row) => [
          row.querySelector('a')?.textContent,
          row.querySelector('a')?.getAttribute('href'),
          row.querySelector('.label')?.textContent ?? null,
          row.querySelector('.hl-delta')?.textContent?.trim(),
          row.querySelector('.sr')?.textContent,
        ]),
      ).toEqual([
        ['gadget', '/acme/gadget', null, growth(100, 340), growthDescription(100, 340)],
        ['vault', '/acme/vault', 'Internal', growth(0, 12), growthDescription(0, 12)],
      ]);
      expect(growth(100, 340)).toBe('+240 (100 → 340)');
    });

    it('say when none grew', async () => {
      await answer(fixture, { ...YEAR, fastestGrowing: [] });
      expect(element().querySelector('.w-state span')?.textContent).toBe(NO_GROWTH);
    });
  });

  describe('tab', () => {
    let fixture: ComponentFixture<OrganizationHighlightsTab>;

    beforeEach(async () => {
      fixture = TestBed.createComponent(OrganizationHighlightsTab);
      await fixture.whenStable();
    });

    const element = () => fixture.nativeElement as HTMLElement;

    it('lays out each part in a frame, at the path of Insights on GitHub (FR-HIGH-01)', async () => {
      expect(element().querySelector('.hl-title')?.textContent?.trim()).toBe(highlightsOf('Acme'));
      expect(element().querySelector('.hl-foot')?.textContent?.trim()).toBe(
        madeWith(`${location.host}/orgs/acme/insights`),
      );
      expect(
        [...element().querySelectorAll('.w-head h2')].map((heading) => heading.textContent),
      ).toEqual(['The year in figures', 'Commits per week', 'Most active', 'Fastest-growing']);

      await answer(fixture, YEAR);
      expect(element().querySelector('.hl-period')?.textContent?.trim()).toBe(
        period(YEAR.from!, new Date('2026-11-07')),
      );
      expect(element().querySelector('.notice')).toBeNull();
    });

    it('says when the organization has more repositories than BuhTig reads (FR-ORG-08)', async () => {
      await answer(fixture, { ...YEAR, truncated: true });
      expect(element().querySelector('.notice')?.textContent?.trim()).toBe(
        truncatedHighlights('Acme'),
      );
    });

    it('links to their year in review, outside the panel (FR-HIGH-10)', () => {
      const link = element().querySelector<HTMLAnchorElement>('.hl-play a');
      expect(link?.textContent?.trim()).toBe(PLAY_REVIEW);
      expect(link?.getAttribute('href')).toBe('/orgs/acme/insights/review');
      expect(link?.closest('.hl')).toBeNull();
      expect(document.activeElement).not.toBe(link);
    });

    it('gives focus back to that link as the year in review closes', async () => {
      fixture.destroy();
      TestBed.inject(LeavingReview).leave();
      fixture = TestBed.createComponent(OrganizationHighlightsTab);
      document.body.append(fixture.nativeElement);
      await fixture.whenStable();
      expect(document.activeElement).toBe(element().querySelector('.hl-play a'));
      fixture.nativeElement.remove();
      // Only once.
      expect(TestBed.inject(LeavingReview).take()).toBe(false);
    });
  });
});
