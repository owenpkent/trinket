import { damp, smoothstep, wrap } from '@sdk';
import type { Pointer, Rng } from '@sdk';
import { canvasX, canvasY, ramp, sheetX, sheetY, type Look, type Sheet, type View } from './sheet';

/*
 * A parquet deformation: square tiles in which every edge can kink, by as much
 * as the plane is warm there. The hand warms it, the warmth fades, and so a
 * trail of melted tiles sets back into squares behind the pointer.
 *
 * The tiles always fit, because a kink belongs to an edge and not to a tile:
 * both tiles beside an edge draw the same three straight pieces. The shapes turn
 * by quarters about every corner with i + j even (the hubs), which makes
 * pinwheels. So each edge is described from its hub, and its class says whether
 * that hub is in an even or an odd column.
 *
 * Warmth is kept per grid corner, on a grid that wraps, so the plane has no edge
 * and a resize loses nothing.
 */

/** The side of a tile, in sheet units. */
const CELL = 0.7;
/** Corners along one side of the wrapping grid of warmth. */
const N = 256;
/** Seconds for warmth to fall to 1/e of itself. */
const COOL = 2.6;
/** Corners beyond the canvas, in cells, that are still cooled. */
const COOL_MARGIN = 4;
/** How far the warm spot reaches, in sheet units. */
const RADIUS = 2.6 * CELL;
/** How fast a corner comes up to the warmth of the spot, per second. */
const WARM_RATE = 9;
/** How fast the right button cools the middle of the spot, per second. */
const CHILL_RATE = 12;
/** The warmth under a hand with no button held. */
const HOVER_PEAK = 1;
/** The warmth under a hand with the left button held. */
const PRESS_PEAK = 2;
/** The warmth under the spot that wanders when there is no hand. */
const WANDER_PEAK = 1.6;
/** How much of the canvas the wanderer swings to each side of the middle. */
const WANDER_REACH = 0.3;
/** How quickly the wanderer swings across and down, in radians per second. */
const WANDER_RATE_X = 0.31;
const WANDER_RATE_Y = 0.43;
/** Seconds of the wanderer's path already warmed when the sheet opens. */
const TRAIL_SECONDS = 2;
/** Spots along that path. */
const TRAIL_SPOTS = 90;
/** The most spots along one tick's movement of the hand. */
const MAX_STEPS = 24;
/** Shades from a cold tile to the hottest one. */
const SHADES = 6;
/** Length of the ramp to white. Only its first SHADES are used, so no tile gets near white. */
const RAMP_STEPS = 12;

/** A straight edge: u1, v1, u2, v2. */
const STRAIGHT: readonly number[] = [1 / 3, 0, 2 / 3, 0];

/*
 * The bends of an edge: by family, then class, then u1, v1, u2, v2 at heat 1
 * followed by the same at heat 2.
 */
const SHAPES: readonly (readonly (readonly number[])[])[] = [
  // Pinwheels.
  [
    [0.34, 0.24, 0.66, -0.24, 0.5, 0.34, 0.5, -0.34],
    [0.34, 0.24, 0.66, -0.24, 0.5, 0.34, 0.5, -0.34],
  ],
  // Steps.
  [
    [0.5, 0.0, 0.5, 0.3, 0.3, 0.3, 0.7, 0.3],
    [0.5, 0.0, 0.5, -0.3, 0.3, -0.3, 0.7, -0.3],
  ],
  // Darts.
  [
    [0.3, 0.2, 0.6, 0.0, 0.25, 0.36, 0.75, 0.12],
    [0.4, 0.0, 0.7, -0.2, 0.25, -0.12, 0.75, -0.36],
  ],
];

/** How many shapes New pattern goes round. */
export const FAMILIES: number = SHAPES.length;

/**
 * Where the two bends of an edge are, for an edge of class 0 or 1 at this heat (0..2),
 * in the edge's own frame: it runs from 0,0 at its hub to 1,0, and y is along
 * (-e.y, e.x) for an edge e. Written into out as u1, v1, u2, v2.
 */
export function bends(family: number, cls: number, heat: number, out: Float32Array): void {
  const keys = SHAPES[family][cls];
  const warm = heat > 0 ? Math.min(heat, 2) : 0;
  const upper = warm > 1;
  const t = upper ? warm - 1 : warm;
  for (let k = 0; k < 4; k++) {
    const from = upper ? keys[k] : STRAIGHT[k];
    const to = upper ? keys[k + 4] : keys[k];
    out[k] = from + (to - from) * t;
  }
}

export interface MeltSheet extends Sheet {
  /** How warm grid corner i, j is, 0..2. For the tests. */
  heat(i: number, j: number): number;
}

export function createMelt(rng: Rng): MeltSheet {
  const field = new Float32Array(N * N);
  const bend = new Float32Array(4);
  const phaseX = rng.range(0, Math.PI * 2);
  const phaseY = rng.range(0, Math.PI * 2);
  let family = 0;
  let clock = 0;
  let opened = false;
  let wasInside = false;
  let seen: Look | null = null;
  let shades: string[][] = [];

  const index = (i: number, j: number): number => wrap(j, N) * N + wrap(i, N);

  function cool(dt: number, view: View): void {
    const keep = Math.exp(-dt / COOL);
    const i0 = Math.floor(sheetX(view, 0) / CELL) - COOL_MARGIN;
    const j0 = Math.floor(sheetY(view, 0) / CELL) - COOL_MARGIN;
    // No more than once round the grid, or a huge canvas would cool some corners twice.
    const across = Math.min(N, Math.ceil(sheetX(view, view.width) / CELL) + COOL_MARGIN - i0 + 1);
    const down = Math.min(N, Math.ceil(sheetY(view, view.height) / CELL) + COOL_MARGIN - j0 + 1);
    for (let j = j0; j < j0 + down; j++) {
      for (let i = i0; i < i0 + across; i++) {
        const at = index(i, j);
        field[at] = field[at] * keep;
      }
    }
  }

  /** One tick of the spot at x, y in sheet units. It warms towards peak, or cools. */
  function spot(dt: number, x: number, y: number, peak: number, chill: boolean): void {
    const i1 = Math.floor((x + RADIUS) / CELL);
    const j1 = Math.floor((y + RADIUS) / CELL);
    for (let j = Math.ceil((y - RADIUS) / CELL); j <= j1; j++) {
      for (let i = Math.ceil((x - RADIUS) / CELL); i <= i1; i++) {
        const distance = Math.hypot(i * CELL - x, j * CELL - y);
        if (distance >= RADIUS) continue;
        const falloff = 1 - smoothstep(0, RADIUS, distance);
        const at = index(i, j);
        const now = field[at];
        field[at] = chill
          ? now * Math.exp(-dt * CHILL_RATE * falloff)
          : Math.max(now, damp(now, peak * falloff, WARM_RATE, dt));
      }
    }
  }

  function wander(dt: number, time: number, view: View): void {
    const reach = WANDER_REACH / view.unit;
    const x = reach * view.width * Math.sin(WANDER_RATE_X * time + phaseX);
    const y = reach * view.height * Math.sin(WANDER_RATE_Y * time + phaseY);
    spot(dt, x, y, WANDER_PEAK, false);
  }

  /** Warm, or cool, along one tick's movement, given in device pixels. */
  function trail(
    dt: number,
    view: View,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    peak: number,
    chill: boolean,
  ): void {
    const fromX = sheetX(view, x0);
    const fromY = sheetY(view, y0);
    const moveX = sheetX(view, x1) - fromX;
    const moveY = sheetY(view, y1) - fromY;
    const wanted = Math.ceil(Math.hypot(moveX, moveY) / (CELL / 2));
    const steps = Math.min(MAX_STEPS, Math.max(1, wanted));
    for (let k = 1; k <= steps; k++) {
      const t = k / steps;
      spot(dt, fromX + moveX * t, fromY + moveY * t, peak, chill);
    }
  }

  /** Whether there was a hand to follow this tick. */
  function hand(dt: number, pointer: Pointer, view: View): boolean {
    const { stroke } = pointer;
    // On the way back in, the pointer's last place is where it left, and no hand
    // went from there to here.
    const fromX = wasInside ? pointer.px : pointer.x;
    const fromY = wasInside ? pointer.py : pointer.y;
    wasInside = pointer.inside;
    // What a held button did is in the stroke, and only there: the cursor may
    // have gone on somewhere else since, with nothing held.
    if (stroke.active) {
      const peak = stroke.primary ? PRESS_PEAK : HOVER_PEAK;
      const chill = stroke.secondary && !stroke.primary;
      trail(dt, view, stroke.fromX, stroke.fromY, stroke.toX, stroke.toY, peak, chill);
      return true;
    }
    if (!pointer.inside) return false;
    trail(dt, view, fromX, fromY, pointer.x, pointer.y, HOVER_PEAK, false);
    return true;
  }

  /**
   * Add one side of a tile to the path, from corner ai, aj (where the path is)
   * to corner bi, bj.
   */
  function side(
    c: CanvasRenderingContext2D,
    view: View,
    ai: number,
    aj: number,
    bi: number,
    bj: number,
  ): void {
    const forward = ((ai + aj) & 1) === 0;
    const hi = forward ? ai : bi;
    const hj = forward ? aj : bj;
    const hx = canvasX(view, hi * CELL);
    const hy = canvasY(view, hj * CELL);
    const ex = ((forward ? bi : ai) - hi) * CELL * view.unit;
    const ey = ((forward ? bj : aj) - hj) * CELL * view.unit;
    const heat = (field[index(ai, aj)] + field[index(bi, bj)]) / 2;
    bends(family, hi & 1, heat, bend);
    // The tile on the other side walks this edge the other way, over the same points.
    const first = forward ? 0 : 2;
    const second = 2 - first;
    const u1 = bend[first];
    const v1 = bend[first + 1];
    const u2 = bend[second];
    const v2 = bend[second + 1];
    c.lineTo(hx + u1 * ex - v1 * ey, hy + u1 * ey + v1 * ex);
    c.lineTo(hx + u2 * ex - v2 * ey, hy + u2 * ey + v2 * ex);
    c.lineTo(canvasX(view, bi * CELL), canvasY(view, bj * CELL));
  }

  return {
    update(dt, pointer, view) {
      if (!opened) {
        opened = true;
        // Warm the path the wanderer would have come by, so the first frame is not a bare grid.
        for (let k = 0; k < TRAIL_SPOTS; k++) {
          wander(dt, clock - TRAIL_SECONDS * (1 - k / TRAIL_SPOTS), view);
        }
      }
      clock += dt;
      cool(dt, view);
      if (!hand(dt, pointer, view)) wander(dt, clock, view);
    },

    draw(c, view, look) {
      if (look !== seen) {
        seen = look;
        shades = look.rgb.map((rgb) => ramp(rgb, [1, 1, 1], RAMP_STEPS));
      }
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.fillStyle = look.line;
      c.fillRect(0, 0, view.width, view.height);
      c.lineJoin = 'round';

      const i1 = Math.ceil(sheetX(view, view.width) / CELL);
      const j1 = Math.ceil(sheetY(view, view.height) / CELL);
      for (let j = Math.floor(sheetY(view, 0) / CELL) - 1; j <= j1; j++) {
        for (let i = Math.floor(sheetX(view, 0) / CELL) - 1; i <= i1; i++) {
          c.beginPath();
          c.moveTo(canvasX(view, i * CELL), canvasY(view, j * CELL));
          side(c, view, i, j, i + 1, j);
          side(c, view, i + 1, j, i + 1, j + 1);
          side(c, view, i + 1, j + 1, i, j + 1);
          side(c, view, i, j + 1, i, j);
          c.closePath();

          const mean =
            (field[index(i, j)] +
              field[index(i + 1, j)] +
              field[index(i + 1, j + 1)] +
              field[index(i, j + 1)]) /
            4;
          // The four ways round a tile can be get a colour each, laid so that the
          // two furthest apart are side by side.
          const colour = shades[((i ^ j) & 1) * 2 + (j & 1)];
          const fill = colour[Math.round(Math.min(1, mean / 2) * (SHADES - 1))];
          c.fillStyle = fill;
          c.fill();
          // With no lines, a hair of the tile's own colour closes the seams.
          c.strokeStyle = view.lines > 0 ? look.line : fill;
          c.lineWidth = view.lines > 0 ? view.lines : 1;
          c.stroke();
        }
      }
    },

    fresh() {
      family = (family + 1) % FAMILIES;
      field.fill(0);
    },

    heat(i, j) {
      return field[index(i, j)];
    },
  };
}
