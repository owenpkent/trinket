import { vi } from 'vitest';
import { mountToy, type ToyHost } from '../src/shell/host';
import type { ToyDefinition } from '../src/sdk/types';
import { createParamStore } from '../src/sdk/params';

/**
 * Runs a real toy in the real host, with the browser faked under it: events go
 * in as the browser would send them, and everything the toy draws comes out as
 * a list of calls. Time moves only when a test says so, and the host's random
 * numbers are seeded, so two runs of the same events are identical.
 */

interface Image {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export interface ToyRun {
  readonly host: ToyHost;
  readonly width: number;
  readonly height: number;
  /** Send a pointer event, at canvas pixels, with this set of buttons held after it. */
  event(type: 'down' | 'move' | 'up' | 'leave', x: number, y: number, buttons: number): void;
  /** Run this many frames of one tick each. */
  tick(count?: number): void;
  /** Change the window's size, in CSS pixels. */
  resize(width: number, height: number): void;
  /** The last image the toy put on a canvas of its own. */
  picture(): Image;
  /** Every drawing call of one more frame, as text. */
  drawing(): string;
  /** Every drawing call that Save picture makes now, as text. */
  saved(): string;
  /** Turn the mouse wheel by this many notches, with the pointer where it is. */
  wheel(notches: number): void;
}

/** Call vi.unstubAllGlobals() after each test that uses this. */
export function runToy(
  toy: ToyDefinition,
  settings: Record<string, number | string | boolean> = {},
  size = { width: 1100, height: 720 },
  remembered?: ReadonlyMap<string, number | string | boolean>,
): ToyRun {
  let box = { ...size };
  let now = 1000;
  let frame: (now: number) => void = () => {};
  let onResize = (): void => {};
  let shown: Image | null = null;
  let calls: string[] | null = null;
  const listeners = new Map<string, (event: unknown) => void>();

  const makeImage = (width: number, height: number): Image => ({
    width,
    height,
    data: new Uint8ClampedArray(width * height * 4),
  });
  const print = (value: unknown): string => {
    if (typeof value === 'number') return value.toFixed(4);
    if (ArrayBuffer.isView(value)) return Array.from(value as Float32Array, print).join();
    return typeof value === 'object' ? '' : String(value);
  };

  /** A 2D or WebGL context, or a Path2D, that accepts anything and draws nothing. */
  const surface = (): unknown =>
    new Proxy({} as Record<string, unknown>, {
      get: (target, key: string) => {
        if (key in target) return target[key];
        if (key === 'createImageData') return makeImage;
        if (key === 'putImageData') return (image: Image) => (shown = image);
        if (key === 'measureText') return (text: string) => ({ width: text.length * 7 });
        if (key === 'getUniformLocation') return (_program: unknown, name: string) => name;
        // WebGL's constants, and its questions about whether a shader compiled.
        if (/^[A-Z][A-Z0-9_]*$/.test(key)) return key;
        if (/^get\w+Parameter$/.test(key)) return () => true;
        if (key === 'getExtension') return () => ({ loseContext: () => {} });
        if (key === 'getParameter')
          return (name: string) => (name === 'MAX_DRAW_BUFFERS' ? 8 : null);
        if (key === 'checkFramebufferStatus') return () => 'FRAMEBUFFER_COMPLETE';
        if (key.startsWith('create')) return () => ({ addColorStop: () => {} });
        return (...args: unknown[]) => {
          // A real canvas throws for this one, and the host then stops the toy.
          if ((key === 'arc' && Number(args[2]) < 0) || (key === 'ellipse' && Number(args[2]) < 0))
            throw new RangeError(`${key} with a negative radius: ${print(args[2])}`);
          // readPixels writes into its last argument. Printing a full-size
          // export would turn millions of unfilled bytes into a string.
          if (key === 'readPixels') args.pop();
          calls?.push(`${key}(${args.map(print).join()})`);
          return null;
        };
      },
      set: (target, key: string, value) => {
        calls?.push(`${key}=${print(value)}`);
        target[key] = value;
        return true;
      },
    });

  const canvas = () => {
    const context = surface();
    return {
      width: 0,
      height: 0,
      className: '',
      style: {},
      getContext: () => context,
      getBoundingClientRect: () => ({ left: 0, top: 0, ...box }),
      setPointerCapture: () => {},
      hasPointerCapture: () => false,
      releasePointerCapture: () => {},
      // Only the host's own canvas listens for anything.
      addEventListener: (type: string, handler: (event: unknown) => void) =>
        listeners.set(type, handler),
      removeEventListener: () => {},
      remove: () => {},
    };
  };

  vi.stubGlobal('document', {
    createElement: canvas,
    addEventListener: () => {},
    removeEventListener: () => {},
    hidden: false,
  });
  vi.stubGlobal('window', { devicePixelRatio: 1, addEventListener: () => {} });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        onResize = callback;
      }
      observe(): void {}
      disconnect(): void {}
    },
  );
  vi.stubGlobal('requestAnimationFrame', (callback: (now: number) => void) => {
    frame = callback;
    return 1;
  });
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.stubGlobal('performance', { now: () => now });
  vi.stubGlobal(
    'Path2D',
    class {
      constructor() {
        return surface() as object;
      }
    },
  );
  vi.stubGlobal(
    'ImageData',
    class {
      constructor(width: number, height: number) {
        Object.assign(this, makeImage(width, height));
      }
    },
  );

  // As the shell does it: the store comes first, with what was remembered in it.
  const store = createParamStore(toy.controls ?? []);
  for (const [id, value] of remembered ?? []) store.set(id, value);
  const host = mountToy(
    {
      appendChild: () => {},
      getBoundingClientRect: () => ({ left: 0, top: 0, ...box }),
    } as unknown as HTMLElement,
    toy,
    undefined,
    store,
  );
  for (const [id, value] of Object.entries(settings)) host.params.view.set(id, value);

  const tick = (count = 1): void => {
    for (let i = 0; i < count; i++) {
      // A hair over a tick, so rounding never leaves a frame without one.
      now += (1000 / (toy.tickRate ?? 60)) * 1.0001;
      frame(now);
    }
  };

  return {
    host,
    get width() {
      return host.canvas.width;
    },
    get height() {
      return host.canvas.height;
    },
    event: (type, x, y, buttons) =>
      listeners.get(`pointer${type}`)?.({
        clientX: (x * box.width) / host.canvas.width,
        clientY: (y * box.height) / host.canvas.height,
        buttons,
        pointerId: 1,
      }),
    tick,
    resize: (width, height) => {
      box = { width, height };
      onResize();
      tick();
    },
    picture: () => {
      if (!shown) throw new Error('The toy has not drawn an image yet.');
      return { ...shown, data: shown.data.slice() };
    },
    drawing: () => {
      calls = [];
      tick();
      const drawn = calls.join('\n');
      calls = null;
      return drawn;
    },
    saved: () => {
      calls = [];
      host.picture();
      const drawn = calls.join('\n');
      calls = null;
      return drawn;
    },
    wheel: (notches) =>
      listeners.get('wheel')?.({ deltaY: notches * 100, deltaMode: 0, preventDefault: () => {} }),
  };
}
