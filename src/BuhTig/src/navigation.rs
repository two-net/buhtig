//! Dashboards' URLs (SRS §4.2). A dashboard's path is its resource's on GitHub:
//! `/{owner}/{repo}` for a repository and `/{org}` for an organization (FR-NAV-01). Each of
//! its tabs is a page of its own, at the path of GitHub's page about the same: a
//! repository's `/{owner}/{repo}/activity`, `/pulse`, `/issues`, `/pulls`,
//! `/graphs/contributors`, `/releases` and `/network/dependencies`, and an organization's
//! `/orgs/{org}/insights`, `/orgs/{org}/repositories`, `/orgs/{org}/people` and
//! `/orgs/{org}/insights/dependencies`. Highlights are also told as a story,
//! their year in review, a page of its own below theirs: `/{owner}/{repo}/pulse/review` and
//! `/orgs/{org}/insights/review` (FR-HIGH-10). A repository's fingerprint, a picture drawn
//! from its figures, is a page of BuhTig's own below it: `/{owner}/{repo}/fingerprint`
//! (FR-FING-02).
//! The dashboard's own path is its overview. The paths of GitHub's other pages about them
//! lead to the tab that shows the most of what they show, or else to the overview, so that
//! replacing `github.com` with BuhTig's host in a GitHub link opens the matching page
//! (FR-NAV-02).
//!
//! Two repositories, or two organizations, are compared side by side, after GitHub's own
//! `base...head`: at `/-/compare/{owner}/{repo}...{owner}/{repo}` or at
//! `/-/compare/{org}...{org}` (FR-COMP-01).
//!
//! Only the path is looked at here, never GitHub, and the query only to keep the view of
//! an organization's repositories (FR-NAV-07). A dashboard switches its URL to the names as
//! GitHub spells them once it knows them (FR-NAV-04, FR-NAV-05), and so does a comparison.

use crate::accounts::is_account_name;
use crate::repositories::is_repository_name;

/// A dashboard, by the names in its path, in their case.
#[derive(Debug, PartialEq)]
pub enum Dashboard<'a> {
    Repository { owner: &'a str, repo: &'a str },
    Organization { org: &'a str },
}

impl Dashboard<'_> {
    /// The dashboard's own path, such as `/owner/repo` or `/org`, with the names as they
    /// are.
    pub fn path(&self) -> String {
        match self {
            Dashboard::Repository { owner, repo } => format!("/{owner}/{repo}"),
            Dashboard::Organization { org } => format!("/{org}"),
        }
    }
}

/// A comparison of two resources of a kind, by the names in its path, in their case: the
/// first and the second side (FR-COMP-01).
#[derive(Debug, PartialEq)]
pub enum Comparison<'a> {
    Repositories([Dashboard<'a>; 2]),
    Organizations([Dashboard<'a>; 2]),
}

impl<'a> Comparison<'a> {
    /// The dashboards of the two sides, the first first.
    pub fn sides(&self) -> &[Dashboard<'a>; 2] {
        match self {
            Comparison::Repositories(sides) | Comparison::Organizations(sides) => sides,
        }
    }
}

/// The path of the comparison of the resources of `first` and `second`, such as
/// `/-/compare/owner/repo...other/repo` for dashboards' paths `/owner/repo` and
/// `/other/repo`, with the names as they are.
pub fn comparison_path(first: &str, second: &str) -> String {
    format!(
        "/-/compare/{}...{}",
        first.trim_start_matches('/'),
        second.trim_start_matches('/')
    )
}

/// The comparison whose own path `path` is (FR-COMP-01), such as
/// `/-/compare/{owner}/{repo}...{owner}/{repo}` or `/-/compare/{org}...{org}`. `None` for any
/// other path, including a repository against an organization, a resource against itself,
/// whatever the case of its names, and a path with an empty segment, such as one with a
/// trailing slash.
///
/// Account names have no periods, but repository names may hold `...` themselves, so the
/// first repository ends at the last `...` before the second owner.
pub fn comparison_at(path: &str) -> Option<Comparison<'_>> {
    let rest = path.strip_prefix("/-/compare/")?;
    let segments: Vec<&str> = rest.split('/').collect();
    let comparison = match segments.as_slice() {
        [orgs] => {
            let (first, second) = orgs.split_once("...")?;
            if !(is_account_name(first) && is_account_name(second)) {
                return None;
            }
            Comparison::Organizations([
                Dashboard::Organization { org: first },
                Dashboard::Organization { org: second },
            ])
        }
        [owner, middle, repo] => {
            let (first, other) = middle.rsplit_once("...")?;
            if !(is_account_name(owner)
                && is_repository_name(first)
                && is_account_name(other)
                && is_repository_name(repo))
            {
                return None;
            }
            Comparison::Repositories([
                Dashboard::Repository { owner, repo: first },
                Dashboard::Repository { owner: other, repo },
            ])
        }
        _ => return None,
    };
    let [first, second] = comparison.sides();
    (!first.path().eq_ignore_ascii_case(&second.path())).then_some(comparison)
}

/// A tab of a dashboard: its overview, at the dashboard's own path, or a page beneath it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Tab {
    Overview,
    /// A repository's commits and when they came.
    Activity,
    /// A repository's highlights of the last 52 weeks (FR-HIGH-01), at GitHub's Pulse, its
    /// summary of a period.
    Highlights,
    /// A repository's issues.
    Issues,
    /// A repository's pull requests.
    Pulls,
    /// A repository's contributors.
    Contributors,
    /// A repository's releases.
    Releases,
    /// The packages that a repository depends on (FR-DEP-09), at GitHub's dependency graph.
    Dependencies,
    /// A repository's highlights told as a story, one figure at a time: their year in review
    /// (FR-HIGH-10), below them.
    HighlightsReview,
    /// A repository's fingerprint, a picture drawn from its figures (FR-FING-02).
    Fingerprint,
    /// An organization's highlights of the last 52 weeks (FR-HIGH-01), at GitHub's Insights,
    /// its summary of a period.
    OrganizationHighlights,
    /// An organization's highlights told as a story (FR-HIGH-10), below them.
    OrganizationHighlightsReview,
    /// An organization's repositories.
    Repositories,
    /// An organization's members.
    People,
    /// An organization's universe map of its repositories (FR-UNIV-01).
    OrganizationUniverse,
    /// The packages that an organization's repositories depend on (FR-DEP-01), at GitHub's
    /// insights into them.
    OrganizationDependencies,
}

impl Tab {
    /// The path of the tab's page on the dashboard whose own path is `dashboard`, such as
    /// `/owner/repo/issues` for `/owner/repo`, or `/orgs/org/people` for `/org`: GitHub's
    /// path for its page about the same, in GitHub's case.
    pub fn path(self, dashboard: &str) -> String {
        let beneath = match self {
            Tab::Overview => return dashboard.to_owned(),
            Tab::OrganizationHighlights => return format!("/orgs{dashboard}/insights"),
            Tab::OrganizationHighlightsReview => {
                return format!("/orgs{dashboard}/insights/review");
            }
            Tab::Repositories => return format!("/orgs{dashboard}/repositories"),
            Tab::People => return format!("/orgs{dashboard}/people"),
            Tab::OrganizationUniverse => return format!("/orgs{dashboard}/universe"),
            Tab::OrganizationDependencies => {
                return format!("/orgs{dashboard}/insights/dependencies");
            }
            Tab::Activity => "activity",
            Tab::Highlights => "pulse",
            Tab::HighlightsReview => "pulse/review",
            Tab::Fingerprint => "fingerprint",
            Tab::Issues => "issues",
            Tab::Pulls => "pulls",
            Tab::Contributors => "graphs/contributors",
            Tab::Releases => "releases",
            Tab::Dependencies => "network/dependencies",
        };
        format!("{dashboard}/{beneath}")
    }

    /// The Highlights that the tab shows, as a story or as they are: the tab itself, or the
    /// Highlights whose year in review it is (FR-HIGH-10). `None` for a tab of anything else.
    pub fn highlights(self) -> Option<Tab> {
        match self {
            Tab::Highlights | Tab::HighlightsReview => Some(Tab::Highlights),
            Tab::OrganizationHighlights | Tab::OrganizationHighlightsReview => {
                Some(Tab::OrganizationHighlights)
            }
            _ => None,
        }
    }

    /// Whether the tab is a year in review, a dashboard's Highlights told as a story, whose
    /// page loads its code at once (FR-HIGH-10).
    pub fn is_review(self) -> bool {
        matches!(
            self,
            Tab::HighlightsReview | Tab::OrganizationHighlightsReview
        )
    }

    /// The name of the code that the tab's page loads at once, besides its dashboard's, as the
    /// UI's build names it: a year in review's (FR-HIGH-15), or a fingerprint's (FR-FING-08).
    /// `None` for a tab whose code comes with its dashboard's.
    pub fn own_code(self) -> Option<&'static str> {
        match self {
            _ if self.is_review() => Some("review"),
            Tab::Fingerprint => Some("fingerprint"),
            _ => None,
        }
    }
}

/// The dashboard and the tab whose own path `path` is, such as `/owner/repo/issues` or
/// `/org` (FR-NAV-01). `None` for any other path, including those that [`redirect`] leads
/// to a tab.
pub fn dashboard_at(path: &str) -> Option<(Dashboard<'_>, Tab)> {
    let (dashboard, tab) = page(path)?;
    (tab.path(&dashboard.path()) == path).then_some((dashboard, tab))
}

/// The page that `path` leads to when it is not that page's own path, such as
/// `/owner/repo/pulls` for `/owner/repo/pull/42`, `/owner/repo` for
/// `/owner/repo/tree/main`, `/org` for `/orgs/org/teams`, or `/owner/repo/issues` for
/// `/owner/repo/Issues/` (FR-NAV-02). `None` for a tab's own path, and for any path that
/// does not begin with names that can be GitHub's, such as BuhTig's own pages under `/-/`
/// (FR-NAV-03).
///
/// The names are kept as they are, in their case too, and the rest of the page's path is
/// in lowercase, as GitHub writes it. The names are checked, so the page returned is always
/// a path on BuhTig, never `//host` or the like. The path is looked at without
/// percent-decoding, since names need no encoding.
pub fn redirect(path: &str) -> Option<String> {
    let (dashboard, tab) = page(path)?;
    let own = tab.path(&dashboard.path());
    (own != path).then_some(own)
}

/// The URL that the request for `path` with `query` leads to, as [`redirect`] tells it:
/// with the `query` when the page is an organization's repositories, as `path` spelled
/// otherwise, since it names the view of the list there (FR-NAV-07). Other pages' queries
/// are GitHub's, which belong to their own pages, not to the tabs they lead to. The query
/// is kept as the request had it, which is a URI's, and so is the URL.
pub fn redirect_with_query(path: &str, query: Option<&str>) -> Option<String> {
    let own = redirect(path)?;
    let keeps = matches!(dashboard_at(&own), Some((_, Tab::Repositories)));
    Some(match query {
        Some(query) if keeps && !query.is_empty() => format!("{own}?{query}"),
        _ => own,
    })
}

/// The dashboard and the tab that `path` is the path of, or leads to.
fn page(path: &str) -> Option<(Dashboard<'_>, Tab)> {
    // Empty segments come of a trailing slash, or of doubled ones.
    let mut segments = path.split('/').filter(|segment| !segment.is_empty());
    let first = segments.next()?;
    let second = segments.next();
    let rest: Vec<&str> = segments.collect();
    if first.eq_ignore_ascii_case("orgs")
        && let Some(org) = second
    {
        if !is_account_name(org) {
            return None;
        }
        // Only these pages are tabs, and the activity that GitHub's Insights open with. Any
        // other, such as `teams`, or anything beneath them, leads to the organization's
        // overview.
        let is = |segment: &str, name: &str| segment.eq_ignore_ascii_case(name);
        let tab = match rest.as_slice() {
            [tab] if is(tab, "insights") => Tab::OrganizationHighlights,
            [tab, page] if is(tab, "insights") && is(page, "activity") => {
                Tab::OrganizationHighlights
            }
            [tab, page] if is(tab, "insights") && is(page, "review") => {
                Tab::OrganizationHighlightsReview
            }
            [tab, page] if is(tab, "insights") && is(page, "dependencies") => {
                Tab::OrganizationDependencies
            }
            [tab] if is(tab, "repositories") => Tab::Repositories,
            [tab] if is(tab, "people") => Tab::People,
            [tab] if is(tab, "universe") => Tab::OrganizationUniverse,
            _ => Tab::Overview,
        };
        return Some((Dashboard::Organization { org }, tab));
    }
    if !is_account_name(first) {
        return None;
    }
    let Some(repo) = second else {
        return Some((Dashboard::Organization { org: first }, Tab::Overview));
    };
    // GitHub's URLs to clone a repository end in `.git`.
    let repo = repo.strip_suffix(".git").unwrap_or(repo);
    if !is_repository_name(repo) {
        return None;
    }
    Some((Dashboard::Repository { owner: first, repo }, tab(&rest)))
}

/// The tab of a repository's dashboard that shows the most of what GitHub's page at
/// `segments` beneath the repository shows, such as `["pull", "42"]`: the overview for a
/// page that no tab is about, such as its code at `["tree", "main"]`.
fn tab(segments: &[&str]) -> Tab {
    let Some(first) = segments.first() else {
        return Tab::Overview;
    };
    let is = |name: &str| first.eq_ignore_ascii_case(name);
    if is("graphs") {
        // Of GitHub's graphs, only the contributors' have a tab. The others chart activity.
        return match segments.get(1) {
            Some(graph) if graph.eq_ignore_ascii_case("contributors") => Tab::Contributors,
            _ => Tab::Activity,
        };
    }
    if is("activity") || is("commits") || is("commit") {
        Tab::Activity
    } else if is("pulse") {
        // Of the pages beneath, only the year in review is one of BuhTig's. GitHub's, such as
        // `monthly`, are the Highlights.
        match segments.get(1) {
            Some(page) if page.eq_ignore_ascii_case("review") => Tab::HighlightsReview,
            _ => Tab::Highlights,
        }
    } else if is("issues") {
        Tab::Issues
    } else if is("pulls") || is("pull") {
        Tab::Pulls
    } else if is("releases") || is("tags") {
        Tab::Releases
    } else if is("fingerprint") {
        // A page of BuhTig's own, which GitHub has none of, and anything beneath it is.
        Tab::Fingerprint
    } else if is("network")
        && segments
            .get(1)
            .is_some_and(|page| page.eq_ignore_ascii_case("dependencies"))
    {
        // Of GitHub's network, the others are of forks, and of what depends on the repository.
        Tab::Dependencies
    } else {
        Tab::Overview
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn deeper_paths_lead_to_the_repository() {
        for path in [
            "/owner/repo/tree/main/src",
            "/owner/repo/blob/main/README.md",
            "/owner/repo/wiki",
            "/owner/repo/wiki/Home",
            "/owner/repo/security",
            "/owner/repo/settings",
            "/owner/repo/",
            "/owner/repo.git",
            "/owner/repo.git/",
            "/owner//repo",
        ] {
            assert_eq!(redirect(path).as_deref(), Some("/owner/repo"), "{path}");
        }
        assert_eq!(
            redirect("/vercel/next.js/blob/canary/package.json").as_deref(),
            Some("/vercel/next.js")
        );
    }

    #[test]
    fn githubs_pages_lead_to_the_tab_that_shows_the_same() {
        for (tab, paths) in [
            (
                "/owner/repo/activity",
                &[
                    "/owner/repo/commits",
                    "/owner/repo/commits/main",
                    "/owner/repo/commits/main/src/lib.rs",
                    "/owner/repo/commit/a1b2c3d",
                    "/owner/repo/graphs",
                    "/owner/repo/graphs/commit-activity",
                    "/owner/repo/graphs/code-frequency",
                    "/owner/repo/activity/",
                    "/owner/repo/Activity",
                    "/owner/repo.git/commits",
                ][..],
            ),
            (
                "/owner/repo/pulse",
                &[
                    "/owner/repo/pulse/",
                    "/owner/repo/pulse/monthly",
                    "/owner/repo/Pulse",
                    "/owner/repo.git/pulse",
                ],
            ),
            (
                "/owner/repo/pulse/review",
                &[
                    "/owner/repo/pulse/review/",
                    "/owner/repo/Pulse/Review",
                    "/owner/repo/pulse/REVIEW/",
                    "/owner/repo/pulse/review/x",
                    "/owner/repo.git/pulse/review",
                ],
            ),
            (
                "/owner/repo/fingerprint",
                &[
                    "/owner/repo/fingerprint/",
                    "/owner/repo/Fingerprint",
                    "/owner/repo/FINGERPRINT/",
                    "/owner/repo/fingerprint/x",
                    "/owner/repo.git/fingerprint",
                ],
            ),
            (
                "/owner/repo/issues",
                &[
                    "/owner/repo/issues/",
                    "/owner/repo/issues/42",
                    "/owner/repo/issues/new",
                    "/owner/repo/Issues",
                    "/owner/repo/ISSUES/7",
                    "/owner/repo.git/issues",
                ],
            ),
            (
                "/owner/repo/pulls",
                &[
                    "/owner/repo/pull/42",
                    "/owner/repo/pull/42/files",
                    "/owner/repo/pulls/",
                    "/owner/repo/pulls/octocat",
                    "/owner/repo/Pulls",
                ],
            ),
            (
                "/owner/repo/graphs/contributors",
                &[
                    "/owner/repo/graphs/contributors/",
                    "/owner/repo/Graphs/Contributors",
                    "/owner/repo/graphs/contributors/x",
                ],
            ),
            (
                "/owner/repo/releases",
                &[
                    "/owner/repo/releases/",
                    "/owner/repo/releases/tag/v1",
                    "/owner/repo/releases/latest",
                    "/owner/repo/tags",
                    "/owner/repo/tags/",
                    "/owner/repo/tags/v1",
                    "/owner/repo/Releases",
                ],
            ),
            (
                "/owner/repo/network/dependencies",
                &[
                    "/owner/repo/network/dependencies/",
                    "/owner/repo/Network/Dependencies",
                    "/owner/repo/network/dependencies/x",
                    "/owner/repo.git/network/dependencies",
                ],
            ),
        ] {
            for path in paths {
                assert_eq!(redirect(path).as_deref(), Some(tab), "{path}");
            }
        }
    }

    #[test]
    fn organizations_paths_lead_to_the_organization() {
        for path in [
            "/orgs/acme",
            "/orgs/acme/",
            "/orgs/acme/teams",
            "/orgs/acme/projects/1",
            "/orgs/acme/repositories/extra",
            "/orgs/acme/people/alice",
            "/orgs/acme/insights/dependencies/x",
            "/orgs/acme/insights/activity/x",
            "/orgs/acme/insights/review/x",
            "/acme/",
            "//acme",
        ] {
            assert_eq!(redirect(path).as_deref(), Some("/acme"), "{path}");
        }
    }

    #[test]
    fn organizations_tabs_are_spelled_in_lowercase() {
        for (path, tab) in [
            ("/ORGS/acme/people", "/orgs/acme/people"),
            ("/orgs/acme/People/", "/orgs/acme/people"),
            ("/Orgs/acme/repositories", "/orgs/acme/repositories"),
            ("/orgs//acme/repositories/", "/orgs/acme/repositories"),
            ("/orgs/acme/Insights", "/orgs/acme/insights"),
            ("/orgs/acme/insights/", "/orgs/acme/insights"),
            ("/orgs/acme/Universe/", "/orgs/acme/universe"),
            (
                "/orgs/acme/Insights/Dependencies/",
                "/orgs/acme/insights/dependencies",
            ),
            // Where GitHub's Insights open.
            ("/orgs/acme/insights/activity", "/orgs/acme/insights"),
            ("/orgs/acme/Insights/Activity/", "/orgs/acme/insights"),
            ("/orgs/acme/insights/Review", "/orgs/acme/insights/review"),
            ("/Orgs/acme/Insights/REVIEW/", "/orgs/acme/insights/review"),
        ] {
            assert_eq!(redirect(path).as_deref(), Some(tab), "{path}");
        }
    }

    #[test]
    fn an_organizations_repositories_keep_their_view() {
        for (path, query, to) in [
            (
                "/orgs/acme/Repositories/",
                Some("q=api&type=forks"),
                "/orgs/acme/repositories?q=api&type=forks",
            ),
            (
                "/Orgs/Acme/repositories",
                Some("q=lang%3Arust"),
                "/orgs/Acme/repositories?q=lang%3Arust",
            ),
            (
                "/orgs/acme/repositories/",
                Some(""),
                "/orgs/acme/repositories",
            ),
            ("/orgs/acme/repositories/", None, "/orgs/acme/repositories"),
            // GitHub's queries belong to their pages, not to the tabs they lead to.
            ("/orgs/acme/repositories/extra", Some("q=api"), "/acme"),
            ("/orgs/acme/People/", Some("q=api"), "/orgs/acme/people"),
            ("/owner/repo/issues/7", Some("q=bug"), "/owner/repo/issues"),
            ("/orgs/acme", Some("q=api"), "/acme"),
        ] {
            assert_eq!(
                redirect_with_query(path, query).as_deref(),
                Some(to),
                "{path}?{query:?}"
            );
        }
        // A tab's own path is not redirected, whatever its query.
        assert_eq!(
            redirect_with_query("/orgs/acme/repositories", Some("q=api")),
            None
        );
    }

    #[test]
    fn names_keep_their_case() {
        assert_eq!(
            redirect("/Owner/Repo/tree/main").as_deref(),
            Some("/Owner/Repo")
        );
        assert_eq!(
            redirect("/Owner/Repo/Issues").as_deref(),
            Some("/Owner/Repo/issues")
        );
        assert_eq!(redirect("/orgs/Acme/teams").as_deref(), Some("/Acme"));
        assert_eq!(
            redirect("/ORGS/Acme/People").as_deref(),
            Some("/orgs/Acme/people")
        );
    }

    #[test]
    fn dashboards_and_their_tabs_stay_where_they_are() {
        for path in [
            "/",
            "",
            "/acme",
            "/owner/repo",
            "/owner/repo/activity",
            "/owner/repo/pulse",
            "/owner/repo/pulse/review",
            "/owner/repo/fingerprint",
            "/owner/repo/issues",
            "/owner/repo/pulls",
            "/owner/repo/graphs/contributors",
            "/owner/repo/releases",
            "/Owner/Repo/issues",
            "/orgs/acme/insights",
            "/orgs/acme/insights/review",
            "/orgs/acme/repositories",
            "/orgs/acme/people",
            "/orgs/acme/universe",
            "/orgs/acme/insights/dependencies",
            "/owner/repo/network/dependencies",
            "/orgs/Acme/people",
            "/vercel/next.js",
            "/owner/.github",
            // An account's name, as far as BuhTig can tell.
            "/orgs",
        ] {
            assert_eq!(redirect(path), None, "{path}");
        }
    }

    #[test]
    fn buhtigs_own_pages_stay_where_they_are() {
        for path in [
            "/-",
            "/-/",
            "/-/about",
            "/-/explore",
            "/-/settings/x/y",
            "/-/auth/callback",
        ] {
            assert_eq!(redirect(path), None, "{path}");
        }
    }

    #[test]
    fn dashboards_are_known_by_their_own_paths() {
        let repository = Dashboard::Repository {
            owner: "Owner",
            repo: "next.js",
        };
        assert_eq!(
            dashboard_at("/Owner/next.js"),
            Some((repository, Tab::Overview))
        );
        assert_eq!(
            dashboard_at("/acme"),
            Some((Dashboard::Organization { org: "acme" }, Tab::Overview))
        );
        for path in [
            "/",
            "",
            "/-/about",
            "/owner/repo/",
            "/owner/repo.git",
            "/owner/repo/pull/42",
            "/owner/repo/Issues",
            "/owner/repo/issues/",
            "/owner/repo/graphs",
            "/orgs/acme",
            "/orgs/acme/teams",
            "/ORGS/acme/people",
            "/orgs/acme/people/",
            "/evil.example/x",
        ] {
            assert_eq!(dashboard_at(path), None, "{path}");
        }
    }

    #[test]
    fn tabs_are_known_by_their_own_paths() {
        let widget = || Dashboard::Repository {
            owner: "Acme",
            repo: "Widget",
        };
        for (path, tab) in [
            ("/Acme/Widget/activity", Tab::Activity),
            ("/Acme/Widget/pulse", Tab::Highlights),
            ("/Acme/Widget/pulse/review", Tab::HighlightsReview),
            ("/Acme/Widget/fingerprint", Tab::Fingerprint),
            ("/Acme/Widget/issues", Tab::Issues),
            ("/Acme/Widget/pulls", Tab::Pulls),
            ("/Acme/Widget/graphs/contributors", Tab::Contributors),
            ("/Acme/Widget/releases", Tab::Releases),
            ("/Acme/Widget/network/dependencies", Tab::Dependencies),
        ] {
            assert_eq!(dashboard_at(path), Some((widget(), tab)), "{path}");
            assert_eq!(tab.path("/Acme/Widget"), path);
        }
        for (path, tab) in [
            ("/orgs/Acme/insights", Tab::OrganizationHighlights),
            (
                "/orgs/Acme/insights/review",
                Tab::OrganizationHighlightsReview,
            ),
            ("/orgs/Acme/repositories", Tab::Repositories),
            ("/orgs/Acme/people", Tab::People),
            ("/orgs/Acme/universe", Tab::OrganizationUniverse),
            (
                "/orgs/Acme/insights/dependencies",
                Tab::OrganizationDependencies,
            ),
        ] {
            assert_eq!(
                dashboard_at(path),
                Some((Dashboard::Organization { org: "Acme" }, tab)),
                "{path}"
            );
            assert_eq!(tab.path("/Acme"), path);
        }
        assert_eq!(widget().path(), "/Acme/Widget");
        assert_eq!(Tab::Overview.path("/Acme/Widget"), "/Acme/Widget");
    }

    #[test]
    fn a_year_in_review_shows_its_highlights() {
        for (tab, highlights) in [
            (Tab::Highlights, Some(Tab::Highlights)),
            (Tab::HighlightsReview, Some(Tab::Highlights)),
            (
                Tab::OrganizationHighlights,
                Some(Tab::OrganizationHighlights),
            ),
            (
                Tab::OrganizationHighlightsReview,
                Some(Tab::OrganizationHighlights),
            ),
            (Tab::Overview, None),
            (Tab::Activity, None),
            (Tab::Fingerprint, None),
            (Tab::Repositories, None),
        ] {
            assert_eq!(tab.highlights(), highlights, "{tab:?}");
            assert_eq!(
                tab.is_review(),
                matches!(
                    tab,
                    Tab::HighlightsReview | Tab::OrganizationHighlightsReview
                ),
                "{tab:?}"
            );
        }
        for (tab, code) in [
            (Tab::HighlightsReview, Some("review")),
            (Tab::OrganizationHighlightsReview, Some("review")),
            (Tab::Fingerprint, Some("fingerprint")),
            (Tab::Overview, None),
            (Tab::Highlights, None),
            (Tab::OrganizationUniverse, None),
            (Tab::OrganizationDependencies, None),
            (Tab::Dependencies, None),
        ] {
            assert_eq!(tab.own_code(), code, "{tab:?}");
        }
        for path in [
            "/owner/repo/pulse/review/",
            "/owner/repo/Pulse/review",
            "/orgs/acme/insights/Review",
        ] {
            assert_eq!(dashboard_at(path), None, "{path}");
        }
    }

    #[test]
    fn comparisons_are_known_by_their_own_paths() {
        assert_eq!(
            comparison_at("/-/compare/Owner/next.js...other/Repo"),
            Some(Comparison::Repositories([
                Dashboard::Repository {
                    owner: "Owner",
                    repo: "next.js",
                },
                Dashboard::Repository {
                    owner: "other",
                    repo: "Repo",
                },
            ]))
        );
        assert_eq!(
            comparison_at("/-/compare/Acme...other-org"),
            Some(Comparison::Organizations([
                Dashboard::Organization { org: "Acme" },
                Dashboard::Organization { org: "other-org" },
            ]))
        );
        // A repository's name may end in periods, but an account's has none.
        assert_eq!(
            comparison_at("/-/compare/owner/dots.....other/repo")
                .map(|comparison| comparison.sides().each_ref().map(Dashboard::path)),
            Some(["/owner/dots..".to_owned(), "/other/repo".to_owned()])
        );
        assert_eq!(
            comparison_path("/owner/repo", "/other/repo"),
            "/-/compare/owner/repo...other/repo"
        );
        assert_eq!(
            comparison_path("/acme", "/other"),
            "/-/compare/acme...other"
        );
    }

    #[test]
    fn other_comparisons_are_not_known() {
        for path in [
            "/-/compare",
            "/-/compare/",
            "/-/compare/acme",
            "/-/compare/acme...",
            "/-/compare/...acme",
            "/-/compare/acme...other/",
            "/-/compare/acme..other",
            // A repository against an organization, either way.
            "/-/compare/owner/repo...acme",
            "/-/compare/acme...owner/repo",
            // A resource against itself.
            "/-/compare/acme...ACME",
            "/-/compare/owner/repo...Owner/Repo",
            "/-/compare/owner/repo...other/repo/issues",
            "/-/compare/owner/..other/repo",
            "/-/compare/owner/repo...evil.example/x",
            "/-/compare/-owner/repo...other/repo",
            "/-/Compare/acme...other",
            "/compare/acme...other",
            "/acme/repo/compare/main...dev",
        ] {
            assert_eq!(comparison_at(path), None, "{path}");
        }
        // Not dashboards either.
        assert_eq!(dashboard_at("/-/compare/acme...other"), None);
        assert_eq!(redirect("/-/compare/owner/repo...other/repo"), None);
    }

    #[test]
    fn paths_that_are_not_names_lead_nowhere() {
        let long = format!("/{}/repo/issues", "a".repeat(40));
        for path in [
            "//evil.example/x/y",
            "/evil.example/x/y",
            "/orgs/evil.example/x",
            "/orgs/evil.example/people",
            "/owner/../x",
            "/owner/./x",
            "/owner/.git/x",
            "/owner/.git/issues",
            "/a%20b/c/d",
            "/owner/re%2Fpo/x",
            "/-owner/repo/x",
            &long,
        ] {
            assert_eq!(redirect(path), None, "{path}");
            assert_eq!(dashboard_at(path), None, "{path}");
        }
    }
}
