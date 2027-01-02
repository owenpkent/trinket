import { afterEach, describe, expect, it, vi } from 'vitest';
import spinner from '../src/toys/spinner';
import { runToy, type ToyRun } from './toy-harness';

// One of these flicks nine hundred spinners, which takes a busy CI machine several
// times as long as it takes here: over five seconds, now and then.
vi.setConfig({ testTimeout: 60_000 });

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
    expect(second).toBeGreaterThan(first + 5);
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

  /** Press, then move down by each of these in turn, one a tick, and let go on the last. */
  const steps = (run: ToyRun, from: Point, down: number[]): number => {
    let y = from[1];
    run.event('move', ...from, 0);
    run.event('down', ...from, LEFT);
    down.forEach((step, i) => {
      y += step;
      run.event('move', from[0], y, LEFT);
      if (i < down.length - 1) run.tick();
    });
    run.event('up', from[0], y, 0);
    run.tick();
    return spin(run);
  };

  it('goes faster for a faster hand from anywhere on it, in any direction', () => {
    const wrong: string[] = [];
    for (const from of [[610, 270], ARM, [570, 470], [450, 345], [690, 420], [552, 365]] as Point[])
      for (const way of [DOWN, UP, [1, 0], [-1, 0], [Math.SQRT1_2, Math.SQRT1_2]] as Point[])
        for (const ticks of [2, 4, 8, 12, 20]) {
          let last = 0;
          for (const speed of [600, 900, 1200, 1500, 2000, 3000]) {
            const now = Math.abs(flick(atRest(), from, way, speed, ticks));
            // At the top speed there is no faster to go.
            if (now <= last && now < 44) wrong.push(`${from} ${way} ${ticks} ${speed}: ${now}`);
            last = now;
          }
        }
    expect(wrong).toEqual([]);
  });

  it('throws at the best speed of a flick that eases off before the button is up', () => {
    const steady = steps(atRest(), ARM, Array<number>(12).fill(10));
    const eased = steps(atRest(), ARM, [20, 20, 20, 20, 20, 20, 10, 8, 6, 4, 2, 1]);
    expect(eased).toBeGreaterThan(steady + 2);
  });

  it('throws nothing when the hand has stopped first, and little when it has slowed', () => {
    const still = Array<number>(20).fill(0);
    expect(steps(atRest(), ARM, [20, 20, 20, 20, ...still])).toBeCloseTo(0, 5);
    const slowed = steps(atRest(), [610, 270], [20, 20, 20, 20, ...still.map(() => 3)]);
    expect(slowed).toBeLessThan(3);
  });

  it('goes the way the hand went last, after a swing back', () => {
    expect(steps(atRest(), ARM, [-15, -20, -15, -5, 5, 15, 25, 25, 25])).toBeGreaterThan(8);
    expect(steps(atRest(), ARM, [15, 20, 15, 5, -5, -15, -25, -25, -25])).toBeLessThan(-8);
  });

  it('is left alone by a hand that has run off the rim with the button down', () => {
    const thrown = (across: number, brush: boolean): number => {
      const run = atRest();
      run.host.params.view.set('brush', brush);
      run.event('move', 570, 470, 0);
      run.event('down', 570, 470, LEFT);
      move(run, [570, 470], DOWN, 300, 20, LEFT);
      run.tick();
      move(run, [570, 570], [1, 0], across * 60, 10, LEFT);
      run.event('up', 570 + across * 10, 570, 0);
      run.tick();
      return spin(run);
    };
    for (const brush of [true, false]) {
      const stayed = thrown(0, brush);
      expect(stayed).toBeGreaterThan(0.5);
      expect(thrown(30, brush)).toBeCloseTo(stayed, 5);
      expect(thrown(-30, brush)).toBeCloseTo(stayed, 5);
    }
  });

  it('is never slowed by a push the way it is going, however long', () => {
    for (const speed of [30, 60, 72, 200, 600, 1500])
      for (const ticks of [6, 21, 40]) {
        const spun = (): ToyRun => {
          const run = atRest();
          flick(run, ARM, DOWN, 1500, 6);
          run.tick(15);
          return run;
        };
        const free = spun();
        free.event('leave', 0, 0, 0);
        free.tick(ticks);
        expect(flick(spun(), ARM, DOWN, speed, ticks)).toBeGreaterThan(spin(free));
      }
  });

  it('counts a press of up to 0.4 seconds as a click, and a longer one as a hold', () => {
    for (const [ticks, clicked] of [
      [23, true],
      [24, true],
      [25, false],
    ] as const) {
      const run = atRest();
      press(run, ARM, ticks);
      expect([ticks, spin(run) > 5]).toEqual([ticks, clicked]);
    }
  });

  it('throws the same after a stop as it would with no stroke before it', () => {
    for (const still of [15, 60]) {
      const thrown = (before: boolean): number => {
        const run = atRest();
        const from: Point = before ? [610, 270] : [555, 270];
        run.event('move', ...from, 0);
        run.event('down', ...from, LEFT);
        run.tick();
        if (before) move(run, from, [-1, 0], 660, 5, LEFT);
        run.tick(still);
        const end = move(run, [555, 270], DOWN, 1200, 3, LEFT);
        run.event('up', ...end, 0);
        run.tick();
        return spin(run);
      };
      expect(thrown(false)).toBeGreaterThan(8);
      expect(thrown(true)).toBeCloseTo(thrown(false), 1);
    }
  });

  it('is stopped by a hand that trembles in one place', () => {
    const run = atRest();
    flick(run, ARM, DOWN, 1500, 6);
    run.event('move', ...ARM, 0);
    run.event('down', ...ARM, LEFT);
    for (let i = 0; i < 60; i++) {
      run.event('move', ARM[0], ARM[1] + 4 * Math.sin(i), LEFT);
      run.tick();
    }
    run.event('up', ...ARM, 0);
    run.tick();
    expect(Math.abs(spin(run))).toBeLessThan(4);
  });
});
