import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  LONGEST_MS,
  startVideo,
  stopVideo,
  videoBitrate,
  videoClock,
  videoKind,
} from '../src/shell/video';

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
  hide(hidden: boolean): void;
  /** Tell whoever watches the canvas that its size may have changed. */
  resized(): void;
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
    readonly options: { mimeType: string; videoBitsPerSecond: number },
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
  const canvas = {
    width: 1100,
    height: 720,
    captureStream: () => ({ getTracks: () => [{ stop: trackStops }] }),
  };
  const link = { href: '', download: '', click: vi.fn() };
  let saved: { parts: unknown[]; type: string } | null = null;
  let onVisibility = (): void => {};
  let onResize = (): void => {};
  const page = {
    hidden: false,
    createElement: () => link,
    addEventListener: (_type: string, handler: () => void) => (onVisibility = handler),
    removeEventListener: () => (onVisibility = () => {}),
  };

  vi.stubGlobal('document', page);
  vi.stubGlobal('window', {});
  vi.stubGlobal('HTMLCanvasElement', { prototype: { captureStream: () => {} } });
  vi.stubGlobal(
    'MediaRecorder',
    class extends FakeRecorder {
      constructor(stream: unknown, options: { mimeType: string; videoBitsPerSecond: number }) {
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
    hide: (hidden) => {
      page.hidden = hidden;
      onVisibility();
    },
    resized: () => onResize(),
  };
}

const MP4 = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'];

describe('recording a video', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    stopVideo();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  /** Start one on the fakes, and gather what it says. */
  const record = (fakes: Fakes, toyId = 'lava-lamp') => {
    const told = { times: [] as number[], ends: [] as boolean[] };
    startVideo({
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
    fakeBrowser(['video/webm;codecs=vp8', 'video/webm']);
    expect(videoKind()).toEqual({ type: 'video/webm;codecs=vp8', extension: 'webm' });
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
  });

  it('refuses to start where it is not offered', () => {
    const fakes = fakeBrowser([]);
    expect(() => record(fakes)).toThrow('cannot record');
    expect(fakes.recorders).toHaveLength(0);
  });

  it('films the canvas and hands the video over as a download when stopped', () => {
    const fakes = fakeBrowser(MP4);
    const told = record(fakes);
    const recorder = fakes.recorders[0]!;
    expect(recorder.state).toBe('recording');
    expect(recorder.options).toEqual({
      mimeType: 'video/mp4;codecs=avc1',
      videoBitsPerSecond: 1100 * 720 * 4,
    });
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

  it('names a WebM for what it is', () => {
    const fakes = fakeBrowser(['video/webm']);
    record(fakes, 'spinner');
    stopVideo();
    expect(fakes.saved()?.type).toBe('video/webm');
    expect(fakes.link.download).toMatch(/^trinket-spinner-.*\.webm$/);
  });

  it('saves once, however many times it is stopped', () => {
    const fakes = fakeBrowser(MP4);
    const told = record(fakes);
    stopVideo();
    stopVideo();
    vi.advanceTimersByTime(LONGEST_MS * 2);
    expect(fakes.recorders[0]!.stops).toBe(1);
    expect(fakes.link.click).toHaveBeenCalledOnce();
    expect(told.ends).toEqual([true]);
  });

  it('stops by itself at two minutes and saves what it has', () => {
    const fakes = fakeBrowser(MP4);
    const told = record(fakes);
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

  it('ends when the canvas changes size, and not when it is only looked at', () => {
    const fakes = fakeBrowser(MP4);
    const told = record(fakes);
    fakes.resized();
    expect(told.ends).toEqual([]);
    fakes.canvas.width = 1400;
    fakes.resized();
    expect(told.ends).toEqual([true]);
    expect(fakes.link.click).toHaveBeenCalledOnce();
  });

  it('waits while the window is hidden, and does not count that time', () => {
    const fakes = fakeBrowser(MP4);
    const told = record(fakes);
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

  it('can be stopped while the window is hidden', () => {
    const fakes = fakeBrowser(MP4);
    const told = record(fakes);
    fakes.hide(true);
    stopVideo();
    expect(told.ends).toEqual([true]);
    // Coming back finds nothing to start again.
    fakes.hide(false);
    expect(fakes.recorders[0]!.state).toBe('inactive');
  });

  it('says so when there was nothing in it', () => {
    const fakes = fakeBrowser(MP4);
    FakeRecorder.bytes = 0;
    const told = record(fakes);
    stopVideo();
    expect(told.ends).toEqual([false]);
    expect(fakes.link.click).not.toHaveBeenCalled();
    expect(fakes.trackStops).toHaveBeenCalledOnce();
  });

  it('keeps what was recorded before the recorder failed', () => {
    const fakes = fakeBrowser(MP4);
    const told = record(fakes);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    fakes.recorders[0]!.onerror?.(new Error('encoder gone'));
    expect(told.ends).toEqual([true]);
    expect(fakes.link.click).toHaveBeenCalledOnce();
  });

  it('lets go of the canvas when the recorder cannot be made', () => {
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
    expect(() => record(fakes)).toThrow('no encoder');
    expect(fakes.trackStops).toHaveBeenCalledOnce();
  });

  it('ends the one before when another is started', () => {
    const fakes = fakeBrowser(MP4);
    const first = record(fakes);
    const second = record(fakes, 'spinner');
    expect(first.ends).toEqual([true]);
    expect(second.ends).toEqual([]);
    expect(fakes.recorders[1]!.state).toBe('recording');
    stopVideo();
    expect(second.ends).toEqual([true]);
    expect(fakes.link.click).toHaveBeenCalledTimes(2);
  });
});
