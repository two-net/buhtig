import type { Command, CommandGroup } from './commands';

/** The palette's groups, in the order it lists them (FR-KEY-02). */
const GROUPS: readonly CommandGroup[] = [
  'dashboards',
  'dashboard',
  'comparison',
  'tabs',
  'pages',
  'account',
];

/** A group of what the palette lists, or the dashboard typed in it, which it lists apart. */
export interface Section {
  group: CommandGroup | 'typed';
  commands: Command[];
}

/**
 * What the command palette lists for `query` (FR-KEY-03): of `commands`, those whose label, detail
 * or keywords hold every word of it, whatever their case, by group, and in each, those whose label
 * starts with it first. All of them while it is empty.
 *
 * `typed` is the dashboard that the query names, if it names one (Table 4-1). It is listed first
 * if the query looks like a URL or `owner/repo`, and last otherwise, since any word could be an
 * organization's name; and not at all if another dashboard listed is the same.
 */
export function find(commands: readonly Command[], query: string, typed?: Command): Section[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const sections: Section[] = GROUPS.map((group) => ({
    group,
    commands: commands
      .filter((command) => command.group === group)
      .map((command, order) => ({ command, order, rank: rank(command, words) }))
      .filter(({ rank }) => rank >= 0)
      .sort((a, b) => a.rank - b.rank || a.order - b.order)
      .map(({ command }) => command),
  })).filter((section) => section.commands.length > 0);
  if (
    typed === undefined ||
    sections.some((section) => section.commands.some((command) => command.id === typed.id))
  ) {
    return sections;
  }
  const own: Section = { group: 'typed', commands: [typed] };
  return /[/.:]/.test(query) ? [own, ...sections] : [...sections, own];
}

/**
 * How well `command` matches `words`: 0 if its label starts with them, 1 if one of its label's
 * words starts with the first, 2 if it holds them elsewhere, and -1 if it does not hold them all.
 */
function rank(command: Command, words: string[]): number {
  if (words.length === 0) {
    return 0;
  }
  const label = command.label.toLowerCase();
  const text = [label, command.detail ?? '', ...(command.keywords ?? [])].join(' ').toLowerCase();
  if (!words.every((word) => text.includes(word))) {
    return -1;
  }
  if (label.startsWith(words.join(' '))) {
    return 0;
  }
  return label.split(/[\s/]+/).some((word) => word.startsWith(words[0])) ? 1 : 2;
}

/** The commands that `sections` list, in order, as the palette's options are. */
export function options(sections: readonly Section[]): Command[] {
  return sections.flatMap((section) => section.commands);
}
