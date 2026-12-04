import { Component, inject } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CharacterKeys } from './character-keys';
import { CheatSheet } from './cheat-sheet';
import { Keys } from './keys';

/** A page with what opened the list, which shows it while it is open, as the app does. */
@Component({
  imports: [CheatSheet],
  template: `
    <button id="opener">Show all shortcuts</button>
    @if (keys.shown() === 'cheat-sheet') {
      <app-cheat-sheet />
    }
  `,
})
class Host {
  readonly keys = inject(Keys);
}

describe('CheatSheet (FR-KEY-04)', () => {
  let fixture: ComponentFixture<Host>;

  beforeEach(async () => {
    fixture = TestBed.createComponent(Host);
    // Attached, so that what is in it can take the focus.
    document.body.append(fixture.nativeElement);
    await fixture.whenStable();
    element().querySelector<HTMLElement>('#opener')!.focus();
    TestBed.inject(Keys).show('cheat-sheet');
    await fixture.whenStable();
  });

  afterEach(() => {
    TestBed.inject(Keys).close();
    (fixture.nativeElement as HTMLElement).remove();
    localStorage.clear();
  });

  const element = () => fixture.nativeElement as HTMLElement;
  const dialog = () => element().querySelector<HTMLElement>('[role="dialog"]');
  const box = () => dialog()!.querySelector<HTMLInputElement>('input[type="checkbox"]')!;

  it('lists every shortcut in a dialog', () => {
    expect(dialog()?.getAttribute('aria-modal')).toBe('true');
    expect(dialog()?.querySelector('h2')?.textContent).toBe('Keyboard shortcuts');
    expect(dialog()?.querySelectorAll('app-key-list section').length).toBe(6);
  });

  it('puts the focus first on the switch of single-key shortcuts, which turns them off (FR-KEY-06)', async () => {
    expect(document.activeElement).toBe(box());
    expect(box().closest('label')?.textContent?.trim()).toBe(
      'Use single-key shortcuts: /, ? and g then a letter',
    );
    expect(box().checked).toBe(true);
    box().click();
    await fixture.whenStable();
    expect(TestBed.inject(CharacterKeys).enabled()).toBe(false);
    expect(dialog()?.querySelectorAll('app-key-list section').length).toBe(4);
    box().click();
    await fixture.whenStable();
    expect(TestBed.inject(CharacterKeys).enabled()).toBe(true);
  });

  it('closes on Done, and on Esc, and gives the focus back', async () => {
    const done = [...dialog()!.querySelectorAll('button')].find(
      (button) => button.textContent?.trim() === 'Done',
    )!;
    done.click();
    await fixture.whenStable();
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(element().querySelector('#opener'));

    TestBed.inject(Keys).show('cheat-sheet');
    await fixture.whenStable();
    box().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await fixture.whenStable();
    expect(dialog()).toBeNull();
    expect(TestBed.inject(Keys).shown()).toBeUndefined();
  });
});
