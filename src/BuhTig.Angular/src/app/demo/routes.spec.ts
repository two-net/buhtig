import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { Router, provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { routes } from '../app.routes';
import { OPEN_ON_GITHUB } from '../dashboard/messages';
import {
  ORGANIZATION_TABS,
  REPOSITORY_TABS,
  dashboardOf,
  organizationTabPath,
  repositoryTabPath,
} from '../dashboard/tabs';
import { Clock } from '../format/clock';
import { SAMPLE_DATA_LABEL, TITLES } from '../messages';
import { sampleWorld } from './world';

const NOW = Date.parse('2026-12-03T12:00:00Z');
const MONA = { login: 'mona', name: 'Mona Lisa', avatar_url: 'https://example.com/mona.png' };

describe('the demo (FR-DEMO-02)', () => {
  let harness: RouterTestingHarness;
  let http: HttpTestingController;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes, withComponentInputBinding()),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: Clock, useValue: { now: signal(NOW) } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create();
  });

  afterEach(() => {
    // Who is viewing is the header's to ask, of any page. Nothing else goes to the server.
    http.match('/-/api/session');
    http.verify();
  });

  const title = () => TestBed.inject(Title).getTitle();
  const url = () => TestBed.inject(Router).url;
  const page = () => harness.routeNativeElement!;
  const shown = () => page().tagName.toLowerCase();

  /** Opens `path` as a visitor, or as `user` signed in, and waits for it to settle. */
  async function open(path: string, user: object | null = null): Promise<void> {
    await harness.navigateByUrl(path);
    for (const request of http.match('/-/api/session')) {
      request.flush({ user, token: null });
    }
    await harness.fixture.whenStable();
  }

  it('opens on the sample organization', async () => {
    await open('/-/demo');
    expect(url()).toBe('/-/demo/acme');
    expect(shown()).toBe('app-organization-dashboard');
    expect(title()).toBe(`acme · ${SAMPLE_DATA_LABEL} · BuhTig`);
    expect(page().querySelector('h1')?.textContent).toContain('Acme Corp');
  });

  it('titles each tab as sample data (UI-04)', async () => {
    await open('/-/demo/acme/rocket/issues');
    expect(title()).toBe(`Issues · acme/rocket · ${SAMPLE_DATA_LABEL} · BuhTig`);
    await open('/-/demo/orgs/acme/people');
    expect(title()).toBe(`People · acme · ${SAMPLE_DATA_LABEL} · BuhTig`);
    await open('/-/demo/acme/rocket/pulse/review');
    expect(title()).toBe(`Year in review · acme/rocket · ${SAMPLE_DATA_LABEL} · BuhTig`);
    await open('/-/demo/acme/rocket/fingerprint');
    expect(title()).toBe(`Fingerprint · acme/rocket · ${SAMPLE_DATA_LABEL} · BuhTig`);
  });

  it('moves to the names as the sample spells them (FR-NAV-04)', async () => {
    await open('/-/demo/ACME/Rocket/issues');
    await vi.waitFor(() => expect(url()).toBe('/-/demo/acme/rocket/issues'));
    await open('/-/demo/orgs/Acme/Repositories?q=lang:rust');
    await vi.waitFor(() => expect(url()).toBe('/-/demo/orgs/acme/repositories?language=Rust'));
  });

  it('leads from dashboard to dashboard within the demo', async () => {
    await open('/-/demo/orgs/acme/repositories');
    const rows = [...page().querySelectorAll<HTMLAnchorElement>('main a[href^="/-/demo/acme/"]')];
    expect(rows.map((a) => a.getAttribute('href'))).toContain('/-/demo/acme/rocket');
    rows.find((a) => a.getAttribute('href') === '/-/demo/acme/rocket')!.click();
    await harness.fixture.whenStable();
    expect(url()).toBe('/-/demo/acme/rocket');
    expect(page().querySelector('h1 a')?.getAttribute('href')).toBe('/-/demo/acme/rocket');
    const tabs = [...page().querySelectorAll('nav[aria-label="Dashboard sections"] a')];
    expect(tabs.map((a) => a.getAttribute('href'))).toContain('/-/demo/acme/rocket/issues');
    await open('/-/demo/orgs/acme/people');
    const people = page().querySelectorAll('.people-grid .person');
    expect(people.length).toBe(24);
    expect(page().querySelectorAll('.people-grid a')).toHaveLength(0);
  });

  it('has no page of any name but the sample’s', async () => {
    for (const path of [
      '/-/demo/octo',
      '/-/demo/acme/nothing',
      '/-/demo/octo/rocket',
      '/-/demo/orgs/octo/people',
      '/-/demo/acme/rocket/nothing',
      '/-/demo/-/about',
    ]) {
      await open(path);
      expect([path, shown(), title()]).toEqual([path, 'app-not-found', TITLES.notFound]);
    }
  });

  describe('on every tab, for visitors and signed-in users alike', () => {
    const world = sampleWorld(NOW);
    const pages = [
      ...ORGANIZATION_TABS.map(({ tab }) => `/-/demo${organizationTabPath('acme', tab)}`),
      ...REPOSITORY_TABS.map(({ tab }) => `/-/demo${repositoryTabPath('acme/rocket', tab)}`),
      // A page that no tab shows, drawn in the browser alone (FR-FING-02).
      `/-/demo${repositoryTabPath('acme/rocket', 'fingerprint')}`,
      ...world.repositories.map(({ path }) => `/-/demo${path}`),
    ];

    /** Whether `href` stays in the demo, or leads to one of BuhTig's own pages. */
    const staysIn = (href: string) =>
      href.startsWith('#') ||
      (href.startsWith('/') &&
        !href.startsWith('//') &&
        (dashboardOf(href) === undefined || dashboardOf(href)!.startsWith('demo:')));

    for (const user of [null, MONA]) {
      for (const path of pages) {
        it(`links within the demo, shows no one's picture and offers no server action, at ${path} ${user ? 'signed in' : 'as a visitor'}`, async () => {
          await open(path, user);
          const html = page().closest('body')!;
          const hrefs = [...html.querySelectorAll('a[href]')].map((a) => a.getAttribute('href')!);
          expect(hrefs.filter((href) => !staysIn(href))).toEqual([]);
          // But for the signed-in user's own, in the header.
          const pictures = [...html.querySelectorAll('img[src]')].filter(
            (img) => !img.closest('app-account'),
          );
          expect(pictures).toEqual([]);
          expect(page().innerHTML).not.toMatch(/github\.com/i);
          // Labelled as sample data, above the head and in the breadcrumbs (FR-DEMO-04).
          expect(page().querySelector('.notice[role="note"]')).not.toBeNull();
          const crumb = page().querySelector<HTMLAnchorElement>('.crumbs a');
          expect([crumb?.textContent?.trim(), crumb?.getAttribute('href')]).toEqual([
            SAMPLE_DATA_LABEL,
            '/-/demo',
          ]);
          // Nothing that is GitHub's or the server's (FR-DEMO-05).
          for (const action of ['app-refresh', 'app-pin', 'app-share', 'app-compare-button']) {
            expect(page().querySelector(action)).toBeNull();
          }
          expect(page().textContent).not.toContain(OPEN_ON_GITHUB);
          const search = page().querySelector<HTMLInputElement>('header input');
          expect(search?.value).toBe('');
        });
      }
    }
  });
});
