# BuhTig

BuhTig turns a GitHub repository or organization URL into an animated dashboard. It is
one application plus one PostgreSQL database, configured by one file. What it must do is
in [SRS.md](SRS.md).

- `src/BuhTig`: the server (Rust). It serves the UI, talks to GitHub and PostgreSQL, and
  draws summary cards of dashboards and comparisons, and repositories' badges, in fonts it
  embeds: the wordmark's, and Noto Sans, under the SIL Open Font License (`fonts/`).
- `src/BuhTig.Angular`: the UI (Angular). It is built into the server, not deployed on
  its own. It looks like GitHub, after its open-source Primer design system, and sets its
  wordmark in Bricolage Grotesque, under the SIL Open Font License (`public/fonts/OFL.txt`).

## Screenshots

On real GitHub data. Like BuhTig, the dashboards follow your light or dark theme.

A repository's dashboard, of [tokio-rs/axum](https://github.com/tokio-rs/axum):

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/repository-dark.png">
  <img src="docs/screenshots/repository.png" alt="BuhTig's dashboard of tokio-rs/axum: stars, forks, issues and pull requests, a year of commit activity, and the repository's description, license, releases and contributors beside them">
</picture>

An organization's dashboard, of [tokio-rs](https://github.com/tokio-rs):

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/organization-dark.png">
  <img src="docs/screenshots/organization.png" alt="BuhTig's dashboard of the tokio-rs organization: its repositories, total stars and forks, top language and members, its most popular repositories, and its people, languages and topics beside them">
</picture>

The home page, as a visitor sees it:

<img src="docs/screenshots/home.png" alt="BuhTig's home page: the wordmark, the line &quot;Every GitHub repository, at a glance&quot;, a box for a repository or organization URL and a Show dashboard button">

## Sharing

Each public dashboard has a summary card, which its links show in chat tools and on social
sites, and which READMEs can show too: `/-/card/{owner}/{repo}` or `/-/card/{org}`. It takes:

- `?layout=compact` for a card about a README's column wide, 800 pixels, and as tall as what
  it shows, rather than 1200 × 630;
- `?theme=` for another of BuhTig's themes: `dark`, `contrast` (high contrast), `muted` or
  `glass`, each also in a dark version, as `contrast-dark`;
- `?bg=0d1117&fg=e6edf3&accent=2f81f7` for colors of your own, in place of the theme's: six
  lowercase hexadecimal digits each, for the background, the text and the accent. Colors whose
  text or accent would have a contrast of less than 4.5:1 with the background are refused, with
  400;
- `?format=png` for a PNG rather than an SVG;
- `?show=` to choose its figures, in any order: of a repository, `stars`, `forks`, `issues`,
  `pulls`, `release` and `activity`; of an organization, `repositories`, `stars`, `language`
  and `top`;
- `?animate=1` for an SVG whose numbers count up and whose chart draws in as it is shown,
  except for readers who ask for reduced motion, or when `ui.animations` is `false`.

A comparison of two public repositories, or of two organizations, has a card too:
`/-/card/-/compare/{owner}/{repo}...{owner}/{repo}` or `/-/card/-/compare/{org}...{org}`. It
puts both sides' figures in pairs, with the difference between them, and for repositories both
commit activities on one scale, the first side's line solid and the second's dashed. It never
says which is better. It takes `?theme=`, colors of your own and `?format=png`, but comes in
one layout, with all its figures and no entrance. Share, on the comparison, offers it once
both sides are public.

A dashboard's Highlights have a card too, of their last 52 weeks, at their tab's path under
`/-/card`: `/-/card/{owner}/{repo}/pulse` or `/-/card/orgs/{org}/insights`. A repository's shows
its commits, its busiest week and day, its longest streak, its releases, its peak hour (over all
its history, in committers' local time) and its commits per week. An organization's shows the
commits of the repositories compared, its busiest week, its most active and fastest-growing
repositories, and how many it created. It names no one. It takes `?theme=`, colors of your own,
`?format=png` and `?layout=portrait`, for 1080 × 1920 rather than 1200 × 630, for a story. It is
drawn only from what BuhTig fetched for the Highlights within `cache.ttl`, and never asks GitHub,
so it is there only while someone has opened them lately, and is 404 otherwise. Share, on the
Highlights, offers it to copy or download, but with no code for READMEs and no badge.

Share also offers the summary card, and on Highlights their card, as a video and as a looping GIF
for social posts, in the theme, colors and layout chosen: the summary card's numbers count up and
its chart draws in, as with `?animate=1`, and Highlights come in one figure at a time. They are
made in the browser from the card's SVG, a few seconds each, and the server draws nothing more.
The video is MP4 where the browser records it, and WebM elsewhere, as its button says. Neither is
offered when `ui.animations` is `false`.

A public dashboard with a recent milestone has a milestone card too, for 30 days:
`/-/card/-/milestone/{owner}/{repo}` or `/-/card/-/milestone/{org}`. It celebrates the latest
of them large, such as "10 years", "100th release" or "1,000 stars", with its day and a little
confetti. It takes `?theme=`, colors of your own and `?format=png`, but comes in one layout. It
is drawn from what the shared cache holds, however old, and never asks GitHub, and is 404 when
the cache holds no recent milestone. Share, on the dashboard, offers it while it lasts, instead
of the summary card if you choose, to copy or download, with no code for READMEs.

A public dashboard also has an archetype card of its personality, for fun:
`/-/card/-/archetype/{owner}/{repo}` or `/-/card/-/archetype/{org}`. It shows the archetype, such
as The Machine, with its emblem and its number in the set ("No. 7 of 11"), the figure it comes
from, the others that hold, and the scores as labelled bars, and names no one. It takes
`?theme=`, colors of your own, `?format=png` and `?layout=portrait`, for a story. It is drawn by
the same rules as the dashboard's Personality section, from what BuhTig fetched for the dashboard
within `cache.ttl`, and never asks GitHub, so it is 404 unless someone has opened the dashboard
lately. Share, on the dashboard, offers it instead of the summary card if you choose, to copy or
download, with no code for READMEs, and posts it as "acme/rocket is The Machine: commits in 50 of
the last 52 weeks".

Share, in the dashboard's header, copies the link and the card, or downloads the card, in
either layout and any theme, and copies the card's Markdown or HTML, linked to the dashboard.
For a public dashboard, it also posts the link with a line of its figures, such as "tokio-rs/axum:
1,234 stars, 567 commits in the last 52 weeks": copied as text, on X, Bluesky or LinkedIn by
plain links that load nothing from them until you follow one, or, where the browser has one, as on
a phone, through the system share sheet with the card attached.
Its Custom theme picks colors of your own, which your browser remembers, and says why it
refuses any that would be hard to read. Its HTML for both themes shows the light or dark version
of the theme, as the reader's system is:

```html
<a href="https://buhtig.example.com/tokio-rs/axum"><picture><source media="(prefers-color-scheme: dark)" srcset="https://buhtig.example.com/-/card/tokio-rs/axum?theme=dark&amp;layout=compact"><img src="https://buhtig.example.com/-/card/tokio-rs/axum?layout=compact" alt="Summary card of the GitHub repository tokio-rs/axum: its stars, forks, open issues and pull requests, latest release, and commit activity."></picture></a>
```

Each public repository also has badges, which READMEs and other sites can link to and which
keep themselves up to date: `/-/badge/{owner}/{repo}/stars.svg`, and `commits.svg` (commits in
the last 4 weeks), `release.svg` (the latest release) and `pulls.svg` (open pull requests).
`heartbeat.svg` draws the commits of each of the last 12 weeks as a line that spikes in busy weeks
and lies flat when the project is quiet or archived, beside the commits of the last 4 weeks. Its
line beats a few times, for under 5 seconds, except for readers who ask for reduced motion or
when `ui.animations` is `false`.
Badges are in colors that read on light and dark pages alike, or take `?theme=` and colors of
your own as cards do, to match the page they're on. Share, on a repository's dashboard, copies a
badge's Markdown or HTML, linked to the dashboard:

```markdown
[![Stars of tokio-rs/axum, on BuhTig](https://buhtig.example.com/-/badge/tokio-rs/axum/stars.svg)](https://buhtig.example.com/tokio-rs/axum)
```

Cards and badges show only repositories and organizations that someone opened on the
instance, however long ago. They keep themselves up to date: they ask GitHub for each figure
at most once per `cache.ttl` between them, however many people see them, and only for the
figures they show. While GitHub is unreachable, they show the last figures they had, and a
card's "As of" date is the day of its oldest. BuhTig's themes are files in
[`src/BuhTig/themes`](src/BuhTig/themes), where you can propose one. To turn badges off, and keep cards to what
BuhTig fetched in the last `cache.ttl` without ever asking GitHub for them, set
`[sharing] embeds = false`. Private instances have neither.

Each dashboard's Highlights tab, at `/{owner}/{repo}/pulse` or `/orgs/{org}/insights`, sums up
the last 52 weeks in one panel to screenshot and share: commits, the busiest week and weekday,
the longest run of weeks with commits, releases, top committers and peak hours, or, for an
organization, its most active and fastest-growing repositories. The panel names what it shows
and where it is from, in the light or dark theme.

"Play the year in review", above the panel, tells the same figures as a story at
`/{owner}/{repo}/pulse/review` or `/orgs/{org}/insights/review`: full screen, one figure a
slide, ending on the whole panel. Step through it with a tap, a swipe, the arrow keys or its
buttons, or press Play to move on every 6 seconds until you pause it. Each slide downloads as
a 1080 × 1920 image for a story, drawn in your browser and naming no one. It asks GitHub for
nothing that Highlights don't, and its code loads apart from the home page's. In December the
home page offers one to everyone.

An organization's Dependencies tab, at `/orgs/{org}/insights/dependencies`, is an inventory of the
packages its repositories are built from: versions, licenses, whether a repository names the
package itself, known vulnerabilities from GitHub's reviewed advisories, and which repositories use
it. It covers the 25 most-starred active repositories at first and 25 more at a time, and always
says how many of how many. Filter it by name, ecosystem, license, direct or vulnerable, and
download it all as CSV or SPDX 2.3, written in your browser. A repository has the same tab of its
own, at `/{owner}/{repo}/network/dependencies`, for any repository you can see. Where GitHub has no
dependency report, as when a repository's dependency graph is off, BuhTig reads the repository's own
files instead, and says which: lockfiles of Cargo, npm, pnpm, Yarn, uv and Poetry, `go.mod`,
`requirements.txt`, .NET projects, and manifests without a lockfile. It names those it can't read,
such as Gradle's and Maven's. "None found" is said only of versions
that were looked up, and means that GitHub lists nothing, not that the package is safe: version
ranges can't be checked, and malware, which GitHub lists apart, isn't included. Visitors see what
signed-in users have read lately.

Dashboards also call out streaks and milestones, from what they read anyway, so that they cost
no request to GitHub. A repository's commit activity tells its current run of weeks with
commits, which the week in progress doesn't break until it ends, and a record week while it is
recent; the Activity tab adds the longest run of the last 52 weeks. Releases are marked at
milestones, such as the 100th. An organization's repository list marks the repositories on a
run of 4 weeks or more, once their sparklines load. Below the Overview's figures, a repository
or an organization calls out its milestones of the last 30 days: its anniversary, such as "10
years old this week", a milestone release, and the round numbers its figures passed, such as
"Passed 1,000 stars on Dec 2": stars and forks from 100, contributors and an organization's
repositories from 10, at 1 or 5 times a power of 10. GitHub doesn't date those figures, so
BuhTig keeps, with what it cached, the day a fetch first saw one past a round number that the
previous fetch saw below it; a repository opened for the first time celebrates nothing.

Each dashboard's Overview ends its sidebar with a personality, for everyone and for fun: an
archetype, such as The Shipmaster (12 or more releases in the last 52 weeks) or The Machine
(commits in 48 or more of the last 52 weeks), with a few scores, such as Consistency, each a meter
with its figure in words. Fixed rules, written ahead, choose the first archetype that holds, the
rarest first, and list the others that hold; with none, it is The Free Spirit. It reads only what
the Overview reads anyway, and names no one. The Night Owl, from a repository's punch card,
holds only once its Highlights have fetched it, since only they ask GitHub for it.

A public repository also has a fingerprint, for fun: a picture drawn from its figures by fixed
rules, the same every time for the same figures, at `/{owner}/{repo}/fingerprint`, which a
small copy beside its name on the Overview links to. A ring for each of the last 52 weeks,
heavier for more commits, twists round with when they were made, is colored by its languages,
swells at the hours of the day with the most commits, has a strand for every so many
contributors, and has a dot for each recent release. The page says which figure shaped which
part, in words, beside a labelled genome of its languages, weeks and contributors, and offers
the picture as SVG or PNG, drawn in your browser, as a README banner, a social banner, a phone or
desktop wallpaper, or a 16 × 24 inch poster.

Signed in, you have a Developer DNA at `/-/me/dna`, which the account menu, the command palette
and the home page lead to: an archetype from a set of 13, such as The Night Owl or The Machine,
with a few scores, from your own activity in the last 52 weeks, for fun, not an assessment of
skill. Fixed rules on the server choose it, and each archetype and score names the figure it
comes from. Beside it are your contributions per week, your commits by language and a punch
card of when you pushed, in your time zone. It is only ever your own: no one can ask for
anyone else's. It is of your public activity, read with your sign-in, unless you have a
personal access token and choose to include private contributions, which needs its `read:user`
scope. What it reads is cached as yours alone. Its card comes in four frames, Classic, Holo,
Retro and Blueprint, in BuhTig's themes, large or as a trading card, to download, or to share
at a link that no one can guess, `/-/dna/{id}`, with a "Make your own" link of its own. A shared
card keeps only what it shows, names none of your repositories, asks search engines not to
list it, and lasts until you stop sharing it or delete your data. Private instances share no
card.

Your profile, at `/-/me`, is your own last 52 weeks on GitHub, laid out as Highlights are: your
contributions per week with your longest and current streaks, your commits by language, your
most starred repositories and those of others you contributed to most, your pull requests,
reviews and latest releases, and a passport, with a stamp for each public repository you
contributed to, dated by your first contribution to it in those weeks. It reads the same query,
from the same cache, as your Developer DNA, so opening both asks GitHub once. Only you see it,
until you turn on "Publish your profile": anyone with its link, `/-/u/{login}`, then sees what
it shows of your public activity, never anything private, with a card for link previews. BuhTig
keeps what you publish, updates it as you open your profile, or at once with "Update now", lists
it nowhere, and asks search engines not to index it. Turned off, or once you delete your data,
it is gone at once. Until you publish it, `/-/u/{login}` is not found, whoever's login it is.
Private instances publish no profile.

Compare, in a dashboard's header, puts it side by side with another repository, or another
organization, at `/-/compare/{owner}/{repo}...{owner}/{repo}` or `/-/compare/{org}...{org}`:
their figures in pairs, with the difference between them, both commit activities on one chart
and their languages, or, for organizations, their repositories, stars, forks, top languages and
last pushes. It shows how they differ, never which is better. Each side shows only what the
viewer may see of it, as its dashboard would. Share, beside its heading, copies its link and,
once both sides are public, offers its summary card.

To try BuhTig at once, open the demo at `/-/demo`, which the home pages offer while the instance
has nothing else to try: the dashboards and all their tabs, on sample data of a made-up
organization, Acme Corp, and its repositories. The data is made in the browser, labelled as
sample data on every page, and never comes from GitHub or goes to BuhTig's server, so it is
neither cached nor counted against a visitor's limit. In private mode, it is behind sign-in, as
the dashboards are.

"Surprise me", on a visitor's home page, opens the dashboard of a public repository or
organization that someone opened on the instance, picked at random; now and then its label names
the repository's language, as "Surprise me in Rust". The browser remembers the last 50 it
opened, and passes over them while there are others. Once a surprise's dashboard is open, BuhTig
adds a line about it, such as how many of its commits landed on weekends, from what it has
cached of it. The wordmark dresses up on a few days: the turn of the year, BuhTig's anniversary
on 20 October, and Programmers' Day. On the day a repository or an organization turns a year
older, its dashboard's avatar wears a party hat. Neither picking nor telling ever asks GitHub
for anything. Each dashboard's Overview also offers "Roast or toast": turned on, it gives up to
three lines of praise from the figures the dashboard reads anyway, such as "Closes what it
opens: 92% of its issues are closed, 1,204 of 1,310", or, for those who choose Roast, of gentle
teasing. The lines are BuhTig's own, chosen by fixed rules; each names its figure, and none
names a person. Share in the box copies a link that opens the Overview with the lines in that
tone, such as `/owner/repo?tone=roast`, even for someone who has not turned it on, and offers an
image of the lines, drawn in the browser, to copy or download with its alt text. Link previews,
cards and badges never show the lines.

Explore, at `/-/explore`, lists the public repositories that people opened on the instance: by
their commits in the last 4 weeks, by their releases and milestones of the last 30 days, or by
their stars, in one language or all, each with its Share. Each day it picks one of them as the
repository of the day, the same for everyone, and says why it is worth a look, such as a round
number of stars just passed or a release last week. The visitor's home page shows it below the
search box, and the signed-in home page beside the dashboards. Explore shows what is busy on the
instance, from what it has cached however long ago, never what trends on GitHub, and it asks
GitHub for nothing.

BuhTig works by keyboard alone. ⌘K, or Ctrl+K off Apple's systems, opens a command palette on
any page: type a GitHub URL or `owner/repo` to open its dashboard, or a word to find one of your
pins or your history, a tab of the dashboard shown, Refresh, Pin, Copy link, Open on GitHub, or
one of BuhTig's pages. `?` lists every key, and on a dashboard `g` then a letter opens a tab, as
`g i` for Issues. In a year in review, ← and → move between slides, Home and End go to the first
and the last, and Esc goes back to Highlights. Keys of a single character, `/`, `?` and `g`,
never fire in a text field, and one setting, on the About page or in the list of keys, turns
them all off.

## Build

```sh
cd src/BuhTig.Angular && npm ci && npm run build
cd ../BuhTig && cargo build --release
```

Build the UI first: a release build embeds it, so `src/BuhTig/target/release/BuhTig` is
the only file to deploy. Cargo warns if the UI has not been built. `npm run build` also
compresses the UI's files, which BuhTig serves compressed, and fails if the home page would
transfer more than its 300 KB budget.

## Run locally

You need PostgreSQL 15 or newer and a config file. BuhTig creates its database on first
start if it does not exist yet, which needs a role allowed to create databases
(`CREATEDB`); otherwise, create an empty one yourself with `createdb buhtig`.

```sh
cd src/BuhTig
cp config.example.toml config.toml && chmod 600 config.toml
```

In `config.toml`, set:

- `server.public_url = "http://localhost:8080"`
- `database.url` for your database
- `github.client_id` and `github.client_secret` of a GitHub OAuth app whose callback URL
  is `http://localhost:8080/-/auth/callback`
- `security.encryption_key`, from `openssl rand -base64 32`

Then run `cargo run` and open <http://localhost:8080>. BuhTig creates its tables on the
first start. Nothing else needs setting up.

Debug builds read the UI from `src/BuhTig.Angular/dist` as they serve it. Run
`npm run watch` in `src/BuhTig.Angular` and reload the page to see UI changes.

## Test

- `cargo test` in `src/BuhTig`. The tests start their own PostgreSQL cluster from the
  PostgreSQL 15+ binaries on `PATH` (or `pg_config --bindir`). They never call GitHub:
  tests that need it get a stand-in, `github::stub` (NFR-MNT-03). The only three tests
  that call the real GitHub, for a public repository, its files and a dependency report, are
  `#[ignore]`d: `cargo test _from_github -- --ignored` runs them.
- `npm test` and `npm run test:scripts` in `src/BuhTig.Angular`.
- **On each release,** add its database to `src/BuhTig/tests/fixtures/schemas`, as the
  README there says, so that the next release is tested upgrading from it.
- **Load test:** `cargo test --release load_test -- --ignored --nocapture` in
  `src/BuhTig`, after building the UI. 100 users at once, half of them signed in, open the
  home page and dashboards served from the cache, with 10,000 users registered. BuhTig
  runs on one worker thread, as on one vCPU. It fails if any answer takes longer than
  300 ms at the 95th percentile, or the process uses more than 1 GB. It takes a few
  minutes, and only a release build says anything about speed.

## Operate

- **Config:** BuhTig reads only its config file, `./config.toml` or the path given with
  `--config`. Restart it after changing the file. `config.example.toml` lists every key and
  its default.
- **TLS:** terminate HTTPS in front of BuhTig, for example in a reverse proxy. BuhTig
  itself listens on plain HTTP at `server.listen`.
- **Compression:** BuhTig compresses what it sends. It serves the UI's files compressed
  with brotli or gzip, as the browser accepts, and gzips other responses of 1 KB or more,
  so the proxy needn't compress anything. The proxy should pass `Accept-Encoding` on, send
  compressed responses as they are, and keep `Vary` if it caches. BuhTig speaks HTTP/1.1,
  over which browsers open at most 6 connections to a host, and a dashboard asks for about
  10 things at once, so have the proxy speak HTTP/2 to browsers.
- **GitHub:** BuhTig only reads from GitHub, through `api.github.com` over HTTPS, and
  signs users in through `github.com`. The Dependencies tabs also download the reports that
  GitHub makes for it from GitHub's storage on Azure, at hosts ending in
  `.blob.core.windows.net`, without any credential: if you restrict outbound traffic, allow
  those too, or those tabs can read nothing new. It checks GitHub's certificate against the root
  certificates built into it, not the host's.
  Requests go through `github.proxy_url` if it is set, and never through a proxy named in
  the environment, so a proxy that inspects TLS does not work. Visitors' requests carry
  the OAuth app's client ID and secret, which earn a higher rate limit than anonymous
  requests. GitHub ignores a client ID it does not know, so check `github.client_id` if
  visitors run into the rate limit soon. Repository dashboards also count issues and pull
  requests with GitHub's search API, which has a separate, much lower rate limit: up to
  four searches per repository per `cache.ttl` (open, merged and closed pull requests, and
  closed issues). When it runs out, the stat cards and the issues and pull requests widget
  show cached figures, or an error until it resets. GitHub
  computes a repository's commit activity when it is first asked for, so its chart may say
  "Calculating on GitHub…" for up to a minute while BuhTig asks again. GitHub does not list
  the contributors of its very largest repositories, and their dashboards say so. A
  repository's Highlights ask GitHub for two more statistics per `cache.ttl`, its
  contributors' commits by week and its punch card, which may say "Calculating" too.
  BuhTig keeps only the last 52 weeks of the first, which GitHub gives for all of a
  repository's history. GitHub counts no merges there and lists at most 100 authors, and
  for the very largest repositories counts neither, which Highlights say.
- **Sign-in:** users sign in with their GitHub account. GitHub asks them to let BuhTig
  identify them, and grants it nothing more: no private repositories or organization data,
  and nothing to write. Open BuhTig at `server.public_url`, since a sign-in started at
  another address cannot finish. When `access.allowed_users` lists logins, only those
  users may sign in, and anyone else sees a "not allowed" page. A session ends after
  `auth.session_idle_timeout` without use, `auth.session_max_age` after sign-in, or when
  the user signs out. A user is signed out everywhere once GitHub rejects their sign-in, as
  when they revoke BuhTig's access on GitHub, and everyone is signed out when
  `security.encryption_key` changes. BuhTig sets two cookies: the session's, and one that
  keeps a sign-in's state for 10 minutes. Both are `Secure`, unless `server.public_url` is
  `http://localhost`. Each client may have 10 sign-ins checked with GitHub a minute; past
  that, BuhTig asks them to wait a minute.
- **Personal access tokens:** a signed-in user may save one personal access token in
  Settings, so that their dashboards include the private repositories and organization
  data it can see. No one needs one. BuhTig asks GitHub about each token before it saves
  it, and saves it only if it is valid and belongs to the signed-in user. Each client may
  have 10 tokens checked a minute. Tokens are stored encrypted with
  `security.encryption_key`, and are never shown or logged. When the key changes, users are
  signed out and asked to enter their tokens again. A token that GitHub stops accepting,
  as when it is revoked or expires, is marked invalid: the user's requests go with their
  sign-in again, and BuhTig asks them to replace the token. Replacing or removing a token
  deletes the data cached with it at once.
- **Shortcuts:** for signed-in users, BuhTig remembers the last 20 dashboards they opened,
  only which ones and when, and lets them pin up to 12 with the Pin button in a dashboard's
  header. Their home page lists up to 12 of them beside the search box, pins first. In
  Settings, users can reorder or unpin their pins and clear their history. Housekeeping
  trims each user's history to 20 entries.
- **Recently viewed:** the signed-in home page lists up to 8 public repositories whose
  dashboards were opened on this instance lately, and the visitor's home page suggests the
  first 3 to try. They come from the shared cache alone, never from data fetched with a
  personal access token, and BuhTig asks GitHub nothing for them. The Privacy page says so.
- **Explore:** in public mode, `/-/explore` lists the public repositories of the shared cache,
  up to the 2,000 read last, and the database keeps the name of each day's repository of the
  day for 30 days, so that it stays the same all day, for everyone, and is not picked again soon.
  It lists repositories, never who opened them, and counts no views. To keep a repository, or
  all of an owner's, off Explore and the repository of the day, list it in the config file, as
  `[explore] hidden = ["owner/repo", "owner"]`, whatever its case. Private instances have no
  Explore.
- **Deleting data:** in Settings, once they confirm, signed-in users can delete everything
  BuhTig keeps of theirs: their account, sessions, credentials, the data cached with their
  token or for their Developer DNA and profile, their history, their pins, the DNA card they
  share and the profile they publish.
  This signs them out on every browser. BuhTig stays
  among their authorized OAuth apps on GitHub until they revoke it there, which Settings
  links to, since BuhTig changes nothing on GitHub.
- **Access:** in public mode, the default, anyone may open the home page and the
  dashboards of public repositories and organizations, with public data only, and the
  profiles that users publish. Settings, shortcuts, refreshing a dashboard, the Developer DNA
  and the profile need sign-in. With `access.mode = "private"`,
  every page needs sign-in but the sign-in page, the About and Privacy pages and
  `/-/health`: a visitor is sent to sign in, and then back to the page they opened. In
  either mode, private and internal repositories and private organization data are shown
  only to users whose personal access token can see them on GitHub. GitHub says "not
  found" both of what does not exist and of what the viewer may not see, so BuhTig shows
  one "Not found or private" page, which tells the viewer what they can do: sign in, or
  add a token. Someone who loses access on GitHub loses it in BuhTig once their cached
  copy is `cache.ttl` old and GitHub answers again. A signed-in user may refresh a
  dashboard once a minute, so that it asks GitHub at once.
- **Organizations:** an organization's dashboard reads up to `limits.org_repositories` of
  its repositories, those pushed to most recently, 100 per request to GitHub. A larger
  organization's figures cover only those, and its dashboard says so. Its members widget
  shows only members who make their membership public. GitHub doesn't report how many
  there are, so for an organization with more than 24, BuhTig makes one more request to
  count them. Its Repositories tab shows each repository's commits over the last 26 weeks
  as a sparkline, which costs one request to GitHub per repository, cached as the
  repository's own dashboard's commit activity is. BuhTig asks for a sparkline only once
  its row comes into view, so a page of 25 repositories costs at most 25 requests per
  `cache.ttl`, and a visitor's sparklines count as one load of the organization's
  dashboard. Its Highlights compare the commits of at most 25 of its repositories, the
  most starred of those pushed to in the last 52 weeks that are neither archived nor
  forks, from the same cache as the sparklines: at most 25 more requests per `cache.ttl`,
  which count as one load too. Its Dependencies tab asks GitHub for reports for signed-in
  users only: for each repository, one request to start a report, one or more until it is
  ready, and its download, which can take up to a minute. GitHub starts 100 reports a minute
  for a user, apart from their other requests; past that, the tab waits and goes on by
  itself, so a first reading of 400 repositories takes about 4 minutes. A report is kept for up to 24 hours,
  not `cache.ttl`, while nothing is pushed to the repository, unless someone refreshes the
  dashboard, and a repository's own Dependencies tab shares it. The tab then looks the packages up in GitHub's advisories, up to 100 to a request, at
  most 150 requests per `cache.ttl`. GitHub doesn't say which of a token's permissions the
  reports of private repositories need; when it refuses one, or has none, BuhTig reads the
  repository's own files, with one request for the list of them and one for each that it reads,
  at most 31, and then one per `cache.ttl` while nothing changes. Those of private repositories
  need a token that may read their contents. A repository's contributors past one page, and its
  releases past 100, are counted with one more request each. A comparison reads what its
  two sides' dashboards read for their figures, commit activity and languages, or last
  pushes, from the same cache, and a visitor's counts as one load of each.
- **Cache:** BuhTig keeps the GitHub data it shows in the database, and serves it for
  `cache.ttl` before it asks GitHub again. While GitHub is unreachable or rate-limited,
  dashboards show the latest data they have, with its age. Data fetched with a user's
  personal access token is shown only to that user, and so is what a Developer DNA and a
  profile read, the one thing BuhTig asks of GitHub's GraphQL API, by query alone. A
  published profile is kept apart, in its own table, as of when it was last read. When an organization requires single
  sign-on, or doesn't accept a user's token, the dashboard says so and how to fix it.
- **Visitors:** each visitor may make `limits.visitor_fetches_per_hour` dashboard loads an
  hour that need data from GitHub. Loads served from the cache don't count. While less
  than 10% of visitors' shared GitHub rate limit remains, visitors see cached data only
  until it resets. Signing in lifts both limits, since a signed-in user's requests count
  against their own rate limit. Visitors are told apart by IP address, which BuhTig takes
  from `X-Forwarded-For` only when the request comes from a loopback or private address,
  such as a reverse proxy on the same host or network. Behind a proxy that connects from a
  public address, such as a CDN, or that doesn't set `X-Forwarded-For`, all visitors share
  one limit.
- **Security:** BuhTig refuses a POST, PUT or DELETE that a browser sends from another
  origin's page with `403`. It tells them apart by the `Sec-Fetch-Site` and `Origin`
  headers, compared with `server.public_url`, so a reverse proxy must pass both on
  unchanged. Every response carries a Content Security Policy, under which pages load
  scripts and styles from BuhTig alone, and images from BuhTig and GitHub's avatar host. It
  also carries `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff` and
  `Referrer-Policy: strict-origin-when-cross-origin`, and `Strict-Transport-Security` for a
  year when `server.public_url` is `https`. Don't add a policy of your own in the proxy:
  each page has a nonce of its own, which BuhTig's policy names. Errors give their status
  and nothing of how BuhTig works.
- **URLs:** dashboards live at `/{owner}/{repo}` and `/{org}`, as on GitHub, and their tabs
  at the paths of the matching pages on GitHub: `/{owner}/{repo}/activity`, `/pulse`,
  `/issues`, `/pulls`, `/graphs/contributors`, `/releases` and `/network/dependencies`, and
  `/orgs/{org}/insights`, `/orgs/{org}/repositories`, `/orgs/{org}/people` and
  `/orgs/{org}/insights/dependencies`. So replacing `github.com` with
  BuhTig's host in a GitHub link opens the matching tab: deeper paths redirect to the tab
  that shows the same, such as `/{owner}/{repo}/pull/42` to `/pulls`, `/commits` to
  `/activity` and `/pulse/monthly` to `/pulse`, or else to the dashboard. A
  dashboard switches to the names as GitHub spells them, and follows a repository that was
  renamed or transferred. BuhTig's own pages are under `/-/`, comparisons too, at
  `/-/compare/{owner}/{repo}...{owner}/{repo}` and `/-/compare/{org}...{org}`, which switch
  to GitHub's spelling as dashboards do. An organization's Repositories tab keeps its view in
  the query, in GitHub's parameter names, such as
  `/orgs/{org}/repositories?q=api&type=forks&language=Rust&sort=stars&page=2`, so that a
  filtered link, BuhTig's or GitHub's, opens the same view, Back and Forward go from view to
  view, and Share copies the view shown. It also reads GitHub's qualifiers in `q`, such as
  `lang:rust sort:stars`, and writes them as BuhTig's parameters. What is under `/-/api/`
  serves BuhTig's UI only; it is not a supported API and may change in any release.
- **Link previews:** in public mode, a link to a dashboard or one of its tabs unfurls in
  chat tools with the repository's or organization's name and its description on GitHub, if
  someone opened the dashboard within `cache.ttl`. A link to a comparison unfurls with both
  names, and the comparison's card as its image, if both of its dashboards would. A link to
  Highlights, or to their year in review, unfurls with their own card as its image while there
  is one, and with the dashboard's otherwise. A link to Explore unfurls with the repository of
  the day, why it is worth a look, and its card, and search engines may index it. Previews
  show only public data from the shared cache, and BuhTig never asks GitHub for one. In
  private mode, links have no preview.
- **Motion:** the UI animates, but keeps still for anyone whose browser asks for reduced
  motion, and for everyone when `ui.animations` is `false`. Animations never hold up typing,
  clicking or navigating. Widgets shimmer while their data is on its way. The first time
  each comes into view, its figures count up, its charts draw in and its lists come in one
  item after another. A refresh doesn't play that again.
- **Health:** `GET /-/health` answers `200 ok` while BuhTig can reach its database, and
  `503 unavailable` otherwise. During a database outage, pages show a short "try again"
  notice. BuhTig recovers on its own when the database is back.
- **Logs:** BuhTig logs to stdout at `log.level`: startup, errors, and one line per request
  (method, path, status, duration). Logs never include query strings, cookies or
  credentials.
- **Stop:** on SIGTERM or Ctrl-C, BuhTig stops accepting connections and gives requests in
  flight up to 10 seconds to finish.
- **Upgrade:** replace the binary and restart it. The schema is migrated as BuhTig starts.
  An older BuhTig refuses to start on a schema that a newer one has migrated.
- **Back up:** all state is in the database, so back up the database.
