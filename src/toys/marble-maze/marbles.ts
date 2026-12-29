import { clamp, damp, type MazeGrid } from '@sdk';

/** Lengths here are in corridors, as the maze's are. */
export const RADIUS = 0.3;
export const HALF_WALL = 0.09;
export const MAX_MARBLES = 12;
export const MAX_TILT = (9 * Math.PI) / 180;

/** Physics substeps per tick, so that nothing passes through a wall. */
const SUBSTEPS = 8;
/** One corridor from rest at full tilt in 0.35 s, which fixes the pull of gravity. */
const PULL = 2 / 0.35 ** 2 / Math.sin(MAX_TILT);
/** Rolling friction: a small steady part, and a part that grows with speed. */
const FRICTION = 0.45;
const DRAG = 0.3;
const TOP_SPEED = 7;
const WALL_BOUNCE = 0.35;
const MARBLE_BOUNCE = 0.8;
/** Slower approaches than this are resting contact and get no bounce. */
const REST_SPEED = 0.6;
/** Impacts weaker than this make no sound. */
const HIT_MIN = 0.9;
/** Below this much wall, marbles pass over the inner ones. */
const SOLID = 0.65;

export interface Marble {
  x: number;
  y: number;
  /** Where it was one tick ago, for drawing between. */
  px: number;
  py: number;
  vx: number;
  vy: number;
  /** Which way up it is, as a quaternion. */
  qw: number;
  qx: number;
  qy: number;
  qz: number;
  /** How high off the floor the hand has it, 0 to 1. */
  lift: number;
  /** Let go, and on its way down to the cell called home. */
  falling: boolean;
  home: number;
  lastCell: number;
  /** Seconds since it landed, for the little bounce. */
  landed: number;
}

/** The hardest impact of a tick, for the one sound it makes. */
export interface Hit {
  strength: number;
  marble: boolean;
  /** Seconds into the tick. */
  delay: number;
}

export interface Board {
  grid: MazeGrid;
  open: Uint8Array;
  columns: number;
  rows: number;
  /** The walls a marble in each cell could touch. */
  near: Int32Array[];
}

export function createBoard(
  grid: MazeGrid,
  open: Uint8Array,
  columns: number,
  rows: number,
): Board {
  const found = new Set<number>();
  const near = Array.from({ length: grid.count }, (_, cell) => {
    found.clear();
    const column = cell % columns;
    const row = Math.floor(cell / columns);
    for (let r = Math.max(0, row - 1); r <= Math.min(rows - 1, row + 1); r++) {
      for (let c = Math.max(0, column - 1); c <= Math.min(columns - 1, column + 1); c++) {
        for (const wall of grid.around[r * columns + c]) if (!open[wall]) found.add(wall);
      }
    }
    return Int32Array.from(found);
  });
  return { grid, open, columns, rows, near };
}

export function createMarble(): Marble {
  return {
    x: 0,
    y: 0,
    px: 0,
    py: 0,
    vx: 0,
    vy: 0,
    qw: 1,
    qx: 0,
    qy: 0,
    qz: 0,
    lift: 0,
    falling: false,
    home: 0,
    lastCell: 0,
    landed: 1,
  };
}

/** Keep a place inside the outer walls. */
export function insideX(board: Board, x: number): number {
  const half = board.columns / 2 - HALF_WALL - RADIUS;
  return clamp(x, -half, half);
}
export function insideY(board: Board, y: number): number {
  const half = board.rows / 2 - HALF_WALL - RADIUS;
  return clamp(y, -half, half);
}

/**
 * The cell nearest a place that no other marble is in or bound for. With
 * `byHome`, as when the walls are changing, only where each is bound counts.
 */
export function freeCell(
  board: Board,
  live: readonly Marble[],
  self: Marble,
  x: number,
  y: number,
  byHome: boolean,
): number {
  const { grid } = board;
  let best = -1;
  let nearest = Infinity;
  for (let cell = 0; cell < grid.count; cell++) {
    const d = (grid.x[cell] - x) ** 2 + (grid.y[cell] - y) ** 2;
    if (d >= nearest) continue;
    let taken = false;
    for (const other of live) {
      if (other === self) continue;
      const at = byHome || other.falling ? other.home : grid.at(other.x, other.y);
      if (at === cell) {
        taken = true;
        break;
      }
    }
    if (!taken) {
      nearest = d;
      best = cell;
    }
  }
  // Every grid has at least as many cells as there can be marbles.
  return best < 0 ? Math.max(0, grid.at(insideX(board, x), insideY(board, y))) : best;
}

function note(hit: Hit, strength: number, marble: boolean, delay: number): void {
  if (strength <= HIT_MIN || strength <= hit.strength) return;
  hit.strength = strength;
  hit.marble = marble;
  hit.delay = delay;
}

/** Push one marble out of the walls it has met, each a segment with round ends. */
function meetWalls(board: Board, m: Marble, rise: number, hit: Hit, delay: number): void {
  const cell = board.grid.at(m.x, m.y);
  if (cell < 0) return;
  const reach = RADIUS + HALF_WALL;
  const walls = board.near[cell];
  for (let i = 0; i < walls.length; i++) {
    const wall = board.grid.walls[walls[i]];
    // The outer walls are the frame of the box, and never sink.
    if (rise < SOLID && wall.b >= 0) continue;
    const ex = wall.x2 - wall.x1;
    const ey = wall.y2 - wall.y1;
    const t = clamp(((m.x - wall.x1) * ex + (m.y - wall.y1) * ey) / (ex * ex + ey * ey), 0, 1);
    const dx = m.x - (wall.x1 + ex * t);
    const dy = m.y - (wall.y1 + ey * t);
    const d = Math.hypot(dx, dy);
    if (d >= reach || d < 1e-6) continue;
    const nx = dx / d;
    const ny = dy / d;
    m.x += nx * (reach - d);
    m.y += ny * (reach - d);
    const into = m.vx * nx + m.vy * ny;
    if (into >= 0) continue;
    const bounce = -into < REST_SPEED ? 0 : WALL_BOUNCE;
    m.vx -= (1 + bounce) * into * nx;
    m.vy -= (1 + bounce) * into * ny;
    note(hit, -into, false, delay);
  }
}

const rolling = (m: Marble, held: Marble | null): boolean => m !== held && !m.falling;

/** Two marbles of the same mass share what passes between them equally. */
function meetMarbles(live: readonly Marble[], held: Marble | null, hit: Hit, delay: number): void {
  for (let i = 0; i < live.length; i++) {
    const a = live[i];
    if (!rolling(a, held)) continue;
    for (let j = i + 1; j < live.length; j++) {
      const b = live[j];
      if (!rolling(b, held)) continue;
      let dx = b.x - a.x;
      let dy = b.y - a.y;
      let d = Math.hypot(dx, dy);
      if (d >= 2 * RADIUS) continue;
      // One right on top of the other has no direction to part in, so pick one.
      if (d < 1e-6) {
        dx = d = 1e-6;
        dy = 0;
      }
      const nx = dx / d;
      const ny = dy / d;
      const half = (2 * RADIUS - d) / 2;
      a.x -= nx * half;
      a.y -= ny * half;
      b.x += nx * half;
      b.y += ny * half;
      const closing = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
      if (closing >= 0) continue;
      const bounce = -closing < REST_SPEED ? 0 : MARBLE_BOUNCE;
      const impulse = (-(1 + bounce) * closing) / 2;
      a.vx -= impulse * nx;
      a.vy -= impulse * ny;
      b.vx += impulse * nx;
      b.vy += impulse * ny;
      note(hit, -closing, true, delay);
    }
  }
}

/**
 * One tick of every marble that is free. `rise` is how far the walls stand, and
 * `rising` that they are coming up, when each marble is eased to the middle of
 * its home cell so that no wall comes up through it.
 */
export function rollMarbles(
  board: Board,
  live: readonly Marble[],
  held: Marble | null,
  tiltX: number,
  tiltY: number,
  rise: number,
  rising: boolean,
  dt: number,
  hit: Hit,
): void {
  const { grid } = board;
  const h = dt / SUBSTEPS;
  const ax = PULL * Math.sin(tiltX);
  const ay = PULL * Math.sin(tiltY);
  for (let step = 0; step < SUBSTEPS; step++) {
    const delay = step * h;
    for (const m of live) {
      if (!rolling(m, held)) continue;
      if (rising) {
        m.x = damp(m.x, grid.x[m.home], 18, h);
        m.y = damp(m.y, grid.y[m.home], 18, h);
        m.vx = damp(m.vx, 0, 18, h);
        m.vy = damp(m.vy, 0, 18, h);
        continue;
      }
      m.vx += ax * h;
      m.vy += ay * h;
      const speed = Math.hypot(m.vx, m.vy);
      if (speed > 0) {
        const left = clamp(speed - (FRICTION + DRAG * speed) * h, 0, TOP_SPEED);
        m.vx *= left / speed;
        m.vy *= left / speed;
      }
      m.x += m.vx * h;
      m.y += m.vy * h;
    }
    if (!rising) meetMarbles(live, held, hit, delay);
    for (const m of live) {
      if (!rolling(m, held)) continue;
      if (!rising) meetWalls(board, m, rise, hit, delay);
      const cell = grid.at(m.x, m.y);
      if (cell >= 0 && Number.isFinite(m.vx + m.vy)) {
        m.lastCell = cell;
      } else {
        m.x = grid.x[m.lastCell];
        m.y = grid.y[m.lastCell];
        m.vx = 0;
        m.vy = 0;
      }
    }
  }
}

/** Turn a marble as far as rolling over (dx, dy) of floor turns it. */
export function turnMarble(m: Marble, dx: number, dy: number): void {
  const gone = Math.hypot(dx, dy);
  if (gone < 1e-6) return;
  // Seen from above with z into the board, the axis lies flat, across the way.
  const half = gone / RADIUS / 2;
  const s = Math.sin(half) / gone;
  const c = Math.cos(half);
  const x = dy * s;
  const y = -dx * s;
  const { qw, qx, qy, qz } = m;
  const w = c * qw - x * qx - y * qy;
  const i = c * qx + x * qw + y * qz;
  const j = c * qy + y * qw - x * qz;
  const k = c * qz + x * qy - y * qx;
  const length = Math.hypot(w, i, j, k);
  m.qw = w / length;
  m.qx = i / length;
  m.qy = j / length;
  m.qz = k / length;
}
