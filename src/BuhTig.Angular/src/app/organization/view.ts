import { ParamMap, Params, UrlTree } from '@angular/router';
import { Filter, NO_FILTER, RepositoryType, Sort } from './table';

/**
 * What the repository list shows (FR-NAV-07): what it is filtered by, its order, and its page,
 * as the URL keeps them, so that a link opens the same view.
 */
export interface View extends Filter {
  sort: Sort;
  /** The page shown, from 0. */
  index: number;
}

/** The list as it starts: every repository, pushed to last first, from the first page. */
export const DEFAULT_VIEW: View = { ...NO_FILTER, sort: 'pushed', index: 0 };

/**
 * The types that a URL may name, in BuhTig's words and in those of GitHub's former list, whose
 * `type` named one of each (FR-NAV-02).
 */
const TYPE_NAMES = new Map<string, RepositoryType>([
  ['all', 'all'],
  ['public', 'public'],
  ['private', 'private'],
  ['internal', 'private'],
  ['sources', 'sources'],
  ['source', 'sources'],
  ['forks', 'forks'],
  ['fork', 'forks'],
  ['archived', 'archived'],
]);

/** The orders that a URL may name, in BuhTig's words and in GitHub's. */
const SORT_NAMES = new Map<string, Sort>([
  ['pushed', 'pushed'],
  ['updated', 'pushed'],
  ['name', 'name'],
  ['stars', 'stars'],
  ['stargazers', 'stars'],
]);

/**
 * The orders that GitHub's list names in its search, as `sort:stars`. Its `sort:name` lists
 * names backwards, which BuhTig does not, so it is left out with the rest.
 */
const SORT_QUALIFIERS = new Map<string, Sort>([
  ['pushed', 'pushed'],
  ['updated', 'pushed'],
  ['name-asc', 'name'],
  ['stars', 'stars'],
]);

/**
 * The words of a search as GitHub's list takes it: qualifiers, such as `lang:rust` or
 * `lang:"jupyter notebook"`, negated with a `-` before them, quoted phrases, and words.
 */
const TOKEN = /(?:(-?)([a-z][\w-]*):)?(?:"([^"]*)"?|(\S+))/gi;

/** What GitHub's list finds by, out of its search: what BuhTig's list can show of it. */
interface Search {
  name: string;
  type: RepositoryType | undefined;
  language: string | undefined;
  sort: Sort | undefined;
}

/**
 * The view that the URL's query asks for (FR-NAV-07). It names it with BuhTig's parameters,
 * `q`, `type`, `language`, `sort` and `page`, or as GitHub's list of an organization's
 * repositories does, which puts what it finds by in its search, as in `q=api lang:rust
 * sort:stars fork:true`, so that a filtered GitHub link opens the same view (FR-NAV-02). A
 * parameter that names other than the default comes before what the search says. Values are
 * read in any letter case, and what the list cannot show is ignored.
 */
export function readView(params: ParamMap): View {
  const search = readSearch(params.get('q') ?? '');
  const type = TYPE_NAMES.get(params.get('type')?.toLowerCase() ?? '');
  const sort = SORT_NAMES.get(params.get('sort')?.toLowerCase() ?? '');
  return {
    name: search.name,
    type: type !== undefined && type !== 'all' ? type : (search.type ?? 'all'),
    language: params.get('language') || search.language,
    sort: sort !== undefined && sort !== 'pushed' ? sort : (search.sort ?? 'pushed'),
    index: indexOf(params.get('page')),
  };
}

/**
 * The query that shows `view`, in BuhTig's own parameters, without those that name the
 * default, in the order `q`, `type`, `language`, `sort`, `page`.
 */
export function viewParams(view: View): Params {
  const params: Params = {};
  const name = view.name.trim();
  if (name) {
    params['q'] = name;
  }
  if (view.type !== 'all') {
    params['type'] = view.type;
  }
  if (view.language !== undefined) {
    params['language'] = view.language;
  }
  if (view.sort !== 'pushed') {
    params['sort'] = view.sort;
  }
  if (view.index > 0) {
    params['page'] = String(view.index + 1);
  }
  return params;
}

/**
 * `view` as the list can show it, of repositories in `languages` that may be of `types`: its
 * language as GitHub spells it, whatever the letter case the URL gave, and neither a language
 * nor a type that the list does not offer.
 */
export function resolveView(
  view: View,
  languages: readonly string[],
  types: readonly RepositoryType[],
): View {
  const wanted = view.language?.toLowerCase();
  return {
    ...view,
    language: languages.find((language) => language.toLowerCase() === wanted),
    type: types.includes(view.type) ? view.type : 'all',
  };
}

/** Whether `params` are those of `wanted`, each once, in whatever order. */
export function sameParams(params: ParamMap, wanted: Params): boolean {
  const keys = Object.keys(wanted);
  return (
    params.keys.length === keys.length &&
    keys.every((key) => {
      const values = params.getAll(key);
      return values.length === 1 && values[0] === wanted[key];
    })
  );
}

/** The query string that shows `view`, such as `?q=api&language=Rust`, or none. */
export function viewQuery(view: View): string {
  return new UrlTree(undefined, viewParams(view)).toString().slice(1);
}

/** What `q`, a search as GitHub's list takes it, finds by. */
function readSearch(q: string): Search {
  const search: Search = { name: '', type: undefined, language: undefined, sort: undefined };
  const words: string[] = [];
  const types = new Set<RepositoryType>();
  for (const [, negated, key, quoted, word] of q.matchAll(TOKEN)) {
    const value = quoted ?? word;
    if (key === undefined) {
      // A word with a colon is a qualifier the list knows nothing of: a name has none.
      if (quoted !== undefined || !value.includes(':')) {
        words.push(value);
      }
      continue;
    }
    if (negated) {
      continue;
    }
    const type = typeOf(key.toLowerCase(), value.toLowerCase());
    if (type !== undefined) {
      types.add(type);
    }
    switch (key.toLowerCase()) {
      case 'lang':
      case 'language':
        search.language ??= value || undefined;
        break;
      case 'sort':
        search.sort ??= SORT_QUALIFIERS.get(value.toLowerCase());
        break;
    }
  }
  search.name = words.filter(Boolean).join(' ');
  // GitHub's tabs ask for more than one, such as `fork:true archived:false`: the first of these
  // that the search asks for is the type.
  search.type = (['archived', 'forks', 'sources', 'public', 'private'] as const).find((type) =>
    types.has(type),
  );
  return search;
}

/** The type that the qualifier `key:value` of GitHub's search asks for, if it is one of those. */
function typeOf(key: string, value: string): RepositoryType | undefined {
  switch (`${key}:${value}`) {
    case 'archived:true':
      return 'archived';
    case 'fork:true':
    case 'fork:only':
      return 'forks';
    case 'fork:false':
      return 'sources';
    case 'visibility:public':
    case 'is:public':
      return 'public';
    case 'visibility:private':
    case 'visibility:internal':
    case 'is:private':
    case 'is:internal':
      return 'private';
    default:
      return undefined;
  }
}

/** The page, from 0, that `page`, from 1, names, or the first if it names none. */
function indexOf(page: string | null): number {
  if (page === null || !/^\d+$/.test(page)) {
    return 0;
  }
  const number = Number(page);
  return Number.isSafeInteger(number) && number > 0 ? number - 1 : 0;
}
