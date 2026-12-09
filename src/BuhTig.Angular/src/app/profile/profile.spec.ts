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
import { OwnProfile } from './client';
import { year } from './testing';
import {
  FAILED,
  INTRO,
  NO_PUBLISHING,
  PARTIAL,
  PRIVATE_WORK,
  PUBLIC_ONLY,
  PUBLISHED,
  PUBLISH_FAILED,
  SIGN_IN_FIRST,
  SIGN_IN_TO_SEE,
  TOKEN_REJECTED,
  UNPUBLISHED,
  UPDATED,
  asOf,
  postLine,
  profileAlt,
  publicCardAlt,
  restrictedText,
} from './messages';
import { ProfilePage } from './profile';

/** A profile as the server tells it: Mona's, of public activity, which she has not published. */
function profile(changes: Partial<OwnProfile> = {}): OwnProfile {
  return {
    year: year(),
    fetched_at: '2026-12-09T11:00:00.000Z',
    stale: null,
    private: false,
    restricted: 0,
    partial: false,
    publishing: true,
    published: null,
    ...changes,
  };
}

const PUBLICATION = {
  path: '/-/u/mona',
  as_of: '2026-12-09T11:00:00.000Z',
  published_at: '2026-12-01T09:00:00.000Z',
  updated_at: '2026-12-09T11:00:00.000Z',
};

describe('ProfilePage (FR-PROF-01)', () => {
  const NOW = new Date('2026-12-09T12:00:00Z').getTime();
  let fixture: ComponentFixture<ProfilePage>;
  let http: HttpTestingController;

  beforeEach(async () => {
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [ProfilePage],
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([noticeSignOut])),
        provideHttpClientTesting(),
        { provide: Clock, useValue: { now: signal(NOW) } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ProfilePage);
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
  const checkbox = () => main().querySelector<HTMLInputElement>('.profile-private input');
  const toggle = () => main().querySelector<HTMLButtonElement>('[role="switch"]');
  const button = (label: string) =>
    [...main().querySelectorAll('button')].find((element) => element.textContent?.includes(label))!;

  async function signedIn(token: object | null = null): Promise<void> {
    http.expectOne('/-/api/session').flush({ user: MONA, token });
    await fixture.whenStable();
  }

  /** The request for the profile, which asks for private work or not. */
  function read(privately = false): TestRequest {
    return http.expectOne(`/-/api/me/profile${privately ? '?private=1' : ''}`);
  }

  async function answer(request: TestRequest, answer: OwnProfile): Promise<void> {
    request.flush(answer);
    await fixture.whenStable();
  }

  it('asks a visitor to sign in, and to come back here', async () => {
    http.expectOne('/-/api/session').flush({ user: null });
    await fixture.whenStable();
    expect(main().querySelector('h1')!.textContent?.trim()).toBe(SIGN_IN_TO_SEE);
    expect(text()).toContain(SIGN_IN_FIRST);
    expect(main().querySelector('a')!.getAttribute('href')).toBe(
      '/-/auth/sign-in?return_to=%2F-%2Fme',
    );
  });

  it("shows the user's year, and leads to their Developer DNA", async () => {
    await signedIn();
    expect(text()).toContain(INTRO);
    await answer(read(), profile());
    expect(main().querySelector('h1')!.textContent?.trim()).toBe('Your profile');
    expect(main().querySelector('app-profile-year .hl-title')!.textContent?.trim()).toBe(
      "mona's year on GitHub",
    );
    expect(main().querySelectorAll('.stamp')).toHaveLength(3);
    expect(text()).toContain(asOf(new Date('2026-12-09T11:00:00.000Z')));
    expect(main().querySelector('a[href="/-/me/dna"]')).not.toBeNull();
    // Not published: its frame says where it would be seen, here.
    expect(main().querySelector('.hl-foot')!.textContent).toContain('/-/me');
    // Its card, as link previews of it would show it, with its words.
    const image = main().querySelector<HTMLImageElement>('.profile-publish img')!;
    expect(image.getAttribute('src')).toBe('/-/api/me/profile/card?theme=light&format=svg');
    expect(image.getAttribute('alt')).toBe(profileAlt(year()));
    // No private work is asked for without a token, nor offered.
    expect(checkbox()).toBeNull();
  });

  it('says what it leaves out, and when GitHub left some of it out', async () => {
    await signedIn();
    await answer(read(), profile({ restricted: 70, partial: true }));
    expect(text()).toContain(restrictedText(70, false));
    expect(text()).toContain(PARTIAL);
  });

  it('says when it cannot be read, and tries again', async () => {
    await signedIn();
    read().flush(null, { status: 502, statusText: 'Bad Gateway' });
    await fixture.whenStable();
    expect(main().querySelector('.notice[role="alert"]')!.textContent).toContain(FAILED);
    button('Try again').click();
    await fixture.whenStable();
    await answer(read(), profile());
    expect(main().querySelector('.notice[role="alert"]')).toBeNull();
  });

  it('counts private contributions when a token user chooses to, as their DNA does (FR-PROF-07)', async () => {
    await signedIn(TOKEN);
    await answer(read(), profile());
    expect(main().querySelector('.profile-private')!.textContent).toContain(PRIVATE_WORK);
    checkbox()!.click();
    await fixture.whenStable();
    // The same choice as the DNA's.
    expect(localStorage.getItem('buhtig.dna-private')).toBe('1');
    await answer(read(true), profile({ private: true }));
    // What is published is public alone, and so is the card, which says so.
    expect(text()).toContain(PUBLIC_ONLY);
    expect(main().querySelector('.profile-publish img')!.getAttribute('alt')).toBe(
      publicCardAlt('mona'),
    );
    checkbox()!.click();
    await fixture.whenStable();
    await answer(read(), profile());
  });

  it('shows public activity alone once GitHub rejects the token', async () => {
    await signedIn(TOKEN);
    await answer(read(), profile());
    checkbox()!.click();
    await fixture.whenStable();
    read(true).flush({ token: 'rejected' }, { status: 409, statusText: 'Conflict' });
    await fixture.whenStable();
    expect(TestBed.inject(Session).user()).toEqual(MONA);
    expect(TestBed.inject(Session).token()?.status).toBe('invalid');
    expect(toasts()).toContain(TOKEN_REJECTED);
    await answer(read(), profile());
    expect(checkbox()).toBeNull();
  });

  it('publishes the profile with one switch, updates it, and stops at once (FR-PROF-09)', async () => {
    await signedIn();
    await answer(read(), profile());
    expect(toggle()!.getAttribute('aria-checked')).toBe('false');
    expect(main().querySelector('.profile-publish input')).toBeNull();

    toggle()!.click();
    await fixture.whenStable();
    expect(toggle()!.disabled).toBe(true);
    const publish = http.expectOne('/-/api/me/profile/publish');
    expect(publish.request.method).toBe('PUT');
    publish.flush(PUBLICATION);
    await fixture.whenStable();
    expect(toggle()!.getAttribute('aria-checked')).toBe('true');
    expect(toasts()).toContain(PUBLISHED);
    const link = main().querySelector<HTMLInputElement>('.profile-publish input')!;
    expect(link.value).toBe(`${location.origin}/-/u/mona`);
    const post = main().querySelectorAll<HTMLInputElement>('.profile-publish input')[1];
    expect(post.value).toContain(postLine(year()));
    expect(text()).toContain('Published since');

    button('Update now').click();
    await fixture.whenStable();
    http.expectOne({ method: 'PUT', url: '/-/api/me/profile/publish' }).flush(PUBLICATION);
    await fixture.whenStable();
    expect(toasts()).toContain(UPDATED);

    toggle()!.click();
    await fixture.whenStable();
    const stop = http.expectOne('/-/api/me/profile/publish');
    expect(stop.request.method).toBe('DELETE');
    stop.flush(null, { status: 204, statusText: 'No Content' });
    await fixture.whenStable();
    expect(toggle()!.getAttribute('aria-checked')).toBe('false');
    expect(toasts()).toContain(UNPUBLISHED);
  });

  it('starts from what is published, and says when publishing fails', async () => {
    await signedIn();
    await answer(read(), profile({ published: PUBLICATION }));
    expect(toggle()!.getAttribute('aria-checked')).toBe('true');
    expect(main().querySelector('.hl-foot')!.textContent).toContain('/-/u/mona');
    button('Update now').click();
    await fixture.whenStable();
    http
      .expectOne('/-/api/me/profile/publish')
      .flush(null, { status: 503, statusText: 'Service Unavailable' });
    await fixture.whenStable();
    expect(toasts()).toContain(PUBLISH_FAILED);
    expect(toggle()!.getAttribute('aria-checked')).toBe('true');
  });

  it('publishes nothing on a private instance, and says so', async () => {
    await signedIn();
    await answer(read(), profile({ publishing: false }));
    expect(toggle()).toBeNull();
    expect(text()).toContain(NO_PUBLISHING);
  });
});
