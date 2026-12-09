import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Clock } from '../format/clock';
import { weekDate } from '../format/format';
import { Year } from './client';
import { year } from './testing';
import {
  NO_CONTRIBUTED,
  NO_OWNED,
  NO_RELEASES,
  NO_STAMPS,
  QUIET_YEAR,
  madeWith,
  periodText,
  weeksSummary,
} from './messages';
import { ProfileYear } from './year';

describe('ProfileYear (FR-PROF-01 to FR-PROF-06)', () => {
  const NOW = new Date('2026-12-09T12:00:00Z').getTime();
  let fixture: ComponentFixture<ProfileYear>;

  async function show(shown: Year, own = false, asOf = '2026-12-09T12:00:00Z'): Promise<void> {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: Clock, useValue: { now: signal(NOW) } }],
    });
    fixture = TestBed.createComponent(ProfileYear);
    fixture.componentRef.setInput('year', shown);
    fixture.componentRef.setInput('path', '/-/u/mona');
    fixture.componentRef.setInput('asOf', new Date(asOf));
    fixture.componentRef.setInput('own', own);
    fixture.autoDetectChanges();
    await fixture.whenStable();
  }

  const host = () => fixture.nativeElement as HTMLElement;
  const text = () => host().textContent!.replace(/\s+/g, ' ');
  const widget = (heading: string) =>
    [...host().querySelectorAll('app-widget')].find(
      (element) => element.querySelector('h2, h3')?.textContent?.trim() === heading,
    )!;

  it('lays the year out as Highlights are, to when it was read, with where it is', async () => {
    await show(year());
    expect(host().classList).toContain('hl');
    expect(host().querySelector('.hl-title')!.textContent?.trim()).toBe("mona's year on GitHub");
    expect(host().querySelector('.hl-period')!.textContent?.trim()).toBe(
      periodText(new Date('2025-12-14T00:00:00Z'), new Date('2026-12-09T12:00:00Z')),
    );
    expect(host().querySelector('.hl-foot')!.textContent?.trim()).toBe(
      madeWith(`${location.host}/-/u/mona`),
    );
  });

  it('shows its figures, weeks, streaks, languages, repositories, releases and stamps', async () => {
    await show(year());
    const stats = [...host().querySelectorAll('.hl-tiles .stat dt')].map((term) =>
      term.textContent?.trim(),
    );
    expect(stats).toEqual([
      'Contributions',
      'Longest streak',
      'Pull requests',
      'Reviews',
      'Releases',
    ]);
    expect(text()).toContain('52 of 52 weeks');
    // Of the latest that BuhTig read, which are fewer than all of them.
    expect(text()).toContain('2 of the latest 3 merged');
    // NFR-UX-04: the weeks in words.
    expect(text()).toContain(weeksSummary(361, 52, 52));
    // FR-PROF-03: the streak it ends with, through this week, the longest.
    const streaks = [...host().querySelectorAll('.callouts li')].map((item) =>
      item.textContent?.trim(),
    );
    expect(streaks).toEqual(['Contributions 52+ weeks in a row, through this week']);
    // A language's name from GitHub is text, never markup (NFR-SEC-03).
    expect(host().querySelector('b')).toBeNull();
    expect(text()).toContain('<b>Go</b>');
    // FR-PROF-04: public repositories alone, as the server tells them, linked.
    const links = [...host().querySelectorAll('a.ttl')].map((link) => link.getAttribute('href'));
    expect(links).toEqual(['/mona/widget', '/mona/widget', '/Mona/notes', '/octo/engine']);
    expect(widget('Most starred repositories').textContent).toContain('812 stars');
    expect(widget('Most starred repositories').textContent).toContain('1 star');
    expect(widget('Contributed to most').textContent).toContain(
      '30 commits, 4 pull requests, 5 issues',
    );
    expect(widget('Latest releases').textContent).toContain('v2.0.0');
    expect(host().querySelectorAll('.stamp')).toHaveLength(3);
  });

  it('says what there is none of, in a quiet year', async () => {
    const quiet = year({
      weeks: Array<number>(52).fill(0),
      longest_run: null,
      totals: { ...year().totals, contributions: 0, weeks: 0, releases: 0 },
      languages: [],
      owned: [],
      contributed: [],
      releases: [],
      stamps: [],
    });
    await show(quiet);
    for (const empty of [QUIET_YEAR, NO_OWNED, NO_CONTRIBUTED, NO_RELEASES, NO_STAMPS]) {
      expect(text()).toContain(empty);
    }
    expect(host().querySelector('.callouts')).toBeNull();
  });

  it('tells the streak as of when a published year was read, but of now on its own page', async () => {
    // Read three weeks ago, with contributions in each week up to then.
    const weeks = [...Array<number>(48).fill(0), 3, 3, 3, 3];
    const read = year({
      from: '2025-11-23T00:00:00.000Z',
      weeks,
      longest_run: { weeks: 4, from: '2026-10-25', to: '2026-11-15' },
    });
    await show(read, false, '2026-11-18T12:00:00Z');
    expect(host().querySelector('.callouts li')!.textContent?.trim()).toBe(
      'Contributions 4 weeks in a row, through this week',
    );
    fixture.destroy();
    TestBed.resetTestingModule();
    // Of now, those weeks are long over, so the streak is.
    await show(read, true, '2026-11-18T12:00:00Z');
    const streaks = [...host().querySelectorAll('.callouts li')].map((item) =>
      item.textContent?.trim(),
    );
    const [from, to] = [new Date('2026-10-25T00:00:00Z'), new Date('2026-11-15T00:00:00Z')];
    expect(streaks).toEqual([
      `Longest streak: 4 weeks, weeks of ${weekDate(from)} to ${weekDate(to)}`,
    ]);
  });
});
