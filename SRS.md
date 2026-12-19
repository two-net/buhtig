# BuhTig — Software Requirements Specification

**Product:** BuhTig, a GitHub dashboard  
**Document:** Software Requirements Specification (SRS), version 1.0 — draft for review  
**Date:** 2026-10-20

> **Technology-neutral.** This SRS does not choose programming languages, frameworks, libraries, or hosting. The only technologies it names — PostgreSQL and the use of an ORM — are constraints taken from the product brief.

## Contents

- [1. Introduction](#1-introduction)
- [2. Overall description](#2-overall-description)
- [3. External interface requirements](#3-external-interface-requirements)
- [4. Functional requirements](#4-functional-requirements)
- [5. Data requirements](#5-data-requirements)
- [6. Non-functional requirements](#6-non-functional-requirements)
- [7. Acceptance scenarios](#7-acceptance-scenarios)
- [8. Out of scope](#8-out-of-scope)
- [9. Open issues](#9-open-issues)
- [Appendix A. Traceability to the brief](#appendix-a-traceability-to-the-brief)

---

## 1. Introduction

### 1.1 Purpose

This document specifies what BuhTig must do and the constraints it must respect. It is written for the people who will design, build, test, and operate BuhTig, and it is the reference for deciding when a release is complete.

### 1.2 Product scope

BuhTig turns a GitHub URL into an animated dashboard. On a minimalist, search-engine-style home page, a user pastes a repository URL (e.g., `https://github.com/owner/repo`) or an organization URL (e.g., `https://github.com/org`) into a single box and presses Enter. BuhTig then shows activity, contributors, languages, issues, pull requests, and releases at a glance.

Anyone can explore public repositories and organizations without an account. Signing in with GitHub adds personal features. A signed-in user may also add a personal access token, so that BuhTig can show the private repositories and organization data that token can see. Alternatively, an operator can run the whole instance in private mode, where every page requires sign-in.

**Goals**

- **G1 — One step to insight.** Paste a URL, press Enter, see the dashboard.
- **G2 — Delightful, never in the way.** Purposeful animation that never slows anyone down or shuts anyone out.
- **G3 — Simple to run.** One application, one PostgreSQL database, one configuration file.
- **G4 — Safe with private data.** People see private data only when their own GitHub credentials allow it.

BuhTig is read-only: it never changes anything on GitHub. Its name is "GitHub" spelled backwards. BuhTig is an independent product, not affiliated with or endorsed by GitHub.

### 1.3 Definitions

| Term | Meaning |
|---|---|
| Resource | A GitHub repository or organization that BuhTig can show a dashboard for. |
| Dashboard | The BuhTig page that visualizes one resource. |
| Comparison | The BuhTig page that shows two repositories, or two organizations, side by side (§4.16). |
| Demo | BuhTig's dashboards on sample data, which anyone can try at once (§4.20). |
| Personality | An archetype, such as The Machine, and a few scores, that BuhTig tells of a repository or an organization from its dashboard's figures, for fun (§4.22). |
| Fingerprint | A picture of a public repository, drawn from its dashboard's figures by fixed rules, so that the same figures always draw the same picture (§4.23). |
| Developer DNA | An archetype, such as The Night Owl, and a few scores, that BuhTig tells of a signed-in user from their own activity on GitHub in the last 52 weeks, for them alone and for fun, with a card that they may share (§4.24). |
| Profile | A signed-in user's own last 52 weeks on GitHub, laid out as Highlights are, with a passport, for them alone until they publish it (§4.25). |
| Passport | A profile's stamps: one for each public repository that its user contributed to in the 52 weeks, with the day of their first contribution to it in them (FR-PROF-06). |
| Published profile | What a profile shows of its user's public activity, kept by the server as of when they published it or it was last updated, and shown to anyone at `/-/u/{login}` until they stop publishing it (FR-PROF-09). |
| Explore | BuhTig's page of the public repositories opened on the instance, by their recent commits, releases and milestones, or stars, from the shared cache alone (§4.26). |
| Repository of the day | One of the repositories that Explore lists, picked each day for everyone, with why it is worth a look (FR-EXPL-03). |
| Sample data | A made-up organization, its repositories and its people, made in the browser for the demo. It is never GitHub's data. |
| View | What a tab shows of its data, such as an organization's Rust repositories, most starred first (FR-NAV-07). |
| Command palette | A dialog, opened with ⌘K or Ctrl+K, that finds a dashboard or a command as the user types (§4.21). |
| Single-key shortcut | A key of one character that does something when pressed alone, such as `/`. The user can turn them all off (FR-KEY-06). |
| Visitor | Someone using BuhTig without signing in. |
| Signed-in user | Someone signed in to BuhTig with their GitHub account. |
| Token user | A signed-in user who has saved a valid personal access token. |
| Operator | The person or team who installs and runs a BuhTig instance. |
| PAT | Personal access token: a token a user creates on GitHub that lets an application call GitHub on their behalf. |
| Sign-in credential | The access token GitHub issues to BuhTig when a user signs in. |
| Shared cache | Cached GitHub data that contains only public information and may be served to anyone. |
| Private cache | Cached GitHub data fetched for one user, with their PAT, or of their own activity for their Developer DNA and profile, served only to that user. |
| TTL | Time to live: how long cached data is considered fresh. |
| Auto-migration | Automatic creation and update of the database schema when BuhTig starts. |
| ORM | Object-relational mapper: the layer through which the application reads and writes the database. |
| Partitioning | Splitting one logical table across several physical tables or databases. BuhTig does not use it. |

### 1.4 References

- ISO/IEC/IEEE 29148, *Systems and software engineering — Life cycle processes — Requirements engineering* (structure of this SRS).
- GitHub Docs: REST and GraphQL APIs, OAuth apps, personal access tokens, and rate limits. <https://docs.github.com>
- W3C, *Web Content Accessibility Guidelines (WCAG) 2.2*.

### 1.5 Conventions

- Every requirement has a unique ID and uses **shall**. Prefixes: `FR` functional, `NFR` non-functional, `UI` user interface, `IF` external interface, `CON` constraint, `A` assumption, `DR` data rule, `AC` acceptance scenario, `OI` open issue.
- Priorities use MoSCoW. **Must** means required for release. **Should** means expected; it may slip only with a documented reason. **Could** means if time allows. Items deliberately left out are listed in §8.
- `{owner}`, `{repo}`, and `{org}` are placeholders. Configuration keys are written `section.key` and defined in Table 4-3.

---

## 2. Overall description

### 2.1 Product perspective

BuhTig is a new, self-contained web application with exactly two runtime dependencies. GitHub supplies all displayed data and user identity. One PostgreSQL database holds all persistent state.

```
                         +---------------------+
                         |  Browser (UI only)  |
                         +---------------------+
                                    |
                                    | HTTPS
                                    v
+-------------+          +---------------------+           +--------------+
| config file | -------> |    BuhTig server    | --------> |    GitHub    |
|  (one file) | at start |  (one application)  |   HTTPS   | API, sign-in |
+-------------+          +---------------------+           +--------------+
                                    |
                                    | ORM
                                    v
                         +---------------------+
                         |     PostgreSQL      |
                         |  (all state, 1 DB)  |
                         +---------------------+
```

The browser talks only to BuhTig, except during sign-in, when it is redirected to GitHub and back. The BuhTig server makes every GitHub API call, so GitHub credentials never reach the browser. Housekeeping runs inside the same application, so there is no separate worker, queue, or cache server.

### 2.2 Product functions

- **Search:** one box that takes a repository or organization URL (§4.1, §4.2).
- **Dashboards:** animated views of a repository (§4.3) or an organization (§4.4).
- **Highlights:** a year in review of a repository or an organization, laid out to screenshot and share (§4.15).
- **Comparison:** two repositories or two organizations side by side (§4.16).
- **Streaks and milestones:** callouts of runs of weeks with commits, record weeks, and milestone releases (§4.17).
- **Surprises:** "Surprise me", with insights and seasonal touches (§4.18).
- **Roast or toast:** an optional few lines of praise, or teasing, from a dashboard's own figures, which a viewer may share as a link or an image (§4.19).
- **Demo:** the dashboards on sample data, to try BuhTig at once, as on a new instance with nothing to try yet (§4.20).
- **Keyboard:** a command palette, a list of every shortcut, and keys for dashboards' tabs (§4.21).
- **Personality:** for fun, an archetype, such as The Machine, and a few scores, from a dashboard's own figures, with a card to collect and share (§4.22).
- **Fingerprint:** for fun, a picture of a public repository drawn from its figures, which says which figure shaped which part, to download as a banner, a wallpaper or a poster (§4.23).
- **Developer DNA:** for fun, a signed-in user's own archetype and scores, from their activity in the last 52 weeks, with a trading card to download or share at a link (§4.24).
- **Profile:** a signed-in user's own last 52 weeks on GitHub, with their streaks, repositories, languages, pull requests, reviews and releases, and a passport of the public repositories they contributed to, which they may publish at `/-/u/{login}` (§4.25).
- **Explore:** the public repositories opened on the instance, by their recent commits, releases and milestones, or stars, and a repository of the day, from the shared cache alone (§4.26).
- **Dependencies:** the packages that a repository, or an organization's repositories, depend on, with their licenses and known vulnerabilities, to filter and to download (§4.27).
- **Accounts:** sign-in with GitHub (§4.5) and an optional personal access token (§4.6).
- **Access:** public and private access rules and modes (§4.7).
- **Personal shortcuts:** history and pinned dashboards (§4.8).
- **Sharing:** links to dashboards, summary cards of public ones as images, and badges of public repositories' figures for other sites (§4.14).
- **Data:** GitHub retrieval with caching in PostgreSQL (§4.9).
- **Motion:** animation throughout the UI (§4.10).
- **Operation:** one config file, auto-migration, and a health check (§4.11–§4.13).

### 2.3 User classes

| Class | What they can access | Typical goal |
|---|---|---|
| Visitor | Public mode only. Dashboards of public repositories and organizations, with public data only, and the profiles that users publish. | Size up a project before using or contributing to it. |
| Signed-in user | Everything a visitor can, plus history, pins, manual refresh, and their own Developer DNA and profile. GitHub requests count against the user's own rate limit. Still public data only. | Keep an eye on projects they care about. |
| Token user | Everything a signed-in user can, plus private and internal repositories and organization data their PAT can access. | Monitor their team's private repositories. |
| Operator | No in-app role. Controls the instance through the config file and the database. | Run BuhTig with minimal effort. |

### 2.4 Operating environment

- **Client:** the two latest major versions of Chrome, Edge, Firefox, and Safari, on desktop and mobile, at widths from 360 px.
- **Server:** one host (physical, virtual, or container) that can run the application, reach the database, and make outbound HTTPS requests to GitHub.
- **Database:** one PostgreSQL database on a major version still supported by the PostgreSQL project at release time (OI-04).
- **Network:** HTTPS is terminated in front of BuhTig by the hosting environment (A-06).

### 2.5 Design and implementation constraints

| ID | Constraint |
|---|---|
| CON-01 | **Technology-neutral.** Languages, frameworks, UI, chart and animation libraries, the ORM product, and hosting are design decisions. They are bounded by the constraints below. |
| CON-02 | **PostgreSQL only.** All persistent state lives in a single PostgreSQL database. |
| CON-03 | **ORM.** Application code accesses the database only through an ORM. The ORM's entity definitions are the single source of truth for the schema. Hand-written SQL is not used, and any unavoidable exception is documented in the code. |
| CON-04 | **Auto-migration.** The schema is created and updated automatically at startup (§4.12). There is no manual migration step, migration command, or separate migration job. |
| CON-05 | **No partitioning.** No table partitioning, sharding, or splitting data across databases. The expected volume (§5.3) fits comfortably in plain tables. |
| CON-06 | **Simple architecture.** One deployable application plus PostgreSQL, and nothing else: no separate cache server, message queue, search engine, worker service, object storage, or secret manager. A single instance is the norm; scaling out is not a goal. |
| CON-07 | **Single configuration file.** Every setting, including sensitive ones, comes from one file. No environment variables, `.env` files, secret stores, or vaults (§4.11). |
| CON-08 | **Read-only.** BuhTig never performs write operations on GitHub. |
| CON-09 | **github.com only.** GitHub Enterprise Server and other GitHub hosts are not supported in this release. |
| CON-10 | **Original branding.** The layout may echo Google's home page, but BuhTig uses its own wordmark and visual identity. It does not use Google's or GitHub's logos, marks, or trade dress. |

### 2.6 Assumptions and dependencies

| ID | Assumption or dependency |
|---|---|
| A-01 | "No secret" in the brief means **no separate secret mechanism**. Sensitive values (the GitHub OAuth client secret, the database password, and the encryption key) live in the single config file, protected by file permissions (OI-02). |
| A-02 | "Private and public" means: (a) public data can be viewed without signing in; (b) personal features and private data require sign-in; and (c) an operator can switch the whole instance to private mode, where every page requires sign-in (OI-03). |
| A-03 | Signing in only identifies the user and gives them their own GitHub rate limit. Access to private data comes only from the user's optional PAT, so BuhTig never asks for broad permissions at sign-in (OI-07). |
| A-04 | The operator registers BuhTig with GitHub as an OAuth application with the callback URL `{server.public_url}/-/auth/callback`. The operator copies its client ID and client secret into the config file. |
| A-05 | The operator provides a PostgreSQL server and a role allowed to create and alter tables in BuhTig's database. That database is either empty or does not exist yet, in which case BuhTig creates it (FR-DB-10) and the role must also be allowed to create databases (`CREATEDB`). |
| A-06 | TLS is terminated by the hosting environment (a reverse proxy, platform, or load balancer). BuhTig may listen on plain HTTP behind it. |
| A-07 | One application instance serves all users. Running a second instance against the same database is not a goal, but it must not corrupt data (FR-DB-06). |
| A-08 | BuhTig depends on GitHub's API and sign-in being available. GitHub's rate limits are far lower for unauthenticated requests than for authenticated ones, and they bound how many uncached dashboards visitors can load (§4.9). |

---

## 3. External interface requirements

### 3.1 User interface

BuhTig looks like GitHub, after its open-source Primer design system, so that its users feel at home. A visitor's home page is a hero around the search box. A signed-in user's home page lists their dashboards beside the search box. Every other page has a slim header with the wordmark on the left, then breadcrumbs, the search box and the account. Dashboards have tabs below the header, at the paths of the matching pages on GitHub.

**Home page for visitors (wireframe)**

```
+-----------------------------------------------------------------------+
| BuhTig   About  Privacy                                    [ Sign in ] |
|                                                                       |
|                                BuhTig                                 |
|                 Every GitHub repository, at a glance                  |
|       +-----------------------------------------+ [Show dashboard]    |
|       | github.com/owner/repo or github.com/org |                     |
|       +-----------------------------------------+                     |
|          Try  owner/repo  owner/another  org/repo   [Surprise me]     |
|                                                                       |
|  Repository dashboards   Organization insights   Private when needed  |
| BuhTig   About   Privacy                    Not affiliated with GitHub |
+-----------------------------------------------------------------------+
```

**Home page for signed-in users (wireframe)**

```
+-----------------------------------------------------------------------+
| BuhTig                               [ Type / to open a dashboard ] (@) |
+-----------------+-------------------------------------+---------------+
| Top dashboards  | Home                                | Private repos |
| [Find a dash…]  | [ search box          ][Show dash.] | (token state) |
| * owner/repo    | Recently viewed on this BuhTig      | Keyboard      |
|   org           | +---------------------------------+ | shortcuts     |
|   owner/other   | | owner/repo        viewed 3m ago | |               |
|                 | +---------------------------------+ |               |
+-----------------+-------------------------------------+---------------+
```

**Repository dashboard (wireframe)**

```
+-----------------------------------------------------------------------+
| BuhTig  owner / repo                   [ github.com/owner/repo ]  (@) |
| Overview  Activity  Highlights  Issues 12  Pull requests 3  ...      |
+-----------------------------------------------------------------------+
| (av) repo [Public] 4m ago [Refresh] [Pin] [Share] [Compare] [GitHub]  |
+-------------------------------------------------+---------------------+
| Overview: Stars Forks Watching Issues PRs Release| About, topics,      |
|           issues and pull requests by state      | license, dates      |
| Commit activity (52 weeks)                       | Releases            |
| Recent commits                                   | Contributors        |
| Recent issues and pull requests                  | Languages           |
+-------------------------------------------------+---------------------+
```

**Comparison of two repositories (wireframe)**

```
+-----------------------------------------------------------------------+
| BuhTig                             [ Type / to open a dashboard ] (@) |
+-----------------------------------------------------------------------+
| owner/repo vs other/repo                                 [Swap sides] |
+-----------------------------------+-----------------------------------+
| ── (av) owner/repo [Public]       | -- (av) other/repo [Public]       |
|    Updated 4 min ago              |    Updated 2 min ago              |
+-----------------------------------+-----------------------------------+
| Stars       Forks       Watching    Issues    Pull requests   Release |
| ── 12.3k    ── 1.1k     ── 210      (each figure in pairs, and the    |
| -- 8.1k     -- 950      -- 180       difference between them)         |
| Commit activity (52 weeks): ── owner/repo  -- other/repo, one chart   |
| Languages:  owner/repo [=======---]   other/repo [=====-----]         |
+-----------------------------------------------------------------------+
```

| ID | Requirement | Priority |
|---|---|---|
| UI-01 | Every screen shall have one obvious primary action, generous whitespace, and a restrained palette. | Must |
| UI-02 | A visitor's home page shall center the BuhTig wordmark, the search box, and a primary "Show dashboard" button, with "Surprise me" (FR-SRCH-10) and repositories to try (FR-SRCH-11), or the demo when there are none (FR-DEMO-01), below, and below them the repository of the day (FR-EXPL-03). A signed-in user's home page shall show the search box with their shortcuts beside it (FR-SRCH-08), and the repository of the day aside. The top-right corner shall hold "Sign in" or, when signed in, the user's avatar with a menu (Home, Settings, Sign out) that says whether BuhTig has a personal access token of theirs. | Must |
| UI-03 | The dashboard header shall show the wordmark (linking home), breadcrumbs of the resource, the search box pre-filled with the current resource, and "Sign in" or the avatar menu. Empty, the search box shall say that `/` focuses it, unless single-key shortcuts are off (FR-KEY-06). In the demo, the breadcrumbs shall start with "Sample data", and the search box shall be empty (FR-DEMO-04, FR-DEMO-05). Below it, the dashboard's tabs shall show how many items each has, once known. | Must |
| UI-04 | Page titles shall be "BuhTig" on the home page, "{owner}/{repo} · BuhTig" or "{org} · BuhTig" on dashboards, and "{a} vs {b} · BuhTig" on comparisons, such as "owner/repo vs other/repo · BuhTig" (FR-COMP-01). A tab other than the overview shall come first, such as "Issues · owner/repo · BuhTig", and so shall a year in review, as "Year in review · owner/repo · BuhTig" (FR-HIGH-10), and a fingerprint, as "Fingerprint · owner/repo · BuhTig" (FR-FING-02); a Developer DNA's page shall be "Developer DNA · BuhTig" (FR-DNA-01), a shared card's "Developer DNA of {login} · BuhTig" (FR-SHARE-22), a profile's page "Your profile · BuhTig" (FR-PROF-01), a published profile's "Profile of {login} · BuhTig" (FR-PROF-10), and Explore's "Explore · BuhTig" (FR-EXPL-01); and a dashboard of the demo shall say so after the name, such as "Issues · acme/rocket · Sample data · BuhTig" (FR-DEMO-04). | Must |
| UI-05 | Dashboard widgets shall sit in a main column with a sidebar, which collapses to one column below 1012 px. Highlights are one framed panel instead (FR-HIGH-01), and a comparison puts its two sides side by side, one above the other below 1012 px (FR-COMP-10). | Must |
| UI-06 | Large numbers shall be shown compactly (e.g., 12.3k) and dates relatively (e.g., "3 days ago"). Exact values shall appear on hover and focus. All numbers and dates shall be formatted for the browser's locale. | Must |
| UI-07 | Light and dark themes shall follow the operating system's preference. Summary cards are offered in any of BuhTig's themes, light or dark, whatever that preference, or in colors of the user's own (FR-SHARE-12 to FR-SHARE-14), and badges read on light and dark pages alike unless asked for in a theme (FR-SHARE-07). | Should |
| UI-08 | The visitor's home-page footer shall link to the About and Privacy pages and state that BuhTig is not affiliated with GitHub. For a signed-in user, whose pages have no such footer, the avatar menu shall link to them too, on every page that shows it, and to their profile and Developer DNA (FR-PROF-01, FR-DNA-01). | Should |

### 3.2 Software interfaces

| ID | Requirement | Priority |
|---|---|---|
| IF-01 | **GitHub API (REST and GraphQL), read-only.** BuhTig shall handle pagination, rate-limit responses, statistics GitHub is still computing, redirects for renamed or transferred repositories, and "not found" answers for resources the caller cannot access. It shall send GraphQL queries alone, never mutations or subscriptions, as POST to GraphQL's one endpoint, only with a user's own credential, for their Developer DNA and profile (FR-DNA-02, FR-PROF-02); every other request shall be a GET. GitHub keeps the dependency reports it makes outside its API, in storage under `blob.core.windows.net`: BuhTig shall download them from there alone, without any credential (FR-DEP-02). | Must |
| IF-02 | **GitHub sign-in** shall use the OAuth 2.0 web application flow and request the minimum permissions needed to identify the user (FR-AUTH-02). | Must |
| IF-03 | **PostgreSQL** shall be accessed only through the ORM, with connection settings taken only from the config file. | Must |

### 3.3 Communication interfaces

| ID | Requirement | Priority |
|---|---|---|
| IF-04 | Browsers shall reach BuhTig over HTTPS. `server.public_url` shall use `https://` unless its host is `localhost`. | Must |
| IF-05 | All requests to GitHub shall use HTTPS. | Must |
| IF-06 | BuhTig's HTTP endpoints serve its own UI only. They are not a supported public API in this release. | Must |

---

## 4. Functional requirements

### 4.1 Search

| ID | Requirement | Priority |
|---|---|---|
| FR-SRCH-01 | The home page shall provide a single input that accepts a GitHub repository or organization URL in any form listed in Table 4-1. | Must |
| FR-SRCH-02 | Parsing shall ignore surrounding whitespace, the letter case of the host, a `www.` prefix, the scheme (`http` or `https`), trailing slashes, a `.git` suffix, query strings, and fragments. | Must |
| FR-SRCH-03 | Pressing Enter or the primary button shall open the recognized resource's dashboard at its canonical URL (FR-NAV-01). | Must |
| FR-SRCH-04 | Before calling GitHub, BuhTig shall check names for allowed characters and length. The check shall be permissive enough to accept older names that predate GitHub's current naming rules. Input that fails shall produce an inline message and no navigation. | Must |
| FR-SRCH-05 | URLs on any host other than github.com shall be rejected with the message "BuhTig supports github.com URLs only." | Must |
| FR-SRCH-06 | If an account turns out to be a user rather than an organization, its dashboard shall say so and offer up to 6 of that user's public repositories, those pushed to last, instead. When that user publishes a profile (FR-PROF-09), it shall link to it too, as "See {login}'s year on GitHub"; otherwise it shall say nothing of a profile. | Must |
| FR-SRCH-07 | On desktop, the input shall be focused when the home page loads. Pressing `/` outside a text field or a dialog shall focus it, unless single-key shortcuts are off (FR-KEY-06), and Esc shall clear it. | Should |
| FR-SRCH-08 | Signed-in users' home page shall list up to 12 shortcuts beside the input, which they can filter by name: pinned dashboards first, then recent ones (§4.8). | Should |
| FR-SRCH-09 | As the user types, the input shall show what it recognizes (e.g., "Repository · owner/repo" or "Organization · org") or why the input is invalid. | Could |
| FR-SRCH-10 | A secondary "Surprise me" button shall open the dashboard of a public repository or organization picked at random from the shared cache (FR-PLAY-02). Now and then its label shall name the language of the repository it opens, as "Surprise me in Rust". The browser shall remember the last 50 it opened, which BuhTig never sees (NFR-PRIV-01), and pass over them while there are others. The button shall be hidden while that cache holds neither. | Could |
| FR-SRCH-11 | The signed-in home page shall list up to 8 public repositories whose dashboards were opened on the instance lately, from the shared cache only, with their description, language, stars, forks and last push. The visitor's home page shall offer the first 3 to try. When there are none, both shall offer the demo instead (FR-DEMO-01). Neither shall call GitHub, nor show anything fetched with a PAT (FR-DATA-04). | Could |

**Table 4-1. Accepted input**

| Input | Recognized as |
|---|---|
| `https://github.com/owner/repo` | Repository `owner/repo` |
| `github.com/owner/repo.git`, `http://www.github.com/owner/repo/` | Repository `owner/repo` |
| `https://github.com/owner/repo/tree/main/src`, `…/pull/42`, `…/issues?q=bug` | Repository `owner/repo` (the deeper path is ignored) |
| `git@github.com:owner/repo.git`, `ssh://git@github.com/owner/repo.git` | Repository `owner/repo` |
| `owner/repo` | Repository `owner/repo` |
| `https://github.com/org`, `github.com/org`, `org` | Organization `org` (FR-SRCH-06 applies if it is a user) |
| `https://github.com/orgs/org`, `…/orgs/org/repositories` | Organization `org` |

### 4.2 Navigation and URLs

| ID | Requirement | Priority |
|---|---|---|
| FR-NAV-01 | Each dashboard shall have a stable, shareable URL that mirrors its GitHub path: `/{owner}/{repo}` for a repository and `/{org}` for an organization. Each tab shall have the path of the matching page on GitHub: `/{owner}/{repo}/activity`, `/pulse`, `/issues`, `/pulls`, `/graphs/contributors`, `/releases` and `/network/dependencies`, and `/orgs/{org}/insights`, `/orgs/{org}/repositories`, `/orgs/{org}/people` and `/orgs/{org}/insights/dependencies`. Highlights shall also have their year in review at `/{owner}/{repo}/pulse/review` and `/orgs/{org}/insights/review` (FR-HIGH-10), and a repository its fingerprint at `/{owner}/{repo}/fingerprint` (FR-FING-02), a page that GitHub does not have. | Must |
| FR-NAV-02 | Deeper paths under a dashboard URL shall redirect to the tab that shows the same, e.g. `/{owner}/{repo}/pull/42` to `/{owner}/{repo}/pulls`, `/commits` to `/activity`, `/pulse/monthly` to `/pulse`, `/pulse/review/…` to `/pulse/review`, `/fingerprint/…` to `/fingerprint`, and `/tags` to `/releases`, and any other to the overview. `/orgs/{org}/insights/activity` shall redirect to `/orgs/{org}/insights`, and other paths of the form `/orgs/{org}/…` to `/{org}`. A redirect to an organization's Repositories tab shall keep the query, which holds its view (FR-NAV-07), such as `/orgs/{org}/Repositories/?q=api` to `/orgs/{org}/repositories?q=api`; other redirects shall drop it. Replacing `github.com` with BuhTig's host in any GitHub link therefore opens the matching dashboard. | Should |
| FR-NAV-03 | BuhTig's own pages shall live under the reserved prefix `/-/` (e.g., `/-/settings`, `/-/about`, `/-/privacy`, `/-/demo`, `/-/explore`, `/-/health`, `/-/me`), and so shall a published profile, at `/-/u/{login}` (FR-PROF-10). This prefix cannot collide with GitHub account names, which never start with a hyphen. | Must |
| FR-NAV-04 | Canonical URLs shall use names exactly as GitHub returns them. Other letter cases shall redirect to the canonical form, keeping the query and the fragment, which may hold a view (FR-NAV-07). | Should |
| FR-NAV-05 | When GitHub reports that a repository was renamed or transferred, BuhTig shall follow the redirect and switch the browser to the new canonical URL. | Should |
| FR-NAV-06 | Dashboards of public resources shall include link-preview metadata (title, short description, and the dashboard's summary card as their image, FR-SHARE-01) so shared links unfurl in chat tools, and so shall comparisons of two of them, with the comparison's summary card as their image (FR-COMP-09, FR-SHARE-15). A dashboard's Highlights shall have their own summary card as their image while there is one, and the dashboard's otherwise (FR-SHARE-16), and so shall their year in review, with its own URL (FR-HIGH-10). A repository's fingerprint shall preview as its dashboard does, with its own URL (FR-FING-02). A link with a query shall preview as its dashboard does, with the dashboard's URL. A published profile shall preview with its card (FR-SHARE-23), and Explore with the repository of the day's (FR-EXPL-07), which tell what the shared cache holds, however old. Previews shall never contain private data. | Could |
| FR-NAV-07 | An organization's Repositories tab shall keep its view in the URL's query, in GitHub's parameter names, such as `/orgs/{org}/repositories?q=api&type=forks&language=Rust&sort=stars&page=2`: `q` the name filter, `type` one of `public`, `private`, `sources`, `forks` and `archived`, `language`, `sort` either `name` or `stars`, and `page` from 1. The URL shall leave out the defaults, and values that the list cannot show shall be ignored and dropped from it. BuhTig shall also read GitHub's own forms, so that replacing `github.com` in a filtered link opens the same view: qualifiers in `q`, such as `lang:rust sort:stars fork:true archived:true`, and `type=source`, `type=fork` and `sort=stargazers`. Each change of filter, order or page shall be a step in the browser's history, and typing in the name filter shall be one step, so that Back and Forward restore the views. The server shall keep nothing of a view (NFR-PRIV-02), and logs shall leave out the query (FR-OPS-04). | Should |

### 4.3 Repository dashboard

| ID | Requirement | Priority |
|---|---|---|
| FR-REPO-01 | The header shall show the owner's avatar, `owner/repo`, the description, and a visibility badge (Public, Private, or Internal). It shall show badges for Archived, Template, and Fork, with a link from Fork to the parent's BuhTig dashboard. It shall also show topics, license, default branch, homepage link, creation and last-push dates, and an "Open on GitHub" link. | Must |
| FR-REPO-02 | Stat cards shall show stars, forks, watchers (notification subscribers, not stargazers), and the latest release tag with its date. Open issues and open pull requests shall be separate figures, because GitHub's own open-issue count includes pull requests. | Must |
| FR-REPO-03 | A commit-activity chart shall show commits per week to the default branch over the last 52 weeks. | Must |
| FR-REPO-04 | A languages chart shall show each language's share of the code, listing the top 8 and grouping the rest as "Other". | Must |
| FR-REPO-05 | A contributors widget shall list up to 10 top contributors by commit count. Each entry shall show the avatar, the login (linking to the GitHub profile), and the commit count. The Contributors tab shall say how many contributors there are, when GitHub says. | Must |
| FR-REPO-06 | The overview shall show open and closed issue counts, and open, merged, and closed-unmerged pull request counts, and list the 6 most recently updated issues and pull requests with state, author, and when each was last updated. The Issues and Pull requests tabs shall each show their counts and those of the 20 most recently updated that are of their kind. | Should |
| FR-REPO-07 | A recent-commits widget shall list the latest commits on the default branch, 5 on the overview and 10 on the Activity tab, with the first line of the message, the author's avatar and login, the age, and the short SHA. | Should |
| FR-REPO-08 | A releases widget shall list the 5 latest releases with tag, name, date and the branch or commit each was made from, marking the one GitHub calls the latest. The Releases tab shall say how many releases there are. | Should |
| FR-REPO-09 | Every widget shall have loading, empty, and error states. A failure in one widget shall not prevent the others from rendering. | Must |
| FR-REPO-10 | If GitHub is still computing a statistic, the widget shall show "Calculating on GitHub…" and retry automatically with increasing delays for up to 60 seconds. After that, it shall show an error with a retry action. | Must |
| FR-REPO-11 | An empty repository (no commits) shall render with empty states, not errors. | Must |
| FR-REPO-12 | Items that correspond to a GitHub page (contributor, commit, issue, pull request, release) shall link to that page. | Should |

### 4.4 Organization dashboard

| ID | Requirement | Priority |
|---|---|---|
| FR-ORG-01 | The header shall show the avatar, display name, login, description, location, website, creation date, and an "Open on GitHub" link. It shall show a verified badge when GitHub reports the organization as verified. | Must |
| FR-ORG-02 | Stat cards shall show the number of repositories, total stars, total forks, total open issues and pull requests, and the most-used primary language. All figures shall be computed over the repositories the viewer can see. | Must |
| FR-ORG-03 | A repository list shall show each repository's name, badges, description, primary language, stars, forks, open issues and pull requests, last push, and its commits per week over the last 26 weeks as a sparkline. It shall be sortable by last push, name or stars, filterable by name, language, and type (public, private and internal, sources, forks, archived), and paginated at 25 per page, with the view in the URL (FR-NAV-07). Each name shall open that repository's BuhTig dashboard. A sparkline shall be fetched only once its row is in view, and a visitor's sparklines shall count as one load of the organization's dashboard (FR-DATA-10). | Must |
| FR-ORG-04 | A languages chart shall show the number of repositories per primary language (top 8 plus "Other"). | Must |
| FR-ORG-05 | A top-repositories chart shall show the 10 repositories with the most stars, and the overview shall show the 6 with the most stars as cards, the 5 pushed to last, and the 8 topics of the most repositories. | Should |
| FR-ORG-06 | Activity charts shall show repositories grouped by last push (last 7 days, last 30 days, last 12 months, older) and the number of repositories created per year. | Should |
| FR-ORG-07 | A members widget shall show the number of members visible to the viewer and up to 24 member avatars linking to their GitHub profiles. | Could |
| FR-ORG-08 | If an organization has more repositories than `limits.org_repositories` (default 1,000), all figures shall be computed over the most recently pushed repositories up to that limit. The dashboard shall say so. | Must |
| FR-ORG-09 | For token users, the dashboard shall include private and internal repositories their PAT can access, marked with badges. For everyone else, it shall include public repositories only. | Must |

### 4.5 Sign-in and sessions

| ID | Requirement | Priority |
|---|---|---|
| FR-AUTH-01 | Users shall sign in with their GitHub account. BuhTig shall have no passwords or sign-up form of its own. | Must |
| FR-AUTH-02 | Sign-in shall request only the minimum GitHub permissions needed to identify the user. It shall not request access to private repositories, private organization data, or any write permission. | Must |
| FR-AUTH-03 | The sign-in flow shall use a single-use, short-lived state value bound to the browser. Callbacks whose state does not match shall be rejected. | Must |
| FR-AUTH-04 | On first sign-in, BuhTig shall create a user record keyed by the GitHub user ID. On every sign-in, it shall refresh the login, display name, and avatar. | Must |
| FR-AUTH-05 | After sign-in, the user shall return to the BuhTig page they started from. | Should |
| FR-AUTH-06 | A session shall expire after `auth.session_idle_timeout` without use (default 7 days), and in any case after `auth.session_max_age` from sign-in (default 30 days). | Must |
| FR-AUTH-07 | Signing out shall invalidate the session on the server immediately. | Must |
| FR-AUTH-08 | When `access.allowed_users` is non-empty, only the listed GitHub logins (case-insensitive) may sign in. Anyone else shall see a "not allowed on this instance" page, and no session shall be created. | Must |
| FR-AUTH-09 | If GitHub rejects a user's sign-in credential (e.g., the user revoked BuhTig's access on GitHub), BuhTig shall end that user's sessions and ask them to sign in again. | Should |

### 4.6 Personal access token

| ID | Requirement | Priority |
|---|---|---|
| FR-PAT-01 | A signed-in user may save one PAT in Settings. A PAT shall never be required to use BuhTig. | Must |
| FR-PAT-02 | Before saving, BuhTig shall validate the PAT with GitHub. It shall reject the PAT if it is invalid or expired, or if it belongs to a GitHub account other than the signed-in user's. | Must |
| FR-PAT-03 | Every type of personal access token GitHub offers shall be accepted (at the time of writing, classic and fine-grained). | Must |
| FR-PAT-04 | After saving, BuhTig shall never display or return the PAT again. Settings shall show only its type, its last four characters, its scopes or permissions when GitHub reports them, its expiry date when known, and when it was last validated. | Must |
| FR-PAT-05 | The user shall be able to replace or remove the PAT at any time. Removal or replacement shall take effect immediately and delete what the user's private cache holds of the PAT's reading, with their Developer DNA's and profile's private contributions; a DNA card that they share keeps what it shows (FR-SHARE-22), and a profile that they publish, of public activity alone, stays (FR-PROF-09). | Must |
| FR-PAT-06 | While a valid PAT is saved, every GitHub request made for that user shall use the PAT. Otherwise BuhTig shall use the sign-in credential. | Must |
| FR-PAT-07 | If GitHub rejects a saved PAT (revoked or expired), BuhTig shall mark it invalid, fall back to the sign-in credential, and show a banner asking the user to replace it. | Must |
| FR-PAT-08 | When GitHub denies access because an organization requires the PAT to be separately authorized or approved (e.g., for single sign-on), BuhTig shall say so and explain how to fix it. | Should |
| FR-PAT-09 | Settings shall explain what the PAT is used for and recommend a fine-grained, read-only token limited to the repositories needed. It shall link to GitHub's token settings. | Should |
| FR-PAT-10 | BuhTig shall show a reminder starting 7 days before a PAT's known expiry date. | Could |

### 4.7 Public and private access

**Table 4-2. Who can see what**

| Viewer | Public mode (default) | Private mode |
|---|---|---|
| Visitor | Home page, dashboards of public resources (public data only), and published profiles | Sign-in, About, and Privacy pages only |
| Signed-in user | Public dashboards, plus history, pins, refresh, and their own Developer DNA and profile | Same as public mode, but no DNA card is shared at a link, and no profile is published |
| Token user | Everything above, plus private and internal resources their PAT can access | Same as public mode |

| ID | Requirement | Priority |
|---|---|---|
| FR-ACC-01 | The access mode shall be set by `access.mode`: `public` (default) or `private`. | Must |
| FR-ACC-02 | In public mode, visitors shall be able to use the home page and view dashboards of public repositories and organizations, limited to public data. Settings, history, pins, refresh, the Developer DNA and the profile shall require sign-in; a shared DNA card's page and a published profile's shall not (FR-SHARE-22, FR-PROF-10). | Must |
| FR-ACC-03 | In private mode, every page and data request shall require sign-in, except the sign-in page and callback, the About and Privacy pages, the health check, and the static assets these need. Visitors shall be redirected to sign in and then returned to the page they requested. | Must |
| FR-ACC-04 | In both modes, private and internal repositories and private organization data shall be shown only to token users whose PAT gives them access on GitHub. | Must |
| FR-ACC-05 | GitHub answers "not found" both for missing resources and for private ones the caller cannot access, so BuhTig shall show one "Not found or private" page tailored to the viewer. Visitors get a sign-in prompt, and signed-in users without a PAT get an add-token prompt. Token users are told the resource does not exist or their PAT cannot access it. The page shall reveal nothing about the resource. | Must |
| FR-ACC-06 | Access decisions shall rest only on what GitHub returns for the viewer's own credentials. BuhTig shall never use one user's credentials, or data cached from them, to serve another user. | Must |
| FR-ACC-07 | A change in a user's GitHub permissions (e.g., removal from a repository) shall take effect in BuhTig within one cache TTL. | Must |
| FR-ACC-08 | Access shall be administered only through the config file. There is no administration UI. | Must |

### 4.8 Personal shortcuts

| ID | Requirement | Priority |
|---|---|---|
| FR-PERS-01 | For signed-in users, BuhTig shall record the 20 most recently viewed dashboards (resource and time only). | Should |
| FR-PERS-02 | Signed-in users shall be able to pin up to 12 dashboards and unpin them. Pins come first among the home-page shortcuts. | Should |
| FR-PERS-03 | Signed-in users shall be able to clear their history. | Should |
| FR-PERS-04 | After confirmation, signed-in users shall be able to delete all their BuhTig data from Settings: account, sessions, credentials, private cache, history, pins, the Developer DNA card they share, whose link then leads nowhere (FR-SHARE-22), and the profile they publish, which is then not found (FR-PROF-09). BuhTig shall explain that removing its access on GitHub is done in GitHub's settings, and link there. | Must |
| FR-PERS-05 | Signed-in users shall be able to reorder their pins. | Could |

### 4.9 GitHub data and caching

| ID | Requirement | Priority |
|---|---|---|
| FR-DATA-01 | The BuhTig server shall make all GitHub API calls. Browsers shall never call GitHub's API for BuhTig and shall never receive a GitHub credential. Avatar images may load directly from GitHub. | Must |
| FR-DATA-02 | BuhTig shall call GitHub with the PAT for token users and with the sign-in credential for other signed-in users, but for a Developer DNA and a profile as FR-DNA-04 and FR-PROF-07 say. For visitors, it shall use no user credential, only the application credentials from the config file where GitHub accepts them for public data. | Must |
| FR-DATA-03 | Retrieved data shall be cached in PostgreSQL. Data younger than `cache.ttl` (default 15 minutes) shall be served without calling GitHub, and so shall a dependency report for longer while its repository is unchanged (FR-DEP-03). | Must |
| FR-DATA-04 | Data fetched without a PAT shall go to the shared cache. Data fetched with a PAT shall go to that user's private cache and be served only to them. As a safeguard, no item GitHub marks as private or internal shall ever be stored in the shared cache. | Must |
| FR-DATA-05 | When GitHub is unreachable, returns an error, or rate-limits a request, BuhTig shall serve the most recent cached data, even if expired, with a notice showing its age. If nothing is cached, it shall show an error state that includes when the rate limit resets, if known. | Must |
| FR-DATA-06 | Every dashboard shall show when its data was fetched (e.g., "Updated 4 min ago"). | Must |
| FR-DATA-07 | Signed-in users shall be able to refresh a dashboard on demand, at most once per minute per dashboard. | Should |
| FR-DATA-08 | Concurrent requests for the same uncached data in the same cache scope shall result in a single GitHub fetch. | Should |
| FR-DATA-09 | BuhTig shall use conditional requests where GitHub supports them, so that unchanged data costs as little of the rate limit as possible. | Should |
| FR-DATA-10 | Each visitor shall be limited to `limits.visitor_fetches_per_hour` (default 30) dashboard loads that need a GitHub fetch. Loads served from cache are not limited. A visitor who reaches the limit shall see a "Sign in to keep exploring" prompt. The fetches of cards and badges count towards no visitor's limit; FR-SHARE-08 bounds them instead. A comparison counts as one load of each side's dashboard (FR-COMP-08). Dependency reports and advisories count towards none, since no visitor has them fetched (FR-DEP-04). | Should |
| FR-DATA-11 | When less than 10% of the rate limit available for visitor requests remains, BuhTig shall serve visitors from cache only, with a sign-in prompt, until the limit resets. Cards and badges shall then show what the cache holds too (FR-SHARE-03, FR-SHARE-08). | Should |
| FR-DATA-12 | In-app housekeeping shall delete cache entries fetched more than `cache.retention` ago (default 30 days). | Must |

### 4.10 Animation

Motion is part of BuhTig's character, but it must feel fast and stay out of the way. All durations below are maximums.

| ID | Requirement | Priority |
|---|---|---|
| FR-ANIM-01 | The wordmark shall play a short entrance animation (≤ 800 ms) on the first home-page load of a browser session. | Should |
| FR-ANIM-02 | The search box shall lift with a soft shadow on hover and focus (≤ 200 ms). | Must |
| FR-ANIM-03 | When the user goes from home to a dashboard, the search box shall glide from the home page into the header while the dashboard fades in (≤ 400 ms). Moving between a dashboard's tabs shall play no entrance again. | Should |
| FR-ANIM-04 | Each widget shall show a skeleton placeholder with a shimmer until its data arrives. Widgets shall appear independently as their data arrives. | Must |
| FR-ANIM-05 | Stat-card numbers shall count up to their value when first shown (≤ 1 s). Assistive technology shall receive only the final value. | Must |
| FR-ANIM-06 | Charts shall animate in when first shown (bars grow, lines draw, segments sweep; ≤ 800 ms). Tooltips shall fade in on hover and focus. | Must |
| FR-ANIM-07 | Entry animations shall start when a widget scrolls into view and play once per page load, not on every data refresh. | Should |
| FR-ANIM-08 | List items and table rows shall enter with a short stagger (≤ 40 ms apart, ≤ 400 ms in total). | Could |
| FR-ANIM-09 | On invalid input, the search box shall give a brief horizontal shake (≤ 300 ms) alongside the inline message. | Could |
| FR-ANIM-10 | When the browser reports a reduced-motion preference, or `ui.animations` is `false`, motion shall be replaced by instant changes or short fades (≤ 150 ms). In that case there shall be no count-up, chart drawing, gliding, shimmer, or shake. | Must |
| FR-ANIM-11 | Animations shall never block input. Users can type, click, scroll, and navigate at any time without waiting for an animation to finish. | Must |

### 4.11 Configuration

| ID | Requirement | Priority |
|---|---|---|
| FR-CFG-01 | BuhTig shall read all settings from exactly one configuration file at startup. The file has a fixed default path that a command-line argument may override. Command-line arguments shall carry no other settings. | Must |
| FR-CFG-02 | BuhTig shall not read settings from environment variables, `.env` files, secret stores, vaults, or the database. This includes environment variables that database or HTTP client libraries read by default, such as PostgreSQL client or proxy variables. Value substitution such as `${VAR}` shall not be supported. | Must |
| FR-CFG-03 | At startup, a missing required key, an unknown key, or an invalid value shall stop BuhTig with a message naming the key and the problem. The message shall not echo sensitive values. | Must |
| FR-CFG-04 | Sensitive values (the credentials in `database.url`, `github.client_secret`, and `security.encryption_key`) shall never appear in logs, pages, or responses. | Must |
| FR-CFG-05 | Where the operating system exposes file permissions, BuhTig shall log a warning at startup if the config file is readable by accounts other than the one running BuhTig. | Should |
| FR-CFG-06 | Changes to the file shall take effect on restart. Hot reloading is not required. | Must |
| FR-CFG-07 | Every optional key shall have the default given in Table 4-3, so a minimal file contains only the five required keys. | Must |
| FR-CFG-08 | BuhTig shall ship with a commented example file that lists every key and its default. | Should |

**Table 4-3. Configuration keys**

| Key | Required | Default | Purpose |
|---|---|---|---|
| `server.public_url` | Yes | — | External base URL (e.g., `https://buhtig.example.com`), used for the sign-in callback and links. |
| `server.listen` | No | `0.0.0.0:8080` | Address and port BuhTig listens on. |
| `database.url` | Yes | — | PostgreSQL connection string, including credentials (sensitive). |
| `database.max_connections` | No | `10` | Maximum number of open database connections. |
| `github.client_id` | Yes | — | Client ID of BuhTig's GitHub OAuth registration (A-04). |
| `github.client_secret` | Yes | — | Client secret of that registration (sensitive). |
| `github.proxy_url` | No | none | Outbound proxy for requests to GitHub, if the network requires one. |
| `security.encryption_key` | Yes | — | Random secret of at least 256 bits, used to encrypt stored GitHub credentials (sensitive; see DR-03). |
| `access.mode` | No | `public` | `public` or `private` (§4.7). |
| `access.allowed_users` | No | empty (anyone) | GitHub logins allowed to sign in (FR-AUTH-08). |
| `auth.session_idle_timeout` | No | `7d` | Session expiry after inactivity. |
| `auth.session_max_age` | No | `30d` | Absolute session lifetime. |
| `cache.ttl` | No | `15m` | How long cached GitHub data counts as fresh. |
| `cache.retention` | No | `30d` | When cached data is deleted. |
| `limits.org_repositories` | No | `1000` | Maximum number of repositories analyzed per organization. |
| `limits.visitor_fetches_per_hour` | No | `30` | Uncached dashboard loads per visitor per hour. |
| `ui.animations` | No | `true` | `false` turns off non-essential motion for everyone. |
| `sharing.embeds` | No | `true` | `false` turns off badges, and keeps cards from fetching (FR-SHARE-10). |
| `explore.hidden` | No | empty | Repositories, as `owner/repo`, and owners, whatever their case, that Explore neither lists nor picks (FR-EXPL-05). |
| `log.level` | No | `info` | `debug`, `info`, `warn`, or `error`. |

### 4.12 Persistence and auto-migration

| ID | Requirement | Priority |
|---|---|---|
| FR-DB-01 | All persistent state (users, sessions, credentials, cache, history, pins, and schema version) shall be stored in the one PostgreSQL database given in the config file. BuhTig shall keep no persistent state anywhere else, such as local files or other databases. | Must |
| FR-DB-02 | On every start, before accepting requests, BuhTig shall automatically bring the schema in line with the ORM data model. No manual step, separate tool, or separate job shall be needed. | Must |
| FR-DB-03 | Auto-migration shall be idempotent: starting a version whose schema is already up to date shall change nothing. | Must |
| FR-DB-04 | Auto-migration shall not destroy user data. It may add tables, columns, and indexes, but shall not drop or rename tables or columns holding users, credentials, history, or pins. Cache tables may be emptied and rebuilt. | Must |
| FR-DB-05 | If migration fails, BuhTig shall log the cause, exit with a non-zero status, and serve no requests. | Must |
| FR-DB-06 | If several BuhTig processes start against the same database, only one shall migrate at a time, and the others shall wait for it to finish. | Should |
| FR-DB-07 | BuhTig shall refuse to start, with a clear message, if its version is older than the schema in the database. Downgrades are not supported. | Should |
| FR-DB-08 | In-app housekeeping shall run at least hourly. It shall delete expired sessions, cache entries past retention (FR-DATA-12), and history beyond 20 entries per user. | Must |
| FR-DB-09 | If the database becomes unreachable while BuhTig is running, BuhTig shall show a friendly error page and report itself unhealthy (FR-OPS-01). It shall recover automatically, without a restart, when the database returns. | Must |
| FR-DB-10 | If the database given in the config file does not exist, BuhTig shall create it at startup, before migrating, owned by the configured role. If several BuhTig processes start at once, they shall create it once between them, and all shall start. If BuhTig cannot create it, it shall log why, exit with a non-zero status, and serve no requests. | Should |

### 4.13 Operations

| ID | Requirement | Priority |
|---|---|---|
| FR-OPS-01 | `/-/health` shall return HTTP 200 when BuhTig is running and the database is reachable, and HTTP 503 otherwise. It shall reveal no configuration or internal details. | Must |
| FR-OPS-02 | Given an empty or not yet created database (FR-DB-10) and a valid config file, BuhTig shall start and be fully usable with no further setup. | Must |
| FR-OPS-03 | Upgrading shall require only replacing the application and restarting it; the schema migrates automatically. | Must |
| FR-OPS-04 | At the level set by `log.level`, BuhTig shall log startup (version, access mode, migration result), errors, and one line per request (method, path, status, duration). Logs shall never contain credentials, session identifiers, or OAuth codes. | Must |
| FR-OPS-05 | On shutdown, BuhTig shall stop accepting requests and let in-flight ones finish, waiting up to 10 seconds. | Should |

### 4.14 Sharing

A summary card is an image of a dashboard's headline figures that people can post in chat tools and on social sites, or put in a README, where it keeps up to date. A dashboard's Highlights have one too, of their year, to post. A badge is a small image of one of a public repository's figures, or of its heartbeat, its recent commits per week as a line, that other sites and READMEs can show, linked to its dashboard, and keep up to date.

| ID | Requirement | Priority |
|---|---|---|
| FR-SHARE-01 | Each dashboard of a public resource shall have a summary card at `/-/card/{owner}/{repo}` or `/-/card/{org}`: of 1200 × 630 pixels, as a link preview's image, by default, and with `?layout=compact` 800 pixels wide, about a README's column, and as tall as what it shows. It shall be in the light theme by default, in another of BuhTig's themes with `?theme=`, such as `?theme=dark` (FR-SHARE-12), and in colors of the reader's own with `?bg=`, `?fg=` and `?accent=` (FR-SHARE-13), as SVG by default and as PNG with `?format=png`, for sites that take no SVG. `?show=` shall choose its figures (FR-SHARE-02), and `?animate=1` an entrance (FR-SHARE-11). A value that names nothing, such as a figure that the card has not, a theme that BuhTig has not, or an entrance in a PNG, shall get 400, and so shall colors that FR-SHARE-13 refuses. Other parameters shall be ignored, so that a link may carry one to have a cache fetch the card anew. A comparison of two public resources shall have a card too (FR-SHARE-15), and so shall a dashboard's Highlights (FR-SHARE-16), its latest recent milestone (FR-SHARE-17), and its personality (FR-SHARE-20). | Could |
| FR-SHARE-02 | A repository's card shall show BuhTig's wordmark, the repository's name and description, its stars, forks, open issues and open pull requests, its latest release, and its commits per week over the last 52 weeks as a sparkline. An organization's card shall show its name and description, its number of public repositories, their total stars and top language, and its 5 most-starred repositories. `?show=` shall choose some of those figures, as a list separated by commas, in any order: of a repository's, `stars`, `forks`, `issues`, `pulls`, `release` and `activity`; of an organization's, `repositories`, `stars`, `language` and `top`. A card shall leave out a figure that it cannot have (FR-SHARE-03), but not the resource itself, which it needs. | Could |
| FR-SHARE-03 | A card shall show what the shared cache holds (FR-DATA-04), and only of a resource that the shared cache holds, however old, so that asking for a card of any other costs GitHub nothing. It shall read only what the figures that it shows need. When any of that is older than `cache.ttl`, BuhTig shall fetch it again as for a badge, and cards and badges shall share those fetches (FR-SHARE-08), so that a card in a README keeps up to date whether or not anyone opens its dashboard. When BuhTig cannot fetch something, a card shall show what it has, however old, and its "As of" date shall be the day of the oldest of it. Those who fetch a card may keep it as they may a badge. A private resource, or one whose data only a PAT fetched, shall have no card, and in private mode there shall be none. With `sharing.embeds` off (FR-SHARE-10), a card shall show only what the shared cache holds younger than `cache.ttl`, as a link preview does (FR-NAV-06), and serving it shall never call GitHub. | Could |
| FR-SHARE-04 | BuhTig shall draw cards itself (CON-06), with fonts it embeds, so that a card looks the same wherever it is shown. Text from GitHub shall be escaped (NFR-SEC-03). Characters that the fonts cannot draw shall be left out rather than shown as boxes, and a description that would lose letters shall be left out whole. Drawing cards, in any layout, with any figures, shall not keep BuhTig from serving other requests (NFR-CAP-01): it shall draw 2 at once at most, and keep the last 64 that it drew in its themes, and apart from them the last 16 in colors of a reader's own, so that however many of those are asked for, they never push the others out (FR-SHARE-13). | Could |
| FR-SHARE-05 | A card shall say what it shows in text: as the title of its SVG, and as the alt text of a link preview's image and of the card in the Share dialog (NFR-UX-02). The title of a comparison's card shall give both sides' figures, and call neither better (FR-COMP-06). The title of a Highlights card shall give its figures and name no account (FR-SHARE-16). The title of a milestone card shall say the milestone and its day (FR-SHARE-17). The title of an archetype card shall say that it is for fun, give the archetype, its number, the figure it comes from, the others that hold and the scores with theirs, and name no account (FR-SHARE-20). | Could |
| FR-SHARE-06 | The dashboard header shall have a Share button. It shall open a dialog to copy the dashboard's link, with the view of the tab shown (FR-NAV-07), and, for a public resource, to see its card in any of BuhTig's themes, light or dark, or in colors of the user's own (FR-SHARE-14), and in either layout, and to copy it, where the browser allows, or download it as PNG or SVG, or, of the summary and Highlights cards, as a video or a GIF (FR-SHARE-21). A comparison's heading shall have one too, which shall share the comparison alike, and its card once both sides are public, large alone, and offer no badge (FR-SHARE-15). On a dashboard's Highlights, the dialog shall offer their card instead, in landscape or in portrait, and no badge (FR-SHARE-16). While a public dashboard has a recent milestone (FR-STRK-09), the dialog shall offer its milestone card too, to choose instead of the summary card, large alone (FR-SHARE-17). Once a public dashboard's personality is known (§4.22), but not on its Highlights, the dialog shall offer its archetype card too, to choose instead, in landscape or in portrait (FR-SHARE-20); of an organization, only while its figures are of its public repositories alone, all of them, as for its line (FR-SHARE-18). For a public resource, the dialog shall also offer to post its link with a line of text (FR-SHARE-18). | Could |
| FR-SHARE-07 | Each public repository shall have badges at `/-/badge/{owner}/{repo}/{metric}.svg`, of its stars (`stars`), its commits in the last 4 weeks (`commits`), its latest release's tag (`release`), its open pull requests (`pulls`), or its heartbeat (`heartbeat`, FR-SHARE-19). A badge shall show BuhTig's mark, what it shows, and the figure, or that the repository has made no release, or that the figure is not known yet; a heartbeat shows its line in place of what it shows. It shall be drawn as cards are (FR-SHARE-04), in colors that read on light and dark pages alike, with a contrast of 4.5:1 at least, and say what it shows in words as the title of its SVG (FR-SHARE-05). With `?theme=`, or `?bg=`, `?fg=` and `?accent=`, it shall instead be in that theme's colors, or the reader's own, as a card is (FR-SHARE-12, FR-SHARE-13): what it shows on the background, the figure on the accent, and an edge, so that it shows on a page of its background's color. A value that names nothing shall get 400; other parameters shall be ignored, as for a card. | Could |
| FR-SHARE-08 | A badge shall show what the shared cache holds (FR-DATA-04), and only of a repository that the shared cache holds, however old, so that asking for a badge of any other costs GitHub nothing. When a figure is older than `cache.ttl`, BuhTig shall fetch it again, at most once per figure per `cache.ttl`, however often the badge is shown and whether a badge or a card asks for it (FR-SHARE-03), as one fetch for concurrent requests (FR-DATA-08). An organization's repositories, which its card reads, count as one figure, of up to ⌈`limits.org_repositories` / 100⌉ requests. Those fetches shall be held back while visitors are (FR-DATA-11), but by no visitor's limit (FR-DATA-10), since an image proxy, such as GitHub's for READMEs, makes all of a badge's readers one visitor. When BuhTig cannot fetch a figure, a badge shall show the one it has, however old (FR-DATA-05). Those who fetch a badge may keep it for `cache.ttl` at most, and for a minute at most if it shows a figure that is not fresh, or none, and may show it for a day after that while they fetch it anew. A repository that the shared cache does not hold, a private one, or one whose data only a PAT fetched shall have no badge. | Could |
| FR-SHARE-09 | For a public resource, the Share dialog (FR-SHARE-06) shall show the code that shows its card on another site, in the layout and theme chosen, as Markdown, as HTML, or, in one of BuhTig's themes, as HTML that shows the card in its light or its dark version, as the reader's system is, with alt text and linked to the dashboard, or to the comparison, to copy. For a public repository, it shall also show its badge of a figure that the user chooses, in colors for any page or in the card's theme, and the code that shows it on another site, as Markdown or HTML, with alt text and linked to the dashboard, to copy. With `sharing.embeds` off, it shall offer neither code. It shall offer no code for a Highlights card, which is there only while the Highlights are fresh (FR-SHARE-16), nor for a milestone card, which is there only while the milestone is recent (FR-SHARE-17), nor for an archetype card, which is there only while what it reads is fresh (FR-SHARE-20). | Could |
| FR-SHARE-10 | `sharing.embeds` shall turn badges off, and keep cards from fetching (FR-SHARE-03), and in private mode there shall be neither. Cards and badges shall be the same for everyone: BuhTig shall read no session for them, set no cookie, and keep no record of who sees them but the request log (NFR-PRIV-01, NFR-PRIV-02). | Could |
| FR-SHARE-11 | With `?animate=1`, an SVG card shall come in once as it is shown: its numbers shall count up to their value (FR-ANIM-05), its sparkline shall draw in (FR-ANIM-06), and its other figures and its most-starred repositories shall fade in, 40 ms apart at most (FR-ANIM-08), all within 800 ms, by CSS inside the SVG, with no script. Its title shall say the final values (FR-SHARE-05). Where the reader's browser asks for reduced motion, or `ui.animations` is `false`, it shall be the still card (FR-ANIM-10). Its own Content Security Policy shall let only that CSS apply (NFR-SEC-06). | Could |
| FR-SHARE-12 | BuhTig shall have themes for cards and badges besides its light and dark ones: high contrast (`contrast`), muted (`muted`) and glass (`glass`), whose background shades from top to bottom, and each in a dark version too, as `contrast-dark`. Each shall be a data file in the repository, so that anyone may propose one in a pull request, of BuhTig's own design, neither copying nor named after another's look (CON-10). In each, the text, the muted text and the accent shall have a contrast of 4.5:1 at least with the background, wherever it shades to (NFR-UX-02), and no theme shall change what a card or a badge says, which never rests on color alone (NFR-UX-05). | Could |
| FR-SHARE-13 | `?bg=`, `?fg=` and `?accent=` shall give the background, the text and the accent of a card or a badge, each as six lowercase hexadecimal digits, such as `0d1117`, in place of those of the theme asked for, or of the light theme. A background or text of the reader's own shall be flat, with muted text and edges mixed from the two that keep the contrast of the muted text, and an accent shall also be the color of the card's chart. Colors written otherwise, or whose text or accent would have a contrast under 4.5:1 with their background, shall get 400 (NFR-UX-02). | Could |
| FR-SHARE-14 | The Share dialog (FR-SHARE-06) shall let the user choose colors of their own for the card, and for the badge in the card's theme: the background, the text and the accent, each with a picker and as hexadecimal digits, with a preview of the card as the server draws it, which follows once the user pauses. It shall not offer colors that FR-SHARE-13 refuses, and shall say why: which color is not one, or which has too little contrast with the background, and how much it has (NFR-UX-02). The browser shall keep the last colors chosen, and offer them again on any dashboard; BuhTig shall see them only in the URLs of the images drawn in them (NFR-PRIV-01). | Could |
| FR-SHARE-15 | A comparison of two public repositories or of two organizations (FR-COMP-01) shall have a summary card at `/-/card/-/compare/{owner}/{repo}...{owner}/{repo}` or `/-/card/-/compare/{org}...{org}`, of 1200 × 630 pixels, in any of BuhTig's themes or in colors of the reader's own, as SVG or PNG, as a dashboard's card is (FR-SHARE-01), but in no other layout, of no choice of figures, and with no entrance: `?layout=compact`, `?show=` and `?animate=1` shall get 400. It shall show BuhTig's wordmark, both names with "vs" between them, and the figures of both sides in pairs, with the difference between two counts, or that they are the same, without a sign: of repositories, their stars, forks, open issues, open pull requests, latest releases and commits in the last 52 weeks, and both commits per week over the last 52 weeks as lines on one scale; of organizations, their numbers of public repositories, their total stars and forks, and their top languages. It shall mark the first side by a solid line and the second by a dashed one (FR-COMP-03), and be neutral as the comparison is (FR-COMP-06). It shall read each side as that side's own card does, sharing its fetches (FR-SHARE-03), leave out a pair that either side cannot have, and its "As of" date shall be the day of the oldest of both. Like a dashboard's card, it shall show GitHub's names but keep its URL's, under which the shared cache holds the sides. There shall be none, at 404, when either side would have no card, as of a private repository or of a user's account, when both turn out to be one resource, and in private mode. | Could |
| FR-SHARE-16 | A dashboard's Highlights (FR-HIGH-01) shall have a summary card at `/-/card/{owner}/{repo}/pulse` or `/-/card/orgs/{org}/insights`, their tab's path under `/-/card`: of 1200 × 630 pixels, as a link preview's image, by default, and with `?layout=portrait` of 1080 × 1920 pixels, for a story. It shall come in any of BuhTig's themes or in colors of the reader's own, as SVG or PNG, as a dashboard's card does (FR-SHARE-01), but of no choice of figures and with no entrance: `?layout=compact`, `?show=` and `?animate=1` shall get 400, and so shall `?layout=portrait` of any other card but an archetype card (FR-SHARE-20). Each of its figures, and its commits per week, shall be in a group with an id, for the browser to bring in one at a time (FR-SHARE-21), but the card itself shall not move. It shall show BuhTig's wordmark, the resource's name, the period's dates, and what the tab shows of them, reckoned as the tab reckons it (FR-HIGH-02 to FR-HIGH-07). Of a repository, that is its commits and how many weeks had commits, its busiest week and day, its longest run of weeks with commits, its releases, its peak hour, which it shall say covers all its history in each committer's local time (FR-HIGH-05), and its commits per week. Of an organization, that is the commits of the repositories compared and how many were compared, of how many, its busiest week, the 5 repositories with the most commits and the 5 that grew the most, with both figures, and how many of its repositories were created in the period. It shall name no account, neither in what it shows nor in its title (FR-SHARE-05). It shall show only what the shared cache holds younger than `cache.ttl`, as a link preview does (FR-NAV-06), whatever `sharing.embeds` says, and serving it shall never call GitHub. It shall leave out a repository's releases and peak hour when they are not fresh. There shall be none, at 404, unless the repository and its commit activity are fresh, or the organization, its repositories and the commit activity of every repository compared (FR-HIGH-08), as they are once someone has opened the Highlights lately. Nor shall there be one of a private resource, of one whose data only a PAT fetched, or in private mode. Its "As of" date shall be the day of the oldest of what it shows. | Could |
| FR-SHARE-17 | A dashboard of a public resource with a recent milestone (FR-STRK-09) shall have a milestone card at `/-/card/-/milestone/{owner}/{repo}` or `/-/card/-/milestone/{org}`, of 1200 × 630 pixels, in any of BuhTig's themes or in colors of the reader's own, as SVG or PNG, as a dashboard's card is (FR-SHARE-01), but in no other layout, of no choice of figures, and with no entrance: `?layout=compact`, `?layout=portrait`, `?show=` and `?animate=1` shall get 400. It shall show BuhTig's wordmark, the resource's name, the milestone large, such as "10 years", "100th release", "1,000 stars" or "100 public repositories", what it is of below it, confetti of BuhTig's own that says nothing (FR-PLAY-05), and the milestone's day. Of the recent milestones, it shall celebrate the latest, and of those on one day, as the callouts order them. It shall read what the shared cache holds, however old, since a milestone carries its own day, whatever `sharing.embeds` says, and serving it shall never call GitHub. There shall be none, at 404, when the shared cache holds no recent milestone of the resource, as of one that no one opened or whose data only a PAT fetched, of a private resource, or in private mode. | Could |
| FR-SHARE-18 | For a public resource, the Share dialog (FR-SHARE-06) shall offer to post its link with a line that tells of the card offered: of a repository, its stars and its commits in the last 52 weeks, as "{name}: 1,234 stars, 567 commits in the last 52 weeks"; of an organization, its public repositories and their stars; on Highlights, their commits; of a milestone's card, the milestone as the dashboard calls it out (FR-STRK-07); of an archetype card, the archetype and the figure it comes from, as "{name} is The Machine: commits in 50 of the last 52 weeks" (FR-SHARE-20); and of a comparison, both names and what it compares, calling neither better (FR-COMP-06). A line shall tell only what the dashboard has loaded, and only public figures: of an organization whose figures may count private or internal repositories, as a token user's do (FR-ORG-09), or only those pushed to last (FR-ORG-08), it shall tell its name alone. A line shall leave out what has not loaded, and ask GitHub for nothing until the dialog opens. Lines shall be kept apart from logic so that they can be translated (NFR-UX-07), and names from GitHub in them shall be plain text. The dialog shall show the line and the link, to copy as one; plain links that open X's, Bluesky's and LinkedIn's composers with them, LinkedIn's with the link alone, which shows its link preview (FR-NAV-06), and which load nothing from those sites until followed (NFR-SEC-06, NFR-PRIV-01); and, where the browser has a system share sheet, a button that opens it with the line, the link and the card as a PNG, where the browser shares files. A private resource's Share shall offer its link alone. The dialog shall fit a screen 360 pixels wide, its actions in view while its body scrolls. | Could |
| FR-SHARE-19 | A public repository's heartbeat (FR-SHARE-07) shall draw its commits per week of the last 12 weeks as a line, beside BuhTig's mark: its busiest week at the top, and a week of none at the bottom. Its figure shall be its commits in the last 4 weeks, as "37 commits, 4 weeks". It shall read them from the commit activity that the shared cache holds (FR-SHARE-08). For a repository with no commits in those 12 weeks, or an archived one, the line shall lie flat, and the figure shall say "no commits, 12 weeks" or "archived". For one whose commit activity BuhTig does not have yet, the line shall be dotted, and the figure shall say "unknown". Its title shall give its figures in words, with the week that had the most commits, the latest of them if more than one did, as "owner/repo has had 37 commits in the last 4 weeks, and 120 in the last 12, most in the week of 1 Nov 2026" (FR-SHARE-05), so that the line is never the only way it shows them (NFR-UX-05). Its line shall have a contrast of 4.5:1 at least with what it is on: in BuhTig's colors, the color of a badge's text; in a theme's or the reader's own, the accent. A line that is not flat shall beat, by CSS inside the SVG, with no script: a gap shall sweep along it from start to end a few times, all within 5 seconds, since what moves of itself in a README cannot be paused (NFR-UX-02), after which the line rests, whole. Where the reader's browser asks for reduced motion, or `ui.animations` is `false`, it shall be still (FR-ANIM-10). Its own Content Security Policy shall let only that CSS apply (NFR-SEC-06). | Could |
| FR-SHARE-20 | A dashboard of a public resource shall have an archetype card at `/-/card/-/archetype/{owner}/{repo}` or `/-/card/-/archetype/{org}`, of its personality (§4.22), to collect and to post: of 1200 × 630 pixels by default, and with `?layout=portrait` of 1080 × 1920 pixels, for a story, in any of BuhTig's themes or in colors of the reader's own, as SVG or PNG, as a dashboard's card is (FR-SHARE-01), but of no choice of figures and with no entrance: `?layout=compact`, `?show=` and `?animate=1` shall get 400. It shall show BuhTig's wordmark, "Personality", the resource's name, its archetype's emblem, the archetype in the accent with its number in the set, such as "No. 7 of 11", the figure it comes from, the other archetypes that hold, the scores as bars, each with its percent and its figure in text (NFR-UX-05), and "For fun, not a measure of quality". It shall tell the personality by the rules that the dashboard tells it by, from what the shared cache holds younger than `cache.ttl`, as the dashboard read it, so that the two agree, whatever `sharing.embeds` says, and serving it shall never call GitHub. A rule shall not hold of a part that is not fresh, such as a punch card that no one's Highlights fetched lately (FR-ARCH-05). There shall be none, at 404, unless the repository and its commit activity are fresh, or the organization and its repositories, as they are once someone has opened the dashboard lately; nor of a private resource, of one whose data only a PAT fetched, or in private mode. Its "As of" date shall be the day of the oldest of what it reads. | Could |
| FR-SHARE-21 | For a public resource, the Share dialog (FR-SHARE-06) shall offer its summary card, or on its Highlights their card, in the theme, colors and layout chosen, for download as a video and as a GIF that come in: a summary card as with `?animate=1` (FR-SHARE-11), a Highlights card one figure at a time, its commits per week last. Each shall be of the card's size and hold its end for 3 seconds. They shall be drawn in the browser from the card's SVG, which the server draws as it does any other, and sent to no server, as Roast or toast's image is (FR-ROAST-09). The video shall be MP4 where the browser records it, else WebM, as its button says. Where motion is not welcome, they shall be made out of sight, the dialog's card still; elsewhere, a video shall be recorded in the card's place, for the user to watch (FR-ANIM-10). Making them shall never hold up input (FR-ANIM-11), and a video shall stop, and say so, if the page is hidden, since a hidden page draws nothing. The GIF loops; no code to show either on another site is offered, since what moves of itself there cannot be paused (FR-SHARE-19). Neither shall be offered with `ui.animations` `false`, nor of a comparison's, a milestone's or an archetype's card. Their code shall load only when asked for, apart from the home page's (NFR-PERF-02), and from BuhTig's origin (NFR-SEC-06). | Could |
| FR-SHARE-22 | A Developer DNA (§4.24) shall have a card, drawn by the server: BuhTig's wordmark, "Developer DNA", the user's login, the archetype's emblem, the archetype in the accent with its number in the set, such as "No. 6 of 13", "For fun, not an assessment of skill", the figure it comes from, the other archetypes that hold, the scores as bars, each with its percent and its figure in text (NFR-UX-05), "Includes private contributions" when it does, "As of" its day, and "Make your own: {host}/-/me/dna". It shall name no repository, and no account but the user's own. It shall be in a frame of Table 4-12 and one of BuhTig's themes (FR-SHARE-12), not in colors of the reader's own, of 1200 × 630 pixels, or of 750 × 1050 pixels as a trading card with `?layout=card`, as SVG or PNG. When its user shares it (FR-DNA-08), the server shall keep what it shows, as the server tells it then from the user's own cache, never as the browser sends it, with its frame and theme, at `/-/dna/{id}`, an id of 128 random bits, until they stop sharing it or delete their data (DR-04); sharing again shall keep the id. Anyone with the link shall see that page, with the card at `/-/card/-/dna/{id}`, which takes only `?format=png` and `?layout=card`, any other parameter getting 400, its alt text (FR-SHARE-05), "For fun, not an assessment of skill", and "Make your own Developer DNA", which leads to `/-/me/dna`. Its link preview shall show the card, titled "Developer DNA of {login}" (FR-NAV-06). The page, its data at `/-/api/dna/{id}` and the image shall ask search engines not to index them, and the image may be cached for 5 minutes at most, so that stopping sharing takes effect soon. Serving them shall never call GitHub. An unknown id, a card no longer shared, and any in private mode shall be 404. Neither embed code nor a video or GIF shall be offered of it. | Could |
| FR-SHARE-23 | A profile (§4.25) shall have a card, drawn by the server, laid out as a dashboard's summary card is (FR-SHARE-01): BuhTig's wordmark, "Profile", the user's login, the 52 weeks it is of, five figures, each beside its icon and in words (NFR-UX-05): contributions, the longest streak, pull requests, reviews, and public repositories contributed to; their contributions per week as a line; "As of" its day; and where the profile is published. It shall name no repository and no account but the user's own, and tell only of public activity. It shall be in one of BuhTig's themes (FR-SHARE-12), not in colors of the reader's own, of 1200 × 630 pixels, as SVG or PNG. The page `/-/me` shall show it, drawn for its user alone at `/-/api/me/profile/card`, of their public activity whatever the page counts, with its alt text (FR-SHARE-05), and offer it for download. Once they publish their profile (FR-PROF-09), it shall be at `/-/card/-/u/{login}`, drawn from what the server keeps, never from GitHub, which takes only `?theme` and `?format`, any other parameter getting 400, and the published page's link preview shall show it, titled "{login}'s year on GitHub", with its figures in words as its description (FR-NAV-06). The image shall ask search engines not to index it, and may be cached for 5 minutes at most, so that unpublishing takes effect soon. Of a profile not published, and of any in private mode, it shall be 404. Neither embed code nor a video or GIF shall be offered of it. | Could |

### 4.15 Highlights

Highlights are bite-sized figures of a repository's or an organization's last 52 weeks, laid out so that a team can take a screenshot of them and share it, or share their summary card (FR-SHARE-16). The last 52 weeks are those of GitHub's statistics (FR-REPO-03), each from a Sunday at midnight UTC, not a calendar year. Their year in review tells them as a story, one figure at a time, to step through or play, and to share slide by slide (FR-HIGH-10 to FR-HIGH-15).

| ID | Requirement | Priority |
|---|---|---|
| FR-HIGH-01 | Each dashboard shall have a Highlights tab, a repository's at `/{owner}/{repo}/pulse` and an organization's at `/orgs/{org}/insights`, the paths of GitHub's own summaries of a period. It shall be one framed panel, headed by the resource's name and the period's dates and footed by BuhTig's name and the dashboard's address, so that a screenshot of it says what it shows and where it is from. | Could |
| FR-HIGH-02 | A repository's Highlights shall show, over the weeks of its commit-activity chart: its commits, how many weeks had commits, its busiest week, its commits on each day of the week, as GitHub counts them, with the busiest day, and its longest run of weeks in a row with commits. Of weeks or runs with as many commits, they shall show the latest, and of days the first from Sunday. | Could |
| FR-HIGH-03 | A repository's Highlights shall name the 5 GitHub accounts with the most commits in the period, from GitHub's statistics of its contributors, and say how many authors made how many commits. They shall say that GitHub counts no merges there, and, when GitHub lists 100 authors, that it lists only the 100 with the most commits of all time. When GitHub will not count a repository's commits by author, they shall say so. BuhTig shall keep only the period's weeks of those statistics (NFR-CAP-01). | Could |
| FR-HIGH-04 | A repository's Highlights shall count the releases published in the period, drafts left out, with how many were prereleases and the latest that was not, from one page of 100 releases, which the releases widget reads too (FR-REPO-08). When the oldest of the 100 is in the period, they shall say that there may be more. | Could |
| FR-HIGH-05 | A repository's Highlights shall show when its commits were made, by day of the week and hour of the day, from GitHub's punch card, with the peak hour. They shall say that this covers all the repository's history, in each committer's local time, as GitHub counts it. The chart shall show each hour's commits by the size of a dot, not by color (NFR-UX-05). When GitHub will not count them, they shall say so. | Could |
| FR-HIGH-06 | An organization's Highlights shall compare at most 25 of the repositories that its dashboard reads (FR-ORG-08): of those pushed to in the period that are neither archived nor forks, which mirror others' commits, those with the most stars, and of those with as many the latest pushed to. They shall say how many were compared, of how many. | Could |
| FR-HIGH-07 | An organization's Highlights shall show the commits of the repositories compared, by week and in all, with the busiest week and how many had commits; the 5 with the most commits; the 5 whose commits grew the most from the period's first 26 weeks to its last 26, with both figures; and how many of all its repositories were created in the period, with the 3 most starred of those. | Could |
| FR-HIGH-08 | Each part of Highlights shall be a widget of its own (FR-REPO-09), loaded only once the tab is opened. A repository's shall ask GitHub for two more statistics per `cache.ttl`, of its contributors and its punch card, which GitHub may still be computing (FR-REPO-10). An organization's shall read each compared repository's commit activity as the repository's dashboard and the organization's sparklines do, from the same cache (FR-ORG-03): at most 25 requests per `cache.ttl`, which count as one load of the organization's dashboard (FR-DATA-10). While GitHub is still computing any of them, the widget shall wait for all. What a PAT fetched shall stay in its user's private cache (FR-DATA-04). The sum of a repository's Highlights, of its commits, weeks and releases (FR-HIGH-02 to FR-HIGH-04), shall read only its commit activity and the releases that its releases widget lists (FR-REPO-08), so that its Overview may read it for its personality, asking GitHub for nothing more (FR-ARCH-05). | Could |
| FR-HIGH-09 | Highlights shall follow the light or dark theme (UI-07), give each chart a text alternative (NFR-UX-04), and move as the rest of the dashboard does (§4.10). They are laid out to be screenshot, and have a summary card, which their link previews show (FR-SHARE-16). | Could |
| FR-HIGH-10 | Each dashboard's Highlights shall be told as a story, their year in review, at their tab's path followed by `/review`: `/{owner}/{repo}/pulse/review` and `/orgs/{org}/insights/review`, and the demo's under `/-/demo` (FR-DEMO-02). It shall fill the page with slides, without the dashboard's header or tabs: a cover; one figure of the Highlights each, with a line or two of what it says; and last the whole Highlights panel, as their tab shows it. The Highlights tab shall offer it with "Play the year in review" above the panel, so that screenshots of the panel stay as they were (FR-HIGH-01). Its Close shall lead back to the Highlights, with focus on that link. | Could |
| FR-HIGH-11 | A repository's slides shall tell its commits and how many weeks had commits, its busiest week and its busiest day, its longest run of weeks with commits, how many authors made how many commits, its releases, and its peak hour, which covers all its history (FR-HIGH-05). An organization's shall tell the commits of the repositories compared, of how many, its busiest week, the repository with the most commits, the one that grew the most, and how many repositories it created, with the most starred. A slide whose figure is not known, or is none, shall be left out, but for the commits, which say so. No slide shall name an account: the authors' says how many there were, not who. The cover shall show the resource's name and call the story "2026 in review", say, only when at most 3 of the 364 days of the 52 weeks, counted in UTC, fall outside that year; otherwise "Year in review", with the period's dates as Highlights give them. | Could |
| FR-HIGH-12 | The slides shall move with Previous and Next, a button for each slide, ← and →, Home and End, a tap on a slide's left third to go back or elsewhere to go on, and a swipe; Esc shall close the story, but not while focus is in the closing panel, whose charts take keys of their own (NFR-UX-03). Nothing shall move of itself until Play is pressed, which shall come first in the focus order. Then each slide shall show for 6 seconds, until the last, until Pause is pressed, or until the page is hidden, after which it shall stay paused (WCAG 2.2.2). A slide moved to shall get its 6 seconds again, and Play on the last shall start over. Nothing of it shall be stored. Each figure shall be text, and assistive technology shall be told each slide as it shows while the story does not play, but not the whole closing panel (NFR-UX-02). The story shall be a carousel to assistive technology, never a modal dialog, so that BuhTig's keys still work (§4.21). Where motion is not welcome, slides shall change at once, and their progress shall not fill (FR-ANIM-10). | Could |
| FR-HIGH-13 | Each slide shall be offered for download as a PNG of 1080 × 1920 pixels, a story's, drawn in the browser once the slide has shown for a moment and sent to no server, as Roast or toast's image is (FR-ROAST-09). It shall be in the page's light or dark theme (UI-07), and show BuhTig's wordmark, "Year in review", the resource's name, the slide's figure with what it is of and what it says, the period, which slide it is of how many, and the story's address without its scheme, so that it shows where it is from. The closing slide's image shall sum up the figures, a row each. No image shall name an account, and names from GitHub shall be drawn as text (NFR-SEC-03). | Could |
| FR-HIGH-14 | A year in review shall ask for nothing that its Highlights tab does not (FR-HIGH-08), and opened from that tab, for nothing again. It shall wait until every part that it tells has loaded or failed, through GitHub's computing (FR-REPO-10), so that its slides do not change as it is told. If the Highlights fail, it shall say why, as their widgets do (NFR-UX-06), with "Try again" and a way back; a part that fails beside them shall only leave its slides out. | Could |
| FR-HIGH-15 | In December, by the browser's date, the visitor's home page shall offer the year in review of the repository opened on it last, or else of the demo's organization, and the signed-in home page those of up to 3 of the user's dashboards, pins first, or else of the repositories opened lately, or else of the demo's organization, to everyone; neither shall offer any while it does not know which yet. A year in review's code shall load apart from the home page's (NFR-PERF-02), and its page shall have the server preload it (NFR-PERF-03). | Could |

### 4.16 Comparison

A comparison shows two repositories, or two organizations, side by side, so that people can talk them over. It shows how they differ, never which is better.

| ID | Requirement | Priority |
|---|---|---|
| FR-COMP-01 | Two repositories shall be compared at `/-/compare/{owner}/{repo}...{owner}/{repo}`, and two organizations at `/-/compare/{org}...{org}`, after GitHub's own `base...head`: a stable, shareable URL. A repository shall not be compared with an organization, nor a resource with itself: such a path is not found. Once GitHub has spelled both names, the URL shall use its spelling (FR-NAV-04) and follow a repository that was renamed or transferred (FR-NAV-05). | Could |
| FR-COMP-02 | Each dashboard's header shall have a Compare button. It shall open a dialog with the search input (Table 4-1, FR-SRCH-09), which asks for a second resource of the same kind and says why it takes no other: one of the other kind, or the dashboard's own. It shall then open the comparison of the dashboard's resource with that one, in that order. | Could |
| FR-COMP-03 | Each side shall show its resource's avatar and name, linking to its dashboard, a repository's visibility, and when its data was fetched (FR-DATA-06), with the notices that its dashboard would show (FR-DATA-05, FR-PAT-08). The first side shall be marked by a solid line and the second by a dashed one, wherever the page shows them, its charts included (NFR-UX-05). | Could |
| FR-COMP-04 | A comparison of repositories shall show their stars, forks, watchers, open issues, open pull requests and latest releases in pairs (FR-REPO-02), both commit activities over the last 52 weeks on one chart, on one scale (FR-REPO-03), and each one's languages (FR-REPO-04), each language in the same color on both sides. | Could |
| FR-COMP-05 | A comparison of organizations shall show their numbers of repositories, total stars, total forks and top languages in pairs, each computed as on its dashboard (FR-ORG-02, FR-ORG-08, FR-ORG-09), and both organizations' repositories by last push on one chart (FR-ORG-06), as shares of each one's repositories, with their numbers. | Could |
| FR-COMP-06 | A comparison shall be neutral. It shall give both figures of each pair and the difference between them, and shall not call either side better, a winner or a leader, in words, icons, or colors. | Could |
| FR-COMP-07 | Each side shall follow §4.7 on its own, with the viewer's own credentials. A side that the viewer cannot see shall show "Not found or private", tailored to the viewer (FR-ACC-05), and reveal nothing about it, and a side that cannot be loaded shall say why (FR-DATA-05, FR-DATA-10). Pairs and charts shall be shown only once both sides are. | Could |
| FR-COMP-08 | A comparison shall read each side as its dashboard's overview does, from the same cache, so that for a visitor it counts as one load of each side's dashboard, and as none for a side served from cache (FR-DATA-10). It shall not be recorded in a signed-in user's history (FR-PERS-01). | Could |
| FR-COMP-09 | A comparison of two resources whose dashboards have link previews (FR-NAV-06) shall have one too, with both names, a neutral line on what it shows, and the comparison's summary card as its image (FR-SHARE-15). Otherwise it shall have none, and in private mode there shall be none. | Could |
| FR-COMP-10 | The two sides shall sit side by side, and one above the other below 1012 px (UI-05). Each chart shall have a text alternative that gives both sides' figures (NFR-UX-04), and the figures shall count up and the charts animate in as on dashboards (§4.10). | Could |

### 4.17 Streaks and milestones

Dashboards call out streaks, records and milestones from what they already read, so that they cost GitHub no request. A streak is a run of weeks in a row with commits, of those of the commit-activity chart (FR-REPO-03): each from a Sunday at midnight UTC, a week apart. Commit activity counts the default branch alone, so they are said to be weeks with commits, not active weeks. A milestone is an anniversary, a milestone release, or a round number that a figure passed; while it is recent, a dashboard calls it out, and its card celebrates it (FR-SHARE-17).

| ID | Requirement | Priority |
|---|---|---|
| FR-STRK-01 | The commit-activity widget shall call out the current streak, of at least 4 weeks, that its weeks end with, through this week or last. The week in progress shall not end a streak until it is over. Weeks that end before last week leave the current streak unknown, and an archived repository has none, since it cannot go on. A streak that starts with the first of the 52 weeks may be longer, and shall say so, as "52+ weeks". A streak that is the longest of the 52 weeks shall say so. | Could |
| FR-STRK-02 | The commit-activity widget shall call out the busiest week of the 52, as Highlights name it (FR-HIGH-02), when it is a record that is news: no other week had as many commits, it is the week in progress or one of the 3 before, and at least 8 weeks before it had commits. | Could |
| FR-STRK-03 | On the Activity tab, the commit-activity widget shall also call out the longest streak of the 52 weeks, of at least 4, with the days its first and last weeks start on, as Highlights tell it (FR-HIGH-02), unless it is the current streak. The overview shall not. | Could |
| FR-STRK-04 | The releases widget and the overview's latest release shall mark a release that is a milestone by its place among the repository's releases, oldest first, drafts left out, such as "100th release": the 10th, 25th or 50th, or as many times 10, 100 and so on (FR-REPO-08). The server shall tell each release's place from the count of releases and the page of 100 that it reads (FR-HIGH-04). Past 100 releases, drafts beyond that page are not seen. | Could |
| FR-STRK-05 | Once a row of an organization's repository list has loaded its commit activity (FR-ORG-03), the row shall mark a repository on a current streak of at least 4 weeks, as FR-STRK-01 tells it, over all the weeks read, not only those its sparkline shows, such as "12-week streak". | Could |
| FR-STRK-06 | Callouts and marks shall be text, never color or an icon alone (NFR-UX-05), and read by assistive technology in full (NFR-UX-02). They shall show only once their widget's data does: not while it loads, while GitHub is still computing it (FR-REPO-10), or for a repository without commits (FR-REPO-11). The callouts shall stay while a chart's table shows (NFR-UX-04), and fade in as the chart animates (§4.10). The callouts of milestones (FR-STRK-07 to FR-STRK-09) shall show all at once, once all that tells them has loaded or failed. | Could |
| FR-STRK-07 | A dashboard shall call out its repository's or organization's anniversary: each whole year from the first after GitHub says it was created, on the month and day of that date in UTC, and on 1 March in years without a 29 February. It shall say "10 years old today" on the day, "10 years old this week" in the 6 days after, and then "Turned 10 on Dec 3", while the anniversary is recent (FR-STRK-09). | Could |
| FR-STRK-08 | A dashboard shall call out a round number that a figure passed: 1 or 5 times a power of 10, such as 100, 500 or 1,000, from 100 for a repository's stars and forks and an organization's total stars, and from 10 for a repository's contributors and an organization's repositories, such as "Passed 1,000 stars on Dec 2". GitHub does not date these figures, so the server shall keep with each cache entry, in its scope, the highest round number that each of its figures passed and when a fetch first saw it so: a fetch that finds a figure at or past a round number that the entry's last data had below, and higher than the one kept. A first fetch shall keep none, so that a large repository opened for the first time celebrates nothing, and a figure that falls back and passes the same round number again shall not be celebrated twice. Contributors listed, and an organization's repositories and their stars, shall count only when the list is not cut short (FR-ORG-08). A conditional request that GitHub answers with "not modified" shall keep what was kept (FR-DATA-09). Keeping it shall cost GitHub no request. | Could |
| FR-STRK-09 | A milestone shall be recent for 30 days from its day on: an anniversary's, a release's publication, or the day a fetch first saw a figure past a round number. A release that is a milestone (FR-STRK-04), of those that the releases widget lists (FR-REPO-08), shall be called out while it is recent, such as "100th release, v3.0.0, published on Dec 1". The callouts of recent milestones shall show below the stat cards of the Overview of a repository or an organization, the latest first, and of those on one day, an anniversary, then a release, then repositories, stars, forks and contributors. They shall come from what the dashboard loads whatever its tab: its header, stat cards, contributors and releases. | Could |

### 4.18 Surprises and seasonal touches

"Surprise me" (FR-SRCH-10) takes visitors somewhere they did not think to look. Small touches come with it: a line about each surprise, and a decorated wordmark on a few days of the year. They stay small and out of the way, so that BuhTig stays as plain as UI-01 asks.

| ID | Requirement | Priority |
|---|---|---|
| FR-PLAY-01 | The touches of this section (FR-PLAY-03 to FR-PLAY-05) and Roast or toast (§4.19) shall need no mode or setting to turn them on: BuhTig shall offer them to everyone, and keep nothing in the browser for them but Roast or toast's own choice (FR-ROAST-01). | Could |
| FR-PLAY-02 | "Surprise me" shall pick only what the shared cache holds as public (FR-DATA-04), however old: repositories and organizations whose dashboards someone opened, read whole, each once whatever case it was opened in, and named as GitHub names it (FR-NAV-04). Picking shall not call GitHub, nor count towards a visitor's limit (FR-DATA-10). | Could |
| FR-PLAY-03 | Once the dashboard that "Surprise me" opened is shown, a toast shall say one line about its resource, for 6 seconds, which assistive technology announces (NFR-UX-02). The line shall come from the shared cache alone, however old, without calling GitHub. Of a repository, it shall tell the first that holds: that 30% or more of its commits were made from 22:00 to 06:00, from its punch card (FR-HIGH-05), if cached, in each committer's local time, as GitHub counts it; that 40% or more of the commits of its commit activity (FR-REPO-03) were made on Saturdays and Sundays, or 30% or more on one day of the week, as GitHub counts days; or else its busiest week (FR-HIGH-02). A share shall be told only of 20 commits or more. Of an organization, it shall tell the primary language of half or more of its repositories, of 4 or more, as its dashboard read them, unless they are more than it reads (FR-ORG-08). With nothing to tell, or once the dashboard has been left, nothing shall show. | Could |
| FR-PLAY-04 | By the browser's date, the wordmark on the visitor's home page shall wear a decoration on the turn of the year, from 31 December to 2 January; on BuhTig's anniversary, 20 October, from 2027; and on Programmers' Day, the 256th day of the year. On those days, the signed-in home page shall show a small mark beside the header's wordmark. Other pages shall not, but for a dashboard on the day its repository or organization turns a whole number of years old, in UTC (FR-STRK-07), whose avatar shall wear a party hat, as the wordmark does on BuhTig's anniversary. | Could |
| FR-PLAY-05 | Decorations shall be BuhTig's own art (CON-10), drawn without assets from other origins (NFR-SEC-06). They shall be hidden from assistive technology, let the pointer through, take no room of their own (NFR-PERF-05), and never hide or crowd the primary action (UI-01). They may come in with an entrance of at most 800 ms, only where motion is welcome (FR-ANIM-10), and shall never block input (FR-ANIM-11). | Could |
| FR-PLAY-06 | "Surprise me" and the decorations shall load apart from the rest of the home page, which shall keep to its transfer budget (NFR-PERF-02). | Could |

### 4.19 Roast or toast

Roast or toast sums up a repository or an organization in a few lighthearted lines, from the figures its dashboard reads anyway: praise first, and a gentle roast for those who ask for one. Its lines are written ahead and chosen by rules, never made up by a service, and each names the figure it comes from. It is off unless turned on, so that it stays out of serious work. Its lines are shared only by choice: a viewer may share them as a link that opens them, or as an image drawn in the browser, and nothing else shows them.

| ID | Requirement | Priority |
|---|---|---|
| FR-ROAST-01 | The head of a repository's or an organization's dashboard shall offer a "Roast or toast" toggle on its Overview tab, off unless the user turns it on. Once it is on, a box atop the Overview shall tell up to 3 lines about the resource. The browser shall keep the choice, which BuhTig never sees (NFR-PRIV-01). Other tabs, Highlights (§4.15) and comparisons (§4.16) shall offer none of it. | Could |
| FR-ROAST-02 | Once turned on, Roast or toast shall start with Toast, lines of praise. Its box shall offer Roast, lines that tease, as a further choice, which the browser shall keep too. Turning it off shall forget the choice, so that it starts with Toast again. | Could |
| FR-ROAST-03 | The lines shall be the first 3 of their tone in Table 4-4 that hold, in its order, chosen by these rules alone, so that the same figures on the same day give the same lines. Each shall name the figure it comes from, so that it can be checked. When none holds, the box shall say one line that names no figure. For a repository's commits by day of the week, the server shall total what GitHub counted by day in its commit activity (FR-REPO-03), as GitHub counts days. | Could |
| FR-ROAST-04 | Lines shall tell of the project, never of a person: none shall name or single out an account, and when commits were made shall be told as the project's rhythm, never as anyone's habits or hours. Names from GitHub in a line, such as a language, shall be escaped (NFR-SEC-03), and each line shall be kept apart from logic so that it can be translated (NFR-UX-07). Lines shall be made in the browser, and BuhTig shall send them to no one, so that no service but GitHub sees what a dashboard shows; only the viewer may share them (FR-ROAST-07). | Could |
| FR-ROAST-05 | Lines shall come only from what the Overview reads anyway: of a repository, its head, stat cards, issues and pull requests, releases and commit activity (FR-REPO-01 to FR-REPO-03, FR-REPO-06, FR-REPO-08); of an organization, its stat cards, repositories and last pushes (FR-ORG-02, FR-ORG-03, FR-ORG-06). Roast or toast shall ask GitHub for nothing more. A rule shall not hold of a part that failed or that GitHub turned off, such as issues. The box shall show a skeleton until every part has loaded or failed, also while GitHub is still computing one (FR-REPO-10), so that its lines do not change as parts come in. Once all have failed, it shall show nothing. Of an organization with more repositories than BuhTig reads, it shall tell no shares (FR-ORG-08). | Could |
| FR-ROAST-06 | Lines shall be text, never color or an icon alone (NFR-UX-05), and a new tone's lines shall be announced to assistive technology (NFR-UX-02). They shall fade in as the box enters, only where motion is welcome (§4.10). Summary cards, link previews and badges (§4.14), which the server draws, shall never show them, even of a link that shares them (FR-ROAST-08). | Could |
| FR-ROAST-07 | Once its lines are known, the box shall offer Share, but not on sample data (FR-DEMO-05). Share shall open a dialog to copy a link to the Overview with the tone shown (FR-ROAST-08); to copy, where the browser allows, or download as PNG an image of the lines shown (FR-ROAST-09); and to copy the image's alt text. The dialog shall say that whoever opens the link gets the lines that the figures give then, which may differ from the image's. | Could |
| FR-ROAST-08 | A link to a dashboard's Overview with `?tone=toast` or `?tone=roast`, such as `/{owner}/{repo}?tone=roast`, shall show the box in that tone, whether or not Roast or toast is on, and the browser shall keep nothing of it (NFR-PRIV-01). Choosing the other tone in the box shall change `tone` in the URL alone, in place of the page's entry in the history; Close shall take it out of the URL, and the box with it; and the head's toggle shall be on while the box shows, and off take `tone` out of the URL too. Other values, and other tabs, shall show nothing of it. Its link preview shall be its dashboard's (FR-NAV-06). | Could |
| FR-ROAST-09 | The image shall be drawn in the browser from the lines shown, and sent to no server. It shall be of 1200 × 630 pixels, in the page's light or dark theme (UI-07), and show BuhTig's wordmark, the tone in words (NFR-UX-05), the resource's name, the lines, the day they were told, and the dashboard's address without its scheme, such as `buhtig.example/owner/repo`, so that it shows where it is from. Its alt text shall say all of that (NFR-UX-02), and names from GitHub shall be drawn as text (NFR-SEC-03). The dialog shall show the image as drawn, with that alt text. | Could |

**Table 4-4. Roast or toast lines**

A share is of the figures named, and a year is 365 days. Where the table says "of 4 or more", or "of 20 or more", the share is told only of that many.

| Tone | Of | Holds when | Says, for example |
|---|---|---|---|
| Toast | Repository | 80% or more of its issues are closed, of 20 or more. | Closes what it opens: 92% of its issues are closed, 1,204 of 1,310. |
| Toast | Repository | 70% or more of its closed pull requests were merged, of 20 or more. | Says yes to help: 81% of its closed pull requests were merged, 340 of 420. |
| Toast | Repository | Its latest releases (FR-REPO-08), 3 or more and all dated, came 31 days apart or less on average, the latest within 62 days. | Ships often: its 5 latest releases came about 3 weeks apart. |
| Toast | Repository | Its current streak (FR-STRK-01) is 12 weeks or more. | On a roll: commits 12 weeks in a row. |
| Toast | Repository | 95% or more of its commits of the 52 weeks were made Monday to Friday, of 20 or more. | A weekday rhythm: 97% of its commits in the last 52 weeks landed Monday to Friday. |
| Toast | Repository | It has 1,000 stars or more. | Well starred: 12,400 stars. |
| Toast | Repository | 40 or more of the 52 weeks had commits. | Steady: commits in 46 of the last 52 weeks. |
| Toast | Repository | It has made 25 releases or more in all (FR-REPO-08). | A seasoned shipper: 120 releases. |
| Toast | Repository | It is not archived, was created 5 years ago or more, and was pushed to in the last 30 days. | Still going: created 9 years ago, and pushed to in the last 30 days. |
| Roast | Repository | More of its issues are open than closed, of 20 or more. | The backlog is winning: 412 issues open, 380 closed. |
| Roast | Repository | 30% or less of its closed pull requests were merged, of 20 or more. | Tough crowd: 22.1% of its closed pull requests were merged, 31 of 140. |
| Roast | Repository | Its latest release is a year old or more, and it was pushed to 30 days or more after that release. | Release pending? Its latest release came out 2 years ago, and it has been pushed to since. |
| Roast | Repository | 40% or more of its commits of the 52 weeks were made on Saturdays and Sundays, of 20 or more, as in FR-PLAY-03. | Weekend project? 62% of its commits in the last 52 weeks landed on a Saturday or a Sunday. |
| Roast | Repository | It is not archived, and was last pushed to a year ago or more. | Resting, not retired? It was last pushed to 3 years ago. |
| Roast | Repository | It has more forks than stars, of 10 forks or more. | More forks than stars: 120 forks, 85 stars. |
| Roast | Repository | More of its pull requests are open than merged, of 20 or more. | Pull requests are piling up: 45 open, 30 merged. |
| Roast | Repository | It has made no release, and has 100 commits or more in the 52 weeks. | No release yet? 340 commits in the last 52 weeks, and not one release. |
| Roast | Repository | It was created a year ago or more, is not archived, and had commits in 1 to 4 of the 52 weeks. | A quiet year: commits in only 3 of the last 52 weeks. |
| Toast | Organization | Half or more of its repositories were pushed to in the last 30 days (FR-ORG-06), of 4 or more. | Busy: 14 of its 20 repositories were pushed to in the last 30 days. |
| Toast | Organization | Half or more of its repositories have one primary language, of 4 or more; of languages of as many, the first by name. | Speaks Rust: 12 of its 20 repositories are written mostly in it. |
| Toast | Organization | Its repositories have 1,000 stars or more, or those it reads do, when it has more (FR-ORG-08). | Well starred: 12,400 stars across its repositories. |
| Toast | Organization | Its repositories have 1,000 forks or more, or those it reads do, when it has more (FR-ORG-08). | Widely forked: 3,200 forks across its repositories. |
| Toast | Organization | Its repositories have 5 or more primary languages, of 4 or more. | Polyglot: its 20 repositories are written mostly in 7 different languages. |
| Roast | Organization | Half or more of its repositories were last pushed to more than 12 months ago, of 4 or more. | The attic is full: 11 of its 18 repositories haven't been pushed to in a year. |
| Roast | Organization | 30% or more of its repositories are archived, of 4 or more. | Quiet shelves: 6 of its 15 repositories are archived. |
| Roast | Organization | 40% or more of its repositories are forks, of 4 or more. | Borrowed shelves: 8 of its 15 repositories are forks. |
| Roast | Organization | 40% or more of its repositories have no description, or a blank one, of 4 or more. | Untold stories: 9 of its 20 repositories have no description. |
| Roast | Organization | Half or more of its repositories have no stars, of 4 or more. | Stars are scarce: 12 of its 20 repositories have none yet. |
| Toast | Either | None of the toasts holds. | Nothing to toast yet: no figure stands out. |
| Roast | Either | None of the roasts holds. | Nothing to roast: its figures hold up. |

### 4.20 Demo

The demo lets anyone try BuhTig's dashboards at once, with no setup, as on a new instance whose shared cache holds nothing to try yet. It shows the real dashboards on sample data: a made-up organization with its repositories and people, made in the browser and labelled as such, so that no one takes it for GitHub's.

| ID | Requirement | Priority |
|---|---|---|
| FR-DEMO-01 | When the visitor's home page has no repositories to try, and the signed-in home page none opened lately (FR-SRCH-11), each shall offer "Try a demo on sample data", which opens the demo. Neither shall offer it while it does not know yet. | Should |
| FR-DEMO-02 | The demo shall be the dashboards of an organization and its repositories, with all their tabs, below `/-/demo`, at the paths that they have of GitHub's (FR-NAV-01), such as `/-/demo/acme/rocket/issues` and `/-/demo/orgs/acme/repositories?language=Rust` (FR-NAV-07). `/-/demo` shall open the organization's. Only the sample's names shall be pages, in any letter case, which shall move to the sample's own (FR-NAV-04), and any other path below `/-/demo` shall be "Page not found". Links between its dashboards shall stay in the demo. FR-NAV-02 does not apply below `/-/demo`. | Should |
| FR-DEMO-03 | Its data shall be sample data: an organization and about 24 repositories, made in the browser from fixed lists, the same on each visit but for its dates, which are relative to the day. Their figures shall agree across dashboards and tabs, as GitHub's do, and shall show what BuhTig tells, such as a streak, a record week and a milestone release (§4.17). It shall name no real person, link to no page on GitHub, and show no avatar. The demo shall ask the server for none of it, nor record its views (FR-PERS-01), so that nothing of it is cached as GitHub's data or counts towards a visitor's limit (FR-DATA-10), and GitHub hears nothing of it. | Should |
| FR-DEMO-04 | Each of its pages shall say that it shows sample data: a notice above the head that links to the home page, to open a real dashboard; "Sample data" first in the breadcrumbs, linking to `/-/demo`; the page's title (UI-04); the period and footer of Highlights, so that a screenshot of them does not pass for GitHub's (FR-HIGH-01); and the bar and cover of their year in review (FR-HIGH-10). | Should |
| FR-DEMO-05 | The demo shall offer nothing that needs GitHub or the server: no Refresh, Pin, Share or Compare, and no "Open on GitHub". The header's search box shall not be pre-filled, so that Enter sends no made-up name to the server. It shall have no summary card, badge or link preview (§4.14). Roast or toast (§4.19), made in the browser, shall still be offered, without its Share (FR-ROAST-07), the year in review of Highlights without its images (FR-HIGH-13), a fingerprint without its downloads (FR-FING-06), and a personality (§4.22) without its card. Its repositories shall show several archetypes, its punch cards held as if their Highlights had been opened. | Should |
| FR-DEMO-06 | The demo shall load apart from the home page, which shall keep to its transfer budget (NFR-PERF-02). In private mode, it shall be behind sign-in as the dashboards are (FR-ACC-03). | Should |

### 4.21 Keyboard

BuhTig works by keyboard alone (NFR-UX-03), and keys make it quick. A command palette finds a dashboard or a command as the user types, a list names every key, and dashboards' tabs have keys of their own, as GitHub's pages do. A key of a single character is easy to press by mistake, as speech input may, so the user can turn all of them off at once (WCAG 2.1.4).

| ID | Requirement | Priority |
|---|---|---|
| FR-KEY-01 | ⌘K on Apple's systems, and Ctrl+K elsewhere, shall open the command palette on every page, from a text field too, as it types nothing, and close it again. It shall be a dialog with one input, whose list narrows as the user types (FR-KEY-03). Ctrl+K shall be left to text fields on Apple's systems, where it deletes to the end of the line; the browser keeps Ctrl+E and Ctrl+L, which also take the user to its address bar. In another dialog, the key shall be left to that dialog. | Should |
| FR-KEY-02 | The palette shall offer: the dashboard that what is typed names, as the search box would open it (Table 4-1), first if it looks like a URL or `owner/repo`; a signed-in user's pins, then their history, as their home page lists them (FR-SRCH-08), or to a visitor the public repositories opened on the instance lately (FR-SRCH-11), and no one else's; the tabs of the dashboard shown, and Refresh (FR-DATA-07), Pin or Unpin (FR-PERS-02), Copy link (FR-SHARE-06) and "Open on GitHub", where and as its head offers them, so never on sample data (FR-DEMO-05); Home, Explore but in private mode (FR-EXPL-06), About, Privacy, the list of shortcuts (FR-KEY-04), and Settings, Your profile and Developer DNA to a signed-in user; and Sign in, or Sign out. | Should |
| FR-KEY-03 | The palette's input shall be a combobox, and its list a listbox of options in groups (WAI-ARIA 1.2). Typing shall narrow the list to the commands that hold every word typed, in any letter case, those that start with it first. ↑ and ↓ shall choose an option, round the list, and Enter or a click shall run it. An option that cannot run for now, as Refresh during its minute, shall be listed, but shall not run. Assistive technology shall be told how many options there are; when there are none, everyone shall be told why, as why a URL names no dashboard (FR-SRCH-09). Running a command, or Esc, shall close the palette, and focus shall go back to where it was before the palette opened, before a command opens another page. | Should |
| FR-KEY-04 | `?` shall open the list of every key that BuhTig answers to, by where each works, those of a year in review among them (FR-HIGH-12), in a dialog over any page. The palette and the signed-in home page's "Show all shortcuts" shall open it too, and the About page shall show it. It shall name the palette's keys as the user's keyboard does, ⌘ or Ctrl, and say of keys pressed in turn, such as `g` then `i`, that they are. | Should |
| FR-KEY-05 | On a repository's or an organization's dashboard, `g` then a letter of Table 4-5 shall open that tab, and assistive technology shall be told which. The letters shall be GitHub's own where GitHub has the same page. `g` shall wait 1.5 seconds for the letter, and any other key shall do as it would have. The keys shall work wherever a dashboard shows its tabs, in the demo too (§4.20). | Could |
| FR-KEY-06 | Single-key shortcuts, `/` (FR-SRCH-07), `?` and `g` then a letter, shall never be taken from a text field or a dialog, nor held down, nor with Ctrl, Alt or ⌘, so that they never stand in the way of typing, of the browser, or of a screen reader. One setting, on the About page and in the list of shortcuts, shall turn them all off and on again. The browser shall keep it, which BuhTig never sees (NFR-PRIV-01), and a choice made to turn `/` off before it turned off them all shall hold for them all. While they are off, the header's search box (UI-03) and the lists of keys shall not name them. | Must |
| FR-KEY-07 | The palette and the list of shortcuts shall load as each first opens, apart from the home page, which shall keep to its transfer budget (NFR-PERF-02). Without motion (FR-ANIM-10), they shall fade in, in 150 ms or less. | Should |

**Table 4-5. Keys of dashboards' tabs**

| Keys | On a repository's dashboard | On an organization's dashboard |
|---|---|---|
| `g` then `o` | Overview | Overview |
| `g` then `a` | Activity | — |
| `g` then `h` | Highlights | Highlights |
| `g` then `i` | Issues | — |
| `g` then `p` | Pull requests | People |
| `g` then `c` | Contributors | — |
| `g` then `r` | Releases | Repositories |
| `g` then `d` | Dependencies | Dependencies |

### 4.22 Personality

A personality sums up a repository or an organization, for fun, as an archetype, such as The Machine or The Shipmaster, and a few scores from 0 to 100%. Like Roast or toast (§4.19), it is chosen by rules written ahead from the figures that its dashboard reads anyway, never made up by a service, and each archetype and score names the figure it comes from. Unlike it, everyone sees it, marked as for fun: it is no measure of a project's quality. Each archetype has an emblem and a number in its set, to collect, and a card to post (FR-SHARE-20).

| ID | Requirement | Priority |
|---|---|---|
| FR-ARCH-01 | The Overview of a repository's or an organization's dashboard shall end its sidebar with a Personality section, for everyone, headed "Personality" with "For fun" beside it. It shall show the archetype's emblem, the archetype, its number in the set, such as "No. 7 of 11", the figure it comes from, the other archetypes that hold after "Also:", the scores of Table 4-7 that are known, and "For fun, not a measure of quality". Other tabs, Highlights (§4.15) and comparisons (§4.16) shall not show it. | Could |
| FR-ARCH-02 | The archetype shall be the first of Table 4-6 that holds, of its kind of resource, in its order, which puts the rarest first; the others that hold shall follow, in that order. When none holds, it shall be The Free Spirit, which names no figure. These rules alone shall choose them, so that the same figures on the same day give the same personality. A score shall be told only when its figure is known, and percents shall be rounded half up, alike in the browser and on the card. | Could |
| FR-ARCH-03 | Each archetype and score shall name the figure it comes from, so that it can be checked, such as "Commits in 50 of the last 52 weeks". Each score shall show as a meter with its percent and its figure in text, never by length or color alone (NFR-UX-05), and assistive technology shall be told both (NFR-UX-02). Its words shall be kept apart from logic so that they can be translated (NFR-UX-07), and names from GitHub in them, such as a language, shall be escaped (NFR-SEC-03). Emblems shall be BuhTig's own art (CON-10), hidden from assistive technology, beside the archetype's name. | Could |
| FR-ARCH-04 | A personality shall tell of the project, never of a person: no archetype or score shall name or single out an account. The Lone Wolf and Collaboration shall speak of "one contributor" and "the top contributor" alone, and when commits were made shall be told as the project's rhythm, never as anyone's habits or hours (FR-ROAST-04). | Could |
| FR-ARCH-05 | A personality shall come only from what the Overview reads anyway: of a repository, its head, commit activity, languages, contributors, and issues and pull requests (FR-REPO-01 to FR-REPO-06), with the sum of its Highlights for its releases of the last 52 weeks, which reads only what the Overview reads (FR-HIGH-08); of an organization, its head, stat cards and repositories (FR-ORG-02, FR-ORG-03). It shall ask GitHub for nothing more. The Night Owl shall come from a repository's punch card (FR-HIGH-05) only while the viewer's cache holds it fresh, as once its Highlights have fetched it: `GET /-/api/repositories/{owner}/{repo}/highlights/hours?held=1` shall answer it, or 204 when the cache holds none, and never ask GitHub for it. A rule shall not hold of a part that failed or that GitHub turned off, such as issues. Of an organization with more repositories than BuhTig reads, it shall tell no shares (FR-ORG-08). | Could |
| FR-ARCH-06 | The section shall show a skeleton until every part has loaded or failed, also while GitHub is still computing one (FR-REPO-10), so that the personality does not change as parts come in. Once all have failed, it shall show nothing. It shall fade in as it enters, only where motion is welcome (§4.10). | Could |

**Table 4-6. Archetypes**

A share is of the figures named, and a year is 365 days. Where the table says "of 20 or more", or "of 4 or more", the share is told only of that many.

| Of | No. | Archetype | Holds when | Says, for example |
|---|---|---|---|---|
| Repository | 1 | The Open Source Hero | It has 100 contributors or more, as GitHub counts them (FR-REPO-05). | 1,204 contributors |
| Repository | 2 | The Shipmaster | It published 12 releases or more in the last 52 weeks, as its Highlights count them (FR-HIGH-04). | 14 releases in the last 52 weeks |
| Repository | 3 | The Night Owl | 30% or more of its commits, of 20 or more, were made from 22:00 to 06:00, from its punch card, which covers all its history in each committer's local time, if held (FR-ARCH-05). | 89% of its commits made from 22:00 to 06:00, in committers' local time |
| Repository | 4 | The Weekend Warrior | 40% or more of its commits of the 52 weeks, of 20 or more, were made on Saturdays and Sundays, as GitHub counts days (FR-ROAST-03). | 62% of its commits in the last 52 weeks made on a Saturday or a Sunday |
| Repository | 5 | The Polyglot | 5 or more of the languages its chart names (FR-REPO-04) each have 5% or more of its code. | 6 languages with 5% or more of its code each |
| Repository | 6 | The Lone Wolf | One contributor made 90% or more of the commits of its contributors, of 20 or more, when its widget lists all of them (FR-REPO-05). | 95% of its commits made by one contributor |
| Repository | 7 | The Machine | 48 or more of the 52 weeks had commits. | Commits in 50 of the last 52 weeks |
| Repository | 8 | The Bug Hunter | 90% or more of its issues are closed, of 20 or more. | 92% of its issues closed, 1,204 of 1,310 |
| Repository | 9 | The Reviewer | 80% or more of its closed pull requests were merged, of 20 or more. | 81% of its closed pull requests merged, 340 of 420 |
| Repository | 10 | The Guardian | It is not archived, was created 5 years ago or more, and was pushed to in the last 30 days. | Created 9 years ago, and pushed to in the last 30 days |
| Repository | 11 | The Free Spirit | None of the above holds. | No one figure stands out |
| Organization | 1 | The Explorer | 10 or more of its repositories, as its dashboard read them, were created in the last 52 weeks. | 12 repositories created in the last 52 weeks |
| Organization | 2 | The Hive | Half or more of its repositories were pushed to in the last 30 days (FR-ORG-06), of 4 or more. | 14 of its 20 repositories pushed to in the last 30 days |
| Organization | 3 | The Polyglot | Its repositories have 5 or more primary languages, of 4 or more. | Its 20 repositories are written mostly in 7 languages |
| Organization | 4 | The Specialist | Half or more of its repositories have one primary language, of 4 or more; of languages of as many, the first by name. | 12 of its 20 repositories are written mostly in Rust |
| Organization | 5 | The Forge | Its repositories have 1,000 forks or more, or those it reads do, when it has more (FR-ORG-08). | 3,200 forks across its repositories |
| Organization | 6 | The Lighthouse | Its repositories have 1,000 stars or more, or those it reads do, when it has more. | 12,400 stars across its repositories |
| Organization | 7 | The Library | It has 100 repositories or more. | 140 repositories, or 1,000+ repositories when it has more than BuhTig reads |
| Organization | 8 | The Guardian | It was created 5 years ago or more, and one of its repositories was pushed to in the last 30 days. | Created 6 years ago, with a repository pushed to in the last 30 days |
| Organization | 9 | The Free Spirit | None of the above holds. | No one figure stands out |

**Table 4-7. Scores**

| Of | Score | Is | Says, for example |
|---|---|---|---|
| Repository | Consistency | The share of the 52 weeks with commits. | 41 of the last 52 weeks with commits |
| Repository | Collaboration | The share of the commits of its contributors, as its widget lists them, of 20 or more, made by others than the one with the most, who is not named. | 40 of 100 commits by others than the top contributor, of its top 10 |
| Repository | Upkeep | The share of its issues that are closed, of 20 or more. | 92 of 100 issues closed |
| Organization | Activity | The share of its repositories pushed to in the last 30 days, of 4 or more. | 14 of 20 repositories pushed to in the last 30 days |
| Organization | Focus | The share of its repositories whose primary language is its top one, of 4 or more. | 12 of 20 repositories mostly in Rust |

### 4.23 Fingerprint

A fingerprint is a picture of a public repository, to display as well as to read: as a README's banner, a social banner, a wallpaper or a poster. Like a personality (§4.22), it comes by rules written ahead from figures that its dashboard reads, never made up by a service, and is marked as for fun. Each figure shapes one part of it (Table 4-8), so that the same figures always draw the same picture and different repositories draw different ones, and its page says which figure shaped which part, in words.

| ID | Requirement | Priority |
|---|---|---|
| FR-FING-01 | A public repository shall have a fingerprint, for everyone: a picture drawn from its figures by the rules of Table 4-8 alone, with nothing random, so that the same figures always draw the same picture, alike on its page and in each download. A part whose figure is not known, as when it failed to load, shall be drawn as Table 4-8 says, never made up. A repository that is not public shall have none: its page shall say so, and ask for none of its figures. An organization shall have none (OI-09). | Could |
| FR-FING-02 | A repository's fingerprint shall have a page of its dashboard at `/{owner}/{repo}/fingerprint`, and the demo's below `/-/demo` (FR-DEMO-02), under the dashboard's header, tabs and head, with no tab current. It shall be headed "Fingerprint", with "For fun" beside it, and say that the same figures always draw the same picture. Its title shall be "Fingerprint · owner/repo · BuhTig" (UI-04), and its link preview its dashboard's, with its own URL (FR-NAV-06). | Could |
| FR-FING-03 | The page shall read what the Overview reads anyway, the head, stat cards, commit activity, languages, contributors and releases (FR-REPO-01 to FR-REPO-05, FR-REPO-08), and the punch card, which it shall ask GitHub for as Highlights do (FR-HIGH-05, FR-HIGH-08). It shall show a skeleton until every part has loaded or failed, also while GitHub is still computing one (FR-REPO-10), so that the picture does not change as parts come in. Once every part has failed, it shall say why, as widgets do (NFR-UX-06), with "Try again". Beside the picture, "Which figure shaped which part" shall be a table of the parts of Table 4-8, each with what it was drawn from, in words and this repository's figures, such as "31 contributors: 5 strands to a ring.", or that its figure is not known. | Could |
| FR-FING-04 | Beside the picture, its genome shall show its figures as one labelled band of three rows: Languages, a bar of their shares, with the largest named with their percents; 52 weeks, a bar a week, with the commits and the busiest week's; and Contributors, the top contributors' shares of their commits as segments in two grays, with how many contributors there are. It shall name no account. A row whose figure is not known shall say "Not known". The genome shall have a text alternative that says all its labels (NFR-UX-04), and the banners and the poster shall show it too (Table 4-9). | Could |
| FR-FING-05 | The picture shall be an image whose text alternative gives its figures (NFR-UX-04), such as "Fingerprint of acme/rocket, drawn from its figures: 52 rings for 1,220 commits over 52 weeks; colored by TypeScript 83.4%, JavaScript 12.7%, CSS 2.9%, Shell 1.1%; swelling most at 2:00 PM–3:00 PM; 5 strands for 31 contributors; 5 release dots.", offered beside it with "Copy alt text", and the title and description of its SVG downloads. Color shall never be the only carrier of meaning: the genome, the table and the text alternative name each language with its share (NFR-UX-05). Its words shall be kept apart from logic (NFR-UX-07), and names from GitHub in them shall be escaped (NFR-SEC-03). | Could |
| FR-FING-06 | The page shall offer the fingerprint for download in each size of Table 4-9, with a preview of the size chosen, as SVG and as PNG, drawn in the browser and sent to no server, as Roast or toast's image is (FR-ROAST-09). Each shall be in the page's light or dark theme (UI-07), named `{owner}-{repo}-fingerprint-{size}`, and show the page's address without its scheme, so that it shows where it is from. Names from GitHub shall be drawn as text (NFR-SEC-03). If the browser cannot draw a PNG so large, the page shall say so and offer the SVG, which prints at any size. Sample data shall have no downloads (FR-DEMO-05). | Could |
| FR-FING-07 | The head of a public repository's Overview shall show its fingerprint, small, beside its name, in the demo too: of 13 rings of four weeks each, as a link "Fingerprint of owner/repo" to its page. It shall read only what the Overview reads anyway, and the punch card only while the viewer's cache holds it, as a personality does (FR-ARCH-05), so that it asks GitHub for nothing more. It shall show a skeleton until every part has loaded or failed, and nothing once all have failed. Other tabs shall not show it. | Could |
| FR-FING-08 | The page's code shall load apart from the dashboard's, once the page opens, and the server shall preload it on the page, as a year in review's (FR-HIGH-15); the small fingerprint's is the dashboard's. Drawn in the browser, a fingerprint shall cost the server nothing to draw (NFR-CAP-01). | Could |

**Table 4-8. Parts of a fingerprint**

| Part | Drawn from | Rule | When its figure is not known |
|---|---|---|---|
| Rings | Commits in each of the last 52 weeks (FR-REPO-03) | A ring a week, oldest innermost, heavier with the square root of its commits, the busiest week's the heaviest. A week without commits is a dotted hairline. | 52 rings of middling weight |
| Twist | The same weeks | Each ring starts as far round, clockwise from the top, as the share of the 52 weeks' commits made before its week: a full turn for all of them. | Each ring starts at the top |
| Colors | Languages, by bytes (FR-REPO-04) | Each ring is cut into arcs in their proportions, largest first, clockwise from where it starts, in the charts' series colors, with "Other" in its gray last. | Gray rings, as of a repository with no code |
| Outline | Commits by hour of the day, from the punch card, which covers all its history in committers' local time (FR-HIGH-05) | The rings swell where an hour had more commits than the average hour, and shrink where it had fewer, by up to about 14%, in a smooth curve, midnight at the top and clockwise. | Round rings |
| Strands | How many contributors it has (FR-REPO-05) | 1, 2 to 3, 4 to 9, 10 to 29, and 30 or more contributors draw each ring as 1 to 5 strands side by side. | 1 strand |
| Dots | Its 5 latest releases (FR-REPO-08) | A dot for each published in the 52 weeks, on its week's ring, at the hour of the day, in UTC, that it was published. | No dots |

**Table 4-9. Sizes of a fingerprint's downloads**

| Size | Pixels | For | Shows |
|---|---|---|---|
| README banner | 1280 × 320 | The top of a README | The picture at the left; at the right, the name, its stars, forks and the year it was created, the genome, and the address |
| Social banner | 1500 × 500 | The header of a profile on a social site | As the README banner |
| Phone wallpaper | 1179 × 2556 | A phone's lock screen | The picture in the middle, and the name and the address small at the foot |
| Desktop wallpaper | 3840 × 2160 | A desktop's background | As the phone wallpaper |
| Poster | 4800 × 7200 | Print, 16 × 24 inches at 300 dpi | The picture; the name, its stars, forks and the year it was created; the genome; which figure shaped which part, in words; and the address |

### 4.24 Developer DNA

A Developer DNA sums up a signed-in user's own work on GitHub in the last 52 weeks, for fun, as an archetype, such as The Night Owl or The Machine, from a set of 13, and a few scores from 0 to 100%. Like a personality (§4.22), it is chosen by rules written ahead, never made up by a service, and each archetype and score names the figure it comes from. Unlike a personality, it tells of a person, so it is only ever the user's own, by their choice: no one else can ask for it, it is of their public activity unless they choose to include private contributions, and nothing of it is public until they share its card, which keeps only what it shows. It says that it is for fun, not an assessment of skill.

| ID | Requirement | Priority |
|---|---|---|
| FR-DNA-01 | A signed-in user shall have a Developer DNA at `/-/me/dna`, of their own activity alone: no one shall be able to ask for anyone else's, by username or otherwise (OI-10). A visitor shall be asked to sign in, and come back to it. The page shall be headed "Developer DNA", with "For fun" beside it, and say "For fun, not an assessment of skill", as its card does (FR-SHARE-22). The avatar menu (UI-08), the command palette (FR-KEY-02) and the signed-in home page shall lead to it. Its code shall load apart from the home page's, once the page opens, and the server shall preload it on the page, as a fingerprint's (FR-FING-08). | Could |
| FR-DNA-02 | A DNA shall be of the 52 weeks from the Sunday 51 weeks before this week's, at 00:00 UTC, to now. One GraphQL query (IF-01), which a profile shares (FR-PROF-02), shall read the user's contributions in them: by week and day of the week, as GitHub's calendar counts them; their commits, pull requests, reviews and issues by repository, with each repository's owner, visibility, stars and primary language; and the pull requests they opened, with whether each closed issues. It shall read too the repositories they own that are not forks, with when each was created and last pushed to and its releases, and their 6 most starred public repositories. For when they push, their latest 300 events shall be read, of which the push events of the last 90 days alone count, by day of the week and hour in the browser's time zone, which the page sends as its offset from UTC, from −12:00 to +14:00, else 400. The page shall show the archetype and scores (FR-DNA-05); their figures as stat cards: contributions, commits, pull requests, reviews, issues, releases and the repositories they contributed to; contributions per week; commits by the primary language of the repositories they went to, the 8 most and Other; and pushes as a punch card, with their time zone, such as "UTC+7". Each chart shall be a widget with its table (NFR-UX-04). It shall show "As of" the day of the oldest of what it read, say when it is saved data while GitHub fails (FR-DATA-05) and when GitHub left some of it out, and name no repository. | Could |
| FR-DNA-03 | The archetype shall be the first of Table 4-10 that holds, in its order, which puts the rarest first; the others that hold shall follow after "Also:", in that order; when none holds, it shall be The Free Spirit. The scores shall be those of Table 4-11 that have enough to go on. Only the server shall tell them, by these rules alone, so that the same figures at the same time give the same DNA on the page and on its card; the browser shall word what the server tells, in the card's words. Thresholds shall be compared in whole numbers, and percents rounded half up, as a personality's are (FR-ARCH-02). | Could |
| FR-DNA-04 | A DNA shall be of public activity by default, read with the user's sign-in credential, which has no scopes, so that GitHub tells only what anyone sees of them, even for a token user. Contributions to private repositories, which GitHub counts without naming them when the user shows them on their profile, shall be left out, and the page shall say how many. Whatever GitHub answers, every repository that it marks private or restricted shall be left out of a public DNA. A token user shall be offered "Include private contributions", off until they turn it on, which reads their DNA with their PAT. The page shall say that GitHub tells of private contributions only to a PAT with the `read:user` scope, and that a card shared then shows figures of private work, though never the names of its repositories. The browser shall keep the choice (NFR-PRIV-03). When GitHub rejects the PAT, or the user has none, the server shall answer 409, never 401, so that the user stays signed in; a rejected PAT shall be marked invalid (FR-PAT-07), and the page shall say so and show public activity alone. When GitHub still keeps some private contributions from the PAT, the page shall say how many. | Could |
| FR-DNA-05 | The page shall show the archetype and scores as the Personality section does (FR-ARCH-01, FR-ARCH-03), headed "Your archetype", marked "For fun": the archetype's emblem, its name, its number in the set, such as "No. 6 of 13", the figure it comes from, the others that hold, each score as a meter with its percent and its figure in text, and "For fun, not an assessment of skill". Its words shall be kept apart from logic (NFR-UX-07), and names from GitHub, such as a language's, escaped (NFR-SEC-03). A DNA is the one place where BuhTig tells of a person and of their hours (FR-ARCH-04, FR-ROAST-04): of the user's own activity, to them alone, unless they share its card. | Could |
| FR-DNA-06 | What a DNA reads shall be cached as the user's own, apart from the shared cache, and served only to them (FR-ACC-06): of public activity with no credential, so that it goes when they delete their data (DR-04), and of private contributions with their PAT, so that it goes when they remove or replace the PAT (FR-PAT-05). It shall be fresh for `cache.ttl`, with no Refresh, and go after `cache.retention` (FR-DATA-12). A profile shall read the same entries (FR-PROF-02), so that opening one after the other asks GitHub once. Of events, only their type and time shall be kept. | Could |
| FR-DNA-07 | The page shall show the DNA's card as its user would share it (FR-SHARE-22), drawn by the server for them alone, at `/-/api/me/dna/card`, in the frame of Table 4-12, the style and the light or dark theme, and the layout chosen: large, or as a trading card. It shall preview each choice once the choices have settled, and offer the card for download as PNG and SVG. | Could |
| FR-DNA-08 | Nothing of a DNA shall be public until its user chooses "Share a link" (FR-SHARE-22). The page shall then show the link, to copy and post (FR-SHARE-18), as of when it is shared, "Update shared card", which shares it as it is then at the same link, and "Stop sharing", after which the link shall lead nowhere. In private mode, no card shall be shared at a link, and the page shall say so and offer the download alone. | Could |

**Table 4-10. Archetypes of a Developer DNA**

Work is commits, pull requests and reviews, of the user's contributions in the 52 weeks; their own repositories are those of their account. Where the table says "of 50 or more", the share is told only of that many.

| No. | Archetype | Holds when | Says, for example |
|---|---|---|---|
| 1 | The Architect | They own a public repository, not a fork, with 500 stars or more, and made 100 commits or more to their own repositories. | 1,204 stars on a repository of their own, and 140 commits to their own repositories |
| 2 | The Shipmaster | They published 12 releases or more, not drafts, in their own repositories. | 14 releases published in the last 52 weeks |
| 3 | The Reviewer | They reviewed 50 pull requests or more, more than they opened. | 64 pull requests reviewed, and 12 opened |
| 4 | The Open Source Hero | 50% or more of their work, of 50 or more, went to public repositories of others. | 62% of commits, pull requests and reviews in others' public repositories, 124 of 200 |
| 5 | The Bug Hunter | The issues they opened and their pull requests that closed issues come to 25 or more. | 18 issues opened, and 9 pull requests that closed issues |
| 6 | The Night Owl | 30% or more of their pushes in the last 90 days, of 20 or more, were made from 22:00 to 06:00 in the browser's time zone (OI-11). | 40% of pushes in the last 90 days made from 22:00 to 06:00, local time |
| 7 | The Polyglot | 5 or more primary languages, of the repositories they committed to, each have 5% or more of their commits, of 20 or more. | 6 languages with 5% or more of commits each |
| 8 | The Weekend Warrior | 40% or more of their contributions, of 50 or more, fell on Saturdays and Sundays, as GitHub counts days. | 45% of contributions in the last 52 weeks made on a Saturday or a Sunday |
| 9 | The Machine | They contributed in 48 or more of the 52 weeks. | Contributions in 50 of the last 52 weeks |
| 10 | The Explorer | They contributed to 15 repositories or more. | Contributions to 18 repositories in the last 52 weeks |
| 11 | The Guardian | A repository of their own, not a fork, created 5 years ago or more, was pushed to in the last 30 days; of several, the oldest tells. | A repository of their own created 7 years ago, pushed to in the last 30 days |
| 12 | The Lone Wolf | 90% or more of their work, of 50 or more, was in their own repositories. | 96% of commits, pull requests and reviews in their own repositories, 96 of 100 |
| 13 | The Free Spirit | None of the above holds. | No one figure stands out |

Each has an emblem of BuhTig's own (CON-10), those of Table 4-6 where the names are alike; The Architect's is a building's columns, and The Explorer's a compass.

**Table 4-11. Scores of a Developer DNA**

| Score | Is | Told when | Says, for example |
|---|---|---|---|
| Consistency | The share of the 52 weeks with contributions. | Always | 46 of the last 52 weeks with contributions |
| Exploration | The share of their commits outside the repository with the most of them. | They made 20 commits or more. | 25 of 105 commits outside the busiest repository |
| Collaboration | The share of their work in repositories of others. | Their work comes to 20 or more. | 1,000 of 1,200 commits, pull requests and reviews in others' repositories |

**Table 4-12. Frames of a Developer DNA card**

Each frame is drawn in its theme's colors around what the card says, and changes none of it; the text stays on the theme's background, so that its contrast holds (NFR-UX-02).

| Frame | Drawn as |
|---|---|
| Classic | A double border |
| Holo | A border that shades from the theme's accent through its other colors, as foil |
| Retro | A thick square border, with a dashed one inside it |
| Blueprint | A drafting sheet's: a thin border, with ticks along it and marks at its corners |

### 4.25 Profile

A profile is a signed-in user's own last 52 weeks on GitHub, laid out as Highlights are (§4.15): their contributions by week and their streaks, the repositories they own and contributed to and their languages, and their pull requests, reviews and releases, with a passport, a stamp for each public repository they contributed to. Like a Developer DNA (§4.24), it tells of a person, so it is theirs alone until they choose otherwise: no one else can ask for it, and nothing of it is shown to anyone else until they publish it, with one switch, which shows what it shows of their public activity, and nothing private, to anyone with its link, until they turn it off.

| ID | Requirement | Priority |
|---|---|---|
| FR-PROF-01 | A signed-in user shall have a profile at `/-/me`, of their own activity alone: no one shall be able to ask for anyone else's, by username or otherwise, but the one that its user publishes (FR-PROF-10, OI-13). A visitor shall be asked to sign in, and come back to it. The page shall be headed "Your profile", lead to the user's Developer DNA, and show their year as their published profile would (FR-PROF-03 to FR-PROF-06), its foot saying where it is seen. The avatar menu (UI-08), the command palette (FR-KEY-02) and the signed-in home page shall lead to it, before the Developer DNA. Its code, and the published page's, shall load only when one of those pages opens, apart from the home page's (NFR-PERF-02), as the cards' videos' does (FR-SHARE-21), and the server shall preload it on both pages. | Could |
| FR-PROF-02 | A profile shall be of the 52 weeks of a Developer DNA (FR-DNA-02), to when GitHub was read, read by the same GraphQL query from the same cache (FR-DNA-06), which reads too, for each repository contributed to, when the user's first contribution of each kind to it in the 52 weeks occurred; the names, primary languages and stars of the 6 most starred public repositories that they own, not forks; and the tag of each release. The page shall show "As of" the day of what it read, say when it is saved data while GitHub fails (FR-DATA-05) and when GitHub left some of it out, and offer to try again when it cannot be read. | Could |
| FR-PROF-03 | It shall show the user's figures as stat cards: contributions, with how many of the 52 weeks had any; the longest streak, the longest run of weeks with contributions, with its first and last weeks; pull requests, with how many of the latest that BuhTig read, at most 100, were merged; reviews; and releases. It shall show contributions per week as a chart with its table (NFR-UX-04), with callouts as a dashboard's streaks have (§4.17): the streak that the weeks end with, through this week or last week, and the longest, when it is another, in UTC weeks from Sunday, as GitHub counts them. A published profile shall tell the streak as of when it was read. A year with no contributions shall say so. | Could |
| FR-PROF-04 | It shall show commits by the primary language of the repositories they went to, the 8 most and Other, as a bar with its table; the user's 6 most starred public repositories, with their stars and languages; and the 6 public repositories of others that they contributed to most, with their commits, pull requests, reviews and issues to each. Each repository shall link to its dashboard, and names from GitHub shall be escaped (NFR-SEC-03). | Could |
| FR-PROF-05 | It shall show the 5 releases, not drafts, that the user published last in the 52 weeks in public repositories of their own, each with its repository, tag and when, or say that there are none. | Could |
| FR-PROF-06 | The passport shall have a stamp for each public repository that the user contributed to in the 52 weeks, as Table 4-13 says: the earliest first, then by name, those whose day GitHub did not tell last. It shall show the first 24, then all of them on request, and say in words how many there are. A stamp's look shall be drawn from its repository's name, case aside, by fixed rules, so that it is the same each time; it is BuhTig's own (CON-10), and says nothing that its words do not. | Could |
| FR-PROF-07 | A profile shall be of public activity by default, read with the sign-in credential, as a DNA is (FR-DNA-04), and say how many contributions to private repositories it leaves out. A token user shall be offered "Include private contributions", the same choice as the DNA's, which the browser keeps (NFR-PRIV-03). With it, private contributions shall count in the figures, the weeks and the languages of the user's own view, but no private repository shall be named, linked or stamped, and the page shall say that what is published is of public activity alone. A rejected PAT shall be told, and public activity shown alone, as FR-DNA-04 says. | Could |
| FR-PROF-08 | A profile's data shall be at `/-/api/me/profile`, with `?private=1` for private contributions, for its user alone: 401 to a visitor, 409 as FR-DNA-04 says, and 400 for any other value of `private`. It shall be cached as FR-DNA-06 says, in the DNA's own entries. | Could |
| FR-PROF-09 | Nothing of a profile shall be shown to anyone else until its user turns on "Publish your profile", one switch, which says what it shows. The server shall then keep the profile as it reads it then of their public activity alone, whatever the page counts, never as the browser sends it, with when it was read, at `/-/u/{login}`, until they turn the switch off, after which it shall be not found at once, or delete their data (DR-04). The page shall then show its link, to copy and post (FR-SHARE-18), since when it is published and as of when, its card (FR-SHARE-23), and "Update now", which publishes it anew as it is read then. When the user opens their own profile and BuhTig has read their public activity anew from GitHub, whole and newer than what is published, it shall update what they publish to it, and nothing else; a reading of private work, saved data while GitHub fails, and one from which GitHub left something out shall change nothing, and nothing shall make what is published older. Publishing shall be a PUT, and stopping a DELETE, of `/-/api/me/profile/publish`, which other origins cannot send (NFR-SEC-02). In private mode, no profile shall be published: both shall be 404, and the page shall say so. | Could |
| FR-PROF-10 | A published profile shall be at `/-/u/{login}`, with the user's login as GitHub spells it; the login in any case shall lead to it, and the address shall then be spelled so. Anyone with the link shall see the user's avatar, "{login}'s year on GitHub", what they published as `/-/me` shows it (FR-PROF-03 to FR-PROF-06), "As of" its day, that it is of public activity alone, and "See your own profile", which leads to `/-/me`. Its title shall be "Profile of {login} · BuhTig" (UI-04). The page and its data at `/-/api/u/{login}` shall ask search engines not to index them, BuhTig shall list published profiles nowhere (OI-12), and serving them shall never call GitHub. A login with no profile published, one that its user no longer has on GitHub as of their last sign-in, and any in private mode shall be 404, and the page shall say that no profile is published there. | Could |

**Table 4-13. A passport's stamp**

| Part | Shows |
|---|---|
| Name | The repository's `owner/name`, linked to its dashboard |
| First | "First on" the day, in UTC, of the user's first contribution to it in the 52 weeks: the earliest of their first commit, pull request, review and issue there; or "Day not known", when GitHub tells none |
| Language | Its primary language, when it has one |
| Contributions | The user's contributions to it in the 52 weeks |
| Own | "Own", when it is one of the user's own |
| Look | A shape, a tilt and an ink, from its name; hidden from assistive technology |

### 4.26 Explore

Explore gives a reason to come back: what is busy on this instance, and a repository of the day. It shows only what the shared cache already holds as public, however old, as "Surprise me" does (FR-PLAY-02), so it never calls GitHub; it tells what is busy on this BuhTig, never on GitHub as a whole; and it lists repositories, never who opened them, and counts no views (NFR-PRIV-02).

| ID | Requirement | Priority |
|---|---|---|
| FR-EXPL-01 | Explore shall be at `/-/explore`, headed "Explore this BuhTig", and list the public repositories whose dashboards were opened on the instance, from the shared cache alone (FR-DATA-04): each once, whatever case it was opened in, named as GitHub names it (FR-NAV-04), the 2,000 read last at most, 20 to a page. It shall offer three orders: commits in the last 4 weeks, of those with any, the most first; releases and milestones, of those with a release or a milestone (FR-STRK-09) in the last 30 days, the latest first; and stars, of all of them, the most first; each then by stars and by name. It shall filter by primary language, whatever its case, offering the languages of the order chosen, the most common first, with their counts. The order, the language and the page shall be in the URL's query, such as `?sort=stars&language=Rust&page=2`, without what is as by default, each change a step in the history (FR-NAV-07). Each row shall show its owner's avatar; its name, linked to its dashboard; its description, primary language, stars and forks; its commits in the last 4 weeks, its latest release and its latest recent milestone, where it has them; the day its figures are of; and a Share of its dashboard (FR-SHARE-06), whose link is the dashboard's, which offers its summary card and its milestone's card (FR-SHARE-17), and which the palette does not offer. Its words shall say "on this BuhTig", never that anything trends on GitHub, and nothing shall rank repositories by stars gained (§8). The home pages, the command palette (FR-KEY-02), About and Privacy shall lead to it. Its code shall load only when it opens, apart from the home page's (NFR-PERF-02), and the server shall preload it. | Could |
| FR-EXPL-02 | A row's figures shall be those that the shared cache holds, however old, with "As of" the day they were fetched. Its commits shall be those of the current GitHub week, from Sunday in UTC, and the 3 before it, and none shall be shown when what the cache holds of them was fetched before those weeks began; so they may differ from a dashboard's or the commits badge's (FR-SHARE-07), which count the weeks as they were fetched. | Could |
| FR-EXPL-03 | Each day, from midnight UTC, the instance shall have a repository of the day, the same for everyone that day: of those Explore lists, never a fork nor an archived one, nor one picked in the last 30 days unless all others were, and then the one picked longest ago; of the others, those with something to tell (FR-EXPL-04) first; and of those, the one whose SHA-256 of the day and its name in lowercase is least. The database shall keep the day's pick, so that it stays the day's whatever is opened since, and pick anew that day only once the shared cache no longer holds it as public or it is hidden (FR-EXPL-05). It shall show on the visitor's home page below the hero (UI-02), beside the signed-in home page after the years in review, and at the top of Explore, with its Share there. On the home pages it shall be drawn in HTML, without its card, so that they fetch no image for it; a placeholder shall hold its place while it loads, and nothing shall show when there is none. | Could |
| FR-EXPL-04 | The repository of the day shall come with why it is worth a look, the first that holds: a milestone release or a round number passed (FR-STRK-04, FR-STRK-08) in the last 30 days, the latest; a release in the last 30 days; its commits in the last 4 weeks; its anniversary in the last 30 days (FR-STRK-07); what "Surprise me" would tell of it (FR-PLAY-03); or else its stars. The server shall send it as data, for the browser to word (NFR-UX-07), but in a link preview (FR-EXPL-07). | Could |
| FR-EXPL-05 | The operator shall be able to keep repositories off Explore with `explore.hidden` (Table 4-3), each entry `owner/repo` or an owner, whose repositories it then keeps off all, whatever their case. None of them shall be listed or picked, and a day whose repository is hidden shall pick another. | Could |
| FR-EXPL-06 | Explore and the repository of the day shall never call GitHub, nor count towards a visitor's limit (FR-DATA-10), nor show anything fetched with a PAT or that GitHub marks private (FR-DATA-04). Their data shall be at `/-/api/explore`, with the query of FR-EXPL-01, and at `/-/api/explore/today`, which the browser shall not store. In private mode there shall be neither: behind sign-in, as every page is (FR-ACC-03), both shall be 404, the page shall say that this BuhTig has no Explore, the palette shall not offer it, and the home pages shall not ask for the repository of the day. Every page of a private instance shall say so in its head, so that the UI knows before it asks. | Could |
| FR-EXPL-07 | Explore's page shall be open to search engines, and preview (FR-NAV-06) with the title "Explore what is busy on this BuhTig", a description that tells the repository of the day and why, in the server's words, and that repository's summary card as its image, where it would be served (FR-SHARE-03, FR-SHARE-10); without a repository of the day, it shall preview without an image. | Could |

### 4.27 Dependencies

Dependencies is an inventory of the software that a repository, or an organization's repositories, are built from: which packages, in which versions, under which licenses, with which known vulnerabilities, and where each is used. It tells what GitHub's dependency graph and advisories say, or a repository's own files where GitHub has no graph of it, and says where they say nothing, so that no one takes silence for safety.

| ID | Requirement | Priority |
|---|---|---|
| FR-DEP-01 | An organization's dashboard shall have a Dependencies tab at `/orgs/{org}/insights/dependencies`, the path of GitHub's own. It shall read the repositories that Highlights may compare, neither archived nor forks and pushed to in the last 52 weeks, the most-starred first: 25 at first, and up to 25 more each time the user asks. It shall always say how many repositories it covers, of how many active ones, and how many it leaves out; and when the organization has more than BuhTig reads, that too (FR-ORG-08). Its code shall load only when it opens, apart from the home page's (NFR-PERF-02). | Could |
| FR-DEP-02 | BuhTig shall read what each repository depends on from the report that GitHub makes of its dependency graph, a software bill of materials in SPDX's JSON, each on its own, so that the list fills in as they come and one that fails leaves the others. While GitHub makes one, FR-REPO-10 applies. BuhTig shall download it from GitHub's storage without any credential, over HTTPS, from no other host, following no redirect from there. It shall keep of each package its ecosystem, name, version, license, and whether the repository names it itself ("Direct") or another package brings it in ("Indirect"). For the ecosystems of which GitHub has the repository depend on every package, the report does not tell, and the tab shall say "Not stated". GitHub starts 100 reports a minute for a user: past that, or at any rate limit that lifts within 2 minutes, the tab shall say that the rest wait, and go on by itself once it lifts. It shall name the repositories that GitHub gives no report of, or refuses the viewer it, and whose own files tell nothing either (FR-DEP-10), and those that failed, with "Try again"; more than 5 it shall count, and list when asked. | Could |
| FR-DEP-03 | A report shall be served from the cache for up to 24 hours, past `cache.ttl`, while its repository has not been pushed to since an hour before it was fetched, as GitHub takes a while to take a push in. Refreshing the dashboard (FR-DATA-07) shall fetch it again. | Could |
| FR-DEP-04 | Only for signed-in users shall BuhTig ask GitHub for reports, repositories' files (FR-DEP-10) and advisories. A visitor shall see what the shared cache holds of them, however old, and be asked to sign in for the repositories it holds no report of. What a token user's reports tell shall stay in their private cache (FR-DATA-04). | Could |
| FR-DEP-05 | The tab shall list each package once, those that the most repositories use first, with its versions, licenses, whether it is direct in any of them, its known vulnerabilities, and the repositories that use it, linked to their dashboards, 25 packages to a page. It shall filter by name, ecosystem and license, to direct ones alone, and to vulnerable ones alone, the most severe first. Above the list, it shall count the repositories read, the packages, those with known vulnerabilities, and the versions not checked, and chart the packages by license, those without a stated one included (NFR-UX-04). | Could |
| FR-DEP-06 | Once the repositories asked for are read, BuhTig shall look their packages up in GitHub's reviewed security advisories, and leave it to GitHub to say which versions an advisory affects: up to 100 packages of one ecosystem to a request, and 100 requests. Where an advisory names more than one of them, each shall be asked about alone, up to 50, so that none is taken for affected by another's. Where an ecosystem's names may be spelled in more than one way, it shall ask for the likely spellings. Withdrawn advisories shall not count. Each vulnerability shall show its severity in words (NFR-UX-05), its advisory, linked to GitHub, the versions it affects, and the first without it, where the advisory names one. | Could |
| FR-DEP-07 | "None found" shall be said only of versions that were looked up. A range of versions, a branch or a commit cannot be, and what failed or was too much was not: the tab shall say "Not checked" of those, and count them. It shall say that "None found" means that GitHub lists none, not that the version is safe, and that malware, which GitHub lists apart, is not included. | Could |
| FR-DEP-08 | Once all is read and looked up, the tab shall offer every package read, whatever the filters, as CSV and as an SPDX 2.3 document in JSON, written in the browser and sent to no one. Both files' names shall say how many repositories they cover, of how many active ones, and the SPDX document shall say it within. The CSV shall have a line for each version that each repository uses, with the package's URL, and cells that a spreadsheet would run as a formula shall start with an apostrophe. The SPDX document shall conclude no license where reports disagree, and say which packages were not checked. | Could |
| FR-DEP-09 | A repository's dashboard shall have a Dependencies tab at `/{owner}/{repo}/network/dependencies`, the path of GitHub's own, for any repository that the viewer may see: a user's, a fork and an archived one too. It shall list, filter, check and offer for download the repository's packages as FR-DEP-02 to FR-DEP-08 have it for an organization's, but without which repositories use each, and count the packages that the repository names itself, where the report tells. Its files shall be named after the repository. It shall share its report with the organization's tab, so that GitHub is asked for it once, and ask for it only as the tab opens. When GitHub gives no report, or lists no packages, the tab shall say which. Its code shall load as FR-DEP-01 has it. | Could |
| FR-DEP-10 | Where GitHub gives no report of a repository, as when its dependency graph is off, or refuses the viewer it, BuhTig shall read what the repository depends on from its own files, at the last commit of its default branch, through GitHub's API: `Cargo.lock`, `package-lock.json`, `npm-shrinkwrap.json`, `pnpm-lock.yaml`, `yarn.lock`, `uv.lock`, `poetry.lock`, `go.mod`, `requirements*.txt`, .NET's project files, `Directory.Packages.props` and `packages.config`; and `Cargo.toml`, `package.json` and `pyproject.toml` where no lockfile of theirs is in the same folder or one above. It shall read up to 30 files of up to 5 MB each, those nearest the root first, and none in `node_modules`, `vendor` or `bower_components`. Both tabs shall say that GitHub gave no report and that the repository's own files were read; a repository's shall name those files, or count and list more than 5. Files that name packages but that BuhTig cannot read, or leaves out, shall be told of too, so that no one takes their packages for absent, and so shall a repository with more files than GitHub lists. The downloads shall say that files were read. What was read shall be cached as other data is (FR-DATA-03), and GitHub shall still be asked for the report each time a signed-in user opens the tab, so that it takes over once there is one. | Could |

---

## 5. Data requirements

### 5.1 Logical data model

The physical design (tables, columns, types, and indexes) follows from the ORM entities. The logical entities are:

| Entity | Purpose | Key attributes | Kept until |
|---|---|---|---|
| User | A person who has signed in | GitHub user ID (unique), login, display name, avatar URL, created at, last sign-in at | The user deletes their data |
| Session | A signed-in browser | Hash of the session ID, user, created at, last used at, expires at | Expiry or sign-out |
| Credential | GitHub access for a user | User, kind (sign-in or PAT), encrypted value. For PATs also: type, last four characters, scopes or permissions, expiry, status, last validated at | Replaced, removed, or user deleted |
| Cache entry | Cached GitHub data | Resource key, scope (shared or one user), data, fetched at, expires at, GitHub validator for conditional requests, the round numbers that its figures passed and when (FR-STRK-08) | `cache.retention` |
| History entry | A recently viewed dashboard | User, resource kind and name, last viewed at | The 20 newest per user |
| Pin | A pinned dashboard | User, resource kind and name, position | Unpinned (at most 12 per user) |
| Shared DNA card | A Developer DNA card that its user shares (FR-SHARE-22) | User (unique), the id of its link (unique), frame, theme, what the card shows, created at, updated at | The user stops sharing it, or deletes their data (at most 1 per user) |
| Published profile | A profile that its user publishes (FR-PROF-09) | User (unique), their login as GitHub spelled it then, what it shows of their public activity, as of, published at, updated at | The user stops publishing it, or deletes their data (at most 1 per user) |
| Repository of the day | The repository that Explore picked for a day (FR-EXPL-03) | Day in UTC (unique), the repository's name as GitHub spells it | 30 days after its day |
| Schema version | Migration bookkeeping | Version, applied at | Permanent |

### 5.2 Data rules

| ID | Rule | Priority |
|---|---|---|
| DR-01 | BuhTig shall store only the personal data listed in §5.1. It shall not store email addresses, or any GitHub content other than cache entries, what a shared DNA card shows (FR-SHARE-22), what a published profile shows (FR-PROF-09), and the name of each day's repository (FR-EXPL-03). | Must |
| DR-02 | Session identifiers shall be stored only as hashes. | Must |
| DR-03 | Credentials shall be encrypted at rest with `security.encryption_key`. If the key changes, any credential that can no longer be decrypted shall be treated as invalid: affected users are signed out and asked to re-enter their PAT. | Must |
| DR-04 | Deleting a user shall delete their sessions, credentials, private cache, history, pins, shared DNA card, and published profile. | Must |
| DR-05 | The database itself, not only the application, shall enforce uniqueness and relationships (e.g., one user per GitHub user ID, one pin per user and resource, one shared DNA card per user, one published profile per user). | Should |
| DR-06 | All timestamps shall be stored in UTC. | Must |

### 5.3 Expected volume

The design targets one instance with up to 10,000 users, up to 100,000 cache entries, and a database of a few gigabytes at most. Housekeeping keeps every table bounded, which is why partitioning is unnecessary (CON-05).

---

## 6. Non-functional requirements

### 6.1 Performance

| ID | Requirement | Priority |
|---|---|---|
| NFR-PERF-01 | The home page's main content (Largest Contentful Paint) shall render within 1.5 s at the 75th percentile on a typical broadband or 4G connection. | Must |
| NFR-PERF-02 | The home page shall transfer no more than 300 KB compressed, excluding avatars. | Should |
| NFR-PERF-03 | For a dashboard served from fresh cache, the server shall respond within 300 ms at the 95th percentile, and the page shall be fully rendered within 2 s at the 75th percentile. | Must |
| NFR-PERF-04 | For a dashboard that needs GitHub fetches, skeletons shall be visible within 300 ms of navigation. The first widget shall appear within 3 s and all widgets within 10 s at the 75th percentile for typical repositories, excluding time GitHub spends computing statistics (FR-REPO-10). | Should |
| NFR-PERF-05 | Animations shall run at 60 frames per second on a mid-range phone from the last three years. They shall not cause layout shift (Cumulative Layout Shift ≤ 0.1). | Should |
| NFR-PERF-06 | Search-box feedback (FR-SRCH-04, FR-SRCH-09) shall appear within 100 ms of a keystroke. | Should |

### 6.2 Capacity

| ID | Requirement | Priority |
|---|---|---|
| NFR-CAP-01 | With default settings, one instance shall serve at least 100 concurrent users and 10,000 registered users on a host with 1 vCPU and 1 GB of memory for the application, not counting the database. | Should |

### 6.3 Reliability

| ID | Requirement | Priority |
|---|---|---|
| NFR-REL-01 | GitHub outages, errors, and rate limits shall never crash BuhTig or block unrelated pages. They shall degrade service as described in FR-DATA-05. | Must |
| NFR-REL-02 | BuhTig shall be restartable at any time without data loss. Only caches and rate-limit counters may be held in memory alone. | Must |

### 6.4 Security

| ID | Requirement | Priority |
|---|---|---|
| NFR-SEC-01 | Session cookies shall be `Secure`, `HttpOnly`, and `SameSite=Lax`. Session IDs shall carry at least 128 bits of randomness and be replaced at sign-in. | Must |
| NFR-SEC-02 | Every state-changing request shall use a method other than GET and shall be protected against cross-site request forgery. | Must |
| NFR-SEC-03 | All text from GitHub (names, descriptions, commit messages, issue titles, topics) is untrusted and shall be displayed as escaped plain text. In this release, BuhTig shall not render HTML or Markdown from GitHub, and it shall only link to `http` and `https` URLs. | Must |
| NFR-SEC-04 | The return URL after sign-in shall be restricted to relative BuhTig paths, so it cannot be used as an open redirect. | Must |
| NFR-SEC-05 | Credentials shall be decrypted only to call GitHub. They shall never be sent to the browser or written to logs (FR-DATA-01, FR-OPS-04). | Must |
| NFR-SEC-06 | A Content Security Policy shall restrict pages to scripts and styles from BuhTig's own origin, so there are no third-party scripts, trackers, or ads. Images may also load from GitHub's avatar host. | Should |
| NFR-SEC-07 | Responses shall include security headers that prevent framing by other sites, prevent MIME sniffing, and avoid leaking full URLs in the Referer header. HTTPS responses shall enable HSTS. | Should |
| NFR-SEC-08 | Sign-in attempts and PAT validations shall be rate-limited to 10 per minute per client. | Should |
| NFR-SEC-09 | Error pages shall never expose stack traces, SQL, internal paths, or configuration values. | Must |
| NFR-SEC-10 | The database connection shall use TLS whenever the database runs on a different host. | Should |

### 6.5 Privacy

| ID | Requirement | Priority |
|---|---|---|
| NFR-PRIV-01 | BuhTig shall collect only the data in §5.1 and use no analytics or third-party tracking. It shall set only strictly necessary cookies: the session cookie and a short-lived sign-in state cookie. | Must |
| NFR-PRIV-02 | For visitors, BuhTig shall keep no server-side records other than transient rate-limit counters and standard request logs. | Must |
| NFR-PRIV-03 | The Privacy page shall state what BuhTig stores, why, for how long, and how to delete it, and that public repositories opened on the instance are listed on its home pages (FR-SRCH-11) and on Explore, which names none of those who opened them, counts no views, and keeps each day's repository for 30 days (FR-EXPL-01, FR-EXPL-03). It shall also say what a Developer DNA and a profile keep, what a DNA's shared card and a published profile show to anyone with their links (FR-DNA-06, FR-SHARE-22, FR-PROF-09), what BuhTig notes in the browser's storage (FR-SRCH-10, FR-ROAST-01, FR-KEY-06, FR-DNA-04), and that the demo's sample data is made up in the browser and none of it is sent to BuhTig (FR-DEMO-03). | Should |

### 6.6 Usability and accessibility

| ID | Requirement | Priority |
|---|---|---|
| NFR-UX-01 | In public mode, a first-time visitor shall get from the home page to a dashboard by pasting a URL and pressing Enter, with no other step. | Must |
| NFR-UX-02 | BuhTig shall conform to WCAG 2.2 level AA. | Must |
| NFR-UX-03 | Every function shall be operable by keyboard alone, with a visible focus indicator. The user shall be able to turn off every single-key shortcut (FR-KEY-06, WCAG 2.1.4). | Must |
| NFR-UX-04 | Every chart shall have a text alternative: a one-sentence summary, plus its data as a table on request. | Must |
| NFR-UX-05 | Color shall never be the only carrier of meaning in charts, badges, or states. | Must |
| NFR-UX-06 | Error messages shall say, in plain language, what happened and what the user can do next. | Must |
| NFR-UX-07 | The UI shall be in English. All user-facing text shall be kept separate from logic so it can be translated later. | Should |

### 6.7 Maintainability and testability

| ID | Requirement | Priority |
|---|---|---|
| NFR-MNT-01 | A developer shall be able to run BuhTig locally with only the application, a PostgreSQL database, and a config file. | Must |
| NFR-MNT-02 | Automated tests shall cover every input form in Table 4-1, the access rules in §4.7, cache scoping (FR-DATA-04), configuration validation (FR-CFG-02, FR-CFG-03), and auto-migration both on an empty database and when upgrading from the previous release. | Must |
| NFR-MNT-03 | Automated tests shall be able to replace GitHub with a stub, so the test suite does not depend on GitHub's availability or rate limits. | Should |

---

## 7. Acceptance scenarios

These scenarios are the minimum release checks. Each should be automated where practical.

| ID | Given and when | Then |
|---|---|---|
| AC-01 | Public mode. A visitor pastes `https://github.com/owner/repo/tree/main` and presses Enter. | The browser shows `/owner/repo`. Skeletons appear within 300 ms, and stat cards count up and charts animate in as data arrives. |
| AC-02 | A visitor opens `/owner/secret-repo`, a private repository. | A "Not found or private" page appears with a sign-in prompt. Nothing about the repository is revealed. |
| AC-03 | Alice saves a PAT that can read `owner/secret-repo` and opens its dashboard. Then Bob, signed in without access, opens the same URL. | Alice sees the dashboard with a Private badge. Bob gets "Not found or private" and receives no data from Alice's private cache. |
| AC-04 | Alice, signed in, tries to save a PAT that belongs to Bob's GitHub account. | The PAT is rejected and nothing is stored. |
| AC-05 | `access.mode` is `private` and `access.allowed_users` lists only `alice`. A visitor opens `/owner/repo`, and then Bob tries to sign in. | The visitor is redirected to sign in. Bob sees "not allowed on this instance", and no session is created. |
| AC-06 | The database is empty and the config file contains only the five required keys. BuhTig is started, then restarted. | The first start creates the schema and serves the home page. The restart leaves the schema unchanged. |
| AC-07 | The environment defines `DATABASE_URL`, `PGPASSWORD`, and `HTTPS_PROXY` with values that differ from the config file. BuhTig starts. | Only the config file's values are used. |
| AC-08 | The operating system's reduced-motion setting is on, and a dashboard loads. | Numbers appear without counting up and charts without drawing. There is no shimmer, glide, or shake. |
| AC-09 | Data for `owner/repo` is cached and GitHub is unreachable. | The dashboard shows the cached data with a notice of its age. |
| AC-10 | A user enters `gitlab.com/owner/repo`. | The inline message "BuhTig supports github.com URLs only." appears, and the page does not navigate. |
| AC-11 | Alice removes her PAT. | Her private cache is deleted at once. Her private dashboards now show "Not found or private" with an add-token prompt. |
| AC-12 | Public mode. A visitor has opened `/owner/repo`. A chat tool then reads the link to `/owner/repo` and the image that it names. | The page names `/-/card/owner/repo?format=png` as its image, a PNG of the repository's figures. GitHub receives no request for either. |
| AC-13 | Public mode. A visitor opened `/owner/repo` more than `cache.ttl` ago, and its README shows `/-/badge/owner/repo/stars.svg`. Within `cache.ttl`, GitHub's image proxy fetches the badge 1,000 times, and someone asks for `/-/badge/owner/unopened/stars.svg`. | Every fetch of the badge gets an SVG of the repository's stars, and GitHub receives one request for them. The other badge is not found, and GitHub receives no request for it. |
| AC-14 | Public mode. A visitor opens `/owner/repo`, and then its Highlights at `/owner/repo/pulse`. | Highlights show the last 52 weeks' commits, top committers, releases and peak hours. For them, GitHub receives two requests more than for the overview: the statistics of the contributors and the punch card. |
| AC-15 | Public mode. A visitor opens `/orgs/org/insights` of an organization with 100 repositories pushed to in the last 52 weeks, none of them archived or a fork. | Highlights compare the 25 most starred and say so. GitHub receives at most 25 requests for their commit activity, from which the repository table's sparklines are then served, and the visitor's limit counts one load. |
| AC-16 | Public mode. A visitor who may load two more dashboards opens `/-/compare/owner/repo...other/repo`, of two public repositories that no one has opened lately, and then the dashboard of a third. | The comparison shows both repositories' figures in pairs, both commit activities on one chart, and both repositories' languages. The third dashboard asks the visitor to sign in to keep exploring. |
| AC-17 | Public mode. A visitor opens `/-/compare/owner/repo...owner/secret-repo`, where the second repository is private. | The first side shows `owner/repo`. The second shows "Not found or private" with a sign-in prompt, and nothing about the repository. Neither pairs nor charts are shown, and the page has no link preview. |
| AC-18 | Public mode. `owner/repo` had commits in each of the last 12 weeks, the week in progress among them, its busiest week of the last 52, and has 100 releases. A visitor opens `/owner/repo`, then its Activity tab. | The overview's commit activity calls out the 12 weeks in a row with commits, through this week, and the busiest week, and its latest release is marked "100th release". The Activity tab adds the longest streak, unless it is this one. GitHub receives no request for them beyond the overview's. |
| AC-19 | Public mode. The shared cache holds `owner/repo`, half of whose 40 commits of the last 52 weeks were made on weekends, and nothing else. On 31 December, a visitor opens the home page and clicks "Surprise me". | The wordmark wears confetti, which assistive technology does not read. "Surprise me" opens `/owner/repo`, and once it is open, a toast says that 50% of its commits landed on a Saturday or a Sunday. GitHub receives no request for either. |
| AC-20 | Public mode. `owner/repo` has 30 issues open and 10 closed, and has merged 2 of its 32 closed pull requests. A visitor opens `/owner/repo`, turns on Roast or toast in its head, chooses Roast, and reloads the page. | Atop the Overview, a box first gives Toast's lines. With Roast, it says that the backlog is winning, with 30 issues open and 10 closed, and that 6.3% of its closed pull requests were merged, 2 of 32. After the reload, it still says so. GitHub receives no request for them beyond the Overview's. The Issues tab, Highlights and the repository's summary card show none of it. |
| AC-21 | Public mode. A visitor opens `/orgs/org/repositories?q=lang:rust sort:stars`, of an organization with Rust repositories. They type `api` in the name filter, choose Forks, copy the link from Share, and go Back twice. | The URL becomes `/orgs/org/repositories?language=Rust&sort=stars`, and the list shows the Rust repositories, most starred first. After the typing and the choice, it is `?q=api&type=forks&language=Rust&sort=stars`, which Share copies. Back shows the Rust repositories named like `api` of all types, and then all the Rust ones. The server keeps nothing of the views. |
| AC-22 | Public mode, on a new instance whose shared cache is empty. A visitor opens the home page, clicks "Try a demo on sample data", and then a repository in the organization's list. Then the instance is switched to private mode, and the visitor opens `/-/demo`. | `/-/demo/acme` shows the sample organization, labelled as sample data, with no Refresh, Pin, Share, Compare or "Open on GitHub". The repository's dashboard opens below `/-/demo`. Neither GitHub nor BuhTig's server receives a request for their data. In private mode, the visitor is sent to sign in. |
| AC-23 | Public mode, on a Mac. A visitor opens `/-/demo/acme/rocket`, presses ⌘K, types `go to iss` and presses Enter. Then they press `g` then `c`, and `?`. In the list of shortcuts, they turn single-key shortcuts off, close the list, and press `?`, `g` then `i`, and ⌘K. They reload the page. | ⌘K opens the palette, with focus in its input. It lists "Go to Issues" first, with its keys. Enter closes it and opens the Issues tab. `g` then `c` opens Contributors. `?` lists every key, ⌘K among them. With single-key shortcuts off, `?` and `g` then `i` do nothing, the header's search box says "Open a dashboard" with no `/`, and ⌘K still opens the palette. After the reload, they are still off. |
| AC-24 | Public mode, `cache.ttl` of 15 minutes. A README shows `/-/card/acme/rocket?layout=compact&show=stars,forks` through an image proxy. `acme/rocket` was opened on BuhTig a week ago, and not since. The proxy fetches the card 1,000 times in 15 minutes. Then GitHub fails for an hour, and the proxy keeps fetching. | Every fetch gets the card, 800 pixels wide, of the repository's stars and forks alone. In the first 15 minutes, BuhTig asks GitHub for the repository once, and for nothing else, and none of it counts towards a visitor's limit. While GitHub fails, the card shows the last figures, "As of" the day that GitHub gave them, and may be kept for a minute. |
| AC-25 | Public mode. A visitor has opened `/-/compare/owner/repo...other/repo`, of two public repositories. A chat tool then reads the link and the image that it names. Later, the visitor opens Share on the comparison. | The page names `/-/card/-/compare/owner/repo...other/repo?format=png` as its image: a PNG of both repositories' figures in pairs, the first marked by a solid line and the second by a dashed one, that calls neither better. GitHub receives no request for either. Share offers the same card, large alone, with no badge. |
| AC-26 | Public mode, `cache.ttl` of 15 minutes. A visitor opens the Issues tab of `acme/rocket`, a public repository, and a chat tool reads the link `/acme/rocket/pulse`. Then the visitor opens `/acme/rocket/pulse`, and the chat tool reads the link again, and the image that it names. Later, the visitor opens Share on the Highlights. | At first, the page names the dashboard's card, `/-/card/acme/rocket?format=png`, as its image, and `/-/card/acme/rocket/pulse` is 404. Then it names `/-/card/acme/rocket/pulse?format=png`: a PNG of 1200 × 630 pixels of the repository's last 52 weeks, whose peak hour it says covers all its history in committers' local time, and that names no account. GitHub receives no request for either card. Share offers that card in landscape and in portrait, of 1080 × 1920 pixels, to copy or download, with no badge and no embed code. |
| AC-27 | Public mode. Roast or toast is off. `owner/repo` has 30 issues open and 10 closed, and has merged 2 of its 32 closed pull requests. A visitor opens `/owner/repo?tone=roast`, chooses Toast, presses Share in the box, copies the link, and downloads the image. Then they close the dialog, press Close in the box, and reload the page. A chat tool reads the link `/owner/repo?tone=roast`. | Atop the Overview, the box first says that the backlog is winning, and then, with Toast, that nothing stands out; the URL becomes `/owner/repo?tone=toast`, in place of the page's entry in the history. The link copied is `/owner/repo?tone=toast` on the instance, and the image `owner-repo-toast.png` shows the wordmark, Toast, `owner/repo`, the line, the day and the dashboard's address, with all of that as its alt text in the dialog. Close takes `tone` out of the URL, and the box goes; after the reload, it does not show. The browser keeps no note of Roast or toast, and the chat tool gets the dashboard's link preview, with none of the lines. Neither BuhTig's server nor GitHub receives a request for the lines or the image. |
| AC-28 | Public mode. On 6 December 2026, the shared cache holds `acme/rocket`, a public repository that GitHub says was created on 6 December 2016, as fetched on 1 December with 990 stars; it now has 1,010. A visitor opens `/acme/rocket`, then Share, and chooses Milestone. A chat tool reads `/-/card/-/milestone/acme/rocket?format=png`. On 5 January 2027, the visitor opens the dashboard again. | The Overview calls out "10 years old today" and "Passed 1,000 stars today", in text, and the owner's avatar wears a party hat that assistive technology skips. Share offers the dashboard's card or the milestone's, which is `/-/card/-/milestone/acme/rocket?theme=light`, large alone, to copy or download, with no embed code, and whose alt text is "Milestone card of the GitHub repository acme/rocket: 10 years on GitHub, on 6 Dec 2026." The chat tool gets a PNG of 1200 × 630 pixels of the anniversary. GitHub receives no request for the card. On 5 January, neither callout shows, Share offers no milestone card, and the card is 404. |
| AC-29 | Public mode, `cache.ttl` of 15 minutes. A README shows `/-/badge/acme/rocket/heartbeat.svg` through an image proxy. `acme/rocket`, a public repository opened on BuhTig a week ago, had 37 commits in the last 4 weeks and 120 in the last 12, most of them in the week of 1 November 2026. Its README is viewed by a reader whose system asks for reduced motion, and then by one whose system does not. Later, the repository is archived, and the proxy fetches the badge again 15 minutes after that. | Both readers see BuhTig's mark, a line of 12 weeks at its highest in the week of 1 November, and "37 commits, 4 weeks". The badge's title is "acme/rocket has had 37 commits in the last 4 weeks, and 120 in the last 12, most in the week of 1 Nov 2026. Badge by BuhTig." For the first reader the line is still. For the second, a gap sweeps along it for under 5 seconds, and then it rests. After the archiving, the line lies flat beside "archived", with no motion. BuhTig asks GitHub for the repository and its commit activity at most once every 15 minutes, however often the proxy fetches the badge. |
| AC-30 | Public mode. On 8 December 2026, the visitor's home page has `acme/rocket`, a public repository with releases, first among the repositories to try. A visitor whose system asks for reduced motion opens the home page and follows its year in review. They press → twice, then Play, wait 20 seconds, and press Pause. They press End, download the slide's image, and press Esc. | The home page offers "Play the year in review of acme/rocket", which opens `/acme/rocket/pulse/review`, titled "Year in review · acme/rocket · BuhTig": full screen, without the dashboard's header, its focus on the story's name. The cover says "Year in review" and the dates from 14 December 2025 to 8 December 2026, not "2026". → moves at once, with no slide in motion, and assistive technology is told each slide's figure. Nothing moves until Play; then a slide every 6 seconds, until Pause. The last slide is the Highlights panel; its image, of 1080 × 1920 pixels, sums up the figures and names no account. GitHub receives nothing that the Highlights tab would not have asked for. Esc leads to `/acme/rocket/pulse`, with focus on "Play the year in review". |
| AC-31 | Public mode, `cache.ttl` of 15 minutes. `acme/rocket` is a public repository created 3 years ago, written in 2 languages, with no closed pull requests. It had commits in 50 of the last 52 weeks, all on weekdays, and published 3 releases in them; 92 of its 100 issues are closed, and its 2 contributors made 60 and 40 of its commits. A visitor opens `/acme/rocket`, then Share, and chooses Archetype, then Portrait. A chat tool reads `/-/card/-/archetype/acme/rocket?format=png`. The visitor then opens its Highlights, whose punch card counts 40 of 50 commits from 22:00 to 06:00, and goes back to the Overview. An hour later, with no one having opened the dashboard since, the chat tool reads the card again. | The Overview's sidebar ends with "Personality", marked "For fun": The Machine, No. 7 of 11, "Commits in 50 of the last 52 weeks", "Also: The Bug Hunter", then Consistency 96%, Collaboration 40% and Upkeep 92%, each with its figure in words, and "For fun, not a measure of quality". It names no account. Share offers the dashboard's card or the archetype's, `/-/card/-/archetype/acme/rocket?theme=light&layout=portrait`, of 1080 × 1920 pixels, to copy or download, with no embed code, and a post that begins "acme/rocket is The Machine: commits in 50 of the last 52 weeks". The chat tool gets a PNG of 1200 × 630 pixels of The Machine. GitHub receives no request for the card, nor any for the personality that the Overview would not have asked for. After the Highlights, the Overview and the card both tell The Night Owl, "80% of its commits made from 22:00 to 06:00, in committers' local time", also The Machine and The Bug Hunter. An hour later, the card is 404. |
| AC-32 | Public mode, `cache.ttl` of 15 minutes. `acme/rocket` is a public repository written mostly in TypeScript, with 31 contributors, whose 5 latest releases were published in the last 52 weeks. A visitor opens `/acme/rocket`, then the small fingerprint beside its name, and reloads the page a minute later. The visitor chooses Poster, then Download PNG and Download SVG. Another visitor opens `/acme/rocket/Fingerprint/x`, and a token user the fingerprint of a private repository. | The Overview's head shows the fingerprint, small, beside the name, as a link "Fingerprint of acme/rocket" to `/acme/rocket/fingerprint`, titled "Fingerprint · acme/rocket · BuhTig". The page shows the picture, marked "For fun", with 5 strands to a ring and 5 release dots, its genome, and "Which figure shaped which part", whose Strands row reads "31 contributors: 5 strands to a ring." After the reload, the picture and its SVG are the same, byte for byte. The downloads are of 4800 × 7200 pixels, in the page's theme, named `acme-rocket-fingerprint-poster.png` and `acme-rocket-fingerprint-poster.svg`, and end with `buhtig.example/acme/rocket/fingerprint`. The server receives no request for a picture. `/acme/rocket/Fingerprint/x` redirects to `/acme/rocket/fingerprint`. The private repository's page says "A fingerprint is drawn only of a public repository." and asks for none of its figures. |
| AC-33 | Public mode. `mona` signs in, without a PAT, in a browser in UTC+2. In the last 52 weeks she contributed in 50 of the weeks: 30 commits to her own public repository `mona/tool`, 90 to `acme/rocket`, someone else's public repository, and 70 contributions to a private repository, which her GitHub profile counts. 12 of her 20 pushes of the last 90 days were made from 22:00 to 06:00 in UTC+2. She opens the account menu, then Developer DNA. | `/-/me/dna` opens, titled "Developer DNA · BuhTig", headed "Developer DNA" and marked "For fun". "Your archetype" shows The Open Source Hero, No. 4 of 13, "75% of commits, pull requests and reviews in others' public repositories, 90 of 120", "Also: The Night Owl, The Machine", then Consistency 96%, Exploration 25% and Collaboration 75%, each with its figure in words, and "For fun, not an assessment of skill". The page says that 70 contributions to private repositories are left out, shows her contributions per week, her commits by language and her pushes in "UTC+2", and names no repository. GitHub receives the query with her sign-in credential alone, and the shared cache holds nothing of it. A visitor who opens `/-/me/dna` is asked to sign in. |
| AC-34 | Public mode. `hubot` saved a classic PAT with the `read:user` scope. He opens his Developer DNA, turns on "Include private contributions", then revokes the PAT on GitHub, and an hour later, past `cache.ttl`, opens his DNA again. | Before he turns it on, his DNA is of public activity, read with his sign-in credential, and the page offers "Include private contributions", off, saying that a card shared then shows figures of private work. Turned on, his DNA counts his private contributions, and its card says "Includes private contributions". After the revocation, he stays signed in: the page says that GitHub rejected his token, and shows his public DNA. Settings shows the token as rejected, and the cache no longer holds what the PAT read once he removes it. A user without a valid PAT is not offered the choice. |
| AC-35 | Public mode. `mona` opens her Developer DNA, chooses Holo, Dark and Trading card, then "Share a link". A visitor opens the link, and a chat tool reads it. Mona then chooses Retro and "Update shared card", later "Stop sharing", then shares again and deletes her data. In private mode, another user opens their DNA. | The link is `/-/dna/{id}`, with an id of 22 characters. The visitor sees "Developer DNA of mona", marked "For fun", the card as of when she shared it, with its alt text, and "Make your own Developer DNA", which leads to `/-/me/dna` and asks them to sign in. The chat tool's preview shows the card, titled "Developer DNA of mona". The page, `/-/api/dna/{id}` and `/-/card/-/dna/{id}` ask not to be indexed, name no repository, and send nothing to GitHub. After the update, the same link shows the Retro card. After "Stop sharing", all three are 404; after the deletion, the new link is 404 too, and the database holds nothing of her. In private mode, the page offers the card for download alone, and sharing is 404. |
| AC-36 | Public mode. `mona`, of AC-33, opens the account menu, then Your profile, then her Developer DNA from it. A visitor opens `/-/me`, then `/-/u/mona`. | `/-/me` opens, titled "Your profile · BuhTig" and headed "Your profile". It shows "mona's year on GitHub": her contributions, in 50 of the 52 weeks, her streaks, her commits by language, `mona/tool` among her most starred repositories and `acme/rocket` as the one she contributed to most, and a passport with a stamp for each, `mona/tool` marked "Own", each with the day of her first contribution to it. It says that 70 contributions to private repositories are left out, and names none. GitHub receives one query between the two pages, with her sign-in credential, and the shared cache holds nothing of it. The visitor is asked to sign in at `/-/me`; `/-/u/mona` says that no profile is published there, and `/-/api/u/mona` is 404. |
| AC-37 | Public mode. `mona` turns on "Publish your profile". A visitor opens `/-/u/MONA`, and a chat tool reads `/-/u/mona`. An hour later, past `cache.ttl`, she has contributed again and opens her profile. Later she turns publishing off, publishes again, and deletes her data. `hubot`, a token user, includes private contributions and publishes. | Her page shows the link `/-/u/mona`, her card and "Update now". The visitor sees "mona's year on GitHub" as of when she published, at `/-/u/mona`, and "See your own profile", which leads to `/-/me`. The preview shows the card, titled "mona's year on GitHub". The page, `/-/api/u/mona` and `/-/card/-/u/mona` ask not to be indexed, and send nothing to GitHub. Once she opens her profile again, what she publishes is as of then, though she chose nothing. Turned off, all three are 404 at once; after the deletion, they are 404 again, and the database holds nothing of her. Hubot's published profile and its card count none of his private contributions. |
| AC-38 | Private mode. A visitor opens `/-/u/mona`; a signed-in user opens `/-/me`. | The visitor is asked to sign in. The user sees their profile, and the page says that no profile is published on this instance; publishing, `/-/api/u/{login}` and `/-/card/-/u/{login}` are 404. |
| AC-39 | Public mode. Visitors opened `acme/rocket`, a public repository written in Rust, which passed 1,000 stars 3 days ago and had 20 commits in the last 4 weeks, and `acme/plain`, with no commits lately. `hubot`, a token user, opened the private `octo/secret`, and the public `kin/open`, with his PAT alone. A visitor opens the home page, then Explore, chooses Stars, then Rust, then Back, and Share on `acme/rocket`; a chat tool reads `/-/explore`. More repositories are opened that day, and the next. | The home page shows the repository of the day, `acme/rocket`, as having passed 1,000 stars, with a link to Explore, and fetches no card. Explore lists `acme/rocket` by its commits, then both by their stars, then `acme/rocket` alone, at `/-/explore?sort=stars&language=Rust`, and Back shows both by their stars again. Share offers `acme/rocket`'s link and its card. `octo/secret` and `kin/open` show nowhere. The preview names `acme/rocket` and shows its card, and the page may be indexed. Nothing asked GitHub. The repository of the day stays `acme/rocket` all day, and the next day is another. |
| AC-40 | Private mode; then public mode, with `explore.hidden` of `["ACME"]`, on a day whose repository was `acme/rocket`. | In private mode, a visitor who opens `/-/explore` is asked to sign in; a signed-in user is told that this BuhTig has no Explore, the palette does not offer it, the home pages ask for no repository of the day, and `/-/api/explore` and `/-/api/explore/today` are 404. With `acme` hidden, none of its repositories is listed, and the day's repository is another. |
| AC-41 | Public mode, `cache.ttl` of 15 minutes. `acme` has 80 repositories, 30 of them active. Of the 25 most-starred, GitHub has no report of `docs`, which has no files that name packages either; `rocket` names `lodash` 4.17.15 itself, and `relay` a range of `left-pad`. `mona`, signed in without a PAT, opens `/orgs/acme/insights/dependencies`, reads more, then downloads the CSV. A visitor opens the tab. An hour later, with nothing pushed, mona opens it again. | The packages fill in as GitHub makes each report. The tab says that it covers the 25 most-starred of 30 active repositories and leaves out 50, and names `docs` as without a report. `lodash` is direct, with its advisories, their severities, and the version that fixes each; `left-pad` is "Not checked". After reading more, it covers all 30. The file's name says 29 of 30 repositories. The visitor sees the same, and nothing is sent to GitHub for them but the dashboard's own figures. An hour later, no report is asked for again. |
| AC-42 | As AC-41, after mona read `acme`. mona opens `/acme/rocket/network/dependencies`, then a fork of their own, `/mona/rocket/network/dependencies`. A visitor opens both, and then `/acme/docs/network/dependencies`. | For `acme/rocket`, GitHub is asked for no report again, and `lodash` is direct, with its advisories, for mona and for the visitor. mona's fork, which `acme`'s tab leaves out, shows its packages once GitHub has made its report, and the visitor then sees them too. Of `docs`, the visitor is told that GitHub gave no report and that no files in it name packages. |
| AC-43 | Public mode. The dependency graph of `mona/launcher` is off. It has a `Cargo.lock`, a `Cargo.toml` beside it, and `android/build.gradle.kts`. mona opens `/mona/launcher/network/dependencies`, then a visitor does. mona turns the graph on, and once GitHub has read the repository, opens the tab again. | mona sees the packages of `Cargo.lock`, each direct or indirect, with their advisories. The tab says that GitHub gave no report, that it read `Cargo.lock`, and that it can't read `android/build.gradle.kts`. The visitor sees the same, and GitHub is asked for nothing of the repository's dependencies for them. Once the graph is on, the packages are those of GitHub's report, and the tab names no files. |

---

## 8. Out of scope

These items are not part of this release; they are candidates for later versions:

- Dashboards of other people's accounts, by username. Only repositories and organizations have dashboards (FR-SRCH-06). A signed-in user's profile and Developer DNA are their own alone, and no one can ask for another's (FR-PROF-01, FR-DNA-01, OI-10, OI-13); others see only the profile that a user publishes (FR-PROF-10).
- Trending on GitHub, and ranking repositories by the stars they gained. Explore tells what is busy on the instance alone, from what its shared cache holds (FR-EXPL-01).
- GitHub Enterprise Server and hosts other than github.com.
- Any write action on GitHub.
- Rendering READMEs or any other Markdown or HTML from GitHub.
- Data that needs bulk crawling or elevated access, such as star history and traffic (views and clones).
- Real-time updates through webhooks, notifications, and email.
- Custom dashboard layouts, comparisons of more than two resources or of a repository with an organization, and exporting data other than a repository's or an organization's dependencies (FR-DEP-08). The summary cards and badges of §4.14 are the only images BuhTig's server exports; Roast or toast's, a year in review's, a fingerprint's, and the cards' videos and GIFs are drawn in the browser (FR-ROAST-09, FR-HIGH-13, FR-FING-06, FR-SHARE-21).
- Widgets for other sites to frame. No page of BuhTig's may be framed (NFR-SEC-07); other sites show its cards and badges instead (§4.14).
- An administration UI, teams, and sharing private dashboards with other users. A Developer DNA card that counts private contributions shares their figures alone, by its user's choice (FR-SHARE-22).
- Native mobile apps and a public API.
- Horizontal scaling, partitioning, external caches, and queues. These are excluded by design (CON-05, CON-06).

---

## 9. Open issues

| ID | Question | Working answer until resolved |
|---|---|---|
| OI-01 | Which file format and default location should the config file use? | Decided at design time. It must be a human-readable text format that allows comments (FR-CFG-08). |
| OI-02 | Does "no secret" mean the config file must contain no secrets at all? | No (A-01). If it does, GitHub sign-in and encrypted token storage need a different design, because both depend on secret values. |
| OI-03 | Is the reading of "private and public" in A-02 correct? | Yes, as specified in §4.7. |
| OI-04 | What is the minimum supported PostgreSQL version? | The oldest major version still supported by the PostgreSQL project at release, unless the chosen ORM requires a newer one. |
| OI-05 | Should "Surprise me" (FR-SRCH-10) ship? | Only if time allows. |
| OI-06 | What are the wordmark and visual identity? | A design task, within CON-10. |
| OI-07 | Should sign-in optionally request broader GitHub permissions so private data works without a PAT? | No (A-03). Sign-in stays minimal, and private access stays under each user's explicit control. |
| OI-08 | Should the link preview of a link that shares Roast or toast (FR-ROAST-08) show its lines? | No, for now (FR-ROAST-06). The server would have to choose them by Table 4-4 too, from the shared cache, so that the preview and the page agree. |
| OI-09 | Should an organization have a fingerprint? | No, for now (FR-FING-01). Its dashboard's figures may be of only some of its repositories (FR-ORG-08), and the rules would need figures of its own, such as when its repositories were created and what they are written in. |
| OI-10 | Should anyone be able to see a Developer DNA of a username, as a page or a card? | No, for now (FR-DNA-01). It tells of a person, so it is theirs to choose to share (FR-SHARE-22); a DNA of anyone by username would tell of people who never chose it. |
| OI-11 | Should The Night Owl come from when commits were made rather than pushed? | No, for now (Table 4-10). GitHub's events tell when a user pushed, in UTC, for the last 90 days, and a few hundred of them at most; commit times would take a request for each repository and tell each committer's clock, not the user's time zone. |
| OI-12 | Should BuhTig list published profiles, as a hall of fame? | No, for now (FR-PROF-10). A profile is published to those its user gives its link to; a list would show people to those they never chose, so published pages ask search engines not to index them, and BuhTig lists none. |
| OI-13 | Should `/-/u/{login}` show a profile of any username, without its user publishing it? | No, for now (FR-PROF-10). It is not found until its user publishes their profile; one of anyone by username would tell of people who never chose it, as OI-10 says of a DNA. |

---

## Appendix A. Traceability to the brief

| Brief item | Covered by |
|---|---|
| Create GitHub dashboard | §4.3, §4.4, §4.9 |
| Named BuhTig | §1.2, UI-04, CON-10 |
| Animation | §4.10, NFR-PERF-05, NFR-UX-02 |
| PostgreSQL, auto-migrate, no partition, ORM | CON-02 to CON-05, §4.12, §5 |
| Private (sign-in required) and public | §4.7, A-02 |
| Sign in with GitHub; personal access token optional for signed-in users | §4.5, §4.6, A-03 |
| Simple architecture | CON-06, §2.1, NFR-MNT-01 |
| Single config file; no env, no secret, no vault | CON-07, §4.11, Table 4-3, A-01 |
| UI like Google; enter a repository or organization URL | §3.1, §4.1, §4.2 |
