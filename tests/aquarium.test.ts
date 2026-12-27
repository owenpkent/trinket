import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRng } from '../src/sdk/rng';
import aquarium from '../src/toys/aquarium';
import {
  MAX_FISH,
  MAX_FOOD,
  ORDER,
  SPECIES,
  createTank,
  type Fish,
  type Tank,
} from '../src/toys/aquarium/tank';
import { runToy } from './toy-harness';

const tank = (seed = 5, fish = 24, aspect = 1.6): Tank => {
  const made = createTank(aspect, createRng(seed));
  made.setFish(fish);
  return made;
};
const run = (t: Tank, seconds: number, bubbling = true, light = 1): void => {
  for (let n = 0; n < seconds * 60; n++) t.step(1 / 60, bubbling, light);
};
/** Whether a fish is in the water: under the surface, over the gravel, between the ends. */
const wet = (t: Tank, f: Fish): boolean =>
  Number.isFinite(f.x + f.y) && f.x >= 0 && f.x <= t.width && f.y > t.surface && f.y < t.bed(f.x);
const far = (f: Fish, x: number, y: number): number => Math.hypot(f.x - x, f.y - y);

describe('the tank', () => {
  it('opens full of fish, all of them in the water, whatever the shape of the window', () => {
    for (const aspect of [0.5, 1, 1.6, 2.6]) {
      const t = tank(5, 24, aspect);
      expect(t.width * t.height).toBeCloseTo(10_000, 3);
      expect(t.width / t.height).toBeCloseTo(aspect, 6);
      expect(t.fish).toHaveLength(24);
      expect(t.fish.every((f) => wet(t, f) && f.shown === 1)).toBe(true);
      // The air stone has been on a while.
      expect(t.bubbleCount).toBeGreaterThan(20);
    }
  });

  it('keeps every fish in the water, and swimming, for ten minutes', () => {
    const t = tank();
    const swum = t.fish.map(() => 0);
    for (let second = 0; second < 600; second++) {
      const before = t.fish.map((f) => f.x);
      run(t, 1);
      t.fish.forEach((f, n) => (swum[n] += Math.abs(f.x - before[n])));
      expect(t.fish.every((f) => wet(t, f))).toBe(true);
    }
    // Not one of them hung where it was.
    expect(Math.min(...swum)).toBeGreaterThan(t.width);
  });

  it('swims nose first: a fish goes the way it faces', () => {
    const t = tank();
    let moves = 0;
    let backwards = 0;
    for (let n = 0; n < 60 * 120; n++) {
      const before = t.fish.map((f) => f.x);
      t.step(1 / 60, true, 1);
      t.fish.forEach((f, k) => {
        const dx = f.x - before[k];
        // Slower than this it is only being nudged by a neighbour.
        if (Math.abs(dx) < 2 / 60) return;
        moves++;
        if (dx * f.face < 0) backwards++;
      });
    }
    expect(moves).toBeGreaterThan(10_000);
    expect(backwards / moves).toBeLessThan(0.01);
  });

  it('has the fish asked for, kind by kind, and lets the rest go', () => {
    const t = tank(5, 6);
    for (const count of [6, 18, 48, 24, 12, 30]) {
      t.setFish(count);
      expect(t.count).toBe(count);
      // Those sent away fade back into the murk, and then they are gone.
      run(t, 3);
      expect(t.fish).toHaveLength(count);
      expect(t.fish.map((f) => f.kind)).toEqual(
        Array.from({ length: count }, (_, n) => ORDER[n % ORDER.length]),
      );
      expect(t.fish.every((f) => f.shown === 1)).toBe(true);
      expect([...t.byDepth].sort((a, b) => b.z - a.z)).toEqual(t.byDepth);
    }
    // Sent away and asked for again before they have gone.
    t.setFish(24);
    run(t, 3);
    t.setFish(12);
    t.step(1 / 60, true, 1);
    t.setFish(24);
    run(t, 2);
    expect(new Set(t.fish.filter((f) => f.kind === 2).map((f) => f.look)).size).toBe(2);
    t.setFish(1000);
    expect(t.count).toBe(MAX_FISH);
    // The two angelfish in a tank are not the same colour.
    expect(new Set(t.fish.filter((f) => f.kind === 2).map((f) => f.look)).size).toBe(2);
    expect(ORDER.every((kind) => kind >= 0 && kind < SPECIES.length)).toBe(true);
  });

  it('comes to food and eats it', () => {
    const t = tank();
    run(t, 5);
    const [x, y] = [t.width * 0.3, t.height * 0.4];
    t.pinch(x, y);
    expect(t.foodCount).toBe(6);
    t.feed(x, y, x + 24, y);
    const flakes = t.foodCount;
    const fed = new Set<Fish>();
    let seconds = 0;
    while (t.foodCount > 0 && seconds < 40) {
      run(t, 0.25);
      seconds += 0.25;
      for (const f of t.fish) if (f.gulp < 0.3) fed.add(f);
    }
    expect(t.foodCount).toBe(0);
    // It was a scramble, and not one greedy fish.
    expect(fed.size).toBeGreaterThan(4);
    expect(fed.size).toBeLessThanOrEqual(flakes);
    // They got to most of it before it reached the bottom.
    expect(seconds).toBeLessThan(15);
  });

  it('sprinkles food along a drag, and never more than there is room for', () => {
    const t = tank();
    t.pinch(20, 20);
    t.feed(20, 20, 80, 22);
    // A pinch, and then a flake for every couple of units the hand went.
    expect(t.foodCount).toBeGreaterThan(6 + 20);
    expect(t.foodCount).toBeLessThan(6 + 30);
    for (let n = 0; n < 200; n++) t.pinch(50, 30);
    expect(t.foodCount).toBe(MAX_FOOD);
    for (let n = 0; n < t.foodCount; n++) {
      expect(t.foodY[n]).toBeGreaterThan(t.surface);
      expect(t.foodY[n]).toBeLessThan(t.bed(t.foodX[n]));
    }
  });

  it('lets food fall to the gravel, where it is eaten or goes in the end', () => {
    // With no fish at all, to see the food on its own.
    const t = tank(5, 0);
    t.pinch(60, 10);
    run(t, 40);
    expect(t.foodCount).toBe(6);
    for (let n = 0; n < 6; n++) {
      expect(t.foodLies[n]).toBe(1);
      expect(t.foodY[n]).toBeCloseTo(t.bed(t.foodX[n]) - 0.3, 3);
    }
    run(t, 50);
    expect(t.foodCount).toBe(0);

    // And with them: those that live on the bottom clear it up.
    const fed = tank(5, 12);
    fed.pinch(60, fed.bed(60) - 1);
    run(fed, 30);
    expect(fed.foodCount).toBe(0);
  });

  it('scatters from a tap on the glass, and settles again', () => {
    const t = tank();
    run(t, 5);
    const tetras = t.fish.filter((f) => f.kind === 0);
    const x = tetras.reduce((sum, f) => sum + f.x, 0) / tetras.length;
    const y = tetras.reduce((sum, f) => sum + f.y, 0) / tetras.length;
    const spread = (): number => tetras.reduce((sum, f) => sum + far(f, x, y), 0) / tetras.length;
    const before = spread();
    t.tap(x, y);
    expect(t.ringAge.some((age) => age === 0)).toBe(true);
    expect(tetras.some((f) => f.fright > 0)).toBe(true);
    run(t, 1);
    expect(spread()).toBeGreaterThan(before + 6);
    run(t, 10);
    expect(t.fish.every((f) => f.fright <= 0)).toBe(true);
  });

  it('keeps away from a finger held against the glass', () => {
    const t = tank();
    run(t, 5);
    const [x, y] = [t.width / 2, t.height * 0.45];
    for (let n = 0; n < 60 * 4; n++) {
      t.hold(x, y, x, y);
      t.step(1 / 60, true, 1);
    }
    expect(Math.min(...t.fish.map((f) => far(f, x, y)))).toBeGreaterThan(9);
    t.letGo();
    run(t, 3);
    expect(t.fish.every((f) => f.fright <= 0)).toBe(true);
  });

  it('slows down as the lamp goes down', () => {
    const swum = (light: number): number => {
      const t = tank();
      let total = 0;
      for (let n = 0; n < 60 * 60; n++) {
        t.step(1 / 60, true, light);
        for (const f of t.fish) total += f.speed;
      }
      return total;
    };
    expect(swum(0)).toBeLessThan(swum(1) * 0.75);
  });

  it('stops its bubbles when the air is turned off', () => {
    const t = tank();
    run(t, 2);
    for (let n = 0; n < t.bubbleCount; n++) {
      expect(t.bubbleY[n]).toBeGreaterThan(t.surface);
      expect(t.bubbleY[n]).toBeLessThan(t.height);
    }
    run(t, 12, false);
    expect(t.bubbleCount).toBe(0);
    run(t, 2, true);
    expect(t.bubbleCount).toBeGreaterThan(10);
  });

  it('is the same tank behind a window of another shape', () => {
    const t = tank();
    run(t, 5);
    t.pinch(30, 12);
    t.pinch(90, t.bed(90) - 0.5);
    run(t, 0.5);
    const food = t.foodCount;
    const lying = t.foodLies.slice(0, food).join();
    const across = t.fish.map((f) => f.x / t.width);
    const kinds = t.fish.map((f) => f.kind);
    for (const aspect of [0.6, 2.4, 1.6]) {
      t.reshape(aspect);
      expect(t.width * t.height).toBeCloseTo(10_000, 3);
      expect(t.fish.map((f) => f.kind)).toEqual(kinds);
      expect(t.foodCount).toBe(food);
      expect(t.foodLies.slice(0, food).join()).toBe(lying);
      t.fish.forEach((f, n) => {
        expect(f.x / t.width).toBeCloseTo(across[n], 5);
        expect(wet(t, f)).toBe(true);
      });
      for (let n = 0; n < food; n++) {
        // What lay on the gravel still lies on it.
        if (t.foodLies[n] === 1) expect(t.foodY[n]).toBeCloseTo(t.bed(t.foodX[n]) - 0.3, 3);
        expect(t.foodY[n]).toBeGreaterThan(t.surface);
      }
      for (let n = 0; n < t.bubbleCount; n++) {
        expect(Math.abs(t.bubbleX[n] - t.stone)).toBeLessThan(3);
      }
    }
  });

  it('is the same every time from the same seed', () => {
    const [a, b] = [tank(9), tank(9)];
    for (const t of [a, b]) {
      run(t, 5);
      t.pinch(40, 20);
      t.tap(70, 30);
      run(t, 20);
    }
    expect(a.fish.map((f) => [f.x, f.y, f.face])).toEqual(b.fish.map((f) => [f.x, f.y, f.face]));
    expect(a.foodCount).toBe(b.foodCount);
  });
});

describe('the aquarium under a hand', () => {
  afterEach(() => vi.unstubAllGlobals());

  type Run = ReturnType<typeof runToy>;
  /** Everything drawn a while after something is done, or after nothing is. */
  const drawn = (act?: (toy: Run) => void): string => {
    const toy = runToy(aquarium);
    toy.tick(40);
    act?.(toy);
    toy.event('leave', 0, 0, 0);
    toy.tick(30);
    return toy.drawing();
  };
  const across = (toy: Run, buttons: number): void => {
    toy.event('move', 300, 300, 0);
    if (buttons !== 0) toy.event('down', 300, 300, buttons);
    for (let x = 300; x <= 600; x += 20) {
      toy.event('move', x, 300, buttons);
      toy.tick();
    }
    if (buttons !== 0) toy.event('up', 600, 300, 0);
    toy.tick();
  };
  /** How many flakes of food and rings on the glass a frame has in it. */
  const count = (frame: string, what: RegExp): number => frame.match(what)?.length ?? 0;
  const FLAKE = /fillStyle=#(e8563a|f2a23a|f3d86a|8fbf4f)/g;
  const RING_DRAWN = /strokeStyle=#f0ffff[\s\S]*$/;

  it('is swimming the frame it opens', () => {
    const toy = runToy(aquarium);
    const first = toy.drawing();
    expect(count(first, /drawImage/g)).toBeGreaterThan(200);
    expect(toy.drawing()).not.toBe(first);
  });

  it('feeds with the left button: a pinch for a click and a trail for a drag', () => {
    const plain = drawn();
    expect(count(plain, FLAKE)).toBe(0);
    const clicked = drawn((toy) => {
      toy.event('move', 500, 300, 0);
      toy.event('down', 500, 300, 1);
      toy.tick(2);
      toy.event('up', 500, 300, 0);
      toy.tick();
    });
    const dragged = drawn((toy) => across(toy, 1));
    expect(count(clicked, FLAKE)).toBeGreaterThan(0);
    expect(count(clicked, FLAKE)).toBeLessThanOrEqual(6);
    expect(count(dragged, FLAKE)).toBeGreaterThan(count(clicked, FLAKE));
  });

  it('drops food only for the part of a drag that is over the glass', () => {
    const toy = runToy(aquarium);
    toy.tick(40);
    const to = (x: number, y: number): number => {
      toy.event('move', x, y, 1);
      return count(toy.drawing(), FLAKE);
    };
    toy.event('move', 35, 180, 0);
    toy.event('down', 35, 180, 1);
    toy.tick();
    // Out through the side, and then a long way down beside the tank.
    const out = to(-60, 180);
    expect(to(-60, 550)).toBeLessThanOrEqual(out);
    const beside = to(-60, 200);
    expect(beside).toBeLessThanOrEqual(out);
    // Back over the glass with the button still held, it sprinkles again.
    expect(to(300, 200)).toBeGreaterThan(beside + 10);
  });

  it('opens with still water when the bubbles were left off', () => {
    const toy = runToy(aquarium, {}, undefined, new Map([['bubbles', false]]));
    const air = /fillStyle=rgba\(220,250,250,0\.16\)[\s\S]*?\nfill\(\)/;
    const first = toy.drawing().match(air)?.[0];
    expect(first).toBeDefined();
    expect(count(first ?? '', /arc\(/g)).toBe(0);
  });

  it('taps the glass with the right button, and feeds nothing', () => {
    const rings = (frame: string): number => count(frame.match(RING_DRAWN)?.[0] ?? '', /arc\(/g);
    const tapped = drawn((toy) => {
      toy.event('move', 500, 300, 0);
      toy.event('down', 500, 300, 2);
      toy.tick(2);
      toy.event('up', 500, 300, 0);
    });
    expect(rings(drawn())).toBe(0);
    expect(rings(tapped)).toBeGreaterThan(0);
    expect(count(tapped, FLAKE)).toBe(0);
    expect(tapped).not.toBe(drawn());
  });

  it('does nothing at all for a cursor that only passes over', () => {
    expect(drawn((toy) => across(toy, 0))).toBe(drawn((toy) => toy.tick(17)));
  });

  it('turns the lamp with the wheel, between moonlight and day', () => {
    const toy = runToy(aquarium);
    toy.tick(5);
    const lamp = (): number => toy.host.params.view.num('lamp');
    expect(lamp()).toBe(1);
    toy.wheel(3);
    toy.tick(2);
    expect(lamp()).toBeCloseTo(0.7, 9);
    toy.wheel(30);
    toy.tick(2);
    expect(lamp()).toBe(0);
    toy.wheel(-4);
    toy.tick(2);
    expect(lamp()).toBeCloseTo(0.4, 9);
  });

  it('keeps its fish and what they were fed through a change of window', () => {
    const toy = runToy(aquarium);
    toy.tick(30);
    across(toy, 1);
    toy.event('leave', 0, 0, 0);
    const fish = (frame: string): number => count(frame, /globalAlpha=1\.0000\nsetTransform/g);
    const before = toy.drawing();
    for (const [width, height] of [
      [420, 320],
      [390, 800],
      [1100, 720],
    ]) {
      toy.resize(width, height);
      const after = toy.drawing();
      expect(fish(after)).toBe(fish(before));
      expect(count(after, FLAKE)).toBeGreaterThan(0);
    }
    expect(fish(before)).toBe(24);
  });
});
