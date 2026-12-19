//! What a repository's dashboard shows of the repository as a whole: its header
//! (FR-REPO-01), with its name as GitHub spells it (FR-NAV-04) and its new one if it was
//! renamed or transferred (FR-NAV-05), its stat cards (FR-REPO-02), its commit activity
//! (FR-REPO-03), its languages (FR-REPO-04), its top contributors (FR-REPO-05), its issues
//! and pull requests (FR-REPO-06), its recent commits (FR-REPO-07) and its releases
//! (FR-REPO-08), and its highlights of the last 52 weeks (SRS §4.15).

use std::future::Future;
use std::sync::Arc;

use axum::Json;
use axum::extract::{Path, RawQuery, State};
use axum::http::{StatusCode, header};
use axum::response::{IntoResponse, Response};
use sea_orm::entity::prelude::{ChronoUtc, DateTimeUtc};
use sea_orm::sea_query::prelude::chrono::{Datelike, Days, SecondsFormat, TimeDelta};
use serde_json::{Value, json};
use tracing::error;
use url::Url;

use crate::accounts::is_account_name;
use crate::cache::{self, Cache, Cached, Outcome, Refused, Shape, Stale, Viewer};
use crate::github::{self, List};
use crate::milestones::Passed;

/// The longest repository name GitHub allows.
const MAX_LENGTH: usize = 100;

/// FR-REPO-03: the weeks of commit activity the chart shows.
const WEEKS: usize = 52;

/// FR-REPO-04: the languages the chart names. The rest are "Other".
const LANGUAGES: usize = 8;

/// FR-REPO-05: the contributors the widget lists, as many as the cache keeps of them.
pub(crate) const CONTRIBUTORS: usize = 10;

/// FR-REPO-06: the issues and pull requests the widget lists, and the issues and pull
/// requests tabs too.
const RECENT: usize = 20;

/// FR-REPO-07: the commits the widget lists.
const COMMITS: usize = 10;

/// FR-REPO-08: the releases the widget lists.
const RELEASES: usize = 5;

/// The releases read of a repository: one page of GitHub's, from which the widget lists the
/// latest (FR-REPO-08) and Highlights count those of the period (FR-HIGH-04). Past it, they
/// are counted apart.
pub(crate) const RELEASE_PAGE: usize = 100;

/// What is kept of each release read: what the widget and Highlights show of it.
pub(crate) const RELEASE_FIELDS: [&str; 8] = [
    "tag_name",
    "name",
    "draft",
    "prerelease",
    "target_commitish",
    "created_at",
    "published_at",
    "html_url",
];

/// FR-HIGH-03: the committers of the period that Highlights name.
const COMMITTERS: usize = 5;

/// The most contributors that GitHub's statistics list: those with the most commits of all
/// time (FR-HIGH-03).
const LISTED_MAX: u64 = 100;

/// What is kept of GitHub's statistics of a repository's contributors, which give each
/// one's commits in every week of its history: their commits in the last 52 weeks alone
/// (FR-HIGH-03).
const CONTRIBUTIONS: Shape = Shape {
    name: "weeks-52",
    keep: recent_contributions,
};

/// The search for a repository's open pull requests. Its stat cards and its issues and
/// pull requests widget both count them, so the same search is cached once for both.
const OPEN_PULLS: &str = "is:pr is:open";

/// The searches for a repository's closed issues, its merged pull requests, and those closed
/// without being merged, which its issues and pull requests widget counts (FR-REPO-06), and
/// its archetype card reads (FR-SHARE-20).
pub(crate) const CLOSED_ISSUES: &str = "is:issue is:closed";
pub(crate) const MERGED_PULLS: &str = "is:pr is:merged";
pub(crate) const CLOSED_PULLS: &str = "is:pr is:closed is:unmerged";

/// `/-/api/repositories/{owner}/{repo}`: what the dashboard's header shows (FR-REPO-01),
///
/// ```json
/// {"name": "owner/repo", "fetched_at": …, "stale": null | "held" | "github",
///  "owner_avatar_url": …, "description": …, "visibility": "public" | "private" | "internal",
///  "archived": …, "template": …, "fork": …, "parent": "owner/repo", "topics": […],
///  "license": …, "default_branch": …, "homepage": …, "created_at": …, "pushed_at": …}
/// ```
///
/// The name is the repository's as GitHub spells it, whatever case it was asked for in
/// (FR-NAV-04), and its new name if it was renamed or transferred, since the client follows
/// GitHub's redirects (FR-NAV-05). `fetched_at` is when GitHub gave what BuhTig knows of the
/// repository, which the dashboard shows (FR-DATA-06), and `stale` why it is no newer, as
/// [`stale`] tells it. `parent` is the name of the repository a fork was forked from. What
/// GitHub does not say, or says in a form BuhTig does not show, is `null`: links are only to
/// `http` and `https` URLs, and avatars only from `https` ones (NFR-SEC-03). 404 if there is
/// no such repository, or if it is private (FR-ACC-05). 403 when GitHub keeps it from the
/// viewer's credential, with why, as [`denied`] tells it (FR-PAT-08).
///
/// Names that cannot be a repository's are 400, without asking GitHub (FR-SRCH-04). Any
/// other status means that BuhTig cannot tell now. The dashboard then keeps its URL.
pub async fn summary(
    State(cache): State<Arc<Cache>>,
    viewer: Viewer,
    Path((owner, repo)): Path<(String, String)>,
) -> Response {
    if !is_account_name(&owner) || !is_repository_name(&repo) {
        return status(StatusCode::BAD_REQUEST);
    }
    // A token user reads with their PAT, which may see private repositories (FR-PAT-06).
    // The repository is read for its dashboard, so a visitor's load of that counts once
    // (FR-DATA-10).
    let result = read(&cache, &viewer, &owner, &repo).await;
    if let Some(denied) = denied(&viewer, &result) {
        return denied;
    }
    let cached = match data(result) {
        Ok(cached) => cached,
        Err(code) => return status(code),
    };
    let data = &cached.data;
    let Some(name) = data.get("full_name").and_then(Value::as_str) else {
        return status(StatusCode::BAD_GATEWAY);
    };
    respond(json!({
        "name": name,
        "fetched_at": cached.fetched_at_iso(),
        "stale": stale(&cached),
        "owner_avatar_url": link(data.pointer("/owner/avatar_url"), &["https"]),
        "description": text(data, "description"),
        "visibility": visibility(data),
        "archived": data.get("archived").and_then(Value::as_bool).unwrap_or(false),
        "template": data.get("is_template").and_then(Value::as_bool).unwrap_or(false),
        "fork": data.get("fork").and_then(Value::as_bool).unwrap_or(false),
        "parent": data
            .pointer("/parent/full_name")
            .and_then(Value::as_str)
            .filter(|parent| names(parent).is_some()),
        "topics": topics(data),
        "license": data.pointer("/license/name").and_then(Value::as_str),
        "default_branch": text(data, "default_branch"),
        "homepage": link(data.get("homepage"), &["http", "https"]),
        "created_at": text(data, "created_at"),
        "pushed_at": text(data, "pushed_at"),
    }))
}

/// `/-/api/repositories/{owner}/{repo}/stats`: what the dashboard's stat cards show
/// (FR-REPO-02),
///
/// ```json
/// {"stars": …, "forks": …, "watchers": …, "open_issues": …, "open_pull_requests": …,
///  "latest_release": {"tag": …, "published_at": …, "url": …} | null,
///  "passed": {"stars": {"round": 1000, "at": "2026-12-02T10:00:00.000Z"}}}
/// ```
///
/// Watchers are those who get the repository's notifications, not its stargazers, whom
/// GitHub also calls watchers. Open issues and open pull requests are apart, though
/// GitHub counts both as open issues. The latest release is the one GitHub marks as such,
/// which is never a draft or a prerelease, and `url` its page on GitHub (FR-REPO-12).
/// `passed` is, of its stars and forks, the highest round number that BuhTig saw each pass,
/// and when, as the cache keeps them (FR-STRK-08), or `{}`.
///
/// Its statuses are those of [`summary`], since it reads the repository first. A failure
/// to read the rest is 502.
pub async fn stats(
    State(cache): State<Arc<Cache>>,
    viewer: Viewer,
    Path((owner, repo)): Path<(String, String)>,
) -> Response {
    let repository = match under(&cache, viewer, &owner, &repo).await {
        Ok(repository) => repository,
        Err(code) => return status(code),
    };
    let pulls = open_pulls(&repository.name);
    let latest = latest_release(&repository.name);
    let (pulls, latest) = tokio::join!(
        cache.get(&repository.viewer, &repository.dashboard, &pulls),
        cache.get_optional(&repository.viewer, &repository.dashboard, &latest),
    );
    let (pulls, latest) = match (data(pulls), data(latest)) {
        (Ok(pulls), Ok(latest)) => (pulls.data, latest.data),
        (Err(code), _) | (_, Err(code)) => return status(code),
    };
    match figures(&repository.data, &pulls, latest.as_ref()) {
        Some(mut figures) => {
            figures["passed"] = repository.passed.answer();
            respond(figures)
        }
        None => status(StatusCode::BAD_GATEWAY),
    }
}

/// `/-/api/repositories/{owner}/{repo}/commit-activity`: how many commits the repository's
/// default branch had in each of the last 52 weeks (FR-REPO-03), oldest first, and on each
/// day of the week in all of them, Sunday first,
///
/// ```json
/// {"weeks": [{"week": "2025-10-26", "commits": 3}, …], "weekdays": [12, 30, …] | null}
/// ```
///
/// Each week starts on the Sunday whose date it gives, in UTC, as GitHub counts them. An
/// empty repository has no weeks (FR-REPO-11). `weekdays` is `null` if GitHub did not count
/// some week's commits by day. Roast or toast reads them (FR-ROAST-03).
///
/// 202 while GitHub is still computing them: ask again (FR-REPO-10). Its other statuses
/// are those of [`stats`].
pub async fn commit_activity(
    State(cache): State<Arc<Cache>>,
    viewer: Viewer,
    Path((owner, repo)): Path<(String, String)>,
) -> Response {
    let repository = match under(&cache, viewer, &owner, &repo).await {
        Ok(repository) => repository,
        Err(code) => return status(code),
    };
    let path = activity(&repository.name);
    let activity = cache
        .get(&repository.viewer, &repository.dashboard, &path)
        .await;
    let activity = match data(activity) {
        Ok(activity) => activity.data,
        Err(code) => return status(code),
    };
    match activity_weeks(&activity) {
        Some(weeks) => respond(json!({
            "weeks": chart_weeks(&weeks),
            "weekdays": weekdays(&weeks),
        })),
        None => status(StatusCode::BAD_GATEWAY),
    }
}

/// `/-/api/repositories/{owner}/{repo}/languages`: how many bytes of the repository's code
/// are in each language, as GitHub detects them (FR-REPO-04): the 8 with the most, most
/// first, and the rest together,
///
/// ```json
/// {"languages": [{"name": "Rust", "bytes": 120000}, …], "other": 3456}
/// ```
///
/// `other` is apart from the languages named, so that none is taken for a language that
/// GitHub calls "Other". An empty repository has no languages (FR-REPO-11).
///
/// Its statuses are those of [`commit_activity`].
pub async fn languages(
    State(cache): State<Arc<Cache>>,
    viewer: Viewer,
    Path((owner, repo)): Path<(String, String)>,
) -> Response {
    let repository = match under(&cache, viewer, &owner, &repo).await {
        Ok(repository) => repository,
        Err(code) => return status(code),
    };
    let path = repository.path(&["languages"]);
    let languages = cache
        .get(&repository.viewer, &repository.dashboard, &path)
        .await;
    let languages = match data(languages) {
        Ok(languages) => languages.data,
        Err(code) => return status(code),
    };
    match shares(&languages) {
        Some(shares) => respond(shares),
        None => status(StatusCode::BAD_GATEWAY),
    }
}

/// `/-/api/repositories/{owner}/{repo}/contributors`: up to 10 of the GitHub accounts with
/// the most commits on the repository's default branch (FR-REPO-05), most first, and how
/// many there are,
///
/// ```json
/// {"contributors": [{"login": …, "avatar_url": …, "url": …, "commits": …}, …],
///  "count": 42 | null, "too_large": false,
///  "passed": {"contributors": {"round": 10, "at": "2026-12-02T10:00:00.000Z"}}}
/// ```
///
/// `url` is the account's page on GitHub (FR-REPO-12). Bots count too, as on GitHub. What
/// BuhTig does not show or link to is `null` (NFR-SEC-03). `count` is how many accounts
/// GitHub lists, those without a login too. GitHub tells no count, so it is asked for apart
/// when there are more than 10. GitHub does not list the contributors of its largest
/// repositories: `too_large` then says so, there are none, and `count` is `null`, as it is
/// when GitHub lists them but will not count them. An empty repository has none (FR-REPO-11).
/// `passed` is the highest round number that BuhTig saw their count pass, and when, as the
/// cache keeps it with the list or the count (FR-STRK-08), or `{}`.
///
/// Its statuses are those of [`commit_activity`]. A failure to count the contributors is
/// 502.
pub async fn contributors(
    State(cache): State<Arc<Cache>>,
    viewer: Viewer,
    Path((owner, repo)): Path<(String, String)>,
) -> Response {
    let repository = match under(&cache, viewer, &owner, &repo).await {
        Ok(repository) => repository,
        Err(code) => return status(code),
    };
    let path = repository.path(&["contributors"]);
    let list = cache
        .get_list(
            &repository.viewer,
            &repository.dashboard,
            &path,
            CONTRIBUTORS,
        )
        .await;
    let (list, mut passed) = match list {
        Err(error) if too_large(&error) => {
            return respond(json!({
                "contributors": [],
                "count": null,
                "too_large": true,
                "passed": {},
            }));
        }
        list => match data(list) {
            Ok(list) => (list.data, list.passed),
            Err(code) => return status(code),
        },
    };
    let count = if list.truncated {
        let count = cache
            .get_count(&repository.viewer, &repository.dashboard, &path)
            .await;
        match count {
            Err(error) if too_large(&error) => None,
            count => match data(count) {
                Ok(count) => {
                    passed = passed.merged(&count.passed);
                    Some(count.data.max(listed(&list)))
                }
                Err(code) => return status(code),
            },
        }
    } else {
        Some(listed(&list))
    };
    let mut contributors: Vec<(u64, Value)> = list.items.iter().filter_map(contributor).collect();
    contributors.sort_by(|(one, _), (other, _)| other.cmp(one));
    contributors.truncate(CONTRIBUTORS);
    let contributors: Vec<Value> = contributors.into_iter().map(|(_, data)| data).collect();
    respond(json!({
        "contributors": contributors,
        "count": count,
        "too_large": false,
        "passed": passed.answer(),
    }))
}

/// Whether GitHub refused to list or count a repository's contributors, as it does when the
/// history is too large to. The viewer may see the repository, so GitHub refuses the list
/// itself. A rate limit is not a refusal.
fn too_large(error: &cache::Error) -> bool {
    matches!(error, cache::Error::GitHub(github::Error::Forbidden { .. }))
}

/// How many items GitHub gave of a list, which it has at least.
fn listed(list: &List) -> u64 {
    u64::try_from(list.items.len()).unwrap_or(u64::MAX)
}

/// `/-/api/repositories/{owner}/{repo}/issues`: how many issues and pull requests the
/// repository has in each state, and the 20 updated last (FR-REPO-06), latest first,
///
/// ```json
/// {"issues": {"open": …, "closed": …} | null,
///  "pull_requests": {"open": …, "merged": …, "closed": …} | null,
///  "recent": [{"number": …, "title": …, "kind": "issue" | "pull_request",
///              "state": "open" | "closed" | "merged", "author": …, "created_at": …,
///              "updated_at": …, "url": …}, …]}
/// ```
///
/// Closed pull requests are those closed without being merged. Open issues are counted as
/// the stat cards count them, so that the two agree. Issues or pull requests that the
/// repository has turned off on GitHub are `null`, and are not searched for, beyond the open
/// pull requests that the stat cards count anyway. `url` is each one's page on GitHub
/// (FR-REPO-12). What BuhTig does not show or link to is `null` (NFR-SEC-03).
///
/// Its statuses are those of [`stats`].
pub async fn issues(
    State(cache): State<Arc<Cache>>,
    viewer: Viewer,
    Path((owner, repo)): Path<(String, String)>,
) -> Response {
    let repository = match under(&cache, viewer, &owner, &repo).await {
        Ok(repository) => repository,
        Err(code) => return status(code),
    };
    match issues_and_pulls(&cache, &repository).await {
        Ok(body) => respond(body),
        Err(code) => status(code),
    }
}

/// `/-/api/repositories/{owner}/{repo}/commits`: the 10 latest commits on the repository's
/// default branch (FR-REPO-07), latest first,
///
/// ```json
/// {"commits": [{"sha": …, "message": …, "author": …, "author_avatar_url": …,
///               "committed_at": …, "url": …}, …]}
/// ```
///
/// `message` is the first line of the commit's message. `author` is the GitHub login of its
/// author, or else the name the commit gives, and `author_avatar_url` the avatar of that
/// GitHub account, if it has one. `committed_at` is when it was committed, which for a
/// commit merged from elsewhere is when it landed. `url` is its page on GitHub
/// (FR-REPO-12). What BuhTig does not show or link to is `null`: avatars only from `https`
/// URLs (NFR-SEC-03). An empty repository has none (FR-REPO-11).
///
/// Its statuses are those of [`commit_activity`].
pub async fn commits(
    State(cache): State<Arc<Cache>>,
    viewer: Viewer,
    Path((owner, repo)): Path<(String, String)>,
) -> Response {
    let repository = match under(&cache, viewer, &owner, &repo).await {
        Ok(repository) => repository,
        Err(code) => return status(code),
    };
    // Without a branch, GitHub lists the default branch's.
    let path = repository.path(&["commits"]);
    let list = cache
        .get_list(&repository.viewer, &repository.dashboard, &path, COMMITS)
        .await;
    let list = match list {
        // GitHub's answer for the commits of an empty repository.
        Err(cache::Error::GitHub(github::Error::Status { status: 409, .. })) => {
            return respond(json!({ "commits": [] }));
        }
        list => match data(list) {
            Ok(list) => list.data,
            Err(code) => return status(code),
        },
    };
    let commits: Vec<Value> = list.items.iter().filter_map(commit).collect();
    respond(json!({ "commits": commits }))
}

/// `/-/api/repositories/{owner}/{repo}/releases`: the repository's 5 latest releases
/// (FR-REPO-08), latest first, and how many it has,
///
/// ```json
/// {"releases": [{"tag": …, "name": …, "published_at": …, "prerelease": false,
///                "target": "main" | null, "url": …, "number": 12 | null}, …],
///  "count": 12}
/// ```
///
/// Drafts are left out, as from the stat cards' latest release, and so are releases without
/// a tag. `name` is `null` when it only repeats the tag. `target` is the branch or commit
/// that the tag was made from, if GitHub tells it. `url` is the release's page on GitHub
/// (FR-REPO-12). A repository without releases has none. `count` is how many releases GitHub
/// lists to the viewer, drafts among them for one who may see them, as GitHub counts them.
/// The releases are read a page of 100 at a time, which Highlights count too (FR-HIGH-04).
/// GitHub tells no count, so it is asked for apart when there are more than 100.
///
/// `number` is the release's place among those the widget would list, oldest first, so
/// that milestones such as the 100th release can be marked (FR-STRK-04): `count`, less the
/// drafts and releases without a tag on the page read, less the newer ones listed before
/// it. Up to 100 releases it is exact. Past them, drafts beyond the page are not seen, and
/// the count may be older than the page, so it may be off by those.
///
/// Its statuses are those of [`commit_activity`]. A failure to count the releases is 502.
pub async fn releases(
    State(cache): State<Arc<Cache>>,
    viewer: Viewer,
    Path((owner, repo)): Path<(String, String)>,
) -> Response {
    let repository = match under(&cache, viewer, &owner, &repo).await {
        Ok(repository) => repository,
        Err(code) => return status(code),
    };
    let list = match release_list(&cache, &repository).await {
        Ok(list) => list,
        Err(code) => return status(code),
    };
    let count = if list.truncated {
        // The count is cached apart from the list, so it may be older. It is never fewer
        // than the list shows.
        let path = repository.path(&["releases"]);
        let count = cache
            .get_count(&repository.viewer, &repository.dashboard, &path)
            .await;
        match data(count) {
            Ok(count) => count.data.max(listed(&list)),
            Err(code) => return status(code),
        }
    } else {
        listed(&list)
    };
    respond(json!({ "releases": numbered(&list, count), "count": count }))
}

/// The releases that the widget lists (FR-REPO-08), of the page `list` of the `count` that
/// GitHub lists, each with its `number`, its place among them, as [`releases`] tells it: so
/// that milestone cards find the milestones that the dashboard marks (FR-STRK-04).
pub(crate) fn numbered(list: &List, count: u64) -> Vec<Value> {
    // The releases that the widget would list of all those counted: none of the drafts and
    // releases without a tag of the page read.
    let left_out = list
        .items
        .iter()
        .filter(|release| listed_release(release).is_none())
        .count();
    let listable = count.saturating_sub(u64::try_from(left_out).unwrap_or(u64::MAX));
    list.items
        .iter()
        .filter_map(listed_release)
        .take(RELEASES)
        .zip(0u64..)
        .map(|(mut release, newer)| {
            release["number"] = listable.checked_sub(newer).filter(|n| *n > 0).into();
            release
        })
        .collect()
}

/// The releases that the widget lists of the page `list`, numbered as [`numbered`] numbers
/// them, once their count is known: past a page, GitHub's `count` is cached apart, and
/// without it they cannot be numbered, so there are none. Milestone cards and Explore find
/// milestone releases by it (FR-STRK-04).
pub(crate) fn listed_releases(list: &List, count: Option<u64>) -> Vec<Value> {
    let listed = u64::try_from(list.items.len()).unwrap_or(u64::MAX);
    let count = match list.truncated {
        true => count.map(|count| count.max(listed)),
        false => Some(listed),
    };
    count.map_or_else(Vec::new, |count| numbered(list, count))
}

/// The repository's latest releases, as GitHub lists them, newest first: one page, with
/// only what the releases widget and Highlights show of each. Both read the one list, so
/// they cannot disagree.
async fn release_list(cache: &Cache, repository: &Under) -> Result<List, StatusCode> {
    let path = repository.path(&["releases"]);
    let list = cache
        .get_list_of(
            &repository.viewer,
            &repository.dashboard,
            &path,
            RELEASE_PAGE,
            &RELEASE_FIELDS,
        )
        .await;
    Ok(data(list)?.data)
}

/// `/-/api/repositories/{owner}/{repo}/highlights`: the repository's last 52 weeks, as
/// Highlights sum them up (FR-HIGH-02, FR-HIGH-04),
///
/// ```json
/// {"from": "2025-10-26", "to": "2026-10-18", "commits": 1326, "active_weeks": 51,
///  "busiest_week": {"week": "2026-10-18", "commits": 51} | null,
///  "weekdays": [1326, 0, 0, 0, 0, 0, 0] | null,
///  "busiest_weekday": {"day": 0, "commits": 1326} | null,
///  "longest_run": {"weeks": 51, "from": "2025-11-02", "to": "2026-10-18"} | null,
///  "releases": {"count": 3, "prereleases": 1, "more": false,
///               "latest": {"tag": …, "published_at": …, "url": …} | null}}
/// ```
///
/// The weeks are those of the commit-activity chart (FR-REPO-03), and each date the Sunday
/// that a week starts on, in UTC: `from` the first week's, `to` the last's. An empty
/// repository has none, so its period is the 52 weeks to this one. `weekdays` is the
/// commits on each day of the week, Sunday first, as GitHub counts them, or `null` if
/// GitHub did not count them by day. Of weeks, weekdays or runs with as many commits, the
/// busiest is the latest week, or the first day from Sunday, and the longest run the latest.
/// Each is `null` when there were no commits.
///
/// `releases` are those published since the period began, drafts and releases without a
/// tag left out, and `latest` the newest of them that is not a prerelease. `more` says that
/// there may be more than `count`: GitHub listed 100, all of them in the period.
///
/// Its statuses are those of [`commit_activity`]: 202 while GitHub is still computing the
/// weeks (FR-REPO-10).
pub async fn highlights(
    State(cache): State<Arc<Cache>>,
    viewer: Viewer,
    Path((owner, repo)): Path<(String, String)>,
) -> Response {
    let repository = match under(&cache, viewer, &owner, &repo).await {
        Ok(repository) => repository,
        Err(code) => return status(code),
    };
    let path = activity(&repository.name);
    let (activity, releases) = tokio::join!(
        cache.get(&repository.viewer, &repository.dashboard, &path),
        release_list(&cache, &repository),
    );
    let (activity, releases) = match (data(activity), releases) {
        (Ok(activity), Ok(releases)) => (activity.data, releases),
        (Err(code), _) | (_, Err(code)) => return status(code),
    };
    match activity_weeks(&activity) {
        Some(weeks) => respond(year(&weeks, &releases, ChronoUtc::now())),
        None => status(StatusCode::BAD_GATEWAY),
    }
}

/// `/-/api/repositories/{owner}/{repo}/highlights/committers`: the 5 GitHub accounts with
/// the most commits on the repository's default branch in its last 52 weeks (FR-HIGH-03),
/// most first,
///
/// ```json
/// {"from": "2025-10-26", "to": "2026-10-18",
///  "committers": [{"login": …, "avatar_url": …, "url": …, "commits": …}, …],
///  "authors": 23, "commits": 812, "listed": 100, "capped": true, "too_large": false}
/// ```
///
/// The weeks are the last 52 that GitHub's statistics of the contributors give, which are
/// those of the commit-activity chart. Accounts with as many commits are by login. `authors`
/// is how many authors had commits in them, and `commits` how many they had, those authors
/// whom GitHub knows no account of too: GitHub counts neither merges nor empty commits here,
/// so it may be fewer than the chart's. GitHub lists only the 100 authors with the most
/// commits of all time: `capped` says that it listed as many, so that others may have had
/// commits in the period too. `from` and `to` are `null` for an empty repository, which has
/// none. GitHub does not count the commits of its largest repositories by author:
/// `too_large` then says so, and there are none.
///
/// Its statuses are those of [`commit_activity`].
pub async fn committers(
    State(cache): State<Arc<Cache>>,
    viewer: Viewer,
    Path((owner, repo)): Path<(String, String)>,
) -> Response {
    let repository = match under(&cache, viewer, &owner, &repo).await {
        Ok(repository) => repository,
        Err(code) => return status(code),
    };
    let path = repository.path(&["stats", "contributors"]);
    let contributions = cache
        .get_shaped(
            &repository.viewer,
            &repository.dashboard,
            &path,
            CONTRIBUTIONS,
        )
        .await;
    let contributions = match contributions {
        Err(error) if too_large_to_count(&error) => {
            return respond(json!({
                "from": null, "to": null, "committers": [], "authors": null, "commits": null,
                "listed": null, "capped": false, "too_large": true,
            }));
        }
        contributions => match data(contributions) {
            Ok(contributions) => contributions.data,
            Err(code) => return status(code),
        },
    };
    match top_committers(&contributions) {
        Some(committers) => respond(committers),
        None => status(StatusCode::BAD_GATEWAY),
    }
}

/// `/-/api/repositories/{owner}/{repo}/highlights/hours`: when the repository's commits
/// were made, by day of the week and hour of the day, over all its history (FR-HIGH-05),
///
/// ```json
/// {"hours": [[0, 0, …, 3], …], "commits": 456,
///  "peak": {"day": 2, "hour": 14, "commits": 25} | null,
///  "busiest_day": {"day": 2, "commits": 120} | null,
///  "busiest_hour": {"hour": 14, "commits": 60} | null, "too_large": false}
/// ```
///
/// `hours` is 7 days, Sunday first, of 24 hours each, from midnight: the commits made in
/// each, in the time zone of each commit, as GitHub counts them. Of hours or days with as
/// many commits, the first is the peak, from Sunday at midnight. Each is `null` when there
/// were no commits. GitHub does not count the commits of its largest repositories by hour:
/// `too_large` then says so, and there are none.
///
/// Its statuses are those of [`commit_activity`].
///
/// With `?held=1`, it asks GitHub for no punch card: it answers with the one that the
/// viewer's cache holds fresh, as once the Highlights have fetched it, or 204 while it holds
/// none, so that a repository's personality tells of its nights only then (FR-ARCH-05).
pub async fn hours(
    State(cache): State<Arc<Cache>>,
    viewer: Viewer,
    Path((owner, repo)): Path<(String, String)>,
    RawQuery(query): RawQuery,
) -> Response {
    let repository = match under(&cache, viewer, &owner, &repo).await {
        Ok(repository) => repository,
        Err(code) => return status(code),
    };
    let path = punch_card_path(&repository.name);
    if asks_held(query.as_deref()) {
        let held = cache
            .held(&repository.viewer, &repository.dashboard, &path)
            .await;
        return match held {
            Ok(Some(card)) => match punch_card(&card.data) {
                Some(hours) => respond(hours),
                None => status(StatusCode::BAD_GATEWAY),
            },
            Ok(None) => status(StatusCode::NO_CONTENT),
            Err(error) => {
                error!("cannot read a held punch card: {error}");
                status(StatusCode::SERVICE_UNAVAILABLE)
            }
        };
    }
    let card = cache
        .get(&repository.viewer, &repository.dashboard, &path)
        .await;
    let card = match card {
        Err(error) if too_large_to_count(&error) => {
            let mut none = punch_card(&Value::Null).expect("nothing is an empty punch card");
            none["too_large"] = true.into();
            return respond(none);
        }
        card => match data(card) {
            Ok(card) => card.data,
            Err(code) => return status(code),
        },
    };
    match punch_card(&card) {
        Some(hours) => respond(hours),
        None => status(StatusCode::BAD_GATEWAY),
    }
}

/// Whether a query asks for what the cache holds alone, with `held=1`.
fn asks_held(query: Option<&str>) -> bool {
    url::form_urlencoded::parse(query.unwrap_or_default().as_bytes())
        .any(|(key, value)| key == "held" && value == "1")
}

/// Whether GitHub refused to compute a statistic of a repository by author or by hour, as it
/// may when its history is too large to: with a 403, as for its contributors, or a 422, as
/// for its additions and deletions. A rate limit is not a refusal.
fn too_large_to_count(error: &cache::Error) -> bool {
    too_large(error)
        || matches!(
            error,
            cache::Error::GitHub(github::Error::Status { status: 422, .. })
        )
}

/// `POST /-/api/repositories/{owner}/{repo}/refresh`: makes the next requests for the
/// repository's dashboard ask GitHub, however fresh what is cached (FR-DATA-07), as
/// [`refreshed`] answers.
pub async fn refresh(
    State(cache): State<Arc<Cache>>,
    viewer: Viewer,
    Path((owner, repo)): Path<(String, String)>,
) -> Response {
    if !is_account_name(&owner) || !is_repository_name(&repo) {
        return status(StatusCode::BAD_REQUEST);
    }
    refreshed(cache.refresh(&viewer, &format!("/{owner}/{repo}")))
}

/// The answer to a request to refresh a dashboard: 204 once it is, and 401 for a visitor,
/// since only signed-in users may (FR-ACC-02). 429 if it was refreshed less than a minute
/// ago, with `Retry-After` and `{"until": …}`, when it may be again.
///
/// It changes state, so it is no GET, and other origins' pages cannot send it
/// ([`crate::security`], NFR-SEC-02).
pub(crate) fn refreshed(result: Result<(), Refused>) -> Response {
    match result {
        Ok(()) => status(StatusCode::NO_CONTENT),
        Err(Refused::SignInRequired) => status(StatusCode::UNAUTHORIZED),
        Err(Refused::TooSoon { until }) => {
            // In whole seconds, rounded up, so that it is not too soon still.
            let wait = ((until - ChronoUtc::now()).num_milliseconds().max(0) + 999) / 1000;
            (
                StatusCode::TOO_MANY_REQUESTS,
                [(header::CACHE_CONTROL, "no-store")],
                [(header::RETRY_AFTER, wait.max(1).to_string())],
                Json(json!({ "until": until.to_rfc3339_opts(SecondsFormat::Millis, true) })),
            )
                .into_response()
        }
    }
}

/// Whether `name` can be a GitHub repository's (FR-SRCH-04): up to 100 letters, digits,
/// hyphens, underscores and periods, other than `.` and `..`. The search box checks the
/// same rule, in `search/parse.ts`.
pub fn is_repository_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= MAX_LENGTH
        && name != "."
        && name != ".."
        && name
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.'))
}

/// A repository, for what is read under it, such as its stat cards' figures.
pub(crate) struct Under {
    pub(crate) viewer: Viewer,
    /// The dashboard's path, with the names as the URL has them.
    pub(crate) dashboard: String,
    /// `owner/repo`, as GitHub spells it.
    pub(crate) name: String,
    /// The repository, as GitHub gave it.
    pub(crate) data: Value,
    /// The round numbers that its stars and forks passed (FR-STRK-08).
    passed: Passed,
}

impl Under {
    /// The path of what is under the repository on GitHub, such as `["languages"]`, by the
    /// names GitHub gave: so that it is cached once whatever case the dashboard was opened
    /// in, and under the new names of a repository that was renamed or transferred.
    fn path(&self, segments: &[&str]) -> github::Path {
        path_under(&self.name, segments)
    }
}

/// The path of what is under the repository `name`, as GitHub spells it `owner/repo`, on
/// GitHub, such as `["languages"]`. Summary cards read what the dashboard cached there
/// (FR-SHARE-02).
pub(crate) fn path_under(name: &str, segments: &[&str]) -> github::Path {
    let (owner, repo) = name.split_once('/').expect("names() checked it");
    let path = ["repos", owner, repo].into_iter();
    github::Path::new(path.chain(segments.iter().copied()))
        .expect("names are neither empty nor dots")
}

/// The path of the releases of the repository `name`, as GitHub spells it, one page of
/// which its releases widget and Highlights read, and so does the card of its Highlights
/// (FR-SHARE-16).
pub(crate) fn releases_path(name: &str) -> github::Path {
    path_under(name, &["releases"])
}

/// The path of the latest release of the repository `name`, as GitHub spells it, that its
/// stat cards read as a resource that may not exist.
pub(crate) fn latest_release(name: &str) -> github::Path {
    path_under(name, &["releases", "latest"])
}

/// The path of the commit activity of the repository `name`, as GitHub spells it.
pub(crate) fn activity(name: &str) -> github::Path {
    path_under(name, &["stats", "commit_activity"])
}

/// The path of the punch card of the repository `name`, as GitHub spells it, that its
/// Highlights read (FR-HIGH-05).
pub(crate) fn punch_card_path(name: &str) -> github::Path {
    path_under(name, &["stats", "punch_card"])
}

/// The search for the open pull requests of the repository `name`, as GitHub spells it.
pub(crate) fn open_pulls(name: &str) -> github::Path {
    search(name, OPEN_PULLS)
}

/// The repository `owner/repo`, read for the viewer as [`summary`] reads it, for what is
/// read under it, or the status that says why it cannot be: those of [`summary`].
pub(crate) async fn under(
    cache: &Cache,
    viewer: Viewer,
    owner: &str,
    repo: &str,
) -> Result<Under, StatusCode> {
    if !is_account_name(owner) || !is_repository_name(repo) {
        return Err(StatusCode::BAD_REQUEST);
    }
    let Cached { data, passed, .. } = repository(cache, &viewer, owner, repo).await?;
    let name = data
        .get("full_name")
        .and_then(Value::as_str)
        .filter(|name| names(name).is_some())
        .ok_or(StatusCode::BAD_GATEWAY)?
        .to_owned();
    Ok(Under {
        viewer,
        dashboard: format!("/{owner}/{repo}"),
        name,
        data,
        passed,
    })
}

/// The repository `owner/repo`, as the cache has it for the viewer, or the status that
/// says why it has none.
async fn repository(
    cache: &Cache,
    viewer: &Viewer,
    owner: &str,
    repo: &str,
) -> Result<Cached<Value>, StatusCode> {
    data(read(cache, viewer, owner, repo).await)
}

/// What the cache has of the repository `owner/repo` for the viewer.
async fn read(
    cache: &Cache,
    viewer: &Viewer,
    owner: &str,
    repo: &str,
) -> Result<Outcome<Value>, cache::Error> {
    let path = github::Path::new(["repos", owner, repo]).expect("names are neither empty nor dots");
    cache.get(viewer, &format!("/{owner}/{repo}"), &path).await
}

/// The answer for a resource that GitHub keeps from the viewer's credential, rather than
/// hides, so that the dashboard can say how to get access (FR-PAT-08): 403 with
///
/// - `{"denied": "sso", "url": …}` when an organization requires the credential to be
///   authorized for its single sign-on, with where to do so if GitHub says, or `null`;
/// - `{"denied": "token"}` when GitHub refuses a token user's PAT, as when an organization
///   has not approved it, or forbids tokens that live as long.
///
/// `None` for any other result.
pub(crate) fn denied<T>(
    viewer: &Viewer,
    result: &Result<Outcome<T>, cache::Error>,
) -> Option<Response> {
    let body = match result {
        Err(cache::Error::GitHub(github::Error::SsoRequired { url })) => {
            let url = url.as_deref().map(Value::from);
            json!({ "denied": "sso", "url": page(url.as_ref()) })
        }
        Err(cache::Error::GitHub(github::Error::Forbidden { .. }))
            if matches!(viewer, Viewer::TokenUser { .. }) =>
        {
            json!({ "denied": "token" })
        }
        _ => return None,
    };
    Some(
        (
            StatusCode::FORBIDDEN,
            [(header::CACHE_CONTROL, "no-store")],
            Json(body),
        )
            .into_response(),
    )
}

/// Why the cache had no newer data than `cached`, as a dashboard's header tells it beside
/// its age (FR-DATA-05): `"held"` when the visitor may not fetch from GitHub now, so that the
/// dashboard can ask them to sign in (FR-DATA-10, FR-DATA-11), `"github"` when GitHub
/// failed, or was not reachable, and `None` when the data is fresh, or was just fetched.
pub(crate) fn stale<T>(cached: &Cached<T>) -> Option<&'static str> {
    match cached.stale {
        None => None,
        Some(Stale::Held(_)) => Some("held"),
        Some(Stale::GitHub(_)) => Some("github"),
    }
}

/// The data the cache had, or the status that says why it had none: 202 while GitHub is
/// still computing it, for the dashboard to ask again (FR-REPO-10), and 401 when GitHub
/// rejected the credential of the signed-in user, who has been signed out (FR-AUTH-09).
pub(crate) fn data<T>(result: Result<Outcome<T>, cache::Error>) -> Result<Cached<T>, StatusCode> {
    match result {
        Ok(Outcome::Data(cached)) => Ok(cached),
        Ok(Outcome::Computing) => Err(StatusCode::ACCEPTED),
        Err(cache::Error::GitHub(github::Error::NotFound)) => Err(StatusCode::NOT_FOUND),
        Err(cache::Error::GitHub(github::Error::BadCredentials)) => Err(StatusCode::UNAUTHORIZED),
        Err(cache::Error::GitHub(_)) => Err(StatusCode::BAD_GATEWAY),
        Err(cache::Error::Held(_)) => Err(StatusCode::TOO_MANY_REQUESTS),
        Err(error @ cache::Error::Database(_)) => {
            error!("{error}");
            Err(StatusCode::SERVICE_UNAVAILABLE)
        }
    }
}

/// What [`issues`] answers for the repository, or the status that says why it cannot.
async fn issues_and_pulls(cache: &Cache, repository: &Under) -> Result<Value, StatusCode> {
    let has_issues = enabled(&repository.data, "has_issues");
    let has_pulls = enabled(&repository.data, "has_pull_requests");
    let updated = repository
        .path(&["issues"])
        .query("state", "all")
        .query("sort", "updated")
        .query("direction", "desc");
    let (open_pulls, closed_issues, merged_pulls, closed_pulls, recent) = tokio::join!(
        count(cache, repository, OPEN_PULLS),
        when(has_issues, count(cache, repository, CLOSED_ISSUES)),
        when(has_pulls, count(cache, repository, MERGED_PULLS)),
        when(has_pulls, count(cache, repository, CLOSED_PULLS)),
        cache.get_list(&repository.viewer, &repository.dashboard, &updated, RECENT),
    );
    let open_pulls = open_pulls?;
    let issues = match closed_issues.transpose()? {
        Some(closed) => Some(json!({
            "open": open_issues(&repository.data, open_pulls).ok_or(StatusCode::BAD_GATEWAY)?,
            "closed": closed,
        })),
        None => None,
    };
    let pull_requests = match (merged_pulls.transpose()?, closed_pulls.transpose()?) {
        (Some(merged), Some(closed)) => Some(json!({
            "open": open_pulls,
            "merged": merged,
            "closed": closed,
        })),
        _ => None,
    };
    let recent: Vec<Value> = data(recent)?
        .data
        .items
        .iter()
        .filter_map(recent_item)
        .collect();
    Ok(json!({ "issues": issues, "pull_requests": pull_requests, "recent": recent }))
}

/// How many of the repository's issues or pull requests the search for `qualifiers` finds,
/// or the status that says why it cannot tell: 502 if GitHub left the count out.
async fn count(cache: &Cache, repository: &Under, qualifiers: &str) -> Result<u64, StatusCode> {
    let path = search(&repository.name, qualifiers);
    let found = data(
        cache
            .get(&repository.viewer, &repository.dashboard, &path)
            .await,
    )?;
    total(&found.data).ok_or(StatusCode::BAD_GATEWAY)
}

/// What `future` comes to, if `enabled`. Otherwise it is never started, so it asks GitHub
/// nothing.
async fn when<T>(enabled: bool, future: impl Future<Output = T>) -> Option<T> {
    if enabled { Some(future.await) } else { None }
}

/// The search for the issues or pull requests of the repository `name`, as `owner/repo`,
/// that `qualifiers` pick, such as `is:pr is:open`, for their count. GitHub's search counts
/// pull requests apart from issues, in one request that returns at most one of them.
pub(crate) fn search(name: &str, qualifiers: &str) -> github::Path {
    github::Path::new(["search", "issues"])
        .expect("names are neither empty nor dots")
        .query("q", &format!("repo:{name} {qualifiers}"))
        .query("per_page", "1")
}

/// The stat cards' figures, from the repository, the search for its open pull requests,
/// and its latest release, if it has one. `None` if GitHub left a count out.
fn figures(repository: &Value, pulls: &Value, latest: Option<&Value>) -> Option<Value> {
    let count = |data: &Value, key| data.get(key).and_then(Value::as_u64);
    let open_pulls = total(pulls)?;
    Some(json!({
        "stars": count(repository, "stargazers_count")?,
        "forks": count(repository, "forks_count")?,
        "watchers": count(repository, "subscribers_count")?,
        "open_issues": open_issues(repository, open_pulls)?,
        "open_pull_requests": open_pulls,
        "latest_release": latest.and_then(release),
    }))
}

/// The repository's open issues, without its `open_pulls`, which GitHub counts as open
/// issues too. `None` if GitHub left its count out.
pub(crate) fn open_issues(repository: &Value, open_pulls: u64) -> Option<u64> {
    let open = repository.get("open_issues_count")?.as_u64()?;
    // The two counts may have been fetched at different times.
    Some(open.saturating_sub(open_pulls))
}

/// The count of what a search found. `None` if GitHub left it out.
pub(crate) fn total(search: &Value) -> Option<u64> {
    search.get("total_count")?.as_u64()
}

/// Whether the repository has `feature`, such as `has_issues`, one that GitHub lets it turn
/// off: unless GitHub says it is off.
pub(crate) fn enabled(repository: &Value, feature: &str) -> bool {
    repository.get(feature) != Some(&Value::Bool(false))
}

/// A release as its stat card shows it, unless it has no tag.
pub(crate) fn release(release: &Value) -> Option<Value> {
    let tag = text(release, "tag_name")?;
    Some(json!({
        "tag": tag,
        "published_at": text(release, "published_at").or_else(|| text(release, "created_at")),
        "url": page(release.get("html_url")),
    }))
}

/// The weeks of commit activity that GitHub gave, as the chart shows them: the last 52,
/// oldest first. `None` if a week lacks its start or its count. GitHub has no content, or
/// `{}` or `[]`, for an empty repository.
pub(crate) fn weeks(activity: &Value) -> Option<Vec<Value>> {
    Some(chart_weeks(&activity_weeks(activity)?))
}

/// `weeks` as the commit-activity chart is told them: each by its Sunday, with its commits.
fn chart_weeks(weeks: &[Week]) -> Vec<Value> {
    weeks
        .iter()
        .map(|week| json!({ "week": date(week.start), "commits": week.commits }))
        .collect()
}

/// A week of a repository's commit activity, as GitHub counts it.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Week {
    /// The Sunday it starts on, at midnight UTC.
    pub start: DateTimeUtc,
    pub commits: u64,
    /// Its commits on each day, Sunday first, if GitHub counted them by day.
    pub days: Option<[u64; 7]>,
}

/// The weeks of commit activity that GitHub gave, as [`weeks`] reads them, with the
/// commits of each day.
pub(crate) fn activity_weeks(activity: &Value) -> Option<Vec<Week>> {
    let weeks = match activity {
        Value::Array(weeks) => weeks.as_slice(),
        Value::Null => &[],
        Value::Object(object) if object.is_empty() => &[],
        _ => return None,
    };
    let mut weeks = weeks
        .iter()
        .map(|week| {
            let days = week.get("days").and_then(Value::as_array).and_then(|days| {
                let days: Vec<u64> = days.iter().map(Value::as_u64).collect::<Option<_>>()?;
                <[u64; 7]>::try_from(days).ok()
            });
            Some(Week {
                start: DateTimeUtc::from_timestamp(week.get("week")?.as_i64()?, 0)?,
                commits: week.get("total")?.as_u64()?,
                days,
            })
        })
        .collect::<Option<Vec<_>>>()?;
    weeks.sort_by_key(|week| week.start);
    let old = weeks.len().saturating_sub(WEEKS);
    weeks.drain(..old);
    Some(weeks)
}

/// The day of `at`, as the UI is told a week's, such as `2026-10-18`.
pub(crate) fn date(at: DateTimeUtc) -> String {
    at.date_naive().to_string()
}

/// The Sunday at midnight UTC that starts the week of `at`, as GitHub's weeks start.
pub(crate) fn week_of(at: DateTimeUtc) -> DateTimeUtc {
    let day = at.date_naive();
    let sunday = day - Days::new(u64::from(day.weekday().num_days_from_sunday()));
    sunday.and_time(Default::default()).and_utc()
}

/// The start of the first of the 52 weeks that end with the week starting at `last`.
pub(crate) fn period_from(last: DateTimeUtc) -> DateTimeUtc {
    last - TimeDelta::weeks(i64::try_from(WEEKS).unwrap_or(i64::MAX) - 1)
}

/// What Highlights tell of the repository's `weeks` of commit activity and its `releases`,
/// as [`highlights`] answers. `now` is only for the period of a repository without weeks.
pub(crate) fn year(weeks: &[Week], releases: &List, now: DateTimeUtc) -> Value {
    let (from, to) = match (weeks.first(), weeks.last()) {
        (Some(first), Some(last)) => (first.start, last.start),
        _ => {
            let to = week_of(now);
            (period_from(to), to)
        }
    };
    let commits: u64 = weeks.iter().map(|week| week.commits).sum();
    let active = weeks.iter().filter(|week| week.commits > 0).count();
    let busiest_week = busiest_week(weeks)
        .map(|week| json!({ "week": date(week.start), "commits": week.commits }));
    let weekdays = weekdays(weeks);
    let busiest_weekday = weekdays
        .and_then(|weekdays| busiest_weekday(&weekdays))
        .map(|(day, commits)| json!({ "day": day, "commits": commits }));
    json!({
        "from": date(from),
        "to": date(to),
        "commits": commits,
        "active_weeks": active,
        "busiest_week": busiest_week,
        "weekdays": weekdays,
        "busiest_weekday": busiest_weekday,
        "longest_run": longest_run(weeks),
        "releases": shipped(releases, from),
    })
}

/// The week of `weeks` with the most commits, the latest of those with as many, as
/// Highlights name it (FR-HIGH-02), unless no week had any.
pub(crate) fn busiest_week(weeks: &[Week]) -> Option<&Week> {
    // The latest of the busiest, so `>=`.
    weeks.iter().filter(|week| week.commits > 0).fold(
        None::<&Week>,
        |busiest, week| match busiest {
            Some(busiest) if busiest.commits > week.commits => Some(busiest),
            _ => Some(week),
        },
    )
}

/// The commits of `weeks` on each day of the week, Sunday first, as GitHub counts them, or
/// `None` if GitHub did not count some week's by day.
pub(crate) fn weekdays(weeks: &[Week]) -> Option<[u64; 7]> {
    weeks.iter().try_fold([0u64; 7], |mut sums, week| {
        for (sum, day) in sums.iter_mut().zip(week.days?) {
            *sum = sum.saturating_add(day);
        }
        Some(sums)
    })
}

/// The day of `weekdays`, Sunday `0`, with the most commits, and those commits: the first
/// from Sunday of those with as many, as Highlights name it (FR-HIGH-02), unless none had
/// any.
pub(crate) fn busiest_weekday(weekdays: &[u64; 7]) -> Option<(usize, u64)> {
    // The first from Sunday of the busiest, so `>`.
    let (day, commits) =
        weekdays
            .iter()
            .enumerate()
            .fold((0, 0), |(best, most), (day, commits)| {
                if *commits > most {
                    (day, *commits)
                } else {
                    (best, most)
                }
            });
    (commits > 0).then_some((day, commits))
}

/// The longest run of weeks in a row with commits, the latest of those as long, as
/// [`highlights`] tells it, or `null` if no week had any.
pub(crate) fn longest_run(weeks: &[Week]) -> Value {
    let mut longest: Option<(&Week, &Week, usize)> = None;
    let mut run: Option<(&Week, usize)> = None;
    let mut previous: Option<&Week> = None;
    for week in weeks {
        let follows = previous.is_some_and(|previous| {
            previous.commits > 0 && week.start - previous.start == TimeDelta::weeks(1)
        });
        run = match (week.commits > 0, run) {
            (false, _) => None,
            (true, Some((first, length))) if follows => Some((first, length + 1)),
            (true, _) => Some((week, 1)),
        };
        if let Some((first, length)) = run
            && longest.is_none_or(|(_, _, most)| length >= most)
        {
            longest = Some((first, week, length));
        }
        previous = Some(week);
    }
    match longest {
        Some((first, last, length)) => {
            json!({ "weeks": length, "from": date(first.start), "to": date(last.start) })
        }
        None => Value::Null,
    }
}

/// The releases published from `from` on, of those `releases` lists, as [`highlights`]
/// tells them.
fn shipped(releases: &List, from: DateTimeUtc) -> Value {
    let published = |release: &Value| -> Option<DateTimeUtc> {
        let at = text(release, "published_at").or_else(|| text(release, "created_at"))?;
        at.parse().ok()
    };
    let mut count = 0u64;
    let mut prereleases = 0u64;
    let mut latest: Option<(DateTimeUtc, &Value)> = None;
    for release in &releases.items {
        let draft = release.get("draft") == Some(&Value::Bool(true));
        let Some(at) = published(release).filter(|at| *at >= from) else {
            continue;
        };
        if draft || text(release, "tag_name").is_none() {
            continue;
        }
        count += 1;
        if release.get("prerelease") == Some(&Value::Bool(true)) {
            prereleases += 1;
        } else if latest.is_none_or(|(newest, _)| at > newest) {
            latest = Some((at, release));
        }
    }
    // GitHub lists the newest first. Past the page, there may be more in the period if the
    // oldest it lists is in it.
    let oldest = releases.items.iter().filter_map(published).min();
    let more = releases.truncated && oldest.is_some_and(|at| at >= from);
    json!({
        "count": count,
        "prereleases": prereleases,
        "more": more,
        "latest": latest.and_then(|(_, release)| self::release(release)),
    })
}

/// What [`CONTRIBUTIONS`] keeps of GitHub's statistics of a repository's contributors: of
/// each author with commits in the last 52 weeks that GitHub counted, their account, as far
/// as BuhTig shows it, and those weeks' commits, as `[week, commits]`,
///
/// ```json
/// {"to": 1792800000, "listed": 100,
///  "authors": [{"login": "alice" | null, "avatar_url": …, "html_url": …,
///               "weeks": [[1792800000, 3], …]}]}
/// ```
///
/// `to` is the start of the last week, as a Unix timestamp, or `null` when there are no
/// weeks, and `listed` how many authors GitHub listed. It depends on GitHub's answer alone:
/// the 52 weeks are those up to the last that GitHub gave. Anything but a list, or nothing,
/// is kept as it is, for [`top_committers`] to refuse.
fn recent_contributions(data: Value) -> Value {
    let authors = match data {
        Value::Array(authors) => authors,
        Value::Null => Vec::new(),
        Value::Object(ref object) if object.is_empty() => Vec::new(),
        other => return other,
    };
    let weeks = |author: &Value| -> Vec<(i64, u64)> {
        let weeks = author.get("weeks").and_then(Value::as_array);
        weeks
            .into_iter()
            .flatten()
            .filter_map(|week| Some((week.get("w")?.as_i64()?, week.get("c")?.as_u64()?)))
            .collect()
    };
    let to = authors.iter().flat_map(weeks).map(|(week, _)| week).max();
    let from = to.map(|to| {
        let weeks = i64::try_from(WEEKS).unwrap_or(i64::MAX) - 1;
        to.saturating_sub(weeks.saturating_mul(TimeDelta::weeks(1).num_seconds()))
    });
    let kept: Vec<Value> = authors
        .iter()
        .filter_map(|author| {
            let recent: Vec<Value> = weeks(author)
                .into_iter()
                .filter(|(week, commits)| from.is_some_and(|from| *week >= from) && *commits > 0)
                .map(|(week, commits)| json!([week, commits]))
                .collect();
            if recent.is_empty() {
                return None;
            }
            let account = author.get("author").filter(|account| account.is_object());
            let member = |key| account.and_then(|account| account.get(key)).cloned();
            Some(json!({
                "login": account.and_then(|account| text(account, "login")),
                "avatar_url": member("avatar_url"),
                "html_url": member("html_url"),
                "weeks": recent,
            }))
        })
        .collect();
    json!({ "to": to, "listed": authors.len(), "authors": kept })
}

/// What [`committers`] answers, from what [`CONTRIBUTIONS`] kept. `None` if it kept
/// anything else, as it does of an answer from GitHub that is not a list.
fn top_committers(kept: &Value) -> Option<Value> {
    let to = match kept.get("to")? {
        Value::Null => None,
        to => Some(DateTimeUtc::from_timestamp(to.as_i64()?, 0)?),
    };
    let listed = kept.get("listed")?.as_u64()?;
    let mut authors = Vec::new();
    for author in kept.get("authors")?.as_array()? {
        let mut commits = 0u64;
        for week in author.get("weeks")?.as_array()? {
            commits = commits.saturating_add(week.get(1)?.as_u64()?);
        }
        authors.push((commits, author));
    }
    let commits = authors
        .iter()
        .fold(0u64, |sum, (commits, _)| sum.saturating_add(*commits));
    let mut named: Vec<(u64, &str, &Value)> = authors
        .iter()
        .filter_map(|(commits, author)| Some((*commits, text(author, "login")?, *author)))
        .collect();
    named.sort_by(|(one, login, _), (other, other_login, _)| {
        other.cmp(one).then(login.cmp(other_login))
    });
    let committers: Vec<Value> = named
        .into_iter()
        .take(COMMITTERS)
        .map(|(commits, login, author)| {
            json!({
                "login": login,
                "avatar_url": link(author.get("avatar_url"), &["https"]),
                "url": page(author.get("html_url")),
                "commits": commits,
            })
        })
        .collect();
    Some(json!({
        "from": to.map(|to| date(period_from(to))),
        "to": to.map(date),
        "committers": committers,
        "authors": authors.len(),
        "commits": commits,
        "listed": listed,
        "capped": listed >= LISTED_MAX,
        "too_large": false,
    }))
}

/// The commits of GitHub's punch card in each hour of each day of the week, Sunday first,
/// in each committer's local time, from its `[day, hour, commits]` for each hour. `None`
/// unless it is one, or nothing, as for an empty repository.
pub(crate) fn punch_hours(card: &Value) -> Option<[[u64; 24]; 7]> {
    let entries = match card {
        Value::Array(entries) => entries.as_slice(),
        Value::Null => &[],
        Value::Object(object) if object.is_empty() => &[],
        _ => return None,
    };
    let mut hours = [[0u64; 24]; 7];
    for entry in entries {
        let [day, hour, commits] = entry.as_array()?.as_slice() else {
            return None;
        };
        let day = usize::try_from(day.as_u64()?).ok()?;
        let hour = usize::try_from(hour.as_u64()?).ok()?;
        let cell = hours.get_mut(day)?.get_mut(hour)?;
        *cell = cell.saturating_add(commits.as_u64()?);
    }
    Some(hours)
}

/// What [`hours`] answers, from GitHub's punch card, as [`punch_hours`] reads it.
pub(crate) fn punch_card(card: &Value) -> Option<Value> {
    let hours = punch_hours(card)?;
    /// The first of the counts with the most commits, unless none has any.
    fn busiest<K>(counts: impl Iterator<Item = (K, u64)>) -> Option<(K, u64)> {
        // The first, so only a count above the best replaces it.
        counts.fold(None, |best, (key, commits)| match best {
            Some((_, most)) if most >= commits => best,
            _ if commits > 0 => Some((key, commits)),
            _ => best,
        })
    }
    let peak =
        busiest((0..7).flat_map(|day| (0..24).map(move |hour| ((day, hour), hours[day][hour]))));
    let busiest_day = busiest((0..7).map(|day| (day, hours[day].iter().sum::<u64>())));
    let busiest_hour =
        busiest((0..24).map(|hour| (hour, (0..7).map(|day| hours[day][hour]).sum::<u64>())));
    let commits: u64 = hours.iter().flatten().sum();
    Some(json!({
        "hours": hours,
        "commits": commits,
        "peak": peak.map(|((day, hour), commits)| {
            json!({ "day": day, "hour": hour, "commits": commits })
        }),
        "busiest_day": busiest_day.map(|(day, commits)| json!({ "day": day, "commits": commits })),
        "busiest_hour": busiest_hour
            .map(|(hour, commits)| json!({ "hour": hour, "commits": commits })),
        "too_large": false,
    }))
}

/// The languages' bytes as the chart shows them: the 8 with the most, most first and then
/// by name, and the sum of the rest. `None` unless GitHub gave them by name, or nothing,
/// as for an empty repository.
pub(crate) fn shares(languages: &Value) -> Option<Value> {
    let mut languages: Vec<(&str, u64)> = match languages {
        Value::Object(languages) => languages
            .iter()
            .filter(|(name, _)| !name.is_empty())
            .filter_map(|(name, bytes)| Some((name.as_str(), bytes.as_u64()?)))
            .filter(|(_, bytes)| *bytes > 0)
            .collect(),
        Value::Null => Vec::new(),
        _ => return None,
    };
    languages.sort_by(|(name, bytes), (other_name, other_bytes)| {
        other_bytes.cmp(bytes).then(name.cmp(other_name))
    });
    let other = languages
        .iter()
        .skip(LANGUAGES)
        .fold(0u64, |sum, (_, bytes)| sum.saturating_add(*bytes));
    languages.truncate(LANGUAGES);
    let languages: Vec<Value> = languages
        .into_iter()
        .map(|(name, bytes)| json!({ "name": name, "bytes": bytes }))
        .collect();
    Some(json!({ "languages": languages, "other": other }))
}

/// A contributor as the widget shows them, with their count of commits, unless GitHub
/// left out their login or that count.
pub(crate) fn contributor(contributor: &Value) -> Option<(u64, Value)> {
    let commits = contributor.get("contributions")?.as_u64()?;
    Some((
        commits,
        json!({
            "login": text(contributor, "login")?,
            "avatar_url": link(contributor.get("avatar_url"), &["https"]),
            "url": page(contributor.get("html_url")),
            "commits": commits,
        }),
    ))
}

/// An issue or pull request as the widget lists it, unless GitHub left out its number or
/// title, or gave it a state that BuhTig does not know.
fn recent_item(item: &Value) -> Option<Value> {
    let pull_request = item.get("pull_request").filter(|pull| pull.is_object());
    let state = match (text(item, "state")?, pull_request) {
        ("open", _) => "open",
        ("closed", Some(pull)) if text(pull, "merged_at").is_some() => "merged",
        ("closed", _) => "closed",
        _ => return None,
    };
    Some(json!({
        "number": item.get("number")?.as_u64()?,
        "title": text(item, "title")?,
        "kind": if pull_request.is_some() { "pull_request" } else { "issue" },
        "state": state,
        "author": first_text(item, &["/user/login"]),
        "created_at": text(item, "created_at"),
        "updated_at": text(item, "updated_at"),
        "url": page(item.get("html_url")),
    }))
}

/// A commit as the widget lists it, unless GitHub left out its SHA.
fn commit(commit: &Value) -> Option<Value> {
    let message = first_text(commit, &["/commit/message"])
        .and_then(|message| message.lines().next())
        .map(str::trim)
        .filter(|line| !line.is_empty());
    Some(json!({
        "sha": text(commit, "sha")?,
        "message": message,
        "author": first_text(commit, &["/author/login", "/commit/author/name"]),
        "author_avatar_url": link(commit.pointer("/author/avatar_url"), &["https"]),
        "committed_at": first_text(commit, &["/commit/committer/date", "/commit/author/date"]),
        "url": page(commit.get("html_url")),
    }))
}

/// A release as the releases widget lists it, unless it is a draft or has no tag.
fn listed_release(data: &Value) -> Option<Value> {
    if data.get("draft") == Some(&Value::Bool(true)) {
        return None;
    }
    let mut listed = release(data)?;
    let tag = text(data, "tag_name")?;
    listed["name"] = text(data, "name").filter(|name| *name != tag).into();
    listed["prerelease"] = (data.get("prerelease") == Some(&Value::Bool(true))).into();
    listed["target"] = text(data, "target_commitish").into();
    Some(listed)
}

/// `value` as a URL to link to, if it is one of a page on GitHub (FR-REPO-12).
pub(crate) fn page(value: Option<&Value>) -> Option<String> {
    link(value, &["https"])
        .filter(|url| Url::parse(url).is_ok_and(|url| url.host_str() == Some("github.com")))
}

/// `owner/repo` as its two names, if it is a repository's.
pub(crate) fn names(full_name: &str) -> Option<(&str, &str)> {
    full_name
        .split_once('/')
        .filter(|(owner, repo)| is_account_name(owner) && is_repository_name(repo))
}

/// The text of `data`'s member `key`, unless it is empty.
pub(crate) fn text<'a>(data: &'a Value, key: &str) -> Option<&'a str> {
    data.get(key)
        .and_then(Value::as_str)
        .filter(|text| !text.is_empty())
}

/// The text at the first of `pointers`, such as `/author/login`, that has some in `data`.
fn first_text<'a>(data: &'a Value, pointers: &[&str]) -> Option<&'a str> {
    pointers.iter().find_map(|pointer| {
        data.pointer(pointer)
            .and_then(Value::as_str)
            .filter(|text| !text.is_empty())
    })
}

/// The repository's topics, as GitHub gives them, but for any that are not text.
pub(crate) fn topics(data: &Value) -> Vec<&str> {
    data.get("topics")
        .and_then(Value::as_array)
        .map(|topics| topics.iter().filter_map(Value::as_str).collect())
        .unwrap_or_default()
}

/// GitHub's visibility of the repository, from `private` if it gives no other.
pub(crate) fn visibility(data: &Value) -> &'static str {
    let visibility = data.get("visibility").and_then(Value::as_str);
    match visibility.map(str::to_ascii_lowercase).as_deref() {
        Some("public") => "public",
        Some("private") => "private",
        Some("internal") => "internal",
        _ if data.get("private") == Some(&Value::Bool(true)) => "private",
        _ => "public",
    }
}

/// `value` as a URL to link to, if it is an absolute one with one of `schemes`
/// (NFR-SEC-03).
pub(crate) fn link(value: Option<&Value>, schemes: &[&str]) -> Option<String> {
    let url = Url::parse(value?.as_str()?.trim()).ok()?;
    schemes.contains(&url.scheme()).then(|| url.into())
}

pub(crate) fn respond(body: Value) -> Response {
    ([(header::CACHE_CONTROL, "no-store")], Json(body)).into_response()
}

pub(crate) fn status(status: StatusCode) -> Response {
    (status, [(header::CACHE_CONTROL, "no-store")]).into_response()
}

#[cfg(test)]
mod tests {
    use std::collections::HashMap;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::time::Duration;

    use axum::http::HeaderMap;
    use sea_orm::entity::prelude::{ChronoUtc, DateTimeUtc};
    use sea_orm::sea_query::prelude::chrono::TimeDelta;
    use url::form_urlencoded;

    use super::*;
    use crate::config::{CacheConfig, DatabaseConfig, LimitsConfig, Secret};
    use crate::db;
    use crate::github::stub::{Stub, answer, client};
    use crate::test_cluster::cluster;
    use crate::visitors::Visitor;

    /// `Acme/Widget` as GitHub gives it, with all that its dashboard shows.
    const WIDGET: &str = r#"{
        "full_name": "Acme/Widget",
        "private": false,
        "visibility": "public",
        "owner": {"login": "Acme", "avatar_url": "https://avatars.githubusercontent.com/u/1?v=4"},
        "description": "Widgets for everyone",
        "archived": true,
        "is_template": true,
        "fork": true,
        "parent": {"full_name": "Upstream/Widget", "private": false},
        "topics": ["widgets", "rust"],
        "license": {"key": "mit", "name": "MIT License", "spdx_id": "MIT"},
        "default_branch": "main",
        "homepage": "https://widget.example/docs",
        "created_at": "2015-03-01T10:00:00Z",
        "pushed_at": "2026-10-20T08:30:00Z",
        "stargazers_count": 12345,
        "watchers_count": 12345,
        "subscribers_count": 321,
        "forks_count": 678,
        "open_issues_count": 45
    }"#;

    /// A repository with as little as GitHub gives: no description, topics, license,
    /// homepage, pushes or releases.
    const BARE: &str = r#"{
        "full_name": "acme/bare",
        "private": false,
        "visibility": "public",
        "owner": {"login": "acme"},
        "description": null,
        "archived": false,
        "is_template": false,
        "fork": false,
        "topics": [],
        "license": null,
        "default_branch": "main",
        "homepage": null,
        "created_at": "2026-10-20T08:00:00Z",
        "pushed_at": null,
        "stargazers_count": 0,
        "watchers_count": 0,
        "subscribers_count": 0,
        "forks_count": 0,
        "open_issues_count": 0
    }"#;

    /// A repository that says odd things, which the header must not show as they are.
    const ODD: &str = r#"{
        "full_name": "acme/odd",
        "private": false,
        "visibility": "secret",
        "owner": {"login": "acme", "avatar_url": "http://avatars.example/u/2"},
        "description": "",
        "fork": true,
        "parent": {"full_name": "../evil"},
        "topics": ["ok", 7, null],
        "license": {"key": "other"},
        "homepage": "javascript:alert(1)"
    }"#;

    /// The languages of `Acme/Widget`: ten, two of them as large, and two that GitHub
    /// would not give.
    const LANGUAGES: &str = r#"{
        "Rust": 50000, "TypeScript": 30000, "HTML": 5000, "CSS": 5000, "Shell": 1000,
        "Dockerfile": 500, "Makefile": 300, "JavaScript": 200, "Python": 100, "Nix": 50,
        "Empty": 0, "Odd": "many"
    }"#;

    /// The top contributors of `Acme/Widget`, a bot among them, with some that the widget
    /// must not show as they are.
    const CONTRIBUTORS: &str = r#"[
        {"login": "alice", "avatar_url": "https://avatars.githubusercontent.com/u/2?v=4",
         "html_url": "https://github.com/alice", "contributions": 120, "type": "User"},
        {"login": "dependabot[bot]",
         "avatar_url": "https://avatars.githubusercontent.com/in/29110?v=4",
         "html_url": "https://github.com/apps/dependabot", "contributions": 40, "type": "Bot"},
        {"login": "mallory", "avatar_url": "http://avatars.example/u/3",
         "html_url": "javascript:alert(1)", "contributions": 7},
        {"login": "bob", "html_url": "https://evil.example/bob", "contributions": 300},
        {"login": "", "contributions": 5},
        {"login": "uncounted"}
    ]"#;

    /// The issues and pull requests of `Acme/Widget` updated last, with some that the widget
    /// must not show as they are.
    const ISSUES: &str = r#"[
        {"number": 50, "title": "Widgets wobble", "state": "open",
         "user": {"login": "alice"}, "created_at": "2026-10-20T08:00:00Z",
         "updated_at": "2026-10-22T09:00:00Z",
         "html_url": "https://github.com/Acme/Widget/issues/50"},
        {"number": 49, "title": "Steady the widgets", "state": "closed", "draft": false,
         "user": {"login": "bob"}, "created_at": "2026-10-19T08:00:00Z",
         "updated_at": "2026-10-21T08:00:00Z",
         "html_url": "https://github.com/Acme/Widget/pull/49",
         "pull_request": {"merged_at": "2026-10-21T08:00:00Z"}},
        {"number": 48, "title": "Paint the widgets", "state": "closed",
         "user": {"login": "carol"}, "created_at": "2026-10-18T08:00:00Z",
         "updated_at": "2026-10-20T08:00:00Z",
         "html_url": "https://github.com/Acme/Widget/pull/48",
         "pull_request": {"merged_at": null}},
        {"number": 47, "title": "Widgets are too blue", "state": "closed", "user": null,
         "updated_at": "", "html_url": "javascript:alert(1)"},
        {"number": 46, "title": "Square widgets", "state": "open", "draft": true,
         "user": {"login": "dave"}, "html_url": "https://evil.example/46",
         "pull_request": {"merged_at": null}},
        {"number": 45, "title": "Locked widgets", "state": "locked"},
        {"title": "Numberless", "state": "open"},
        {"number": 44, "title": "", "state": "open"}
    ]"#;

    /// The latest commits on `Acme/Widget`'s default branch, with some that the widget must
    /// not show as they are.
    const COMMITS: &str = r#"[
        {"sha": "a1b2c3d", "html_url": "https://github.com/Acme/Widget/commit/a1b2c3d",
         "author": {"login": "alice",
                    "avatar_url": "https://avatars.githubusercontent.com/u/2?v=4"},
         "commit": {"message": "Steady the widgets (#49)\n\nThey wobbled.",
                    "author": {"name": "Alice Example", "date": "2026-10-19T08:00:00Z"},
                    "committer": {"name": "GitHub", "date": "2026-10-21T08:00:00Z"}}},
        {"sha": "b2c3d4e", "html_url": "javascript:alert(1)", "author": null,
         "commit": {"message": "  Fix a typo  \r\nin the widgets",
                    "author": {"name": "Bob Example", "date": "2026-10-18T08:00:00Z"}}},
        {"sha": "c3d4e5f", "html_url": "https://evil.example/c3d4e5f",
         "author": {"login": "", "avatar_url": "http://avatars.example/u/3"},
         "commit": {"message": "", "author": {"name": ""}}},
        {"html_url": "https://github.com/Acme/Widget/commit/0", "commit": {"message": "Shaless"}}
    ]"#;

    /// The latest releases of `Acme/Widget`, a draft among them, with some that the widget
    /// must not show as they are.
    const RELEASES: &str = r#"[
        {"tag_name": "v3.0.0", "name": "Widget 3", "draft": true, "prerelease": false},
        {"tag_name": "v3.0.0-rc.1", "name": "v3.0.0-rc.1", "draft": false, "prerelease": true,
         "target_commitish": "next",
         "created_at": "2026-10-10T12:00:00Z", "published_at": "2026-10-11T12:00:00Z",
         "html_url": "https://github.com/Acme/Widget/releases/tag/v3.0.0-rc.1"},
        {"tag_name": "v2.1.0", "name": "Widget 2.1", "draft": false, "prerelease": false,
         "target_commitish": "main",
         "created_at": "2026-09-30T12:00:00Z", "published_at": "2026-10-01T12:00:00Z",
         "html_url": "https://github.com/Acme/Widget/releases/tag/v2.1.0"},
        {"tag_name": "v2.0.0", "name": "", "target_commitish": "", "created_at": "2026-06-01T12:00:00Z",
         "published_at": null, "html_url": "https://evil.example/v2.0.0"},
        {"tag_name": "", "name": "Tagless"}
    ]"#;

    /// GitHub's last 52 weeks of commit activity for `Acme/Widget`, from the week that
    /// starts on Sunday 2025-10-26, with as many commits in each week as weeks before it.
    fn activity() -> String {
        let weeks: Vec<Value> = (0..52)
            .map(|week| {
                json!({"week": 1_761_436_800 + week * 7 * 24 * 60 * 60, "total": week,
                       "days": [week, 0, 0, 0, 0, 0, 0]})
            })
            .collect();
        Value::from(weeks).to_string()
    }

    /// The start of the last week of `Acme/Widget`'s commit activity: Sunday 2026-10-18.
    const LAST_WEEK: i64 = 1_761_436_800 + 51 * WEEK_SECONDS;

    const WEEK_SECONDS: i64 = 7 * 24 * 60 * 60;

    /// GitHub's statistics of `Acme/Widget`'s contributors: each one's commits in each week
    /// of its history, the last 60, up to the last of its commit activity.
    fn contributions() -> String {
        // Weeks before the last, with their commits.
        let author = |login: Option<&str>, commits: &[(i64, u64)]| {
            let weeks: Vec<Value> = (0..60)
                .rev()
                .map(|before| {
                    let c = commits
                        .iter()
                        .find(|(week, _)| *week == before)
                        .map_or(0, |(_, c)| *c);
                    json!({"w": LAST_WEEK - before * WEEK_SECONDS, "a": c * 10, "d": c, "c": c})
                })
                .collect();
            let account = login.map(|login| {
                json!({"login": login,
                       "avatar_url": format!("https://avatars.githubusercontent.com/{login}"),
                       "html_url": format!("https://github.com/{login}"),
                       "email": format!("{login}@example.com")})
            });
            json!({"author": account, "total": commits.iter().map(|(_, c)| c).sum::<u64>(),
                   "weeks": weeks})
        };
        let mallory = json!({"author": {"login": "mallory",
                                        "avatar_url": "http://avatars.example/u/3",
                                        "html_url": "javascript:alert(1)"},
                             "total": 3, "weeks": [{"w": LAST_WEEK, "a": 0, "d": 0, "c": 3}]});
        Value::from(vec![
            // 10 in the last 10 weeks, and many more before the period.
            author(
                Some("alice"),
                &[
                    (0, 1),
                    (1, 1),
                    (2, 1),
                    (3, 1),
                    (4, 1),
                    (5, 1),
                    (6, 1),
                    (7, 1),
                    (8, 1),
                    (9, 1),
                    (55, 100),
                ],
            ),
            author(Some("bob"), &[(20, 20)]),
            // GitHub knows no account of them.
            author(None, &[(3, 7)]),
            // As many as alice.
            author(Some("carol"), &[(30, 10)]),
            // Only in the week before the period.
            author(Some("dave"), &[(52, 50)]),
            mallory,
            // In the first week of the period.
            author(Some("frank"), &[(51, 1)]),
            author(Some("eve"), &[(40, 1)]),
        ])
        .to_string()
    }

    /// GitHub's punch card of `Acme/Widget`: every hour of the week, a few with commits.
    fn punch_card_answer() -> String {
        let commits = |day: u64, hour: u64| match (day, hour) {
            (1, 9) => 10,
            // As many as each other.
            (2, 14) | (3, 14) => 25,
            _ => 0,
        };
        let hours: Vec<Value> = (0..7)
            .flat_map(|day| (0..24).map(move |hour| json!([day, hour, commits(day, hour)])))
            .collect();
        Value::from(hours).to_string()
    }

    /// A stub GitHub with the repositories `Acme/Widget`, `acme/bare` and `acme/odd`, two
    /// with issues or pull requests turned off, one that was renamed to `Acme/Widget`, and a
    /// few odd answers. Like GitHub, it ignores the case of names in paths.
    fn github() -> Arc<Stub> {
        Stub::new(|request| {
            let query: HashMap<String, String> =
                form_urlencoded::parse(request.uri().query().unwrap_or_default().as_bytes())
                    .into_owned()
                    .collect();
            // A search's answer, with as many found.
            let found = |count: u64| {
                let body = json!({"total_count": count, "incomplete_results": false, "items": []});
                answer(200, &[], &body.to_string())
            };
            match request.uri().path().to_ascii_lowercase().as_str() {
                "/repos/acme/widget" | "/repositories/42" => answer(200, &[], WIDGET),
                "/repos/acme/bare" => answer(200, &[], BARE),
                "/repos/acme/odd" => answer(200, &[], ODD),
                "/repos/acme/gadget" => answer(
                    301,
                    &[("location", "https://api.github.com/repositories/42")],
                    r#"{"message": "Moved Permanently"}"#,
                ),
                // Its counts were read at different times.
                "/repos/acme/racy" => answer(
                    200,
                    &[],
                    r#"{"full_name": "acme/racy", "private": false, "stargazers_count": 1,
                        "subscribers_count": 1, "forks_count": 1, "open_issues_count": 2}"#,
                ),
                "/repos/acme/unsearchable" => answer(
                    200,
                    &[],
                    r#"{"full_name": "acme/unsearchable", "private": false, "stargazers_count": 1,
                        "subscribers_count": 1, "forks_count": 1, "open_issues_count": 1}"#,
                ),
                // GitHub is still computing its statistics.
                "/repos/acme/busy" => answer(200, &[], r#"{"full_name": "acme/busy"}"#),
                "/repos/acme/busy/stats/commit_activity"
                | "/repos/acme/busy/stats/contributors"
                | "/repos/acme/busy/stats/punch_card" => answer(202, &[], "{}"),
                // GitHub does not list its contributors.
                "/repos/acme/huge" => answer(200, &[], r#"{"full_name": "acme/huge"}"#),
                "/repos/acme/huge/contributors" | "/repos/acme/huge/stats/contributors" => answer(
                    403,
                    &[],
                    r#"{"message": "The history or contributor list is too large to list contributors for this repository via the API.", "status": "403"}"#,
                ),
                "/repos/acme/huge/stats/punch_card" => answer(
                    422,
                    &[],
                    r#"{"message": "The repository is too large to compute statistics for.", "status": "422"}"#,
                ),
                // Issues are turned off, and on the other also pull requests.
                "/repos/acme/mirror" => answer(
                    200,
                    &[],
                    r#"{"full_name": "acme/mirror", "private": false, "open_issues_count": 2,
                        "has_issues": false, "has_pull_requests": true}"#,
                ),
                "/repos/acme/locked" => answer(
                    200,
                    &[],
                    r#"{"full_name": "acme/locked", "private": false, "open_issues_count": 0,
                        "has_issues": false, "has_pull_requests": false}"#,
                ),
                "/repos/acme/widget/stats/commit_activity" => answer(200, &[], &activity()),
                "/repos/acme/widget/languages" => answer(200, &[], LANGUAGES),
                "/repos/acme/widget/contributors" => answer(200, &[], CONTRIBUTORS),
                "/repos/acme/widget/issues" => answer(200, &[], ISSUES),
                "/repos/acme/widget/commits" => answer(200, &[], COMMITS),
                "/repos/acme/widget/releases" => answer(200, &[], RELEASES),
                "/repos/acme/widget/stats/contributors" => answer(200, &[], &contributions()),
                "/repos/acme/widget/stats/punch_card" => answer(200, &[], &punch_card_answer()),
                "/repos/acme/mirror/issues" => answer(
                    200,
                    &[],
                    r#"[{"number": 3, "title": "Mirror the widgets", "state": "open",
                         "user": {"login": "erin"}, "created_at": "2026-10-22T08:00:00Z",
                         "html_url": "https://github.com/acme/mirror/pull/3",
                         "pull_request": {"merged_at": null}}]"#,
                ),
                // As for an empty repository.
                "/repos/acme/bare/stats/commit_activity"
                | "/repos/acme/bare/contributors"
                | "/repos/acme/bare/stats/contributors"
                | "/repos/acme/bare/stats/punch_card" => answer(204, &[], ""),
                "/repos/acme/bare/languages" => answer(200, &[], "{}"),
                "/repos/acme/bare/commits" => answer(
                    409,
                    &[],
                    r#"{"message": "Git Repository is empty.", "status": "409"}"#,
                ),
                "/repos/acme/bare/issues"
                | "/repos/acme/bare/releases"
                | "/repos/acme/locked/issues" => answer(200, &[], "[]"),
                "/repos/acme/odd/stats/commit_activity" => answer(
                    200,
                    &[],
                    r#"[{"week": 1761436800, "days": [1, 0, 0, 0, 0, 0, 0]}]"#,
                ),
                "/repos/acme/odd/languages" => answer(200, &[], r#"["Rust"]"#),
                "/repos/acme/odd/stats/contributors" => {
                    answer(200, &[], r#"{"message": "Not computed"}"#)
                }
                "/repos/acme/odd/stats/punch_card" => answer(200, &[], "[[7, 0, 1]]"),
                "/repos/acme/odd/contributors"
                | "/repos/acme/odd/issues"
                | "/repos/acme/odd/commits"
                | "/repos/acme/odd/releases" => answer(200, &[], r#"{"login": "alice"}"#),
                // More contributors and releases than one page shows: GitHub counts them
                // by the number of the last page of one each.
                "/repos/acme/crowded" | "/repos/acme/uncountable" => {
                    let name = request.uri().path().trim_start_matches("/repos/");
                    answer(
                        200,
                        &[],
                        &json!({"full_name": name, "private": false}).to_string(),
                    )
                }
                "/repos/acme/crowded/contributors" | "/repos/acme/crowded/releases"
                    if query.get("per_page").map(String::as_str) == Some("1") =>
                {
                    let path = request.uri().path();
                    let last = if path.ends_with("/releases") {
                        137
                    } else {
                        1234
                    };
                    let link = format!(
                        r#"<https://api.github.com{path}?per_page=1&page=2>; rel="next", <https://api.github.com{path}?per_page=1&page={last}>; rel="last""#
                    );
                    answer(
                        200,
                        &[("link", &link)],
                        r#"[{"login": "first", "tag_name": "v1"}]"#,
                    )
                }
                "/repos/acme/uncountable/contributors"
                    if query.get("per_page").map(String::as_str) == Some("1") =>
                {
                    answer(
                        403,
                        &[],
                        r#"{"message": "The history or contributor list is too large to list contributors for this repository via the API."}"#,
                    )
                }
                "/repos/acme/crowded/contributors"
                | "/repos/acme/crowded/releases"
                | "/repos/acme/uncountable/contributors" => {
                    let path = request.uri().path();
                    let per_page: usize = query["per_page"].parse().unwrap();
                    let items: Vec<Value> = (0..per_page)
                        .map(|n| {
                            json!({"login": format!("c{n}"), "contributions": 100 - n,
                                        "tag_name": format!("v{n}")})
                        })
                        .collect();
                    let next = format!(
                        r#"<https://api.github.com{path}?per_page={per_page}&page=2>; rel="next""#
                    );
                    answer(200, &[("link", &next)], &Value::from(items).to_string())
                }
                // GitHub's statistics list as many contributors as they ever do.
                "/repos/acme/crowded/stats/contributors" => {
                    let authors: Vec<Value> = (0..100)
                        .map(|n| {
                            json!({"author": {"login": format!("c{n:02}")}, "total": 1,
                                   "weeks": [{"w": LAST_WEEK, "a": 0, "d": 0, "c": 1}]})
                        })
                        .collect();
                    answer(200, &[], &Value::from(authors).to_string())
                }
                "/repos/acme/nameless" => answer(200, &[], r#"{"private": false}"#),
                "/repos/acme/broken" => answer(500, &[], r#"{"message": "Server Error"}"#),
                "/repos/acme/widget/releases/latest" => answer(
                    200,
                    &[],
                    r#"{"tag_name": "v2.1.0", "name": "Widget 2.1",
                        "html_url": "https://github.com/Acme/Widget/releases/tag/v2.1.0",
                        "created_at": "2026-09-30T12:00:00Z",
                        "published_at": "2026-10-01T12:00:00Z",
                        "draft": false, "prerelease": false}"#,
                ),
                "/search/issues" => match query.get("q").map(String::as_str) {
                    Some("repo:Acme/Widget is:pr is:open") => answer(
                        200,
                        &[],
                        r#"{"total_count": 12, "incomplete_results": false,
                            "items": [{"number": 7, "pull_request": {}}]}"#,
                    ),
                    Some("repo:Acme/Widget is:issue is:closed") => found(120),
                    Some("repo:Acme/Widget is:pr is:merged") => found(300),
                    Some("repo:Acme/Widget is:pr is:closed is:unmerged") => found(40),
                    Some("repo:acme/mirror is:pr is:open") => found(2),
                    Some("repo:acme/mirror is:pr is:merged") => found(5),
                    Some("repo:acme/mirror is:pr is:closed is:unmerged") => found(1),
                    Some(q)
                        if q.starts_with("repo:acme/bare ")
                            || q.starts_with("repo:acme/locked ") =>
                    {
                        found(0)
                    }
                    Some("repo:acme/racy is:pr is:open") => answer(
                        200,
                        &[],
                        r#"{"total_count": 3, "incomplete_results": false, "items": [{}]}"#,
                    ),
                    _ => answer(500, &[], r#"{"message": "Server Error"}"#),
                },
                _ => answer(404, &[], r#"{"message": "Not Found"}"#),
            }
        })
    }

    /// A cache on a database of its own, in front of `stub`, that lets each visitor make
    /// `visitor_fetches` dashboard loads an hour.
    async fn cache(stub: &Arc<Stub>, visitor_fetches: u32) -> Arc<Cache> {
        cache_for(stub, visitor_fetches, Duration::from_secs(15 * 60)).await
    }

    /// As [`cache`], keeping data fresh for `ttl`.
    async fn cache_for(stub: &Arc<Stub>, visitor_fetches: u32, ttl: Duration) -> Arc<Cache> {
        let cluster = cluster();
        let database = cluster.create_database();
        let db = db::connect(&DatabaseConfig {
            url: Secret::new(Url::parse(&cluster.url(&database)).unwrap()),
            max_connections: 5,
        })
        .await
        .unwrap();
        db::migrate(&db).await.unwrap();
        Arc::new(Cache::new(
            db,
            Arc::new(client(stub)),
            &CacheConfig {
                ttl,
                retention: Duration::from_secs(30 * 24 * 60 * 60),
            },
            &LimitsConfig {
                org_repositories: 1000,
                visitor_fetches_per_hour: visitor_fetches,
            },
        ))
    }

    /// What a dashboard asks about its repository.
    #[derive(Clone, Copy, Debug)]
    enum Api {
        Summary,
        Stats,
        CommitActivity,
        Languages,
        Contributors,
        Issues,
        Commits,
        Releases,
        Highlights,
        Committers,
        Hours,
    }

    impl Api {
        const ALL: [Api; 11] = [
            Api::Summary,
            Api::Stats,
            Api::CommitActivity,
            Api::Languages,
            Api::Contributors,
            Api::Issues,
            Api::Commits,
            Api::Releases,
            Api::Highlights,
            Api::Committers,
            Api::Hours,
        ];
    }

    /// The status and body of a visitor's request to `api` for `owner/repo`.
    async fn request(
        cache: &Arc<Cache>,
        api: Api,
        owner: &str,
        repo: &str,
    ) -> (StatusCode, String) {
        let visitor = Viewer::Visitor(Visitor::of(
            "203.0.113.1".parse().unwrap(),
            &HeaderMap::new(),
        ));
        let names = Path((owner.to_owned(), repo.to_owned()));
        let cache = State(cache.clone());
        let response = match api {
            Api::Summary => summary(cache, visitor, names).await,
            Api::Stats => stats(cache, visitor, names).await,
            Api::CommitActivity => commit_activity(cache, visitor, names).await,
            Api::Languages => languages(cache, visitor, names).await,
            Api::Contributors => contributors(cache, visitor, names).await,
            Api::Issues => issues(cache, visitor, names).await,
            Api::Commits => commits(cache, visitor, names).await,
            Api::Releases => releases(cache, visitor, names).await,
            Api::Highlights => highlights(cache, visitor, names).await,
            Api::Committers => committers(cache, visitor, names).await,
            Api::Hours => hours(cache, visitor, names, RawQuery(None)).await,
        };
        assert_eq!(response.headers()[header::CACHE_CONTROL], "no-store");
        let status = response.status();
        let body = axum::body::to_bytes(response.into_body(), usize::MAX)
            .await
            .unwrap();
        (status, String::from_utf8(body.to_vec()).unwrap())
    }

    /// As [`request`], with the body as JSON, `null` if there is none, and without the time
    /// of fetching, since it is the time the test ran.
    async fn ask(cache: &Arc<Cache>, api: Api, owner: &str, repo: &str) -> (StatusCode, Value) {
        let (status, body) = request(cache, api, owner, repo).await;
        if body.is_empty() {
            return (status, Value::Null);
        }
        let mut body: Value = serde_json::from_str(&body).unwrap();
        // Only the summary tells it.
        if body.get("fetched_at").is_some() {
            fetched_at(&body);
            body.as_object_mut().unwrap().remove("fetched_at");
        }
        (status, body)
    }

    /// The time of fetching in `body`, which must be as JavaScript writes it.
    fn fetched_at(body: &Value) -> DateTimeUtc {
        let text = body["fetched_at"].as_str().unwrap();
        assert!(text.ends_with('Z') && text.len() == 24, "{text}");
        text.parse().unwrap()
    }

    #[tokio::test]
    async fn names_are_spelled_as_github_spells_them() {
        let stub = github();
        let cache = cache(&stub, 30).await;
        for (owner, repo) in [("Acme", "Widget"), ("acme", "widget"), ("ACME", "WIDGET")] {
            let (status, body) = ask(&cache, Api::Summary, owner, repo).await;
            assert_eq!(
                (status, &body["name"]),
                (StatusCode::OK, &json!("Acme/Widget"))
            );
        }
    }

    #[tokio::test]
    async fn the_time_of_fetching_is_the_caches() {
        let stub = github();
        let cache = cache(&stub, 30).await;
        let before = ChronoUtc::now() - TimeDelta::milliseconds(1);
        let (_, first) = request(&cache, Api::Summary, "acme", "widget").await;
        let (_, again) = request(&cache, Api::Summary, "acme", "widget").await;
        let first = fetched_at(&serde_json::from_str(&first).unwrap());
        assert_eq!(fetched_at(&serde_json::from_str(&again).unwrap()), first);
        assert!(before <= first && first <= ChronoUtc::now(), "{first}");
        assert_eq!(stub.urls(), ["https://api.github.com/repos/acme/widget"]);
    }

    #[tokio::test]
    async fn renamed_repositories_have_their_new_name() {
        let stub = github();
        let cache = cache(&stub, 30).await;
        let (status, body) = ask(&cache, Api::Summary, "acme", "gadget").await;
        assert_eq!(
            (status, &body["name"]),
            (StatusCode::OK, &json!("Acme/Widget"))
        );
        assert_eq!(
            stub.urls(),
            [
                "https://api.github.com/repos/acme/gadget",
                "https://api.github.com/repositories/42"
            ]
        );
    }

    #[tokio::test]
    async fn the_header_shows_what_github_says_of_the_repository() {
        let stub = github();
        let cache = cache(&stub, 30).await;
        assert_eq!(
            ask(&cache, Api::Summary, "acme", "widget").await,
            (
                StatusCode::OK,
                json!({
                    "name": "Acme/Widget",
                    "stale": null,
                    "owner_avatar_url": "https://avatars.githubusercontent.com/u/1?v=4",
                    "description": "Widgets for everyone",
                    "visibility": "public",
                    "archived": true,
                    "template": true,
                    "fork": true,
                    "parent": "Upstream/Widget",
                    "topics": ["widgets", "rust"],
                    "license": "MIT License",
                    "default_branch": "main",
                    "homepage": "https://widget.example/docs",
                    "created_at": "2015-03-01T10:00:00Z",
                    "pushed_at": "2026-10-20T08:30:00Z",
                })
            )
        );
        assert_eq!(
            ask(&cache, Api::Summary, "acme", "bare").await,
            (
                StatusCode::OK,
                json!({
                    "name": "acme/bare",
                    "stale": null,
                    "owner_avatar_url": null,
                    "description": null,
                    "visibility": "public",
                    "archived": false,
                    "template": false,
                    "fork": false,
                    "parent": null,
                    "topics": [],
                    "license": null,
                    "default_branch": "main",
                    "homepage": null,
                    "created_at": "2026-10-20T08:00:00Z",
                    "pushed_at": null,
                })
            )
        );
    }

    #[tokio::test]
    async fn what_the_header_cannot_show_safely_is_left_out() {
        let stub = github();
        let cache = cache(&stub, 30).await;
        assert_eq!(
            ask(&cache, Api::Summary, "acme", "odd").await,
            (
                StatusCode::OK,
                json!({
                    "name": "acme/odd",
                    "stale": null,
                    // Only from https URLs.
                    "owner_avatar_url": null,
                    "description": null,
                    // GitHub's own words, else what `private` says.
                    "visibility": "public",
                    "archived": false,
                    "template": false,
                    "fork": true,
                    // No repository is named so.
                    "parent": null,
                    "topics": ["ok"],
                    "license": null,
                    "default_branch": null,
                    // Links only to http and https URLs (NFR-SEC-03).
                    "homepage": null,
                    "created_at": null,
                    "pushed_at": null,
                })
            )
        );
    }

    #[tokio::test]
    async fn the_header_says_why_its_data_is_no_newer() {
        let down = Arc::new(AtomicBool::new(false));
        let stub = Stub::new({
            let down = down.clone();
            move |_| match down.load(Ordering::Relaxed) {
                true => answer(502, &[], r#"{"message": "Server Error"}"#),
                false => answer(200, &[], WIDGET),
            }
        });
        // Nothing is fresh, and visitors may fetch nothing.
        let cache = cache_for(&stub, 0, Duration::ZERO).await;
        let signed_in = Viewer::SignedIn {
            user_id: 1,
            sign_in: Secret::new("sign-in".to_owned()),
        };
        let visitor = Viewer::Visitor(Visitor::of(
            "203.0.113.1".parse().unwrap(),
            &HeaderMap::new(),
        ));
        let ask = async |viewer: &Viewer| {
            let names = Path(("acme".to_owned(), "widget".to_owned()));
            let response = summary(State(cache.clone()), viewer.clone(), names).await;
            let status = response.status();
            let body = axum::body::to_bytes(response.into_body(), usize::MAX)
                .await
                .unwrap();
            let body: Value = serde_json::from_slice(&body).unwrap();
            (status, body["stale"].clone(), fetched_at(&body))
        };

        // Just fetched: as fresh as can be.
        let (status, stale, fetched) = ask(&signed_in).await;
        assert_eq!((status, stale), (StatusCode::OK, Value::Null));
        // A visitor who may not fetch from GitHub now is served what is cached, and told
        // why it is no newer, so that the dashboard can ask them to sign in.
        assert_eq!(
            ask(&visitor).await,
            (StatusCode::OK, json!("held"), fetched)
        );
        // GitHub fails: what is cached is served, with why it is no newer.
        down.store(true, Ordering::Relaxed);
        assert_eq!(
            ask(&signed_in).await,
            (StatusCode::OK, json!("github"), fetched)
        );
        assert_eq!(stub.urls().len(), 2);
    }

    #[test]
    fn links_are_to_absolute_urls_with_the_schemes_allowed() {
        let web = |url: &str| link(Some(&json!(url)), &["http", "https"]);
        assert_eq!(
            web("http://widget.example").as_deref(),
            Some("http://widget.example/")
        );
        assert_eq!(
            web(" https://widget.example/docs?a=1#b ").as_deref(),
            Some("https://widget.example/docs?a=1#b")
        );
        for url in [
            "",
            "widget.example",
            "/docs",
            "javascript:alert(1)",
            "ftp://widget.example",
        ] {
            assert_eq!(web(url), None, "{url}");
        }
        assert_eq!(link(Some(&json!(7)), &["https"]), None);
        assert_eq!(link(None, &["https"]), None);
        assert_eq!(
            link(Some(&json!("http://avatars.example/u/2")), &["https"]),
            None
        );
    }

    #[tokio::test]
    async fn stat_cards_count_issues_and_pull_requests_apart() {
        let stub = github();
        let cache = cache(&stub, 30).await;
        let widget = json!({
            "stars": 12345,
            "forks": 678,
            "watchers": 321,
            "open_issues": 33,
            "open_pull_requests": 12,
            "latest_release": {
                "tag": "v2.1.0",
                "published_at": "2026-10-01T12:00:00Z",
                "url": "https://github.com/Acme/Widget/releases/tag/v2.1.0",
            },
            "passed": {},
        });
        assert_eq!(
            ask(&cache, Api::Stats, "acme", "widget").await,
            (StatusCode::OK, widget.clone())
        );

        // What is under the repository is asked for by its names as GitHub spells them,
        // here those of the repository it was renamed to, and is then cached.
        assert_eq!(
            ask(&cache, Api::Stats, "acme", "gadget").await,
            (StatusCode::OK, widget)
        );
        let mut urls = stub.urls();
        urls.sort();
        assert_eq!(
            urls,
            [
                "https://api.github.com/repos/Acme/Widget/releases/latest",
                "https://api.github.com/repos/acme/gadget",
                "https://api.github.com/repos/acme/widget",
                "https://api.github.com/repositories/42",
                "https://api.github.com/search/issues?q=repo%3AAcme%2FWidget+is%3Apr+is%3Aopen&per_page=1",
            ]
        );
    }

    #[tokio::test]
    async fn a_repository_without_releases_has_no_latest_one() {
        let stub = github();
        let cache = cache(&stub, 30).await;
        let bare = json!({
            "stars": 0,
            "forks": 0,
            "watchers": 0,
            "open_issues": 0,
            "open_pull_requests": 0,
            "latest_release": null,
            "passed": {},
        });
        assert_eq!(
            ask(&cache, Api::Stats, "acme", "bare").await,
            (StatusCode::OK, bare.clone())
        );
        // GitHub's "not found" was the answer, so it is not asked again.
        assert_eq!(
            ask(&cache, Api::Stats, "acme", "bare").await,
            (StatusCode::OK, bare)
        );
        assert_eq!(stub.urls().len(), 3);
    }

    #[tokio::test]
    async fn counts_read_at_different_times_never_go_below_zero() {
        let stub = github();
        let cache = cache(&stub, 30).await;
        let (status, body) = ask(&cache, Api::Stats, "acme", "racy").await;
        assert_eq!(
            (status, &body["open_issues"], &body["open_pull_requests"]),
            (StatusCode::OK, &json!(0), &json!(3))
        );
    }

    #[test]
    fn releases_link_only_to_their_page_on_github() {
        let release = |url: &str| {
            release(
                &json!({"tag_name": "v1", "created_at": "2026-10-01T12:00:00Z", "html_url": url}),
            )
        };
        assert_eq!(
            release("https://github.com/acme/widget/releases/tag/v1"),
            Some(json!({
                "tag": "v1",
                "published_at": "2026-10-01T12:00:00Z",
                "url": "https://github.com/acme/widget/releases/tag/v1",
            }))
        );
        for url in [
            "http://github.com/acme/widget",
            "https://evil.example/",
            "javascript:x",
        ] {
            assert_eq!(release(url).unwrap()["url"], Value::Null, "{url}");
        }
        assert_eq!(super::release(&json!({"tag_name": ""})), None);
    }

    #[tokio::test]
    async fn commit_activity_is_by_week_oldest_first() {
        let stub = github();
        let cache = cache(&stub, 30).await;
        let (status, body) = ask(&cache, Api::CommitActivity, "acme", "gadget").await;
        assert_eq!(status, StatusCode::OK);
        let weeks = body["weeks"].as_array().unwrap();
        assert_eq!(weeks.len(), 52);
        assert_eq!(weeks[0], json!({"week": "2025-10-26", "commits": 0}));
        assert_eq!(weeks[1], json!({"week": "2025-11-02", "commits": 1}));
        assert_eq!(weeks[51], json!({"week": "2026-10-18", "commits": 51}));
        // All on Sundays.
        assert_eq!(body["weekdays"], json!([1326, 0, 0, 0, 0, 0, 0]));
        // Under the names of the repository it was renamed to.
        assert!(
            stub.urls().contains(
                &"https://api.github.com/repos/Acme/Widget/stats/commit_activity".to_owned()
            ),
            "{:?}",
            stub.urls()
        );
    }

    #[test]
    fn commit_activity_is_the_last_52_weeks_github_gave() {
        let week = |week: i64, total: u64| json!({"week": week * 7 * 24 * 60 * 60, "total": total});
        let mut given: Vec<Value> = (0..53).map(|n| week(n, n as u64)).collect();
        given.reverse();
        let weeks = weeks(&Value::from(given)).unwrap();
        assert_eq!(weeks.len(), 52);
        assert_eq!(weeks[0], json!({"week": "1970-01-08", "commits": 1}));
        assert_eq!(weeks[51], json!({"week": "1970-12-31", "commits": 52}));
        // What GitHub gives for an empty repository.
        for empty in [Value::Null, json!({}), json!([])] {
            assert_eq!(super::weeks(&empty), Some(Vec::new()), "{empty}");
        }
        for odd in [
            json!({"message": "Not computed"}),
            json!([{"week": "soon", "total": 1}]),
            json!([{"week": 0, "total": -1}]),
            json!([{"total": 1}]),
            json!("weeks"),
        ] {
            assert_eq!(super::weeks(&odd), None, "{odd}");
        }
    }

    #[tokio::test]
    async fn statistics_github_is_still_computing_are_asked_for_again() {
        let stub = github();
        let cache = cache(&stub, 30).await;
        for api in [
            Api::CommitActivity,
            Api::Highlights,
            Api::Committers,
            Api::Hours,
        ] {
            for _ in 0..2 {
                assert_eq!(
                    ask(&cache, api, "acme", "busy").await,
                    (StatusCode::ACCEPTED, Value::Null),
                    "{api:?}"
                );
            }
        }
        // Nothing is cached of what GitHub has yet to compute.
        let asked = stub.urls();
        for (statistic, times) in [
            ("commit_activity", 4),
            ("contributors", 2),
            ("punch_card", 2),
        ] {
            let computing = format!("https://api.github.com/repos/acme/busy/stats/{statistic}");
            assert_eq!(
                asked.iter().filter(|url| **url == computing).count(),
                times,
                "{asked:?}"
            );
        }
    }

    #[tokio::test]
    async fn languages_are_the_top_8_and_the_rest_together() {
        let stub = github();
        let cache = cache(&stub, 30).await;
        assert_eq!(
            ask(&cache, Api::Languages, "acme", "widget").await,
            (
                StatusCode::OK,
                json!({
                    "languages": [
                        {"name": "Rust", "bytes": 50000},
                        {"name": "TypeScript", "bytes": 30000},
                        // As large as each other, so by name.
                        {"name": "CSS", "bytes": 5000},
                        {"name": "HTML", "bytes": 5000},
                        {"name": "Shell", "bytes": 1000},
                        {"name": "Dockerfile", "bytes": 500},
                        {"name": "Makefile", "bytes": 300},
                        {"name": "JavaScript", "bytes": 200},
                    ],
                    // Python and Nix.
                    "other": 150,
                })
            )
        );
        assert_eq!(
            shares(&json!({"Rust": 10, "Other": 5})),
            Some(json!({
                "languages": [{"name": "Rust", "bytes": 10}, {"name": "Other", "bytes": 5}],
                "other": 0,
            }))
        );
        assert_eq!(shares(&json!(["Rust"])), None);
    }

    #[tokio::test]
    async fn contributors_are_those_with_the_most_commits() {
        let stub = github();
        let cache = cache(&stub, 30).await;
        assert_eq!(
            ask(&cache, Api::Contributors, "acme", "widget").await,
            (
                StatusCode::OK,
                json!({
                    "contributors": [
                        // Not a page on GitHub.
                        {"login": "bob", "avatar_url": null, "url": null, "commits": 300},
                        {
                            "login": "alice",
                            "avatar_url": "https://avatars.githubusercontent.com/u/2?v=4",
                            "url": "https://github.com/alice",
                            "commits": 120,
                        },
                        {
                            "login": "dependabot[bot]",
                            "avatar_url": "https://avatars.githubusercontent.com/in/29110?v=4",
                            "url": "https://github.com/apps/dependabot",
                            "commits": 40,
                        },
                        // Avatars only from https URLs, and links only to GitHub's pages.
                        {"login": "mallory", "avatar_url": null, "url": null, "commits": 7},
                    ],
                    // As GitHub lists them, those it gave no login or count too. They fit
                    // on one page, so they are not counted apart.
                    "count": 6,
                    "too_large": false,
                    "passed": {},
                })
            )
        );
        assert!(
            stub.urls().contains(
                &"https://api.github.com/repos/Acme/Widget/contributors?per_page=10".to_owned()
            ),
            "{:?}",
            stub.urls()
        );
    }

    #[tokio::test]
    async fn contributors_and_releases_past_a_page_are_counted_apart() {
        let stub = github();
        let cache = cache(&stub, 30).await;
        let (status, contributors) = ask(&cache, Api::Contributors, "acme", "crowded").await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(
            (
                contributors["contributors"].as_array().unwrap().len(),
                &contributors["count"],
                &contributors["too_large"]
            ),
            (10, &json!(1234), &json!(false))
        );
        let (status, releases) = ask(&cache, Api::Releases, "acme", "crowded").await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(
            (
                releases["releases"].as_array().unwrap().len(),
                &releases["count"]
            ),
            (5, &json!(137))
        );
        // The latest of 137, numbered from the count, since no draft is on the page read.
        let numbers: Vec<&Value> = releases["releases"]
            .as_array()
            .unwrap()
            .iter()
            .map(|release| &release["number"])
            .collect();
        assert_eq!(
            numbers,
            [
                &json!(137),
                &json!(136),
                &json!(135),
                &json!(134),
                &json!(133)
            ]
        );
        // Both are then cached.
        assert_eq!(
            ask(&cache, Api::Releases, "acme", "crowded").await,
            (status, releases)
        );
        let mut urls = stub.urls();
        urls.sort();
        assert_eq!(
            urls,
            [
                "https://api.github.com/repos/acme/crowded",
                "https://api.github.com/repos/acme/crowded/contributors?per_page=1",
                "https://api.github.com/repos/acme/crowded/contributors?per_page=10",
                "https://api.github.com/repos/acme/crowded/releases?per_page=1",
                "https://api.github.com/repos/acme/crowded/releases?per_page=100",
            ]
        );
    }

    #[tokio::test]
    async fn contributors_github_lists_but_will_not_count_have_no_count() {
        let stub = github();
        let cache = cache(&stub, 30).await;
        let (status, body) = ask(&cache, Api::Contributors, "acme", "uncountable").await;
        assert_eq!(
            (
                status,
                body["contributors"].as_array().unwrap().len(),
                &body["count"],
                &body["too_large"]
            ),
            (StatusCode::OK, 10, &Value::Null, &json!(false))
        );
    }

    #[tokio::test]
    async fn contributors_github_does_not_list_are_said_to_be_too_many() {
        let stub = github();
        let cache = cache(&stub, 30).await;
        assert_eq!(
            ask(&cache, Api::Contributors, "acme", "huge").await,
            (
                StatusCode::OK,
                json!({"contributors": [], "count": null, "too_large": true, "passed": {}})
            )
        );
    }

    #[tokio::test]
    async fn issues_and_pull_requests_are_counted_by_state_and_the_latest_listed() {
        let stub = github();
        let cache = cache(&stub, 30).await;
        assert_eq!(
            ask(&cache, Api::Issues, "acme", "widget").await,
            (
                StatusCode::OK,
                json!({
                    // Open issues as the stat cards count them.
                    "issues": {"open": 33, "closed": 120},
                    // Closed without being merged.
                    "pull_requests": {"open": 12, "merged": 300, "closed": 40},
                    "recent": [
                        {
                            "number": 50,
                            "title": "Widgets wobble",
                            "kind": "issue",
                            "state": "open",
                            "author": "alice",
                            "created_at": "2026-10-20T08:00:00Z",
                            "updated_at": "2026-10-22T09:00:00Z",
                            "url": "https://github.com/Acme/Widget/issues/50",
                        },
                        {
                            "number": 49,
                            "title": "Steady the widgets",
                            "kind": "pull_request",
                            "state": "merged",
                            "author": "bob",
                            "created_at": "2026-10-19T08:00:00Z",
                            "updated_at": "2026-10-21T08:00:00Z",
                            "url": "https://github.com/Acme/Widget/pull/49",
                        },
                        {
                            "number": 48,
                            "title": "Paint the widgets",
                            "kind": "pull_request",
                            "state": "closed",
                            "author": "carol",
                            "created_at": "2026-10-18T08:00:00Z",
                            "updated_at": "2026-10-20T08:00:00Z",
                            "url": "https://github.com/Acme/Widget/pull/48",
                        },
                        // Links only to GitHub's pages.
                        {
                            "number": 47,
                            "title": "Widgets are too blue",
                            "kind": "issue",
                            "state": "closed",
                            "author": null,
                            "created_at": null,
                            "updated_at": null,
                            "url": null,
                        },
                        // A draft is open, as the counts have it.
                        {
                            "number": 46,
                            "title": "Square widgets",
                            "kind": "pull_request",
                            "state": "open",
                            "author": "dave",
                            "created_at": null,
                            "updated_at": null,
                            "url": null,
                        },
                    ],
                })
            )
        );
        assert!(
            stub.urls().contains(
                &"https://api.github.com/repos/Acme/Widget/issues?state=all&sort=updated&direction=desc&per_page=20"
                    .to_owned()
            ),
            "{:?}",
            stub.urls()
        );
    }

    #[tokio::test]
    async fn the_open_pull_requests_are_searched_once_for_stats_and_issues() {
        let stub = github();
        let cache = cache(&stub, 30).await;
        assert_eq!(
            ask(&cache, Api::Stats, "acme", "widget").await.0,
            StatusCode::OK
        );
        assert_eq!(
            ask(&cache, Api::Issues, "acme", "widget").await.0,
            StatusCode::OK
        );
        let open = "https://api.github.com/search/issues?q=repo%3AAcme%2FWidget+is%3Apr+is%3Aopen&per_page=1";
        let asked = stub.urls();
        assert_eq!(
            asked.iter().filter(|url| *url == open).count(),
            1,
            "{asked:?}"
        );
    }

    #[tokio::test]
    async fn features_turned_off_are_said_to_be_and_not_searched() {
        let stub = github();
        let cache = cache(&stub, 30).await;
        assert_eq!(
            ask(&cache, Api::Issues, "acme", "mirror").await,
            (
                StatusCode::OK,
                json!({
                    "issues": null,
                    "pull_requests": {"open": 2, "merged": 5, "closed": 1},
                    // GitHub lists pull requests with issues, even with issues turned off.
                    "recent": [{
                        "number": 3,
                        "title": "Mirror the widgets",
                        "kind": "pull_request",
                        "state": "open",
                        "author": "erin",
                        "created_at": "2026-10-22T08:00:00Z",
                        "updated_at": null,
                        "url": "https://github.com/acme/mirror/pull/3",
                    }],
                })
            )
        );
        assert_eq!(
            ask(&cache, Api::Issues, "acme", "locked").await,
            (
                StatusCode::OK,
                json!({"issues": null, "pull_requests": null, "recent": []})
            )
        );
        let mut searches: Vec<String> = stub
            .urls()
            .into_iter()
            .filter(|url| url.contains("/search/"))
            .collect();
        searches.sort();
        // Open pull requests are searched for all the same, as the stat cards search them.
        assert_eq!(
            searches,
            [
                "https://api.github.com/search/issues?q=repo%3Aacme%2Flocked+is%3Apr+is%3Aopen&per_page=1",
                "https://api.github.com/search/issues?q=repo%3Aacme%2Fmirror+is%3Apr+is%3Aclosed+is%3Aunmerged&per_page=1",
                "https://api.github.com/search/issues?q=repo%3Aacme%2Fmirror+is%3Apr+is%3Amerged&per_page=1",
                "https://api.github.com/search/issues?q=repo%3Aacme%2Fmirror+is%3Apr+is%3Aopen&per_page=1",
            ]
        );
    }

    #[tokio::test]
    async fn commits_show_their_first_line_author_and_time() {
        let stub = github();
        let cache = cache(&stub, 30).await;
        assert_eq!(
            ask(&cache, Api::Commits, "acme", "widget").await,
            (
                StatusCode::OK,
                json!({
                    "commits": [
                        // When it landed, by the account of who wrote it.
                        {
                            "sha": "a1b2c3d",
                            "message": "Steady the widgets (#49)",
                            "author": "alice",
                            "author_avatar_url": "https://avatars.githubusercontent.com/u/2?v=4",
                            "committed_at": "2026-10-21T08:00:00Z",
                            "url": "https://github.com/Acme/Widget/commit/a1b2c3d",
                        },
                        // By the name in the commit, without an account on GitHub.
                        {
                            "sha": "b2c3d4e",
                            "message": "Fix a typo",
                            "author": "Bob Example",
                            "author_avatar_url": null,
                            "committed_at": "2026-10-18T08:00:00Z",
                            "url": null,
                        },
                        // Avatars only from https URLs.
                        {
                            "sha": "c3d4e5f",
                            "message": null,
                            "author": null,
                            "author_avatar_url": null,
                            "committed_at": null,
                            "url": null,
                        },
                    ],
                })
            )
        );
        // The default branch's, under the names of the repository it was renamed to.
        assert!(
            stub.urls().contains(
                &"https://api.github.com/repos/Acme/Widget/commits?per_page=10".to_owned()
            ),
            "{:?}",
            stub.urls()
        );
    }

    #[tokio::test]
    async fn releases_are_the_latest_without_drafts() {
        let stub = github();
        let cache = cache(&stub, 30).await;
        assert_eq!(
            ask(&cache, Api::Releases, "acme", "widget").await,
            (
                StatusCode::OK,
                json!({
                    "releases": [
                        // Its name only repeats its tag.
                        {
                            "tag": "v3.0.0-rc.1",
                            "name": null,
                            "published_at": "2026-10-11T12:00:00Z",
                            "prerelease": true,
                            "target": "next",
                            "url": "https://github.com/Acme/Widget/releases/tag/v3.0.0-rc.1",
                            // The third of the three listed, oldest first.
                            "number": 3,
                        },
                        {
                            "tag": "v2.1.0",
                            "name": "Widget 2.1",
                            "published_at": "2026-10-01T12:00:00Z",
                            "prerelease": false,
                            "target": "main",
                            "url": "https://github.com/Acme/Widget/releases/tag/v2.1.0",
                            "number": 2,
                        },
                        {
                            "tag": "v2.0.0",
                            "name": null,
                            "published_at": "2026-06-01T12:00:00Z",
                            "prerelease": false,
                            "target": null,
                            "url": null,
                            "number": 1,
                        },
                    ],
                    // As GitHub lists them, the draft and the release without a tag too.
                    // They fit on one page, so they are not counted apart.
                    "count": 5,
                })
            )
        );
        assert!(
            stub.urls().contains(
                &"https://api.github.com/repos/Acme/Widget/releases?per_page=100".to_owned()
            ),
            "{:?}",
            stub.urls()
        );
    }

    #[tokio::test]
    async fn highlights_sum_up_the_last_52_weeks() {
        let stub = github();
        let cache = cache(&stub, 30).await;
        let expected = json!({
            "from": "2025-10-26",
            "to": "2026-10-18",
            // 0 + 1 + … + 51.
            "commits": 1326,
            "active_weeks": 51,
            "busiest_week": {"week": "2026-10-18", "commits": 51},
            // All on Sundays.
            "weekdays": [1326, 0, 0, 0, 0, 0, 0],
            "busiest_weekday": {"day": 0, "commits": 1326},
            // All but the first week.
            "longest_run": {"weeks": 51, "from": "2025-11-02", "to": "2026-10-18"},
            // Of the releases in the period, neither the draft nor the release without a tag:
            // a prerelease, and two releases, the latest of which is v2.1.0.
            "releases": {
                "count": 3,
                "prereleases": 1,
                "more": false,
                "latest": {
                    "tag": "v2.1.0",
                    "published_at": "2026-10-01T12:00:00Z",
                    "url": "https://github.com/Acme/Widget/releases/tag/v2.1.0",
                },
            },
        });
        assert_eq!(
            ask(&cache, Api::Highlights, "acme", "gadget").await,
            (StatusCode::OK, expected.clone())
        );
        // Under the names of the repository it was renamed to, the releases as the releases
        // widget reads them, and then from the cache: the widget asks GitHub nothing more.
        assert_eq!(
            ask(&cache, Api::Highlights, "acme", "gadget").await,
            (StatusCode::OK, expected)
        );
        assert_eq!(
            ask(&cache, Api::Releases, "acme", "gadget").await.0,
            StatusCode::OK
        );
        let mut urls = stub.urls();
        urls.sort();
        urls.dedup();
        assert_eq!(
            urls,
            [
                "https://api.github.com/repos/Acme/Widget/releases?per_page=100",
                "https://api.github.com/repos/Acme/Widget/stats/commit_activity",
                "https://api.github.com/repos/acme/gadget",
                "https://api.github.com/repositories/42",
            ]
        );
        assert_eq!(stub.urls().len(), 4);
    }

    /// Weeks from Sunday 2026-01-04 with `commits` each, by day if `days`.
    fn weeks_of(commits: &[u64], days: bool) -> Vec<Week> {
        let first: DateTimeUtc = "2026-01-04T00:00:00Z".parse().unwrap();
        commits
            .iter()
            .zip(0..)
            .map(|(commits, week)| Week {
                start: first + TimeDelta::weeks(week),
                commits: *commits,
                days: days.then_some([0, 0, 0, *commits, 0, 0, 0]),
            })
            .collect()
    }

    fn no_releases() -> List {
        List {
            items: Vec::new(),
            truncated: false,
        }
    }

    #[test]
    fn highlights_ties_go_to_the_latest_week_and_run() {
        let now = "2027-01-01T00:00:00Z".parse().unwrap();
        let weeks = weeks_of(&[4, 4, 0, 2, 9, 0, 9, 1, 0, 3, 3], true);
        let year = year(&weeks, &no_releases(), now);
        assert_eq!(year["from"], "2026-01-04");
        assert_eq!(year["to"], "2026-03-15");
        assert_eq!(year["commits"], 35);
        assert_eq!(year["active_weeks"], 8);
        // Two weeks of 9: the latest.
        assert_eq!(
            year["busiest_week"],
            json!({"week": "2026-02-15", "commits": 9})
        );
        assert_eq!(year["weekdays"], json!([0, 0, 0, 35, 0, 0, 0]));
        assert_eq!(year["busiest_weekday"], json!({"day": 3, "commits": 35}));
        // Four runs of two weeks: the latest.
        assert_eq!(
            year["longest_run"],
            json!({"weeks": 2, "from": "2026-03-08", "to": "2026-03-15"})
        );
        // Weekdays with as many commits: the first from Sunday.
        let mut even = weeks_of(&[1, 1], true);
        even[0].days = Some([0, 1, 0, 0, 0, 0, 0]);
        even[1].days = Some([0, 0, 0, 0, 0, 1, 0]);
        assert_eq!(
            super::year(&even, &no_releases(), now)["busiest_weekday"],
            json!({"day": 1, "commits": 1})
        );
    }

    #[test]
    fn a_run_is_of_weeks_in_a_row() {
        let now = "2027-01-01T00:00:00Z".parse().unwrap();
        let mut weeks = weeks_of(&[1, 1, 1], true);
        // A week that GitHub left out breaks the run.
        weeks[2].start += TimeDelta::weeks(1);
        assert_eq!(
            year(&weeks, &no_releases(), now)["longest_run"],
            json!({"weeks": 2, "from": "2026-01-04", "to": "2026-01-11"})
        );
    }

    #[test]
    fn a_year_without_commits_has_no_busiest_week() {
        let now = "2027-01-01T00:00:00Z".parse().unwrap();
        let year = year(&weeks_of(&[0; 52], true), &no_releases(), now);
        assert_eq!(
            (
                &year["commits"],
                &year["active_weeks"],
                &year["busiest_week"],
                &year["busiest_weekday"],
                &year["longest_run"],
            ),
            (
                &json!(0),
                &json!(0),
                &Value::Null,
                &Value::Null,
                &Value::Null
            )
        );
        // Weeks that GitHub did not count by day.
        let mut weeks = weeks_of(&[3, 1], true);
        weeks[1].days = None;
        let year = super::year(&weeks, &no_releases(), now);
        assert_eq!(
            (&year["weekdays"], &year["busiest_weekday"]),
            (&Value::Null, &Value::Null)
        );
        assert_eq!(year["commits"], 4);
        // Nor any weeks, as for an empty repository: the 52 weeks to now's.
        let year = super::year(&[], &no_releases(), now);
        assert_eq!(
            (&year["from"], &year["to"]),
            (&json!("2026-01-04"), &json!("2026-12-27"))
        );
    }

    #[test]
    fn activity_weeks_keep_their_days() {
        let given = json!([
            {"week": 1_761_436_800, "total": 3, "days": [1, 0, 0, 2, 0, 0, 0]},
            {"week": 1_762_041_600, "total": 1, "days": [1, 0]},
            {"week": 1_762_646_400, "total": 1},
        ]);
        let weeks = activity_weeks(&given).unwrap();
        assert_eq!(
            weeks.iter().map(|week| week.days).collect::<Vec<_>>(),
            [Some([1, 0, 0, 2, 0, 0, 0]), None, None]
        );
        assert_eq!(date(weeks[0].start), "2025-10-26");
    }

    #[test]
    fn weeks_start_on_sunday_at_midnight_utc() {
        for (at, sunday) in [
            ("2026-10-18T00:00:00Z", "2026-10-18T00:00:00Z"),
            ("2026-10-24T23:59:59Z", "2026-10-18T00:00:00Z"),
            ("2026-10-21T12:00:00Z", "2026-10-18T00:00:00Z"),
        ] {
            assert_eq!(
                week_of(at.parse().unwrap()),
                sunday.parse::<DateTimeUtc>().unwrap()
            );
        }
        assert_eq!(
            date(period_from("2026-10-18T00:00:00Z".parse().unwrap())),
            "2025-10-26"
        );
    }

    #[test]
    fn releases_in_the_period_past_100_are_said_to_be_more() {
        let from = "2026-01-04T00:00:00Z".parse().unwrap();
        let release = |n: u32, at: &str| {
            json!({"tag_name": format!("v{n}"), "published_at": at, "draft": false,
                   "prerelease": false})
        };
        let page = |oldest: &str| List {
            items: (0..99)
                .map(|n| release(n, "2026-06-01T00:00:00Z"))
                .chain([release(99, oldest)])
                .collect(),
            truncated: true,
        };
        let shipped_from = |list: &List| shipped(list, from);
        // The page reaches back to the period's start, so more may be in it.
        let all = shipped_from(&page("2026-01-04T00:00:00Z"));
        assert_eq!((&all["count"], &all["more"]), (&json!(100), &json!(true)));
        // Or before it, so there are no more.
        let some = shipped_from(&page("2025-12-31T00:00:00Z"));
        assert_eq!((&some["count"], &some["more"]), (&json!(99), &json!(false)));
        // Releases whose dates GitHub does not tell are not counted.
        let undated = List {
            items: vec![json!({"tag_name": "v1"})],
            truncated: true,
        };
        assert_eq!(
            shipped_from(&undated),
            json!({"count": 0, "prereleases": 0, "more": false, "latest": null})
        );
    }

    #[tokio::test]
    async fn committers_are_those_with_the_most_commits_in_the_last_52_weeks() {
        let stub = github();
        let cache = cache(&stub, 30).await;
        let account = |login: &str, commits: u64| {
            json!({
                "login": login,
                "avatar_url": format!("https://avatars.githubusercontent.com/{login}"),
                "url": format!("https://github.com/{login}"),
                "commits": commits,
            })
        };
        assert_eq!(
            ask(&cache, Api::Committers, "acme", "widget").await,
            (
                StatusCode::OK,
                json!({
                    "from": "2025-10-26",
                    "to": "2026-10-18",
                    "committers": [
                        account("bob", 20),
                        // As many as each other: by login.
                        account("alice", 10),
                        account("carol", 10),
                        // Avatars only from https URLs, and links only to GitHub's pages.
                        {"login": "mallory", "avatar_url": null, "url": null, "commits": 3},
                        account("eve", 1),
                    ],
                    // Frank too, and the author whom GitHub knows no account of, but not
                    // dave, whose commits were all before the period.
                    "authors": 7,
                    "commits": 52,
                    "listed": 8,
                    "capped": false,
                    "too_large": false,
                })
            )
        );
        // Kept as only the period's commits, without email addresses.
        let path = path_under("Acme/Widget", &["stats", "contributors"]);
        let kept = cache.stored_shared(&path).await.unwrap();
        assert_eq!(kept, None, "the whole answer is not cached");
        assert_eq!(
            stub.urls(),
            [
                "https://api.github.com/repos/acme/widget",
                "https://api.github.com/repos/Acme/Widget/stats/contributors",
            ]
        );
    }

    #[test]
    fn contributions_are_kept_for_the_last_52_weeks_only() {
        let first = LAST_WEEK - 51 * WEEK_SECONDS;
        let given = json!([
            {"author": {"login": "alice", "avatar_url": "https://a.example/a",
                        "html_url": "https://github.com/alice", "email": "alice@example.com",
                        "id": 1},
             "total": 9,
             "weeks": [{"w": first - WEEK_SECONDS, "a": 1, "d": 1, "c": 5},
                       {"w": first, "a": 1, "d": 1, "c": 1},
                       {"w": first + WEEK_SECONDS, "a": 0, "d": 0, "c": 0},
                       {"w": LAST_WEEK, "a": 1, "d": 1, "c": 3}]},
            {"author": null, "total": 2, "weeks": [{"w": LAST_WEEK, "c": 2}]},
            {"author": {"login": "bob"}, "total": 4,
             "weeks": [{"w": first - WEEK_SECONDS, "c": 4}]},
            {"author": {"login": "odd"}, "total": 1, "weeks": [{"w": "soon", "c": 1}]},
            "odd",
        ]);
        assert_eq!(
            recent_contributions(given),
            json!({
                "to": LAST_WEEK,
                "listed": 5,
                "authors": [
                    {"login": "alice", "avatar_url": "https://a.example/a",
                     "html_url": "https://github.com/alice",
                     "weeks": [[first, 1], [LAST_WEEK, 3]]},
                    {"login": null, "avatar_url": null, "html_url": null,
                     "weeks": [[LAST_WEEK, 2]]},
                ],
            })
        );
        // What GitHub gives for an empty repository.
        for empty in [Value::Null, json!({}), json!([])] {
            assert_eq!(
                recent_contributions(empty.clone()),
                json!({"to": null, "listed": 0, "authors": []}),
                "{empty}"
            );
        }
        // Anything else is kept, to be refused.
        let odd = json!({"message": "Not computed"});
        assert_eq!(recent_contributions(odd.clone()), odd);
        assert_eq!(top_committers(&odd), None);
    }

    #[tokio::test]
    async fn committers_github_lists_100_are_said_to_be_capped() {
        let stub = github();
        let cache = cache(&stub, 30).await;
        let (status, body) = ask(&cache, Api::Committers, "acme", "crowded").await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(
            (
                body["committers"].as_array().unwrap().len(),
                &body["committers"][0]["login"],
                &body["authors"],
                &body["listed"],
                &body["capped"],
            ),
            (5, &json!("c00"), &json!(100), &json!(100), &json!(true))
        );
    }

    #[tokio::test]
    async fn statistics_github_will_not_compute_are_said_to_be_too_large() {
        let stub = github();
        let cache = cache(&stub, 30).await;
        assert_eq!(
            ask(&cache, Api::Committers, "acme", "huge").await,
            (
                StatusCode::OK,
                json!({
                    "from": null, "to": null, "committers": [], "authors": null,
                    "commits": null, "listed": null, "capped": false, "too_large": true,
                })
            )
        );
        let (status, hours) = ask(&cache, Api::Hours, "acme", "huge").await;
        assert_eq!(
            (
                status,
                &hours["too_large"],
                &hours["commits"],
                &hours["peak"]
            ),
            (StatusCode::OK, &json!(true), &json!(0), &Value::Null)
        );
    }

    #[tokio::test]
    async fn peak_hours_are_by_weekday_and_hour() {
        let stub = github();
        let cache = cache(&stub, 30).await;
        let (status, hours) = ask(&cache, Api::Hours, "acme", "widget").await;
        assert_eq!(status, StatusCode::OK);
        let mut grid = [[0u64; 24]; 7];
        grid[1][9] = 10;
        grid[2][14] = 25;
        grid[3][14] = 25;
        assert_eq!(
            hours,
            json!({
                "hours": grid,
                "commits": 60,
                // Of the hours and days with as many, the first from Sunday at midnight.
                "peak": {"day": 2, "hour": 14, "commits": 25},
                "busiest_day": {"day": 2, "commits": 25},
                "busiest_hour": {"hour": 14, "commits": 50},
                "too_large": false,
            })
        );
        assert!(
            stub.urls()
                .contains(&"https://api.github.com/repos/Acme/Widget/stats/punch_card".to_owned()),
            "{:?}",
            stub.urls()
        );
    }

    #[tokio::test]
    async fn held_hours_are_what_the_cache_holds_alone() {
        let stub = github();
        let cache = cache(&stub, 30).await;
        let held = async || {
            let visitor = Viewer::Visitor(Visitor::of(
                "203.0.113.1".parse().unwrap(),
                &HeaderMap::new(),
            ));
            let names = Path(("acme".to_owned(), "widget".to_owned()));
            let query = RawQuery(Some("held=1".to_owned()));
            let response = hours(State(cache.clone()), visitor, names, query).await;
            assert_eq!(response.headers()[header::CACHE_CONTROL], "no-store");
            let status = response.status();
            let body = axum::body::to_bytes(response.into_body(), usize::MAX)
                .await
                .unwrap();
            (status, serde_json::from_slice::<Value>(&body).ok())
        };
        let punch_card = "https://api.github.com/repos/Acme/Widget/stats/punch_card".to_owned();

        // Before the Highlights fetched it, nothing, and GitHub is not asked for it.
        assert_eq!(held().await, (StatusCode::NO_CONTENT, None));
        assert!(!stub.urls().contains(&punch_card), "{:?}", stub.urls());

        let (status, hours) = ask(&cache, Api::Hours, "acme", "widget").await;
        assert_eq!(status, StatusCode::OK);
        let asked = stub.urls().len();
        assert_eq!(held().await, (StatusCode::OK, Some(hours)));
        assert_eq!(stub.urls().len(), asked);
    }

    #[test]
    fn punch_cards_are_read_only_as_github_gives_them() {
        // An hour given twice counts twice.
        let twice = punch_card(&json!([[0, 0, 1], [0, 0, 2]])).unwrap();
        assert_eq!(twice["peak"], json!({"day": 0, "hour": 0, "commits": 3}));
        for odd in [
            json!([[7, 0, 1]]),
            json!([[0, 24, 1]]),
            json!([[0, 0]]),
            json!([[0, 0, -1]]),
            json!([["Sunday", 0, 1]]),
            json!({"message": "Not computed"}),
        ] {
            assert_eq!(punch_card(&odd), None, "{odd}");
        }
    }

    #[tokio::test]
    async fn an_empty_repository_has_nothing_to_show() {
        let stub = github();
        let cache = cache(&stub, 30).await;
        assert_eq!(
            ask(&cache, Api::CommitActivity, "acme", "bare").await,
            (
                StatusCode::OK,
                json!({"weeks": [], "weekdays": [0, 0, 0, 0, 0, 0, 0]})
            )
        );
        assert_eq!(
            ask(&cache, Api::Languages, "acme", "bare").await,
            (StatusCode::OK, json!({"languages": [], "other": 0}))
        );
        assert_eq!(
            ask(&cache, Api::Contributors, "acme", "bare").await,
            (
                StatusCode::OK,
                json!({"contributors": [], "count": 0, "too_large": false, "passed": {}})
            )
        );
        assert_eq!(
            ask(&cache, Api::Issues, "acme", "bare").await,
            (
                StatusCode::OK,
                json!({
                    "issues": {"open": 0, "closed": 0},
                    "pull_requests": {"open": 0, "merged": 0, "closed": 0},
                    "recent": [],
                })
            )
        );
        assert_eq!(
            ask(&cache, Api::Commits, "acme", "bare").await,
            (StatusCode::OK, json!({"commits": []}))
        );
        assert_eq!(
            ask(&cache, Api::Releases, "acme", "bare").await,
            (StatusCode::OK, json!({"releases": [], "count": 0}))
        );
        let (status, mut highlights) = ask(&cache, Api::Highlights, "acme", "bare").await;
        assert_eq!(status, StatusCode::OK);
        // The 52 weeks to this one.
        let from = highlights.as_object_mut().unwrap().remove("from").unwrap();
        let to = highlights.as_object_mut().unwrap().remove("to").unwrap();
        assert_eq!(
            from.as_str().unwrap(),
            date(period_from(week_of(ChronoUtc::now())))
        );
        assert_eq!(to.as_str().unwrap(), date(week_of(ChronoUtc::now())));
        assert_eq!(
            highlights,
            json!({
                "commits": 0, "active_weeks": 0, "busiest_week": null,
                "weekdays": [0, 0, 0, 0, 0, 0, 0], "busiest_weekday": null, "longest_run": null,
                "releases": {"count": 0, "prereleases": 0, "more": false, "latest": null},
            })
        );
        assert_eq!(
            ask(&cache, Api::Committers, "acme", "bare").await,
            (
                StatusCode::OK,
                json!({
                    "from": null, "to": null, "committers": [], "authors": 0, "commits": 0,
                    "listed": 0, "capped": false, "too_large": false,
                })
            )
        );
        let (status, hours) = ask(&cache, Api::Hours, "acme", "bare").await;
        assert_eq!(
            (
                status,
                &hours["commits"],
                &hours["peak"],
                &hours["busiest_day"]
            ),
            (StatusCode::OK, &json!(0), &Value::Null, &Value::Null)
        );
        assert_eq!(
            hours["hours"],
            serde_json::to_value([[0u64; 24]; 7]).unwrap()
        );
    }

    #[tokio::test]
    async fn what_github_cannot_tell_is_not_an_answer() {
        let stub = github();
        let cache = cache(&stub, 30).await;
        for api in Api::ALL {
            assert_eq!(
                ask(&cache, api, "acme", "nothing").await,
                (StatusCode::NOT_FOUND, Value::Null),
                "{api:?}"
            );
            for repo in ["broken", "nameless"] {
                assert_eq!(
                    ask(&cache, api, "acme", repo).await.0,
                    StatusCode::BAD_GATEWAY,
                    "{api:?} {repo}"
                );
            }
        }
        for api in [Api::Stats, Api::Issues] {
            assert_eq!(
                ask(&cache, api, "acme", "unsearchable").await.0,
                StatusCode::BAD_GATEWAY,
                "{api:?}"
            );
        }
        for api in [
            Api::CommitActivity,
            Api::Languages,
            Api::Contributors,
            Api::Issues,
            Api::Commits,
            Api::Releases,
            Api::Highlights,
            Api::Committers,
            Api::Hours,
        ] {
            assert_eq!(
                ask(&cache, api, "acme", "odd").await.0,
                StatusCode::BAD_GATEWAY,
                "{api:?}"
            );
        }
    }

    #[tokio::test]
    async fn names_that_cannot_be_repositories_are_not_asked_for() {
        let stub = github();
        let cache = cache(&stub, 30).await;
        let longest = "a".repeat(101);
        for api in Api::ALL {
            for (owner, repo) in [
                ("-acme", "widget"),
                ("acme.com", "widget"),
                ("acme", ""),
                ("acme", "."),
                ("acme", ".."),
                ("acme", "wid get"),
                ("acme", "widgét"),
                ("acme", "widget/x"),
                ("acme", &longest),
            ] {
                assert_eq!(
                    ask(&cache, api, owner, repo).await.0,
                    StatusCode::BAD_REQUEST,
                    "{api:?} {owner}/{repo}"
                );
            }
        }
        assert_eq!(stub.urls(), Vec::<String>::new());
    }

    #[tokio::test]
    async fn dotted_and_longest_names_are_asked_for() {
        let stub = github();
        let cache = cache(&stub, 30).await;
        let longest = "a".repeat(100);
        let names = [".github", "next.js", "a_b-c", "...", &longest];
        for repo in names {
            assert_eq!(
                ask(&cache, Api::Summary, "acme", repo).await.0,
                StatusCode::NOT_FOUND,
                "{repo}"
            );
        }
        let asked: Vec<String> = names
            .iter()
            .map(|repo| format!("https://api.github.com/repos/acme/{repo}"))
            .collect();
        assert_eq!(stub.urls(), asked);
    }

    #[tokio::test]
    async fn visitors_held_back_are_told_so() {
        let stub = github();
        let cache = cache(&stub, 0).await;
        for api in Api::ALL {
            assert_eq!(
                ask(&cache, api, "acme", "widget").await.0,
                StatusCode::TOO_MANY_REQUESTS,
                "{api:?}"
            );
        }
        assert_eq!(stub.urls(), Vec::<String>::new());
    }

    #[tokio::test]
    async fn access_github_keeps_from_the_viewers_credential_is_explained() {
        let stub = Stub::new(|request| match request.uri().path() {
            "/repos/acme/sso" => answer(
                403,
                &[(
                    "x-github-sso",
                    "required; url=https://github.com/orgs/acme/sso?authorization_request=abc",
                )],
                "",
            ),
            "/repos/acme/elsewhere" => answer(
                403,
                &[("x-github-sso", "required; url=https://evil.example/sso")],
                "",
            ),
            "/repos/acme/policy" => answer(
                403,
                &[],
                r#"{"message": "The 'acme' organization forbids access via a fine-grained personal access tokens if the token's lifetime is greater than 366 days."}"#,
            ),
            "/repos/acme/secret" => {
                answer(200, &[], r#"{"full_name": "acme/secret", "private": true}"#)
            }
            _ => answer(404, &[], r#"{"message": "Not Found"}"#),
        });
        let cache = cache(&stub, 30).await;
        let visitor = Viewer::Visitor(Visitor::of(
            "203.0.113.1".parse().unwrap(),
            &HeaderMap::new(),
        ));
        let signed_in = Viewer::SignedIn {
            user_id: 1,
            sign_in: Secret::new("sign-in".to_owned()),
        };
        let token_user = Viewer::TokenUser {
            user_id: 1,
            credential_id: 1,
            pat: Secret::new("pat".to_owned()),
            sign_in: Secret::new("sign-in".to_owned()),
        };
        let ask = async |viewer: &Viewer, repo: &str| {
            let names = Path(("acme".to_owned(), repo.to_owned()));
            let response = summary(State(cache.clone()), viewer.clone(), names).await;
            let status = response.status();
            let body = axum::body::to_bytes(response.into_body(), usize::MAX)
                .await
                .unwrap();
            (status, serde_json::from_slice(&body).unwrap_or(Value::Null))
        };

        // Single sign-on, with where to authorize the credential, if that is on GitHub.
        for viewer in [&visitor, &token_user] {
            assert_eq!(
                ask(viewer, "sso").await,
                (
                    StatusCode::FORBIDDEN,
                    json!({
                        "denied": "sso",
                        "url": "https://github.com/orgs/acme/sso?authorization_request=abc"
                    })
                )
            );
        }
        assert_eq!(
            ask(&token_user, "elsewhere").await,
            (
                StatusCode::FORBIDDEN,
                json!({ "denied": "sso", "url": null })
            )
        );

        // A PAT that the organization does not let in.
        assert_eq!(
            ask(&token_user, "policy").await,
            (StatusCode::FORBIDDEN, json!({ "denied": "token" }))
        );
        // Without one, there is no token to explain.
        assert_eq!(
            ask(&signed_in, "policy").await,
            (StatusCode::BAD_GATEWAY, Value::Null)
        );
        // Nor is there anything to explain about what is not found, or private, whoever
        // asks: 404, and nothing about it (FR-ACC-05, AC-02).
        for viewer in [&visitor, &signed_in, &token_user] {
            assert_eq!(
                ask(viewer, "missing").await,
                (StatusCode::NOT_FOUND, Value::Null),
                "{viewer:?}"
            );
        }
        // What GitHub marks private is a token user's alone to see, even if GitHub gave it
        // to another credential (FR-ACC-04).
        for viewer in [&visitor, &signed_in] {
            assert_eq!(
                ask(viewer, "secret").await,
                (StatusCode::NOT_FOUND, Value::Null),
                "{viewer:?}"
            );
        }
        let (status, body) = ask(&token_user, "secret").await;
        assert_eq!(
            (status, &body["visibility"]),
            (StatusCode::OK, &json!("private"))
        );
    }

    #[tokio::test]
    async fn only_signed_in_users_may_refresh_a_dashboard_once_a_minute() {
        let stub = github();
        let cache = cache(&stub, 30).await;
        let visitor = Viewer::Visitor(Visitor::of(
            "203.0.113.1".parse().unwrap(),
            &HeaderMap::new(),
        ));
        let signed_in = Viewer::SignedIn {
            user_id: 1,
            sign_in: Secret::new("sign-in".to_owned()),
        };
        let ask = async |viewer: &Viewer, owner: &str, repo: &str| {
            let names = Path((owner.to_owned(), repo.to_owned()));
            let response = refresh(State(cache.clone()), viewer.clone(), names).await;
            assert_eq!(response.headers()[header::CACHE_CONTROL], "no-store");
            let status = response.status();
            let retry_after = response
                .headers()
                .get(header::RETRY_AFTER)
                .map(|value| value.to_str().unwrap().parse::<u64>().unwrap());
            let body = axum::body::to_bytes(response.into_body(), usize::MAX)
                .await
                .unwrap();
            let body = serde_json::from_slice(&body).unwrap_or(Value::Null);
            (status, retry_after, body)
        };

        assert_eq!(
            ask(&visitor, "acme", "widget").await,
            (StatusCode::UNAUTHORIZED, None, Value::Null)
        );
        assert_eq!(
            ask(&signed_in, "acme", "..").await,
            (StatusCode::BAD_REQUEST, None, Value::Null)
        );
        // To the millisecond, as `until` is told.
        let before = ChronoUtc::now() - TimeDelta::milliseconds(1);
        assert_eq!(
            ask(&signed_in, "acme", "widget").await,
            (StatusCode::NO_CONTENT, None, Value::Null)
        );
        // Once a minute, whatever case the names are in.
        let (status, retry_after, body) = ask(&signed_in, "Acme", "Widget").await;
        assert_eq!(status, StatusCode::TOO_MANY_REQUESTS);
        let until: DateTimeUtc = body["until"].as_str().unwrap().parse().unwrap();
        assert!(
            before + TimeDelta::minutes(1) <= until
                && until <= ChronoUtc::now() + TimeDelta::minutes(1),
            "{until}"
        );
        assert!((59..=60).contains(&retry_after.unwrap()), "{retry_after:?}");
        // Refreshing asks GitHub nothing itself.
        assert_eq!(stub.urls(), Vec::<String>::new());
    }
}
