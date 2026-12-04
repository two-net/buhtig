import { TestBed } from '@angular/core/testing';
import { Playful } from '../surprise/playful';
import { RoastOrToast } from './tone';

describe('RoastOrToast (FR-ROAST-01, FR-ROAST-02)', () => {
  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  /** Roast or toast as a page newly loaded finds it. */
  function loaded(): RoastOrToast {
    TestBed.resetTestingModule();
    return TestBed.inject(RoastOrToast);
  }

  it('is off unless turned on', () => {
    expect(loaded().tone()).toBeUndefined();
  });

  it('keeps its tone until turned off, and then forgets it', () => {
    loaded().set('toast');
    expect(loaded().tone()).toBe('toast');
    loaded().set('roast');
    expect(loaded().tone()).toBe('roast');
    loaded().set(undefined);
    expect(loaded().tone()).toBeUndefined();
    expect(localStorage.length).toBe(0);
  });

  it('shows only in playful mode, keeping its tone while playful mode is off', () => {
    const roast = loaded();
    const playful = TestBed.inject(Playful);
    roast.set('roast');
    expect(roast.shown()).toBeUndefined();
    playful.set(true);
    expect(roast.shown()).toBe('roast');
    playful.set(false);
    expect([roast.shown(), roast.tone()]).toEqual([undefined, 'roast']);
  });

  it('takes nothing it does not know from the browser', () => {
    localStorage.setItem('buhtig.roast-or-toast', 'flambé');
    expect(loaded().tone()).toBeUndefined();
  });

  it('still turns on where the browser keeps nothing, for as long as the page is open', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('Blocked', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Full', 'QuotaExceededError');
    });
    const roast = loaded();
    expect(roast.tone()).toBeUndefined();
    roast.set('toast');
    expect(roast.tone()).toBe('toast');
  });
});
