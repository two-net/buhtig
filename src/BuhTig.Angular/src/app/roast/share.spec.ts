import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
  COPY_IMAGE,
  COPY_LINK,
  DONE,
  DOWNLOAD_PNG,
  LINK_COPIED,
  SHARE,
} from '../dashboard/messages';
import { Clock } from '../format/clock';
import { exactDay } from '../format/format';
import { Toasts } from '../toast/toasts';
import {
  ALT_TEXT_COPIED,
  COPY_ALT_TEXT,
  IMAGE_COPIED,
  IMAGE_COPY_FAILED,
  IMAGE_FAILED,
  pictureAlt,
} from './messages';
import { RoastShare } from './share';
import { Tone } from './tone';

const NOW = Date.parse('2026-10-22T12:00:00Z');
const LINES = [
  'The backlog is winning: 30 issues open, 10 closed.',
  'Tough crowd: 6.3% of its closed pull requests were merged, 2 of 32.',
];

@Component({
  imports: [RoastShare],
  template: `<app-roast-share name="acme/rocket" [tone]="tone()" [lines]="lines()" />`,
})
class Host {
  readonly tone = signal<Tone>('toast');
  readonly lines = signal(LINES);
}

/** A canvas's context that draws nothing, and sets each character 10 pixels wide. */
function context(): CanvasRenderingContext2D {
  return {
    fillRect: vi.fn(),
    fillText: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    arcTo: vi.fn(),
    closePath: vi.fn(),
    stroke: vi.fn(),
    measureText: (text: string) => ({ width: text.length * 10 }),
  } as unknown as CanvasRenderingContext2D;
}

describe('RoastShare (FR-ROAST-07 to FR-ROAST-09)', () => {
  let fixture: ComponentFixture<Host>;
  let write: ReturnType<typeof vi.fn>;
  let writeText: ReturnType<typeof vi.fn>;
  let revoke: ReturnType<typeof vi.fn>;
  let page: string;

  /** Gives the browser a clipboard, as `clipboard`, or takes it away. */
  function clipboard(clipboard: Partial<Clipboard> | undefined): void {
    Object.defineProperty(navigator, 'clipboard', { value: clipboard, configurable: true });
  }

  async function create(): Promise<void> {
    fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
  }

  beforeEach(async () => {
    page = location.pathname;
    history.replaceState(null, '', '/acme/rocket');
    class ClipboardItem {
      constructor(readonly items: Record<string, Blob>) {}
    }
    vi.stubGlobal('ClipboardItem', ClipboardItem);
    write = vi.fn(() => Promise.resolve());
    writeText = vi.fn(() => Promise.resolve());
    clipboard({ write, writeText } as unknown as Partial<Clipboard>);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      () => context() as never,
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (callback, type) {
      callback(new Blob(['png'], { type }));
    });
    revoke = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', {
      value: vi.fn(() => 'blob:image'),
      configurable: true,
    });
    Object.defineProperty(URL, 'revokeObjectURL', { value: revoke, configurable: true });
    TestBed.configureTestingModule({
      providers: [{ provide: Clock, useValue: { now: signal(NOW) } }],
    });
    await create();
  });

  afterEach(() => {
    clipboard(undefined);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    history.replaceState(null, '', page);
  });

  const element = () => fixture.nativeElement as HTMLElement;
  const dialog = () => element().querySelector<HTMLElement>('[role="dialog"]');
  const button = (label: string) =>
    [...element().querySelectorAll<HTMLElement>('button, a')].find(
      (button) => button.textContent?.trim() === label,
    );
  const field = (id: string) => element().querySelector<HTMLInputElement>(`input[id$="-${id}"]`);
  const canvas = () => element().querySelector('canvas');
  const toasts = () =>
    TestBed.inject(Toasts)
      .toasts()
      .map((toast) => [toast.message, toast.icon]);

  async function open(): Promise<void> {
    button(SHARE)!.click();
    await fixture.whenStable();
  }

  /** Waits until the image has been drawn. */
  async function drawn(): Promise<void> {
    await vi.waitFor(() => expect(button(DOWNLOAD_PNG)).toBeDefined());
  }

  it("opens a dialog with a link to the Overview in the tone shown, and the link's caveat", async () => {
    await open();
    expect(dialog()?.querySelector('h2')?.textContent).toBe('Share Roast or toast of acme/rocket');
    expect(field('link')?.value).toBe(`${location.origin}/acme/rocket?tone=toast`);
    expect(field('link')?.readOnly).toBe(true);
    expect(dialog()?.textContent).toContain('which may differ from these');
    button(COPY_LINK)!.click();
    await vi.waitFor(() => expect(toasts()).toEqual([[LINK_COPIED, 'link']]));
    expect(writeText).toHaveBeenCalledWith(`${location.origin}/acme/rocket?tone=toast`);
  });

  it('draws the lines, with all they say as alt text, to copy or download as PNG', async () => {
    await open();
    await drawn();
    const alt = pictureAlt({
      name: 'acme/rocket',
      tone: 'toast',
      lines: LINES,
      day: exactDay(new Date(NOW)),
      address: `${location.host}/acme/rocket`,
    });
    expect(canvas()?.getAttribute('role')).toBe('img');
    expect(canvas()?.getAttribute('aria-label')).toBe(alt);
    expect(field('alt')?.value).toBe(alt);
    const download = button(DOWNLOAD_PNG) as HTMLAnchorElement;
    expect([download.getAttribute('href'), download.download]).toEqual([
      'blob:image',
      'acme-rocket-toast.png',
    ]);
    button(COPY_IMAGE)!.click();
    await vi.waitFor(() => expect(toasts()).toEqual([[IMAGE_COPIED, 'check']]));
    const [[items]] = write.mock.calls as [[{ items: Record<string, Blob> }[]]];
    expect(items[0].items['image/png'].type).toBe('image/png');
    button(COPY_ALT_TEXT)!.click();
    await vi.waitFor(() => expect(toasts()).toContainEqual([ALT_TEXT_COPIED, 'check']));
    expect(writeText).toHaveBeenCalledWith(alt);
  });

  it('draws anew in another tone, and links to it', async () => {
    await open();
    await drawn();
    fixture.componentInstance.tone.set('roast');
    await fixture.whenStable();
    await vi.waitFor(() =>
      expect((button(DOWNLOAD_PNG) as HTMLAnchorElement | undefined)?.download).toBe(
        'acme-rocket-roast.png',
      ),
    );
    expect(field('link')?.value).toBe(`${location.origin}/acme/rocket?tone=roast`);
    expect(canvas()?.getAttribute('aria-label')).toContain('in Roast');
    expect(revoke).toHaveBeenCalledWith('blob:image');
  });

  it('says when it cannot copy the image, so that it is downloaded instead (NFR-UX-06)', async () => {
    write.mockImplementation(() => Promise.reject(new Error('Denied')));
    await open();
    await drawn();
    button(COPY_IMAGE)!.click();
    await vi.waitFor(() => expect(toasts()).toEqual([[IMAGE_COPY_FAILED, 'alert']]));
  });

  it('offers only to download where the browser cannot copy an image', async () => {
    fixture.destroy();
    vi.stubGlobal('ClipboardItem', undefined);
    await create();
    await open();
    await drawn();
    expect(button(COPY_IMAGE)).toBeUndefined();
  });

  it('says so where the browser cannot draw, and still offers the link', async () => {
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockImplementation(() => null);
    await open();
    await vi.waitFor(() => expect(dialog()?.textContent).toContain(IMAGE_FAILED));
    expect(button(DOWNLOAD_PNG)).toBeUndefined();
    expect(field('link')?.value).toBe(`${location.origin}/acme/rocket?tone=toast`);
  });

  it('forgets the image as the dialog closes', async () => {
    await open();
    await drawn();
    button(DONE)!.click();
    await fixture.whenStable();
    expect(dialog()).toBeNull();
    expect(revoke).toHaveBeenCalledWith('blob:image');
  });
});
