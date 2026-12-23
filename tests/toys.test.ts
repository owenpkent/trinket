import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createParamStore } from '../src/sdk/params';
import type { Pointer, ToyContext, ToyDefinition } from '../src/sdk/types';
import fallingSand from '../src/toys/falling-sand';
import zenGarden from '../src/toys/zen-garden';

/**
 * Real toys, run without a browser. Each paints its cells into an ImageData and
 * hands that to putImageData, so a fake canvas that keeps the last one is
 * enough to see what a toy has drawn.
 */
describe('toys that hold a drawing', () => {
  interface Image {
    width: number;
    height: number;
    data: Uint8ClampedArray;
  }
  let shown: Image;

  const makeImage = (width: number, height: number): Image => ({
    width,
    height,
    data: new Uint8ClampedArray(width * height * 4),
  });

  /** A 2D context that ignores drawing, apart from the images put into it. */
  const fakeContext = (): unknown =>
    new Proxy({} as Record<string, unknown>, {
      get: (target, key: string) => {
        if (key in target) return target[key];
        if (key === 'createImageData') return makeImage;
        if (key === 'putImageData') return (image: Image) => (shown = image);
        if (key.startsWith('create')) return () => ({ addColorStop: () => {} });
        return () => {};
      },
      set: (target, key: string, value) => {
        target[key] = value;
        return true;
      },
    });

  beforeEach(() => {
    vi.stubGlobal('document', {
      createElement: () => ({ width: 0, height: 0, getContext: fakeContext }),
    });
    vi.stubGlobal(
      'ImageData',
      class {
        constructor(width: number, height: number) {
          Object.assign(this, makeImage(width, height));
        }
      },
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  const open = (toy: ToyDefinition, settings: Record<string, number | string>) => {
    const params = createParamStore(toy.controls ?? []);
    for (const [id, value] of Object.entries(settings)) params.view.set(id, value);
    const pointer = {
      x: 0,
      y: 0,
      px: 0,
      py: 0,
      dx: 0,
      dy: 0,
      fromX: 0,
      fromY: 0,
      toX: 0,
      toY: 0,
      pressX: 0,
      pressY: 0,
      notches: 0,
      wheel: 0,
      inside: true,
      down: false,
      primary: false,
      secondary: false,
      pressed: false,
      released: false,
    } as Pointer;
    const context = {
      c2d: fakeContext(),
      surface: '2d',
      width: 600,
      height: 400,
      cssWidth: 600,
      cssHeight: 400,
      dpr: 1,
      time: 10,
      pointer,
      params: params.view,
      // No chance in it, so two renders of the same drawing are identical.
      rng: { next: () => 0.5, range: (a: number, b: number) => (a + b) / 2, int: (a: number) => a },
    };
    const instance = (toy.setup as (ctx: ToyContext) => ReturnType<ToyDefinition['setup']>)(
      context as unknown as ToyContext,
    );
    const tick = (): void => instance.update?.(1 / 60);
    const picture = (): Uint8ClampedArray => {
      instance.render(0);
      return shown.data.slice();
    };
    const resize = (width: number, height: number): void => {
      Object.assign(context, { width, height, cssWidth: width, cssHeight: height });
      instance.resize?.();
      tick();
      instance.render(0);
    };
    /** One tick with a button down between two points, while the cursor is elsewhere. */
    const drag = (
      button: 'primary' | 'secondary',
      from: [number, number],
      to: [number, number],
      cursor: [number, number] = to,
      pressed = false,
    ): void => {
      Object.assign(pointer, { down: true, [button]: true });
      Object.assign(pointer, { fromX: from[0], fromY: from[1], toX: to[0], toY: to[1] });
      Object.assign(pointer, { x: cursor[0], y: cursor[1] });
      if (pressed && button === 'primary') {
        Object.assign(pointer, { pressed: true, pressX: from[0], pressY: from[1] });
      }
      tick();
      Object.assign(pointer, { px: cursor[0], py: cursor[1], pressed: false });
      Object.assign(pointer, { down: false, primary: false, secondary: false });
    };
    return { params, tick, picture, resize, drag };
  };

  /** How many pixels of two pictures differ. */
  const changed = (a: Uint8ClampedArray, b: Uint8ClampedArray): number => {
    expect(a.length).toBe(b.length);
    let n = 0;
    for (let i = 0; i < a.length; i += 4) {
      if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2]) n++;
    }
    return n;
  };

  it('Falling Sand keeps what a smaller window cuts off, on every side', () => {
    const toy = open(fallingSand, { material: 'stone' });
    for (let i = 0; i < 300; i++) toy.tick();
    const blank = toy.picture();
    toy.drag('primary', [560, 40], [590, 40]);
    const drawn = toy.picture();
    expect(changed(blank, drawn)).toBeGreaterThan(20);

    // In steps, as a dragged window edge goes, and narrower than the drawing.
    for (const width of [560, 500, 420]) toy.resize(width, 250);
    toy.resize(600, 400);
    expect(changed(drawn, toy.picture())).toBe(0);

    // A coarser grain shows less of the picture too, and must give it back.
    toy.params.view.set('grain', 8);
    toy.tick();
    toy.params.view.set('grain', 3);
    toy.tick();
    expect(changed(drawn, toy.picture())).toBe(0);
  });

  it('Falling Sand clears the hidden part of the picture as well', () => {
    const toy = open(fallingSand, { material: 'stone' });
    toy.drag('primary', [560, 40], [590, 40]);
    toy.resize(420, 400);
    toy.params.trigger('clear');
    toy.resize(600, 400);
    const all = toy.picture();
    const first = all.slice(0, 3).join();
    for (let i = 0; i < all.length; i += 4) expect(all.slice(i, i + 3).join()).toBe(first);
  });

  it('Falling Sand erases only where the button was down', () => {
    const toy = open(fallingSand, { material: 'stone', brush: 4 });
    for (let i = 0; i < 300; i++) toy.tick();
    toy.drag('primary', [300, 40], [340, 40]);
    const drawn = toy.picture();
    // A right-click in empty space, with the cursor on the stone by the tick.
    toy.drag('secondary', [300, 100], [300, 100], [320, 40]);
    expect(changed(drawn, toy.picture())).toBe(0);
  });

  it('Zen Garden keeps the raked sand a smaller window cuts off', () => {
    const toy = open(zenGarden, { stones: 0 });
    const blank = toy.picture();
    toy.drag('primary', [540, 60], [545, 80], [545, 80], true);
    toy.drag('primary', [545, 80], [560, 340]);
    const drawn = toy.picture();
    expect(changed(blank, drawn)).toBeGreaterThan(200);
    for (const width of [560, 420]) toy.resize(width, 300);
    toy.resize(600, 400);
    expect(changed(drawn, toy.picture())).toBe(0);
  });

  it('Zen Garden does not rake along the way a hand moves off after a click', () => {
    const toy = open(zenGarden, { stones: 0 });
    const blank = toy.picture();
    toy.drag('primary', [200, 200], [200, 200], [400, 330], true);
    toy.tick();
    expect(changed(blank, toy.picture())).toBe(0);
  });
});
