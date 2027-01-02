import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  LONGEST_MS,
  startVideo,
  stopVideo,
  videoBitrate,
  videoClock,
  videoKind,
} from '../src/shell/video';
import type * as Sound from '../src/sdk/sound';

/** The sound a recording is given. Null leaves it to the real one, which finds no Web Audio here. */
const sound = vi.hoisted(() => ({
  tap: null as { track: unknown; close: () => void } | null,
  /** Set to have the sound come only once this does. */
  wait: null as Promise<void> | null,
}));
vi.mock('../src/sdk/sound', async (original) => {
  const real = await original<typeof Sound>();
  return {
    ...real,
    tapSound: async () => {
      if (!sound.tap) return real.tapSound();
      await sound.wait;
      return sound.tap;
    },
  };
});

/**
 * The browser's half of a recording, faked: a recorder that makes one part
 * when it stops, a canvas that can be filmed, and a page that can be hidden.
 */
interface Fakes {
  canvas: HTMLCanvasElement & { width: number; height: number };
  /** Every recorder made, latest last. */
  recorders: FakeRecorder[];
  link: { href: string; download: string; click: ReturnType<typeof vi.fn> };
  /** What was handed over as the download. */
  saved: () => { parts: unknown[]; type: string } | null;
  trackStops: ReturnType<typeof vi.fn>;
  /** Tracks added to the canvas's stream after it was made: the sound. */
  added: unknown[];
  hide(hidden: boolean): void;
  /** The page itself, to hide with nobody told. */
  page: { hidden: boolean };
  /** Reload or close the page. Whether the browser was asked to check with the user first. */
  leaving(): boolean;
  /** Tell whoever watches the canvas that its size may have changed. */
  resized(): void;
  /** What the picture was asked to be, when the canvas was not an even size. */
  constrained: ReturnType<typeof vi.fn>;
}

class FakeRecorder {
  static supported: string[] = [];
  /** What a stop finds recorded. Empty for a recording with nothing in it. */
  static bytes = 64;
  static isTypeSupported = (type: string): boolean => FakeRecorder.supported.includes(type);
  state: 'inactive' | 'recording' | 'paused' = 'inactive';
  ondataavailable: ((event: { data: { size: number } }) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  stops = 0;
  constructor(
    readonly stream: unknown,
    readonly options: { mimeType: string; videoBitsPerSecond: number; audioBitsPerSecond: number },
  ) {}
  start(): void {
    this.state = 'recording';
  }
  pause(): void {
    this.state = 'paused';
  }
  resume(): void {
    this.state = 'recording';
  }
  stop(): void {
    this.stops++;
    this.state = 'inactive';
    this.ondataavailable?.({ data: { size: FakeRecorder.bytes } });
    this.onstop?.();
  }
}

function fakeBrowser(supported: string[]): Fakes {
  FakeRecorder.supported = supported;
  FakeRecorder.bytes = 64;
  const recorders: FakeRecorder[] = [];
  const trackStops = vi.fn();
  const added: unknown[] = [];
  const constrained = vi.fn(() => Promise.resolve());
  const canvas = {
    width: 1100,
    height: 720,
    captureStream: () => ({
      getTracks: () => [{ stop: trackStops }],
      getVideoTracks: () => [{ applyConstraints: constrained }],
      addTrack: (track: unknown) => added.push(track),
    }),
  };
  const link = { href: '', download: '', click: vi.fn() };
  let saved: { parts: unknown[]; type: string } | null = null;
  let onVisibility = (): void => {};
  let onResize = (): void => {};
  let onLeave: ((event: { preventDefault(): void }) => void) | null = null;
  const page = {
    hidden: false,
    createElement: () => link,
    addEventListener: (_type: string, handler: () => void) => (onVisibility = handler),
    removeEventListener: () => (onVisibility = () => {}),
  };

  vi.stubGlobal('document', page);
  vi.stubGlobal('window', {
    addEventListener: (_type: string, handler: typeof onLeave) => (onLeave = handler),
    removeEventListener: () => (onLeave = null),
  });
  vi.stubGlobal('HTMLCanvasElement', { prototype: { captureStream: () => {} } });
  vi.stubGlobal(
    'MediaRecorder',
    class extends FakeRecorder {
      constructor(stream: unknown, options: FakeRecorder['options']) {
        super(stream, options);
        recorders.push(this);
      }
    },
  );
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        onResize = callback;
      }
      observe(): void {}
      disconnect(): void {
        onResize = () => {};
      }
    },
  );
  vi.stubGlobal(
    'Blob',
    class {
      constructor(parts: unknown[], options: { type: string }) {
        saved = { parts, type: options.type };
      }
    },
  );
  vi.stubGlobal('URL', { createObjectURL: () => 'blob:video', revokeObjectURL: () => {} });

  return {
    canvas: canvas as unknown as Fakes['canvas'],
    recorders,
    link,
    saved: () => saved,
    trackStops,
    added,
    hide: (hidden) => {
      page.hidden = hidden;
      onVisibility();
    },
    resized: () => onResize(),
    constrained,
    page,
    leaving: () => {
      let asked = false;
      onLeave?.({ preventDefault: () => (asked = true) });
      return asked;
    },
  };
}

const MP4 = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'];

describe('recording a video', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    stopVideo();
    sound.tap = null;
    sound.wait = null;
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  /** Start one on the fakes, and gather what it says. */
  const record = async (fakes: Fakes, toyId = 'lava-lamp') => {
    const told = { times: [] as number[], ends: [] as boolean[], started: false };
    told.started = await startVideo({
      canvas: fakes.canvas,
      toyId,
      onTime: (ms) => told.times.push(ms),
      onEnd: (saved) => told.ends.push(saved),
    });
    return told;
  };

  it('counts in minutes and seconds', () => {
    expect(videoClock(0)).toBe('0:00');
    expect(videoClock(7_900)).toBe('0:07');
    expect(videoClock(83_000)).toBe('1:23');
  });

  it('asks for more bits for a larger canvas, within limits', () => {
    expect(videoBitrate(320, 200)).toBe(2_000_000);
    expect(videoBitrate(1920, 1080)).toBe(1920 * 1080 * 4);
    expect(videoBitrate(2150, 1209)).toBe(10_397_400);
    expect(videoBitrate(4000, 3000)).toBe(12_000_000);
  });

  it('takes MP4 where the browser makes it, and WebM where it does not', () => {
    fakeBrowser(MP4);
    expect(videoKind()).toEqual({ type: 'video/mp4;codecs=avc1', extension: 'mp4' });
    // With AAC for the sound where that is to be had, which more players can hear.
    fakeBrowser(['video/mp4;codecs=avc1,mp4a.40.2', ...MP4]);
    expect(videoKind()?.type).toBe('video/mp4;codecs=avc1,mp4a.40.2');
    fakeBrowser(['video/webm;codecs=vp8,opus', 'video/webm']);
    expect(videoKind()).toEqual({ type: 'video/webm;codecs=vp8,opus', extension: 'webm' });
  });

  it('is not offered where a video cannot be made or kept', () => {
    fakeBrowser([]);
    expect(videoKind()).toBeNull();

    fakeBrowser(MP4);
    vi.stubGlobal('MediaRecorder', undefined);
    expect(videoKind()).toBeNull();

    fakeBrowser(MP4);
    vi.stubGlobal('HTMLCanvasElement', { prototype: {} });
    expect(videoKind()).toBeNull();

    // The Android app, which keeps pictures only.
    fakeBrowser(MP4);
    vi.stubGlobal('window', { TrinketHost: {} });
    expect(videoKind()).toBeNull();

    // The desktop app, whose window closes without asking the page first.
    fakeBrowser(MP4);
    vi.stubGlobal('window', { __TAURI_INTERNALS__: {} });
    expect(videoKind()).toBeNull();
  });

  it('refuses to start where it is not offered', async () => {
    const fakes = fakeBrowser([]);
    await expect(record(fakes)).rejects.toThrow('cannot record');
    expect(fakes.recorders).toHaveLength(0);
  });

  it('films the canvas and hands the video over as a download when stopped', async () => {
    const fakes = fakeBrowser(MP4);
    const told = await record(fakes);
    const recorder = fakes.recorders[0]!;
    expect(recorder.state).toBe('recording');
    expect(told.started).toBe(true);
    expect(recorder.options).toEqual({
      mimeType: 'video/mp4;codecs=avc1',
      videoBitsPerSecond: 1100 * 720 * 4,
      audioBitsPerSecond: 128_000,
    });
    // There is no Web Audio here, so it is a video of the picture alone.
    expect(fakes.added).toEqual([]);
    expect(told.ends).toEqual([]);

    vi.advanceTimersByTime(3_000);
    expect(told.times.at(-1)).toBe(3_000);
    stopVideo();
    expect(told.ends).toEqual([true]);
    expect(fakes.saved()).toEqual({ parts: [{ size: 64 }], type: 'video/mp4' });
    expect(fakes.link.download).toMatch(/^trinket-lava-lamp-\d{4}-\d\d-\d\d-\d{6}\.mp4$/);
    expect(fakes.link.click).toHaveBeenCalledOnce();
    expect(fakes.trackStops).toHaveBeenCalledOnce();
  });

  it('names a WebM for what it is', async () => {
    const fakes = fakeBrowser(['video/webm']);
    await record(fakes, 'spinner');
    stopVideo();
    expect(fakes.saved()?.type).toBe('video/webm');
    expect(fakes.link.download).toMatch(/^trinket-spinner-.*\.webm$/);
  });

  it('saves once, however many times it is stopped', async () => {
    const fakes = fakeBrowser(MP4);
    const told = await record(fakes);
    stopVideo();
    stopVideo();
    vi.advanceTimersByTime(LONGEST_MS * 2);
    expect(fakes.recorders[0]!.stops).toBe(1);
    expect(fakes.link.click).toHaveBeenCalledOnce();
    expect(told.ends).toEqual([true]);
  });

  it('stops by itself at two minutes and saves what it has', async () => {
    const fakes = fakeBrowser(MP4);
    const told = await record(fakes);
    vi.advanceTimersByTime(LONGEST_MS - 500);
    expect(told.ends).toEqual([]);
    vi.advanceTimersByTime(500);
    expect(told.ends).toEqual([true]);
    expect(fakes.link.click).toHaveBeenCalledOnce();
    // The clock has stopped with it.
    const said = told.times.length;
    vi.advanceTimersByTime(5_000);
    expect(told.times).toHaveLength(said);
  });

  it('ends when the canvas changes size, and not when it is only looked at', async () => {
    const fakes = fakeBrowser(MP4);
    const told = await record(fakes);
    fakes.resized();
    expect(told.ends).toEqual([]);
    fakes.canvas.width = 1400;
    fakes.resized();
    expect(told.ends).toEqual([true]);
    expect(fakes.link.click).toHaveBeenCalledOnce();
  });

  it('waits while the window is hidden, and does not count that time', async () => {
    const fakes = fakeBrowser(MP4);
    const told = await record(fakes);
    const recorder = fakes.recorders[0]!;
    vi.advanceTimersByTime(10_000);
    fakes.hide(true);
    expect(recorder.state).toBe('paused');
    vi.advanceTimersByTime(LONGEST_MS * 3);
    expect(told.ends).toEqual([]);
    expect(told.times.at(-1)).toBe(10_000);

    fakes.hide(false);
    expect(recorder.state).toBe('recording');
    vi.advanceTimersByTime(5_000);
    expect(told.times.at(-1)).toBe(15_000);
    vi.advanceTimersByTime(LONGEST_MS - 15_000);
    expect(told.ends).toEqual([true]);
  });

  it('can be stopped while the window is hidden', async () => {
    const fakes = fakeBrowser(MP4);
    const told = await record(fakes);
    fakes.hide(true);
    stopVideo();
    expect(told.ends).toEqual([true]);
    // Coming back finds nothing to start again.
    fakes.hide(false);
    expect(fakes.recorders[0]!.state).toBe('inactive');
  });

  it('does not count a window that was hidden while it was starting', async () => {
    const fakes = fakeBrowser(MP4);
    fakes.page.hidden = true;
    const told = await record(fakes);
    const recorder = fakes.recorders[0]!;
    expect(recorder.state).toBe('paused');
    vi.advanceTimersByTime(LONGEST_MS * 2);
    expect(told.ends).toEqual([]);
    expect(told.times.at(-1)).toBe(0);

    fakes.hide(false);
    expect(recorder.state).toBe('recording');
    vi.advanceTimersByTime(5_000);
    expect(told.times.at(-1)).toBe(5_000);
  });

  it('has the browser ask before the page is left with a recording in it', async () => {
    const fakes = fakeBrowser(MP4);
    expect(fakes.leaving()).toBe(false);
    await record(fakes);
    expect(fakes.leaving()).toBe(true);
    stopVideo();
    // Saved, so there is nothing left to lose.
    expect(fakes.leaving()).toBe(false);
  });

  it('records the sound it is given, and lets go of it at the end', async () => {
    const fakes = fakeBrowser(MP4);
    const close = vi.fn();
    sound.tap = { track: { kind: 'audio' }, close };
    await record(fakes);
    expect(fakes.added).toEqual([{ kind: 'audio' }]);
    expect(close).not.toHaveBeenCalled();
    stopVideo();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('goes without sound when none would start, and says when it is done', async () => {
    const fakes = fakeBrowser(MP4);
    const close = vi.fn();
    sound.tap = { track: null, close };
    const told = await record(fakes);
    expect(fakes.added).toEqual([]);
    // Nothing plays until the video is done, so the hold has to be let go.
    stopVideo();
    expect(told.ends).toEqual([true]);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('says so when there was nothing in it', async () => {
    const fakes = fakeBrowser(MP4);
    FakeRecorder.bytes = 0;
    const told = await record(fakes);
    stopVideo();
    expect(told.ends).toEqual([false]);
    expect(fakes.link.click).not.toHaveBeenCalled();
    expect(fakes.trackStops).toHaveBeenCalledOnce();
  });

  it('keeps what was recorded before the recorder failed', async () => {
    const fakes = fakeBrowser(MP4);
    const told = await record(fakes);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    fakes.recorders[0]!.onerror?.(new Error('encoder gone'));
    expect(told.ends).toEqual([true]);
    expect(fakes.link.click).toHaveBeenCalledOnce();
  });

  it('lets go of the canvas when the recorder cannot be made', async () => {
    const fakes = fakeBrowser(MP4);
    vi.stubGlobal(
      'MediaRecorder',
      class {
        static isTypeSupported = (): boolean => true;
        constructor() {
          throw new Error('no encoder');
        }
      },
    );
    await expect(record(fakes)).rejects.toThrow('no encoder');
    expect(fakes.trackStops).toHaveBeenCalledOnce();
  });

  it('records an odd-sized canvas at the even size below it, and an even one as it is', async () => {
    const fakes = fakeBrowser(MP4);
    await record(fakes);
    expect(fakes.constrained).not.toHaveBeenCalled();
    stopVideo();

    // Odd is what sets the picture ahead of the sound: see evenSized.
    fakes.canvas.width = 1101;
    fakes.canvas.height = 720;
    await record(fakes);
    expect(fakes.constrained).toHaveBeenCalledWith({ width: 1100, height: 720 });
    stopVideo();

    fakes.canvas.height = 903;
    await record(fakes);
    expect(fakes.constrained).toHaveBeenLastCalledWith({ width: 1100, height: 902 });
    expect(fakes.recorders.at(-1)!.state).toBe('recording');
  });

  it('records an odd-sized canvas as it is where no other size can be asked for', async () => {
    const fakes = fakeBrowser(MP4);
    fakes.canvas.width = 1101;
    fakes.constrained.mockRejectedValueOnce(new Error('cannot'));
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const told = await record(fakes);
    expect(told.started).toBe(true);
    expect(fakes.recorders[0]!.state).toBe('recording');
    warned.mockRestore();
  });

  it('lets go at once if it is left while the picture is being sized, answered or not', async () => {
    const fakes = fakeBrowser(MP4);
    fakes.canvas.height = 721;
    let sized = (): void => {};
    fakes.constrained.mockImplementationOnce(() => new Promise<void>((done) => (sized = done)));
    const close = vi.fn();
    sound.tap = { track: null, close };
    const starting = startVideo({
      canvas: fakes.canvas,
      toyId: 'spinner',
      onTime: () => {},
      onEnd: () => {},
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(fakes.constrained).toHaveBeenCalledTimes(1);

    // Back to the shelf. The sizing has still not answered, and may never.
    stopVideo();
    expect(fakes.trackStops).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(1);
    expect(await starting).toBe(false);

    // It answers long after, to nobody.
    vi.advanceTimersByTime(180_000);
    sized();
    await vi.advanceTimersByTimeAsync(0);
    expect(fakes.recorders).toHaveLength(0);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('gives a start up when the picture is not sized in a second, and can be started again', async () => {
    const fakes = fakeBrowser(MP4);
    fakes.canvas.width = 1101;
    fakes.constrained.mockImplementationOnce(() => new Promise<void>(() => {}));
    const close = vi.fn();
    sound.tap = { track: null, close };
    const starting = record(fakes);
    const failed = expect(starting).rejects.toThrow('could not be sized');
    await vi.advanceTimersByTimeAsync(1000);
    await failed;
    expect(fakes.recorders).toHaveLength(0);
    expect(fakes.trackStops).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(1);
    expect(fakes.leaving()).toBe(false);

    const told = await record(fakes);
    expect(told.started).toBe(true);
    expect(fakes.recorders[0]!.state).toBe('recording');
  });

  it('records at the size the canvas is once the sound has started, not at the click', async () => {
    const fakes = fakeBrowser(MP4);
    fakes.canvas.width = 1101;
    fakes.canvas.height = 721;
    let come = (): void => {};
    sound.wait = new Promise<void>((done) => (come = done));
    sound.tap = { track: { kind: 'audio' }, close: vi.fn() };
    const starting = record(fakes);
    // The window is resized while the sound is still starting.
    fakes.canvas.width = 1201;
    fakes.canvas.height = 801;
    come();
    const told = await starting;
    expect(fakes.constrained).toHaveBeenCalledTimes(1);
    expect(fakes.constrained).toHaveBeenCalledWith({ width: 1200, height: 800 });
    // Whoever watches the canvas is told its size once at the start. It is the size recorded.
    fakes.resized();
    expect(fakes.recorders[0]!.state).toBe('recording');
    expect(told.ends).toEqual([]);
  });

  it('lets go of a sound that comes after the toy was left', async () => {
    const fakes = fakeBrowser(MP4);
    const close = vi.fn();
    let come = (): void => {};
    sound.wait = new Promise<void>((done) => (come = done));
    sound.tap = { track: { kind: 'audio' }, close };
    const starting = startVideo({
      canvas: fakes.canvas,
      toyId: 'spinner',
      onTime: () => {},
      onEnd: () => {},
    });
    stopVideo();
    expect(await starting).toBe(false);
    expect(close).not.toHaveBeenCalled();
    come();
    await vi.advanceTimersByTimeAsync(0);
    expect(close).toHaveBeenCalledTimes(1);
    expect(fakes.recorders).toHaveLength(0);
  });

  it('lets go of the sound when the canvas cannot be filmed', async () => {
    const fakes = fakeBrowser(MP4);
    const close = vi.fn();
    // Sound that would not start: nothing plays anywhere until this is let go.
    sound.tap = { track: null, close };
    fakes.canvas.captureStream = () => {
      throw new Error('no capture');
    };
    await expect(record(fakes)).rejects.toThrow('no capture');
    expect(close).toHaveBeenCalledTimes(1);
    expect(fakes.recorders).toHaveLength(0);
    expect(fakes.leaving()).toBe(false);
  });

  it('never begins if it is stopped while the sound is starting', async () => {
    const fakes = fakeBrowser(MP4);
    const ends: boolean[] = [];
    const starting = startVideo({
      canvas: fakes.canvas,
      toyId: 'spinner',
      onTime: () => {},
      onEnd: (saved) => ends.push(saved),
    });
    // The toy is left, and its canvas with it, before the start has its answer.
    stopVideo();
    expect(await starting).toBe(false);
    expect(fakes.recorders).toHaveLength(0);
    expect(ends).toEqual([]);
    expect(fakes.link.click).not.toHaveBeenCalled();
  });

  it('ends the one before when another is started', async () => {
    const fakes = fakeBrowser(MP4);
    const first = await record(fakes);
    const second = await record(fakes, 'spinner');
    expect(first.ends).toEqual([true]);
    expect(second.ends).toEqual([]);
    expect(fakes.recorders[1]!.state).toBe('recording');
    stopVideo();
    expect(second.ends).toEqual([true]);
    expect(fakes.link.click).toHaveBeenCalledTimes(2);
  });
});
