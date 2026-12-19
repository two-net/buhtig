import { Advisories, Advisory, Dependency, RepositoryDependencies } from '../dashboard/resources';

// The packages that the demo's repositories depend on (FR-DEMO-03), all of them made up, as are
// their flaws, which belong to no real package and link nowhere.

/** A made-up package: its name, license and versions, and whether others bring it in. */
interface Sample {
  name: string;
  license: string | undefined;
  versions: string[];
  indirect?: boolean;
}

// prettier-ignore
const NPM: Sample[] = [
  { name: '@acme/anvil-http', license: 'MIT', versions: ['4.2.1', '4.1.0'] },
  { name: '@acme/birdseed-parser', license: 'MIT', versions: ['2.0.3', '1.8.0'] },
  { name: '@acme/roadrunner', license: 'Apache-2.0', versions: ['11.3.0'] },
  { name: '@acme/tunnel-paint', license: 'ISC', versions: ['0.9.4'] },
  { name: '@acme/giant-magnet', license: 'MIT', versions: ['3.1.0', '3.0.2', '2.7.1', '2.6.0'], indirect: true },
  { name: '@acme/glue-trap', license: 'BSD-3-Clause', versions: ['1.0.8'], indirect: true },
  { name: '@acme/spring-shoes', license: 'MIT', versions: ['5.5.0'], indirect: true },
  { name: '@acme/umbrella', license: undefined, versions: ['0.1.2'], indirect: true },
];
// prettier-ignore
const CARGO: Sample[] = [
  { name: 'acme-catapult-core', license: 'MIT OR Apache-2.0', versions: ['1.12.0', '1.11.3'] },
  { name: 'acme-fuse', license: 'MIT OR Apache-2.0', versions: ['0.8.5'] },
  { name: 'acme-ledger-format', license: 'Apache-2.0', versions: ['0.4.1'] },
  { name: 'acme-slingshot', license: 'MIT', versions: ['>= 0.26.0, < 0.27.0'] },
  { name: 'acme-tnt', license: 'MPL-2.0', versions: ['2.2.0', '2.1.4'] },
];
// prettier-ignore
const GO: Sample[] = [
  { name: 'acme.example/harbor/crane', license: 'Apache-2.0', versions: ['v1.9.2'] },
  { name: 'acme.example/magnet/pull', license: 'Apache-2.0', versions: ['v0.14.0', 'v0.13.1'] },
  { name: 'acme.example/x/bell', license: 'BSD-3-Clause', versions: ['v0.31.0'], indirect: true },
  { name: 'acme.example/x/whistle', license: 'BSD-3-Clause', versions: ['v0.22.0'], indirect: true },
];
// prettier-ignore
const PYPI: Sample[] = [
  { name: 'acme-lantern-sdk', license: 'BSD-3-Clause', versions: ['6.1.0'] },
  { name: 'acme-stopwatch', license: 'MIT', versions: ['2.4.0', '2.3.9'] },
  { name: 'acme-charts', license: undefined, versions: ['>= 3.0'] },
];
// prettier-ignore
const MAVEN: Sample[] = [
  { name: 'example.acme:jetpack', license: 'Apache-2.0', versions: ['2.10.0'] },
  { name: 'example.acme:parachute-android', license: 'Apache-2.0', versions: ['1.3.3'] },
];
/** The ecosystem of a language's packages, and what they are. */
const OF_LANGUAGE: Record<string, [string, Sample[]]> = {
  TypeScript: ['npm', NPM],
  JavaScript: ['npm', NPM],
  Rust: ['cargo', CARGO],
  Go: ['golang', GO],
  Python: ['pypi', PYPI],
  Kotlin: ['maven', MAVEN],
};

/** The made-up flaws, each of some of a package's versions. */
const FLAWS: (Omit<Advisory, 'version' | 'url'> & { versions: string[] })[] = [
  {
    ecosystem: 'npm',
    name: '@acme/birdseed-parser',
    versions: ['1.8.0'],
    id: 'DEMO-0001',
    severity: 'critical',
    summary: 'A long seed makes the parser run what it reads',
    patched: '2.0.0',
  },
  {
    ecosystem: 'npm',
    name: '@acme/giant-magnet',
    versions: ['2.7.1', '2.6.0'],
    id: 'DEMO-0002',
    severity: 'medium',
    summary: 'Attracts files from outside its folder',
    patched: '3.0.0',
  },
  {
    ecosystem: 'cargo',
    name: 'acme-tnt',
    versions: ['2.1.4'],
    id: 'DEMO-0003',
    severity: 'high',
    summary: 'A short fuse ends the program early',
    patched: '2.1.5',
  },
  {
    ecosystem: 'golang',
    name: 'acme.example/magnet/pull',
    versions: ['v0.13.1'],
    id: 'DEMO-0004',
    severity: 'low',
    summary: 'Logs tell the path they were read from',
    patched: undefined,
  },
];

/** A version that names no one release. */
const RANGE = /[<>*\s]/;

/** What a repository in `language` depends on, as `random` has it, or that it has no report. */
export function sampleDependencies(
  language: string | undefined,
  random: () => number,
): RepositoryDependencies {
  const [ecosystem, samples] = OF_LANGUAGE[language ?? ''] ?? [undefined, []];
  if (ecosystem === undefined) {
    return { available: false, packages: [] };
  }
  const some = samples.filter((_, index) => index === 0 || random() < 0.75);
  return {
    available: true,
    packages: some.map((sample) =>
      // As GitHub's reports of Cargo's tell nothing of it.
      dependency(ecosystem, sample, random, ecosystem === 'cargo' ? undefined : !sample.indirect),
    ),
  };
}

function dependency(
  ecosystem: string,
  { name, license, versions }: Sample,
  random: () => number,
  direct: boolean | undefined,
): Dependency {
  // The latest the most often.
  const version = versions[Math.floor(random() ** 2 * versions.length)];
  return { ecosystem, name, version, license, direct, checkable: !RANGE.test(version) };
}

/** The made-up flaws of what `repositories` depend on. */
export function sampleAdvisories(
  repositories: { name: string; packages: Dependency[] }[],
): Advisories {
  const used = new Set(
    repositories.flatMap(({ packages }) =>
      packages.map(({ ecosystem, name, version }) => `${ecosystem} ${name} ${version}`),
    ),
  );
  return {
    repositories: repositories.map(({ name }) => name),
    advisories: FLAWS.flatMap(({ versions, ...flaw }) =>
      versions
        .filter((version) => used.has(`${flaw.ecosystem} ${flaw.name} ${version}`))
        .map((version) => ({ ...flaw, version, url: undefined })),
    ),
    unchecked: [],
  };
}
