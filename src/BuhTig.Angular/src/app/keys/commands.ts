import { DestroyRef, Injectable, Signal, computed, inject, signal } from '@angular/core';
import type { IconName } from '../icon/icon';

/**
 * Where the command palette lists a command (FR-KEY-02): the dashboards it can open, what the
 * dashboard shown offers, or the comparison shown, the dashboard's tabs, BuhTig's own pages, and
 * signing in or out.
 */
export type CommandGroup = 'dashboards' | 'dashboard' | 'comparison' | 'tabs' | 'pages' | 'account';

/** Something the user can do from the command palette, and maybe with keys of its own. */
export interface Command {
  /** What tells it apart from the others offered with it. */
  id: string;
  label: string;
  /** What the palette says beside the label, such as that a dashboard is pinned. */
  detail?: string;
  group: CommandGroup;
  icon: IconName;
  /** The keys that run it too, one after the other, such as `g` then `i` (FR-KEY-05). */
  keys?: readonly string[];
  /** Other words that find it, such as "share" for "Copy link". */
  keywords?: readonly string[];
  /** Whether it leads where the page is already, as the tab shown does. */
  current?: boolean;
  /** Whether it cannot run for now, as Refresh cannot for a minute after it has (FR-DATA-07). */
  disabled?: boolean;
  run(): void;
}

/**
 * The commands that what is on the page offers, such as a dashboard's Refresh and its tabs, for
 * the command palette to list (FR-KEY-02) and their keys to run (FR-KEY-05). Each part of the page
 * offers its own, as it shows them, and they go with it, so that they do as its buttons do.
 */
@Injectable({ providedIn: 'root' })
export class Commands {
  private readonly offered = signal<readonly Signal<readonly Command[]>[]>([]);

  /** Every command offered now, in the order they were. */
  readonly list = computed(() => this.offered().flatMap((commands) => commands()));

  /**
   * Offers `commands`, as they change, for as long as what offers them is on the page: call it
   * where `inject` can be, as in a constructor.
   */
  offer(commands: Signal<readonly Command[]>, destroyRef = inject(DestroyRef)): void {
    this.offered.update((offered) => [...offered, commands]);
    destroyRef.onDestroy(() =>
      this.offered.update((offered) => offered.filter((other) => other !== commands)),
    );
  }

  /** The command that `keys`, pressed one after the other, run, if any. */
  withKeys(...keys: string[]): Command | undefined {
    return this.list().find(
      (command) =>
        command.keys?.length === keys.length && command.keys.every((key, i) => key === keys[i]),
    );
  }

  /** Whether some command starts with `key`, which then waits for the next. */
  startsWith(key: string): boolean {
    return this.list().some(
      (command) => (command.keys?.length ?? 0) > 1 && command.keys![0] === key,
    );
  }
}
