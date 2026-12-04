import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { SAMPLE_DATA } from '../dashboard/links';
import { Clock } from '../format/clock';
import { SAMPLE_DATA_LABEL } from '../messages';
import { HighlightsFrame } from './frame';
import { highlightsOf, madeWith, period } from './messages';

@Component({
  imports: [HighlightsFrame],
  template: `
    <app-highlights-frame name="acme/widget" path="/acme/widget/pulse" [from]="from()" [to]="to()">
      <p class="shown">What they show</p>
    </app-highlights-frame>
  `,
})
class Host {
  readonly from = signal<Date | undefined>(undefined);
  readonly to = signal<Date | undefined>(undefined);
}

describe('HighlightsFrame', () => {
  const now = signal(Date.parse('2026-12-03T12:00:00Z'));
  let fixture: ComponentFixture<Host>;

  beforeEach(async () => {
    now.set(Date.parse('2026-12-03T12:00:00Z'));
    TestBed.configureTestingModule({ providers: [{ provide: Clock, useValue: { now } }] });
    fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
  });

  const element = () => fixture.nativeElement as HTMLElement;
  const covered = () => element().querySelector('.hl-period')?.textContent?.trim();

  async function cover(from: string, to: string): Promise<void> {
    fixture.componentInstance.from.set(new Date(from));
    fixture.componentInstance.to.set(new Date(to));
    await fixture.whenStable();
  }

  it('heads what it shows with the name, and ends it with where it is on BuhTig (FR-HIGH-01)', () => {
    expect(element().querySelector('h2')?.textContent?.trim()).toBe(highlightsOf('acme/widget'));
    expect(element().querySelector('.shown')?.textContent).toBe('What they show');
    expect(element().querySelector('footer')?.textContent?.trim()).toBe(
      madeWith(`${location.host}/acme/widget/pulse`),
    );
    expect(element().querySelector('app-highlights-frame')?.classList).toContain('hl');
  });

  it('says the period it covers once known, to the last day of the last week', async () => {
    expect(covered()).toBeUndefined();
    await cover('2025-11-09', '2026-11-01');
    expect(covered()).toBe(period(new Date('2025-11-09'), new Date('2026-11-07')));
  });

  it('ends the period today while its last week goes on', async () => {
    await cover('2025-12-07', '2026-11-29');
    expect(covered()).toBe(period(new Date('2025-12-07'), new Date('2026-12-03')));
    // Though never before the last week starts, as when the browser's clock is behind.
    now.set(Date.parse('2026-11-20T00:00:00Z'));
    await fixture.whenStable();
    expect(covered()).toBe(period(new Date('2025-12-07'), new Date('2026-11-29')));
  });

  it('says that sample data is sample data, beside its period and where it is (FR-DEMO-04)', async () => {
    fixture.destroy();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: Clock, useValue: { now } },
        { provide: SAMPLE_DATA, useValue: true },
      ],
    });
    fixture = TestBed.createComponent(Host);
    await cover('2025-11-09', '2026-11-01');
    expect(covered()).toBe(
      `${period(new Date('2025-11-09'), new Date('2026-11-07'))} · ${SAMPLE_DATA_LABEL}`,
    );
    expect(element().querySelector('footer')?.textContent?.trim()).toBe(
      `${madeWith(`${location.host}/acme/widget/pulse`)} · ${SAMPLE_DATA_LABEL}`,
    );
  });
});
