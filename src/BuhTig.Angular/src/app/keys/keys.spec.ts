import { Component, inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Keys, inDialog, isApple, isField, isPaletteKey, isSingleKey, paletteKeys } from './keys';

/** A key as the browser reports it, pressed on `target`. */
function key(key: string, init: KeyboardEventInit = {}, target: EventTarget = document.body) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}

/** Runs the tests as on `platform`, such as `MacIntel`. */
function on(platform: string): void {
  vi.spyOn(Navigator.prototype, 'platform', 'get').mockReturnValue(platform);
}

describe('Keys', () => {
  afterEach(() => vi.restoreAllMocks());

  it('says which of its dialogs is open, if any', () => {
    const keys = TestBed.inject(Keys);
    expect(keys.shown()).toBeUndefined();
    keys.show('palette');
    expect(keys.shown()).toBe('palette');
    keys.show('cheat-sheet');
    expect(keys.shown()).toBe('cheat-sheet');
    keys.close();
    expect(keys.shown()).toBeUndefined();
  });

  it('runs a command once the dialog has gone from the page', async () => {
    @Component({
      template: `@if (keys.shown()) {
        <button id="in-dialog">Run</button>
      }`,
    })
    class Host {
      readonly keys = inject(Keys);
    }
    const fixture = TestBed.createComponent(Host);
    const keys = TestBed.inject(Keys);
    keys.show('palette');
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('#in-dialog')).not.toBeNull();

    const seen: (Element | null)[] = [];
    keys.closeThen(() => seen.push(element.querySelector('#in-dialog')));
    expect(seen).toEqual([]);
    await fixture.whenStable();
    expect(keys.shown()).toBeUndefined();
    expect(seen).toEqual([null]);
  });
});

describe('isField', () => {
  it('is true of what takes text, and of nothing else', () => {
    for (const tag of ['input', 'textarea', 'select']) {
      expect(isField(document.createElement(tag)), tag).toBe(true);
    }
    const editable = document.createElement('div');
    editable.contentEditable = 'true';
    // jsdom does not work this out from the attribute.
    Object.defineProperty(editable, 'isContentEditable', { value: true });
    expect(isField(editable)).toBe(true);
    expect(isField(document.createElement('button'))).toBe(false);
    expect(isField(document.body)).toBe(false);
    expect(isField(null)).toBe(false);
  });
});

describe('inDialog', () => {
  it('is true of what is in a modal dialog', () => {
    const dialog = document.createElement('div');
    dialog.setAttribute('aria-modal', 'true');
    const button = document.createElement('button');
    dialog.append(button);
    expect(inDialog(button)).toBe(true);
    expect(inDialog(dialog)).toBe(true);
    expect(inDialog(document.body)).toBe(false);
    expect(inDialog(null)).toBe(false);
  });
});

describe('isSingleKey (FR-KEY-06)', () => {
  it('takes a key pressed alone, outside a text field and a dialog', () => {
    expect(isSingleKey(key('?'))).toBe(true);
  });

  it('leaves a key pressed with Ctrl, Alt or ⌘, but not with Shift, which types `?`', () => {
    for (const modifier of ['ctrlKey', 'metaKey', 'altKey']) {
      expect(isSingleKey(key('g', { [modifier]: true })), modifier).toBe(false);
    }
    expect(isSingleKey(key('?', { shiftKey: true }))).toBe(true);
  });

  it('leaves a key held down, composed by an input method, or taken already', () => {
    expect(isSingleKey(key('g', { repeat: true }))).toBe(false);
    expect(isSingleKey(key('g', { isComposing: true }))).toBe(false);
    const taken = new KeyboardEvent('keydown', { key: 'g', cancelable: true });
    taken.preventDefault();
    expect(isSingleKey(taken)).toBe(false);
  });

  it('leaves a key typed in a text field or pressed in a dialog', () => {
    const field = document.createElement('input');
    const dialog = document.createElement('div');
    dialog.setAttribute('aria-modal', 'true');
    const button = document.createElement('button');
    dialog.append(button);
    document.body.append(field, dialog);
    try {
      expect(isSingleKey(key('g', {}, field))).toBe(false);
      expect(isSingleKey(key('g', {}, button))).toBe(false);
    } finally {
      field.remove();
      dialog.remove();
    }
  });
});

describe('the command palette’s key (FR-KEY-01)', () => {
  afterEach(() => vi.restoreAllMocks());

  it('is Ctrl+K on Windows and Linux, whatever the case', () => {
    on('Win32');
    expect(isApple()).toBe(false);
    expect(paletteKeys()).toEqual(['Ctrl', 'K']);
    expect(isPaletteKey(key('k', { ctrlKey: true }))).toBe(true);
    expect(isPaletteKey(key('K', { ctrlKey: true }))).toBe(true);
    expect(isPaletteKey(key('k', { metaKey: true }))).toBe(false);
    expect(isPaletteKey(key('k', { ctrlKey: true, metaKey: true }))).toBe(false);
  });

  it('is ⌘K on Apple’s systems, which leave Ctrl+K to text fields', () => {
    for (const platform of ['MacIntel', 'iPad', 'iPhone']) {
      on(platform);
      expect(isApple(), platform).toBe(true);
      expect(paletteKeys()).toEqual(['⌘', 'K']);
      expect(isPaletteKey(key('k', { metaKey: true })), platform).toBe(true);
      expect(isPaletteKey(key('k', { ctrlKey: true })), platform).toBe(false);
      vi.restoreAllMocks();
    }
  });

  it('is not K with Alt or Shift too, nor another letter', () => {
    on('Linux x86_64');
    expect(isPaletteKey(key('k', { ctrlKey: true, altKey: true }))).toBe(false);
    expect(isPaletteKey(key('K', { ctrlKey: true, shiftKey: true }))).toBe(false);
    expect(isPaletteKey(key('j', { ctrlKey: true }))).toBe(false);
    expect(isPaletteKey(key('k'))).toBe(false);
  });

  it('is where K is on a keyboard without Latin letters, but not where another letter is', () => {
    on('Win32');
    expect(isPaletteKey(key('л', { ctrlKey: true, code: 'KeyK' }))).toBe(true);
    // On Dvorak, `t` is where K is on QWERTY.
    expect(isPaletteKey(key('t', { ctrlKey: true, code: 'KeyK' }))).toBe(false);
  });
});
