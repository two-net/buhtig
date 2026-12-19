//! What a repository's own files say that it depends on (FR-DEP-10), for when GitHub gives no
//! report of it, as when its dependency graph is off.
//!
//! [`read`] finds the files in the repository's tree, at the last commit of its default
//! branch, and reads those of these kinds:
//!
//! - lockfiles, which name every package at one version: Cargo's, npm's, pnpm's, Yarn's, uv's
//!   and Poetry's;
//! - Go's modules, .NET's projects and pip's requirements, which name some or all of them;
//! - the manifests of Cargo, npm and Python projects, which name ranges of versions, where no
//!   lockfile beside them or above them does better.
//!
//! What it finds but cannot read, such as Gradle's builds, which are programs, it names, so
//! that no one takes silence for an absence of packages. The files are whatever their authors
//! made them, so each parser gives up on what it does not know, and never panics.

use std::collections::{BTreeMap, HashSet};

use base64::Engine;
use base64::engine::general_purpose::STANDARD as BASE64;
use serde_json::{Value, json};

use super::LONGEST;
use crate::github::{Client, Credential, Error, Path, Reply};
use crate::repositories::text;

/// What the keys of the cache's entries say of what [`read`] makes. It must change whenever
/// that does, since GitHub confirms an entry by the repository's files alone.
pub const SHAPE: &str = "files-1";

/// The most files read of a repository, those nearest its root first: each is a request.
const FILES: usize = 30;

/// The largest file read, in bytes. The lockfiles of large projects are about 1 MB.
const LARGEST: u64 = 5 * 1024 * 1024;

/// The most elements, texts and comments of an XML file read, each of which takes far more
/// memory than its text.
const NODES: u32 = 100_000;

/// The most files named of those that were not read. The others are counted.
const UNREAD: usize = 20;

/// Folders of other projects' files, kept beside a repository's own.
const VENDORED: [&str; 3] = ["node_modules", "vendor", "bower_components"];

/// Files that name packages, but that BuhTig cannot read.
const UNREADABLE: [&str; 18] = [
    "Gemfile",
    "Gemfile.lock",
    "Package.resolved",
    "Package.swift",
    "Pipfile",
    "Pipfile.lock",
    "build.gradle",
    "build.gradle.kts",
    "bun.lock",
    "bun.lockb",
    "composer.json",
    "composer.lock",
    "deno.lock",
    "libs.versions.toml",
    "mix.lock",
    "packages.lock.json",
    "pom.xml",
    "pubspec.lock",
];

/// A package that a file names.
#[derive(Debug, Default, PartialEq)]
struct Named {
    name: String,
    /// One version, or a range as the file has it, or `None` where it names none.
    version: Option<String>,
    license: Option<String>,
    /// Whether the repository names it itself, or `None` where the file does not tell.
    direct: Option<bool>,
}

/// The packages that a file of some kind names, or `None` if it is not of that kind.
type Parse = fn(&str) -> Option<Vec<Named>>;

/// How a kind of file stands to the others of its ecosystem.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Role {
    /// It names every package that the manifests beside it and below it lead to.
    Lock,
    /// It is read only where no lockfile covers it.
    Manifest,
    /// It stands alone.
    Alone,
}

/// A kind of file that BuhTig reads.
#[derive(Clone, Copy)]
struct Kind {
    /// The type of its packages' URLs.
    ecosystem: &'static str,
    role: Role,
    parse: Parse,
}

impl Kind {
    /// The kind of the files named `name`, if BuhTig reads them.
    fn of(name: &str) -> Option<Kind> {
        let (ecosystem, role, parse): (_, _, Parse) = match name {
            "Cargo.lock" => ("cargo", Role::Lock, cargo_lock),
            "Cargo.toml" => ("cargo", Role::Manifest, cargo_manifest),
            "npm-shrinkwrap.json" | "package-lock.json" => ("npm", Role::Lock, npm_lock),
            "pnpm-lock.yaml" => ("npm", Role::Lock, pnpm_lock),
            "yarn.lock" => ("npm", Role::Lock, yarn_lock),
            "package.json" => ("npm", Role::Manifest, npm_manifest),
            "poetry.lock" | "uv.lock" => ("pypi", Role::Lock, python_lock),
            "pyproject.toml" => ("pypi", Role::Manifest, python_manifest),
            "go.mod" => ("golang", Role::Alone, go_module),
            "Directory.Packages.props" | "packages.config" => ("nuget", Role::Alone, dotnet),
            _ if name.starts_with("requirements") && name.ends_with(".txt") => {
                ("pypi", Role::Alone, requirements)
            }
            _ if [".csproj", ".fsproj", ".vbproj"]
                .iter()
                .any(|extension| name.ends_with(extension)) =>
            {
                ("nuget", Role::Alone, dotnet)
            }
            _ => return None,
        };
        Some(Kind {
            ecosystem,
            role,
            parse,
        })
    }
}

/// A file to read.
struct File<'a> {
    kind: Kind,
    path: &'a str,
    sha: &'a str,
}

/// What to read of a repository's tree, and what cannot be.
struct Plan<'a> {
    files: Vec<File<'a>>,
    unread: Vec<&'a str>,
}

/// Reads what the files of a repository name, by `tree`, the path of its whole tree, such as
/// `/repos/{owner}/{repo}/git/trees/HEAD?recursive=1`, as
///
/// ```json
/// {"packages": [{"ecosystem": "npm", "name": "lodash", "version": "4.17.15" | null,
///                "license": "MIT" | null, "direct": true | false | null}, …],
///  "files": {"read": ["package-lock.json", …], "unread": ["app/build.gradle", …],
///            "unread_count": 1, "truncated": false}}
/// ```
///
/// `unread` names the first [`UNREAD`] of the files that name packages but were not read, and
/// `unread_count` counts them all. `truncated` is whether GitHub listed only some of the
/// repository's files.
///
/// The reply's validator is the tree's, which tells of every file in it. So a file that GitHub
/// fails to give fails them all, rather than leave it out for as long as the tree is the same.
pub async fn read(
    github: &Client,
    credential: &Credential,
    tree: &Path,
    etag: Option<&str>,
) -> Result<Reply<Value>, Error> {
    let (listing, etag) = match github.get(credential, tree, etag).await {
        Ok(Reply::Fresh { data, etag, .. }) => (data, etag),
        Ok(reply) => return Ok(reply),
        // An empty repository has no tree (FR-REPO-11).
        Err(Error::Status { status: 409, .. }) => (Value::Null, None),
        Err(error) => return Err(error),
    };
    let plan = plan(&listing);
    let mut unread = plan.unread;
    let mut read = Vec::new();
    let mut packages = Packages::default();
    for file in plan.files {
        let reply = github
            .get(credential, &blob_path(tree, file.sha)?, None)
            .await?;
        let Reply::Fresh { data: blob, .. } = reply else {
            return Ok(Reply::Computing);
        };
        match content(&blob).and_then(|content| (file.kind.parse)(&content)) {
            Some(named) => {
                read.push(file.path);
                packages.extend(file.kind.ecosystem, named);
            }
            None => unread.push(file.path),
        }
    }
    let unread_count = unread.len();
    unread.truncate(UNREAD);
    Ok(Reply::Fresh {
        data: json!({
            "packages": packages.told(),
            "files": {
                "read": read,
                "unread": unread,
                "unread_count": unread_count,
                "truncated": listing.get("truncated") == Some(&Value::Bool(true)),
            },
        }),
        etag,
        redirected: false,
    })
}

/// The path of the blob `sha` of the repository whose tree is at `tree`.
fn blob_path(tree: &Path, sha: &str) -> Result<Path, Error> {
    let repository = tree.segments().into_iter().take(3);
    Path::new(repository.chain(["git", "blobs", sha]))
}

/// What to read of the tree that GitHub gave as `listing`, the files nearest the root first.
fn plan(listing: &Value) -> Plan<'_> {
    let mut files = Vec::new();
    let mut unread = Vec::new();
    let mut locked = HashSet::new();
    for entry in listing
        .get("tree")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        // A link's content is where it leads.
        if text(entry, "type") != Some("blob") || text(entry, "mode") == Some("120000") {
            continue;
        }
        let (Some(path), Some(sha)) = (text(entry, "path"), text(entry, "sha")) else {
            continue;
        };
        let (folder, name) = path.rsplit_once('/').unwrap_or(("", path));
        if folder.split('/').any(|folder| VENDORED.contains(&folder)) {
            continue;
        }
        let Some(kind) = Kind::of(name) else {
            if UNREADABLE.contains(&name) {
                unread.push(path);
            }
            continue;
        };
        if kind.role == Role::Lock {
            locked.insert((kind.ecosystem, folder));
        }
        let size = entry.get("size").and_then(Value::as_u64);
        if size.is_some_and(|size| size > LARGEST) {
            unread.push(path);
        } else {
            files.push(File { kind, path, sha });
        }
    }
    files.retain(|file| {
        file.kind.role != Role::Manifest
            || !folders(file.path).any(|folder| locked.contains(&(file.kind.ecosystem, folder)))
    });
    let nearest = |path: &str| path.matches('/').count();
    files.sort_by_key(|file| (nearest(file.path), file.path));
    unread.extend(files.drain(FILES.min(files.len())..).map(|file| file.path));
    unread.sort_by_key(|path| (nearest(path), *path));
    Plan { files, unread }
}

/// The folders that `path` is in, the innermost first, and the root, which is empty, last.
fn folders(path: &str) -> impl Iterator<Item = &str> {
    let parent = |path: &str| path.rfind('/').unwrap_or(0);
    std::iter::successors(Some(&path[..parent(path)]), move |folder| {
        (!folder.is_empty()).then(|| &folder[..parent(folder)])
    })
}

/// The text of a blob as GitHub gives it, unless it is none, as of UTF-16.
fn content(blob: &Value) -> Option<String> {
    let mut encoded = text(blob, "content")?.to_owned();
    encoded.retain(|c| !c.is_ascii_whitespace());
    let content = String::from_utf8(BASE64.decode(encoded).ok()?).ok()?;
    Some(match content.strip_prefix('\u{feff}') {
        Some(content) => content.to_owned(),
        None => content,
    })
}

/// The packages that files name, each once, by ecosystem, name and version, with its license
/// and whether it is direct.
#[derive(Default)]
struct Packages(BTreeMap<Key, (Option<String>, Option<bool>)>);

type Key = (&'static str, String, Option<String>);

impl Packages {
    fn extend(&mut self, ecosystem: &'static str, named: Vec<Named>) {
        let short = |text: &String| !text.is_empty() && text.len() <= LONGEST;
        for package in named.into_iter().filter(|package| short(&package.name)) {
            let key = (ecosystem, package.name, package.version.filter(short));
            let kept = self.0.entry(key).or_default();
            kept.0 = kept.0.take().or(package.license.filter(short));
            // Named by the repository itself at least once.
            kept.1 = kept.1.max(package.direct);
        }
    }

    /// The packages as a report's are kept. One that a file names without a version, as a .NET
    /// project does when another file has them all, is left out if any other names one.
    fn told(&self) -> Vec<Value> {
        let versioned: HashSet<(&str, &str)> = self
            .0
            .keys()
            .filter(|(_, _, version)| version.is_some())
            .map(|(ecosystem, name, _)| (*ecosystem, name.as_str()))
            .collect();
        self.0
            .iter()
            .filter(|((ecosystem, name, version), _)| {
                version.is_some() || !versioned.contains(&(*ecosystem, name.as_str()))
            })
            .map(|((ecosystem, name, version), (license, direct))| {
                json!({
                    "ecosystem": ecosystem,
                    "name": name,
                    "version": version,
                    "license": license,
                    "direct": direct,
                })
            })
            .collect()
    }
}

/// `name@version`, parted, where the name may have a scope, as `@angular/core` has.
fn versioned(text: &str) -> Option<(&str, &str)> {
    let at = text.get(1..)?.find('@')? + 1;
    Some((&text[..at], &text[at + 1..]))
}

/// Whether npm's `version` or range is of a folder or a file, rather than of a package.
fn is_local(version: &str) -> bool {
    ["file:", "link:", "portal:", "workspace:"]
        .iter()
        .any(|kind| version.starts_with(kind))
}

/// The tables at `key` of a TOML document, such as each `[[package]]`.
fn tables<'a>(document: &'a toml::Table, key: &str) -> Vec<&'a toml::Table> {
    let tables = document.get(key).and_then(toml::Value::as_array);
    tables
        .into_iter()
        .flatten()
        .filter_map(toml::Value::as_table)
        .collect()
}

fn toml_text<'a>(table: &'a toml::Table, key: &str) -> Option<&'a str> {
    table.get(key).and_then(toml::Value::as_str)
}

/// `Cargo.lock`. The packages without a source are the repository's own.
fn cargo_lock(content: &str) -> Option<Vec<Named>> {
    let lock: toml::Table = content.parse().ok()?;
    let (others, own): (Vec<_>, Vec<_>) = tables(&lock, "package")
        .into_iter()
        .partition(|package| package.contains_key("source"));
    // Each is a name, with its version where the lockfile has several, and then its source
    // where it has several of that.
    let direct: HashSet<(&str, Option<&str>)> = own
        .iter()
        .filter_map(|package| package.get("dependencies")?.as_array())
        .flatten()
        .filter_map(|dependency| {
            let mut words = dependency.as_str()?.split(' ');
            Some((words.next()?, words.next()))
        })
        .collect();
    let named = others.into_iter().filter_map(|package| {
        let name = toml_text(package, "name")?;
        let version = toml_text(package, "version");
        Some(Named {
            name: name.to_owned(),
            version: version.map(str::to_owned),
            license: None,
            direct: (!own.is_empty())
                .then(|| direct.contains(&(name, None)) || direct.contains(&(name, version))),
        })
    });
    Some(named.collect())
}

/// `Cargo.toml`, of a package or a workspace.
fn cargo_manifest(content: &str) -> Option<Vec<Named>> {
    const KINDS: [&str; 3] = ["dependencies", "dev-dependencies", "build-dependencies"];
    let manifest: toml::Table = content.parse().ok()?;
    let table =
        |of: &'_ toml::Table, key: &str| of.get(key).and_then(toml::Value::as_table).cloned();
    let mut holders = vec![manifest.clone()];
    holders.extend(table(&manifest, "workspace"));
    let targets = table(&manifest, "target").unwrap_or_default();
    holders.extend(
        targets
            .values()
            .filter_map(|target| target.as_table().cloned()),
    );
    let mut named = Vec::new();
    for dependencies in holders
        .iter()
        .flat_map(|holder| KINDS.iter().filter_map(|kind| table(holder, kind)))
    {
        for (key, dependency) in &dependencies {
            let version = match dependency {
                toml::Value::Table(table) => toml_text(table, "version"),
                dependency => dependency.as_str(),
            };
            let table = dependency.as_table();
            if version.is_none() && table.is_some_and(|table| table.contains_key("path")) {
                continue;
            }
            let renamed = table.and_then(|table| toml_text(table, "package"));
            named.push(Named {
                name: renamed.unwrap_or(key).to_owned(),
                version: version.map(cargo_range),
                license: None,
                direct: Some(true),
            });
        }
    }
    Some(named)
}

/// What Cargo takes `version` for: `1.2.3` is any from that on that is compatible with it, and
/// only `=1.2.3` is that one.
fn cargo_range(version: &str) -> String {
    let version = version.trim();
    match version.strip_prefix('=') {
        Some(exact) if !exact.contains(',') => exact.trim().to_owned(),
        _ if version.starts_with(|c: char| c.is_ascii_digit()) && !version.contains(['*', ',']) => {
            format!("^{version}")
        }
        _ => version.to_owned(),
    }
}

/// `package-lock.json`. Since npm 7, it lists packages by the folder that each is in, and the
/// repository's own by theirs, which are not in `node_modules`. Before, it listed them by name,
/// each with those of its own beneath it, and did not tell which are direct.
fn npm_lock(content: &str) -> Option<Vec<Named>> {
    const INSTALLED: &str = "node_modules/";
    let lock: Value = serde_json::from_str(content).ok()?;
    let lock = lock.as_object()?;
    let Some(packages) = lock.get("packages").and_then(Value::as_object) else {
        let mut named = Vec::new();
        let mut nested: Vec<&Value> = lock.get("dependencies").into_iter().collect();
        while let Some(dependencies) = nested.pop() {
            for (name, package) in dependencies.as_object()? {
                nested.extend(package.get("dependencies"));
                let version = text(package, "version");
                if !version.is_some_and(is_local) {
                    named.push(npm_package(name, version, None));
                }
            }
        }
        return Some(named);
    };
    let mut direct = HashSet::new();
    for (folder, package) in packages {
        if folder.contains(INSTALLED) {
            continue;
        }
        for name in [
            "dependencies",
            "devDependencies",
            "optionalDependencies",
            "peerDependencies",
        ]
        .iter()
        .filter_map(|kind| package.get(kind)?.as_object())
        .flat_map(|dependencies| dependencies.keys())
        {
            // Node takes the nearest, in the folder itself or in one that it is in.
            let nearest = std::iter::once(folder.as_str())
                .chain(folders(folder))
                .map(|folder| match folder {
                    "" => format!("{INSTALLED}{name}"),
                    folder => format!("{folder}/{INSTALLED}{name}"),
                })
                .find(|place| packages.contains_key(place));
            direct.extend(nearest);
        }
    }
    let installed = packages.iter().filter_map(|(folder, package)| {
        let (_, name) = folder.rsplit_once(INSTALLED)?;
        if package.get("link") == Some(&Value::Bool(true)) {
            return None;
        }
        // It tells the name where the folder has another, as an alias.
        let name = text(package, "name").unwrap_or(name);
        Some(Named {
            license: text(package, "license").map(str::to_owned),
            ..npm_package(
                name,
                text(package, "version"),
                Some(direct.contains(folder)),
            )
        })
    });
    Some(installed.collect())
}

fn npm_package(name: &str, version: Option<&str>, direct: Option<bool>) -> Named {
    Named {
        name: name.to_owned(),
        version: version.map(str::to_owned),
        license: None,
        direct,
    }
}

/// `package.json`.
fn npm_manifest(content: &str) -> Option<Vec<Named>> {
    let manifest: Value = serde_json::from_str(content).ok()?;
    manifest.as_object()?;
    let named = ["dependencies", "devDependencies", "optionalDependencies"]
        .iter()
        .filter_map(|kind| manifest.get(kind)?.as_object())
        .flatten()
        .filter_map(|(name, range)| {
            let range = range.as_str()?.trim();
            let (name, range) = aliased(name, range);
            (!is_local(range)).then(|| {
                let range = Some(range).filter(|range| !range.is_empty());
                npm_package(name, range, Some(true))
            })
        });
    Some(named.collect())
}

/// The package and range that npm and Yarn take `name` at `range` for, which may be another's,
/// as `npm:lodash@^4` is.
fn aliased<'a>(name: &'a str, range: &'a str) -> (&'a str, &'a str) {
    range
        .strip_prefix("npm:")
        .and_then(versioned)
        .unwrap_or((name, range))
}

/// `key: value` of a line of YAML as pnpm writes it, where the key may be quoted, and the value
/// empty.
fn yaml_pair(line: &str) -> Option<(&str, &str)> {
    let (key, value) = match line.strip_prefix('\'') {
        Some(line) => {
            let (key, rest) = line.split_once('\'')?;
            (key, rest.strip_prefix(':')?)
        }
        None => line
            .split_once(": ")
            .or_else(|| Some((line.strip_suffix(':')?, "")))?,
    };
    Some((key, value.trim().trim_matches('\'')))
}

/// `pnpm-lock.yaml`, as pnpm has written it since its version 8. It is YAML, of which pnpm
/// writes only a little, the same way each time, so it is read by line.
fn pnpm_lock(content: &str) -> Option<Vec<Named>> {
    let mut format = None;
    let mut section = "";
    let mut dependency = "";
    let mut direct = HashSet::new();
    let mut installed = Vec::new();
    for line in content.lines() {
        let indent = line.len() - line.trim_start().len();
        let Some((key, value)) = yaml_pair(line.trim()) else {
            continue;
        };
        if indent == 0 {
            section = key;
            if key == "lockfileVersion" {
                format = value.split('.').next()?.parse::<u32>().ok();
            }
            continue;
        }
        // Where the names of the repository's own dependencies are: beneath the folder and the
        // kind of each, or beneath the kind alone, when there is only the root.
        let names = match section {
            "packages" if indent == 2 => {
                installed.extend(pnpm_package("", key));
                continue;
            }
            "importers" => 6,
            "dependencies" | "devDependencies" | "optionalDependencies" => 2,
            _ => continue,
        };
        if indent == names {
            dependency = key;
        } else if indent == names + 2 && key == "version" {
            direct.extend(pnpm_package(dependency, value));
        }
    }
    if format? < 6 {
        return None;
    }
    let named = installed.into_iter().map(|(name, version)| {
        let is_direct = (!direct.is_empty()).then(|| direct.contains(&(name, version)));
        npm_package(name, Some(version), is_direct)
    });
    Some(named.collect())
}

/// The package that pnpm calls `id`, such as `@angular/core@21.0.0(rxjs@7.8.2)`, where those in
/// parentheses are the ones it was installed with, or a version of `name` alone.
fn pnpm_package<'a>(name: &'a str, id: &'a str) -> Option<(&'a str, &'a str)> {
    let id = id.split('(').next()?;
    let id = id.strip_prefix('/').unwrap_or(id);
    if is_local(id) {
        return None;
    }
    let (name, version) = versioned(id).unwrap_or((name, id));
    (!name.is_empty() && !is_local(version)).then_some((name, version))
}

/// `yarn.lock`, of any version of Yarn. It does not tell which packages are direct. It is read
/// by line, as Yarn 1's is of no common format, and later ones' are YAML that Yarn writes the
/// same way each time.
fn yarn_lock(content: &str) -> Option<Vec<Named>> {
    if !content.contains("yarn lockfile") && !content.contains("__metadata:") {
        return None;
    }
    let mut named = Vec::new();
    let mut package = None;
    for line in content.lines() {
        if !line.starts_with([' ', '#']) {
            // The ranges that led to it, such as `"a@^1.0.0", "a@^1.2.0":` or
            // `"a@npm:^1.0.0, a@npm:^1.2.0":`.
            package = line
                .split(", ")
                .next()
                .map(|range| range.trim_end_matches(':').trim_matches('"'))
                .and_then(versioned)
                .map(|(name, range)| aliased(name, range).0);
        } else if let Some(name) = package
            && let Some(line) = line.strip_prefix("  ")
            && let Some((key, version)) = line.split_once(' ')
            && key.trim_end_matches(':') == "version"
        {
            let version = version.trim().trim_matches('"');
            // The repository's own have none.
            if version != "0.0.0-use.local" {
                named.push(npm_package(name, Some(version), None));
            }
        }
    }
    Some(named)
}

/// `uv.lock`, or `poetry.lock`, which does not tell which packages are direct.
fn python_lock(content: &str) -> Option<Vec<Named>> {
    let lock: toml::Table = content.parse().ok()?;
    let source = |package: &toml::Table| {
        let source = package.get("source").and_then(toml::Value::as_table);
        source.cloned().unwrap_or_default()
    };
    let (own, others): (Vec<_>, Vec<_>) =
        tables(&lock, "package").into_iter().partition(|package| {
            ["virtual", "editable", "directory", "path"]
                .iter()
                .any(|kind| source(package).contains_key(*kind))
        });
    // Each is a name, with its version where the lockfile has several.
    let mut direct: HashSet<(&str, Option<&str>)> = HashSet::new();
    for package in &own {
        let groups = ["optional-dependencies", "dev-dependencies"]
            .iter()
            .filter_map(|kind| package.get(*kind)?.as_table())
            .flat_map(toml::Table::values);
        direct.extend(
            package
                .get("dependencies")
                .into_iter()
                .chain(groups)
                .filter_map(toml::Value::as_array)
                .flatten()
                .filter_map(toml::Value::as_table)
                .filter_map(|table| Some((toml_text(table, "name")?, toml_text(table, "version")))),
        );
    }
    let named = others
        .into_iter()
        // As Poetry calls a folder of the repository's.
        .filter(|package| toml_text(&source(package), "type") != Some("directory"))
        .filter_map(|package| {
            let name = toml_text(package, "name")?;
            let version = toml_text(package, "version");
            Some(Named {
                name: name.to_owned(),
                version: version.map(str::to_owned),
                license: None,
                direct: (!own.is_empty())
                    .then(|| direct.contains(&(name, None)) || direct.contains(&(name, version))),
            })
        });
    Some(named.collect())
}

/// `pyproject.toml`, with the project's dependencies as Python's standard has them, or as Poetry
/// does. Not where the project says that a program tells them.
fn python_manifest(content: &str) -> Option<Vec<Named>> {
    let manifest: toml::Table = content.parse().ok()?;
    let empty = toml::Table::new();
    let table = |of: &'_ toml::Table, key: &str| {
        let table = of.get(key).and_then(toml::Value::as_table);
        table.cloned().unwrap_or_default()
    };
    let project = table(&manifest, "project");
    let dynamic = project.get("dynamic").and_then(toml::Value::as_array);
    if dynamic
        .into_iter()
        .flatten()
        .any(|field| field.as_str() == Some("dependencies"))
    {
        return None;
    }
    let optional = table(&project, "optional-dependencies");
    let groups = table(&manifest, "dependency-groups");
    let mut named: Vec<Named> = project
        .get("dependencies")
        .into_iter()
        .chain(optional.values())
        .chain(groups.values())
        .filter_map(toml::Value::as_array)
        .flatten()
        .filter_map(|dependency| requirement(dependency.as_str()?))
        .collect();

    let poetry = table(&table(&manifest, "tool"), "poetry");
    let groups = table(&poetry, "group");
    for holder in std::iter::once(&poetry).chain(
        groups
            .values()
            .map(|group| group.as_table().unwrap_or(&empty)),
    ) {
        for kind in ["dependencies", "dev-dependencies"] {
            for (name, dependency) in &table(holder, kind) {
                let own = dependency
                    .as_table()
                    .is_some_and(|table| table.contains_key("path"));
                if name == "python" || own {
                    continue;
                }
                let version = match dependency {
                    toml::Value::Table(table) => toml_text(table, "version"),
                    dependency => dependency.as_str(),
                };
                named.push(Named {
                    name: name.clone(),
                    version: version.map(str::to_owned),
                    license: None,
                    direct: Some(true),
                });
            }
        }
    }
    Some(named)
}

/// `requirements.txt`, without what other files it includes, which are read if they are named
/// as it is.
fn requirements(content: &str) -> Option<Vec<Named>> {
    let joined = content.replace("\\\r\n", " ").replace("\\\n", " ");
    let named = joined.lines().filter_map(|line| {
        let line = line.split(" #").next()?.trim();
        (!line.starts_with(['#', '-']))
            .then(|| requirement(line))
            .flatten()
    });
    Some(named.collect())
}

/// One requirement as pip takes it, such as `requests[socks]>=2.8.1,<3; python_version < "3"`,
/// or `None` if it names no package, as a URL alone.
fn requirement(line: &str) -> Option<Named> {
    let line = line.split(';').next()?.split(" --").next()?.trim();
    let end = line
        .find(|c: char| !c.is_ascii_alphanumeric() && !"._-".contains(c))
        .unwrap_or(line.len());
    let (name, rest) = line.split_at(end);
    let rest = rest.trim_start();
    let rest = match rest.strip_prefix('[') {
        Some(extras) => extras.split_once(']')?.1.trim_start(),
        None => rest,
    };
    if name.is_empty()
        || !(rest.is_empty() || rest.starts_with(['<', '>', '=', '!', '~', '(', '@']))
    {
        return None;
    }
    let range: String = rest
        .chars()
        .filter(|c| !c.is_whitespace() && !"()".contains(*c))
        .collect();
    let exact = range
        .strip_prefix("==")
        .map(|version| version.trim_start_matches('='))
        .filter(|version| !version.contains([',', '*']));
    Some(Named {
        name: name.to_owned(),
        version: match exact {
            Some(version) => Some(version.to_owned()),
            // One at a URL has the version that is there.
            None => Some(range).filter(|range| !range.is_empty() && !range.starts_with('@')),
        },
        license: None,
        direct: Some(true),
    })
}

/// `go.mod`, which names every module since Go 1.17, and says which others bring in. Versions
/// are without their `v`, as GitHub's reports have them.
fn go_module(content: &str) -> Option<Vec<Named>> {
    let mut named = Vec::new();
    let mut is_module = false;
    let mut block = "";
    for line in content.lines() {
        let (line, comment) = line.split_once("//").unwrap_or((line, ""));
        let mut words = line.split_whitespace();
        let Some(first) = words.next() else {
            continue;
        };
        is_module |= first == "module";
        let name = match (block, first) {
            (_, ")") => {
                block = "";
                continue;
            }
            ("", verb) => match words.next() {
                Some("(") => {
                    block = verb;
                    continue;
                }
                Some(name) if verb == "require" => name,
                _ => continue,
            },
            ("require", name) => name,
            _ => continue,
        };
        let Some(version) = words.next() else {
            continue;
        };
        named.push(Named {
            name: name.trim_matches('"').to_owned(),
            version: Some(version.strip_prefix('v').unwrap_or(version).to_owned()),
            license: None,
            direct: Some(comment.trim() != "indirect"),
        });
    }
    is_module.then_some(named)
}

/// A .NET project, the versions that a folder's projects share, or NuGet's older
/// `packages.config`, which names every package and does not tell which are direct.
fn dotnet(content: &str) -> Option<Vec<Named>> {
    let options = roxmltree::ParsingOptions {
        nodes_limit: NODES,
        ..Default::default()
    };
    let document = roxmltree::Document::parse_with_options(content, options).ok()?;
    let named = document.descendants().filter_map(|element| {
        let attribute = |names: &[&str]| names.iter().find_map(|name| element.attribute(*name));
        let child = || {
            element
                .children()
                .find(|child| child.tag_name().name() == "Version")
                .and_then(|version| version.text())
        };
        let (name, version, direct) = match element.tag_name().name() {
            "PackageReference" | "PackageVersion" | "GlobalPackageReference" => (
                attribute(&["Include", "Update"])?,
                attribute(&["VersionOverride", "Version"]).or_else(child),
                Some(true),
            ),
            "package" => (attribute(&["id"])?, attribute(&["version"]), None),
            _ => return None,
        };
        let version = version.map(str::trim).map(|version| {
            // Only `[1.2.3]` is that one alone, but NuGet takes the lowest that there is.
            version
                .strip_prefix('[')
                .and_then(|version| version.strip_suffix(']'))
                .filter(|version| !version.contains(','))
                .unwrap_or(version)
                .to_owned()
        });
        // A name may be of a property, which the project's other files set.
        (!name.contains(['$', '@', '%', ';', ' '])).then(|| Named {
            name: name.to_owned(),
            version,
            license: None,
            direct,
        })
    });
    Some(named.collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// What `parse` reads of `content`, as `name version direct`, with `-` for what is not told.
    fn read_as(parse: Parse, content: &str) -> Vec<String> {
        let mut named: Vec<String> = parse(content)
            .expect("the file is of its kind")
            .into_iter()
            .map(|package| {
                let direct = match package.direct {
                    Some(true) => "direct",
                    Some(false) => "indirect",
                    None => "-",
                };
                let version = package.version.as_deref().unwrap_or("-");
                format!("{} {version} {direct}", package.name)
            })
            .collect();
        named.sort();
        named
    }

    #[test]
    fn cargos_lockfile_tells_what_its_own_packages_name() {
        let lock = r#"
            version = 4
            [[package]]
            name = "app"
            version = "0.1.0"
            dependencies = ["core", "rand 0.8.5", "serde"]
            [[package]]
            name = "core"
            version = "0.1.0"
            dependencies = ["log 0.4.20 (registry+https://github.com/rust-lang/crates.io-index)"]
            [[package]]
            name = "log"
            version = "0.4.20"
            source = "registry+https://github.com/rust-lang/crates.io-index"
            [[package]]
            name = "rand"
            version = "0.8.5"
            source = "registry+https://github.com/rust-lang/crates.io-index"
            [[package]]
            name = "rand"
            version = "0.7.3"
            source = "registry+https://github.com/rust-lang/crates.io-index"
            [[package]]
            name = "serde"
            version = "1.0.0"
            source = "registry+https://github.com/rust-lang/crates.io-index"
            dependencies = ["rand 0.7.3"]
        "#;
        assert_eq!(
            read_as(cargo_lock, lock),
            [
                "log 0.4.20 direct",
                "rand 0.7.3 indirect",
                "rand 0.8.5 direct",
                "serde 1.0.0 direct"
            ]
        );
    }

    #[test]
    fn cargos_manifest_names_ranges() {
        let manifest = r#"
            [package]
            name = "app"
            [dependencies]
            exact = "=1.2.3"
            own = { path = "../own" }
            renamed = { package = "real", version = "2" }
            serde = "1.0"
            shared = { workspace = true }
            wild = "1.*"
            [dev-dependencies]
            tempfile = { version = ">=3, <4" }
            [target.'cfg(unix)'.dependencies]
            libc = "0.2"
            [workspace.dependencies]
            shared = "0.5"
        "#;
        assert_eq!(
            read_as(cargo_manifest, manifest),
            [
                "exact 1.2.3 direct",
                "libc ^0.2 direct",
                "real ^2 direct",
                "serde ^1.0 direct",
                "shared - direct",
                "shared ^0.5 direct",
                "tempfile >=3, <4 direct",
                "wild 1.* direct"
            ]
        );
    }

    #[test]
    fn npms_lockfile_tells_the_nearest_of_several_versions_as_direct() {
        let lock = r#"{"lockfileVersion": 3, "packages": {
            "": {"name": "root", "dependencies": {"a": "^1.0.0", "alias": "npm:real@^3"},
                 "devDependencies": {"@scope/b": "^2.0.0"}},
            "packages/app": {"name": "app", "dependencies": {"a": "^2.0.0", "c": "1"}},
            "node_modules/app": {"resolved": "packages/app", "link": true},
            "node_modules/a": {"version": "1.0.0", "license": "MIT"},
            "packages/app/node_modules/a": {"version": "2.0.0"},
            "node_modules/@scope/b": {"version": "2.1.0"},
            "node_modules/@scope/b/node_modules/a": {"version": "0.9.0"},
            "node_modules/c": {"version": "1.5.0", "license": {"type": "MIT"}},
            "node_modules/alias": {"name": "real", "version": "3.0.0"}
        }}"#;
        assert_eq!(
            read_as(npm_lock, lock),
            [
                "@scope/b 2.1.0 direct",
                "a 0.9.0 indirect",
                "a 1.0.0 direct",
                "a 2.0.0 direct",
                "c 1.5.0 direct",
                "real 3.0.0 direct"
            ]
        );
        let licenses = npm_lock(lock).unwrap().into_iter();
        let licenses: Vec<_> = licenses.filter_map(|package| package.license).collect();
        assert_eq!(licenses, ["MIT"]);
    }

    #[test]
    fn npms_older_lockfile_nests_packages() {
        let lock = r#"{"lockfileVersion": 1, "dependencies": {
            "a": {"version": "1.0.0", "dependencies": {"b": {"version": "0.1.0"}}},
            "b": {"version": "2.0.0"},
            "own": {"version": "file:../own"}
        }}"#;
        assert_eq!(
            read_as(npm_lock, lock),
            ["a 1.0.0 -", "b 0.1.0 -", "b 2.0.0 -"]
        );
        assert_eq!(read_as(npm_lock, r#"{"lockfileVersion": 1}"#), [""; 0]);
    }

    #[test]
    fn npms_manifest_names_ranges() {
        let manifest = r#"{"private": true, "dependencies": {
            "a": "^1.0.0", "alias": "npm:@real/one@~2", "any": "", "own": "workspace:*"
        }, "devDependencies": {"b": "3.0.0"}, "peerDependencies": {"c": "1"}}"#;
        assert_eq!(
            read_as(npm_manifest, manifest),
            [
                "@real/one ~2 direct",
                "a ^1.0.0 direct",
                "any - direct",
                "b 3.0.0 direct"
            ]
        );
    }

    #[test]
    fn pnpms_lockfile_is_read_with_several_folders_or_one() {
        let folders = "\
lockfileVersion: '9.0'

settings:
  autoInstallPeers: true

importers:

  .:
    dependencies:
      '@angular/core':
        specifier: ^21.0.0
        version: 21.0.1(rxjs@7.8.2)(zone.js@0.15.0)
      alias:
        specifier: npm:real@^1
        version: real@1.0.0
    devDependencies:
      own:
        specifier: workspace:*
        version: link:packages/own

  packages/own:
    dependencies:
      rxjs:
        specifier: ^6
        version: 6.6.7

packages:

  '@angular/core@21.0.1':
    resolution: {integrity: sha512-a==}
    engines: {node: ^20.19.0 || ^22.12.0}
    peerDependencies:
      rxjs: ^6.5.3 || ^7.4.0

  real@1.0.0:
    resolution: {integrity: sha512-b==}

  rxjs@6.6.7:
    resolution: {integrity: sha512-c==}

  rxjs@7.8.2:
    resolution: {integrity: sha512-d==}

snapshots:

  rxjs@7.8.2:
    dependencies:
      tslib: 2.8.1
";
        assert_eq!(
            read_as(pnpm_lock, folders),
            [
                "@angular/core 21.0.1 direct",
                "real 1.0.0 direct",
                "rxjs 6.6.7 direct",
                "rxjs 7.8.2 indirect"
            ]
        );
        let one = "\
lockfileVersion: '6.0'

dependencies:
  react-dom:
    specifier: ^18
    version: 18.2.0(react@18.2.0)

packages:

  /react-dom@18.2.0(react@18.2.0):
    resolution: {integrity: sha512-a==}
    dev: false

  /react@18.2.0:
    resolution: {integrity: sha512-b==}
";
        assert_eq!(
            read_as(pnpm_lock, one),
            ["react 18.2.0 indirect", "react-dom 18.2.0 direct"]
        );
        // Names its packages another way.
        assert_eq!(pnpm_lock("lockfileVersion: 5.4\n\npackages:\n"), None);
    }

    #[test]
    fn yarns_lockfile_is_read_whatever_its_version() {
        let first = "\
# THIS IS AN AUTOGENERATED FILE. DO NOT EDIT THIS FILE DIRECTLY.
# yarn lockfile v1


\"@babel/code-frame@^7.0.0\", \"@babel/code-frame@^7.1.0\":
  version \"7.12.11\"
  resolved \"https://registry.yarnpkg.com/code-frame-7.12.11.tgz\"
  dependencies:
    version \"^9.0.0\"

\"string-width-cjs@npm:string-width@^4.2.0\":
  version \"4.2.3\"

js-tokens@^4.0.0:
  version \"4.0.0\"
";
        assert_eq!(
            read_as(yarn_lock, first),
            [
                "@babel/code-frame 7.12.11 -",
                "js-tokens 4.0.0 -",
                "string-width 4.2.3 -"
            ]
        );
        let later = "\
__metadata:
  version: 6
  cacheKey: 8

\"@babel/code-frame@npm:^7.0.0, @babel/code-frame@npm:^7.25.9\":
  version: 7.26.2
  resolution: \"@babel/code-frame@npm:7.26.2\"

\"app@workspace:.\":
  version: 0.0.0-use.local
  resolution: \"app@workspace:.\"
";
        assert_eq!(read_as(yarn_lock, later), ["@babel/code-frame 7.26.2 -"]);
    }

    #[test]
    fn pythons_lockfiles_are_read() {
        let uv = r#"
            version = 1
            [[package]]
            name = "app"
            version = "0.1.0"
            source = { virtual = "." }
            dependencies = [
                { name = "numpy", version = "2.4.6", marker = "python_full_version < '3.12'" },
                { name = "pillow" },
            ]
            [package.dev-dependencies]
            dev = [{ name = "pytest" }]
            [[package]]
            name = "numpy"
            version = "2.4.6"
            source = { registry = "https://pypi.org/simple" }
            [[package]]
            name = "numpy"
            version = "2.5.1"
            source = { registry = "https://pypi.org/simple" }
            [[package]]
            name = "pillow"
            version = "11.0.0"
            source = { registry = "https://pypi.org/simple" }
            [[package]]
            name = "pytest"
            version = "8.0.0"
            source = { registry = "https://pypi.org/simple" }
        "#;
        assert_eq!(
            read_as(python_lock, uv),
            [
                "numpy 2.4.6 direct",
                "numpy 2.5.1 indirect",
                "pillow 11.0.0 direct",
                "pytest 8.0.0 direct"
            ]
        );
        let poetry = r#"
            [[package]]
            name = "django"
            version = "5.0.1"
            [[package]]
            name = "own"
            version = "0.1.0"
            [package.source]
            type = "directory"
            url = "own"
        "#;
        assert_eq!(read_as(python_lock, poetry), ["django 5.0.1 -"]);
    }

    #[test]
    fn pythons_manifests_are_read_unless_a_program_tells_them() {
        let manifest = r#"
            [project]
            dependencies = ["requests[socks]>=2.8.1,<3", "django==5.0.1"]
            [project.optional-dependencies]
            fast = ["orjson"]
            [dependency-groups]
            dev = ["pytest~=8.0", { include-group = "docs" }]
            [tool.poetry.dependencies]
            python = "^3.11"
            httpx = { version = "^0.27", extras = ["http2"] }
            own = { path = "../own" }
            [tool.poetry.group.test.dependencies]
            coverage = "^7"
        "#;
        assert_eq!(
            read_as(python_manifest, manifest),
            [
                "coverage ^7 direct",
                "django 5.0.1 direct",
                "httpx ^0.27 direct",
                "orjson - direct",
                "pytest ~=8.0 direct",
                "requests >=2.8.1,<3 direct"
            ]
        );
        let dynamic = "[project]\ndynamic = [\"dependencies\"]\n";
        assert_eq!(python_manifest(dynamic), None);
    }

    #[test]
    fn pips_requirements_are_read() {
        let list = "\
# A comment
-r others.txt
--index-url https://pypi.org/simple
PyYAML==6.0.3  # pinned
requests[socks] >= 2.8.1, < 3 ; python_version < '3.13'
flask
hashed==1.0 \\
    --hash=sha256:aaaa
wild==1.2.*
archive @ https://example.com/archive.zip
https://example.com/other.zip
./local
git+https://github.com/acme/widget
";
        assert_eq!(
            read_as(requirements, list),
            [
                "PyYAML 6.0.3 direct",
                "archive - direct",
                "flask - direct",
                "hashed 1.0 direct",
                "requests >=2.8.1,<3 direct",
                "wild ==1.2.* direct"
            ]
        );
    }

    #[test]
    fn gos_module_tells_which_others_bring_in() {
        let module = "\
module example.com/app // the app

go 1.22

require github.com/spf13/cobra v1.8.0

require (
	golang.org/x/text v0.14.0 // indirect
	github.com/old/thing v2.0.0+incompatible
)

replace (
	github.com/old/thing => ../thing
)

exclude golang.org/x/text v0.3.0
";
        assert_eq!(
            read_as(go_module, module),
            [
                "github.com/old/thing 2.0.0+incompatible direct",
                "github.com/spf13/cobra 1.8.0 direct",
                "golang.org/x/text 0.14.0 indirect"
            ]
        );
        assert_eq!(go_module("not a module"), None);
    }

    #[test]
    fn dotnets_projects_are_read() {
        let project = r#"<Project Sdk="Microsoft.NET.Sdk"><ItemGroup>
            <PackageReference Include="MudBlazor" Version="6.2.2" />
            <PackageReference Include="Nested"><Version> 1.0.0 </Version></PackageReference>
            <PackageReference Include="Exact" Version="[2.0.0]" />
            <PackageReference Include="Range" Version="[1.0,2.0)" />
            <PackageReference Include="Central" />
            <PackageReference Include="$(Name)" Version="1.0.0" />
            <ProjectReference Include="..\Own\Own.csproj" />
        </ItemGroup></Project>"#;
        assert_eq!(
            read_as(dotnet, project),
            [
                "Central - direct",
                "Exact 2.0.0 direct",
                "MudBlazor 6.2.2 direct",
                "Nested 1.0.0 direct",
                "Range [1.0,2.0) direct"
            ]
        );
        let config = r#"<packages><package id="jQuery" version="3.7.1" /></packages>"#;
        assert_eq!(read_as(dotnet, config), ["jQuery 3.7.1 -"]);
        // Whatever its author made it, it takes neither all the memory nor all the stack.
        let deep = "<a>".repeat(LARGEST as usize / 3);
        assert_eq!(dotnet(&deep), None);
    }

    #[test]
    fn what_is_not_of_its_kind_is_not_read() {
        for parse in [
            cargo_lock,
            cargo_manifest,
            npm_lock,
            npm_manifest,
            pnpm_lock,
            yarn_lock,
            python_lock,
            python_manifest,
            go_module,
            dotnet,
        ] {
            for content in ["<<<<<<< HEAD\n", "[", "\"", "'", "@", "é: 'é"] {
                assert_eq!(parse(content), None, "{content}");
            }
        }
    }

    fn entry(path: &str, size: u64) -> Value {
        json!({"path": path, "mode": "100644", "type": "blob", "sha": "a1", "size": size})
    }

    #[test]
    fn lockfiles_stand_for_the_manifests_that_they_cover() {
        let mut link = entry("yarn.lock", 10);
        link["mode"] = "120000".into();
        let listing = json!({"tree": [
            entry("app/Cargo.lock", 10),
            entry("app/Cargo.toml", 10),
            entry("app/crates/core/Cargo.toml", 10),
            entry("app/package.json", 10),
            entry("app/node_modules/a/package.json", 10),
            entry("huge/package-lock.json", LARGEST + 1),
            entry("huge/package.json", 10),
            entry("other/Cargo.toml", 10),
            entry("build.gradle.kts", 10),
            entry("requirements-dev.txt", 10),
            entry("README.md", 10),
            json!({"path": "go.mod", "mode": "040000", "type": "tree", "sha": "a1"}),
            link,
        ]});
        let plan = plan(&listing);
        let files: Vec<&str> = plan.files.iter().map(|file| file.path).collect();
        assert_eq!(
            files,
            [
                "requirements-dev.txt",
                "app/Cargo.lock",
                "app/package.json",
                "other/Cargo.toml"
            ]
        );
        assert_eq!(plan.unread, ["build.gradle.kts", "huge/package-lock.json"]);
    }

    #[test]
    fn files_past_the_most_that_are_read_are_told() {
        let entries: Vec<Value> = (0..FILES + 2)
            .map(|n| entry(&format!("p{n:02}/App.csproj"), 10))
            .collect();
        let listing = json!({ "tree": entries });
        let plan = plan(&listing);
        assert_eq!(plan.files.len(), FILES);
        assert_eq!(plan.unread, ["p30/App.csproj", "p31/App.csproj"]);
    }

    #[test]
    fn a_package_without_a_version_gives_way_to_one_that_another_file_has() {
        let mut packages = Packages::default();
        let named = |name: &str, version: Option<&str>, direct| Named {
            name: name.to_owned(),
            version: version.map(str::to_owned),
            license: None,
            direct,
        };
        packages.extend(
            "nuget",
            vec![named("A", None, Some(true)), named("B", None, Some(true))],
        );
        packages.extend("nuget", vec![named("A", Some("1.0.0"), None)]);
        packages.extend("nuget", vec![named("A", Some("1.0.0"), Some(true))]);
        packages.extend("npm", vec![named(&"a".repeat(LONGEST + 1), None, None)]);
        assert_eq!(
            packages.told(),
            [
                json!({"ecosystem": "nuget", "name": "A", "version": "1.0.0", "license": null,
                       "direct": true}),
                json!({"ecosystem": "nuget", "name": "B", "version": null, "license": null,
                       "direct": true}),
            ]
        );
    }

    #[test]
    fn a_files_text_is_told_from_what_is_none() {
        let blob = |bytes: &[u8]| {
            let mut encoded = BASE64.encode(bytes);
            encoded.insert(2, '\n');
            json!({"encoding": "base64", "content": encoded})
        };
        assert_eq!(
            content(&blob("\u{feff}flask".as_bytes())).as_deref(),
            Some("flask")
        );
        // UTF-16, as PowerShell writes.
        assert_eq!(content(&blob(&[0xff, 0xfe, b'f', 0])), None);
        assert_eq!(content(&json!({"content": "?"})), None);
    }
}
