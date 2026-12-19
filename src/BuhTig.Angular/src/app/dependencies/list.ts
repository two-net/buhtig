import {
  Advisories,
  Advisory,
  Dependency,
  PackageVersion,
  SEVERITIES,
} from '../dashboard/resources';

// The packages that a repository, or an organization's repositories, depend on, put together
// from what each repository does (FR-DEP-05), and found, filtered and counted, apart from what
// shows them.

/** How many packages the list shows at once. */
export const PAGE_SIZE = 25;

/** A repository whose packages have been read. */
export interface ReadRepository {
  name: string;
  path: string;
  packages: Dependency[];
}

/** What GitHub's advisories told of versions of packages, each by its key. */
export interface Known {
  found: ReadonlyMap<string, Advisory[]>;
  /** Those looked up, so that none found means that GitHub knows of none. */
  checked: ReadonlySet<string>;
}

/** A repository that depends on a version of a package. */
export interface UsedBy {
  name: string;
  path: string;
  /** Whether it names the package itself, or `undefined` where its report does not tell. */
  direct: boolean | undefined;
}

/** A version of a package, or a range of them, and what depends on it. */
export interface VersionRow {
  /** `undefined` when the repositories name none. */
  version: string | undefined;
  licenses: string[];
  direct: boolean | undefined;
  repositories: UsedBy[];
  /** Whether its advisories were looked up. */
  checked: boolean;
  /** The most severe first. */
  advisories: Advisory[];
}

/**
 * What is known of a package's vulnerabilities: `found` some, `none` in any of its versions,
 * `partly` none but in versions that were not checked, `unchecked` when none was, or `checking`.
 */
export type Check = 'found' | 'none' | 'partly' | 'unchecked' | 'checking';

/** A package, with all that the repositories read depend on of it. */
export interface PackageRow {
  key: string;
  ecosystem: string;
  name: string;
  versions: VersionRow[];
  licenses: string[];
  /** Whether any repository names it itself, or `undefined` where no report tells. */
  direct: boolean | undefined;
  repositories: { name: string; path: string }[];
  advisories: Advisory[];
  check: Check;
  /** How many of its versions were not checked. */
  unchecked: number;
}

/** What the list can be filtered by. */
export interface Filter {
  /** Text that the names must hold, whatever its letter case. */
  name: string;
  ecosystem: string | undefined;
  /** A license, `NO_LICENSE` for packages without a known one, or any. */
  license: string | undefined;
  directOnly: boolean;
  vulnerableOnly: boolean;
}

/** The list as it starts, with every package. */
export const NO_FILTER: Filter = {
  name: '',
  ecosystem: undefined,
  license: undefined,
  directOnly: false,
  vulnerableOnly: false,
};

/** Stands for packages without a known license, as no license is named. */
export const NO_LICENSE = '?';

/** How many packages have a license, or `NO_LICENSE`. */
export interface LicenseCount {
  license: string;
  packages: number;
}

const keyOf = ({ ecosystem, name, version }: PackageVersion) => `${ecosystem}\n${name}\n${version}`;

const severity = (advisory: Advisory) => SEVERITIES.indexOf(advisory.severity);

/**
 * What `advisories` tell of the packages of `repositories`, as those were when they were asked
 * about. Only the versions that the server says it looked up count as checked, so that nothing
 * read since, or that the server did not hold, is taken for free of vulnerabilities.
 */
export function knownOf(advisories: Advisories, repositories: readonly ReadRepository[]): Known {
  const covered = new Set(advisories.repositories);
  const checked = new Set<string>();
  for (const { name, packages } of repositories) {
    if (covered.has(name)) {
      for (const { ecosystem, name, version, checkable } of packages) {
        if (checkable && version !== undefined) {
          checked.add(keyOf({ ecosystem, name, version }));
        }
      }
    }
  }
  advisories.unchecked.forEach((version) => checked.delete(keyOf(version)));
  const found = new Map<string, Advisory[]>();
  for (const advisory of advisories.advisories) {
    const key = keyOf(advisory);
    found.set(key, [...(found.get(key) ?? []), advisory]);
  }
  return { found, checked };
}

/**
 * The packages that `repositories` depend on, each once, whatever its versions and however many
 * depend on it, with what is `known` of their vulnerabilities, if anything, while more of them
 * are still being looked up if `checking`: those that the most repositories depend on first, and
 * then by name.
 */
export function packagesOf(
  repositories: readonly ReadRepository[],
  known: Known | undefined,
  checking: boolean,
): PackageRow[] {
  const packages = new Map<string, { ecosystem: string; name: string; versions: Versions }>();
  for (const { name: repository, path, packages: dependencies } of repositories) {
    for (const { ecosystem, name, version, license, direct, checkable } of dependencies) {
      const key = `${ecosystem}\n${name}`;
      let row = packages.get(key);
      if (row === undefined) {
        packages.set(key, (row = { ecosystem, name, versions: new Map() }));
      }
      let kept = row.versions.get(version);
      if (kept === undefined) {
        const id = version === undefined ? undefined : keyOf({ ecosystem, name, version });
        kept = {
          version,
          licenses: [],
          direct: undefined,
          repositories: [],
          checked: id !== undefined && known?.checked.has(id) === true,
          advisories: id === undefined ? [] : bySeverity(known?.found.get(id) ?? []),
          checkable,
        };
        row.versions.set(version, kept);
      }
      if (license !== undefined && !kept.licenses.includes(license)) {
        kept.licenses.push(license);
      }
      kept.direct = either(kept.direct, direct);
      const used = kept.repositories.find((one) => one.path === path);
      if (used === undefined) {
        kept.repositories.push({ name: repository, path, direct });
      } else {
        // As when a report tells of one version under two licenses.
        used.direct = either(used.direct, direct);
      }
    }
  }

  return [...packages]
    .map(([key, { ecosystem, name, versions }]): PackageRow => {
      const rows = [...versions.values()].sort((a, b) => compareVersions(a.version, b.version));
      const using = new Map(
        rows.flatMap((row) => row.repositories.map(({ name, path }) => [path, { name, path }])),
      );
      const notChecked = rows.filter((row) => !row.checked).length;
      const advisories = bySeverity([
        ...new Map(
          rows.flatMap((row) => row.advisories).map((advisory) => [sameFlaw(advisory), advisory]),
        ).values(),
      ]);
      return {
        key,
        ecosystem,
        name,
        versions: rows.map(({ checkable: _, ...row }) => row),
        licenses: [...new Set(rows.flatMap((row) => row.licenses))],
        direct: rows.reduce<boolean | undefined>((any, row) => either(any, row.direct), undefined),
        repositories: [...using.values()],
        advisories,
        check: checkOf(
          advisories.length > 0,
          rows.length,
          notChecked,
          checking && rows.some((row) => row.checkable && !row.checked),
        ),
        unchecked: notChecked,
      };
    })
    .sort(
      (a, b) =>
        b.repositories.length - a.repositories.length ||
        a.name.localeCompare(b.name) ||
        a.ecosystem.localeCompare(b.ecosystem),
    );
}

/** The versions of `row` that `advisory` affects, the latest first. */
export function affectedBy(row: PackageRow, advisory: Advisory): string[] {
  return row.versions
    .filter(({ advisories }) => advisories.some((one) => sameFlaw(one) === sameFlaw(advisory)))
    .map(({ version }) => version ?? '');
}

/** What tells an advisory from another, whichever version it is told of. */
function sameFlaw({ id, url, summary }: Advisory): string {
  return id || `${url}\n${summary}`;
}

type Versions = Map<string | undefined, VersionRow & { checkable: boolean }>;

function checkOf(found: boolean, versions: number, notChecked: number, checking: boolean): Check {
  if (found) {
    return 'found';
  }
  if (checking) {
    return 'checking';
  }
  if (notChecked === versions) {
    return 'unchecked';
  }
  return notChecked > 0 ? 'partly' : 'none';
}

/** Whether either is direct, or else whether either is told to be indirect. */
function either(one: boolean | undefined, other: boolean | undefined): boolean | undefined {
  return one || other ? true : (one ?? other);
}

function bySeverity(advisories: Advisory[]): Advisory[] {
  return [...advisories].sort((a, b) => severity(a) - severity(b) || a.id.localeCompare(b.id));
}

/** The latest first, as numbers go, and no version last. */
function compareVersions(a: string | undefined, b: string | undefined): number {
  if (a === undefined || b === undefined) {
    return Number(a === undefined) - Number(b === undefined);
  }
  return b.localeCompare(a, undefined, { numeric: true });
}

/** Whether `row` is one that `filter` lets through. */
export function matches(row: PackageRow, filter: Filter): boolean {
  return (
    row.name.toLowerCase().includes(filter.name.trim().toLowerCase()) &&
    (filter.ecosystem === undefined || row.ecosystem === filter.ecosystem) &&
    (filter.license === undefined ||
      (filter.license === NO_LICENSE
        ? row.licenses.length === 0
        : row.licenses.includes(filter.license))) &&
    (!filter.directOnly || row.direct === true) &&
    (!filter.vulnerableOnly || row.advisories.length > 0)
  );
}

/** The packages of `rows` that `filter` lets through, the most severe first if only those. */
export function filtered(rows: readonly PackageRow[], filter: Filter): PackageRow[] {
  const matching = rows.filter((row) => matches(row, filter));
  return filter.vulnerableOnly
    ? matching.sort((a, b) => severity(a.advisories[0]) - severity(b.advisories[0]))
    : matching;
}

/** The ecosystems of `rows`, each once, those of the most packages first. */
export function ecosystemsOf(rows: readonly PackageRow[]): string[] {
  return counted(rows.map(({ ecosystem }) => ecosystem)).map(([ecosystem]) => ecosystem);
}

/** How many of `rows` have each license, the most first, and those without a known one last. */
export function licensesOf(rows: readonly PackageRow[]): LicenseCount[] {
  const counts = counted(rows.flatMap(({ licenses }) => licenses)).map(([license, packages]) => ({
    license,
    packages,
  }));
  const none = rows.filter(({ licenses }) => licenses.length === 0).length;
  return none > 0 ? [...counts, { license: NO_LICENSE, packages: none }] : counts;
}

/** How many of `rows` have a known vulnerability. */
export function vulnerableIn(rows: readonly PackageRow[]): number {
  return rows.filter(({ advisories }) => advisories.length > 0).length;
}

/** How many versions of `rows` were not checked. */
export function uncheckedIn(rows: readonly PackageRow[]): number {
  return rows.reduce((total, { unchecked }) => total + unchecked, 0);
}

function counted(names: string[]): [string, number][] {
  const counts = new Map<string, number>();
  names.forEach((name) => counts.set(name, (counts.get(name) ?? 0) + 1));
  return [...counts].sort(([a, n], [b, m]) => m - n || a.localeCompare(b));
}
