import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLoop } from '../src/sdk/loop';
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
