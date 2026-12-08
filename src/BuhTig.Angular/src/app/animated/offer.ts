// What Share needs to know before it offers a card as a video or a GIF (FR-SHARE-21): whether
// the browser can make them, and in which format, and how to load the code that does, which loads
// only when asked for (`animated.ts`), apart from the home page's (NFR-PERF-02). This file is
// small, and loads with Share; it must import nothing of the rest of the folder but its types.
import { InjectionToken } from '@angular/core';
import type * as Animated from './animated';

/** A format that the browser records video in, and what its file and its button say it is. */
export interface VideoFormat {
  mime: string;
  extension: 'mp4' | 'webm';
  label: 'MP4' | 'WebM';
}

/** The formats a video may be in, MP4 first, which every social site takes, then WebM. */
export const VIDEO_FORMATS: readonly VideoFormat[] = [
  { mime: 'video/mp4;codecs=avc1', extension: 'mp4', label: 'MP4' },
  { mime: 'video/mp4', extension: 'mp4', label: 'MP4' },
  { mime: 'video/webm;codecs=vp9', extension: 'webm', label: 'WebM' },
  { mime: 'video/webm;codecs=vp8', extension: 'webm', label: 'WebM' },
  { mime: 'video/webm', extension: 'webm', label: 'WebM' },
];

/** The first format that the browser records a canvas in, or `undefined` if it records none. */
export function videoFormat(): VideoFormat | undefined {
  if (
    typeof MediaRecorder !== 'function' ||
    typeof MediaRecorder.isTypeSupported !== 'function' ||
    typeof HTMLCanvasElement === 'undefined' ||
    typeof HTMLCanvasElement.prototype.captureStream !== 'function' ||
    !canDraw()
  ) {
    return undefined;
  }
  return VIDEO_FORMATS.find((format) => MediaRecorder.isTypeSupported(format.mime));
}

/** Whether the browser can draw a card's paths again on a canvas, as a GIF's frames are. */
export function canDraw(): boolean {
  return typeof Path2D === 'function' && typeof DOMParser === 'function';
}

/** The code that makes videos and GIFs of cards. */
export type AnimatedModule = typeof Animated;

/** How Share loads that code, once asked for a video or a GIF: by itself, apart from the rest. */
export const ANIMATED = new InjectionToken<() => Promise<AnimatedModule>>('animated', {
  factory: () => () => import('./animated'),
});
