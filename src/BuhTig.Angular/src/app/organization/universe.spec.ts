import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { OrganizationData } from '../dashboard/data';
import { ListedRepository } from '../dashboard/resources';
import { Load } from '../widget/load';
import { OrganizationUniverseTab } from './universe';
import { buildUniverseCity, universeTable } from './universe-layout';

function repo(overrides: Partial<ListedRepository> & { name: string }): ListedRepository {
  return {
    path: `/acme/${overrides.name}`,
    description: undefined,
    language: 'Rust',
    stars: 10,
    forks: 1,
    openIssuesAndPullRequests: 0,
    pushedAt: new Date('2026-11-01'),
    createdAt: undefined,
    fork: false,
    archived: false,
    visibility: 'public',
    topics: [],
    ...overrides,
  };
}

const SAMPLE_REPOS: ListedRepository[] = [
  repo({ name: 'alpha', language: 'Rust', stars: 5000 }),
  repo({ name: 'beta', language: 'Rust', stars: 200 }),
  repo({ name: 'gamma', language: 'TypeScript', stars: 1200 }),
  repo({ name: 'delta', language: 'Go', stars: 80 }),
];

describe('universe-layout', () => {
  it('lays out repositories deterministically by language district and stars', () => {
    const cached = (name: string) => (name === 'alpha' ? 140 : undefined);
    const first = buildUniverseCity(SAMPLE_REPOS, cached);
    const second = buildUniverseCity(SAMPLE_REPOS, cached);

    expect(first).toEqual(second);
    expect(first.districts.map((d) => d.language)).toEqual(['Rust', 'Go', 'TypeScript']);
    // Non-color roof styles differ across districts (NFR-UX-05).
    const roofs = new Set(first.districts.map((d) => d.roof));
    expect(roofs.size).toBe(3);

    const alpha = first.buildings.find((b) => b.name === 'alpha')!;
    const beta = first.buildings.find((b) => b.name === 'beta')!;
    expect(alpha.height).toBeGreaterThan(beta.height);
    expect(alpha.commits26w).toBe(140);
    expect(beta.commits26w).toBeUndefined();
  });

  it('builds the accessible table sorted by stars with cached activity', () => {
    const city = buildUniverseCity(SAMPLE_REPOS, (name) => (name === 'alpha' ? 42 : undefined));
    const table = universeTable(city.buildings);
    expect(table.headers).toEqual(['Repository', 'Language', 'Stars', 'Commits (26w)']);
    expect(table.rows.map((r) => r.label)).toEqual(['alpha', 'gamma', 'beta', 'delta']);
    expect(table.rows[0]).toEqual({ label: 'alpha', values: ['Rust', '5,000', '42'] });
    expect(table.rows[1]).toEqual({ label: 'gamma', values: ['TypeScript', '1,200', 'Not cached'] });
  });
});

describe('OrganizationUniverseTab', () => {
  let fixture: ComponentFixture<OrganizationUniverseTab>;
  let router: Router;
  let cachedCalls: string[];

  beforeEach(async () => {
    cachedCalls = [];
    const data: Partial<OrganizationData> = {
      login: signal('acme'),
      displayName: signal('Acme'),
      repositories: () => ({
        state: signal<Load<ListedRepository[]>>({ status: 'ready', data: SAMPLE_REPOS }),
        retry: () => {},
      }),
      cachedActivity: (name: string) => {
        cachedCalls.push(name);
        return name === 'alpha' ? 42 : undefined;
      },
      languageColor: signal(() => 'var(--s1)'),
    };

    await TestBed.configureTestingModule({
      imports: [OrganizationUniverseTab],
      providers: [provideRouter([]), { provide: OrganizationData, useValue: data }],
    }).compileComponents();

    router = TestBed.inject(Router);
    fixture = TestBed.createComponent(OrganizationUniverseTab);
    fixture.detectChanges();
  });

  it('renders the isometric canvas and reads cached activity without extra requests', () => {
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('canvas.universe-canvas')).not.toBeNull();
    expect(el.textContent).toContain('4 repositories');
    expect(cachedCalls.length).toBeGreaterThan(0);
  });

  it('navigates buildings with arrow keys and opens the repository on Enter', () => {
    const navigateSpy = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    const canvas = (fixture.nativeElement as HTMLElement).querySelector(
      'canvas.universe-canvas',
    ) as HTMLCanvasElement;

    canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    fixture.detectChanges();

    const tooltip = (fixture.nativeElement as HTMLElement).querySelector('.universe-tooltip');
    expect(tooltip?.textContent).toContain('alpha');

    canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(navigateSpy).toHaveBeenCalledWith('/acme/alpha');
  });

  it('toggles the accessible data table on request (NFR-UX-04)', () => {
    const el = fixture.nativeElement as HTMLElement;
    const toggle = Array.from(el.querySelectorAll('button')).find((b) =>
      b.textContent?.toLowerCase().includes('table'),
    );
    expect(toggle).toBeDefined();
    toggle!.click();
    fixture.detectChanges();

    const rows = el.querySelectorAll('app-data-table tbody tr');
    expect(rows.length).toBe(4);
  });
});
