import { Component, inject, input, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Command, Commands } from './commands';

/** A command of `group`, which does nothing. */
function command(id: string, init: Partial<Command> = {}): Command {
  return { id, label: id, group: 'dashboard', icon: 'info', run: () => {}, ...init };
}

@Component({ selector: 'app-offers', template: '' })
class Offers {
  readonly commands = input.required<Command[]>();
  constructor() {
    inject(Commands).offer(this.commands);
  }
}

@Component({
  imports: [Offers],
  template: `
    @if (first()) {
      <app-offers [commands]="firstCommands()" />
    }
    <app-offers [commands]="[second]" />
  `,
})
class Host {
  readonly first = signal(true);
  readonly firstCommands = signal([command('refresh'), command('pin')]);
  readonly second = command('tab', { group: 'tabs', keys: ['g', 'i'] });
}

describe('Commands', () => {
  it('lists what the page offers, as it changes, until what offers it goes', async () => {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const commands = TestBed.inject(Commands);
    /** The ids of the commands, in any order, as the palette lists them by group. */
    const ids = () =>
      commands.list().map(({ id, disabled }) => (disabled ? `${id} (disabled)` : id));
    expect(ids().sort()).toEqual(['pin', 'refresh', 'tab']);

    fixture.componentInstance.firstCommands.set([command('refresh', { disabled: true })]);
    await fixture.whenStable();
    expect(ids().sort()).toEqual(['refresh (disabled)', 'tab']);

    fixture.componentInstance.first.set(false);
    await fixture.whenStable();
    expect(ids()).toEqual(['tab']);

    fixture.destroy();
    expect(commands.list()).toEqual([]);
  });

  it('finds a command by its keys, and whether a key starts some (FR-KEY-05)', async () => {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const commands = TestBed.inject(Commands);
    expect(commands.withKeys('g', 'i')?.id).toBe('tab');
    expect(commands.withKeys('g', 'p')).toBeUndefined();
    expect(commands.withKeys('g')).toBeUndefined();
    expect(commands.startsWith('g')).toBe(true);
    expect(commands.startsWith('i')).toBe(false);

    fixture.destroy();
    expect(commands.startsWith('g')).toBe(false);
  });
});
