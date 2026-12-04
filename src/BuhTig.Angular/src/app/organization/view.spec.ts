import { Params, convertToParamMap } from '@angular/router';
import {
  DEFAULT_VIEW,
  View,
  readView,
  resolveView,
  sameParams,
  viewParams,
  viewQuery,
} from './view';

/** The view that the query `params` asks for. */
const read = (params: Params) => readView(convertToParamMap(params));
/** `DEFAULT_VIEW` with `change`. */
const view = (change: Partial<View>): View => ({ ...DEFAULT_VIEW, ...change });

describe('readView', () => {
  it('reads no query as the list as it starts', () => {
    expect(read({})).toEqual(DEFAULT_VIEW);
    expect(DEFAULT_VIEW).toEqual({
      name: '',
      type: 'all',
      language: undefined,
      sort: 'pushed',
      index: 0,
    });
  });

  it("reads BuhTig's own parameters (FR-NAV-07)", () => {
    expect(read({ q: 'api', type: 'forks', language: 'Rust', sort: 'stars', page: '2' })).toEqual({
      name: 'api',
      type: 'forks',
      language: 'Rust',
      sort: 'stars',
      index: 1,
    });
    for (const type of ['all', 'public', 'private', 'sources', 'forks', 'archived'] as const) {
      expect(read({ type }).type).toBe(type);
    }
    for (const sort of ['pushed', 'name', 'stars'] as const) {
      expect(read({ sort }).sort).toBe(sort);
    }
  });

  it("reads GitHub's former names of types and orders, in any letter case", () => {
    expect(read({ type: 'source' }).type).toBe('sources');
    expect(read({ type: 'fork' }).type).toBe('forks');
    expect(read({ type: 'internal' }).type).toBe('private');
    expect(read({ type: 'Forks' }).type).toBe('forks');
    expect(read({ sort: 'stargazers' }).sort).toBe('stars');
    expect(read({ sort: 'updated' }).sort).toBe('pushed');
    expect(read({ sort: 'NAME' }).sort).toBe('name');
  });

  it('ignores what the list cannot show', () => {
    expect(read({ type: 'template' })).toEqual(DEFAULT_VIEW);
    expect(read({ type: 'mirror' })).toEqual(DEFAULT_VIEW);
    expect(read({ sort: 'created' })).toEqual(DEFAULT_VIEW);
    expect(read({ sort: 'constructor' })).toEqual(DEFAULT_VIEW);
    expect(read({ language: '' })).toEqual(DEFAULT_VIEW);
    expect(read({ tab: 'repositories', utm_source: 'x' })).toEqual(DEFAULT_VIEW);
    for (const page of ['0', '-1', '1.5', 'abc', '', '1e3', '99999999999999999999']) {
      expect(read({ page }).index).toBe(0);
    }
    expect(read({ page: '1' }).index).toBe(0);
    expect(read({ page: '13' }).index).toBe(12);
  });

  it('keeps a language as the URL names it, for the list to match', () => {
    expect(read({ language: 'rust' }).language).toBe('rust');
    expect(read({ language: 'C#' }).language).toBe('C#');
    // `+` in a query is a space, so a hand-typed `c++` names no language.
    expect(read({ language: 'c  ' }).language).toBe('c  ');
  });

  it("reads GitHub's search, which holds what its list finds by (FR-NAV-02)", () => {
    expect(read({ q: 'api lang:rust sort:stars fork:true archived:false' })).toEqual({
      name: 'api',
      type: 'forks',
      language: 'rust',
      sort: 'stars',
      index: 0,
    });
    expect(read({ q: 'language:Go' }).language).toBe('Go');
    expect(read({ q: 'lang:"jupyter notebook"' }).language).toBe('jupyter notebook');
    expect(read({ q: 'LANG:rust' }).language).toBe('rust');
    expect(read({ q: 'lang:rust lang:go' }).language).toBe('rust');
    expect(read({ q: 'sort:name-asc' }).sort).toBe('name');
    // GitHub lists names backwards by this, which BuhTig does not.
    expect(read({ q: 'sort:name' }).sort).toBe('pushed');
    expect(read({ q: 'sort:stars-asc' }).sort).toBe('pushed');
  });

  it("reads each of GitHub's tabs of types as the type of BuhTig's that is most like it", () => {
    expect(read({ q: '' }).type).toBe('all');
    expect(read({ q: 'visibility:public archived:false' }).type).toBe('public');
    expect(read({ q: 'mirror:false fork:false archived:false' }).type).toBe('sources');
    expect(read({ q: 'fork:true archived:false' }).type).toBe('forks');
    expect(read({ q: 'archived:true' }).type).toBe('archived');
    expect(read({ q: 'visibility:private' }).type).toBe('private');
    expect(read({ q: 'visibility:internal' }).type).toBe('private');
    expect(read({ q: 'is:public' }).type).toBe('public');
    expect(read({ q: 'fork:only' }).type).toBe('forks');
    // BuhTig has no templates.
    expect(read({ q: 'template:true archived:false' }).type).toBe('all');
    // Archived ones are among forks and sources alike.
    expect(read({ q: 'fork:true archived:true' }).type).toBe('archived');
  });

  it('keeps qualifiers that it does not know, and negated ones, out of the name', () => {
    expect(read({ q: 'api topic:cli -lang:rust stars:>10 widget' })).toEqual(
      view({ name: 'api widget' }),
    );
    expect(read({ q: 'lang: rust' }).name).toBe('rust');
    expect(read({ q: '-api' }).name).toBe('-api');
    expect(read({ q: '"my api"' }).name).toBe('my api');
    expect(read({ q: '  api   docs  ' }).name).toBe('api docs');
  });

  it('takes a parameter before the search, unless it names the default', () => {
    expect(read({ q: 'lang:rust', language: 'Go' }).language).toBe('Go');
    expect(read({ q: 'fork:true', type: 'archived' }).type).toBe('archived');
    expect(read({ q: 'fork:true', type: 'all' }).type).toBe('forks');
    expect(read({ q: 'sort:stars', sort: 'name' }).sort).toBe('name');
    expect(read({ q: 'sort:stars', sort: 'pushed' }).sort).toBe('stars');
  });
});

describe('viewParams', () => {
  it('leaves out what names the default', () => {
    expect(viewParams(DEFAULT_VIEW)).toEqual({});
    expect(viewParams(view({ name: '   ' }))).toEqual({});
  });

  it("names the view in BuhTig's own parameters, in their order", () => {
    const params = viewParams({
      name: ' api ',
      type: 'sources',
      language: 'C#',
      sort: 'name',
      index: 2,
    });
    expect(params).toEqual({ q: 'api', type: 'sources', language: 'C#', sort: 'name', page: '3' });
    expect(Object.keys(params)).toEqual(['q', 'type', 'language', 'sort', 'page']);
  });

  it('names a view that reads back the same', () => {
    const views: View[] = [
      DEFAULT_VIEW,
      view({
        name: 'api',
        type: 'archived',
        language: 'Jupyter Notebook',
        sort: 'stars',
        index: 4,
      }),
      view({ type: 'private', sort: 'name' }),
      view({ language: 'C++' }),
    ];
    for (const shown of views) {
      expect(viewParams(read(viewParams(shown)))).toEqual(viewParams(shown));
    }
  });
});

describe('resolveView', () => {
  const languages = ['C#', 'Go', 'Rust'];
  const types = ['all', 'sources', 'forks', 'archived'] as const;

  it('spells the language as GitHub does, whatever the letter case the URL gave', () => {
    expect(resolveView(view({ language: 'rust' }), languages, types).language).toBe('Rust');
    expect(resolveView(view({ language: 'c#' }), languages, types).language).toBe('C#');
    expect(resolveView(view({ language: 'Rust' }), languages, types).language).toBe('Rust');
  });

  it('drops a language or a type that the list does not offer', () => {
    expect(resolveView(view({ language: 'cobol' }), languages, types).language).toBeUndefined();
    expect(resolveView(view({ language: 'rust' }), [], types).language).toBeUndefined();
    expect(resolveView(view({ type: 'private' }), languages, types).type).toBe('all');
    expect(resolveView(view({ type: 'forks' }), languages, types).type).toBe('forks');
  });

  it('keeps the rest as it is', () => {
    const shown = view({ name: ' api ', sort: 'stars', index: 3 });
    expect(resolveView(shown, languages, types)).toEqual(shown);
  });
});

describe('sameParams', () => {
  it('compares the parameters, in whatever order', () => {
    expect(sameParams(convertToParamMap({}), {})).toBe(true);
    expect(sameParams(convertToParamMap({ q: 'a', page: '2' }), { page: '2', q: 'a' })).toBe(true);
    expect(sameParams(convertToParamMap({ q: 'a' }), { q: 'b' })).toBe(false);
    expect(sameParams(convertToParamMap({ q: 'a', x: '1' }), { q: 'a' })).toBe(false);
    expect(sameParams(convertToParamMap({ q: 'a' }), { q: 'a', page: '2' })).toBe(false);
  });

  it('counts a parameter given twice as another', () => {
    expect(sameParams(convertToParamMap({ q: ['a', 'a'] }), { q: 'a' })).toBe(false);
  });
});

describe('viewQuery', () => {
  it('is the query string of the view, or none', () => {
    expect(viewQuery(DEFAULT_VIEW)).toBe('');
    expect(viewQuery(view({ name: 'api', language: 'Rust', sort: 'stars', index: 1 }))).toBe(
      '?q=api&language=Rust&sort=stars&page=2',
    );
  });

  it('encodes what a query cannot hold as it is', () => {
    expect(viewQuery(view({ language: 'C#' }))).toBe('?language=C%23');
    expect(viewQuery(view({ language: 'C++' }))).toBe('?language=C%2B%2B');
    expect(viewQuery(view({ language: 'Jupyter Notebook' }))).toBe('?language=Jupyter%20Notebook');
  });
});
