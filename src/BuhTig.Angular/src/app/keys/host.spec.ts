import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, inject, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { CharacterKeys } from './character-keys';
import { Command, Commands } from './commands';
import { KeyHost, SEQUENCE_MS } from './host';
import { Keys } from './keys';

/** A page with a button and a text field, which offers a dashboard's tabs as commands. */
@Component({
  imports: [KeyHost],
  template: `
    <button id="opener">Open</button>
    <input id="field" />
    <div id="other-dialog" aria-modal="true"><button id="in-other">OK</button></div>
    <app-keys />
  `,
})
class Host {
  readonly issues = vi.fn();
  readonly overview = vi.fn();
  readonly tabs = signal<Command[]>([
    tab('Overview', 'o', this.overview, true),
    tab('Issues', 'i', this.issues),
  ]);

  constructor() {
    inject(Commands).offer(this.tabs);
  }
}

function tab(label: string, key: string, run: () => void, current = false): Command {
  return { id: label, label, group: 'tabs', icon: 'info', keys: ['g', key], current, run };
}

describe('KeyHost (§4.21)', () => {
  let fixture: ComponentFixture<Host>;

  beforeEach(async () => {
    vi.spyOn(Navigator.prototype, 'platform', 'get').mockReturnValue('Win32');
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    fixture = TestBed.createComponent(Host);
    // Attached, so that what is in it can take the focus.
    document.body.append(fixture.nativeElement);
    await fixture.whenStable();
  });

  afterEach(() => {
    TestBed.inject(Keys).close();
    (fixture.nativeElement as HTMLElement).remove();
    localStorage.clear();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const element = () => fixture.nativeElement as HTMLElement;
  const byId = (id: string) => element().querySelector<HTMLElement>(`#${id}`)!;
  const shown = () => TestBed.inject(Keys).shown();
  const dialog = () => element().querySelector<HTMLElement>('app-keys [role="dialog"]');

  function press(key: string, init: KeyboardEventInit = {}, target?: EventTarget): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
    (target ?? document.activeElement ?? document.body).dispatchEvent(event);
    return event;
  }

  describe('the command palette (FR-KEY-01)', () => {
    it('opens on Ctrl+K, in a dialog loaded then, with focus in its input', async () => {
      byId('opener').focus();
      expect(press('k', { ctrlKey: true }).defaultPrevented).toBe(true);
      expect(shown()).toBe('palette');
      await fixture.whenStable();
      expect(dialog()?.querySelector('input[role="combobox"]')).toBe(document.activeElement);
    });

    it('opens from a text field too, as Ctrl+K types nothing', () => {
      byId('field').focus();
      expect(press('k', { ctrlKey: true }).defaultPrevented).toBe(true);
      expect(shown()).toBe('palette');
    });

    it('closes on Ctrl+K again, and gives the focus back', async () => {
      byId('opener').focus();
      press('k', { ctrlKey: true });
      await fixture.whenStable();
      expect(press('k', { ctrlKey: true }).defaultPrevented).toBe(true);
      await fixture.whenStable();
      expect(shown()).toBeUndefined();
      expect(dialog()).toBeNull();
      expect(document.activeElement).toBe(byId('opener'));
    });

    it('takes the place of the list of shortcuts', async () => {
      TestBed.inject(Keys).show('cheat-sheet');
      await fixture.whenStable();
      press('k', { ctrlKey: true });
      expect(shown()).toBe('palette');
    });

    it('leaves Ctrl+K to another dialog', () => {
      const event = press('k', { ctrlKey: true }, byId('in-other'));
      expect(event.defaultPrevented).toBe(false);
      expect(shown()).toBeUndefined();
    });

    it('opens whether or not single-key shortcuts are on (FR-KEY-06)', () => {
      TestBed.inject(CharacterKeys).set(false);
      press('k', { ctrlKey: true }, document.body);
      expect(shown()).toBe('palette');
    });
  });

  describe('the list of shortcuts (FR-KEY-04)', () => {
    it('opens on ?, in a dialog loaded then', async () => {
      byId('opener').focus();
      expect(press('?', { shiftKey: true }).defaultPrevented).toBe(true);
      expect(shown()).toBe('cheat-sheet');
      await fixture.whenStable();
      expect(dialog()?.querySelector('h2')?.textContent).toBe('Keyboard shortcuts');
    });

    it('leaves ? to a text field, a dialog, other keys held with it, and to what took it', () => {
      expect(press('?', {}, byId('field')).defaultPrevented).toBe(false);
      expect(press('?', {}, byId('in-other')).defaultPrevented).toBe(false);
      for (const modifier of ['ctrlKey', 'metaKey', 'altKey']) {
        expect(press('?', { [modifier]: true }, document.body).defaultPrevented).toBe(false);
      }
      const taken = (event: Event) => event.preventDefault();
      byId('opener').addEventListener('keydown', taken);
      press('?', {}, byId('opener'));
      byId('opener').removeEventListener('keydown', taken);
      expect(shown()).toBeUndefined();
    });

    it('leaves ? be while single-key shortcuts are off (FR-KEY-06)', () => {
      TestBed.inject(CharacterKeys).set(false);
      expect(press('?', {}, document.body).defaultPrevented).toBe(false);
      expect(shown()).toBeUndefined();
    });
  });

  describe("a dashboard's tabs (FR-KEY-05)", () => {
    it('opens a tab on g then its letter', () => {
      expect(press('g', {}, document.body).defaultPrevented).toBe(true);
      expect(press('i', {}, document.body).defaultPrevented).toBe(true);
      expect(fixture.componentInstance.issues).toHaveBeenCalledTimes(1);
    });

    it('does nothing for the tab shown, but takes its letter all the same', () => {
      press('g', {}, document.body);
      expect(press('o', {}, document.body).defaultPrevented).toBe(true);
      expect(fixture.componentInstance.overview).not.toHaveBeenCalled();
    });

    it('waits for the letter a while only', () => {
      vi.useFakeTimers();
      press('g', {}, document.body);
      vi.advanceTimersByTime(SEQUENCE_MS);
      expect(press('i', {}, document.body).defaultPrevented).toBe(false);
      expect(fixture.componentInstance.issues).not.toHaveBeenCalled();
    });

    it('waits through Shift, but not another key, which does as it would have', () => {
      press('g', {}, document.body);
      press('Shift', { shiftKey: true }, document.body);
      press('i', {}, document.body);
      expect(fixture.componentInstance.issues).toHaveBeenCalledTimes(1);

      press('g', {}, document.body);
      expect(press('x', {}, document.body).defaultPrevented).toBe(false);
      expect(press('i', {}, document.body).defaultPrevented).toBe(false);
      expect(fixture.componentInstance.issues).toHaveBeenCalledTimes(1);

      press('g', {}, document.body);
      press('?', { shiftKey: true }, document.body);
      expect(shown()).toBe('cheat-sheet');
    });

    it('leaves g be where no tabs are, in a text field, and while single keys are off', () => {
      byId('field').focus();
      expect(press('g').defaultPrevented).toBe(false);
      press('i');
      expect(fixture.componentInstance.issues).not.toHaveBeenCalled();

      TestBed.inject(CharacterKeys).set(false);
      expect(press('g', {}, document.body).defaultPrevented).toBe(false);
      press('i', {}, document.body);
      expect(fixture.componentInstance.issues).not.toHaveBeenCalled();

      TestBed.inject(CharacterKeys).set(true);
      fixture.componentInstance.tabs.set([]);
      expect(press('g', {}, document.body).defaultPrevented).toBe(false);
    });
  });

  it('takes no other key', () => {
    for (const key of ['/', 'k', 'Enter', 'Escape', 'i']) {
      expect(press(key, {}, document.body).defaultPrevented, key).toBe(false);
    }
    expect(press('k', { metaKey: true }, document.body).defaultPrevented).toBe(false);
    expect(shown()).toBeUndefined();
  });
});
