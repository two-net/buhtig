import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, Signal, signal } from '@angular/core';
import { ComponentFixture, DeferBlockState, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RepositoryData } from '../dashboard/data';
import { OPEN_ON_GITHUB, SHARE } from '../dashboard/messages';
import { CommitActivity, Highlights, Repository, Stats } from '../dashboard/resources';
import { Clock } from '../format/clock';
import { CARD_CHOICE } from '../milestones/messages';
import { ARCHETYPE_CARD } from '../personality/messages';
import { Resource } from '../search/parse';
import { Playful } from '../surprise/playful';
import { Load } from '../widget/load';
import { RepositoryHead } from './head';

/** Midday UTC on 6 December 2026. */
const NOW = Date.UTC(2026, 11, 6, 12);

@Component({
  imports: [RepositoryHead],
  template: `<app-repository-head
    [repository]="repository()"
    [asked]="asked()"
    [fetchedAt]="fetchedAt()"
    [highlights]="highlights()"
    (refreshed)="refreshed = refreshed + 1"
  />`,
})
class Host {
  readonly repository = signal<Repository>(WIDGET);
  readonly asked = signal<Resource | undefined>(undefined);
  readonly fetchedAt = signal<Date | undefined>(undefined);
  readonly highlights = signal(false);
  refreshed = 0;
}

/** A repository of which GitHub says all that the head shows. */
const WIDGET: Repository = {
  name: 'Acme/Widget',
  ownerAvatarUrl: 'https://avatars.githubusercontent.com/u/1?v=4',
  description: 'Widgets for everyone',
  visibility: 'public',
  archived: true,
  template: true,
  fork: true,
  parent: 'Upstream/Widget',
  topics: [],
  license: undefined,
  defaultBranch: undefined,
  homepage: undefined,
  createdAt: undefined,
  pushedAt: undefined,
};

describe('RepositoryHead', () => {
  let fixture: ComponentFixture<Host>;
  let http: HttpTestingController;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: Clock, useValue: { now: signal(NOW) } },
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
  const labels = () =>
    [...element().querySelectorAll('.title .label')].map((label) => label.textContent?.trim());
  const forked = () => element().querySelector('.forked');

  async function show(repository: Partial<Repository>): Promise<void> {
    fixture.componentInstance.repository.set({ ...WIDGET, ...repository });
    await fixture.whenStable();
  }

  it("heads with the owner's avatar, and the repository's name linking to its dashboard (FR-REPO-01)", () => {
    expect(element().querySelector('.title img')?.getAttribute('src')).toBe(WIDGET.ownerAvatarUrl);
    const name = element().querySelector('h1 a')!;
    expect([name.textContent, name.getAttribute('href')]).toEqual(['Widget', '/Acme/Widget']);
  });

  it("draws an avatar from the owner's name when GitHub gives none", async () => {
    await show({ ownerAvatarUrl: undefined });
    expect(element().querySelector('.title img')).toBeNull();
    expect(element().querySelector('.title svg.av')).not.toBeNull();
  });

  it('marks its visibility, and whether it is archived or a template', async () => {
    expect(labels()).toEqual(['Public', 'Archived', 'Template']);
    await show({ visibility: 'private', archived: false, template: false });
    expect(labels()).toEqual(['Private']);
    await show({ visibility: 'internal', archived: false, template: false });
    expect(labels()).toEqual(['Internal']);
  });

  it("says what a fork was forked from, linking to the parent's dashboard", async () => {
    expect(forked()?.textContent?.replace(/\s+/g, ' ').trim()).toBe('Forked from Upstream/Widget');
    expect(forked()?.querySelector('a')?.getAttribute('href')).toBe('/Upstream/Widget');
    // GitHub did not say which.
    await show({ parent: undefined });
    expect(forked()?.textContent?.trim()).toBe('Fork');
    expect(forked()?.querySelector('a')).toBeNull();
    await show({ fork: false, parent: undefined });
    expect(forked()).toBeNull();
  });

  it('links to its page on GitHub, and refreshes it as GitHub spells it (FR-DATA-07)', async () => {
    const link = [...element().querySelectorAll('a.btn')].find(
      (action) => action.textContent?.trim() === OPEN_ON_GITHUB,
    );
    expect(link?.getAttribute('href')).toBe('https://github.com/Acme/Widget');

    http.expectOne('/-/api/session').flush({
      user: { login: 'mona', name: null, avatar_url: 'https://example.com/mona.png' },
      token: null,
    });
    await fixture.whenStable();
    element().querySelector<HTMLButtonElement>('app-refresh button')!.click();
    http
      .expectOne({ method: 'POST', url: '/-/api/repositories/Acme/Widget/refresh' })
      .flush(null, { status: 204, statusText: 'No Content' });
    expect(fixture.componentInstance.refreshed).toBe(1);
  });

  it('says when its data was fetched', async () => {
    expect(element().querySelector('app-head-actions time')).toBeNull();
    fixture.componentInstance.fetchedAt.set(new Date('2026-10-22T12:00:00Z'));
    await fixture.whenStable();
    expect(element().querySelector('app-head-actions time')?.getAttribute('datetime')).toBe(
      '2026-10-22T12:00:00.000Z',
    );
  });

  /** The card that Share offers, once opened, if it offers one. */
  async function card(): Promise<string | null | undefined> {
    const share = [...element().querySelectorAll<HTMLButtonElement>('button')].find(
      (button) => button.textContent?.trim() === SHARE,
    );
    share!.click();
    await fixture.whenStable();
    return element().querySelector('.share-card img')?.getAttribute('src');
  }

  it('offers its summary card to share, where the dashboard asked for it (FR-SHARE-06)', async () => {
    fixture.componentInstance.asked.set({ kind: 'repository', owner: 'acme', repo: 'widget' });
    await fixture.whenStable();
    expect(await card()).toBe('/-/card/acme/widget?theme=light');
  });

  it('offers the card of its Highlights on them, where the dashboard asked for it (FR-SHARE-16)', async () => {
    fixture.componentInstance.asked.set({ kind: 'repository', owner: 'acme', repo: 'widget' });
    fixture.componentInstance.highlights.set(true);
    await fixture.whenStable();
    expect(await card()).toBe('/-/card/acme/widget/pulse?theme=light');
  });

  it('offers no summary card of a private repository (FR-SHARE-03)', async () => {
    await show({ visibility: 'private' });
    expect(await card()).toBeUndefined();
  });

  it("offers no card of a private repository's Highlights either (FR-SHARE-16)", async () => {
    fixture.componentInstance.highlights.set(true);
    await show({ visibility: 'private' });
    expect(await card()).toBeUndefined();
  });

  describe('on its anniversary (FR-PLAY-04)', () => {
    /** The party hat over the avatar, once it has loaded, if it wears one. */
    async function hat(): Promise<Element | null> {
      for (const block of await fixture.getDeferBlocks()) {
        await block.render(DeferBlockState.Complete);
      }
      return element().querySelector('.party-at app-season');
    }

    it('wears a party hat over the avatar in playful mode, for the eye alone', async () => {
      TestBed.inject(Playful).set(true);
      await show({ createdAt: new Date('2016-12-06T21:00:00Z') });
      const decoration = await hat();
      expect(decoration?.querySelector('svg.hat')).not.toBeNull();
      expect(decoration?.getAttribute('aria-hidden')).toBe('true');
      // Its name reads as it always does.
      expect(element().querySelector('h1')?.textContent?.trim()).toBe('Widget');
    });

    it('wears none out of playful mode, nor on other days', async () => {
      await show({ createdAt: new Date('2016-12-06T21:00:00Z') });
      expect(await hat()).toBeNull();
      TestBed.inject(Playful).set(true);
      await show({ createdAt: new Date('2016-12-05T21:00:00Z') });
      expect(await hat()).toBeNull();
      // Nor on the day it was created.
      await show({ createdAt: new Date('2026-12-06T01:00:00Z') });
      expect(await hat()).toBeNull();
    });
  });
});

describe('RepositoryHead, posting with Share (FR-SHARE-18)', () => {
  let fixture: ComponentFixture<Host>;
  let http: HttpTestingController;
  const stats = signal<Load<Stats>>({ status: 'loading' });
  const activity = signal<Load<CommitActivity>>({ status: 'loading' });
  const highlights = signal<Load<Highlights>>({ status: 'loading' });
  /** What its personality reads besides. */
  const issues = signal<Load<never>>({ status: 'loading' });
  /** How often the head asked the dashboard for each part, which loads it if no tab has. */
  const asked = { activity: 0, highlights: 0 };

  beforeEach(async () => {
    stats.set({ status: 'ready', data: { ...STATS, stars: 1234 } });
    activity.set({ status: 'loading' });
    highlights.set({ status: 'loading' });
    issues.set({ status: 'loading' });
    Object.assign(asked, { activity: 0, highlights: 0 });
    const loader = <T>(state: Signal<Load<T>>) => ({ state, retry: () => {} });
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: Clock, useValue: { now: signal(NOW) } },
        {
          provide: RepositoryData,
          useValue: {
            repository: signal(WIDGET),
            stats: () => loader(stats),
            contributors: () => loader(signal({ status: 'empty' })),
            releases: () => loader(signal({ status: 'empty' })),
            languages: () => loader(signal({ status: 'empty' })),
            issues: () => loader(issues),
            heldHours: () => loader(signal({ status: 'ready', data: undefined })),
            activity: () => {
              asked.activity++;
              return loader(activity);
            },
            highlights: () => {
              asked.highlights++;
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
  /** What Share posts, without its link, once it has opened, if it posts anything. */
  const posted = () =>
    element().querySelector<HTMLInputElement>('input[id$="-post"]')?.value.replace(/ \S+$/, '');

  async function share(): Promise<void> {
    [...element().querySelectorAll<HTMLButtonElement>('button')]
      .find((button) => button.textContent?.trim() === SHARE)!
      .click();
    await fixture.whenStable();
  }

  it('posts its stars, then its commits too once Share has asked for them', async () => {
    expect(asked.activity).toBe(0);
    await share();
    expect(asked.activity).toBe(1);
    expect(posted()).toBe('Acme/Widget: 1,234 stars');
    activity.set({ status: 'ready', data: { weeks: [], total: 567 } });
    await fixture.whenStable();
    expect(posted()).toBe('Acme/Widget: 1,234 stars, 567 commits in the last 52 weeks');
  });

  it('posts its Highlights on them', async () => {
    fixture.componentInstance.highlights.set(true);
    await fixture.whenStable();
    expect(asked.highlights).toBe(0);
    await share();
    expect(asked.highlights).toBe(1);
    // Its stars, until the Highlights have loaded.
    expect(posted()).toBe('Acme/Widget: 1,234 stars');
    highlights.set({ status: 'ready', data: { commits: 567, activeWeeks: 40 } as Highlights });
    await fixture.whenStable();
    expect(posted()).toBe("Acme/Widget's last 52 weeks: 567 commits, in 40 of 52 weeks");
  });

  it('offers its archetype card once all that its personality reads has settled (FR-SHARE-20)', async () => {
    const choices = () =>
      [...element().querySelectorAll(`[role="radiogroup"][aria-label="${CARD_CHOICE}"] label`)].map(
        (option) => option.textContent?.trim(),
      );
    await share();
    // Its personality reads its commit activity, as the line does, and asks for it once.
    expect(asked).toEqual({ activity: 1, highlights: 1 });
    expect(choices()).toEqual([]);
    activity.set({ status: 'ready', data: { weeks: [], total: 567 } });
    highlights.set({ status: 'error', failure: 'github' });
    await fixture.whenStable();
    expect(choices()).toEqual([]);
    issues.set({ status: 'error', failure: 'github' });
    await fixture.whenStable();
    expect(choices()).toContain(ARCHETYPE_CARD);
  });

  it('posts nothing of a private repository, nor asks for what it would tell', async () => {
    fixture.componentInstance.repository.set({ ...WIDGET, visibility: 'private' });
    await fixture.whenStable();
    await share();
    expect(posted()).toBeUndefined();
    expect(asked).toEqual({ activity: 0, highlights: 0 });
  });
});

const STATS: Stats = {
  stars: 0,
  forks: 0,
  watchers: 0,
  openIssues: 0,
  openPullRequests: 0,
  latestRelease: undefined,
};
