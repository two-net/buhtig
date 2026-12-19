import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { Subject } from 'rxjs';
import { RepositoryData } from '../dashboard/data';
import {
  Advisories,
  Dependency,
  DependencyFiles,
  RepositoryDependencies,
  Resources,
} from '../dashboard/resources';
import {
  CHECKING,
  COLUMNS,
  COULD_NOT_CHECK,
  NAMED,
  NO_DEPENDENCIES,
  NO_PACKAGES_IN_FILES,
  NO_REPORT,
  OF_FILES,
  OF_REPOSITORY,
  SIGN_IN_TO_READ_IT,
  fromFiles,
  lookedUp,
  lookingUp,
  missingFrom,
  noFiles,
  notDirect,
  showAll,
} from '../dependencies/messages';
import { Clock } from '../format/clock';
import { Load } from '../widget/load';
import { COMPUTING } from '../widget/messages';
import { RepositoryDependenciesTab } from './dependencies';

const dependency = (name: string, more: Partial<Dependency> = {}): Dependency => ({
  ecosystem: 'npm',
  name,
  version: '1.0.0',
  license: 'MIT',
  direct: true,
  checkable: true,
  ...more,
});

const PACKAGES = [
  dependency('lodash'),
  dependency('minimist', { direct: false }),
  dependency('react', { version: '^19', checkable: false }),
  dependency('serde', { ecosystem: 'cargo', direct: undefined }),
];

describe("A repository's Dependencies tab (FR-DEP-09)", () => {
  const report = signal<Load<RepositoryDependencies | undefined>>({ status: 'loading' });
  let checks: { name: string; answer: Subject<Advisories> }[];
  let fixture: ComponentFixture<RepositoryDependenciesTab>;

  beforeEach(async () => {
    report.set({ status: 'loading' });
    checks = [];
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: Clock, useValue: { now: signal(Date.parse('2026-12-19T12:00:00Z')) } },
        {
          provide: RepositoryData,
          useValue: {
            // As the URL has it, which need not be as GitHub spells it.
            name: signal('ACME/Widget'),
            dependencies: () => ({ state: report, retry: () => {} }),
          },
        },
        {
          provide: Resources,
          useValue: {
            repositoryAdvisories: (owner: string, repo: string) => {
              const answer = new Subject<Advisories>();
              checks.push({ name: `${owner}/${repo}`, answer });
              return answer;
            },
          },
        },
      ],
    });
    fixture = TestBed.createComponent(RepositoryDependenciesTab);
    await fixture.whenStable();
  });

  const element = () => fixture.nativeElement as HTMLElement;
  const text = (found: Element | null | undefined) =>
    found?.textContent?.replace(/\s+/g, ' ').trim();
  const tiles = () =>
    [...element().querySelectorAll('.stat')].map((tile) => text(tile.querySelector('.val')));
  const rows = () =>
    [...element().querySelectorAll('tbody tr')].map((row) => [...row.children].map(text));
  const status = () => text(element().querySelector('.progress'));
  const button = (label: string) =>
    [...element().querySelectorAll('button')].find((one) => text(one) === label);

  async function show(
    packages: Dependency[] | undefined,
    available = true,
    files?: DependencyFiles,
  ): Promise<void> {
    report.set({ status: 'ready', data: packages && { available, files, packages } });
    await fixture.whenStable();
  }

  async function check(found: Partial<Advisories> = {}): Promise<void> {
    const { answer } = checks.at(-1)!;
    answer.next({ repositories: ['widget'], advisories: [], unchecked: [], ...found });
    answer.complete();
    await fixture.whenStable();
  }

  it('lists its packages, then what is known of their vulnerabilities', async () => {
    expect(checks).toHaveLength(0);
    await show(PACKAGES);
    expect(checks.map(({ name }) => name)).toEqual(['ACME/Widget']);
    expect(status()).toBe(lookingUp(4));
    expect(tiles()).toEqual(['4', '2', '–', '–']);
    expect(element().textContent).toContain(notDirect(1, 1));
    expect(rows().map((row) => row[4])).toEqual([CHECKING, CHECKING, 'Not checked', CHECKING]);

    await check({
      advisories: [
        {
          ecosystem: 'npm',
          name: 'lodash',
          version: '1.0.0',
          id: 'GHSA-1',
          severity: 'high',
          summary: 'A flaw',
          url: 'https://github.com/advisories/GHSA-1',
          patched: '1.0.1',
        },
      ],
      unchecked: [{ ecosystem: 'cargo', name: 'serde', version: '1.0.0' }],
    });
    expect(status()).toBe(lookedUp(4, 1, 2));
    expect(tiles()).toEqual(['4', '2', '1', '2']);
    expect(rows()).toEqual([
      ['lodash npm', '1.0.0', 'MIT', 'Direct', 'High GHSA-1 A flaw Affects 1.0.0. Fixed in 1.0.1.'],
      ['minimist npm', '1.0.0', 'MIT', 'Indirect', 'None found'],
      ['react npm', '^19', 'MIT', 'Direct', 'Not checked'],
      ['serde Cargo', '1.0.0', 'MIT', 'Not stated', 'Not checked'],
    ]);
    // All are of the one repository.
    expect([...element().querySelectorAll('thead th')].map(text)).not.toContain(COLUMNS.usedBy);
  });

  it('takes nothing for checked that the server did not look up (FR-DEP-07)', async () => {
    await show([dependency('lodash')]);
    await check({ repositories: [] });
    expect(rows()[0][4]).toBe('Not checked');
    expect(tiles()).toEqual(['1', '1', '0', '1']);
  });

  it('says when GitHub tells of no dependency as direct', async () => {
    await show([dependency('serde', { ecosystem: 'cargo', direct: undefined })]);
    expect(tiles()[1]).toBe('–');
    expect(element().textContent).toContain(notDirect(0, 1));
  });

  it('asks a visitor to sign in when no one has read it (FR-DEP-04)', async () => {
    vi.spyOn(TestBed.inject(Router), 'url', 'get').mockReturnValue(
      '/acme/widget/network/dependencies',
    );
    await show(undefined);
    expect(element().textContent).toContain(SIGN_IN_TO_READ_IT);
    expect(element().querySelector('.sign-in a')?.getAttribute('href')).toBe(
      '/-/auth/sign-in?return_to=%2Facme%2Fwidget%2Fnetwork%2Fdependencies',
    );
    expect(element().querySelectorAll('app-widget')).toHaveLength(1);
    expect(checks).toHaveLength(0);
  });

  it('says why there is nothing to list, and waits while GitHub makes the report', async () => {
    report.set({ status: 'computing' });
    await fixture.whenStable();
    expect(element().textContent).toContain(COMPUTING);
    await show([], false);
    expect(element().textContent).toContain(NO_REPORT);
    await show([]);
    expect(element().textContent).toContain(NO_DEPENDENCIES);
    expect(checks).toHaveLength(0);
  });

  describe('without a report (FR-DEP-10)', () => {
    const files = (read: string[], unread: string[] = []): DependencyFiles => ({
      read,
      unread,
      unreadCount: unread.length,
      truncated: false,
    });

    it('lists what its own files name, and says which those are', async () => {
      const lock = files(['app/package-lock.json'], ['app/build.gradle']);
      await show(PACKAGES, true, lock);
      expect(rows()).toHaveLength(PACKAGES.length);
      expect(element().textContent).toContain(OF_FILES);
      expect(element().textContent).not.toContain(OF_REPOSITORY);
      expect(fromFiles(lock)).toContain('app/package-lock.json');
      expect(element().textContent).toContain(fromFiles(lock));
      expect(missingFrom(lock)).toContain('app/build.gradle');
      expect(element().textContent).toContain(missingFrom(lock));
      expect(element().querySelector('.about details')).toBeNull();
      expect(checks).toHaveLength(1);
    });

    it('counts files that are too many to name, and lists them when asked', async () => {
      const paths = Array.from({ length: NAMED + 1 }, (_, index) => `app${index}/App.csproj`);
      await show(PACKAGES, true, files(paths));
      const details = element().querySelector('.about details');
      expect(text(details?.querySelector('summary'))).toBe(showAll(paths.length));
      expect([...details!.querySelectorAll('li')].map(text)).toEqual(paths);
    });

    it('says why there is nothing to list', async () => {
      const unread = files([], ['pom.xml']);
      await show([], false, unread);
      expect(noFiles(unread)).toContain('pom.xml');
      expect(element().textContent).toContain(noFiles(unread));
      await show([], false, files([]));
      expect(element().textContent).toContain(noFiles(files([])));
      await show([], true, files(['package.json']));
      expect(element().textContent).toContain(NO_PACKAGES_IN_FILES);
    });
  });

  it('checks again after a failure, and anew once the dashboard is refreshed', async () => {
    await show([dependency('lodash')]);
    checks[0].answer.error(new HttpErrorResponse({ status: 502 }));
    await fixture.whenStable();
    expect(element().textContent).toContain(COULD_NOT_CHECK);
    expect(status()).toBe(lookedUp(1, undefined, 1));
    expect(tiles()).toEqual(['1', '1', '–', '1']);
    button('Try again')!.click();
    await fixture.whenStable();
    expect(checks).toHaveLength(2);
    await check();
    expect(element().textContent).not.toContain(COULD_NOT_CHECK);
    expect(rows()[0][4]).toBe('None found');

    report.set({ status: 'loading' });
    await fixture.whenStable();
    expect(element().querySelector('app-package-list')).toBeNull();
    await show([dependency('lodash', { version: '2.0.0' })]);
    expect(checks).toHaveLength(3);
    expect(rows()[0][4]).toBe(CHECKING);
  });

  it('saves its packages once they are looked up (FR-DEP-08)', async () => {
    const saved: string[] = [];
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:1');
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      saved.push(this.download);
    });
    try {
      await show(PACKAGES);
      expect(button('Download CSV')!.getAttribute('aria-disabled')).toBe('true');
      button('Download CSV')!.click();
      expect(saved).toEqual([]);
      await check();
      button('Download CSV')!.click();
      button('Download SPDX')!.click();
    } finally {
      click.mockRestore();
      create.mockRestore();
    }
    expect(saved).toEqual(['ACME-Widget-dependencies.csv', 'ACME-Widget-dependencies.spdx.json']);
  });
});
