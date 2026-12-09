/**
 * What the server writes into every page when the instance is private (Table 4-3,
 * `access.mode`), which has no Explore (FR-EXPL-06).
 */
const PRIVATE = 'meta[name="buhtig-access"][content="private"]';

/**
 * Whether the instance offers Explore and the repository of the day (FR-EXPL-06): it does unless
 * it is private, which the page says before anything asks the server. Here, apart, so that the
 * command palette needs none of Explore's code.
 */
export function exploreOffered(document: Document): boolean {
  return document.head.querySelector(PRIVATE) === null;
}
