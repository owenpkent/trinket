import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ToyDefinition } from '../src/sdk/types';
import hourglasses from '../src/toys/hourglasses';
import sandTable from '../src/toys/sand-table';
import { runToy, type ToyRun } from './toy-harness';

/** What a dial's label says, and where on the canvas it is written. */
const labelOf = (run: ToyRun, name: string) => {
  const found = new RegExp(`fillText\\(${name}  ([^,]+),([-\\d.]+),([-\\d.]+)`).exec(run.drawing());
  if (!found) throw new Error(`No dial called ${name}.`);
  return { value: found[1], x: Number(found[2]), y: Number(found[3]) };
};

/** Every value the label shows while the dial is dragged up, a pixel a tick. */
const drag = (toy: ToyDefinition, name: string, pixels: number): string[] => {
  const run = runToy(toy);
  run.tick(5);
  const { value, x, y } = labelOf(run, name);
  const seen = [value];
  // The label hangs under the dial, so this is on its face.
  const from = y - 40;
  run.event('move', x, from, 0);
  run.event('down', x, from, 1);
  for (let i = 1; i <= pixels; i++) {
    run.event('move', x, from - i, 1);
    const now = labelOf(run, name).value;
    if (now !== seen.at(-1)) seen.push(now);
  }
  run.event('up', x, from - pixels, 0);
  run.tick(30);
  // Letting go leaves it on the position it had clicked to.
  expect(labelOf(run, name).value).toBe(seen.at(-1));
  return seen;
};

describe('the brass dials click from mark to mark under the hand', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('Sand Table', () => {
    expect(drag(sandTable, 'DRIFT', 40)).toEqual(['50%', '60%', '70%']);
    vi.unstubAllGlobals();
    expect(drag(sandTable, 'MORPH', 40)).toEqual(['40s', '57s', '80s']);
  });

  it('Hourglasses', () => {
    const seen = drag(hourglasses, 'TIME', 90);
    expect(seen.length).toBeGreaterThan(1);
    expect(new Set(seen).size).toBe(seen.length);
  });
});

/** The label before the wheel, after one notch up with the dial held still, and later. */
const wheelWhileHeld = (toy: ToyDefinition, name: string): string[] => {
  const run = runToy(toy);
  run.tick(5);
  const { value, x, y } = labelOf(run, name);
  run.event('move', x, y - 40, 0);
  run.event('down', x, y - 40, 1);
  run.tick();
  run.wheel(-1);
  const turned = labelOf(run, name).value;
  run.tick(5);
  const held = labelOf(run, name).value;
  run.event('up', x, y - 40, 0);
  run.tick(5);
  expect(labelOf(run, name).value).toBe(held);
  return [value, turned, held];
};

describe('the wheel turns a brass dial that is being held', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    [sandTable, 'SPEED'],
    [hourglasses, 'TIME'],
  ])('and it stays turned: $name', (toy, name) => {
    const [before, turned, held] = wheelWhileHeld(toy, name);
    expect(turned).not.toBe(before);
    expect(held).toBe(turned);
  });
});
