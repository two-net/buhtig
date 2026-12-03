import { Component, ElementRef, computed, inject, input, signal } from '@angular/core';
import { compactNumber, exactNumber } from '../format/format';
import { Tip, TipRow } from '../tip/tip';
import { niceMax, Tick, Unit } from './columns';
import { READ_WITH_KEYS } from './messages';

/** One of a line chart's lines: what it is of, and its figure at each place, if it has one. */
export interface Line {
  name: string;
  values: readonly (number | undefined)[];
}

/**
 * The colors of a line chart's lines, the first's and the second's. They are never all that tells
 * the lines apart: the first is solid and the second dashed, and the legend names each
 * (NFR-UX-05).
 */
export const LINE_COLORS = ['var(--s1)', 'var(--s2)'] as const;

/**
 * A chart of two lines over the same places, such as the weeks of a year, on one scale, as two
 * repositories' commit activities are compared (FR-COMP-04): the first solid, the second dashed,
 * each named in the legend above it. A place that a line has no figure for is a gap in it.
 * Pointing at a place tells both figures, and so do ← and →, Home and End once the chart has
 * focus, and Esc stops (NFR-UX-03). Its lines sweep in as the widget around it makes its
 * entrance (FR-ANIM-06).
 *
 * Assistive technology reads its summary, and the widget around it shows its data as a table on
 * request (NFR-UX-04).
 */
@Component({
  selector: 'app-line-chart',
  template: `
    <ul class="legend line-legend" aria-hidden="true">
      @for (line of lines(); track $index) {
        <li>
          <svg class="line-key" viewBox="0 0 18 4" width="18" height="4" focusable="false">
            <line x1="1" y1="2" x2="17" y2="2" [class.dashed]="$index === 1" />
          </svg>
          <span class="nm">{{ line.name }}</span>
        </li>
      }
    </ul>
    <div class="colchart linechart" [style.--plot-h.px]="height()">
      <div
        class="plot"
        [class.kbd]="keyboard() && active() !== undefined"
        tabindex="0"
        role="img"
        [attr.aria-label]="label()"
        (keydown)="move($event)"
        (blur)="leave()"
      >
        <div aria-hidden="true">
          @for (line of grid(); track line.value) {
            <div class="gl" [class.base]="line.value === 0" [style.bottom.%]="line.at">
              <span>{{ line.label }}</span>
            </div>
          }
        </div>
        <svg
          class="lines"
          [attr.viewBox]="'0 0 ' + places() + ' 100'"
          preserveAspectRatio="none"
          aria-hidden="true"
          focusable="false"
        >
          @for (line of paths(); track $index; let side = $index) {
            @for (points of line; track $index) {
              <polyline [attr.points]="points" [class.dashed]="side === 1" />
            }
          }
        </svg>
        @let at = active();
        @if (at !== undefined) {
          <div class="guide" aria-hidden="true" [style.left.%]="x(at)">
            @for (dot of dots(); track $index) {
              @if (dot !== undefined) {
                <i class="dot" [class.dashed]="$index === 1" [style.bottom.%]="dot"></i>
              }
            }
          </div>
        }
        <div class="slots" aria-hidden="true" (pointerleave)="leave()">
          @for (top of tops(); track $index) {
            <div class="slot" (pointermove)="point($index, $event)">
              <i [style.--h]="top + '%'"></i>
            </div>
          }
        </div>
      </div>
      <div class="xaxis" aria-hidden="true">
        @for (tick of ticks(); track tick.at) {
          <span [class.minor]="tick.minor" [style.left.%]="x(tick.at)">{{ tick.label }}</span>
        }
      </div>
    </div>
  `,
  styles: ':host { display: block; }',
})
export class LineChart {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly tip = inject(Tip);

  /** Two lines, of as many figures each as there are `labels`. */
  readonly lines = input.required<readonly Line[]>();
  /** What each place is, as the tooltip says, such as "Week of Oct 26, 2025". */
  readonly labels = input.required<readonly string[]>();
  readonly ticks = input<Tick[]>([]);
  /** What the figures count, as the tooltip says them after each, if anything. */
  readonly unit = input<Unit>();
  /** What the chart shows, in a sentence, as assistive technology reads it. */
  readonly summary = input.required<string>();
  readonly height = input(180);

  /** The place pointed at, by its index, if any, and whether the keyboard points at it. */
  protected readonly active = signal<number | undefined>(undefined);
  protected readonly keyboard = signal(false);

  protected readonly label = computed(() => `${this.summary()} ${READ_WITH_KEYS}`);
  protected readonly places = computed(() => this.labels().length);

  /** The top of the chart: a round figure at least as high as the highest figure of either. */
  private readonly top = computed(() =>
    niceMax(Math.max(0, ...this.lines().flatMap((line) => line.values.map((v) => v ?? 0)))),
  );

  protected readonly grid = computed(() => {
    const top = this.top();
    return [0, top / 2, top]
      .filter((value) => Number.isInteger(value))
      .map((value) => ({ value, at: (value / top) * 100, label: compactNumber(value) }));
  });

  /** How high a figure is, as a percentage of the chart's height. */
  private heightOf(value: number): number {
    return (value / this.top()) * 100;
  }

  /**
   * Each line as the points of its runs without gaps, in a box `places` wide and 100 high, each
   * place in the middle of its share of the width. A run of one place is a dot.
   */
  protected readonly paths = computed(() =>
    this.lines().map((line) => {
      const runs: string[][] = [];
      let run: string[] | undefined;
      line.values.forEach((value, index) => {
        if (value === undefined) {
          run = undefined;
          return;
        }
        if (run === undefined) {
          run = [];
          runs.push(run);
        }
        run.push(`${index + 0.5},${(100 - this.heightOf(value)).toFixed(2)}`);
      });
      return runs.map((points) =>
        (points.length === 1 ? [points[0], points[0]] : points).join(' '),
      );
    }),
  );

  /** The height of the higher figure at each place, where its tooltip points. */
  protected readonly tops = computed(() =>
    this.labels().map((_, index) =>
      this.heightOf(Math.max(0, ...this.lines().map((line) => line.values[index] ?? 0))).toFixed(2),
    ),
  );

  /** The heights of the lines' figures at the place pointed at, if they have them there. */
  protected readonly dots = computed(() => {
    const at = this.active();
    return at === undefined
      ? []
      : this.lines().map((line) => {
          const value = line.values[at];
          return value === undefined ? undefined : this.heightOf(value);
        });
  });

  /** Where place `index` is across the chart, as a percentage of its width. */
  protected x(index: number): number {
    return ((index + 0.5) / this.places()) * 100;
  }

  protected point(index: number, event: PointerEvent): void {
    this.keyboard.set(false);
    this.show(index, event);
  }

  protected leave(): void {
    this.active.set(undefined);
    this.keyboard.set(false);
    this.tip.hide();
  }

  /** ← and → point at the place before and after, Home and End at the first and last. */
  protected move(event: KeyboardEvent): void {
    const last = this.places() - 1;
    if (last < 0) {
      return;
    }
    const active = this.active();
    let next: number;
    switch (event.key) {
      case 'ArrowRight':
        next = active === undefined ? 0 : Math.min(last, active + 1);
        break;
      case 'ArrowLeft':
        next = active === undefined ? last : Math.max(0, active - 1);
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = last;
        break;
      case 'Escape':
        this.leave();
        return;
      default:
        return;
    }
    event.preventDefault();
    this.keyboard.set(true);
    this.show(next);
  }

  private show(index: number, event?: PointerEvent): void {
    this.active.set(index);
    const mark = this.host.nativeElement.querySelectorAll('.slot i')[index];
    const label = this.labels()[index];
    if (mark === undefined || label === undefined) {
      return;
    }
    const unit = this.unit();
    const rows = this.lines().map((line, side): TipRow => {
      const value = line.values[index];
      const figure = value === undefined ? '–' : exactNumber(value);
      return {
        label: line.name,
        value: unit && value !== undefined ? `${figure} ${unit(value)}` : figure,
        color: LINE_COLORS[side] ?? LINE_COLORS[0],
        dashed: side === 1,
      };
    });
    this.tip.show(mark, { value: '', label, rows }, event);
  }
}
