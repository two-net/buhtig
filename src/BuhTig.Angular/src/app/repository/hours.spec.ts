import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { hourOfWeek } from '../chart/messages';
import { RepositoryData } from '../dashboard/data';
import { Hours } from '../dashboard/resources';
import {
  ALL_TIME,
  HOURS_HEADERS,
  NO_HOURS,
  TOO_MANY_HOURS,
  hoursDescription,
} from '../highlights/messages';
import { Load } from '../widget/load';
import { RepositoryHours } from './hours';

/** When the commits of `acme/widget` were made: 25 on Wednesday at 14:00, 3 on Sunday at 1:00. */
function hoursOf(): Hours {
  const hours = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
  hours[3][14] = 25;
  hours[0][1] = 3;
  return {
    hours,
    commits: 28,
    peak: { day: 3, hour: 14, commits: 25 },
    busiestDay: { day: 3, commits: 25 },
    busiestHour: { hour: 14, commits: 25 },
    tooLarge: false,
  };
}

describe('RepositoryHours', () => {
  const hours = signal<Load<Hours>>({ status: 'loading' });
  let fixture: ComponentFixture<RepositoryHours>;

  beforeEach(async () => {
    hours.set({ status: 'loading' });
    TestBed.configureTestingModule({
      providers: [
        {
          provide: RepositoryData,
          useValue: { hours: () => ({ state: hours, retry: () => {} }) },
        },
      ],
    });
    fixture = TestBed.createComponent(RepositoryHours);
    await fixture.whenStable();
  });

  const element = () => fixture.nativeElement as HTMLElement;
  const summary = () => element().querySelector('.w-sub')?.textContent?.trim();

  async function answer(data: Hours): Promise<void> {
    hours.set({ status: 'ready', data });
    await fixture.whenStable();
  }

  it('shows when the commits were made as a punch card, of all time, in local time (FR-HIGH-05)', async () => {
    expect(element().querySelector('h2')?.textContent).toBe('Peak hours');
    await answer(hoursOf());
    expect(element().querySelector('.hl-note')?.textContent?.trim()).toBe(ALL_TIME);
    expect(element().querySelectorAll('app-punch-card circle.d').length).toBe(7 * 24);
  });

  it('names the peak hour, the busiest day and hour, and reads it so (NFR-UX-04)', async () => {
    await answer(hoursOf());
    expect(summary()).toBe(hoursDescription(28, { day: 3, hour: 14, commits: 25 }, 3, 14));
    expect(element().querySelector('.punch')?.getAttribute('aria-label')).toContain(summary());
  });

  it('lists each hour of the week that had commits as a table', async () => {
    await answer(hoursOf());
    element().querySelector<HTMLButtonElement>('.w-head button')!.click();
    await fixture.whenStable();
    expect(
      [...element().querySelectorAll('tr')].map((row) =>
        [...row.children].map((cell) => cell.textContent?.trim()),
      ),
    ).toEqual([[...HOURS_HEADERS], [hourOfWeek(0, 1), '3'], [hourOfWeek(3, 14), '25']]);
  });

  it("says GitHub doesn't count the commits of repositories this large by hour", async () => {
    await answer({ ...hoursOf(), commits: 0, peak: undefined, tooLarge: true });
    expect(element().querySelector('.w-body p.w-state')?.textContent?.trim()).toBe(TOO_MANY_HOURS);
    expect(element().querySelector('app-punch-card, .w-sub, .w-head button')).toBeNull();
  });

  it('says when there are no commits yet', async () => {
    await answer({
      ...hoursOf(),
      hours: Array.from({ length: 7 }, () => Array<number>(24).fill(0)),
      commits: 0,
      peak: undefined,
      busiestDay: undefined,
      busiestHour: undefined,
    });
    expect(element().querySelector('.w-state span')?.textContent).toBe(NO_HOURS);
  });
});
