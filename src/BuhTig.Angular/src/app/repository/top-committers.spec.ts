import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RepositoryData } from '../dashboard/data';
import { Committers } from '../dashboard/resources';
import { compactNumber } from '../format/format';
import {
  CAPPED,
  COMMITTERS_HEADERS,
  NO_COMMITTERS,
  NO_MERGES,
  TOO_MANY_COMMITTERS,
  committersDescription,
} from '../highlights/messages';
import { Load } from '../widget/load';
import { FAILED } from '../widget/messages';
import { RepositoryTopCommitters } from './top-committers';

/** The top committers of `acme/widget`'s last 52 weeks. */
const COMMITTERS: Committers = {
  committers: [
    {
      login: 'alice',
      avatarUrl: 'https://avatars.githubusercontent.com/u/2?v=4',
      url: 'https://github.com/alice',
      commits: 1_234,
    },
    { login: 'dependabot[bot]', avatarUrl: undefined, url: undefined, commits: 9 },
  ],
  authors: 23,
  commits: 1_300,
  capped: false,
  tooLarge: false,
};

describe('RepositoryTopCommitters', () => {
  const committers = signal<Load<Committers>>({ status: 'loading' });
  const retry = vi.fn();
  let fixture: ComponentFixture<RepositoryTopCommitters>;

  beforeEach(async () => {
    committers.set({ status: 'loading' });
    retry.mockClear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: RepositoryData,
          useValue: { committers: () => ({ state: committers, retry }) },
        },
      ],
    });
    fixture = TestBed.createComponent(RepositoryTopCommitters);
    await fixture.whenStable();
  });

  const element = () => fixture.nativeElement as HTMLElement;
  const bars = () => [...element().querySelectorAll('.hbar')];
  const summary = () => element().querySelector('.w-sub')?.textContent?.trim();
  const notes = () =>
    [...element().querySelectorAll('.hl-note')].map((note) => note.textContent?.trim());

  async function answer(data: Committers): Promise<void> {
    committers.set({ status: 'ready', data });
    await fixture.whenStable();
  }

  it("charts the year's top committers by commits, with their avatars and profiles (FR-HIGH-03)", async () => {
    expect(element().querySelector('h2')?.textContent).toBe('Top committers');
    expect(element().querySelector('.skel.bar')).not.toBeNull();
    await answer(COMMITTERS);
    expect(
      bars().map((bar) => [
        bar.querySelector('.lab')?.textContent?.trim(),
        bar.querySelector('b')?.textContent,
        bar.getAttribute('href'),
      ]),
    ).toEqual([
      ['alice', compactNumber(1_234), 'https://github.com/alice'],
      ['dependabot[bot]', '9', null],
    ]);
    expect(bars()[0].querySelector('img')?.getAttribute('src')).toBe(
      COMMITTERS.committers[0].avatarUrl,
    );
  });

  it('says how many authors and commits there were, and lists them as a table (NFR-UX-04)', async () => {
    await answer(COMMITTERS);
    expect(summary()).toBe(committersDescription(2, 23, 1_300));
    expect(element().querySelector('.hbars')?.getAttribute('aria-label')).toBe(summary());
    element().querySelector<HTMLButtonElement>('.w-head button')!.click();
    await fixture.whenStable();
    expect(
      [...element().querySelectorAll('tr')].map((row) =>
        [...row.children].map((cell) => cell.textContent?.trim()),
      ),
    ).toEqual([[...COMMITTERS_HEADERS], ['@alice', '1,234'], ['@dependabot[bot]', '9']]);
  });

  it('notes that merges are left out, and when others may have committed too', async () => {
    await answer(COMMITTERS);
    expect(notes()).toEqual([NO_MERGES]);
    await answer({ ...COMMITTERS, capped: true });
    expect(notes()).toEqual([NO_MERGES, CAPPED]);
  });

  it("says GitHub doesn't count the commits of repositories this large by author", async () => {
    await answer({
      committers: [],
      authors: undefined,
      commits: undefined,
      capped: false,
      tooLarge: true,
    });
    expect(element().querySelector('.w-body p.w-state')?.textContent?.trim()).toBe(
      TOO_MANY_COMMITTERS,
    );
    expect(element().querySelector('.hbars, .w-sub, .w-head button, .hl-note')).toBeNull();
  });

  it('says when there were none', async () => {
    await answer({ ...COMMITTERS, committers: [], authors: 0, commits: 0 });
    expect(element().querySelector('.w-state span')?.textContent).toBe(NO_COMMITTERS);
    expect(element().querySelector('.hbars')).toBeNull();
  });

  it('says when they failed to load, and tries again', async () => {
    committers.set({ status: 'error', failure: 'github' });
    await fixture.whenStable();
    expect(element().querySelector('.w-state span')?.textContent).toBe(FAILED);
    element().querySelector('button')!.click();
    expect(retry).toHaveBeenCalledOnce();
  });
});
