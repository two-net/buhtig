import { organizationPersonality, repositoryPersonality } from '../personality/archetypes';
import { toldOrganization, toldRepository } from '../personality/messages';
import { currentStreak, isMilestone, recordWeek, weekStart } from '../streaks/streaks';
import {
  SAMPLE_ORGANIZATION,
  SampleRepository,
  World,
  isSampleOrganization,
  isSampleRepository,
  sampleWorld,
} from './world';

const NOW = Date.parse('2026-12-03T12:00:00Z');
const DAY = 24 * 60 * 60 * 1000;

function sum(numbers: number[]): number {
  return numbers.reduce((total, number) => total + number, 0);
}

/** Each of the world's repositories, from its listing. */
function repositoriesOf(world: World): SampleRepository[] {
  return world.repositories.map(({ name }) => world.repository(name)!);
}

describe('the demo’s world (FR-DEMO-03)', () => {
  const world = sampleWorld(NOW);
  const repositories = repositoriesOf(world);

  it('is the same each time for the same time, whatever was made between', () => {
    const again = JSON.stringify(sampleWorld(NOW));
    sampleWorld(NOW + 3 * DAY);
    expect(JSON.stringify(sampleWorld(NOW))).toBe(again);
    expect(JSON.stringify(repositoriesOf(sampleWorld(NOW)))).toBe(JSON.stringify(repositories));
  });

  it('has dates relative to the time it is made for', () => {
    const later = sampleWorld(NOW + 14 * DAY);
    const rocket = later.repository('rocket')!;
    expect(rocket.activity.weeks.at(-1)!.start.getTime()).toBe(weekStart(NOW + 14 * DAY));
    expect(rocket.header.pushedAt!.getTime()).toBe(
      world.repository('rocket')!.header.pushedAt!.getTime() + 14 * DAY,
    );
  });

  it('links nowhere and shows no one’s picture', () => {
    const everything = JSON.stringify([world, repositories]);
    expect(everything).not.toMatch(/https?:|github|\/\//i);
    expect(world.organization.verified).toBe(false);
    for (const { contributors, committers, commits } of repositories) {
      for (const person of [...contributors.contributors, ...committers.committers]) {
        expect(person.avatarUrl).toBeUndefined();
        expect(person.url).toBeUndefined();
      }
      expect(commits.every(({ authorAvatarUrl }) => authorAvatarUrl === undefined)).toBe(true);
    }
    expect(world.members.members.every(({ url, avatarUrl }) => !url && !avatarUrl)).toBe(true);
  });

  it('tells which names are its own, whatever their letter case', () => {
    expect(SAMPLE_ORGANIZATION).toBe('acme');
    expect(isSampleOrganization('ACME')).toBe(true);
    expect(isSampleOrganization('acme-corp')).toBe(false);
    expect(isSampleRepository('Acme', 'Rocket')).toBe(true);
    expect(isSampleRepository('acme', 'nope')).toBe(false);
    expect(isSampleRepository('other', 'rocket')).toBe(false);
    expect(world.repository('ROCKET')).toBe(world.repository('rocket'));
    expect(world.repository('nope')).toBeUndefined();
  });

  it('has a repository of each kind that the dashboards tell apart', () => {
    const listed = world.repositories;
    expect(listed.length).toBeGreaterThanOrEqual(20);
    expect(listed.find(({ name }) => name === 'anvil')?.archived).toBe(true);
    expect(world.repository('starter')!.header.template).toBe(true);
    expect(listed.filter(({ fork }) => fork)).toHaveLength(1);
    expect(listed.some(({ language }) => language === undefined)).toBe(true);
    expect(new Set(listed.map(({ name }) => name)).size).toBe(listed.length);
  });

  it('has a repository on a long streak with a record week and its 100th release', () => {
    const rocket = world.repository('rocket')!;
    const weeks = rocket.activity.weeks;
    const current = currentStreak(weeks, NOW)!;
    expect(current.weeks).toBeGreaterThanOrEqual(12);
    const { from, to } = current;
    expect(rocket.highlights.longestRun).toEqual({ weeks: current.weeks, from, to });
    expect(recordWeek(weeks, NOW)).toBeDefined();
    expect(rocket.releases.releases[0].number).toBe(100);
    expect(isMilestone(rocket.releases.releases[0].number)).toBe(true);
  });

  it('lists its repositories pushed to last first', () => {
    const pushed = world.repositories.map(({ pushedAt }) => pushedAt!.getTime());
    expect(pushed).toEqual([...pushed].sort((a, b) => b - a));
  });

  it('sums up the organization from its repositories', () => {
    const listed = world.repositories;
    expect(world.stats.repositories).toBe(listed.length);
    expect(world.stats.stars).toBe(sum(listed.map(({ stars }) => stars)));
    expect(world.stats.forks).toBe(sum(listed.map(({ forks }) => forks)));
    expect(world.stats.openIssuesAndPullRequests).toBe(
      sum(listed.map((r) => r.openIssuesAndPullRequests)),
    );
    expect(world.stats.topLanguage).toBe(world.languages.languages[0].name);
    const withLanguage = listed.filter(({ language }) => language !== undefined).length;
    expect(sum(world.languages.languages.map((l) => l.repositories)) + world.languages.other).toBe(
      withLanguage,
    );
    expect(world.top[0]).toEqual({ name: 'rocket', path: '/acme/rocket', stars: 12840 });
    expect(world.top.map(({ stars }) => stars)).toEqual(
      [...listed.map(({ stars }) => stars)].sort((a, b) => b - a).slice(0, 10),
    );
    expect(sum(Object.values(world.lastPush))).toBe(listed.length);
    expect(sum(world.createdPerYear.map((y) => y.repositories))).toBe(listed.length);
    expect(world.createdPerYear.at(-1)!.year).toBe(new Date(NOW).getUTCFullYear());
    expect(world.members.count).toBeGreaterThan(world.members.members.length);
    expect(world.members.members).toHaveLength(24);
  });

  it('counts the same of a repository on each of its tabs', () => {
    for (const repository of repositories) {
      const { listed, stats, issues, releases, activity, highlights, hours, languages } =
        repository;
      expect(listed.stars).toBe(stats.stars);
      expect(listed.forks).toBe(stats.forks);
      expect(listed.openIssuesAndPullRequests).toBe(stats.openIssues + stats.openPullRequests);
      expect(issues.issues!.open).toBe(stats.openIssues);
      expect(issues.pullRequests!.open).toBe(stats.openPullRequests);
      expect(stats.latestRelease?.tag).toBe(releases.releases[0]?.tag);
      expect(releases.count).toBeGreaterThanOrEqual(releases.releases.length);
      expect(activity.weeks).toHaveLength(52);
      expect(activity.total).toBe(sum(activity.weeks.map(({ commits }) => commits)));
      expect(sum(activity.weekdays!)).toBe(activity.total);
      expect(highlights.commits).toBe(activity.total);
      expect(sum(hours.hours.flat())).toBe(hours.commits);
      expect(sum(languages.languages.map(({ bytes }) => bytes))).toBe(languages.total);
      expect(repository.committers.commits).toBeLessThanOrEqual(activity.total);
      expect(repository.header.name).toBe(`acme/${listed.name}`);
    }
  });

  it('has commits only while a repository was being pushed to, and up to its last push', () => {
    for (const { header, activity } of repositories) {
      const pushed = header.pushedAt!.getTime();
      const created = header.createdAt!.getTime();
      for (const { start, commits } of activity.weeks) {
        if (start.getTime() > pushed || start.getTime() + 7 * DAY <= created) {
          expect(commits).toBe(0);
        }
      }
      if (pushed >= activity.weeks[0].start.getTime()) {
        const last = [...activity.weeks].reverse().find((week) => week.start.getTime() <= pushed)!;
        expect(last.commits).toBeGreaterThan(0);
      }
    }
  });

  it('has releases one after another, after each repository was created', () => {
    for (const { header, releases } of repositories) {
      const dates = releases.releases.map(({ publishedAt }) => publishedAt!.getTime());
      expect(dates).toEqual([...new Set(dates)].sort((a, b) => b - a));
      expect(dates.every((date) => date > header.createdAt!.getTime() && date <= NOW)).toBe(true);
      expect(releases.releases.map(({ number }) => number)).toEqual(
        releases.releases.map((_, i) => releases.count - i),
      );
    }
  });

  it('shows several personalities, as each Overview tells them (FR-DEMO-05)', () => {
    const personality = (repository: SampleRepository) =>
      toldRepository(
        repositoryPersonality(
          {
            archived: repository.header.archived,
            createdAt: repository.header.createdAt,
            pushedAt: repository.header.pushedAt,
            activity: repository.activity,
            // The demo holds its punch card, as if its Highlights had been opened.
            hours: repository.hours,
            languages: repository.languages,
            contributors: repository.contributors,
            issues: repository.issues,
            releases: repository.highlights.releases,
          },
          NOW,
        ),
      ).name;
    const named = Object.fromEntries(
      repositories.map((repository) => [repository.listed.name, personality(repository)]),
    );
    expect(named).toMatchObject({
      rocket: 'The Shipmaster',
      ledger: 'The Machine',
      spring: 'The Weekend Warrior',
      benchmarks: 'The Night Owl',
      website: 'The Polyglot',
      toolbox: 'The Lone Wolf',
    });
    expect(new Set(Object.values(named)).size).toBeGreaterThanOrEqual(8);
    const organization = organizationPersonality(
      {
        createdAt: world.organization.createdAt,
        stats: world.stats,
        repositories: world.repositories,
      },
      NOW,
    );
    expect(toldOrganization(organization).name).toBe('The Hive');
  });

  it('sums up the organization’s last 52 weeks from those of its repositories', () => {
    const highlights = world.highlights;
    expect(highlights.weeks).toHaveLength(52);
    expect(highlights.commits).toBe(sum(highlights.weeks.map(({ commits }) => commits)));
    const compared = repositories.filter(
      ({ listed }) =>
        !listed.archived &&
        !listed.fork &&
        listed.pushedAt!.getTime() >= highlights.from!.getTime(),
    );
    expect(highlights.compared).toBe(compared.length);
    expect(highlights.commits).toBe(sum(compared.map(({ activity }) => activity.total)));
    expect(highlights.mostActive[0]).toMatchObject({ name: 'rocket', path: '/acme/rocket' });
    expect(highlights.mostActive.map(({ commits }) => commits)).toEqual(
      [...highlights.mostActive.map(({ commits }) => commits)].sort((a, b) => b - a),
    );
    expect(highlights.fastestGrowing.every(({ before, after }) => after > before)).toBe(true);
    expect(highlights.newRepositories.count).toBeGreaterThan(0);
  });
});
