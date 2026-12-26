import { afterEach, describe, expect, it, vi } from 'vitest';
import newtonsCradle from '../src/toys/newtons-cradle';
import { runToy, type ToyRun } from './toy-harness';

const BALLS = 5;

/** How far, in pixels, a ball travels from side to side over two seconds. */
const swing = (run: ToyRun, ball: number): number => {
  let low = Infinity;
  let high = -Infinity;
  for (let i = 0; i < 120; i++) {
    // The shadows are drawn first, one per ball, and then the balls.
    const images = run
      .drawing()
      .split('\n')
      .filter((call) => call.startsWith('drawImage'));
    const x = Number(/-?\d+\.\d+/.exec(images[BALLS + ball])?.[0]);
    low = Math.min(low, x);
    high = Math.max(high, x);
  }
  return high - low;
};

describe("Newton's Cradle friction", () => {
  afterEach(() => vi.unstubAllGlobals());

  it('swings as high after ten minutes as at the start with Air at 0', () => {
    const run = runToy(newtonsCradle, { air: 0 });
    const start = swing(run, 0);
    expect(start).toBeGreaterThan(100);
    run.tick(36_000);
    for (const end of [0, BALLS - 1]) {
      expect(Math.abs(swing(run, end) - start)).toBeLessThan(0.02 * start);
    }
    // One in, one out: the balls between them must not have joined in.
    expect(swing(run, 2)).toBeLessThan(0.05 * start);
  }, 60_000);

  it('still runs down with some air', () => {
    const run = runToy(newtonsCradle, { air: 0.15 });
    run.tick(3600);
    expect(swing(run, 0)).toBeLessThan(2);
  }, 60_000);
});
