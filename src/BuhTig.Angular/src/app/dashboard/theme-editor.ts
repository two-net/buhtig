import {
  Component,
  DestroyRef,
  computed,
  inject,
  input,
  linkedSignal,
  output,
} from '@angular/core';
import { Icon } from '../icon/icon';
import { Colors, PARTS, color, illegible } from './card-theme';
import {
  COLORS_HINT,
  COLOR_NAMES,
  OWN_COLORS,
  notAColor,
  pickColor,
  tooLittleContrast,
} from './messages';

/** How long the user may pause while changing a color before the editor offers it, in ms. */
const SETTLE = 300;

let count = 0;

/**
 * The editor of the user's own colors for cards and badges, in the Share dialog (FR-SHARE-14):
 * the background, the text and the accent, each with a picker and as hexadecimal digits. It
 * offers the colors once they are legible together, as the server would draw them
 * (FR-SHARE-13), and the user has paused, so that the card's preview is not fetched anew at each
 * step of a picker. Otherwise it says why it does not: which color is not one, or which has too
 * little contrast with the background, and how much it has.
 */
@Component({
  selector: 'app-theme-editor',
  imports: [Icon],
  template: `
    <div class="theme-editor" role="group" [attr.aria-label]="OWN_COLORS">
      @for (part of PARTS; track part) {
        @let name = COLOR_NAMES[part];
        <div class="theme-color">
          <label class="theme-name" [for]="id + '-' + part">{{ name }}</label>
          <input
            #swatch
            type="color"
            class="theme-swatch"
            [value]="'#' + shown()[part]"
            [attr.aria-label]="pickColor(name)"
            (input)="pick(part, swatch.value)"
          />
          <input
            #hex
            class="input theme-hex"
            [id]="id + '-' + part"
            [value]="texts()[part]"
            maxlength="7"
            autocomplete="off"
            autocapitalize="off"
            spellcheck="false"
            [attr.aria-invalid]="problem()?.part === part ? 'true' : null"
            [attr.aria-describedby]="id + '-msg'"
            (input)="edit(part, hex.value)"
          />
        </div>
      }
      <div class="theme-msg" [class.err]="problem()" [id]="id + '-msg'">
        @if (problem(); as problem) {
          <app-icon name="alert" /><span role="alert">{{ problem.message }}</span>
        } @else {
          <span>{{ COLORS_HINT }}</span>
        }
      </div>
    </div>
  `,
  styles: ':host { display: block; }',
})
export class ThemeEditor {
  /** The colors to start from: those the user last chose, or a theme's. */
  readonly colors = input.required<Colors>();

  /** The colors that the user chose, once legible together, and once the user has paused. */
  readonly chosen = output<Colors>();

  protected readonly id = `theme-editor-${count++}`;

  /**
   * What is typed of each color, whether or not it is one yet. It starts as the colors, and is
   * kept as typed while they are the same colors, as when the dialog keeps what was offered.
   */
  protected readonly texts = linkedSignal<Colors, Colors>({
    source: this.colors,
    computation: (colors, previous) =>
      previous && PARTS.every((part) => color(previous.value[part]) === colors[part])
        ? previous.value
        : { ...colors },
  });

  /** Each color as typed, or, while what is typed is none, as it was. */
  protected readonly shown = computed<Colors>(() => {
    const [texts, colors] = [this.texts(), this.colors()];
    return {
      bg: color(texts.bg) ?? colors.bg,
      fg: color(texts.fg) ?? colors.fg,
      accent: color(texts.accent) ?? colors.accent,
    };
  });

  /** What is wrong with the colors typed, if anything: which of them, and what to say of it. */
  protected readonly problem = computed(() => {
    const texts = this.texts();
    const notOne = PARTS.find((part) => color(texts[part]) === undefined);
    if (notOne !== undefined) {
      return { part: notOne, message: notAColor(COLOR_NAMES[notOne]) };
    }
    const wrong = illegible(this.shown());
    return wrong && { part: wrong.part, message: tooLittleContrast(wrong.part, wrong.contrast) };
  });

  private settling: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.settling));
  }

  /** Takes the color that a picker gives, as `#rrggbb`, as the digits alone. */
  protected pick(part: keyof Colors, value: string): void {
    this.edit(part, color(value) ?? value);
  }

  /** Takes `text` as `part`, and offers the colors once the user pauses, if they are legible. */
  protected edit(part: keyof Colors, text: string): void {
    this.texts.update((texts) => ({ ...texts, [part]: text }));
    clearTimeout(this.settling);
    if (this.problem() === undefined) {
      const colors = this.shown();
      this.settling = setTimeout(() => this.chosen.emit(colors), SETTLE);
    }
  }

  protected readonly PARTS = PARTS;
  protected readonly OWN_COLORS = OWN_COLORS;
  protected readonly COLOR_NAMES = COLOR_NAMES;
  protected readonly COLORS_HINT = COLORS_HINT;
  protected readonly pickColor = pickColor;
}
