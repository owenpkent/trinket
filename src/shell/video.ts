/**
 * Recording what a toy shows as a video.
 *
 * The browser films the toy's own canvas, so the bar, the controls and the
 * buttons are not in it, and neither is any sound. Like a picture it goes out
 * as an ordinary download when it stops.
 */
import { clamp } from '@sdk';
import { download, saveName } from './picture';

/** The longest one recording runs. All of it is held in memory until it is saved. */
export const LONGEST_MS = 120_000;
/** Frames a second. Half what most screens show, which leaves the toy its share of the machine. */
const FRAMES = 30;
/** How often the clock is read, for whoever shows it and for the limit. */
const CLOCK_MS = 250;

export interface VideoKind {
  /** What the recorder is asked for. */
  type: string;
  extension: 'mp4' | 'webm';
}

/** Best first. MP4 plays on anything, and WebM is what a browser without it can make. */
const KINDS: readonly VideoKind[] = [
  { type: 'video/mp4;codecs=avc1', extension: 'mp4' },
  { type: 'video/mp4', extension: 'mp4' },
  { type: 'video/webm;codecs=vp9', extension: 'webm' },
  { type: 'video/webm;codecs=vp8', extension: 'webm' },
  { type: 'video/webm', extension: 'webm' },
];

/** The kind of video this place can record and keep, or null if it cannot. */
export function videoKind(): VideoKind | null {
  if (typeof MediaRecorder === 'undefined' || typeof HTMLCanvasElement === 'undefined') return null;
  if (!('captureStream' in HTMLCanvasElement.prototype)) return null;
  // The Android app keeps a picture the page offers and nothing else: a video
  // would be turned away there with a note that the picture could not be saved.
  if (typeof window !== 'undefined' && 'TrinketHost' in window) return null;
  return KINDS.find((kind) => MediaRecorder.isTypeSupported(kind.type)) ?? null;
}

/**
 * Bits a second for a canvas of this size: four for every pixel. What a
 * browser picks when it is not told is too few for sand and for noise, which
 * smear. The ceiling keeps two minutes of the largest canvas under 200 MB.
 */
export function videoBitrate(width: number, height: number): number {
  return clamp(width * height * 4, 2_000_000, 12_000_000);
}

/** Minutes and seconds, as the button counts them. */
export function videoClock(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export interface VideoNeeds {
  canvas: HTMLCanvasElement;
  toyId: string;
  /** How much has been recorded, told as it grows. */
  onTime(ms: number): void;
  /** It is over, however it came to stop. `saved` is whether there was a video to hand over. */
  onEnd(saved: boolean): void;
}

/** Stops the recording there is now. There is one stage, and so only ever one. */
let stopNow: (() => void) | null = null;

/** Stop the recording, if there is one, and save what it has. */
export function stopVideo(): void {
  stopNow?.();
}

/**
 * Start recording a canvas. It runs until `stopVideo`, or two minutes, or the
 * canvas changes size, and then saves itself. Throws if it cannot start.
 */
export function startVideo({ canvas, toyId, onTime, onEnd }: VideoNeeds): void {
  stopVideo();
  const kind = videoKind();
  if (!kind) throw new Error('This browser cannot record a video.');

  const { width, height } = canvas;
  const stream = canvas.captureStream(FRAMES);
  const letGo = (): void => {
    for (const track of stream.getTracks()) track.stop();
  };
  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(stream, {
      mimeType: kind.type,
      videoBitsPerSecond: videoBitrate(width, height),
    });
  } catch (error) {
    letGo();
    throw error;
  }

  // The clock counts what is recorded. A hidden window is not: the toy stops
  // drawing there, and the video would hold its last frame for as long.
  let banked = 0;
  let since = performance.now();
  let rolling = true;
  const recorded = (): number => banked + (rolling ? performance.now() - since : 0);

  const stop = (): void => {
    if (stopNow === stop) stopNow = null;
    if (recorder.state !== 'inactive') recorder.stop();
  };

  const clock = setInterval(() => {
    const ms = recorded();
    if (ms >= LONGEST_MS) stop();
    else onTime(ms);
  }, CLOCK_MS);

  const onVisibility = (): void => {
    if (recorder.state === 'inactive') return;
    if (document.hidden && rolling) {
      banked = recorded();
      rolling = false;
      recorder.pause();
    } else if (!document.hidden && !rolling) {
      since = performance.now();
      rolling = true;
      recorder.resume();
    }
  };
  document.addEventListener('visibilitychange', onVisibility);

  // A video is one size from its first frame to its last, and players differ
  // in what they make of one that is not. So a toy that changes size, with the
  // window or with its controls, ends the recording, and what there is is kept.
  const sized = new ResizeObserver(() => {
    if (canvas.width !== width || canvas.height !== height) stop();
  });
  sized.observe(canvas);

  const parts: Blob[] = [];
  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) parts.push(event.data);
  };
  recorder.onerror = (event) => {
    console.error(event);
    // What was recorded before it went wrong is still worth having.
    stop();
  };
  const tidy = (): void => {
    if (stopNow === stop) stopNow = null;
    clearInterval(clock);
    document.removeEventListener('visibilitychange', onVisibility);
    sized.disconnect();
    letGo();
  };
  recorder.onstop = () => {
    tidy();
    if (parts.length === 0) {
      onEnd(false);
      return;
    }
    let saved = true;
    try {
      const video = new Blob(parts, { type: `video/${kind.extension}` });
      download(video, saveName(toyId, new Date(), kind.extension));
    } catch (error) {
      console.error(error);
      saved = false;
    }
    onEnd(saved);
  };

  stopNow = stop;
  try {
    // With no timeslice, so that it comes as one whole file when it stops.
    recorder.start();
  } catch (error) {
    tidy();
    throw error;
  }
}
