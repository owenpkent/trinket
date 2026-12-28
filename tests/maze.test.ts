import { describe, expect, it } from 'vitest';
import {
  alongPassage,
  beyond,
  carveMaze,
  createCarver,
  createRng,
  fitCanvas,
  SAVE_CORNER,
  hexMaze,
  mazeDistances,
  mazeStepBack,
  openDeadEnds,
  roundMaze,
  squareMaze,
  wallBetween,
  type MazeGrid,
} from '../src/sdk';

const GRIDS: Record<string, MazeGrid> = {
  square: squareMaze(17, 11),
  'one row': squareMaze(6, 1),
  hexagonal: hexMaze(13, 10),
  'hexagonal, odd': hexMaze(6, 7),
  'hexagonal, one row': hexMaze(3, 1),
  round: roundMaze(9),
  'small round': roundMaze(1),
};
const each = Object.entries(GRIDS);
const reachedFrom = (grid: MazeGrid, open: Uint8Array, cell: number): number => {
  const far = new Int32Array(grid.count);
  mazeDistances(grid, open, cell, far);
  return far.filter((d) => d >= 0).length;
};

describe.each(each)('a %s grid', (_, grid) => {
  it('finds each cell by its middle, and nothing outside', () => {
    for (let i = 0; i < grid.count; i++) expect(grid.at(grid.x[i], grid.y[i])).toBe(i);
    expect(grid.at(grid.width / 2 + 0.6, 0)).toBe(-1);
    expect(grid.at(0, -grid.height / 2 - 0.6)).toBe(-1);
  });

  it('has a cell on either side of every wall, and the outside beyond the edge', () => {
    for (const wall of grid.walls) {
      const angle = (wall.from + wall.to) / 2;
      const mx = wall.radius ? wall.radius * Math.cos(angle) : (wall.x1 + wall.x2) / 2;
      const my = wall.radius ? wall.radius * Math.sin(angle) : (wall.y1 + wall.y2) / 2;
      const nx = wall.radius ? Math.cos(angle) : wall.y2 - wall.y1;
      const ny = wall.radius ? Math.sin(angle) : wall.x1 - wall.x2;
      const sides = [0.05, -0.05].map((d) => grid.at(mx + nx * d, my + ny * d));
      expect(sides.sort()).toEqual([wall.a, wall.b].sort());
    }
  });

  it('is within its size, and fills it', () => {
    const across = grid.walls.flatMap((wall) => [Math.abs(wall.x1), Math.abs(wall.x2)]);
    expect(Math.max(...across)).toBeCloseTo(grid.width / 2, 1);
  });

  it('carves so that there is one way between any two cells', () => {
    for (const twist of [0, 0.6, 1]) {
      const open = carveMaze(grid, createRng(7), twist);
      expect(open.reduce((sum, one) => sum + one, 0)).toBe(grid.count - 1);
      expect(reachedFrom(grid, open, 0)).toBe(grid.count);
      grid.walls.forEach((wall, i) => wall.b < 0 && expect(open[i]).toBe(0));
    }
  });

  it('leads back from anywhere, one cell at a time', () => {
    const open = carveMaze(grid, createRng(3));
    const far = new Int32Array(grid.count);
    let cell = mazeDistances(grid, open, 0, far);
    expect(far[cell]).toBe(Math.max(...far));
    for (let left = far[cell]; left > 0; left--) {
      const next = mazeStepBack(grid, open, far, cell);
      expect(open[wallBetween(grid, cell, next)]).toBe(1);
      cell = next;
    }
    expect(cell).toBe(0);
    expect(mazeStepBack(grid, open, far, cell)).toBe(-1);
  });

  it('goes from cell to cell without leaving the two of them', () => {
    const spot = { x: 0, y: 0 };
    for (const wall of grid.walls) {
      if (wall.b < 0) continue;
      for (const [from, to] of [
        [wall.a, wall.b],
        [wall.b, wall.a],
      ]) {
        alongPassage(grid, from, to, 0, spot);
        expect(Math.hypot(spot.x - grid.x[from], spot.y - grid.y[from])).toBeLessThan(1e-5);
        for (let share = 0; share <= 1; share += 0.1) {
          alongPassage(grid, from, to, share, spot);
          expect([from, to]).toContain(grid.at(spot.x, spot.y));
        }
        alongPassage(grid, from, to, 1, spot);
        expect(Math.hypot(spot.x - grid.x[to], spot.y - grid.y[to])).toBeLessThan(1e-5);
      }
    }
  });
});

describe('carving', () => {
  const grid = squareMaze(20, 14);

  it('joins corridors opened by hand to the rest', () => {
    const carver = createCarver(grid, createRng(5), 0);
    for (let i = 0; i < 20; i++) carver.step();
    // A corridor far from where it has got to.
    const row = 12 * 20;
    for (let i = 3; i < 15; i++) carver.join(wallBetween(grid, row + i, row + i + 1));
    while (carver.step() >= 0);
    expect(reachedFrom(grid, carver.open, 0)).toBe(grid.count);
    expect(carver.step()).toBe(-1);
  });

  it('leaves a wall shut that was put back, though it cuts cells off', () => {
    const small = squareMaze(5, 5);
    const carver = createCarver(small, createRng(7), 0);
    carver.open[carver.step()] = 0;
    while (carver.step() >= 0);
    // Finished is nothing left to grow into, and not every cell in reach.
    expect(reachedFrom(small, carver.open, 0)).toBe(1);
  });

  it('never opens the outside', () => {
    const carver = createCarver(grid, createRng(5), 0);
    carver.join(grid.walls.findIndex((wall) => wall.b < 0));
    expect(carver.open.includes(1)).toBe(false);
  });

  it('opens every dead end when asked to', () => {
    const open = carveMaze(grid, createRng(9));
    openDeadEnds(grid, open, createRng(1), 1);
    for (let cell = 0; cell < grid.count; cell++) {
      const ways = grid.around[cell].filter((i) => open[i]);
      expect(ways.length).toBeGreaterThan(1);
      for (const i of ways) expect(beyond(grid.walls[i], cell)).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('a hexagon', () => {
  it('is found right out to its points, and not past its slanted sides', () => {
    for (const grid of [hexMaze(3, 1), hexMaze(3, 3)]) {
      const middle = grid.at(grid.x[1], grid.y[1]);
      const at = (x: number, y: number): number => grid.at(grid.x[1] + x, grid.y[1] + y);
      expect(at(0, -0.5)).toBe(middle);
      expect(at(0.48, -0.4)).toBe(-1);
      expect(at(0.48, 0.2)).toBe(middle);
    }
  });
});

describe('fitting on the canvas', () => {
  it('stays in the middle, below the bar and clear of the Save picture button', () => {
    for (const [cssWidth, cssHeight] of [
      [1100, 720],
      [844, 720],
      [390, 700],
      [1900, 400],
      [420, 140],
    ]) {
      for (const dpr of [1, 1.5]) {
        for (const [wide, tall, round] of [
          [1, 1, true],
          [1, 1, false],
          [3, 1, false],
          [1, 3, false],
          [cssWidth, cssHeight, false],
        ] as const) {
          const view = { width: cssWidth * dpr, height: cssHeight * dpr, dpr };
          const fit = fitCanvas(view, wide, tall, 20, round);
          const name = `${wide} by ${tall} in ${cssWidth} by ${cssHeight}`;
          expect(fit.x, name).toBe(view.width / 2);
          const halfX = (wide * fit.scale) / 2;
          const halfY = (tall * fit.scale) / 2;
          expect(halfX, name).toBeGreaterThan(0);
          expect(fit.y - halfY, name).toBeGreaterThanOrEqual(60 * dpr);
          expect(fit.y + halfY, name).toBeLessThanOrEqual(view.height);
          expect(halfX, name).toBeLessThanOrEqual(view.width / 2);
          const dx = view.width - SAVE_CORNER.width * dpr - fit.x;
          const dy = view.height - SAVE_CORNER.height * dpr - fit.y;
          const clear = round
            ? Math.hypot(Math.max(0, dx), Math.max(0, dy)) >= halfX - 1e-6
            : halfX <= dx + 1e-6 || halfY <= dy + 1e-6;
          expect(clear, name).toBe(true);
        }
      }
    }
  });
});
