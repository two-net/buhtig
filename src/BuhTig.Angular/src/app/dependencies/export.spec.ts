import { Advisory, Dependency } from '../dashboard/resources';
import { Coverage, csvOf, documentId, fileName, packageUrl, spdxOf } from './export';
import { ReadRepository, knownOf, packagesOf } from './list';

const dependency = (
  ecosystem: string,
  name: string,
  version: string | undefined,
  more: Partial<Dependency> = {},
): Dependency => ({
  ecosystem,
  name,
  version,
  license: 'MIT',
  direct: true,
  checkable: true,
  ...more,
});

const FLAW: Advisory = {
  ecosystem: 'npm',
  name: '@angular/core',
  version: '21.0.0',
  id: 'GHSA-1',
  severity: 'high',
  summary: 'A flaw',
  url: 'https://github.com/advisories/GHSA-1',
  patched: '21.0.1',
};

const REPOSITORIES: ReadRepository[] = [
  {
    name: 'widget',
    path: '/acme/widget',
    packages: [
      dependency('npm', '@angular/core', '21.0.0'),
      dependency('npm', '=HYPERLINK("https://evil.example")', '>= 1, < 2', {
        checkable: false,
        license: undefined,
        direct: undefined,
      }),
    ],
  },
  {
    name: 'gadget',
    path: '/acme/gadget',
    packages: [
      dependency('npm', '@angular/core', '21.0.0', {
        license: 'LicenseRef-scancode-x',
        direct: false,
      }),
    ],
  },
];
const ROWS = packagesOf(
  REPOSITORIES,
  knownOf({ repositories: ['widget', 'gadget'], advisories: [FLAW], unchecked: [] }, REPOSITORIES),
  false,
);
const COVERAGE = { org: 'acme', read: 2, active: 1_280 };

describe('The downloads of the Dependencies tab (FR-DEP-08)', () => {
  it('say how many repositories they cover in their names', () => {
    expect(fileName(COVERAGE, 'csv')).toBe('acme-dependencies-2-of-1280-repositories.csv');
  });

  it('are named after the one repository that they are of (FR-DEP-09)', () => {
    const coverage = { repository: 'acme/widget' };
    expect(fileName(coverage, 'spdx.json')).toBe('acme-widget-dependencies.spdx.json');
    const document = JSON.parse(spdxOf(ROWS, coverage, new Date(0), 'abc'));
    expect(document.name).toBe('acme/widget dependencies');
    expect(document.documentNamespace).toBe(
      'https://spdx.org/spdxdocs/acme-widget-dependencies-abc',
    );
    expect(document.comment).toContain('Covers the repository acme/widget, as GitHub');
  });

  it("say when repositories' own files were read (FR-DEP-10)", () => {
    const comment = (coverage: Coverage) =>
      JSON.parse(spdxOf(ROWS, coverage, new Date(0), 'abc')).comment;
    expect(comment({ repository: 'acme/widget', fromFiles: true })).toContain(
      'Covers the repository acme/widget, as its own files tell it.',
    );
    expect(comment({ ...COVERAGE, fromFiles: true })).toContain(
      "as GitHub's dependency graph tells them, or their own files where it does not.",
    );
  });

  it('write package URLs as each ecosystem does', () => {
    for (const [ecosystem, name, version, url] of [
      ['npm', '@angular/core', '21.0.0', 'pkg:npm/%40angular/core@21.0.0'],
      ['maven', 'org.slf4j:slf4j-api', '2.0.1', 'pkg:maven/org.slf4j/slf4j-api@2.0.1'],
      ['golang', 'golang.org/x/net', 'v0.31.0', 'pkg:golang/golang.org/x/net@v0.31.0'],
      ['cargo', 'serde', '1.0.0+a', 'pkg:cargo/serde@1.0.0%2Ba'],
      // Not one version, or none.
      ['cargo', 'hyper', '>= 0.26.0, < 0.27.0', 'pkg:cargo/hyper'],
      ['npm', 'react', '^19.0.0', 'pkg:npm/react'],
      ['githubactions', 'actions/checkout', '4.*.*', 'pkg:githubactions/actions/checkout'],
      ['gem', 'rails', undefined, 'pkg:gem/rails'],
    ] as const) {
      expect(packageUrl(ecosystem, name, version)).toBe(url);
    }
  });

  it('keep spreadsheets from running names as formulas, with exact names in the URLs', () => {
    const lines = csvOf(ROWS).split('\r\n');
    expect(lines).toHaveLength(5);
    expect(lines[4]).toBe('');
    expect(lines[0]).toBe(
      'Ecosystem,Package,Version,Package URL,License,Dependency,Repository,Vulnerabilities,' +
        'Highest severity,Advisories',
    );
    expect(lines[1]).toBe(
      `npm,'@angular/core,21.0.0,pkg:npm/%40angular/core@21.0.0,"MIT, LicenseRef-scancode-x",` +
        'Direct,widget,Found,High,GHSA-1',
    );
    expect(lines[2]).toContain('Indirect,gadget,Found');
    expect(lines[3]).toBe(
      `npm,"'=HYPERLINK(""https://evil.example"")",">= 1, < 2",` +
        'pkg:npm/%3DHYPERLINK(%22https%3A//evil.example%22),,Not stated,widget,Not checked,,',
    );
  });

  it('are SPDX 2.3 documents of the repositories and what each depends on', () => {
    const document = JSON.parse(
      spdxOf(ROWS, COVERAGE, new Date('2026-12-19T10:00:00.123Z'), 'abc'),
    );
    expect(document).toMatchObject({
      spdxVersion: 'SPDX-2.3',
      dataLicense: 'CC0-1.0',
      SPDXID: 'SPDXRef-DOCUMENT',
      documentNamespace: 'https://spdx.org/spdxdocs/acme-dependencies-abc',
      creationInfo: { created: '2026-12-19T10:00:00Z', creators: ['Tool: BuhTig'] },
    });
    expect(document.comment).toContain('Covers 2 of 1,280 active repositories of acme');
    const ids = document.packages.map(({ SPDXID }: { SPDXID: string }) => SPDXID);
    expect(ids).toEqual([
      'SPDXRef-Repository-1',
      'SPDXRef-Repository-2',
      'SPDXRef-Package-1',
      'SPDXRef-Package-2',
    ]);
    const [, , angular, ranged] = document.packages;
    // The reports disagree on its license.
    expect(angular.licenseConcluded).toBe('NOASSERTION');
    expect(angular.licenseComments).toContain('MIT; LicenseRef-scancode-x');
    expect(angular.externalRefs).toEqual([
      {
        referenceCategory: 'PACKAGE-MANAGER',
        referenceType: 'purl',
        referenceLocator: 'pkg:npm/%40angular/core@21.0.0',
      },
      {
        referenceCategory: 'SECURITY',
        referenceType: 'advisory',
        referenceLocator: 'https://github.com/advisories/GHSA-1',
      },
    ]);
    expect(angular.comment).toBeUndefined();
    expect(ranged).toMatchObject({
      versionInfo: '>= 1, < 2',
      licenseConcluded: 'NOASSERTION',
      comment: 'Not checked for vulnerabilities.',
    });
    expect(document.hasExtractedLicensingInfos).toEqual([
      { licenseId: 'LicenseRef-scancode-x', extractedText: 'Not known to BuhTig.' },
    ]);
    expect(
      document.relationships.map(
        (one: Record<string, string>) =>
          `${one['spdxElementId']} ${one['relationshipType']} ${one['relatedSpdxElement']} ${one['comment'] ?? ''}`,
      ),
    ).toEqual([
      'SPDXRef-DOCUMENT DESCRIBES SPDXRef-Repository-1 ',
      'SPDXRef-DOCUMENT DESCRIBES SPDXRef-Repository-2 ',
      'SPDXRef-Repository-1 DEPENDS_ON SPDXRef-Package-1 widget: direct',
      'SPDXRef-Repository-2 DEPENDS_ON SPDXRef-Package-1 gadget: indirect',
      'SPDXRef-Repository-1 DEPENDS_ON SPDXRef-Package-2 widget: not stated',
    ]);
  });

  it('have an id of their own each', () => {
    expect(documentId()).toMatch(/^[0-9a-f]{32}$/);
    expect(documentId()).not.toBe(documentId());
  });
});
