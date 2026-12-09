import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ANIMATED, AnimatedModule } from '../animated/offer';
import { Clock } from '../format/clock';
import { Commands } from '../keys/commands';
import {
  CARD_CHOICE,
  DASHBOARD_CARD,
  MILESTONE_CARD,
  NO_MILESTONE_CARD,
  milestoneText,
} from '../milestones/messages';
import { Milestone } from '../milestones/milestones';
import { ARCHETYPE_CARD, NO_ARCHETYPE_CARD, Told, toldRepository } from '../personality/messages';
import { Toasts } from '../toast/toasts';
import {
  ANIMATED_UNAVAILABLE,
  BADGE_FIGURE,
  BADGE_IN_THEME,
  BOTH_THEMES,
  CARD_COPIED,
  CARD_COPY_FAILED,
  CARD_LAYOUT,
  CODE_COPIED,
  CODE_COPY_FAILED,
  COMMITS,
  COMPACT,
  COPY_CODE,
  COPY_IMAGE,
  COPY_TEXT,
  DARK,
  DONE,
  DOWNLOAD_GIF,
  DOWNLOAD_PNG,
  DOWNLOAD_SVG,
  GIF_FAILED,
  HEARTBEAT,
  LARGE,
  LIGHT,
  HTML,
  LANDSCAPE,
  LINK_COPIED,
  LINK_COPY_FAILED,
  MAKING_GIF,
  NO_BADGE,
  NO_CARD,
  NO_COMPARISON_CARD,
  NO_HIGHLIGHTS_CARD,
  PORTRAIT,
  POST_ON,
  RECORDING_VIDEO,
  RELEASE,
  SHARE,
  SHARE_SHEET,
  SHARE_SHEET_FAILED,
  TEXT_COPIED,
  TEXT_COPY_FAILED,
  THEMES,
  VIDEO_FAILED,
  VIDEO_STOPPED,
  badgeAlt,
  cardAlt,
  comparisonCardAlt,
  comparisonLine,
  downloadVideo,
  highlightsCardAlt,
  milestoneLine,
  plainLine,
  shareHeading,
} from './messages';
import { postLinks } from './post';
import { Share } from './share';
import { TabView } from './tab-view';

@Component({
  imports: [Share],
  template: `<app-share
    [kind]="kind()"
    [name]="name()"
    [card]="card()"
    [highlights]="highlights()"
    [milestone]="milestone()"
    [archetype]="archetype()"
    [line]="line()"
    (opened)="opens = opens + 1"
  />`,
})
class Host {
  readonly kind = signal<'repository' | 'organization'>('repository');
  readonly name = signal<string | readonly [string, string]>('Acme/Widget');
  readonly card = signal<string | undefined>('/acme/widget');
  readonly highlights = signal(false);
  readonly milestone = signal<Milestone | undefined>(undefined);
  readonly archetype = signal<Told | undefined>(undefined);
  readonly line = signal<string | undefined>(undefined);
  /** How often Share has told that it opened. */
  opens = 0;
}

/** Acme/Widget's 1,000th star, passed on 2 December 2026. */
const STARS_PASSED: Milestone = {
  kind: 'passed',
  figure: 'stars',
  round: 1000,
  day: new Date('2026-12-02T00:00:00Z'),
};

/** Acme/Widget as The Machine, with commits in 50 of the last 52 weeks. */
const MACHINE = toldRepository({ archetype: { kind: 'machine', weeks: 50 }, also: [], scores: [] });

/** A dashboard whose tab keeps its view in the URL, as the Repositories tab does. */
@Component({
  imports: [Share],
  template: `<app-share kind="organization" name="acme" [card]="undefined" />`,
  providers: [TabView],
})
class ViewHost {}

/** A Share of another page than the one shown, as Explore's rows are. */
@Component({
  imports: [Share],
  template: `<app-share
    kind="repository"
    name="Acme/Rocket"
    card="/acme/rocket"
    page="/Acme/Rocket"
  />`,
  providers: [TabView],
})
class PageHost {}

describe('Share', () => {
  let fixture: ComponentFixture<Host>;

  /** Gives the browser a clipboard, as `clipboard`, or takes it away. */
  function clipboard(clipboard: Partial<Clipboard> | undefined): void {
    Object.defineProperty(navigator, 'clipboard', { value: clipboard, configurable: true });
  }

  async function create(): Promise<void> {
    fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
  }

  beforeEach(async () => {
    clipboard(undefined);
    await create();
  });

  afterEach(() => {
    clipboard(undefined);
    vi.unstubAllGlobals();
    document.head.querySelector('meta[name="buhtig-embeds"]')?.remove();
    localStorage.clear();
  });

  const element = () => fixture.nativeElement as HTMLElement;
  const dialog = () => element().querySelector<HTMLElement>('[role="dialog"]');
  const button = (label: string) =>
    [...element().querySelectorAll<HTMLElement>('button, a')].find(
      (button) => button.textContent?.trim() === label,
    );
  const image = () => element().querySelector<HTMLImageElement>('.share-card img');
  const toasts = () =>
    TestBed.inject(Toasts)
      .toasts()
      .map((toast) => [toast.message, toast.icon]);

  async function open(): Promise<void> {
    button(SHARE)!.click();
    await fixture.whenStable();
  }

  async function loaded(event: 'load' | 'error'): Promise<void> {
    image()!.dispatchEvent(new Event(event));
    await fixture.whenStable();
  }

  const cardCode = () => element().querySelector<HTMLInputElement>('input[id$="-card-embed"]');
  const badge = () => element().querySelector<HTMLImageElement>('.share-badge img');
  const code = () => element().querySelector<HTMLInputElement>('.share-link input[id$="-code"]');

  async function badgeLoaded(event: 'load' | 'error'): Promise<void> {
    badge()!.dispatchEvent(new Event(event));
    await fixture.whenStable();
  }

  /** The labels of the options of the dialog's radio group `name`. */
  const options = (name: string) =>
    [...element().querySelectorAll(`[role="radiogroup"][aria-label="${name}"] label`)].map(
      (option) => option.textContent?.trim(),
    );

  /** The field of the editor of the user's own colors that is labeled `label`. */
  const colorField = (label: string) => {
    const name = [...element().querySelectorAll<HTMLLabelElement>('.theme-editor label')].find(
      (name) => name.textContent?.trim() === label,
    )!;
    return element().querySelector<HTMLInputElement>(`#${name.htmlFor}`)!;
  };

  /** Types `text` into the editor's field `label`, as the user would. */
  async function typeColor(label: string, text: string): Promise<void> {
    const field = colorField(label);
    field.value = text;
    field.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  }

  /** The check box labeled `label`. */
  const checkbox = (label: string) =>
    [...element().querySelectorAll<HTMLLabelElement>('label.check')]
      .find((box) => box.textContent?.trim() === label)!
      .querySelector('input')!;

  /** Chooses the option `label` of one of the dialog's radio groups. */
  async function theme(label: string): Promise<void> {
    const radio = [...element().querySelectorAll<HTMLLabelElement>('.seg label')]
      .find((option) => option.textContent?.trim() === label)!
      .querySelector('input')!;
    radio.click();
    await fixture.whenStable();
  }

  it('opens a dialog that shares the dashboard (FR-SHARE-06)', async () => {
    expect(dialog()).toBeNull();
    expect(button(SHARE)?.getAttribute('aria-haspopup')).toBe('dialog');
    await open();
    expect(dialog()?.querySelector('h2')?.textContent).toBe(shareHeading('Acme/Widget'));
    const link = dialog()!.querySelector('input')!;
    expect(link.value).toBe(`${location.origin}${location.pathname}`);
    expect(link.readOnly).toBe(true);
    button(DONE)!.click();
    await fixture.whenStable();
    expect(dialog()).toBeNull();
  });

  it('copies the link to the page', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    clipboard({ writeText });
    await open();
    button('Copy link')!.click();
    await vi.waitFor(() => expect(toasts()).toEqual([[LINK_COPIED, 'link']]));
    expect(writeText).toHaveBeenCalledWith(`${location.origin}${location.pathname}`);
  });

  it('shares the view that the tab shows (FR-NAV-07)', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    clipboard({ writeText });
    const host = TestBed.createComponent(ViewHost);
    host.debugElement.injector.get(TabView).query.set('?q=api&language=C%23');
    await host.whenStable();
    const element = host.nativeElement as HTMLElement;
    element.querySelector<HTMLButtonElement>('button')!.click();
    await host.whenStable();
    const link = `${location.origin}${location.pathname}?q=api&language=C%23`;
    expect(element.querySelector<HTMLInputElement>('[role="dialog"] input')!.value).toBe(link);
    [...element.querySelectorAll('button')]
      .find((b) => b.textContent?.trim() === 'Copy link')!
      .click();
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith(link));
  });

  it('offers the command palette to copy the link, with the view, without the dialog (FR-KEY-02)', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    clipboard({ writeText });
    fixture.destroy();
    const host = TestBed.createComponent(ViewHost);
    host.debugElement.injector.get(TabView).query.set('?q=api');
    await host.whenStable();
    const copy = TestBed.inject(Commands)
      .list()
      .find(({ id }) => id === 'copy-link')!;
    expect([copy.label, copy.group, copy.keywords]).toEqual([
      'Copy link',
      'dashboard',
      ['share', 'url'],
    ]);
    copy.run();
    await vi.waitFor(() => expect(toasts()).toEqual([[LINK_COPIED, 'link']]));
    expect(writeText).toHaveBeenCalledWith(`${location.origin}${location.pathname}?q=api`);
    expect((host.nativeElement as HTMLElement).querySelector('[role="dialog"]')).toBeNull();
    host.destroy();
    expect(TestBed.inject(Commands).list()).toEqual([]);
  });

  it('shares another page than the one shown, named for it, which the palette does not offer (FR-EXPL-01)', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    clipboard({ writeText });
    fixture.destroy();
    const host = TestBed.createComponent(PageHost);
    await host.whenStable();
    const element = host.nativeElement as HTMLElement;
    const share = element.querySelector<HTMLButtonElement>('button')!;
    expect(share.getAttribute('aria-label')).toBe(shareHeading('Acme/Rocket'));
    expect(TestBed.inject(Commands).list()).toEqual([]);
    share.click();
    await host.whenStable();
    const link = `${location.origin}/Acme/Rocket`;
    expect(element.querySelector<HTMLInputElement>('[role="dialog"] input')!.value).toBe(link);
    [...element.querySelectorAll('button')]
      .find((b) => b.textContent?.trim() === 'Copy link')!
      .click();
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith(link));
    expect(element.querySelector('.share-card img')?.getAttribute('src')).toBe(
      '/-/card/acme/rocket?theme=light',
    );
  });

  it('names its button for the page shown alone by its label', () => {
    expect(button(SHARE)?.getAttribute('aria-label')).toBeNull();
  });

  it('says when the link cannot be copied, so that it is copied by hand (NFR-UX-06)', async () => {
    clipboard({ writeText: () => Promise.reject(new Error('denied')) });
    await open();
    button('Copy link')!.click();
    await vi.waitFor(() => expect(toasts()).toEqual([[LINK_COPY_FAILED, 'alert']]));
    // Nor without a clipboard at all, as on a page that is not served securely.
    clipboard(undefined);
    button('Copy link')!.click();
    await vi.waitFor(() => expect(toasts()).toHaveLength(2));
  });

  it("shows the card in the operating system's theme, and offers it in either (FR-SHARE-01)", async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(prefers-color-scheme: dark)',
    }));
    await create();
    await open();
    expect(image()?.getAttribute('src')).toBe('/-/card/acme/widget?theme=dark');
    expect(image()?.alt).toBe(cardAlt('repository', 'Acme/Widget'));
    // A placeholder until it has loaded, and nothing to do with it yet.
    expect(image()?.parentElement?.classList).toContain('skel');
    expect(button(DOWNLOAD_PNG)).toBeUndefined();
    await loaded('load');
    expect(image()?.parentElement?.classList).not.toContain('skel');
    expect(
      [DOWNLOAD_PNG, DOWNLOAD_SVG].map((label) => [
        button(label)?.getAttribute('href'),
        button(label)?.getAttribute('download'),
      ]),
    ).toEqual([
      ['/-/card/acme/widget?theme=dark&format=png', 'Acme-Widget-dark.png'],
      ['/-/card/acme/widget?theme=dark', 'Acme-Widget-dark.svg'],
    ]);

    await theme(LIGHT);
    expect(image()?.getAttribute('src')).toBe('/-/card/acme/widget?theme=light');
    expect(image()?.parentElement?.classList).toContain('skel');
    await loaded('load');
    expect(button(DOWNLOAD_PNG)?.getAttribute('download')).toBe('Acme-Widget-light.png');
  });

  it("names an organization's card after it", async () => {
    fixture.componentInstance.kind.set('organization');
    fixture.componentInstance.name.set('Acme');
    fixture.componentInstance.card.set('/acme');
    await open();
    expect(image()?.getAttribute('src')).toBe('/-/card/acme?theme=light');
    expect(image()?.alt).toBe(cardAlt('organization', 'Acme'));
    await loaded('load');
    expect(button(DOWNLOAD_SVG)?.getAttribute('download')).toBe('Acme-light.svg');
  });

  it('shares a comparison, and its card, large alone and without a badge (FR-SHARE-15)', async () => {
    const [origin, path] = [location.origin, '/-/compare/acme/widget...other/gadget'];
    fixture.componentInstance.name.set(['Acme/Widget', 'Other/Gadget']);
    fixture.componentInstance.card.set(path);
    await open();
    expect(dialog()?.querySelector('h2')?.textContent).toBe(
      shareHeading('Acme/Widget vs Other/Gadget'),
    );
    const alt = comparisonCardAlt('repository', 'Acme/Widget', 'Other/Gadget');
    expect(image()?.getAttribute('src')).toBe(`/-/card${path}?theme=light`);
    expect(image()?.alt).toBe(alt);
    expect([image()?.getAttribute('width'), image()?.getAttribute('height')]).toEqual([
      '1200',
      '630',
    ]);
    expect(options(CARD_LAYOUT)).toEqual([]);
    await loaded('load');
    expect(
      [DOWNLOAD_PNG, DOWNLOAD_SVG].map((label) => [
        button(label)?.getAttribute('href'),
        button(label)?.getAttribute('download'),
      ]),
    ).toEqual([
      [`/-/card${path}?theme=light&format=png`, 'Acme-Widget-vs-Other-Gadget-light.png'],
      [`/-/card${path}?theme=light`, 'Acme-Widget-vs-Other-Gadget-light.svg'],
    ]);
    // Linked to the comparison, where it keeps up to date.
    expect(cardCode()?.value).toBe(`[![${alt}](${origin}/-/card${path})](${origin}${path})`);
    expect(badge()).toBeNull();
    expect(options(BADGE_FIGURE)).toEqual([]);
    // The palette offers its link as the comparison's (FR-KEY-02).
    const copy = TestBed.inject(Commands)
      .list()
      .find(({ id }) => id === 'copy-link')!;
    expect(copy.group).toBe('comparison');

    fixture.componentInstance.kind.set('organization');
    fixture.componentInstance.name.set(['Acme', 'Other']);
    fixture.componentInstance.card.set('/-/compare/acme...other');
    await fixture.whenStable();
    expect(image()?.getAttribute('src')).toBe('/-/card/-/compare/acme...other?theme=light');
    expect(image()?.alt).toBe(comparisonCardAlt('organization', 'Acme', 'Other'));
  });

  it('says when the server has no card of the comparison (FR-SHARE-15)', async () => {
    fixture.componentInstance.name.set(['Acme/Widget', 'Other/Gadget']);
    fixture.componentInstance.card.set('/-/compare/acme/widget...other/gadget');
    await open();
    await loaded('error');
    expect(dialog()?.textContent).toContain(NO_COMPARISON_CARD);
    expect(dialog()?.textContent).not.toContain(NO_CARD);
  });

  it('offers no card when there is none to offer, as of a private repository', async () => {
    fixture.componentInstance.card.set(undefined);
    await open();
    expect(image()).toBeNull();
    expect(dialog()?.querySelector('[role="radiogroup"]')).toBeNull();
    expect(dialog()?.textContent).not.toContain(NO_CARD);
  });

  it('says when the server has no card, in either theme (FR-SHARE-03)', async () => {
    await open();
    await loaded('error');
    expect(image()).toBeNull();
    expect(dialog()?.textContent).toContain(NO_CARD);
    expect(button(DOWNLOAD_PNG)).toBeUndefined();
    await theme(DARK);
    expect(dialog()?.textContent).toContain(NO_CARD);
    // Asked for anew when the dialog opens again.
    button(DONE)!.click();
    await fixture.whenStable();
    await open();
    expect(image()?.getAttribute('src')).toBe('/-/card/acme/widget?theme=dark');
  });

  it("offers the card compact, about a README's column wide (FR-SHARE-01)", async () => {
    await open();
    expect([image()?.getAttribute('width'), image()?.getAttribute('height')]).toEqual([
      '1200',
      '630',
    ]);
    await loaded('load');
    await theme(COMPACT);
    expect(image()?.getAttribute('src')).toBe('/-/card/acme/widget?theme=light&layout=compact');
    // As tall as what it shows, so of no size until it has loaded.
    expect(image()?.hasAttribute('width')).toBe(false);
    expect(image()?.hasAttribute('height')).toBe(false);
    expect([...image()!.parentElement!.classList]).toEqual(['share-card', 'compact', 'skel']);
    expect(button(DOWNLOAD_PNG)).toBeUndefined();
    await loaded('load');
    expect(
      [DOWNLOAD_PNG, DOWNLOAD_SVG].map((label) => [
        button(label)?.getAttribute('href'),
        button(label)?.getAttribute('download'),
      ]),
    ).toEqual([
      [
        '/-/card/acme/widget?theme=light&layout=compact&format=png',
        'Acme-Widget-compact-light.png',
      ],
      ['/-/card/acme/widget?theme=light&layout=compact', 'Acme-Widget-compact-light.svg'],
    ]);
    await theme(DARK);
    expect(image()?.getAttribute('src')).toBe('/-/card/acme/widget?theme=dark&layout=compact');
    await theme(LARGE);
    expect(image()?.getAttribute('src')).toBe('/-/card/acme/widget?theme=dark');
  });

  it('offers the card of Highlights, in landscape or portrait, without code or a badge (FR-SHARE-16)', async () => {
    fixture.componentInstance.highlights.set(true);
    await open();
    const card = '/-/card/acme/widget/pulse';
    expect(image()?.getAttribute('src')).toBe(`${card}?theme=light`);
    // Word for word what the server says of it in a link preview.
    expect(image()?.alt).toBe(
      'Summary card of the Highlights of the GitHub repository Acme/Widget, over the last 52 ' +
        'weeks: its commits, busiest week and day, longest streak, releases, and peak hour.',
    );
    expect([image()?.getAttribute('width'), image()?.getAttribute('height')]).toEqual([
      '1200',
      '630',
    ]);
    expect(options(CARD_LAYOUT)).toEqual([LANDSCAPE, PORTRAIT]);
    await loaded('load');
    expect(
      [DOWNLOAD_PNG, DOWNLOAD_SVG].map((label) => [
        button(label)?.getAttribute('href'),
        button(label)?.getAttribute('download'),
      ]),
    ).toEqual([
      [`${card}?theme=light&format=png`, 'Acme-Widget-highlights-light.png'],
      [`${card}?theme=light`, 'Acme-Widget-highlights-light.svg'],
    ]);
    // The server has it only while someone has opened the Highlights lately.
    expect(cardCode()).toBeNull();
    expect(badge()).toBeNull();
    expect(options(BADGE_FIGURE)).toEqual([]);

    await theme(PORTRAIT);
    expect(image()?.getAttribute('src')).toBe(`${card}?theme=light&layout=portrait`);
    expect([image()?.getAttribute('width'), image()?.getAttribute('height')]).toEqual([
      '1080',
      '1920',
    ]);
    expect([...image()!.parentElement!.classList]).toEqual(['share-card', 'portrait', 'skel']);
    await loaded('load');
    expect(
      [DOWNLOAD_PNG, DOWNLOAD_SVG].map((label) => [
        button(label)?.getAttribute('href'),
        button(label)?.getAttribute('download'),
      ]),
    ).toEqual([
      [
        `${card}?theme=light&layout=portrait&format=png`,
        'Acme-Widget-highlights-portrait-light.png',
      ],
      [`${card}?theme=light&layout=portrait`, 'Acme-Widget-highlights-portrait-light.svg'],
    ]);
    await theme(DARK);
    expect(image()?.getAttribute('src')).toBe(`${card}?theme=dark&layout=portrait`);

    // Back on the Overview, Share offers the dashboard's card, large, as there is no portrait.
    fixture.componentInstance.highlights.set(false);
    await fixture.whenStable();
    expect(image()?.getAttribute('src')).toBe('/-/card/acme/widget?theme=dark');
    expect(image()?.alt).toBe(cardAlt('repository', 'Acme/Widget'));
    expect(options(CARD_LAYOUT)).toEqual([LARGE, COMPACT]);
    expect(badge()).not.toBeNull();
    await loaded('load');
    expect(cardCode()).not.toBeNull();
    expect(button(DOWNLOAD_PNG)?.getAttribute('download')).toBe('Acme-Widget-dark.png');

    // And the compact card chosen there is the landscape one on the Highlights.
    await theme(COMPACT);
    fixture.componentInstance.highlights.set(true);
    await fixture.whenStable();
    expect(image()?.getAttribute('src')).toBe(`${card}?theme=dark`);
  });

  it("offers the card of an organization's Highlights (FR-SHARE-16)", async () => {
    fixture.componentInstance.kind.set('organization');
    fixture.componentInstance.name.set('Acme');
    fixture.componentInstance.card.set('/acme');
    fixture.componentInstance.highlights.set(true);
    await open();
    expect(image()?.getAttribute('src')).toBe('/-/card/orgs/acme/insights?theme=light');
    expect(image()?.alt).toBe(highlightsCardAlt('organization', 'Acme'));
    expect(image()?.alt).toBe(
      'Summary card of the Highlights of the GitHub organization Acme, over the last 52 weeks: ' +
        'the commits of its repositories, its busiest week, its most active and ' +
        'fastest-growing repositories, and how many it created.',
    );
    await loaded('load');
    expect(button(DOWNLOAD_SVG)?.getAttribute('download')).toBe('Acme-highlights-light.svg');
  });

  it('says when the server has no card of the Highlights, until the dashboard is shown (FR-SHARE-16)', async () => {
    fixture.componentInstance.highlights.set(true);
    await open();
    await loaded('error');
    expect(image()).toBeNull();
    expect(dialog()?.textContent).toContain(NO_HIGHLIGHTS_CARD);
    expect(dialog()?.textContent).not.toContain(NO_CARD);
    await theme(PORTRAIT);
    expect(dialog()?.textContent).toContain(NO_HIGHLIGHTS_CARD);
    // The dashboard's card is another, which the server may have.
    fixture.componentInstance.highlights.set(false);
    await fixture.whenStable();
    expect(image()?.getAttribute('src')).toBe('/-/card/acme/widget?theme=light');
  });

  it('offers the card of a recent milestone instead, large, without code (FR-SHARE-17)', async () => {
    await open();
    expect(options(CARD_CHOICE)).toEqual([]);
    fixture.componentInstance.milestone.set(STARS_PASSED);
    await fixture.whenStable();
    expect(options(CARD_CHOICE)).toEqual([DASHBOARD_CARD, MILESTONE_CARD]);
    // The dashboard's, until the milestone's is chosen.
    expect(image()?.getAttribute('src')).toBe('/-/card/acme/widget?theme=light');

    await theme(MILESTONE_CARD);
    const card = '/-/card/-/milestone/acme/widget';
    expect(image()?.getAttribute('src')).toBe(`${card}?theme=light`);
    // Word for word what the server says of it in its title.
    expect(image()?.alt).toBe(
      'Milestone card of the GitHub repository Acme/Widget: 1,000 stars, passed on 2 Dec 2026.',
    );
    expect([image()?.getAttribute('width'), image()?.getAttribute('height')]).toEqual([
      '1200',
      '630',
    ]);
    expect(options(CARD_LAYOUT)).toEqual([]);
    await loaded('load');
    expect(
      [DOWNLOAD_PNG, DOWNLOAD_SVG].map((label) => [
        button(label)?.getAttribute('href'),
        button(label)?.getAttribute('download'),
      ]),
    ).toEqual([
      [`${card}?theme=light&format=png`, 'Acme-Widget-milestone-light.png'],
      [`${card}?theme=light`, 'Acme-Widget-milestone-light.svg'],
    ]);
    // The milestone is soon no longer recent, and then the card is gone; the badge stays.
    expect(cardCode()).toBeNull();
    expect(badge()).not.toBeNull();
    await theme(DARK);
    expect(image()?.getAttribute('src')).toBe(`${card}?theme=dark`);

    // On the Highlights, their own card alone.
    fixture.componentInstance.highlights.set(true);
    await fixture.whenStable();
    expect(options(CARD_CHOICE)).toEqual([]);
    expect(image()?.getAttribute('src')).toBe('/-/card/acme/widget/pulse?theme=dark');
    fixture.componentInstance.highlights.set(false);
    await fixture.whenStable();
    expect(image()?.getAttribute('src')).toBe(`${card}?theme=dark`);

    // Once the milestone is no longer recent, the dashboard's card.
    fixture.componentInstance.milestone.set(undefined);
    await fixture.whenStable();
    expect(options(CARD_CHOICE)).toEqual([]);
    expect(image()?.getAttribute('src')).toBe('/-/card/acme/widget?theme=dark');
  });

  it("offers the card of an organization's milestone, and says when the server has none (FR-SHARE-17)", async () => {
    fixture.componentInstance.kind.set('organization');
    fixture.componentInstance.name.set('Acme');
    fixture.componentInstance.card.set('/acme');
    fixture.componentInstance.milestone.set({
      kind: 'anniversary',
      years: 10,
      day: new Date('2026-12-06T00:00:00Z'),
    });
    await open();
    await theme(MILESTONE_CARD);
    expect(image()?.getAttribute('src')).toBe('/-/card/-/milestone/acme?theme=light');
    expect(image()?.alt).toBe(
      'Milestone card of the GitHub organization Acme: 10 years on GitHub, on 6 Dec 2026.',
    );
    await loaded('error');
    expect(dialog()?.textContent).toContain(NO_MILESTONE_CARD);
    // The dashboard's card is another, which the server may have.
    await theme(DASHBOARD_CARD);
    expect(image()?.getAttribute('src')).toBe('/-/card/acme?theme=light');
  });

  it('offers no milestone card where there is no card at all, as of a private repository', async () => {
    fixture.componentInstance.card.set(undefined);
    fixture.componentInstance.milestone.set(STARS_PASSED);
    await open();
    expect(options(CARD_CHOICE)).toEqual([]);
    expect(image()).toBeNull();
  });

  it('offers the card of its archetype instead, in landscape or portrait, without code (FR-SHARE-20)', async () => {
    await open();
    expect(options(CARD_CHOICE)).toEqual([]);
    // Once its personality is known.
    fixture.componentInstance.archetype.set(MACHINE);
    await fixture.whenStable();
    expect(options(CARD_CHOICE)).toEqual([DASHBOARD_CARD, ARCHETYPE_CARD]);
    expect(image()?.getAttribute('src')).toBe('/-/card/acme/widget?theme=light');

    await theme(ARCHETYPE_CARD);
    const card = '/-/card/-/archetype/acme/widget';
    expect(image()?.getAttribute('src')).toBe(`${card}?theme=light`);
    // Word for word what the server says of it in its title.
    expect(image()?.alt).toBe(
      'Personality card of the GitHub repository Acme/Widget, for fun, not a measure of ' +
        'quality: The Machine, No. 7 of 11. Commits in 50 of the last 52 weeks.',
    );
    expect(options(CARD_LAYOUT)).toEqual([LANDSCAPE, PORTRAIT]);
    await loaded('load');
    expect(
      [DOWNLOAD_PNG, DOWNLOAD_SVG].map((label) => [
        button(label)?.getAttribute('href'),
        button(label)?.getAttribute('download'),
      ]),
    ).toEqual([
      [`${card}?theme=light&format=png`, 'Acme-Widget-archetype-light.png'],
      [`${card}?theme=light`, 'Acme-Widget-archetype-light.svg'],
    ]);
    // The server has it only while what it reads is fresh; the badge stays.
    expect(cardCode()).toBeNull();
    expect(badge()).not.toBeNull();

    await theme(PORTRAIT);
    expect(image()?.getAttribute('src')).toBe(`${card}?theme=light&layout=portrait`);
    expect([image()?.getAttribute('width'), image()?.getAttribute('height')]).toEqual([
      '1080',
      '1920',
    ]);
    await loaded('load');
    expect(button(DOWNLOAD_PNG)?.getAttribute('download')).toBe(
      'Acme-Widget-archetype-portrait-light.png',
    );

    // With a recent milestone, each of the three; the milestone's is large alone.
    fixture.componentInstance.milestone.set(STARS_PASSED);
    await fixture.whenStable();
    expect(options(CARD_CHOICE)).toEqual([DASHBOARD_CARD, MILESTONE_CARD, ARCHETYPE_CARD]);
    await theme(MILESTONE_CARD);
    expect(image()?.getAttribute('src')).toBe('/-/card/-/milestone/acme/widget?theme=light');
    await theme(ARCHETYPE_CARD);
    expect(image()?.getAttribute('src')).toBe(`${card}?theme=light&layout=portrait`);

    // On the Highlights, their own card alone.
    fixture.componentInstance.highlights.set(true);
    await fixture.whenStable();
    expect(options(CARD_CHOICE)).toEqual([]);
    expect(image()?.getAttribute('src')).toBe(
      '/-/card/acme/widget/pulse?theme=light&layout=portrait',
    );
  });

  it("offers the card of an organization's archetype, and says when the server has none (FR-SHARE-20)", async () => {
    fixture.componentInstance.kind.set('organization');
    fixture.componentInstance.name.set('Acme');
    fixture.componentInstance.card.set('/acme');
    fixture.componentInstance.archetype.set(MACHINE);
    await open();
    await theme(ARCHETYPE_CARD);
    expect(image()?.getAttribute('src')).toBe('/-/card/-/archetype/acme?theme=light');
    expect(image()?.alt).toMatch(/^Personality card of the GitHub organization Acme, for fun/);
    await loaded('error');
    expect(dialog()?.textContent).toContain(NO_ARCHETYPE_CARD);
    await theme(PORTRAIT);
    expect(dialog()?.textContent).toContain(NO_ARCHETYPE_CARD);
    // The dashboard's card is another, which the server may have.
    await theme(DASHBOARD_CARD);
    expect(image()?.getAttribute('src')).toBe('/-/card/acme?theme=light');
  });

  it('offers no archetype card where there is no card at all, nor on a comparison', async () => {
    fixture.componentInstance.card.set(undefined);
    fixture.componentInstance.archetype.set(MACHINE);
    await open();
    expect(options(CARD_CHOICE)).toEqual([]);
    expect(image()).toBeNull();
    fixture.componentInstance.name.set(['Acme/Widget', 'Other/Gadget']);
    fixture.componentInstance.card.set('/-/compare/acme/widget...other/gadget');
    await fixture.whenStable();
    expect(options(CARD_CHOICE)).toEqual([]);
  });

  it('offers the code that shows the card elsewhere, where it keeps up to date (FR-SHARE-09)', async () => {
    const [origin, alt] = [location.origin, cardAlt('repository', 'Acme/Widget')];
    await open();
    expect(cardCode()).toBeNull();
    await loaded('load');
    expect(cardCode()?.readOnly).toBe(true);
    expect(cardCode()?.value).toBe(
      `[![${alt}](${origin}/-/card/acme/widget)](${origin}/acme/widget)`,
    );

    await theme(COMPACT);
    expect(cardCode()).toBeNull();
    await loaded('load');
    await theme(DARK);
    await loaded('load');
    expect(cardCode()?.value).toBe(
      `[![${alt}](${origin}/-/card/acme/widget?theme=dark&layout=compact)](${origin}/acme/widget)`,
    );
    await theme(HTML);
    expect(cardCode()?.value).toBe(
      `<a href="${origin}/acme/widget">` +
        `<img src="${origin}/-/card/acme/widget?theme=dark&amp;layout=compact" alt="${alt}"></a>`,
    );
    // In the theme of the reader's system, whichever the dialog shows.
    await theme(BOTH_THEMES);
    expect(cardCode()?.value).toBe(
      `<a href="${origin}/acme/widget"><picture>` +
        '<source media="(prefers-color-scheme: dark)" ' +
        `srcset="${origin}/-/card/acme/widget?theme=dark&amp;layout=compact">` +
        `<img src="${origin}/-/card/acme/widget?layout=compact" alt="${alt}"></picture></a>`,
    );
    await theme(LARGE);
    await loaded('load');
    expect(cardCode()?.value).toBe(
      `<a href="${origin}/acme/widget"><picture>` +
        '<source media="(prefers-color-scheme: dark)" ' +
        `srcset="${origin}/-/card/acme/widget?theme=dark">` +
        `<img src="${origin}/-/card/acme/widget" alt="${alt}"></picture></a>`,
    );
  });

  it("offers the card in each of BuhTig's themes, light or dark (FR-SHARE-12)", async () => {
    const [origin, alt] = [location.origin, cardAlt('repository', 'Acme/Widget')];
    await open();
    expect(options('Theme of the summary card')).toEqual([
      'Default',
      'High contrast',
      'Muted',
      'Glass',
      'Custom',
    ]);
    expect(options('Light or dark summary card')).toEqual([LIGHT, DARK]);
    await theme(THEMES.contrast);
    expect(image()?.getAttribute('src')).toBe('/-/card/acme/widget?theme=contrast');
    await theme(DARK);
    expect(image()?.getAttribute('src')).toBe('/-/card/acme/widget?theme=contrast-dark');
    await theme(THEMES.glass);
    expect(image()?.getAttribute('src')).toBe('/-/card/acme/widget?theme=glass-dark');
    await loaded('load');
    expect(button(DOWNLOAD_PNG)?.getAttribute('download')).toBe('Acme-Widget-glass-dark.png');
    expect(cardCode()?.value).toBe(
      `[![${alt}](${origin}/-/card/acme/widget?theme=glass-dark)](${origin}/acme/widget)`,
    );
    // The theme's light and dark versions, as the reader's system is.
    await theme(BOTH_THEMES);
    expect(cardCode()?.value).toBe(
      `<a href="${origin}/acme/widget"><picture>` +
        '<source media="(prefers-color-scheme: dark)" ' +
        `srcset="${origin}/-/card/acme/widget?theme=glass-dark">` +
        `<img src="${origin}/-/card/acme/widget?theme=glass" alt="${alt}"></picture></a>`,
    );
    await theme(THEMES.default);
    expect(image()?.getAttribute('src')).toBe('/-/card/acme/widget?theme=dark');
  });

  it("offers the card in colors of the user's own, which the browser keeps (FR-SHARE-14)", async () => {
    const [origin, alt] = [location.origin, cardAlt('repository', 'Acme/Widget')];
    await open();
    await loaded('load');
    await theme(BOTH_THEMES);
    await theme(THEMES.custom);
    // In the light theme's colors, to start from, and neither light nor dark.
    expect(image()?.getAttribute('src')).toBe(
      '/-/card/acme/widget?bg=ffffff&fg=1f2328&accent=0969da',
    );
    expect(options('Light or dark summary card')).toEqual([]);
    expect(colorField('Background').value).toBe('ffffff');
    await loaded('load');
    expect(button(DOWNLOAD_PNG)?.getAttribute('download')).toBe('Acme-Widget-custom.png');
    // One set of colors has no light and dark versions to follow the reader's system with.
    expect(options("Format of the summary card's embed code")).toEqual(['Markdown', 'HTML']);
    expect(cardCode()?.value).toBe(
      `<a href="${origin}/acme/widget"><img src="${origin}/-/card/acme/widget` +
        `?bg=ffffff&amp;fg=1f2328&amp;accent=0969da" alt="${alt}"></a>`,
    );

    await typeColor('Background', '0d1117');
    await typeColor('Text', 'e6edf3');
    await typeColor('Accent', '#2F81F7');
    await vi.waitFor(() =>
      expect(image()?.getAttribute('src')).toBe(
        '/-/card/acme/widget?bg=0d1117&fg=e6edf3&accent=2f81f7',
      ),
    );
    const own = { bg: '0d1117', fg: 'e6edf3', accent: '2f81f7' };
    expect(JSON.parse(localStorage.getItem('buhtig.card-colors')!)).toEqual(own);
    expect(colorField('Accent').value).toBe('#2F81F7');

    // Offered again, on any dashboard, once the page is loaded anew.
    TestBed.resetTestingModule();
    await create();
    await open();
    await theme(THEMES.custom);
    expect(image()?.getAttribute('src')).toBe(
      '/-/card/acme/widget?bg=0d1117&fg=e6edf3&accent=2f81f7',
    );
    expect(colorField('Accent').value).toBe('2f81f7');
    // And BuhTig's own themes are as they were.
    await theme(THEMES.muted);
    await loaded('load');
    expect(options("Format of the summary card's embed code")).toContain(BOTH_THEMES);
  });

  it("offers the badge in the card's theme, or in colors that read on any page (FR-SHARE-07)", async () => {
    const origin = location.origin;
    await open();
    expect(checkbox(BADGE_IN_THEME).checked).toBe(false);
    await theme(THEMES.muted);
    await theme(DARK);
    expect(badge()?.getAttribute('src')).toBe('/-/badge/acme/widget/stars.svg');
    checkbox(BADGE_IN_THEME).click();
    await fixture.whenStable();
    expect(badge()?.getAttribute('src')).toBe('/-/badge/acme/widget/stars.svg?theme=muted-dark');
    expect(badge()?.parentElement?.classList).toContain('skel');
    await badgeLoaded('load');
    expect(code()?.value).toBe(
      `[![Stars of Acme/Widget, on BuhTig](${origin}/-/badge/acme/widget/stars.svg` +
        `?theme=muted-dark)](${origin}/acme/widget)`,
    );
    // The light theme is asked for, as a badge is otherwise in colors for any page.
    await theme(THEMES.default);
    await theme(LIGHT);
    expect(badge()?.getAttribute('src')).toBe('/-/badge/acme/widget/stars.svg?theme=light');
    await theme(THEMES.custom);
    expect(badge()?.getAttribute('src')).toBe(
      '/-/badge/acme/widget/stars.svg?bg=ffffff&fg=1f2328&accent=0969da',
    );
    await badgeLoaded('load');
    const html = [...element().querySelectorAll<HTMLLabelElement>('.seg label')]
      .filter((option) => option.textContent?.trim() === HTML)
      .at(-1)!
      .querySelector('input')!;
    html.click();
    await fixture.whenStable();
    expect(code()?.value).toBe(
      `<a href="${origin}/acme/widget"><img src="${origin}/-/badge/acme/widget/stars.svg` +
        '?bg=ffffff&amp;fg=1f2328&amp;accent=0969da" ' +
        'alt="Stars of Acme/Widget, on BuhTig"></a>',
    );
    checkbox(BADGE_IN_THEME).click();
    await fixture.whenStable();
    expect(badge()?.getAttribute('src')).toBe('/-/badge/acme/widget/stars.svg');
  });

  it("escapes what the card's code says, and copies it", async () => {
    const writeText = vi.fn((_text: string) => Promise.resolve());
    clipboard({ writeText });
    fixture.componentInstance.kind.set('organization');
    fixture.componentInstance.name.set('<[A]> & "B"');
    fixture.componentInstance.card.set('/acme');
    await open();
    await loaded('load');
    expect(cardCode()?.value).toContain(
      '[![Summary card of the GitHub organization <\\[A\\]> & "B":',
    );
    await theme(HTML);
    expect(cardCode()?.value).toContain(
      'alt="Summary card of the GitHub organization &lt;[A]&gt; &amp; &quot;B&quot;:',
    );
    button(COPY_CODE)!.click();
    await vi.waitFor(() => expect(toasts()).toEqual([[CODE_COPIED, 'check']]));
    expect(writeText).toHaveBeenCalledWith(cardCode()!.value);
  });

  it('offers no code for the card where the instance keeps it from other sites (FR-SHARE-10)', async () => {
    const tag = document.createElement('meta');
    tag.name = 'buhtig-embeds';
    tag.content = 'off';
    document.head.append(tag);
    await create();
    await open();
    await loaded('load');
    expect(cardCode()).toBeNull();
    expect(button(COPY_CODE)).toBeUndefined();
    // The card is offered to copy and download still.
    expect(button(DOWNLOAD_PNG)).toBeDefined();
  });

  /** What `fetch` answers with `status`: the tests' jsdom has no `Response` of its own. */
  function answer(status: number): Response {
    const blob = new Blob(['png'], { type: 'image/png' });
    return { ok: status === 200, status, blob: () => Promise.resolve(blob) } as Response;
  }

  describe('where the browser can copy images', () => {
    let write: ReturnType<
      typeof vi.fn<(items: { items: Record<string, Promise<Blob>> }[]) => Promise<void>>
    >;
    let fetched: ReturnType<typeof vi.fn<(url: string) => Promise<Response>>>;

    beforeEach(async () => {
      class ClipboardItem {
        constructor(readonly items: Record<string, Promise<Blob>>) {}
      }
      vi.stubGlobal('ClipboardItem', ClipboardItem);
      write = vi.fn((items) => items[0].items['image/png'].then(() => undefined));
      clipboard({ write } as unknown as Partial<Clipboard>);
      fetched = vi.fn((_url: string) => Promise.resolve(answer(200)));
      vi.stubGlobal('fetch', fetched);
      await create();
      await open();
      await loaded('load');
    });

    it('copies the card as a PNG', async () => {
      button(COPY_IMAGE)!.click();
      await vi.waitFor(() => expect(toasts()).toEqual([[CARD_COPIED, 'check']]));
      expect(fetched).toHaveBeenCalledWith('/-/card/acme/widget?theme=light&format=png');
      expect(write).toHaveBeenCalledTimes(1);
    });

    it('says when it cannot, so that it is downloaded instead (NFR-UX-06)', async () => {
      fetched.mockImplementation((_url: string) => Promise.resolve(answer(404)));
      button(COPY_IMAGE)!.click();
      await vi.waitFor(() => expect(toasts()).toEqual([[CARD_COPY_FAILED, 'alert']]));
    });
  });

  it("offers a repository's badges, and the code that shows them elsewhere (FR-SHARE-09)", async () => {
    const origin = location.origin;
    await open();
    expect(badge()?.getAttribute('src')).toBe('/-/badge/acme/widget/stars.svg');
    expect(badge()?.alt).toBe(badgeAlt('stars', 'Acme/Widget'));
    // A placeholder until it has loaded, and no code for it yet.
    expect(badge()?.parentElement?.classList).toContain('skel');
    expect(code()).toBeNull();
    await badgeLoaded('load');
    expect(badge()?.parentElement?.classList).not.toContain('skel');
    expect(code()?.readOnly).toBe(true);
    expect(code()?.value).toBe(
      `[![Stars of Acme/Widget, on BuhTig](${origin}/-/badge/acme/widget/stars.svg)]` +
        `(${origin}/acme/widget)`,
    );

    await theme(COMMITS);
    expect(badge()?.getAttribute('src')).toBe('/-/badge/acme/widget/commits.svg');
    expect(code()).toBeNull();
    await badgeLoaded('load');
    await theme(HTML);
    expect(code()?.value).toBe(
      `<a href="${origin}/acme/widget"><img src="${origin}/-/badge/acme/widget/commits.svg" ` +
        'alt="Commits in the last 4 weeks of Acme/Widget, on BuhTig"></a>',
    );

    // Its heartbeat: its commits per week, as a line (FR-SHARE-19).
    await theme(HEARTBEAT);
    expect(badge()?.getAttribute('src')).toBe('/-/badge/acme/widget/heartbeat.svg');
    expect(badge()?.alt).toBe(badgeAlt('heartbeat', 'Acme/Widget'));
    expect(code()).toBeNull();
    await badgeLoaded('load');
    expect(code()?.value).toBe(
      `<a href="${origin}/acme/widget"><img src="${origin}/-/badge/acme/widget/heartbeat.svg" ` +
        'alt="Commits per week in the last 12 weeks of Acme/Widget, on BuhTig"></a>',
    );
  });

  it('escapes what the code says', async () => {
    fixture.componentInstance.name.set('Acme/<[w]> & "x"');
    await open();
    await badgeLoaded('load');
    expect(code()?.value).toContain('[![Stars of Acme/<\\[w\\]> & "x", on BuhTig](');
    await theme(HTML);
    expect(code()?.value).toContain(
      'alt="Stars of Acme/&lt;[w]&gt; &amp; &quot;x&quot;, on BuhTig"',
    );
  });

  it('copies the code', async () => {
    const writeText = vi.fn((_text: string) => Promise.resolve());
    clipboard({ writeText });
    await open();
    await badgeLoaded('load');
    button(COPY_CODE)!.click();
    await vi.waitFor(() => expect(toasts()).toEqual([[CODE_COPIED, 'check']]));
    expect(writeText).toHaveBeenCalledWith(code()!.value);
  });

  it('says when the code cannot be copied, so that it is copied by hand (NFR-UX-06)', async () => {
    clipboard({ writeText: () => Promise.reject(new Error('denied')) });
    await open();
    await badgeLoaded('load');
    button(COPY_CODE)!.click();
    await vi.waitFor(() => expect(toasts()).toEqual([[CODE_COPY_FAILED, 'alert']]));
  });

  it('offers no badge of an organization, nor of a private repository', async () => {
    const figures = () => dialog()?.querySelector(`[aria-label="${BADGE_FIGURE}"]`);
    fixture.componentInstance.kind.set('organization');
    fixture.componentInstance.name.set('Acme');
    fixture.componentInstance.card.set('/acme');
    await open();
    expect(badge()).toBeNull();
    expect(figures()).toBeNull();
    button(DONE)!.click();
    await fixture.whenStable();

    fixture.componentInstance.kind.set('repository');
    fixture.componentInstance.card.set(undefined);
    await open();
    expect(badge()).toBeNull();
    expect(figures()).toBeNull();
    expect(dialog()?.textContent).not.toContain(NO_BADGE);
  });

  it('says when the server has no badges, of any figure (FR-SHARE-10)', async () => {
    await open();
    await badgeLoaded('error');
    expect(badge()).toBeNull();
    expect(dialog()?.textContent).toContain(NO_BADGE);
    expect(button(COPY_CODE)).toBeUndefined();
    await theme(RELEASE);
    expect(dialog()?.textContent).toContain(NO_BADGE);
    // The card is offered as it was.
    expect(image()).not.toBeNull();
    // Asked for anew when the dialog opens again.
    button(DONE)!.click();
    await fixture.whenStable();
    await open();
    expect(badge()?.getAttribute('src')).toBe('/-/badge/acme/widget/release.svg');
  });

  it('offers to copy the card only where the browser can', async () => {
    await open();
    await loaded('load');
    expect(button(COPY_IMAGE)).toBeUndefined();
    expect(button(DOWNLOAD_PNG)).toBeDefined();
  });

  describe('posting (FR-SHARE-18)', () => {
    const link = () => `${location.origin}${location.pathname}`;
    const post = () => element().querySelector<HTMLInputElement>('input[id$="-post"]');
    const sites = () =>
      Object.values(POST_ON).map((label) => {
        const anchor = button(label);
        return (
          anchor && ['href', 'target', 'rel'].map((attribute) => anchor.getAttribute(attribute))
        );
      });

    it("offers to post the link with the dashboard's line, as text or on X, Bluesky and LinkedIn", async () => {
      const line = 'Acme/Widget: 3 stars';
      fixture.componentInstance.line.set(line);
      await open();
      expect(post()?.value).toBe(`${line} ${link()}`);
      expect(post()?.readOnly).toBe(true);
      // Plain links, which load nothing from those sites until followed.
      expect(sites()).toEqual(
        postLinks(line, link()).map(({ href }) => [href, '_blank', 'noopener noreferrer']),
      );
      // Its line follows the dashboard's figures as they load.
      fixture.componentInstance.line.set('Acme/Widget: 3 stars, 4 commits in the last 52 weeks');
      await fixture.whenStable();
      expect(post()?.value).toBe(`Acme/Widget: 3 stars, 4 commits in the last 52 weeks ${link()}`);
    });

    it('names a public resource alone when the dashboard gives no line', async () => {
      await open();
      expect(post()?.value).toBe(`${plainLine('Acme/Widget')} ${link()}`);
    });

    it('copies the text, and says when it cannot, so that it is copied by hand (NFR-UX-06)', async () => {
      const writeText = vi.fn((_text: string) => Promise.resolve());
      clipboard({ writeText });
      fixture.componentInstance.line.set('Acme/Widget: 3 stars');
      await open();
      button(COPY_TEXT)!.click();
      await vi.waitFor(() => expect(toasts()).toEqual([[TEXT_COPIED, 'check']]));
      expect(writeText).toHaveBeenCalledWith(`Acme/Widget: 3 stars ${link()}`);

      clipboard(undefined);
      button(COPY_TEXT)!.click();
      await vi.waitFor(() => expect(toasts()).toContainEqual([TEXT_COPY_FAILED, 'alert']));
    });

    it('offers nothing but the link of a private dashboard', async () => {
      fixture.componentInstance.card.set(undefined);
      fixture.componentInstance.line.set('Acme/Widget: 3 stars');
      await open();
      expect(post()).toBeNull();
      expect(button(COPY_TEXT)).toBeUndefined();
      expect(sites()).toEqual([undefined, undefined, undefined]);
      expect(button('Copy link')).toBeDefined();
    });

    it('posts a comparison with a line that calls neither side better (FR-COMP-06)', async () => {
      fixture.componentInstance.name.set(['Acme/Widget', 'Other/Gadget']);
      fixture.componentInstance.card.set('/-/compare/acme/widget...other/gadget');
      fixture.componentInstance.line.set('Not of a comparison');
      await open();
      expect(post()?.value).toBe(
        `${comparisonLine('repository', 'Acme/Widget', 'Other/Gadget')} ${link()}`,
      );
    });

    it("posts a milestone's card with the milestone (FR-SHARE-17)", async () => {
      fixture.componentInstance.line.set('Acme/Widget: 3 stars');
      fixture.componentInstance.milestone.set(STARS_PASSED);
      await open();
      expect(post()?.value).toBe(`Acme/Widget: 3 stars ${link()}`);
      await theme(MILESTONE_CARD);
      const milestone = milestoneText(STARS_PASSED, TestBed.inject(Clock).now());
      expect(post()?.value).toBe(`${milestoneLine('Acme/Widget', milestone)} ${link()}`);
    });

    it("posts an archetype's card with the archetype and its figure (FR-SHARE-20)", async () => {
      fixture.componentInstance.line.set('Acme/Widget: 3 stars');
      fixture.componentInstance.archetype.set(MACHINE);
      await open();
      expect(post()?.value).toBe(`Acme/Widget: 3 stars ${link()}`);
      await theme(ARCHETYPE_CARD);
      expect(post()?.value).toBe(
        `Acme/Widget is The Machine: commits in 50 of the last 52 weeks ${link()}`,
      );
    });

    it('tells the dashboard each time it opens, so that it may load what its line tells', async () => {
      expect(fixture.componentInstance.opens).toBe(0);
      await open();
      expect(fixture.componentInstance.opens).toBe(1);
      button(DONE)!.click();
      await fixture.whenStable();
      await open();
      expect(fixture.componentInstance.opens).toBe(2);
    });

    it('offers no share sheet where the browser has none', async () => {
      await open();
      await loaded('load');
      expect(button(SHARE_SHEET)).toBeUndefined();
    });

    describe('where the browser has a share sheet', () => {
      let share: ReturnType<typeof vi.fn<(data: ShareData) => Promise<void>>>;
      let canShare: ReturnType<typeof vi.fn<(data: ShareData) => boolean>>;
      let fetched: ReturnType<typeof vi.fn<(url: string) => Promise<Response>>>;

      /** Gives the browser a share sheet, or takes it away. */
      function sheet(
        share: ((data: ShareData) => Promise<void>) | undefined,
        canShare: ((data: ShareData) => boolean) | undefined,
      ): void {
        Object.defineProperty(navigator, 'share', { value: share, configurable: true });
        Object.defineProperty(navigator, 'canShare', { value: canShare, configurable: true });
      }

      beforeEach(async () => {
        share = vi.fn((_data: ShareData) => Promise.resolve());
        canShare = vi.fn((_data: ShareData) => true);
        sheet(share, canShare);
        fetched = vi.fn((_url: string) => Promise.resolve(answer(200)));
        vi.stubGlobal('fetch', fetched);
        await create();
        fixture.componentInstance.line.set('Acme/Widget: 3 stars');
      });

      afterEach(() => sheet(undefined, undefined));

      /** What the share sheet was last asked to share, with its files' names and types. */
      const shared = () => {
        const { files, ...rest } = share.mock.lastCall![0];
        return { ...rest, files: files?.map((file) => [file.name, file.type]) };
      };

      it('shares the line, the link, and the card as a PNG fetched ahead of the click', async () => {
        await open();
        await loaded('load');
        await vi.waitFor(() => expect(canShare).toHaveBeenCalled());
        expect(fetched.mock.calls.map(([url]) => url)).toEqual([
          '/-/card/acme/widget?theme=light&format=png',
        ]);
        button(SHARE_SHEET)!.click();
        expect(shared()).toEqual({
          text: 'Acme/Widget: 3 stars',
          url: link(),
          files: [['Acme-Widget-light.png', 'image/png']],
        });
      });

      it('fetches the PNG only once the look of the card has settled', async () => {
        await open();
        await loaded('load');
        await theme(DARK);
        await loaded('load');
        await vi.waitFor(() => expect(canShare).toHaveBeenCalled());
        expect(fetched.mock.calls.map(([url]) => url)).toEqual([
          '/-/card/acme/widget?theme=dark&format=png',
        ]);
        button(SHARE_SHEET)!.click();
        expect(shared().files).toEqual([['Acme-Widget-dark.png', 'image/png']]);
      });

      it('shares the line and the link alone where the browser shares no files', async () => {
        canShare.mockReturnValue(false);
        await open();
        await loaded('load');
        await vi.waitFor(() => expect(canShare).toHaveBeenCalled());
        button(SHARE_SHEET)!.click();
        expect(shared()).toEqual({ text: 'Acme/Widget: 3 stars', url: link(), files: undefined });
      });

      it('shares the line and the link alone when the server has no card', async () => {
        await open();
        await loaded('error');
        button(SHARE_SHEET)!.click();
        expect(fetched).not.toHaveBeenCalled();
        expect(shared()).toEqual({ text: 'Acme/Widget: 3 stars', url: link(), files: undefined });
      });

      it('says nothing when the user closes the sheet, and says when it fails (NFR-UX-06)', async () => {
        await open();
        share.mockImplementation(() => Promise.reject(new DOMException('Closed', 'AbortError')));
        button(SHARE_SHEET)!.click();
        await fixture.whenStable();
        await new Promise((resolve) => setTimeout(resolve));
        expect(share).toHaveBeenCalledTimes(1);
        expect(toasts()).toEqual([]);

        share.mockImplementation(() =>
          Promise.reject(new DOMException('Refused', 'NotAllowedError')),
        );
        button(SHARE_SHEET)!.click();
        await vi.waitFor(() => expect(toasts()).toEqual([[SHARE_SHEET_FAILED, 'alert']]));
      });

      it('offers no share sheet of a private dashboard, nor fetches its card', async () => {
        fixture.componentInstance.card.set(undefined);
        await open();
        expect(button(SHARE_SHEET)).toBeUndefined();
        expect(fetched).not.toHaveBeenCalled();
      });
    });
  });
  describe('as a video and a GIF (FR-SHARE-21)', () => {
    /** A promise, and how to settle it. */
    function deferred<T>() {
      let resolve!: (value: T) => void;
      let reject!: (error: unknown) => void;
      const promise = new Promise<T>((yes, no) => ([resolve, reject] = [yes, no]));
      return { promise, resolve, reject };
    }

    let makeGif: ReturnType<typeof vi.fn<AnimatedModule['makeGif']>>;
    let recordVideo: ReturnType<typeof vi.fn<AnimatedModule['recordVideo']>>;
    let load: ReturnType<typeof vi.fn<() => Promise<AnimatedModule>>>;
    /** What the browser was given to save, as `[name, blob]`. */
    let saved: [string, string][];

    /** A browser that draws paths and records video in `formats`. */
    function browser(formats: string[] = ['video/mp4;codecs=avc1']): void {
      vi.stubGlobal('Path2D', class {});
      vi.stubGlobal(
        'MediaRecorder',
        class {
          static isTypeSupported = (type: string) => formats.includes(type);
        },
      );
      Object.defineProperty(HTMLCanvasElement.prototype, 'captureStream', {
        value: () => undefined,
        configurable: true,
      });
    }

    /** Shares Acme/Widget anew, in a browser as it now is, the card shown. */
    async function share(): Promise<void> {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [{ provide: ANIMATED, useValue: () => load() }],
      });
      await create();
      await open();
      await loaded('load');
    }

    beforeEach(() => {
      makeGif = vi.fn(async () => new Blob(['gif'], { type: 'image/gif' }));
      recordVideo = vi.fn(async () => new Blob(['video'], { type: 'video/mp4' }));
      load = vi.fn(async () => ({ makeGif, recordVideo }) as unknown as AnimatedModule);
      saved = [];
      Object.defineProperty(URL, 'createObjectURL', {
        value: (blob: Blob) => `blob:${blob.type}`,
        configurable: true,
      });
      Object.defineProperty(URL, 'revokeObjectURL', { value: () => undefined, configurable: true });
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
        this: HTMLAnchorElement,
      ) {
        if (this.href.startsWith('blob:')) saved.push([this.download, this.href]);
      });
      browser();
    });

    afterEach(() => {
      delete (HTMLCanvasElement.prototype as { captureStream?: unknown }).captureStream;
      document.head.querySelector('meta[name="buhtig-animations"]')?.remove();
      vi.restoreAllMocks();
    });

    const status = () => element().querySelector('.share [role="status"]')?.textContent?.trim();
    const recorder = () =>
      element().querySelector<HTMLCanvasElement>('.share-card canvas.share-rec');

    it('offers the summary card coming in, made in the browser, and saves it', async () => {
      await share();
      // Nothing of it loads until asked for.
      expect(load).not.toHaveBeenCalled();
      const made = deferred<Blob>();
      makeGif.mockReturnValue(made.promise);
      button(DOWNLOAD_GIF)!.click();
      await fixture.whenStable();
      const [url, kind, signal, page] = makeGif.mock.calls[0];
      expect([url, kind, page]).toEqual([
        '/-/card/acme/widget?theme=light&animate=1',
        'summary',
        document,
      ]);
      expect(signal.aborted).toBe(false);
      // It says that it is making it, and makes one thing at a time.
      expect(button(MAKING_GIF)?.hasAttribute('disabled')).toBe(true);
      expect(button(MAKING_GIF)?.getAttribute('aria-busy')).toBe('true');
      expect(button(downloadVideo('MP4'))?.hasAttribute('disabled')).toBe(true);
      expect(status()).toBe(MAKING_GIF);
      made.resolve(new Blob(['gif'], { type: 'image/gif' }));
      await vi.waitFor(() => expect(saved).toEqual([['Acme-Widget-light.gif', 'blob:image/gif']]));
      await fixture.whenStable();
      expect(button(DOWNLOAD_GIF)?.hasAttribute('disabled')).toBe(false);
      expect(status()).toBe('');
    });

    it('records the video in the card’s place, where motion is welcome', async () => {
      await share();
      expect(recorder()?.getAttribute('aria-hidden')).toBe('true');
      expect(recorder()?.classList).not.toContain('on');
      const made = deferred<Blob>();
      recordVideo.mockReturnValue(made.promise);
      button(downloadVideo('MP4'))!.click();
      await vi.waitFor(() => expect(recordVideo).toHaveBeenCalled());
      await fixture.whenStable();
      const [url, kind, canvas, format] = recordVideo.mock.calls[0];
      expect([url, kind, canvas, format]).toEqual([
        '/-/card/acme/widget?theme=light&animate=1',
        'summary',
        recorder(),
        { mime: 'video/mp4;codecs=avc1', extension: 'mp4', label: 'MP4' },
      ]);
      expect(recorder()?.classList).toContain('on');
      expect(button(RECORDING_VIDEO)?.hasAttribute('disabled')).toBe(true);
      made.resolve(new Blob(['video'], { type: 'video/mp4' }));
      await vi.waitFor(() => expect(saved).toEqual([['Acme-Widget-light.mp4', 'blob:video/mp4']]));
      await fixture.whenStable();
      expect(recorder()?.classList).not.toContain('on');
    });

    it('records out of sight where motion is not welcome, and still offers both (FR-ANIM-10)', async () => {
      vi.stubGlobal('matchMedia', (query: string) => ({
        matches: query === '(prefers-reduced-motion: reduce)',
      }));
      await share();
      const made = deferred<Blob>();
      recordVideo.mockReturnValue(made.promise);
      expect(button(DOWNLOAD_GIF)).toBeDefined();
      button(downloadVideo('MP4'))!.click();
      await vi.waitFor(() => expect(recordVideo).toHaveBeenCalled());
      await fixture.whenStable();
      expect(recorder()?.classList).not.toContain('on');
      made.resolve(new Blob(['video'], { type: 'video/mp4' }));
    });

    it('says which format the browser records the video in, WebM where it records no MP4', async () => {
      browser(['video/webm;codecs=vp9', 'video/webm']);
      await share();
      button(downloadVideo('WebM'))!.click();
      await vi.waitFor(() => expect(saved).toHaveLength(1));
      expect(saved[0][0]).toBe('Acme-Widget-light.webm');
    });

    it('offers Highlights coming in one figure at a time, from their still card', async () => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [{ provide: ANIMATED, useValue: () => load() }],
      });
      await create();
      fixture.componentInstance.highlights.set(true);
      await open();
      await theme(PORTRAIT);
      await loaded('load');
      button(DOWNLOAD_GIF)!.click();
      await vi.waitFor(() => expect(saved).toHaveLength(1));
      expect(makeGif.mock.calls[0].slice(0, 2)).toEqual([
        '/-/card/acme/widget/pulse?theme=light&layout=portrait',
        'highlights',
      ]);
      expect(saved[0][0]).toBe('Acme-Widget-highlights-portrait-light.gif');
    });

    it('offers neither of a milestone’s, an archetype’s or a comparison’s card, which do not come in', async () => {
      await share();
      fixture.componentInstance.milestone.set(STARS_PASSED);
      fixture.componentInstance.archetype.set(MACHINE);
      await fixture.whenStable();
      for (const choice of [MILESTONE_CARD, ARCHETYPE_CARD]) {
        await theme(choice);
        await loaded('load');
        expect(button(DOWNLOAD_PNG)).toBeDefined();
        expect([button(DOWNLOAD_GIF), button(downloadVideo('MP4'))]).toEqual([
          undefined,
          undefined,
        ]);
      }
      await theme(DASHBOARD_CARD);
      await loaded('load');
      expect(button(DOWNLOAD_GIF)).toBeDefined();
      fixture.componentInstance.name.set(['Acme/Widget', 'Other/Gadget']);
      await fixture.whenStable();
      await loaded('load');
      expect([button(DOWNLOAD_GIF), button(downloadVideo('MP4'))]).toEqual([undefined, undefined]);
    });

    it('offers neither where the instance keeps still (FR-ANIM-10)', async () => {
      const meta = document.createElement('meta');
      meta.name = 'buhtig-animations';
      meta.content = 'off';
      document.head.append(meta);
      await share();
      expect(button(DOWNLOAD_PNG)).toBeDefined();
      expect([button(DOWNLOAD_GIF), button(downloadVideo('MP4'))]).toEqual([undefined, undefined]);
    });

    it('offers only what the browser can make', async () => {
      vi.stubGlobal('MediaRecorder', undefined);
      await share();
      expect(button(DOWNLOAD_GIF)).toBeDefined();
      expect(button(downloadVideo('MP4'))).toBeUndefined();
      vi.stubGlobal('Path2D', undefined);
      await share();
      expect(button(DOWNLOAD_GIF)).toBeUndefined();
    });

    it('says why it could not, as when the page was hidden or the code failed to load (NFR-UX-06)', async () => {
      await share();
      makeGif.mockRejectedValue(new Error('The card is 404.'));
      button(DOWNLOAD_GIF)!.click();
      await vi.waitFor(() => expect(toasts()).toEqual([[GIF_FAILED, 'alert']]));
      recordVideo.mockRejectedValue(Object.assign(new Error('Hidden'), { name: 'PageHidden' }));
      button(downloadVideo('MP4'))!.click();
      await vi.waitFor(() => expect(toasts()).toContainEqual([VIDEO_STOPPED, 'alert']));
      recordVideo.mockRejectedValue(new Error('No codec'));
      button(downloadVideo('MP4'))!.click();
      await vi.waitFor(() => expect(toasts()).toContainEqual([VIDEO_FAILED, 'alert']));
      load.mockRejectedValue(new TypeError('Failed to fetch dynamically imported module'));
      button(DOWNLOAD_GIF)!.click();
      await vi.waitFor(() => expect(toasts()).toContainEqual([ANIMATED_UNAVAILABLE, 'alert']));
      expect(saved).toEqual([]);
    });

    it('stops, without a word, once the card’s look changes or the dialog closes', async () => {
      await share();
      makeGif.mockImplementation(
        (_url, _kind, signal) =>
          new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason))),
      );
      button(DOWNLOAD_GIF)!.click();
      await vi.waitFor(() => expect(makeGif).toHaveBeenCalled());
      await theme(DARK);
      expect(makeGif.mock.calls[0][2].aborted).toBe(true);
      await loaded('load');
      await vi.waitFor(() => expect(button(DOWNLOAD_GIF)?.hasAttribute('disabled')).toBe(false));
      button(DOWNLOAD_GIF)!.click();
      await vi.waitFor(() => expect(makeGif).toHaveBeenCalledTimes(2));
      expect(makeGif.mock.calls[1][0]).toBe('/-/card/acme/widget?theme=dark&animate=1');
      button(DONE)!.click();
      await fixture.whenStable();
      expect(makeGif.mock.calls[1][2].aborted).toBe(true);
      await new Promise((resolve) => setTimeout(resolve));
      expect(toasts()).toEqual([]);
      expect(saved).toEqual([]);
    });
  });
});
