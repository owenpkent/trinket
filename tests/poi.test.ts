import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRng } from '../src/sdk/rng';
import poi from '../src/toys/poi';
import { LOOKS } from '../src/toys/poi/looks';
import {
  IDLE,
  MAX_POI,
  SPARKS,
  TETHER,
  TRAIL,
  createSpin,
  restingHand,
  type Hand,
  type Spin,
} from '../src/toys/poi/spin';
import { runToy } from './toy-harness';

const TICK = 1 / 60;
const TURN = Math.PI * 2;

/** How far a head is from its hand. */
const far = (spin: Spin, k: number): number =>
  Math.hypot(spin.x[k] - spin.hx[k], spin.y[k] - spin.hy[k]);
/** Which way a head is from its hand. */
const way = (spin: Spin, k: number): number =>
  Math.atan2(spin.y[k] - spin.hy[k], spin.x[k] - spin.hx[k]);
const sparks = (spin: Spin): number => spin.life.filter((left) => left > 0).length;

/**
 * Take a hand round in circles for a while, and say how many times the first
 * head went round its hand, and the longest its tether ever was.
 */
function circle(
  spin: Spin,
  hand: Hand,
  seconds: number,
  { wide = 0.083, takes = 0.55, count = 1, weight = 1, from = 0 } = {},
): { turns: number; longest: number } {
  let turns = 0;
  let longest = 0;
  let last = way(spin, 0);
  for (let tick = 0; tick < seconds * 60; tick++) {
    const at = ((from + tick * TICK) / takes) * TURN;
    hand.here = true;
    hand.x = wide * Math.cos(at);
    hand.y = wide * Math.sin(at);
    spin.step(TICK, hand, count, 1, weight);
    let by = way(spin, 0) - last;
    if (by > Math.PI) by -= TURN;
    if (by < -Math.PI) by += TURN;
    turns += by / TURN;
    last = way(spin, 0);
    for (let k = 0; k < count; k++) longest = Math.max(longest, far(spin, k) / spin.length);
  }
  return { turns, longest };
}

/** Let time pass with the hand as it is. */
function wait(spin: Spin, hand: Hand, seconds: number, count = 1, weight = 1): void {
  for (let tick = 0; tick < seconds * 60; tick++) spin.step(TICK, hand, count, 1, weight);
}

describe('poi spinning by themselves', () => {
  it('have a whole trail behind them the moment they are made', () => {
    const spin = createSpin(createRng(1), 3);
    for (let k = 0; k < 3; k++) expect(spin.kept[k]).toBe(TRAIL);
    expect(spin.kept[3]).toBe(0);
    // And it is a trail, not one spot.
    const xs = Array.from(spin.tx.subarray(0, TRAIL));
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(TETHER);
    expect(xs.some(Number.isNaN)).toBe(false);
    expect(spin.held).toBe(false);
  });

  it('keep every head a tether from its hand, and the hands evenly round the middle', () => {
    const spin = createSpin(createRng(1), 3);
    const nobody = restingHand();
    for (let second = 0; second < 25; second++) {
      wait(spin, nobody, 1, 3);
      const out = Math.hypot(spin.hx[0], spin.hy[0]);
      for (let k = 0; k < 3; k++) {
        expect(far(spin, k)).toBeCloseTo(spin.length, 5);
        expect(Math.hypot(spin.hx[k], spin.hy[k])).toBeCloseTo(out, 5);
        // Each hand is the first, a third of a turn on.
        const on = (k * TURN) / 3;
        expect(spin.hx[k]).toBeCloseTo(spin.hx[0] * Math.cos(on) - spin.hy[0] * Math.sin(on), 5);
        expect(spin.hy[k]).toBeCloseTo(spin.hx[0] * Math.sin(on) + spin.hy[0] * Math.cos(on), 5);
      }
    }
  });

  it('go from one flower to the next', () => {
    const spin = createSpin(createRng(1), 1);
    const nobody = restingHand();
    // Which way the head turns, against the way its hand goes round the middle.
    const spun = (): number => {
      let turns = 0;
      let last = way(spin, 0);
      for (let tick = 0; tick < 120; tick++) {
        spin.step(TICK, nobody, 1, 1, 1);
        let by = way(spin, 0) - last;
        if (by > Math.PI) by -= TURN;
        if (by < -Math.PI) by += TURN;
        turns += by / TURN;
        last = way(spin, 0);
      }
      return turns;
    };
    const first = spun();
    wait(spin, nobody, 12);
    const second = spun();
    expect(first).toBeLessThan(-1);
    expect(second).toBeGreaterThan(1);
  });

  it('are the same every time from the same seed', () => {
    const run = (): number[] => {
      const spin = createSpin(createRng(7), 2);
      const hand = restingHand();
      wait(spin, hand, 1, 2);
      circle(spin, hand, 2, { count: 2 });
      hand.flare = true;
      spin.step(TICK, hand, 2, 1, 1);
      hand.flare = false;
      wait(spin, hand, 1, 2);
      return [...spin.x, ...spin.y, ...spin.sx.subarray(0, 40), spin.length];
    };
    expect(run()).toEqual(run());
  });
});

describe('poi in a hand', () => {
  it('are taken up by a hand that moves, and not by one that is only there', () => {
    const spin = createSpin(createRng(1), 1);
    const hand = restingHand();
    hand.here = true;
    hand.x = 0.1;
    spin.step(TICK, hand, 1, 1, 1);
    expect(spin.held).toBe(true);
    // Left alone long enough, they go back to their flowers.
    wait(spin, hand, IDLE - 0.5);
    expect(spin.held).toBe(true);
    wait(spin, hand, 1);
    expect(spin.held).toBe(false);
    // And a hand that is still there, and still, does not take them again.
    wait(spin, hand, 3);
    expect(spin.held).toBe(false);
    hand.x = 0.12;
    spin.step(TICK, hand, 1, 1, 1);
    expect(spin.held).toBe(true);
  });

  it('are given back the moment the hand leaves', () => {
    const spin = createSpin(createRng(1), 2);
    const hand = restingHand();
    circle(spin, hand, 2, { count: 2 });
    expect(spin.held).toBe(true);
    hand.here = false;
    spin.step(TICK, hand, 2, 1, 1);
    expect(spin.held).toBe(false);
    // Nothing jumps as the flower takes them up again.
    let jump = 0;
    let [wasX, wasY] = [spin.x[0], spin.y[0]];
    for (let tick = 0; tick < 240; tick++) {
      spin.step(TICK, hand, 2, 1, 1);
      jump = Math.max(jump, Math.hypot(spin.x[0] - wasX, spin.y[0] - wasY));
      [wasX, wasY] = [spin.x[0], spin.y[0]];
    }
    expect(jump).toBeLessThan(0.08);
    // And then they are on it exactly.
    wait(spin, hand, 2, 2);
    expect(far(spin, 0)).toBeCloseTo(spin.length, 5);
    expect(far(spin, 1)).toBeCloseTo(spin.length, 5);
  });

  it('never let a tether stretch, however the hand is thrown about', () => {
    const spin = createSpin(createRng(3), MAX_POI);
    const hand = restingHand();
    const rng = createRng(11);
    let longest = 0;
    for (let tick = 0; tick < 600; tick++) {
      hand.here = true;
      if (tick % 7 === 0) {
        hand.x = rng.range(-0.8, 0.8);
        hand.y = rng.range(-0.5, 0.5);
      }
      spin.step(TICK, hand, MAX_POI, 1, 1);
      for (let k = 0; k < MAX_POI; k++) {
        longest = Math.max(longest, far(spin, k) / spin.length);
        expect(Number.isFinite(spin.x[k] + spin.y[k])).toBe(true);
      }
    }
    expect(longest).toBeLessThan(1.0001);
  });

  it('stay in the window when the pointer is out along the long way of it', () => {
    // A wide window and a tall one, the pointer near an end of each.
    for (const [wide, tall, px, py] of [
      [0.917, 0.5, 0.8, 0],
      [0.5, 0.917, 0, 0.8],
      [0.917, 0.5, -0.85, 0.45],
    ]) {
      for (let count = 2; count <= MAX_POI; count++) {
        const spin = createSpin(createRng(1), count);
        const hand = restingHand();
        Object.assign(hand, { here: true, wide, tall });
        for (let tick = 0; tick < 240; tick++) {
          hand.x = px + (tick % 2 ? 0.001 : 0);
          hand.y = py;
          spin.step(TICK, hand, count, 1, 1);
          // Give the hands time to get there from where they opened.
          if (tick < 120) continue;
          for (let k = 0; k < count; k++) {
            expect(Math.abs(spin.x[k])).toBeLessThan(wide + 1e-6);
            expect(Math.abs(spin.y[k])).toBeLessThan(tall + 1e-6);
          }
        }
      }
    }
  });

  it('let a single hand go all the way to the end of the window', () => {
    const spin = createSpin(createRng(1), 1);
    const hand = restingHand();
    Object.assign(hand, { here: true, x: 0.85, wide: 0.917, tall: 0.5 });
    wait(spin, hand, 1);
    expect(spin.hx[0]).toBeCloseTo(0.85, 3);
  });

  it('are spun up by a hand going round, and go on a while after it stops', () => {
    const spin = createSpin(createRng(1), 1);
    const hand = restingHand();
    circle(spin, hand, 3);
    const driven = circle(spin, hand, 2, { from: 3 });
    // Round with the hand, near enough turn for turn.
    expect(driven.turns).toBeGreaterThan(3);
    expect(driven.longest).toBeLessThan(1.0001);
    // The hand stops, and stays: one that has stopped is not one that has gone.
    let turns = 0;
    let last = way(spin, 0);
    for (let tick = 0; tick < 120; tick++) {
      hand.x += tick % 2 ? 0.0005 : -0.0005;
      spin.step(TICK, hand, 1, 1, 1);
      let by = way(spin, 0) - last;
      if (by > Math.PI) by -= TURN;
      if (by < -Math.PI) by += TURN;
      turns += by / TURN;
      last = way(spin, 0);
    }
    expect(turns).toBeGreaterThan(1.5);
  });

  it('are spun up by a slow wide hand as well as a quick small one', () => {
    for (const [wide, takes] of [
      [0.08, 0.9],
      [0.15, 1.1],
    ]) {
      const spin = createSpin(createRng(1), 1);
      const hand = restingHand();
      circle(spin, hand, 4, { wide, takes });
      expect(circle(spin, hand, 3, { wide, takes, from: 4 }).turns).toBeGreaterThan(2);
    }
  });

  it('hang lower the more they weigh', () => {
    // How far below its hand a head is, on the whole, with the hand held still.
    const hangs = (weight: number): number => {
      const spin = createSpin(createRng(1), 1);
      const hand = restingHand();
      hand.here = true;
      let below = 0;
      for (let tick = 0; tick < 300; tick++) {
        // Barely moving, which is still holding it.
        hand.x = tick % 2 ? 0.1 : 0.1004;
        spin.step(TICK, hand, 1, 1, weight);
        below += (spin.y[0] - spin.hy[0]) / spin.length / 300;
      }
      return below;
    };
    expect(Math.abs(hangs(0))).toBeLessThan(0.25);
    expect(hangs(2)).toBeGreaterThan(hangs(0) + 0.3);
  });

  it('go round faster on a tether that is reeled in, and it comes out again', () => {
    const spin = createSpin(createRng(1), 1);
    const hand = restingHand();
    circle(spin, hand, 5);
    expect(spin.length).toBeCloseTo(TETHER, 3);
    const speed = (): number => {
      let turns = 0;
      let last = way(spin, 0);
      for (let tick = 0; tick < 12; tick++) {
        hand.x += tick % 2 ? 0.0005 : -0.0005;
        spin.step(TICK, hand, 1, 1, 0);
        let by = way(spin, 0) - last;
        if (by > Math.PI) by -= TURN;
        if (by < -Math.PI) by += TURN;
        turns += by / TURN;
        last = way(spin, 0);
      }
      return Math.abs(turns) / (12 * TICK);
    };
    const before = speed();
    hand.reel = -1;
    wait(spin, hand, 0.6, 1, 0);
    expect(spin.length).toBeLessThan(TETHER * 0.6);
    expect(speed()).toBeGreaterThan(before * 1.5);
    hand.reel = 1;
    wait(spin, hand, 1.5, 1, 0);
    expect(spin.length).toBeGreaterThan(TETHER * 1.4);
    hand.reel = 0;
    hand.x += 0.001;
    wait(spin, hand, 1.5, 1, 0);
    expect(spin.length).toBeCloseTo(TETHER, 2);
  });

  it('throw sparks at a click, from every head there is', () => {
    const spin = createSpin(createRng(1), 2);
    const hand = restingHand();
    hand.here = true;
    // Enough time for any that were in the air to go out.
    for (let n = 0; n < SPARKS; n++) spin.life[n] = 0;
    hand.flare = true;
    spin.step(TICK, hand, 2, 1, 1);
    hand.flare = false;
    expect(sparks(spin)).toBeGreaterThanOrEqual(52);
    // The flare swells; it does not snap on.
    expect(spin.flash[0]).toBeLessThan(0.3);
    wait(spin, hand, 0.15, 2);
    expect(spin.flash[0]).toBeGreaterThan(0.6);
    expect(spin.flash[1]).toBeGreaterThan(0.6);
    expect(spin.flash[2]).toBe(0);
    wait(spin, hand, 3, 2);
    expect(spin.flash[0]).toBeLessThan(0.01);
  });

  it('do not blink, however fast the clicks come', () => {
    const spin = createSpin(createRng(1), 1);
    const hand = restingHand();
    hand.here = true;
    let least = 1;
    let most = 0;
    for (let tick = 0; tick < 240; tick++) {
      // Seven clicks a second.
      hand.flare = tick % 8 === 0;
      spin.step(TICK, hand, 1, 1, 1);
      if (tick < 60) continue;
      least = Math.min(least, spin.flash[0]);
      most = Math.max(most, spin.flash[0]);
    }
    expect(least).toBeGreaterThan(0.7);
    expect(most - least).toBeLessThan(0.2);
  });

  it('fade one in when it is added, and out when it is taken away', () => {
    const spin = createSpin(createRng(1), 2);
    const nobody = restingHand();
    expect(Array.from(spin.shown)).toEqual([1, 1, 0, 0]);
    spin.step(TICK, nobody, 4, 1, 1);
    expect(spin.shown[3]).toBeGreaterThan(0);
    expect(spin.shown[3]).toBeLessThan(0.2);
    wait(spin, nobody, 3, 4);
    expect(spin.shown[3]).toBeGreaterThan(0.99);
    expect(spin.kept[3]).toBeGreaterThan(300);
    // Four of them: a quarter of a turn from each to the next.
    expect(spin.hx[1]).toBeCloseTo(-spin.hy[0], 2);
    expect(spin.hy[1]).toBeCloseTo(spin.hx[0], 2);
    wait(spin, nobody, 3, 1);
    expect(spin.shown[0]).toBe(1);
    expect(spin.shown[1]).toBe(0);
    expect(spin.kept[1]).toBe(0);
  });
});

describe('the poi under a hand', () => {
  afterEach(() => vi.unstubAllGlobals());

  /** How many poi are in a frame: each has a handle and a bright middle to its head. */
  const heads = (frame: string): number => (frame.match(/arc\(/g)?.length ?? 0) / 2;

  it('is spinning the frame it opens', () => {
    const toy = runToy(poi);
    const first = toy.drawing();
    expect(heads(first)).toBe(3);
    expect(first).toContain('lineTo');
    expect(first).not.toContain('NaN');
    expect(toy.drawing()).not.toBe(first);
  });

  it('answers a hand that moves', () => {
    const after = (move: boolean): string => {
      const toy = runToy(poi);
      toy.tick(30);
      if (move) toy.event('move', 400, 330, 0);
      toy.tick(20);
      return toy.drawing();
    };
    expect(after(true)).not.toBe(after(false));
  });

  it('draws every look, with any number of poi', () => {
    for (const look of Object.keys(LOOKS)) {
      for (const count of [1, 2, 4]) {
        const toy = runToy(poi, { look, poi: count });
        // One taken away takes a moment to fade.
        toy.tick(120);
        toy.event('move', 500, 300, 0);
        toy.event('down', 500, 300, 1);
        toy.event('up', 500, 300, 0);
        toy.tick(10);
        const frame = toy.drawing();
        expect(heads(frame)).toBe(count);
        expect(frame).not.toContain('NaN');
        vi.unstubAllGlobals();
      }
    }
  });

  it('adds one and takes one away on the wheel, and stops at the ends', () => {
    const toy = runToy(poi);
    toy.event('move', 500, 300, 0);
    toy.wheel(-1);
    toy.tick();
    expect(toy.host.params?.get('poi')).toBe(4);
    toy.wheel(-20);
    toy.tick();
    expect(toy.host.params?.get('poi')).toBe(MAX_POI);
    toy.wheel(40);
    toy.tick();
    expect(toy.host.params?.get('poi')).toBe(1);
  });

  it('shows a longer trail when asked for one', () => {
    const lines = (trail: number): number => {
      const toy = runToy(poi, { trail });
      const count = toy.drawing().match(/lineTo/g)?.length ?? 0;
      vi.unstubAllGlobals();
      return count;
    };
    expect(lines(6)).toBeGreaterThan(lines(1) * 4);
  });

  it('keeps spinning in a window of another shape', () => {
    const toy = runToy(poi);
    toy.tick(10);
    toy.resize(420, 900);
    const frame = toy.drawing();
    expect(heads(frame)).toBe(3);
    expect(frame).not.toContain('NaN');
  });
});
