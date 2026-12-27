import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRng } from '../src/sdk/rng';
import clouds from '../src/toys/clouds';
import {
  KINDS,
  OPENING,
  begin,
  blobOf,
  newMaking,
  nextKind,
  type Kind,
} from '../src/toys/clouds/kinds';
import * as passes from '../src/toys/clouds/passes';
import { ROUND, fitSky, newSky, skyAt } from '../src/toys/clouds/sky';
import { runToy, type ToyRun } from './toy-harness';

const LEFT = 1;
const RIGHT = 2;

/** Every value that a uniform is given in one frame of this. */
const given = (drawn: string, name: string): number[][] =>
  [...drawn.matchAll(new RegExp(`uniform\\w+\\(${name},([^)]*)\\)`, 'g'))].map((match) =>
    match[1].split(',').map(Number),
  );
const last = (run: ToyRun, name: string): number[] => given(run.drawing(), name).at(-1) ?? [];

describe('the hour of the day', () => {
  it('lights the clouds from the left at sunrise, from above at noon, from the right at sunset', () => {
    const [rise, noon, set] = [skyAt(6), skyAt(13), skyAt(20)];
    expect(rise.toLight[0]).toBeCloseTo(-1);
    expect(noon.toLight[0]).toBeCloseTo(0);
    expect(noon.toLight[1]).toBeCloseTo(1);
    expect(set.toLight[0]).toBeCloseTo(1);
    // And the sun is where the light comes from.
    expect(rise.sun[0]).toBeLessThan(-0.5);
    expect(set.sun[0]).toBeGreaterThan(0.5);
    expect(noon.sun[1]).toBeGreaterThan(rise.sun[1] + 0.5);
  });

  it('has the moon and the stars out at 21, and neither by day', () => {
    const night = skyAt(21);
    expect(night.night).toBe(1);
    expect(night.moon[2]).toBe(1);
    expect(Math.max(...night.sunLight)).toBe(0);
    // Moonlight is light all the same, from where the moon hangs.
    expect(Math.min(...night.light)).toBeGreaterThan(0.2);
    expect(Math.sign(night.toLight[0])).toBe(Math.sign(night.moon[0]));
    expect(night.toLight[1]).toBeGreaterThan(0);
    for (const hour of [7, 13, 19]) {
      expect(skyAt(hour).night).toBe(0);
      expect(skyAt(hour).moon[2]).toBe(0);
    }
  });

  it('never jumps while the dial glides from one hour to the next', () => {
    let before = skyAt(6);
    for (let hour = 6.01; hour <= 21; hour += 0.01) {
      const now = skyAt(hour);
      for (const part of ['zenith', 'horizon', 'light', 'shade', 'sunLight'] as const) {
        for (let c = 0; c < 3; c++) {
          expect(Math.abs(now[part][c] - before[part][c])).toBeLessThan(0.03);
        }
      }
      expect(Math.hypot(now.toLight[0], now.toLight[1])).toBeCloseTo(1);
      // The light changes over from the sun to the moon only while there is none.
      const turned = Math.hypot(
        now.toLight[0] - before.toLight[0],
        now.toLight[1] - before.toLight[1],
      );
      if (turned > 0.05) expect(Math.max(...now.light)).toBeLessThan(0.01);
      before = now;
    }
  });

  it('writes into the sky it is given, so a frame makes nothing to throw away', () => {
    const sky = newSky();
    expect(skyAt(9, sky)).toBe(sky);
    expect(sky.zenith[2]).toBeGreaterThan(0);
  });
});

describe('the sky behind the canvas', () => {
  it('shows its whole height, with the middle of the window as the middle', () => {
    for (const [w, h] of [
      [1920, 1080],
      [1100, 720],
      [400, 900],
      [420, 140],
    ]) {
      const fit = fitSky(w, h);
      expect(fit.view[1]).toBeCloseTo(1);
      expect(fit.view[0]).toBeCloseTo(w / h);
      expect(fit.x(w / 2)).toBeCloseTo(0);
      expect(fit.x(w) - fit.x(0)).toBeCloseTo(fit.view[0]);
      expect(fit.y(0)).toBeCloseTo(1);
      expect(fit.y(h)).toBeCloseTo(0);
    }
  });

  it('never comes round twice in one window, however wide', () => {
    const fit = fitSky(2600, 300);
    expect(fit.view[0]).toBeCloseTo(ROUND);
    expect(fit.view[1]).toBeLessThan(1);
    expect(fit.y(150)).toBeCloseTo(0.5);
    expect(fit.y(0)).toBeLessThan(1);
  });
});

describe('the kinds of cloud', () => {
  const ALL = Object.keys(KINDS) as Kind[];
  /** Every blob of one cloud of a kind, in the middle of the sky. */
  const cloudOf = (kind: Kind, seed: number, lean = 1) => {
    const rng = createRng(seed);
    const making = newMaking();
    begin(rng, making, kind, 2, lean);
    const [blob, shape] = [new Float32Array(4), new Float32Array(2)];
    const blobs = Array.from({ length: KINDS[kind].blobs }, (_, nth) => {
      blobOf(rng, making, nth, blob, 0, shape, 0);
      return { x: blob[0], y: blob[1], radius: blob[2], flat: shape[0], dense: shape[1] };
    });
    return { making, blobs };
  };
  const seeds = Array.from({ length: 25 }, (_, i) => i + 1);

  it('each keeps to the height that the picture draws as its kind', () => {
    for (const seed of seeds) {
      for (const { y, radius } of cloudOf('flock', seed).blobs) {
        expect(y).toBeGreaterThan(0.5);
        expect(y + radius).toBeLessThan(0.76);
      }
      for (const { y } of cloudOf('wisp', seed).blobs) {
        expect(y).toBeGreaterThan(0.7);
        // And under the bar that lies over the top of every toy.
        expect(y).toBeLessThan(0.92);
      }
      const heap = cloudOf('heap', seed);
      for (const { y, radius, flat } of heap.blobs) {
        expect(flat).toBeCloseTo(heap.making.base, 5);
        // Never much of it under the base, where the pass cuts it off flat.
        expect(y - radius * 0.55).toBeGreaterThanOrEqual(heap.making.base - 1e-6);
        expect(y).toBeGreaterThan(0.25);
      }
      const layer = cloudOf('layer', seed);
      const heights = layer.blobs.map(({ y }) => y);
      expect(Math.max(...heights) - Math.min(...heights)).toBeLessThan(0.12);
      const places = layer.blobs.map(({ x }) => x);
      expect(Math.max(...places) - Math.min(...places)).toBeGreaterThan(layer.making.wide * 0.8);
    }
  });

  it('a heap is highest in the middle', () => {
    let [middle, ends] = [0, 0];
    for (const seed of seeds) {
      const { making, blobs } = cloudOf('heap', seed);
      for (const { x, y } of blobs) {
        const across = Math.abs(x - 2) / (making.wide / 2);
        expect(across).toBeLessThanOrEqual(1);
        if (across < 0.25) middle = Math.max(middle, y - making.base);
        if (across > 0.8) ends = Math.max(ends, y - making.base);
      }
    }
    expect(middle).toBeGreaterThan(ends + 0.08);
  });

  it('a tower climbs from a dark base into the wisps, and spreads out there', () => {
    for (const seed of seeds) {
      const { making, blobs } = cloudOf('tower', seed);
      const column = blobs.slice(0, Math.floor(blobs.length * 0.7));
      const anvil = blobs.slice(column.length);
      const mean = (some: typeof blobs): number =>
        some.reduce((sum, { y }) => sum + y, 0) / some.length;
      // Bottom up, so that it is seen to grow.
      expect(mean(column.slice(-20))).toBeGreaterThan(mean(column.slice(0, 20)) + 0.25);
      for (const { y } of anvil) expect(y).toBeGreaterThan(0.72);
      const across = anvil.map(({ x }) => x);
      expect(Math.max(...across) - Math.min(...across)).toBeGreaterThan(making.wide * 1.2);
      // Only low down is it heavy enough to rain.
      const heavy = blobs.filter(({ dense }) => dense > 1.15);
      expect(heavy.length).toBeGreaterThan(5);
      for (const { y } of heavy) expect(y).toBeLessThan(0.55);
    }
  });

  it('nothing but a tower rains of itself', () => {
    for (const kind of ALL.filter((one) => one !== 'tower')) {
      for (const seed of seeds) {
        for (const { dense } of cloudOf(kind, seed).blobs) expect(dense).toBeLessThanOrEqual(0.9);
      }
    }
  });

  it('leans a wisp and an anvil the way the wind blows', () => {
    for (const kind of ['wisp', 'tower'] as const) {
      const [east, west] = [cloudOf(kind, 3, 1), cloudOf(kind, 3, -1)];
      const tail = east.blobs.length - 20;
      for (let i = tail; i < east.blobs.length; i++) {
        expect(east.blobs[i].x - 2).toBeCloseTo(-(west.blobs[i].x - 2));
        expect(east.blobs[i].y).toBeCloseTo(west.blobs[i].y);
      }
    }
  });

  it('makes a bit of each in a mixed sky, and one kind only when one is asked for', () => {
    const rng = createRng(11);
    const count = new Map<Kind, number>();
    for (let i = 0; i < 3000; i++) {
      const kind = nextKind(rng, 'mixed');
      count.set(kind, (count.get(kind) ?? 0) + 1);
    }
    for (const kind of ALL) expect(count.get(kind) ?? 0).toBeGreaterThan(150);
    expect(count.get('heap')).toBe(Math.max(...count.values()));
    expect(new Set(OPENING.mixed)).toEqual(new Set(ALL));
    for (const kind of ALL) {
      expect(nextKind(rng, kind)).toBe(kind);
      expect(new Set(OPENING[kind])).toEqual(new Set([kind]));
    }
  });
});

describe('the shaders', () => {
  const sources = Object.values(passes).filter((source) => typeof source === 'string');

  it('never give smoothstep its edges the wrong way round, which GLSL leaves undefined', () => {
    const number = String.raw`\s*(-?[\d.]+)\s*`;
    const ramp = new RegExp(String.raw`smoothstep\(${number},${number},`, 'g');
    const ramps = sources.flatMap((source) => [...source.matchAll(ramp)]);
    expect(ramps.length).toBeGreaterThanOrEqual(8);
    expect(ramps.filter(([, low, high]) => Number(low) >= Number(high)).map(String)).toEqual([]);
  });

  it('give every pattern a whole number of cells round the sky, so none of them has a join', () => {
    // A pattern is read at a place times a scale, and told how many cells go round.
    const read = /(?:noise|heap)\([pf] \* ([\d.]+)(?: [-+] (?:vec2\([^)]*\)|\w+))?, ([\d.]+)\)/g;
    const streak = /\* ([\d.]+), f\.y[^;]*?, ([\d.]+)\)/g;
    // The fibres of a wisp: a scale across of its own, and then the first read of it.
    const fibres = /f \* vec2\(([\d.]+), [\d.]+\)[^;]*;[^;]*?noise\(g, ([\d.]+)\)/g;
    const patterns = sources.flatMap((source) => [
      ...source.matchAll(read),
      ...source.matchAll(streak),
      ...source.matchAll(fibres),
    ]);
    expect(patterns.length).toBeGreaterThanOrEqual(10);
    for (const [, scale, cells] of patterns) {
      expect(
        Math.abs(Number(scale) * ROUND - Number(cells)),
        `at a scale of ${scale}`,
      ).toBeLessThan(1e-9);
    }
  });
});

describe('Clouds', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('puffs with the left button, wipes with the right, and does nothing without one', () => {
    const run = runToy(clouds);
    run.event('move', 500, 300, 0);
    run.tick(3);
    run.event('move', 540, 300, 0);
    const hover = run.drawing();
    expect(given(hover, 'uHand').at(-1)?.[0]).toBe(0);
    expect(given(hover, 'uStir').at(-1)?.[2]).toBe(0);
    // The ring still shows where it would puff, and how wide.
    expect(given(hover, 'uCursor').at(-1)?.[3]).toBeGreaterThan(0);
    expect(given(hover, 'uCursor').at(-1)?.[2]).toBeCloseTo(0.06);

    run.event('down', 540, 300, LEFT);
    run.tick();
    // Held still, it goes on puffing: that is how a cloud gets heavy enough to rain.
    expect(last(run, 'uHand')[0]).toBe(1);
    run.event('up', 540, 300, 0);
    run.tick();
    expect(last(run, 'uHand')[0]).toBe(0);

    run.event('down', 540, 300, RIGHT);
    run.tick();
    expect(last(run, 'uHand')[0]).toBe(-1);
    run.event('up', 540, 300, 0);
    run.tick();
    expect(last(run, 'uHand')[0]).toBe(0);
  });

  it('leaves the air still under a slow hand, and drags it along with a fast one', () => {
    const run = runToy(clouds);
    run.event('move', 400, 300, 0);
    run.event('down', 400, 300, LEFT);
    run.tick(2);
    run.event('move', 403, 300, LEFT);
    expect(last(run, 'uStir')[2]).toBe(0);
    run.event('move', 470, 300, LEFT);
    const [x, y, takes] = last(run, 'uStir');
    expect(takes).toBeGreaterThan(0.4);
    expect(x).toBeGreaterThan(0);
    expect(y).toBeCloseTo(0);
    // No faster than the air can be dragged, however fast the hand.
    expect(x).toBeLessThanOrEqual(1.6 + 1e-3);
  });

  it('puts the hand in the sky as the wind has carried it', () => {
    const still = runToy(clouds, { wind: 0 });
    still.event('move', 500, 300, 0);
    still.event('down', 500, 300, LEFT);
    still.tick(2);
    const [x, y] = last(still, 'uWay');
    expect(x).toBeCloseTo((500 - 550) / 720, 3);
    expect(y).toBeCloseTo(0.5 + 60 / 720, 3);
    still.tick(19);
    expect(last(still, 'uWay')[0]).toBeCloseTo(x, 3);

    vi.unstubAllGlobals();
    const windy = runToy(clouds, { wind: 4 });
    windy.event('move', 500, 300, 0);
    windy.event('down', 500, 300, LEFT);
    windy.tick(2);
    const before = last(windy, 'uWay')[0];
    windy.tick(19);
    // The sky has gone on under a hand that held still: 20 ticks at 0.06 a second.
    expect(last(windy, 'uWay')[0] - before).toBeCloseTo(-0.02, 3);
    expect(last(windy, 'uShift')[0]).toBeGreaterThan(0);
  });

  it('does not puff from where the cursor left to where it comes back', () => {
    const run = runToy(clouds);
    run.event('move', 100, 100, 0);
    run.tick(3);
    run.event('leave', 0, 0, 0);
    run.tick(3);
    run.event('move', 1000, 600, 0);
    run.event('down', 1000, 600, LEFT);
    const [fromX, fromY, toX, toY] = last(run, 'uWay');
    expect([fromX, fromY]).toEqual([toX, toY]);
    expect(toX).toBeGreaterThan(0.5);
  });

  it('takes the width of a puff from the wheel, within its limits', () => {
    const run = runToy(clouds);
    const puff = (): unknown => run.host.params.view.num('puff');
    run.event('move', 500, 300, 0);
    run.wheel(-1);
    run.tick();
    expect(puff()).toBe(70);
    run.wheel(2);
    run.tick();
    expect(puff()).toBe(50);
    for (let i = 0; i < 9; i++) run.wheel(1);
    run.tick();
    expect(puff()).toBe(20);
    for (let i = 0; i < 20; i++) run.wheel(-1);
    run.tick();
    expect(puff()).toBe(120);
  });

  it('a resize, or showing the controls, does not touch the sky', () => {
    const run = runToy(clouds);
    run.tick(5);
    expect(last(run, 'uView')).toEqual([1100 / 720, 1].map((n) => Number(n.toFixed(4))));
    run.resize(1100, 500);
    const drawn = run.drawing();
    expect(drawn).not.toContain('texStorage2D');
    expect(drawn).not.toContain('blitFramebuffer');
    expect(drawn).not.toContain('clear(');
    expect(given(drawn, 'uView').at(-1)).toEqual([2.2, 1]);
  });

  it('lets the sun glide to the hour that is set', () => {
    const run = runToy(clouds);
    run.tick(2);
    const evening = last(run, 'uToLight');
    expect(evening[0]).toBeGreaterThan(0.8);
    run.host.params.view.set('hour', 13);
    const moving = last(run, 'uToLight');
    expect(moving[0]).toBeLessThan(evening[0]);
    expect(moving[0]).toBeGreaterThan(0.5);
    run.tick(400);
    const noon = last(run, 'uToLight');
    expect(noon[0]).toBeCloseTo(0, 2);
    expect(noon[1]).toBeCloseTo(1, 2);
  });

  /** How many blobs of its own the sky lays down over these ticks, looking at each fifth. */
  const laid = (run: ToyRun, looks: number): number => {
    let count = 0;
    for (let i = 0; i < looks; i++) {
      run.tick(4);
      const blobs = given(run.drawing(), 'uBlobs').at(-1) ?? [];
      expect(blobs.length).toBe(passes.BLOBS * 4);
      for (let slot = 0; slot < passes.BLOBS; slot++) if (blobs[slot * 4 + 3] > 0) count++;
    }
    return count;
  };

  it('makes clouds of its own, unless Clouds is at 0', () => {
    expect(laid(runToy(clouds, { cover: 8 }), 500)).toBeGreaterThan(10);
    vi.unstubAllGlobals();
    expect(laid(runToy(clouds, { cover: 0 }), 500)).toBe(0);
  });

  it('opens on a bare sky when Clouds was left at 0', () => {
    // Setup is over before drawing() can listen, so listen from inside it.
    const opening: number[] = [];
    const listening: typeof clouds = {
      ...clouds,
      setup(ctx) {
        const gl = ctx.gl as unknown as Record<string, unknown>;
        gl.uniform4fv = (name: string, blobs: Float32Array) => {
          if (name !== 'uBlobs') return;
          for (let i = 3; i < blobs.length; i += 4) if (blobs[i] > 0) opening.push(blobs[i]);
        };
        const instance = clouds.setup(ctx);
        delete gl.uniform4fv;
        return instance;
      },
    };
    runToy(listening);
    expect(opening.length).toBeGreaterThan(100);
    opening.length = 0;
    vi.unstubAllGlobals();
    const bare = runToy(listening, {}, undefined, new Map([['cover', 0]]));
    expect(opening.length).toBe(0);
    expect(laid(bare, 1)).toBe(0);
  });

  /** The heights of the blobs laid over these ticks. */
  const heights = (run: ToyRun, ticks: number): number[] => {
    const found: number[] = [];
    for (let i = 0; i < ticks; i++) {
      const blobs = given(run.drawing(), 'uBlobs').at(-1) ?? [];
      for (let slot = 0; slot < passes.BLOBS; slot++) {
        if (blobs[slot * 4 + 3] > 0) found.push(blobs[slot * 4 + 1]);
      }
    }
    return found;
  };

  it('stops a cloud that was still swelling when Clouds is turned to 0', () => {
    const run = runToy(clouds);
    run.host.params.view.set('sky', 'tower');
    expect(heights(run, 20).length).toBeGreaterThan(0);
    run.host.params.view.set('cover', 0);
    expect(heights(run, 600)).toEqual([]);
  });

  it('stops a cloud that was still swelling when the sky is cleared', () => {
    const run = runToy(clouds, { cover: 8 });
    let waited = 0;
    while (laid(run, 1) === 0 && waited++ < 1000);
    expect(waited).toBeLessThan(1000);
    run.host.params.trigger('clear');
    expect(laid(run, 100)).toBe(0);
  });

  it('sets clouds of another kind swelling at once when another sky is asked for', () => {
    const run = runToy(clouds);
    expect(heights(run, 30)).toEqual([]);
    run.host.params.view.set('sky', 'wisp');
    const wisps = heights(run, 60);
    expect(wisps.length).toBeGreaterThan(8);
    expect(Math.min(...wisps)).toBeGreaterThan(0.7);

    // With Clouds at 0 the sky makes nothing, whatever it is asked for.
    vi.unstubAllGlobals();
    const bare = runToy(clouds, { cover: 0 });
    bare.host.params.view.set('sky', 'tower');
    expect(heights(bare, 60)).toEqual([]);
  });

  /** Ask for one sky after another, a third of a second apart. */
  const askFor = (run: ToyRun, ...skies: string[]): void => {
    for (const sky of skies) {
      run.tick(20);
      run.host.params.view.set('sky', sky);
    }
  };

  it('answers every sky that is asked for, however fast they follow', () => {
    const run = runToy(clouds);
    askFor(run, 'heap', 'tower', 'layer', 'wisp');
    const high = heights(run, 60).filter((y) => y > 0.7);
    expect(high.length).toBeGreaterThan(8);
  });

  it('keeps both clouds of a new sky when every other one has longer to go', () => {
    const run = runToy(clouds);
    // Towers and layers all take more blobs than a wisp does, even a new one.
    askFor(run, 'tower', 'layer', 'tower', 'wisp');
    const high = heights(run, 60).filter((y) => y > 0.7);
    // One wisp alone lays 8 in this time.
    expect(high.length).toBeGreaterThan(12);
  });

  it('saves the picture without the ring round the cursor', () => {
    const run = runToy(clouds);
    run.event('move', 500, 300, 0);
    run.tick();
    run.event('move', 510, 300, 0);
    run.tick();
    expect(last(run, 'uCursor')[3]).toBeGreaterThan(0);
    expect(given(run.saved(), 'uCursor').at(-1)?.[3]).toBe(0);
  });
});
