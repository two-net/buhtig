import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, Signal, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { OrganizationData } from '../dashboard/data';
import { SHARE } from '../dashboard/messages';
import { Organization, OrganizationHighlights, OrganizationStats } from '../dashboard/resources';
import { Clock } from '../format/clock';
import { CARD_CHOICE } from '../milestones/messages';
import { ARCHETYPE_CARD } from '../personality/messages';
import { Load } from '../widget/load';
import { OrganizationHead } from './head';

/** Midday UTC on 6 December 2026. */
const NOW = Date.UTC(2026, 11, 6, 12);

const ACME: Organization = {
  login: 'acme',
  avatarUrl: undefined,
  displayName: 'Acme',
  description: undefined,
  location: undefined,
  website: undefined,
  createdAt: undefined,
  verified: false,
};

const STATS: OrganizationStats = {
  repositories: 42,
  private: 0,
  internal: 0,
  stars: 12_345,
  forks: 0,
  openIssuesAndPullRequests: 0,
  topLanguage: undefined,
  truncated: false,
};

@Component({
  imports: [OrganizationHead],
  template: `<app-organization-head [organization]="organization" [highlights]="highlights()" />`,
})
class Host {
  readonly organization = ACME;
  readonly highlights = signal(false);
}

describe('OrganizationHead, posting with Share (FR-SHARE-18)', () => {
  let fixture: ComponentFixture<Host>;
  let http: HttpTestingController;
  const stats = signal<Load<OrganizationStats>>({ status: 'loading' });
  const highlights = signal<Load<OrganizationHighlights>>({ status: 'loading' });
  /** How often the head asked the dashboard for its Highlights, which loads them if no tab has. */
  let askedHighlights = 0;

  beforeEach(async () => {
    stats.set({ status: 'ready', data: STATS });
    highlights.set({ status: 'loading' });
    askedHighlights = 0;
    const loader = <T>(state: Signal<Load<T>>) => ({ state, retry: () => {} });
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: Clock, useValue: { now: signal(NOW) } },
        {
          provide: OrganizationData,
          useValue: {
            login: signal('acme'),
            displayName: signal('Acme'),
            organization: signal(ACME),
            stats: () => loader(stats),
            members: () => loader(signal({ status: 'loading' })),
            repositories: () => loader(signal({ status: 'ready', data: [] })),
            highlights: () => {
              askedHighlights++;
              return loader(highlights);
            },
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
  });

  afterEach(() => {
    http.match('/-/api/session');
    http.match('/-/api/shortcuts');
    http.verify();
    localStorage.clear();
  });

  const element = () => fixture.nativeElement as HTMLElement;
  /** What Share posts, without its link, once it has opened. */
  const posted = () =>
    element().querySelector<HTMLInputElement>('input[id$="-post"]')?.value.replace(/ \S+$/, '');

  async function share(): Promise<void> {
    [...element().querySelectorAll<HTMLButtonElement>('button')]
      .find((button) => button.textContent?.trim() === SHARE)!
      .click();
    await fixture.whenStable();
  }

  it('posts its public repositories and their stars', async () => {
    await share();
    expect(posted()).toBe('acme: 42 public repositories, 12,345 stars');
    expect(askedHighlights).toBe(0);
  });

  it('posts no figure that may count the private or internal repositories a token user sees', async () => {
    stats.set({ status: 'ready', data: { ...STATS, private: 3 } });
    await share();
    expect(posted()).toBe('acme on BuhTig');
  });

  it('offers its archetype card of its public repositories alone (FR-SHARE-20)', async () => {
    const choices = () =>
      [...element().querySelectorAll(`[role="radiogroup"][aria-label="${CARD_CHOICE}"] label`)].map(
        (option) => option.textContent?.trim(),
      );
    await share();
    expect(choices()).toContain(ARCHETYPE_CARD);
    // Not where a token user also sees private ones, which the card does not count.
    stats.set({ status: 'ready', data: { ...STATS, private: 3 } });
    await fixture.whenStable();
    expect(choices()).toEqual([]);
    stats.set({ status: 'ready', data: { ...STATS, truncated: true } });
    await fixture.whenStable();
    expect(choices()).toEqual([]);
  });

  it('posts its Highlights on them, once Share has asked for them', async () => {
    fixture.componentInstance.highlights.set(true);
    await fixture.whenStable();
    expect(askedHighlights).toBe(0);
    await share();
    expect(askedHighlights).toBe(1);
    expect(posted()).toBe('acme: 42 public repositories, 12,345 stars');
    highlights.set({
      status: 'ready',
      data: { commits: 4321, compared: 25 } as OrganizationHighlights,
    });
    await fixture.whenStable();
    expect(posted()).toBe("acme's last 52 weeks: 4,321 commits across 25 repositories");
  });
});
