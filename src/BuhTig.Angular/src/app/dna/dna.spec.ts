import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpTestingController,
  TestRequest,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Clock } from '../format/clock';
import { Session, noticeSignOut } from '../session/session';
import { Toasts } from '../toast/toasts';
import { Ask, Reading, offsetAt } from './client';
import { DnaPage } from './dna';
import { DnaPicker, PREVIEW_DELAY_MS } from './picker';
import {
  FAILED,
  INTRO,
  NO_SHARING,
  PARTIAL,
  PRIVATE_WARNING,
  PRIVATE_WORK,
  SHARED,
  SHARED_PRIVATE,
  SHARE_FAILED,
  SIGN_IN_FIRST,
  SIGN_IN_TO_SEE,
  STOPPED,
  TOKEN_REJECTED,
  asOf,
  dnaAlt,
  restrictedText,
} from './messages';

/** A DNA as the server tells it: Mona's, of public activity, which she has not shared. */
function reading(changes: Partial<Reading> = {}): Reading {
  return {
    login: 'mona',
    from: '2025-12-14T00:00:00.000Z',
    to: '2026-12-09T12:00:00.000Z',
    weeks: Array.from({ length: 52 }, (_, index) => (index % 4 === 0 ? 0 : 3)),
    weekdays: [0, 39, 39, 39, 0, 0, 0],
    hours: Array.from({ length: 7 }, (_, day) =>
      Array.from({ length: 24 }, (_, hour) => (day === 3 && hour === 23 ? 6 : 0)),
    ),
    offset: 0,
    languages: [
      { name: 'Rust', commits: 80 },
      { name: '<b>TypeScript</b>', commits: 20 },
    ],
    other_languages: 5,
    totals: {
      contributions: 117,
      commits: 105,
      pulls: 8,
      reviews: 3,
      issues: 1,
      releases: 2,
      more_releases: false,
      repositories: 4,
      pushes: 6,
    },
    dna: {
      archetype: { kind: 'night-owl', number: 6, night: 6, pushes: 6 },
      also: [{ kind: 'lone-wolf', number: 12, own: 100, work: 105 }],
      scores: [
        { kind: 'consistency', percent: 75, weeks: 39, of: 52 },
        { kind: 'exploration', percent: 24, others: 25, commits: 105 },
      ],
      of: 13,
    },
    fetched_at: '2026-12-09T11:00:00.000Z',
    stale: null,
    private: false,
    restricted: 0,
    partial: false,
    sharing: true,
    shared: null,
    ...changes,
  };
}

describe('DnaPage', () => {
  const NOW = new Date('2026-12-09T12:00:00Z').getTime();
  const OFFSET = offsetAt(new Date());
  let fixture: ComponentFixture<DnaPage>;
  let http: HttpTestingController;

  beforeEach(async () => {
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [DnaPage],
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([noticeSignOut])),
        provideHttpClientTesting(),
        { provide: Clock, useValue: { now: signal(NOW) } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(DnaPage);
    fixture.autoDetectChanges();
    await fixture.whenStable();
  });

  afterEach(() => {
    http.verify();
    localStorage.clear();
  });

  const MONA = { login: 'mona', name: 'Mona Lisa', avatar_url: 'https://example.com/mona.png' };
  const TOKEN = {
    type: 'classic',
    last_four: 'abcd',
    scopes: ['read:user'],
    expires_at: null,
    status: 'valid',
    last_validated_at: '2026-12-09T11:00:00Z',
  };

  const main = () => fixture.nativeElement.querySelector('main') as HTMLElement;
  const text = () => main().textContent!.replace(/\s+/g, ' ');
  const toasts = () =>
    TestBed.inject(Toasts)
      .toasts()
      .map((toast) => toast.message);
  const checkbox = () => main().querySelector<HTMLInputElement>('.dna-private input');

  async function signedIn(token: object | null = null): Promise<void> {
    http.expectOne('/-/api/session').flush({ user: MONA, token });
    await fixture.whenStable();
  }

  /** The request for the DNA, which asks for private work or not. */
  function dna(privately = false): TestRequest {
    return http.expectOne(`/-/api/me/dna?offset=${OFFSET}${privately ? '&private=1' : ''}`);
  }

  /** Answers `request` with `answer`, and lets the page show it, and its card's preview ask. */
  async function answer(request: TestRequest, answer: Reading): Promise<void> {
    request.flush(answer);
    await fixture.whenStable();
  }

  it('asks a visitor to sign in, and to come back here (FR-DNA-01)', async () => {
    http.expectOne('/-/api/session').flush({ user: null });
    await fixture.whenStable();
    expect(main().querySelector('h1')!.textContent?.trim()).toBe(SIGN_IN_TO_SEE);
    expect(text()).toContain(SIGN_IN_FIRST);
    expect(main().querySelector('a')!.getAttribute('href')).toBe(
      '/-/auth/sign-in?return_to=%2F-%2Fme%2Fdna',
    );
  });

  it("shows the user's archetype, scores and what they come from (FR-DNA-02)", async () => {
    await signedIn();
    // Nothing yet but placeholders, while it loads.
    expect(text()).toContain(INTRO);
    expect(main().querySelector('.persona-name')).toBeNull();
    await answer(dna(), reading());

    expect(main().querySelector('h1')!.textContent).toContain('Developer DNA');
    const section = main().querySelector('.personality')!;
    expect(section.querySelector('h2')!.textContent).toContain('Your archetype');
    expect(section.querySelector('.persona-name')!.textContent?.trim()).toBe('The Night Owl');
    expect(section.textContent).toContain('No. 6 of 13');
    expect(section.textContent).toContain(
      '100% of pushes in the last 90 days made from 22:00 to 06:00, local time',
    );
    expect(section.textContent).toContain('Also: The Lone Wolf');
    expect(section.textContent).toContain('For fun, not an assessment of skill');
    const meters = [...section.querySelectorAll('[role="meter"]')];
    expect(meters.map((meter) => meter.getAttribute('aria-valuetext'))).toEqual([
      '75%, 39 of the last 52 weeks with contributions',
      '24%, 25 of 105 commits outside the busiest repository',
    ]);

    const stats = [...main().querySelectorAll('.dna-totals .stat')].map((stat) => [
      stat.querySelector('dt')!.textContent?.trim(),
      stat.querySelector('dd')!.textContent?.trim(),
    ]);
    expect(stats).toEqual([
      ['Contributions', '117'],
      ['Commits', '105'],
      ['Pull requests', '8'],
      ['Reviews', '3'],
      ['Issues', '1'],
      ['Releases', '2'],
      ['Repositories', '4'],
    ]);

    // A language's name from GitHub is text, never markup (NFR-SEC-03).
    expect(main().querySelector('b')).toBeNull();
    expect(text()).toContain('<b>TypeScript</b>');
    expect(text()).toContain('Pushes in the last 90 days, in your time zone, UTC');
    expect(text()).toContain(asOf(new Date('2026-12-09T11:00:00.000Z')));
    // No private work is asked for without a token, nor offered.
    expect(checkbox()).toBeNull();
    // The card, as it would be shared.
    expect(main().querySelector('.dna-card img')!.getAttribute('src')).toBe(
      `/-/api/me/dna/card?offset=${OFFSET}&frame=classic&theme=light&layout=large&format=svg`,
    );
  });

  it('says what it leaves out, and when GitHub left some of it out', async () => {
    await signedIn();
    await answer(dna(), reading({ restricted: 70, partial: true }));
    expect(text()).toContain(restrictedText(70, false));
    expect(text()).toContain(PARTIAL);
  });

  it('says when it cannot be read, and tries again', async () => {
    await signedIn();
    dna().flush(null, { status: 502, statusText: 'Bad Gateway' });
    await fixture.whenStable();
    expect(main().querySelector('.notice[role="alert"]')!.textContent).toContain(FAILED);
    [...main().querySelectorAll('button')]
      .find((button) => button.textContent?.includes('Try again'))!
      .click();
    await fixture.whenStable();
    await answer(dna(), reading());
    expect(main().querySelector('.notice[role="alert"]')).toBeNull();
    expect(main().querySelector('.persona-name')!.textContent?.trim()).toBe('The Night Owl');
  });

  it('counts private contributions only when a token user chooses to (FR-DNA-04)', async () => {
    await signedIn(TOKEN);
    await answer(dna(), reading());
    expect(main().querySelector('.dna-private')!.textContent).toContain(PRIVATE_WORK);
    expect(checkbox()!.checked).toBe(false);

    checkbox()!.click();
    await fixture.whenStable();
    expect(text()).toContain(PRIVATE_WARNING);
    expect(localStorage.getItem('buhtig.dna-private')).toBe('1');
    await answer(dna(true), reading({ private: true }));
    expect(main().querySelector('.dna-card img')!.getAttribute('src')).toContain('&private=1');

    checkbox()!.click();
    await fixture.whenStable();
    expect(localStorage.getItem('buhtig.dna-private')).toBeNull();
    await answer(dna(), reading());
  });

  it('shows public activity alone once GitHub rejects the token', async () => {
    await signedIn(TOKEN);
    await answer(dna(), reading());
    checkbox()!.click();
    await fixture.whenStable();
    dna(true).flush({ token: 'rejected' }, { status: 409, statusText: 'Conflict' });
    await fixture.whenStable();
    // The user is not signed out, and their token is no longer offered.
    expect(TestBed.inject(Session).user()).toEqual(MONA);
    expect(TestBed.inject(Session).token()?.status).toBe('invalid');
    expect(toasts()).toContain(TOKEN_REJECTED);
    await answer(dna(), reading());
    expect(checkbox()).toBeNull();
  });
});

describe('DnaPicker', () => {
  let fixture: ComponentFixture<DnaPicker>;
  let http: HttpTestingController;
  const ASK: Ask = { offset: 60, private: false };

  async function create(answer: Reading, ask: Ask = ASK): Promise<void> {
    TestBed.configureTestingModule({
      imports: [DnaPicker],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(DnaPicker);
    fixture.componentRef.setInput('reading', answer);
    fixture.componentRef.setInput('ask', ask);
    fixture.autoDetectChanges();
    await fixture.whenStable();
  }

  afterEach(() => {
    http.verify();
    vi.useRealTimers();
  });

  const host = () => fixture.nativeElement as HTMLElement;
  const text = () => host().textContent!.replace(/\s+/g, ' ');
  const image = () => host().querySelector<HTMLImageElement>('.dna-preview img')!;
  const radio = (label: string) =>
    [...host().querySelectorAll('label')]
      .find((element) => element.textContent?.trim() === label)!
      .querySelector('input')!;
  const button = (label: string) =>
    [...host().querySelectorAll('button')].find((element) => element.textContent?.includes(label))!;
  const toasts = () =>
    TestBed.inject(Toasts)
      .toasts()
      .map((toast) => toast.message);

  it('shows the card as it is drawn, a moment after the choices settle', async () => {
    await create(reading());
    const first = '/-/api/me/dna/card?offset=60&frame=classic&theme=light&layout=large';
    expect(image().getAttribute('src')).toBe(`${first}&format=svg`);
    expect(image().getAttribute('alt')).toBe(dnaAlt('mona', reading().dna, false));
    expect(image().getAttribute('width')).toBe('1200');

    vi.useFakeTimers();
    radio('Holo').click();
    radio('Glass').click();
    radio('Dark').click();
    radio('Trading card').click();
    fixture.detectChanges();
    // Not yet: the choices have not settled.
    await vi.advanceTimersByTimeAsync(PREVIEW_DELAY_MS - 1);
    fixture.detectChanges();
    expect(image().getAttribute('src')).toBe(`${first}&format=svg`);
    await vi.advanceTimersByTimeAsync(1);
    fixture.detectChanges();
    expect(image().getAttribute('src')).toBe(
      '/-/api/me/dna/card?offset=60&frame=holo&theme=glass-dark&layout=card&format=svg',
    );
    expect(image().getAttribute('height')).toBe('1050');
    vi.useRealTimers();

    // Once drawn, it may be downloaded.
    image().dispatchEvent(new Event('load'));
    await fixture.whenStable();
    const downloads = [...host().querySelectorAll('a[download]')].map((link) => [
      link.getAttribute('href'),
      link.getAttribute('download'),
    ]);
    expect(downloads).toEqual([
      [
        '/-/api/me/dna/card?offset=60&frame=holo&theme=glass-dark&layout=card&format=png',
        'mona-dna-holo-glass-dark-card.png',
      ],
      [
        '/-/api/me/dna/card?offset=60&frame=holo&theme=glass-dark&layout=card&format=svg',
        'mona-dna-holo-glass-dark-card.svg',
      ],
    ]);
  });

  it('shares the card at a link, and stops sharing it (FR-SHARE-22)', async () => {
    await create(reading());
    radio('Retro').click();
    await fixture.whenStable();
    button('Share a link').click();
    await fixture.whenStable();
    const share = http.expectOne('/-/api/me/dna/share');
    expect(share.request.method).toBe('PUT');
    expect(share.request.body).toEqual({
      offset: 60,
      private: false,
      frame: 'retro',
      theme: 'light',
    });
    share.flush({
      slug: 'AAAAAAAAAAAAAAAAAAAAAA',
      frame: 'retro',
      theme: 'light',
      private: false,
      updated_at: '2026-12-09T12:00:00.000Z',
    });
    await fixture.whenStable();
    expect(toasts()).toContain(SHARED);
    const link = host().querySelector<HTMLInputElement>('.share-link input')!;
    expect(link.value).toBe(`${location.origin}/-/dna/AAAAAAAAAAAAAAAAAAAAAA`);
    expect(text()).not.toContain(SHARED_PRIVATE);
    // The posts name the archetype, and none of the user's repositories.
    const posts = [...host().querySelectorAll('a[target="_blank"]')].map((post) =>
      decodeURIComponent(post.getAttribute('href')!),
    );
    expect(posts.length).toBeGreaterThan(0);
    expect(posts[0]).toContain('My Developer DNA: The Night Owl');

    button('Stop sharing').click();
    await fixture.whenStable();
    const stop = http.expectOne('/-/api/me/dna/share');
    expect(stop.request.method).toBe('DELETE');
    stop.flush(null, { status: 204, statusText: 'No Content' });
    await fixture.whenStable();
    expect(toasts()).toContain(STOPPED);
    expect(host().querySelector('.share-link')).toBeNull();
    expect(button('Share a link')).toBeDefined();
  });

  it('starts from the card shared, and says when it counts private work', async () => {
    await create(
      reading({
        private: true,
        shared: {
          slug: 'BBBBBBBBBBBBBBBBBBBBBB',
          frame: 'blueprint',
          theme: 'muted-dark',
          private: true,
          updated_at: '2026-12-01T12:00:00.000Z',
        },
      }),
      { offset: 60, private: true },
    );
    expect(radio('Blueprint').checked).toBe(true);
    expect(radio('Muted').checked).toBe(true);
    expect(radio('Dark').checked).toBe(true);
    expect(text()).toContain(SHARED_PRIVATE);

    button('Update shared card').click();
    await fixture.whenStable();
    const share = http.expectOne('/-/api/me/dna/share');
    expect(share.request.body).toEqual({
      offset: 60,
      private: true,
      frame: 'blueprint',
      theme: 'muted-dark',
    });
    share.flush(null, { status: 503, statusText: 'Service Unavailable' });
    await fixture.whenStable();
    expect(toasts()).toContain(SHARE_FAILED);
  });

  it('warns before sharing private work, and shares nothing on a private instance', async () => {
    await create(reading({ private: true }), { offset: 60, private: true });
    expect(text()).toContain(PRIVATE_WARNING);
    TestBed.resetTestingModule();

    await create(reading({ sharing: false }));
    expect(text()).toContain(NO_SHARING);
    expect(button('Share a link')).toBeUndefined();
  });
});
