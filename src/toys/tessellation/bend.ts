import { TAU, clamp, damp, wrap, type Pointer, type Rng } from '@sdk';
import { canvasX, canvasY, sheetX, sheetY, type Look, type Sheet, type View } from './sheet';

/*
 * One tile, and a plane of copies of it. Every side of the tile is a bent wire,
 * and the same wire is a side of the tile next door, so however a wire is bent
 * the tiles still fit. Pull one and they all change together.
 *
 * A wire does not belong to a tile. It belongs to an edge of the grid the tiles
 * stand on, and it is kept in the edge's own frame: the edge runs from 0, 0 to
 * 1, 0, and a point of the wire is so far along it and so far to one side. Which
 * end an edge starts from, and which edges share a wire, is fixed by the way the
 * copies of the tile are laid: slid, or turned about a corner. Anything that
 * keeps to those two rules is a tessellation, and nothing else has to be checked.
 */

/** Places along a wire that can be pulled, between its two corners. */
export const NODES = 6;

/** How far a node can be pulled along its edge and away from it, in edge lengths. */
const ALONG = 0.4;
const AWAY = 0.7;
/** How fast the wires go to a new pattern, and how slowly they wander with nobody there. */
const QUICK = 4;
const SLOW = 0.7;
/** Seconds between one shape and the next while it wanders. */
const WANDER = 4.5;
/** How fast the right button irons a wire flat. */
const IRON = 6;
/** How far sideways a wire is thrown by a new pattern, beside how far out. */
const SIDEWAYS = 0.35;
/** A tile reaches this far from where it is placed, bent as far as it goes, in sheet units. */
const REACH = 2.4;
/** Handles show this near the hand, in sheet units, and are this big in CSS pixels. */
const NEAR = 1.15;
const HANDLE = 3.2;
const HELD = 6.5;

export type BendShape = 'squares' | 'pinwheels' | 'triangles' | 'hexagons' | 'trefoils';

/** One side of the tile: which wire it is, and whether the tile's outline runs the way the wire does. */
interface Side {
  wire: number;
  forward: boolean;
}

/** Where a copy of the tile goes: turned about its own 0, 0, then moved. */
export interface Placement {
  x: number;
  y: number;
  turn: number;
  colour: number;
}

export interface Shape {
  readonly corners: readonly (readonly [number, number])[];
  readonly sides: readonly Side[];
  /** How many wires there are to bend. */
  readonly wires: number;
  /**
   * Every edge is turned onto itself by a half turn about its middle, so a wire
   * has to look the same from both ends.
   */
  readonly halfTurn: boolean;
  /** The grid the tiles stand on: the tiles of i, j are near i * a + j * b. */
  readonly a: readonly [number, number];
  readonly b: readonly [number, number];
  /** Tiles to each point of that grid. */
  readonly per: number;
  /** The angle of one turn, and how many there are before it comes round. */
  readonly angle: number;
  readonly turns: number;
  /** How far out a new pattern throws a wire, in edge lengths. */
  readonly swell: number;
  /** Where tile n of grid point i, j goes. */
  put(i: number, j: number, n: number, at: Placement): void;
}

const along = (wire: number): Side => ({ wire, forward: true });
const back = (wire: number): Side => ({ wire, forward: false });

const ROW = Math.sqrt(3) / 2;
const HEX_SIDE = 1 / Math.sqrt(3);
const SQUARE = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
] as const;
const HEXAGON = [0, 1, 2, 3, 4, 5].map(
  (k) =>
    [
      HEX_SIDE * Math.cos(TAU / 12 + (k * TAU) / 6),
      HEX_SIDE * Math.sin(TAU / 12 + (k * TAU) / 6),
    ] as const,
);

export const SHAPES: Readonly<Record<BendShape, Shape>> = {
  // Slid: the top is the bottom moved up, and the left side is the right moved over.
  squares: {
    corners: SQUARE,
    sides: [along(0), along(1), back(0), back(1)],
    wires: 2,
    halfTurn: false,
    a: [1, 0],
    b: [0, 1],
    per: 1,
    angle: 0,
    turns: 1,
    swell: 0.2,
    put(i, j, _n, at) {
      at.x = i;
      at.y = j;
      at.turn = 0;
      at.colour = (i + j) & 1 ? 2 : 0;
    },
  },
  // Turned a quarter about two opposite corners. An edge starts from whichever of
  // its ends is such a corner, and there are two kinds of corner, so two wires.
  pinwheels: {
    corners: SQUARE,
    sides: [along(0), back(1), along(1), back(0)],
    wires: 2,
    halfTurn: false,
    a: [1, 0],
    b: [0, 1],
    per: 1,
    angle: TAU / 4,
    turns: 4,
    swell: 0.22,
    put(i, j, _n, at) {
      // The corner it turns about is the one with both numbers even.
      const right = i & 1;
      const down = j & 1;
      at.x = i + right;
      at.y = j + down;
      at.turn = right ? (down ? 2 : 1) : down ? 3 : 0;
      at.colour = at.turn;
    },
  },
  // Turned a half about the middle of each side, which is all a triangle can do.
  triangles: {
    corners: [
      [0, 0],
      [1, 0],
      [0.5, ROW],
    ],
    sides: [along(0), along(2), back(1)],
    wires: 3,
    halfTurn: true,
    a: [1, 0],
    b: [0.5, ROW],
    per: 2,
    angle: TAU / 2,
    turns: 2,
    swell: 0.13,
    put(i, j, n, at) {
      at.x = i + n + (j + n) / 2;
      at.y = (j + n) * ROW;
      at.turn = n;
      at.colour = n * 2 + ((i + j) & 1);
    },
  },
  // Slid, as the squares are: each side is the one across from it.
  hexagons: {
    corners: HEXAGON,
    sides: [along(0), along(1), along(2), back(0), back(1), back(2)],
    wires: 3,
    halfTurn: false,
    a: [1, 0],
    b: [0.5, ROW],
    per: 1,
    angle: 0,
    turns: 1,
    swell: 0.24,
    put(i, j, _n, at) {
      at.x = i + j / 2;
      at.y = j * ROW;
      at.turn = 0;
      at.colour = wrap(i - j, 3);
    },
  },
  // Turned a third about every other corner. Those corners come in three kinds,
  // one of each to a tile, and an edge starts from the one it touches.
  trefoils: {
    corners: HEXAGON,
    sides: [along(0), back(2), along(2), back(1), along(1), back(0)],
    wires: 3,
    halfTurn: false,
    a: [1, 0],
    b: [0.5, ROW],
    per: 1,
    angle: TAU / 3,
    turns: 3,
    swell: 0.24,
    put(i, j, _n, at) {
      at.x = i + j / 2;
      at.y = j * ROW;
      at.turn = wrap(i - j, 3);
      at.colour = at.turn;
    },
  },
};

/** Points round a tile: each corner, then the nodes of the side that leaves it. */
export const outlinePoints = (shape: Shape): number => shape.sides.length * (NODES + 1);

/**
 * The outline of the tile as it lies at 0, 0, unturned: x and y for each point,
 * going round. `wires` holds two numbers for each node of each wire, how far it
 * has been pulled along its edge and away from it.
 */
export function outline(shape: Shape, wires: Float32Array, out: Float64Array): void {
  const count = shape.sides.length;
  let p = 0;
  for (let s = 0; s < count; s++) {
    const side = shape.sides[s];
    const from = shape.corners[s];
    const to = shape.corners[(s + 1) % count];
    // The wire's own start, which is the far corner when the outline runs against it.
    const start = side.forward ? from : to;
    const end = side.forward ? to : from;
    const ex = end[0] - start[0];
    const ey = end[1] - start[1];
    out[p++] = from[0];
    out[p++] = from[1];
    for (let step = 0; step < NODES; step++) {
      const node = side.forward ? step : NODES - 1 - step;
      const at = (side.wire * NODES + node) * 2;
      const u = (node + 1) / (NODES + 1) + wires[at];
      const v = wires[at + 1];
      out[p++] = start[0] + u * ex - v * ey;
      out[p++] = start[1] + u * ey + v * ex;
    }
  }
}

/**
 * Bend every wire into something new: a few slow waves, so that it has no
 * corners of its own. Where a wire has to look the same from both ends, only the
 * waves that do are used.
 */
export function scatter(shape: Shape, rng: Rng, wires: Float32Array): void {
  const either = (): number => (rng.next() < 0.5 ? -1 : 1);
  for (let wire = 0; wire < shape.wires; wire++) {
    const one = shape.halfTurn ? 0 : rng.range(-1, 1);
    const two = either() * rng.range(0.5, 1);
    const three = shape.halfTurn ? 0 : rng.range(-0.5, 0.5);
    const four = shape.halfTurn ? rng.range(-0.6, 0.6) : 0;
    const side = rng.range(-1, 1);
    for (let node = 0; node < NODES; node++) {
      const u = (node + 1) / (NODES + 1);
      const at = (wire * NODES + node) * 2;
      wires[at] = shape.swell * SIDEWAYS * side * Math.sin(TAU * u);
      wires[at + 1] =
        shape.swell *
        (one * Math.sin(Math.PI * u) +
          two * Math.sin(TAU * u) +
          three * Math.sin(3 * Math.PI * u) +
          four * Math.sin(2 * TAU * u));
    }
  }
}

export interface BendSheet extends Sheet {
  /** How far every node of every wire has been pulled. For the tests. */
  readonly wires: Float32Array;
}

export function createBend(rng: Rng, kind: BendShape): BendSheet {
  const shape = SHAPES[kind];
  const sides = shape.sides.length;
  const points = outlinePoints(shape);

  /** Where the wires are, and where they are going. */
  const wires = new Float32Array(shape.wires * NODES * 2);
  const aim = new Float32Array(wires.length);
  const local = new Float64Array(points * 2);
  // Which node of which wire a point of the outline is. A corner is no node.
  const nodeOf = new Int8Array(points).fill(-1);
  const wireOf = new Int8Array(points);
  const sideOf = new Int8Array(points);
  // The way each side's wire runs, for turning a pull into the wire's own frame.
  const runX = new Float64Array(sides);
  const runY = new Float64Array(sides);
  for (let s = 0; s < sides; s++) {
    const side = shape.sides[s];
    const from = shape.corners[s];
    const to = shape.corners[(s + 1) % sides];
    runX[s] = (to[0] - from[0]) * (side.forward ? 1 : -1);
    runY[s] = (to[1] - from[1]) * (side.forward ? 1 : -1);
    for (let step = 0; step < NODES; step++) {
      const p = s * (NODES + 1) + 1 + step;
      nodeOf[p] = side.forward ? step : NODES - 1 - step;
      wireOf[p] = side.wire;
      sideOf[p] = s;
    }
  }
  const cos = new Float64Array(shape.turns);
  const sin = new Float64Array(shape.turns);
  for (let turn = 0; turn < shape.turns; turn++) {
    cos[turn] = Math.cos(turn * shape.angle);
    sin[turn] = Math.sin(turn * shape.angle);
  }

  // The tiles on the canvas, laid out again whenever the view changes.
  let tileX = new Float32Array(0);
  let tileY = new Float32Array(0);
  let tileTurn = new Uint8Array(0);
  let tileColour = new Uint8Array(0);
  let tiles = 0;
  let laidWidth = 0;
  let laidHeight = 0;
  let laidUnit = 0;
  const place: Placement = { x: 0, y: 0, turn: 0, colour: 0 };

  let path: Path2D | null = null;
  let stale = true;

  /** Nobody has touched it since it opened, or since a new pattern. */
  let alone = true;
  let clock = 0;
  let rate = SLOW;

  /** The node the hand is nearest to, and the one it has hold of. */
  const near = { any: false, wire: 0, node: 0, runX: 0, runY: 0, x: 0, y: 0 };
  // Where the node and the hand were when it took hold, in the wire's frame and
  // in sheet units.
  const held = { on: false, wire: 0, node: 0, runX: 0, runY: 0, u: 0, v: 0, x: 0, y: 0 };
  let handX = 0;
  let handY = 0;
  let handShown = false;

  scatter(shape, rng, wires);
  scatter(shape, rng, aim);
  outline(shape, wires, local);

  const layout = (view: View): void => {
    if (view.width === laidWidth && view.height === laidHeight && view.unit === laidUnit) return;
    laidWidth = view.width;
    laidHeight = view.height;
    laidUnit = view.unit;
    const halfX = view.width / 2 / view.unit + REACH;
    const halfY = view.height / 2 / view.unit + REACH;
    // The grid numbers of the four corners of the view bound all those inside it.
    const [ax, ay] = shape.a;
    const [bx, by] = shape.b;
    const det = ax * by - ay * bx;
    let minI = Infinity;
    let maxI = -Infinity;
    let minJ = Infinity;
    let maxJ = -Infinity;
    for (let corner = 0; corner < 4; corner++) {
      const x = corner & 1 ? halfX : -halfX;
      const y = corner & 2 ? halfY : -halfY;
      const i = (x * by - y * bx) / det;
      const j = (y * ax - x * ay) / det;
      minI = Math.min(minI, i);
      maxI = Math.max(maxI, i);
      minJ = Math.min(minJ, j);
      maxJ = Math.max(maxJ, j);
    }
    minI = Math.floor(minI) - 1;
    maxI = Math.ceil(maxI) + 1;
    minJ = Math.floor(minJ) - 1;
    maxJ = Math.ceil(maxJ) + 1;
    const most = (maxI - minI + 1) * (maxJ - minJ + 1) * shape.per;
    if (most > tileX.length) {
      tileX = new Float32Array(most);
      tileY = new Float32Array(most);
      tileTurn = new Uint8Array(most);
      tileColour = new Uint8Array(most);
    }
    tiles = 0;
    for (let j = minJ; j <= maxJ; j++) {
      for (let i = minI; i <= maxI; i++) {
        for (let n = 0; n < shape.per; n++) {
          shape.put(i, j, n, place);
          if (Math.abs(place.x) > halfX || Math.abs(place.y) > halfY) continue;
          tileX[tiles] = place.x;
          tileY[tiles] = place.y;
          tileTurn[tiles] = place.turn;
          tileColour[tiles] = place.colour;
          tiles++;
        }
      }
    }
  };

  /**
   * The node nearest a place on the sheet, into `near`. With a canvas, the nodes
   * round about are drawn as well, which is the same walk over the same tiles.
   */
  const scan = (x: number, y: number, c: CanvasRenderingContext2D | null, view: View): void => {
    near.any = false;
    let best = Infinity;
    for (let t = 0; t < tiles; t++) {
      const ox = tileX[t];
      const oy = tileY[t];
      if ((ox - x) * (ox - x) + (oy - y) * (oy - y) > REACH * REACH) continue;
      const co = cos[tileTurn[t]];
      const si = sin[tileTurn[t]];
      for (let p = 0; p < points; p++) {
        if (nodeOf[p] < 0) continue;
        const lx = local[p * 2];
        const ly = local[p * 2 + 1];
        const wx = ox + lx * co - ly * si;
        const wy = oy + lx * si + ly * co;
        const d = (wx - x) * (wx - x) + (wy - y) * (wy - y);
        if (c && d < NEAR * NEAR) {
          c.globalAlpha = 0.85 * (1 - Math.sqrt(d) / NEAR);
          c.beginPath();
          c.arc(canvasX(view, wx), canvasY(view, wy), HANDLE * view.dpr, 0, TAU);
          c.fill();
          c.stroke();
        }
        if (d >= best) continue;
        best = d;
        const s = sideOf[p];
        near.any = true;
        near.wire = wireOf[p];
        near.node = nodeOf[p];
        near.runX = runX[s] * co - runY[s] * si;
        near.runY = runX[s] * si + runY[s] * co;
        near.x = wx;
        near.y = wy;
      }
    }
  };

  /** Put one node, as near as it can go, and the node that a half turn makes of it. */
  const pull = (wire: number, node: number, u: number, v: number): void => {
    const at = (wire * NODES + node) * 2;
    wires[at] = aim[at] = clamp(u, -ALONG, ALONG);
    wires[at + 1] = aim[at + 1] = clamp(v, -AWAY, AWAY);
    if (!shape.halfTurn) return;
    const twin = (wire * NODES + (NODES - 1 - node)) * 2;
    wires[twin] = aim[twin] = -wires[at];
    wires[twin + 1] = aim[twin + 1] = -wires[at + 1];
  };

  const touched = (): void => {
    if (!alone) return;
    alone = false;
    // It stops where it is, not where it was on its way to.
    aim.set(wires);
  };

  return {
    wires,

    update(dt, pointer: Pointer, view) {
      layout(view);
      const stroke = pointer.stroke;

      if (pointer.pressed) {
        touched();
        scan(sheetX(view, pointer.pressX), sheetY(view, pointer.pressY), null, view);
        held.on = near.any;
        held.wire = near.wire;
        held.node = near.node;
        held.runX = near.runX;
        held.runY = near.runY;
        const at = (near.wire * NODES + near.node) * 2;
        held.u = wires[at];
        held.v = wires[at + 1];
        held.x = sheetX(view, pointer.pressX);
        held.y = sheetY(view, pointer.pressY);
      }
      // The last of a pull comes on the tick the button is found to be up.
      if (held.on && stroke.active && stroke.primary) {
        // Measured from where it was taken hold of, never added up tick by tick:
        // what a limit cuts off a sum is lost, and the node would not come back
        // with the hand.
        const dx = sheetX(view, stroke.toX) - held.x;
        const dy = sheetY(view, stroke.toY) - held.y;
        const length = held.runX * held.runX + held.runY * held.runY;
        pull(
          held.wire,
          held.node,
          held.u + (dx * held.runX + dy * held.runY) / length,
          held.v + (dy * held.runX - dx * held.runY) / length,
        );
        stale = true;
      }
      if (!pointer.primary) held.on = false;

      const reach = stroke.active;
      handX = sheetX(view, reach ? stroke.toX : pointer.x);
      handY = sheetY(view, reach ? stroke.toY : pointer.y);
      handShown = pointer.inside || pointer.down;

      // A right click shorter than a tick is in the stroke and nowhere else.
      if (pointer.secondary || (stroke.active && stroke.secondary)) {
        touched();
        scan(handX, handY, null, view);
        if (near.any) {
          const first = near.wire * NODES * 2;
          for (let at = first; at < first + NODES * 2; at++) {
            aim[at] = damp(aim[at], 0, IRON, dt);
            wires[at] = damp(wires[at], 0, IRON, dt);
          }
          stale = true;
        }
      }

      if (alone) {
        clock += dt;
        if (clock >= WANDER) {
          clock = 0;
          rate = SLOW;
          scatter(shape, rng, aim);
        }
      }
      for (let at = 0; at < wires.length; at++) {
        if (wires[at] === aim[at]) continue;
        const next = damp(wires[at], aim[at], rate, dt);
        wires[at] = Math.abs(next - aim[at]) < 1e-4 ? aim[at] : next;
        stale = true;
      }
      if (stale) outline(shape, wires, local);
    },

    draw(c, view, look: Look, clean) {
      layout(view);
      if (stale || !path) {
        // One small object on a frame the wires moved, in place of some forty
        // curves for every tile on every frame.
        path = new Path2D();
        path.moveTo(local[0], local[1]);
        for (let s = 0; s < sides; s++) {
          const first = s * (NODES + 1);
          for (let step = 0; step <= NODES; step++) {
            // A smooth line through the nodes of one side, and a corner where sides meet.
            const p1 = first + step;
            const p0 = step > 0 ? p1 - 1 : p1;
            const p2 = (p1 + 1) % points;
            const p3 = step < NODES ? (p1 + 2) % points : p2;
            const x1 = local[p1 * 2];
            const y1 = local[p1 * 2 + 1];
            const x2 = local[p2 * 2];
            const y2 = local[p2 * 2 + 1];
            path.bezierCurveTo(
              x1 + (x2 - local[p0 * 2]) / 6,
              y1 + (y2 - local[p0 * 2 + 1]) / 6,
              x2 - (local[p3 * 2] - x1) / 6,
              y2 - (local[p3 * 2 + 1] - y1) / 6,
              x2,
              y2,
            );
          }
        }
        path.closePath();
        stale = false;
      }

      c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalAlpha = 1;
      c.fillStyle = look.line;
      c.fillRect(0, 0, view.width, view.height);

      const unit = view.unit;
      const midX = view.width / 2;
      const midY = view.height / 2;
      const lined = view.lines > 0;
      c.lineJoin = 'round';
      // With no lines a tile is still stroked, in its own colour, or the canvas
      // shows through between two fills as a hair.
      c.lineWidth = (lined ? view.lines : 1) / unit;
      c.strokeStyle = look.line;
      // A tile drawn later covers half of its neighbour's line and then draws the
      // whole of it again, so one pass leaves every line whole.
      for (let colour = 0; colour < look.tiles.length; colour++) {
        c.fillStyle = look.tiles[colour];
        if (!lined) c.strokeStyle = look.tiles[colour];
        for (let t = 0; t < tiles; t++) {
          if (tileColour[t] !== colour) continue;
          const co = cos[tileTurn[t]] * unit;
          const si = sin[tileTurn[t]] * unit;
          c.setTransform(co, si, -si, co, midX + tileX[t] * unit, midY + tileY[t] * unit);
          c.fill(path);
          c.stroke(path);
        }
      }
      c.setTransform(1, 0, 0, 1, 0, 0);

      if (clean || !handShown) return;
      // White with a dark rim, to show on the palest tile and on the darkest.
      c.fillStyle = '#ffffff';
      c.strokeStyle = look.line;
      c.lineWidth = 1.5 * view.dpr;
      scan(handX, handY, c, view);
      c.globalAlpha = 1;
      if (!near.any) return;
      c.beginPath();
      c.arc(canvasX(view, near.x), canvasY(view, near.y), HELD * view.dpr, 0, TAU);
      c.fill();
      c.lineWidth = 2 * view.dpr;
      c.strokeStyle = look.line;
      c.stroke();
    },

    fresh() {
      // What was held belongs to the old pattern.
      held.on = false;
      alone = true;
      clock = 0;
      rate = QUICK;
      scatter(shape, rng, aim);
    },
  };
}
