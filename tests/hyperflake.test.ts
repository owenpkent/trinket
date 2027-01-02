import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRng, fitCanvas, TAU } from '../src/sdk';
import hyperflake, { MAX_TURN } from '../src/toys/hyperflake';
import {
  BORN,
  GROWN,
  growFlake,
  MAX_DETAIL,
  MAX_PLANES,
  MAX_SEGMENTS,
  PLANE,
  SEGMENT_FLOATS,
  segmentCount,
  shadow,
  viewWeights,
} from '../src/toys/hyperflake/flake';
import { runToy, type ToyRun } from './toy-harness';

// These run a whole toy, which takes a busy CI machine several times as long.
vi.setConfig({ testTimeout: 60_000 });

const EVERY_KIND: [planes: number, detail: number][] = [];
for (let planes = 2; planes <= MAX_PLANES; planes++)
  for (let detail = 1; detail <= MAX_DETAIL; detail++) EVERY_KIND.push([planes, detail]);

const grown = (planes: number, detail: number, seed = 7) => {
  const segments = new Float32Array(MAX_SEGMENTS * SEGMENT_FLOATS);
  const flake = growFlake(segments, createRng(seed), planes, detail);
  return { segments, ...flake };
};

/** A view from anywhere: the place the cursor points from, and how far it has spun. */
const viewFrom = (planes: number, mx: number, my: number, spin = 0): Float32Array => {
  const view = new Float32Array(MAX_PLANES * 2);
  viewWeights(view, planes, mx, my, spin);
  return view;
};
const SOME_VIEWS: [mx: number, my: number, spin: number][] = [
  [0, 0, 0],
  [0.4, 0, 0],
  [0.9, -0.6, 1.1],
  [-1.7, 2.3, 4],
  [3.1, 0.2, -2],
];

describe('the crystal', () => {
  it('has as many segments as it leaves room for', () => {
    for (const [planes, detail] of EVERY_KIND) {
      expect(grown(planes, detail).count).toBe(segmentCount(planes, detail));
      expect(segmentCount(planes, detail)).toBeLessThanOrEqual(MAX_SEGMENTS);
    }
  });

  it('keeps each segment to the planes it has', () => {
    for (const [planes, detail] of EVERY_KIND) {
      const { segments, count } = grown(planes, detail);
      for (let s = 0; s < count; s++) {
        const o = s * SEGMENT_FLOATS;
        expect(segments[o + PLANE]).toBeLessThan(planes);
        for (let i = planes * 2; i < MAX_PLANES * 2; i++) {
          expect(Math.abs(segments[o + i])).toBe(0);
          expect(Math.abs(segments[o + MAX_PLANES * 2 + i])).toBe(0);
        }
      }
    }
  });

  // The whole point: it is turned through dimensions the screen does not have,
  // and what the screen shows is a six-sided flake the whole way round.
  it('casts a six-sided shadow from every view', () => {
    const [c, s] = [Math.cos(TAU / 6), Math.sin(TAU / 6)];
    for (const [planes, detail] of EVERY_KIND) {
      const { segments, count } = grown(planes, detail);
      const arm = count / 6;
      for (const [mx, my, spin] of SOME_VIEWS) {
        const view = viewFrom(planes, mx, my, spin);
        let worst = 0;
        for (let i = 0; i < count - arm; i++) {
          for (const end of [0, MAX_PLANES * 2]) {
            const [x, y] = shadow(segments, i * SEGMENT_FLOATS + end, view);
            const [nx, ny] = shadow(segments, (i + arm) * SEGMENT_FLOATS + end, view);
            worst = Math.max(worst, Math.hypot(nx - (c * x - s * y), ny - (s * x + c * y)));
          }
        }
        expect(worst).toBeLessThan(1e-5);
      }
    }
  });

  // Seen from along a line of symmetry, the two sides of every arm match, as
  // they do in ice. Seen from elsewhere it is a pinwheel, which ice never is.
  it('is its own mirror image when the view is not turned', () => {
    const { segments, count } = grown(3, 2);
    const view = viewFrom(3, 0.8, 0);
    const ends = (i: number): number[] => [
      ...shadow(segments, i * SEGMENT_FLOATS, view),
      ...shadow(segments, i * SEGMENT_FLOATS + MAX_PLANES * 2, view),
    ];
    const cell = (x: number, y: number): string => `${Math.round(x * 500)},${Math.round(y * 500)}`;
    const byMiddle = new Map<string, number[][]>();
    for (let i = 0; i < count; i++) {
      const [ax, ay, bx, by] = ends(i);
      const key = cell((ax + bx) / 2, (ay + by) / 2);
      byMiddle.set(key, [...(byMiddle.get(key) ?? []), [ax, ay, bx, by]]);
    }
    const near = (a: number[], b: number[]): boolean =>
      a.every((v, i) => Math.abs(v - b[i]) < 1e-5);
    let unmatched = 0;
    for (let i = 0; i < count; i++) {
      const [ax, ay, bx, by] = ends(i);
      const [mx, my] = [(ax + bx) / 2, -(ay + by) / 2];
      let found = false;
      for (let dx = -1; dx <= 1 && !found; dx++)
        for (let dy = -1; dy <= 1 && !found; dy++)
          found = (byMiddle.get(cell(mx + dx / 500, my + dy / 500)) ?? []).some(
            (other) => near(other, [ax, -ay, bx, -by]) || near(other, [bx, -by, ax, -ay]),
          );
      if (!found) unmatched++;
    }
    expect(unmatched).toBe(0);
  });

  // The toy fits the flake to the window by this.
  it('never casts a shadow wider than itself', () => {
    for (const [planes, detail] of EVERY_KIND) {
      const { segments, count, radius } = grown(planes, detail);
      for (const [mx, my, spin] of SOME_VIEWS) {
        const view = viewFrom(planes, mx, my, spin);
        let widest = 0;
        for (let i = 0; i < count; i++)
          widest = Math.max(
            widest,
            Math.hypot(...shadow(segments, i * SEGMENT_FLOATS + MAX_PLANES * 2, view)),
          );
        expect(widest).toBeLessThanOrEqual(radius + 1e-5);
      }
    }
  });

  it('grows from the middle, and is whole when its furthest twig is', () => {
    for (const [planes, detail] of EVERY_KIND) {
      const { segments, count } = grown(planes, detail);
      let last = 0;
      let first = 1;
      for (let s = 0; s < count; s++) {
        const o = s * SEGMENT_FLOATS;
        expect(segments[o + BORN]).toBeGreaterThanOrEqual(0);
        expect(segments[o + GROWN]).toBeGreaterThan(segments[o + BORN]);
        last = Math.max(last, segments[o + GROWN]);
        first = Math.min(first, segments[o + BORN]);
      }
      expect(last).toBeCloseTo(1, 6);
      expect(first).toBe(0);
    }
  });

  it('is the same flake from the same numbers, and another from the next', () => {
    const rng = createRng(3);
    const one = new Float32Array(MAX_SEGMENTS * SEGMENT_FLOATS);
    const two = new Float32Array(MAX_SEGMENTS * SEGMENT_FLOATS);
    growFlake(one, rng, 3, 2);
    growFlake(two, rng, 3, 2);
    expect(Array.from(grown(3, 2, 3).segments)).toEqual(Array.from(one));
    expect(Array.from(two)).not.toEqual(Array.from(one));
  });
});

describe('the view of it', () => {
  // A stretch would be a different crystal. A turn is the same one, seen from elsewhere.
  it('is a turn and never a stretch', () => {
    for (let planes = 2; planes <= MAX_PLANES; planes++) {
      for (const [mx, my, spin] of SOME_VIEWS) {
        const view = viewFrom(planes, mx, my, spin);
        expect(view.reduce((sum, v) => sum + v * v, 0)).toBeCloseTo(1, 5);
        for (let i = planes * 2; i < MAX_PLANES * 2; i++) expect(Math.abs(view[i])).toBe(0);
      }
    }
  });

  it('shows the first plane alone from the middle, and the last from far off', () => {
    for (let planes = 2; planes <= MAX_PLANES; planes++) {
      expect(Array.from(viewFrom(planes, 0, 0)).slice(0, 2)).toEqual([1, 0]);
      const far = viewFrom(planes, 40, 0);
      expect(Math.hypot(far[planes * 2 - 2], far[planes * 2 - 1])).toBeGreaterThan(0.99);
    }
  });
});

/** The numbers a frame gave the shader under this name. */
const given = (drawing: string, name: string): number[] => {
  const line = drawing.split('\n').find((each) => each.includes(`(${name},`));
  if (!line) throw new Error(`Nothing was given for ${name}.`);
  return line
    .slice(line.indexOf(',') + 1, -1)
    .split(',')
    .map(Number);
};
const middleOf = (run: ToyRun): [number, number] => {
  const { x, y } = fitCanvas({ width: run.width, height: run.height, dpr: 1 }, 2, 2, 20, true);
  return [x, y];
};

describe('the Hyperflake toy', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('draws every kind of flake, in a large window and the smallest', () => {
    for (const size of [
      { width: 1100, height: 720 },
      { width: 420, height: 140 },
    ]) {
      for (const [planes, detail] of EVERY_KIND) {
        const run = runToy(hyperflake, { dimensions: String(planes * 2), detail }, size);
        run.tick(3);
        const drawing = run.drawing();
        expect(drawing).toContain(
          `drawArraysInstanced(TRIANGLE_STRIP,0.0000,4.0000,${segmentCount(planes, detail)}.0000)`,
        );
        vi.unstubAllGlobals();
      }
    }
  });

  // Instant: something of it is there in the first frame, and more in the next.
  it('is growing from the frame it opens', () => {
    const run = runToy(hyperflake);
    const first = given(run.drawing(), 'uGrow')[0];
    run.tick(20);
    const later = given(run.drawing(), 'uGrow')[0];
    expect(first).toBeGreaterThan(0.2);
    expect(later).toBeGreaterThan(first);
    run.tick(240);
    expect(given(run.drawing(), 'uGrow')[0]).toBe(1);
  });

  it('turns when left alone, and to where the cursor points', () => {
    const run = runToy(hyperflake);
    run.tick(5);
    const before = given(run.drawing(), 'uView0');
    run.tick(120);
    const drifted = given(run.drawing(), 'uView0');
    expect(drifted).not.toEqual(before);

    // At the middle, the first plane is all there is to see.
    const [x, y] = middleOf(run);
    run.event('move', x, y, 0);
    run.tick(240);
    const [ax, ay, bx, by] = given(run.drawing(), 'uView0');
    expect(Math.hypot(ax, ay)).toBeGreaterThan(0.99);
    expect(Math.hypot(bx, by)).toBeLessThan(0.15);

    // Well out to one side, it is mostly the last.
    run.event('move', x + 320, y, 0);
    run.tick(240);
    const [, , cx, cy] = given(run.drawing(), 'uView1');
    const last = given(run.drawing(), 'uView1').slice(0, 2);
    expect(Math.hypot(cx, cy)).toBe(0);
    expect(Math.hypot(last[0], last[1])).toBeGreaterThan(Math.hypot(ax, ay) * 0.5);
  });

  it('stays where the cursor left it when it does not drift', () => {
    const run = runToy(hyperflake, { drift: 0 });
    const [x, y] = middleOf(run);
    run.event('move', x + 90, y - 40, 0);
    run.tick(240);
    const held = given(run.drawing(), 'uView0');
    run.event('leave', x + 90, y - 40, 0);
    run.tick(240);
    const after = given(run.drawing(), 'uView0');
    for (let i = 0; i < 4; i++) expect(after[i]).toBeCloseTo(held[i], 3);
  });

  it('melts on a click and grows another flake', () => {
    const run = runToy(hyperflake);
    run.tick(200);
    expect(given(run.drawing(), 'uGrow')[0]).toBe(1);
    const [x, y] = middleOf(run);
    run.event('down', x, y, 1);
    run.event('up', x, y, 0);
    let least = 1;
    let regrown = false;
    for (let i = 0; i < 60; i++) {
      const drawing = run.drawing();
      least = Math.min(least, given(drawing, 'uGrow')[0]);
      regrown ||= drawing.includes('bufferSubData(');
    }
    expect(least).toBeLessThan(0.05);
    expect(regrown).toBe(true);
    run.tick(240);
    expect(given(run.drawing(), 'uGrow')[0]).toBe(1);
  });

  // On a touch screen there is no steering without a finger down, so a press
  // that moves is steering, and the flake being looked at is kept.
  it('keeps its flake through a drag', () => {
    const run = runToy(hyperflake);
    run.tick(200);
    const [x, y] = middleOf(run);
    run.event('down', x, y, 1);
    run.tick(2);
    for (let i = 1; i <= 10; i++) {
      run.event('move', x + i * 12, y, 1);
      run.tick();
    }
    run.event('up', x + 120, y, 0);
    for (let i = 0; i < 60; i++) {
      const drawing = run.drawing();
      expect(given(drawing, 'uGrow')[0]).toBe(1);
      expect(drawing).not.toContain('bufferSubData(');
    }
    // It was steered all the same: out there, the first plane is no longer all there is.
    const [ax, ay] = given(run.drawing(), 'uView0');
    expect(Math.hypot(ax, ay)).toBeLessThan(0.9);
  });

  // A finger that lifts also leaves, and all of that can arrive before a tick.
  it('is steered by a swipe that is over before the next tick', () => {
    const swipe = (by: number): number[] => {
      const run = runToy(hyperflake, { drift: 0 });
      run.tick(200);
      const [x, y] = middleOf(run);
      run.event('down', x, y, 1);
      run.tick(5);
      run.event('move', x + by, y, 1);
      run.event('up', x + by, y, 0);
      run.event('leave', x + by, y, 0);
      run.tick(3);
      const view = given(run.drawing(), 'uView0');
      vi.unstubAllGlobals();
      return view;
    };
    // To the right there is more of the second plane than to the left.
    expect(swipe(120)[2]).toBeGreaterThan(swipe(-120)[2] + 0.05);
  });

  // A flake with six arms that spun as fast as a wheel can be turned would
  // flicker. However the wheel is turned, it stays a slow thing.
  it('never spins faster than its limit, and runs down when the wheel stops', () => {
    const run = runToy(hyperflake);
    const [x, y] = middleOf(run);
    run.event('move', x, y, 0);
    run.tick(120);
    const angle = (): number => {
      const [vx, vy] = given(run.drawing(), 'uView0');
      return Math.atan2(vy, vx);
    };
    const stepBetween = (from: number, to: number): number => {
      const step = Math.abs(to - from) % TAU;
      return Math.min(step, TAU - step);
    };
    let last = angle();
    let fastest = 0;
    for (let i = 0; i < 180; i++) {
      if (i % 4 === 0) run.wheel(i < 90 ? 25 : -25);
      const now = angle();
      fastest = Math.max(fastest, stepBetween(last, now));
      last = now;
    }
    const tick = 1.0001 / 60;
    expect(fastest).toBeLessThanOrEqual(MAX_TURN * tick + 2e-4);
    expect(fastest).toBeGreaterThan(MAX_TURN * tick * 0.8);

    run.tick(900);
    const from = angle();
    const slow = stepBetween(from, angle());
    expect(slow).toBeLessThan(0.1 * tick + 2e-4);
  });

  it('keeps drawing after the window changes size, and after Reset', () => {
    const run = runToy(hyperflake);
    run.tick(10);
    run.resize(640, 400);
    run.resize(1100, 720);
    expect(run.drawing()).toContain('drawArraysInstanced(');
    run.host.reset();
    run.tick(2);
    expect(run.drawing()).toContain('drawArraysInstanced(');
  });
});
