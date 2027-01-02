import { lerp, type Rng } from '@sdk';

/*
 * A snow crystal with more room to grow in.
 *
 * An ordinary flake lies in one plane, and its arms keep to six directions in it.
 * This one lies in two, three or four planes at once, each at right angles to all
 * the others, which is a space of four, six or eight dimensions. Every plane has
 * six arms of its own, and an arm branches both within its plane and out into
 * another.
 *
 * A plane is kept as a complex number, so a place in the crystal is one complex
 * number for each plane. Turning every plane by a sixth of a turn at once leaves
 * the crystal as it was, and so does any view of it that is a weighted sum of the
 * planes, which is what `viewWeights` gives. That is why its shadow on the screen
 * is a six-sided flake from wherever it is looked at.
 */

/** Most planes a flake can lie in. Four of them is eight dimensions. */
export const MAX_PLANES = 4;
/** Numbers kept for a segment: its two ends in every plane, then four about it. */
export const SEGMENT_FLOATS = 20;
/** Where in a segment each of the four is. */
export const BORN = 16;
export const GROWN = 17;
export const WEIGHT = 18;
export const PLANE = 19;

/** The finest a flake is drawn. */
export const MAX_DETAIL = 3;

/** How many places along a limb branch, by how fine the flake is and how far out the limb. */
const STATIONS: readonly (readonly number[])[] = [
  [4, 2],
  [6, 3],
  [7, 3, 2],
];
/** How heavy a line is, from an arm out to the smallest twig. */
const WEIGHTS = [1, 0.7, 0.46, 0.3];
/** The first and last place along a limb that can branch. */
const FIRST = 0.16;
const LAST = 0.95;
/** A sixth of a turn. */
const C60 = 0.5;
const S60 = Math.sqrt(3) / 2;

const COORDS = MAX_PLANES * 2;

/** How many segments a flake of this kind has. */
export function segmentCount(planes: number, detail: number): number {
  const stations = STATIONS[detail - 1];
  // From the smallest twig back to the arm: a limb, and four at each of its stations.
  let limb = 1;
  for (let level = stations.length - 1; level >= 0; level--) {
    const cross = level < 2 ? 2 : 0;
    limb = 1 + stations[level] * (2 + cross) * limb;
  }
  const rings = detail >= 2 ? 2 : 1;
  return 6 * planes * (limb + rings);
}

/** The most segments any flake has, which is what to leave room for. */
export const MAX_SEGMENTS = segmentCount(MAX_PLANES, MAX_DETAIL);

export interface Flake {
  /** How many segments were made. */
  count: number;
  /** The furthest any of it is from the middle, which no view of it can exceed. */
  radius: number;
}

/** How one plane's limbs branch at one level. */
interface Habit {
  /** How long a branch within the plane is, against the limb it grows from. */
  amp: number;
  /** 0 is longest near the root, like a fern. 1 is longest halfway, like a spear head. */
  lean: number;
  /** The same two for a branch out into another plane. */
  crossAmp: number;
  crossLean: number;
  /** How far each station is moved along the limb, as a share of the gap between two. */
  nudge: number[];
}

const reach = (lean: number, t: number): number =>
  lerp(1 - 0.8 * t, 0.3 + 0.7 * Math.sin(Math.PI * t), lean);

/**
 * Grow a flake into `out`, which needs room for `segmentCount` of them. The same
 * numbers from `rng` give the same flake.
 */
export function growFlake(out: Float32Array, rng: Rng, planes: number, detail: number): Flake {
  const stations = STATIONS[detail - 1];
  const depth = stations.length;
  const habits: Habit[][] = [];
  const arms: number[] = [];
  for (let k = 0; k < planes; k++) {
    arms.push(k === 0 ? 1 : rng.range(0.82, 1));
    habits.push(
      stations.map((count, level) => ({
        amp: rng.range(0.3, 0.5) * (level === 0 ? 1 : 0.9),
        lean: rng.next(),
        crossAmp: rng.range(0.26, 0.44),
        crossLean: rng.next(),
        nudge: Array.from({ length: count }, () => rng.range(-0.22, 0.22)),
      })),
    );
  }

  // Where the limb at each level starts, so a branch can be told where it grows from.
  const roots = new Float32Array((depth + 2) * COORDS);
  let count = 0;

  const segment = (
    level: number,
    plane: number,
    ux: number,
    uy: number,
    length: number,
    born: number,
  ): void => {
    const at = level * COORDS;
    const o = count * SEGMENT_FLOATS;
    for (let i = 0; i < COORDS; i++) {
      out[o + i] = roots[at + i];
      out[o + COORDS + i] = roots[at + i];
    }
    out[o + COORDS + plane * 2] += ux * length;
    out[o + COORDS + plane * 2 + 1] += uy * length;
    out[o + BORN] = born;
    out[o + GROWN] = born + length;
    out[o + WEIGHT] = WEIGHTS[level];
    out[o + PLANE] = plane;
    count++;
  };

  /**
   * The mirror image of the segments from `first` on, in the limb they grew from:
   * a line through `at` along (ux, uy), which is the same line in every plane.
   */
  const mirror = (first: number, at: number, ux: number, uy: number): void => {
    const ax = ux * ux - uy * uy;
    const ay = 2 * ux * uy;
    const last = count;
    for (let s = first; s < last; s++) {
      const from = s * SEGMENT_FLOATS;
      const to = count * SEGMENT_FLOATS;
      for (let i = 0; i < 2 * COORDS; i += 2) {
        const root = at + (i % COORDS);
        const dx = out[from + i] - roots[root];
        const dy = out[from + i + 1] - roots[root + 1];
        out[to + i] = roots[root] + ax * dx + ay * dy;
        out[to + i + 1] = roots[root + 1] + ay * dx - ax * dy;
      }
      for (let i = 2 * COORDS; i < SEGMENT_FLOATS; i++) out[to + i] = out[from + i];
      count++;
    }
  };

  const limb = (
    level: number,
    plane: number,
    ux: number,
    uy: number,
    length: number,
    born: number,
  ): void => {
    segment(level, plane, ux, uy, length, born);
    if (level >= depth) return;
    const habit = habits[plane][level];
    const places = stations[level];
    const gap = (LAST - FIRST) / places;
    const at = level * COORDS;
    const next = at + COORDS;
    // A sixth of a turn from the limb: the way ice branches.
    const vx = ux * C60 - uy * S60;
    const vy = ux * S60 + uy * C60;

    const branch = (to: number, t: number, size: number): void => {
      for (let i = 0; i < COORDS; i++) roots[next + i] = roots[at + i];
      roots[next + plane * 2] += ux * length * t;
      roots[next + plane * 2 + 1] += uy * length * t;
      const first = count;
      limb(level + 1, to, vx, vy, size, born + length * t);
      mirror(first, next, ux, uy);
    };

    for (let i = 0; i < places; i++) {
      const t = FIRST + gap * (i + 0.5 + habit.nudge[i]);
      branch(plane, t, length * habit.amp * reach(habit.lean, t));
      // The smallest twigs keep to their own plane, or there are too many to draw.
      if (level >= 2 || planes < 2) continue;
      // Halfway to the next station, so the two kinds of branch do not grow from one place.
      const tc = Math.min(LAST, t + gap * 0.5);
      const other = (plane + 1 + ((i + level) % (planes - 1))) % planes;
      branch(other, tc, length * habit.crossAmp * reach(habit.crossLean, tc));
    }
  };

  // One arm of each plane, and one side of the rings round the middle.
  roots.fill(0);
  const rings = detail >= 2 ? 2 : 1;
  for (let k = 0; k < planes; k++) {
    limb(0, k, 1, 0, arms[k], 0);
    for (let ring = 0; ring < rings; ring++) {
      const radius = arms[k] * (ring === 0 ? rng.range(0.1, 0.16) : rng.range(0.22, 0.3));
      roots.fill(0, 0, COORDS);
      roots[k * 2] = radius;
      // From one corner of a hexagon to the next is a third of a turn from the arm.
      segment(0, k, C60 * C60 - S60 * S60, 2 * C60 * S60, radius, radius);
      out[(count - 1) * SEGMENT_FLOATS + WEIGHT] = WEIGHTS[1];
      roots.fill(0, 0, COORDS);
    }
  }

  // The other five arms: all of it again, turned by a sixth of a turn in every plane at once.
  const unit = count;
  let cx = 1;
  let cy = 0;
  for (let turn = 1; turn < 6; turn++) {
    [cx, cy] = [cx * C60 - cy * S60, cx * S60 + cy * C60];
    for (let s = 0; s < unit; s++) {
      const from = s * SEGMENT_FLOATS;
      const to = count * SEGMENT_FLOATS;
      for (let i = 0; i < 2 * COORDS; i += 2) {
        out[to + i] = cx * out[from + i] - cy * out[from + i + 1];
        out[to + i + 1] = cx * out[from + i + 1] + cy * out[from + i];
      }
      for (let i = 2 * COORDS; i < SEGMENT_FLOATS; i++) out[to + i] = out[from + i];
      count++;
    }
  }

  // It grows from the middle outward, and is whole when the furthest twig is.
  let longest = 0;
  let furthest = 0;
  for (let s = 0; s < count; s++) {
    const o = s * SEGMENT_FLOATS;
    longest = Math.max(longest, out[o + GROWN]);
    let far = 0;
    for (let i = COORDS; i < 2 * COORDS; i++) far += out[o + i] * out[o + i];
    furthest = Math.max(furthest, far);
  }
  for (let s = 0; s < count; s++) {
    out[s * SEGMENT_FLOATS + BORN] /= longest;
    out[s * SEGMENT_FLOATS + GROWN] /= longest;
  }
  return { count, radius: Math.sqrt(furthest) };
}

/** How much each plane counts for at a place in the view, before they are made to sum to 1. */
const SHARES: readonly (readonly number[])[] = [
  [1],
  [1, 1],
  [1, Math.SQRT2, 1],
  [1, Math.sqrt(3), Math.sqrt(3), 1],
];

/**
 * The view from (mx, my): how much of each plane is seen, and turned how far, as
 * one complex number for each plane. Their squares sum to 1, so this is a turn of
 * the whole crystal and never a stretch of it.
 *
 * At the middle only the first plane shows. Further out the others come in one
 * after another, and going round the middle turns the second plane once, the
 * third twice and the fourth three times. `spin` turns all of them together,
 * which is the flake turning on the screen.
 */
export function viewWeights(
  out: Float32Array,
  planes: number,
  mx: number,
  my: number,
  spin: number,
): void {
  const shares = SHARES[planes - 1];
  const norm = Math.pow(1 + mx * mx + my * my, (planes - 1) / 2);
  let px = Math.cos(spin) / norm;
  let py = Math.sin(spin) / norm;
  for (let k = 0; k < MAX_PLANES; k++) {
    const share = k < planes ? shares[k] : 0;
    out[k * 2] = px * share;
    out[k * 2 + 1] = py * share;
    [px, py] = [px * mx - py * my, px * my + py * mx];
  }
}

/** Where one end of a segment falls on the screen, in the flake's own units. */
export function shadow(
  segments: Float32Array,
  end: number,
  view: Float32Array,
): [x: number, y: number] {
  let x = 0;
  let y = 0;
  for (let k = 0; k < MAX_PLANES; k++) {
    const qx = segments[end + k * 2];
    const qy = segments[end + k * 2 + 1];
    x += view[k * 2] * qx - view[k * 2 + 1] * qy;
    y += view[k * 2] * qy + view[k * 2 + 1] * qx;
  }
  return [x, y];
}
