import { Advisory, Dependency } from '../dashboard/resources';
import {
  NO_FILTER,
  NO_LICENSE,
  ReadRepository,
  affectedBy,
  ecosystemsOf,
  filtered,
  knownOf,
  licensesOf,
  packagesOf,
} from './dependencies-list';

const dependency = (name: string, version: string | undefined, more: Partial<Dependency> = {}) => ({
  ecosystem: 'npm',
  name,
  version,
  license: 'MIT',
  direct: true,
  checkable: version !== undefined,
  ...more,
});

const repository = (name: string, ...packages: Dependency[]): ReadRepository => ({
  name,
  path: `/acme/${name}`,
  packages,
});

const advisory = (name: string, version: string, more: Partial<Advisory> = {}): Advisory => ({
  ecosystem: 'npm',
  name,
  version,
  id: `GHSA-${name}`,
  severity: 'high',
  summary: undefined,
  url: undefined,
  patched: undefined,
  ...more,
});

const WIDGET = repository(
  'widget',
  dependency('lodash', '4.17.15', { direct: false }),
  dependency('react', '^19.0.0', { checkable: false }),
);
const GADGET = repository(
  'gadget',
  dependency('lodash', '4.17.21', { license: undefined }),
  dependency('serde', '1.0.0', {
    ecosystem: 'cargo',
    direct: undefined,
    license: 'MIT OR Apache-2.0',
  }),
);
const ROCKET = repository('rocket', dependency('lodash', '4.17.9', { license: 'CC0-1.0' }));

describe("an organization's packages (FR-DEP-05)", () => {
  const none = { repositories: ['widget', 'gadget', 'rocket'], advisories: [], unchecked: [] };

  it('are each listed once, with all their versions, licenses and repositories', () => {
    const rows = packagesOf([WIDGET, GADGET, ROCKET], undefined, false);
    expect(rows.map(({ name }) => name)).toEqual(['lodash', 'react', 'serde']);
    const [lodash, react, serde] = rows;
    // As numbers go, not as text does.
    expect(lodash.versions.map(({ version }) => version)).toEqual(['4.17.21', '4.17.15', '4.17.9']);
    expect(lodash.licenses).toEqual(['MIT', 'CC0-1.0']);
    expect(lodash.direct).toBe(true);
    expect(lodash.repositories.map(({ path }) => path)).toEqual([
      '/acme/gadget',
      '/acme/widget',
      '/acme/rocket',
    ]);
    expect(lodash.versions[1].repositories).toEqual([
      { name: 'widget', path: '/acme/widget', direct: false },
    ]);
    expect(react.direct).toBe(true);
    expect(serde.direct).toBeUndefined();
  });

  it('are another package in another ecosystem, and one without a version comes last', () => {
    const rows = packagesOf(
      [
        repository(
          'a',
          dependency('x', undefined),
          dependency('x', '1'),
          dependency('x', '1', { ecosystem: 'gem' }),
        ),
      ],
      undefined,
      false,
    );
    expect(rows.map(({ ecosystem }) => ecosystem)).toEqual(['gem', 'npm']);
    expect(rows[1].versions.map(({ version }) => version)).toEqual(['1', undefined]);
  });

  it('are free of known vulnerabilities only in versions that were looked up', () => {
    const repositories = [WIDGET, GADGET];
    const checks = (known: ReturnType<typeof knownOf> | undefined, checking = false) =>
      Object.fromEntries(
        packagesOf(repositories, known, checking).map((row) => [
          row.name,
          [row.check, row.unchecked],
        ]),
      );
    expect(checks(undefined)).toEqual({
      lodash: ['unchecked', 2],
      react: ['unchecked', 1],
      serde: ['unchecked', 1],
    });
    expect(checks(knownOf(none, repositories))).toEqual({
      lodash: ['none', 0],
      // A range, which cannot be looked up.
      react: ['unchecked', 1],
      serde: ['none', 0],
    });
    // The server held no report of `gadget`, and could not look `lodash` up in `widget`.
    expect(checks(knownOf({ ...none, repositories: ['widget'] }, repositories))).toEqual({
      lodash: ['partly', 1],
      react: ['unchecked', 1],
      serde: ['unchecked', 1],
    });
    const unchecked = [{ ecosystem: 'npm', name: 'lodash', version: '4.17.15' }];
    expect(checks(knownOf({ ...none, unchecked }, repositories))['lodash']).toEqual(['partly', 1]);
    // What was read after the server was asked.
    expect(checks(knownOf(none, [WIDGET]), true)).toEqual({
      lodash: ['checking', 1],
      react: ['unchecked', 1],
      serde: ['checking', 1],
    });
  });

  it('have the advisories of their versions, each once, the most severe first', () => {
    const repositories = [WIDGET, GADGET, ROCKET];
    const known = knownOf(
      {
        ...none,
        advisories: [
          advisory('lodash', '4.17.15', { id: 'GHSA-b', severity: 'low' }),
          advisory('lodash', '4.17.9', { id: 'GHSA-b', severity: 'low' }),
          advisory('lodash', '4.17.9', { id: 'GHSA-a', severity: 'critical' }),
          // Advisories without an id are not one and the same.
          advisory('lodash', '4.17.9', { id: '', severity: 'medium', summary: 'One' }),
          advisory('lodash', '4.17.9', { id: '', severity: 'medium', summary: 'Two' }),
          // Of the same name elsewhere.
          advisory('serde', '1.0.0'),
        ],
      },
      repositories,
    );
    const [lodash, , serde] = packagesOf(repositories, known, false);
    expect(lodash.advisories.map(({ id, summary }) => id || summary)).toEqual([
      'GHSA-a',
      'One',
      'Two',
      'GHSA-b',
    ]);
    expect(lodash.check).toBe('found');
    expect(affectedBy(lodash, lodash.advisories[3])).toEqual(['4.17.15', '4.17.9']);
    expect(affectedBy(lodash, lodash.advisories[1])).toEqual(['4.17.9']);
    expect(serde.check).toBe('none');
  });

  it('are filtered by name, ecosystem, license, directness and vulnerabilities', () => {
    const repositories = [WIDGET, GADGET, ROCKET];
    const known = knownOf(
      {
        ...none,
        advisories: [
          advisory('lodash', '4.17.15', { severity: 'medium' }),
          advisory('serde', '1.0.0', { ecosystem: 'cargo', severity: 'critical' }),
        ],
      },
      repositories,
    );
    const rows = packagesOf(
      [...repositories, repository('old', dependency('left-pad', '1.0.0', { license: undefined }))],
      known,
      false,
    );
    const names = (filter: Partial<typeof NO_FILTER>) =>
      filtered(rows, { ...NO_FILTER, ...filter }).map(({ name }) => name);
    expect(names({})).toEqual(['lodash', 'left-pad', 'react', 'serde']);
    expect(names({ name: ' SER' })).toEqual(['serde']);
    expect(names({ ecosystem: 'cargo' })).toEqual(['serde']);
    expect(names({ license: 'MIT' })).toEqual(['lodash', 'react']);
    expect(names({ license: NO_LICENSE })).toEqual(['left-pad']);
    // Whether `serde` is direct is not told.
    expect(names({ directOnly: true })).toEqual(['lodash', 'left-pad', 'react']);
    expect(names({ vulnerableOnly: true })).toEqual(['serde', 'lodash']);
    expect(names({ vulnerableOnly: true, directOnly: true })).toEqual(['lodash']);

    expect(ecosystemsOf(rows)).toEqual(['npm', 'cargo']);
    expect(licensesOf(rows)).toEqual([
      { license: 'MIT', packages: 2 },
      { license: 'CC0-1.0', packages: 1 },
      { license: 'MIT OR Apache-2.0', packages: 1 },
      { license: NO_LICENSE, packages: 1 },
    ]);
  });
});
