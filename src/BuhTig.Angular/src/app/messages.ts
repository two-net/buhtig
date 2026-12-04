// The titles of BuhTig's pages, kept apart from their logic so that they can be translated
// (NFR-UX-07).

/** UI-04: the titles of BuhTig's own pages, the home page's "BuhTig" alone. */
export const TITLES = {
  home: 'BuhTig',
  about: 'About · BuhTig',
  privacy: 'Privacy · BuhTig',
  settings: 'Settings · BuhTig',
  signIn: 'Sign in · BuhTig',
  notAllowed: 'Not allowed · BuhTig',
  signInFailed: 'Sign-in failed · BuhTig',
  notFound: 'Page not found · BuhTig',
};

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
