import { afterEach, describe, expect, it, vi } from 'vitest';
import kaleidoscope from '../src/toys/kaleidoscope';
import { runToy, type ToyRun } from './toy-harness';

// These run a whole toy, which takes a busy CI machine several times as long.
vi.setConfig({ testTimeout: 60_000 });

const LEFT = 1;
const RIGHT = 2;

/** The width of every bit of line in the next frame, oldest first. */
const widths = (run: ToyRun): number[] =>
  [...run.drawing().matchAll(/lineWidth=([\d.]+)/g)].map((match) => Number(match[1]));
const widest = (run: ToyRun): number => Math.max(0, ...widths(run));

/** The length of the longest bit of line in the next frame. */
const longest = (run: ToyRun): number => {
  const bits = run.drawing().matchAll(/moveTo\(([^)]*)\)\s*quadraticCurveTo\(([^)]*)\)/g);
  let most = 0;
  for (const [, from, along] of bits) {
    const [ax, ay] = from.split(',').map(Number);
    const [bx, by, ex, ey] = along.split(',').map(Number);
    most = Math.max(most, Math.hypot(bx - ax, by - ay) + Math.hypot(ex - bx, ey - by));
  }
  return most;
};

/** Open, with nothing drawing by itself and the opening figure faded away. */
const empty = (settings: Record<string, number | string | boolean> = {}): ToyRun => {
  const run = runToy(kaleidoscope, { alone: false, turning: 0, ...settings });
  run.tick(13 * 60);
  expect(widths(run)).toEqual([]);
  return run;
};

/** Move from left to right above the middle, by this many pixels in each of these ticks. */
const stroke = (run: ToyRun, step: number, ticks: number, buttons = 0): void => {
  run.event('move', 400, 200, 0);
  run.tick(2);
  if (buttons !== 0) run.event('down', 400, 200, buttons);
  for (let i = 1; i <= ticks; i++) {
    run.event('move', 400 + step * i, 200, buttons);
    run.tick();
  }
  if (buttons !== 0) run.event('up', 400 + step * ticks, 200, 0);
  run.event('leave', 0, 0, 0);
};

/** Ticks until nothing is left, looked at ten times a second. */
const lifetime = (run: ToyRun): number => {
  let ticks = 0;
  while (widths(run).length > 0 && ticks < 6000) {
    run.tick(5);
    ticks += 6;
  }
  return ticks;
};

describe('Kaleidoscope', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('opens with a figure, and goes on with it by itself', () => {
    const run = runToy(kaleidoscope);
    expect(widths(run).length).toBeGreaterThan(300);
    run.tick(20 * 60);
    expect(widths(run).length).toBeGreaterThan(300);
  });

  it('draws nothing by itself when that is off', () => {
    const run = empty();
    run.tick(10 * 60);
    expect(widths(run)).toEqual([]);
  });

  it('draws with no button, and a fast mark is thinner and gone sooner', () => {
    const slow = empty();
    stroke(slow, 3, 60);
    slow.tick(20);
    const slowWidth = widest(slow);
    const slowLife = lifetime(slow);
    vi.unstubAllGlobals();
    const fast = empty();
    stroke(fast, 45, 8);
    fast.tick(20);
    expect(widest(fast)).toBeGreaterThan(0);
    expect(widest(fast)).toBeLessThan(slowWidth * 0.7);
    expect(lifetime(fast)).toBeLessThan(slowLife * 0.6);
  });

  it('draws bolder and longer with the button held', () => {
    const light = empty({ lasts: 4 });
    stroke(light, 3, 60);
    light.tick(20);
    const lightWidth = widest(light);
    const lightLife = lifetime(light);
    vi.unstubAllGlobals();
    const bold = empty({ lasts: 4 });
    stroke(bold, 3, 60, LEFT);
    bold.tick(20);
    expect(widest(bold)).toBeGreaterThan(lightWidth * 1.5);
    expect(lifetime(bold)).toBeGreaterThan(lightLife * 2);
  });

  it('marks a click', () => {
    const run = empty();
    run.event('move', 500, 200, 0);
    run.event('down', 500, 200, LEFT);
    run.event('up', 500, 200, 0);
    run.tick(20);
    expect(widest(run)).toBeGreaterThan(10);
  });

  it('draws again from the first small movement after a rest that outlasted the line', () => {
    const run = empty({ lasts: 2 });
    run.event('move', 400, 200, 0);
    run.tick(2);
    run.event('move', 402, 200, 0);
    run.tick();
    expect(widest(run)).toBeGreaterThan(0);
    run.tick(150);
    expect(widths(run)).toEqual([]);
    run.event('move', 404, 200, 0);
    run.tick();
    expect(widest(run)).toBeGreaterThan(0);
  });

  it.each([
    ['has faded, and an older mark has not', 2, true],
    ['has faded', 2, false],
    ['is still there', 30, false],
  ])('makes a small mark after a rest when the line %s', (_, lasts, click) => {
    const run = empty({ lasts: 2, turning: 5 });
    run.host.params.set('lasts', lasts);
    run.event('move', 400, 200, 0);
    run.tick(2);
    if (click) {
      run.event('down', 400, 200, LEFT);
      run.event('up', 400, 200, 0);
      run.tick(2);
    }
    run.event('move', 402, 200, 0);
    run.tick(150);
    run.event('move', 404, 200, 0);
    run.tick();
    expect(widest(run)).toBeGreaterThan(0);
    // The inside turned on while the hand did not, so the line's old end is far away.
    expect(longest(run)).toBeGreaterThan(0);
    expect(longest(run)).toBeLessThan(12);
  });

  it('goes on with one line when a slow hand skips a few ticks', () => {
    const run = empty({ lasts: 30 });
    run.event('move', 400, 200, 0);
    run.tick(2);
    for (let i = 1; i <= 40; i++) {
      run.event('move', 400 + i, 200, 0);
      run.tick(6);
    }
    // A bit for each 8 pixels in three layers and a few copies, not two for each movement.
    expect(widths(run).length).toBeLessThan(40);
  });

  it('keeps the figure when a held line goes far out of the window and back', () => {
    const run = empty({ lasts: 30 });
    run.resize(420, 320);
    stroke(run, -3, 60);
    const before = widths(run).length;
    expect(before).toBeGreaterThan(20);
    run.event('move', 380, 200, 0);
    run.tick(2);
    run.event('down', 380, 200, LEFT);
    for (const x of [3000, 380, 3000, 380, 3000]) {
      run.event('move', x, 200, LEFT);
      run.tick();
    }
    // Every bit that is still drawn at full width is one the ring did not have to drop.
    const after = widths(run);
    expect(after.length).toBeGreaterThan(before);
    expect(after.slice(0, before).every((width) => width > 1)).toBe(true);
    run.event('up', 3000, 200, 0);
  });

  it('does not join where the cursor left to where it comes back', () => {
    const run = empty();
    run.event('move', 300, 200, 0);
    run.tick(5);
    run.event('leave', 0, 0, 0);
    run.tick(5);
    run.event('move', 900, 600, 0);
    run.tick(5);
    expect(widths(run)).toEqual([]);
  });

  it('right-drag turns the inside and draws nothing', () => {
    const run = empty();
    stroke(run, 20, 12, RIGHT);
    expect(widths(run)).toEqual([]);
    // It does turn something that is there.
    const turned = (button: number): string => {
      vi.unstubAllGlobals();
      const toy = empty();
      stroke(toy, 3, 60);
      stroke(toy, 20, button === 0 ? 0 : 12, button);
      return toy.drawing().match(/moveTo\(.*\)/)?.[0] ?? '';
    };
    expect(turned(RIGHT)).not.toBe(turned(0));
  });

  it('takes the number of points from the wheel, within its limits', () => {
    const run = runToy(kaleidoscope);
    const points = (): unknown => run.host.params.view.num('points');
    run.event('move', 500, 300, 0);
    run.wheel(-1);
    run.tick();
    expect(points()).toBe(9);
    for (let i = 0; i < 20; i++) run.wheel(-1);
    run.tick();
    expect(points()).toBe(16);
    for (let i = 0; i < 40; i++) run.wheel(1);
    run.tick();
    expect(points()).toBe(3);
  });

  it('keeps the drawing through a resize, at the size of the window', () => {
    const run = empty();
    stroke(run, 3, 60);
    run.tick(20);
    const before = widths(run);
    run.resize(420, 320);
    const small = widths(run);
    run.resize(1100, 720);
    const after = widths(run);
    expect(Math.max(...small)).toBeLessThan(Math.max(...before) * 0.6);
    expect(after.length).toBe(before.length);
    expect(Math.max(...after)).toBeCloseTo(Math.max(...before), 0);
  });

  it('thins the oldest away when there is more line than it keeps', () => {
    const run = empty({ lasts: 30 });
    run.event('move', 550, 100, 0);
    run.event('down', 550, 100, LEFT);
    for (let i = 1; i <= 1100; i++) {
      run.event('move', 550 + 260 * Math.sin(i / 20), 360 - 260 * Math.cos(i / 20), LEFT);
      run.tick();
    }
    const all = widths(run);
    expect(Math.max(...all)).toBeGreaterThan(20);
    expect(all[0]).toBeLessThan(1.5);
  });
});
