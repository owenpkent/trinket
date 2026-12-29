import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRng } from '../src/sdk/rng';
import murmuration from '../src/toys/murmuration';
import {
  MAX_BIRDS,
  createFlock,
  nearness,
  restingHand,
  type Flock,
  type Hand,
} from '../src/toys/murmuration/flock';
import { LOOKS } from '../src/toys/murmuration/looks';
import { runToy } from './toy-harness';

vi.setConfig({ testTimeout: 60_000 });

const DT = 1 / 60;
const WIDE = 1.6;
const HIGH = 1;

const fly = (flock: Flock, seconds: number, hand: Hand = restingHand(), spread = 1): void => {
  for (let n = 0; n < seconds * 60; n++) flock.step(DT, hand, spread);
};
const flockOf = (count: number, seed = 3): Flock => {
  const flock = createFlock(createRng(seed), WIDE, HIGH);
  flock.setCount(count);
  return flock;
};
/** Where bird `i` is seen. */
const seen = (flock: Flock, i: number): [number, number] => {
  const near = nearness(flock.z[i]);
  return [flock.x[i] * near, flock.y[i] * near];
};
const middle = (flock: Flock): [number, number] => {
  let [x, y] = [0, 0];
  for (let i = 0; i < flock.count; i++) {
    const at = seen(flock, i);
    x += at[0] / flock.count;
    y += at[1] / flock.count;
  }
  return [x, y];
};
/** How many birds are seen within `reach` of a place. */
const within = (flock: Flock, x: number, y: number, reach: number): number => {
  let n = 0;
  for (let i = 0; i < flock.count; i++) {
    const at = seen(flock, i);
    if (Math.hypot(at[0] - x, at[1] - y) < reach) n++;
  }
  return n;
};
/** The usual distance of a bird from the middle of the flock. */
const size = (flock: Flock): number => {
  const [x, y] = middle(flock);
  let sum = 0;
  for (let i = 0; i < flock.count; i++) {
    const at = seen(flock, i);
    sum += Math.hypot(at[0] - x, at[1] - y);
  }
  return sum / flock.count;
};

describe('the flock', () => {
  it('is the same flock from the same seed', () => {
    const [a, b, other] = [flockOf(800), flockOf(800), flockOf(800, 4)];
    for (const flock of [a, b, other]) fly(flock, 2);
    expect(Array.from(a.x)).toEqual(Array.from(b.x));
    expect(Array.from(a.x)).not.toEqual(Array.from(other.x));
  });

  it('keeps almost every bird in view, minute after minute', () => {
    for (const seed of [1, 2, 3]) {
      const flock = flockOf(1200, seed);
      for (let n = 0; n < 20; n++) {
        fly(flock, 3);
        let out = 0;
        for (let i = 0; i < flock.count; i++) {
          const [x, y] = seen(flock, i);
          expect(Number.isFinite(x + y)).toBe(true);
          if (Math.abs(x) > WIDE || Math.abs(y) > HIGH) out++;
        }
        expect(out / flock.count).toBeLessThan(0.02);
      }
    }
  });

  it('never stands still and never leaves in a flash', () => {
    const flock = flockOf(1000);
    const hand = { ...restingHand(), hawk: 1 };
    for (let n = 0; n < 240; n++) {
      flock.step(DT, n % 80 < 20 ? hand : restingHand(), 1);
      for (let i = 0; i < flock.count; i++) {
        const speed = Math.hypot(flock.vx[i], flock.vy[i], flock.vz[i]);
        expect(speed).toBeGreaterThan(0.23);
        expect(speed).toBeLessThan(1.26);
      }
    }
  });

  it('flies as one: neighbours go the same way', () => {
    const flock = flockOf(1500);
    fly(flock, 6);
    let agree = 0;
    let pairs = 0;
    for (let i = 0; i < flock.count; i += 5) {
      for (let j = 0; j < flock.count; j++) {
        const far = Math.hypot(
          flock.x[i] - flock.x[j],
          flock.y[i] - flock.y[j],
          flock.z[i] - flock.z[j],
        );
        if (i === j || far > 0.05) continue;
        const dot =
          flock.vx[i] * flock.vx[j] + flock.vy[i] * flock.vy[j] + flock.vz[i] * flock.vz[j];
        agree +=
          dot /
          (Math.hypot(flock.vx[i], flock.vy[i], flock.vz[i]) *
            Math.hypot(flock.vx[j], flock.vy[j], flock.vz[j]));
        pairs++;
      }
    }
    expect(pairs).toBeGreaterThan(100);
    expect(agree / pairs).toBeGreaterThan(0.8);
  });

  it('comes to the hand', () => {
    for (const [x, y] of [
      [1, 0.3],
      [-1, -0.2],
    ]) {
      const flock = flockOf(1000);
      fly(flock, 6, { ...restingHand(), follow: 1, x, y });
      const at = middle(flock);
      expect(Math.hypot(at[0] - x, at[1] - y)).toBeLessThan(0.45);
    }
  });

  it('opens a hole round the hawk and closes it again', () => {
    const flock = flockOf(2000);
    fly(flock, 4);
    const [x, y] = middle(flock);
    const before = within(flock, x, y, 0.2);
    expect(before).toBeGreaterThan(100);
    const hawk = { ...restingHand(), hawk: 1, fromX: x, fromY: y, hawkX: x, hawkY: y };
    fly(flock, 0.8, hawk);
    expect(within(flock, x, y, 0.2)).toBeLessThan(before * 0.15);
    fly(flock, 4);
    const [backX, backY] = middle(flock);
    expect(within(flock, backX, backY, 0.35)).toBeGreaterThan(before * 0.5);
  });

  it('does not let a quick hawk jump over birds', () => {
    // One tick from far on one side to far on the other, through the middle.
    const swept = flockOf(1000);
    const missed = flockOf(1000);
    fly(swept, 4);
    fly(missed, 4);
    const [, y] = middle(swept);
    const hawk = { ...restingHand(), hawk: 1, fromY: y, hawkX: 9, hawkY: y };
    swept.step(DT, { ...hawk, fromX: -9 }, 1);
    missed.step(DT, { ...hawk, fromX: 9 }, 1);
    let moved = 0;
    for (let i = 0; i < 1000; i++) if (swept.vy[i] !== missed.vy[i]) moved++;
    expect(moved).toBeGreaterThan(500);
  });

  it('draws in when it is called, and flies looser with more spread', () => {
    const [plain, called, loose] = [flockOf(1000), flockOf(1000), flockOf(1000)];
    fly(plain, 5);
    fly(called, 5, { ...restingHand(), call: 1 });
    fly(loose, 5, restingHand(), 1.6);
    expect(size(called)).toBeLessThan(size(plain) * 0.7);
    expect(size(loose)).toBeGreaterThan(size(plain) * 1.1);
  });

  it('takes more birds and fewer without disturbing the rest', () => {
    const flock = flockOf(500);
    fly(flock, 1);
    const first = Array.from(flock.x.subarray(0, 500));
    flock.setCount(MAX_BIRDS + 100);
    expect(flock.count).toBe(MAX_BIRDS);
    expect(Array.from(flock.x.subarray(0, 500))).toEqual(first);
    fly(flock, 0.5);
    flock.setCount(400);
    fly(flock, 0.5);
    expect(flock.count).toBe(400);
  });
});

describe('the murmuration under a hand', () => {
  afterEach(() => vi.unstubAllGlobals());

  /** How many birds are in a frame: each is one moveTo, in a look without streaks. */
  const birds = (frame: string): number => frame.match(/moveTo/g)?.length ?? 0;

  it('is flying the frame it opens', () => {
    const toy = runToy(murmuration);
    const first = toy.drawing();
    expect(birds(first)).toBe(4000);
    expect(toy.drawing()).not.toBe(first);
  });

  it('scatters for a click as well as for a held button', () => {
    const after = (press: boolean): string => {
      const toy = runToy(murmuration, { birds: 1000 });
      toy.tick(30);
      toy.event('move', 550, 330, 0);
      if (press) toy.event('down', 550, 330, 1);
      toy.event('up', 550, 330, 0);
      toy.event('leave', 0, 0, 0);
      toy.tick(12);
      return toy.drawing();
    };
    expect(after(true)).not.toBe(after(false));
  });

  it('changes its sky at once, and not the flock', () => {
    const paths = (look: string): string[] => {
      const toy = runToy(murmuration, { birds: 1000 });
      toy.tick(10);
      toy.host.params?.set('look', look);
      toy.tick();
      return toy.drawing().split('\n').slice(-7100);
    };
    const [dusk, night] = [paths('dusk'), paths('night')];
    expect(dusk.some((line) => line === `fillStyle=${LOOKS.dusk.birds[0]}`)).toBe(true);
    expect(night.some((line) => line === `fillStyle=${LOOKS.night.birds[0]}`)).toBe(true);
    const wings = (lines: string[]): string[] => lines.filter((l) => /To\(/.test(l)).slice(-4000);
    expect(wings(night)).toEqual(wings(dusk));
  });

  it('keeps its flock through a change of window, down to the smallest', () => {
    const toy = runToy(murmuration, { birds: 1000 });
    toy.tick(20);
    for (const [w, h] of [
      [420, 140],
      [320, 800],
      [2400, 300],
      [1100, 720],
    ]) {
      toy.resize(w, h);
      toy.tick(200);
      const frame = toy.drawing();
      expect(birds(frame)).toBe(1000);
      expect(frame).not.toContain('NaN');
      let shown = 0;
      for (const [, x, y] of frame.matchAll(/moveTo\((-?[\d.]+),(-?[\d.]+)\)/g))
        if (Number(x) > 0 && Number(x) < w && Number(y) > 0 && Number(y) < h) shown++;
      expect(shown).toBeGreaterThan(900);
    }
  });

  it('turns its spread on the wheel, and stops at the ends', () => {
    const toy = runToy(murmuration, { birds: 1000 });
    toy.event('move', 550, 330, 0);
    toy.wheel(-2);
    toy.tick();
    expect(toy.host.params?.get('spread')).toBe(1.2);
    toy.wheel(-20);
    toy.tick();
    expect(toy.host.params?.get('spread')).toBe(1.6);
  });
});
