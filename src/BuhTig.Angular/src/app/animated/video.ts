// Records a card coming in as a video, in the browser (FR-SHARE-21): its canvas, drawn afresh on
// each of the browser's frames, through a MediaRecorder, in real time. The browser chooses the
// format it can record, MP4 or WebM (`offer.ts`), and BuhTig converts neither.
import type { VideoFormat } from './offer';

/** What recording a canvas needs of the browser, so that tests can stand in for it. */
export interface Recording {
  MediaRecorder: typeof MediaRecorder;
  frame(callback: (now: number) => void): number;
  cancelFrame(handle: number): void;
  now(): number;
  document: Document;
}

const BROWSER: () => Recording = () => ({
  MediaRecorder,
  frame: (callback) => requestAnimationFrame(callback),
  cancelFrame: (handle) => cancelAnimationFrame(handle),
  now: () => performance.now(),
  document,
});

/** That the page was hidden while a video recorded, which stops it, as its frames would. */
export class PageHidden extends Error {
  override readonly name = 'PageHidden';
}

/** How many frames a second the video is captured at, at most. */
const FPS = 30;

/** Bits a second, enough to keep a card's small text sharp; Chrome's own 2.5 Mb blur it. */
export function bitrate(width: number, height: number): number {
  return width * height > 1_500_000 ? 8_000_000 : 5_000_000;
}

/**
 * Records `canvas` as `draw` draws it, at each moment from 0 to `duration` milliseconds, as a
 * video in `format`. It draws on every frame of the browser's, the last too, even while nothing
 * changes, since some browsers capture none of a canvas that is not drawn on, and would cut the
 * card's end short. It stops, and fails, if `signal` aborts or the page is hidden.
 */
export function record(
  canvas: HTMLCanvasElement,
  draw: (at: number) => void,
  duration: number,
  format: VideoFormat,
  signal: AbortSignal,
  browser: Recording = BROWSER(),
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    draw(0);
    const stream = canvas.captureStream(FPS);
    const [track] = stream.getVideoTracks() as CanvasCaptureMediaStreamTrack[];
    const recorder = new browser.MediaRecorder(stream, {
      mimeType: format.mime,
      videoBitsPerSecond: bitrate(canvas.width, canvas.height),
    });
    const chunks: Blob[] = [];
    let failure: unknown;
    let handle: number | undefined;
    let ended = false;
    const end = (error?: unknown) => {
      // Once, however many reasons there are to end.
      if (ended) {
        return;
      }
      ended = true;
      failure = error;
      if (handle !== undefined) {
        browser.cancelFrame(handle);
        handle = undefined;
      }
      browser.document.removeEventListener('visibilitychange', hidden);
      signal.removeEventListener('abort', aborted);
      if (recorder.state !== 'inactive') {
        recorder.stop();
      } else {
        finish();
      }
    };
    const finish = () => {
      stream.getTracks().forEach((each) => each.stop());
      if (failure !== undefined) {
        reject(failure);
      } else {
        resolve(new Blob(chunks, { type: recorder.mimeType || format.mime }));
      }
    };
    const hidden = () => {
      if (browser.document.hidden) {
        end(new PageHidden('The page was hidden while the video recorded.'));
      }
    };
    const aborted = () => end(signal.reason);
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) {
        chunks.push(event.data);
      }
    };
    recorder.onstop = finish;
    recorder.onerror = (event) =>
      end((event as ErrorEvent).error ?? new Error('The video failed.'));
    browser.document.addEventListener('visibilitychange', hidden);
    signal.addEventListener('abort', aborted);
    // With no timeslice: Safari's slices of a recording do not always play once joined.
    recorder.start();
    const start = browser.now();
    let last = false;
    const tick = () => {
      const at = browser.now() - start;
      draw(Math.min(at, duration));
      track?.requestFrame?.();
      if (last) {
        // The last frame drawn, and shown for a frame, it ends.
        handle = undefined;
        end();
        return;
      }
      last = at >= duration;
      handle = browser.frame(tick);
    };
    handle = browser.frame(tick);
  });
}
