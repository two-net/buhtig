/** Something that "Surprise me" may open, as the server picks them from its shared cache. */
export interface Pick {
  kind: 'repository' | 'organization';
  /** `owner/repo` or `org`, as GitHub spells it. */
  name: string;
  /** A repository's primary language, if GitHub names one. */
  language?: string;
}

/** What "Surprise me" opens, and the language its label names, if it names one. */
export interface Chosen {
  pick: Pick;
  language?: string;
}

/** How often an organization is chosen, when there are both. */
const ORGANIZATION_ODDS = 1 / 4;

/** How often the label names the language of the repository it opens. */
const LANGUAGE_ODDS = 1 / 3;

/** The name by which a pick is remembered, whatever its case. */
export function seenAs(pick: Pick): string {
  return pick.name.toLowerCase();
}

/**
 * What "Surprise me" opens of `picks` (FR-SRCH-10): one that is not among those `seen`, oldest
 * first, if any is, now and then an organization; and if every one has been, the one seen longest
 * ago. Now and then, a repository's label names its language.
 */
export function choose(
  picks: readonly Pick[],
  seen: readonly string[],
  random: () => number = Math.random,
): Chosen | undefined {
  const any = (from: readonly Pick[]) =>
    from[Math.min(from.length - 1, Math.floor(random() * from.length))];
  const fresh = picks.filter((pick) => !seen.includes(seenAs(pick)));
  let pick: Pick | undefined;
  if (fresh.length > 0) {
    const organizations = fresh.filter((pick) => pick.kind === 'organization');
    const repositories = fresh.filter((pick) => pick.kind === 'repository');
    pick =
      organizations.length > 0 && (repositories.length === 0 || random() < ORGANIZATION_ODDS)
        ? any(organizations)
        : any(repositories);
  } else {
    pick = picks.reduce<Pick | undefined>(
      (oldest, pick) =>
        oldest === undefined || seen.indexOf(seenAs(pick)) < seen.indexOf(seenAs(oldest))
          ? pick
          : oldest,
      undefined,
    );
  }
  if (pick === undefined) {
    return undefined;
  }
  return pick.kind === 'repository' && pick.language !== undefined && random() < LANGUAGE_ODDS
    ? { pick, language: pick.language }
    : { pick };
}

/** The picks that the server answered, of those that can be. */
export function picksOf(value: unknown): Pick[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.flatMap((item: unknown): Pick[] => {
    if (typeof item !== 'object' || item === null) {
      return [];
    }
    const { kind, name, language } = item as Record<string, unknown>;
    if (typeof name !== 'string' || name === '') {
      return [];
    }
    if (kind === 'organization' && !name.includes('/')) {
      return [{ kind, name }];
    }
    if (kind === 'repository' && name.split('/').length === 2) {
      return typeof language === 'string' && language !== ''
        ? [{ kind, name, language }]
        : [{ kind, name }];
    }
    return [];
  });
}
