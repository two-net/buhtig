import { Component, DOCUMENT, computed, inject, linkedSignal, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { Observable, catchError, map, of, switchMap } from 'rxjs';
import { Dialog } from '../dialog/dialog';
import { Icon } from '../icon/icon';
import { exploreOffered } from '../explore/offered';
import { DEVELOPER_DNA, EXPLORE, YOUR_PROFILE } from '../messages';
import { LOAD_PAGE } from '../preload/preload';
import { Recent } from '../recent/recent';
import { KINDS, problemMessage, resourceName } from '../search/messages';
import { Resource, dashboardPath, isUnfinished, parse } from '../search/parse';
import { Session, signInUrl } from '../session/session';
import { Personal } from '../shortcuts/personal';
import { pick, resourceOf } from '../shortcuts/pick';
import { KeyStyles } from '../styles/keys';
import { CharacterKeys } from './character-keys';
import { Command, Commands } from './commands';
import { Keys } from './keys';
import {
  ABOUT,
  GROUPS,
  HOME,
  NOTHING_FOUND,
  OPENED_HERE,
  PALETTE,
  PALETTE_PLACEHOLDER,
  PINNED,
  PRIVACY,
  RECENTLY_VIEWED,
  SETTINGS,
  SHORTCUTS,
  SIGN_IN,
  SIGN_OUT,
  results,
} from './messages';
import { find, options } from './rows';

let count = 0;

/**
 * The command palette (FR-KEY-01): one input in a dialog, which lists what the user can do and
 * where they can go, and narrows the list as they type (FR-KEY-03). It offers the dashboard that
 * they type, as the search box would open it (Table 4-1); their pins and history if they are
 * signed in (FR-SRCH-08), or else the public repositories opened on this BuhTig lately
 * (FR-SRCH-11); what the page shown offers, such as a dashboard's Refresh and its tabs; BuhTig's
 * own pages; and signing in or out (FR-KEY-02).
 *
 * The input is a combobox, and the list its listbox, whose option ↑ and ↓ choose, and Enter runs
 * (WAI-ARIA 1.2). The dialog closes as a command runs, and focus goes back to where it was first,
 * as it does on Esc (NFR-UX-03). It comes with its own code, loaded when it first opens, apart
 * from the home page's (NFR-PERF-02).
 */
@Component({
  selector: 'app-palette',
  imports: [Dialog, Icon, KeyStyles],
  templateUrl: './palette.html',
})
export class Palette {
  private readonly keys = inject(Keys);
  private readonly router = inject(Router);
  private readonly session = inject(Session);
  private readonly loadPage = inject(LOAD_PAGE);
  private readonly document = inject(DOCUMENT);
  private readonly personal = inject(Personal);
  private readonly recent = inject(Recent);
  private readonly offered = inject(Commands).list;

  protected readonly id = `palette-${count++}`;
  protected readonly query = signal('');
  /** Whether to show the keys of single characters that run commands too (FR-KEY-06). */
  protected readonly singleKeys = inject(CharacterKeys).enabled;

  /**
   * The dashboards that the palette suggests, once the server says: a signed-in user's pins and
   * history, as their home page lists them (FR-SRCH-08), or for a visitor, the public repositories
   * opened on this BuhTig lately (FR-SRCH-11). None when it cannot say.
   */
  private readonly suggested = toSignal(
    toObservable(this.session.user).pipe(
      switchMap((user): Observable<Command[]> => {
        if (user === undefined) {
          return of([]);
        }
        const suggested: Observable<Command[]> = user
          ? this.personal
              .list()
              .pipe(
                map(({ pins, recent }) =>
                  pick(pins, recent).map((shortcut) =>
                    this.dashboard(
                      resourceOf(shortcut),
                      shortcut.pinned ? PINNED : RECENTLY_VIEWED,
                    ),
                  ),
                ),
              )
          : this.recent
              .list()
              .pipe(
                map((repositories) =>
                  repositories.map(({ name }) =>
                    this.dashboard(resourceOf({ kind: 'repository', name }), OPENED_HERE),
                  ),
                ),
              );
        return suggested.pipe(catchError(() => of([])));
      }),
    ),
    { initialValue: [] },
  );

  /** The dashboard that the input names, as the search box would open it (Table 4-1). */
  private readonly typed = computed(() => {
    const parsed = parse(this.query());
    return parsed.ok ? this.dashboard(parsed.resource, KINDS[parsed.resource.kind]) : undefined;
  });

  /** BuhTig's own pages, and signing in or out, by whether the user is signed in. */
  private readonly own = computed((): Command[] => {
    const user = this.session.user();
    const goTo = (path: string) => () => void this.router.navigateByUrl(path);
    return [
      { id: 'home', label: HOME, group: 'pages', icon: 'home', run: goTo('/') },
      ...(user
        ? [
            {
              id: 'settings',
              label: SETTINGS,
              group: 'pages',
              icon: 'sliders',
              keywords: ['token', 'pins', 'history'],
              run: goTo('/-/settings'),
            } satisfies Command,
            {
              id: 'profile',
              label: YOUR_PROFILE,
              group: 'pages',
              icon: 'user',
              keywords: ['passport', 'year', 'publish', 'me'],
              run: goTo('/-/me'),
            } satisfies Command,
            {
              id: 'dna',
              label: DEVELOPER_DNA,
              group: 'pages',
              icon: 'sparkle',
              keywords: ['archetype', 'card', 'personality'],
              run: goTo('/-/me/dna'),
            } satisfies Command,
          ]
        : []),
      // A private instance has no Explore (FR-EXPL-06).
      ...(exploreOffered(this.document)
        ? [
            {
              id: 'explore',
              label: EXPLORE,
              group: 'pages',
              icon: 'pulse',
              keywords: ['repository of the day', 'busy', 'releases', 'stars'],
              run: goTo('/-/explore'),
            } satisfies Command,
          ]
        : []),
      { id: 'about', label: ABOUT, group: 'pages', icon: 'info', run: goTo('/-/about') },
      { id: 'privacy', label: PRIVACY, group: 'pages', icon: 'lock', run: goTo('/-/privacy') },
      {
        id: 'shortcuts',
        label: SHORTCUTS,
        group: 'pages',
        icon: 'question',
        keys: ['?'],
        keywords: ['keys', 'help'],
        run: () => this.keys.show('cheat-sheet'),
      },
      ...(user
        ? [
            {
              id: 'sign-out',
              label: SIGN_OUT,
              group: 'account',
              icon: 'logout',
              run: () => signOut(this.document),
            } satisfies Command,
          ]
        : user === null
          ? [
              {
                id: 'sign-in',
                label: SIGN_IN,
                group: 'account',
                icon: 'user',
                run: () => this.loadPage(signInUrl(this.router.url)),
              } satisfies Command,
            ]
          : []),
    ];
  });

  /** What the palette lists for what is typed, by group (FR-KEY-03). */
  protected readonly sections = computed(() =>
    find([...this.suggested(), ...this.offered(), ...this.own()], this.query(), this.typed()),
  );
  private readonly options = computed(() => options(this.sections()));

  /** The ids of the options, by the ids of their commands. */
  private readonly optionIds = computed(
    () => new Map(this.options().map((command, i) => [command.id, `${this.id}-option-${i}`])),
  );

  /**
   * The id of the command that Enter runs: the first one that can run, as the user types, and then
   * the one they choose, for as long as it is listed, as the list changes while they do, such as
   * once the suggestions come or Refresh counts down (FR-DATA-07).
   */
  protected readonly active = linkedSignal<
    { query: string; options: Command[] },
    string | undefined
  >({
    source: () => ({ query: this.query(), options: this.options() }),
    computation: ({ query, options }, previous) =>
      previous !== undefined &&
      previous.source.query === query &&
      options.some((command) => command.id === previous.value)
        ? previous.value
        : options.find((command) => !command.disabled)?.id,
  });
  protected readonly activeOption = computed(() => {
    const active = this.active();
    return active === undefined ? undefined : this.optionIds().get(active);
  });

  /**
   * What the palette says of what it found: how many commands, for assistive technology, or why it
   * found none, for everyone, as why the URL typed names no dashboard (FR-SRCH-09).
   */
  protected readonly status = computed(() => {
    const found = this.options().length;
    if (found > 0) {
      return results(found);
    }
    const query = this.query();
    const parsed = parse(query);
    return !parsed.ok && /[/.:]/.test(query) && !isUnfinished(query)
      ? problemMessage(parsed.problem)
      : NOTHING_FOUND;
  });
  protected readonly found = computed(() => this.options().length > 0);

  protected optionId(command: Command): string | undefined {
    return this.optionIds().get(command.id);
  }

  protected keydown(event: KeyboardEvent): void {
    if (event.isComposing) {
      return;
    }
    const options = this.options();
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (options.length === 0) {
        return;
      }
      const at = options.findIndex((command) => command.id === this.active());
      const step = event.key === 'ArrowDown' ? 1 : -1;
      const next =
        at < 0
          ? step > 0
            ? 0
            : options.length - 1
          : (at + step + options.length) % options.length;
      this.choose(options[next]);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const command = options.find(({ id }) => id === this.active());
      if (command !== undefined) {
        this.run(command);
      }
    }
  }

  /** Makes `command` the one that Enter runs, and shows it, if the list scrolls. */
  protected choose(command: Command): void {
    this.active.set(command.id);
    const option = this.document.getElementById(this.optionId(command) ?? '');
    // Not every environment can scroll; the tests' jsdom cannot.
    if (option !== null && typeof option.scrollIntoView === 'function') {
      option.scrollIntoView({ block: 'nearest' });
    }
  }

  /** Runs `command` once the palette has closed, unless it cannot run for now. */
  protected run(command: Command): void {
    if (!command.disabled) {
      this.keys.closeThen(() => command.run());
    }
  }

  protected close(): void {
    this.keys.close();
  }

  /** The command that opens `resource`'s dashboard, said to be `detail`, such as pinned. */
  private dashboard(resource: Resource, detail: string): Command {
    const path = dashboardPath(resource);
    return {
      id: `dashboard:${path.toLowerCase()}`,
      label: resourceName(resource),
      detail,
      group: 'dashboards',
      icon: resource.kind === 'repository' ? 'repo' : 'org',
      run: () => void this.router.navigateByUrl(path),
    };
  }

  protected readonly PALETTE = PALETTE;
  protected readonly PALETTE_PLACEHOLDER = PALETTE_PLACEHOLDER;
  protected readonly GROUPS = GROUPS;
}

/**
 * Signs the user out, as the account menu's "Sign out" does: with a form that posts to the
 * server, which ends the session and sends the browser home (FR-AUTH-07).
 */
function signOut(document: Document): void {
  const form = document.createElement('form');
  form.method = 'post';
  form.action = '/-/auth/sign-out';
  form.hidden = true;
  document.body.append(form);
  form.submit();
}
