import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { Resources } from '../dashboard/resources';
import { Clock } from '../format/clock';
import { weekStart } from '../streaks/streaks';
import { DemoResources } from './resources';
import { sampleWorld } from './world';

const NOW = Date.parse('2026-12-03T12:00:00Z');

describe('DemoResources (FR-DEMO-03)', () => {
  let resources: DemoResources;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        DemoResources,
        { provide: Clock, useValue: { now: signal(NOW) } },
      ],
    });
    resources = TestBed.inject(DemoResources);
  });

  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('has every member of Resources', () => {
    // Its own helpers that the dashboards cannot call.
    const unused = ['constructor', 'part', 'computed'];
    const members = Object.getOwnPropertyNames(Resources.prototype).filter(
      (name) => !unused.includes(name),
    );
    expect(members.length).toBeGreaterThan(20);
    for (const member of [...members, 'refreshes']) {
      expect(typeof (resources as unknown as Record<string, unknown>)[member]).toBe('function');
    }
  });

  it('answers from the world as of when it is made, asking the server for nothing', async () => {
    const world = sampleWorld(NOW);
    expect(await firstValueFrom(resources.organizationRepositories('ACME'))).toBe(
      world.repositories,
    );
    const activity = await firstValueFrom(resources.commitActivity('acme', 'Rocket'));
    expect(activity).toBe(world.repository('rocket')!.activity);
    expect(activity.weeks.at(-1)!.start.getTime()).toBe(weekStart(NOW));
    await Promise.all([
      firstValueFrom(resources.stats('acme', 'rocket')),
      firstValueFrom(resources.organizationStats('acme')),
      firstValueFrom(resources.organizationLanguages('acme')),
      firstValueFrom(resources.topRepositories('acme')),
      firstValueFrom(resources.lastPush('acme')),
      firstValueFrom(resources.createdPerYear('acme')),
      firstValueFrom(resources.members('acme')),
      firstValueFrom(resources.dependencySources('acme')),
      firstValueFrom(resources.repositoryDependencies('acme', 'rocket')),
      firstValueFrom(resources.dependencies('acme', 'rocket')),
      firstValueFrom(resources.repositoryAdvisories('acme', 'rocket')),
      firstValueFrom(resources.advisories('acme', 25)),
      firstValueFrom(resources.languages('acme', 'rocket')),
      firstValueFrom(resources.contributors('acme', 'rocket')),
      firstValueFrom(resources.issues('acme', 'rocket')),
      firstValueFrom(resources.commits('acme', 'rocket')),
      firstValueFrom(resources.releases('acme', 'rocket')),
      firstValueFrom(resources.highlights('acme', 'rocket')),
      firstValueFrom(resources.committers('acme', 'rocket')),
      firstValueFrom(resources.hours('acme', 'rocket')),
      firstValueFrom(resources.organizationHighlights('acme')),
      firstValueFrom(resources.refresh()),
      firstValueFrom(resources.accountType()),
      firstValueFrom(resources.userRepositories()),
    ]);
  });

  it('gives a row its commit activity without the days of the week, as the server does', async () => {
    const activity = await firstValueFrom(resources.organizationActivity('acme', 'rocket'));
    expect(activity.weekdays).toBeUndefined();
    expect(activity.total).toBe(sampleWorld(NOW).repository('rocket')!.activity.total);
  });

  it('reads the packages of the repositories that the server would, with flaws of their own', async () => {
    const { repositories, atOnce, of } = await firstValueFrom(resources.dependencySources('acme'));
    const names = repositories.map(({ name }) => name);
    expect(names[0]).toBe('rocket');
    // Archived, and a fork.
    expect(names).not.toContain('anvil');
    expect(names).not.toContain('yaml-stream');
    expect(of).toBe(sampleWorld(NOW).repositories.length);

    const known = await firstValueFrom(resources.advisories('acme', atOnce));
    expect(known.repositories).toEqual(names);
    expect(known.advisories.length).toBeGreaterThan(1);
    const used = await Promise.all(
      names.map((name) => firstValueFrom(resources.repositoryDependencies('acme', name))),
    );
    const packages = used.flatMap(({ packages }) => packages);
    expect(used.some(({ available }) => !available)).toBe(true);
    expect(new Set(packages.map(({ direct }) => direct))).toEqual(
      new Set([true, false, undefined]),
    );
    for (const { ecosystem, name, version, url } of known.advisories) {
      expect(packages).toContainEqual(
        expect.objectContaining({ ecosystem, name, version, checkable: true }),
      );
      expect(url).toBeUndefined();
    }
  });

  it('gives the canonical path of its organization and repositories', async () => {
    const organization = await firstValueFrom(
      resources.summary({ kind: 'organization', org: 'ACME' }),
    );
    expect(organization.path).toBe('/acme');
    expect(organization.organization?.displayName).toBe('Acme Corp');
    expect(organization.fetchedAt).toBeUndefined();
    const repository = await firstValueFrom(
      resources.summary({ kind: 'repository', owner: 'Acme', repo: 'ROCKET' }),
    );
    expect(repository.path).toBe('/acme/rocket');
    expect(repository.repository?.name).toBe('acme/rocket');
    expect(repository.notFound).toBe(false);
  });

  it('finds nothing else', async () => {
    expect(
      (await firstValueFrom(resources.summary({ kind: 'organization', org: 'other' }))).notFound,
    ).toBe(true);
    expect(
      (
        await firstValueFrom(
          resources.summary({ kind: 'repository', owner: 'acme', repo: 'nothing' }),
        )
      ).notFound,
    ).toBe(true);
    const failure = await firstValueFrom(resources.stats('other', 'rocket')).catch(
      (error: unknown) => error,
    );
    expect(failure).toBeInstanceOf(HttpErrorResponse);
    expect((failure as HttpErrorResponse).status).toBe(404);
  });

  it('is never refreshed', async () => {
    expect(resources.refreshes()).toBe(0);
    expect(await firstValueFrom(resources.refresh())).toEqual({ status: 'failed' });
    expect(resources.refreshes()).toBe(0);
  });
});
