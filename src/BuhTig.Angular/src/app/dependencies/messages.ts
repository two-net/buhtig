// What the Dependencies tabs of a repository and an organization say, kept apart from their logic
// so that it can be translated (NFR-UX-07).

import { DependencyFiles, Severity } from '../dashboard/resources';
import { exactNumber, list } from '../format/format';
import { repositoryCount } from '../organization/messages';
import { LicenseCount, NO_LICENSE, PackageRow, VersionRow } from './list';

export const DEPENDENCIES = 'Dependencies';
export const PACKAGES = 'Packages';
export const LICENSES = 'Licenses';

/** The tiles. */
export const REPOSITORIES_READ = 'Repositories read';
export const VULNERABLE = 'With known vulnerabilities';
export const NOT_CHECKED_VERSIONS = 'Versions not checked';
export const ACROSS_VERSIONS = 'Across all their versions';
export const FROM_ADVISORIES = "From GitHub's advisories";
export const RANGES = 'Such as version ranges';
export const CHECKING = 'Checking…';

/** "package" or "packages", as a count of them, such as 12, takes. */
export function packagesLabel(count: number): string {
  return count === 1 ? 'package' : 'packages';
}

function packageCount(count: number): string {
  return `${exactNumber(count)} ${packagesLabel(count)}`;
}

/** FR-DEP-01: an organization with no repository to read. */
export const NO_SOURCES =
  "None of this organization's repositories are active: archived repositories, forks, and those not pushed to in the last 52 weeks aren't read.";

/** FR-DEP-01: how many of the active repositories have been read, beneath the figure. */
export function ofActive(active: number): string {
  return `of ${exactNumber(active)} active`;
}

/** FR-DEP-01: which repositories the tab covers. */
export function coverage(shown: number, active: number, of: number): string {
  const which =
    shown >= active
      ? `Covers ${active === 1 ? 'the 1 active repository' : `all ${exactNumber(active)} active repositories`}`
      : `Covers the ${exactNumber(shown)} most-starred of ${exactNumber(active)} active repositories`;
  const left = of - active;
  return left > 0
    ? `${which}. Leaves out ${exactNumber(left)} that ${left === 1 ? 'is' : 'are'} archived, forked, or not pushed to in the last 52 weeks.`
    : `${which}.`;
}

/** FR-ORG-08: an organization with more repositories than BuhTig reads. */
export function truncated(name: string): string {
  return `${name} has more repositories than BuhTig reads, so this covers only those pushed to most recently.`;
}

/** FR-DEP-02: what is announced as reports come. */
export function reading(done: number, total: number): string {
  return `Reading dependency reports from GitHub: ${exactNumber(done)} of ${exactNumber(total)} done. Each can take up to a minute.`;
}
/** FR-DEP-02: the same, while GitHub's limit holds some of them back. */
export function waiting(done: number, total: number): string {
  return `Reading dependency reports from GitHub: ${exactNumber(done)} of ${exactNumber(total)} done. GitHub makes only so many a minute, so the rest wait, then go on by themselves.`;
}
export function read(packages: number, repositories: number): string {
  return `${packageCount(packages)} in ${repositoryCount(repositories)}.`;
}

export function readMore(count: number): string {
  return `Read ${exactNumber(count)} more`;
}

/** FR-DEP-04: what a visitor sees of repositories that no one who signed in has read. */
export function signInToRead(count: number): string {
  return `No one has read ${repositoryCount(count)} here lately. Sign in to have BuhTig read ${count === 1 ? 'it' : 'them'} from GitHub.`;
}
export const SIGN_IN = 'Sign in with GitHub';

/** The most repositories that a sentence names. More are counted, and listed beneath it. */
export const NAMED = 5;

/** The repositories `names`, or how many they are, when they are too many to name. */
function named(names: string[]): string {
  return names.length > NAMED ? repositoryCount(names.length) : list(names);
}

export function showAll(count: number): string {
  return `Show all ${exactNumber(count)}`;
}

/** FR-DEP-02: repositories without a report that the viewer may see, nor files that tell. */
export function noReport(names: string[]): string {
  return `GitHub gave no dependency report for ${named(names)}, and BuhTig found no files in ${names.length === 1 ? 'it' : 'them'} that it can read packages from.`;
}

/** FR-DEP-10: repositories whose own files were read, as GitHub gave no report of them. */
export function readFromFiles(names: string[]): string {
  return `GitHub gave no dependency report for ${named(names)}, so BuhTig read ${names.length === 1 ? 'its' : 'their'} own files instead.`;
}
/** FR-DEP-10: those of them with files that BuhTig could not read. */
export function partlyRead(names: string[]): string {
  return `BuhTig couldn't read all the files that name packages in ${named(names)}, so some packages may be missing here.`;
}

export function couldNotRead(names: string[]): string {
  return `BuhTig couldn't read ${named(names)} from GitHub, so ${names.length === 1 ? 'its' : 'their'} packages are missing here.`;
}
export const COULD_NOT_CHECK =
  "BuhTig couldn't check for vulnerabilities, so none of these versions are checked.";
export const TRY_AGAIN = 'Try again';

/** A repository's own tab (FR-DEP-09). */
export const OF_REPOSITORY =
  "The packages that GitHub's dependency graph lists for this repository.";
export const DIRECT_DEPENDENCIES = 'Direct dependencies';
export const NO_DEPENDENCIES = "GitHub's dependency graph lists no packages for this repository.";
export const NO_REPORT =
  'GitHub gave no dependency report for this repository. Its dependency graph may be off, or not yours to see.';

/** A repository's own tab, where its own files stand in for GitHub's report (FR-DEP-10). */
export const OF_FILES = "The packages that this repository's own files name.";
export const NO_PACKAGES_IN_FILES =
  'GitHub gave no dependency report for this repository, and the files in it that BuhTig can read name no packages.';
export function fromFiles({ read }: DependencyFiles): string {
  const files =
    read.length > NAMED ? `${exactNumber(read.length)} of its own files` : `its own ${list(read)}`;
  return `GitHub gave no dependency report for this repository, so BuhTig read ${files}.`;
}
/** Why some packages may be missing, or `undefined` if none should be. */
export function missingFrom({
  unread,
  unreadCount,
  truncated,
}: DependencyFiles): string | undefined {
  if (unreadCount > 0) {
    return `BuhTig can't read ${unreadFiles(unread, unreadCount)}, so packages may be missing here.`;
  }
  return truncated
    ? 'This repository has more files than GitHub lists, so packages may be missing here.'
    : undefined;
}
/** Why there is nothing to read, when GitHub gave no report. */
export function noFiles({ unread, unreadCount }: DependencyFiles): string {
  const why =
    unreadCount > 0
      ? `BuhTig can't read ${unreadFiles(unread, unreadCount)}`
      : 'BuhTig found no files in it that name packages';
  return `GitHub gave no dependency report for this repository, and ${why}.`;
}
function unreadFiles(names: string[], count: number): string {
  return count > NAMED ? `${exactNumber(count)} files that name packages` : list(names);
}
export const SIGN_IN_TO_READ_IT =
  "No one has read this repository's dependencies here lately. Sign in to have BuhTig read them from GitHub.";

/** FR-DEP-02: how many packages others bring in, and of how many the report does not tell. */
export function notDirect(indirect: number, unstated: number): string {
  if (indirect === 0 && unstated > 0) {
    return `${exactNumber(unstated)} not stated`;
  }
  const others = `${exactNumber(indirect)} indirect`;
  return unstated > 0 ? `${others}, ${exactNumber(unstated)} not stated` : others;
}

/** What is announced as a repository's packages are looked up. */
export function lookingUp(packages: number): string {
  return `Looking ${packageCount(packages)} up in GitHub's advisories…`;
}
/** What it came to, `vulnerable` being `undefined` when none could be. */
export function lookedUp(
  packages: number,
  vulnerable: number | undefined,
  unchecked: number,
): string {
  const found =
    vulnerable === undefined ? '' : `, ${exactNumber(vulnerable)} with known vulnerabilities`;
  return `${packageCount(packages)}${found}.${unchecked > 0 ? ` ${notChecked(unchecked)}.` : ''}`;
}

/** FR-DEP-07: what the vulnerabilities shown do and don't tell. */
export const ABOUT_CHECKS =
  "Vulnerabilities come from GitHub's reviewed advisories, which don't include malware. “None found” means GitHub lists none for that version, not that it is safe. Version ranges, branches and commits can't be checked.";

/** The list's filters. */
export const FIND_PACKAGE = 'Find a package…';
export const ALL_ECOSYSTEMS = 'All ecosystems';
export const ALL_LICENSES = 'All licenses';
export const DIRECT_ONLY = 'Direct only';
export const VULNERABLE_ONLY = 'Vulnerable only';
export const NO_MATCH = 'No packages match.';
export const NO_PACKAGES = 'No packages to show yet.';

export function shownOf(count: number, page: number, pages: number): string {
  return pages > 1
    ? `${packageCount(count)}, page ${exactNumber(page)} of ${exactNumber(pages)}`
    : packageCount(count);
}

/** The list's columns. */
export const COLUMNS = {
  package: 'Package',
  versions: 'Versions',
  license: 'License',
  direct: 'Dependency',
  vulnerabilities: 'Vulnerabilities',
  usedBy: 'Used by',
} as const;

export const NOT_STATED = 'Not stated';

/** FR-DEP-02: whether a repository names a package itself, where the report tells. */
export function directness(direct: boolean | undefined): string {
  return direct === undefined ? NOT_STATED : direct ? 'Direct' : 'Indirect';
}

/** A package that a repository names without any version. */
export const ANY_VERSION = 'Any version';

const ECOSYSTEMS: Record<string, string> = {
  cargo: 'Cargo',
  composer: 'Composer',
  gem: 'RubyGems',
  github: 'GitHub',
  githubactions: 'GitHub Actions',
  golang: 'Go',
  hex: 'Hex',
  maven: 'Maven',
  npm: 'npm',
  nuget: 'NuGet',
  pub: 'Pub',
  pypi: 'PyPI',
  swift: 'Swift',
};

/** An ecosystem's own name, such as "PyPI" for `pypi`, or the name GitHub gave. */
export function ecosystemName(ecosystem: string): string {
  return Object.hasOwn(ECOSYSTEMS, ecosystem) ? ECOSYSTEMS[ecosystem] : ecosystem;
}

export const SEVERITY: Record<Severity, string> = {
  critical: 'Critical',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
  unknown: 'Unrated',
};

const NONE_FOUND = 'None found';
const NOT_CHECKED = 'Not checked';

/** FR-DEP-07: what is known of the vulnerabilities of one version, as the downloads say it. */
export function versionCheck({ advisories, checked }: VersionRow): string {
  return advisories.length > 0 ? 'Found' : checked ? NONE_FOUND : NOT_CHECKED;
}

/** FR-DEP-07: what is known of a package's vulnerabilities, when none was found. */
export function checkText({ check, unchecked }: Pick<PackageRow, 'check' | 'unchecked'>): string {
  switch (check) {
    case 'checking':
      return CHECKING;
    case 'none':
      return NONE_FOUND;
    case 'partly':
      return `${NONE_FOUND}, ${notChecked(unchecked)}`;
    case 'unchecked':
      return NOT_CHECKED;
    case 'found':
      return '';
  }
}

export function notChecked(count: number): string {
  return `${versionCount(count)} not checked`;
}

export function moreAdvisories(count: number): string {
  return `${exactNumber(count)} more ${count === 1 ? 'advisory' : 'advisories'}`;
}

/** FR-DEP-06: which versions an advisory affects, and the first without the flaw, if known. */
export function affects(versions: string[], patched: string | undefined): string {
  const which = `Affects ${list(versions)}`;
  return patched === undefined ? `${which}.` : `${which}. Fixed in ${patched}.`;
}

export function versionCount(count: number): string {
  return `${exactNumber(count)} ${count === 1 ? 'version' : 'versions'}`;
}

/** The licenses chart. */
export const OTHER_LICENSES = 'Other licenses';
export const LICENSES_HEADERS = ['License', 'Packages'] as const;
export function licenseName(license: string): string {
  return license === NO_LICENSE ? NOT_STATED : license;
}
export function licensesDescription(counts: LicenseCount[], packages: number): string {
  const [top] = counts;
  return top.license === NO_LICENSE
    ? `GitHub states no license for any of the ${packageCount(packages)}.`
    : `${top.license} is the most common license, of ${exactNumber(top.packages)} of the ${packageCount(packages)}.`;
}

/** The downloads (FR-DEP-08). */
export const DOWNLOAD_CSV = 'Download CSV';
export const DOWNLOAD_SPDX = 'Download SPDX';
export const ABOUT_DOWNLOADS = 'Downloads hold every package read, whatever the filters.';
