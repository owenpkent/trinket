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

  /**
   * For how many looks a cursor had been resting at each look, when it was
   * at each of these places in turn. It came onto the toy at the first.
   */
  const looksOver = (places: [number, number][]): number[] => {
    const [[x, y] = [0, 0], ...later] = places;
    const rest = { x, y, looks: 0 };
    return later.map(([nextX, nextY]) => restedFor(rest, nextX, nextY));
  };
  /** Straight up from y = 640 at x = 500, this many pixels a look. */
  const climbing = (pixels: number, looks: number): [number, number][] =>
    Array.from({ length: looks + 1 }, (_, i) => [500, 640 - pixels * i]);
  const everPointing = (looks: number[], chosen: boolean): boolean =>
    looks.some((count) => isPointing(count, chosen));

  // Play is above the row, and a cursor on its way there must not pick up the
  // toys it crosses. One that stops on a toy means it.
  it('takes a cursor that stops on a toy as pointing, and not one passing over', () => {
    // A toy crossed in half a second, 6 pixels a look: a slow hand, still moving.
    const crossing = climbing(6, 6);
    expect(everPointing(looksOver(crossing), false)).toBe(false);
    // Then it stops there, give or take a tremor.
    const stopped: [number, number][] = [...crossing, [501, 604], [500, 604]];
    expect(isPointing(looksOver(stopped).at(-1) ?? 0, false)).toBe(true);
    // One look with no move in it is not yet a stop.
    expect(everPointing(looksOver(stopped.slice(0, -1)), false)).toBe(false);
    // Moving on again starts the count over.
    expect(looksOver([...stopped, [500, 574]]).at(-1)).toBe(0);
  });

  // From one look to the next a slow hand has hardly moved, and if that were
  // all that was asked, it would be resting the whole way up. A rest is in one
  // place: each of these leaves where it began before it has lasted.
  it('does not take a hand that keeps going for one that has stopped, however slow', () => {
    // 2 pixels a look is 25 pixels a second, and 3 is under 40.
    for (const pixels of [2, 3, 4, 5]) {
      const looks = looksOver(climbing(pixels, 30));
      expect(everPointing(looks, false)).toBe(false);
      expect(everPointing(looks, true)).toBe(false);
    }
    // After a click it can go slower still: a pixel a look, across a whole toy.
    expect(everPointing(looksOver(climbing(1, 52)), true)).toBe(false);
  });

  // After a click the toy is chosen, and a pause on the way to Play is not a
  // change of mind. A long rest on another toy still is.
  it('takes a longer rest to change a toy that was clicked', () => {
    const pause: [number, number][] = [
      [500, 604],
      [501, 604],
      [500, 603],
      [501, 605],
    ];
    expect(everPointing(looksOver(pause), false)).toBe(true);
    expect(everPointing(looksOver(pause), true)).toBe(false);
    // Most of a second in one place, trembling a pixel or two about it.
    const stay = Array.from({ length: 12 }, (_, i): [number, number] => [
      500 + (i % 3) - 1,
      604 + (i % 2),
    ]);
    expect(isPointing(looksOver(stay).at(-1) ?? 0, true)).toBe(true);
  });
});
