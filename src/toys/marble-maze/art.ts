import { TAU, traceWall, type Rng } from '@sdk';
import { HALF_WALL, RADIUS, type Board, type Marble } from './marbles';

/** How high the walls stand, in corridors. */
export const WALL_HEIGHT = 0.36;

export type Wood = 'walnut' | 'oak' | 'slate';

interface Colours {
  floor: string;
  grain: string;
  sheen: string;
  top: string;
  edge: string;
  side: string;
  frame: string;
  frameSide: string;
}

const WOODS: Record<Wood, Colours> = {
  walnut: {
    floor: '#4a2d1b',
    grain: '30, 14, 4',
    sheen: '214, 152, 96',
    top: '#b8844f',
    edge: '#e8bd85',
    side: '#4f2e17',
    frame: '#693e22',
    frameSide: '#2c180b',
  },
  oak: {
    floor: '#8d683f',
    grain: '74, 46, 20',
    sheen: '240, 204, 146',
    top: '#dbb67c',
    edge: '#fae0ae',
    side: '#6f4a26',
    frame: '#9c6f40',
    frameSide: '#4a3018',
  },
  slate: {
    floor: '#2a3035',
    grain: '6, 9, 12',
    sheen: '140, 160, 172',
    top: '#c4a67c',
    edge: '#ecd5ac',
    side: '#5d472d',
    frame: '#46301f',
    frameSide: '#1e130b',
  },
};

/** One line of grain, which repeats across the tile. */
interface Streak {
  y: number;
  wave: number;
  turns: number;
  phase: number;
  width: number;
  alpha: number;
  light: boolean;
}

const TILE = 512;
/** Fixed places on a marble, as directions from its middle, that show it rolling. */
const SPECKLES: readonly (readonly [number, number, number, number])[] = [
  [0.27, 0.45, -0.85, 0.11],
  [-0.71, 0.24, -0.66, 0.07],
  [0.62, -0.69, 0.37, 0.09],
  [-0.3, -0.55, 0.78, 0.12],
  [-0.12, 0.98, 0.15, 0.08],
  [0.86, 0.2, -0.47, 0.06],
];
const BAND = 32;

/** Where the board lies, in device pixels. */
export interface Frame {
  /** One corridor. */
  cell: number;
  /** The top left of the floor. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** How wide the wooden frame is. */
  rim: number;
}

function layer(): { canvas: HTMLCanvasElement; c: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  const c = canvas.getContext('2d');
  if (!c) throw new Error('Marble Maze: could not create a 2D buffer.');
  return { canvas, c };
}

function sized(target: ReturnType<typeof layer>, width: number, height: number): void {
  // Assigning the width also clears the canvas.
  target.canvas.width = Math.max(1, Math.ceil(width));
  target.canvas.height = Math.max(1, Math.ceil(height));
}

/** A soft round sprite from gradient stops. */
function soft(size: number, stops: readonly (readonly [number, string])[]): HTMLCanvasElement {
  const { canvas, c } = layer();
  canvas.width = size;
  canvas.height = size;
  const fill = c.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [at, colour] of stops) fill.addColorStop(at, colour);
  c.fillStyle = fill;
  c.fillRect(0, 0, size, size);
  return canvas;
}

export function createArt(rng: Rng) {
  const base = layer();
  const shade = layer();
  const sides = layer();
  const tops = layer();
  const rim = layer();
  const body = layer();
  const gleam = layer();
  const grain = layer();

  const streaks: Streak[] = Array.from({ length: 420 }, () => ({
    y: rng.range(0, TILE),
    wave: rng.range(0.5, 7) * (rng.next() < 0.1 ? 3 : 1),
    turns: rng.int(1, 4),
    phase: rng.range(0, TAU),
    width: rng.range(0.5, 2.6) * (rng.next() < 0.06 ? 4 : 1),
    alpha: rng.range(0.07, 0.3),
    light: rng.next() < 0.3,
  }));

  let colours = WOODS.walnut;
  /** How far the wall layers reach past the floor. */
  let pad = 0;

  const shadow = soft(96, [
    [0, 'rgba(0, 0, 0, 0.85)'],
    [0.45, 'rgba(0, 0, 0, 0.55)'],
    [1, 'rgba(0, 0, 0, 0)'],
  ]);
  const lamp = soft(256, [
    [0, 'rgba(255, 214, 150, 0.16)'],
    [0.28, 'rgba(255, 196, 120, 0.04)'],
    [0.55, 'rgba(20, 8, 0, 0.14)'],
    [1, 'rgba(12, 5, 0, 0.55)'],
  ]);

  const paintGrain = (): void => {
    sized(grain, TILE, TILE);
    const c = grain.c;
    for (const s of streaks) {
      c.strokeStyle = `rgba(${s.light ? colours.sheen : colours.grain}, ${s.alpha})`;
      c.lineWidth = s.width;
      // Drawn again above and below, so the tile has no seam.
      for (let shift = -TILE; shift <= TILE; shift += TILE) {
        c.beginPath();
        for (let x = 0; x <= TILE; x += 16) {
          const y = s.y + shift + s.wave * Math.sin((TAU * s.turns * x) / TILE + s.phase);
          if (x === 0) c.moveTo(x, y);
          else c.lineTo(x, y);
        }
        c.stroke();
      }
    }
  };

  /** Lay the grain over what has been painted so far, and nowhere else. */
  const veneer = (c: CanvasRenderingContext2D, alpha: number): void => {
    const pattern = c.createPattern(grain.canvas, 'repeat');
    if (!pattern) return;
    c.save();
    c.globalCompositeOperation = 'source-atop';
    c.globalAlpha = alpha;
    c.fillStyle = pattern;
    c.fillRect(0, 0, c.canvas.width, c.canvas.height);
    c.restore();
  };

  /** Everything that only changes with the window or the wood. */
  const paintBase = (frame: Frame, width: number, height: number, dpr: number): void => {
    const { x, y, width: w, height: h, rim: f, cell } = frame;
    sized(base, width, height);
    let c = base.c;
    c.fillStyle = '#0f0b09';
    c.fillRect(0, 0, width, height);
    const glow = c.createRadialGradient(x, y, 0, x + w / 2, y + h / 2, Math.hypot(w, h));
    glow.addColorStop(0, 'rgba(120, 78, 44, 0.22)');
    glow.addColorStop(1, 'rgba(120, 78, 44, 0)');
    c.fillStyle = glow;
    c.fillRect(0, 0, width, height);

    // The box casts its shadow on the desk, away from the lamp.
    c.save();
    c.shadowColor = 'rgba(0, 0, 0, 0.75)';
    c.shadowBlur = 34 * dpr;
    c.shadowOffsetX = 8 * dpr;
    c.shadowOffsetY = 14 * dpr;
    c.fillStyle = colours.frameSide;
    c.beginPath();
    c.roundRect(x - f, y - f, w + 2 * f, h + 2 * f, f * 0.7);
    c.fill();
    c.restore();

    // The floor is painted apart, so the grain stays on it.
    sized(shade, w, h);
    c = shade.c;
    c.fillStyle = colours.floor;
    c.fillRect(0, 0, w, h);
    veneer(c, 0.9);
    base.c.drawImage(shade.canvas, x, y);

    // The frame: a ring whose inner edge is the face of the outer walls.
    const inset = HALF_WALL * cell;
    const outer = w + 2 * f;
    const tall = h + 2 * f;
    sized(rim, outer, tall);
    c = rim.c;
    const hole = (grow: number): void => {
      c.rect(f + inset - grow, f + inset - grow, w - 2 * (inset - grow), h - 2 * (inset - grow));
    };
    c.fillStyle = colours.frame;
    c.beginPath();
    c.roundRect(0, 0, outer, tall, f * 0.7);
    hole(0);
    c.fill('evenodd');
    veneer(c, 0.85);
    const bevel = c.createLinearGradient(0, 0, outer * 0.6, tall);
    bevel.addColorStop(0, 'rgba(255, 228, 184, 0.28)');
    bevel.addColorStop(0.5, 'rgba(255, 228, 184, 0.02)');
    bevel.addColorStop(1, 'rgba(0, 0, 0, 0.3)');
    c.save();
    c.globalCompositeOperation = 'source-atop';
    c.fillStyle = bevel;
    c.fillRect(0, 0, outer, tall);
    c.restore();
    const line = Math.max(1, 1.2 * dpr);
    c.lineWidth = line;
    c.strokeStyle = 'rgba(255, 226, 180, 0.4)';
    c.beginPath();
    c.roundRect(line, line, outer - 2 * line, tall - 2 * line, f * 0.62);
    c.stroke();
    c.strokeStyle = colours.edge;
    c.globalAlpha = 0.45;
    c.beginPath();
    hole(line / 2);
    c.stroke();
    c.globalAlpha = 1;

    // A brass screw in each corner.
    const screw = f * 0.17;
    for (let i = 0; i < 4; i++) {
      const sx = i % 2 === 0 ? f * 0.52 : outer - f * 0.52;
      const sy = i < 2 ? f * 0.52 : tall - f * 0.52;
      const metal = c.createRadialGradient(sx - screw * 0.4, sy - screw * 0.4, 0, sx, sy, screw);
      metal.addColorStop(0, '#ffe9b0');
      metal.addColorStop(0.5, '#b98a3c');
      metal.addColorStop(1, '#3d2708');
      c.fillStyle = metal;
      c.beginPath();
      c.arc(sx, sy, screw, 0, TAU);
      c.fill();
      c.strokeStyle = 'rgba(40, 24, 6, 0.8)';
      c.beginPath();
      c.moveTo(sx - screw * 0.6, sy + screw * 0.4);
      c.lineTo(sx + screw * 0.6, sy - screw * 0.4);
      c.stroke();
    }
  };

  /** The walls of this maze, as their sides, their tops and the shadow they cast. */
  const paintWalls = (board: Board, frame: Frame): void => {
    const { cell, width: w, height: h } = frame;
    pad = Math.ceil(cell * 0.7);
    const thick = 2 * HALF_WALL * cell;
    const path = new Path2D();
    board.grid.walls.forEach((wall, i) => {
      if (wall.b >= 0 && !board.open[i]) traceWall(path, wall);
    });
    const place = new Path2D();
    place.addPath(path, {
      a: cell,
      d: cell,
      e: pad + w / 2,
      f: pad + h / 2,
    });

    const stroke = (
      c: CanvasRenderingContext2D,
      colour: string,
      width: number,
      shift: number,
    ): void => {
      c.save();
      c.translate(shift, shift);
      c.lineCap = 'round';
      c.lineJoin = 'round';
      c.strokeStyle = colour;
      c.lineWidth = width;
      c.stroke(place);
      c.restore();
    };

    sized(sides, w + 2 * pad, h + 2 * pad);
    stroke(sides.c, colours.side, thick, 0);
    veneer(sides.c, 0.5);

    sized(tops, w + 2 * pad, h + 2 * pad);
    const c = tops.c;
    const bevel = Math.max(1, thick * 0.11);
    stroke(c, colours.side, thick, 0);
    stroke(c, colours.edge, thick - bevel, -bevel * 0.4);
    stroke(c, colours.top, thick - 2 * bevel, bevel * 0.15);
    veneer(c, 0.45);

    // The shadow: the walls and the frame's inner edge, blurred. They are drawn
    // far off the canvas, so that only what they cast lands on it.
    sized(shade, w + 2 * pad, h + 2 * pad);
    const s = shade.c;
    const away = shade.canvas.width + pad * 4;
    s.save();
    s.shadowColor = 'rgba(0, 0, 0, 0.7)';
    s.shadowBlur = cell * 0.22;
    s.shadowOffsetX = away;
    s.translate(-away, 0);
    s.lineCap = 'round';
    s.strokeStyle = '#000';
    s.lineWidth = thick * 1.25;
    s.stroke(place);
    s.strokeRect(pad, pad, w, h);
    s.restore();
  };

  const paintMarble = (cell: number): void => {
    const r = RADIUS * cell;
    const size = Math.ceil(2 * r) + 4;
    sized(body, size, size);
    let c = body.c;
    c.translate(size / 2, size / 2);
    const metal = c.createRadialGradient(-0.28 * r, -0.34 * r, 0, -0.1 * r, -0.12 * r, 1.25 * r);
    metal.addColorStop(0, '#eef1f4');
    metal.addColorStop(0.28, '#b9c0c8');
    metal.addColorStop(0.62, '#636a73');
    metal.addColorStop(1, '#15181d');
    c.fillStyle = metal;
    c.beginPath();
    c.arc(0, 0, r, 0, TAU);
    c.fill();

    // What lies on top whichever way the marble has rolled: the lamp, the warm
    // wood reflected low on the far side, and the dark rim.
    sized(gleam, size, size);
    c = gleam.c;
    c.translate(size / 2, size / 2);
    c.lineCap = 'round';
    c.strokeStyle = 'rgba(232, 170, 108, 0.5)';
    c.lineWidth = r * 0.12;
    c.beginPath();
    c.arc(0, 0, r * 0.78, 0.04 * Math.PI, 0.46 * Math.PI);
    c.stroke();
    const spot = c.createRadialGradient(-0.38 * r, -0.42 * r, 0, -0.38 * r, -0.42 * r, 0.42 * r);
    spot.addColorStop(0, 'rgba(255, 252, 244, 1)');
    spot.addColorStop(0.3, 'rgba(255, 244, 222, 0.75)');
    spot.addColorStop(1, 'rgba(255, 236, 200, 0)');
    c.fillStyle = spot;
    c.beginPath();
    c.arc(0, 0, r, 0, TAU);
    c.fill();
    const edge = c.createRadialGradient(0, 0, r * 0.68, 0, 0, r);
    edge.addColorStop(0, 'rgba(6, 8, 12, 0)');
    edge.addColorStop(1, 'rgba(6, 8, 12, 0.7)');
    c.fillStyle = edge;
    c.beginPath();
    c.arc(0, 0, r, 0, TAU);
    c.fill();
  };

  /** A marble at (x, y), with its engraved band and speckles turned as it is. */
  const drawMarble = (
    c: CanvasRenderingContext2D,
    m: Marble,
    x: number,
    y: number,
    r: number,
    scale: number,
  ): void => {
    const size = body.canvas.width * scale;
    c.drawImage(body.canvas, x - size / 2, y - size / 2, size, size);
    const { qw, qx, qy, qz } = m;
    const xx = 1 - 2 * (qy * qy + qz * qz);
    const xy = 2 * (qx * qy - qw * qz);
    const xz = 2 * (qx * qz + qw * qy);
    const yx = 2 * (qx * qy + qw * qz);
    const yy = 1 - 2 * (qx * qx + qz * qz);
    const yz = 2 * (qy * qz - qw * qx);
    const zx = 2 * (qx * qz - qw * qy);
    const zy = 2 * (qy * qz + qw * qx);
    const zz = 1 - 2 * (qx * qx + qy * qy);
    const reach = r * scale * 0.97;

    // The band is a great circle, and only its near half shows: z is into the board.
    c.strokeStyle = 'rgba(30, 34, 42, 0.45)';
    c.lineWidth = Math.max(1, r * 0.09);
    c.lineCap = 'round';
    c.beginPath();
    let drawing = false;
    for (let i = 0; i <= BAND; i++) {
      const a = (TAU * i) / BAND;
      const u = Math.cos(a);
      const v = Math.sin(a);
      if (zx * u + zy * v > 0.05) {
        drawing = false;
        continue;
      }
      const px = x + (xx * u + xy * v) * reach;
      const py = y + (yx * u + yy * v) * reach;
      if (drawing) c.lineTo(px, py);
      else c.moveTo(px, py);
      drawing = true;
    }
    c.stroke();

    c.fillStyle = 'rgba(24, 27, 34, 0.5)';
    for (const [u, v, n, dot] of SPECKLES) {
      const depth = -(zx * u + zy * v + zz * n);
      if (depth <= 0.08) continue;
      const px = xx * u + xy * v + xz * n;
      const py = yx * u + yy * v + yz * n;
      // A dot near the edge is seen at a slant, so it thins along the radius.
      c.beginPath();
      c.ellipse(
        x + px * reach,
        y + py * reach,
        dot * reach * depth,
        dot * reach,
        Math.atan2(py, px),
        0,
        TAU,
      );
      c.fill();
    }
    c.drawImage(gleam.canvas, x - size / 2, y - size / 2, size, size);
  };

  return {
    base: base.canvas,
    shade: shade.canvas,
    sides: sides.canvas,
    tops: tops.canvas,
    rim: rim.canvas,
    shadow,
    lamp,
    get pad(): number {
      return pad;
    },
    setWood(wood: Wood): void {
      colours = WOODS[wood] ?? WOODS.walnut;
      paintGrain();
    },
    /** Paint the box, then the walls: the order matters, as they share a buffer. */
    paint(board: Board, frame: Frame, width: number, height: number, dpr: number): void {
      paintBase(frame, width, height, dpr);
      paintWalls(board, frame);
      paintMarble(frame.cell);
    },
    paintWalls,
    drawMarble,
  };
}
