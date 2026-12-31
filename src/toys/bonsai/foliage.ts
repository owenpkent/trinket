import type { Rng } from '@sdk';
import { SLOTS, type Tree } from './tree';

/**
 * The leaves on the tree, and whatever has come off it and is on its way down.
 * The tree knows where each leaf sits. This knows what season it is in, whether
 * it is out, and what becomes of it when it is plucked or its time comes.
 */

export const SEASONS = ['spring', 'summer', 'autumn', 'winter'] as const;
export type Season = (typeof SEASONS)[number];

export const seasonIndex = (season: string): number => {
  const at = (SEASONS as readonly string[]).indexOf(season);
  return at < 0 ? 1 : at;
};

/** How long a leaf is, in the tree's units. */
export const LEAF = 0.046;
/** Things in the air at once. Past this a leaf that comes off is simply gone. */
export const MAX_DRIFT = 1600;
/** A leaf's colour is its season times four, plus its tone. This one is a snowflake. */
export const SNOW = 16;

/** How much of the tree is in leaf in each season. A few dry ones hang on all winter. */
const COVER = [0.9, 1, 0.82, 0.04];
/** Seconds a tree takes to turn from one season to the next, leaf by leaf. */
const TURNING = 6;
/** Leaves let go of their own accord, each second, in spring and in autumn. */
const SHED = [0.8, 0, 1.6, 0];

/** The part of the picture things fall through, in the tree's units. */
export interface View {
  left: number;
  right: number;
  top: number;
  floor: number;
}

export interface Foliage {
  /** What is in the air. */
  readonly count: number;
  readonly x: Float32Array;
  readonly y: Float32Array;
  readonly angle: Float32Array;
  readonly size: Float32Array;
  readonly colour: Uint8Array;
  /** How much snow lies on the tree, 0 to 1. */
  readonly snow: number;
  step(dt: number, season: number, breeze: number, view: View): void;
  /** The whole tree in this season at once, with nothing in the air. */
  /** What kind of tree it is now: how much of it is in leaf, and how fast it sheds, by season. */
  kind(cover: readonly number[], shed: readonly number[]): void;
  settle(season: number): void;
  /** Take off every leaf within reach of a stroke, and send it the stroke's way. */
  pluck(fromX: number, fromY: number, toX: number, toY: number, reach: number): void;
}

/** How far a place is from a stroke. */
const from = (px: number, py: number, ax: number, ay: number, bx: number, by: number): number => {
  const dx = bx - ax;
  const dy = by - ay;
  const span = dx * dx + dy * dy;
  const along = span > 0 ? Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / span)) : 0;
  return Math.hypot(px - ax - dx * along, py - ay - dy * along);
};

export function createFoliage(tree: Tree, rng: Rng): Foliage {
  const x = new Float32Array(MAX_DRIFT);
  const y = new Float32Array(MAX_DRIFT);
  const vx = new Float32Array(MAX_DRIFT);
  const vy = new Float32Array(MAX_DRIFT);
  const angle = new Float32Array(MAX_DRIFT);
  const spin = new Float32Array(MAX_DRIFT);
  const size = new Float32Array(MAX_DRIFT);
  const sink = new Float32Array(MAX_DRIFT);
  const age = new Float32Array(MAX_DRIFT);
  const colour = new Uint8Array(MAX_DRIFT);
  let count = 0;

  let now = 1;
  let turned = 1;
  let snow = 0;
  let shed = 0;
  let flakes = 0;

  const { list, bx, by, loose, length, full } = tree;
  const { leafAt, leafTurn, leafSize, leafOut, leafWait, leafWhen, leafLuck, leafTone, leafKind } =
    tree;

  /** A leaf leaves the tree, and is in the air from where it was. */
  const drop = (k: number, pushX: number, pushY: number, kind = leafKind[k]): void => {
    leafOut[k] = 0;
    if (count >= MAX_DRIFT) return;
    const i = (k / SLOTS) | 0;
    const turn = tree.angle[i] + leafTurn[k];
    const long = LEAF * leafSize[k];
    const n = count++;
    x[n] = bx[i] + (tree.x[i] - bx[i]) * leafAt[k] + Math.cos(turn) * long * 0.5;
    y[n] = by[i] + (tree.y[i] - by[i]) * leafAt[k] + Math.sin(turn) * long * 0.5;
    vx[n] = pushX + rng.range(-0.06, 0.06);
    vy[n] = pushY + rng.range(-0.02, 0.06);
    angle[n] = turn;
    spin[n] = rng.range(-3, 3);
    size[n] = leafSize[k];
    // A petal comes down more slowly than a leaf.
    sink[n] = kind === 0 ? rng.range(0.2, 0.34) : rng.range(0.3, 0.52);
    age[n] = rng.range(0, 6);
    colour[n] = kind * 4 + leafTone[k];
  };

  let cover: readonly number[] = COVER;
  let shedding: readonly number[] = SHED;

  const settle = (season: number): void => {
    now = season;
    turned = 1;
    snow = season === 3 ? 1 : 0;
    shed = 0;
    flakes = 0;
    count = 0;
    for (let q = 0; q < tree.live; q++) {
      const i = list[q];
      const ready = length[i] >= full[i] * 0.6;
      for (let k = i * SLOTS; k < (i + 1) * SLOTS; k++) {
        if (leafSize[k] === 0) continue;
        leafKind[k] = season;
        leafWait[k] = 0;
        leafOut[k] = ready && leafLuck[k] < cover[season] ? 1 : 0;
      }
    }
  };

  const step = (dt: number, season: number, breeze: number, view: View): void => {
    if (season !== now) {
      now = season;
      turned = 0;
    }
    turned = Math.min(1, turned + dt / TURNING);
    snow += ((now === 3 ? turned : 0) - snow) * (1 - Math.exp(-0.7 * dt));

    for (let q = 0; q < tree.live; q++) {
      const i = list[q];
      // What has been cut off keeps the leaves it had, as they were.
      if (loose[i]) continue;
      const ready = length[i] >= full[i] * 0.6;
      for (let k = i * SLOTS; k < (i + 1) * SLOTS; k++) {
        if (leafSize[k] === 0) continue;
        if (leafKind[k] === 255) leafKind[k] = now;
        else if (leafKind[k] !== now && leafWhen[k] < turned) {
          // Its turn has come. If the new season has no place for it, it falls: turned
          // already where the tree is turning colour, and as it was where it goes bare.
          if (leafLuck[k] >= cover[now] && leafOut[k] > 0.3)
            drop(k, 0, 0, cover[now] > 0.5 ? now : leafKind[k]);
          leafKind[k] = now;
        }
        if (leafWait[k] > 0) {
          leafWait[k] -= dt;
          continue;
        }
        const wanted = ready && leafLuck[k] < cover[leafKind[k]] ? 1 : 0;
        if (leafOut[k] < wanted) leafOut[k] = Math.min(1, leafOut[k] + dt * 0.8);
        else if (leafOut[k] > wanted) leafOut[k] = Math.max(0, leafOut[k] - dt * 2);
      }
    }

    if (turned >= 1) shed += dt * shedding[now];
    while (shed >= 1) {
      shed -= 1;
      const k = list[rng.int(0, tree.live)] * SLOTS + rng.int(0, SLOTS);
      const i = (k / SLOTS) | 0;
      if (loose[i] || leafSize[k] === 0 || leafOut[k] < 0.8 || leafKind[k] !== now) continue;
      drop(k, breeze * 0.05, 0);
      leafWait[k] = rng.range(6, 14);
    }

    if (now === 3) flakes += dt * 9 * turned;
    while (flakes >= 1) {
      flakes -= 1;
      if (count >= MAX_DRIFT) continue;
      const n = count++;
      x[n] = rng.range(view.left, view.right);
      y[n] = view.top + 0.03;
      vx[n] = 0;
      vy[n] = 0;
      angle[n] = 0;
      spin[n] = 0;
      size[n] = rng.range(0.5, 1.1);
      sink[n] = rng.range(0.16, 0.3);
      age[n] = rng.range(0, 6);
      colour[n] = SNOW;
    }

    const settleIn = 1 - Math.exp(-3 * dt);
    for (let n = 0; n < count; n++) {
      age[n] += dt;
      const flutter = Math.sin(age[n] * 3.7);
      vx[n] += (breeze * 0.05 - vx[n]) * settleIn;
      // Snow that is still in the air when winter is over is soon gone.
      const melting = colour[n] === SNOW && now !== 3 ? 4 : 1;
      vy[n] += (-sink[n] * melting - vy[n]) * settleIn;
      x[n] += (vx[n] + flutter * (colour[n] === SNOW ? 0.04 : 0.13)) * dt;
      y[n] += vy[n] * dt;
      angle[n] += spin[n] * dt * (0.4 + 0.6 * Math.abs(flutter));
      if (y[n] < view.floor) {
        // The last one takes its place, so that the list has no holes.
        const last = --count;
        x[n] = x[last];
        y[n] = y[last];
        vx[n] = vx[last];
        vy[n] = vy[last];
        angle[n] = angle[last];
        spin[n] = spin[last];
        size[n] = size[last];
        sink[n] = sink[last];
        age[n] = age[last];
        colour[n] = colour[last];
        n--;
      }
    }
  };

  const pluck = (ax: number, ay: number, toX: number, toY: number, reach: number): void => {
    const far = Math.hypot(toX - ax, toY - ay) + 1e-6;
    const pushX = ((toX - ax) / far) * Math.min(0.5, far * 6);
    const pushY = ((toY - ay) / far) * Math.min(0.5, far * 6);
    for (let q = 0; q < tree.live; q++) {
      const i = list[q];
      if (loose[i]) continue;
      // No leaf is further from its segment's end than the segment and a leaf are long.
      if (from(tree.x[i], tree.y[i], ax, ay, toX, toY) > reach + length[i] + LEAF * 1.3) continue;
      for (let k = i * SLOTS; k < (i + 1) * SLOTS; k++) {
        if (leafSize[k] === 0 || leafOut[k] < 0.3) continue;
        const turn = tree.angle[i] + leafTurn[k];
        const half = LEAF * leafSize[k] * 0.5;
        const px = bx[i] + (tree.x[i] - bx[i]) * leafAt[k] + Math.cos(turn) * half;
        const py = by[i] + (tree.y[i] - by[i]) * leafAt[k] + Math.sin(turn) * half;
        if (from(px, py, ax, ay, toX, toY) > reach) continue;
        drop(k, pushX, pushY);
        leafWait[k] = rng.range(5, 10);
      }
    }
  };

  return {
    get count() {
      return count;
    },
    x,
    y,
    angle,
    size,
    colour,
    get snow() {
      return snow;
    },
    step,
    kind(leafy, letGo) {
      cover = leafy;
      shedding = letGo;
    },
    settle,
    pluck,
  };
}
