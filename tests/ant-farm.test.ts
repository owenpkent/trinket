import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRng } from '../src/sdk/rng';
import antFarm from '../src/toys/ant-farm';
import { createColony, type Colony } from '../src/toys/ant-farm/colony';
import { runToy } from './toy-harness';

// These run a colony for hours of its own time.
vi.setConfig({ testTimeout: 120_000 });

const farm = (seed = 5, ants = 80, width = 520, height = 320): Colony => {
  const colony = createColony(width, height, createRng(seed));
  colony.setAnts(ants);
  return colony;
};
/** Seconds, with the ants at their quickest unless told otherwise. */
const run = (colony: Colony, seconds: number, speed = 4, digging = true): void => {
  for (let n = 0; n < seconds * 60; n++) colony.step(1 / 60, speed, digging);
};
/**
 * Every grain there is: those lying still, those in the air and those in an ant's
 * jaws. A shake must be tested with no ant packing, whose load is counted apart.
 */
const grains = (colony: Colony): number =>
  colony.sand.reduce((sum, tone) => sum + (tone ? 1 : 0), 0) +
  colony.looseCount +
  colony.ants.reduce((sum, ant) => sum + (ant.task === 'haul' ? ant.load : 0), 0);
/** How many cells went from open to full or back. */
const changed = (a: Uint8Array, b: Uint8Array): number =>
  a.reduce((sum, tone, i) => sum + ((tone === 0) === (b[i] === 0) ? 0 : 1), 0);
const inside = (colony: Colony, ant: { x: number; y: number }): boolean =>
  ant.y > colony.skin[Math.floor(ant.x)] + 2;
/** Columns that are open a little way under the line of the ground: the ways in. */
const waysIn = (colony: Colony): number[] => {
  const columns: number[] = [];
  for (let x = 0; x < colony.width; x++) {
    if (colony.sand[(colony.ground[x] + 8) * colony.width + x] === 0) columns.push(x);
  }
  return columns;
};

describe('the colony', () => {
  it('opens with tunnels dug, hills beside them and ants at home', () => {
    for (const [width, height] of [
      [520, 320],
      [250, 370],
      [900, 440],
      [150, 110],
    ]) {
      const colony = farm(3, 80, width, height);
      expect(colony.hollow).toBeGreaterThan(0.02);
      expect(colony.hollow).toBeLessThan(0.2);
      expect(colony.skin.some((y, x) => y < colony.ground[x] - 2)).toBe(true);
      expect(colony.ants.some((ant) => inside(colony, ant))).toBe(true);
      expect(colony.looseCount).toBe(0);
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
      expect(colony.hollow).toBeLessThan(0.2);
      expect(changed(before, colony.sand)).toBeGreaterThan(800);
      before = colony.sand.slice();
      // The hills stay under the lid.
      expect(Math.min(...colony.skin)).toBeGreaterThan(15);
    }
  });

  it('goes on working after more tunnels are drawn than it would dig itself', () => {
    const colony = farm(5, 80, 250, 180);
    for (const y of [85, 105, 125, 145, 165]) {
      for (let x = 10; x < 240; x += 10) {
        colony.carve(x, y, x + 10, y);
        colony.step(1 / 60, 1, true);
      }
      colony.carved();
      run(colony, 1 / 6, 1);
    }
    run(colony, 240);
    let before = colony.sand.slice();
    for (let stretch = 0; stretch < 4; stretch++) {
      run(colony, 120);
      expect(changed(before, colony.sand)).toBeGreaterThan(200);
      expect(colony.ants.some((ant) => ant.task !== 'idle')).toBe(true);
      before = colony.sand.slice();
    }
  });

  it('is still at work when it has been left alone for a long while', () => {
    // A farm this size once stopped for good after sixteen minutes.
    const colony = farm(5, 80, 250, 180);
    run(colony, 18 * 60);
    let before = colony.sand.slice();
    for (let stretch = 0; stretch < 3; stretch++) {
      run(colony, 120);
      expect(changed(before, colony.sand)).toBeGreaterThan(50);
      expect(colony.ants.some((ant) => ant.task !== 'idle')).toBe(true);
      before = colony.sand.slice();
    }
  });

  it('carries what it digs out of doors, and loses none of it on the way', () => {
    const colony = farm();
    const before = colony.skin.reduce((sum, y, x) => sum + Math.max(0, colony.ground[x] - y), 0);
    run(colony, 120);
    const after = colony.skin.reduce((sum, y, x) => sum + Math.max(0, colony.ground[x] - y), 0);
    expect(after).toBeGreaterThan(before + 300);
  });

  it('never leaves an ant standing with its load, or outside the farm', () => {
    const colony = farm(8, 200);
    const held = new Map<object, number>();
    for (let second = 0; second < 400; second++) {
      run(colony, 1);
      for (const ant of colony.ants) {
        const time = ant.load > 0 ? (held.get(ant) ?? 0) + 1 : 0;
        held.set(ant, time);
        if (time >= 90) {
          const deep = Math.round(ant.y - colony.skin[Math.floor(ant.x)]);
          throw new Error(
            `An ant held its load 90s: ${ant.task} at ${ant.x.toFixed(0)},${ant.y.toFixed(0)}, ${deep} under the ground, stuck ${ant.stuck.toFixed(1)}, reach ${ant.reach.toFixed(0)}`,
          );
        }
        expect(ant.x >= 0 && ant.x <= colony.width).toBe(true);
        expect(ant.y >= 0 && ant.y <= colony.height).toBe(true);
      }
    }
  });

  it('keeps its ants from standing on one another', () => {
    const colony = farm(8, 120);
    run(colony, 120);
    let crowded = 0;
    let samples = 0;
    for (let second = 0; second < 60; second++) {
      run(colony, 1, 1);
      for (const a of colony.ants) {
        samples++;
        // An ant is eight cells long: this is one on top of another.
        if (colony.ants.some((b) => b !== a && Math.hypot(a.x - b.x, a.y - b.y) < 1.2)) crowded++;
      }
    }
    expect(crowded / samples).toBeLessThan(0.08);
  });

  it('leaves the sand alone with digging off, or with the ants at a standstill', () => {
    for (const [speed, digging, settle] of [
      [4, false, 60],
      [0, true, 5],
    ] as const) {
      const colony = farm();
      // What is already in an ant's jaws is carried out and put down first.
      run(colony, settle, speed, digging);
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
    let deepest = 0;
    for (let second = 0; second < 150 && colony.food.length > 0; second++) run(colony, 1);
    expect(colony.food).toHaveLength(0);
    // The last of it is still on its way down when the food is gone.
    let most = 0;
    for (let second = 0; second < 30; second++) {
      run(colony, 1);
      most = Math.max(most, colony.stores.length);
    }
    for (const crumb of colony.stores) deepest = Math.max(deepest, crumb.y);
    expect(most).toBeGreaterThan(8);
    expect(colony.stores.every((crumb) => crumb.kind === 1)).toBe(true);
    expect(deepest).toBeGreaterThan(colony.ground[200] + 20);
  });

  it('digs out a tunnel that somebody drew with a finger', () => {
    const colony = farm();
    const [x0, x1, y] = [200, 320, 270];
    /** Open cells in the middle of where the finger went. */
    const dug = (): number => {
      let open = 0;
      for (let x = x0 + 10; x < x1 - 10; x++) {
        for (let dy = -3; dy <= 3; dy++) if (colony.sand[(y + dy) * colony.width + x] === 0) open++;
      }
      return open;
    };
    const untouched = dug();
    colony.carve(x0, y, x1, y);
    colony.carved();
    // The finger itself leaves a furrow at once.
    const furrow = dug();
    expect(furrow).toBeGreaterThan(untouched + 200);
    run(colony, 240);
    // And the ants make a tunnel of it, that one of them is in.
    expect(dug()).toBeGreaterThan(furrow + 250);
    let visited = false;
    for (let second = 0; second < 120 && !visited; second++) {
      run(colony, 1);
      visited = colony.ants.some(
        (ant) => Math.abs(ant.y - y) < 6 && ant.x > x0 + 10 && ant.x < x1 - 10,
      );
    }
    expect(visited).toBe(true);
  });

  it('holds only so much of a long drag, and still digs where it went', () => {
    const colony = farm();
    const [x0, x1, y] = [200, 320, 270];
    let most = 0;
    for (let pass = 0; pass < 200; pass++) {
      colony.carve(pass % 2 ? x1 : x0, y, pass % 2 ? x0 : x1, y);
      most = Math.max(most, colony.trail);
    }
    expect(most).toBeLessThanOrEqual(512);
    colony.carved();
    expect(colony.trail).toBe(0);
    const open = (): number => {
      let count = 0;
      for (let x = x0 + 10; x < x1 - 10; x++) {
        for (let dy = -3; dy <= 3; dy++)
          if (colony.sand[(y + dy) * colony.width + x] === 0) count++;
      }
      return count;
    };
    const furrow = open();
    run(colony, 240);
    expect(open()).toBeGreaterThan(furrow + 100);
  });

  it('opens its ways in again after sand is poured over them', () => {
    const colony = farm();
    expect(waysIn(colony).length).toBeGreaterThan(5);
    for (let n = 0; n < 2400 && (waysIn(colony).length > 0 || n < 60); n++) {
      for (const x of waysIn(colony)) colony.pour(x, 12, x, 12, 4, 2);
      run(colony, 1 / 60, 0);
    }
    run(colony, 3, 0);
    expect(waysIn(colony)).toHaveLength(0);
    run(colony, 180);
    expect(waysIn(colony).length).toBeGreaterThan(5);
  });

  it('shakes its tunnels in, keeps every grain, and the ants begin again', () => {
    const colony = farm();
    run(colony, 20);
    // What is in an ant's jaws when the shake comes falls with the rest.
    expect(colony.ants.some((ant) => ant.task === 'haul' && ant.load > 0)).toBe(true);
    const before = grains(colony);
    colony.shake();
    expect(colony.shaking).toBe(1);
    for (let n = 0; n < 300 && colony.shaking > 0; n++) colony.step(1 / 60, 1, true);
    expect(colony.shaking).toBe(0);
    expect(grains(colony)).toBe(before);
    expect(colony.hollow).toBeLessThan(0.002);
    // The ground is as good as flat: no column stands far over its neighbour.
    for (let x = 1; x < colony.width; x++) {
      expect(Math.abs(colony.skin[x] - colony.skin[x - 1])).toBeLessThan(3);
    }
    run(colony, 120);
    expect(colony.hollow).toBeGreaterThan(0.01);
    expect(colony.ants.some((ant) => inside(colony, ant))).toBe(true);
  });

  it('keeps as many ants as it is told to', () => {
    const colony = farm(1, 20);
    colony.setAnts(200);
    expect(colony.ants).toHaveLength(200);
    colony.setAnts(20);
    expect(colony.ants).toHaveLength(20);
    run(colony, 5);
  });

  it('is the same colony every time, from the same seed', () => {
    const [a, b] = [farm(11), farm(11)];
    run(a, 30);
    run(b, 30);
    expect(changed(a.sand, b.sand)).toBe(0);
    expect(a.ants.map((ant) => ant.x)).toEqual(b.ants.map((ant) => ant.x));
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
    expect(difference((toy) => across(toy, 600, 1))).toBeGreaterThan(400);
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
    // What the finger kicked up comes down again first.
    toy.tick(180);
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

  it('keeps what was drawn before the window had settled', () => {
    const [resized, left] = [true, false].map((resize) => {
      const toy = runToy(antFarm, { speed: 0 });
      // The drag is over well inside the first half second.
      toy.tick(5);
      across(toy, 600, 1);
      if (resize) {
        toy.resize(420, 320);
        toy.resize(1100, 720);
      }
      toy.tick(180);
      return toy.picture().data;
    });
    expect(Buffer.compare(Buffer.from(resized), Buffer.from(left))).toBe(0);
  });
});
