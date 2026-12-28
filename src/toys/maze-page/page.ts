import {
  beyond,
  carveMaze,
  hexMaze,
  mazeDistances,
  roundMaze,
  squareMaze,
  type MazeGrid,
  type Rng,
} from '@sdk';
import type { Gap, Page } from './draw';

/** Room round the walls for the arrowheads and the lines coming in, in corridors. */
export const PAD = 0.9;

/** A grid of this shape, with corridors about `size` wide, to fill a space of this size. */
export function makeGrid(shape: string, size: number, width: number, height: number): MazeGrid {
  const columns = width / size - 2 * PAD;
  const rows = height / size - 2 * PAD;
  if (shape === 'square') {
    return squareMaze(Math.max(3, Math.floor(columns)), Math.max(2, Math.floor(rows)));
  }
  if (shape === 'hexagonal') {
    return hexMaze(
      Math.max(3, Math.floor(columns - 0.5)),
      Math.max(2, Math.floor((rows - 1.16) / (Math.sqrt(3) / 2)) + 1),
    );
  }
  return roundMaze(Math.max(2, Math.floor((Math.min(columns, rows) - 1) / 2)));
}

/** The outside wall of a border cell that faces most squarely away from the middle. */
function gapOf(grid: MazeGrid, cell: number): Gap | null {
  let best: Gap | null = null;
  let facing = -Infinity;
  for (const index of grid.around[cell]) {
    const wall = grid.walls[index];
    if (beyond(wall, cell) >= 0) continue;
    const angle = (wall.from + wall.to) / 2;
    const x = wall.radius > 0 ? wall.radius * Math.cos(angle) : (wall.x1 + wall.x2) / 2;
    const y = wall.radius > 0 ? wall.radius * Math.sin(angle) : (wall.y1 + wall.y2) / 2;
    const length = Math.hypot(x - grid.x[cell], y - grid.y[cell]) || 1;
    const nx = (x - grid.x[cell]) / length;
    const ny = (y - grid.y[cell]) / length;
    const out = nx * grid.x[cell] + ny * grid.y[cell];
    if (out > facing) {
      facing = out;
      best = { cell, wall: index, x, y, nx, ny };
    }
  }
  return best;
}

/** Carve a maze, and open it at the two border cells furthest apart. */
export function makePage(grid: MazeGrid, rng: Rng, twist: number): Page {
  const open = carveMaze(grid, rng, twist);
  const distances = new Int32Array(grid.count);
  const border: number[] = [];
  for (let cell = 0; cell < grid.count; cell++) if (gapOf(grid, cell)) border.push(cell);
  // From any one to the furthest, and from there to the furthest again.
  const furthest = (cell: number): number => {
    mazeDistances(grid, open, cell, distances);
    let best = cell;
    for (const other of border) if (distances[other] > distances[best]) best = other;
    return best;
  };
  const a = furthest(rng.pick(border));
  const gapA = gapOf(grid, a);
  const gapB = gapOf(grid, furthest(a));
  if (!gapA || !gapB) throw new Error('Maze Page: the maze has no way out.');
  return { grid, open, gaps: [gapA, gapB] };
}
