import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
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

describe('RoastOrToast of a link that shares it (FR-ROAST-08)', () => {
  let roast: RoastOrToast;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter([{ path: '**', children: [] }])] });
    roast = TestBed.inject(RoastOrToast);
  });

  afterEach(() => localStorage.clear());

  const router = () => TestBed.inject(Router);
  const open = (url: string) => router().navigateByUrl(url);
  /** Lets a navigation that Roast or toast started end. */
  const settled = () => new Promise((resolve) => setTimeout(resolve));

  it("shows the link's tone with playful mode off, and keeps nothing in the browser", async () => {
    await open('/acme/rocket?tone=roast');
    expect([roast.linked(), roast.shown(), roast.tone()]).toEqual(['roast', 'roast', undefined]);
    expect(TestBed.inject(Playful).enabled()).toBe(false);
    expect(localStorage.length).toBe(0);
    await open('/acme/rocket');
    expect([roast.linked(), roast.shown()]).toEqual([undefined, undefined]);
  });

  it("shows the link's tone over the one chosen, which it leaves be", async () => {
    TestBed.inject(Playful).set(true);
    roast.set('toast');
    await open('/acme/rocket?tone=roast');
    expect([roast.shown(), roast.tone()]).toEqual(['roast', 'toast']);
    expect(localStorage.getItem('buhtig.roast-or-toast')).toBe('toast');
  });

  it('takes no tone it does not know from the URL', async () => {
    await open('/acme/rocket?tone=flambé');
    expect(roast.shown()).toBeUndefined();
    await open('/acme/rocket?tone=ROAST');
    expect(roast.shown()).toBeUndefined();
  });

  it("chooses another tone in the URL alone, in place of the page's entry in the history", async () => {
    await open('/acme/rocket?tone=roast&utm=x#top');
    const navigate = vi.spyOn(router(), 'navigateByUrl');
    roast.choose('toast');
    await settled();
    expect(router().url).toBe('/acme/rocket?tone=toast&utm=x#top');
    expect(navigate.mock.calls[0][1]).toEqual({ replaceUrl: true });
    expect([roast.shown(), roast.tone()]).toEqual(['toast', undefined]);
    expect(localStorage.length).toBe(0);
  });

  it('takes the tone out of the URL as its box closes', async () => {
    await open('/acme/rocket?tone=toast&utm=x');
    roast.unlink();
    await settled();
    expect([router().url, roast.shown()]).toEqual(['/acme/rocket?utm=x', undefined]);
  });

  it('chooses as before where the URL shares no tone', async () => {
    await open('/acme/rocket');
    roast.choose('roast');
    roast.unlink();
    await settled();
    expect([router().url, roast.tone()]).toEqual(['/acme/rocket', 'roast']);
  });
});
