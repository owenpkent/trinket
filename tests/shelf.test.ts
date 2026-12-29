import { existsSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { allToys } from '@sdk';
import { headsFor, heldAtFirst, isPointing, restedFor } from '../src/shell/shelf';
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
