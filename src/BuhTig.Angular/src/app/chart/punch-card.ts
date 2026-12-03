import { Component, ElementRef, computed, inject, input, signal } from '@angular/core';
import { exactNumber, hourLabel, weekdayName } from '../format/format';
import { Tip } from '../tip/tip';
import { Unit } from './columns';
import { READ_GRID_WITH_KEYS, hourOfWeek } from './messages';

/** How wide and high each hour's cell is, how wide the days' labels, and how high the hours'. */
const CELL = 28;
const LEFT = 44;
const AXIS = 22;
/** The radius of the dot of the hour with the most. */
const MOST = CELL / 2 - 2;

/** One hour of the week, as the punch card draws it. */
interface Cell {
  day: number;
  hour: number;
  value: number;
  x: number;
  y: number;
  r: string;
}

/**
 * A punch card: a grid of the 7 days of the week, Sunday first, by the 24 hours of the day, each
 * hour a dot whose area is as large against the largest as its figure is, in one color, so that
 * no figure rests on color alone (NFR-UX-05). Pointing at an hour tells its figure, and so do the
 * arrow keys once the card has focus, and Esc stops (NFR-UX-03). Its dots grow as the widget
 * around it makes its entrance (FR-ANIM-06), from the first hours of the week to the last.
 *
 * Assistive technology reads its summary, and the widget around it shows its data as a table on
 * request (NFR-UX-04).
 */
@Component({
  selector: 'app-punch-card',
  template: `
    <div
      class="punch"
      tabindex="0"
      role="img"
      [attr.aria-label]="label()"
      (keydown)="move($event)"
      (blur)="leave()"
    >
      <svg
        [attr.viewBox]="'0 0 ' + WIDTH + ' ' + HEIGHT"
        aria-hidden="true"
        (pointerleave)="leave()"
      >
        @for (day of days; track day.day) {
          <text class="pd" [attr.x]="LEFT - 10" [attr.y]="day.y">{{ day.label }}</text>
        }
        @for (tick of ticks; track tick.hour) {
          <text class="ph" [attr.x]="tick.x" [attr.y]="HEIGHT - 6">{{ tick.label }}</text>
        }
        @for (cell of cells(); track $index) {
          <g (pointermove)="point($index, $event)">
            <rect
              [attr.x]="cell.x - CELL / 2"
              [attr.y]="cell.y - CELL / 2"
              [attr.width]="CELL"
              [attr.height]="CELL"
            />
            <circle
              class="d"
              [class.zero]="cell.value === 0"
              [class.active]="active() === $index"
              [attr.cx]="cell.x"
              [attr.cy]="cell.y"
              [attr.r]="cell.r"
              [style.--i]="cell.day + cell.hour"
            />
          </g>
        }
      </svg>
    </div>
  `,
  styles: ':host { display: block; }',
})
export class PunchCard {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly tip = inject(Tip);

  /** 7 days, Sunday first, of 24 hours each, from midnight: the figure of each. */
  readonly values = input.required<number[][]>();
  /** What the figures count, as the tooltip says them after each, if anything. */
  readonly unit = input<Unit>();
  /** What the card shows, in a sentence, as assistive technology reads it. */
  readonly summary = input.required<string>();

  /** The hour pointed at, by its index from Sunday at midnight, if any. */
  protected readonly active = signal<number | undefined>(undefined);

  protected readonly label = computed(() => `${this.summary()} ${READ_GRID_WITH_KEYS}`);

  protected readonly CELL = CELL;
  protected readonly LEFT = LEFT;
  protected readonly WIDTH = LEFT + 24 * CELL;
  protected readonly HEIGHT = 7 * CELL + AXIS;

  /** The days' labels, down the left. */
  protected readonly days = Array.from({ length: 7 }, (_, day) => ({
    day,
    label: weekdayName(day, 'short'),
    y: day * CELL + CELL / 2 + 4,
  }));

  /** Every third hour's label, along the bottom. */
  protected readonly ticks = Array.from({ length: 8 }, (_, index) => ({
    hour: index * 3,
    label: hourLabel(index * 3),
    x: LEFT + index * 3 * CELL + CELL / 2,
  }));

  protected readonly cells = computed((): Cell[] => {
    const values = this.values();
    const most = Math.max(1, ...values.flat());
    return values.flatMap((hours, day) =>
      hours.map((value, hour) => ({
        day,
        hour,
        value,
        x: LEFT + hour * CELL + CELL / 2,
        y: day * CELL + CELL / 2,
        // Its area, not its radius, is as large against the largest as its figure is.
        r: (value === 0 ? 1.5 : Math.max(2, MOST * Math.sqrt(value / most))).toFixed(2),
      })),
    );
  });

  protected point(index: number, event: PointerEvent): void {
    this.show(index, event);
  }

  protected leave(): void {
    this.active.set(undefined);
    this.tip.hide();
  }

  /**
   * ← and → point at the hour before and after, ↑ and ↓ at the same hour the day before and
   * after, Home and End at the day's first and last hour.
   */
  protected move(event: KeyboardEvent): void {
    const active = this.active();
    const day = active === undefined ? 0 : Math.floor(active / 24);
    const hour = active === undefined ? -1 : active % 24;
    let next: number;
    switch (event.key) {
      case 'ArrowRight':
        next = day * 24 + Math.min(23, hour + 1);
        break;
      case 'ArrowLeft':
        next = active === undefined ? 23 : day * 24 + Math.max(0, hour - 1);
        break;
      case 'ArrowDown':
        next = active === undefined ? 0 : Math.min(6, day + 1) * 24 + hour;
        break;
      case 'ArrowUp':
        next = active === undefined ? 0 : Math.max(0, day - 1) * 24 + hour;
        break;
      case 'Home':
        next = day * 24;
        break;
      case 'End':
        next = day * 24 + 23;
        break;
      case 'Escape':
        this.leave();
        return;
      default:
        return;
    }
    event.preventDefault();
    this.show(next);
  }

  private show(index: number, event?: PointerEvent): void {
    const cell = this.cells()[index];
    const dot = this.host.nativeElement.querySelectorAll('circle.d')[index];
    if (cell === undefined || dot === undefined) {
      return;
    }
    this.active.set(index);
    const unit = this.unit();
    this.tip.show(
      dot,
      {
        value: unit ? `${exactNumber(cell.value)} ${unit(cell.value)}` : exactNumber(cell.value),
        label: hourOfWeek(cell.day, cell.hour),
        color: 'var(--s1)',
      },
      event,
    );
  }
}
