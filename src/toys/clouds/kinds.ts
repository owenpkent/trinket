import { lerp, type Rng } from '@sdk';

/*
 * The kinds of cloud that the sky makes of its own. Each is a recipe for laying down
 * round blobs of vapour, one at a time, so that a cloud can be seen to swell.
 *
 * What a cloud looks like is not decided here but by how high it is: the picture
 * draws mist over the hills, heaps above that, a finer flock higher up and combed
 * wisps at the top (see SHOW in passes.ts). A recipe only has to put its blobs at the
 * height its kind belongs to, and a hand gets every kind by puffing high or low.
 */

export type Kind = 'heap' | 'tower' | 'flock' | 'wisp' | 'layer';

interface About {
  label: string;
  /** How many blobs make one. */
  blobs: number;
  /** Seconds between two blobs while it swells, and how much of one each is. */
  every: number;
  swells: number;
}

export const KINDS: Readonly<Record<Kind, About>> = {
  heap: { label: 'Heaps', blobs: 60, every: 0.13, swells: 0.3 },
  tower: { label: 'Towers', blobs: 130, every: 0.09, swells: 0.3 },
  // A small blob is laid once or twice and not ten times over, so each has to count.
  flock: { label: 'Flocks', blobs: 90, every: 0.12, swells: 0.5 },
  wisp: { label: 'Wisps', blobs: 60, every: 0.13, swells: 0.6 },
  layer: { label: 'Layers', blobs: 90, every: 0.1, swells: 0.35 },
};

/** What the Sky control can ask for: one kind, or a bit of each. */
export type Asked = Kind | 'mixed';

/**
 * What a sky opens with, spaced evenly round it. Half of it is in view at first: the
 * first three and the last three. The rest comes in on the wind.
 */
export const OPENING: Readonly<Record<Asked, readonly Kind[]>> = {
  mixed: ['heap', 'wisp', 'flock', 'layer', 'heap', 'wisp', 'tower', 'wisp', 'heap', 'flock'],
  heap: ['heap', 'heap', 'heap', 'heap', 'heap', 'heap', 'heap'],
  tower: ['tower', 'tower', 'tower', 'tower'],
  flock: ['flock', 'flock', 'flock', 'flock', 'flock'],
  wisp: ['wisp', 'wisp', 'wisp', 'wisp', 'wisp', 'wisp', 'wisp', 'wisp'],
  layer: ['layer', 'layer', 'layer'],
};

/** The next cloud of a sky that was asked for. In a mixed one, heaps are the commonest. */
export function nextKind(rng: Rng, asked: Asked): Kind {
  if (asked !== 'mixed') return asked;
  const throwOf = rng.next();
  return throwOf < 0.4
    ? 'heap'
    : throwOf < 0.6
      ? 'wisp'
      : throwOf < 0.8
        ? 'flock'
        : throwOf < 0.9
          ? 'layer'
          : 'tower';
}

/** One cloud of the sky's own, as it is being made. */
export interface Making {
  kind: Kind;
  x: number;
  /** The height of its underside, or of its lowest strand. */
  base: number;
  wide: number;
  /** 1 or -1: the way the wind leans whatever it can lean. */
  lean: number;
  /** Blobs still to come, and seconds to the next. */
  left: number;
  wait: number;
}

export const newMaking = (): Making => ({
  kind: 'heap',
  x: 0,
  base: 0,
  wide: 0,
  lean: 1,
  left: 0,
  wait: 0,
});

/** How high a tower stands: into the wisps, where its top spreads out as an anvil. */
const TOWER_TOP = 0.8;
/** How many blobs make the core of a heap or a tower. */
const CORE = 5;

/** Decide where one of a kind goes and how large it is, with all its blobs to come. */
export function begin(rng: Rng, making: Making, kind: Kind, x: number, lean: number): void {
  making.kind = kind;
  making.x = x;
  making.lean = lean < 0 ? -1 : 1;
  making.left = KINDS[kind].blobs;
  making.wait = 0;
  switch (kind) {
    case 'heap':
      making.base = rng.range(0.27, 0.46);
      // The low ones are the near ones, and so the large ones.
      making.wide = rng.range(0.3, 0.5) * (1.7 - 1.4 * making.base);
      break;
    case 'tower':
      making.base = rng.range(0.22, 0.29);
      making.wide = rng.range(0.32, 0.44);
      break;
    case 'flock':
      making.base = rng.range(0.53, 0.6);
      making.wide = rng.range(0.5, 0.9);
      break;
    case 'wisp':
      making.base = rng.range(0.73, 0.79);
      making.wide = rng.range(0.4, 0.75);
      break;
    case 'layer':
      // Now and then it lies on the hills, as a bank of fog.
      making.base = rng.next() < 0.3 ? rng.range(0.13, 0.17) : rng.range(0.3, 0.46);
      making.wide = rng.range(1.0, 1.7);
      break;
  }
}

/**
 * The `nth` blob of a cloud. Written as x, y and radius at `out[to]`, and at
 * `shape[at]` the height it is cut off flat under (-1 for none) and how dense it may
 * make the sky: over 1.15 is heavy enough to rain.
 */
export function blobOf(
  rng: Rng,
  making: Making,
  nth: number,
  out: Float32Array,
  to: number,
  shape: Float32Array,
  at: number,
): void {
  const { kind, x, base, wide, lean } = making;
  let bx: number;
  let by: number;
  let radius: number;
  let [flat, dense] = [-1, 0.85];

  if ((kind === 'heap' || kind === 'tower') && nth < CORE) {
    // Large, and in a row along the base. Thrown down by chance alone, one heap in
    // three had a hole of sky in the middle of it.
    const across = (nth / (CORE - 1) - 0.5) * 0.9;
    radius = wide * 0.19 * (1 - 0.5 * Math.abs(across));
    bx = x + (across * wide) / 2;
    by = base + radius * 0.55 + wide * 0.12 * (1 - across * across) * rng.next();
    flat = base;
    // A tower is dark underneath from the first, and rains while it builds.
    if (kind === 'tower') dense = 1.4;
  } else if (kind === 'heap') {
    // Two throws make the middle likelier than the ends.
    const across = rng.next() + rng.next() - 1;
    radius = wide * lerp(0.085, 0.16, rng.next()) * (1 - 0.45 * Math.abs(across));
    bx = x + (across * wide) / 2;
    by = base + radius * 0.55 + wide * 0.5 * (1 - across * across) * rng.next() ** 1.4;
    flat = base;
  } else if (kind === 'tower') {
    const column = Math.floor(KINDS.tower.blobs * 0.7);
    if (nth < column) {
      // From the bottom up, so that it is seen to climb.
      const up = Math.min(1, Math.max(0, (nth - CORE) / (column - CORE) + rng.range(-0.2, 0.2)));
      const across = (rng.next() + rng.next() - 1) * (0.75 - 0.3 * up);
      radius = wide * lerp(0.15, 0.23, rng.next()) * (1 - 0.3 * up);
      bx = x + (across * wide) / 2 + lean * up * up * wide * 0.12;
      by = base + radius * 0.55 + up * (TOWER_TOP - base - 0.1);
      flat = base;
      if (up < 0.3) dense = 1.4;
    } else {
      // The anvil: it can climb no higher, and the wind draws it out ahead.
      const along = rng.next();
      radius = lerp(0.06, 0.028, along);
      bx = x + lean * (along * 1.9 - 0.45) * wide;
      by = TOWER_TOP - 0.035 + rng.next() * 0.03 + 0.02 * along;
    }
  } else if (kind === 'flock') {
    // A thin sheet, ragged at its ends. Up there the picture breaks it into small
    // puffs in rows: that is what it does with whatever is thin at this height.
    const across = rng.range(-1, 1);
    const end = across * across;
    radius = rng.range(0.024, 0.038) * (1 - 0.4 * end);
    bx = x + (across * wide) / 2;
    by = base + rng.next() * 0.1 * (1 - 0.6 * end) + lean * across * 0.015;
    dense = rng.range(0.5, 0.8);
  } else if (kind === 'wisp') {
    // Mares' tails: two veils, each wide at its head, which hooks upward, and thin
    // where it trails away behind. Wide enough for the picture to comb into fibres.
    const strand = rng.int(0, 2);
    const along = rng.next();
    radius = lerp(0.02, 0.042, along);
    bx = x + lean * ((along - 0.5) * wide + strand * 0.16);
    by = base + strand * 0.06 + 0.06 * along ** 3 + rng.range(-0.003, 0.003);
    dense = 0.7;
  } else {
    // A layer: as thick all the way along, and thinning only at its ends.
    const across = rng.range(-1, 1);
    const end = across ** 4;
    radius = rng.range(0.04, 0.06) * (1 - 0.5 * end);
    bx = x + (across * wide) / 2;
    by = base + radius * 0.55 + rng.next() * 0.055 * (1 - end);
    flat = base;
    dense = 0.8;
  }

  out[to] = bx;
  out[to + 1] = by;
  out[to + 2] = radius;
  shape[at] = flat;
  shape[at + 1] = dense;
}
