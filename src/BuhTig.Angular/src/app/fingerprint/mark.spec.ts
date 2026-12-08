import { Component, WritableSignal, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RepositoryData } from '../dashboard/data';
import { SAMPLE_DATA } from '../dashboard/links';
import { Repository } from '../dashboard/resources';
import { Clock } from '../format/clock';
import { RepositoryHead } from '../repository/head';
import { Load } from '../widget/load';
import { FingerprintMark } from './mark';

const DAY = 24 * 60 * 60 * 1000;
const START = Date.UTC(2025, 11, 7);

const REPOSITORY = {
  name: 'acme/rocket',
  ownerAvatarUrl: undefined,
  visibility: 'public',
  archived: false,
  template: false,
  fork: false,
  parent: undefined,
  topics: [],
  createdAt: undefined,
} as unknown as Repository;

const PARTS = ['stats', 'activity', 'languages', 'contributors', 'releases', 'heldHours'] as const;

const READY: Record<(typeof PARTS)[number], unknown> = {
  stats: { stars: 1, forks: 0 },
  activity: {
    weeks: Array.from({ length: 52 }, (_, index) => ({
      start: new Date(START + index * 7 * DAY),
      commits: index,
    })),
    total: 1326,
  },
  languages: { languages: [{ name: 'Rust', bytes: 1 }], other: 0, total: 1 },
  contributors: { contributors: [], tooLarge: false, count: 1 },
  releases: { releases: [], count: 0 },
  heldHours: undefined,
};

@Component({
  imports: [RepositoryHead],
  template: `<app-repository-head [repository]="repository()" [fingerprint]="fingerprint()" />`,
})
class Head {
  readonly repository = signal<Repository>(REPOSITORY);
  readonly fingerprint = signal(true);
}

describe('FingerprintMark (FR-FING-07)', () => {
  const repository = signal<Repository | undefined>(undefined);
  let states: Record<string, WritableSignal<Load<never>>>;
  let asked: string[];

  function configure(sample = false) {
    repository.set(undefined);
    asked = [];
    states = Object.fromEntries(
      PARTS.map((part) => [part, signal<Load<never>>({ status: 'loading' })]),
    );
    const loader = (part: string) => () => {
      asked.push(part);
      return { state: states[part] ?? signal({ status: 'empty' }), retry: () => {} };
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: SAMPLE_DATA, useValue: sample },
        { provide: Clock, useValue: { now: signal(START + 400 * DAY) } },
        {
          provide: RepositoryData,
          useValue: {
            name: signal('acme/rocket'),
            repository,
            ...Object.fromEntries(
              [...PARTS, 'hours', 'issues', 'highlights', 'committers', 'commits'].map((part) => [
                part,
                loader(part),
              ]),
            ),
          },
        },
      ],
    });
  }

  function settle() {
    repository.set(REPOSITORY);
    for (const part of PARTS) {
      states[part].set({ status: 'ready', data: READY[part] as never });
    }
  }

  it('holds its place, then leads to the fingerprint, saying whose it is, from what the Overview reads', async () => {
    configure();
    const fixture = TestBed.createComponent(FingerprintMark);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('.fp-mark.skel')).not.toBeNull();
    settle();
    await fixture.whenStable();
    const link = element.querySelector('a.fp-mark');
    expect(link?.getAttribute('href')).toBe('/acme/rocket/fingerprint');
    expect(link?.getAttribute('aria-label')).toBe('Fingerprint of acme/rocket');
    expect(link?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    // A ring for every four weeks, of one language.
    expect(link?.querySelectorAll('path')).toHaveLength(13);
    // It asks GitHub for nothing more: its punch card only as the cache holds it.
    expect(asked).toContain('heldHours');
    expect(asked).not.toContain('hours');
  });

  it("leads to the demo's page on sample data, and is gone once every part has failed", async () => {
    configure(true);
    const fixture = TestBed.createComponent(FingerprintMark);
    const element = fixture.nativeElement as HTMLElement;
    settle();
    await fixture.whenStable();
    expect(element.querySelector('a')?.getAttribute('href')).toBe(
      '/-/demo/acme/rocket/fingerprint',
    );
    for (const part of PARTS) {
      states[part].set({ status: 'error', failure: 'github' });
    }
    await fixture.whenStable();
    expect(element.querySelector('.fp-mark')).toBeNull();
  });

  it("is in a public repository's head on the Overview alone", async () => {
    configure();
    settle();
    const fixture = TestBed.createComponent(Head);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('.title app-fingerprint-mark a')).not.toBeNull();
    fixture.componentInstance.repository.set({ ...REPOSITORY, visibility: 'private' });
    await fixture.whenStable();
    expect(element.querySelector('app-fingerprint-mark')).toBeNull();
    fixture.componentInstance.repository.set(REPOSITORY);
    fixture.componentInstance.fingerprint.set(false);
    await fixture.whenStable();
    expect(element.querySelector('app-fingerprint-mark')).toBeNull();
  });
});
