// What a dashboard says of itself, of access that GitHub keeps from the viewer, and of
// refreshing and pinning it, kept apart from its logic so that it can be translated (NFR-UX-07).
// Each message says what happened and what to do next (NFR-UX-06).

import { exactNumber } from '../format/format';

/** FR-PAT-08: an organization requires single sign-on, before the link to authorize. */
export const SSO_REQUIRED =
  "An organization requires single sign-on for this, and hasn't authorized your GitHub " +
  "access for it yet. Once you've authorized it, reload this page.";

/** FR-PAT-08: the link to where to authorize, when GitHub says where. */
export const AUTHORIZE_SSO = 'Authorize it on GitHub';

/** FR-PAT-08: the link to where to authorize a token, when GitHub does not say where. */
export const AUTHORIZE_TOKEN = 'Authorize your token for the organization on GitHub';

/** FR-PAT-08: an organization does not let the user's token in. */
export const TOKEN_REFUSED =
  "The organization doesn't accept your personal access token. It may require owners to " +
  'approve fine-grained tokens, or forbid tokens that last too long. Ask an owner, or ' +
  'replace the token.';

export const REPLACE_TOKEN = 'Replace token';

/** FR-PAT-07: the user's personal access token no longer works. */
export const TOKEN_REJECTED =
  'GitHub rejected your personal access token, so private repositories are hidden. BuhTig is ' +
  'using your sign-in for public data.';

/** FR-PAT-10: shown from 7 days before the user's token expires, `when` such as "in 3 days". */
export function tokenExpires(when: string): string {
  return `Your personal access token expires ${when}.`;
}

export const REPLACE_BEFORE = 'Replace it before then';

/** FR-DATA-05, FR-DATA-10: saved data, shown while visitors may fetch no more. */
export function heldData(age: string): string {
  return `Showing saved data from ${age}. Visitors have used up this hour's fresh lookups.`;
}

export const SIGN_IN_FOR_FRESH = 'Sign in for fresh numbers';

/** What a dashboard of the demo says above its head (FR-DEMO-04). */
export const SAMPLE_DATA_NOTICE =
  "Sample data: a made-up organization, with its repositories and people. None of it comes from GitHub, and none of it goes to BuhTig's server.";
export const OPEN_REAL_DASHBOARD = 'Open a real dashboard';

/** FR-DATA-05: saved data, shown while GitHub fails. */
export function staleData(age: string): string {
  return `GitHub can't be reached right now. Showing saved data from ${age}.`;
}

/** FR-ACC-05: the heading of a dashboard whose resource GitHub says is not there. */
export const NOT_FOUND_OR_PRIVATE = 'Not found or private';

/** `kind`, such as "repository" or "organization", after its article. */
function aOr(kind: string): string {
  return `${/^[aeiou]/i.test(kind) ? 'an' : 'a'} ${kind}`;
}

/** FR-ACC-05: for a visitor, who may sign in and add a token. */
export function notFoundForVisitor(kind: string, name: string): string {
  return (
    `GitHub didn't return ${aOr(kind)} called ${name}. It may not exist, or it may be private. ` +
    'Sign in and add a personal access token to see private repositories you have access to.'
  );
}

/** FR-ACC-05: for a signed-in user without a personal access token. */
export function notFoundForSignedIn(kind: string, name: string): string {
  return (
    `GitHub didn't return ${aOr(kind)} called ${name} for your sign-in. If it's private, add a ` +
    'personal access token that can read it.'
  );
}

/** FR-ACC-05, FR-PAT-07: for a signed-in user whose personal access token no longer works. */
export function notFoundWithInvalidToken(kind: string, name: string): string {
  return (
    `GitHub didn't return ${aOr(kind)} called ${name} for your sign-in, and your personal access ` +
    "token no longer works. If it's private, replace the token with one that can read it."
  );
}

/** FR-ACC-05: for a token user, whose token GitHub answered for. */
export function notFoundWithToken(name: string): string {
  return (
    `${name} doesn't exist, or your personal access token can't read it. Check the name, or ` +
    'give your token access on GitHub.'
  );
}

export const SIGN_IN_WITH_GITHUB = 'Sign in with GitHub';
export const ADD_TOKEN = 'Add a token';
export const TOKEN_SETTINGS = 'Token settings';
export const SEARCH_AGAIN = 'Search again';

/** FR-SRCH-04: the heading of a dashboard whose name cannot be a repository's or organization's. */
export const NO_SUCH_NAME = 'No such repository or organization';

/** FR-SRCH-04: a name, as of a URL typed by hand, that GitHub would never give anything. */
export function invalidName(name: string): string {
  return (
    `${name} can't be the name of a GitHub repository or organization. Check the address, or ` +
    'search for one.'
  );
}

/** FR-SRCH-06: the heading of the page of an account that is a user's. */
export function userAccount(login: string): string {
  return `@${login} is a user account`;
}

/** FR-SRCH-06: BuhTig has dashboards for organizations, but not for users. */
export const OPEN_A_REPOSITORY =
  "BuhTig shows dashboards for repositories and organizations. Open one of this user's " +
  'repositories instead:';

/** FR-SRCH-06, FR-PROF-10: the link to the profile that the user published, if they did. */
export function seeYear(login: string): string {
  return `See ${login}'s year on GitHub`;
}

export const NO_USER_REPOSITORIES =
  'BuhTig shows dashboards for repositories and organizations. This user has no public ' +
  'repositories, so enter a repository or organization instead.';

/** FR-DATA-10: a visitor who may fetch no more from GitHub, with nothing saved to show. */
export const KEEP_EXPLORING = 'Sign in to keep exploring';
export const VISITORS_HELD =
  "Visitors share a limited number of fresh GitHub lookups each hour, and they're used up for " +
  'now. Sign in to use your own allowance. Dashboards opened recently still load.';

/** FR-DATA-05: GitHub fails, with nothing saved to show. */
export const UNREACHABLE = "GitHub can't be reached";
export const NOTHING_SAVED =
  "BuhTig shows saved data when it has some, but this dashboard hasn't been saved yet. Try " +
  'again in a moment.';

/** The server cannot reach its database. */
export const UNAVAILABLE = 'BuhTig is unavailable';
export const TRY_LATER = "BuhTig can't reach its database right now. Try again in a few minutes.";

export const TRY_AGAIN = 'Try again';

/** FR-NAV-05: a repository that was renamed or transferred. */
export function renamed(from: string, to: string): string {
  return `${from} was renamed. Showing ${to}.`;
}

/** NFR-UX-02: a dashboard that has loaded. */
export function loaded(name: string): string {
  return `${name} loaded.`;
}

/** FR-DATA-06 */
export const UPDATED = 'Updated';

/** FR-DATA-07: the button that fetches a dashboard's data from GitHub anew. */
export const REFRESH = 'Refresh';

/** FR-DATA-07: a dashboard may be refreshed once a minute, `seconds` from now. */
export function refreshIn(seconds: number): string {
  return `Refresh in ${seconds}s`;
}

/** FR-DATA-07: a dashboard fetched from GitHub anew. */
export const REFRESHED = 'Dashboard refreshed';

/** FR-DATA-05, FR-DATA-07: a refresh that GitHub failed. */
export const STILL_SAVED = "GitHub couldn't be reached. Still showing saved data.";

export const REFRESH_FAILED = "BuhTig couldn't refresh this dashboard. Try again in a moment.";

/** FR-PERS-02: the button that pins a dashboard, so that it comes first on the home page. */
export const PIN = 'Pin';
export const PINNED_LABEL = 'Pinned';

/** FR-PERS-02: a dashboard just pinned, or unpinned. */
export function pinned(name: string): string {
  return `Pinned ${name}`;
}
export function unpinned(name: string): string {
  return `Unpinned ${name}`;
}

/** FR-PERS-02: pinning or unpinning a dashboard, as the command palette offers it (FR-KEY-02). */
export function pinCommand(name: string): string {
  return `Pin ${name}`;
}
export function unpinCommand(name: string): string {
  return `Unpin ${name}`;
}

/** FR-PERS-02: a user may pin up to 12 dashboards. */
export const PIN_LIMIT = 'You can pin up to 12 dashboards. Unpin one in Settings first.';

export const PIN_FAILED = "BuhTig couldn't change your pins. Try again in a moment.";

export const OPEN_ON_GITHUB = 'Open on GitHub';

/** FR-SHARE-06: the button that shares a dashboard, and the dialog it opens. */
/** FR-COMP-02: the button that compares the dashboard's resource with another, and its dialog. */
export const COMPARE = 'Compare';
export function compareHeading(name: string): string {
  return `Compare ${name} with…`;
}
export const COMPARE_PLACEHOLDERS = {
  repository: 'Another repository, such as github.com/owner/repo',
  organization: 'Another organization, such as github.com/org',
} as const;

/** FR-COMP-02: why the dialog compares with no such resource. */
export function compareKindOnly(kind: 'repository' | 'organization'): string {
  return kind === 'repository'
    ? 'A repository compares with another repository. Enter a repository URL.'
    : 'An organization compares with another organization. Enter an organization URL.';
}
export function compareWithItself(name: string): string {
  return `That's ${name} itself. Enter another one to compare it with.`;
}

export const SHARE = 'Share';
export function shareHeading(name: string): string {
  return `Share ${name}`;
}
export const LINK = 'Link';
export const COPY_LINK = 'Copy link';
export const LINK_COPIED = 'Link copied';
export const LINK_COPY_FAILED = "BuhTig couldn't copy the link. Select it and copy it yourself.";
export const DONE = 'Done';

/** FR-SHARE-01: the dashboard's summary card, large or compact, in the light or the dark theme. */
export const CARD = 'Summary card';
export const CARD_MODE = 'Light or dark summary card';
export const LIGHT = 'Light';
export const DARK = 'Dark';

/** FR-SHARE-12: BuhTig's themes for cards and badges, and the user's own colors. */
export const CARD_THEME = 'Theme of the summary card';
export const THEMES = {
  default: 'Default',
  contrast: 'High contrast',
  muted: 'Muted',
  glass: 'Glass',
  custom: 'Custom',
} as const;

/** FR-SHARE-14: the editor of the user's own colors, and why it refuses some. */
export const OWN_COLORS = 'Colors of your own';
export const COLOR_NAMES = { bg: 'Background', fg: 'Text', accent: 'Accent' } as const;
export function pickColor(name: string): string {
  return `Pick the ${name.toLowerCase()} color`;
}
export const COLORS_HINT =
  'Text and accent keep a contrast of 4.5:1 at least with the background, so that everyone ' +
  'can read the card.';
export function notAColor(name: string): string {
  return `Enter the ${name.toLowerCase()} as six hexadecimal digits, such as 0d1117.`;
}
/** That the text or the accent reads too little on the background, at `contrast`. */
export function tooLittleContrast(part: 'fg' | 'accent', contrast: number): string {
  // Rounded down, so that what is refused never shows as 4.5:1.
  const shown = (Math.floor(contrast * 10) / 10).toFixed(1);
  return part === 'fg'
    ? `The text has a contrast of only ${shown}:1 with the background. It needs 4.5:1 at ` +
        'least, so that everyone can read it.'
    : `The accent has a contrast of only ${shown}:1 with the background. It needs 4.5:1 at ` +
        "least, since BuhTig's mark and a badge's figure are drawn with it.";
}
export const CARD_LAYOUT = 'Layout of the summary card';
export const LARGE = 'Large';
export const COMPACT = 'Compact';
/** FR-SHARE-16: how the card of Highlights is laid out, for a link preview or a story. */
export const LANDSCAPE = 'Landscape';
export const PORTRAIT = 'Portrait';
/** FR-SHARE-09: the code that shows the card elsewhere, which may follow the reader's theme. */
export const CARD_CODE_FORMAT = "Format of the summary card's embed code";
export const BOTH_THEMES = 'Both themes';
export const COPY_IMAGE = 'Copy image';
export const CARD_COPIED = 'Card copied';
export const CARD_COPY_FAILED = "BuhTig couldn't copy the card. Download it instead.";
export const DOWNLOAD_PNG = 'Download PNG';
export const DOWNLOAD_SVG = 'Download SVG';

/**
 * FR-SHARE-21: the summary card, or Highlights', coming in, as a video in the format the browser
 * records, which the button says, or as a GIF, made in the browser.
 */
export function downloadVideo(format: string): string {
  return `Download video (${format})`;
}
export const DOWNLOAD_GIF = 'Download GIF';
export const RECORDING_VIDEO = 'Recording video…';
export const MAKING_GIF = 'Making GIF…';
export const VIDEO_FAILED = "BuhTig couldn't make the video. Try again, or download the GIF.";
export const GIF_FAILED = "BuhTig couldn't make the GIF. Try again, or download the PNG.";
export const VIDEO_STOPPED =
  'The video stopped when the page was hidden. Keep the page in view while it records.';
export const ANIMATED_UNAVAILABLE =
  "BuhTig couldn't load what makes videos and GIFs. Reload the page to try again.";

/** FR-FING-08: when a fingerprint's code fails to load. */
export const FINGERPRINT_FAILED = "The fingerprint couldn't open. Reload the page to try again.";

/** FR-SHARE-03: a dashboard that has no card, such as one fetched with a PAT. */
export const NO_CARD =
  'No summary card of this dashboard right now. Cards show only public data that BuhTig ' +
  'fetched without a personal access token, and private instances have none.';
/** FR-SHARE-15: a comparison that has no card, as when one side was fetched with a PAT. */
export const NO_COMPARISON_CARD =
  'No summary card of this comparison right now. Cards show only public data that BuhTig ' +
  'fetched without a personal access token, and private instances have none.';
/**
 * FR-SHARE-16: Highlights that have no card, as when what they show was fetched with a PAT, or
 * is no longer fresh.
 */
export const NO_HIGHLIGHTS_CARD =
  'No summary card of these Highlights right now. Cards show only public data that BuhTig ' +
  'fetched lately without a personal access token, and private instances have none. Try again ' +
  'once the Highlights have loaded.';

/** FR-SHARE-09: a repository's badges, and the code that shows one on another site. */
export const BADGE = 'Badge';
export const BADGE_FIGURE = 'Figure that the badge shows';
/** FR-SHARE-07: the badge in the card's theme, rather than in colors that read on any page. */
export const BADGE_IN_THEME = "In the summary card's theme";
export const STARS = 'Stars';
export const COMMITS = 'Commits';
export const RELEASE = 'Release';
export const PULLS = 'Pull requests';
/** FR-SHARE-19: the badge of a repository's commits per week, as a line. */
export const HEARTBEAT = 'Heartbeat';
export const EMBED_CODE = 'Embed code';
export const CODE_FORMAT = 'Format of the embed code';
export const MARKDOWN = 'Markdown';
export const HTML = 'HTML';
export const COPY_CODE = 'Copy code';
export const CODE_COPIED = 'Embed code copied';
export const CODE_COPY_FAILED = "BuhTig couldn't copy the code. Select it and copy it yourself.";

/** FR-SHARE-08, FR-SHARE-10: a repository that has no badges, as one fetched with a PAT. */
export const NO_BADGE =
  'No badges of this repository right now. Badges show only public data that BuhTig fetched ' +
  'without a personal access token, and some instances have them turned off.';

/** FR-SHARE-09: what a badge of `metric` shows of the repository `name`, as its alt text. */
export function badgeAlt(
  metric: 'stars' | 'commits' | 'release' | 'pulls' | 'heartbeat',
  name: string,
): string {
  const what = {
    stars: 'Stars',
    commits: 'Commits in the last 4 weeks',
    release: 'Latest release',
    pulls: 'Open pull requests',
    heartbeat: 'Commits per week in the last 12 weeks',
  }[metric];
  return `${what} of ${name}, on BuhTig`;
}

/** FR-SHARE-05: what a card shows, as the server says it in a link preview. */
export function cardAlt(kind: 'repository' | 'organization', name: string): string {
  return kind === 'repository'
    ? `Summary card of the GitHub repository ${name}: its stars, forks, open issues and pull ` +
        'requests, latest release, and commit activity.'
    : `Summary card of the GitHub organization ${name}: its public repositories, their stars ` +
        'and top language, and the most starred of them.';
}

/**
 * FR-SHARE-05, FR-SHARE-16: what the card of the Highlights of a resource shows, as the server says
 * it in a link preview, naming no account.
 */
export function highlightsCardAlt(kind: 'repository' | 'organization', name: string): string {
  return kind === 'repository'
    ? `Summary card of the Highlights of the GitHub repository ${name}, over the last 52 weeks: ` +
        'its commits, busiest week and day, longest streak, releases, and peak hour.'
    : `Summary card of the Highlights of the GitHub organization ${name}, over the last 52 ` +
        'weeks: the commits of its repositories, its busiest week, its most active and ' +
        'fastest-growing repositories, and how many it created.';
}

/**
 * FR-SHARE-05, FR-SHARE-15: what the card of a comparison of the resources of `kind`, `first` and
 * `second`, shows, as the server says it in a link preview, without calling either better
 * (FR-COMP-06).
 */
export function comparisonCardAlt(
  kind: 'repository' | 'organization',
  first: string,
  second: string,
): string {
  return kind === 'repository'
    ? `Summary card of the GitHub repositories ${first} and ${second}, side by side: their ` +
        'stars, forks, open issues and pull requests, latest releases, and commit activity.'
    : `Summary card of the GitHub organizations ${first} and ${second}, side by side: their ` +
        'public repositories, total stars and forks, and top languages.';
}

/**
 * FR-SHARE-18: posting what Share shares, with a line of text and the link: through the system's
 * share sheet, on a social site, or as text to paste anywhere.
 */
export const SHARE_SHEET = 'Share…';
export const SHARE_SHEET_FAILED = "BuhTig couldn't open the share sheet. Copy the text instead.";
export const POST = 'Post';
export const COPY_TEXT = 'Copy text';
export const TEXT_COPIED = 'Text copied';
export const TEXT_COPY_FAILED = "BuhTig couldn't copy the text. Select it and copy it yourself.";
export const POST_ON = {
  x: 'Post on X',
  bluesky: 'Post on Bluesky',
  linkedin: 'Share on LinkedIn',
} as const;

/** `count` of a thing, as "1 star" or "1,234 stars". */
function counted(count: number, one: string, many: string): string {
  return `${exactNumber(count)} ${count === 1 ? one : many}`;
}

/** FR-SHARE-18: the line of a resource whose figures are not known, or not all public. */
export function plainLine(name: string): string {
  return `${name} on BuhTig`;
}

/**
 * FR-SHARE-18: the line of a repository's dashboard, such as "acme/rocket: 1,234 stars, 567
 * commits in the last 52 weeks", of the figures that are known.
 */
export function repositoryLine(name: string, stars?: number, commits?: number): string {
  const figures = [
    stars === undefined ? undefined : counted(stars, 'star', 'stars'),
    commits === undefined
      ? undefined
      : `${counted(commits, 'commit', 'commits')} in the last 52 weeks`,
  ].filter((figure) => figure !== undefined);
  return figures.length === 0 ? plainLine(name) : `${name}: ${figures.join(', ')}`;
}

/**
 * FR-SHARE-18: the line of an organization's dashboard, such as "acme: 42 public repositories,
 * 12,345 stars".
 */
export function organizationLine(name: string, repositories: number, stars: number): string {
  return (
    `${name}: ${counted(repositories, 'public repository', 'public repositories')}, ` +
    counted(stars, 'star', 'stars')
  );
}

/**
 * FR-SHARE-18: the line of a repository's Highlights, such as "acme/rocket's last 52 weeks: 567
 * commits, in 40 of 52 weeks".
 */
export function repositoryHighlightsLine(name: string, commits: number, weeks: number): string {
  return (
    `${name}'s last 52 weeks: ${counted(commits, 'commit', 'commits')}, ` +
    `in ${exactNumber(weeks)} of 52 weeks`
  );
}

/**
 * FR-SHARE-18: the line of an organization's Highlights, such as "acme's last 52 weeks: 4,321
 * commits across 25 repositories".
 */
export function organizationHighlightsLine(
  name: string,
  commits: number,
  repositories: number,
): string {
  return (
    `${name}'s last 52 weeks: ${counted(commits, 'commit', 'commits')} across ` +
    counted(repositories, 'repository', 'repositories')
  );
}

/**
 * FR-SHARE-18: the line of a milestone's card, such as "acme/rocket: Passed 1,000 stars today",
 * with `milestone` as the dashboard's callout says it.
 */
export function milestoneLine(name: string, milestone: string): string {
  return `${name}: ${milestone}`;
}

/** FR-SHARE-18, FR-COMP-06: the line of a comparison, which calls neither side better. */
export function comparisonLine(
  kind: 'repository' | 'organization',
  first: string,
  second: string,
): string {
  return kind === 'repository'
    ? `${first} and ${second}, side by side: stars, forks, releases and commit activity`
    : `${first} and ${second}, side by side: public repositories, stars and top languages`;
}
