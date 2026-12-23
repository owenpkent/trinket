import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLoop, MAX_CATCH_UP_TICKS, MAX_TICK_RATE } from '../src/sdk/loop';
import { registerToy, clearToys } from '../src/sdk/registry';
import { defineToy } from '../src/sdk/types';

describe('loop', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    clearToys();
  });

  it('refuses a tick rate that would never drain the accumulator', () => {
    const hooks = { update: () => {}, render: () => {} };
    for (const rate of [0, -60, Infinity, NaN, 1e6]) {
      expect(() => createLoop(hooks, rate)).toThrow(/tickRate/);
    }
  });

  it('bounds the catch-up work of one slow frame', () => {
    let frame: ((now: number) => void) | null = null;
    vi.stubGlobal('requestAnimationFrame', (cb: (now: number) => void) => {
      frame = cb;
      return 1;
    });
    vi.stubGlobal('cancelAnimationFrame', () => {});
    vi.stubGlobal('performance', { now: () => 0 });

    let updates = 0;
    const loop = createLoop({ update: () => updates++, render: () => {} }, 60);
    loop.start();
    // A ten minute stall must not replay ten minutes of simulation.
    frame!(600_000);
    expect(updates).toBeLessThanOrEqual(16);
    expect(updates).toBeGreaterThan(0);
  });

  /** A loop whose frames the test runs by hand. */
  const manual = (update: () => void, render: (alpha: number) => void, rate: number) => {
    let frame: (now: number) => void = () => {};
    vi.stubGlobal('requestAnimationFrame', (cb: (now: number) => void) => {
      frame = cb;
      return 1;
    });
    vi.stubGlobal('cancelAnimationFrame', () => {});
    vi.stubGlobal('performance', { now: () => 0 });
    const loop = createLoop({ update, render }, rate);
    loop.start();
    return { loop, frame: (now: number) => frame(now) };
  };

  it('caps the ticks of one frame at the fastest rate too, and drops the rest', () => {
    let updates = 0;
    const alphas: number[] = [];
    const { frame } = manual(
      () => updates++,
      (alpha) => alphas.push(alpha),
      MAX_TICK_RATE,
    );
    frame(1000);
    expect(updates).toBeGreaterThan(0);
    expect(updates).toBeLessThanOrEqual(MAX_CATCH_UP_TICKS);
    // The stall is not made up for later: the next frame runs only its own time.
    updates = 0;
    frame(1016);
    expect(updates).toBeGreaterThanOrEqual(15);
    expect(updates).toBeLessThanOrEqual(17);
    for (const alpha of alphas) expect(alpha).toBeLessThan(1);
  });

  it('runs nothing more in a frame once a tick has stopped it', () => {
    let updates = 0;
    let renders = 0;
    const { loop, frame } = manual(
      () => {
        updates++;
        loop.stop();
      },
      () => renders++,
      60,
    );
    frame(200);
    expect([updates, renders]).toEqual([1, 0]);
  });

  it('rejects a toy that declares a bad tick rate when it registers', () => {
    const toy = defineToy({
      id: 'bad-rate',
      name: 'Bad rate',
      blurb: 'test',
      author: 'test',
      accent: '#fff',
      surface: '2d',
      tickRate: -1,
      setup: () => ({ render: () => {} }),
    });
    expect(() => registerToy(toy)).toThrow(/tickRate/);
  });
});
