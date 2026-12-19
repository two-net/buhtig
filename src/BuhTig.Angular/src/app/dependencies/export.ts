import { exactNumber } from '../format/format';
import { PackageRow, VersionRow } from './list';
import { ANY_VERSION, SEVERITY, directness, ecosystemName, versionCheck } from './messages';

// The files that the Dependencies tabs download (FR-DEP-08), written in the browser from what it
// has read, so that the server is asked for nothing.

/** What a file covers, which it says: some of an organization's repositories, or one. */
export type Coverage =
  | {
      /** The organization's login. */
      org: string;
      /** How many repositories were read, and how many are active. */
      read: number;
      active: number;
      /** Whether any were read from their own files, not GitHub's report (FR-DEP-10). */
      fromFiles?: boolean;
    }
  | {
      /** `owner/repo`. */
      repository: string;
      /** Whether it was read from its own files, not GitHub's report (FR-DEP-10). */
      fromFiles?: boolean;
    };

/** How long a file's URL is kept, for the browser to have saved it by then. */
const KEEP_MS = 60_000;

/** The name of a file of `coverage`, which says what it covers, as a CSV has nowhere else to. */
export function fileName(coverage: Coverage, extension: string): string {
  const name = slug(coverage);
  return 'repository' in coverage
    ? `${name}.${extension}`
    : `${name}-${coverage.read}-of-${coverage.active}-repositories.${extension}`;
}

/** What names the packages of `coverage` in a file's name and a URL. */
function slug(coverage: Coverage): string {
  const of = 'repository' in coverage ? coverage.repository.replace('/', '-') : coverage.org;
  return `${of}-dependencies`;
}

/** What `coverage` is, in a sentence. Like the rest of the document, it is not translated. */
function covered(coverage: Coverage): string {
  const what =
    'repository' in coverage
      ? `the repository ${coverage.repository}, as ` +
        (coverage.fromFiles ? 'its own files tell it' : "GitHub's dependency graph tells it")
      : `${exactNumber(coverage.read, 'en')} of ${exactNumber(coverage.active, 'en')} active ` +
        `repositories of ${coverage.org}, as GitHub's dependency graph tells them` +
        (coverage.fromFiles ? ', or their own files where it does not' : '');
  return `Covers ${what}.`;
}

/** Gives `text` to the browser to save as the file `name`. */
export function save(document: Document, text: string, type: string, name: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), KEEP_MS);
}

/** The columns of the CSV. They are data, for programs to read, and not translated. */
const CSV_COLUMNS = [
  'Ecosystem',
  'Package',
  'Version',
  'Package URL',
  'License',
  'Dependency',
  'Repository',
  'Vulnerabilities',
  'Highest severity',
  'Advisories',
];

/** `rows` as CSV (RFC 4180), a line for each version of a package that each repository uses. */
export function csvOf(rows: readonly PackageRow[]): string {
  const lines = rows.flatMap((row) =>
    row.versions.flatMap((version) =>
      version.repositories.map((repository) => [
        ecosystemName(row.ecosystem),
        row.name,
        version.version ?? ANY_VERSION,
        packageUrl(row.ecosystem, row.name, version.version),
        version.licenses.join(', '),
        directness(repository.direct),
        repository.name,
        versionCheck(version),
        version.advisories.length > 0 ? SEVERITY[version.advisories[0].severity] : '',
        version.advisories.map(({ id }) => id).join(' '),
      ]),
    ),
  );
  return [CSV_COLUMNS, ...lines].map((cells) => `${cells.map(cell).join(',')}\r\n`).join('');
}

/**
 * `text` as a cell. Spreadsheets run cells that start as formulas do, and names and versions are
 * whatever a package's author chose, so those get an apostrophe before them, as OWASP advises.
 * The package's URL, which starts with `pkg:`, keeps the name as it is.
 */
function cell(text: string): string {
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** A version that a package's URL can name, rather than a range of them. */
const ONE_VERSION = /^[^\s<>=^~*,|()[\]]+$/;

/**
 * The URL of a package, such as `pkg:npm/%40angular/core@21.0.0`, as its ecosystem writes them
 * (https://github.com/package-url/purl-spec), without the version where it is a range.
 */
export function packageUrl(ecosystem: string, name: string, version: string | undefined): string {
  // Maven's names are a group and an artifact, which its URLs part with a slash.
  const path = (ecosystem === 'maven' ? name.replace(':', '/') : name)
    .split('/')
    .map(encodeURIComponent)
    .join('/');
  const at =
    version !== undefined && ONE_VERSION.test(version) ? `@${encodeURIComponent(version)}` : '';
  return `pkg:${ecosystem}/${path}${at}`;
}

const NOASSERTION = 'NOASSERTION';

/**
 * `rows` as an SPDX 2.3 document in JSON (https://spdx.github.io/spdx-spec/v2.3/), made `now`:
 * the repositories, the packages that each depends on, and their advisories. `id` tells the
 * document from any other.
 */
export function spdxOf(
  rows: readonly PackageRow[],
  coverage: Coverage,
  now: Date,
  id: string,
): string {
  const repositories = new Map<string, { id: string; name: string }>();
  const packages: object[] = [];
  const relationships: object[] = [];
  const unknownLicenses = new Set<string>();
  for (const row of rows) {
    for (const version of row.versions) {
      const spdxId = `SPDXRef-Package-${packages.length + 1}`;
      packages.push(packageOf(row, version, spdxId));
      version.licenses
        .flatMap((license) => license.match(/(?<![\w.:-])LicenseRef-[\w.-]+/g) ?? [])
        .forEach((license) => unknownLicenses.add(license));
      for (const { name, path, direct } of version.repositories) {
        let repository = repositories.get(path);
        if (repository === undefined) {
          repository = { id: `SPDXRef-Repository-${repositories.size + 1}`, name: path.slice(1) };
          repositories.set(path, repository);
        }
        relationships.push({
          spdxElementId: repository.id,
          relationshipType: 'DEPENDS_ON',
          relatedSpdxElement: spdxId,
          comment: `${name}: ${directness(direct).toLowerCase()}`,
        });
      }
    }
  }
  const described = [...repositories.values()];
  const document = {
    spdxVersion: 'SPDX-2.3',
    dataLicense: 'CC0-1.0',
    SPDXID: 'SPDXRef-DOCUMENT',
    name: `${'repository' in coverage ? coverage.repository : coverage.org} dependencies`,
    documentNamespace: `https://spdx.org/spdxdocs/${encodeURIComponent(slug(coverage))}-${id}`,
    creationInfo: {
      // SPDX's times have no fractions of a second.
      created: now.toISOString().replace(/\.\d+Z$/, 'Z'),
      creators: ['Tool: BuhTig'],
    },
    comment:
      `${covered(coverage)} Advisories are GitHub's reviewed ones, without malware. ` +
      'A package without any is not known to be safe.',
    packages: [
      ...described.map(({ id, name }) => ({
        SPDXID: id,
        name,
        downloadLocation: `git+https://github.com/${name}.git`,
        filesAnalyzed: false,
        licenseConcluded: NOASSERTION,
        licenseDeclared: NOASSERTION,
        copyrightText: NOASSERTION,
      })),
      ...packages,
    ],
    ...(unknownLicenses.size > 0 && {
      hasExtractedLicensingInfos: [...unknownLicenses].map((licenseId) => ({
        licenseId,
        extractedText: 'Not known to BuhTig.',
      })),
    }),
    relationships: [
      ...described.map(({ id }) => ({
        spdxElementId: 'SPDXRef-DOCUMENT',
        relationshipType: 'DESCRIBES',
        relatedSpdxElement: id,
      })),
      ...relationships,
    ],
  };
  return `${JSON.stringify(document, null, 2)}\n`;
}

function packageOf(row: PackageRow, version: VersionRow, id: string): object {
  const [license, ...others] = version.licenses;
  const links = version.advisories.flatMap(({ url }) => (url === undefined ? [] : [url]));
  return {
    SPDXID: id,
    name: row.name,
    ...(version.version !== undefined && { versionInfo: version.version }),
    downloadLocation: NOASSERTION,
    filesAnalyzed: false,
    // Where reports disagree, neither is concluded.
    licenseConcluded: license !== undefined && others.length === 0 ? license : NOASSERTION,
    licenseDeclared: NOASSERTION,
    ...(others.length > 0 && {
      licenseComments: `The repositories' reports tell ${version.licenses.join('; ')}.`,
    }),
    copyrightText: NOASSERTION,
    ...(!version.checked &&
      version.advisories.length === 0 && { comment: 'Not checked for vulnerabilities.' }),
    externalRefs: [
      {
        referenceCategory: 'PACKAGE-MANAGER',
        referenceType: 'purl',
        referenceLocator: packageUrl(row.ecosystem, row.name, version.version),
      },
      ...links.map((url) => ({
        referenceCategory: 'SECURITY',
        referenceType: 'advisory',
        referenceLocator: url,
      })),
    ],
  };
}

/** An id that no other document has, on pages served without HTTPS too. */
export function documentId(): string {
  return [...crypto.getRandomValues(new Uint8Array(16))]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}
