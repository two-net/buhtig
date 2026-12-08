import {
  Component,
  DOCUMENT,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import {
  COPY_IMAGE,
  COPY_LINK,
  DONE,
  DOWNLOAD_PNG,
  LINK,
  LINK_COPIED,
  LINK_COPY_FAILED,
  SHARE,
} from '../dashboard/messages';
import { Dialog } from '../dialog/dialog';
import { Clock } from '../format/clock';
import { exactDay } from '../format/format';
import { Icon, IconName } from '../icon/icon';
import { Toasts } from '../toast/toasts';
import {
  ALT_TEXT,
  ALT_TEXT_COPIED,
  ALT_TEXT_COPY_FAILED,
  COPY_ALT_TEXT,
  IMAGE,
  IMAGE_COPIED,
  IMAGE_COPY_FAILED,
  IMAGE_FAILED,
  IMAGE_NOTE,
  LINK_NOTE,
  pictureAlt,
  shareLinesHeading,
} from './messages';
import { HEIGHT, Picture, WIDTH, draw } from './picture';
import { TONE_PARAMETER, Tone } from './tone';

let count = 0;

/** Where the dialog was opened: the Overview's address. */
interface Place {
  origin: string;
  host: string;
  pathname: string;
}

/**
 * Share in the box of Roast or toast (FR-ROAST-07): a dialog to copy a link that opens the
 * Overview with the box in the tone shown (FR-ROAST-08), and an image of the lines shown, drawn
 * in the browser, to copy or download as PNG, with its alt text to copy too (FR-ROAST-09). Nothing
 * of it reaches BuhTig's server: sharing them is the user's alone to do.
 *
 * The image shows in the dialog as the canvas it is drawn on, as the page may show no image from
 * an address of the browser's own making (NFR-SEC-06).
 */
@Component({
  selector: 'app-roast-share',
  imports: [Dialog, Icon],
  template: `
    <button type="button" class="btn ghost sm" aria-haspopup="dialog" (click)="show()">
      <app-icon name="share" />{{ SHARE }}
    </button>
    @if (open()) {
      <app-dialog [heading]="heading()" (closed)="close()">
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
            <button
              type="button"
              class="btn sm"
              (click)="copyText(link(), LINK_COPIED, LINK_COPY_FAILED, 'link')"
            >
              <app-icon name="copy" />{{ COPY_LINK }}
            </button>
          </div>
          <p class="roast-note">{{ LINK_NOTE }}</p>
          <div class="share-head">
            <span class="share-label" [id]="id + '-image'">{{ IMAGE }}</span>
          </div>
          @if (state() === 'failed') {
            <p class="share-none">{{ IMAGE_FAILED }}</p>
          }
          <div
            class="share-card roast-picture"
            [class.skel]="state() === 'drawing'"
            [hidden]="state() === 'failed'"
          >
            <canvas
              #canvas
              [attr.width]="WIDTH"
              [attr.height]="HEIGHT"
              role="img"
              [attr.aria-label]="alt()"
            ></canvas>
          </div>
          @if (state() === 'drawn') {
            <div class="share-acts" role="group" [attr.aria-labelledby]="id + '-image'">
              @if (canCopyImage) {
                <button type="button" class="btn sm" (click)="copyImage()">
                  <app-icon name="copy" />{{ COPY_IMAGE }}
                </button>
              }
              <a class="btn sm" [href]="url()" [attr.download]="file()">
                <app-icon name="download" />{{ DOWNLOAD_PNG }}
              </a>
            </div>
          }
          @if (state() !== 'failed') {
            <p class="roast-note">{{ IMAGE_NOTE }}</p>
          }
          <label class="share-label roast-alt" [for]="id + '-alt'">{{ ALT_TEXT }}</label>
          <div class="share-link">
            <input
              class="input"
              readonly
              [id]="id + '-alt'"
              [value]="alt()"
              (focus)="select($event)"
            />
            <button
              type="button"
              class="btn sm"
              (click)="copyText(alt(), ALT_TEXT_COPIED, ALT_TEXT_COPY_FAILED, 'check')"
            >
              <app-icon name="copy" />{{ COPY_ALT_TEXT }}
            </button>
          </div>
        </div>
        <button actions type="button" class="btn" (click)="close()">{{ DONE }}</button>
      </app-dialog>
    }
  `,
  styles: ':host { display: contents; }',
})
export class RoastShare {
  private readonly document = inject(DOCUMENT);
  private readonly toasts = inject(Toasts);
  private readonly clock = inject(Clock);

  /** The resource's name, as GitHub spells it, such as `owner/repo`. */
  readonly name = input.required<string>();
  /** The tone shown. */
  readonly tone = input.required<Tone>();
  /** The lines shown. */
  readonly lines = input.required<string[]>();

  protected readonly id = `roast-share-${count++}`;
  protected readonly open = signal(false);

  /** Where the dialog was opened, and on what day, which the link and the image tell. */
  private readonly place = signal<Place>({ origin: '', host: '', pathname: '' });
  private readonly day = signal('');

  protected readonly heading = computed(() => shareLinesHeading(this.name()));

  /** The link to the Overview, with the tone shown (FR-ROAST-08), and nothing else. */
  protected readonly link = computed(() => {
    const { origin, pathname } = this.place();
    return `${origin}${pathname}?${TONE_PARAMETER}=${this.tone()}`;
  });

  protected readonly picture = computed((): Picture => ({
    name: this.name(),
    tone: this.tone(),
    lines: this.lines(),
    day: this.day(),
    address: `${this.place().host}${this.place().pathname}`,
  }));

  protected readonly alt = computed(() => pictureAlt(this.picture()));

  private readonly canvas = viewChild<ElementRef<HTMLCanvasElement>>('canvas');

  /** Whether the image is being drawn, has been, or cannot be in this browser. */
  protected readonly state = signal<'drawing' | 'drawn' | 'failed'>('drawing');

  /** The image as drawn, and an address of the browser's own to download it from. */
  private blob: Blob | undefined;
  protected readonly url = signal<string | undefined>(undefined);

  /** Whether the browser can copy an image, as for a summary card (FR-SHARE-06). */
  protected readonly canCopyImage =
    typeof ClipboardItem === 'function' && typeof navigator.clipboard?.write === 'function';

  constructor() {
    // The image is drawn as the dialog opens, and anew if the tone or the lines change.
    effect((onCleanup) => {
      const canvas = this.canvas()?.nativeElement;
      const picture = this.picture();
      if (canvas === undefined) {
        return;
      }
      let current = true;
      onCleanup(() => (current = false));
      this.state.set('drawing');
      draw(canvas, picture).then(
        (blob) => {
          if (current) {
            this.keep(blob);
            this.state.set('drawn');
          }
        },
        () => {
          if (current) {
            this.keep(undefined);
            this.state.set('failed');
          }
        },
      );
    });
    inject(DestroyRef).onDestroy(() => this.keep(undefined));
  }

  /** Opens the dialog, as of the page's address and the day now. */
  protected show(): void {
    const { origin, host, pathname } = this.document.location;
    this.place.set({ origin, host, pathname });
    this.day.set(exactDay(new Date(this.clock.now())));
    this.state.set('drawing');
    this.open.set(true);
  }

  protected close(): void {
    this.open.set(false);
    this.keep(undefined);
  }

  /** The name a downloaded image is saved under, such as `owner-repo-toast.png`. */
  protected file(): string {
    return `${this.name().replaceAll('/', '-')}-${this.tone()}.png`;
  }

  protected select(event: FocusEvent): void {
    (event.target as HTMLInputElement).select();
  }

  protected copyText(text: string, copied: string, failed: string, icon: IconName): void {
    const clipboard = navigator.clipboard;
    const written = clipboard ? clipboard.writeText(text) : Promise.reject();
    written.then(
      () => this.toasts.show(copied, icon),
      () => this.toasts.show(failed, 'alert'),
    );
  }

  protected copyImage(): void {
    const blob = this.blob;
    if (blob === undefined) {
      return;
    }
    navigator.clipboard.write([new ClipboardItem({ [blob.type || 'image/png']: blob })]).then(
      () => this.toasts.show(IMAGE_COPIED),
      () => this.toasts.show(IMAGE_COPY_FAILED, 'alert'),
    );
  }

  /** Keeps `blob` as the image drawn, with an address to download it from, or forgets it. */
  private keep(blob: Blob | undefined): void {
    const url = this.url();
    if (url !== undefined) {
      URL.revokeObjectURL(url);
    }
    this.blob = blob;
    this.url.set(blob === undefined ? undefined : URL.createObjectURL(blob));
  }

  protected readonly SHARE = SHARE;
  protected readonly LINK = LINK;
  protected readonly COPY_LINK = COPY_LINK;
  protected readonly LINK_COPIED = LINK_COPIED;
  protected readonly LINK_COPY_FAILED = LINK_COPY_FAILED;
  protected readonly LINK_NOTE = LINK_NOTE;
  protected readonly IMAGE = IMAGE;
  protected readonly IMAGE_NOTE = IMAGE_NOTE;
  protected readonly IMAGE_FAILED = IMAGE_FAILED;
  protected readonly COPY_IMAGE = COPY_IMAGE;
  protected readonly DOWNLOAD_PNG = DOWNLOAD_PNG;
  protected readonly ALT_TEXT = ALT_TEXT;
  protected readonly COPY_ALT_TEXT = COPY_ALT_TEXT;
  protected readonly ALT_TEXT_COPIED = ALT_TEXT_COPIED;
  protected readonly ALT_TEXT_COPY_FAILED = ALT_TEXT_COPY_FAILED;
  protected readonly DONE = DONE;
  protected readonly WIDTH = WIDTH;
  protected readonly HEIGHT = HEIGHT;
}
