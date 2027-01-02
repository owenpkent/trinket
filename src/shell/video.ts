/**
 * Recording what a toy shows as a video.
 *
 * The browser films the toy's own canvas, so the bar, the controls and the
 * buttons are not in it, and it listens to what the toy plays. Like a picture
 * it goes out as an ordinary download when it stops.
 */
import { clamp, tapSound, type SoundTap } from '@sdk';
import { isDesktop } from './desktop';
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

/**
 * Best first. MP4 plays on anything, and WebM is what a browser without it can
 * make. The sound is named too: left to itself Chrome puts Opus in an MP4,
 * which fewer players can hear than AAC.
 */
const KINDS: readonly VideoKind[] = [
  { type: 'video/mp4;codecs=avc1,mp4a.40.2', extension: 'mp4' },
  { type: 'video/mp4;codecs=avc1', extension: 'mp4' },
  { type: 'video/mp4', extension: 'mp4' },
  { type: 'video/webm;codecs=vp9,opus', extension: 'webm' },
  { type: 'video/webm;codecs=vp8,opus', extension: 'webm' },
  { type: 'video/webm', extension: 'webm' },
];
/** Bits a second for the sound, which is clicks and clacks and needs no more. */
const SOUND_BITS = 128_000;

/** The kind of video this place can record and keep, or null if it cannot. */
export function videoKind(): VideoKind | null {
  if (typeof MediaRecorder === 'undefined' || typeof HTMLCanvasElement === 'undefined') return null;
  if (!('captureStream' in HTMLCanvasElement.prototype)) return null;
  // The Android app keeps a picture the page offers and nothing else: a video
  // would be turned away there with a note that the picture could not be saved.
  if (typeof window !== 'undefined' && 'TrinketHost' in window) return null;
  // The desktop window closes without asking the page, where a browser asks
  // first, and the recording would go with it. Not there until it can be kept.
  if (isDesktop()) return null;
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

/**
 * Give the recorder a picture whose width and height are both even. Measured
 * in the desktop window, whose encoder is the graphics card's: handed an odd
 * size it starts over, and the frames drawn meanwhile are dropped, 0.8 s of
 * them in the first recording and 0.1 s in each one after. An MP4 closes that
 * gap up, so the picture ran that far ahead of the sound. A canvas is an odd
 * size more often than not.
 */
async function evenSized(stream: MediaStream, width: number, height: number): Promise<void> {
  if (width % 2 === 0 && height % 2 === 0) return;
  try {
    await stream
      .getVideoTracks()[0]
      ?.applyConstraints({ width: width - (width % 2), height: height - (height % 2) });
  } catch (error) {
    // Where it cannot be asked for, the recorder takes the canvas as it is.
    console.warn(error);
  }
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
/** Ends a recording that is still on its way to starting, and lets go of what it holds. */
let leaveStart: (() => void) | null = null;
/** Milliseconds the picture is given to take an even size, before the start is given up. */
const SIZES = 1000;

/** Stop the recording, if there is one, and save what it has. One that has not begun never will. */
export function stopVideo(): void {
  leaveStart?.();
  stopNow?.();
}

/**
 * Start recording a canvas, with what is heard if there is sound to be had.
 * It runs until `stopVideo`, or two minutes, or the canvas changes size, and
 * then saves itself. Rejects if it cannot start. Answers false, with nothing
 * recorded and `onEnd` never called, if it was stopped before it began.
 */
export async function startVideo({ canvas, toyId, onTime, onEnd }: VideoNeeds): Promise<boolean> {
  stopVideo();
  const kind = videoKind();
  if (!kind) throw new Error('This browser cannot record a video.');

  let width = 0;
  let height = 0;
  let stream: MediaStream | null = null;
  let sound: SoundTap | null = null;
  const letGo = (): void => {
    for (const track of stream?.getTracks() ?? []) track.stop();
    sound?.close();
  };

  // Starting takes a few moments: the sound has to be running and the picture
  // sized. The toy may be left in any of them, and either may never answer.
  // So leaving lets go of what is held at once, not when the step that was
  // being waited on comes back.
  let left = false;
  let leave = (): void => {};
  const leaving = new Promise<void>((done) => {
    leave = done;
  });
  const quit = (): void => {
    left = true;
    letGo();
    leave();
  };
  leaveStart = quit;

  let recorder: MediaRecorder;
  try {
    const tap = tapSound().catch((error: unknown) => {
      // A video with no sound is better than no video.
      console.error(error);
      return null;
    });
    sound = (await Promise.race([tap, leaving])) ?? null;
    if (left) {
      // It may have come, or may yet, to nobody.
      void tap.then((late) => late?.close());
      return false;
    }

    // Read now and not at the click: the window may have been resized while
    // the sound was starting, and this is the size the video will be.
    ({ width, height } = canvas);
    stream = canvas.captureStream(FRAMES);
    let slow: ReturnType<typeof setTimeout> | undefined;
    const sized = await Promise.race([
      evenSized(stream, width, height).then(() => true),
      leaving.then(() => true),
      new Promise<boolean>((done) => {
        slow = setTimeout(() => done(false), SIZES);
      }),
    ]);
    clearTimeout(slow);
    if (left) return false;
    // Recorded at the odd size its picture would run ahead of its sound, so
    // it is not recorded: the button says so and can be clicked again.
    if (!sized) throw new Error('The picture could not be sized for a video.');

    if (sound?.track) stream.addTrack(sound.track);
    recorder = new MediaRecorder(stream, {
      mimeType: kind.type,
      videoBitsPerSecond: videoBitrate(width, height),
      audioBitsPerSecond: SOUND_BITS,
    });
  } catch (error) {
    letGo();
    throw error;
  } finally {
    if (leaveStart === quit) leaveStart = null;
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

  // A page that is reloaded or closed is given no time to save anything, and
  // the recording would go with it. So the browser asks first.
  const onLeave = (event: Event): void => event.preventDefault();
  window.addEventListener('beforeunload', onLeave);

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
    window.removeEventListener('beforeunload', onLeave);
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
  // The window may have been hidden while the sound was starting.
  onVisibility();
  return true;
}
