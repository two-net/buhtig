import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Tip } from '../tip/tip';
import { Unit } from './columns';
import { READ_GRID_WITH_KEYS, hourOfWeek } from './messages';
import { PunchCard } from './punch-card';

/** A week of hours with 100 commits on Wednesday at 14:00 and 25 on Sunday at 1:00. */
function week(): number[][] {
  const hours = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
  hours[3][14] = 100;
  hours[0][1] = 25;
  return hours;
}

const commits: Unit = (count) => (count === 1 ? 'commit' : 'commits');

@Component({
  imports: [PunchCard],
  template: `<app-punch-card [values]="values()" [unit]="unit()" summary="Wednesdays are busy." />`,
})
class Host {
  readonly values = signal(week());
  readonly unit = signal<Unit | undefined>(commits);
}

describe('PunchCard', () => {
  let fixture: ComponentFixture<Host>;
  let tip: Tip;

  beforeEach(async () => {
    fixture = TestBed.createComponent(Host);
    tip = TestBed.inject(Tip);
    await fixture.whenStable();
  });

  const element = () => fixture.nativeElement as HTMLElement;
  const card = () => element().querySelector<HTMLElement>('.punch')!;
  const dots = () => [...element().querySelectorAll<SVGCircleElement>('circle.d')];
  const radius = (day: number, hour: number) => Number(dots()[day * 24 + hour].getAttribute('r'));
  const active = () => dots().findIndex((dot) => dot.classList.contains('active'));
  const told = () => {
    const shown = tip.shown();
    return shown && `${shown.value} · ${shown.label}`;
  };

  async function press(key: string): Promise<KeyboardEvent> {
    const event = new KeyboardEvent('keydown', { key, cancelable: true });
    card().dispatchEvent(event);
    await fixture.whenStable();
    return event;
  }

  it('draws a dot for each hour of the week, its area as large against the largest as its figure', () => {
    expect(dots().length).toBe(7 * 24);
    // A quarter of the commits, so a quarter of the area: half the radius.
    expect(radius(0, 1) / radius(3, 14)).toBeCloseTo(0.5, 2);
    // An hour without any is a dot apart.
    expect(dots()[0].classList).toContain('zero');
    expect(dots()[3 * 24 + 14].classList).not.toContain('zero');
  });

  it('draws them in one color, so that no figure rests on color alone (NFR-UX-05)', () => {
    expect(dots().some((dot) => dot.getAttribute('fill') || dot.style.fill)).toBe(false);
  });

  it('labels the days down its side from Sunday, and every third hour along its foot', () => {
    const labels = (selector: string) =>
      [...element().querySelectorAll(selector)].map((label) => label.textContent?.trim());
    expect(labels('text.pd').length).toBe(7);
    expect(labels('text.ph').length).toBe(8);
  });

  it('is an image for assistive technology, which reads its summary and how to read it (NFR-UX-04)', () => {
    expect(card().getAttribute('role')).toBe('img');
    expect(card().getAttribute('aria-label')).toBe(`Wednesdays are busy. ${READ_GRID_WITH_KEYS}`);
    expect(element().querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('tells the figure of the hour pointed at, by the pointer', async () => {
    const hour = element().querySelectorAll('svg g')[3 * 24 + 14];
    hour.dispatchEvent(new MouseEvent('pointermove', { clientX: 10, clientY: 20 }));
    await fixture.whenStable();
    expect(active()).toBe(3 * 24 + 14);
    expect(told()).toBe(`100 commits · ${hourOfWeek(3, 14)}`);
    expect(tip.shown()?.color).toBe('var(--s1)');

    element().querySelector('svg')!.dispatchEvent(new MouseEvent('pointerleave'));
    await fixture.whenStable();
    expect(active()).toBe(-1);
    expect(tip.shown()).toBeUndefined();
  });

  it('is read along by keyboard once it has focus, by hours and by days (NFR-UX-03)', async () => {
    expect(card().getAttribute('tabindex')).toBe('0');
    expect((await press('ArrowRight')).defaultPrevented).toBe(true);
    expect([active(), told()]).toEqual([0, `0 commits · ${hourOfWeek(0, 0)}`]);
    await press('ArrowRight');
    expect(told()).toBe(`25 commits · ${hourOfWeek(0, 1)}`);
    await press('ArrowDown');
    expect(active()).toBe(24 + 1);
    await press('End');
    expect(active()).toBe(24 + 23);
    // No further than the day's last hour.
    await press('ArrowRight');
    expect(active()).toBe(24 + 23);
    await press('Home');
    expect(active()).toBe(24);
    await press('ArrowUp');
    await press('ArrowUp');
    expect(active()).toBe(0);
    // No further than the first.
    await press('ArrowLeft');
    expect(active()).toBe(0);

    expect((await press('Tab')).defaultPrevented).toBe(false);
    await press('Escape');
    expect([active(), tip.shown()]).toEqual([-1, undefined]);
  });

  it('tells a figure without a unit as it is', async () => {
    fixture.componentInstance.unit.set(undefined);
    await fixture.whenStable();
    await press('ArrowLeft');
    expect(told()).toBe(`0 · ${hourOfWeek(0, 23)}`);
  });

  it('names the unit as the figure takes it, one or more', async () => {
    const hours = week();
    hours[0][23] = 1;
    fixture.componentInstance.values.set(hours);
    await fixture.whenStable();
    await press('ArrowLeft');
    expect(told()).toBe(`1 commit · ${hourOfWeek(0, 23)}`);
  });
});
