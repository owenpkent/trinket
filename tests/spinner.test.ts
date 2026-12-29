import { afterEach, describe, expect, it, vi } from 'vitest';
import spinner from '../src/toys/spinner';
import { runToy, type ToyRun } from './toy-harness';

type Point = [x: number, y: number];

const LEFT = 1;
/** The middle of the spinner, and a place on it, in a window of 1100 by 720. */
const HUB: Point = [550, 360];
const ARM: Point = [660, 320];
const DOWN: Point = [0, 1];
const UP: Point = [0, -1];

const angle = (run: ToyRun): number =>
  Number([...run.drawing().matchAll(/^rotate\((.*)\)$/gm)].at(-1)![1]);

/** How fast it is turning, in radians per second. Clockwise is positive. */
const spin = (run: ToyRun): number => {
  const before = angle(run);
  const turned = angle(run) - before;
  return Math.atan2(Math.sin(turned), Math.cos(turned)) * 60;
};

const press = (run: ToyRun, at: Point, ticks: number): void => {
  run.event('move', ...at, 0);
  run.event('down', ...at, LEFT);
  run.tick(ticks);
  run.event('up', ...at, 0);
  run.tick(2);
};

/** Move in a straight line at `speed` pixels per second. Returns where it ends. */
const move = (run: ToyRun, from: Point, way: Point, speed: number, ticks: number, held: number) => {
  let [x, y] = from;
  for (let i = 0; i < ticks; i++) {
    x += (way[0] * speed) / 60;
    y += (way[1] * speed) / 60;
    run.event('move', x, y, held);
    if (i < ticks - 1) run.tick();
  }
  return [x, y] as Point;
};

const flick = (run: ToyRun, from: Point, way: Point, speed: number, ticks: number): number => {
  run.event('move', ...from, 0);
  run.event('down', ...from, LEFT);
  const end = move(run, from, way, speed, ticks, LEFT);
  run.event('up', ...end, 0);
  run.tick();
  return spin(run);
};

/** A spinner that has been caught and is at rest, with the hand away from it. */
const atRest = (): ToyRun => {
  const run = runToy(spinner);
  press(run, ARM, 60);
  run.event('leave', 0, 0, 0);
  run.tick(60);
  return run;
};

describe('Spinner', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('spins when clicked, wherever the click lands, and faster with each one', () => {
    for (const at of [HUB, ARM, [550, 500] as Point]) {
      // One tick, then a slow click of a third of a second.
      for (const ticks of [1, 20]) {
        const run = atRest();
        expect(spin(run)).toBeCloseTo(0, 5);
        let last = 0;
        for (let i = 0; i < 4; i++) {
          press(run, at, ticks);
          const now = spin(run);
          expect(now).toBeGreaterThan(last + 2);
          last = now;
        }
        expect(last).toBeLessThanOrEqual(45);
      }
    }
  });

  it('takes a press that slips a few pixels for a click', () => {
    const run = atRest();
    run.event('down', ...ARM, LEFT);
    run.tick(3);
    // Up is anticlockwise here, and too little to mean anything.
    run.event('move', ARM[0], ARM[1] - 5, LEFT);
    run.tick(3);
    run.event('up', ARM[0], ARM[1] - 5, 0);
    run.tick(2);
    expect(spin(run)).toBeGreaterThan(10);
  });

  it('keeps going the way it was going when clicked', () => {
    const run = atRest();
    const before = flick(run, ARM, UP, 800, 5);
    expect(before).toBeLessThan(-5);
    press(run, ARM, 4);
    expect(spin(run)).toBeLessThan(before - 5);
  });

  it('is stopped by a hand held still on it', () => {
    const run = atRest();
    expect(flick(run, ARM, DOWN, 3000, 6)).toBeGreaterThan(30);
    press(run, ARM, 60);
    expect(spin(run)).toBeCloseTo(0, 5);
  });

  it('does not click or throw from the dial', () => {
    const run = atRest();
    press(run, [795, 360], 4);
    expect(spin(run)).toBeCloseTo(0, 5);
  });

  it('goes faster for a faster hand, however far the flick runs past the rim', () => {
    for (const ticks of [3, 6, 12, 18]) {
      const speeds = [300, 800, 1500, 3000].map((v) => flick(atRest(), ARM, DOWN, v, ticks));
      for (let i = 1; i < speeds.length; i++) expect(speeds[i]).toBeGreaterThan(speeds[i - 1] + 2);
      expect(speeds[2]).toBeGreaterThan(10);
    }
  });

  it('throws from a flick straight across the hub, the way it passed', () => {
    expect(flick(atRest(), [450, 345], [1, 0], 1500, 9)).toBeGreaterThan(10);
    expect(flick(atRest(), [450, 375], [1, 0], 1500, 9)).toBeLessThan(-10);
  });

  it('is wound up by a row of flicks, and turned back by one against it', () => {
    const run = atRest();
    const first = flick(run, ARM, DOWN, 800, 6);
    run.tick(15);
    const second = flick(run, ARM, DOWN, 800, 6);
    expect(second).toBeGreaterThan(first + 8);
    run.tick(15);
    expect(flick(run, ARM, UP, 1500, 6)).toBeLessThan(0);
  });

  it('is not slowed by the hand that threw it moving away', () => {
    const run = atRest();
    const thrown = flick(run, ARM, DOWN, 1500, 6);
    run.event('move', 650, 480, 0);
    move(run, [650, 480], UP, 800, 15, 0);
    run.tick();
    expect(spin(run)).toBeGreaterThan(thrown * 0.85);
  });
});
