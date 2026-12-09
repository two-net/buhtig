import { Component, DOCUMENT, computed, inject, input, linkedSignal, signal } from '@angular/core';
import {
  COPY_LINK,
  COPY_TEXT,
  DOWNLOAD_PNG,
  DOWNLOAD_SVG,
  LINK_COPIED,
  LINK_COPY_FAILED,
  POST,
  TEXT_COPIED,
  TEXT_COPY_FAILED,
} from '../dashboard/messages';
import { postLinks, postText } from '../dashboard/post';
import { Icon } from '../icon/icon';
import { Toasts } from '../toast/toasts';
import { OwnProfile, ProfileClient, Publication, cardUrl } from './client';
import {
  CARD_HELP,
  CARD_MISSING,
  NO_PUBLISHING,
  PUBLIC_ONLY,
  PUBLISH,
  PUBLISHED,
  PUBLISHED_LINK,
  PUBLISH_FAILED,
  PUBLISH_HELP,
  UNPUBLISHED,
  UNPUBLISH_FAILED,
  UPDATED,
  UPDATE_NOW,
  YOUR_CARD,
  postLine,
  profileAlt,
  publicCardAlt,
  publishedSince,
} from './messages';

let count = 0;

/**
 * Publishing a profile (FR-PROF-09), on its user's own page: one switch, which says what is
 * shown, and to whom, before it is turned on. Once it is on, the link to the published profile, to
 * copy or post (FR-SHARE-18), since when it is published and as of when, and "Update now", which
 * publishes it again as it is read now. Turning it off takes the page away at once. Private
 * instances publish nothing, and say so.
 *
 * Its card shows as link previews of the published profile show it, of public work alone, to
 * download (FR-SHARE-23).
 */
@Component({
  selector: 'app-profile-publish',
  imports: [Icon],
  template: `
    <section class="w profile-publish" [attr.aria-labelledby]="id + '-heading'">
      <div class="w-head">
        <h2 [id]="id + '-heading'">{{ PUBLISH }}</h2>
      </div>
      <div class="w-body share">
        @if (!profile().publishing) {
          <p class="help">{{ NO_PUBLISHING }}</p>
        } @else {
          <div class="profile-switch">
            <button
              type="button"
              class="switch"
              role="switch"
              [id]="id + '-switch'"
              [attr.aria-checked]="published() !== null"
              [attr.aria-describedby]="id + '-help'"
              [disabled]="busy()"
              (click)="toggle()"
            >
              <span class="knob" aria-hidden="true"></span>
            </button>
            <label [for]="id + '-switch'">{{ PUBLISH }}</label>
          </div>
          <p class="help" [id]="id + '-help'">{{ PUBLISH_HELP }}</p>
          @if (profile().private) {
            <p class="help"><app-icon name="lock" />{{ PUBLIC_ONLY }}</p>
          }

          @if (published(); as published) {
            <label class="share-label" [for]="id + '-link'">{{ PUBLISHED_LINK }}</label>
            <div class="share-link">
              <input
                class="input"
                readonly
                [id]="id + '-link'"
                [value]="link(published)"
                (focus)="select($event)"
              />
              <button type="button" class="btn sm" (click)="copy(link(published), 'link')">
                <app-icon name="copy" />{{ COPY_LINK }}
              </button>
            </div>
            <p class="help">{{ since(published) }}</p>
            <label class="share-label" [for]="id + '-post'">{{ POST }}</label>
            <div class="share-link">
              <input
                class="input"
                readonly
                [id]="id + '-post'"
                [value]="post(published)"
                (focus)="select($event)"
              />
              <button type="button" class="btn sm" (click)="copy(post(published), 'text')">
                <app-icon name="copy" />{{ COPY_TEXT }}
              </button>
            </div>
            <div class="share-acts" role="group" [attr.aria-label]="POST">
              @for (site of sites(published); track site.site) {
                <a class="btn sm" [href]="site.href" target="_blank" rel="noopener noreferrer">
                  <app-icon name="external" />{{ site.label }}
                </a>
              }
            </div>
            <div class="share-acts">
              <button type="button" class="btn sm" [disabled]="busy()" (click)="publish()">
                <app-icon name="refresh" />{{ UPDATE_NOW }}
              </button>
            </div>
          }
        }

        <h3 class="share-label">{{ YOUR_CARD }}</h3>
        <p class="help">{{ CARD_HELP }}</p>
        @if (card() === 'missing') {
          <p class="share-none">{{ CARD_MISSING }}</p>
        } @else {
          <div class="share-card" [class.skel]="card() === 'loading'">
            <img
              [src]="svg"
              [alt]="alt()"
              width="1200"
              height="630"
              (load)="card.set('shown')"
              (error)="card.set('missing')"
            />
          </div>
          @if (card() === 'shown') {
            <div class="share-acts" role="group" [attr.aria-label]="YOUR_CARD">
              <a class="btn sm" [href]="png" [attr.download]="file('png')">
                <app-icon name="download" />{{ DOWNLOAD_PNG }}
              </a>
              <a class="btn sm" [href]="svg" [attr.download]="file('svg')">
                <app-icon name="download" />{{ DOWNLOAD_SVG }}
              </a>
            </div>
          }
        }
      </div>
    </section>
  `,
})
export class ProfilePublish {
  private readonly client = inject(ProfileClient);
  private readonly toasts = inject(Toasts);
  private readonly document = inject(DOCUMENT);

  /** The profile, as read. */
  readonly profile = input.required<OwnProfile>();

  protected readonly id = `profile-publish-${count++}`;

  /** What is published, starting with what the server said, then as the user changes it. */
  protected readonly published = linkedSignal<Publication | null>(() => this.profile().published);

  /** Whether publishing, or its end, is on its way. */
  protected readonly busy = signal(false);

  protected readonly svg = cardUrl('light', 'svg');
  protected readonly png = cardUrl('light', 'png');

  /** Whether the card is on its way, shown, or failed. */
  protected readonly card = signal<'loading' | 'shown' | 'missing'>('loading');

  /**
   * The card's alternative text. The card is of public work alone (FR-PROF-07), so while the page
   * counts private work too, the text does not tell its figures, which are not the card's.
   */
  protected readonly alt = computed(() => {
    const profile = this.profile();
    return profile.private ? publicCardAlt(profile.year.login) : profileAlt(profile.year);
  });

  /** The name a downloaded card is saved under, such as `mona-profile.png`. */
  protected file(extension: string): string {
    return `${this.profile().year.login.toLowerCase()}-profile.${extension}`;
  }

  /** The link of the published profile, as anyone opens it. */
  protected link(published: Publication): string {
    return `${this.document.location.origin}${published.path}`;
  }

  protected post(published: Publication): string {
    return postText(postLine(this.profile().year), this.link(published));
  }

  protected sites(published: Publication) {
    return postLinks(postLine(this.profile().year), this.link(published));
  }

  protected since(published: Publication): string {
    return publishedSince(new Date(published.published_at), new Date(published.as_of));
  }

  /** Publishes the profile, or stops publishing it. */
  protected toggle(): void {
    if (this.published() === null) {
      this.publish();
    } else {
      this.unpublish();
    }
  }

  /** Publishes the profile as it is read now, or brings what is published up to date. */
  protected publish(): void {
    const again = this.published() !== null;
    this.busy.set(true);
    this.client.publish().subscribe({
      next: (published) => {
        this.busy.set(false);
        this.published.set(published);
        this.toasts.show(again ? UPDATED : PUBLISHED, 'link');
      },
      error: () => {
        this.busy.set(false);
        this.toasts.show(PUBLISH_FAILED, 'alert');
      },
    });
  }

  /** Stops publishing the profile, whose page is then not found. */
  private unpublish(): void {
    this.busy.set(true);
    this.client.unpublish().subscribe({
      next: () => {
        this.busy.set(false);
        this.published.set(null);
        this.toasts.show(UNPUBLISHED);
      },
      error: () => {
        this.busy.set(false);
        this.toasts.show(UNPUBLISH_FAILED, 'alert');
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

  protected readonly CARD_HELP = CARD_HELP;
  protected readonly CARD_MISSING = CARD_MISSING;
  protected readonly COPY_LINK = COPY_LINK;
  protected readonly COPY_TEXT = COPY_TEXT;
  protected readonly DOWNLOAD_PNG = DOWNLOAD_PNG;
  protected readonly DOWNLOAD_SVG = DOWNLOAD_SVG;
  protected readonly NO_PUBLISHING = NO_PUBLISHING;
  protected readonly POST = POST;
  protected readonly PUBLIC_ONLY = PUBLIC_ONLY;
  protected readonly PUBLISH = PUBLISH;
  protected readonly PUBLISHED_LINK = PUBLISHED_LINK;
  protected readonly PUBLISH_HELP = PUBLISH_HELP;
  protected readonly UPDATE_NOW = UPDATE_NOW;
  protected readonly YOUR_CARD = YOUR_CARD;
}
