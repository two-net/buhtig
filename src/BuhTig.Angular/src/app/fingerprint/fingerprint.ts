import {
  Component,
  DOCUMENT,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { RepositoryData } from '../dashboard/data';
import { SAMPLE_DATA, dashboardLinks } from '../dashboard/links';
import { DOWNLOAD_PNG, DOWNLOAD_SVG } from '../dashboard/messages';
import { Icon } from '../icon/icon';
import { FINGERPRINT, fingerprintOf } from '../messages';
import { pageFaces } from '../picture/canvas';
import { ALT_TEXT, ALT_TEXT_COPIED, ALT_TEXT_COPY_FAILED, COPY_ALT_TEXT } from '../roast/messages';
import { Toasts } from '../toast/toasts';
import { Failure } from '../widget/load';
import { FAILED, HELD, UNAVAILABLE } from '../widget/messages';
import { artScene, releaseWeeks, strandsFor } from './art';
import { Drawn, FingerprintParts, drawnOf, pageParts, retryFailed } from './figures';
import { Composition, SIZES, SizeId, compose, genomeScene } from './layouts';
import {
  DOWNLOAD,
  DRAWING,
  DRAWN_HERE,
  FOR_FUN_LABEL,
  GENOME,
  GENOME_NOTE,
  INTRO,
  KEY,
  KEY_HEADERS,
  LOADING_FIGURES,
  NO_DOWNLOADS,
  PREVIEW,
  PUBLIC_ONLY,
  SIZE,
  SIZE_NAMES,
  TOO_LARGE,
  altText,
  fileName,
  genomeAlt,
  keyRows,
  sizeLabel,
} from './messages';
import { PagePalette, TEXT_MEASURE } from './page';
import { draw } from './paint';
import { SceneView } from './scene-view';
import { toSvg } from './scene';

// A repository's fingerprint (§4.23), on a page of its dashboard, in a chunk of its own, which
// the dashboard loads once it opens, and the server ahead of need on its page (FR-FING-08).

/** What a failure of every part says (NFR-UX-06), as widgets say it. */
const FAILURES: Record<Failure, string> = {
  github: FAILED,
  held: HELD,
  unavailable: UNAVAILABLE,
};

/** How long a download's address lasts, once the browser has been given it. */
const KEEP_MS = 60_000;

/** The side of the picture on the page, in the picture's pixels. */
const ART_SIDE = 720;
/**
 * The genome's size on the page: as wide as it is shown, so that its words are drawn at about
 * 15 pixels, whatever the width, and as wide as a desktop shows it until it is measured.
 */
const GENOME_HEIGHT = 168;
const GENOME_WIDTH = 640;
const GENOME_NARROWEST = 240;
/** How tall a preview of a download may be, in CSS pixels. */
const PREVIEW_HEIGHT = 360;

/**
 * A repository's fingerprint, at `/{owner}/{repo}/fingerprint` (FR-FING-02): the picture, with its
 * figures in words as its text alternative (FR-FING-05); its genome (FR-FING-04); which figure
 * shaped which part (FR-FING-03); and downloads, in each size, as SVG and PNG, drawn in the
 * browser and sent to no one, but not of sample data (FR-FING-06). It reads what the dashboard
 * reads anyway, and the punch card, and waits until every part has loaded or failed, so that the
 * picture never changes as they come. A private repository has none (FR-FING-01).
 */
@Component({
  selector: 'app-repository-fingerprint',
  imports: [Icon, SceneView],
  styleUrl: './fingerprint.css',
  template: `
    <section class="fp" aria-labelledby="fp-heading">
      <div class="fp-intro">
        <h2 id="fp-heading">
          {{ FINGERPRINT }} <span class="label">{{ FOR_FUN_LABEL }}</span>
        </h2>
        <p class="muted">{{ INTRO }}</p>
      </div>
      @if (unshared()) {
        <p class="w-state">
          <app-icon name="lock" /><span>{{ PUBLIC_ONLY }}</span>
        </p>
      } @else {
        @let shown = drawn();
        @switch (shown.status) {
          @case ('loading') {
            <div class="fp-grid" aria-hidden="true">
              <span class="skel fp-skel"></span>
              <div>
                <span class="skel line"></span>
                <span class="skel line"></span>
                <span class="skel line"></span>
              </div>
            </div>
            <p class="sr" role="status">{{ LOADING_FIGURES }}</p>
          }
          @case ('failed') {
            <div class="w-state" role="alert">
              <app-icon name="alert" /><span>{{ FAILURES[shown.failure] }}</span>
              <button type="button" class="btn sm" (click)="retry()">
                <app-icon name="refresh" />Try again
              </button>
            </div>
          }
          @case ('ready') {
            <div class="fp-grid">
              <app-scene class="fp-picture" [scene]="art()!" [label]="alt()" />
              <div class="fp-side">
                <h3>{{ GENOME }}</h3>
                <p class="muted">{{ GENOME_NOTE }}</p>
                <app-scene
                  #genomeBox
                  class="fp-genome"
                  [scene]="genome()!"
                  [label]="genomeLabel()"
                />
                <h3>{{ KEY }}</h3>
                <div class="tbl-wrap fp-key">
                  <table class="tbl">
                    <thead>
                      <tr>
                        <th scope="col">{{ KEY_HEADERS[0] }}</th>
                        <th scope="col">{{ KEY_HEADERS[1] }}</th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (row of key(); track row.label) {
                        <tr>
                          <th scope="row">{{ row.label }}</th>
                          <td>{{ row.value }}</td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
            <section class="fp-download" aria-labelledby="fp-download">
              <h3 id="fp-download">{{ DOWNLOAD }}</h3>
              @if (downloads) {
                <fieldset class="fp-sizes">
                  <legend>{{ SIZE }}</legend>
                  @for (size of SIZES; track size.id) {
                    <label>
                      <input
                        type="radio"
                        name="fp-size"
                        [value]="size.id"
                        [checked]="size.id === chosen().id"
                        (change)="choose(size.id)"
                      />
                      {{ SIZE_NAMES[size.id] }}
                      <span class="muted">{{ sizeLabel(size.width, size.height) }}</span>
                    </label>
                  }
                </fieldset>
                <p class="share-label">{{ PREVIEW }}</p>
                <div class="fp-preview">
                  <app-scene [scene]="preview()!" [style.max-width.px]="previewWidth()" />
                </div>
                <div class="share-acts">
                  <button
                    type="button"
                    class="btn sm"
                    [disabled]="drawing()"
                    (click)="downloadPng()"
                  >
                    <app-icon name="download" />{{ drawing() ? DRAWING : DOWNLOAD_PNG }}
                  </button>
                  <button type="button" class="btn sm" (click)="downloadSvg()">
                    <app-icon name="download" />{{ DOWNLOAD_SVG }}
                  </button>
                </div>
                @if (failed() === chosen().id) {
                  <p class="fp-note" role="alert">{{ TOO_LARGE }}</p>
                }
                <p class="muted fp-note">{{ DRAWN_HERE }}</p>
              } @else {
                <p class="muted fp-note">{{ NO_DOWNLOADS }}</p>
              }
              <label class="share-label" for="fp-alt">{{ ALT_TEXT }}</label>
              <div class="share-link">
                <input
                  class="input"
                  id="fp-alt"
                  readonly
                  [value]="alt()"
                  (focus)="select($event)"
                />
                <button type="button" class="btn sm" (click)="copyAlt()">
                  <app-icon name="copy" />{{ COPY_ALT_TEXT }}
                </button>
              </div>
            </section>
          }
        }
      }
    </section>
  `,
})
export class RepositoryFingerprint {
  private readonly data = inject(RepositoryData);
  private readonly document = inject(DOCUMENT);
  private readonly toasts = inject(Toasts);
  private readonly measure = inject(TEXT_MEASURE);
  private readonly links = dashboardLinks();
  /** Whether it may be downloaded: not of sample data (FR-DEMO-05). */
  protected readonly downloads = !inject(SAMPLE_DATA);

  /**
   * The parts it reads, asked for once the repository is known to be public, so that nothing is
   * asked for of one that has no fingerprint (FR-FING-01).
   */
  private readonly parts = signal<FingerprintParts | undefined>(undefined);
  private readonly palette = inject(PagePalette).current;
  private readonly faces = pageFaces(getComputedStyle(this.document.documentElement));
  /** Counts BuhTig's display face in once loaded, so that names are fitted as they are drawn. */
  private readonly faceLoaded = signal(0);

  /** Whether the repository is one that has no fingerprint: one that is not public. */
  protected readonly unshared = computed(() => {
    const visibility = this.data.repository()?.visibility;
    return visibility !== undefined && visibility !== 'public';
  });
  protected readonly drawn = computed((): Drawn => {
    const parts = this.parts();
    return parts === undefined ? { status: 'loading' } : drawnOf(this.data.repository(), parts);
  });
  private readonly figures = computed(() => {
    const drawn = this.drawn();
    return drawn.status === 'ready' ? drawn.figures : undefined;
  });
  private readonly strands = computed(() => strandsFor(this.figures()?.contributors));
  private readonly dots = computed(() => {
    const figures = this.figures();
    return figures === undefined ? 0 : releaseWeeks(figures).length;
  });

  protected readonly alt = computed(() => {
    const figures = this.figures();
    return figures === undefined
      ? ''
      : altText(this.data.name(), figures, this.strands(), this.dots());
  });
  protected readonly genomeLabel = computed(() => {
    const figures = this.figures();
    return figures === undefined ? '' : genomeAlt(this.data.name(), figures);
  });
  protected readonly key = computed(() => {
    const figures = this.figures();
    return figures === undefined ? [] : keyRows(figures, this.strands(), this.dots());
  });

  private readonly composition = computed((): Composition | undefined => {
    const figures = this.figures();
    this.faceLoaded();
    if (figures === undefined) {
      return undefined;
    }
    const name = this.data.name();
    return {
      figures,
      name,
      address: `${this.document.location.host}${this.links.repository(name, 'fingerprint')}`,
      palette: this.palette(),
      faces: this.faces,
      measure: this.measure,
      key: keyRows(figures, this.strands(), this.dots()),
    };
  });
  protected readonly art = computed(() => {
    const figures = this.figures();
    return figures === undefined ? undefined : artScene(figures, this.palette(), ART_SIDE);
  });
  /** How wide the genome is shown, in CSS pixels, once measured. */
  private readonly genomeWidth = signal(GENOME_WIDTH);
  private readonly genomeBox = viewChild('genomeBox', { read: ElementRef<HTMLElement> });
  protected readonly genome = computed(() => {
    const composition = this.composition();
    return composition === undefined
      ? undefined
      : genomeScene(composition, this.genomeWidth(), GENOME_HEIGHT);
  });

  private readonly size = signal<SizeId>('readme');
  protected readonly chosen = computed(
    () => SIZES.find((size) => size.id === this.size()) ?? SIZES[0],
  );
  protected readonly preview = computed(() => {
    const composition = this.composition();
    return composition === undefined ? undefined : compose(composition, this.chosen());
  });
  /** How wide the preview may be, so that a tall one is no taller than `PREVIEW_HEIGHT`. */
  protected readonly previewWidth = computed(() => {
    const { width, height } = this.chosen();
    return Math.round((PREVIEW_HEIGHT * width) / height);
  });

  /** Whether a PNG is being drawn, and the size that could not be, if one could not. */
  protected readonly drawing = signal(false);
  protected readonly failed = signal<SizeId | undefined>(undefined);
  private readonly urls = new Set<string>();

  constructor() {
    effect((onCleanup) => {
      const element = this.genomeBox()?.nativeElement;
      // Not every environment has `ResizeObserver`; the tests' jsdom has none.
      if (element === undefined || typeof ResizeObserver !== 'function') {
        return;
      }
      const observer = new ResizeObserver(([entry]) => {
        const width = Math.round(entry.contentRect.width);
        if (width > 0) {
          this.genomeWidth.set(Math.max(GENOME_NARROWEST, width));
        }
      });
      observer.observe(element);
      onCleanup(() => observer.disconnect());
    });
    effect(() => {
      if (this.data.repository()?.visibility === 'public' && untracked(this.parts) === undefined) {
        this.parts.set(untracked(() => pageParts(this.data)));
      }
    });
    this.document.fonts
      ?.load(`800 40px ${this.faces.display}`)
      .then(() => this.faceLoaded.update((count) => count + 1))
      .catch(() => {
        // Names are fitted to the faces after BuhTig's.
      });
    inject(DestroyRef).onDestroy(() => {
      for (const url of this.urls) {
        URL.revokeObjectURL(url);
      }
    });
  }

  protected choose(size: SizeId): void {
    this.size.set(size);
  }

  protected retry(): void {
    const parts = this.parts();
    if (parts !== undefined) {
      retryFailed(parts);
    }
  }

  /** Saves the picture at the size chosen as SVG, written in the browser. */
  protected downloadSvg(): void {
    const scene = this.preview();
    if (scene === undefined) {
      return;
    }
    const svg = toSvg(scene, fingerprintOf(this.data.name()), this.alt());
    this.save(new Blob([svg], { type: 'image/svg+xml' }), 'svg');
  }

  /** Saves the picture at the size chosen as PNG, drawn in the browser, or says it cannot be. */
  protected async downloadPng(): Promise<void> {
    const scene = this.preview();
    if (scene === undefined || this.drawing()) {
      return;
    }
    const size = this.chosen().id;
    this.drawing.set(true);
    this.failed.set(undefined);
    try {
      this.save(await draw(this.document.createElement('canvas'), scene), 'png');
    } catch {
      this.failed.set(size);
    } finally {
      this.drawing.set(false);
    }
  }

  /** Gives `blob` to the browser to save, under the name of the size chosen. */
  private save(blob: Blob, extension: 'png' | 'svg'): void {
    const url = URL.createObjectURL(blob);
    this.urls.add(url);
    const link = this.document.createElement('a');
    link.href = url;
    link.download = fileName(this.data.name(), this.chosen().id, extension);
    link.click();
    setTimeout(() => {
      URL.revokeObjectURL(url);
      this.urls.delete(url);
    }, KEEP_MS);
  }

  protected select(event: FocusEvent): void {
    (event.target as HTMLInputElement).select();
  }

  protected copyAlt(): void {
    const clipboard = navigator.clipboard;
    const written = clipboard ? clipboard.writeText(this.alt()) : Promise.reject();
    written.then(
      () => this.toasts.show(ALT_TEXT_COPIED),
      () => this.toasts.show(ALT_TEXT_COPY_FAILED, 'alert'),
    );
  }

  protected readonly SIZES = SIZES;
  protected readonly FAILURES = FAILURES;
  protected readonly sizeLabel = sizeLabel;
  protected readonly ALT_TEXT = ALT_TEXT;
  protected readonly COPY_ALT_TEXT = COPY_ALT_TEXT;
  protected readonly DOWNLOAD = DOWNLOAD;
  protected readonly DOWNLOAD_PNG = DOWNLOAD_PNG;
  protected readonly DOWNLOAD_SVG = DOWNLOAD_SVG;
  protected readonly DRAWING = DRAWING;
  protected readonly DRAWN_HERE = DRAWN_HERE;
  protected readonly FINGERPRINT = FINGERPRINT;
  protected readonly FOR_FUN_LABEL = FOR_FUN_LABEL;
  protected readonly GENOME = GENOME;
  protected readonly GENOME_NOTE = GENOME_NOTE;
  protected readonly INTRO = INTRO;
  protected readonly KEY = KEY;
  protected readonly KEY_HEADERS = KEY_HEADERS;
  protected readonly LOADING_FIGURES = LOADING_FIGURES;
  protected readonly NO_DOWNLOADS = NO_DOWNLOADS;
  protected readonly PREVIEW = PREVIEW;
  protected readonly PUBLIC_ONLY = PUBLIC_ONLY;
  protected readonly SIZE = SIZE;
  protected readonly SIZE_NAMES = SIZE_NAMES;
  protected readonly TOO_LARGE = TOO_LARGE;
}
