import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { Subject } from 'rxjs';
import { OrganizationData } from '../dashboard/data';
import {
  Advisories,
  Dependency,
  DependencySources,
  RepositoryDependencies,
  Resources,
} from '../dashboard/resources';
import { Clock } from '../format/clock';
import { Computing, Load } from '../widget/load';
import { COMPUTING } from '../widget/messages';
import { OrganizationDependenciesTab } from './dependencies';
import {
  ABOUT_CHECKS,
  CHECKING,
  COULD_NOT_CHECK,
  NAMED,
  NOT_STATED,
  NO_MATCH,
  NO_PACKAGES,
  NO_SOURCES,
  couldNotRead,
  coverage,
  noReport,
  partlyRead,
  read,
  readFromFiles,
  readMore,
  reading,
  showAll,
  shownOf,
  signInToRead,
  truncated,
  waiting,
} from '../dependencies/messages';

const sourcesOf = (count: number, more: Partial<DependencySources> = {}): DependencySources => ({
  repositories: Array.from({ length: count }, (_, index) => ({
    name: `repo${index + 1}`,
    path: `/acme/repo${index + 1}`,
    visibility: 'public',
  })),
  atOnce: 2,
  of: count + 4,
  truncated: false,
  ...more,
});

const dependency = (name: string, version = '1.0.0', more: Partial<Dependency> = {}) => ({
  ecosystem: 'npm',
  name,
  version,
  license: 'MIT',
  direct: true,
  checkable: true,
  ...more,
});

const packages = (...packages: Dependency[]): RepositoryDependencies => ({
  available: true,
  packages,
});

describe("An organization's Dependencies tab", () => {
  const sources = signal<Load<DependencySources>>({ status: 'loading' });
  /** What was asked for and not answered yet, by repository, and of advisories. */
  let reads: Map<string, Subject<RepositoryDependencies | undefined>>;
  let checks: { repositories: number; answer: Subject<Advisories> }[];
  let fixture: ComponentFixture<OrganizationDependenciesTab>;

  beforeEach(async () => {
    // jsdom has none.
    Element.prototype.scrollIntoView = vi.fn();
    sources.set({ status: 'loading' });
    reads = new Map();
    checks = [];
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: Clock, useValue: { now: signal(Date.parse('2026-12-19T12:00:00Z')) } },
        {
          provide: OrganizationData,
          useValue: {
            login: signal('acme'),
            displayName: signal('Acme'),
            dependencies: () => ({ state: sources, retry: () => {} }),
          },
        },
        {
          provide: Resources,
          useValue: {
            repositoryDependencies: (org: string, repo: string) => {
              expect(org).toBe('acme');
              const answer = new Subject<RepositoryDependencies | undefined>();
              reads.set(repo, answer);
              return answer;
            },
            advisories: (_: string, repositories: number) => {
              const answer = new Subject<Advisories>();
              checks.push({ repositories, answer });
              return answer;
            },
          },
        },
      ],
    });
    fixture = TestBed.createComponent(OrganizationDependenciesTab);
    await fixture.whenStable();
  });

  const element = () => fixture.nativeElement as HTMLElement;
  const text = (found: Element | null | undefined) =>
    found?.textContent?.replace(/\s+/g, ' ').trim();
  const tiles = () =>
    [...element().querySelectorAll('.stat')].map((tile) => text(tile.querySelector('.val')));
  const rows = () =>
    [...element().querySelectorAll('tbody tr')].map((row) => [...row.children].map(text));
  const names = () => [...element().querySelectorAll('.name')].map(text);
  const button = (label: string) =>
    [...element().querySelectorAll('button')].find((one) => text(one) === label);
  const progress = () => text(element().querySelector('.progress'));

  async function start(found: DependencySources): Promise<void> {
    sources.set({ status: 'ready', data: found });
    await fixture.whenStable();
  }

  async function answer(
    repo: string,
    found: RepositoryDependencies | undefined | HttpErrorResponse,
  ): Promise<void> {
    const asked = reads.get(repo)!;
    reads.delete(repo);
    if (found instanceof HttpErrorResponse) {
      asked.error(found);
    } else {
      asked.next(found);
      asked.complete();
    }
    await fixture.whenStable();
  }

  async function check(found: Partial<Advisories> = {}, count = 2): Promise<void> {
    const { answer } = checks.at(-1)!;
    answer.next({
      repositories: Array.from({ length: count }, (_, index) => `repo${index + 1}`),
      advisories: [],
      unchecked: [],
      ...found,
    });
    answer.complete();
    await fixture.whenStable();
  }

  it('fills in as each repository is read, then checks them all at once', async () => {
    await start(sourcesOf(2));
    expect([...reads.keys()]).toEqual(['repo1', 'repo2']);
    expect(progress()).toBe(reading(0, 2));
    expect(element().querySelector('[role="status"]')?.textContent).toBe('');

    await answer('repo2', packages(dependency('lodash')));
    expect(names()).toEqual(['lodash']);
    expect(progress()).toBe(reading(1, 2));
    expect(rows()[0][4]).toBe(CHECKING);
    expect(checks).toHaveLength(0);

    await answer(
      'repo1',
      packages(dependency('lodash'), dependency('react', '^19', { checkable: false })),
    );
    expect(checks.map(({ repositories }) => repositories)).toEqual([2]);
    expect(progress()).toBe(read(2, 2));
    expect(tiles()).toEqual(['2', '2', '–', '–']);
    expect(rows()[0][4]).toBe(CHECKING);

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
    });
    expect(tiles()).toEqual(['2', '2', '1', '1']);
    expect(rows()).toEqual([
      [
        'lodash npm',
        '1.0.0',
        'MIT',
        'Direct',
        'High GHSA-1 A flaw Affects 1.0.0. Fixed in 1.0.1.',
        'repo1repo2',
      ],
      ['react npm', '^19', 'MIT', 'Direct', 'Not checked', 'repo1'],
    ]);
    const link = element().querySelector('.flaws a');
    expect(link?.getAttribute('href')).toBe('https://github.com/advisories/GHSA-1');
    expect(element().textContent).toContain(ABOUT_CHECKS);
  });

  it('says which repositories it covers, and reads more when asked (FR-DEP-01)', async () => {
    await start(sourcesOf(3, { truncated: true }));
    expect(element().querySelector('.w-sub')?.textContent).toBe(coverage(2, 3, 7));
    expect(element().textContent).toContain(truncated('Acme'));
    // Not while it still reads.
    const more = button(readMore(1))!;
    expect(more.getAttribute('aria-disabled')).toBe('true');
    more.click();
    expect(reads.size).toBe(2);

    await answer('repo1', packages(dependency('a')));
    await answer('repo2', packages(dependency('b')));
    await check();
    expect(rows().map((row) => row[4])).toEqual(['None found', 'None found']);
    button(readMore(1))!.click();
    await fixture.whenStable();
    expect([...reads.keys()]).toEqual(['repo3']);
    expect(button(readMore(1))).toBeUndefined();
    expect(
      document.activeElement === element().querySelector('.progress') || !element().isConnected,
    ).toBe(true);
    expect(element().querySelector('.w-sub')?.textContent).toBe(coverage(3, 3, 7));

    // What was found stays, and what is new is not taken for checked.
    await answer('repo3', packages(dependency('c')));
    expect(rows().map((row) => [row[0], row[4]])).toEqual([
      ['a npm', 'None found'],
      ['b npm', 'None found'],
      ['c npm', CHECKING],
    ]);
    expect(checks.at(-1)!.repositories).toBe(3);
    await check({}, 3);
    expect(rows()[2][4]).toBe('None found');
  });

  it('asks a visitor to sign in for what no one has read (FR-DEP-04)', async () => {
    vi.spyOn(TestBed.inject(Router), 'url', 'get').mockReturnValue(
      '/orgs/acme/insights/dependencies',
    );
    await start(sourcesOf(2));
    await answer('repo1', undefined);
    await answer('repo2', undefined);
    expect(element().textContent).toContain(signInToRead(2));
    expect(element().querySelector('.sign-in a')?.getAttribute('href')).toBe(
      '/-/auth/sign-in?return_to=%2Forgs%2Facme%2Finsights%2Fdependencies',
    );
    expect(element().textContent).toContain(NO_PACKAGES);
    expect(checks).toHaveLength(0);
    expect(tiles()).toEqual(['0', '0', '–', '0']);
  });

  it('tells of repositories without a report, and tries those that failed again', async () => {
    await start(sourcesOf(2));
    await answer('repo1', { available: false, packages: [] });
    await answer('repo2', new HttpErrorResponse({ status: 502 }));
    expect(element().textContent).toContain(noReport(['repo1']));
    expect(element().textContent).toContain(couldNotRead(['repo2']));
    button('Try again')!.click();
    await fixture.whenStable();
    expect([...reads.keys()]).toEqual(['repo2']);
    await answer('repo2', packages(dependency('a')));
    expect(element().textContent).not.toContain(couldNotRead(['repo2']));
    expect(names()).toEqual(['a']);
    expect(checks).toHaveLength(1);
  });

  it('names repositories read from their own files, without a report (FR-DEP-10)', async () => {
    await start(sourcesOf(3, { atOnce: 3 }));
    const files = { read: ['Cargo.lock'], unread: [], unreadCount: 0, truncated: false };
    await answer('repo1', packages(dependency('a')));
    await answer('repo2', { ...packages(dependency('b')), files });
    await answer('repo3', {
      ...packages(dependency('c')),
      files: { ...files, unread: ['pom.xml'], unreadCount: 1 },
    });
    expect(names()).toEqual(['a', 'b', 'c']);
    expect(element().textContent).toContain(readFromFiles(['repo2', 'repo3']));
    expect(element().textContent).toContain(partlyRead(['repo3']));
    expect(checks).toHaveLength(1);
  });

  it('never takes packages for checked when the check failed, and checks again', async () => {
    await start(sourcesOf(1));
    await answer('repo1', packages(dependency('a')));
    checks[0].answer.error(new HttpErrorResponse({ status: 502 }));
    await fixture.whenStable();
    expect(element().textContent).toContain(COULD_NOT_CHECK);
    expect(rows()[0][4]).toBe('Not checked');
    expect(tiles()).toEqual(['1', '1', '–', '1']);
    button('Try again')!.click();
    await fixture.whenStable();
    expect(checks).toHaveLength(2);
    await check({}, 1);
    expect(element().textContent).not.toContain(COULD_NOT_CHECK);
    expect(rows()[0][4]).toBe('None found');
  });

  it('waits while GitHub makes a report (FR-REPO-10)', async () => {
    await start(sourcesOf(1));
    reads.get('repo1')!.error(new Computing());
    await fixture.whenStable();
    expect(element().textContent).toContain(COMPUTING);
    expect(progress()).toBe(reading(0, 1));
    expect(checks).toHaveLength(0);
  });

  it('says that the rest wait while GitHub makes no more reports (FR-DEP-02)', async () => {
    await start(sourcesOf(2));
    reads.get('repo2')!.error(new Computing(60_000));
    await answer('repo1', packages(dependency('a')));
    expect(progress()).toBe(waiting(1, 2));
    expect(element().querySelector('.notice.warn')).toBeNull();
    expect(checks).toHaveLength(0);
  });

  it('counts repositories that are too many to name, and lists them when asked', async () => {
    const count = NAMED + 1;
    await start(sourcesOf(2 * count, { atOnce: 2 * count }));
    const all = Array.from({ length: 2 * count }, (_, index) => `repo${index + 1}`);
    const [missing, failed] = [all.slice(0, count), all.slice(count)];
    for (const repo of missing) {
      await answer(repo, { available: false, packages: [] });
    }
    for (const repo of failed) {
      await answer(repo, new HttpErrorResponse({ status: 502 }));
    }
    const said = [...element().querySelectorAll('.about details')].map((details) => ({
      sentence: text(details.parentElement?.querySelector('p')),
      summary: text(details.querySelector('summary')),
      names: [...details.querySelectorAll('li')].map(text),
    }));
    expect(said).toEqual([
      { sentence: couldNotRead(failed), summary: showAll(count), names: failed },
      { sentence: noReport(missing), summary: showAll(count), names: missing },
    ]);
    expect(said[0].sentence).toContain(`${count} repositories`);
  });

  it('starts anew when the dashboard is refreshed, and leaves what it was reading', async () => {
    await start(sourcesOf(2));
    const before = reads.get('repo1')!;
    await answer('repo2', packages(dependency('old')));
    sources.set({ status: 'loading' });
    await fixture.whenStable();
    await start(sourcesOf(2));
    before.next(packages(dependency('late')));
    await fixture.whenStable();
    expect(names()).toEqual([]);
    expect(progress()).toBe(reading(0, 2));
  });

  it('says when there is nothing to read', async () => {
    await start(sourcesOf(0));
    expect(element().textContent).toContain(NO_SOURCES);
    expect(element().querySelectorAll('app-widget')).toHaveLength(1);
  });

  describe('once all is read', () => {
    beforeEach(async () => {
      await start(sourcesOf(1));
      const many = Array.from({ length: 30 }, (_, index) =>
        dependency(`p${String(index).padStart(2, '0')}`),
      );
      await answer(
        'repo1',
        packages(
          ...many,
          dependency('serde', '1.0.0', {
            ecosystem: 'cargo',
            license: undefined,
            direct: undefined,
          }),
        ),
      );
      await check({}, 1);
    });

    const status = () => text(element().querySelector('[aria-live="polite"]'));

    async function choose(label: string, value: string): Promise<void> {
      const select = element().querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!;
      select.value = value;
      select.dispatchEvent(new Event('change'));
      await fixture.whenStable();
    }

    it('shows 25 packages to a page, and filters them from the first page', async () => {
      expect(rows()).toHaveLength(25);
      expect(status()).toBe(shownOf(31, 1, 2));
      button('Next')!.click();
      await fixture.whenStable();
      expect(rows()).toHaveLength(6);
      expect(status()).toBe(shownOf(31, 2, 2));

      const search = element().querySelector<HTMLInputElement>('input[type="search"]')!;
      search.value = 'p0';
      search.dispatchEvent(new Event('input'));
      await fixture.whenStable();
      expect(status()).toBe(shownOf(10, 1, 1));
      await choose('Ecosystem', 'cargo');
      expect(text(element().querySelector('.empty-note'))).toBe(NO_MATCH);
      search.value = '';
      search.dispatchEvent(new Event('input'));
      await fixture.whenStable();
      expect(rows()).toEqual([
        ['serde Cargo', '1.0.0', NOT_STATED, NOT_STATED, 'None found', 'repo1'],
      ]);
      const [direct] = element().querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
      direct.click();
      await fixture.whenStable();
      expect(rows()).toEqual([]);
    });

    it('saves all that was read, whatever the filters (FR-DEP-08)', async () => {
      const saved: { name: string; blob: Blob }[] = [];
      let last: Blob | undefined;
      const create = vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
        last = blob as Blob;
        return 'blob:1';
      });
      const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
        this: HTMLAnchorElement,
      ) {
        saved.push({ name: this.download, blob: last! });
      });
      try {
        await choose('Ecosystem', 'cargo');
        button('Download CSV')!.click();
        button('Download SPDX')!.click();
      } finally {
        click.mockRestore();
        create.mockRestore();
      }
      expect(saved.map(({ name }) => name)).toEqual([
        'acme-dependencies-1-of-1-repositories.csv',
        'acme-dependencies-1-of-1-repositories.spdx.json',
      ]);
      const csv = await saved[0].blob.text();
      expect(csv.trim().split('\r\n')).toHaveLength(32);
      expect(JSON.parse(await saved[1].blob.text()).packages).toHaveLength(32);
    });
  });
});
