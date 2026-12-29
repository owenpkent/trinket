import { existsSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { allToys } from '@sdk';
import { heldAtFirst, isPointing, restedFor } from '../src/shell/shelf';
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

  // A cursor going up to Play crosses toys it does not mean, and must not
  // pick them up on the way. One that stops on a toy means it.
  it('takes a cursor that rests on a toy as pointing, and not one passing over', () => {
    // 60 pixels of a toy crossed in three looks, at the pace of a slow hand.
    const crossing = [20, 20, 20].reduce(restedFor, 0);
    expect(isPointing(crossing, false)).toBe(false);
    // Then it stops there, give or take a tremor.
    expect(isPointing(restedFor(crossing, 2), false)).toBe(true);
    // Moving on again starts the count over.
    expect(restedFor(restedFor(crossing, 2), 30)).toBe(0);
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
