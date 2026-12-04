import { TestBed } from '@angular/core/testing';
import { CharacterKeys } from './character-keys';

describe('CharacterKeys', () => {
  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  /** The setting as a page newly loaded finds it. */
  function loaded(): CharacterKeys {
    TestBed.resetTestingModule();
    return TestBed.inject(CharacterKeys);
  }

  it('is on unless turned off', () => {
    expect(loaded().enabled()).toBe(true);
  });

  it('stays off once turned off, until turned on again (WCAG 2.1.4)', () => {
    loaded().set(false);
    expect(loaded().enabled()).toBe(false);
    loaded().set(true);
    expect(loaded().enabled()).toBe(true);
    expect(localStorage.length).toBe(0);
  });

  it('is off for whoever turned / off before it turned off the other keys too', () => {
    localStorage.setItem('buhtig.slash-off', '');
    expect(loaded().enabled()).toBe(false);
  });

  it('still turns off where the browser keeps nothing, for as long as the page is open', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('Blocked', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Full', 'QuotaExceededError');
    });
    const keys = loaded();
    expect(keys.enabled()).toBe(true);
    keys.set(false);
    expect(keys.enabled()).toBe(false);
  });
});
