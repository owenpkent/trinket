import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRng } from '../src/sdk/rng';
import antFarm from '../src/toys/ant-farm';
import { createColony, type Colony } from '../src/toys/ant-farm/colony';
import { runToy } from './toy-harness';

// These run a colony for hours of its own time.
vi.setConfig({ testTimeout: 60_000 });

const farm = (seed = 5, ants = 40, width = 520, height = 320): Colony => {
  const colony = createColony(width, height, createRng(seed));
  colony.setAnts(ants);
  return colony;
};
/** Seconds, with the ants at their quickest unless told otherwise. */
const run = (colony: Colony, seconds: number, speed = 4, digging = true): void => {
  for (let n = 0; n < seconds * 60; n++) colony.step(1 / 60, speed, digging);
};
const grains = (colony: Colony): number =>
  colony.sand.reduce((sum, tone) => sum + (tone ? 1 : 0), 0);
/** How many cells went from open to full or back. */
const changed = (a: Uint8Array, b: Uint8Array): number =>
  a.reduce((sum, tone, i) => sum + ((tone === 0) === (b[i] === 0) ? 0 : 1), 0);

describe('the colony', () => {
  it('opens with tunnels dug and hills beside them', () => {
    for (const [width, height] of [
      [520, 320],
      [250, 370],
      [900, 440],
      [150, 110],
    ]) {
      const colony = farm(3, 40, width, height);
      expect(colony.hollow).toBeGreaterThan(0.02);
      expect(colony.hollow).toBeLessThan(0.3);
      expect(colony.bridge.some((y, x) => y < colony.ground[x] - 5)).toBe(true);
      expect(colony.ants.some((ant) => !ant.outside)).toBe(true);
    }
  });

  it('digs, and never runs out of digging to do', () => {
    const colony = farm();
    const first = colony.hollow;
    run(colony, 60);
    expect(colony.hollow).toBeGreaterThan(first + 0.01);
    // Every tunnel that is dug is room for one that is filled in again.
    let before = colony.sand.slice();
    for (let stretch = 0; stretch < 6; stretch++) {
      run(colony, 240);
      expect(colony.hollow).toBeLessThan(0.24);
      expect(changed(before, colony.sand)).toBeGreaterThan(800);
      before = colony.sand.slice();
      // The hills stay under the lid.
      expect(Math.min(...colony.bridge)).toBeGreaterThan(20);
    }
  });

  it('never leaves an ant standing with its load, or outside the farm', () => {
    const colony = farm(8, 120);
    const held = new Map<object, number>();
    for (let second = 0; second < 400; second++) {
      run(colony, 1);
      for (const ant of colony.ants) {
        const time = ant.load > 0 ? (held.get(ant) ?? 0) + 1 : 0;
        held.set(ant, time);
        expect(time).toBeLessThan(60);
        expect(ant.x >= 0 && ant.x <= colony.width).toBe(true);
        expect(ant.y <= colony.height).toBe(true);
      }
    }
  });

  it('leaves the sand alone with digging off, or with the ants at a standstill', () => {
    for (const [speed, digging] of [
      [4, false],
      [0, true],
    ] as const) {
      const colony = farm();
      run(colony, 5, speed, digging);
      const before = colony.sand.slice();
      run(colony, 30, speed, digging);
      expect(changed(before, colony.sand)).toBe(0);
    }
  });

  it('carries food below, all of it', () => {
    const colony = farm();
    colony.drop(200, 10, 1);
    run(colony, 3, 1);
    expect(colony.food).toHaveLength(1);
    expect(colony.food[0].y).toBeGreaterThan(40);
    let most = 0;
    for (let second = 0; second < 120 && colony.food.length > 0; second++) {
      run(colony, 1);
      most = Math.max(most, colony.stores.length);
    }
    expect(colony.food).toHaveLength(0);
    expect(most).toBeGreaterThan(8);
    expect(colony.stores.every((crumb) => crumb.kind === 1)).toBe(true);
  });

  it('joins up a tunnel that somebody dug by hand', () => {
    const colony = farm();
    const [x0, x1, y] = [200, 320, 270];
    colony.carve(x0, y, x1, y);
    colony.carved();
    let visited = false;
    for (let second = 0; second < 150 && !visited; second++) {
      run(colony, 1);
      visited = colony.ants.some(
        (ant) => !ant.outside && Math.abs(ant.y - y) < 8 && ant.x > x0 + 10 && ant.x < x1 - 10,
      );
    }
    expect(visited).toBe(true);
  });

  it('opens its ways in again after sand is poured over them', () => {
    const colony = farm();
    /** Columns that are open just under the outline of the ground. */
    const wayIn = (): number[] => {
      const columns: number[] = [];
      for (let x = 0; x < colony.width; x++) {
        const y = colony.bridge[x] + 5;
        if (colony.sand[y * colony.width + x] === 0) columns.push(x);
      }
      return columns;
    };
    expect(wayIn().length).toBeGreaterThan(5);
    for (let n = 0; n < 1800 && (wayIn().length > 0 || n < 60); n++) {
      for (const x of wayIn()) colony.pour(x, 12, x, 12, 4);
      run(colony, 1 / 60, 0);
    }
    run(colony, 3, 0);
    expect(wayIn()).toHaveLength(0);
    run(colony, 120);
    expect(wayIn().length).toBeGreaterThan(5);
  });

  it('shakes flat and keeps every grain, and the ants begin again', () => {
    const colony = farm();
    run(colony, 20);
    const before = grains(colony);
    colony.shake();
    expect(Math.abs(grains(colony) - before)).toBeLessThan(colony.width * 3);
    expect(colony.hollow).toBe(0);
    run(colony, 90);
    expect(colony.hollow).toBeGreaterThan(0.01);
    expect(colony.ants.some((ant) => !ant.outside)).toBe(true);
  });

  it('keeps as many ants as it is told to', () => {
    const colony = farm(1, 10);
    colony.setAnts(120);
    expect(colony.ants).toHaveLength(120);
    colony.setAnts(20);
    expect(colony.ants).toHaveLength(20);
    run(colony, 5);
  });
});

describe('the ant farm under a hand', () => {
  afterEach(() => vi.unstubAllGlobals());

  /** What two farms differ in, one of them with this done to it. */
  const difference = (act: (toy: ReturnType<typeof runToy>) => void): number => {
    const pictures = [true, false].map((acted) => {
      const toy = runToy(antFarm, { speed: 0 });
      toy.tick(40);
      if (acted) act(toy);
      toy.event('leave', 0, 0, 0);
      toy.tick(120);
      return toy.picture().data;
    });
    let count = 0;
    for (let i = 3; i < pictures[0].length; i += 4) {
      if (Math.abs(pictures[0][i - 3] - pictures[1][i - 3]) > 30) count++;
    }
    return count;
  };
  const across = (toy: ReturnType<typeof runToy>, y: number, buttons: number): void => {
    toy.event('move', 300, y, 0);
    toy.event('down', 300, y, buttons);
    for (let x = 300; x <= 600; x += 20) {
      toy.event('move', x, y, buttons);
      toy.tick();
    }
    toy.event('up', 600, y, 0);
    toy.tick();
  };

  it('digs with the left button and pours with the right', () => {
    expect(difference((toy) => across(toy, 600, 1))).toBeGreaterThan(1500);
    expect(difference((toy) => across(toy, 130, 2))).toBeGreaterThan(100);
  });

  it('does nothing at all for a cursor that only passes over', () => {
    expect(difference((toy) => across(toy, 600, 0))).toBe(0);
  });

  it('drops food on a click, and digs nothing', () => {
    const click = (toy: ReturnType<typeof runToy>): void => {
      toy.event('move', 500, 600, 0);
      toy.event('down', 500, 600, 1);
      toy.tick(2);
      toy.event('up', 501, 600, 0);
      toy.tick();
    };
    expect(difference(click)).toBe(0);
    const [fed, plain] = [true, false].map((clicked) => {
      const toy = runToy(antFarm, { speed: 0 });
      toy.tick(40);
      if (clicked) click(toy);
      else toy.tick(3);
      toy.event('leave', 0, 0, 0);
      return toy.drawing().split('\n').length;
    });
    expect(fed).toBeGreaterThan(plain);
  });

  it('keeps the farm through a change of window, and only shows it at another size', () => {
    const toy = runToy(antFarm, { speed: 0 });
    toy.tick(45);
    across(toy, 600, 1);
    const before = toy.picture();
    toy.resize(420, 320);
    toy.tick(30);
    toy.resize(390, 800);
    toy.tick(30);
    toy.resize(1100, 720);
    toy.tick(30);
    const after = toy.picture();
    expect([after.width, after.height]).toEqual([before.width, before.height]);
    expect(Buffer.compare(Buffer.from(after.data), Buffer.from(before.data))).toBe(0);
  });
});
