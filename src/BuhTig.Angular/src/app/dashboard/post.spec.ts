import { organizationShareLine, postLinks, postText, readyData, repositoryShareLine } from './post';
import { Highlights, OrganizationHighlights, OrganizationStats, Stats } from './resources';

const stats = (stars: number): Stats => ({
  stars,
  forks: 0,
  watchers: 0,
  openIssues: 0,
  openPullRequests: 0,
  latestRelease: undefined,
});

const organizationStats = (figures: Partial<OrganizationStats> = {}): OrganizationStats => ({
  repositories: 42,
  private: 0,
  internal: 0,
  stars: 12_345,
  forks: 0,
  openIssuesAndPullRequests: 0,
  topLanguage: undefined,
  truncated: false,
  ...figures,
});

const highlights = (commits: number, activeWeeks: number) =>
  ({ commits, activeWeeks }) as Highlights;

const organizationHighlights = (commits: number, compared: number) =>
  ({ commits, compared }) as OrganizationHighlights;

describe('lines that Share posts (FR-SHARE-18)', () => {
  it("tells of a repository's stars and its commits in the last 52 weeks", () => {
    expect(
      repositoryShareLine('acme/rocket', {
        stats: stats(1234),
        activity: { weeks: [], total: 567 },
      }),
    ).toBe('acme/rocket: 1,234 stars, 567 commits in the last 52 weeks');
    expect(
      repositoryShareLine('acme/rocket', { stats: stats(1), activity: { weeks: [], total: 1 } }),
    ).toBe('acme/rocket: 1 star, 1 commit in the last 52 weeks');
  });

  it('leaves out what has not loaded, and names the repository alone if nothing has', () => {
    expect(repositoryShareLine('acme/rocket', { stats: stats(0) })).toBe('acme/rocket: 0 stars');
    expect(repositoryShareLine('acme/rocket', { activity: { weeks: [], total: 2 } })).toBe(
      'acme/rocket: 2 commits in the last 52 weeks',
    );
    expect(repositoryShareLine('acme/rocket', {})).toBe('acme/rocket on BuhTig');
  });

  it("tells of a repository's Highlights, once they have loaded", () => {
    expect(
      repositoryShareLine('acme/rocket', { stats: stats(5), highlights: highlights(567, 40) }),
    ).toBe("acme/rocket's last 52 weeks: 567 commits, in 40 of 52 weeks");
    expect(repositoryShareLine('acme/rocket', { highlights: highlights(1, 1) })).toBe(
      "acme/rocket's last 52 weeks: 1 commit, in 1 of 52 weeks",
    );
  });

  it("tells of an organization's public repositories and their stars", () => {
    expect(organizationShareLine('acme', { stats: organizationStats() })).toBe(
      'acme: 42 public repositories, 12,345 stars',
    );
    expect(
      organizationShareLine('acme', { stats: organizationStats({ repositories: 1, stars: 1 }) }),
    ).toBe('acme: 1 public repository, 1 star');
  });

  it("tells of an organization's Highlights, once they have loaded", () => {
    expect(
      organizationShareLine('acme', {
        stats: organizationStats(),
        highlights: organizationHighlights(4321, 25),
      }),
    ).toBe("acme's last 52 weeks: 4,321 commits across 25 repositories");
  });

  it('tells no figure that may count private or internal repositories, which a token user sees', () => {
    for (const seen of [{ private: 1 }, { internal: 2 }]) {
      expect(organizationShareLine('acme', { stats: organizationStats(seen) })).toBe(
        'acme on BuhTig',
      );
      expect(
        organizationShareLine('acme', {
          stats: organizationStats(seen),
          highlights: organizationHighlights(4321, 25),
        }),
      ).toBe('acme on BuhTig');
    }
    // Until its stat cards say, it is not known whether they do.
    expect(organizationShareLine('acme', { highlights: organizationHighlights(4321, 25) })).toBe(
      'acme on BuhTig',
    );
  });

  it('tells no figures of only the repositories pushed to last (FR-ORG-08)', () => {
    expect(organizationShareLine('acme', { stats: organizationStats({ truncated: true }) })).toBe(
      'acme on BuhTig',
    );
  });
});

describe('posting the line and the link (FR-SHARE-18)', () => {
  const link = 'https://buhtig.example/acme/rocket?view=list#top';

  it('puts the link after the line, as Copy text copies them', () => {
    expect(postText('acme/rocket: 1 star', link)).toBe(`acme/rocket: 1 star ${link}`);
  });

  it("opens X's, Bluesky's and LinkedIn's composers with the post, by plain links", () => {
    const line = 'a&b #1: 2 stars';
    const links = postLinks(line, link);
    expect(links.map(({ site, label }) => [site, label])).toEqual([
      ['x', 'Post on X'],
      ['bluesky', 'Post on Bluesky'],
      ['linkedin', 'Share on LinkedIn'],
    ]);
    const [x, bluesky, linkedin] = links.map(({ href }) => new URL(href));

    expect(x.origin + x.pathname).toBe('https://x.com/intent/post');
    expect(x.searchParams.get('text')).toBe(line);
    expect(x.searchParams.get('url')).toBe(link);

    expect(bluesky.origin + bluesky.pathname).toBe('https://bsky.app/intent/compose');
    expect(bluesky.searchParams.get('text')).toBe(`${line} ${link}`);

    // LinkedIn takes the link alone, and shows its preview.
    expect(linkedin.origin + linkedin.pathname).toBe(
      'https://www.linkedin.com/sharing/share-offsite/',
    );
    expect([...linkedin.searchParams.keys()]).toEqual(['url']);
    expect(linkedin.searchParams.get('url')).toBe(link);
  });

  it('reads data only once it has loaded', () => {
    expect(readyData({ status: 'ready', data: 3 })).toBe(3);
    expect(readyData({ status: 'loading' })).toBeUndefined();
    expect(readyData(undefined)).toBeUndefined();
  });
});
