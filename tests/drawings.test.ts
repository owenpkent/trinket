import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRng } from '../src/sdk/rng';
import type { ToyDefinition } from '../src/sdk/types';
import fallingSand from '../src/toys/falling-sand';
import bubbleWrap from '../src/toys/bubble-wrap';
import hourglasses from '../src/toys/hourglasses';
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
    // Stone painted in the corner since is somebody's own, and no floor.
    run.host.params.view.set('material', 'stone');
    run.event('move', run.width - 5, run.height - 3, 0);
    run.event('down', run.width - 5, run.height - 3, 1);
    run.tick(2);
    run.event('up', run.width - 5, run.height - 3, 0);
    run.event('leave', 0, 0, 0);
    run.tick();
    expect(corner()).toBeGreaterThan(40);
    run.resize(1100, 600);
    expect(corner()).toBe(empty);
  });

  describe('Bubble Wrap', () => {
    /** Where the popped bubbles in view are: they are drawn from the fourth cell on. */
    const popped = (run: ToyRun): string[] =>
      [...run.drawing().matchAll(/drawImage\((.*)\)/g)]
        .map((match) => match[1].split(',').map(Number))
        .filter((args) => args[1] / args[3] >= 3)
        .map((args) => `${Math.round(args[5])},${Math.round(args[6])}`);
    const opened = (): ToyRun => {
      const run = runToy(bubbleWrap, { hover: false, size: 56 });
      run.tick(120);
      expect(popped(run)).toEqual([]);
      return run;
    };
    const press = (run: ToyRun, x: number, y: number): void => {
      run.event('move', x, y, 0);
      run.event('down', x, y, 1);
      run.tick(2);
      run.event('up', x, y, 0);
      run.event('leave', 0, 0, 0);
      run.tick(90);
    };

    it('keeps what is popped at the far edges while the controls are shown', () => {
      const run = opened();
      press(run, 1040, 336);
      press(run, 300, 690);
      const before = popped(run);
      expect(before).toHaveLength(2);
      for (let i = 0; i < 3; i++) {
        run.resize(844, 720);
        expect(popped(run)).toHaveLength(1);
        run.resize(1100, 450);
        expect(popped(run)).toHaveLength(1);
        run.resize(1100, 720);
        expect(popped(run)).toEqual(before);
      }
    });

    it('feeds a row out of view along with the rest of the sheet', () => {
      const run = opened();
      press(run, 1040, 336);
      const [x, y] = popped(run)[0].split(',').map(Number);
      run.resize(844, 720);
      run.wheel(2);
      run.tick(120);
      run.resize(1100, 720);
      run.tick(60);
      const [after] = popped(run).map((place) => place.split(',').map(Number));
      expect(after[0]).toBe(x);
      // Two rows up, each a little under one bubble high.
      expect(y - after[1]).toBeGreaterThan(90);
      expect(y - after[1]).toBeLessThan(104);
      // Fed right off the top and back again, it is fresh.
      run.resize(844, 720);
      run.wheel(20);
      run.tick(60);
      run.wheel(-20);
      run.tick(60);
      run.resize(1100, 720);
      expect(popped(run)).toEqual([]);
    });

    it('ends up the same whether or not the controls were shown in between', () => {
      const [WIDE, SIDE, BAR] = [
        [1100, 720],
        [844, 720],
        [1100, 602],
      ] as const;
      /** Pops, notches of the wheel and changes of size, one after another. */
      const play = (steps: readonly (readonly number[])[], shown: boolean): string[] => {
        const run = runToy(bubbleWrap, { hover: false, size: 32 });
        run.tick(120);
        for (const step of steps) {
          if (step.length === 1) run.wheel(step[0]);
          else if (step[1] > 600 && step[0] > 840) {
            if (shown) run.resize(step[0], step[1]);
          } else press(run, step[0], step[1]);
          run.tick(90);
        }
        run.resize(...WIDE);
        run.tick(60);
        return popped(run);
      };
      const same = (steps: readonly (readonly number[])[]): void => {
        const note = JSON.stringify(steps);
        const closed = play(steps, false);
        expect(closed.length, note).toBeGreaterThan(0);
        expect(play(steps, true), note).toEqual(closed);
      };
      for (const notches of [1, 3, -1, -2]) {
        same([[302, 693], [302, 640], [820, 590], BAR, [notches]]);
        same([[302, 693], [302, 640], [820, 590], SIDE, [notches], BAR, [-notches]]);
      }
      // And with more of everything, in any order.
      const rng = createRng(11);
      for (let k = 0; k < 8; k++) {
        same([
          [420, 330],
          ...Array.from({ length: 10 }, () =>
            rng.pick([
              [rng.range(30, 820), rng.range(80, 580)],
              [rng.int(-3, 4)],
              rng.pick([WIDE, SIDE, BAR]),
            ]),
          ),
        ]);
      }
    });

    it('refills only what is in view, and only when a pop finishes it', () => {
      const [OPEN, SHUT] = [
        [420, 140],
        [420, 320],
      ] as const;
      const sweep = (run: ToyRun, y: number): void => {
        run.event('move', 3, y, 0);
        run.event('down', 3, y, 1);
        run.tick(2);
        for (let x = 13; x <= 417; x += 10) {
          run.event('move', x, y, 1);
          run.tick();
        }
        run.event('up', 417, y, 0);
        run.event('leave', 0, 0, 0);
        run.tick(30);
      };
      const run = runToy(
        bubbleWrap,
        { hover: false, size: 96 },
        { width: SHUT[0], height: SHUT[1] },
      );
      run.tick(120);
      for (const y of [4, 77, 160]) sweep(run, y);
      press(run, 138, 243);
      const before = popped(run);
      expect(before.length).toBeGreaterThan(12);
      // Nothing whole is left in view, but nobody has finished anything.
      run.resize(...OPEN);
      run.tick(180);
      run.resize(...SHUT);
      run.tick(180);
      expect(popped(run)).toEqual(before);

      // With the controls shown, refill one bubble by hand and pop it: that does.
      run.resize(...OPEN);
      const below = (place: string): boolean => Number(place.split(',')[1]) > OPEN[1];
      const hidden = before.filter(below);
      expect(hidden.length).toBeGreaterThan(0);
      run.event('move', 200, 77, 0);
      run.event('down', 200, 77, 2);
      run.tick(2);
      run.event('up', 200, 77, 0);
      run.tick(60);
      press(run, 200, 77);
      run.tick(120);
      expect(popped(run).filter((place) => !below(place))).toEqual([]);
      run.resize(...SHUT);
      run.tick(60);
      expect(popped(run)).toEqual(hidden);
    });

    it('is a fresh sheet out of view as well, also if the wave is cut short', () => {
      const run = opened();
      press(run, 1040, 336);
      press(run, 40, 40);
      run.resize(844, 720);
      run.host.params.trigger('fresh');
      run.tick(2);
      run.resize(1100, 720);
      run.tick(90);
      expect(popped(run)).toEqual([]);
    });
  });

  it('Hourglasses keeps its controls and glasses clear of the bar on a low canvas', () => {
    for (const [width, height] of [
      [420, 140],
      [640, 200],
      [420, 320],
    ]) {
      const run = runToy(hourglasses, {}, { width, height });
      run.tick(30);
      const label = (): string => /fillText\(TIME ([^,]*)/.exec(run.drawing())?.[1] ?? 'none';
      const before = label();
      expect(before).not.toBe('none');
      // Look for the dial by dragging down from every place under the bar.
      let found = false;
      for (let y = 66; y < height && !found; y += 8) {
        for (let x = width - 60; x < width && !found; x += 8) {
          run.event('move', x, y, 0);
          run.event('down', x, y, 1);
          run.tick(2);
          run.event('move', x, y + 60, 1);
          run.tick(2);
          run.event('up', x, y + 60, 0);
          run.tick(20);
          found = label() !== before;
        }
      }
      expect(found, `${width}x${height}`).toBe(true);
    }
  });
});
