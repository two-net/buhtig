import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { SAMPLE_DATA } from '../dashboard/links';
import { LeavingReview } from '../highlights/play';
import { Motion } from '../motion/motion';
import { Tip } from '../tip/tip';
import { SETTLE_MS, SLIDE_MS, Story } from './story';
import { Slide } from './slides';

const SLIDES: Slide[] = [
  { id: 'cover', label: 'acme/rocket', figure: 'Year in review', context: ['Dec 14, 2025 – Dec 8, 2026'] },
  { id: 'commits', label: 'Commits', figure: '12,345 commits', context: ['In 51 of the last 52 weeks'] },
  { id: 'week', label: 'Busiest week', figure: 'Week of Mar 1, 2026', context: ['240 commits'] },
];

/** The story of `acme/rocket`, which ends on a panel with controls of its own. */
@Component({
  imports: [Story],
  template: `
    <input class="field" />
    <app-story
      name="acme/rocket"
      files="acme/rocket"
      [state]="state()"
      [slides]="slides"
      period="Dec 14, 2025 – Dec 8, 2026"
      close="/acme/rocket/pulse"
      path="/acme/rocket/pulse/review"
      [failure]="failure()"
      (retried)="retried = retried + 1"
    >
      <div class="panel"><button type="button" class="in-panel">Chart</button></div>
    </app-story>
  `,
})
class Host {
  readonly state = signal<'loading' | 'failed' | 'ready'>('ready');
  readonly failure = signal('');
  readonly slides = SLIDES;
  retried = 0;
}

/** A pointer's event, as jsdom has none of its own. */
function pointer(
  type: string,
  x: number,
  y: number,
  { id = 1, primary = true, button = 0 } = {},
): Event {
  const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button });
  Object.defineProperties(event, {
    pointerId: { value: id },
    isPrimary: { value: primary },
  });
  return event;
}

describe('A year in review, as a story (FR-HIGH-10 to FR-HIGH-14)', () => {
  let fixture: ComponentFixture<Host>;
  let full: ReturnType<typeof signal<boolean>>;
  let revoke: ReturnType<typeof vi.fn>;
  let navigate: { mock: { calls: unknown[][] } };

  function create(sample = false): void {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: SAMPLE_DATA, useValue: sample },
        { provide: Motion, useValue: { full } },
      ],
    });
    navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
  }

  beforeEach(() => {
    vi.useFakeTimers();
    full = signal(true);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    revoke = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', {
      value: vi.fn(() => `blob:image-${Math.random()}`),
      configurable: true,
    });
    Object.defineProperty(URL, 'revokeObjectURL', { value: revoke, configurable: true });
  });

  afterEach(() => {
    fixture?.destroy();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const element = () => fixture.nativeElement as HTMLElement;
  const story = () => element().querySelector<HTMLElement>('.rv')!;
  const slides = () => [...element().querySelectorAll<HTMLElement>('.rv-slide')];
  /** Which slide shows, from 1. */
  const at = () => slides().findIndex((slide) => !slide.hidden) + 1;
  const button = (text: string) =>
    [...element().querySelectorAll<HTMLElement>('button, a')].find(
      (control) => control.textContent?.trim() === text || control.getAttribute('aria-label') === text,
    );
  const live = () => element().querySelector<HTMLElement>('[aria-live]')!;

  /** Presses `key` on `target`, as from the keyboard. */
  function press(key: string, target: EventTarget = document.body, init: KeyboardEventInit = {}) {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(event);
    fixture.detectChanges();
    return event;
  }

  /** Lets `ms` go by. */
  function wait(ms: number): void {
    vi.advanceTimersByTime(ms);
    fixture.detectChanges();
  }

  /** Taps, or swipes from `x` to `to`, on the slides, 300 pixels wide. */
  function tap(x: number, to = x, target?: Element): void {
    const stage = element().querySelector<HTMLElement>('.rv-stage')!;
    vi.spyOn(stage, 'getBoundingClientRect').mockReturnValue({ left: 0, width: 300 } as DOMRect);
    (target ?? stage).dispatchEvent(pointer('pointerdown', x, 100));
    (target ?? stage).dispatchEvent(pointer('pointerup', to, 104));
    fixture.detectChanges();
  }

  describe('as a carousel', () => {
    beforeEach(() => create());

    it('is one, of slides, each named by where it is and what it is of (NFR-UX-02)', () => {
      expect(story().getAttribute('aria-roledescription')).toBe('carousel');
      expect(story().getAttribute('aria-label')).toBe('Year in review of acme/rocket');
      expect(story().getAttribute('aria-modal')).toBeNull();
      expect(slides().map((slide) => slide.getAttribute('aria-label'))).toEqual([
        '1 of 4: acme/rocket',
        '2 of 4: Commits',
        '3 of 4: Busiest week',
        '4 of 4: All the Highlights',
      ]);
      expect(slides().every((slide) => slide.getAttribute('aria-roledescription') === 'slide')).toBe(
        true,
      );
      expect(at()).toBe(1);
      expect(slides()[0].textContent).toContain('Year in review');
      // The panel, projected into the last.
      expect(slides()[3].querySelector('.panel')).not.toBeNull();
    });

    it('takes focus as it opens, as a page would', () => {
      expect(document.activeElement).toBe(element().querySelector('h1'));
    });

    it('puts Play first, then the slides, Previous, Next and Close', () => {
      const controls = [...story().querySelectorAll('button, a')].map(
        (control) => control.getAttribute('aria-label') ?? control.textContent?.trim(),
      );
      expect(controls[0]).toBe('Play');
      expect(controls).toContain('Close');
      expect(controls.slice(2, 6)).toEqual([
        '1 of 4: acme/rocket',
        '2 of 4: Commits',
        '3 of 4: Busiest week',
        '4 of 4: All the Highlights',
      ]);
      expect(controls.slice(-3)).toEqual(['Previous', 'Download image', 'Next']);
      expect(element().querySelector('.rv-close')?.getAttribute('href')).toBe('/acme/rocket/pulse');
    });

    it('moves with Previous, Next and the slides, and says where it is', () => {
      button('Next')!.click();
      fixture.detectChanges();
      expect(at()).toBe(2);
      expect(element().querySelector('.rv-at')?.textContent).toBe('2 of 4');
      expect(element().querySelector('[aria-current="step"]')?.getAttribute('aria-label')).toBe(
        '2 of 4: Commits',
      );
      button('4 of 4: All the Highlights')!.click();
      fixture.detectChanges();
      expect(at()).toBe(4);
      expect(button('Next')!.getAttribute('aria-disabled')).toBe('true');
      button('Next')!.click();
      fixture.detectChanges();
      expect(at()).toBe(4);
      button('Previous')!.click();
      fixture.detectChanges();
      expect(at()).toBe(3);
    });

    it("says each slide's figure as it shows, but not the whole panel (NFR-UX-02)", () => {
      expect(live().getAttribute('aria-live')).toBe('polite');
      press('ArrowRight');
      expect(live().textContent).toBe('2 of 4: Commits. 12,345 commits. In 51 of the last 52 weeks');
      press('End');
      expect(live().textContent).toBe('4 of 4: All the Highlights');
    });
  });

  describe('by the keyboard (NFR-UX-03)', () => {
    beforeEach(() => create());

    it('moves by one with ← and →, and to the first and the last with Home and End', () => {
      expect(press('ArrowRight').defaultPrevented).toBe(true);
      expect(at()).toBe(2);
      press('ArrowRight');
      press('ArrowLeft');
      expect(at()).toBe(2);
      press('End');
      expect(at()).toBe(4);
      press('ArrowRight');
      expect(at()).toBe(4);
      press('Home');
      expect(at()).toBe(1);
      press('ArrowLeft');
      expect(at()).toBe(1);
    });

    it('leaves keys to fields, dialogs, shortcuts, and what took them already', () => {
      const field = element().querySelector('.field')!;
      expect(press('ArrowRight', field).defaultPrevented).toBe(false);
      press('ArrowRight', document.body, { ctrlKey: true });
      press('ArrowRight', document.body, { altKey: true });
      press('ArrowRight', document.body, { metaKey: true });
      const dialog = document.createElement('div');
      dialog.setAttribute('aria-modal', 'true');
      document.body.append(dialog);
      press('ArrowRight', dialog);
      dialog.remove();
      const taken = new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true });
      taken.preventDefault();
      document.body.dispatchEvent(taken);
      fixture.detectChanges();
      expect(at()).toBe(1);
      expect(press('x').defaultPrevented).toBe(false);
    });

    it('closes for its Highlights with Esc, which then take focus', () => {
      const leaving = TestBed.inject(LeavingReview);
      press('Escape');
      expect(navigate).toHaveBeenCalledWith('/acme/rocket/pulse');
      expect(leaving.take()).toBe(true);
    });

    it("leaves Esc, Home and End to the panel's own controls", () => {
      press('End');
      const inPanel = element().querySelector('.in-panel')!;
      press('Home', inPanel);
      expect(at()).toBe(4);
      press('Escape', inPanel);
      expect(navigate).not.toHaveBeenCalled();
      press('ArrowLeft', inPanel);
      expect(at()).toBe(3);
    });
  });

  describe('by touch and the pointer', () => {
    beforeEach(() => create());

    it('goes on with a tap, and back with a tap on its left third', () => {
      tap(250);
      expect(at()).toBe(2);
      tap(200);
      expect(at()).toBe(3);
      tap(50);
      expect(at()).toBe(2);
    });

    it('moves with a swipe, and not when the pointer moves too little to tap', () => {
      tap(200, 100);
      expect(at()).toBe(2);
      tap(100, 200);
      expect(at()).toBe(1);
      tap(200, 220);
      expect(at()).toBe(1);
    });

    it('leaves taps on controls to them, and on the panel, which scrolls', () => {
      const figure = element().querySelector<HTMLElement>('.rv-figure')!;
      figure.setAttribute('tabindex', '0');
      tap(250, 250, figure);
      expect(at()).toBe(1);
      press('End');
      tap(250, 250, element().querySelector('.panel')!);
      tap(250);
      expect(at()).toBe(4);
    });

    it("hides the charts' tooltip as the panel scrolls", () => {
      const tip = TestBed.inject(Tip);
      tip.show(document.body, { label: 'x' } as never);
      press('End');
      element().querySelector('.rv-end')!.dispatchEvent(new Event('scroll'));
      expect(tip.shown()).toBeUndefined();
    });
  });

  describe('as it plays (WCAG 2.2.2)', () => {
    beforeEach(() => create());

    it('moves on only once played, every few seconds, until the last slide', () => {
      wait(SLIDE_MS * 2);
      expect(at()).toBe(1);
      button('Play')!.click();
      fixture.detectChanges();
      expect(button('Pause')).toBeDefined();
      expect(live().getAttribute('aria-live')).toBe('off');
      wait(SLIDE_MS - 1);
      expect(at()).toBe(1);
      wait(1);
      expect(at()).toBe(2);
      wait(SLIDE_MS * 5);
      expect(at()).toBe(4);
      expect(button('Play')).toBeDefined();
      expect(live().getAttribute('aria-live')).toBe('polite');
    });

    it('starts over when played from the last slide', () => {
      press('End');
      button('Play')!.click();
      fixture.detectChanges();
      expect(at()).toBe(1);
      wait(SLIDE_MS);
      expect(at()).toBe(2);
    });

    it('gives a slide its time again when moved to', () => {
      button('Play')!.click();
      wait(SLIDE_MS - 1_000);
      press('ArrowRight');
      expect(at()).toBe(2);
      wait(SLIDE_MS - 1);
      expect(at()).toBe(2);
      wait(1);
      expect(at()).toBe(3);
    });

    it('stops when paused, and when the page is hidden, and stays stopped', () => {
      button('Play')!.click();
      fixture.detectChanges();
      button('Pause')!.click();
      wait(SLIDE_MS * 2);
      expect(at()).toBe(1);

      button('Play')!.click();
      fixture.detectChanges();
      const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
      document.dispatchEvent(new Event('visibilitychange'));
      visibility.mockReturnValue('visible');
      document.dispatchEvent(new Event('visibilitychange'));
      wait(SLIDE_MS * 2);
      expect(at()).toBe(1);
      expect(button('Play')).toBeDefined();
    });

    it("fills each slide's place as it plays, but not where motion is not welcome (FR-ANIM-10)", () => {
      button('Play')!.click();
      fixture.detectChanges();
      expect(element().querySelectorAll('.rv-fill.run')).toHaveLength(1);
      full.set(false);
      fixture.detectChanges();
      expect(element().querySelectorAll('.rv-fill.run')).toHaveLength(0);
    });
  });

  describe('as images (FR-HIGH-13)', () => {
    it("offers each slide's, drawn once it has shown for a moment, and lets them go after", async () => {
      vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue({
        fillRect: vi.fn(),
        fillText: vi.fn(),
        beginPath: vi.fn(),
        moveTo: vi.fn(),
        lineTo: vi.fn(),
        stroke: vi.fn(),
        measureText: (text: string) => ({ width: text.length * 10 }),
      } as never);
      vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (callback, type) {
        callback(new Blob(['png'], { type }));
      });
      create();
      const download = () => element().querySelector<HTMLAnchorElement>('a[download]');
      expect(download()).toBeNull();
      expect(button('Download image')?.hasAttribute('disabled')).toBe(true);
      await vi.advanceTimersByTimeAsync(SETTLE_MS);
      fixture.detectChanges();
      expect(download()?.getAttribute('download')).toBe('acme-rocket-year-in-review-1.png');
      expect(download()?.getAttribute('href')).toMatch(/^blob:/);

      // Stepping through draws none.
      press('ArrowRight');
      press('ArrowRight');
      await vi.advanceTimersByTimeAsync(SETTLE_MS);
      fixture.detectChanges();
      expect(URL.createObjectURL).toHaveBeenCalledTimes(2);
      expect(download()?.getAttribute('download')).toBe('acme-rocket-year-in-review-3.png');

      fixture.destroy();
      expect(revoke).toHaveBeenCalledTimes(2);
    });

    it('offers none where the browser cannot draw them', async () => {
      create();
      await vi.advanceTimersByTimeAsync(SETTLE_MS);
      fixture.detectChanges();
      expect(element().querySelector('a[download]')).toBeNull();
    });

    it('offers none of sample data, which it says it is (FR-DEMO-04, FR-DEMO-05)', async () => {
      create(true);
      await vi.advanceTimersByTimeAsync(SETTLE_MS);
      fixture.detectChanges();
      expect(button('Download image')).toBeUndefined();
      expect(element().querySelector('.rv-bar .label')?.textContent).toBe('Sample data');
      expect(HTMLCanvasElement.prototype.getContext).not.toHaveBeenCalled();
    });
  });

  describe('while its Highlights load, or once they failed', () => {
    beforeEach(() => create());

    it('waits, and takes no keys meanwhile', () => {
      fixture.componentInstance.state.set('loading');
      fixture.detectChanges();
      expect(element().querySelector('[role="status"]')?.textContent).toContain(
        'Preparing the year in review',
      );
      expect(button('Play')).toBeUndefined();
      expect(press('Escape').defaultPrevented).toBe(false);
      expect(navigate).not.toHaveBeenCalled();
      expect(element().querySelector('.rv-close')).not.toBeNull();
    });

    it('says why, and offers to try again, or to go back', () => {
      fixture.componentInstance.state.set('failed');
      fixture.componentInstance.failure.set('BuhTig could not load this from GitHub.');
      fixture.detectChanges();
      const alert = element().querySelector('[role="alert"]')!;
      expect(alert.textContent).toContain('BuhTig could not load this from GitHub.');
      button('Try again')!.click();
      expect(fixture.componentInstance.retried).toBe(1);
      expect(button('Back to Highlights')?.getAttribute('href')).toBe('/acme/rocket/pulse');
    });
  });
});
