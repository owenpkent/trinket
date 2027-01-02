import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRng } from '../src/sdk/rng';
import jellyfish from '../src/toys/jellyfish';
import {
  ARMS,
  ARM_NODES,
  MAX_JELLIES,
  MOTES,
  NODES,
  RISE,
  SQUEEZE,
  TENTACLES,
  TENTACLE_NODES,
  TOUCH_REACH,
  createBloom,
  restingHand,
  silence,
  squeeze,
  type Bloom,
  type Hand,
} from '../src/toys/jellyfish/bloom';
import { LOOKS } from '../src/toys/jellyfish/looks';
import { createWater } from '../src/toys/jellyfish/water';
import { fakeMicrophone } from './fake-microphone';
import { runToy } from './toy-harness';

vi.setConfig({ testTimeout: 60_000 });

const DT = 1 / 60;
const WIDE = 1.5;
const HIGH = 1;

const bloomOf = (count: number, seed = 3, wide = WIDE, high = HIGH): Bloom =>
  createBloom(createRng(seed), wide, high, count);
const swim = (bloom: Bloom, seconds: number, hand: Hand = restingHand()): void => {
  for (let n = 0; n < seconds * 60; n++) bloom.step(DT, hand, 1, 1);
};
/** The lengths of the pieces of every thread of jelly `i`, each over the thread's first. */
const stretch = (bloom: Bloom, i: number): number[] => {
  const ratios: number[] = [];
  let first = i * NODES;
  for (let chain = 0; chain < TENTACLES + ARMS; chain++) {
    const points = chain < TENTACLES ? TENTACLE_NODES : ARM_NODES;
    const piece = (n: number): number =>
      Math.hypot(bloom.nx[n + 1] - bloom.nx[n], bloom.ny[n + 1] - bloom.ny[n]);
    for (let n = first + 1; n < first + points - 1; n++) ratios.push(piece(n) / piece(first));
    first += points;
  }
  return ratios;
};
/** How fast the water goes, at its fastest. */
const fastest = (bloom: Bloom): number => {
  let most = 0;
  for (let gx = 0.05; gx < bloom.wide; gx += 0.05) {
    for (let gy = 0.05; gy < bloom.high; gy += 0.05) {
      bloom.water.at(gx, gy);
      most = Math.max(most, Math.hypot(bloom.water.ux, bloom.water.uy));
    }
  }
  return most;
};

describe('the water', () => {
  it('takes a push where it is given and nowhere else, and loses it again', () => {
    const water = createWater(WIDE, HIGH);
    water.push(0.4, 0.5, 0.6, 0.5, 1, 0, 0.1, 0.5);
    water.at(0.5, 0.5);
    expect(water.ux).toBeGreaterThan(0.3);
    expect(Math.abs(water.uy)).toBeLessThan(1e-6);
    water.at(1.2, 0.2);
    expect(water.ux).toBe(0);
    for (let n = 0; n < 60 * 8; n++) water.step(DT);
    for (const [px, py] of [
      [0.5, 0.5],
      [0.8, 0.5],
      [1.2, 0.2],
    ]) {
      water.at(px, py);
      expect(Math.hypot(water.ux, water.uy)).toBeLessThan(0.01);
    }
  });

  it('carries a push on the way it was going', () => {
    const water = createWater(WIDE, HIGH);
    water.push(0.5, 0.5, 0.5, 0.5, 1.5, 0, 0.1, 1);
    // Just past where the push ended, and as far behind it.
    water.at(0.64, 0.5);
    const before = water.ux;
    for (let n = 0; n < 10; n++) water.step(DT);
    water.at(0.64, 0.5);
    expect(water.ux).toBeGreaterThan(before + 0.02);
    water.at(0.36, 0.5);
    expect(water.ux).toBeLessThan(0.05);
  });

  it('goes outwards from a touch, all round', () => {
    const water = createWater(WIDE, HIGH);
    water.burst(0.7, 0.5, 0.2, 0.5);
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      water.at(0.7 + dx * 0.08, 0.5 + dy * 0.08);
      expect(water.ux * dx + water.uy * dy).toBeGreaterThan(0.1);
    }
  });

  it('answers for any place, in the tank or out of it', () => {
    const water = createWater(0.3, 0.02);
    water.push(-5, -5, 9, 9, 1, 1, 0.5, 1);
    for (const [px, py] of [
      [-3, -3],
      [0.1, 0.01],
      [99, 99],
    ]) {
      water.at(px, py);
      expect(Number.isFinite(water.ux + water.uy)).toBe(true);
    }
  });
});

describe('a bell', () => {
  it('squeezes quickly and opens slowly, and is open when the beat comes round', () => {
    expect(squeeze(0)).toBe(0);
    expect(squeeze(SQUEEZE)).toBe(1);
    expect(squeeze(0.999)).toBe(0);
    // Half way in after half the squeeze, and half way out again only much later.
    expect(squeeze(SQUEEZE / 2)).toBeCloseTo(0.5, 5);
    expect(squeeze(SQUEEZE * 1.5)).toBeGreaterThan(0.75);
    for (let phase = 0; phase < 1; phase += 0.01) {
      expect(squeeze(phase)).toBeGreaterThanOrEqual(0);
      expect(squeeze(phase)).toBeLessThanOrEqual(1);
    }
  });
});

describe('the bloom', () => {
  it('is the same bloom from the same seed', () => {
    const [a, b, other] = [bloomOf(7), bloomOf(7), bloomOf(7, 4)];
    for (const bloom of [a, b, other]) swim(bloom, 3);
    expect(Array.from(a.nx)).toEqual(Array.from(b.nx));
    expect(Array.from(a.x)).not.toEqual(Array.from(other.x));
  });

  it('opens with every thread already trailing', () => {
    const bloom = bloomOf(7);
    for (let i = 0; i < 7; i++) {
      const tip = i * NODES + TENTACLE_NODES - 1;
      expect(bloom.shown[i]).toBe(1);
      expect(bloom.ny[tip]).toBeGreaterThan(bloom.y[i] + bloom.size[i] * 2);
    }
  });

  it('keeps every jelly in the tank and near its own level, minute after minute', () => {
    // In a narrow tank this many are a crowd, and what those above throw out
    // behind them carries the ones below a long way down before they climb back.
    for (const [wide, high, seed, strays] of [
      [1.5, 1, 1, 0.2],
      [1.5, 1, 2, 0.2],
      [0.5, 1.25, 3, 0.75],
      [5, 0.62, 4, 0.25],
    ]) {
      const bloom = bloomOf(MAX_JELLIES, seed, wide, high);
      const first = Array.from(bloom.y);
      for (let n = 0; n < 60; n++) {
        swim(bloom, 5);
        for (let i = 0; i < MAX_JELLIES; i++) {
          expect(Number.isFinite(bloom.x[i] + bloom.y[i] + bloom.turn[i])).toBe(true);
          expect(bloom.x[i]).toBeGreaterThan(-0.05);
          expect(bloom.x[i]).toBeLessThan(wide + 0.05);
          expect(bloom.y[i]).toBeGreaterThan(0.05);
          expect(bloom.y[i]).toBeLessThan(high);
          expect(Math.abs(bloom.y[i] - first[i])).toBeLessThan(strays);
        }
      }
    }
  });

  it('swims: a beat carries a jelly the way its crown points, and it sinks between', () => {
    const bloom = bloomOf(1);
    let rose = 0;
    let sank = 0;
    for (let n = 0; n < 60 * 30; n++) {
      const before = bloom.y[0];
      // It is still gathering speed when the squeeze ends, and coasts on it.
      const squeezing = bloom.phase[0] > 0.05 && bloom.phase[0] < 0.55;
      const gliding = bloom.phase[0] > 0.8;
      bloom.step(DT, restingHand(), 1, 1);
      if (squeezing) rose += before - bloom.y[0];
      if (gliding) sank += bloom.y[0] - before;
    }
    expect(rose).toBeGreaterThan(bloom.size[0] * 3);
    expect(sank).toBeGreaterThan(0);
  });

  it('never stretches a thread, however the water is stirred', () => {
    const bloom = bloomOf(MAX_JELLIES);
    for (let n = 0; n < 240; n++) {
      const at = 0.2 + 0.004 * n;
      if (n % 2 === 0) bloom.stir(at, 0.2, at + 0.05, 0.9, DT);
      else bloom.stir(at + 0.05, 0.9, at, 0.2, DT);
      if (n % 40 === 0) bloom.touch(at, 0.5);
      bloom.step(DT, restingHand(), 1, 1);
    }
    for (let i = 0; i < MAX_JELLIES; i++) {
      for (const ratio of stretch(bloom, i)) {
        expect(ratio).toBeGreaterThan(0.999);
        expect(ratio).toBeLessThan(1.001);
      }
    }
  });

  it('is carried by a hand going through the water, threads, motes and all', () => {
    const [still, stirred] = [bloomOf(7), bloomOf(7)];
    for (let n = 0; n < 30; n++) {
      stirred.stir(0.2 + 0.03 * n, 0.5, 0.23 + 0.03 * n, 0.5, DT);
      for (const bloom of [still, stirred]) bloom.step(DT, restingHand(), 1, 1);
    }
    swim(still, 0.5);
    swim(stirred, 0.5);
    let bells = 0;
    let tips = 0;
    let motes = 0;
    let alight = 0;
    for (let i = 0; i < 7; i++) {
      bells += (stirred.x[i] - still.x[i]) / 7;
      for (let t = 0; t < TENTACLES; t++) {
        const tip = i * NODES + t * TENTACLE_NODES + TENTACLE_NODES - 1;
        tips += (stirred.nx[tip] - still.nx[tip]) / (7 * TENTACLES);
      }
    }
    for (let m = 0; m < MOTES; m++) {
      motes += (stirred.mx[m] - still.mx[m]) / MOTES;
      if (stirred.spark[m] > still.spark[m]) alight++;
    }
    // All of it the way the hand went, and what is lightest furthest.
    expect(bells).toBeGreaterThan(0.002);
    expect(tips).toBeGreaterThan(bells);
    expect(motes).toBeGreaterThan(0.002);
    expect(alight).toBeGreaterThan(20);
    expect(still.spark.every((light) => light === 0)).toBe(true);
  });

  it('lets a current die away, and a hand that does not move makes none', () => {
    const bloom = bloomOf(7);
    const own = fastest(bloom);
    bloom.stir(0.5, 0.5, 0.5, 0.5, DT);
    bloom.step(DT, restingHand(), 1, 1);
    expect(fastest(bloom)).toBeLessThan(own * 1.5 + 0.02);
    bloom.stir(0.3, 0.5, 0.36, 0.5, DT);
    bloom.step(DT, restingHand(), 1, 1);
    expect(fastest(bloom)).toBeGreaterThan(0.5);
    swim(bloom, 10);
    expect(fastest(bloom)).toBeLessThan(own * 1.5 + 0.02);
  });

  it('lights the near ones for a touch, the nearest first, and not the far', () => {
    const bloom = bloomOf(MAX_JELLIES, 3, 3, 1);
    const [tx, ty] = [0.6, 0.5];
    const far = (i: number): number => Math.hypot(bloom.x[i] - tx, bloom.y[i] - ty);
    const reached = Array.from({ length: MAX_JELLIES }, (_, i) => i).filter(
      (i) => far(i) < TOUCH_REACH * 0.8,
    );
    const beyond = Array.from({ length: MAX_JELLIES }, (_, i) => i).filter(
      (i) => far(i) > TOUCH_REACH * 1.3,
    );
    expect(reached.length).toBeGreaterThan(1);
    expect(beyond.length).toBeGreaterThan(1);
    const from = reached.map(far);
    const litAt = new Map<number, number>();
    bloom.touch(tx, ty);
    for (let n = 0; n < 90; n++) {
      bloom.step(DT, restingHand(), 1, 1);
      for (const i of reached) if (!litAt.has(i) && bloom.since[i] < 0.02) litAt.set(i, n);
    }
    expect(litAt.size).toBe(reached.length);
    const byDistance = reached
      .slice()
      .sort((a, b) => from[reached.indexOf(a)] - from[reached.indexOf(b)]);
    const times = byDistance.map((i) => litAt.get(i) ?? -1);
    // In order, but for a tick or two: they swim while the news is on its way.
    for (let k = 1; k < times.length; k++) expect(times[k]).toBeGreaterThan(times[k - 1] - 3);
    expect(times[times.length - 1]).toBeGreaterThan(times[0] + 5);
    for (const i of reached) expect(bloom.lit[i]).toBeGreaterThan(0.05);
    for (const i of beyond) expect(bloom.lit[i]).toBeLessThan(0.01);
    // And it is gone again before long.
    swim(bloom, 8);
    for (const i of reached) expect(bloom.lit[i]).toBeLessThan(0.02);
  });

  it('comes on softly and never blinks, however fast the clicks', () => {
    const bloom = bloomOf(7);
    let most = 0;
    let rise = 0;
    let fall = 0;
    for (let n = 0; n < 60 * 4; n++) {
      // Seven or eight clicks a second, right on top of it wherever it goes.
      if (n % 8 === 0) bloom.touch(bloom.x[1], bloom.y[1]);
      const before = bloom.lit[1];
      bloom.step(DT, restingHand(), 1, 1);
      rise = Math.max(rise, bloom.lit[1] - before);
      if (bloom.lit[1] > most) most = bloom.lit[1];
      else fall = Math.max(fall, most - bloom.lit[1]);
    }
    expect(most).toBeGreaterThan(0.8);
    // No more than a seventh of the way in a tick, and held once it is up.
    expect(rise).toBeLessThan(0.15);
    expect(fall).toBeLessThan(0.12);
  });

  it('comes to a light that is held, from every side', () => {
    const bloom = bloomOf(MAX_JELLIES);
    const hand = { light: 1, x: 0.75, y: 0.5 };
    const mean = (): number => {
      let sum = 0;
      for (let i = 0; i < MAX_JELLIES; i++)
        sum += Math.hypot(bloom.x[i] - hand.x, bloom.y[i] - hand.y) / MAX_JELLIES;
      return sum;
    };
    const before = mean();
    swim(bloom, 40, hand);
    expect(mean()).toBeLessThan(before * 0.6);
    // And goes home again when it is let go.
    swim(bloom, 90);
    expect(mean()).toBeGreaterThan(before * 0.8);
  });

  it('keeps every bell inside the glass, with a light held at any edge', () => {
    for (const [x, y] of [
      [0.005, HIGH / 2],
      [WIDE - 0.005, HIGH / 2],
      [WIDE / 2, 0.005],
      [WIDE / 2, HIGH - 0.005],
    ]) {
      const bloom = bloomOf(MAX_JELLIES);
      const hand = { light: 1, x, y };
      // The furthest any bell gets past the glass, at any tick.
      let out = 0;
      for (let n = 0; n < 60 * 30; n++) {
        bloom.step(DT, hand, 1, 1);
        for (let i = 0; i < MAX_JELLIES; i++) {
          const r = bloom.size[i];
          out = Math.max(out, r - bloom.x[i], bloom.x[i] - (WIDE - r));
          out = Math.max(out, r - bloom.y[i], bloom.y[i] - (HIGH - r));
        }
      }
      expect(out).toBeLessThan(1e-5);
    }
  });

  // A light at the bottom calls a new jelly down as hard as it swims up, so
  // the glass brings it in: coming in is not left to the swimming.
  it('brings a new jelly into the tank in two seconds, with a light held at the bottom', () => {
    const bloom = bloomOf(7);
    const hand = { light: 1, x: WIDE / 2, y: HIGH - 0.005 };
    for (let n = 0; n < 60; n++) bloom.step(DT, hand, 1, 1);
    bloom.setCount(8);
    bloom.step(DT, hand, 1, 1);
    expect(bloom.y[7]).toBeGreaterThan(HIGH);
    for (let n = 0; n < RISE * 60 + 1; n++) bloom.step(DT, hand, 1, 1);
    // In, and it stays in for as long as the light is held there.
    for (let n = 0; n < 60 * 30; n++) {
      bloom.step(DT, hand, 1, 1);
      expect(bloom.y[7]).toBeLessThanOrEqual(HIGH - bloom.size[7] + 1e-5);
    }
    expect(bloom.shown[7]).toBeGreaterThan(0.99);
  });

  it('takes more jellies and fewer, each new one swimming up from below', () => {
    const bloom = bloomOf(3);
    swim(bloom, 1);
    const first = Array.from(bloom.x.subarray(0, 3));
    expect(Array.from(bloom.shown.subarray(3))).toEqual(new Array(MAX_JELLIES - 3).fill(0));
    bloom.setCount(MAX_JELLIES + 5);
    expect(bloom.count).toBe(MAX_JELLIES);
    bloom.step(DT, restingHand(), 1, 1);
    for (let i = 3; i < MAX_JELLIES; i++) {
      expect(bloom.y[i]).toBeGreaterThan(HIGH);
      expect(bloom.shown[i]).toBeLessThan(0.05);
    }
    swim(bloom, 12);
    for (let i = 3; i < MAX_JELLIES; i++) {
      expect(bloom.y[i]).toBeLessThan(HIGH);
      expect(bloom.shown[i]).toBeGreaterThan(0.99);
    }
    bloom.setCount(2);
    swim(bloom, 6);
    expect(Array.from(bloom.shown.subarray(2))).toEqual(new Array(MAX_JELLIES - 2).fill(0));
    expect(bloom.shown[0]).toBe(1);
    // Those that were there were not disturbed by the coming and going.
    const alone = bloomOf(3);
    swim(alone, 1);
    expect(Array.from(alone.x.subarray(0, 3))).toEqual(first);
  });

  it('keeps its place in a tank of another shape, threads and all', () => {
    const bloom = bloomOf(7);
    swim(bloom, 2);
    const share = Array.from({ length: 7 }, (_, i) => [bloom.x[i] / WIDE, bloom.y[i] / HIGH]);
    const hung = bloom.ny[TENTACLE_NODES - 1] - bloom.y[0];
    bloom.reshape(0.6, 1.3);
    for (let i = 0; i < 7; i++) {
      expect(bloom.x[i] / 0.6).toBeCloseTo(share[i][0], 5);
      expect(bloom.y[i] / 1.3).toBeCloseTo(share[i][1], 5);
      for (const ratio of stretch(bloom, i)) expect(ratio).toBeCloseTo(1, 3);
    }
    expect(bloom.ny[TENTACLE_NODES - 1] - bloom.y[0]).toBeCloseTo(hung, 5);
    swim(bloom, 5);
    for (let i = 0; i < 7; i++) expect(Number.isFinite(bloom.x[i] + bloom.y[i])).toBe(true);
  });

  it('grows its bells and its tentacles when asked', () => {
    const bloom = bloomOf(3);
    const [bell, tip] = [bloom.size[0], TENTACLE_NODES - 1];
    const long = (): number => {
      let sum = 0;
      for (let n = 0; n < tip; n++)
        sum += Math.hypot(bloom.nx[n + 1] - bloom.nx[n], bloom.ny[n + 1] - bloom.ny[n]);
      return sum;
    };
    const before = long();
    for (let n = 0; n < 60; n++) bloom.step(DT, restingHand(), 1.4, 1);
    expect(bloom.size[0]).toBeCloseTo(bell * 1.4, 5);
    for (let n = 0; n < 60; n++) bloom.step(DT, restingHand(), 1, 1.5);
    expect(long()).toBeCloseTo(before * 1.5, 4);
  });
});

describe('a bloom that is listening', () => {
  const beat = { level: 0.8, treble: 0, beat: true };
  const between = { level: 0.8, treble: 0, beat: false };

  it('is no different for hearing silence', () => {
    const [deaf, listening] = [bloomOf(7), bloomOf(7)];
    for (let n = 0; n < 300; n++) {
      deaf.step(DT, restingHand(), 1, 1);
      listening.step(DT, restingHand(), 1, 1, silence());
    }
    expect(Array.from(listening.nx)).toEqual(Array.from(deaf.nx));
    expect(Array.from(listening.lit)).toEqual(Array.from(deaf.lit));
    expect(Array.from(listening.spark)).toEqual(Array.from(deaf.spark));
  });

  it('squeezes on the beat, the near ones first, and those that just have sit it out', () => {
    const bloom = bloomOf(MAX_JELLIES);
    const ready = Array.from({ length: MAX_JELLIES }, (_, i) => bloom.phase[i] > 0.5);
    const just = Array.from({ length: MAX_JELLIES }, (_, i) => bloom.phase[i] < 0.3);
    expect(ready.filter(Boolean).length).toBeGreaterThan(2);
    expect(just.filter(Boolean).length).toBeGreaterThan(1);
    const before = Array.from(bloom.phase);
    const squeezedAt = new Map<number, number>();
    bloom.step(DT, restingHand(), 1, 1, beat);
    for (let n = 1; n < 20; n++) {
      for (let i = 0; i < MAX_JELLIES; i++)
        if (ready[i] && !squeezedAt.has(i) && bloom.phase[i] < 0.1) squeezedAt.set(i, n);
      bloom.step(DT, restingHand(), 1, 1, between);
    }
    // Every one that was ready, within a sixth of a second.
    expect(squeezedAt.size).toBe(ready.filter(Boolean).length);
    const nearest = [...squeezedAt.keys()].sort((a, b) => bloom.depth[b] - bloom.depth[a]);
    expect(squeezedAt.get(nearest[0])).toBeLessThan(squeezedAt.get(nearest[nearest.length - 1])!);
    // And one in the middle of a squeeze went on with it.
    for (let i = 0; i < MAX_JELLIES; i++)
      if (just[i]) expect(bloom.phase[i]).toBeGreaterThan(before[i]);
  });

  it('keeps time with a drum: the bloom squeezes together, beat after beat', () => {
    const bloom = bloomOf(MAX_JELLIES);
    let together = 0;
    for (let n = 0; n < 60 * 20; n++) {
      bloom.step(DT, restingHand(), 1, 1, n % 30 === 0 ? beat : between);
      // A quarter of a second after each beat: how many are in the squeeze of it.
      if (n % 30 === 15 && n > 300) {
        let squeezing = 0;
        for (let i = 0; i < MAX_JELLIES; i++) if (bloom.phase[i] < SQUEEZE) squeezing++;
        together = Math.max(together, squeezing);
      }
    }
    expect(together).toBeGreaterThan(MAX_JELLIES / 2);
    // And still each at its own level, for all the extra beats.
    for (let i = 0; i < MAX_JELLIES; i++) {
      expect(bloom.y[i]).toBeGreaterThan(0.05);
      expect(bloom.y[i]).toBeLessThan(HIGH);
    }
  });

  it('glows with the loudness, softly, and goes dark again when it is quiet', () => {
    const bloom = bloomOf(7);
    let rise = 0;
    for (let n = 0; n < 120; n++) {
      const before = bloom.lit[0];
      bloom.step(DT, restingHand(), 1, 1, n % 20 === 0 ? beat : between);
      rise = Math.max(rise, bloom.lit[0] - before);
    }
    for (let i = 0; i < 7; i++) expect(bloom.lit[i]).toBeGreaterThan(0.3);
    expect(rise).toBeLessThan(0.15);
    swim(bloom, 8);
    for (let i = 0; i < 7; i++) expect(bloom.lit[i]).toBeLessThan(0.02);
  });

  it('glints its motes with the high notes, more of them the more there is', () => {
    const alight = (treble: number): number => {
      const bloom = bloomOf(7);
      for (let n = 0; n < 30; n++)
        bloom.step(DT, restingHand(), 1, 1, { level: 0, treble, beat: false });
      return bloom.spark.filter((light) => light > 0.2).length;
    };
    expect(alight(0)).toBe(0);
    expect(alight(0.3)).toBeGreaterThan(10);
    expect(alight(1)).toBeGreaterThan(alight(0.3) * 1.5);
  });
});

describe('the jellyfish under a hand', () => {
  afterEach(() => vi.unstubAllGlobals());

  /** How many bells are in a frame: the outline of each is two curves over its crown. */
  const bells = (frame: string): number => (frame.match(/bezierCurveTo/g)?.length ?? 0) / 2;

  it('is swimming the frame it opens', () => {
    const toy = runToy(jellyfish);
    const first = toy.drawing();
    expect(bells(first)).toBe(7);
    expect(first).toContain('bezierCurveTo');
    expect(first).not.toContain('NaN');
    expect(toy.drawing()).not.toBe(first);
  });

  it('answers a hand that only moves, and a click, and each differently', () => {
    const after = (move: boolean, press: boolean): string => {
      const toy = runToy(jellyfish);
      toy.tick(30);
      toy.event('move', 400, 330, 0);
      toy.tick(2);
      if (move) toy.event('move', 640, 360, 0);
      if (press) {
        toy.event('down', move ? 640 : 400, move ? 360 : 330, 1);
        toy.event('up', move ? 640 : 400, move ? 360 : 330, 0);
      }
      toy.tick(20);
      toy.event('leave', 0, 0, 0);
      return toy.drawing();
    };
    const [still, moved, clicked] = [after(false, false), after(true, false), after(false, true)];
    expect(moved).not.toBe(still);
    expect(clicked).not.toBe(still);
    expect(clicked).not.toBe(moved);
    // The edge of a touch is the only circle there is.
    expect(clicked).toContain('arc(');
    expect(still).not.toContain('arc(');
  });

  it('shows a light in the hand only once a button has been held a while', () => {
    const lights = (frame: string): number => frame.match(/drawImage/g)?.length ?? 0;
    const toy = runToy(jellyfish, { glow: 0 });
    toy.tick(10);
    toy.event('move', 550, 330, 0);
    toy.event('down', 550, 330, 1);
    toy.tick(6);
    // A click is not a light, however many frames it lasts.
    const before = lights(toy.drawing());
    toy.tick(40);
    expect(lights(toy.drawing())).toBe(before + 2);
    toy.event('up', 550, 330, 0);
    toy.tick(240);
    expect(lights(toy.drawing())).toBe(before);
  });

  it('changes its water at once, and not the bloom', () => {
    const shapes = (look: string): string[] => {
      const toy = runToy(jellyfish);
      toy.tick(10);
      toy.host.params?.set('look', look);
      toy.tick();
      return toy.drawing().split('\n');
    };
    const [deep, abyss] = [shapes('deep'), shapes('abyss')];
    expect(deep).toContain(`fillStyle=${LOOKS.deep.tints[0].bell}`);
    expect(abyss).toContain(`fillStyle=${LOOKS.abyss.tints[0].bell}`);
    const lines = (all: string[]): string[] => all.filter((line) => /To\(|ellipse\(/.test(line));
    expect(lines(abyss)).toEqual(lines(deep));
  });

  it('keeps its bloom through a change of window, down to the smallest', () => {
    const toy = runToy(jellyfish);
    toy.tick(20);
    for (const [w, h] of [
      [420, 140],
      [320, 800],
      [2400, 300],
      [1100, 720],
    ]) {
      toy.resize(w, h);
      toy.tick(120);
      const frame = toy.drawing();
      expect(bells(frame)).toBe(7);
      expect(frame).not.toContain('NaN');
      let inside = 0;
      for (const [, x, y] of frame.matchAll(
        /setTransform\(-?[\d.]+,-?[\d.]+,-?[\d.]+,-?[\d.]+,(-?[\d.]+),(-?[\d.]+)\)/g,
      ))
        if (Number(x) > 0 && Number(x) < w && Number(y) > 0 && Number(y) < h) inside++;
      // Seven bells, and a clear of the transform after each.
      expect(inside).toBe(7);
    }
  });

  it('adds one and takes one away on the wheel, and stops at the ends', () => {
    const toy = runToy(jellyfish);
    toy.event('move', 550, 330, 0);
    toy.wheel(-2);
    toy.tick();
    expect(toy.host.params?.get('jellies')).toBe(9);
    toy.wheel(-20);
    toy.tick();
    expect(toy.host.params?.get('jellies')).toBe(MAX_JELLIES);
    toy.wheel(40);
    toy.tick();
    expect(toy.host.params?.get('jellies')).toBe(1);
  });

  it('draws at every setting a dial can reach', () => {
    const reaches: Record<string, number | string>[] = [
      { jellies: 1, size: 0.6, tentacles: 0.5, glow: 0, pace: 0.5 },
      { jellies: MAX_JELLIES, size: 1.4, tentacles: 1.5, glow: 2, pace: 1.5, look: 'lagoon' },
    ];
    for (const settings of reaches) {
      const toy = runToy(jellyfish, settings, { width: 420, height: 320 });
      toy.event('move', 100, 100, 0);
      toy.event('down', 100, 100, 1);
      toy.tick(120);
      expect(toy.drawing()).not.toContain('NaN');
    }
  });

  it('says so and swims on when there is nothing to listen with', () => {
    const toy = runToy(jellyfish);
    toy.tick(5);
    toy.host.params.trigger('listen');
    toy.tick();
    const frame = toy.drawing();
    expect(frame).toContain('fillText(No microphone to listen with,');
    expect(frame).not.toContain('NaN');
    // The word goes again, and the bloom does not.
    toy.tick(60 * 5);
    const later = toy.drawing();
    expect(later).not.toContain('fillText(');
    expect(later).toContain('bezierCurveTo');
  });

  it('says listening is not available in the Android app, and asks for nothing', () => {
    const mic = fakeMicrophone();
    const toy = runToy(jellyfish);
    Object.assign(window, { TrinketHost: {} });
    toy.host.params.trigger('listen');
    toy.tick();
    expect(toy.drawing()).toContain('fillText(Listening is not available in this app,');
    expect(mic.asked).toEqual([]);
  });

  it('asks for the microphone only when Listen is pressed, and keeps time with it', async () => {
    const mic = fakeMicrophone();
    const run = async (drum: boolean): Promise<string> => {
      const asked = mic.asked.length;
      const toy = runToy(jellyfish);
      toy.tick(30);
      expect(mic.asked.length).toBe(asked);
      toy.host.params.trigger('listen');
      toy.tick();
      expect(toy.drawing()).toContain('fillText(Waiting for the microphone,');
      await mic.answer();
      toy.tick();
      expect(toy.drawing()).toContain('fillText(Listening,');
      for (let n = 0; n < 240; n++) {
        mic.play(drum && n % 30 < 4 ? { 100: -12 } : {});
        toy.tick();
      }
      const frame = toy.drawing();
      toy.host.dispose();
      return frame;
    };
    const [quiet, drummed] = [await run(false), await run(true)];
    expect(mic.asked.length).toBe(2);
    expect(drummed).not.toBe(quiet);
    expect(drummed).not.toContain('NaN');
  });

  it('lets go of the microphone when it is told to, put away or reset', async () => {
    for (const end of ['press', 'dispose', 'reset'] as const) {
      const mic = fakeMicrophone();
      const toy = runToy(jellyfish);
      toy.host.params.trigger('listen');
      toy.tick();
      await mic.answer();
      toy.tick(5);
      expect(mic.live()).toBe(true);
      if (end === 'press') toy.host.params.trigger('listen');
      if (end === 'dispose') toy.host.dispose();
      if (end === 'reset') toy.host.reset();
      expect(mic.live()).toBe(false);
      expect(mic.closed()).toBe(1);
      if (end !== 'dispose') {
        toy.tick(5);
        // Not listening again until it is asked again.
        expect(mic.asked.length).toBe(1);
        if (end === 'press') expect(toy.drawing()).toContain('fillText(No longer listening,');
      }
      vi.unstubAllGlobals();
    }
  });

  it('says when the microphone is refused, and lets it be asked for again', async () => {
    const mic = fakeMicrophone({ refuse: 'NotAllowedError' });
    const toy = runToy(jellyfish);
    toy.host.params.trigger('listen');
    toy.tick();
    await mic.answer();
    toy.tick();
    expect(toy.drawing()).toContain('fillText(The microphone was refused,');
    toy.host.params.trigger('listen');
    toy.tick();
    expect(mic.asked.length).toBe(2);
  });
});
