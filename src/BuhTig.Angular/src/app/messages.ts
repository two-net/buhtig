// The titles of BuhTig's pages, kept apart from their logic so that they can be translated
// (NFR-UX-07).

/** UI-04: the titles of BuhTig's own pages, the home page's "BuhTig" alone. */
export const TITLES = {
  home: 'BuhTig',
  about: 'About · BuhTig',
  privacy: 'Privacy · BuhTig',
  settings: 'Settings · BuhTig',
  dna: 'Developer DNA · BuhTig',
  profile: 'Your profile · BuhTig',
  published: 'Profile · BuhTig',
  signIn: 'Sign in · BuhTig',
  notAllowed: 'Not allowed · BuhTig',
  signInFailed: 'Sign-in failed · BuhTig',
  explore: 'Explore · BuhTig',
  notFound: 'Page not found · BuhTig',
};

/**
 * FR-HIGH-10: what the story of a dashboard's Highlights is called, one figure at a time, in its
 * page's title too (UI-04). Here, in the main bundle, so that titles need none of its code.
 */
export const YEAR_IN_REVIEW = 'Year in review';

/**
 * FR-FING-02: what a repository's picture drawn from its figures is called, in its page's title
 * too (UI-04). Here, in the main bundle, so that titles need none of its code.
 */
export const FINGERPRINT = 'Fingerprint';

/**
 * What the fingerprint of `name` is called, as an image's title and as the head's link says it
 * (FR-FING-05, FR-FING-07). Here, so that the head needs none of the page's words.
 */
export function fingerprintOf(name: string): string {
  return `Fingerprint of ${name}`;
}

/**
 * FR-DNA-01: the signed-in user's own Developer DNA, as the account menu, the command palette and
 * the home page link to it. Here, in the main bundle, so that they need none of its code.
 */
export const DEVELOPER_DNA = 'Developer DNA';

/**
 * FR-PROF-01: the signed-in user's own profile, as the account menu, the command palette and the
 * home page link to it. Here, in the main bundle, so that they need none of its code.
 */
export const YOUR_PROFILE = 'Your profile';

/**
 * FR-EXPL-01: Explore, as the command palette and the home pages link to it. Here, in the main
 * bundle, so that they need none of its code.
 */
export const EXPLORE = 'Explore';

/** FR-DEMO-04: what labels the demo's dashboards, whose data is made up. */
export const SAMPLE_DATA_LABEL = 'Sample data';

/**
 * UI-04: a dashboard's title, after its resource's name, such as "owner/repo · BuhTig", or
 * "Issues · owner/repo · BuhTig" on a tab other than the overview, and, of the demo's, "owner/repo
 * · Sample data · BuhTig" (FR-DEMO-04).
 */
export function dashboardTitle(name: string, tab?: string, sample = false): string {
  const named = sample ? `${name} · ${SAMPLE_DATA_LABEL}` : name;
  return tab && tab !== 'Overview' ? `${tab} · ${named} · BuhTig` : `${named} · BuhTig`;
}
