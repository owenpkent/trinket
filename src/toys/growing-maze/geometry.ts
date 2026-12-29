import {
  TAU,
  fitCanvas,
  hexMaze,
  roundMaze,
  squareMaze,
  type MazeGrid,
  type Toy2DContext,
} from '@sdk';

/** Beyond this the corridors are made wider than asked, to hold the frame rate. */
const MOST_CELLS = 24000;
/** Round the maze, in CSS pixels. */
export const MARGIN = 20;
const HEX_CORNER = 1 / Math.sqrt(3);
const HEX_ROW = Math.sqrt(3) / 2;

/** Add a cell's outline to the path, a little over size so that no seams show. */
export const cellPath = (
  c: CanvasRenderingContext2D,
  grid: MazeGrid,
  shape: string,
  spanFrom: Float32Array,
  spanTo: Float32Array,
  cell: number,
  pad: number,
): void => {
  const x = grid.x[cell];
  const y = grid.y[cell];
  if (shape === 'square') {
    c.rect(x - 0.5 - pad, y - 0.5 - pad, 1 + 2 * pad, 1 + 2 * pad);
  } else if (shape === 'hex') {
    const r = HEX_CORNER + pad;
    for (let side = 0; side < 6; side++) {
      const a = ((side - 0.5) * TAU) / 6;
      if (side === 0) c.moveTo(x + r * Math.cos(a), y + r * Math.sin(a));
      else c.lineTo(x + r * Math.cos(a), y + r * Math.sin(a));
    }
    c.closePath();
  } else if (cell === 0) {
    c.moveTo(0.5 + pad, 0);
    c.arc(0, 0, 0.5 + pad, 0, TAU);
  } else {
    const ring = Math.round(Math.hypot(x, y));
    const from = spanFrom[cell] - pad / ring;
    const to = spanTo[cell] + pad / ring;
    const outer = ring + 0.5 + pad;
    c.moveTo(outer * Math.cos(from), outer * Math.sin(from));
    c.arc(0, 0, outer, from, to);
    // In a tiny maze the pad is wider than the first ring is from the middle.
    c.arc(0, 0, Math.max(0, ring - 0.5 - pad), to, from, true);
    c.closePath();
  }
};

/** A grid of this shape with corridors of about this many CSS pixels, filling the space. */
export function buildGrid(ctx: Toy2DContext, shape: string, size: number): MazeGrid {
  let pitch = Math.max(1, size * ctx.dpr);
  if (shape === 'round') {
    const diameter = fitCanvas(ctx, 1, 1, MARGIN, true).scale;
    pitch = Math.max(pitch, diameter / Math.sqrt(MOST_CELLS));
    return roundMaze(Math.max(1, Math.floor((diameter / pitch - 1) / 2)));
  }
  const { width: across, height: down } = fitCanvas(ctx, ctx.width, ctx.height, MARGIN);
  pitch = Math.max(pitch, Math.sqrt((across * down) / MOST_CELLS));
  if (shape === 'hex') {
    return hexMaze(
      Math.max(2, Math.floor(across / pitch - 0.5)),
      Math.max(2, Math.floor((down / pitch - 2 * HEX_CORNER) / HEX_ROW + 1)),
    );
  }
  return squareMaze(Math.max(2, Math.floor(across / pitch)), Math.max(2, Math.floor(down / pitch)));
}

/** Work out the angles each cell of a round maze spans, and the box round every cell. */
export function measureCells(
  grid: MazeGrid,
  spanFrom: Float32Array,
  spanTo: Float32Array,
  boxes: Float32Array,
): void {
  for (let i = 0; i < grid.count; i++) {
    boxes[i * 4] = boxes[i * 4 + 2] = grid.x[i];
    boxes[i * 4 + 1] = boxes[i * 4 + 3] = grid.y[i];
  }
  const stretch = (cell: number, x: number, y: number): void => {
    boxes[cell * 4] = Math.min(boxes[cell * 4], x);
    boxes[cell * 4 + 1] = Math.min(boxes[cell * 4 + 1], y);
    boxes[cell * 4 + 2] = Math.max(boxes[cell * 4 + 2], x);
    boxes[cell * 4 + 3] = Math.max(boxes[cell * 4 + 3], y);
  };
  for (const wall of grid.walls) {
    if (wall.radius > 0) {
      spanFrom[wall.a] = wall.from;
      spanTo[wall.a] = wall.to;
    }
    for (const cell of [wall.a, wall.b]) {
      if (cell < 0) continue;
      stretch(cell, wall.x1, wall.y1);
      stretch(cell, wall.x2, wall.y2);
      // An arc bulges past its ends.
      for (let k = 1; wall.radius > 0 && k < 4; k++) {
        const a = wall.from + ((wall.to - wall.from) * k) / 4;
        stretch(cell, wall.radius * Math.cos(a), wall.radius * Math.sin(a));
      }
    }
  }
}
