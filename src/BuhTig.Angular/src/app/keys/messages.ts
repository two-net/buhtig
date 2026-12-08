// What the command palette and the list of shortcuts say, kept apart from their logic so that it
// can be translated (NFR-UX-07).

import type { CommandGroup } from './commands';

/** FR-KEY-01: the command palette's name, and what its input says while it is empty. */
export const PALETTE = 'Command palette';
export const PALETTE_PLACEHOLDER = 'Type a command or a GitHub URL';

/** FR-KEY-02: the headings of the palette's groups, the dashboard typed in it first or last. */
export const GROUPS: Record<CommandGroup | 'typed', string> = {
  typed: 'Open a dashboard',
  dashboards: 'Dashboards',
  dashboard: 'This dashboard',
  comparison: 'This comparison',
  tabs: 'Tabs',
  pages: 'Pages',
  account: 'Account',
};

/** FR-KEY-03: how many commands the palette finds, for assistive technology. */
export function results(count: number): string {
  return count === 0 ? 'No results' : count === 1 ? '1 result' : `${count} results`;
}

/** FR-KEY-03: what the palette says when it finds nothing. */
export const NOTHING_FOUND = 'Nothing matches. Try other words, or a GitHub URL.';

/** FR-KEY-02: what the palette says of the dashboards it suggests (FR-SRCH-08, FR-SRCH-11). */
export const PINNED = 'Pinned';
export const RECENTLY_VIEWED = 'Recently viewed';
export const OPENED_HERE = 'Recently viewed on this BuhTig';

/** FR-KEY-02: BuhTig's own pages, and signing in or out. */
export const HOME = 'Home';
export const SETTINGS = 'Settings';
export const ABOUT = 'About';
export const PRIVACY = 'Privacy';
export const SHORTCUTS = 'Keyboard shortcuts';
export const SIGN_IN = 'Sign in';
export const SIGN_OUT = 'Sign out';

/** FR-KEY-02: a dashboard's tab, in the palette. */
export function goTo(tab: string): string {
  return `Go to ${tab}`;
}

/** FR-KEY-04: the list of shortcuts, by where they work, and what each does. */
export const DONE = 'Done';
/** How keys go together, for assistive technology: at once, one or the other, or in turn. */
export const JOINS = { together: ' + ', either: ' or ', then: ' then ' } as const;
export const ANYWHERE = 'Anywhere';
export const OPEN_PALETTE = 'Open the command palette';
export const SHOW_SHORTCUTS = 'Show these shortcuts';
export const JUMP_TO_SEARCH = 'Jump to the search box';
export const IN_SEARCH = 'In the search box';
export const OPEN_DASHBOARD = 'Open the dashboard';
export const CLEAR_SEARCH = 'Clear the search box';
export const ON_REPOSITORY = "On a repository's dashboard";
export const ON_ORGANIZATION = "On an organization's dashboard";
export const IN_CHART = 'In a chart';
export const READ_VALUES = 'Read each value';
export const FIRST_AND_LAST = 'Go to the first or the last';
/** FR-HIGH-12: the keys of a year in review. */
export const IN_REVIEW = 'In a year in review';
export const PREVIOUS_OR_NEXT = 'Go to the previous or the next slide';
export const FIRST_AND_LAST_SLIDE = 'Go to the first or the last slide';
export const BACK_TO_HIGHLIGHTS = 'Go back to Highlights';
export const IN_PALETTE = 'In the command palette';
export const CHOOSE = 'Choose a command';
export const RUN = 'Run it';
export const CLOSE = 'Close the palette';

/** FR-KEY-06: the one setting of every single-key shortcut, and what the list says while off. */
export const SINGLE_KEYS = 'Use single-key shortcuts: /, ? and g then a letter';
export const SINGLE_KEYS_OFF =
  'Single-key shortcuts are off, so only the keys that need Ctrl or ⌘ and those within a box work.';

/** FR-KEY-04: what `?` opens, and what opens it from the signed-in home page. */
export const ALL_SHORTCUTS = 'All shortcuts';
export const SHOW_ALL_SHORTCUTS = 'Show all shortcuts';
