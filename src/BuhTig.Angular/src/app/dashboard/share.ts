import { Component, DOCUMENT, computed, inject, input, linkedSignal, signal } from '@angular/core';
import { Dialog } from '../dialog/dialog';
import { Icon } from '../icon/icon';
import { Toasts } from '../toast/toasts';
import {
  CARD,
  CARD_COPIED,
  CARD_COPY_FAILED,
  CARD_THEME,
  COPY_IMAGE,
  COPY_LINK,
  DARK,
  DONE,
  DOWNLOAD_PNG,
  DOWNLOAD_SVG,
  LIGHT,
  LINK,
  LINK_COPIED,
  LINK_COPY_FAILED,
  NO_CARD,
  SHARE,
  cardAlt,
  shareHeading,
} from './messages';

export type Theme = 'light' | 'dark';

let count = 0;

/**
 * The button that shares a dashboard (FR-SHARE-06), and the dialog it opens: the link to the page,
 * to copy, and the dashboard's summary card, in the light or the dark theme, to copy or download
 * (FR-SHARE-01). The card is offered for a public resource alone, and only once the server has
 * one to show: it has none when the shared cache holds nothing fresh of the dashboard, as when a
 * token user's PAT fetched it, nor in private mode (FR-SHARE-03).
 */
@Component({
  selector: 'app-share',
  imports: [Dialog, Icon],
  template: `
    <button type="button" class="btn ghost sm" aria-haspopup="dialog" (click)="show()">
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
          @if (urls(); as urls) {
            <div class="share-head">
              <span class="share-label" [id]="id + '-card'">{{ CARD }}</span>
              <div class="seg" role="radiogroup" [attr.aria-label]="CARD_THEME">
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
            </div>
            @if (state() === 'missing') {
              <p class="share-none">{{ NO_CARD }}</p>
            } @else {
              <div class="share-card" [class.skel]="state() === 'loading'">
                <img
                  [src]="urls.svg"
                  [alt]="alt()"
                  width="1200"
                  height="630"
                  (load)="state.set('shown')"
                  (error)="state.set('missing')"
                />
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
                </div>
              }
            }
          }
        </div>
        <button actions type="button" class="btn" (click)="open.set(false)">{{ DONE }}</button>
      </app-dialog>
    }
  `,
  styles: ':host { display: contents; }',
})
export class Share {
  private readonly document = inject(DOCUMENT);
  private readonly toasts = inject(Toasts);

  /** What the dashboard is of, and its name as GitHub spells it, such as `owner/repo`. */
  readonly kind = input.required<'repository' | 'organization'>();
  readonly name = input.required<string>();
  /**
   * The path of the dashboard whose card to offer, such as `/owner/repo`, with the names as the
   * dashboard asked the server for them, which is where the card is; `undefined` if there is no
   * card to offer, as of a private repository.
   */
  readonly card = input<string | undefined>(undefined);

  protected readonly id = `share-${count++}`;
  protected readonly open = signal(false);

  /** The theme the card is shown and offered in: the operating system's, at first. */
  protected readonly theme = signal<Theme>(this.preferred());

  /** Whether the card in the theme has loaded, or is missing, which it is in either theme. */
  protected readonly state = linkedSignal<Theme, 'loading' | 'shown' | 'missing'>({
    source: this.theme,
    computation: (_, previous) => (previous?.value === 'missing' ? 'missing' : 'loading'),
  });

  protected readonly heading = computed(() => shareHeading(this.name()));
  protected readonly alt = computed(() => cardAlt(this.kind(), this.name()));

  /** The page's own URL, as the address bar had it when the dialog opened, bare. */
  protected readonly link = signal('');

  /** Where the card is, as an SVG and as a PNG, in the theme. */
  protected readonly urls = computed(() => {
    const card = this.card();
    if (card === undefined) {
      return undefined;
    }
    const theme = this.theme();
    return {
      svg: `/-/card${card}?theme=${theme}`,
      png: `/-/card${card}?theme=${theme}&format=png`,
    };
  });

  /** Whether the browser can copy an image (FR-SHARE-06). */
  protected readonly canCopyImage =
    typeof ClipboardItem === 'function' && typeof navigator.clipboard?.write === 'function';

  protected readonly themes: { theme: Theme; label: string }[] = [
    { theme: 'light', label: LIGHT },
    { theme: 'dark', label: DARK },
  ];

  /** Opens the dialog, which asks for the card anew. */
  protected show(): void {
    const { origin, pathname } = this.document.location;
    this.link.set(`${origin}${pathname}`);
    this.state.set('loading');
    this.open.set(true);
  }

  /** The name a downloaded card is saved under, such as `owner-repo-dark.png`. */
  protected file(extension: 'png' | 'svg'): string {
    return `${this.name().replace('/', '-')}-${this.theme()}.${extension}`;
  }

  protected select(event: FocusEvent): void {
    (event.target as HTMLInputElement).select();
  }

  protected copyLink(): void {
    const clipboard = navigator.clipboard;
    const copied = clipboard ? clipboard.writeText(this.link()) : Promise.reject();
    copied.then(
      () => this.toasts.show(LINK_COPIED, 'link'),
      () => this.toasts.show(LINK_COPY_FAILED, 'alert'),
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

  private preferred(): Theme {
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
  protected readonly CARD = CARD;
  protected readonly CARD_THEME = CARD_THEME;
  protected readonly COPY_IMAGE = COPY_IMAGE;
  protected readonly DOWNLOAD_PNG = DOWNLOAD_PNG;
  protected readonly DOWNLOAD_SVG = DOWNLOAD_SVG;
  protected readonly NO_CARD = NO_CARD;
  protected readonly DONE = DONE;
}
