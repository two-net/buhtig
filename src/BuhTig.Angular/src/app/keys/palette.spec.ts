import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, inject, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { LOAD_PAGE } from '../preload/preload';
import { CharacterKeys } from './character-keys';
import { Command, Commands } from './commands';
import { Keys } from './keys';
import { Palette } from './palette';

const MONA = { login: 'mona', name: 'Mona Lisa', avatar_url: 'https://example.com/mona.png' };

/** A page with what opened the palette, and what it offers, as a dashboard does. */
@Component({
  imports: [Palette],
  template: `
    <button id="opener">Open</button>
    @if (keys.shown() === 'palette') {
      <app-palette />
    }
  `,
})
class Host {
  readonly keys = inject(Keys);
  readonly refresh = vi.fn();
  readonly issues = vi.fn();
  readonly offered = signal<Command[]>([
    {
      id: 'refresh',
      label: 'Refresh in 42 s',
      group: 'dashboard',
      icon: 'refresh',
      disabled: true,
      run: this.refresh,
    },
    {
      id: 'issues',
      label: 'Go to Issues',
      group: 'tabs',
      icon: 'issue',
      keys: ['g', 'i'],
      run: this.issues,
    },
  ]);

  constructor() {
    inject(Commands).offer(this.offered);
  }
}

describe('Palette (FR-KEY-01 to 03)', () => {
  let fixture: ComponentFixture<Host>;
  let http: HttpTestingController;
  let navigate: ReturnType<typeof vi.fn>;
  let loadPage: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    loadPage = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: LOAD_PAGE, useValue: loadPage },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true) as never;
    fixture = TestBed.createComponent(Host);
    // Attached, so that what is in it can take the focus.
    document.body.append(fixture.nativeElement);
    await fixture.whenStable();
  });

  afterEach(() => {
    TestBed.inject(Keys).close();
    (fixture.nativeElement as HTMLElement).remove();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  const element = () => fixture.nativeElement as HTMLElement;
  const dialog = () => element().querySelector<HTMLElement>('[role="dialog"]');
  const input = () => element().querySelector<HTMLInputElement>('input[role="combobox"]')!;
  const listbox = () => element().querySelector<HTMLElement>('[role="listbox"]')!;
  const options = () => [...element().querySelectorAll<HTMLElement>('[role="option"]')];
  const labels = () =>
    options().map((option) => option.querySelector('.palette-label')!.textContent?.trim());
  const active = () => options().find((option) => option.getAttribute('aria-selected') === 'true');
  const activeLabel = () => active()?.querySelector('.palette-label')?.textContent?.trim();
  const status = () => element().querySelector<HTMLElement>('[role="status"]')!;
  /** What the palette lists, by the headings of its groups. */
  const groups = () =>
    [...listbox().querySelectorAll<HTMLElement>('[role="group"]')].map((group) => [
      document.getElementById(group.getAttribute('aria-labelledby')!)?.textContent?.trim(),
      [...group.querySelectorAll('[role="option"] .palette-label')].map((label) =>
        label.textContent?.trim(),
      ),
    ]);

  /** Opens the palette from the opener, for a visitor or for `user`, and answers what it asks. */
  async function open(user: typeof MONA | null = null): Promise<void> {
    element().querySelector<HTMLElement>('#opener')!.focus();
    TestBed.inject(Keys).show('palette');
    await fixture.whenStable();
    http.expectOne('/-/api/session').flush({ user, token: null });
    await fixture.whenStable();
  }

  async function type(text: string): Promise<void> {
    input().value = text;
    input().dispatchEvent(new Event('input'));
    await fixture.whenStable();
  }

  function press(key: string, init: KeyboardEventInit = {}): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
    input().dispatchEvent(event);
    return event;
  }

  async function recent(...names: string[]): Promise<void> {
    http.expectOne('/-/api/recent').flush({
      repositories: names.map((name) => ({
        name,
        owner_avatar_url: null,
        description: null,
        language: null,
        stars: 1,
        forks: 0,
        pushed_at: null,
        fetched_at: null,
      })),
    });
    await fixture.whenStable();
  }

  it('is a dialog whose input is a combobox of a listbox, with focus in it (FR-KEY-03)', async () => {
    await open();
    await recent();
    expect(dialog()?.getAttribute('aria-modal')).toBe('true');
    expect(dialog()?.querySelector('h2')?.textContent).toBe('Command palette');
    expect(document.activeElement).toBe(input());
    expect(input().getAttribute('aria-label')).toBe('Command palette');
    expect(input().getAttribute('aria-expanded')).toBe('true');
    expect(input().getAttribute('aria-autocomplete')).toBe('list');
    expect(input().getAttribute('aria-controls')).toBe(listbox().id);
    expect(input().placeholder).toBe('Type a command or a GitHub URL');
    // The first command that can run, not Refresh, which cannot for now.
    expect(input().getAttribute('aria-activedescendant')).toBe(active()!.id);
    expect(activeLabel()).toBe('Go to Issues');
  });

  it('offers a visitor the public repositories opened lately, and what they can do (FR-KEY-02)', async () => {
    await open();
    await recent('acme/widget', 'octo/cat');
    expect(groups()).toEqual([
      ['Dashboards', ['acme/widget', 'octo/cat']],
      ['This dashboard', ['Refresh in 42 s']],
      ['Tabs', ['Go to Issues']],
      ['Pages', ['Home', 'Explore', 'About', 'Privacy', 'Keyboard shortcuts']],
      ['Account', ['Sign in']],
    ]);
    expect(options()[0].querySelector('.palette-detail')?.textContent).toBe(
      'Recently viewed on this BuhTig',
    );
    expect(http.match('/-/api/shortcuts')).toEqual([]);
  });

  it('offers a signed-in user their pins first, then their history, Settings, their profile and their DNA (FR-SRCH-08)', async () => {
    await open(MONA);
    http.expectOne('/-/api/shortcuts').flush({
      pins: [{ kind: 'organization', name: 'acme' }],
      recent: [
        { kind: 'repository', name: 'acme/widget' },
        { kind: 'organization', name: 'acme' },
      ],
    });
    await fixture.whenStable();
    expect(groups()).toEqual([
      ['Dashboards', ['acme', 'acme/widget']],
      ['This dashboard', ['Refresh in 42 s']],
      ['Tabs', ['Go to Issues']],
      [
        'Pages',
        [
          'Home',
          'Settings',
          'Your profile',
          'Developer DNA',
          'Explore',
          'About',
          'Privacy',
          'Keyboard shortcuts',
        ],
      ],
      ['Account', ['Sign out']],
    ]);
    expect(options().map((option) => option.querySelector('.palette-detail')?.textContent)).toEqual(
      ['Pinned', 'Recently viewed', ...Array(11).fill(undefined)],
    );
    expect(http.match('/-/api/recent')).toEqual([]);
  });

  it('offers no Explore where the instance is private (FR-EXPL-06)', async () => {
    const meta = document.createElement('meta');
    meta.name = 'buhtig-access';
    meta.content = 'private';
    document.head.append(meta);
    try {
      await open();
      await recent();
      expect(groups().find(([group]) => group === 'Pages')).toEqual([
        'Pages',
        ['Home', 'About', 'Privacy', 'Keyboard shortcuts'],
      ]);
    } finally {
      meta.remove();
    }
  });

  it('leads to Explore (FR-EXPL-01)', async () => {
    await open();
    await recent();
    await type('repository of the day');
    expect(labels()).toEqual(['Explore']);
    press('Enter');
    await fixture.whenStable();
    expect(navigate).toHaveBeenCalledWith('/-/explore');
  });

  it('offers no dashboards when the server cannot say which', async () => {
    await open();
    http.expectOne('/-/api/recent').flush(null, { status: 503, statusText: 'Unavailable' });
    await fixture.whenStable();
    expect(groups()[0][0]).toBe('This dashboard');
  });

  it('narrows the list as the user types, and says how many it finds', async () => {
    await open();
    await recent('acme/widget');
    expect(status().textContent).toBe('9 results');
    expect(status().classList).toContain('sr');
    // Any word could be an organization's name, which the palette offers last.
    await type('priv');
    expect(groups()).toEqual([
      ['Pages', ['Privacy']],
      ['Open a dashboard', ['priv']],
    ]);
    expect(status().textContent).toBe('2 results');
    expect(activeLabel()).toBe('Privacy');
    await type('sign in');
    expect(labels()).toEqual(['Sign in']);
    expect(status().textContent).toBe('1 result');
  });

  it('chooses with ↓ and ↑, round the list, and Enter runs what it chose', async () => {
    await open();
    await recent();
    await type('o');
    expect(labels()).toEqual([
      'Go to Issues',
      'Home',
      'Explore',
      'About',
      'Keyboard shortcuts',
      'o',
    ]);
    expect(activeLabel()).toBe('Go to Issues');
    expect(press('ArrowUp').defaultPrevented).toBe(true);
    await fixture.whenStable();
    expect(activeLabel()).toBe('o');
    expect(input().getAttribute('aria-activedescendant')).toBe(active()!.id);
    press('ArrowDown');
    press('ArrowDown');
    await fixture.whenStable();
    expect(activeLabel()).toBe('Home');
    expect(press('Enter').defaultPrevented).toBe(true);
    await fixture.whenStable();
    expect(navigate).toHaveBeenCalledWith('/');
  });

  it('closes before it runs a command, so that focus is back where it was (WCAG 2.4.3)', async () => {
    await open();
    await recent();
    let seen: [Element | null, HTMLElement | null] | undefined;
    navigate.mockImplementation(async () => {
      seen = [document.activeElement, dialog()];
      return true;
    });
    await type('about');
    press('Enter');
    expect(navigate).not.toHaveBeenCalled();
    await fixture.whenStable();
    expect(seen).toEqual([element().querySelector('#opener'), null]);
    expect(navigate).toHaveBeenCalledWith('/-/about');
  });

  it('opens the dashboard typed as the search box would, first for a URL (Table 4-1)', async () => {
    await open();
    await recent();
    await type('https://github.com/octo/cat/pulls');
    expect(groups()).toEqual([['Open a dashboard', ['octo/cat']]]);
    expect(options()[0].querySelector('.palette-detail')?.textContent).toBe('Repository');
    press('Enter');
    await fixture.whenStable();
    expect(navigate).toHaveBeenCalledWith('/octo/cat');
  });

  it('says why a URL names no dashboard, and Enter then does nothing (FR-SRCH-09)', async () => {
    await open();
    await recent();
    await type('https://gitlab.com/octo/cat');
    expect(options()).toEqual([]);
    expect(status().textContent).toBe('BuhTig supports github.com URLs only.');
    expect(status().classList).not.toContain('sr');
    press('Enter');
    await fixture.whenStable();
    expect(dialog()).not.toBeNull();
    expect(navigate).not.toHaveBeenCalled();

    await type('no such thing');
    expect(status().textContent).toBe('Nothing matches. Try other words, or a GitHub URL.');
  });

  it('lists what cannot run for now, which neither Enter nor a click runs', async () => {
    await open();
    await recent();
    await type('refresh');
    const refresh = options().find((option) => option.textContent?.includes('Refresh'))!;
    expect(refresh.getAttribute('aria-disabled')).toBe('true');
    press('ArrowDown');
    await fixture.whenStable();
    expect(active()).toBe(refresh);
    press('Enter');
    refresh.click();
    await fixture.whenStable();
    expect(fixture.componentInstance.refresh).not.toHaveBeenCalled();
    expect(dialog()).not.toBeNull();
  });

  it('runs what is clicked, which keeps focus in the input until then', async () => {
    await open();
    await recent();
    const issues = options().find((option) => option.textContent?.includes('Issues'))!;
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    issues.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    issues.click();
    await fixture.whenStable();
    expect(fixture.componentInstance.issues).toHaveBeenCalledTimes(1);
    expect(dialog()).toBeNull();
  });

  it('shows the keys that run a command too, while single-key shortcuts are on (FR-KEY-06)', async () => {
    await open();
    await recent();
    const keys = () =>
      options().map((option) =>
        [...option.querySelectorAll('.palette-keys kbd')].map((key) => key.textContent),
      );
    expect(keys().filter((shown) => shown.length > 0)).toEqual([['g', 'i'], ['?']]);
    TestBed.inject(CharacterKeys).set(false);
    await fixture.whenStable();
    expect(keys().filter((shown) => shown.length > 0)).toEqual([]);
  });

  it('opens the list of shortcuts', async () => {
    await open();
    await recent();
    await type('keyboard');
    press('Enter');
    await fixture.whenStable();
    expect(TestBed.inject(Keys).shown()).toBe('cheat-sheet');
  });

  it('signs a visitor in, back to where they are (FR-AUTH-05)', async () => {
    await open();
    await recent();
    await type('sign in');
    press('Enter');
    await fixture.whenStable();
    expect(loadPage).toHaveBeenCalledWith('/-/auth/sign-in?return_to=%2F');
  });

  it('signs a signed-in user out, as the account menu does (FR-AUTH-07)', async () => {
    const posted: HTMLFormElement[] = [];
    vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(function (
      this: HTMLFormElement,
    ) {
      posted.push(this);
    });
    await open(MONA);
    http.expectOne('/-/api/shortcuts').flush({ pins: [], recent: [] });
    await type('sign out');
    press('Enter');
    await fixture.whenStable();
    expect(posted.map((form) => [form.method, new URL(form.action).pathname])).toEqual([
      ['post', '/-/auth/sign-out'],
    ]);
    posted[0].remove();
  });

  it('closes on Esc, and gives the focus back', async () => {
    await open();
    await recent();
    press('Escape');
    await fixture.whenStable();
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(element().querySelector('#opener'));
  });
});
