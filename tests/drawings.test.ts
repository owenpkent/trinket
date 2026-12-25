import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ToyDefinition } from '../src/sdk/types';
import fallingSand from '../src/toys/falling-sand';
import zenGarden from '../src/toys/zen-garden';
import { runToy, type ToyRun } from './toy-harness';

// These run whole toys, which takes a busy CI machine several times as long.
vi.setConfig({ testTimeout: 60_000 });

/**
 * A resize never loses a drawing. Each case runs twice through the same sizes,
 * once with a drawing and once without. Whatever differs is the drawing.
 */
describe('drawings survive a resize', () => {
  afterEach(() => vi.unstubAllGlobals());

  type Size = [width: number, height: number];

  const differing = (a: ToyRun, b: ToyRun): number => {
    const [one, two] = [a.picture(), b.picture()];
    expect([one.width, one.height]).toEqual([two.width, two.height]);
    let count = 0;
    for (let i = 0; i < one.data.length; i += 4) {
      let gap = 0;
      for (let c = 0; c < 3; c++) gap = Math.max(gap, Math.abs(one.data[i + c] - two.data[i + c]));
      if (gap > 12) count++;
    }
    return count;
  };

  /** Drag down the picture at 91 percent of the way across. */
  const draw = (run: ToyRun): void => {
    const x = Math.round(run.width * 0.91);
    const at = (part: number): number => Math.round(run.height * part);
    run.event('move', x, at(0.1), 0);
    run.event('down', x, at(0.1), 1);
    run.tick();
    for (let i = 1; i <= 12; i++) {
      run.event('move', x, at(0.1 + i * 0.02), 1);
      run.tick();
    }
    run.event('up', x, at(0.34), 0);
    run.event('leave', x, at(0.34), 0);
    run.tick(2);
  };

  /** How much of a drawing is in view after each of these sizes. */
  const through = (
    toy: ToyDefinition,
    settings: Record<string, number | string>,
    sizes: Size[],
  ): number[] => {
    const runs = [true, false].map((drawn) => {
      const run = runToy(toy, settings, { width: sizes[0][0], height: sizes[0][1] });
      // Past the opening half second, when a resize still starts afresh.
      run.tick(45);
      if (drawn) draw(run);
      // Each run fakes the browser for itself, so it has to finish first.
      const pictures = sizes.map((size, i) => {
        if (i > 0) run.resize(...size);
        return run.picture();
      });
      return pictures.map((picture) => ({ picture: () => picture }) as ToyRun);
    });
    return sizes.map((_, i) => differing(runs[0][i], runs[1][i]));
  };

  // The big ones go past the host's pixel cap and the garden's own cell budget.
  const trips: Size[][] = [
    [
      [600, 400],
      [420, 300],
      [600, 400],
    ],
    [
      [1920, 1080],
      [1000, 1080],
      [500, 400],
      [1920, 1080],
    ],
    [
      [2560, 1440],
      [640, 1440],
      [2560, 1440],
    ],
    [
      [3440, 1440],
      [800, 1440],
      [3440, 1440],
    ],
  ];

  for (const sizes of trips) {
    const route = sizes.map((size) => size.join('x')).join(' to ');
    it(`Zen Garden, ${route}`, () => {
      const seen = through(zenGarden, { stones: 0 }, sizes);
      expect(seen[0]).toBeGreaterThan(1000);
      expect(seen.at(-1)! / seen[0]).toBeGreaterThan(0.97);
      expect(seen.at(-1)! / seen[0]).toBeLessThan(1.03);
    });
    it(`Falling Sand, ${route}`, () => {
      const seen = through(fallingSand, { material: 'stone' }, sizes);
      expect(seen[0]).toBeGreaterThan(100);
      expect(seen.at(-1)).toBeGreaterThan(seen[0] * 0.95);
    });
  }

  it('Zen Garden does not wear away over many resizes', () => {
    const sizes: Size[] = [[1500, 900]];
    for (let i = 0; i < 4; i++) sizes.push([900 - i * 60, 900], [1500, 900]);
    const seen = through(zenGarden, { stones: 0 }, sizes);
    expect(seen.at(-1)! / seen[0]).toBeGreaterThan(0.97);
  });

  it('Zen Garden keeps a first stroke made before the opening has settled', () => {
    const pictures = [true, false].map((drawn) => {
      const run = runToy(zenGarden, { stones: 0 }, { width: 600, height: 400 });
      if (drawn) {
        draw(run);
      } else {
        // The same garden, raked again, so that it counts as touched as well.
        run.host.params.trigger('pattern');
        run.tick(15);
      }
      run.resize(420, 400);
      run.tick(60);
      run.resize(600, 400);
      const picture = run.picture();
      return { picture: () => picture } as ToyRun;
    });
    expect(differing(pictures[0], pictures[1])).toBeGreaterThan(5000);
  });

  it('Zen Garden is as sharp after a window is dragged wider in small steps', () => {
    const sizes: Size[] = [
      [1000, 720],
      [1680, 1440],
    ];
    for (let width = 1690; width <= 1900; width += 10) sizes.push([width, 1440]);
    const seen = through(zenGarden, { stones: 0 }, [...sizes, [1000, 720]]);
    expect(seen.at(-1)! / seen[0]).toBeGreaterThan(0.99);
    expect(seen.at(-1)! / seen[0]).toBeLessThan(1.01);
  });

  it('Falling Sand keeps a picture from a very wide window through a very tall one', () => {
    const sizes: Size[] = [
      [7680, 320],
      [420, 5400],
      [7680, 320],
    ];
    const seen = through(fallingSand, { material: 'stone', grain: 2 }, sizes);
    expect(seen[0]).toBeGreaterThan(100);
    expect(seen.at(-1)).toBeGreaterThan(seen[0] * 0.95);
  });

  it('a resize during "Smooth it over" does not bring back what it clears', () => {
    const pictures = [true, false].map((drawn) => {
      const run = runToy(zenGarden, { stones: 0 }, { width: 600, height: 400 });
      run.tick(45);
      if (drawn) draw(run);
      else run.tick(15);
      run.host.params.trigger('smooth');
      run.tick(10);
      run.resize(420, 400);
      run.tick(90);
      run.resize(600, 400);
      const picture = run.picture();
      return { picture: () => picture } as ToyRun;
    });
    expect(differing(pictures[0], pictures[1])).toBe(0);
  });

  it('clears what is out of view as well', () => {
    for (const [toy, settings, action] of [
      [zenGarden, { stones: 0 }, 'smooth'],
      [zenGarden, { stones: 0 }, 'pattern'],
      [fallingSand, { material: 'stone' }, 'clear'],
    ] as const) {
      const pictures = [true, false].map((drawn) => {
        const run = runToy(toy, settings, { width: 600, height: 400 });
        run.tick(45);
        if (drawn) draw(run);
        run.resize(420, 400);
        run.host.params.trigger(action);
        run.tick(90);
        run.resize(600, 400);
        const picture = run.picture();
        return { picture: () => picture } as ToyRun;
      });
      expect([action, differing(pictures[0], pictures[1])]).toEqual([action, 0]);
    }
  });

  /** How much the rows of this part of the picture differ in brightness. */
  const lines = (run: ToyRun, x0: number, x1: number, y0: number, y1: number): number => {
    const { width, data } = run.picture();
    const rows: number[] = [];
    for (let y = y0; y < y1; y++) {
      let sum = 0;
      for (let x = x0; x < x1; x++) sum += data[(y * width + x) * 4];
      rows.push(sum / (x1 - x0));
    }
    const mean = rows.reduce((a, b) => a + b, 0) / rows.length;
    return Math.sqrt(rows.reduce((a, b) => a + (b - mean) ** 2, 0) / rows.length);
  };

  it('Zen Garden comes raked where the controls uncover it, unless it was smoothed', () => {
    const run = runToy(zenGarden, { stones: 0 }, { width: 600, height: 400 });
    run.tick(45);
    const old = lines(run, 50, 550, 50, 350);
    expect(old).toBeGreaterThan(5);
    const grown = (): number[] => [
      lines(run, 650, 850, 50, 350),
      lines(run, 50, 550, 420, 560),
      // Across the old edge, where a line was cut through.
      lines(run, 50, 550, 385, 415),
    ];
    run.resize(900, 600);
    for (const part of grown()) expect(part / old).toBeGreaterThan(0.8);
    for (const part of grown()) expect(part / old).toBeLessThan(1.25);
    // Hidden and shown again, it is still there.
    run.resize(600, 400);
    run.resize(900, 600);
    for (const part of grown()) expect(part / old).toBeGreaterThan(0.8);

    run.resize(600, 400);
    run.host.params.trigger('smooth');
    run.tick(120);
    run.resize(900, 600);
    for (const part of grown()) expect(part / old).toBeLessThan(0.3);
  });

  it('Falling Sand carries its floor on to a new edge, and not once it is cleared', () => {
    const run = runToy(fallingSand, {}, { width: 600, height: 400 });
    run.tick(45);
    const corner = (): number => {
      const { width, height, data } = run.picture();
      return data[((height - 3) * width + width - 5) * 4];
    };
    const stone = corner();
    expect(stone).toBeGreaterThan(40);
    run.resize(900, 600);
    expect(corner()).toBeGreaterThan(40);
    run.host.params.trigger('clear');
    run.tick();
    const empty = corner();
    expect(empty).toBeLessThan(40);
    run.resize(1100, 600);
    expect(corner()).toBe(empty);
  });
});
