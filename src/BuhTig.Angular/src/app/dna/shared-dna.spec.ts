import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { SharedCard } from './client';
import {
  FOR_FUN,
  INCLUDES_PRIVATE,
  MAKE_YOUR_OWN,
  NOT_SHARED,
  NOT_SHARED_TEXT,
  asOf,
  dnaAlt,
} from './messages';
import { SharedDna } from './shared-dna';

describe('SharedDna', () => {
  const SLUG = 'AAAAAAAAAAAAAAAAAAAAAA';
  let fixture: ComponentFixture<SharedDna>;
  let http: HttpTestingController;

  const CARD: SharedCard = {
    login: 'mona',
    dna: {
      archetype: { kind: 'machine', number: 9, weeks: 50, of: 52 },
      also: [],
      scores: [{ kind: 'consistency', percent: 96, weeks: 50, of: 52 }],
      of: 13,
    },
    private: true,
    as_of: '2026-12-01T12:00:00.000Z',
    frame: 'holo',
    theme: 'dark',
  };

  beforeEach(async () => {
    TestBed.configureTestingModule({
      imports: [SharedDna],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(SharedDna);
    fixture.componentRef.setInput('id', SLUG);
    fixture.autoDetectChanges();
    await fixture.whenStable();
    // Who is viewing, which the header asks, and which a shared card needs not.
    http.match('/-/api/session').forEach((request) => request.flush({ user: null }));
  });

  afterEach(() => http.verify());

  const main = () => fixture.nativeElement.querySelector('main') as HTMLElement;
  const text = () => main().textContent!.replace(/\s+/g, ' ');

  it('shows the card as its user shared it, to anyone with its link (FR-SHARE-22)', async () => {
    http.expectOne(`/-/api/dna/${SLUG}`).flush(CARD);
    await fixture.whenStable();
    expect(main().querySelector('h1')!.textContent).toContain('Developer DNA of mona');
    const image = main().querySelector('img')!;
    expect(image.getAttribute('src')).toBe(`/-/card/-/dna/${SLUG}?format=svg`);
    expect(image.getAttribute('alt')).toBe(dnaAlt('mona', CARD.dna, true));
    expect(text()).toContain(FOR_FUN);
    expect(text()).toContain(INCLUDES_PRIVATE);
    expect(text()).toContain(asOf(new Date(CARD.as_of)));
    const own = [...main().querySelectorAll('a')].find((link) =>
      link.textContent?.includes(MAKE_YOUR_OWN),
    )!;
    expect(own.getAttribute('href')).toBe('/-/me/dna');
    expect(TestBed.inject(Title).getTitle()).toBe('Developer DNA of mona · BuhTig');
  });

  it('says when no card is shared at its link', async () => {
    http.expectOne(`/-/api/dna/${SLUG}`).flush(null, { status: 404, statusText: 'Not Found' });
    await fixture.whenStable();
    expect(main().querySelector('h1')!.textContent?.trim()).toBe(NOT_SHARED);
    expect(text()).toContain(NOT_SHARED_TEXT);
    expect(main().querySelector('img')).toBeNull();
  });
});
