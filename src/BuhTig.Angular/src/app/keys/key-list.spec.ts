import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CharacterKeys } from './character-keys';
import { KeyList } from './key-list';

describe('KeyList (FR-KEY-04)', () => {
  let fixture: ComponentFixture<KeyList>;

  async function create(platform = 'Win32'): Promise<void> {
    vi.spyOn(Navigator.prototype, 'platform', 'get').mockReturnValue(platform);
    fixture = TestBed.createComponent(KeyList);
    await fixture.whenStable();
  }

  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  const element = () => fixture.nativeElement as HTMLElement;
  /** Each group's heading, and its shortcuts, as their keys and what they do. */
  const groups = () =>
    [...element().querySelectorAll('section')].map((section) => [
      section.querySelector('h3')?.textContent,
      [...section.querySelectorAll('li')].map((item) => [
        [...item.querySelectorAll('kbd')].map((key) => key.textContent).join(' '),
        item.querySelector('.does')?.textContent?.trim(),
      ]),
    ]);

  it('lists every key BuhTig answers to, by where it works', async () => {
    await create();
    expect(groups()).toEqual([
      [
        'Anywhere',
        [
          ['Ctrl K', 'Open the command palette'],
          ['?', 'Show these shortcuts'],
          ['/', 'Jump to the search box'],
        ],
      ],
      [
        'In the search box',
        [
          ['Enter', 'Open the dashboard'],
          ['Esc', 'Clear the search box'],
        ],
      ],
      [
        "On a repository's dashboard",
        [
          ['g o', 'Overview'],
          ['g a', 'Activity'],
          ['g h', 'Highlights'],
          ['g i', 'Issues'],
          ['g p', 'Pull requests'],
          ['g c', 'Contributors'],
          ['g r', 'Releases'],
          ['g d', 'Dependencies'],
        ],
      ],
      [
        "On an organization's dashboard",
        [
          ['g o', 'Overview'],
          ['g h', 'Highlights'],
          ['g r', 'Repositories'],
          ['g p', 'People'],
          ['g d', 'Dependencies'],
          ['g u', 'Universe'],
        ],
      ],
      [
        'In a chart',
        [
          ['← →', 'Read each value'],
          ['Home End', 'Go to the first or the last'],
        ],
      ],
      [
        'In a year in review',
        [
          ['← →', 'Go to the previous or the next slide'],
          ['Home End', 'Go to the first or the last slide'],
          ['Esc', 'Go back to Highlights'],
        ],
      ],
      [
        'In the command palette',
        [
          ['↑ ↓', 'Choose a command'],
          ['Enter', 'Run it'],
          ['Esc', 'Close the palette'],
        ],
      ],
    ]);
  });

  it('names ⌘ on Apple’s systems', async () => {
    await create('MacIntel');
    expect(groups()[0][1]).toContainEqual(['⌘ K', 'Open the command palette']);
  });

  it('tells assistive technology how keys go together: at once, either, or in turn', async () => {
    await create();
    const read = (does: string) =>
      [...element().querySelectorAll('li')].find(
        (item) => item.querySelector('.does')?.textContent?.trim() === does,
      )!.textContent;
    expect(read('Open the command palette')).toBe('Ctrl + K Open the command palette');
    expect(read('Read each value')).toBe('← or → Read each value');
    expect(read('Issues')).toBe('g then i Issues');
  });

  it('leaves out the single-key shortcuts while they are off, and says so (FR-KEY-06)', async () => {
    TestBed.inject(CharacterKeys).set(false);
    await create();
    expect(groups().map(([heading]) => heading)).toEqual([
      'Anywhere',
      'In the search box',
      'In a chart',
      'In a year in review',
      'In the command palette',
    ]);
    expect(groups()[0][1]).toEqual([['Ctrl K', 'Open the command palette']]);
    expect(element().querySelector('.off')?.textContent).toContain('Single-key shortcuts are off');
  });
});
