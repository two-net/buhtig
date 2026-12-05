import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Router } from '@angular/router';
import { Clock } from '../format/clock';
import { exactTime, relativeTime } from '../format/format';
import { Commands } from '../keys/commands';
import { LOAD_PAGE } from '../preload/preload';
import { RoastOrToast } from '../roast/tone';
import { Playful } from '../surprise/playful';
import { HeadActions } from './head-actions';
import { SAMPLE_DATA } from './links';
import { OPEN_ON_GITHUB, UPDATED } from './messages';
import { Refresh } from './refresh';

@Component({
  imports: [HeadActions],
  template: `<app-head-actions
    [resource]="{ kind: 'repository', owner: 'Acme', repo: 'Widget' }"
    path="/Acme/Widget"
    [fetchedAt]="fetchedAt()"
    [roast]="roast()"
    (refreshed)="refreshed = refreshed + 1"
  />`,
})
class Host {
  readonly fetchedAt = signal<Date | undefined>(undefined);
  readonly roast = signal(false);
  refreshed = 0;
}

describe('HeadActions', () => {
  const now = new Date('2026-10-22T12:04:30Z').getTime();
  let fixture: ComponentFixture<Host>;
  let http: HttpTestingController;

  let loadPage: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    loadPage = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: Clock, useValue: { now: signal(now) } },
        { provide: LOAD_PAGE, useValue: loadPage },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
  });

  afterEach(() => {
    http.match('/-/api/session');
    http.verify();
  });

  const element = () => fixture.nativeElement as HTMLElement;
  const freshness = () => element().querySelector('.freshness')!;

  it('says when the data was fetched from GitHub, once it is known (FR-DATA-06)', async () => {
    expect(freshness().textContent?.trim()).toBe('');
    const fetchedAt = new Date('2026-10-22T12:00:00Z');
    fixture.componentInstance.fetchedAt.set(fetchedAt);
    await fixture.whenStable();
    const time = freshness().querySelector('time')!;
    expect(freshness().querySelector('span')?.firstChild?.textContent?.trim()).toBe(UPDATED);
    expect(time.getAttribute('datetime')).toBe(fetchedAt.toISOString());
    expect(time.querySelector('[role="tooltip"]')?.textContent).toBe(exactTime(fetchedAt));
    expect(time.textContent).toContain(relativeTime(fetchedAt, now));
  });

  it('links to the page on GitHub', () => {
    const link = element().querySelector('a.btn')!;
    expect([link.textContent?.trim(), link.getAttribute('href')]).toEqual([
      OPEN_ON_GITHUB,
      'https://github.com/Acme/Widget',
    ]);
  });

  it('offers the command palette its page on GitHub, which it opens in the tab (FR-KEY-02)', () => {
    const commands = TestBed.inject(Commands).list();
    expect(commands.map(({ id }) => id).sort()).toEqual(['copy-link', 'github']);
    const github = commands.find(({ id }) => id === 'github')!;
    expect([github.label, github.group, github.icon]).toEqual([
      OPEN_ON_GITHUB,
      'dashboard',
      'external',
    ]);
    github.run();
    expect(loadPage).toHaveBeenCalledWith('https://github.com/Acme/Widget');
  });

  it('offers to compare the resource with another, between Share and GitHub (FR-COMP-02)', () => {
    const actions = [...element().querySelectorAll('.actions > *')].map((action) =>
      action.tagName.toLowerCase(),
    );
    expect(actions.slice(-3)).toEqual(['app-share', 'app-compare-button', 'a']);
  });

  it('says when the dashboard was refreshed', () => {
    fixture.debugElement.query(By.directive(Refresh)).componentInstance.refreshed.emit();
    expect(fixture.componentInstance.refreshed).toBe(1);
  });

  describe('Roast or toast (FR-ROAST-01)', () => {
    afterEach(() => localStorage.clear());

    const toggle = () => element().querySelector<HTMLButtonElement>('app-roast-toggle button');

    it('is offered where asked for, only in playful mode, before GitHub', async () => {
      expect(toggle()).toBeNull();
      fixture.componentInstance.roast.set(true);
      await fixture.whenStable();
      expect(toggle()).toBeNull();
      TestBed.inject(Playful).set(true);
      await fixture.whenStable();
      expect(toggle()?.textContent?.trim()).toBe('Roast or toast');
      const actions = [...element().querySelectorAll('.actions > *')].map((action) =>
        action.tagName.toLowerCase(),
      );
      expect(actions.slice(-3)).toEqual(['app-compare-button', 'app-roast-toggle', 'a']);
      fixture.componentInstance.roast.set(false);
      await fixture.whenStable();
      expect(toggle()).toBeNull();
    });

    it('turns it on with Toast, and off again', async () => {
      const roast = TestBed.inject(RoastOrToast);
      TestBed.inject(Playful).set(true);
      fixture.componentInstance.roast.set(true);
      await fixture.whenStable();
      expect(toggle()?.getAttribute('aria-pressed')).toBe('false');
      toggle()!.click();
      await fixture.whenStable();
      expect([roast.tone(), toggle()?.getAttribute('aria-pressed')]).toEqual(['toast', 'true']);
      roast.set('roast');
      toggle()!.click();
      await fixture.whenStable();
      expect([roast.tone(), toggle()?.getAttribute('aria-pressed')]).toEqual([undefined, 'false']);
    });

    it("is on while a link's tone shows, and off takes it out of the URL (FR-ROAST-08)", async () => {
      const router = TestBed.inject(Router);
      router.resetConfig([{ path: '**', children: [] }]);
      TestBed.inject(Playful).set(true);
      fixture.componentInstance.roast.set(true);
      await router.navigateByUrl('/Acme/Widget?tone=roast');
      await fixture.whenStable();
      expect(toggle()?.getAttribute('aria-pressed')).toBe('true');
      toggle()!.click();
      await vi.waitFor(() => expect(router.url).toBe('/Acme/Widget'));
      await fixture.whenStable();
      expect(toggle()?.getAttribute('aria-pressed')).toBe('false');
      expect(TestBed.inject(RoastOrToast).tone()).toBeUndefined();
    });
  });

  describe('on sample data (FR-DEMO-05)', () => {
    beforeEach(async () => {
      fixture.destroy();
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          provideHttpClient(),
          provideHttpClientTesting(),
          { provide: Clock, useValue: { now: signal(now) } },
          { provide: SAMPLE_DATA, useValue: true },
        ],
      });
      http = TestBed.inject(HttpTestingController);
      fixture = TestBed.createComponent(Host);
      await fixture.whenStable();
    });

    afterEach(() => localStorage.clear());

    it("offers nothing that is GitHub's or the server's, and asks the server nothing", async () => {
      fixture.componentInstance.fetchedAt.set(new Date('2026-10-22T12:00:00Z'));
      await fixture.whenStable();
      expect(element().querySelector('.actions')!.children).toHaveLength(0);
      expect(element().textContent).not.toContain(OPEN_ON_GITHUB);
      expect(element().textContent).not.toContain(UPDATED);
      // Nor does the command palette (FR-KEY-02).
      expect(TestBed.inject(Commands).list()).toEqual([]);
    });

    it('still offers Roast or toast in playful mode', async () => {
      TestBed.inject(Playful).set(true);
      fixture.componentInstance.roast.set(true);
      await fixture.whenStable();
      const actions = [...element().querySelectorAll('.actions > *')].map((action) =>
        action.tagName.toLowerCase(),
      );
      expect(actions).toEqual(['app-roast-toggle']);
    });
  });
});
