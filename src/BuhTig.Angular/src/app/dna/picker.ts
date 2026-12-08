import { Component, DOCUMENT, computed, inject, input, linkedSignal, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { debounceTime, skip } from 'rxjs';
import { Mode, STYLES, Style, themeName } from '../dashboard/card-theme';
import {
  COPY_LINK,
  COPY_TEXT,
  DARK,
  DOWNLOAD_PNG,
  DOWNLOAD_SVG,
  LIGHT,
  LINK_COPIED,
  LINK_COPY_FAILED,
  POST,
  TEXT_COPIED,
  TEXT_COPY_FAILED,
  THEMES,
} from '../dashboard/messages';
import { postLinks, postText } from '../dashboard/post';
import { exactDay } from '../format/format';
import { Icon } from '../icon/icon';
import { Toasts } from '../toast/toasts';
import {
  Ask,
  DnaClient,
  FRAMES,
  Frame,
  Layout,
  Look,
  Reading,
  Shared,
  cardUrl,
  sharedPath,
} from './client';
import {
  CARD_HELP,
  CARD_LAYOUT,
  CARD_MISSING,
  CARD_MODE,
  CARD_THEME,
  FRAME,
  FRAMES as FRAME_NAMES,
  LAYOUTS,
  NO_SHARING,
  PRIVATE_WARNING,
  SHARED,
  SHARED_LINK,
  SHARED_PRIVATE,
  SHARE_AGAIN,
  SHARE_FAILED,
  SHARE_LINK,
  STOPPED,
  STOP_FAILED,
  STOP_SHARING,
  YOUR_CARD,
  dnaAlt,
  dnaPostLine,
  sharedSince,
} from './messages';

/** How long the preview waits for the choices to settle before it asks for the card again. */
export const PREVIEW_DELAY_MS = 250;

/** The style and mode of the theme called `theme`, as `themeName` names them. */
function styleOf(theme: string): { style: Style; mode: Mode } {
  const mode: Mode = theme === 'dark' || theme.endsWith('-dark') ? 'dark' : 'light';
  const style = theme.replace(/-?dark$|^light$/, '') || 'default';
  return {
    style: (STYLES as readonly string[]).includes(style) ? (style as Style) : 'default',
    mode,
  };
}

let count = 0;

/**
 * The card of a Developer DNA (FR-SHARE-22): in one of the frames of Table 4-12, one of BuhTig's
 * themes, light or dark, and large or as a trading card, which it shows as it is drawn, for the
 * user alone, a moment after their choices settle. They may download it, as a PNG or an SVG, or
 * share it at a link that lasts until they stop sharing it, which shows it as it is when they
 * share it, and which they may then copy, or post (FR-SHARE-18). Sharing again keeps the link.
 * Private instances share no card (FR-ACC-02).
 *
 * A shared card that counts private contributions says so, and so does this, before it is shared
 * (FR-DNA-04).
 */
@Component({
  selector: 'app-dna-picker',
  imports: [Icon],
  template: `
    <section class="w dna-card" [attr.aria-labelledby]="id + '-heading'">
      <div class="w-head">
        <h2 [id]="id + '-heading'">{{ YOUR_CARD }}</h2>
      </div>
      <div class="w-body share">
        <p class="help">{{ CARD_HELP }}</p>
        <div class="share-segs dna-choices">
          <div class="seg" role="radiogroup" [attr.aria-label]="FRAME">
            @for (option of FRAMES; track option) {
              <label>
                <input
                  type="radio"
                  [name]="id + '-frame'"
                  [value]="option"
                  [checked]="frame() === option"
                  (change)="frame.set(option)"
                />{{ FRAME_NAMES[option] }}
              </label>
            }
          </div>
          <div class="seg" role="radiogroup" [attr.aria-label]="CARD_LAYOUT">
            @for (option of LAYOUT_OPTIONS; track option) {
              <label>
                <input
                  type="radio"
                  [name]="id + '-layout'"
                  [value]="option"
                  [checked]="layout() === option"
                  (change)="layout.set(option)"
                />{{ LAYOUTS[option] }}
              </label>
            }
          </div>
          <div class="seg" role="radiogroup" [attr.aria-label]="CARD_THEME">
            @for (option of STYLES; track option) {
              <label>
                <input
                  type="radio"
                  [name]="id + '-style'"
                  [value]="option"
                  [checked]="style() === option"
                  (change)="style.set(option)"
                />{{ THEMES[option] }}
              </label>
            }
          </div>
          <div class="seg" role="radiogroup" [attr.aria-label]="CARD_MODE">
            @for (option of MODES; track option.mode) {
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
        </div>

        @if (state() === 'missing') {
          <p class="share-none">{{ CARD_MISSING }}</p>
        } @else {
          <div
            class="share-card dna-preview"
            [class.trading]="shown().layout === 'card'"
            [class.skel]="state() === 'loading'"
          >
            <img
              [src]="svg()"
              [alt]="alt()"
              [attr.width]="shown().layout === 'card' ? 750 : 1200"
              [attr.height]="shown().layout === 'card' ? 1050 : 630"
              (load)="state.set('shown')"
              (error)="state.set('missing')"
            />
          </div>
          @if (state() === 'shown') {
            <div class="share-acts" role="group" [attr.aria-labelledby]="id + '-heading'">
              <a class="btn sm" [href]="png()" [attr.download]="file('png')">
                <app-icon name="download" />{{ DOWNLOAD_PNG }}
              </a>
              <a class="btn sm" [href]="svg()" [attr.download]="file('svg')">
                <app-icon name="download" />{{ DOWNLOAD_SVG }}
              </a>
            </div>
          }
        }

        @if (!reading().sharing) {
          <p class="help">{{ NO_SHARING }}</p>
        } @else if (shared(); as shared) {
          <label class="share-label" [for]="id + '-link'">{{ SHARED_LINK }}</label>
          <div class="share-link">
            <input
              class="input"
              readonly
              [id]="id + '-link'"
              [value]="link(shared)"
              (focus)="select($event)"
            />
            <button type="button" class="btn sm" (click)="copy(link(shared), 'link')">
              <app-icon name="copy" />{{ COPY_LINK }}
            </button>
          </div>
          <p class="help">{{ since(shared) }}</p>
          @if (shared.private) {
            <p class="help dna-warn"><app-icon name="lock" />{{ SHARED_PRIVATE }}</p>
          }
          <label class="share-label" [for]="id + '-post'">{{ POST }}</label>
          <div class="share-link">
            <input
              class="input"
              readonly
              [id]="id + '-post'"
              [value]="post(shared)"
              (focus)="select($event)"
            />
            <button type="button" class="btn sm" (click)="copy(post(shared), 'text')">
              <app-icon name="copy" />{{ COPY_TEXT }}
            </button>
          </div>
          <div class="share-acts" role="group" [attr.aria-label]="POST">
            @for (site of sites(shared); track site.site) {
              <a class="btn sm" [href]="site.href" target="_blank" rel="noopener noreferrer">
                <app-icon name="external" />{{ site.label }}
              </a>
            }
          </div>
          <div class="share-acts">
            <button type="button" class="btn sm" [disabled]="busy()" (click)="share()">
              <app-icon name="refresh" />{{ SHARE_AGAIN }}
            </button>
            <button type="button" class="btn sm danger" [disabled]="busy()" (click)="stop()">
              <app-icon name="trash" />{{ STOP_SHARING }}
            </button>
          </div>
        } @else {
          @if (ask().private) {
            <p class="help dna-warn"><app-icon name="lock" />{{ PRIVATE_WARNING }}</p>
          }
          <div class="share-acts">
            <button type="button" class="btn sm primary" [disabled]="busy()" (click)="share()">
              <app-icon name="link" />{{ SHARE_LINK }}
            </button>
          </div>
        }
      </div>
    </section>
  `,
})
export class DnaPicker {
  private readonly client = inject(DnaClient);
  private readonly toasts = inject(Toasts);
  private readonly document = inject(DOCUMENT);

  /** The DNA, as read. */
  readonly reading = input.required<Reading>();
  /** What it was read as. */
  readonly ask = input.required<Ask>();

  protected readonly id = `dna-card-${count++}`;

  /** The card that the user shares, starting with what the server said, then as they change it. */
  protected readonly shared = linkedSignal<Shared | null>(() => this.reading().shared);

  /** The frame, theme and layout chosen, starting with those of the card shared, if any. */
  protected readonly frame = linkedSignal<Frame>(() => {
    const frame = this.reading().shared?.frame;
    return (FRAMES as readonly string[]).includes(frame ?? '') ? (frame as Frame) : 'classic';
  });
  protected readonly style = linkedSignal<Style>(
    () => styleOf(this.reading().shared?.theme ?? 'light').style,
  );
  protected readonly mode = linkedSignal<Mode>(
    () => styleOf(this.reading().shared?.theme ?? 'light').mode,
  );
  protected readonly layout = signal<Layout>('large');

  private readonly look = computed((): Look => ({
    frame: this.frame(),
    theme: themeName(this.style(), this.mode()),
    layout: this.layout(),
  }));

  /** The look once the choices have settled, after the first. */
  private readonly settled = toSignal(
    toObservable(this.look).pipe(skip(1), debounceTime(PREVIEW_DELAY_MS)),
  );

  /** The look as the preview shows it: the first, then each once the choices have settled. */
  protected readonly shown = linkedSignal<Look | undefined, Look>({
    source: this.settled,
    computation: (settled, previous) => settled ?? previous?.value ?? this.look(),
  });

  protected readonly svg = computed(() => cardUrl(this.ask(), this.shown(), 'svg'));
  protected readonly png = computed(() => cardUrl(this.ask(), this.shown(), 'png'));

  /** Whether the preview is on its way, shown, or failed, for each card asked for. */
  protected readonly state = linkedSignal<string, 'loading' | 'shown' | 'missing'>({
    source: this.svg,
    computation: () => 'loading',
  });

  protected readonly alt = computed(() =>
    dnaAlt(this.reading().login, this.reading().dna, this.reading().private),
  );

  /** Whether a share, or its end, is on its way. */
  protected readonly busy = signal(false);

  /** The name a downloaded card is saved under, such as `mona-dna-holo-dark.png`. */
  protected file(extension: string): string {
    const { frame, theme, layout } = this.shown();
    const name = `${this.reading().login}-dna-${frame}-${theme}${layout === 'card' ? '-card' : ''}`;
    return `${name.toLowerCase()}.${extension}`;
  }

  /** The link of `shared`, as anyone opens it. */
  protected link(shared: Shared): string {
    return `${this.document.location.origin}${sharedPath(shared.slug)}`;
  }

  /** The line and the link, as Copy text copies them. */
  protected post(shared: Shared): string {
    return postText(dnaPostLine(this.reading().dna), this.link(shared));
  }

  protected sites(shared: Shared) {
    return postLinks(dnaPostLine(this.reading().dna), this.link(shared));
  }

  protected since(shared: Shared): string {
    return sharedSince(exactDay(new Date(shared.updated_at)));
  }

  /** Shares the card as it looks, at the link shared before, if any. */
  protected share(): void {
    const { frame, theme } = this.look();
    this.busy.set(true);
    this.client.share(this.ask(), { frame, theme }).subscribe({
      next: (shared) => {
        this.busy.set(false);
        this.shared.set(shared);
        this.toasts.show(SHARED, 'link');
      },
      error: () => {
        this.busy.set(false);
        this.toasts.show(SHARE_FAILED, 'alert');
      },
    });
  }

  /** Stops sharing the card, whose link then leads nowhere. */
  protected stop(): void {
    this.busy.set(true);
    this.client.unshare().subscribe({
      next: () => {
        this.busy.set(false);
        this.shared.set(null);
        this.toasts.show(STOPPED);
      },
      error: () => {
        this.busy.set(false);
        this.toasts.show(STOP_FAILED, 'alert');
      },
    });
  }

  protected copy(text: string, what: 'link' | 'text'): void {
    const clipboard = navigator.clipboard;
    const copied = clipboard ? clipboard.writeText(text) : Promise.reject();
    copied.then(
      () => this.toasts.show(what === 'link' ? LINK_COPIED : TEXT_COPIED, 'link'),
      () => this.toasts.show(what === 'link' ? LINK_COPY_FAILED : TEXT_COPY_FAILED, 'alert'),
    );
  }

  protected select(event: FocusEvent): void {
    (event.target as HTMLInputElement).select();
  }

  protected readonly FRAMES = FRAMES;
  protected readonly FRAME_NAMES = FRAME_NAMES;
  protected readonly STYLES = STYLES;
  protected readonly THEMES = THEMES;
  protected readonly LAYOUTS = LAYOUTS;
  protected readonly LAYOUT_OPTIONS: Layout[] = ['large', 'card'];
  protected readonly MODES: { mode: Mode; label: string }[] = [
    { mode: 'light', label: LIGHT },
    { mode: 'dark', label: DARK },
  ];
  protected readonly YOUR_CARD = YOUR_CARD;
  protected readonly CARD_HELP = CARD_HELP;
  protected readonly FRAME = FRAME;
  protected readonly CARD_LAYOUT = CARD_LAYOUT;
  protected readonly CARD_THEME = CARD_THEME;
  protected readonly CARD_MODE = CARD_MODE;
  protected readonly CARD_MISSING = CARD_MISSING;
  protected readonly DOWNLOAD_PNG = DOWNLOAD_PNG;
  protected readonly DOWNLOAD_SVG = DOWNLOAD_SVG;
  protected readonly NO_SHARING = NO_SHARING;
  protected readonly SHARED_LINK = SHARED_LINK;
  protected readonly SHARED_PRIVATE = SHARED_PRIVATE;
  protected readonly PRIVATE_WARNING = PRIVATE_WARNING;
  protected readonly COPY_LINK = COPY_LINK;
  protected readonly COPY_TEXT = COPY_TEXT;
  protected readonly POST = POST;
  protected readonly SHARE_LINK = SHARE_LINK;
  protected readonly SHARE_AGAIN = SHARE_AGAIN;
  protected readonly STOP_SHARING = STOP_SHARING;
}
