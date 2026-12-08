import type { VideoFormat } from './offer';
import { PageHidden, Recording, bitrate, record } from './video';

const MP4: VideoFormat = { mime: 'video/mp4;codecs=avc1', extension: 'mp4', label: 'MP4' };

/** A MediaRecorder that records what it is given, and gives one chunk once it stops. */
class FakeRecorder {
  static last: FakeRecorder;
  state: RecordingState = 'inactive';
  mimeType = 'video/mp4';
  ondataavailable: ((event: BlobEvent) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  readonly started = vi.fn();

  constructor(
    readonly stream: MediaStream,
    readonly options: MediaRecorderOptions,
  ) {
    FakeRecorder.last = this;
  }

  start(): void {
    this.state = 'recording';
    this.started();
  }

  stop(): void {
    this.state = 'inactive';
    // As browsers do: the data, then the stop, after the call.
    queueMicrotask(() => {
      this.ondataavailable?.({ data: new Blob(['video']) } as BlobEvent);
      this.onstop?.();
    });
  }
}

describe('recording a card coming in (FR-SHARE-21)', () => {
  let time: number;
  let frames: ((now: number) => void)[];
  let browser: Recording;
  let canvas: HTMLCanvasElement;
  let track: { stop: ReturnType<typeof vi.fn>; requestFrame: ReturnType<typeof vi.fn> };
  let hidden: boolean;

  /** Runs the browser's next frame, `ms` milliseconds after the last. */
  function tick(ms = 1000 / 60): void {
    time += ms;
    const next = frames.shift();
    next?.(time);
  }

  beforeEach(() => {
    time = 1000;
    frames = [];
    hidden = false;
    const document = new EventTarget() as unknown as Document;
    Object.defineProperty(document, 'hidden', { get: () => hidden });
    browser = {
      MediaRecorder: FakeRecorder as unknown as typeof MediaRecorder,
      frame: (callback) => frames.push(callback),
      cancelFrame: vi.fn(),
      now: () => time,
      document,
    };
    track = { stop: vi.fn(), requestFrame: vi.fn() };
    canvas = { width: 1200, height: 630 } as HTMLCanvasElement;
    canvas.captureStream = vi.fn(
      () =>
        ({
          getVideoTracks: () => [track],
          getTracks: () => [track],
        }) as unknown as MediaStream,
    );
  });

  it('draws its first frame, then records each moment until its end, and the end once more', async () => {
    const draw = vi.fn();
    const video = record(canvas, draw, 100, MP4, new AbortController().signal, browser);
    expect(draw).toHaveBeenCalledWith(0);
    expect(canvas.captureStream).toHaveBeenCalledWith(30);
    expect(FakeRecorder.last.options).toEqual({
      mimeType: 'video/mp4;codecs=avc1',
      videoBitsPerSecond: 5_000_000,
    });
    expect(FakeRecorder.last.started).toHaveBeenCalled();
    for (let at = 0; at < 10; at++) tick(30);
    const blob = await video;
    expect(blob.type).toBe('video/mp4');
    // 30, 60 and 90 ms, then the end, twice: once as it is reached, and once more, shown.
    expect(draw.mock.calls.map(([at]) => at)).toEqual([0, 30, 60, 90, 100, 100]);
    expect(track.requestFrame).toHaveBeenCalledTimes(5);
    expect(track.stop).toHaveBeenCalled();
  });

  it('keeps drawing while nothing changes, so that the end is not cut short', async () => {
    const draw = vi.fn();
    const video = record(canvas, draw, 3000, MP4, new AbortController().signal, browser);
    for (let at = 0; at < 200; at++) tick();
    await video;
    // About 60 frames a second, for 3 seconds.
    expect(draw.mock.calls.length).toBeGreaterThan(170);
  });

  it('stops, and says why, when the page is hidden', async () => {
    const video = record(canvas, vi.fn(), 3000, MP4, new AbortController().signal, browser);
    tick();
    hidden = true;
    browser.document.dispatchEvent(new Event('visibilitychange'));
    await expect(video).rejects.toBeInstanceOf(PageHidden);
    expect(track.stop).toHaveBeenCalled();
    expect(browser.cancelFrame).toHaveBeenCalled();
  });

  it('stops when told to', async () => {
    const stop = new AbortController();
    const video = record(canvas, vi.fn(), 3000, MP4, stop.signal, browser);
    tick();
    stop.abort();
    await expect(video).rejects.toMatchObject({ name: 'AbortError' });
    expect(track.stop).toHaveBeenCalled();
  });

  it('records a portrait card at a higher rate, for its text to stay sharp', () => {
    expect(bitrate(1200, 630)).toBe(5_000_000);
    expect(bitrate(1080, 1920)).toBe(8_000_000);
  });
});
