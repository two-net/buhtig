import { Command, CommandGroup } from './commands';
import { find, options } from './rows';

function command(group: CommandGroup, label: string, init: Partial<Command> = {}): Command {
  return { id: `${group}:${label}`, label, group, icon: 'info', run: () => {}, ...init };
}

const COMMANDS = [
  command('account', 'Sign out'),
  command('pages', 'Home'),
  command('pages', 'Settings', { keywords: ['token'] }),
  command('pages', 'About'),
  command('tabs', 'Go to Overview'),
  command('tabs', 'Go to Issues'),
  command('dashboard', 'Refresh'),
  command('dashboard', 'Copy link', { keywords: ['share'] }),
  command('dashboards', 'acme/widget', { id: 'dashboard:/acme/widget', detail: 'Pinned' }),
  command('dashboards', 'acme', { id: 'dashboard:/acme', detail: 'Recently viewed' }),
];

/** What `found` lists, by group, as labels. */
function listed(found: ReturnType<typeof find>): [string, string[]][] {
  return found.map(({ group, commands }) => [group, commands.map(({ label }) => label)]);
}

const typed = (path: string, label = path.slice(1)): Command => ({
  ...command('dashboards', label, { detail: 'Repository' }),
  id: `dashboard:${path}`,
});

describe('find (FR-KEY-03)', () => {
  it('lists every command while nothing is typed, by group, in the palette’s order', () => {
    expect(listed(find(COMMANDS, '  '))).toEqual([
      ['dashboards', ['acme/widget', 'acme']],
      ['dashboard', ['Refresh', 'Copy link']],
      ['tabs', ['Go to Overview', 'Go to Issues']],
      ['pages', ['Home', 'Settings', 'About']],
      ['account', ['Sign out']],
    ]);
  });

  it('lists those that hold every word typed, whatever their case, and no empty group', () => {
    expect(listed(find(COMMANDS, 'ISS'))).toEqual([['tabs', ['Go to Issues']]]);
    expect(listed(find(COMMANDS, 'go iss'))).toEqual([['tabs', ['Go to Issues']]]);
    expect(listed(find(COMMANDS, 'go zzz'))).toEqual([]);
  });

  it('finds commands by their detail and keywords too', () => {
    expect(listed(find(COMMANDS, 'pinned'))).toEqual([['dashboards', ['acme/widget']]]);
    expect(listed(find(COMMANDS, 'share'))).toEqual([['dashboard', ['Copy link']]]);
    expect(listed(find(COMMANDS, 'token'))).toEqual([['pages', ['Settings']]]);
  });

  it('lists first in each group what starts with what is typed, then what has a word that does', () => {
    const commands = [
      command('pages', 'Go to Overview'),
      command('pages', 'Overview of pulls'),
      command('pages', 'Leftover'),
    ];
    expect(listed(find(commands, 'over'))).toEqual([
      ['pages', ['Overview of pulls', 'Go to Overview', 'Leftover']],
    ]);
    expect(listed(find(COMMANDS, 'widget'))).toEqual([['dashboards', ['acme/widget']]]);
  });

  it('lists the dashboard typed first if it looks like a URL or owner/repo, last otherwise', () => {
    expect(listed(find(COMMANDS, 'github.com/octo/cat', typed('/octo/cat')))).toEqual([
      ['typed', ['octo/cat']],
    ]);
    expect(listed(find(COMMANDS, 'about', typed('/about')))).toEqual([
      ['pages', ['About']],
      ['typed', ['about']],
    ]);
    expect(listed(find(COMMANDS, 'acme/', typed('/acme/x', 'acme/x')))[0]).toEqual([
      'typed',
      ['acme/x'],
    ]);
  });

  it('does not list the dashboard typed twice', () => {
    expect(listed(find(COMMANDS, 'acme/widget', typed('/acme/widget')))).toEqual([
      ['dashboards', ['acme/widget']],
    ]);
  });

  it('lists every command found as one list of options, in order', () => {
    expect(options(find(COMMANDS, 'o')).map(({ label }) => label)).toEqual([
      'Copy link',
      'Go to Overview',
      'Go to Issues',
      'Home',
      'Settings',
      'About',
      'Sign out',
    ]);
  });
});
