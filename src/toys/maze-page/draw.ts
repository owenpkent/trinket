import { TAU, alongPassage, tracePassage, traceWall, type MazeGrid, type Rng } from '@sdk';

/** Six inks, all light enough to glow on the dark paper. The core is nearly white. */
export const INKS = [
  { glow: '#f5b44e', core: '#ffefc4' },
  { glow: '#ff6f5e', core: '#ffd6cd' },
  { glow: '#4fdc9c', core: '#d2ffe8' },
  { glow: '#4fb2ff', core: '#d3edff' },
  { glow: '#9d7bff', core: '#e8ddff' },
  { glow: '#b9c8ee', core: '#ffffff' },
] as const;

export type Ink = (typeof INKS)[number];

const PAPER = '#101a2d';
const IVORY = '#d9d1bd';
/** How much of a corner is cut away, in corridors. */
const CORNER = 0.38;

/** A way out of the maze: the border cell, the wall left out, and which way it faces. */
export interface Gap {
  cell: number;
  wall: number;
  /** The middle of the missing wall. */
  x: number;
  y: number;
  /** Outward, one long. */
  nx: number;
  ny: number;
}

/** A maze with its two gaps. Gap 0 is where the opening line comes in. */
export interface Page {
  grid: MazeGrid;
  open: Uint8Array;
  gaps: readonly [Gap, Gap];
}

/** Where the paper is drawn and how the maze sits on it, in canvas pixels. */
export interface Sheet {
  width: number;
  height: number;
  /** The border rule. */
  left: number;
  top: number;
  right: number;
  bottom: number;
  /** One CSS pixel, or its like on a picture. */
  unit: number;
  /** One corridor, and where the middle of the maze is. */
  scale: number;
  ox: number;
  oy: number;
}

/** A square of paper fibres, painted once and tiled. */
export function paintFibres(tile: HTMLCanvasElement, rng: Rng): void {
  const size = 512;
  tile.width = size;
  tile.height = size;
  const c = tile.getContext('2d');
  if (!c) throw new Error('Maze Page: could not create a 2D buffer.');
  c.lineCap = 'round';
  for (let i = 0; i < 2600; i++) {
    const x = rng.range(8, size - 8);
    const y = rng.range(8, size - 8);
    const angle = rng.range(0, TAU);
    const length = rng.range(2, 8);
    const light = rng.next() < 0.6;
    c.strokeStyle = light ? 'rgba(170, 190, 235, 0.055)' : 'rgba(0, 0, 8, 0.11)';
    c.lineWidth = rng.range(0.5, 1.1);
    c.beginPath();
    c.moveTo(x, y);
    c.quadraticCurveTo(
      x + Math.cos(angle + 0.6) * length * 0.5,
      y + Math.sin(angle + 0.6) * length * 0.5,
      x + Math.cos(angle) * length,
      y + Math.sin(angle) * length,
    );
    c.stroke();
  }
}

/** The whole printed page: paper, border, walls and the two arrowheads. */
export function paintPage(
  c: CanvasRenderingContext2D,
  sheet: Sheet,
  page: Page,
  fibres: HTMLCanvasElement,
): void {
  const { width, height, left, top, right, bottom, unit, scale, ox, oy } = sheet;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.globalCompositeOperation = 'source-over';
  c.globalAlpha = 1;
  c.fillStyle = PAPER;
  c.fillRect(0, 0, width, height);
  const pattern = c.createPattern(fibres, 'repeat');
  if (pattern) {
    c.setTransform(unit, 0, 0, unit, 0, 0);
    c.fillStyle = pattern;
    c.fillRect(0, 0, width / unit, height / unit);
    c.setTransform(1, 0, 0, 1, 0, 0);
  }
  // A lamp above and to the left, and the page falling away from it.
  const reach = Math.hypot(width, height);
  const lamp = c.createRadialGradient(
    width * 0.35,
    height * 0.25,
    0,
    width * 0.35,
    height * 0.25,
    reach * 0.8,
  );
  lamp.addColorStop(0, 'rgba(96, 128, 196, 0.13)');
  lamp.addColorStop(0.5, 'rgba(60, 84, 140, 0.03)');
  lamp.addColorStop(1, 'rgba(0, 0, 6, 0.38)');
  c.fillStyle = lamp;
  c.fillRect(0, 0, width, height);

  c.strokeStyle = IVORY;
  c.globalAlpha = 0.34;
  c.lineWidth = 1.6 * unit;
  c.strokeRect(left, top, right - left, bottom - top);
  c.lineWidth = 0.7 * unit;
  c.strokeRect(left + 4 * unit, top + 4 * unit, right - left - 8 * unit, bottom - top - 8 * unit);
  c.globalAlpha = 1;

  c.setTransform(scale, 0, 0, scale, ox, oy);
  const { grid, open, gaps } = page;
  c.strokeStyle = IVORY;
  c.lineWidth = 0.11;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.beginPath();
  for (let i = 0; i < grid.walls.length; i++) {
    if (!open[i] && i !== gaps[0].wall && i !== gaps[1].wall) traceWall(c, grid.walls[i]);
  }
  c.stroke();

  // In at the first gap and out at the second.
  c.fillStyle = IVORY;
  c.globalAlpha = 0.5;
  gaps.forEach((gap, i) => {
    const way = i === 0 ? -1 : 1;
    const x = gap.x + gap.nx * 0.62;
    const y = gap.y + gap.ny * 0.62;
    const dx = gap.nx * way * 0.14;
    const dy = gap.ny * way * 0.14;
    c.beginPath();
    c.moveTo(x + dx, y + dy);
    c.lineTo(x - dx - dy * 1.1, y - dy + dx * 1.1);
    c.lineTo(x - dx * 0.4, y - dy * 0.4);
    c.lineTo(x - dx + dy * 1.1, y - dy - dx * 1.1);
    c.closePath();
    c.fill();
  });
  c.globalAlpha = 1;
  c.setTransform(1, 0, 0, 1, 0, 0);
}

/** How far outside its wall a line begins. */
const MOUTH = 0.3;

/**
 * Paths along a line of cells. A place on the line is a number of cells from its
 * first: -1 is just outside the gap before the first cell, and `length` is just
 * outside the gap after the last.
 */
export function createTracer(page: Page) {
  const { grid, gaps } = page;
  const points = new Float32Array(2 * (grid.count + 4));
  const spot = { x: 0, y: 0 };
  const gapAt = (cell: number): Gap | null =>
    cell === gaps[0].cell ? gaps[0] : cell === gaps[1].cell ? gaps[1] : null;

  const first = (cells: Int32Array): number => (gapAt(cells[0]) ? -1 : 0);
  const last = (cells: Int32Array, n: number): number => (n > 1 && gapAt(cells[n - 1]) ? n : n - 1);

  /** The place `u` cells along, written to `spot`. */
  const at = (cells: Int32Array, n: number, u: number): { x: number; y: number } => {
    const end = u < 0 ? cells[0] : u > n - 1 ? cells[n - 1] : -1;
    const gap = end >= 0 ? gapAt(end) : null;
    if (gap) {
      const share = Math.min(1, u < 0 ? -u : u - (n - 1));
      const x = grid.x[end];
      const y = grid.y[end];
      spot.x = x + (gap.x + gap.nx * MOUTH - x) * share;
      spot.y = y + (gap.y + gap.ny * MOUTH - y) * share;
      return spot;
    }
    const i = Math.max(0, Math.min(n - 1, Math.floor(u)));
    const j = Math.min(n - 1, i + 1);
    alongPassage(grid, cells[i], cells[j], u - i, spot);
    return spot;
  };

  /** Add the stretch of a line from `a` to `b` to a path. */
  const trace = (path: CanvasPath, cells: Int32Array, n: number, a: number, b: number): void => {
    if (n < 1 || !(b >= a)) return;
    at(cells, n, a);
    path.moveTo(spot.x, spot.y);
    if (grid.curved) {
      for (let k = Math.floor(a); k < b; k++) {
        const from = Math.max(a, k);
        const to = Math.min(b, k + 1);
        if (to <= from) continue;
        if (k >= 0 && k < n - 1 && from === k && to === k + 1) {
          tracePassage(path, grid, cells[k], cells[k + 1]);
          continue;
        }
        const steps = k >= 0 && k < n - 1 ? 8 : 1;
        for (let s = 1; s <= steps; s++) {
          at(cells, n, from + ((to - from) * s) / steps);
          path.lineTo(spot.x, spot.y);
        }
      }
      return;
    }
    // Straight corridors: gather the corners, then round each one off.
    let count = 0;
    const add = (): void => {
      points[count * 2] = spot.x;
      points[count * 2 + 1] = spot.y;
      count++;
    };
    add();
    for (let k = Math.floor(a) + 1; k < b; k++) {
      at(cells, n, k);
      add();
    }
    at(cells, n, b);
    add();
    for (let i = 1; i < count - 1; i++) {
      const x = points[i * 2];
      const y = points[i * 2 + 1];
      const inX = points[i * 2 - 2] - x;
      const inY = points[i * 2 - 1] - y;
      const outX = points[i * 2 + 2] - x;
      const outY = points[i * 2 + 3] - y;
      const before = Math.min(1, CORNER / (Math.hypot(inX, inY) || 1));
      const after = Math.min(1, CORNER / (Math.hypot(outX, outY) || 1));
      path.lineTo(x + inX * before, y + inY * before);
      path.quadraticCurveTo(x, y, x + outX * after, y + outY * after);
    }
    path.lineTo(points[count * 2 - 2], points[count * 2 - 1]);
  };

  return { at, trace, first, last };
}

export type Tracer = ReturnType<typeof createTracer>;

/** Widths in corridors and their strength: a wide soft halo, a glow and a bright core. */
const LAYERS = [
  [0.8, 0.04],
  [0.58, 0.065],
  [0.4, 0.1],
  [0.22, 0.42],
] as const;

/** Light up whatever path is current. The context must be adding light. */
export function glowStroke(c: CanvasRenderingContext2D, ink: Ink, strength: number): void {
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.strokeStyle = ink.glow;
  for (const [width, alpha] of LAYERS) {
    c.lineWidth = width;
    c.globalAlpha = Math.min(1, alpha * strength);
    c.stroke();
  }
  c.strokeStyle = ink.core;
  c.lineWidth = 0.085;
  c.globalAlpha = Math.min(1, 0.92 * strength);
  c.stroke();
  c.globalAlpha = 1;
}

/** A soft round light in one ink, to be blitted. */
export function paintDot(sprite: HTMLCanvasElement, ink: Ink): void {
  const size = 64;
  sprite.width = size;
  sprite.height = size;
  const c = sprite.getContext('2d');
  if (!c) throw new Error('Maze Page: could not create a 2D buffer.');
  const half = size / 2;
  const fill = c.createRadialGradient(half, half, 0, half, half, half);
  fill.addColorStop(0, ink.core);
  fill.addColorStop(0.16, ink.core);
  fill.addColorStop(0.28, `${ink.glow}b0`);
  fill.addColorStop(0.55, `${ink.glow}30`);
  fill.addColorStop(1, `${ink.glow}00`);
  c.fillStyle = fill;
  c.fillRect(0, 0, size, size);
}
