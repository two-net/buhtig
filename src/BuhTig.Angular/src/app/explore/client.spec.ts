import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { convertToParamMap } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ExploreClient, Today, milestoneOf, todayOf } from './client';
import { DEFAULT_VIEW, ExploreList, ExploredPage, pageOf, readView, viewParams } from './list';
import { ROCKET } from './testing';

describe('ExploreClient', () => {
  let http: HttpTestingController;
  let client: ExploreClient;
  let lists: ExploreList;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    client = TestBed.inject(ExploreClient);
    lists = TestBed.inject(ExploreList);
  });

  afterEach(() => http.verify());

  it('asks for a page of the list as the view asks, and reads what makes sense of it', async () => {
    const page = firstValueFrom(lists.list({ sort: 'stars', language: 'C#', page: 2 }));
    const request = http.expectOne((request) => request.url === '/-/api/explore');
    expect(request.request.params.toString()).toBe('sort=stars&page=2&language=C%23');
    request.flush({
      sort: 'stars',
      language: 'C#',
      page: 2,
      pages: 3,
      total: 45,
      languages: [{ name: 'C#', count: 45 }, { name: '' }, 'Rust'],
      repositories: [
        ROCKET,
        // What is no repository's name, nor a card's.
        { ...ROCKET, name: 'https://example.com/a/b' },
        { ...ROCKET, name: 'acme/rocket/issues' },
        { ...ROCKET, card: '../evil' },
        { ...ROCKET, as_of: null },
        null,
      ],
    });
    const answered: ExploredPage = await page;
    expect(answered).toEqual({
      view: { sort: 'stars', language: 'C#', page: 2 },
      pages: 3,
      total: 45,
      languages: [{ name: 'C#', count: 45 }],
      repositories: [
        {
          name: 'Acme/Rocket',
          card: 'acme/rocket',
          ownerAvatarUrl: 'https://avatars.example/Acme',
          description: 'Things',
          language: 'Rust',
          stars: 1200,
          forks: 2,
          pushedAt: new Date('2026-10-19T08:00:00Z'),
          asOf: new Date('2026-10-20T00:00:00Z'),
          commits: 20,
          release: { tag: 'v2.0.0', publishedAt: new Date('2026-10-10T10:00:00Z') },
          milestone: {
            kind: 'passed',
            figure: 'stars',
            round: 1000,
            day: new Date('2026-10-15T00:00:00Z'),
          },
        },
      ],
    });
  });

  it('keeps no avatar but an https one, and no commits it does not know', () => {
    const [row] = pageOf(
      {
        repositories: [
          { ...ROCKET, owner_avatar_url: 'http://avatars.example/a', commits: null, release: null },
        ],
      },
      DEFAULT_VIEW,
    ).repositories;
    expect([row.ownerAvatarUrl, row.commits, row.release]).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
    expect(pageOf(null, DEFAULT_VIEW)).toEqual({
      view: DEFAULT_VIEW,
      pages: 0,
      total: 0,
      languages: [],
      repositories: [],
    });
  });

  it('reads the repository of the day, or none when the server has none (FR-EXPL-03)', async () => {
    const today = firstValueFrom(client.today());
    http.expectOne('/-/api/explore/today').flush({
      day: '2026-10-22',
      repository: ROCKET,
      reason: { kind: 'commits', commits: 20 },
    });
    expect(await today).toEqual({
      day: new Date('2026-10-22T00:00:00Z'),
      repository: expect.objectContaining({ name: 'Acme/Rocket' }),
      reason: { kind: 'commits', commits: 20 },
    } satisfies Today);

    const none = firstValueFrom(client.today());
    http.expectOne('/-/api/explore/today').flush(null, { status: 404, statusText: 'Not Found' });
    expect(await none).toBeNull();

    const failed = firstValueFrom(client.today());
    http
      .expectOne('/-/api/explore/today')
      .flush(null, { status: 503, statusText: 'Service Unavailable' });
    await expect(failed).rejects.toBeDefined();
  });

  it('reads each reason, and none it does not know (FR-EXPL-04)', () => {
    const reason = (reason: unknown) =>
      todayOf({ day: '2026-10-22', repository: ROCKET, reason })?.reason;
    expect(reason({ kind: 'release', tag: 'v1', published_at: '2026-10-10T10:00:00Z' })).toEqual({
      kind: 'release',
      tag: 'v1',
      publishedAt: new Date('2026-10-10T10:00:00Z'),
    });
    expect(reason({ kind: 'insight', insight: { kind: 'weekend', share: 0.5 } })).toEqual({
      kind: 'insight',
      insight: { kind: 'weekend', share: 0.5 },
    });
    expect(reason({ kind: 'stars', stars: 3 })).toEqual({ kind: 'stars', stars: 3 });
    expect(reason({ kind: 'milestone', milestone: ROCKET.milestone })).toEqual({
      kind: 'milestone',
      milestone: milestoneOf(ROCKET.milestone),
    });
    for (const nonsense of [
      { kind: 'trending' },
      { kind: 'commits', commits: 0 },
      { kind: 'insight', insight: { kind: 'night', share: 2 } },
      {
        kind: 'milestone',
        milestone: { kind: 'passed', figure: 'views', round: 10, day: '2026-10-01' },
      },
      null,
    ]) {
      expect(reason(nonsense)).toBeUndefined();
    }
  });

  it('reads milestones of each kind, as the server tells them', () => {
    const day = new Date('2026-10-15T00:00:00Z');
    expect(milestoneOf({ kind: 'anniversary', years: 3, day: '2026-10-15' })).toEqual({
      kind: 'anniversary',
      years: 3,
      day,
    });
    expect(milestoneOf({ kind: 'release', number: 10, tag: 'v2', day: '2026-10-15' })).toEqual({
      kind: 'release',
      number: 10,
      tag: 'v2',
      day,
    });
    expect(milestoneOf({ kind: 'anniversary', years: 0, day: '2026-10-15' })).toBeUndefined();
    expect(milestoneOf({ kind: 'release', number: 10, day: '2026-10-15' })).toBeUndefined();
    expect(milestoneOf({ kind: 'passed', figure: 'stars', round: 10 })).toBeUndefined();
  });

  it('keeps the view in the URL, without what is as it is by default', () => {
    expect(viewParams(DEFAULT_VIEW)).toEqual({ sort: null, language: null, page: null });
    expect(viewParams({ sort: 'releases', language: 'C#', page: 3 })).toEqual({
      sort: 'releases',
      language: 'C#',
      page: '3',
    });
    expect(readView(convertToParamMap({}))).toEqual(DEFAULT_VIEW);
    expect(readView(convertToParamMap({ sort: 'stars', language: 'Go', page: '2' }))).toEqual({
      sort: 'stars',
      language: 'Go',
      page: 2,
    });
    expect(readView(convertToParamMap({ sort: 'trending', language: '', page: '-1' }))).toEqual(
      DEFAULT_VIEW,
    );
    expect(readView(convertToParamMap({ page: '1.5' }))).toEqual(DEFAULT_VIEW);
  });
});
