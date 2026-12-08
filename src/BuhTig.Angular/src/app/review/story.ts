import { DOCUMENT } from '@angular/common';
import {
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { SAMPLE_DATA } from '../dashboard/links';
import { TRY_AGAIN } from '../dashboard/messages';
import { LeavingReview } from '../highlights/play';
import { Icon } from '../icon/icon';
import { inDialog, isField } from '../keys/keys';
import { SAMPLE_DATA_LABEL, YEAR_IN_REVIEW } from '../messages';
import { Motion } from '../motion/motion';

import { Tip } from '../tip/tip';
import {
  ALL_HIGHLIGHTS,
  BACK_TO_HIGHLIGHTS,
  CANNOT_LOAD,
  CAROUSEL,
  CLOSE,
  DOWNLOAD,
  NEXT,
  PAUSE,
  PLAY,
  PLAY_HINT,
  PREPARING,
  PREVIOUS,
  SLIDE,
  SLIDES,
  imageName,
  position,
  reviewLabel,
  slideLabel,
} from './messages';
import { Picture, draw } from './picture';
import { Slide } from './slides';

/** How long each slide shows while the story plays (FR-HIGH-12). */
export const SLIDE_MS = 6_000;

/** How long a slide shows before its image is drawn, so that stepping through draws none. */
export const SETTLE_MS = 400;

/** How far a pointer moves across the slides, in pixels, to swipe to another. */
const SWIPE_PX = 48;

/** How far it may move and still tap. */
const TAP_PX = 10;

/** What a tap or a swipe on the slides leaves to what it lands on. */
const CONTROLS = 'a, button, input, select, textarea, [tabindex], [role="img"]';

/**
 * A year in review (FR-HIGH-10 to FR-HIGH-14): a dashboard's Highlights told as a story, full
 * screen, one figure a slide, after a cover, to end on the whole panel, which is projected into
 * it. It is a carousel, as WAI-ARIA's pattern has it, but never modal, so that the app's keys
 * still work around it.
 *
 * - ← and → move by one slide, Home and End to the first and the last, Esc closes it, but where
 *   the panel's charts and figures take keys of their own (NFR-UX-03). A tap on its left third goes
 *   back, elsewhere on to the next, as does a swipe. Buttons do the same, and pick any slide.
 * - Play moves on every few seconds until paused, or until the last slide, and stops when the page
 *   is hidden (WCAG 2.2.2). Nothing moves of itself until then, and nothing of it is kept. Where
 *   motion is not welcome, slides change at once (FR-ANIM-10).
 * - Each slide's figure is text (NFR-UX-02), announced as it shows while the story does not play.
 * - Each slide may be downloaded as an image of 1080 × 1920, drawn in the browser (FR-HIGH-13),
 *   but not of sample data (FR-DEMO-05).
 */
@Component({
  selector: 'app-story',
  imports: [Icon, RouterLink],
  template: `
    <section
      class="rv"
      [attr.aria-label]="label()"
      [attr.aria-roledescription]="CAROUSEL"
      [class.at-end]="atEnd()"
    >
      <header class="rv-bar">
        <h1 #heading class="rv-title" tabindex="-1">
          <span class="rv-name">{{ name() }}</span>
          <span class="rv-sep" aria-hidden="true">·</span>
          <span>{{ YEAR_IN_REVIEW }}</span>
        </h1>
        @if (!downloads) {
          <span class="label">{{ SAMPLE_DATA_LABEL }}</span>
        }
        @if (state() === 'ready') {
          <button
            type="button"
            class="btn rv-play"
            [title]="playing() ? '' : PLAY_HINT"
            (click)="toggle()"
          >
            <app-icon [name]="playing() ? 'pause' : 'play'" />{{ playing() ? PAUSE : PLAY }}
          </button>
        }
        <a class="btn rv-close" [routerLink]="close()" [attr.aria-label]="CLOSE" (click)="leave()">
          <app-icon name="x" />
        </a>
      </header>
      @switch (state()) {
        @case ('loading') {
          <p class="rv-wait calc" role="status"><app-icon name="spinner" />{{ PREPARING }}</p>
        }
        @case ('failed') {
          <div class="rv-wait" role="alert">
            <p>{{ failure() || CANNOT_LOAD }}</p>
            <p class="rv-acts">
              <button type="button" class="btn" (click)="retried.emit()">{{ TRY_AGAIN }}</button>
              <a class="btn" [routerLink]="close()" (click)="leave()">{{ BACK_TO_HIGHLIGHTS }}</a>
            </p>
          </div>
        }
        @default {
          <div class="rv-controls">
            <div class="rv-dots" role="group" [attr.aria-label]="SLIDES">
              @for (label of labels(); track $index) {
                <button
                  type="button"
                  class="rv-dot"
                  [attr.aria-label]="slideLabel($index + 1, total(), label)"
                  [attr.aria-current]="$index === index() ? 'step' : null"
                  [class.seen]="$index < index()"
                  (click)="go($index)"
                >
                  <span
                    class="rv-fill"
                    [class.run]="$index === index() && playing() && moving()"
                  ></span>
                </button>
              }
            </div>
            <span class="rv-at">{{ position(index() + 1, total()) }}</span>
          </div>
          <!-- What each slide says as it shows, but not the whole panel at the end (NFR-UX-02). -->
          <p class="sr" [attr.aria-live]="playing() ? 'off' : 'polite'">{{ spoken() }}</p>
          <div
            class="rv-stage"
            (pointerdown)="down($event)"
            (pointerup)="up($event)"
            (pointercancel)="pressed = undefined"
          >
            @for (slide of slides(); track slide.id; let at = $index) {
              <div
                class="rv-slide"
                [class.cover]="slide.id === 'cover'"
                role="group"
                [attr.aria-roledescription]="SLIDE"
                [attr.aria-label]="slideLabel(at + 1, total(), slide.label)"
                [hidden]="at !== index()"
              >
                <p class="rv-label">{{ slide.label }}</p>
                <p class="rv-figure">{{ slide.figure }}</p>
                @for (line of slide.context; track $index) {
                  <p class="rv-context">{{ line }}</p>
                }
              </div>
            }
            <div
              class="rv-slide rv-end"
              role="group"
              [attr.aria-roledescription]="SLIDE"
              [attr.aria-label]="slideLabel(total(), total(), ALL_HIGHLIGHTS)"
              [hidden]="!atEnd()"
              (scroll)="tip.hide()"
            >
              <ng-content />
            </div>
          </div>
          <div class="rv-nav">
            <button
              type="button"
              class="btn"
              [attr.aria-disabled]="index() === 0"
              (click)="previous()"
            >
              <app-icon name="chevl" />{{ PREVIOUS }}
            </button>
            @if (downloads) {
              @if (image(); as image) {
                <a class="btn" [href]="image" [attr.download]="file()">
                  <app-icon name="download" />{{ DOWNLOAD }}
                </a>
              } @else {
                <button type="button" class="btn" disabled>
                  <app-icon name="download" />{{ DOWNLOAD }}
                </button>
              }
            }
            <button type="button" class="btn" [attr.aria-disabled]="atEnd()" (click)="next()">
              {{ NEXT }}<app-icon name="chevr" />
            </button>
          </div>
        }
      }
    </section>
  `,
  host: {
    '(document:keydown)': 'press($event)',
    '(document:visibilitychange)': 'hidden()',
  },
})
export class Story {
  private readonly document = inject(DOCUMENT);
  private readonly router = inject(Router);
  private readonly leaving = inject(LeavingReview);
  private readonly motion = inject(Motion);
  protected readonly tip = inject(Tip);

  /** The resource's name, as the dashboard shows it, such as `owner/repo` or `Acme Corp`. */
  readonly name = input.required<string>();
  /** What its images' files are named after: `owner/repo`, or an organization's login. */
  readonly files = input.required<string>();
  /** Whether the slides are known yet, or cannot be. */
  readonly state = input<'loading' | 'failed' | 'ready'>('loading');
  /** The slides, the cover first, before the one that ends the story on the projected panel. */
  readonly slides = input<Slide[]>([]);
  /** The period's dates, or the year they are, as the images say them. */
  readonly period = input('');
  /** Where the Highlights are, to close the story for. */
  readonly close = input.required<string>();
  /** Where the story is, for the images to say where they are from. */
  readonly path = input.required<string>();
  /** What keeps the story from being told, once it has failed, if more is known than that. */
  readonly failure = input('');

  /** Asks for what failed again. */
  readonly retried = output();

  /** Whether slides may be downloaded: not of sample data (FR-DEMO-05). */
  protected readonly downloads = !inject(SAMPLE_DATA);

  protected readonly index = signal(0);
  protected readonly playing = signal(false);
  protected readonly moving = this.motion.full;

  protected readonly label = computed(() => reviewLabel(this.name()));
  protected readonly labels = computed(() => [
    ...this.slides().map((slide) => slide.label),
    ALL_HIGHLIGHTS,
  ]);
  protected readonly total = computed(() => this.slides().length + 1);
  protected readonly atEnd = computed(() => this.index() === this.total() - 1);

  /** What the slide says, from where it is to its figure and what it says of it. */
  protected readonly spoken = computed(() => {
    const at = position(this.index() + 1, this.total());
    const slide = this.slides()[this.index()];
    return slide === undefined
      ? `${at}: ${ALL_HIGHLIGHTS}`
      : [`${at}: ${slide.label}`, slide.figure, ...slide.context].join('. ');
  });

  /** The images drawn of each slide, as addresses of the browser's own, by where it is. */
  private readonly images = signal<ReadonlyMap<number, string>>(new Map());
  protected readonly image = computed(() => this.images().get(this.index()));
  protected readonly file = computed(() => imageName(this.files(), this.index() + 1));

  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');
  private timer: ReturnType<typeof setTimeout> | undefined;
  private settle: ReturnType<typeof setTimeout> | undefined;
  /** Where a pointer went down on the slides, until it comes up. */
  protected pressed: { x: number; y: number; id: number } | undefined;

  constructor() {
    // Page focus does not move within a dashboard: the story takes it, as a page would.
    afterNextRender(() => this.heading().nativeElement.focus());

    // Each slide's image is drawn once it has shown for a moment, and kept.
    effect(() => {
      const index = this.index();
      if (!this.downloads || this.state() !== 'ready') {
        return;
      }
      clearTimeout(this.settle);
      this.settle = setTimeout(() => this.drawImage(index), SETTLE_MS);
    });

    inject(DestroyRef).onDestroy(() => {
      clearTimeout(this.timer);
      clearTimeout(this.settle);
      for (const url of this.images().values()) {
        URL.revokeObjectURL(url);
      }
    });
  }

  /** Shows the slide at `index`, from 0, and starts its time again while the story plays. */
  protected go(index: number): void {
    this.index.set(Math.max(0, Math.min(index, this.total() - 1)));
    this.schedule();
  }

  protected previous(): void {
    this.go(this.index() - 1);
  }

  protected next(): void {
    this.go(this.index() + 1);
  }

  /** Plays the story, from the start again if it has ended, or pauses it. */
  protected toggle(): void {
    if (this.playing()) {
      this.pause();
      return;
    }
    if (this.atEnd()) {
      this.index.set(0);
    }
    this.playing.set(true);
    this.schedule();
  }

  private pause(): void {
    this.playing.set(false);
    clearTimeout(this.timer);
  }

  /** Moves on after a slide's time while the story plays, and stops at its last slide. */
  private schedule(): void {
    clearTimeout(this.timer);
    if (!this.playing()) {
      return;
    }
    if (this.atEnd()) {
      this.pause();
      return;
    }
    this.timer = setTimeout(() => {
      this.index.update((index) => index + 1);
      this.schedule();
    }, SLIDE_MS);
  }

  /** Notes that the story closes for its Highlights, which then take focus. */
  protected leave(): void {
    this.leaving.leave();
  }

  /** The story's keys (NFR-UX-03), which leave those of fields, dialogs and the panel alone. */
  protected press(event: KeyboardEvent): void {
    if (
      this.state() !== 'ready' ||
      event.defaultPrevented ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      event.isComposing ||
      isField(event.target) ||
      inDialog(event.target)
    ) {
      return;
    }
    const inPanel = event.target instanceof Element && event.target.closest('.rv-end') !== null;
    switch (event.key) {
      case 'ArrowLeft':
        this.previous();
        break;
      case 'ArrowRight':
        this.next();
        break;
      case 'Home':
      case 'End':
        // The panel scrolls with them.
        if (inPanel) {
          return;
        }
        this.go(event.key === 'Home' ? 0 : this.total() - 1);
        break;
      case 'Escape':
        // The panel's tooltips and charts close with Esc.
        if (inPanel || event.repeat) {
          return;
        }
        this.leave();
        void this.router.navigateByUrl(this.close());
        break;
      default:
        return;
    }
    event.preventDefault();
  }

  /** The page was hidden: the story stops playing, and stays stopped (WCAG 2.2.2). */
  protected hidden(): void {
    if (this.document.visibilityState === 'hidden') {
      this.pause();
    }
  }

  protected down(event: PointerEvent): void {
    const target = event.target instanceof Element ? event.target : null;
    if (!event.isPrimary || event.button !== 0 || target?.closest(CONTROLS) || this.atEnd()) {
      this.pressed = undefined;
      return;
    }
    this.pressed = { x: event.clientX, y: event.clientY, id: event.pointerId };
  }

  /** A swipe across the slides moves by one, and a tap goes back on the left third, else on. */
  protected up(event: PointerEvent): void {
    const pressed = this.pressed;
    this.pressed = undefined;
    if (pressed === undefined || pressed.id !== event.pointerId) {
      return;
    }
    const dx = event.clientX - pressed.x;
    const dy = event.clientY - pressed.y;
    if (Math.abs(dx) >= SWIPE_PX && Math.abs(dx) > Math.abs(dy)) {
      if (dx < 0) {
        this.next();
      } else {
        this.previous();
      }
      return;
    }
    if (Math.abs(dx) <= TAP_PX && Math.abs(dy) <= TAP_PX) {
      const stage = event.currentTarget as HTMLElement;
      const { left, width } = stage.getBoundingClientRect();
      if (event.clientX - left < width / 3) {
        this.previous();
      } else {
        this.next();
      }
    }
  }

  /** Draws the image of the slide at `index`, unless it has been drawn (FR-HIGH-13). */
  private async drawImage(index: number): Promise<void> {
    if (untracked(this.images).has(index)) {
      return;
    }
    const slides = untracked(this.slides);
    const last = index === slides.length;
    const picture: Picture = {
      name: untracked(this.name),
      period: untracked(this.period),
      index: index + 1,
      total: slides.length + 1,
      address: `${this.document.location.host}${untracked(this.path)}`,
      ...(last ? { slides: slides.slice(1) } : { slide: slides[index] }),
    };
    try {
      const blob = await draw(this.document.createElement('canvas'), picture);
      const url = URL.createObjectURL(blob);
      this.images.update((images) => new Map(images).set(index, url));
    } catch {
      // The slide's download stays off where the browser cannot draw it.
    }
  }

  protected readonly ALL_HIGHLIGHTS = ALL_HIGHLIGHTS;
  protected readonly BACK_TO_HIGHLIGHTS = BACK_TO_HIGHLIGHTS;
  protected readonly CANNOT_LOAD = CANNOT_LOAD;
  protected readonly CAROUSEL = CAROUSEL;
  protected readonly CLOSE = CLOSE;
  protected readonly DOWNLOAD = DOWNLOAD;
  protected readonly NEXT = NEXT;
  protected readonly PAUSE = PAUSE;
  protected readonly PLAY = PLAY;
  protected readonly PLAY_HINT = PLAY_HINT;
  protected readonly PREPARING = PREPARING;
  protected readonly PREVIOUS = PREVIOUS;
  protected readonly SLIDE = SLIDE;
  protected readonly SLIDES = SLIDES;
  protected readonly SAMPLE_DATA_LABEL = SAMPLE_DATA_LABEL;
  protected readonly TRY_AGAIN = TRY_AGAIN;
  protected readonly YEAR_IN_REVIEW = YEAR_IN_REVIEW;
  protected readonly position = position;
  protected readonly slideLabel = slideLabel;
}
