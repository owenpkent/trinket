import { TAU, clamp, wrap } from './math';
import type { Rng } from './types';

/*
 * Mazes, as cells with walls between them. A maze is two things: a grid, which
 * is the cells and every wall there could be, and which of those walls are open,
 * a Uint8Array with a 1 for each that is. The toy owns that array and may open
 * and close walls as it likes.
 *
 * Lengths are in corridors: neighbouring cells are 1 apart, and the middle of the
 * grid is at 0, 0. Angles are as on a canvas, clockwise from the right.
 */

/** What stands between two cells, or between a cell and the outside. */
export interface MazeWall {
  a: number;
  /** The cell on the other side, or -1 for the outside. */
  b: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** An arc about the middle of the grid with this radius, or 0 for a straight wall. */
  radius: number;
  /** The angles an arc runs between, the smaller first. */
  from: number;
  to: number;
}

export interface MazeGrid {
  /** How many cells there are. */
  count: number;
  /** The middle of each cell. */
  x: Float32Array;
  y: Float32Array;
  walls: readonly MazeWall[];
  /** The walls round each cell, by index. */
  around: readonly (readonly number[])[];
  /** The size of the whole, to the middle of its outer walls. */
  width: number;
  height: number;
  /** The cells are in rings, and so corridors bend. */
  curved: boolean;
  /** The cell at a place, or -1 outside. */
  at(x: number, y: number): number;
}

type Cells = Omit<MazeGrid, 'around' | 'count'>;

function finish(cells: Cells): MazeGrid {
  const around: number[][] = Array.from(cells.x, () => []);
  cells.walls.forEach(({ a, b }, i) => {
    around[a].push(i);
    if (b >= 0) around[b].push(i);
  });
  return { ...cells, around, count: cells.x.length };
}

const straight = (
  a: number,
  b: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): MazeWall => ({ a, b, x1, y1, x2, y2, radius: 0, from: 0, to: 0 });

export function squareMaze(columns: number, rows: number): MazeGrid {
  const x = new Float32Array(columns * rows);
  const y = new Float32Array(columns * rows);
  const walls: MazeWall[] = [];
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const i = row * columns + column;
      const left = column - columns / 2;
      const top = row - rows / 2;
      x[i] = left + 0.5;
      y[i] = top + 0.5;
      if (column === 0) walls.push(straight(i, -1, left, top, left, top + 1));
      if (row === 0) walls.push(straight(i, -1, left, top, left + 1, top));
      const right = column + 1 < columns ? i + 1 : -1;
      const below = row + 1 < rows ? i + columns : -1;
      walls.push(straight(i, right, left + 1, top, left + 1, top + 1));
      walls.push(straight(i, below, left, top + 1, left + 1, top + 1));
    }
  }
  return finish({
    x,
    y,
    walls,
    width: columns,
    height: rows,
    curved: false,
    at(px, py) {
      const column = Math.floor(px + columns / 2);
      const row = Math.floor(py + rows / 2);
      const inside = column >= 0 && column < columns && row >= 0 && row < rows;
      return inside ? row * columns + column : -1;
    },
  });
}

/** From the middle of a hexagon to a corner, when neighbours are 1 apart. */
const HEX_CORNER = 1 / Math.sqrt(3);
const HEX_ROW = Math.sqrt(3) / 2;

/** Hexagons in rows, every other one half a cell along. */
export function hexMaze(columns: number, rows: number): MazeGrid {
  const x = new Float32Array(columns * rows);
  const y = new Float32Array(columns * rows);
  const walls: MazeWall[] = [];
  // One row alone is in the middle. The rows that would be beside it are still
  // half a cell along, which is what gives its cells their points.
  const middle = rows > 1 ? 0 : 0.25;
  const shiftOf = (row: number): number => middle + (row % 2 === 0 ? -0.25 : 0.25);
  const placeX = (column: number, row: number): number => column - (columns - 1) / 2 + shiftOf(row);
  const placeY = (row: number): number => (row - (rows - 1) / 2) * HEX_ROW;
  const cellAt = (column: number, row: number): number =>
    column >= 0 && column < columns && row >= 0 && row < rows ? row * columns + column : -1;
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const i = row * columns + column;
      x[i] = placeX(column, row);
      y[i] = placeY(row);
      const odd = row % 2;
      // Clockwise from the right, as the corners go.
      const beside = [
        cellAt(column + 1, row),
        cellAt(column + odd, row + 1),
        cellAt(column + odd - 1, row + 1),
        cellAt(column - 1, row),
        cellAt(column + odd - 1, row - 1),
        cellAt(column + odd, row - 1),
      ];
      beside.forEach((other, side) => {
        // A wall belongs to the first of its two cells.
        if (other >= 0 && other < i) return;
        const from = ((side - 0.5) * TAU) / 6;
        const to = ((side + 0.5) * TAU) / 6;
        walls.push(
          straight(
            i,
            other,
            x[i] + HEX_CORNER * Math.cos(from),
            y[i] + HEX_CORNER * Math.sin(from),
            x[i] + HEX_CORNER * Math.cos(to),
            y[i] + HEX_CORNER * Math.sin(to),
          ),
        );
      });
    }
  }
  return finish({
    x,
    y,
    walls,
    width: columns + (rows > 1 ? 0.5 : 0),
    height: (rows - 1) * HEX_ROW + 2 * HEX_CORNER,
    curved: false,
    at(px, py) {
      // The nearest middle, of the two rows it is between and one row beyond each edge.
      const near = Math.floor(py / HEX_ROW + (rows - 1) / 2);
      let best = Infinity;
      let found = -1;
      for (let row = near; row <= near + 1; row++) {
        const column = Math.round(px + (columns - 1) / 2 - shiftOf(row));
        const dx = px - placeX(column, row);
        const dy = py - placeY(row);
        const d = dx * dx + dy * dy;
        if (d < best) {
          best = d;
          found = cellAt(column, row);
        }
      }
      return found;
    },
  });
}

/** Rings round a middle cell. A ring has twice the cells once they would get too long. */
export function roundMaze(rings: number): MazeGrid {
  const sizes = [1];
  const starts = [0];
  for (let ring = 1; ring <= rings; ring++) {
    const last = ring === 1 ? 6 : sizes[ring - 1];
    starts.push(starts[ring - 1] + sizes[ring - 1]);
    sizes.push((TAU * ring) / last > 1.9 ? last * 2 : last);
  }
  const count = starts[rings] + sizes[rings];
  const x = new Float32Array(count);
  const y = new Float32Array(count);
  const walls: MazeWall[] = [];
  const arc = (a: number, b: number, radius: number, from: number, to: number): MazeWall => ({
    a,
    b,
    x1: radius * Math.cos(from),
    y1: radius * Math.sin(from),
    x2: radius * Math.cos(to),
    y2: radius * Math.sin(to),
    radius,
    from,
    to,
  });
  for (let ring = 1; ring <= rings; ring++) {
    const size = sizes[ring];
    const part = TAU / size;
    for (let j = 0; j < size; j++) {
      const i = starts[ring] + j;
      x[i] = ring * Math.cos((j + 0.5) * part);
      y[i] = ring * Math.sin((j + 0.5) * part);
      const inner = ring === 1 ? 0 : starts[ring - 1] + Math.floor((j * sizes[ring - 1]) / size);
      walls.push(arc(i, inner, ring - 0.5, j * part, (j + 1) * part));
      const cos = Math.cos((j + 1) * part);
      const sin = Math.sin((j + 1) * part);
      const next = starts[ring] + ((j + 1) % size);
      const near = ring - 0.5;
      const far = ring + 0.5;
      walls.push(straight(i, next, near * cos, near * sin, far * cos, far * sin));
      if (ring === rings) walls.push(arc(i, -1, far, j * part, (j + 1) * part));
    }
  }
  return finish({
    x,
    y,
    walls,
    width: 2 * rings + 1,
    height: 2 * rings + 1,
    curved: true,
    at(px, py) {
      const ring = Math.round(Math.hypot(px, py));
      if (ring > rings) return -1;
      const share = wrap(Math.atan2(py, px), TAU) / TAU;
      return starts[ring] + Math.min(sizes[ring] - 1, Math.floor(share * sizes[ring]));
    },
  });
}

/** The cell on the other side of a wall, or -1 for the outside. */
export const beyond = (wall: MazeWall, cell: number): number => (wall.a === cell ? wall.b : wall.a);

/** The wall between two cells that touch, or -1. */
export function wallBetween(grid: MazeGrid, a: number, b: number): number {
  for (const i of grid.around[a]) if (beyond(grid.walls[i], a) === b) return i;
  return -1;
}

/** Add a wall to a path. */
export function traceWall(path: CanvasPath, wall: MazeWall): void {
  path.moveTo(wall.x1, wall.y1);
  if (wall.radius > 0) path.arc(0, 0, wall.radius, wall.from, wall.to);
  else path.lineTo(wall.x2, wall.y2);
}

/** The shorter way round from one angle to another. */
const swing = (from: number, to: number): number => wrap(to - from + Math.PI, TAU) - Math.PI;

/**
 * Where something is that has gone this share of the way from the middle of one
 * cell to the middle of the next. In rings it goes round the inner one, then out.
 */
export function alongPassage(
  grid: MazeGrid,
  from: number,
  to: number,
  share: number,
  out: { x: number; y: number },
): void {
  const { x, y } = grid;
  const near = Math.hypot(x[from], y[from]);
  const far = Math.hypot(x[to], y[to]);
  const t = clamp(share, 0, 1);
  if (!grid.curved || near < 0.01 || far < 0.01) {
    out.x = x[from] + (x[to] - x[from]) * t;
    out.y = y[from] + (y[to] - y[from]) * t;
    return;
  }
  const start = Math.atan2(y[from], x[from]);
  const turn = swing(start, Math.atan2(y[to], x[to]));
  const round = Math.min(near, far) * Math.abs(turn);
  const across = Math.abs(far - near);
  const gone = t * (round + across);
  // Outward it turns first, and inward last, so it is always on the inner ring.
  const turned = far >= near ? Math.min(gone, round) : Math.max(0, gone - across);
  const crossed = far >= near ? Math.max(0, gone - round) : Math.min(gone, across);
  const angle = start + (round > 0 ? (turn * turned) / round : 0);
  const radius = near + (across > 0 ? ((far - near) * crossed) / across : 0);
  out.x = radius * Math.cos(angle);
  out.y = radius * Math.sin(angle);
}

/** Carry a path on from the middle of one cell, where it must be, to the middle of the next. */
export function tracePassage(path: CanvasPath, grid: MazeGrid, from: number, to: number): void {
  const { x, y } = grid;
  const near = Math.hypot(x[from], y[from]);
  const far = Math.hypot(x[to], y[to]);
  if (grid.curved && near > 0.01 && far > 0.01) {
    const start = Math.atan2(y[from], x[from]);
    const turn = swing(start, Math.atan2(y[to], x[to]));
    const inner = Math.min(near, far);
    // An arc begins with a line to its start, which here is the way across.
    if (Math.abs(turn) > 1e-6) path.arc(0, 0, inner, start, start + turn, turn < 0);
  }
  path.lineTo(x[to], y[to]);
}

export interface MazeCarver {
  /** 1 for every wall that is open. */
  readonly open: Uint8Array;
  /** Which cells have been reached. */
  readonly reached: Uint8Array;
  /**
   * Open one more wall and say which, or -1 when there is nothing left to grow
   * into. That is every cell, unless a wall it had opened was put back in `open`:
   * that wall stays shut, and what it cuts off is not joined again. Ask
   * mazeDistances what can be reached after that.
   */
  step(): number;
  /** Open a wall that somebody chose. What it leads to joins in, and grows too. */
  join(wall: number): void;
}

/**
 * Carve a maze one wall at a time, from a cell. `twist` is 1 for long winding
 * corridors and 0 for short ones with many branches.
 *
 * It joins up regions and not only cells, so corridors opened by hand along the
 * way are grown into the rest, and there is never a loop it made itself.
 */
export function createCarver(grid: MazeGrid, rng: Rng, from: number, twist = 1): MazeCarver {
  const open = new Uint8Array(grid.walls.length);
  const reached = new Uint8Array(grid.count);
  const region = Int32Array.from({ length: grid.count }, (_, i) => i);
  const growing: number[] = [];
  const choices: number[] = [];
  const regionOf = (cell: number): number => {
    let at = cell;
    while (region[at] !== at) at = region[at] = region[region[at]];
    return at;
  };
  const reach = (cell: number): void => {
    if (reached[cell]) return;
    reached[cell] = 1;
    growing.push(cell);
  };
  const join = (wall: number): void => {
    const { a, b } = grid.walls[wall];
    if (b < 0) return;
    open[wall] = 1;
    region[regionOf(a)] = regionOf(b);
    reach(a);
    reach(b);
  };
  reach(from);
  return {
    open,
    reached,
    join,
    step() {
      while (growing.length > 0) {
        const newest = growing.length - 1;
        const at = rng.next() < twist ? newest : rng.int(0, growing.length);
        const cell = growing[at];
        choices.length = 0;
        for (const wall of grid.around[cell]) {
          const other = beyond(grid.walls[wall], cell);
          if (other >= 0 && regionOf(other) !== regionOf(cell)) choices.push(wall);
        }
        if (choices.length > 0) {
          const wall = rng.pick(choices);
          join(wall);
          return wall;
        }
        growing.splice(at, 1);
      }
      return -1;
    },
  };
}

/** A whole maze at once: which walls of the grid are open. */
export function carveMaze(grid: MazeGrid, rng: Rng, twist = 1): Uint8Array {
  const carver = createCarver(grid, rng, rng.int(0, grid.count), twist);
  while (carver.step() >= 0);
  return carver.open;
}

/** Open this share of the dead ends, which makes loops. */
export function openDeadEnds(grid: MazeGrid, open: Uint8Array, rng: Rng, share: number): void {
  for (let cell = 0; cell < grid.count; cell++) {
    const ways = grid.around[cell].filter((wall) => open[wall]);
    if (ways.length !== 1 || rng.next() >= share) continue;
    const shut = grid.around[cell].filter((wall) => !open[wall] && grid.walls[wall].b >= 0);
    if (shut.length > 0) open[rng.pick(shut)] = 1;
  }
}

let queue = new Int32Array(0);

/**
 * How many cells each one is from this one by the open corridors, or -1 where
 * there is no way. Returns the furthest cell.
 */
export function mazeDistances(
  grid: MazeGrid,
  open: Uint8Array,
  from: number,
  out: Int32Array,
): number {
  if (queue.length < grid.count) queue = new Int32Array(grid.count);
  out.fill(-1);
  out[from] = 0;
  queue[0] = from;
  let end = 1;
  for (let i = 0; i < end; i++) {
    const cell = queue[i];
    for (const wall of grid.around[cell]) {
      const other = beyond(grid.walls[wall], cell);
      if (!open[wall] || other < 0 || out[other] >= 0) continue;
      out[other] = out[cell] + 1;
      queue[end++] = other;
    }
  }
  return queue[end - 1];
}

/**
 * The next cell on the way back to where the distances were measured from, or -1
 * when it is there already or there is no way.
 */
export function mazeStepBack(
  grid: MazeGrid,
  open: Uint8Array,
  distances: Int32Array,
  cell: number,
): number {
  if (distances[cell] <= 0) return -1;
  for (const wall of grid.around[cell]) {
    const other = beyond(grid.walls[wall], cell);
    if (open[wall] && other >= 0 && distances[other] === distances[cell] - 1) return other;
  }
  return -1;
}
