//! What software is built from (SRS §4.27): the packages that a repository, or an
//! organization's repositories, depend on, with their versions and licenses, whether each is
//! depended on directly, and the security advisories known of them.
//!
//! The packages come from GitHub's dependency report of each repository, its software bill
//! of materials, which GitHub makes on request ([`crate::github::Client::sbom`]). An
//! organization's repositories are read one by one, so that its tab fills in as their reports
//! come, and one that fails keeps none of the others back. A repository's own tab reads the
//! same report, which is cached once for both. Reading them costs GitHub more than other tabs,
//! so only signed-in users have BuhTig ask for them (FR-DEP-04): a visitor sees what the
//! shared cache holds.
//!
//! Where GitHub gives no report, as when a repository's dependency graph is off, BuhTig reads
//! the repository's own files instead ([`files`]), and says so (FR-DEP-10).
//!
//! The advisories come from GitHub's advisory database. GitHub tells which versions an
//! advisory affects, so that BuhTig need not compare versions by the rules of each ecosystem
//! ([`check`]). Whatever could not be checked is said to be so, and never to have no
//! advisories (FR-DEP-07).

pub mod files;

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::sync::Arc;

use axum::extract::{Path, RawQuery, State};
use axum::http::{StatusCode, header};
use axum::response::{IntoResponse, Response};
use sea_orm::entity::prelude::{ChronoUtc, DateTimeUtc};
use sea_orm::sea_query::prelude::chrono::TimeDelta;
use serde_json::{Value, json};
use tokio::sync::Semaphore;
use tokio::task::JoinSet;
use tracing::error;

use crate::accounts::is_account_name;
use crate::cache::{self, Cache, Cached, Outcome, Shape, Viewer};
use crate::github::{self, List};
use crate::organizations::{READS_AT_ONCE, candidates, listed, time};
use crate::repositories::{
    data, is_repository_name, names, page, path_under, respond, status, text, under,
};

/// FR-DEP-01: the repositories whose packages are read at first, and more at a time.
const REPOSITORIES: usize = 25;

/// The longest that a rate limit of GitHub's may hold for its tab to wait for it. GitHub's on
/// starting reports lasts a minute, and its hourly one up to an hour, which is too long.
const WORTH_WAITING: TimeDelta = TimeDelta::minutes(2);

/// What is kept of a repository's dependency report. GitHub's own is many times larger.
const PACKAGES: Shape = Shape {
    name: "packages-1",
    keep: packages_of,
};

/// What is kept of each advisory.
const ADVISORY_FIELDS: [&str; 6] = [
    "ghsa_id",
    "severity",
    "summary",
    "html_url",
    "withdrawn_at",
    "vulnerabilities",
];

/// The most advisories read of one request's packages. The versions of those with more are
/// said to be unchecked, beside what was found.
const ADVISORIES: usize = 1000;

/// The most names in one request for advisories, and the longest its path may be. GitHub
/// takes 100 names of 3,400 characters, and refuses 7,600 characters as too long.
const NAMES_AT_ONCE: usize = 100;
const LONGEST_PATH: usize = 3000;

/// The most requests for advisories for one answer, each of up to [`NAMES_AT_ONCE`] names,
/// and the most besides for packages that must be asked about alone.
const BATCHES: usize = 100;
const ALONE: usize = 50;

/// The longest name, version and license kept of a package.
const LONGEST: usize = 300;

/// `/-/api/organizations/{org}/dependencies`: the repositories whose packages can be read, in
/// the order to read them in (FR-DEP-01),
///
/// ```json
/// {"repositories": [{"name": "widget", "visibility": "public"}, …], "at_once": 25,
///  "of": 112, "truncated": false}
/// ```
///
/// They are those that the organization's Highlights may compare, neither archived nor forks
/// and pushed to in the last 52 weeks, the most-starred first. `at_once` is how many to read
/// at first, and more at a time, `of` how many repositories the organization has of any kind,
/// and `truncated` whether it has more than BuhTig reads (FR-ORG-08).
///
/// Its statuses are those of [`crate::organizations::stats`].
pub async fn repositories(
    State(cache): State<Arc<Cache>>,
    viewer: Viewer,
    Path(org): Path<String>,
) -> Response {
    let list = match listed(&cache, viewer, &org).await {
        Ok(list) => list,
        Err(code) => return status(code),
    };
    let repositories: Vec<Value> = candidates(&list, ChronoUtc::now())
        .iter()
        .map(|candidate| json!({ "name": candidate.name, "visibility": candidate.visibility }))
        .collect();
    respond(json!({
        "repositories": repositories,
        "at_once": REPOSITORIES,
        "of": list.items.len(),
        "truncated": list.truncated,
    }))
}

/// `/-/api/organizations/{org}/repositories/{repo}/dependencies`: the packages that the
/// repository depends on, as GitHub's report of it tells them (FR-DEP-02),
///
/// ```json
/// {"available": true, "fetched_at": "2026-12-19T10:00:00.000Z", "files": null,
///  "packages": [{"ecosystem": "npm", "name": "lodash", "version": "4.17.15" | null,
///                "license": "MIT" | null, "direct": true | false | null,
///                "checkable": true}, …]}
/// ```
///
/// `ecosystem` is the type of the package's URL, such as `cargo` or `pypi`. A `version` is a
/// range where the repository names no more, and `null` where it names none. `direct` is
/// `null` where the report does not tell. `checkable` is whether [`advisories`] can tell of
/// that version.
///
/// When GitHub has no report of the repository, or refuses the viewer it, the packages are those
/// that the repository's own files name (FR-DEP-10), and `files` tells which, as
/// [`files::read`] does. `available` is `false`, with no packages, when there are no files that
/// BuhTig can read either, and `files` is then `null` if GitHub refuses the viewer those too.
///
/// 202 while GitHub makes the report: ask again (FR-REPO-10). 202 with
/// `Retry-After` when GitHub takes no more requests for now, but soon will: ask again then. 204
/// for a visitor, when the shared cache holds none (FR-DEP-04). 404 for a repository that is
/// not one of [`repositories`]'. Its other statuses are those that [`data`] tells.
pub async fn packages(
    State(cache): State<Arc<Cache>>,
    viewer: Viewer,
    Path((org, repo)): Path<(String, String)>,
) -> Response {
    if !is_account_name(&org) || !is_repository_name(&repo) {
        return status(StatusCode::BAD_REQUEST);
    }
    // By the list, which tells what the viewer may see, when it was pushed to, and its name
    // as GitHub spells it.
    let list = match listed(&cache, viewer.clone(), &org).await {
        Ok(list) => list,
        Err(code) => return status(code),
    };
    let candidates = candidates(&list, ChronoUtc::now());
    let Some(repository) = candidates
        .iter()
        .find(|candidate| candidate.name.eq_ignore_ascii_case(&repo))
    else {
        return status(StatusCode::NOT_FOUND);
    };
    let dashboard = format!("/{org}");
    let pushed = Some(repository.pushed);
    tell_packages(&cache, &viewer, &dashboard, repository.full_name, pushed).await
}

/// `/-/api/repositories/{owner}/{repo}/dependencies`: the packages that the repository depends
/// on, as [`packages`] tells them, for its own dashboard (FR-DEP-09): so of any that the viewer
/// may see, a fork's, an archived one's and a user's too.
///
/// Its statuses are those of [`packages`], and those of [`crate::repositories::summary`], since
/// it reads the repository first.
pub async fn repository_packages(
    State(cache): State<Arc<Cache>>,
    viewer: Viewer,
    Path((owner, repo)): Path<(String, String)>,
) -> Response {
    let repository = match under(&cache, viewer, &owner, &repo).await {
        Ok(repository) => repository,
        Err(code) => return status(code),
    };
    tell_packages(
        &cache,
        &repository.viewer,
        &repository.dashboard,
        &repository.name,
        time(&repository.data, "pushed_at"),
    )
    .await
}

/// What [`packages`] answers of the repository `name`, as GitHub spells it, last `pushed` to
/// then, for `dashboard`.
async fn tell_packages(
    cache: &Cache,
    viewer: &Viewer,
    dashboard: &str,
    name: &str,
    pushed: Option<DateTimeUtc>,
) -> Response {
    let report = if may_fetch(viewer) {
        let mut report = cache
            .get_report(viewer, dashboard, &report_path(name), PACKAGES, pushed)
            .await;
        if is_refused(&report) {
            report = cache.get_files(viewer, dashboard, &tree_path(name)).await;
        }
        if is_refused(&report) {
            return respond(json!({
                "available": false,
                "fetched_at": null,
                "files": null,
                "packages": [],
            }));
        }
        if let Err(cache::Error::GitHub(github::Error::RateLimited { until })) = report
            && let Some(answer) = once_lifted(until, ChronoUtc::now())
        {
            return answer;
        }
        match data(report) {
            Ok(report) => report,
            Err(code) => return status(code),
        }
    } else {
        match held(cache, viewer, &[name]).await {
            Ok(held) => match held.into_iter().flatten().next() {
                Some(report) => report,
                None => return status(StatusCode::NO_CONTENT),
            },
            Err(error) => return unreadable(&error),
        }
    };
    let files = report.data.get("files");
    let has_read = files
        .and_then(|files| files.get("read"))
        .and_then(Value::as_array)
        .is_none_or(|read| !read.is_empty());
    let packages: Vec<Value> = packages_in(&report.data)
        .map(|package| {
            let mut told = package.clone();
            told["checkable"] = Package::read(package).is_some().into();
            told
        })
        .collect();
    respond(json!({
        "available": has_read,
        "fetched_at": report.fetched_at_iso(),
        "files": files,
        "packages": packages,
    }))
}

/// `/-/api/organizations/{org}/advisories?repositories=25`: the security advisories known of
/// the packages of as many of [`repositories`]' as it names, the first, that have been read
/// already (FR-DEP-06),
///
/// ```json
/// {"repositories": ["widget", …],
///  "advisories": [{"ecosystem": "npm", "name": "lodash", "version": "4.17.15",
///                  "id": "GHSA-…", "severity": "high", "summary": "…",
///                  "url": "https://github.com/advisories/GHSA-…",
///                  "patched": "4.17.21" | null}, …],
///  "unchecked": [{"ecosystem": "npm", "name": "left-pad", "version": "1.0.0"}, …]}
/// ```
///
/// `repositories` are those whose packages it looked up: those of any other are not known to be
/// free of vulnerabilities, however few `advisories` tell of.
///
/// Each package and version is as [`packages`] tells it. `unchecked` are the checkable ones
/// that BuhTig could not check this time, such as when GitHub failed or when there are too
/// many. `patched` is the first version without the flaw, where the advisory names one alone.
/// GitHub lists malware apart, which is not among them.
///
/// For a visitor, it tells what the shared cache holds, and the rest is `unchecked`
/// (FR-DEP-04). Its statuses are those of [`repositories`], and those that [`data`] tells
/// when GitHub answered nothing at all.
pub async fn advisories(
    State(cache): State<Arc<Cache>>,
    viewer: Viewer,
    Path(org): Path<String>,
    RawQuery(query): RawQuery,
) -> Response {
    let list = match listed(&cache, viewer.clone(), &org).await {
        Ok(list) => list,
        Err(code) => return status(code),
    };
    let mut candidates = candidates(&list, ChronoUtc::now());
    candidates.truncate(asked(query.as_deref()));
    let names: Vec<&str> = candidates.iter().map(|one| one.full_name).collect();
    tell_advisories(&cache, &viewer, &format!("/{org}"), &names).await
}

/// `/-/api/repositories/{owner}/{repo}/advisories`: the security advisories known of the
/// packages of the repository, once [`repository_packages`] has read them, as [`advisories`]
/// tells them, whose `repositories` then are it alone, or none if they were not read.
///
/// Its statuses are those of [`crate::repositories::summary`], and those that [`data`] tells
/// when GitHub answered nothing at all.
pub async fn repository_advisories(
    State(cache): State<Arc<Cache>>,
    viewer: Viewer,
    Path((owner, repo)): Path<(String, String)>,
) -> Response {
    let repository = match under(&cache, viewer, &owner, &repo).await {
        Ok(repository) => repository,
        Err(code) => return status(code),
    };
    let (viewer, dashboard) = (&repository.viewer, &repository.dashboard);
    tell_advisories(&cache, viewer, dashboard, &[&repository.name]).await
}

/// What [`advisories`] answers of the packages of the repositories `full_names`, as GitHub
/// spells them `owner/repo`, for `dashboard`.
async fn tell_advisories(
    cache: &Arc<Cache>,
    viewer: &Viewer,
    dashboard: &str,
    full_names: &[&str],
) -> Response {
    let mut packages = BTreeSet::new();
    let mut repositories = Vec::new();
    // A few at a time, so that the reports of many repositories are never all in memory.
    for full_names in full_names.chunks(REPOSITORIES) {
        match held(cache, viewer, full_names).await {
            Ok(held) => {
                for (full_name, held) in full_names.iter().zip(held) {
                    if let (false, Some((_, name))) = (held.is_empty(), names(full_name)) {
                        repositories.push(name);
                    }
                    // Of both, should it hold both, since either may be what a viewer sees:
                    // GitHub may refuse one viewer the report that it gave another.
                    for report in held {
                        packages.extend(packages_in(&report.data).filter_map(Package::read));
                    }
                }
            }
            Err(error) => return unreadable(&error),
        }
    }
    match check(cache, viewer, dashboard, &subjects(packages)).await {
        Ok(mut body) => {
            body["repositories"] = repositories.into();
            respond(body)
        }
        Err(code) => status(code),
    }
}

/// What the viewer's own scope holds of the packages of each of the repositories `full_names`,
/// however old, without asking GitHub: its report, then what its own files tell.
async fn held(
    cache: &Cache,
    viewer: &Viewer,
    full_names: &[&str],
) -> Result<Vec<Vec<Cached<Value>>>, cache::Error> {
    let reports: Vec<github::Path> = full_names.iter().map(|name| report_path(name)).collect();
    let trees: Vec<github::Path> = full_names.iter().map(|name| tree_path(name)).collect();
    let reports = cache.stored_reports(viewer, &reports, PACKAGES).await?;
    let files = cache.stored_files(viewer, &trees).await?;
    Ok(reports
        .into_iter()
        .zip(files)
        .map(|(report, files)| report.into_iter().chain(files).collect())
        .collect())
}

/// Whether GitHub has nothing of the repository's at that path, or refuses the viewer it.
fn is_refused(report: &Result<Outcome<Value>, cache::Error>) -> bool {
    matches!(
        report,
        Err(cache::Error::GitHub(
            github::Error::NotFound
                | github::Error::Forbidden { .. }
                | github::Error::SsoRequired { .. },
        ))
    )
}

/// Whether the viewer may have BuhTig ask GitHub for reports and advisories (FR-DEP-04).
fn may_fetch(viewer: &Viewer) -> bool {
    matches!(viewer, Viewer::SignedIn { .. } | Viewer::TokenUser { .. })
}

/// The answer to ask again once a rate limit that holds `until` then has lifted, if that is soon:
/// 202 with `Retry-After`, in whole seconds, rounded up, so that it is not too soon still.
fn once_lifted(until: DateTimeUtc, now: DateTimeUtc) -> Option<Response> {
    let wait = until - now;
    let seconds = ((wait.num_milliseconds().max(0) + 999) / 1000).max(1);
    let after = [(header::RETRY_AFTER, seconds.to_string())];
    (wait <= WORTH_WAITING).then(|| (after, status(StatusCode::ACCEPTED)).into_response())
}

/// How many repositories a query asks about, with `repositories=50`.
fn asked(query: Option<&str>) -> usize {
    url::form_urlencoded::parse(query.unwrap_or_default().as_bytes())
        .find(|(key, _)| key == "repositories")
        .and_then(|(_, value)| value.parse().ok())
        .unwrap_or(REPOSITORIES)
}

/// The answer when the cache cannot be read.
fn unreadable(error: &cache::Error) -> Response {
    error!("cannot read held dependencies: {error}");
    status(StatusCode::SERVICE_UNAVAILABLE)
}

/// The path of the dependency report of the repository `name`, as GitHub spells it.
fn report_path(name: &str) -> github::Path {
    path_under(name, &["dependency-graph", "sbom"])
}

/// The path of every file of the repository `name`, as GitHub spells it, at the last commit of
/// its default branch, as [`files::read`] takes it.
fn tree_path(name: &str) -> github::Path {
    path_under(name, &["git", "trees", "HEAD"]).query("recursive", "1")
}

/// The packages of a report as [`packages_of`] keeps them, or as [`files::read`] makes them.
fn packages_in(report: &Value) -> impl Iterator<Item = &Value> {
    report
        .get("packages")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
}

/// What BuhTig keeps of a dependency report in SPDX's JSON: each package once, by ecosystem,
/// name and version, without the repository itself, which the report lists among them.
///
/// The report tells which packages depend on which. But for some ecosystems, as for Cargo's,
/// GitHub has the repository depend on them all, so that those say nothing of which it names
/// itself: a package's `direct` is told only if another of its ecosystem is depended on by a
/// package.
fn packages_of(report: Value) -> Value {
    let report = report.get("sbom").unwrap_or(&report);
    let list = |key: &str| report.get(key).and_then(Value::as_array);
    let related = |kind: &'static str| {
        list("relationships")
            .into_iter()
            .flatten()
            .filter(move |relation| text(relation, "relationshipType") == Some(kind))
            .filter_map(|relation| {
                Some((
                    text(relation, "spdxElementId")?,
                    text(relation, "relatedSpdxElement")?,
                ))
            })
    };
    let roots: HashSet<&str> = related("DESCRIBES").map(|(_, root)| root).collect();
    let mut direct = HashSet::new();
    let mut indirect = HashSet::new();
    for (from, to) in related("DEPENDS_ON") {
        if roots.contains(from) {
            direct.insert(to);
        } else {
            indirect.insert(to);
        }
    }
    let described: Vec<(&str, &str, &Value)> = list("packages")
        .into_iter()
        .flatten()
        .filter_map(|package| {
            let id = text(package, "SPDXID")?;
            (!roots.contains(id)).then_some((id, ecosystem(package)?, package))
        })
        .collect();
    let told: HashSet<&str> = described
        .iter()
        .filter(|(id, _, _)| indirect.contains(id))
        .map(|(_, ecosystem, _)| *ecosystem)
        .collect();

    // By ecosystem, name and version, the license and whether it is direct.
    type Key<'a> = (&'a str, &'a str, Option<&'a str>);
    let mut packages: BTreeMap<Key, (Option<&str>, Option<bool>)> = BTreeMap::new();
    for (id, ecosystem, package) in described {
        let Some(name) = short(package, "name") else {
            continue;
        };
        let version = short(package, "versionInfo");
        let license = ["licenseConcluded", "licenseDeclared"]
            .into_iter()
            .find_map(|key| {
                short(package, key).filter(|license| !["NOASSERTION", "NONE"].contains(license))
            });
        let is_direct = told.contains(ecosystem).then(|| direct.contains(id));
        let kept = packages
            .entry((ecosystem, name, version))
            .or_insert((license, is_direct));
        kept.0 = kept.0.or(license);
        // Named by the repository itself at least once.
        kept.1 = kept.1.max(is_direct);
    }
    let packages: Vec<Value> = packages
        .into_iter()
        .map(|((ecosystem, name, version), (license, direct))| {
            json!({
                "ecosystem": ecosystem,
                "name": name,
                "version": version,
                "license": license,
                "direct": direct,
            })
        })
        .collect();
    json!({ "packages": packages })
}

/// The text at `key` of a package, unless there is none, or more than any has.
fn short<'a>(package: &'a Value, key: &str) -> Option<&'a str> {
    text(package, key)
        .map(str::trim)
        .filter(|text| !text.is_empty() && text.len() <= LONGEST)
}

/// The type of a package's URL, such as `npm` of `pkg:npm/lodash@4.17.15`, in SPDX's JSON.
fn ecosystem(package: &Value) -> Option<&str> {
    package
        .get("externalRefs")?
        .as_array()?
        .iter()
        .filter(|reference| text(reference, "referenceType") == Some("purl"))
        .find_map(|reference| {
            let url = text(reference, "referenceLocator")?.strip_prefix("pkg:")?;
            let (kind, _) = url.split_once('/')?;
            let is_type = !kind.is_empty()
                && kind.len() <= 32
                && kind
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || b".+-".contains(&byte));
            is_type.then_some(kind)
        })
}

/// What GitHub's advisories call the ecosystem of a package URL's type, for those that they
/// tell of.
fn advised(ecosystem: &str) -> Option<&'static str> {
    Some(match ecosystem {
        "cargo" => "rust",
        "composer" => "composer",
        "gem" => "rubygems",
        "githubactions" => "actions",
        "golang" => "go",
        "hex" => "erlang",
        "maven" => "maven",
        "npm" => "npm",
        "nuget" => "nuget",
        "pub" => "pub",
        "pypi" => "pip",
        "swift" => "swift",
        _ => return None,
    })
}

/// One version of a package that GitHub can be asked about.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord)]
struct Package {
    /// The type of its URL, and what GitHub's advisories call that.
    ecosystem: String,
    advised: &'static str,
    name: String,
    version: String,
}

impl Package {
    /// The package that [`packages_of`] kept as `package`, if GitHub can be asked about it:
    /// one of an ecosystem that advisories tell of, at one exact version.
    fn read(package: &Value) -> Option<Package> {
        let ecosystem = text(package, "ecosystem")?;
        let advised = advised(ecosystem)?;
        let name = text(package, "name")?;
        let version = text(package, "version")?;
        let can_be_asked = !name.contains(|c: char| c == ',' || c.is_whitespace())
            // Only a scope starts with one, as in `@angular/core`. Another would start the
            // version.
            && !name.get(1..)?.contains('@');
        (can_be_asked && is_exact(ecosystem, version)).then(|| Package {
            ecosystem: ecosystem.to_owned(),
            advised,
            name: name.to_owned(),
            version: version.to_owned(),
        })
    }

    /// What GitHub is asked about the package as. GitHub finds an advisory only by the name
    /// as the advisory spells it, letter case and all, and its advisories spell some names in
    /// more than one way, such as `Django` and `django`. So a name of an ecosystem that takes
    /// several spellings for one is asked about in each that advisories are likely to have.
    fn spellings(&self) -> BTreeSet<String> {
        let mut spellings = BTreeSet::from([self.name.clone(), self.canonical()]);
        if self.advised == "pip" {
            let lower = self.name.to_lowercase();
            let mut letters = lower.chars();
            if let Some(first) = letters.next() {
                spellings.insert(first.to_uppercase().chain(letters).collect());
            }
            spellings.insert(lower);
        }
        spellings
    }

    fn canonical(&self) -> String {
        canonical(self.advised, &self.name)
    }
}

/// The one spelling of all those that name the same package as `name` does in `ecosystem`, as
/// GitHub's advisories call it.
fn canonical(ecosystem: &str, name: &str) -> String {
    match ecosystem {
        "composer" | "nuget" => name.to_lowercase(),
        // Runs of hyphens, underscores and periods are all one hyphen (PEP 503).
        "pip" => name
            .to_lowercase()
            .split(['-', '_', '.'])
            .filter(|part| !part.is_empty())
            .collect::<Vec<_>>()
            .join("-"),
        // An action may be in a folder of its repository, which is what has versions.
        "actions" => name
            .to_lowercase()
            .splitn(3, '/')
            .take(2)
            .collect::<Vec<_>>()
            .join("/"),
        _ => name.to_owned(),
    }
}

/// Whether `version` is one version, rather than a range, a branch or a commit, which GitHub
/// cannot place among the versions that an advisory affects.
fn is_exact(ecosystem: &str, version: &str) -> bool {
    let number = version.strip_prefix('v').unwrap_or(version);
    let is_version = number.starts_with(|c: char| c.is_ascii_digit())
        && number
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || b".+_-!".contains(&byte))
        && !number.split('.').any(|part| part.eq_ignore_ascii_case("x"));
    let is_commit =
        matches!(number.len(), 40 | 64) && number.bytes().all(|byte| byte.is_ascii_hexdigit());
    // An action's `4` is the latest of its versions 4, whichever that is.
    let is_whole = ecosystem != "githubactions" || number.split('.').count() >= 3;
    is_version && !is_commit && is_whole
}

/// A version of a package to ask GitHub about, for every package that it is one of, such as
/// two actions of one repository.
#[derive(Debug, PartialEq)]
struct Subject {
    /// As GitHub's advisories call it.
    ecosystem: &'static str,
    canonical: String,
    version: String,
    /// What it is asked about as.
    spellings: BTreeSet<String>,
    packages: Vec<Package>,
}

impl Subject {
    /// The entries of `advisory` about the package, of whatever version.
    fn entries<'a>(&'a self, advisory: &'a Value) -> impl Iterator<Item = &'a Value> {
        advisory
            .get("vulnerabilities")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter(|entry| {
                entry.get("package").is_some_and(|package| {
                    text(package, "ecosystem") == Some(self.ecosystem)
                        && text(package, "name")
                            .is_some_and(|name| canonical(self.ecosystem, name) == self.canonical)
                })
            })
    }

    /// What [`advisories`] tells of `advisory`, for each of the packages.
    fn told<'a>(&'a self, advisory: &'a Value) -> impl Iterator<Item = Value> + 'a {
        let mut entries = self.entries(advisory);
        // Of several, BuhTig cannot tell which is of this version.
        let patched = match (entries.next(), entries.next()) {
            (Some(entry), None) => text(entry, "first_patched_version"),
            _ => None,
        };
        let severity = text(advisory, "severity")
            .filter(|severity| ["low", "medium", "high", "critical"].contains(severity))
            .unwrap_or("unknown");
        self.packages.iter().map(move |package| {
            json!({
                "ecosystem": package.ecosystem,
                "name": package.name,
                "version": package.version,
                "id": text(advisory, "ghsa_id"),
                "severity": severity,
                "summary": text(advisory, "summary"),
                "url": page(advisory.get("html_url")),
                "patched": patched,
            })
        })
    }
}

/// What to ask GitHub about, of `packages`, by ecosystem, name and version.
fn subjects(packages: BTreeSet<Package>) -> Vec<Subject> {
    let mut subjects: BTreeMap<(&'static str, String, String), Subject> = BTreeMap::new();
    for package in packages {
        let canonical = package.canonical();
        let key = (package.advised, canonical.clone(), package.version.clone());
        let subject = subjects.entry(key).or_insert_with(|| Subject {
            ecosystem: package.advised,
            canonical,
            version: package.version.clone(),
            spellings: BTreeSet::new(),
            packages: Vec::new(),
        });
        subject.spellings.extend(package.spellings());
        subject.packages.push(package);
    }
    subjects.into_values().collect()
}

/// The request for the advisories that affect any of `subjects`, all of one ecosystem.
fn advisories_path(subjects: &[&Subject]) -> github::Path {
    let affects: Vec<String> = subjects
        .iter()
        .flat_map(|subject| {
            subject
                .spellings
                .iter()
                .map(|name| format!("{name}@{}", subject.version))
        })
        .collect();
    let ecosystem = subjects
        .first()
        .map_or("other", |subject| subject.ecosystem);
    github::Path::new(["advisories"])
        .expect("the segment is neither empty nor dots")
        .query("ecosystem", ecosystem)
        .query("affects", &affects.join(","))
}

/// `subjects`, by their places, in the requests to ask GitHub about them in: each of one
/// ecosystem, as GitHub takes one at a time, of few enough to fit, and of no more than one
/// version of any package, so that an advisory that names the package is about that version.
fn batches(subjects: &[Subject]) -> Vec<Vec<usize>> {
    // The first version of each package, then the second of those with two, and so on.
    let mut rounds: BTreeMap<(&str, usize), Vec<usize>> = BTreeMap::new();
    let mut versions: HashMap<(&str, &str), usize> = HashMap::new();
    for (place, subject) in subjects.iter().enumerate() {
        let round = versions
            .entry((subject.ecosystem, &subject.canonical))
            .or_default();
        rounds
            .entry((subject.ecosystem, *round))
            .or_default()
            .push(place);
        *round += 1;
    }
    let mut batches = Vec::new();
    for places in rounds.into_values() {
        let mut batch: Vec<usize> = Vec::new();
        for place in places {
            let mut with: Vec<&Subject> = batch.iter().map(|place| &subjects[*place]).collect();
            with.push(&subjects[place]);
            let names: usize = with.iter().map(|subject| subject.spellings.len()).sum();
            if !batch.is_empty()
                && (names > NAMES_AT_ONCE
                    || advisories_path(&with).to_string().len() > LONGEST_PATH)
            {
                batches.push(std::mem::take(&mut batch));
            }
            batch.push(place);
        }
        batches.push(batch);
    }
    batches
}

/// What [`advisories`] answers of `subjects`, or the status that says why GitHub told nothing
/// of any.
///
/// GitHub answers with the advisories that affect any of the versions asked about, without
/// saying which. An advisory that names one of the packages asked about is about that one's
/// version. One that names several, as those of packages released together do, may affect only
/// some of the versions asked about, so each of them is asked about again, alone.
async fn check(
    cache: &Arc<Cache>,
    viewer: &Viewer,
    dashboard: &str,
    subjects: &[Subject],
) -> Result<Value, StatusCode> {
    let batches = batches(subjects);
    let (asked, left) = batches.split_at(batches.len().min(BATCHES));
    let mut unchecked: BTreeSet<usize> = left.iter().flatten().copied().collect();
    let mut found: BTreeMap<usize, Vec<Value>> = BTreeMap::new();
    let mut several: BTreeSet<usize> = BTreeSet::new();

    let answers = read(cache, viewer, dashboard, subjects, asked).await;
    let failure = answers.iter().find_map(|answer| answer.as_ref().err());
    if let Some(code) = failure
        && answers.iter().all(Result::is_err)
    {
        return Err(*code);
    }
    for (batch, answer) in asked.iter().zip(answers) {
        let Ok(Some(list)) = answer else {
            unchecked.extend(batch);
            continue;
        };
        if list.truncated {
            unchecked.extend(batch);
        }
        for advisory in standing(&list) {
            let named: Vec<usize> = batch
                .iter()
                .copied()
                .filter(|place| subjects[*place].entries(advisory).next().is_some())
                .collect();
            match named.as_slice() {
                [place] => found
                    .entry(*place)
                    .or_default()
                    .extend(subjects[*place].told(advisory)),
                // It affects one of them, but there is no telling which.
                [] => unchecked.extend(batch),
                places => several.extend(places),
            }
        }
    }

    let several: Vec<Vec<usize>> = several.into_iter().map(|place| vec![place]).collect();
    let (alone, left) = several.split_at(several.len().min(ALONE));
    unchecked.extend(left.iter().flatten());
    let answers = read(cache, viewer, dashboard, subjects, alone).await;
    for (place, answer) in alone.iter().flatten().zip(answers) {
        let Ok(Some(list)) = answer else {
            unchecked.insert(*place);
            continue;
        };
        if list.truncated {
            unchecked.insert(*place);
        }
        // All that affect it, those found before among them.
        let told = standing(&list)
            .flat_map(|advisory| subjects[*place].told(advisory))
            .collect();
        found.insert(*place, told);
    }

    let unchecked: Vec<Value> = unchecked
        .into_iter()
        .flat_map(|place| &subjects[place].packages)
        .map(|package| {
            json!({
                "ecosystem": package.ecosystem,
                "name": package.name,
                "version": package.version,
            })
        })
        .collect();
    let found: Vec<Value> = found.into_values().flatten().collect();
    Ok(json!({ "advisories": found, "unchecked": unchecked }))
}

/// The advisories of `list` that GitHub has not withdrawn, which it lists with the others.
fn standing(list: &List) -> impl Iterator<Item = &Value> {
    list.items
        .iter()
        .filter(|advisory| advisory.get("withdrawn_at").is_none_or(Value::is_null))
}

/// The advisories that affect the subjects of each of `batches`, in their order, a few at a
/// time: `None` for those that a visitor may not have BuhTig ask for and that the cache does
/// not hold, or the status that says why there are none.
async fn read(
    cache: &Arc<Cache>,
    viewer: &Viewer,
    dashboard: &str,
    subjects: &[Subject],
    batches: &[Vec<usize>],
) -> Vec<Result<Option<List>, StatusCode>> {
    let reads = Arc::new(Semaphore::new(READS_AT_ONCE));
    let mut tasks = JoinSet::new();
    for (index, batch) in batches.iter().enumerate() {
        let (cache, viewer, reads) = (cache.clone(), viewer.clone(), reads.clone());
        let dashboard = dashboard.to_owned();
        let batch: Vec<&Subject> = batch.iter().map(|place| &subjects[*place]).collect();
        let path = advisories_path(&batch);
        tasks.spawn(async move {
            let _read = reads.acquire_owned().await;
            let list = if may_fetch(&viewer) {
                let read = cache.get_long_list_of(
                    &viewer,
                    &dashboard,
                    &path,
                    ADVISORIES,
                    &ADVISORY_FIELDS,
                );
                match read.await {
                    Ok(Outcome::Computing) => Ok(None),
                    read => data(read).map(|list| Some(list.data)),
                }
            } else {
                cache
                    .stored_long_list_of(&viewer, &path, ADVISORIES, &ADVISORY_FIELDS)
                    .await
                    .map(|list| list.map(|list| list.data))
                    .map_err(|error| {
                        error!("cannot read held advisories: {error}");
                        StatusCode::SERVICE_UNAVAILABLE
                    })
            };
            (index, list)
        });
    }
    let mut read: Vec<Result<Option<List>, StatusCode>> =
        batches.iter().map(|_| Ok(None)).collect();
    while let Some(done) = tasks.join_next().await {
        match done {
            Ok((index, list)) => read[index] = list,
            // Only if a read panicked, which its request then does too.
            Err(error) => std::panic::resume_unwind(error.into_panic()),
        }
    }
    read
}

#[cfg(test)]
mod tests {
    use base64::Engine;
    use std::time::Duration;

    use axum::body::{Bytes, to_bytes};
    use axum::http::{HeaderMap, Response as Answer};

    use super::*;
    use crate::config::{CacheConfig, DatabaseConfig, LimitsConfig, Secret};
    use crate::db;
    use crate::github::stub::{Stub, answer, client};
    use crate::test_cluster::cluster;
    use crate::visitors::Visitor;

    const FILES: &str = "https://account.blob.core.windows.net";

    /// A package in a report, whose SPDX ID is `id`.
    fn spdx(id: &str, url: &str, name: &str, version: &str, license: &str) -> Value {
        json!({
            "SPDXID": id, "name": name, "versionInfo": version, "licenseConcluded": license,
            "externalRefs": [{"referenceCategory": "PACKAGE-MANAGER", "referenceType": "purl",
                              "referenceLocator": url}],
        })
    }

    /// A report of a repository with `packages`, whose dependencies are `depends`, from one
    /// SPDX ID to another. The repository's own is `root`.
    fn report(packages: &[Value], depends: &[(&str, &str)]) -> Value {
        let mut all = vec![spdx(
            "root",
            "pkg:github/acme/widget@main",
            "com.github.acme/widget",
            "main",
            "MIT",
        )];
        all.extend_from_slice(packages);
        let mut relationships = vec![json!({
            "spdxElementId": "SPDXRef-DOCUMENT", "relatedSpdxElement": "root",
            "relationshipType": "DESCRIBES",
        })];
        relationships.extend(depends.iter().map(|(from, to)| {
            json!({"spdxElementId": from, "relatedSpdxElement": to, "relationshipType": "DEPENDS_ON"})
        }));
        json!({"spdxVersion": "SPDX-2.3", "packages": all, "relationships": relationships})
    }

    #[test]
    fn a_report_tells_its_packages_and_which_the_repository_names_itself() {
        let kept = packages_of(report(
            &[
                spdx(
                    "a",
                    "pkg:npm/%40types/node@20.1.0",
                    "@types/node",
                    "20.1.0",
                    "MIT",
                ),
                spdx(
                    "b",
                    "pkg:npm/lodash@4.17.15",
                    "lodash",
                    "4.17.15",
                    "NOASSERTION",
                ),
                // Both named by the repository and depended on by another.
                spdx("c", "pkg:npm/minimist@1.2.0", "minimist", "1.2.0", "MIT"),
                // GitHub has the repository depend on every crate, whichever it names.
                spdx("d", "pkg:cargo/serde", "serde", ">= 1.0.0,< 2.0.0", ""),
                spdx(
                    "e",
                    "pkg:cargo/itoa@1.0.1",
                    "itoa",
                    "1.0.1",
                    "MIT OR Apache-2.0",
                ),
                // Neither a name nor a type to tell.
                spdx("f", "pkg:npm/nameless@1.0.0", "", "1.0.0", "MIT"),
                spdx("g", "https://example.com/", "typeless", "1.0.0", "MIT"),
            ],
            &[
                ("root", "a"),
                ("a", "b"),
                ("root", "c"),
                ("b", "c"),
                ("root", "d"),
                ("root", "e"),
            ],
        ));
        assert_eq!(
            kept,
            json!({"packages": [
                {"ecosystem": "cargo", "name": "itoa", "version": "1.0.1",
                 "license": "MIT OR Apache-2.0", "direct": null},
                {"ecosystem": "cargo", "name": "serde", "version": ">= 1.0.0,< 2.0.0",
                 "license": null, "direct": null},
                {"ecosystem": "npm", "name": "@types/node", "version": "20.1.0",
                 "license": "MIT", "direct": true},
                {"ecosystem": "npm", "name": "lodash", "version": "4.17.15",
                 "license": null, "direct": false},
                {"ecosystem": "npm", "name": "minimist", "version": "1.2.0",
                 "license": "MIT", "direct": true},
            ]})
        );
        for odd in [
            Value::Null,
            json!([]),
            json!({"packages": 7}),
            json!({"packages": ["x"]}),
        ] {
            assert_eq!(packages_of(odd), json!({ "packages": [] }));
        }
    }

    #[test]
    fn only_exact_versions_can_be_checked() {
        for (ecosystem, version, exact) in [
            ("npm", "4.17.15", true),
            ("npm", "^4.17.0", false),
            ("npm", "~6.0.2", false),
            ("npm", "1.x", false),
            ("npm", "*", false),
            ("npm", "latest", false),
            ("cargo", ">= 0.26.0,< 0.27.0", false),
            ("gem", "~> 2.0", false),
            ("maven", "1.0-beta-3", true),
            ("maven", "[1.0,2.0)", false),
            ("golang", "v0.0.0-20180306012644-bacd9c7ef1dd", true),
            ("pypi", "1!2.0", true),
            ("githubactions", "4.1.0", true),
            ("githubactions", "v4.1.0", true),
            ("githubactions", "4", false),
            ("githubactions", "4.*.*", false),
            (
                "githubactions",
                "3d3c42e5aac5ba805825da76410c181273ba90b1",
                false,
            ),
            (
                "composer",
                "3d3c42e5aac5ba805825da76410c181273ba90b1",
                false,
            ),
            ("npm", "", false),
        ] {
            let package = json!({"ecosystem": ecosystem, "name": "name", "version": version});
            assert_eq!(
                Package::read(&package).is_some(),
                exact,
                "{ecosystem} {version}"
            );
        }
        for (ecosystem, name) in [
            ("deb", "curl"),
            ("npm", "a,b"),
            ("npm", "a@b"),
            ("npm", "a b"),
        ] {
            let package = json!({"ecosystem": ecosystem, "name": name, "version": "1.0.0"});
            assert_eq!(Package::read(&package), None, "{ecosystem} {name}");
        }
    }

    fn package(ecosystem: &str, name: &str, version: &str) -> Package {
        Package::read(&json!({"ecosystem": ecosystem, "name": name, "version": version})).unwrap()
    }

    #[test]
    fn names_are_asked_about_as_advisories_may_spell_them() {
        let spellings = |ecosystem, name| -> Vec<String> {
            package(ecosystem, name, "1.0.0")
                .spellings()
                .into_iter()
                .collect()
        };
        assert_eq!(spellings("pypi", "django"), ["Django", "django"]);
        assert_eq!(
            spellings("pypi", "Ruamel_Yaml"),
            ["Ruamel_Yaml", "Ruamel_yaml", "ruamel-yaml", "ruamel_yaml"]
        );
        assert_eq!(
            spellings("nuget", "Newtonsoft.Json"),
            ["Newtonsoft.Json", "newtonsoft.json"]
        );
        assert_eq!(
            spellings("githubactions", "github/codeql-action/init"),
            ["github/codeql-action", "github/codeql-action/init"]
        );
        assert_eq!(spellings("npm", "@types/Node"), ["@types/Node"]);
        assert_eq!(
            spellings("golang", "github.com/Foo/bar"),
            ["github.com/Foo/bar"]
        );
    }

    #[test]
    fn requests_fit_and_hold_one_version_of_each_package() {
        let mut packages = BTreeSet::new();
        for n in 0..250 {
            packages.insert(package(
                "npm",
                &format!("a-package-of-some-length-{n}"),
                "1.0.0",
            ));
        }
        packages.insert(package("npm", "a-package-of-some-length-7", "2.0.0"));
        packages.insert(package("cargo", "serde", "1.0.0"));
        // One package, in two spellings.
        packages.insert(package("pypi", "Django", "3.2.0"));
        packages.insert(package("pypi", "django", "3.2.1"));
        packages.insert(package("pypi", "django", "3.2.0"));
        let subjects = subjects(packages);
        assert_eq!(
            subjects.len(),
            254,
            "the two spellings of one version are one"
        );
        let batches = batches(&subjects);
        let mut places: Vec<usize> = batches.iter().flatten().copied().collect();
        places.sort_unstable();
        assert_eq!(
            places,
            (0..254).collect::<Vec<_>>(),
            "each is asked about once"
        );
        for batch in &batches {
            let batch: Vec<&Subject> = batch.iter().map(|place| &subjects[*place]).collect();
            assert!(
                batch
                    .iter()
                    .map(|subject| subject.spellings.len())
                    .sum::<usize>()
                    <= 100
            );
            assert!(advisories_path(&batch).to_string().len() <= LONGEST_PATH);
            let ecosystems: HashSet<_> = batch.iter().map(|subject| subject.ecosystem).collect();
            assert_eq!(ecosystems.len(), 1);
            let names: HashSet<_> = batch.iter().map(|subject| &subject.canonical).collect();
            assert_eq!(names.len(), batch.len());
        }
    }

    async fn cache(stub: &Arc<Stub>) -> Arc<Cache> {
        let cluster = cluster();
        let database = cluster.create_database();
        let db = db::connect(&DatabaseConfig {
            url: Secret::new(url::Url::parse(&cluster.url(&database)).unwrap()),
            max_connections: 10,
        })
        .await
        .unwrap();
        db::migrate(&db).await.unwrap();
        Arc::new(Cache::new(
            db,
            Arc::new(client(stub)),
            &CacheConfig {
                ttl: Duration::from_secs(900),
                retention: Duration::from_secs(30 * 24 * 60 * 60),
            },
            &LimitsConfig {
                org_repositories: 1000,
                visitor_fetches_per_hour: 30,
            },
        ))
    }

    fn visitor() -> Viewer {
        Viewer::Visitor(Visitor::of(
            "203.0.113.1".parse().unwrap(),
            &HeaderMap::new(),
        ))
    }

    fn signed_in() -> Viewer {
        Viewer::SignedIn {
            user_id: 1,
            sign_in: Secret::new("sign-in".to_owned()),
        }
    }

    async fn read_body(response: Response) -> (StatusCode, Value) {
        let code = response.status();
        let body = to_bytes(response.into_body(), usize::MAX).await.unwrap();
        (code, serde_json::from_slice(&body).unwrap_or(Value::Null))
    }

    async fn ask_packages(cache: &Arc<Cache>, viewer: Viewer, repo: &str) -> (StatusCode, Value) {
        let path = Path(("acme".to_owned(), repo.to_owned()));
        read_body(packages(State(cache.clone()), viewer, path).await).await
    }

    async fn ask_advisories(cache: &Arc<Cache>, viewer: Viewer) -> (StatusCode, Value) {
        let path = Path("acme".to_owned());
        let query = RawQuery(Some("repositories=25".to_owned()));
        read_body(advisories(State(cache.clone()), viewer, path, query).await).await
    }

    fn advisory(id: &str, severity: &str, entries: &[(&str, &str)]) -> Value {
        let entries: Vec<Value> = entries
            .iter()
            .map(|(name, patched)| {
                json!({"package": {"ecosystem": "npm", "name": name},
                       "vulnerable_version_range": "< 9", "first_patched_version": patched})
            })
            .collect();
        json!({"ghsa_id": id, "severity": severity, "summary": format!("About {id}"),
               "html_url": format!("https://github.com/advisories/{id}"),
               "withdrawn_at": null, "vulnerabilities": entries, "description": "long"})
    }

    /// GitHub with the organization `acme`: `widget`, with packages of npm's; `hidden`, whose
    /// report GitHub refuses; `slow`, whose report is never ready; and a fork.
    fn github() -> Arc<Stub> {
        github_whose_advisories(200)
    }

    /// [`github`], which answers requests for advisories with `status`.
    fn github_whose_advisories(status: u16) -> Arc<Stub> {
        let pushed = (ChronoUtc::now() - TimeDelta::days(3)).to_rfc3339();
        let repository = |name: &str, stars: u64, fork: bool| {
            json!({"name": name, "full_name": format!("acme/{name}"), "stargazers_count": stars,
                   "pushed_at": pushed, "fork": fork, "archived": false, "visibility": "public"})
        };
        let list = json!([
            repository("hidden", 5, false),
            repository("widget", 9, false),
            repository("slow", 1, false),
            repository("fork", 50, true),
        ])
        .to_string();
        let widget = report(
            &[
                spdx("a", "pkg:npm/core@1.0.0", "core", "1.0.0", "MIT"),
                spdx("b", "pkg:npm/helper@8.0.0", "helper", "8.0.0", "MIT"),
                spdx("c", "pkg:npm/lodash@4.17.15", "lodash", "4.17.15", "MIT"),
                spdx("d", "pkg:npm/ranged", "ranged", "^1.0.0", "MIT"),
            ],
            &[("root", "a"), ("a", "b"), ("root", "c"), ("root", "d")],
        )
        .to_string();
        let ok = |body: &str| answer(200, &[], body);
        Stub::new(move |request| -> Result<Answer<Bytes>, github::Error> {
            let url = url::Url::parse(&request.uri().to_string()).unwrap();
            if url.host_str() != Some("api.github.com") {
                return ok(&widget);
            }
            let start = |id: &str| {
                let url = format!("https://api.github.com/reports/{id}");
                answer(201, &[], &json!({ "sbom_url": url }).to_string())
            };
            match url.path() {
                // An archived one, which the organization's tab leaves out.
                "/repos/acme/widget" | "/repos/ACME/Widget" => ok(&json!({
                    "name": "widget", "full_name": "acme/widget", "pushed_at": pushed,
                    "archived": true, "visibility": "public",
                })
                .to_string()),
                // Without a report, but with files that tell.
                "/repos/acme/graphless" => {
                    ok(r#"{"name": "graphless", "full_name": "acme/graphless"}"#)
                }
                "/repos/acme/graphless/git/trees/HEAD" => ok(&json!({"truncated": false, "tree": [
                    {"path": "app/package-lock.json", "type": "blob", "sha": "b1", "size": 99},
                    {"path": "app/build.gradle", "type": "blob", "sha": "b2", "size": 99},
                ]})
                .to_string()),
                "/repos/acme/graphless/git/blobs/b1" => {
                    let lock = r#"{"packages": {"": {"dependencies": {"lodash": "^4"}},
                        "node_modules/lodash": {"version": "4.17.15", "license": "MIT"}}}"#;
                    let content = base64::engine::general_purpose::STANDARD.encode(lock);
                    ok(&json!({"encoding": "base64", "content": content}).to_string())
                }
                // Without either, as an empty one is.
                "/repos/acme/empty" => ok(r#"{"name": "empty", "full_name": "acme/empty"}"#),
                "/repos/acme/empty/git/trees/HEAD" => {
                    answer(409, &[], r#"{"message": "Git Repository is empty."}"#)
                }
                "/repos/acme/hidden" => {
                    ok(r#"{"name": "hidden", "full_name": "acme/hidden", "pushed_at": null}"#)
                }
                "/orgs/acme" => ok(r#"{"login": "acme", "type": "Organization"}"#),
                "/orgs/acme/repos" => ok(&list),
                "/repos/acme/widget/dependency-graph/sbom/generate-report" => start("widget"),
                "/repos/acme/slow/dependency-graph/sbom/generate-report" => start("slow"),
                "/reports/widget" => answer(302, &[("location", &format!("{FILES}/widget"))], ""),
                "/reports/slow" => answer(202, &[], ""),
                "/advisories" if status != 200 => answer(status, &[], ""),
                "/advisories" => {
                    let affects = url
                        .query_pairs()
                        .find(|(key, _)| key == "affects")
                        .unwrap()
                        .1;
                    let asks = |name: &str| affects.split(',').any(|one| one == name);
                    let mut advisories = Vec::new();
                    if asks("lodash@4.17.15") {
                        advisories.push(advisory("GHSA-lodash", "high", &[("lodash", "4.17.21")]));
                        let mut withdrawn = advisory("GHSA-gone", "high", &[("lodash", "5")]);
                        withdrawn["withdrawn_at"] = "2026-01-01T00:00:00Z".into();
                        advisories.push(withdrawn);
                    }
                    // Affects `core` before 2, and `helper` before 7, which 8.0.0 is not.
                    if asks("core@1.0.0") {
                        let both = [("core", "2.0.0"), ("helper", "7.0.0")];
                        advisories.push(advisory("GHSA-both", "odd", &both));
                    }
                    // Names nothing that was asked about.
                    if asks("mystery@1.0.0") {
                        advisories.push(advisory("GHSA-other", "high", &[("other", "2.0.0")]));
                    }
                    ok(&Value::Array(advisories).to_string())
                }
                _ => answer(404, &[], ""),
            }
        })
    }

    #[tokio::test]
    async fn repositories_are_read_in_the_order_of_highlights() {
        let cache = cache(&github()).await;
        let path = Path("acme".to_owned());
        let (code, body) =
            read_body(repositories(State(cache.clone()), visitor(), path).await).await;
        assert_eq!(code, StatusCode::OK);
        assert_eq!(
            body,
            json!({"repositories": [
                       {"name": "widget", "visibility": "public"},
                       {"name": "hidden", "visibility": "public"},
                       {"name": "slow", "visibility": "public"}],
                   "at_once": 25, "of": 4, "truncated": false})
        );
    }

    #[tokio::test]
    async fn a_signed_in_user_reads_packages_and_a_visitor_then_sees_them() {
        let stub = github();
        let cache = cache(&stub).await;
        let reports = |stub: &Stub| {
            let asks = |url: &String| url.contains("sbom") || url.contains("/reports/");
            stub.urls().iter().filter(|url| asks(url)).count()
        };
        // A visitor never has BuhTig ask for a report (FR-DEP-04).
        let (code, _) = ask_packages(&cache, visitor(), "widget").await;
        assert_eq!(code, StatusCode::NO_CONTENT);
        assert_eq!(reports(&stub), 0);

        let (code, body) = ask_packages(&cache, signed_in(), "Widget").await;
        assert_eq!(code, StatusCode::OK);
        assert_eq!(body["available"], true);
        assert_eq!(
            body["packages"][3],
            json!({"ecosystem": "npm", "name": "ranged", "version": "^1.0.0",
                   "license": "MIT", "direct": true, "checkable": false})
        );
        assert_eq!(body["packages"][1]["direct"], false);
        assert_eq!(body["packages"][1]["checkable"], true);
        let (code, seen) = ask_packages(&cache, visitor(), "widget").await;
        assert_eq!((code, seen), (StatusCode::OK, body));
        assert_eq!(reports(&stub), 2, "asked for once");
    }

    #[tokio::test]
    async fn a_report_may_be_missing_or_on_its_way_and_a_fork_has_none() {
        let cache = cache(&github()).await;
        let none = json!({"available": false, "fetched_at": null, "files": null, "packages": []});
        for (repo, expected) in [
            ("hidden", (StatusCode::OK, none)),
            ("slow", (StatusCode::ACCEPTED, Value::Null)),
            ("fork", (StatusCode::NOT_FOUND, Value::Null)),
            ("nowhere", (StatusCode::NOT_FOUND, Value::Null)),
            ("not a name", (StatusCode::BAD_REQUEST, Value::Null)),
        ] {
            assert_eq!(
                ask_packages(&cache, signed_in(), repo).await,
                expected,
                "{repo}"
            );
        }
    }

    #[tokio::test]
    async fn a_report_waits_for_a_rate_limit_that_lifts_soon() {
        for (minutes, expected) in [(1, StatusCode::ACCEPTED), (30, StatusCode::BAD_GATEWAY)] {
            let reset = (ChronoUtc::now() + TimeDelta::minutes(minutes)).timestamp();
            let list = json!([{
                "name": "widget", "full_name": "acme/widget", "stargazers_count": 1,
                "pushed_at": ChronoUtc::now().to_rfc3339(), "fork": false, "archived": false,
                "visibility": "public",
            }])
            .to_string();
            let stub = Stub::new(move |request| match request.uri().path() {
                "/orgs/acme" => answer(200, &[], r#"{"login": "acme", "type": "Organization"}"#),
                "/orgs/acme/repos" => answer(200, &[], &list),
                _ => answer(
                    403,
                    &[
                        ("x-ratelimit-limit", "100"),
                        ("x-ratelimit-remaining", "0"),
                        ("x-ratelimit-reset", &reset.to_string()),
                        ("x-ratelimit-resource", "dependency_sbom"),
                    ],
                    r#"{"message":"API rate limit exceeded"}"#,
                ),
            });
            let cache = cache(&stub).await;
            let path = Path(("acme".to_owned(), "widget".to_owned()));
            let response = packages(State(cache), signed_in(), path).await;
            assert_eq!(response.status(), expected);
            let after = response.headers().get(header::RETRY_AFTER);
            let after = after.map(|seconds| seconds.to_str().unwrap().parse::<i64>().unwrap());
            if expected == StatusCode::ACCEPTED {
                assert!(
                    after.is_some_and(|after| (1..=60).contains(&after)),
                    "{after:?}"
                );
            } else {
                assert_eq!(after, None);
            }
        }
    }

    #[test]
    fn a_rate_limit_is_waited_for_until_it_has_lifted() {
        let now = ChronoUtc::now();
        for (wait, expected) in [
            (TimeDelta::seconds(-5), Some("1")),
            (TimeDelta::milliseconds(1001), Some("2")),
            (WORTH_WAITING, Some("120")),
            (WORTH_WAITING + TimeDelta::milliseconds(1), None),
        ] {
            let answer = once_lifted(now + wait, now);
            let told = answer.as_ref().map(|answer| {
                let after = answer.headers()[header::RETRY_AFTER].to_str().unwrap();
                (answer.status(), after)
            });
            let expected = expected.map(|after| (StatusCode::ACCEPTED, after));
            assert_eq!(told, expected, "{wait}");
        }
    }

    #[tokio::test]
    async fn an_advisory_is_told_only_of_the_versions_it_affects() {
        let stub = github();
        let cache = cache(&stub).await;
        let (code, _) = ask_packages(&cache, signed_in(), "widget").await;
        assert_eq!(code, StatusCode::OK);
        // A visitor is told that nothing was checked, not that nothing was found.
        let unchecked = |name: &str, version: &str| json!({"ecosystem": "npm", "name": name, "version": version});
        let (code, body) = ask_advisories(&cache, visitor()).await;
        assert_eq!(code, StatusCode::OK);
        assert_eq!(
            body,
            json!({"repositories": ["widget"], "advisories": [], "unchecked": [
                unchecked("core", "1.0.0"),
                unchecked("helper", "8.0.0"),
                unchecked("lodash", "4.17.15"),
            ]})
        );
        assert!(!stub.urls().iter().any(|url| url.contains("/advisories")));

        let expected = json!({"repositories": ["widget"], "advisories": [
            {"ecosystem": "npm", "name": "core", "version": "1.0.0", "id": "GHSA-both",
             "severity": "unknown", "summary": "About GHSA-both",
             "url": "https://github.com/advisories/GHSA-both", "patched": "2.0.0"},
            {"ecosystem": "npm", "name": "lodash", "version": "4.17.15", "id": "GHSA-lodash",
             "severity": "high", "summary": "About GHSA-lodash",
             "url": "https://github.com/advisories/GHSA-lodash", "patched": "4.17.21"},
        ], "unchecked": []});
        assert_eq!(
            ask_advisories(&cache, signed_in()).await,
            (StatusCode::OK, expected.clone())
        );
        let asked = |stub: &Stub| {
            let urls = stub.urls();
            urls.iter()
                .filter(|url| url.contains("/advisories"))
                .count()
        };
        assert_eq!(asked(&stub), 3, "all at once, then core and helper alone");
        // All of it is cached, for visitors too.
        for viewer in [signed_in(), visitor()] {
            assert_eq!(
                ask_advisories(&cache, viewer).await,
                (StatusCode::OK, expected.clone())
            );
        }
        assert_eq!(asked(&stub), 3);
    }

    async fn ask_repository(
        cache: &Arc<Cache>,
        viewer: Viewer,
        owner: &str,
        repo: &str,
    ) -> (StatusCode, Value) {
        let path = Path((owner.to_owned(), repo.to_owned()));
        read_body(repository_packages(State(cache.clone()), viewer, path).await).await
    }

    async fn ask_repository_advisories(
        cache: &Arc<Cache>,
        viewer: Viewer,
        repo: &str,
    ) -> (StatusCode, Value) {
        let path = Path(("acme".to_owned(), repo.to_owned()));
        read_body(repository_advisories(State(cache.clone()), viewer, path).await).await
    }

    #[tokio::test]
    async fn a_repository_and_its_organization_share_its_report_and_advisories() {
        let stub = github();
        let cache = cache(&stub).await;
        let asked = |part: &str| stub.urls().iter().filter(|url| url.contains(part)).count();
        // A visitor never has BuhTig ask for a report (FR-DEP-04).
        assert_eq!(
            ask_repository(&cache, visitor(), "acme", "widget").await,
            (StatusCode::NO_CONTENT, Value::Null)
        );
        assert_eq!(
            ask_repository_advisories(&cache, signed_in(), "widget").await,
            (
                StatusCode::OK,
                json!({"repositories": [], "advisories": [], "unchecked": []})
            ),
            "nothing is read yet, so nothing is told to be without vulnerabilities"
        );
        assert_eq!(asked("sbom"), 0);

        // By whatever letter case, it is read once, for both dashboards and for visitors.
        let (code, body) = ask_repository(&cache, signed_in(), "ACME", "Widget").await;
        assert_eq!(code, StatusCode::OK);
        assert_eq!(body["packages"].as_array().map(Vec::len), Some(4));
        for viewer in [signed_in(), visitor()] {
            assert_eq!(
                ask_repository(&cache, viewer.clone(), "acme", "widget").await,
                (StatusCode::OK, body.clone())
            );
            assert_eq!(
                ask_packages(&cache, viewer, "widget").await,
                (StatusCode::OK, body.clone())
            );
        }
        assert_eq!(asked("sbom"), 1);

        let (code, known) = ask_repository_advisories(&cache, signed_in(), "widget").await;
        assert_eq!(code, StatusCode::OK);
        assert_eq!(known["repositories"], json!(["widget"]));
        assert_eq!(known["advisories"].as_array().map(Vec::len), Some(2));
        assert_eq!(known["unchecked"], json!([]));
        let requests = asked("/advisories");
        assert_eq!(
            ask_advisories(&cache, visitor()).await,
            (StatusCode::OK, known)
        );
        assert_eq!(asked("/advisories"), requests);
    }

    #[tokio::test]
    async fn a_repository_may_have_no_report_or_not_be_there() {
        let cache = cache(&github()).await;
        let none = json!({"available": false, "fetched_at": null, "files": null, "packages": []});
        for (repo, expected) in [
            ("hidden", (StatusCode::OK, none)),
            ("nowhere", (StatusCode::NOT_FOUND, Value::Null)),
            ("not a name", (StatusCode::BAD_REQUEST, Value::Null)),
        ] {
            assert_eq!(
                ask_repository(&cache, signed_in(), "acme", repo).await,
                expected,
                "{repo}"
            );
        }
        for (repo, expected) in [
            ("nowhere", StatusCode::NOT_FOUND),
            ("not a name", StatusCode::BAD_REQUEST),
        ] {
            let (code, _) = ask_repository_advisories(&cache, signed_in(), repo).await;
            assert_eq!(code, expected, "{repo}");
        }
    }

    #[tokio::test]
    async fn a_repository_without_a_report_is_read_from_its_own_files() {
        let stub = github();
        let cache = cache(&stub).await;
        let asked = |part: &str| stub.urls().iter().filter(|url| url.contains(part)).count();
        // A visitor has BuhTig read no files either (FR-DEP-04).
        assert_eq!(
            ask_repository(&cache, visitor(), "acme", "graphless").await,
            (StatusCode::NO_CONTENT, Value::Null)
        );
        assert_eq!(asked("/git/"), 0);

        let (code, body) = ask_repository(&cache, signed_in(), "acme", "graphless").await;
        assert_eq!(code, StatusCode::OK);
        assert_eq!(body["available"], true);
        assert_eq!(
            body["files"],
            json!({"read": ["app/package-lock.json"], "unread": ["app/build.gradle"],
                   "unread_count": 1, "truncated": false})
        );
        assert_eq!(
            body["packages"],
            json!([{"ecosystem": "npm", "name": "lodash", "version": "4.17.15",
                    "license": "MIT", "direct": true, "checkable": true}])
        );
        // They are read once, while the report is asked for each time, as it may come.
        for viewer in [signed_in(), visitor()] {
            assert_eq!(
                ask_repository(&cache, viewer, "acme", "graphless").await,
                (StatusCode::OK, body.clone())
            );
        }
        assert_eq!((asked("/git/"), asked("sbom")), (2, 2));

        let (code, known) = ask_repository_advisories(&cache, signed_in(), "graphless").await;
        assert_eq!(code, StatusCode::OK);
        assert_eq!(known["repositories"], json!(["graphless"]));
        assert_eq!(known["advisories"][0]["id"], "GHSA-lodash");
        assert_eq!(known["unchecked"], json!([]));
    }

    #[tokio::test]
    async fn an_organizations_repositories_without_reports_are_read_from_their_own_files() {
        let repository = |name: &str, stars: u64| {
            json!({"name": name, "full_name": format!("acme/{name}"), "stargazers_count": stars,
                   "pushed_at": ChronoUtc::now().to_rfc3339(), "fork": false, "archived": false,
                   "visibility": "public"})
        };
        let list = json!([repository("rocket", 2), repository("relay", 1)]).to_string();
        let stub = Stub::new(move |request| {
            let ok = |body: &str| answer(200, &[], body);
            let tree = |sha: &str| {
                ok(&json!({"tree": [
                    {"path": "Cargo.lock", "type": "blob", "sha": sha, "size": 99},
                ]})
                .to_string())
            };
            let lock = |version: &str| {
                let lock = format!(
                    "[[package]]\nname = \"serde\"\nversion = \"{version}\"\nsource = \"registry\"\n"
                );
                let content = base64::engine::general_purpose::STANDARD.encode(lock);
                ok(&json!({"encoding": "base64", "content": content}).to_string())
            };
            match request.uri().path() {
                "/orgs/acme" => ok(r#"{"login": "acme", "type": "Organization"}"#),
                "/orgs/acme/repos" => ok(&list),
                "/repos/acme/rocket/git/trees/HEAD" => tree("a1"),
                "/repos/acme/relay/git/trees/HEAD" => tree("b1"),
                "/repos/acme/rocket/git/blobs/a1" => lock("1.0.1"),
                "/repos/acme/relay/git/blobs/b1" => lock("1.0.2"),
                "/advisories" => ok("[]"),
                _ => answer(404, &[], ""),
            }
        });
        let cache = cache(&stub).await;
        for (repo, version) in [("rocket", "1.0.1"), ("relay", "1.0.2")] {
            let (code, body) = ask_packages(&cache, signed_in(), repo).await;
            assert_eq!(code, StatusCode::OK);
            assert_eq!(body["available"], true);
            assert_eq!(body["files"]["read"], json!(["Cargo.lock"]));
            assert_eq!(body["packages"][0]["version"], version);
            assert_eq!(
                ask_packages(&cache, visitor(), repo).await,
                (StatusCode::OK, body)
            );
        }
        // Both are looked up, so that "None found" may be said of them (FR-DEP-07).
        assert_eq!(
            ask_advisories(&cache, signed_in()).await,
            (
                StatusCode::OK,
                json!({"repositories": ["rocket", "relay"], "advisories": [], "unchecked": []})
            )
        );
    }

    #[tokio::test]
    async fn a_repository_with_neither_a_report_nor_files_says_so() {
        let cache = cache(&github()).await;
        let (code, body) = ask_repository(&cache, signed_in(), "acme", "empty").await;
        assert_eq!(code, StatusCode::OK);
        assert_eq!(body["available"], false);
        assert_eq!(body["files"]["read"], json!([]));
        assert_eq!(body["packages"], json!([]));
        let (code, seen) = ask_repository(&cache, visitor(), "acme", "empty").await;
        assert_eq!((code, seen), (StatusCode::OK, body));
    }

    #[tokio::test]
    async fn versions_that_github_could_not_check_are_told_or_the_failure_is() {
        let broken = github_whose_advisories(502);
        let cache = cache(&broken).await;
        // Nothing is read yet, so that nothing is told to be without vulnerabilities.
        assert_eq!(
            ask_advisories(&cache, signed_in()).await,
            (
                StatusCode::OK,
                json!({"repositories": [], "advisories": [], "unchecked": []})
            )
        );
        assert_eq!(
            ask_packages(&cache, signed_in(), "widget").await.0,
            StatusCode::OK
        );
        assert_eq!(
            ask_advisories(&cache, signed_in()).await,
            (StatusCode::BAD_GATEWAY, Value::Null)
        );
    }

    #[tokio::test]
    async fn an_advisory_that_names_none_of_the_packages_leaves_them_unchecked() {
        let cache = cache(&github()).await;
        let asked = BTreeSet::from([package("npm", "mystery", "1.0.0")]);
        assert_eq!(
            check(&cache, &signed_in(), "/acme", &subjects(asked)).await,
            Ok(json!({"advisories": [], "unchecked": [
                {"ecosystem": "npm", "name": "mystery", "version": "1.0.0"},
            ]}))
        );
    }
}
