import { existsSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { allToys } from '@sdk';
import { cameFrom, follow, headsFor, heldAtFirst, isPointing, restedFor } from '../src/shell/shelf';
import '../src/toys';

const toysDir = fileURLToPath(new URL('../src/toys/', import.meta.url));

/** The names src/shell/shelf.ts looks for. */
const NAMES = ['shelf.webp', 'shelf.png', 'shelf.jpg'];

const picturesIn = (id: string): string[] =>
  NAMES.map((name) => `${toysDir}${id}/${name}`).filter((path) => existsSync(path));

describe('the shelf', () => {
  // The shell matches a picture to a toy by its folder, so a toy whose folder
  // is not its id would stand there blank with nothing said.
  it('has one picture of every toy, in the folder named for its id', () => {
    const wrong = allToys().filter((toy) => picturesIn(toy.id).length !== 1);
    expect(wrong.map((toy) => toy.id)).toEqual([]);
    expect(allToys().length).toBeGreaterThan(0);
  });

  // They all load at once, before anything can be picked up.
  it('keeps every picture small', () => {
    const heavy = readdirSync(toysDir)
      .flatMap(picturesIn)
      .filter((path) => statSync(path).size > 60_000);
    expect(heavy).toEqual([]);
  });

  // Back from a toy, the shelf should be holding what was just played, and a
  // toy that is gone from the list must not leave it holding nothing.
  it('opens holding the toy that was put back, or else the first', () => {
    const toys = [{ id: 'one' }, { id: 'two' }, { id: 'three' }];
    expect(heldAtFirst(toys, 'two')).toBe(toys[1]);
    expect(heldAtFirst(toys, '')).toBe(toys[0]);
    expect(heldAtFirst(toys, 'gone')).toBe(toys[0]);
    expect(heldAtFirst([], 'two')).toBeUndefined();
  });

  // The case, with Play in it, above a row of toys that starts at y = 560.
  const theCase = { left: 30, top: 120, right: 1070, bottom: 480 };

  // Pointing at a toy holds it up at once, except for a cursor on its way to
  // Play, which crosses toys it does not mean. Up is a smaller y.
  it('tells a cursor heading for Play from one looking along the row', () => {
    expect(headsFor(500, 640, 0, -16, theCase)).toBe(true);
    // From the far end of the lower row, where the way to Play is nearly level.
    expect(headsFor(40, 640, 15, -4, theCase)).toBe(true);
    expect(headsFor(1060, 640, -15, -4, theCase)).toBe(true);
    // Along the row, with the little rise and fall of a hand.
    expect(headsFor(500, 640, 16, 0, theCase)).toBe(false);
    expect(headsFor(500, 640, 16, -1, theCase)).toBe(false);
    expect(headsFor(500, 640, -16, 1, theCase)).toBe(false);
    // Down onto the row from the case, or away below it.
    expect(headsFor(500, 500, 0, 16, theCase)).toBe(false);
    // Too short a move to have a heading: the first after a rest, or a tremor.
    expect(headsFor(500, 640, 0, -3, theCase)).toBe(false);
  });

  /** Whether a cursor that has been to each of these places is now heading for Play. */
  const headingAfter = (places: [number, number][]): boolean => {
    const way: { x: number; y: number }[] = [];
    for (const [x, y] of places) follow(way, x, y);
    const [x, y] = places.at(-1) ?? [0, 0];
    const from = cameFrom(way, x, y);
    return headsFor(from.x, from.y, x - from.x, y - from.y, theCase);
  };
  /** Every pixel from one height to another, at x = 500. */
  const straight = (from: number, to: number): [number, number][] =>
    Array.from({ length: Math.abs(to - from) + 1 }, (_, i) => [
      500,
      from + Math.sign(to - from) * i,
    ]);

  // Two rows of toys, the upper ending at y = 578 and the lower starting at
  // 586. A cursor goes down from the upper onto the lower, which is the toy
  // that is wanted, and turns straight back up for Play, across the upper one.
  it('knows a cursor that has just turned round for Play from one still going down', () => {
    // In three moves, as a quick hand is heard of.
    expect(
      headingAfter([
        [500, 575],
        [500, 589],
      ]),
    ).toBe(false);
    expect(
      headingAfter([
        [500, 575],
        [500, 589],
        [500, 575],
      ]),
    ).toBe(true);
    // A pixel at a time: a few pixels after the turn it is still below where
    // it was a moment before the turn, and it is going up all the same.
    for (const depth of [587, 589, 594, 600, 640]) {
      const down = straight(540, depth);
      expect(headingAfter(down)).toBe(false);
      expect(headingAfter([...down, ...straight(depth - 1, 577)])).toBe(true);
    }
    // And one that goes up, turns, and comes back down onto the lower toy.
    expect(headingAfter([...straight(640, 570), ...straight(571, 590)])).toBe(false);
  });

  // A hand at rest trembles, and a tremor is not a heading.
  it('takes no heading from a cursor that has only trembled where it is', () => {
    expect(
      headingAfter([
        [500, 640],
        [501, 639],
        [500, 640],
        [499, 641],
        [500, 639],
      ]),
    ).toBe(false);
  });

  it('remembers only the last of a long way', () => {
    const way: { x: number; y: number }[] = [];
    for (let x = 0; x < 5000; x++) follow(way, x, 640);
    expect(way.length).toBeLessThanOrEqual(64);
    expect(cameFrom(way, 4999, 640).x).toBeGreaterThan(4999 - 20);
  });

  // A cursor heading for Play must not pick up the toys it crosses on the
  // way, however slowly it goes. One that stops on a toy means it.
  it('takes a cursor that stops on a toy as pointing, and not one passing over', () => {
    // A toy crossed in half a second, 6 pixels a look: a slow hand, still moving.
    const crossing = [6, 6, 6, 6, 6, 6].reduce(restedFor, 0);
    expect(isPointing(crossing, false)).toBe(false);
    // Then it stops there, give or take a tremor.
    const stopped = [1, 0].reduce(restedFor, crossing);
    expect(isPointing(stopped, false)).toBe(true);
    // One look with no move in it is not yet a stop.
    expect(isPointing(restedFor(crossing, 0), false)).toBe(false);
    // Moving on again starts the count over.
    expect(restedFor(stopped, 30)).toBe(0);
  });

  // After a click the toy is chosen, and a pause on the way to Play is not a
  // change of mind. A long rest on another toy still is.
  it('takes a longer rest to change a toy that was clicked', () => {
    const pause = [1, 0, 3].reduce(restedFor, 0);
    expect(isPointing(pause, false)).toBe(true);
    expect(isPointing(pause, true)).toBe(false);
    const stay = Array.from({ length: 12 }, () => 0).reduce(restedFor, 0);
    expect(isPointing(stay, true)).toBe(true);
  });
});
