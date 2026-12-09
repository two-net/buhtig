import {
  Component,
  DOCUMENT,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { ANIMATED, VideoFormat, canDraw, videoFormat } from '../animated/offer';
import { comparisonHeading } from '../compare/messages';
import { Dialog } from '../dialog/dialog';
import { Clock } from '../format/clock';
import { Icon } from '../icon/icon';
import { Command, Commands } from '../keys/commands';
import {
  CARD_CHOICE,
  DASHBOARD_CARD,
  MILESTONE_CARD,
  NO_MILESTONE_CARD,
  milestoneCardAlt,
  milestoneText,
} from '../milestones/messages';
import { Milestone } from '../milestones/milestones';
import { Motion } from '../motion/motion';
import {
  ARCHETYPE_CARD,
  NO_ARCHETYPE_CARD,
  Told,
  archetypeAlt,
  archetypePostLine,
} from '../personality/messages';
import { Toasts } from '../toast/toasts';
import { CardColors } from './card-colors';
import { Colors, Mode, SEEDS, STYLES, Style, colorQuery, themeName } from './card-theme';
import {
  BADGE,
  BADGE_FIGURE,
  BADGE_IN_THEME,
  BOTH_THEMES,
  CARD,
  CARD_CODE_FORMAT,
  CARD_COPIED,
  CARD_COPY_FAILED,
  CARD_LAYOUT,
  CARD_MODE,
  CARD_THEME,
  CODE_COPIED,
  CODE_COPY_FAILED,
  CODE_FORMAT,
  COMMITS,
  COMPACT,
  COPY_CODE,
  COPY_IMAGE,
  COPY_LINK,
  COPY_TEXT,
  DARK,
  ANIMATED_UNAVAILABLE,
  DONE,
  DOWNLOAD_GIF,
  DOWNLOAD_PNG,
  DOWNLOAD_SVG,
  EMBED_CODE,
  GIF_FAILED,
  HEARTBEAT,
  HTML,
  LANDSCAPE,
  LARGE,
  LIGHT,
  LINK,
  LINK_COPIED,
  LINK_COPY_FAILED,
  MAKING_GIF,
  MARKDOWN,
  NO_BADGE,
  NO_CARD,
  NO_COMPARISON_CARD,
  NO_HIGHLIGHTS_CARD,
  PORTRAIT,
  POST,
  PULLS,
  RECORDING_VIDEO,
  RELEASE,
  SHARE,
  SHARE_SHEET,
  SHARE_SHEET_FAILED,
  STARS,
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
import { postLinks, postText } from './post';
import { organizationTabPath, repositoryTabPath } from './tabs';
import { TabView } from './tab-view';
import { ThemeEditor } from './theme-editor';

/** The theme the card is offered in: one of BuhTig's styles, or the user's own colors. */
export type Theme = Style | 'custom';

/**
 * The figure that a repository's badge shows (FR-SHARE-07), or its heartbeat: its commits per week
 * as a line (FR-SHARE-19), as its file is named.
 */
export type Metric = 'stars' | 'commits' | 'release' | 'pulls' | 'heartbeat';

/**
 * How a card is laid out: as a link preview, or about a README's column wide (FR-SHARE-01), or, of
 * Highlights alone, upright, for a story (FR-SHARE-16).
 */
export type Layout = 'large' | 'compact' | 'portrait';

/** The layouts of a dashboard's card. */
const DASHBOARD_LAYOUTS: { layout: Layout; label: string }[] = [
  { layout: 'large', label: LARGE },
  { layout: 'compact', label: COMPACT },
];

/** The layouts of the card of Highlights, its large one called by its shape. */
const HIGHLIGHTS_LAYOUTS: { layout: Layout; label: string }[] = [
  { layout: 'large', label: LANDSCAPE },
  { layout: 'portrait', label: PORTRAIT },
];

/** How large each layout's card is, in pixels; a compact card is as tall as what it shows. */
const SIZES: Record<Layout, { width: number; height: number } | undefined> = {
  large: { width: 1200, height: 630 },
  compact: undefined,
  portrait: { width: 1080, height: 1920 },
};

/** The kind of code that shows a badge on another site (FR-SHARE-09). */
export type CodeFormat = 'markdown' | 'html';

/**
 * The kind of code that shows a card on another site (FR-SHARE-09): as a badge's, or HTML that
 * shows the card in the light or the dark version of its theme, as the reader's system is.
 */
export type CardFormat = CodeFormat | 'picture';

/** What the server writes into the page when `sharing.embeds` is `false` (FR-SHARE-10). */
const NO_EMBEDS = 'meta[name="buhtig-embeds"][content="off"]';

/** What is loaded of an image: it is loading, shown, or missing, as when the server has none. */
type Loading = 'loading' | 'shown' | 'missing';

/**
 * Which of a dashboard's cards is offered: its summary card, that of its latest milestone, or that
 * of its archetype.
 */
type Chosen = 'dashboard' | 'milestone' | 'archetype';

/** How long the card's look stays the same before its PNG is fetched for the share sheet. */
const SHEET_FILE_DELAY_MS = 300;

/** How long a video or a GIF made in the browser stays at its URL for the browser to save. */
const KEEP_MS = 60_000;

/** What is being made of the card in the browser (FR-SHARE-21). */
type Making = 'video' | 'gif';

let count = 0;

/**
 * The button that shares a dashboard (FR-SHARE-06), and the dialog it opens: the link to the page,
 * to copy, which opens the view that the tab shows (FR-NAV-07), and the dashboard's summary card,
 * large or compact, light or dark, in one of BuhTig's themes (FR-SHARE-12) or in colors of the
 * user's own, which the browser keeps (FR-SHARE-14), to copy or download (FR-SHARE-01). The card is
 * offered for a public resource alone, and only once the server has one to show: it has none when
 * the shared cache does not hold the dashboard, as when a token user's PAT fetched it, nor in
 * private mode (FR-SHARE-03). With it comes the code, in Markdown, in HTML, or in HTML that follows
 * the reader's theme, that shows it on another site, such as a README, linked to the dashboard,
 * where it keeps up to date; but not when the instance has embeds turned off (FR-SHARE-10).
 *
 * For a public repository, the dialog also offers a badge of one of its figures, in colors that
 * read on any page or in the card's theme, and the code, in Markdown or HTML, that shows it on
 * another site, linked to the dashboard (FR-SHARE-09). It too
 * is offered only once the server has the badge, which it has not when the shared cache does not
 * hold the repository, when the instance has badges turned off, or in private mode (FR-SHARE-10).
 *
 * On a comparison, it shares the comparison alike, and its card, once both sides have one
 * (FR-SHARE-15), large alone, and without a badge.
 *
 * On a dashboard's Highlights, it offers their own card instead (FR-SHARE-16), in landscape or in
 * portrait, to copy and download alone: without a badge, and without code for another site, since
 * the server has the card only while someone has opened the Highlights lately.
 *
 * While a public dashboard has a recent milestone, it offers the milestone's card too, to choose
 * instead of the summary card (FR-SHARE-17): large alone, to copy and download alone, since the
 * milestone is soon no longer recent, and the badge stays.
 *
 * Once a public dashboard's personality is known, it offers its archetype card too, to choose
 * instead (FR-SHARE-20): in landscape or in portrait, to copy and download alone, since the server
 * has it only while what it reads is fresh, and the badge stays.
 *
 * Of the summary card and of Highlights' card, it also offers a video and a GIF of the card coming
 * in, made in the browser from the card's SVG (FR-SHARE-21), unless the instance keeps still. The
 * video records in real time, and plays in the card's place as it does, but where motion is not
 * welcome, when it records out of sight. Their code loads only when asked for.
 *
 * Of a public resource, it also offers to post the link with a line that tells of the card
 * offered (FR-SHARE-18): as text to copy, on X, Bluesky or LinkedIn by plain links, which load
 * nothing from those sites until followed, and, where the browser can, through the system's share
 * sheet, with the card as a PNG. Its PNG is fetched ahead of the click, once the card shows, since
 * some browsers open the sheet only straight from a click. A private resource's Share offers its
 * link alone.
 *
 * The command palette offers to copy the link straight away (FR-KEY-02), but not of a Share that
 * shares another page than the one shown, as each of Explore's rows does (FR-EXPL-01).
 */
@Component({
  selector: 'app-share',
  imports: [Dialog, Icon, ThemeEditor],
  template: `
    <button
      type="button"
      class="btn ghost sm"
      aria-haspopup="dialog"
      [attr.aria-label]="page() === undefined ? null : heading()"
      (click)="show()"
    >
      <app-icon name="share" />{{ SHARE }}
    </button>
    @if (open()) {
      <app-dialog [heading]="heading()" (closed)="open.set(false)">
        <div class="share">
          <label class="share-label" [for]="id + '-link'">{{ LINK }}</label>
          <div class="share-link">
            <input
              class="input"
              readonly
              [id]="id + '-link'"
              [value]="link()"
              (focus)="select($event)"
            />
            <button type="button" class="btn sm" (click)="copyLink()">
              <app-icon name="copy" />{{ COPY_LINK }}
            </button>
          </div>
          @if (post(); as post) {
            <div class="share-head">
              <label class="share-label" [for]="id + '-post'">{{ POST }}</label>
            </div>
            <div class="share-link">
              <input
                class="input"
                readonly
                [id]="id + '-post'"
                [value]="post"
                (focus)="select($event)"
              />
              <button type="button" class="btn sm" (click)="copyText(post)">
                <app-icon name="copy" />{{ COPY_TEXT }}
              </button>
            </div>
            <div class="share-acts" role="group" [attr.aria-label]="POST">
              @for (site of sites(); track site.site) {
                <a class="btn sm" [href]="site.href" target="_blank" rel="noopener noreferrer">
                  <app-icon name="external" />{{ site.label }}
                </a>
              }
            </div>
          }
          @if (urls(); as urls) {
            <div class="share-head">
              <span class="share-label" [id]="id + '-card'">{{ CARD }}</span>
              <div class="share-segs">
                @if (choices().length > 1) {
                  <div class="seg" role="radiogroup" [attr.aria-label]="CARD_CHOICE">
                    @for (option of choices(); track option.chosen) {
                      <label>
                        <input
                          type="radio"
                          [name]="id + '-chosen'"
                          [value]="option.chosen"
                          [checked]="offered() === option.chosen"
                          (change)="chosen.set(option.chosen)"
                        />{{ option.label }}
                      </label>
                    }
                  </div>
                }
                @if (layouts().length > 0) {
                  <div class="seg" role="radiogroup" [attr.aria-label]="CARD_LAYOUT">
                    @for (option of layouts(); track option.layout) {
                      <label>
                        <input
                          type="radio"
                          [name]="id + '-layout'"
                          [value]="option.layout"
                          [checked]="offeredLayout() === option.layout"
                          (change)="layout.set(option.layout)"
                        />{{ option.label }}
                      </label>
                    }
                  </div>
                }
                @if (theme() !== 'custom') {
                  <div class="seg" role="radiogroup" [attr.aria-label]="CARD_MODE">
                    @for (option of modes; track option.mode) {
                      <label>
                        <input
                          type="radio"
                          [name]="id + '-mode'"
                          [value]="option.mode"
                          [checked]="mode() === option.mode"
                          (change)="mode.set(option.mode)"
                        />{{ option.label }}
                      </label>
                    }
                  </div>
                }
              </div>
            </div>
            <div class="seg share-themes" role="radiogroup" [attr.aria-label]="CARD_THEME">
              @for (option of themes; track option.theme) {
                <label>
                  <input
                    type="radio"
                    [name]="id + '-theme'"
                    [value]="option.theme"
                    [checked]="theme() === option.theme"
                    (change)="theme.set(option.theme)"
                  />{{ option.label }}
                </label>
              }
            </div>
            @if (theme() === 'custom') {
              <app-theme-editor [colors]="ownColors()" (chosen)="cardColors.set($event)" />
            }
            @if (state() === 'missing') {
              <p class="share-none">{{ missing() }}</p>
            } @else {
              <div
                class="share-card"
                [class.compact]="offeredLayout() === 'compact'"
                [class.portrait]="offeredLayout() === 'portrait'"
                [class.skel]="state() === 'loading'"
              >
                <img
                  [src]="urls.svg"
                  [alt]="alt()"
                  [attr.width]="size()?.width ?? null"
                  [attr.height]="size()?.height ?? null"
                  (load)="state.set('shown')"
                  (error)="state.set('missing')"
                />
                <canvas
                  #recorder
                  class="share-rec"
                  [class.on]="recording()"
                  aria-hidden="true"
                ></canvas>
              </div>
              @if (state() === 'shown') {
                <div class="share-acts" role="group" [attr.aria-labelledby]="id + '-card'">
                  @if (canCopyImage) {
                    <button type="button" class="btn sm" (click)="copyImage(urls.png)">
                      <app-icon name="copy" />{{ COPY_IMAGE }}
                    </button>
                  }
                  <a class="btn sm" [href]="urls.png" [attr.download]="file('png')">
                    <app-icon name="download" />{{ DOWNLOAD_PNG }}
                  </a>
                  <a class="btn sm" [href]="urls.svg" [attr.download]="file('svg')">
                    <app-icon name="download" />{{ DOWNLOAD_SVG }}
                  </a>
                  @if (animatable()) {
                    @if (video; as video) {
                      <button
                        type="button"
                        class="btn sm"
                        [disabled]="making() !== undefined"
                        [attr.aria-busy]="making() === 'video' || null"
                        (click)="makeVideo(video)"
                      >
                        <app-icon name="download" />{{
                          making() === 'video' ? RECORDING_VIDEO : downloadVideo(video.label)
                        }}
                      </button>
                    }
                    @if (canDraw) {
                      <button
                        type="button"
                        class="btn sm"
                        [disabled]="making() !== undefined"
                        [attr.aria-busy]="making() === 'gif' || null"
                        (click)="makeGif()"
                      >
                        <app-icon name="download" />{{
                          making() === 'gif' ? MAKING_GIF : DOWNLOAD_GIF
                        }}
                      </button>
                    }
                  }
                </div>
                <p class="visually-hidden" role="status">
                  {{
                    making() === 'video' ? RECORDING_VIDEO : making() === 'gif' ? MAKING_GIF : ''
                  }}
                </p>
                @if (cardCode(); as code) {
                  <div class="share-head">
                    <label class="share-label" [for]="id + '-card-embed'">{{ EMBED_CODE }}</label>
                    <div class="seg" role="radiogroup" [attr.aria-label]="CARD_CODE_FORMAT">
                      @for (option of cardFormats(); track option.format) {
                        <label>
                          <input
                            type="radio"
                            [name]="id + '-card-format'"
                            [value]="option.format"
                            [checked]="offeredFormat() === option.format"
                            (change)="cardFormat.set(option.format)"
                          />{{ option.label }}
                        </label>
                      }
                    </div>
                  </div>
                  <div class="share-link">
                    <input
                      class="input"
                      readonly
                      [id]="id + '-card-embed'"
                      [value]="code"
                      (focus)="select($event)"
                    />
                    <button type="button" class="btn sm" (click)="copyCode(code)">
                      <app-icon name="copy" />{{ COPY_CODE }}
                    </button>
                  </div>
                }
              }
            }
          }
          @if (badge(); as badge) {
            <div class="share-head">
              <span class="share-label" [id]="id + '-badge'">{{ BADGE }}</span>
              <div class="seg share-figures" role="radiogroup" [attr.aria-label]="BADGE_FIGURE">
                @for (option of metrics; track option.metric) {
                  <label>
                    <input
                      type="radio"
                      [name]="id + '-metric'"
                      [value]="option.metric"
                      [checked]="metric() === option.metric"
                      (change)="metric.set(option.metric)"
                    />{{ option.label }}
                  </label>
                }
              </div>
            </div>
            <label class="check share-check">
              <input
                #themed
                type="checkbox"
                [checked]="badgeThemed()"
                (change)="badgeThemed.set(themed.checked)"
              />
              <span>{{ BADGE_IN_THEME }}</span>
            </label>
            @if (badgeState() === 'missing') {
              <p class="share-none">{{ NO_BADGE }}</p>
            } @else {
              <div class="share-badge" [class.skel]="badgeState() === 'loading'">
                <img
                  [src]="badge.src"
                  [alt]="badge.alt"
                  height="20"
                  (load)="badgeState.set('shown')"
                  (error)="badgeState.set('missing')"
                />
              </div>
              @if (badgeState() === 'shown') {
                <div class="share-head">
                  <label class="share-label" [for]="id + '-code'">{{ EMBED_CODE }}</label>
                  <div class="seg" role="radiogroup" [attr.aria-label]="CODE_FORMAT">
                    @for (option of formats; track option.format) {
                      <label>
                        <input
                          type="radio"
                          [name]="id + '-format'"
                          [value]="option.format"
                          [checked]="format() === option.format"
                          (change)="format.set(option.format)"
                        />{{ option.label }}
                      </label>
                    }
                  </div>
                </div>
                <div class="share-link">
                  <input
                    class="input"
                    readonly
                    [id]="id + '-code'"
                    [value]="badge.code"
                    (focus)="select($event)"
                  />
                  <button type="button" class="btn sm" (click)="copyCode(badge.code)">
                    <app-icon name="copy" />{{ COPY_CODE }}
                  </button>
                </div>
              }
            }
          }
        </div>
        @if (canShareSheet && postLine() !== undefined) {
          <button actions type="button" class="btn primary" (click)="shareSheet()">
            <app-icon name="share" />{{ SHARE_SHEET }}
          </button>
        }
        <button actions type="button" class="btn" (click)="open.set(false)">{{ DONE }}</button>
      </app-dialog>
    }
  `,
  styles: ':host { display: contents; }',
})
export class Share {
  private readonly document = inject(DOCUMENT);
  private readonly toasts = inject(Toasts);
  private readonly tabView = inject(TabView, { optional: true });
  private readonly motion = inject(Motion);
  private readonly loadAnimated = inject(ANIMATED);

  /**
   * What the dashboard is of, or what both sides of the comparison are, and its name as GitHub
   * spells it, such as `owner/repo`, or the comparison's two, the first first.
   */
  readonly kind = input.required<'repository' | 'organization'>();
  readonly name = input.required<string | readonly [string, string]>();
  /**
   * The path of the dashboard whose card to offer, such as `/owner/repo`, or of the comparison,
   * such as `/-/compare/owner/repo...other/repo`, with the names as the page asked the server for
   * them, which is where the card is; `undefined` if there is no card to offer, as of a private
   * repository.
   */
  readonly card = input<string | undefined>(undefined);
  /** Whether the dashboard shows its Highlights, whose own card to offer (FR-SHARE-16). */
  readonly highlights = input(false);
  /**
   * The dashboard's latest recent milestone, whose card to offer too (FR-SHARE-17), if it has
   * one.
   */
  readonly milestone = input<Milestone | undefined>(undefined);
  /**
   * The dashboard's personality, whose archetype card to offer too (FR-SHARE-20), once it is
   * known, of its public figures alone.
   */
  readonly archetype = input<Told | undefined>(undefined);
  /**
   * The line that tells of the dashboard, or of its Highlights on them, to post with its link
   * (FR-SHARE-18), from its public figures alone; or else, of a public resource, its name.
   */
  readonly line = input<string | undefined>(undefined);
  /**
   * The path of the page whose link to share, such as `/Acme/Rocket`, if it is not the page shown,
   * as of each repository that Explore lists (FR-EXPL-01).
   */
  readonly page = input<string | undefined>(undefined);
  /**
   * Told each time the dialog opens, so that the dashboard may then load what its line tells,
   * if no tab has yet.
   */
  readonly opened = output();

  private readonly clock = inject(Clock);

  /** Whether it shares a comparison, rather than a dashboard. */
  protected readonly compared = computed(() => typeof this.name() !== 'string');

  /**
   * Whether the milestone's card is offered, as it is of a dashboard with a card of its own and a
   * recent milestone, but not on its Highlights, whose own card is offered instead.
   */
  protected readonly offersMilestone = computed(
    () =>
      this.milestone() !== undefined &&
      this.card() !== undefined &&
      !this.highlights() &&
      !this.compared(),
  );

  /**
   * Whether the archetype's card is offered, as it is of a dashboard with a card of its own whose
   * personality is known, but not on its Highlights, whose own card is offered instead.
   */
  protected readonly offersArchetype = computed(
    () =>
      this.archetype() !== undefined &&
      this.card() !== undefined &&
      !this.highlights() &&
      !this.compared(),
  );

  /** The cards to choose from: the summary card, and those of the others offered. */
  protected readonly choices = computed(() =>
    this.allChoices.filter(
      ({ chosen }) =>
        chosen === 'dashboard' ||
        (chosen === 'milestone' && this.offersMilestone()) ||
        (chosen === 'archetype' && this.offersArchetype()),
    ),
  );

  /** Which card was last chosen. */
  protected readonly chosen = signal<Chosen>('dashboard');

  /** Which card is offered: as chosen, or the summary card if the one chosen is not offered. */
  protected readonly offered = computed<Chosen>(() => {
    const chosen = this.chosen();
    return this.choices().some((option) => option.chosen === chosen) ? chosen : 'dashboard';
  });

  /**
   * Where the card offered is below `/-/card`: the page's path, such as `/owner/repo/pulse` for
   * Highlights, `/-/milestone/owner/repo` for the milestone's, or `/-/archetype/owner/repo` for the
   * archetype's, with the names as the page asked the server for them; or `undefined` if there is
   * no card to offer.
   */
  private readonly cardPath = computed(() => {
    const card = this.card();
    if (card !== undefined && this.offered() === 'milestone') {
      return `/-/milestone${card}`;
    }
    if (card !== undefined && this.offered() === 'archetype') {
      return `/-/archetype${card}`;
    }
    if (card === undefined || !this.highlights() || this.compared()) {
      return card;
    }
    return this.kind() === 'repository'
      ? repositoryTabPath(card.slice(1), 'highlights')
      : organizationTabPath(card.slice(1), 'highlights');
  });

  protected readonly id = `share-${count++}`;
  protected readonly open = signal(false);

  /** The theme the card is shown and offered in: BuhTig's default, at first. */
  protected readonly theme = signal<Theme>('default');

  /** Whether the card is light or dark, but in the user's own colors: the system's, at first. */
  protected readonly mode = signal<Mode>(this.preferred());

  /** The colors of the user's own that the browser keeps (FR-SHARE-14). */
  protected readonly cardColors = inject(CardColors);

  /** The user's own colors: those the browser keeps, or else the light or dark theme's. */
  protected readonly ownColors = computed<Colors>(
    () => this.cardColors.colors() ?? SEEDS[this.mode()],
  );

  /**
   * What asks for the card's theme in its URL, such as `theme=contrast-dark`, or for the user's
   * own colors, such as `bg=0d1117&fg=e6edf3&accent=2f81f7`.
   */
  private readonly themeQuery = computed(() => {
    const theme = this.theme();
    return theme === 'custom'
      ? colorQuery(this.ownColors())
      : `theme=${themeName(theme, this.mode())}`;
  });

  /**
   * The layouts the card comes in: none to choose from of a comparison's or a milestone's, which
   * are large, and landscape or portrait of Highlights' and an archetype's.
   */
  protected readonly layouts = computed(() =>
    this.compared() || this.offered() === 'milestone'
      ? []
      : this.highlights() || this.offered() === 'archetype'
        ? HIGHLIGHTS_LAYOUTS
        : DASHBOARD_LAYOUTS,
  );

  /** How the card was last chosen to be laid out. */
  protected readonly layout = signal<Layout>('large');

  /**
   * How the card is laid out: as chosen, or large if the card does not come so, as when the user
   * chose portrait on the Highlights and then went back to the Overview, as Share stays.
   */
  protected readonly offeredLayout = computed<Layout>(() => {
    const layout = this.layout();
    return this.layouts().some((option) => option.layout === layout) ? layout : 'large';
  });

  /** How large the card is in its layout, if it is not as tall as what it shows. */
  protected readonly size = computed(() => SIZES[this.offeredLayout()]);

  /**
   * Whether the card in the theme and the layout has loaded, or is missing, which it then is in
   * every theme and layout, while it is the same card.
   */
  protected readonly state = linkedSignal<{ path?: string; look: string }, Loading>({
    source: computed(() => ({
      path: this.cardPath(),
      look: `${this.themeQuery()} ${this.offeredLayout()}`,
    })),
    computation: (source, previous) =>
      previous?.value === 'missing' && previous.source.path === source.path ? 'missing' : 'loading',
  });

  /** What says that there is no card. */
  protected readonly missing = computed(() =>
    this.compared()
      ? NO_COMPARISON_CARD
      : this.highlights()
        ? NO_HIGHLIGHTS_CARD
        : this.offered() === 'milestone'
          ? NO_MILESTONE_CARD
          : this.offered() === 'archetype'
            ? NO_ARCHETYPE_CARD
            : NO_CARD,
  );

  /** Whether the instance lets other sites show its cards and badges (FR-SHARE-10). */
  private readonly embeds = this.document.head.querySelector(NO_EMBEDS) === null;

  /** The kind of code offered for the card. */
  protected readonly cardFormat = signal<CardFormat>('markdown');

  protected readonly heading = computed(() => {
    const name = this.name();
    return shareHeading(typeof name === 'string' ? name : comparisonHeading(name[0], name[1]));
  });
  protected readonly alt = computed(() => {
    const name = this.name();
    if (typeof name !== 'string') {
      return comparisonCardAlt(this.kind(), name[0], name[1]);
    }
    const milestone = this.milestone();
    if (milestone !== undefined && this.offered() === 'milestone') {
      return milestoneCardAlt(this.kind(), name, milestone);
    }
    const archetype = this.archetype();
    if (archetype !== undefined && this.offered() === 'archetype') {
      return archetypeAlt(`${this.kind()} ${name}`, archetype);
    }
    return this.highlights() ? highlightsCardAlt(this.kind(), name) : cardAlt(this.kind(), name);
  });

  /**
   * The page's own URL, as the address bar had it when the dialog opened, with the query of the
   * view that the tab shows, if it keeps one, and nothing else.
   */
  protected readonly link = signal('');

  /** Where BuhTig is, as the address bar had it when the dialog opened, such as `https://host`. */
  private readonly origin = signal('');

  /** The figure the badge shows, and the kind of code offered for it. */
  protected readonly metric = signal<Metric>('stars');
  protected readonly format = signal<CodeFormat>('markdown');

  /**
   * Whether the badge is in the card's theme, rather than in BuhTig's colors, which read on light
   * and dark pages alike (FR-SHARE-07).
   */
  protected readonly badgeThemed = signal(false);

  /** What the badge's URL asks for of its colors: nothing, or the card's theme. */
  private readonly badgeQuery = computed(() => (this.badgeThemed() ? `?${this.themeQuery()}` : ''));

  /**
   * Whether the badge of the figure, in its colors, has loaded, or is missing, which it is of every
   * figure.
   */
  protected readonly badgeState = linkedSignal<string, Loading>({
    source: computed(() => `${this.metric()}.svg${this.badgeQuery()}`),
    computation: (_, previous) => (previous?.value === 'missing' ? 'missing' : 'loading'),
  });

  /**
   * The badge of the figure, of a public repository alone, but not on its Highlights: where it is,
   * what it shows in words, and the code that shows it on another site, linked to the dashboard.
   */
  protected readonly badge = computed(() => {
    const [card, name] = [this.card(), this.name()];
    if (
      this.kind() !== 'repository' ||
      card === undefined ||
      typeof name !== 'string' ||
      this.highlights()
    ) {
      return undefined;
    }
    const path = `/-/badge${card}/${this.metric()}.svg${this.badgeQuery()}`;
    const alt = badgeAlt(this.metric(), name);
    const [src, href] = [`${this.origin()}${path}`, `${this.origin()}${card}`];
    const code =
      this.format() === 'markdown'
        ? `[![${markdown(alt)}](${src})](${href})`
        : `<a href="${html(href)}"><img src="${html(src)}" alt="${html(alt)}"></a>`;
    return { src: path, alt, code };
  });

  /** Where the card is, as an SVG and as a PNG, in the theme and the layout. */
  protected readonly urls = computed(() => {
    const path = this.cardPath();
    if (path === undefined) {
      return undefined;
    }
    const svg = `/-/card${path}?${this.themeQuery()}${this.layoutQuery()}`;
    return { svg, png: `${svg}&format=png` };
  });

  /**
   * The kinds of code offered for the card: HTML that follows the reader's system only in a theme
   * of BuhTig's, which has a light and a dark version.
   */
  protected readonly cardFormats = computed(() =>
    this.theme() === 'custom'
      ? this.allCardFormats.filter((option) => option.format !== 'picture')
      : this.allCardFormats,
  );

  /** The kind of code offered for the card: the one chosen, or HTML if that is not offered. */
  protected readonly offeredFormat = computed<CardFormat>(() => {
    const format = this.cardFormat();
    return this.cardFormats().some((option) => option.format === format) ? format : 'html';
  });

  /**
   * The code that shows the card on another site, linked to the dashboard, in the layout and, but
   * for the code that follows the reader's system, in the theme and the mode; or `undefined` if
   * there is no card to show there, as of Highlights, a milestone or an archetype, whose card the
   * server soon no longer has.
   */
  protected readonly cardCode = computed(() => {
    const card = this.card();
    if (
      card === undefined ||
      !this.embeds ||
      this.highlights() ||
      this.offered() === 'milestone' ||
      this.offered() === 'archetype'
    ) {
      return undefined;
    }
    const theme = this.theme();
    // The light theme is the card's own, which its URL need not ask for.
    const colors = (mode: Mode) =>
      theme === 'custom'
        ? colorQuery(this.ownColors())
        : themeName(theme, mode) === 'light'
          ? ''
          : `theme=${themeName(theme, mode)}`;
    const src = (mode: Mode) =>
      `${this.origin()}/-/card${card}${query([
        colors(mode),
        this.offeredLayout() === 'compact' ? 'layout=compact' : '',
      ])}`;
    const [alt, href] = [this.alt(), `${this.origin()}${card}`];
    switch (this.offeredFormat()) {
      case 'markdown':
        return `[![${markdown(alt)}](${src(this.mode())})](${href})`;
      case 'html':
        return `<a href="${html(href)}"><img src="${html(src(this.mode()))}" alt="${html(alt)}"></a>`;
      case 'picture':
        return (
          `<a href="${html(href)}"><picture>` +
          `<source media="(prefers-color-scheme: dark)" srcset="${html(src('dark'))}">` +
          `<img src="${html(src('light'))}" alt="${html(alt)}"></picture></a>`
        );
    }
  });

  /** Whether the browser can copy an image (FR-SHARE-06). */
  protected readonly canCopyImage =
    typeof ClipboardItem === 'function' && typeof navigator.clipboard?.write === 'function';

  /**
   * The line posted with the link (FR-SHARE-18), which tells of the card offered: of a comparison,
   * a line that calls neither side better (FR-COMP-06), of a milestone's card, the milestone as
   * the dashboard calls it out, of an archetype's, the archetype and its figure (FR-SHARE-20), and
   * else the dashboard's own. `undefined` without a card, as of a
   * private resource, which nothing may tell of but its link.
   */
  protected readonly postLine = computed(() => {
    const [card, name] = [this.card(), this.name()];
    if (card === undefined) {
      return undefined;
    }
    if (typeof name !== 'string') {
      return comparisonLine(this.kind(), name[0], name[1]);
    }
    const milestone = this.milestone();
    if (milestone !== undefined && this.offered() === 'milestone') {
      return milestoneLine(name, milestoneText(milestone, this.clock.now()));
    }
    const archetype = this.archetype();
    if (archetype !== undefined && this.offered() === 'archetype') {
      return archetypePostLine(name, archetype);
    }
    return this.line() ?? plainLine(name);
  });

  /** The line and the link, as Copy text copies them. */
  protected readonly post = computed(() => {
    const line = this.postLine();
    return line === undefined ? undefined : postText(line, this.link());
  });

  /** The links to post the line and the link on X, Bluesky and LinkedIn. */
  protected readonly sites = computed(() => {
    const line = this.postLine();
    return line === undefined ? [] : postLinks(line, this.link());
  });

  /** Whether the browser has a system share sheet (FR-SHARE-18). */
  protected readonly canShareSheet = typeof navigator.share === 'function';

  /** The card as a PNG for the share sheet, once fetched, if the browser shares files. */
  private readonly sheetFile = signal<File | undefined>(undefined);

  /** The format the browser records the card's video in, if it records any (FR-SHARE-21). */
  protected readonly video = videoFormat();

  /** Whether the browser can draw the card's frames, as its GIF needs (FR-SHARE-21). */
  protected readonly canDraw = canDraw();

  /**
   * Whether the card offered comes as a video and a GIF (FR-SHARE-21): the summary card, or on
   * Highlights theirs, but not a milestone's, an archetype's or a comparison's, which have no
   * entrance, nor any where the instance keeps still (FR-ANIM-10).
   */
  protected readonly animatable = computed(
    () => this.motion.allowed && !this.compared() && this.offered() === 'dashboard',
  );

  /** What is being made of the card, if anything, and how to stop it. */
  protected readonly making = signal<Making | undefined>(undefined);
  private stopMaking?: AbortController;

  /** Whether the card's video plays in its place as it records, as it does where motion is. */
  protected readonly recording = signal(false);

  /** The canvas that the video records, in the card's place. */
  private readonly recordingCanvas = viewChild<ElementRef<HTMLCanvasElement>>('recorder');

  /** What the browser was given to save, until it has saved it. */
  private readonly saved = new Set<string>();

  protected readonly themes: { theme: Theme; label: string }[] = [
    ...STYLES.map((style) => ({ theme: style, label: THEMES[style] })),
    { theme: 'custom', label: THEMES.custom },
  ];

  private readonly allChoices: { chosen: Chosen; label: string }[] = [
    { chosen: 'dashboard', label: DASHBOARD_CARD },
    { chosen: 'milestone', label: MILESTONE_CARD },
    { chosen: 'archetype', label: ARCHETYPE_CARD },
  ];

  protected readonly modes: { mode: Mode; label: string }[] = [
    { mode: 'light', label: LIGHT },
    { mode: 'dark', label: DARK },
  ];

  private readonly allCardFormats: { format: CardFormat; label: string }[] = [
    { format: 'markdown', label: MARKDOWN },
    { format: 'html', label: HTML },
    { format: 'picture', label: BOTH_THEMES },
  ];

  protected readonly metrics: { metric: Metric; label: string }[] = [
    { metric: 'stars', label: STARS },
    { metric: 'commits', label: COMMITS },
    { metric: 'release', label: RELEASE },
    { metric: 'pulls', label: PULLS },
    { metric: 'heartbeat', label: HEARTBEAT },
  ];

  protected readonly formats: { format: CodeFormat; label: string }[] = [
    { format: 'markdown', label: MARKDOWN },
    { format: 'html', label: HTML },
  ];

  constructor() {
    inject(Commands).offer(
      computed((): Command[] =>
        this.page() !== undefined
          ? []
          : [
              {
                id: 'copy-link',
                label: COPY_LINK,
                group: this.compared() ? 'comparison' : 'dashboard',
                icon: 'link',
                keywords: ['share', 'url'],
                run: () => this.copyLink(this.currentLink()),
              },
            ],
      ),
    );

    // Some browsers open the share sheet only straight from a click, not once a fetch after it
    // has ended, so the card's PNG is fetched ahead: once the card shows, and anew a moment after
    // its look last changed, so that trying themes does not draw a PNG of each.
    effect((onCleanup) => {
      const urls = this.urls();
      const shown = this.open() && this.state() === 'shown';
      this.sheetFile.set(undefined);
      if (!this.canShareSheet || !shown || urls === undefined) {
        return;
      }
      const name = this.file('png');
      const abort = new AbortController();
      const timer = setTimeout(() => {
        fetch(urls.png, { signal: abort.signal })
          .then((response) => {
            if (!response.ok) {
              throw new Error(`${response.status}`);
            }
            return response.blob();
          })
          .then((blob) => {
            const file = new File([blob], name, { type: 'image/png' });
            if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
              this.sheetFile.set(file);
            }
          })
          // The sheet then shares the line and the link alone.
          .catch(() => undefined);
      }, SHEET_FILE_DELAY_MS);
      onCleanup(() => {
        clearTimeout(timer);
        abort.abort();
      });
    });

    // A video or a GIF being made stops once the card's look changes, or the dialog closes.
    effect((onCleanup) => {
      this.urls();
      this.open();
      onCleanup(() => this.stopMaking?.abort());
    });
    inject(DestroyRef).onDestroy(() => {
      this.stopMaking?.abort();
      this.saved.forEach((url) => URL.revokeObjectURL(url));
    });
  }

  /**
   * Where the card's SVG is, to make a video or a GIF of, and how it comes in: the summary card
   * as with `?animate=1` (FR-SHARE-11), Highlights' still, one figure at a time.
   */
  private animatedSource(): { url: string; kind: 'summary' | 'highlights' } | undefined {
    const urls = this.urls();
    if (urls === undefined || !this.animatable()) {
      return undefined;
    }
    return this.highlights()
      ? { url: urls.svg, kind: 'highlights' }
      : { url: `${urls.svg}&animate=1`, kind: 'summary' };
  }

  /** Makes a GIF of the card coming in, off screen, and saves it (FR-SHARE-21). */
  protected async makeGif(): Promise<void> {
    const source = this.animatedSource();
    if (source === undefined || this.making() !== undefined) {
      return;
    }
    const name = this.file('gif');
    const stop = this.begin('gif');
    try {
      const animated = await this.animatedCode();
      const gif = await animated.makeGif(source.url, source.kind, stop.signal, this.document);
      stop.signal.throwIfAborted();
      this.save(gif, name);
    } catch (error) {
      this.failed(stop, error, GIF_FAILED);
    } finally {
      this.end(stop);
    }
  }

  /**
   * Records a video of the card coming in, in `format`, and saves it (FR-SHARE-21). Where motion
   * is welcome, it plays in the card's place as it records; else out of sight (FR-ANIM-10).
   */
  protected async makeVideo(format: VideoFormat): Promise<void> {
    const source = this.animatedSource();
    const canvas = this.recordingCanvas()?.nativeElement;
    if (source === undefined || canvas === undefined || this.making() !== undefined) {
      return;
    }
    const name = this.file(format.extension);
    const stop = this.begin('video');
    try {
      const animated = await this.animatedCode();
      this.recording.set(this.motion.full());
      const video = await animated.recordVideo(
        source.url,
        source.kind,
        canvas,
        format,
        stop.signal,
      );
      stop.signal.throwIfAborted();
      this.save(video, name);
    } catch (error) {
      this.failed(stop, error, VIDEO_FAILED);
    } finally {
      this.end(stop);
    }
  }

  private begin(making: Making): AbortController {
    const stop = new AbortController();
    this.stopMaking = stop;
    this.making.set(making);
    return stop;
  }

  private end(stop: AbortController): void {
    if (this.stopMaking === stop) {
      this.stopMaking = undefined;
      this.making.set(undefined);
      this.recording.set(false);
    }
  }

  /** The code that makes videos and GIFs, which loads only now, or an error that says so. */
  private async animatedCode() {
    try {
      return await this.loadAnimated();
    } catch {
      throw new Unloaded();
    }
  }

  /** Says why what was being made was not, unless it was stopped on purpose. */
  private failed(stop: AbortController, error: unknown, message: string): void {
    if (stop.signal.aborted) {
      return;
    }
    if (error instanceof Unloaded) {
      this.toasts.show(ANIMATED_UNAVAILABLE, 'alert');
    } else if (error instanceof Error && error.name === 'PageHidden') {
      this.toasts.show(VIDEO_STOPPED, 'alert');
    } else {
      this.toasts.show(message, 'alert');
    }
  }

  /** Gives `blob` to the browser to save as `name`, as a fingerprint's PNG is (FR-FING-06). */
  private save(blob: Blob, name: string): void {
    const url = URL.createObjectURL(blob);
    this.saved.add(url);
    const link = this.document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => {
      URL.revokeObjectURL(url);
      this.saved.delete(url);
    }, KEEP_MS);
  }

  /** Opens the dialog, which asks for the card and the badge anew. */
  protected show(): void {
    this.link.set(this.currentLink());
    this.origin.set(this.document.location.origin);
    this.state.set('loading');
    this.badgeState.set('loading');
    this.open.set(true);
    this.opened.emit();
  }

  /**
   * The name a downloaded card is saved under, after its theme, such as `owner-repo-dark.png`,
   * `owner-repo-compact-contrast-dark.png` if compact, `owner-repo-custom.png` in the user's own
   * colors, `owner-repo-highlights-portrait-light.png` of Highlights in portrait,
   * `owner-repo-milestone-light.png` of a milestone, `owner-repo-archetype-portrait-light.png` of
   * an archetype in portrait, or `owner-repo-vs-other-repo-light.png` of a comparison; and so
   * of its video, as `owner-repo-dark.mp4`, and its GIF (FR-SHARE-21).
   */
  protected file(extension: 'png' | 'svg' | 'gif' | 'mp4' | 'webm'): string {
    const layout = this.offeredLayout() === 'large' ? '' : `-${this.offeredLayout()}`;
    const theme = this.theme();
    const named = theme === 'custom' ? theme : themeName(theme, this.mode());
    const name = this.name();
    const saved = typeof name === 'string' ? name : `${name[0]}-vs-${name[1]}`;
    const highlights = this.highlights() && !this.compared() ? '-highlights' : '';
    const other = this.offered() === 'dashboard' ? '' : `-${this.offered()}`;
    return `${saved.replaceAll('/', '-')}${highlights}${other}${layout}-${named}.${extension}`;
  }

  /** What a card's URL adds to choose the layout: nothing for the large card. */
  private layoutQuery(): string {
    const layout = this.offeredLayout();
    return layout === 'large' ? '' : `&layout=${layout}`;
  }

  protected select(event: FocusEvent): void {
    (event.target as HTMLInputElement).select();
  }

  /**
   * The page's own URL, as the address bar has it, with the query of the view that the tab shows,
   * if it keeps one, and nothing else; or the URL of the page it shares, if not the one shown.
   */
  private currentLink(): string {
    const { origin, pathname } = this.document.location;
    const page = this.page();
    if (page !== undefined) {
      return `${origin}${page}`;
    }
    return `${origin}${pathname}${this.tabView?.query() ?? ''}`;
  }

  protected copyLink(link = this.link()): void {
    const clipboard = navigator.clipboard;
    const copied = clipboard ? clipboard.writeText(link) : Promise.reject();
    copied.then(
      () => this.toasts.show(LINK_COPIED, 'link'),
      () => this.toasts.show(LINK_COPY_FAILED, 'alert'),
    );
  }

  protected copyText(text: string): void {
    const clipboard = navigator.clipboard;
    const copied = clipboard ? clipboard.writeText(text) : Promise.reject();
    copied.then(
      () => this.toasts.show(TEXT_COPIED),
      () => this.toasts.show(TEXT_COPY_FAILED, 'alert'),
    );
  }

  /**
   * Opens the system's share sheet with the line, the link and, once fetched, the card as a PNG,
   * for the user to post with the app they choose (FR-SHARE-18).
   */
  protected shareSheet(): void {
    const line = this.postLine();
    if (line === undefined) {
      return;
    }
    const file = this.sheetFile();
    const data: ShareData = { text: line, url: this.link() };
    if (file !== undefined) {
      data.files = [file];
    }
    navigator.share(data).catch((error: unknown) => {
      // The user closed the sheet without sharing, which needs no word.
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        this.toasts.show(SHARE_SHEET_FAILED, 'alert');
      }
    });
  }

  protected copyCode(code: string): void {
    const clipboard = navigator.clipboard;
    const copied = clipboard ? clipboard.writeText(code) : Promise.reject();
    copied.then(
      () => this.toasts.show(CODE_COPIED),
      () => this.toasts.show(CODE_COPY_FAILED, 'alert'),
    );
  }

  /**
   * Copies the card as a PNG. The image is fetched as the clipboard is written, so that the
   * browser still counts the click as what asked for it.
   */
  protected copyImage(url: string): void {
    const png = fetch(url).then((response) => {
      if (!response.ok) {
        throw new Error(`${response.status}`);
      }
      return response.blob();
    });
    navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]).then(
      () => this.toasts.show(CARD_COPIED),
      () => this.toasts.show(CARD_COPY_FAILED, 'alert'),
    );
  }

  private preferred(): Mode {
    const view = this.document.defaultView;
    // Not every environment has `matchMedia`; the tests' jsdom has none.
    return typeof view?.matchMedia === 'function' &&
      view.matchMedia('(prefers-color-scheme: dark)').matches
      ? 'dark'
      : 'light';
  }

  protected readonly SHARE = SHARE;
  protected readonly LINK = LINK;
  protected readonly COPY_LINK = COPY_LINK;
  protected readonly POST = POST;
  protected readonly COPY_TEXT = COPY_TEXT;
  protected readonly SHARE_SHEET = SHARE_SHEET;
  protected readonly CARD = CARD;
  protected readonly CARD_THEME = CARD_THEME;
  protected readonly CARD_MODE = CARD_MODE;
  protected readonly CARD_LAYOUT = CARD_LAYOUT;
  protected readonly CARD_CHOICE = CARD_CHOICE;
  protected readonly CARD_CODE_FORMAT = CARD_CODE_FORMAT;
  protected readonly COPY_IMAGE = COPY_IMAGE;
  protected readonly DOWNLOAD_PNG = DOWNLOAD_PNG;
  protected readonly DOWNLOAD_SVG = DOWNLOAD_SVG;
  protected readonly DOWNLOAD_GIF = DOWNLOAD_GIF;
  protected readonly MAKING_GIF = MAKING_GIF;
  protected readonly RECORDING_VIDEO = RECORDING_VIDEO;
  protected readonly downloadVideo = downloadVideo;
  protected readonly BADGE = BADGE;
  protected readonly BADGE_FIGURE = BADGE_FIGURE;
  protected readonly BADGE_IN_THEME = BADGE_IN_THEME;
  protected readonly NO_BADGE = NO_BADGE;
  protected readonly EMBED_CODE = EMBED_CODE;
  protected readonly CODE_FORMAT = CODE_FORMAT;
  protected readonly COPY_CODE = COPY_CODE;
  protected readonly DONE = DONE;
}

/** That the code that makes videos and GIFs could not load, as after a new release. */
class Unloaded extends Error {
  override readonly name = 'Unloaded';
}

/** A URL's query of the `parameters` that are not empty, such as `?a=1&b=2`, or nothing. */
function query(parameters: string[]): string {
  const chosen = parameters.filter((parameter) => parameter !== '');
  return chosen.length === 0 ? '' : `?${chosen.join('&')}`;
}

/** `text` as Markdown shows it, in a link's or an image's text. */
function markdown(text: string): string {
  return text.replace(/[\\[\]]/g, '\\$&');
}

/** `text` as an HTML attribute's value, in double quotes. */
function html(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}
