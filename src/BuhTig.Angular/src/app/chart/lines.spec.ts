import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Tip } from '../tip/tip';
import { Tick, Unit } from './columns';
import { Line, LineChart } from './lines';
import { READ_WITH_KEYS } from './messages';

const commits: Unit = (count) => (count === 1 ? 'commit' : 'commits');

@Component({
  imports: [LineChart],
  template: `<app-line-chart
    [lines]="lines()"
    [labels]="labels"
    [ticks]="ticks"
    [unit]="unit"
    summary="acme/widget had 46 commits and other/gadget 10."
  />`,
})
class Host {
  readonly lines = signal<Line[]>([
    { name: 'acme/widget', values: [4, 42, 0, undefined] },
    { name: 'other/gadget', values: [10, undefined, 0, 0] },
  ]);
  readonly labels = ['Oct 5', 'Oct 12', 'Oct 19', 'Oct 26'].map((week) => `Week of ${week}, 2026`);
  readonly ticks: Tick[] = [{ at: 1, label: 'Oct', minor: false }];
  readonly unit = commits;
}

describe('LineChart (FR-COMP-04)', () => {
  let fixture: ComponentFixture<Host>;
  let tip: Tip;

  beforeEach(async () => {
    fixture = TestBed.createComponent(Host);
    tip = TestBed.inject(Tip);
    await fixture.whenStable();
  });

  const element = () => fixture.nativeElement as HTMLElement;
  const plot = () => element().querySelector<HTMLElement>('.plot')!;
  const lines = () =>
    [...element().querySelectorAll('polyline')].map((line) => [
      line.getAttribute('points'),
      line.classList.contains('dashed'),
    ]);
  const dots = () =>
    [...element().querySelectorAll<HTMLElement>('.dot')].map((dot) => [
      dot.style.bottom,
      dot.classList.contains('dashed'),
    ]);
  /** What the tooltip says, if it shows: where, then each side's figure. */
  const told = () => {
    const shown = tip.shown();
    return shown && [shown.label, ...(shown.rows ?? []).map((row) => `${row.label}: ${row.value}`)];
  };

  async function press(key: string): Promise<KeyboardEvent> {
    const event = new KeyboardEvent('keydown', { key, cancelable: true });
    plot().dispatchEvent(event);
    await fixture.whenStable();
    return event;
  }

  it('draws both lines on one scale, the first solid and the second dashed, with gaps', () => {
    // The top is 50, a round figure above the highest of either; each week in the middle of its
    // quarter of the width. The first has no figure for the last week, the second none for the
    // second: their lines break there.
    expect(lines()).toEqual([
      ['0.5,92.00 1.5,16.00 2.5,100.00', false],
      ['0.5,80.00 0.5,80.00', true],
      ['2.5,100.00 3.5,100.00', true],
    ]);
    expect(element().querySelector('svg.lines')?.getAttribute('viewBox')).toBe('0 0 4 100');
  });

  it('names each line beside its mark, so that color is not all that tells them apart', () => {
    const legend = [...element().querySelectorAll('.line-legend li')];
    expect(
      legend.map((item) => [
        item.textContent?.trim(),
        item.querySelector('line')?.classList.contains('dashed'),
      ]),
    ).toEqual([
      ['acme/widget', false],
      ['other/gadget', true],
    ]);
  });

  it('draws gridlines at nothing, halfway and the top, and labels its axis', () => {
    expect([...element().querySelectorAll('.gl')].map((line) => line.textContent?.trim())).toEqual([
      '0',
      '25',
      '50',
    ]);
    const tick = element().querySelector<HTMLElement>('.xaxis span')!;
    expect([tick.textContent?.trim(), tick.style.left]).toEqual(['Oct', '37.5%']);
  });

  it('is an image for assistive technology, which reads its summary (NFR-UX-04)', () => {
    expect(plot().getAttribute('role')).toBe('img');
    expect(plot().getAttribute('aria-label')).toBe(
      `acme/widget had 46 commits and other/gadget 10. ${READ_WITH_KEYS}`,
    );
    expect(element().querySelector('.line-legend')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('tells both figures of the week pointed at, by the pointer', async () => {
    const slot = element().querySelectorAll('.slot')[1];
    slot.dispatchEvent(new MouseEvent('pointermove', { clientX: 40, clientY: 90 }));
    await fixture.whenStable();
    expect(told()).toEqual(['Week of Oct 12, 2026', 'acme/widget: 42 commits', 'other/gadget: –']);
    expect(tip.shown()?.rows?.map((row) => row.dashed)).toEqual([false, true]);
    expect(tip.shown()?.point).toEqual({ x: 40, y: 90 });
    // A dot where a line has a figure, none where it has none.
    expect(dots()).toEqual([['84%', false]]);

    element().querySelector('.slots')!.dispatchEvent(new MouseEvent('pointerleave'));
    await fixture.whenStable();
    expect(tip.shown()).toBeUndefined();
    expect(element().querySelector('.guide')).toBeNull();
  });

  it('is read along by keyboard once it has focus (NFR-UX-03)', async () => {
    expect(plot().getAttribute('tabindex')).toBe('0');
    expect((await press('ArrowRight')).defaultPrevented).toBe(true);
    expect(told()?.[0]).toBe('Week of Oct 5, 2026');
    expect(plot().classList).toContain('kbd');
    expect(dots()).toEqual([
      ['8%', false],
      ['20%', true],
    ]);
    await press('End');
    expect(told()).toEqual(['Week of Oct 26, 2026', 'acme/widget: –', 'other/gadget: 0 commits']);
    await press('ArrowRight');
    expect(told()?.[0]).toBe('Week of Oct 26, 2026');
    await press('Home');
    expect(told()?.[0]).toBe('Week of Oct 5, 2026');
    expect((await press('Tab')).defaultPrevented).toBe(false);
    await press('Escape');
    expect(tip.shown()).toBeUndefined();
  });

  it('names the unit as each figure takes it, one or more', async () => {
    fixture.componentInstance.lines.set([
      { name: 'acme/widget', values: [1, 2, 0, 0] },
      { name: 'other/gadget', values: [2, 1, 0, 0] },
    ]);
    await fixture.whenStable();
    await press('ArrowRight');
    expect(told()).toEqual([
      'Week of Oct 5, 2026',
      'acme/widget: 1 commit',
      'other/gadget: 2 commits',
    ]);
  });

  it('draws a chart of nothing flat, against a top of 1', async () => {
    fixture.componentInstance.lines.set([
      { name: 'a/b', values: [0, 0, 0, 0] },
      { name: 'c/d', values: [0, 0, 0, 0] },
    ]);
    await fixture.whenStable();
    expect(lines().map(([points]) => points)).toEqual([
      '0.5,100.00 1.5,100.00 2.5,100.00 3.5,100.00',
      '0.5,100.00 1.5,100.00 2.5,100.00 3.5,100.00',
    ]);
  });
});
