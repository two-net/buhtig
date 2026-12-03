import { ComponentFixture, TestBed } from '@angular/core/testing';
import { PairedBars } from './paired-bars';

describe('PairedBars (FR-COMP-05)', () => {
  let fixture: ComponentFixture<PairedBars>;

  beforeEach(async () => {
    fixture = TestBed.createComponent(PairedBars);
    fixture.componentRef.setInput('summary', '50% of acme was pushed to, and 25% of other.');
    fixture.componentRef.setInput('rows', [
      {
        label: 'Last 7 days',
        values: [
          { share: 0.5, text: '10 (50%)' },
          { share: 0.25, text: '1 (25%)' },
        ],
      },
      {
        label: 'Older',
        values: [
          { share: 0.5, text: '10 (50%)' },
          { share: 0, text: '0 (0%)' },
        ],
      },
    ]);
    await fixture.whenStable();
  });

  const element = () => fixture.nativeElement as HTMLElement;

  it("draws each side's share of its own whole on one scale, the second hatched", () => {
    const rows = [...element().querySelectorAll('.pbar-row')];
    expect(
      rows.map((row) => [
        row.querySelector('.pbar-lab')?.textContent?.trim(),
        ...[...row.querySelectorAll<HTMLElement>('.pbar')].map((bar) => [
          bar.querySelector<HTMLElement>('i')!.style.getPropertyValue('--w'),
          bar.textContent?.trim(),
          bar.classList.contains('second'),
        ]),
      ]),
    ).toEqual([
      ['Last 7 days', ['1.0000', '10 (50%)', false], ['0.5000', '1 (25%)', true]],
      ['Older', ['1.0000', '10 (50%)', false], ['0.0000', '0 (0%)', true]],
    ]);
  });

  it('is an image for assistive technology, which reads its summary (NFR-UX-04)', () => {
    const chart = element().querySelector('.pbars')!;
    expect(chart.getAttribute('role')).toBe('img');
    expect(chart.getAttribute('aria-label')).toBe('50% of acme was pushed to, and 25% of other.');
  });

  it('draws nothing of a chart of nothing', async () => {
    fixture.componentRef.setInput('rows', [
      {
        label: 'Older',
        values: [
          { share: 0, text: '0 (0%)' },
          { share: 0, text: '0 (0%)' },
        ],
      },
    ]);
    await fixture.whenStable();
    expect(
      [...element().querySelectorAll<HTMLElement>('.pbar i')].map((bar) =>
        bar.style.getPropertyValue('--w'),
      ),
    ).toEqual(['0', '0']);
  });
});
