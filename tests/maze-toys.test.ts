import { afterEach, describe, expect, it, vi } from 'vitest';
import { carveMaze, createRng, openDeadEnds, squareMaze } from '../src/sdk';
import growingMaze from '../src/toys/growing-maze';
import marbleMaze from '../src/toys/marble-maze';
import {
  HALF_WALL,
  MAX_TILT,
  RADIUS,
  createBoard,
  createMarble,
  rollMarbles,
  type Marble,
} from '../src/toys/marble-maze/marbles';
import mazePage from '../src/toys/maze-page';
import { runToy, type ToyRun } from './toy-harness';

const LEFT = 1;
const RIGHT = 2;

afterEach(() => vi.unstubAllGlobals());

const click = (run: ToyRun, x: number, y: number, button = LEFT): void => {
  run.event('move', x, y, 0);
  run.event('down', x, y, button);
  run.event('up', x, y, 0);
  run.tick(3);
};

describe.each([
  ['Growing Maze', growingMaze],
  ['Marble Maze', marbleMaze],
  ['Maze Page', mazePage],
])('%s', (_, toy) => {
  it('is moving when it opens', () => {
    const run = runToy(toy);
    const first = run.drawing();
    run.tick(10);
    expect(run.drawing() === first).toBe(false);
  });

  it('works in any window, through every change of size', () => {
    for (const shape of ['round', 'square', 'hex', 'hexagonal']) {
      const settings: Record<string, string> = toy.controls?.some((c) => c.id === 'shape')
        ? { shape }
        : {};
      const run = runToy(toy, settings, { width: 420, height: 140 });
      for (const [width, height] of [
        [420, 140],
        [1900, 1000],
        [390, 700],
        [420, 140],
      ]) {
        run.resize(width, height);
        click(run, width / 2, height * 0.7);
        run.event('move', width * 0.6, height * 0.6, 0);
        run.tick(20);
        expect(run.drawing()).not.toMatch(/NaN|Infinity/);
        run.event('leave', 0, 0, 0);
      }
    }
  });
});

describe('Marble Maze', () => {
  const roll = (count: number, ticks: number, tilt: (i: number) => [number, number]) => {
    const rng = createRng(11);
    const grid = squareMaze(12, 7);
    const open = carveMaze(grid, rng, 0.6);
    openDeadEnds(grid, open, rng, 0.6);
    const board = createBoard(grid, open, 12, 7);
    const marbles: Marble[] = Array.from({ length: count }, (__, i) => {
      const m = createMarble();
      m.x = grid.x[i * 7];
      m.y = grid.y[i * 7];
      return m;
    });
    const hit = { strength: 0, marble: false, delay: 0 };
    let deepest = 0;
    for (let i = 0; i < ticks; i++) {
      rollMarbles(board, marbles, null, ...tilt(i), 1, false, 1 / 60, hit);
      for (const m of marbles) {
        grid.walls.forEach((wall, w) => {
          if (open[w]) return;
          const ex = wall.x2 - wall.x1;
          const ey = wall.y2 - wall.y1;
          const t = (m.x - wall.x1) * ex + (m.y - wall.y1) * ey;
          const share = Math.min(1, Math.max(0, t));
          const d = Math.hypot(m.x - wall.x1 - ex * share, m.y - wall.y1 - ey * share);
          deepest = Math.max(deepest, RADIUS + HALF_WALL - d);
        });
      }
    }
    return { marbles, deepest };
  };

  it('never lets a marble into a wall, however it is thrown about', () => {
    const rng = createRng(4);
    let now: [number, number] = [0, 0];
    const { deepest } = roll(12, 1500, (i) => {
      if (i % 20 === 0) now = [rng.range(-MAX_TILT, MAX_TILT), rng.range(-MAX_TILT, MAX_TILT)];
      return now;
    });
    expect(deepest).toBeLessThan(0.1);
  });

  it('lets marbles come to rest in a corner, without trembling', () => {
    const { marbles } = roll(1, 900, () => [MAX_TILT, MAX_TILT]);
    expect(Math.hypot(marbles[0].vx, marbles[0].vy)).toBeLessThan(0.05);
  });
});

describe('Growing Maze', () => {
  it('survives a big window of tiny corridors being made a small one', () => {
    for (const shape of ['round', 'square', 'hex']) {
      const settings = { shape, size: 12, speed: 200 };
      const run = runToy(growingMaze, settings, { width: 1664, height: 1080 });
      run.tick(60 * 4);
      run.resize(420, 140);
      click(run, 210, 100);
      expect(run.drawing()).toContain('drawImage');
      run.resize(1664, 1080);
      expect(run.drawing()).not.toMatch(/NaN|Infinity/);
    }
  });

  it('goes on growing until it is done, and starts another in its own time', () => {
    const run = runToy(growingMaze, { speed: 200 });
    const lines = (): number => run.drawing().split('drawImage').length;
    // While it grows, the newest corridors glow. A finished maze is still.
    run.tick(60 * 11);
    const still = lines();
    run.tick(60 * 5);
    expect(lines()).toBeGreaterThan(still);
  });

  it('pours water for a click, and carves for a drag', () => {
    const settings = { shape: 'square', keep: false };
    const after = (moved: number): string => {
      const run = runToy(growingMaze, settings);
      run.event('move', 300, 300, 0);
      run.event('down', 300, 300, LEFT);
      run.tick();
      if (moved > 0) run.event('move', 300 + moved, 300, LEFT);
      run.event('up', 300 + moved, 300, 0);
      run.event('leave', 0, 0, 0);
      run.tick(4);
      return run.drawing();
    };
    // Both leave their mark, and not the same one.
    const [none, drag] = [after(0), after(120)];
    expect(none === drag).toBe(false);
    // A hand that trembles by a pixel or two still pours.
    expect(after(2) === none).toBe(true);
  });
});

describe('Maze Page', () => {
  /** What Save picture draws: the page and its lines, and nothing that moves. */
  const settled = (): ToyRun => {
    const run = runToy(mazePage, { shape: 'square' });
    run.tick(60 * 5);
    return run;
  };

  it('follows a cursor with no button down after one click, until the next', () => {
    const run = settled();
    click(run, 420, 380);
    run.event('move', 470, 410, 0);
    run.tick(5);
    run.event('move', 380, 330, 0);
    run.tick(5);
    const drawn = run.saved();
    click(run, 380, 330);
    const lifted = run.saved();
    run.event('move', 300, 250, 0);
    run.tick(5);
    expect(run.saved()).toBe(lifted);
    expect(drawn.length).toBeGreaterThan(settled().saved().length);
  });

  it('takes back a line on a right-click, and the opening one stays', () => {
    const run = settled();
    const before = run.saved();
    run.event('move', 420, 380, 0);
    run.event('down', 420, 380, LEFT);
    run.tick();
    run.event('move', 480, 420, LEFT);
    run.tick();
    run.event('up', 480, 420, 0);
    run.tick(5);
    expect(run.saved() === before).toBe(false);
    click(run, 480, 420, RIGHT);
    expect(run.saved()).toBe(before);
  });

  it('does not draw towards a cursor that has gone to the controls and come back', () => {
    const reach = (leaves: boolean): string => {
      const run = settled();
      click(run, 420, 380);
      if (leaves) run.event('leave', 0, 0, 0);
      run.tick(5);
      run.event('move', 420, 380, 0);
      run.tick(5);
      return run.saved();
    };
    expect(reach(true)).toBe(reach(false));
  });

  it('keeps so many lines and no more, and gives back the one it let go', () => {
    const run = settled();
    const strokes = (): number => run.saved().split('stroke()').length;
    // Two places far enough apart that each drag is a line of its own.
    const draw = (i: number): void => {
      const x = i % 2 === 0 ? 300 : 750;
      run.event('move', x, 250, 0);
      run.event('down', x, 250, LEFT);
      run.tick();
      run.event('move', x + 40, 290, LEFT);
      run.tick();
      run.event('up', x + 40, 290, 0);
      run.tick(3);
    };
    for (let i = 0; i < 80; i++) draw(i);
    const full = strokes();
    const before = run.saved();
    for (let i = 0; i < 40; i++) draw(i);
    expect(strokes()).toBe(full);
    for (let i = 0; i < 40; i++) click(run, 750, 250, RIGHT);
    run.tick(60);
    expect(strokes()).toBe(full);
    expect(run.saved().length).toBe(before.length);
  });

  it('gives a picture of its own size', () => {
    const picture = settled().host.picture();
    expect(Math.max(picture?.width ?? 0, picture?.height ?? 0)).toBe(2400);
  });
});
