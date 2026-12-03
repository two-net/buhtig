import { TestBed } from '@angular/core/testing';
import { REMEMBERED, Seen } from './seen';

describe('Seen (FR-SRCH-10, NFR-PRIV-01)', () => {
  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  /** What a page newly loaded finds remembered. */
  function loaded(): Seen {
    TestBed.resetTestingModule();
    return TestBed.inject(Seen);
  }

  it('remembers what was opened, in lowercase, the latest last, once each', () => {
    expect(loaded().list()).toEqual([]);
    const seen = loaded();
    seen.remember('Owner/Repo');
    seen.remember('acme');
    seen.remember('owner/repo');
    expect(seen.list()).toEqual(['acme', 'owner/repo']);
    expect(loaded().list()).toEqual(['acme', 'owner/repo']);
  });

  it(`remembers the last ${REMEMBERED} alone`, () => {
    const seen = loaded();
    for (let index = 0; index <= REMEMBERED; index++) {
      seen.remember(`owner/repo-${index}`);
    }
    const kept = loaded().list();
    expect(kept.length).toBe(REMEMBERED);
    expect(kept[0]).toBe('owner/repo-1');
    expect(kept.at(-1)).toBe(`owner/repo-${REMEMBERED}`);
  });

  it('forgets what the browser kept that cannot be a list of names', () => {
    localStorage.setItem('buhtig.surprised', '{"not": "a list"}');
    expect(loaded().list()).toEqual([]);
    localStorage.setItem('buhtig.surprised', 'not JSON');
    expect(loaded().list()).toEqual([]);
    localStorage.setItem('buhtig.surprised', '["owner/repo", 7, null]');
    expect(loaded().list()).toEqual(['owner/repo']);
  });

  it('still remembers where the browser keeps nothing, for as long as the page is open', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('Blocked', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Full', 'QuotaExceededError');
    });
    const seen = loaded();
    seen.remember('owner/repo');
    expect(seen.list()).toEqual(['owner/repo']);
  });
});
