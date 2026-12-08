import { DOCUMENT } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LIGHT } from '../picture/canvas';
import { PagePalette, approximateWidth } from './page';

describe("A fingerprint's colors (UI-07)", () => {
  afterEach(() => {
    const root = TestBed.inject(DOCUMENT).documentElement;
    root.style.removeProperty('--bg');
    root.style.removeProperty('--s1');
    delete (window as { matchMedia?: unknown }).matchMedia;
  });

  it("are the page's, and follow its theme when the system's preference changes", () => {
    let changed: (() => void) | undefined;
    (window as { matchMedia?: unknown }).matchMedia = (query: string) => ({
      media: query,
      matches: false,
      addEventListener: (_: string, listener: () => void) => (changed = listener),
    });
    const root = TestBed.inject(DOCUMENT).documentElement;
    const palette = TestBed.inject(PagePalette);
    expect(palette.current().colors.bg).toBe(LIGHT.bg);

    root.style.setProperty('--bg', '#0d1117');
    root.style.setProperty('--s1', '#4493f8');
    expect(palette.current().colors.bg).toBe(LIGHT.bg);
    changed?.();
    expect(palette.current().colors.bg).toBe('#0d1117');
    expect(palette.current().series.colors[0]).toBe('#4493f8');
  });

  it("are the page's where the browser cannot tell of a change", () => {
    TestBed.inject(DOCUMENT).documentElement.style.setProperty('--bg', '#0d1117');
    expect(TestBed.inject(PagePalette).current().colors.bg).toBe('#0d1117');
  });
});

describe('Text measured where no canvas can', () => {
  it('is about 0.56 of its size a character', () => {
    expect(approximateWidth('abcd', '600 25px sans-serif')).toBeCloseTo(56);
    expect(approximateWidth('ab', 'sans-serif')).toBeCloseTo(17.92);
  });
});
