import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Clock } from '../format/clock';
import { milestoneText } from '../milestones/messages';
import { milestoneOf } from './client';
import { ROCKET } from './testing';

/** 22 October 2026, at noon UTC. */
const NOW = Date.UTC(2026, 9, 22, 12);
import { MORE_ON_EXPLORE, PICKED_HERE, REPOSITORY_OF_THE_DAY } from './today-messages';
import { TodayRepository, TodayVariant } from './today';

@Component({
  imports: [TodayRepository],
  template: `<app-today [variant]="variant()" />`,
})
class Host {
  readonly variant = signal<TodayVariant>('hero');
}

/** The repository of the day, as the server answers it. */
const TODAY = {
  day: '2026-10-22',
  repository: ROCKET,
  reason: { kind: 'milestone', milestone: ROCKET.milestone },
};

describe('TodayRepository', () => {
  let fixture: ComponentFixture<Host>;
  let http: HttpTestingController;

  function create(variant: TodayVariant = 'hero'): void {
    fixture = TestBed.createComponent(Host);
    fixture.componentInstance.variant.set(variant);
    fixture.autoDetectChanges();
  }

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: Clock, useValue: { now: () => NOW } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    document.head.querySelector('meta[name="buhtig-access"]')?.remove();
  });

  const element = () => fixture.nativeElement as HTMLElement;
  const text = () => element().textContent!.replace(/\s+/g, ' ').trim();
  const links = () =>
    [...element().querySelectorAll('a')].map((link) => [
      link.textContent?.trim(),
      link.getAttribute('href'),
    ]);

  async function answer(body: object | null, status = 200): Promise<void> {
    http.expectOne('/-/api/explore/today').flush(body, { status, statusText: `${status}` });
    await fixture.whenStable();
  }

  it('holds its place while it loads, then shows the repository of the day and why (FR-EXPL-03, FR-EXPL-04)', async () => {
    create();
    await fixture.whenStable();
    const placeholder = element().querySelector('.today-skel')!;
    expect(placeholder.getAttribute('aria-hidden')).toBe('true');
    await answer(TODAY);
    expect(element().querySelector('.today-skel')).toBeNull();
    const section = element().querySelector('section')!;
    const heading = section.querySelector('h2')!;
    expect(heading.textContent?.trim()).toBe(REPOSITORY_OF_THE_DAY);
    expect(section.getAttribute('aria-labelledby')).toBe(heading.id);
    expect(text()).toContain(`${milestoneText(milestoneOf(ROCKET.milestone)!, NOW)}.`);
    expect(text()).toContain('Things');
    expect(text()).toContain('Rust');
    expect(text()).toContain('20 commits in 4 weeks');
    expect(text()).toContain(PICKED_HERE);
    expect(links()).toEqual([
      ['Acme/Rocket', '/Acme/Rocket'],
      [MORE_ON_EXPLORE, '/-/explore'],
    ]);
    // Drawn in HTML: the home page fetches no card (NFR-PERF-02).
    expect(element().querySelector('img[src*="/-/card/"]')).toBeNull();
  });

  it('beside the signed-in home page, is an aside card of fewer figures', async () => {
    create('aside');
    await answer(TODAY);
    const section = element().querySelector('section')!;
    expect(section.classList).toContain('aside-card');
    expect(text()).not.toContain('Things');
    expect(text()).not.toContain('commits in 4 weeks');
    expect(text()).toContain(`${milestoneText(milestoneOf(ROCKET.milestone)!, NOW)}.`);
  });

  it('shows nothing when there is none, or the server cannot say', async () => {
    create();
    await answer(null, 404);
    expect(element().children.length).toBe(1);
    expect(text()).toBe('');
    fixture.destroy();
    create();
    await answer(null, 503);
    expect(text()).toBe('');
    expect(element().querySelector('.today-skel')).toBeNull();
  });

  it('shows nothing of what the server does not say', async () => {
    create();
    await answer({ ...TODAY, repository: { ...ROCKET, name: 'https://example.com/a/b' } });
    expect(text()).toBe('');
  });

  it('asks a private instance for none (FR-EXPL-06)', async () => {
    const meta = document.createElement('meta');
    meta.name = 'buhtig-access';
    meta.content = 'private';
    document.head.append(meta);
    create();
    await fixture.whenStable();
    http.expectNone('/-/api/explore/today');
    expect(text()).toBe('');
    expect(element().querySelector('.today-skel')).toBeNull();
  });
});
