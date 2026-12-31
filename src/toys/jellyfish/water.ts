import { clamp } from '@sdk';

/** Cells to one length of the tank's own measure. Coarse: a current is a broad thing. */
const CELLS = 28;
/** The most cells either way, so that a very wide window is not a very large grid. */
const MOST = 160;
/** How quickly still water takes up the movement beside it, per second. */
const SPREAD = 5;
/** How quickly a current dies away, per second. */
const FADE = 0.75;

/**
 * The water's own movement: a coarse grid of velocities, which a hand pushes,
 * which carries itself along and spreads, and which dies away. It is not a real
 * fluid, for nothing keeps it from piling up, but a current only has to look as
 * if it went somewhere.
 */
export interface Water {
  readonly cols: number;
  readonly rows: number;
  /** The velocity at the place last asked about with `at`. */
  ux: number;
  uy: number;
  /** Look up the velocity at a place, into `ux` and `uy`. */
  at(x: number, y: number): void;
  /**
   * Take the water along a line towards a velocity. `hold` is how much of the
   * way it goes at the middle of the line, 0 to 1.
   */
  push(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    vx: number,
    vy: number,
    reach: number,
    hold: number,
  ): void;
  /** Send the water away from a place, at `speed` where it is quickest and never more. */
  burst(x: number, y: number, reach: number, speed: number): void;
  step(dt: number): void;
}

export function createWater(wide: number, high: number): Water {
  const cols = clamp(Math.ceil(wide * CELLS), 2, MOST);
  const rows = clamp(Math.ceil(high * CELLS), 2, MOST);
  // Cells to a length, each way: the same unless the grid was held to MOST.
  const perX = cols / wide;
  const perY = rows / high;
  const u = new Float32Array(cols * rows);
  const v = new Float32Array(cols * rows);
  // Written whole and read at once, within a step.
  const u2 = new Float32Array(cols * rows);
  const v2 = new Float32Array(cols * rows);

  const water: Water = {
    cols,
    rows,
    ux: 0,
    uy: 0,
    at(x, y) {
      // A cell's velocity is at its middle. Past the edge it is the edge's.
      const gx = clamp(x * perX - 0.5, 0, cols - 1.001);
      const gy = clamp(y * perY - 0.5, 0, rows - 1.001);
      const i = Math.floor(gx);
      const j = Math.floor(gy);
      const fx = gx - i;
      const fy = gy - j;
      const a = j * cols + i;
      const b = a + cols;
      water.ux =
        (u[a] * (1 - fx) + u[a + 1] * fx) * (1 - fy) + (u[b] * (1 - fx) + u[b + 1] * fx) * fy;
      water.uy =
        (v[a] * (1 - fx) + v[a + 1] * fx) * (1 - fy) + (v[b] * (1 - fx) + v[b + 1] * fx) * fy;
    },
    push(x0, y0, x1, y1, vx, vy, reach, hold) {
      const i0 = Math.max(0, Math.floor((Math.min(x0, x1) - reach) * perX));
      const i1 = Math.min(cols - 1, Math.floor((Math.max(x0, x1) + reach) * perX));
      const j0 = Math.max(0, Math.floor((Math.min(y0, y1) - reach) * perY));
      const j1 = Math.min(rows - 1, Math.floor((Math.max(y0, y1) + reach) * perY));
      const lx = x1 - x0;
      const ly = y1 - y0;
      const long = lx * lx + ly * ly;
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const cx = (i + 0.5) / perX - x0;
          const cy = (j + 0.5) / perY - y0;
          const along = long > 0 ? clamp((cx * lx + cy * ly) / long, 0, 1) : 0;
          const dx = cx - lx * along;
          const dy = cy - ly * along;
          const near = 1 - (dx * dx + dy * dy) / (reach * reach);
          if (near <= 0) continue;
          const take = near * near * hold;
          const k = j * cols + i;
          u[k] += (vx - u[k]) * take;
          v[k] += (vy - v[k]) * take;
        }
      }
    },
    burst(x, y, reach, speed) {
      const i0 = Math.max(0, Math.floor((x - reach) * perX));
      const i1 = Math.min(cols - 1, Math.floor((x + reach) * perX));
      const j0 = Math.max(0, Math.floor((y - reach) * perY));
      const j1 = Math.min(rows - 1, Math.floor((y + reach) * perY));
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const dx = (i + 0.5) / perX - x;
          const dy = (j + 0.5) / perY - y;
          const far = Math.sqrt(dx * dx + dy * dy);
          const near = 1 - far / reach;
          if (near <= 0 || far < 1e-6) continue;
          // Nothing at the very middle, where there is no way to go, and most a little out.
          const out = (speed * near * Math.min(1, (far / reach) * 4)) / far;
          const k = j * cols + i;
          // Towards that speed and not on top of what is there: ten quick touches are not a hose.
          u[k] += (dx * out - u[k]) * near;
          v[k] += (dy * out - v[k]) * near;
        }
      }
    },
    step(dt) {
      // Each cell takes the velocity of the water that has just arrived in it.
      for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
          const k = j * cols + i;
          const gx = clamp(i - u[k] * dt * perX, 0, cols - 1.001);
          const gy = clamp(j - v[k] * dt * perY, 0, rows - 1.001);
          const si = Math.floor(gx);
          const sj = Math.floor(gy);
          const fx = gx - si;
          const fy = gy - sj;
          const a = sj * cols + si;
          const b = a + cols;
          u2[k] =
            (u[a] * (1 - fx) + u[a + 1] * fx) * (1 - fy) + (u[b] * (1 - fx) + u[b + 1] * fx) * fy;
          v2[k] =
            (v[a] * (1 - fx) + v[a + 1] * fx) * (1 - fy) + (v[b] * (1 - fx) + v[b + 1] * fx) * fy;
        }
      }
      const blend = 1 - Math.exp(-SPREAD * dt);
      const keep = Math.exp(-FADE * dt);
      for (let j = 0; j < rows; j++) {
        const up = j > 0 ? -cols : 0;
        const down = j < rows - 1 ? cols : 0;
        for (let i = 0; i < cols; i++) {
          const k = j * cols + i;
          const left = i > 0 ? -1 : 0;
          const right = i < cols - 1 ? 1 : 0;
          const meanU = (u2[k + left] + u2[k + right] + u2[k + up] + u2[k + down]) * 0.25;
          const meanV = (v2[k + left] + v2[k + right] + v2[k + up] + v2[k + down]) * 0.25;
          u[k] = (u2[k] + (meanU - u2[k]) * blend) * keep;
          v[k] = (v2[k] + (meanV - v2[k]) * blend) * keep;
        }
      }
    },
  };
  return water;
}
