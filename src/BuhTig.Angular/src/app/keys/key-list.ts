import { Component, computed, inject } from '@angular/core';
import { ORGANIZATION_TABS, REPOSITORY_TABS, TabInfo } from '../dashboard/tabs';
import { CharacterKeys } from './character-keys';
import { paletteKeys } from './keys';
import {
  ANYWHERE,
  BACK_TO_HIGHLIGHTS,
  CHOOSE,
  CLEAR_SEARCH,
  CLOSE,
  FIRST_AND_LAST,
  FIRST_AND_LAST_SLIDE,
  IN_CHART,
  IN_PALETTE,
  IN_REVIEW,
  IN_SEARCH,
  JUMP_TO_SEARCH,
  ON_ORGANIZATION,
  ON_REPOSITORY,
  OPEN_DASHBOARD,
  OPEN_PALETTE,
  JOINS,
  PREVIOUS_OR_NEXT,
  READ_VALUES,
  RUN,
  SHOW_SHORTCUTS,
  SINGLE_KEYS_OFF,
} from './messages';

/** A shortcut as the list shows it: its keys, how they go together, and what they do. */
interface Shortcut {
  keys: string[];
  join?: keyof typeof JOINS;
  does: string;
}

/** A group of shortcuts, by where they work. */
interface Group {
  heading: string;
  shortcuts: Shortcut[];
}

/**
 * Every key that BuhTig answers to, by where it does (FR-KEY-04), as the list of shortcuts and the
 * About page show them. The command palette's are as the user's keyboard names them, and the
 * dashboards' are those of their tabs (Table 4-5). While single-key shortcuts are off, it leaves
 * them out, and says so (FR-KEY-06).
 */
@Component({
  selector: 'app-key-list',
  template: `
    <div class="key-list">
      @for (group of groups(); track group.heading) {
        <section>
          <h3>{{ group.heading }}</h3>
          <ul>
            @for (shortcut of group.shortcuts; track shortcut.does) {
              <li>
                <span class="combo">
                  @for (key of shortcut.keys; track $index) {
                    @if (!$first) {
                      <span class="sr">{{ JOINS[shortcut.join ?? 'together'] }}</span>
                    }
                    <kbd>{{ key }}</kbd>
                  }
                </span>
                <!-- The space, which the layout drops, keeps the keys and the words apart. -->
                <span class="does">{{ ' ' + shortcut.does }}</span>
              </li>
            }
          </ul>
        </section>
      }
    </div>
    @if (!singleKeys()) {
      <p class="off">{{ SINGLE_KEYS_OFF }}</p>
    }
  `,
  styles: `
    .key-list {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(240px, 100%), 1fr));
      gap: 16px 24px;
    }
    h3 {
      margin: 0 0 6px;
      font-size: 13px;
      font-weight: 600;
    }
    ul {
      margin: 0;
      padding: 0;
      list-style: none;
      font-size: 14px;
    }
    li {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-top: 6px;
      color: var(--fg-muted);
    }
    .combo {
      display: inline-flex;
      flex: none;
      gap: 3px;
      min-width: 80px;
    }
    .off {
      margin: 16px 0 0;
      color: var(--fg-muted);
      font-size: 14px;
    }
  `,
})
export class KeyList {
  protected readonly singleKeys = inject(CharacterKeys).enabled;

  protected readonly groups = computed((): Group[] => {
    const single = this.singleKeys();
    const anywhere: Shortcut[] = [{ keys: paletteKeys(), does: OPEN_PALETTE }];
    if (single) {
      anywhere.push({ keys: ['?'], does: SHOW_SHORTCUTS }, { keys: ['/'], does: JUMP_TO_SEARCH });
    }
    return [
      { heading: ANYWHERE, shortcuts: anywhere },
      {
        heading: IN_SEARCH,
        shortcuts: [
          { keys: ['Enter'], does: OPEN_DASHBOARD },
          { keys: ['Esc'], does: CLEAR_SEARCH },
        ],
      },
      ...(single
        ? [
            { heading: ON_REPOSITORY, shortcuts: REPOSITORY_TABS.map(byTab) },
            { heading: ON_ORGANIZATION, shortcuts: ORGANIZATION_TABS.map(byTab) },
          ]
        : []),
      {
        heading: IN_CHART,
        shortcuts: [
          { keys: ['←', '→'], join: 'either', does: READ_VALUES },
          { keys: ['Home', 'End'], join: 'either', does: FIRST_AND_LAST },
        ],
      },
      {
        heading: IN_REVIEW,
        shortcuts: [
          { keys: ['←', '→'], join: 'either', does: PREVIOUS_OR_NEXT },
          { keys: ['Home', 'End'], join: 'either', does: FIRST_AND_LAST_SLIDE },
          { keys: ['Esc'], does: BACK_TO_HIGHLIGHTS },
        ],
      },
      {
        heading: IN_PALETTE,
        shortcuts: [
          { keys: ['↑', '↓'], join: 'either', does: CHOOSE },
          { keys: ['Enter'], does: RUN },
          { keys: ['Esc'], does: CLOSE },
        ],
      },
    ];
  });

  protected readonly JOINS = JOINS;
  protected readonly SINGLE_KEYS_OFF = SINGLE_KEYS_OFF;
}

/** The shortcut of a dashboard's tab: `g`, then its letter. */
function byTab({ label, key }: TabInfo<string>): Shortcut {
  return { keys: ['g', key], join: 'then', does: label };
}
