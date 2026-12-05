import { Load } from '../widget/load';
import {
  POST_ON,
  organizationHighlightsLine,
  organizationLine,
  plainLine,
  repositoryHighlightsLine,
  repositoryLine,
} from './messages';
import {
  CommitActivity,
  Highlights,
  OrganizationHighlights,
  OrganizationStats,
  Stats,
} from './resources';

/** A site that Share links to, to post on (FR-SHARE-18). */
export type Site = keyof typeof POST_ON;

/** A link that opens a site's composer with the post in it. */
export interface PostLink {
  site: Site;
  label: string;
  href: string;
}

/** What a repository's dashboard knows that its line tells, as far as it has loaded. */
export interface RepositoryFigures {
  stats?: Stats;
  activity?: CommitActivity;
  /** Its Highlights', on the Highlights tab alone. */
  highlights?: Highlights;
}

/** What an organization's dashboard knows that its line tells, as far as it has loaded. */
export interface OrganizationFigures {
  stats?: OrganizationStats;
  /** Its Highlights', on the Highlights tab alone. */
  highlights?: OrganizationHighlights;
}

/**
 * The line that Share posts of the public repository `name` (FR-SHARE-18): of its Highlights, on
 * them, once they have loaded, or else of its stars and its commits in the last 52 weeks, those
 * that are known. A public repository's figures are all public, whoever fetched them.
 */
export function repositoryShareLine(name: string, figures: RepositoryFigures): string {
  const { stats, activity, highlights } = figures;
  if (highlights !== undefined) {
    return repositoryHighlightsLine(name, highlights.commits, highlights.activeWeeks);
  }
  return repositoryLine(name, stats?.stars, activity?.total);
}

/**
 * The line that Share posts of the organization `name` (FR-SHARE-18): of its Highlights, on them,
 * or else of its public repositories and their stars. Its figures go in only once its stat cards
 * show that they are of public repositories alone: a token user also sees private and internal
 * ones, and their stars, which no post may tell (FR-ORG-09). Nor do they go in when they are of
 * only the repositories pushed to last (FR-ORG-08), which are not all of them.
 */
export function organizationShareLine(name: string, figures: OrganizationFigures): string {
  const { stats, highlights } = figures;
  if (stats === undefined || stats.private + stats.internal > 0) {
    return plainLine(name);
  }
  if (highlights !== undefined) {
    return organizationHighlightsLine(name, highlights.commits, highlights.compared);
  }
  return stats.truncated
    ? plainLine(name)
    : organizationLine(name, stats.repositories, stats.stars);
}

/** What Copy text copies, and the share sheet's text would be with its link: both, in one line. */
export function postText(line: string, link: string): string {
  return `${line} ${link}`;
}

/**
 * The links that open X's, Bluesky's and LinkedIn's composers with the post in it (FR-SHARE-18):
 * plain addresses, which load nothing from those sites until the user follows one (NFR-SEC-06,
 * NFR-PRIV-01). LinkedIn's takes the link alone, and shows the dashboard's link preview with it,
 * whose image is its card (FR-NAV-06).
 */
export function postLinks(line: string, link: string): PostLink[] {
  const encoded = encodeURIComponent;
  return [
    {
      site: 'x',
      label: POST_ON.x,
      href: `https://x.com/intent/post?text=${encoded(line)}&url=${encoded(link)}`,
    },
    {
      site: 'bluesky',
      label: POST_ON.bluesky,
      href: `https://bsky.app/intent/compose?text=${encoded(postText(line, link))}`,
    },
    {
      site: 'linkedin',
      label: POST_ON.linkedin,
      href: `https://www.linkedin.com/sharing/share-offsite/?url=${encoded(link)}`,
    },
  ];
}

/** The data of `state`, once it has loaded. */
export function readyData<T>(state: Load<T> | undefined): T | undefined {
  return state?.status === 'ready' ? state.data : undefined;
}
