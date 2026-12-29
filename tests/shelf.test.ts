import { existsSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { allToys } from '@sdk';
import { heldAtFirst } from '../src/shell/shelf';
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
});
