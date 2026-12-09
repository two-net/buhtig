import { Location } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { avatarOf } from '../avatar/avatar';
import { Clock } from '../format/clock';
import { weekDate } from '../format/format';
import { PublishedProfile } from './client';
import { year } from './testing';
import { MAKE_YOUR_OWN, NOT_PUBLISHED, NOT_PUBLISHED_TEXT, asOf } from './messages';
import { PublishedProfilePage } from './published';

describe('PublishedProfilePage (FR-PROF-10)', () => {
  const NOW = new Date('2026-12-20T12:00:00Z').getTime();
  let fixture: ComponentFixture<PublishedProfilePage>;
  let http: HttpTestingController;

  const PUBLISHED: PublishedProfile = { year: year(), as_of: '2026-12-09T12:00:00.000Z' };

  beforeEach(async () => {
    TestBed.configureTestingModule({
      imports: [PublishedProfilePage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: Clock, useValue: { now: signal(NOW) } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(PublishedProfilePage);
    fixture.componentRef.setInput('login', 'MONA');
    fixture.autoDetectChanges();
    await fixture.whenStable();
    // Who is viewing, which the header asks, and which a published profile needs not.
    http.match('/-/api/session').forEach((request) => request.flush({ user: null }));
  });

  afterEach(() => http.verify());

  const main = () => fixture.nativeElement.querySelector('main') as HTMLElement;
  const text = () => main().textContent!.replace(/\s+/g, ' ');

  it('shows what its owner published, to anyone, under their login as GitHub spells it', async () => {
    http.expectOne('/-/api/u/MONA').flush(PUBLISHED);
    await fixture.whenStable();
    expect(main().querySelector('h1')!.textContent?.trim()).toBe("mona's year on GitHub");
    expect(main().querySelector('img')!.getAttribute('src')).toBe(avatarOf('mona', 48));
    expect(text()).toContain(asOf(new Date(PUBLISHED.as_of)));
    expect(main().querySelectorAll('.stamp')).toHaveLength(3);
    // Its period ends when it was read, not today.
    expect(main().querySelector('.hl-period')!.textContent).toContain(
      weekDate(new Date('2026-12-09T00:00:00Z')),
    );
    expect(main().querySelector('.hl-foot')!.textContent).toContain('/-/u/mona');
    const own = [...main().querySelectorAll('a')].find((link) =>
      link.textContent?.includes(MAKE_YOUR_OWN),
    )!;
    expect(own.getAttribute('href')).toBe('/-/me');
    expect(TestBed.inject(Title).getTitle()).toBe('Profile of mona · BuhTig');
    expect(TestBed.inject(Location).path()).toBe('/-/u/mona');
  });

  it('says when no profile is published at its link', async () => {
    http.expectOne('/-/api/u/MONA').flush(null, { status: 404, statusText: 'Not Found' });
    await fixture.whenStable();
    expect(main().querySelector('h1')!.textContent?.trim()).toBe(NOT_PUBLISHED);
    expect(text()).toContain(NOT_PUBLISHED_TEXT);
    expect(main().querySelector('.stamp')).toBeNull();
  });
});
