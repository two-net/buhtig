import { DOCUMENT, Injectable, InjectionToken, inject, signal } from '@angular/core';
import { Measure, pageColors, pageSeries } from '../picture/canvas';
import { Palette } from './art';

/**
 * The colors a fingerprint is drawn in: the page's, in its light or dark theme (UI-07), which a
 * canvas cannot read from the page's custom properties, nor SVG's attributes.
 */
export function pagePalette(document: Document): Palette {
  const style = getComputedStyle(document.documentElement);
  return { colors: pageColors(style), series: pageSeries(style) };
}

/**
 * The page's palette as it is now: it follows the theme when the operating system's preference
 * changes while the page is open (UI-07), so that a fingerprint is drawn in the page's colors.
 */
@Injectable({ providedIn: 'root' })
export class PagePalette {
  private readonly document = inject(DOCUMENT);
  private readonly palette = signal(pagePalette(this.document));
  readonly current = this.palette.asReadonly();

  constructor() {
    const view = this.document.defaultView;
    // Not every environment has `matchMedia`; the tests' jsdom has none.
    if (typeof view?.matchMedia === 'function') {
      view
        .matchMedia('(prefers-color-scheme: dark)')
        .addEventListener?.('change', () => this.palette.set(pagePalette(this.document)));
    }
  }
}

/** How wide `text` is in `font`, about, where no canvas measures it: 0.56 of its size a character. */
export function approximateWidth(text: string, font: string): number {
  const size = Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? 16);
  return text.length * size * 0.56;
}

/**
 * How a canvas off the page measures text, in the page's faces, or about, where the browser has
 * none, as an older one, or a test's, has not.
 */
export function canvasMeasure(): Measure {
  let context: OffscreenCanvasRenderingContext2D | null | undefined;
  return (text, font) => {
    if (context === undefined) {
      context =
        typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(1, 1).getContext('2d') : null;
    }
    if (context === null) {
      return approximateWidth(text, font);
    }
    context.font = font;
    return context.measureText(text).width;
  };
}

/** How the pictures of a fingerprint measure their text, to fit it (FR-FING-06). */
export const TEXT_MEASURE = new InjectionToken<Measure>('TEXT_MEASURE', {
  providedIn: 'root',
  factory: () => canvasMeasure(),
});
