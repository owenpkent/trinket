import { clamp, TAU, type Rng } from '@sdk';

/**
 * The numbers of a throw: where it lands, what shape it leaves, and which way
 * the paint then runs. Nothing here draws, so all of it can be tested.
 */

/**
 * The scene is a picture of this size, whatever the window. Scene pixels, y down.
 * It is wider and taller than any one window shows: a wide window sees all of
 * its width and a tall one all of its height, and both see the thing on the table.
 */
export const SCENE_W = 1680;
export const SCENE_H = 1176;
/** World units from the bottom of the scene to the top, and how many lie below the wall's foot. */
export const UNITS = 2.45;
export const FLOOR = 0.75;
/** Scene pixels to one world unit. */
export const PER_UNIT = SCENE_H / UNITS;
/** The camera looks down on the table by this much, with no perspective. */
export const PITCH = (20 * Math.PI) / 180;
export const PITCH_COS = Math.cos(PITCH);
export const PITCH_SIN = Math.sin(PITCH);
/** The row the view keeps in the middle when the window is too low to show it all. */
export const FOCUS_Y = (UNITS - FLOOR - 0.4) * PER_UNIT;

export const MAX_BLOBS = 128;
/**
 * How far past its own radius a blob still adds to the paint around it. Blobs
 * closer than this join with a neck between them, which is what makes a splat
 * look poured and not stamped. The shader has the same number.
 */
export const REACH = 1.74;

export type ThrowKind = 'glob' | 'balloon' | 'bucket' | 'spatter';

/** One splat as a set of round blobs: x, y, radius and whether it flew free, four numbers each. */
export interface Splat {
  readonly blobs: Float32Array;
  count: number;
  /** No blob adds anything farther than this from the middle. */
  reach: number;
  /** The radius of the part thick enough to run. */
  body: number;
}

export const createSplat = (): Splat => ({
  blobs: new Float32Array(MAX_BLOBS * 4),
  count: 0,
  reach: 0,
  body: 0,
});

/**
 * Which scene pixels are the thing, from the matter texture read back at full
 * size. The coarse field the runs use cannot say: one of its cells can lie
 * across an outline, and a splat has to pick the side it was thrown at.
 */
export function thingMask(matter: Float32Array, mask: Uint8Array): void {
  for (let i = 0; i < mask.length; i++) mask[i] = matter[i * 4 + 1] > 0.75 ? 1 : 0;
}

/** Whether the thing is at this place in the scene. A place off the edge reads as the edge. */
export function onThingAt(mask: Uint8Array, x: number, y: number): boolean {
  const column = clamp(Math.floor(x), 0, SCENE_W - 1);
  return mask[clamp(Math.floor(y), 0, SCENE_H - 1) * SCENE_W + column] === 1;
}

/** Seconds from the hand to the wall. */
export const FLIGHT = 0.24;

/** How far a throw carries past the place it was let go, for this speed of the hand. */
export function carry(speed: number): number {
  return Math.min(speed * 0.17, 560);
}

/** How much a throw smears along its way: 0 for one dropped straight in, 1 for a hard flick. */
export function smear(speed: number): number {
  return clamp((speed - 250) / 2400, 0, 1);
}

/**
 * Fill `splat` with the shape one throw leaves, around 0, 0, in the plane of
 * the surface. `dirX, dirY` is the way it was going, and `stretch` how hard.
 */
export function makeSplat(
  rng: Rng,
  splat: Splat,
  kind: ThrowKind,
  r: number,
  dirX: number,
  dirY: number,
  stretch: number,
): void {
  splat.count = 0;
  splat.reach = 0;
  const heading = Math.atan2(dirY, dirX);

  const put = (x: number, y: number, radius: number, free: boolean): void => {
    if (splat.count >= MAX_BLOBS) return;
    // Anything thinner than this is lost between two pixels.
    const size = Math.max(1.5, radius);
    const i = splat.count++ * 4;
    splat.blobs[i] = x;
    splat.blobs[i + 1] = y;
    splat.blobs[i + 2] = size;
    splat.blobs[i + 3] = free ? 1 : 0;
    splat.reach = Math.max(splat.reach, Math.hypot(x, y) + size * REACH);
  };
  const polar = (angle: number, distance: number, radius: number, free: boolean): void =>
    put(Math.cos(angle) * distance, Math.sin(angle) * distance, radius, free);
  /** An angle, crowded towards the way of the throw the harder it was. */
  const aim = (): number =>
    heading + (rng.next() * 2 - 1) * Math.PI * (1 - 0.62 * stretch * rng.next());
  /** How far ahead of the splat an angle points, 0 to 1. */
  const ahead = (angle: number): number => Math.max(0, Math.cos(angle - heading));

  const droplets = (count: number, near: number, far: number): void => {
    for (let i = 0; i < count; i++) {
      const angle = aim();
      const t = rng.next();
      const distance = r * (near + (far - near) * t * t) * (1 + stretch * ahead(angle));
      const radius = r * (0.03 + 0.1 * rng.next() ** 2);
      polar(angle, distance, radius, true);
      // Some leave a smaller one farther along the same line.
      if (rng.next() < 0.35) polar(angle, distance + radius * 3.2, radius * 0.6, true);
    }
  };
  /**
   * A finger of paint from the body outward. `loose` above 0 opens gaps
   * towards the tip, until it is a line of drops. It takes no more than
   * `slots` blobs: one that would need more has fewer, set farther apart, so
   * that the fingers after it still get theirs.
   */
  const finger = (
    angle: number,
    length: number,
    thick: number,
    loose: number,
    slots: number,
  ): void => {
    const from = r * 0.7;
    const to = r + length;
    const step = (distance: number, radius: number): number => {
      const along = (distance - from) / (to - from);
      return Math.max(1.5, radius) * (1.15 + loose * along * along);
    };
    let need = 1; // the tip
    for (let d = from, size = thick; d < to; d += step(d, size), size *= 0.87) need++;
    let distance = from;
    let radius = thick;
    if (need <= slots) {
      while (distance < to) {
        polar(angle, distance, radius, false);
        distance += step(distance, radius);
        radius *= 0.87;
      }
    } else {
      const gap = (to - from) / (slots - 1);
      // Fat enough to stay joined across the wider gap, within reason.
      const wide = clamp(gap / 2, thick, thick * 1.5);
      for (let i = 0; i < slots - 1; i++) {
        radius = wide * (1 - (0.4 * Math.min(1, loose) * i) / (slots - 1));
        polar(angle, from + gap * i, radius, false);
      }
    }
    polar(angle, to + radius * 0.4, thick * rng.range(0.7, 1.15), false);
  };
  /** An even part of the blobs not yet used, for each of the fingers still to come. */
  const share = (left: number): number => Math.floor((MAX_BLOBS - splat.count) / left);

  if (kind === 'spatter') {
    splat.body = 0;
    const count = 70 + rng.int(0, 36);
    for (let i = 0; i < count; i++) {
      const angle = aim();
      const distance = Math.abs(rng.normal()) * r * 1.5 * (1 + 0.8 * stretch * ahead(angle));
      polar(angle, distance, r * (0.035 + 0.2 * rng.next() ** 3), true);
    }
    for (let i = 0; i < 4; i++)
      polar(aim(), r * rng.range(0.1, 0.9), r * rng.range(0.2, 0.32), true);
    return;
  }

  if (kind === 'bucket') {
    // A sheet of it, longer than it is wide, along the way it was flung.
    splat.body = r * 1.25;
    const ax = stretch > 0.05 ? dirX : 1;
    const ay = stretch > 0.05 ? dirY : 0;
    for (let i = 0; i < 9; i++) {
      const t = (i / 8) * 2 - 1;
      const size = r * rng.range(0.6, 0.88) * (1 - 0.3 * Math.abs(t));
      const side = r * rng.range(-0.22, 0.22) + r * 0.2 * t * t;
      put(ax * t * r * 1.3 - ay * side, ay * t * r * 1.3 + ax * side, size, false);
    }
    droplets(16, 1.6, 3.6);
    for (let i = 0; i < 8; i++) {
      const angle = aim();
      const length = r * (0.3 + 0.9 * rng.next() ** 2) * (1 + 1.4 * stretch * ahead(angle));
      finger(angle, length + r * 0.4, r * rng.range(0.14, 0.22), 0, share(8 - i));
    }
    return;
  }

  const burst = kind === 'balloon';
  splat.body = burst ? r * 1.15 : r;
  put(0, 0, r * (burst ? 1 : 0.82), false);
  const lobes = burst ? 8 : 6;
  for (let i = 0; i < lobes; i++) {
    const angle = rng.next() * TAU;
    const distance = r * (burst ? 0.55 : 0.46) * Math.sqrt(rng.next());
    const push = stretch * r * rng.range(-0.2, 0.7);
    put(
      Math.cos(angle) * distance + dirX * push,
      Math.sin(angle) * distance + dirY * push,
      r * rng.range(0.45, 0.7),
      false,
    );
  }
  droplets(burst ? 22 : 12 + rng.int(0, 10), 1.4, burst ? 4.4 : 3.8);
  const fingers = burst ? 15 + rng.int(0, 4) : 7 + rng.int(0, 5) + Math.round(stretch * 4);
  for (let i = 0; i < fingers; i++) {
    // A burst goes every way at once; a glob favours the way it was going.
    const angle = burst ? (i + rng.next()) * (TAU / fingers) : aim();
    const reach = burst ? 0.5 + 1.5 * rng.next() : 0.25 + rng.next() ** 2;
    const length = r * reach * (1 + 1.8 * stretch * ahead(angle));
    const thick = r * (burst ? rng.range(0.09, 0.15) : rng.range(0.13, 0.22));
    finger(angle, length, thick, burst ? 2.4 : 0, share(fingers - i));
  }
}

/**
 * Which way paint runs on a surface facing `nx, ny` (the view-space normal, y
 * up), as seen on the screen with y down. The length is how steep it is: 1 on
 * a wall, 0 on the table.
 */
export function fall(nx: number, ny: number, out: Float32Array): void {
  const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
  // Gravity as the camera sees it, and then only the part along the surface.
  const gy = -PITCH_COS;
  const gz = -PITCH_SIN;
  const into = gy * ny + gz * nz;
  out[0] = -into * nx;
  out[1] = -(gy - into * ny);
}

/**
 * A round splat on a surface that faces away is seen squeezed towards the
 * way it faces. `out` gets that direction and how much to stretch the screen
 * back out by, which is what the shader wants.
 */
export function squash(nx: number, ny: number, out: Float32Array): void {
  const flat = Math.hypot(nx, ny);
  if (flat < 1e-4) {
    out[0] = 1;
    out[1] = 0;
    out[2] = 0;
    return;
  }
  // Seen nearly edge on it would be a line, and the shader would divide by nothing.
  const nz = Math.max(0.3, Math.sqrt(Math.max(0, 1 - flat * flat)));
  out[0] = nx / flat;
  // The normal has y up and the screen has it down.
  out[1] = -ny / flat;
  out[2] = 1 / nz - 1;
}

/**
 * How the scene lies on a canvas of this size: it covers it, and what does not
 * fit is off the edges. `out` gets the canvas position of the scene's corner,
 * and canvas pixels for each scene pixel.
 */
export function frame(width: number, height: number, out: Float32Array): void {
  const scale = Math.max(width / SCENE_W, height / SCENE_H);
  out[0] = (width - SCENE_W * scale) / 2;
  out[1] = clamp(height / 2 - FOCUS_Y * scale, height - SCENE_H * scale, 0);
  out[2] = scale;
}
