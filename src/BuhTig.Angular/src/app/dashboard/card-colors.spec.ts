import { TestBed } from '@angular/core/testing';
import { CardColors } from './card-colors';

describe('CardColors (FR-SHARE-14)', () => {
  const own = { bg: '0d1117', fg: 'e6edf3', accent: '2f81f7' };

  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  /** The colors as a page newly loaded finds them. */
  function loaded(): CardColors {
    TestBed.resetTestingModule();
    return TestBed.inject(CardColors);
  }

  it('has none until the user chooses some', () => {
    expect(loaded().colors()).toBeUndefined();
  });

  it('keeps the colors chosen, in the browser', () => {
    loaded().set(own);
    expect(loaded().colors()).toEqual(own);
    expect(JSON.parse(localStorage.getItem('buhtig.card-colors')!)).toEqual(own);
  });

  it('takes nothing that is not colors from the browser', () => {
    for (const kept of [
      'not json',
      'null',
      '"0d1117"',
      JSON.stringify({ bg: '0d1117', fg: 'e6edf3' }),
      JSON.stringify({ ...own, bg: '#0d1117' }),
      JSON.stringify({ ...own, accent: '2F81F7' }),
      JSON.stringify({ ...own, fg: 0xe6edf3 }),
    ]) {
      localStorage.setItem('buhtig.card-colors', kept);
      expect(loaded().colors()).toBeUndefined();
    }
    localStorage.setItem('buhtig.card-colors', JSON.stringify({ ...own, other: 'kept' }));
    expect(loaded().colors()).toEqual(own);
  });

  it('still keeps them where the browser keeps nothing, for as long as the page is open', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('Blocked', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Full', 'QuotaExceededError');
    });
    const colors = loaded();
    expect(colors.colors()).toBeUndefined();
    colors.set(own);
    expect(colors.colors()).toEqual(own);
  });
});
