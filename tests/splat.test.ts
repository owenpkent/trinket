import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRng } from '../src/sdk/rng';
import splat from '../src/toys/splat';
import {
  MAX_BLOBS,
  PITCH_COS,
  PITCH_SIN,
  REACH,
  SCENE_H,
  SCENE_W,
  carry,
  createSplat,
  fall,
  frame,
  makeSplat,
  onThingAt,
  smear,
  squash,
  thingMask,
  type ThrowKind,
} from '../src/toys/splat/throw';
import { runToy } from './toy-harness';

const KINDS: ThrowKind[] = ['glob', 'balloon', 'bucket', 'spatter'];

describe('the shape a throw leaves', () => {
  it('fits in what the shader can take, and inside its own reach', () => {
    for (const kind of KINDS) {
      for (let seed = 1; seed <= 40; seed++) {
        const shape = createSplat();
        makeSplat(createRng(seed), shape, kind, 20 + seed * 3, 0.6, 0.8, (seed % 5) / 4);
        expect(shape.count).toBeGreaterThan(0);
        expect(shape.count).toBeLessThanOrEqual(MAX_BLOBS);
        for (let i = 0; i < shape.count; i++) {
          const [x, y, r] = shape.blobs.subarray(i * 4, i * 4 + 3);
          // Thinner than this and a drop falls between two pixels.
          expect(r).toBeGreaterThanOrEqual(1.5);
          expect(Math.hypot(x, y) + r * REACH).toBeLessThanOrEqual(shape.reach + 1e-3);
        }
      }
    }
  });

  it('sends the fingers of a balloon every way, however large it is', () => {
    // The two sizes the toy throws: a tap, and a full charge at the largest Size.
    for (const r of [71.7, 211.68]) {
      for (let seed = 1; seed <= 200; seed++) {
        const shape = createSplat();
        makeSplat(createRng(seed), shape, 'balloon', r, 1, 0, 0);
        const eighths = new Set<number>();
        for (let i = 0; i < shape.count; i++) {
          const [x, y, , free] = shape.blobs.subarray(i * 4, i * 4 + 4);
          // Loose drops scatter all round on their own and would hide a missing arm.
          if (free || Math.hypot(x, y) < r * 1.1) continue;
          eighths.add(Math.floor((Math.atan2(y, x) / (Math.PI * 2) + 1) * 8) % 8);
        }
        expect(eighths.size).toBe(8);
      }
    }
  });

  it('is the same for the same throw', () => {
    const one = createSplat();
    const two = createSplat();
    makeSplat(createRng(7), one, 'glob', 60, 1, 0, 0.5);
    makeSplat(createRng(7), two, 'glob', 60, 1, 0, 0.5);
    expect(Array.from(two.blobs)).toEqual(Array.from(one.blobs));
  });

  it('reaches farther the way a hard flick was going', () => {
    /** How far the paint lies ahead of the middle, and behind it, over many throws. */
    const spread = (stretch: number): [ahead: number, behind: number] => {
      let ahead = 0;
      let behind = 0;
      for (let seed = 1; seed <= 60; seed++) {
        const shape = createSplat();
        makeSplat(createRng(seed), shape, 'glob', 60, 1, 0, stretch);
        for (let i = 0; i < shape.count; i++) {
          ahead = Math.max(ahead, shape.blobs[i * 4]);
          behind = Math.max(behind, -shape.blobs[i * 4]);
        }
      }
      return [ahead, behind];
    };
    const [ahead, behind] = spread(1);
    const [straight] = spread(0);
    expect(ahead).toBeGreaterThan(behind * 1.3);
    expect(ahead).toBeGreaterThan(straight * 1.3);
  });

  it('has a body to run from, unless it is a spatter', () => {
    for (const kind of KINDS) {
      const shape = createSplat();
      makeSplat(createRng(3), shape, kind, 60, 1, 0, 0);
      if (kind === 'spatter') expect(shape.body).toBe(0);
      else expect(shape.body).toBeGreaterThanOrEqual(60);
    }
  });
});

describe('a throw', () => {
  it('goes straight in from a still hand, and farther from a faster one', () => {
    expect(carry(0)).toBe(0);
    expect(smear(0)).toBe(0);
    expect(carry(2000)).toBeGreaterThan(carry(1000));
    expect(smear(2000)).toBeGreaterThan(smear(1000));
    // However hard, it lands in the scene if it was let go in the middle of it.
    expect(carry(1e6)).toBeLessThan(Math.min(SCENE_W, SCENE_H) / 2);
    expect(smear(1e6)).toBe(1);
  });
});

describe('what a throw hit', () => {
  it('is told apart on the two sides of an outline, however close', () => {
    // The top of the ball at x 840 is near row 435: wall above it, thing below.
    const matter = new Float32Array(SCENE_W * SCENE_H * 4);
    for (let y = 435; y < SCENE_H; y++) matter[(y * SCENE_W + 840) * 4 + 1] = 1;
    const mask = new Uint8Array(SCENE_W * SCENE_H);
    thingMask(matter, mask);
    expect(onThingAt(mask, 840, 433)).toBe(false);
    expect(onThingAt(mask, 840, 437)).toBe(true);
    // A throw may be centred off the scene.
    expect(onThingAt(mask, 840, SCENE_H + 50)).toBe(true);
    expect(onThingAt(mask, -50, -50)).toBe(false);
  });
});

describe('which way paint runs', () => {
  const out = new Float32Array(2);
  // As the camera sees them: it looks down on the table by the pitch.
  const wall: [number, number] = [0, -PITCH_SIN];
  const table: [number, number] = [0, PITCH_COS];

  it('straight down a wall', () => {
    fall(...wall, out);
    expect(out[0]).toBeCloseTo(0, 6);
    expect(out[1]).toBeCloseTo(PITCH_COS, 6);
  });

  it('nowhere on the table', () => {
    fall(...table, out);
    expect(Math.hypot(out[0], out[1])).toBeLessThan(1e-6);
  });

  it('down and outward on the side of a ball, and never up', () => {
    for (let i = 0; i < 200; i++) {
      const angle = (i / 200) * Math.PI * 2;
      const lean = 0.1 + 0.8 * ((i * 7) % 10) * 0.1;
      const nx = Math.cos(angle) * lean;
      const ny = Math.sin(angle) * lean;
      fall(nx, ny, out);
      expect(out[1]).toBeGreaterThanOrEqual(-1e-6);
      expect(Math.hypot(out[0], out[1])).toBeLessThanOrEqual(1 + 1e-6);
      // On the upper half it runs away from the top, to whichever side it is on.
      if (ny > 0.05 && Math.abs(nx) > 0.05) expect(Math.sign(out[0])).toBe(Math.sign(nx));
    }
  });
});

describe('a splat on a surface that faces away', () => {
  const out = new Float32Array(3);

  it('is round where the surface faces the eye', () => {
    squash(0, 0, out);
    expect(out[2]).toBe(0);
  });

  it('is squeezed the way the surface faces, and never to a line', () => {
    squash(0.6, 0, out);
    expect(out[0]).toBeCloseTo(1, 6);
    expect(out[1]).toBeCloseTo(0, 6);
    expect(out[2]).toBeCloseTo(1 / 0.8 - 1, 5);
    // The screen has y down and the normal has it up.
    squash(0, 0.6, out);
    expect(out[0]).toBeCloseTo(0, 6);
    expect(out[1]).toBeCloseTo(-1, 6);
    squash(0.9999, 0, out);
    expect(out[2]).toBeLessThanOrEqual(1 / 0.3 - 1 + 1e-6);
  });
});

describe('how the scene lies in a window', () => {
  const out = new Float32Array(3);
  const sizes: Array<[number, number]> = [
    [1100, 535],
    [845, 720],
    [1920, 1080],
    [390, 500],
    [420, 140],
    [2200, 300],
    [300, 2200],
  ];

  it('covers it, with nothing beyond the edge of the scene in view', () => {
    for (const [width, height] of sizes) {
      frame(width, height, out);
      const [x, y, scale] = out;
      expect(x).toBeLessThanOrEqual(1e-6);
      expect(y).toBeLessThanOrEqual(1e-6);
      expect(x + SCENE_W * scale).toBeGreaterThanOrEqual(width - 1e-3);
      expect(y + SCENE_H * scale).toBeGreaterThanOrEqual(height - 1e-3);
      // And no larger than it must be: one way or the other it fits exactly.
      expect(Math.min(SCENE_W * scale - width, SCENE_H * scale - height)).toBeLessThan(1e-3);
    }
  });
});

describe('Splat, the toy', () => {
  afterEach(() => vi.unstubAllGlobals());
  vi.setConfig({ testTimeout: 60_000 });

  /** Every call that draws a splat onto the wall in the frames run by `during`. */
  const splats = (run: ReturnType<typeof runToy>, ticks: number): number => {
    let count = 0;
    for (let i = 0; i < ticks; i++) count += run.drawing().split('uCentre').length - 1;
    return count;
  };

  it('is painting the moment it opens, without being touched', () => {
    const run = runToy(splat);
    expect(splats(run, 150)).toBe(3);
  });

  it('throws one glob for one click, and it lands where it was clicked', () => {
    const run = runToy(splat);
    run.tick(150);
    run.event('move', 400, 300, 0);
    run.event('down', 400, 300, 1);
    run.tick(2);
    run.event('up', 400, 300, 0);
    let drawn = '';
    for (let i = 0; i < 30; i++) drawn += run.drawing();
    const landed = [...drawn.matchAll(/uniform2f\(uCentre,([-\d.]+),([-\d.]+)\)/g)];
    expect(landed).toHaveLength(1);
    const view = new Float32Array(3);
    frame(run.width, run.height, view);
    expect(Number(landed[0][1])).toBeCloseTo((400 - view[0]) / view[2], 2);
    expect(Number(landed[0][2])).toBeCloseTo((300 - view[1]) / view[2], 2);
  });

  it('flings a flick on past the place it was let go', () => {
    const run = runToy(splat);
    run.tick(150);
    run.event('move', 300, 300, 0);
    run.event('down', 300, 300, 1);
    run.tick();
    for (let i = 1; i <= 4; i++) {
      run.event('move', 300 + i * 40, 300, 1);
      run.tick();
    }
    run.event('up', 460, 300, 0);
    let drawn = '';
    for (let i = 0; i < 30; i++) drawn += run.drawing();
    const landed = [...drawn.matchAll(/uniform2f\(uCentre,([-\d.]+),([-\d.]+)\)/g)];
    expect(landed).toHaveLength(1);
    const view = new Float32Array(3);
    frame(run.width, run.height, view);
    expect(Number(landed[0][1])).toBeGreaterThan((460 - view[0]) / view[2] + 50);
    expect(Number(landed[0][2])).toBeCloseTo((300 - view[1]) / view[2], 0);
  });

  it('takes a click on a pot as a change of paint and not as a throw', () => {
    const run = runToy(splat);
    run.tick(150);
    // The third pot down the side.
    run.event('move', 30, 96 + 2 * 42, 0);
    run.event('down', 30, 96 + 2 * 42, 1);
    run.tick(2);
    run.event('up', 30, 96 + 2 * 42, 0);
    expect(splats(run, 30)).toBe(0);
    expect(run.host.params.view.str('ink')).toBe('#ffd93b');
  });

  it('changes paint with the wheel', () => {
    const run = runToy(splat);
    run.event('move', 500, 300, 0);
    run.tick();
    run.wheel(1);
    run.tick();
    expect(run.host.params.view.str('ink')).toBe('#ff8a1f');
    run.wheel(-2);
    run.tick();
    expect(run.host.params.view.str('ink')).toBe('#20232c');
  });

  it('keeps the paint when the wall changes and the window does, and not when the target does', () => {
    const run = runToy(splat);
    run.tick(150);
    const cleared = (drawn: string): boolean => drawn.includes('clear(');
    expect(cleared(run.drawing())).toBe(false);
    run.resize(700, 500);
    expect(cleared(run.drawing())).toBe(false);
    run.host.params.view.set('wall', 'tile');
    expect(cleared(run.drawing())).toBe(false);
    run.host.params.view.set('object', 'vase');
    expect(cleared(run.drawing())).toBe(true);
  });

  it('saves the whole scene, without the pots or the hand', () => {
    const run = runToy(splat);
    run.tick(10);
    const saved = run.saved();
    expect(saved).toContain(
      `renderbufferStorage(RENDERBUFFER,RGBA8,${SCENE_W}.0000,${SCENE_H}.0000)`,
    );
    expect(saved).not.toContain('drawArraysInstanced');
  });
});
