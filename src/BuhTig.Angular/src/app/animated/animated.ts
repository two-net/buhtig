// What makes a video or a GIF of a card coming in (FR-SHARE-21), loaded only when Share is asked
// for one (`offer.ts`). It fetches the card's SVG as the server draws it, in the theme and the
// layout chosen, and draws it again, frame by frame, on a canvas: a summary card as with
// `?animate=1` (FR-SHARE-11), a Highlights card one figure at a time. Nothing is sent anywhere.
import { GifWriter, paletteOf } from './gif';
import type { VideoFormat } from './offer';
import { Context, Painter } from './paint';
import { Scene, Unreadable, readScene } from './scene';
import { Timeline, highlights, summary } from './timeline';
import { record } from './video';

export { PageHidden } from './video';

/** Which card it is: a dashboard's summary card, or the card of its Highlights. */
export type Kind = 'summary' | 'highlights';

/** How many frames a second a GIF has, while it moves. */
export const GIF_FPS = 20;

/** A card, read, and how it comes in. */
export interface Film {
  scene: Scene;
  timeline: Timeline;
}

/**
 * The card at `url`, an SVG of the server's, and how it comes in, as a card of `kind`. It is
 * fetched afresh, never from the browser's cache, which may hold one drawn before its parts had
 * ids to move by.
 */
export async function film(
  url: string,
  kind: Kind,
  signal: AbortSignal,
  fetcher: typeof fetch = fetch,
): Promise<Film> {
  const response = await fetcher(url, { cache: 'no-cache', signal });
  if (!response.ok) {
    throw new Error(`The card is ${response.status}.`);
  }
  const scene = readScene(await response.text());
  if (kind === 'highlights' && !scene.ids.has('bt-h0')) {
    throw new Unreadable('a Highlights card without figures to bring in');
  }
  return { scene, timeline: kind === 'summary' ? summary(scene) : highlights(scene) };
}

/**
 * When the frames of a GIF of `timeline` are, and how long each shows: every 1/20 s while it
 * moves, and the last until its end.
 */
export function gifFrames(timeline: Timeline, fps = GIF_FPS): { at: number; ms: number }[] {
  const step = 1000 / fps;
  const frames: { at: number; ms: number }[] = [];
  for (let at = 0; at < timeline.still; at += step) {
    frames.push({ at, ms: step });
  }
  frames.push({ at: timeline.still, ms: timeline.duration - timeline.still });
  return frames;
}

/** A canvas of `width` × `height`, and its context, read often if `read`. */
function canvasOf(
  document: Document,
  width: number,
  height: number,
  read = false,
): { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: read });
  if (context === null) {
    throw new Error('This browser cannot draw on a canvas.');
  }
  return { canvas, context };
}

/** The GIF of the card at `url` coming in, as a card of `kind`, made off screen. */
export async function makeGif(
  url: string,
  kind: Kind,
  signal: AbortSignal,
  document: Document,
  fetcher: typeof fetch = fetch,
): Promise<Blob> {
  const { scene, timeline } = await film(url, kind, signal, fetcher);
  const { width, height } = scene;
  const { context } = canvasOf(document, width, height, true);
  const layer = canvasOf(document, width, height).context;
  const painter = new Painter(scene, context as Context, layer as Context);
  const frame = (at: number) => {
    painter.paint(timeline.looks(at));
    return context.getImageData(0, 0, width, height).data;
  };
  // The colors of the card as it starts and as it ends: what is between them is of those.
  const writer = new GifWriter(width, height, paletteOf([frame(0), frame(timeline.duration)]));
  for (const { at, ms } of gifFrames(timeline)) {
    signal.throwIfAborted();
    await writer.add(frame(at), ms);
  }
  signal.throwIfAborted();
  return writer.finish();
}

/**
 * The video of the card at `url` coming in, as a card of `kind`, in `format`, recorded from
 * `canvas`, which may be shown as it records. The canvas is made as large as the card, but even
 * in each dimension, as videos must be, the card's last row drawn again in a row left over.
 */
export async function recordVideo(
  url: string,
  kind: Kind,
  canvas: HTMLCanvasElement,
  format: VideoFormat,
  signal: AbortSignal,
  fetcher: typeof fetch = fetch,
): Promise<Blob> {
  const { scene, timeline } = await film(url, kind, signal, fetcher);
  const { width, height } = scene;
  canvas.width = width + (width % 2);
  canvas.height = height + (height % 2);
  const context = canvas.getContext('2d');
  if (context === null) {
    throw new Error('This browser cannot draw on a canvas.');
  }
  const layer = canvasOf(canvas.ownerDocument, width, height).context;
  const painter = new Painter(scene, context as Context, layer as Context);
  const draw = (at: number) => {
    painter.paint(timeline.looks(at));
    if (canvas.width > width) {
      context.drawImage(canvas, width - 1, 0, 1, height, width, 0, 1, height);
    }
    if (canvas.height > height) {
      context.drawImage(canvas, 0, height - 1, canvas.width, 1, 0, height, canvas.width, 1);
    }
  };
  return record(canvas, draw, timeline.duration, format, signal);
}
