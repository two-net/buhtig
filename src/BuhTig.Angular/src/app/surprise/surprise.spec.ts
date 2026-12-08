import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { Toasts } from '../toast/toasts';
import { INSIGHT_MS } from './arrival';
import { Seen } from './seen';
import { Surprise } from './surprise';

@Component({ template: '' })
class Blank {}

describe('Surprise', () => {
  let fixture: ComponentFixture<Surprise>;
  let http: HttpTestingController;
  let router: Router;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [Surprise],
      providers: [
        provideRouter([{ path: '**', component: Blank }]),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    // No organization, the first of the picks, and no language, unless a test says otherwise.
    vi.spyOn(Math, 'random').mockReturnValue(0);
  });

  afterEach(() => {
    http.verify();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  async function show(): Promise<void> {
    fixture = TestBed.createComponent(Surprise);
    await fixture.whenStable();
  }

  async function picked(picks: unknown[]): Promise<void> {
    await show();
    http.expectOne('/-/api/surprise').flush({ picks });
    await fixture.whenStable();
  }

  const button = () => (fixture.nativeElement as HTMLElement).querySelector('button');
  const label = () => button()?.textContent?.trim();
  const toasts = () => TestBed.inject(Toasts).toasts();

  /** Lets what is under way finish: a navigation, and what waits on an answer. */
  async function settle(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  }

  /** Answers that there is nothing to tell of `name`. */
  const untold = (name: string) =>
    http.expectOne(`/-/api/surprise/${name}`).flush(null, { status: 404, statusText: 'Not Found' });

  /** Clicks "Surprise me", and lets the dashboard open. */
  async function open(): Promise<void> {
    button()!.click();
    await fixture.whenStable();
  }

  it('shows nothing until the server has picked', async () => {
    await show();
    expect(button()).toBeNull();
    http
      .expectOne('/-/api/surprise')
      .flush({ picks: [{ kind: 'repository', name: 'owner/repo' }] });
    await fixture.whenStable();
    expect(label()).toBe('Surprise me');
    // It submits no form that it may sit in.
    expect(button()!.type).toBe('button');
  });

  it('is hidden while the shared cache holds nothing (FR-SRCH-10)', async () => {
    await show();
    http.expectOne('/-/api/surprise').flush(null, { status: 404, statusText: 'Not Found' });
    await fixture.whenStable();
    expect(button()).toBeNull();
  });

  it('is hidden when the server cannot say', async () => {
    await show();
    http
      .expectOne('/-/api/surprise')
      .flush(null, { status: 503, statusText: 'Service Unavailable' });
    await fixture.whenStable();
    expect(button()).toBeNull();
  });

  it('is hidden when the server picked nothing that can be opened', async () => {
    await picked([{ kind: 'user', name: 'octocat' }]);
    expect(button()).toBeNull();
  });

  it('opens the dashboard of the repository picked, and remembers it (FR-SRCH-10)', async () => {
    await picked([{ kind: 'repository', name: 'Owner/Repo', language: 'Rust' }]);
    await open();
    untold('Owner/Repo');
    await settle();
    expect(router.url).toBe('/Owner/Repo');
    expect(TestBed.inject(Seen).list()).toEqual(['owner/repo']);
  });

  it('opens the dashboard of an organization', async () => {
    await picked([{ kind: 'organization', name: 'acme' }]);
    await open();
    untold('acme');
    expect(router.url).toBe('/acme');
  });

  it('passes over what it opened lately', async () => {
    TestBed.inject(Seen).remember('owner/repo');
    await picked([
      { kind: 'repository', name: 'owner/repo' },
      { kind: 'repository', name: 'other/repo' },
    ]);
    await open();
    untold('other/repo');
    expect(router.url).toBe('/other/repo');
  });

  it('now and then names the language of the repository it opens', async () => {
    vi.mocked(Math.random).mockReturnValue(0.1);
    await picked([{ kind: 'repository', name: 'owner/repo', language: 'Rust' }]);
    expect(label()).toBe('Surprise me in Rust');
  });

  describe('telling of what it opened (FR-PLAY-03)', () => {
    it('tells one line about what it opened, once it is open', async () => {
      await picked([{ kind: 'repository', name: 'owner/repo' }]);
      await open();
      http
        .expectOne('/-/api/surprise/owner/repo')
        .flush({ insight: { kind: 'weekday', day: 2, share: 0.4 } });
      await settle();
      expect(router.url).toBe('/owner/repo');
      expect(toasts().map((toast) => [toast.message, toast.icon])).toEqual([
        ['Tuesday is its day: 40% of its commits in the past year landed on one.', 'sparkle'],
      ]);
      expect(INSIGHT_MS).toBeGreaterThan(5_000);
    });

    it('tells nothing when there is nothing to tell', async () => {
      await picked([{ kind: 'organization', name: 'acme' }]);
      await open();
      http.expectOne('/-/api/surprise/acme').flush(null, { status: 404, statusText: 'Not Found' });
      await fixture.whenStable();
      expect(router.url).toBe('/acme');
      expect(toasts()).toEqual([]);
    });

    it('tells nothing once the dashboard has been left', async () => {
      await picked([{ kind: 'repository', name: 'owner/repo' }]);
      await open();
      await router.navigateByUrl('/elsewhere');
      http
        .expectOne('/-/api/surprise/owner/repo')
        .flush({ insight: { kind: 'night', share: 0.5 } });
      await settle();
      expect(toasts()).toEqual([]);
    });
  });
});
