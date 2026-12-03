import { TestBed } from '@angular/core/testing';
import { Playful } from './playful';

describe('Playful (FR-PLAY-01)', () => {
  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  /** Playful mode as a page newly loaded finds it. */
  function loaded(): Playful {
    TestBed.resetTestingModule();
    return TestBed.inject(Playful);
  }

  it('is off unless turned on', () => {
    expect(loaded().enabled()).toBe(false);
  });

  it('stays on once turned on, until turned off again', () => {
    loaded().set(true);
    expect(loaded().enabled()).toBe(true);
    loaded().set(false);
    expect(loaded().enabled()).toBe(false);
    expect(localStorage.length).toBe(0);
  });

  it('still turns on where the browser keeps nothing, for as long as the page is open', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('Blocked', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Full', 'QuotaExceededError');
    });
    const playful = loaded();
    expect(playful.enabled()).toBe(false);
    playful.set(true);
    expect(playful.enabled()).toBe(true);
  });
});
