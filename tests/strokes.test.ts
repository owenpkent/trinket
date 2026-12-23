import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ToyDefinition } from '../src/sdk/types';
import bubbleWrap from '../src/toys/bubble-wrap';
import fallingSand from '../src/toys/falling-sand';
import ferrofluid from '../src/toys/ferrofluid';
import hourglasses from '../src/toys/hourglasses';
import lavaLamp from '../src/toys/lava-lamp';
import newtonsCradle from '../src/toys/newtons-cradle';
import ripplePool from '../src/toys/ripple-pool';
import sandTable from '../src/toys/sand-table';
import spinner from '../src/toys/spinner';
import zenGarden from '../src/toys/zen-garden';
import { runToy, type ToyRun } from './toy-harness';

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
    at: [1052, 667],
    way: [0, -60],
    buttons: [LEFT],
  },
  { name: 'Bubble Wrap', toy: bubbleWrap, at: [500, 300], way: [200, 0], buttons: [LEFT] },
  { name: 'Lava Lamp', toy: lavaLamp, at: [550, 560], way: [60, 0], buttons: [LEFT, RIGHT] },
  { name: 'Ferrofluid', toy: ferrofluid, at: [480, 330], way: [60, 0], buttons: [LEFT, RIGHT] },
  { name: 'Ripple Pool', toy: ripplePool, at: [500, 300], way: [60, 0], buttons: [LEFT, RIGHT] },
];

interface Gesture {
  /** Ticks between the press and the last movement. None: all in one tick. */
  hold: number;
  /** Drag this share of the way just before letting go. */
  drag: number;
  /** Then, with no button, on by this much in the same tick. */
  hover: number;
}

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
