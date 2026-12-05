import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Colors } from './card-theme';
import { COLORS_HINT, notAColor, pickColor, tooLittleContrast } from './messages';
import { ThemeEditor } from './theme-editor';

@Component({
  imports: [ThemeEditor],
  template: `<app-theme-editor [colors]="colors()" (chosen)="chosen.push($event)" />`,
})
class Host {
  readonly colors = signal<Colors>({ bg: 'ffffff', fg: '1f2328', accent: '0969da' });
  readonly chosen: Colors[] = [];
}

describe('ThemeEditor (FR-SHARE-14)', () => {
  let fixture: ComponentFixture<Host>;

  beforeEach(async () => {
    fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const element = () => fixture.nativeElement as HTMLElement;
  const field = (label: string) => {
    const name = [...element().querySelectorAll('label')].find(
      (name) => name.textContent?.trim() === label,
    )!;
    return element().querySelector<HTMLInputElement>(`#${name.htmlFor}`)!;
  };
  const swatch = (label: string) =>
    element().querySelector<HTMLInputElement>(
      `input[type="color"][aria-label="${pickColor(label)}"]`,
    )!;
  const message = () => element().querySelector('.theme-msg');
  const chosen = () => fixture.componentInstance.chosen;

  /** Types `text` into the field `label`, as the user would, and lets `ms` go by. */
  function type(label: string, text: string, ms = 300): void {
    const input = field(label);
    input.value = text;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    vi.advanceTimersByTime(ms);
  }

  it('offers the background, the text and the accent, each with a picker', () => {
    expect(element().querySelector('[role="group"]')?.getAttribute('aria-label')).toBe(
      'Colors of your own',
    );
    expect(field('Background').value).toBe('ffffff');
    expect(field('Text').value).toBe('1f2328');
    expect(field('Accent').value).toBe('0969da');
    expect(swatch('Background').value).toBe('#ffffff');
    expect(swatch('Accent').value).toBe('#0969da');
    expect(message()?.textContent?.trim()).toBe(COLORS_HINT);
    expect(message()?.classList).not.toContain('err');
    expect(field('Text').getAttribute('aria-describedby')).toBe(message()?.id);
  });

  it('offers legible colors once the user pauses, as lowercase digits', () => {
    vi.useFakeTimers();
    type('Background', '#0D1117', 100);
    expect(chosen()).toEqual([]);
    expect(message()?.querySelector('[role="alert"]')?.textContent).toBe(
      tooLittleContrast('fg', 1.1),
    );
    type('Text', 'E6EDF3', 100);
    expect(chosen()).toEqual([]);
    // The accent of the light theme has too little contrast with the new background.
    vi.advanceTimersByTime(300);
    expect(chosen()).toEqual([]);
    expect(field('Accent').getAttribute('aria-invalid')).toBe('true');
    type('Accent', '2f81f7', 299);
    expect(chosen()).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(chosen()).toEqual([{ bg: '0d1117', fg: 'e6edf3', accent: '2f81f7' }]);
    expect(message()?.textContent?.trim()).toBe(COLORS_HINT);
    expect(field('Accent').hasAttribute('aria-invalid')).toBe(false);
    // What was typed stays as typed, and the pickers show the colors.
    expect(field('Background').value).toBe('#0D1117');
    expect(swatch('Background').value).toBe('#0d1117');
  });

  it('takes the colors that its pickers give', () => {
    vi.useFakeTimers();
    const picker = swatch('Accent');
    picker.value = '#1d4ed8';
    picker.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    vi.advanceTimersByTime(300);
    expect(field('Accent').value).toBe('1d4ed8');
    expect(chosen()).toEqual([{ bg: 'ffffff', fg: '1f2328', accent: '1d4ed8' }]);
  });

  it('says which color is not one, or reads too little, and offers none', () => {
    vi.useFakeTimers();
    type('Text', '1f23');
    const alert = () => message()?.querySelector('[role="alert"]')?.textContent;
    expect(alert()).toBe(notAColor('Text'));
    expect(message()?.classList).toContain('err');
    expect(field('Text').getAttribute('aria-invalid')).toBe('true');
    type('Text', '777777');
    expect(alert()).toBe(tooLittleContrast('fg', 4.48));
    expect(alert()).toContain('only 4.4:1');
    type('Text', '767676');
    expect(alert()).toBeUndefined();
    expect(chosen()).toEqual([{ bg: 'ffffff', fg: '767676', accent: '0969da' }]);
  });

  it('starts anew from colors that it is given', async () => {
    fixture.componentInstance.colors.set({ bg: '0d1117', fg: 'f0f6fc', accent: '4493f8' });
    await fixture.whenStable();
    expect(field('Background').value).toBe('0d1117');
    expect(swatch('Text').value).toBe('#f0f6fc');
  });
});
