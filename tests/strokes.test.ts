import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ToyDefinition } from '../src/sdk/types';
import antFarm from '../src/toys/ant-farm';
import aquarium from '../src/toys/aquarium';
import bonsai from '../src/toys/bonsai';
import bubbleWrap from '../src/toys/bubble-wrap';
import clouds from '../src/toys/clouds';
import drawingGears from '../src/toys/drawing-gears';
import fallingSand from '../src/toys/falling-sand';
import ferrofluid from '../src/toys/ferrofluid';
import growingMaze from '../src/toys/growing-maze';
import hourglasses from '../src/toys/hourglasses';
import jellyfish from '../src/toys/jellyfish';
import kaleidoscope from '../src/toys/kaleidoscope';
import lavaLamp from '../src/toys/lava-lamp';
import liquidLight from '../src/toys/liquid-light';
import marbleMaze from '../src/toys/marble-maze';
import mazePage from '../src/toys/maze-page';
import murmuration from '../src/toys/murmuration';
import newtonsCradle from '../src/toys/newtons-cradle';
import poi from '../src/toys/poi';
import ripplePool from '../src/toys/ripple-pool';
import sandTable from '../src/toys/sand-table';
import spinArt from '../src/toys/spin-art';
import spinner from '../src/toys/spinner';
import splat from '../src/toys/splat';
import swirl from '../src/toys/swirl';
import tessellation from '../src/toys/tessellation';
import zenGarden from '../src/toys/zen-garden';
import { runToy, type ToyRun } from './toy-harness';

// These run whole toys, which takes a busy CI machine several times as long.
vi.setConfig({ testTimeout: 60_000 });

/**
 * A drag is exactly the movement from press to release. A tick only samples the
 * pointer, so a release and the hover after it, or the last of a flick and its
 * release, often arrive together. Every toy that drags is put through the same
 * orders of events, and everything it draws afterwards is compared.
 */
interface Case {
  name: string;
  toy: ToyDefinition;
  settings?: Record<string, number | string | boolean>;
  /** Something there to take hold of, in a window of 1100 by 720. */
  at: [x: number, y: number];
  /** Which way a drag goes from there. */
  way: [x: number, y: number];
  buttons: number[];
}

const LEFT = 1;
const RIGHT = 2;

const cases: Case[] = [
  { name: 'Falling Sand', toy: fallingSand, at: [500, 200], way: [60, 0], buttons: [LEFT] },
  // On the dune: there has to be something to erase.
  { name: 'Falling Sand', toy: fallingSand, at: [800, 620], way: [60, 0], buttons: [RIGHT] },
  {
    name: 'Zen Garden, the rake',
    toy: zenGarden,
    settings: { stones: 0 },
    at: [500, 300],
    way: [20, 60],
    buttons: [LEFT, RIGHT],
  },
  { name: 'Sand Table, the ball', toy: sandTable, at: [600, 330], way: [60, 20], buttons: [LEFT] },
  { name: 'Sand Table, smoothing', toy: sandTable, at: [550, 360], way: [90, 0], buttons: [RIGHT] },
  { name: 'Spinner', toy: spinner, at: [650, 360], way: [0, 42], buttons: [LEFT] },
  { name: 'Spinner, the dial', toy: spinner, at: [795, 360], way: [0, 60], buttons: [LEFT] },
  { name: 'Swirl', toy: swirl, at: [680, 390], way: [0, 60], buttons: [LEFT] },
  {
    name: "Newton's Cradle",
    toy: newtonsCradle,
    at: [550, 387],
    way: [90, 0],
    buttons: [LEFT],
  },
  {
    name: 'Hourglasses, a glass',
    toy: hourglasses,
    at: [650, 200],
    way: [40, 60],
    buttons: [LEFT],
  },
  {
    name: 'Hourglasses, the dial',
    toy: hourglasses,
    at: [1052 - 176, 667],
    way: [0, -60],
    buttons: [LEFT],
  },
  { name: 'Spiro Gears', toy: drawingGears, at: [700, 250], way: [40, 60], buttons: [LEFT] },
  ...[
    'pour',
    'ribbon',
    'chain',
    'lay',
    'rake',
    'wipe',
    'sponge',
    'torch',
    'tilt',
    'stir',
    'twirl',
  ].map((tool): Case => ({
    name: `Spin Art, ${tool}`,
    toy: spinArt,
    settings: { tool },
    at: [650, 390],
    way: [60, 30],
    buttons: tool === 'pour' ? [LEFT, RIGHT] : [LEFT],
  })),
  // On the wall, clear of the pots down the side.
  { name: 'Splat', toy: splat, at: [650, 260], way: [60, 30], buttons: [LEFT] },
  { name: 'Bubble Wrap', toy: bubbleWrap, at: [500, 300], way: [200, 0], buttons: [LEFT] },
  {
    name: 'Kaleidoscope',
    toy: kaleidoscope,
    at: [500, 300],
    way: [200, 0],
    buttons: [LEFT, RIGHT],
  },
  { name: 'Liquid Light', toy: liquidLight, at: [500, 300], way: [60, 0], buttons: [LEFT, RIGHT] },
  { name: 'Lava Lamp', toy: lavaLamp, at: [550, 560], way: [60, 0], buttons: [LEFT, RIGHT] },
  { name: 'Ferrofluid', toy: ferrofluid, at: [480, 330], way: [60, 0], buttons: [LEFT, RIGHT] },
  { name: 'Ant Farm', toy: antFarm, at: [500, 600], way: [60, 20], buttons: [LEFT] },
  // Poured in the open air, where there is room for it.
  { name: 'Ant Farm', toy: antFarm, at: [500, 130], way: [60, 0], buttons: [RIGHT] },
  { name: 'Aquarium', toy: aquarium, at: [500, 300], way: [60, 0], buttons: [LEFT, RIGHT] },
  { name: 'Jellyfish', toy: jellyfish, at: [500, 300], way: [60, 0], buttons: [LEFT, RIGHT] },
  // An empty hand: the shears, the wire and the can are picked up with a click, not dragged.
  { name: 'Bonsai, the trunk', toy: bonsai, at: [551, 514], way: [60, 0], buttons: [LEFT] },
  { name: 'Ripple Pool', toy: ripplePool, at: [500, 300], way: [60, 0], buttons: [LEFT, RIGHT] },
  { name: 'Clouds', toy: clouds, at: [500, 300], way: [60, 0], buttons: [LEFT, RIGHT] },
  {
    name: 'Murmuration',
    toy: murmuration,
    settings: { birds: 1000 },
    at: [550, 330],
    way: [60, 0],
    buttons: [LEFT, RIGHT],
  },
  // Two or three corridors, so that a drag always has a wall to cross.
  {
    name: 'Growing Maze',
    toy: growingMaze,
    at: [550, 300],
    way: [60, 40],
    buttons: [LEFT, RIGHT],
  },
  { name: 'Marble Maze', toy: marbleMaze, at: [550, 300], way: [60, 40], buttons: [LEFT] },
  { name: 'Poi', toy: poi, at: [500, 300], way: [60, 0], buttons: [LEFT, RIGHT] },
  { name: 'Maze Page', toy: mazePage, at: [550, 300], way: [60, 40], buttons: [LEFT] },
  // The right button irons a wire for as long as it is held, wherever it goes.
  {
    name: 'Tessellation, bending',
    toy: tessellation,
    at: [520, 360],
    way: [40, -30],
    buttons: [LEFT],
  },
  {
    name: 'Tessellation, flipping',
    toy: tessellation,
    settings: { tiling: 'flip-arcs' },
    at: [500, 300],
    way: [120, 0],
    buttons: [LEFT, RIGHT],
  },
  {
    name: 'Tessellation, melting',
    toy: tessellation,
    settings: { tiling: 'melt' },
    at: [500, 300],
    way: [90, 40],
    buttons: [LEFT, RIGHT],
  },
  {
    name: 'Tessellation, Penrose',
    toy: tessellation,
    settings: { tiling: 'penrose-kites' },
    at: [500, 300],
    way: [60, 20],
    buttons: [LEFT],
  },
];

interface Gesture {
  /** Ticks between the press and the last movement. None: all in one tick. */
  hold: number;
  /** Drag this share of the way just before letting go. */
  drag: number;
  /** Then, with no button, on by this much in the same tick. */
  hover: number;
}

/** The last image, as a short text. WebGL toys do not put one. */
const picture = (run: ToyRun): string => {
  let hash = 0;
  try {
    for (const byte of run.picture().data) hash = (Math.imul(hash, 31) + byte) | 0;
  } catch {
    return 'no image';
  }
  return String(hash);
};

describe('a drag is exactly the movement from press to release', () => {
  afterEach(() => vi.unstubAllGlobals());

  /** Everything the toy draws, on the tick of the release and a while after. */
  const after = (c: Case, button: number, gesture: Gesture): string => {
    const run: ToyRun = runToy(c.toy, c.settings);
    const [x, y] = c.at;
    const to = (share: number): [number, number] => [x + c.way[0] * share, y + c.way[1] * share];
    run.tick(20);
    run.event('move', x, y, 0);
    run.tick(2);
    run.event('down', x, y, button);
    if (gesture.hold > 0) run.tick(gesture.hold);
    if (gesture.drag !== 0) run.event('move', ...to(gesture.drag), button);
    run.event('up', ...to(gesture.drag), 0);
    if (gesture.hover !== 0) run.event('move', ...to(gesture.drag + gesture.hover), 0);
    // The cursor goes, so that nothing drawn at the cursor is compared.
    run.event('leave', 0, 0, 0);
    const first = run.drawing();
    run.tick(6);
    return `${first}\n${run.drawing()}\n${picture(run)}`;
  };

  for (const c of cases) {
    for (const button of c.buttons) {
      const name = `${c.name}, ${button === LEFT ? 'left' : 'right'} button`;
      it(name, () => {
        for (const hold of [0, 4]) {
          const still = after(c, button, { hold, drag: 0, hover: 0 });
          const dragged = after(c, button, { hold, drag: 1, hover: 0 });
          // Movement after the release changes nothing, dragged or not.
          expect(after(c, button, { hold, drag: 0, hover: 1 }) === still).toBe(true);
          expect(after(c, button, { hold, drag: 1, hover: -2 }) === dragged).toBe(true);
          // The same movement just before it does.
          expect(dragged === still).toBe(false);
        }
      });
    }
  }
});

/**
 * The cursor stays over the toy in these. Events that share a tick must leave a
 * toy exactly as it would be had they come a tick apart.
 */
describe('strokes that share a tick stay apart', () => {
  afterEach(() => vi.unstubAllGlobals());

  for (const c of cases) {
    it(`${c.name}, ${c.buttons.includes(LEFT) ? 'left' : 'right'} button`, () => {
      const [x, y] = c.at;
      const [wx, wy] = c.way;
      const run = (apart: boolean, first: number, second: number, lift: boolean): string => {
        const toy = runToy(c.toy, c.settings);
        toy.tick(20);
        toy.event('move', x, y, 0);
        toy.tick(2);
        toy.event('down', x, y, first);
        toy.tick(2);
        toy.event('move', x + wx, y + wy, first);
        if (lift) {
          toy.event('up', x + wx, y + wy, 0);
          toy.event('move', x - wx, y - wy, 0);
        }
        if (apart) toy.tick();
        toy.event(lift ? 'down' : 'move', lift ? x - wx : x + wx, lift ? y - wy : y + wy, second);
        toy.event('move', x, y, second);
        toy.tick(apart ? 1 : 2);
        const drawn = toy.drawing();
        return `${drawn}\n${picture(toy)}`;
      };
      for (const [first, second, lift] of [
        [LEFT, LEFT, true],
        [RIGHT, LEFT, true],
        [LEFT, RIGHT, true],
        [LEFT, LEFT | RIGHT, false],
      ] as const) {
        const same = run(false, first, second, lift) === run(true, first, second, lift);
        expect([first, second, lift, same]).toEqual([first, second, lift, true]);
      }
    });
  }

  /* Both buttons down, then one let go, and the hand moves on with the other. */
  for (const c of cases) {
    it(`${c.name}: a grab ends with its own button`, () => {
      const [x, y] = c.at;
      const [wx, wy] = c.way;
      const run = (apart: boolean, first: number, rest: number): string => {
        const toy = runToy(c.toy, c.settings);
        toy.tick(20);
        toy.event('move', x, y, 0);
        toy.tick(2);
        toy.event('down', x, y, first);
        toy.tick();
        toy.event('move', x, y, LEFT | RIGHT);
        toy.tick();
        toy.event('move', x, y, rest);
        if (apart) toy.tick();
        toy.event('move', x + wx, y + wy, rest);
        toy.tick(apart ? 1 : 2);
        toy.event('up', x + wx, y + wy, 0);
        return `${toy.drawing()}\n${picture(toy)}`;
      };
      for (const [first, rest] of [
        [LEFT, RIGHT],
        [RIGHT, LEFT],
        [LEFT, LEFT],
      ]) {
        const same = run(false, first, rest) === run(true, first, rest);
        expect([first, rest, same]).toEqual([first, rest, true]);
      }
    });
  }

  it('Spinner: a very quick drag of the dial does not push the wheel', () => {
    const drag = (quick: boolean): string => {
      const run = runToy(spinner);
      run.tick(20);
      run.event('move', 650, 360, 0);
      run.event('down', 650, 360, LEFT);
      // Long enough to catch it: a short press is a click, which spins it.
      run.tick(60);
      run.event('up', 650, 360, 0);
      run.tick(60);
      run.event('move', 760, 360, 0);
      run.event('down', 760, 360, LEFT);
      if (!quick) run.tick();
      run.event('move', 730, 390, LEFT);
      run.event('up', 730, 390, 0);
      // Long enough for the ring to settle, wherever it started from.
      run.tick(240);
      return run.drawing();
    };
    expect(drag(true) === drag(false)).toBe(true);
  });

  it('Spinner: only a hand with no button down brushes it', () => {
    const pass = (button: number, moved: number, hover: number): string => {
      const run = runToy(spinner);
      run.tick(20);
      run.event('move', 650, 360, 0);
      run.event('down', 650, 360, LEFT);
      // Long enough to catch it: a short press is a click, which spins it.
      run.tick(60);
      run.event('up', 650, 360, 0);
      run.tick(60);
      if (button !== 0) run.event('down', 650, 360, button);
      run.tick(4);
      run.event('move', 650, 360 + moved, button);
      if (button !== 0) run.event('up', 650, 360 + moved, 0);
      run.event('move', 650, 360 + moved + hover, 0);
      run.tick();
      run.event('leave', 0, 0, 0);
      run.tick(3);
      return run.drawing();
    };
    const still = pass(RIGHT, 0, 0);
    expect(pass(RIGHT, 42, 0) === still).toBe(true);
    expect(pass(RIGHT, 42, 42) === still).toBe(true);
    expect(pass(0, 42, 0) === still).toBe(false);
  });

  it("Newton's Cradle: a click on a ball does not throw it with the approach", () => {
    const click = (from: number, hold: number): string => {
      const run = runToy(newtonsCradle);
      run.tick(20);
      run.event('move', 748 - from, 387, 0);
      run.tick(30);
      run.event('move', 748, 387, 0);
      run.event('down', 748, 387, LEFT);
      run.tick(hold);
      run.event('up', 748, 387, 0);
      run.tick(20);
      return run.drawing();
    };
    for (const hold of [1, 4]) expect(click(90, hold) === click(0, hold)).toBe(true);
  });

  it("Newton's Cradle: a cursor with no button down does not move a ball", () => {
    const pass = (button: number): string => {
      const run = runToy(newtonsCradle);
      run.tick(20);
      run.event('move', 550, 387, 0);
      if (button !== 0) run.event('down', 550, 387, button);
      for (let x = 550; x <= 640; x += 15) {
        run.event('move', x, 387, button);
        run.tick();
      }
      if (button !== 0) run.event('up', 640, 387, 0);
      run.event('leave', 0, 0, 0);
      run.tick(3);
      return run.drawing();
    };
    const still = (): string => {
      const run = runToy(newtonsCradle);
      run.tick(30);
      return run.drawing();
    };
    expect(pass(0) === still()).toBe(true);
    expect(pass(LEFT) === still()).toBe(false);
  });

  it("Newton's Cradle: a ball stays where it is when pressed off its centre", () => {
    const press = (offX: number, offY: number, hold: number): string => {
      const run = runToy(newtonsCradle);
      run.tick(20);
      run.event('move', 550 + offX, 387 + offY, 0);
      run.event('down', 550 + offX, 387 + offY, LEFT);
      run.tick(hold);
      return run.drawing();
    };
    for (const hold of [1, 10]) {
      const centre = press(0, 0, hold);
      expect(press(30, 0, hold) === centre).toBe(true);
      expect(press(-30, 0, hold) === centre).toBe(true);
      expect(press(20, 25, hold) === centre).toBe(true);
    }
  });

  it('Sand Table: a hover that ends on a dial does not undo a drag in the tray', () => {
    const drag = (moved: number, hoverX: number, hoverY: number): string => {
      const run = runToy(sandTable);
      run.tick(20);
      run.event('move', 280, 380, 0);
      run.tick(2);
      run.event('down', 280, 380, LEFT);
      run.event('move', 280 - moved, 380, LEFT);
      run.event('up', 280 - moved, 380, 0);
      run.event('move', hoverX, hoverY, 0);
      run.tick();
      run.event('leave', 0, 0, 0);
      run.tick(60);
      return run.drawing();
    };
    expect(drag(10, 200, 380) === drag(10, 270, 380)).toBe(true);
    expect(drag(10, 200, 380) === drag(0, 200, 380)).toBe(false);
  });
});
