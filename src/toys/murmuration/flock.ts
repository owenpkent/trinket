import { TAU, clamp, type Rng } from '@sdk';

/**
 * The flock, and nothing about how it looks.
 *
 * Lengths are in half window heights, or near it: 0, 0 is the middle of the sky, y goes up
 * and z comes toward you. Plain flocking rules settle into a drifting ball, which is not
 * what starlings do. So the flock is also strung along a line, the way its head has just
 * been, and each bird keeps loosely to a place of its own on it. A turn then runs down the
 * flock from head to tail and folds it over itself, and the flocking rules only have to
 * make neighbours agree.
 */

export const MAX_BIRDS = 7000;

/** How far a bird sees its neighbours. Also the size of a cell of the search grid. */
const REACH = 0.062;
/** A starling minds about seven others, however tight the flock is. */
const MINDS = 8;
/** Neighbours are looked for among this many, or a tight ball of birds stalls a tick. */
const LOOKS_AT = 60;
/** The hawk is felt this far away. */
const DREAD = 0.42;
/** How much of its past the flock is strung along, in ticks. */
const TRAIL = 200;
/** Cells of the hashed grid. A power of two, so that the hash is a mask. */
const CELLS = 8192;

/** What the hand is doing to the flock. Places are in the flock's own lengths. */
export interface Hand {
  /** 0 when the flock goes its own way, 1 when it follows the cursor. */
  follow: number;
  x: number;
  y: number;
  /** 1 while the hawk is there. It swept from `fromX, fromY` to `hawkX, hawkY` this tick. */
  hawk: number;
  fromX: number;
  fromY: number;
  hawkX: number;
  hawkY: number;
  /** 1 while the birds are called in to `callX, callY`. */
  call: number;
  callX: number;
  callY: number;
}

export interface Flock {
  readonly count: number;
  readonly x: Float32Array;
  readonly y: Float32Array;
  readonly z: Float32Array;
  readonly vx: Float32Array;
  readonly vy: Float32Array;
  readonly vz: Float32Array;
  /** 0 flying level, 1 turning as hard as it can. */
  readonly bank: Float32Array;
  /** Where each is in its wing beat, in radians. */
  readonly beat: Float32Array;
  /** More birds join at their own places in the flock. */
  setCount(count: number): void;
  /** Half the sky's width and height. The birds stay where they are and fly in. */
  reshape(halfWidth: number, halfHeight: number): void;
  step(dt: number, hand: Hand, spread: number): void;
}

export function restingHand(): Hand {
  return {
    follow: 0,
    x: 0,
    y: 0,
    hawk: 0,
    fromX: 0,
    fromY: 0,
    hawkX: 0,
    hawkY: 0,
    call: 0,
    callX: 0,
    callY: 0,
  };
}

/** How much larger something at this depth is drawn, and how much further from the middle. */
export const nearness = (z: number): number => 1 / Math.max(0.3, 1 - z * 0.387);

/** The cells round one, nearest first, so that a search cut short has seen the closest. */
const AROUND: readonly (readonly [number, number, number])[] = [-1, 0, 1]
  .flatMap((a) => [-1, 0, 1].flatMap((b) => [-1, 0, 1].map((c) => [a, b, c] as const)))
  .sort((p, q) => Math.hypot(...p) - Math.hypot(...q));

const hash = (a: number, b: number, c: number): number =>
  (Math.imul(a, 73856093) ^ Math.imul(b, 19349663) ^ Math.imul(c, 83492791)) & (CELLS - 1);

export function createFlock(rng: Rng, halfWidth: number, halfHeight: number): Flock {
  const make = (): Float32Array => new Float32Array(MAX_BIRDS);
  const [x, y, z, vx, vy, vz] = [make(), make(), make(), make(), make(), make()];
  const [bank, beat, alarm] = [make(), make(), make()];
  /** A bird's place in the flock: how far back, and where in a ball round that point. */
  const [lag, sideX, sideY, sideZ] = [make(), make(), make(), make()];
  /** What its neighbours last asked of it. */
  const [socialX, socialY, socialZ] = [make(), make(), make()];

  // The grid. The birds are copied out in cell order, since a search that jumps about in
  // memory costs more than all of its arithmetic.
  const starts = new Int32Array(CELLS + 1);
  const cell = new Int32Array(MAX_BIRDS);
  const order = new Int32Array(MAX_BIRDS);
  const [atX, atY, atZ, atVx, atVy, atVz, atAlarm] = [
    make(),
    make(),
    make(),
    make(),
    make(),
    make(),
    make(),
  ];

  const trail = new Float32Array(TRAIL * 3);
  let head = 0;
  let leadX = 0;
  let leadY = 0;
  let count = 0;
  let ticks = 0;
  // Any start will do, as long as it is not the same every time.
  let time = rng.range(0, 200);

  const lead = (dt: number, hand: Hand): void => {
    const wide = Math.min(halfWidth * 0.4, 0.95);
    let goX = wide * Math.sin(time * 0.43) + 0.2 * Math.sin(time * 1.13 + 1);
    let goY =
      halfHeight * (0.12 + 0.28 * Math.sin(time * 0.61 + 0.6)) + 0.13 * Math.sin(time * 1.37);
    // It circles the cursor and never sits on it, or a still hand would make a still flock.
    goX += (hand.x + 0.25 * Math.sin(time * 1.5) - goX) * hand.follow;
    goY += (hand.y + 0.18 * Math.sin(time * 1.9 + 1) - goY) * hand.follow;
    goX += (hand.callX - goX) * hand.call;
    goY += (hand.callY - goY) * hand.call;
    const ease = 1 - Math.exp(-(2.6 + 5 * hand.call) * dt);
    leadX += (goX - leadX) * ease;
    leadY += (goY - leadY) * ease;
    head = (head + 1) % TRAIL;
    trail[head * 3] = leadX;
    trail[head * 3 + 1] = leadY;
    trail[head * 3 + 2] = 0.34 * Math.sin(time * 0.52 + 2) * (1 - 0.7 * hand.call);
  };

  /** Where in `trail` a bird this far back, 0 to 1, has its place. */
  const placeOf = (back: number): number =>
    ((head - Math.floor(back * (TRAIL - 1)) + TRAIL) % TRAIL) * 3;

  /** How thick the flock is there. It swells and pinches, and the swellings run along it. */
  const girthOf = (back: number): number =>
    Math.sin(Math.PI * (0.06 + 0.88 * back)) *
    (0.09 + 0.25 * (0.5 + 0.5 * Math.sin(back * 8 - time * 1.1)));

  // The flock has been flying for a while when the toy opens, so there is a line to be on.
  const nobody = restingHand();
  for (let n = 0; n < TRAIL * 2; n++) {
    time += 1 / 60;
    lead(1 / 60, nobody);
  }

  for (let i = 0; i < MAX_BIRDS; i++) {
    // Most ride in the body of the flock, few at its head and its tail.
    lag[i] = (rng.next() + rng.next()) / 2;
    const turn = rng.next() * TAU;
    const up = rng.range(-1, 1);
    const out = Math.cbrt(rng.next());
    const flat = Math.sqrt(1 - up * up);
    sideX[i] = out * flat * Math.cos(turn);
    sideY[i] = out * up;
    sideZ[i] = out * flat * Math.sin(turn);
    beat[i] = rng.next() * TAU;
  }

  const join = (i: number): void => {
    const at = placeOf(lag[i]);
    const next = placeOf(Math.max(0, lag[i] - 0.05));
    const girth = girthOf(lag[i]);
    x[i] = trail[at] + sideX[i] * girth * 1.35;
    y[i] = trail[at + 1] + sideY[i] * girth;
    z[i] = trail[at + 2] + sideZ[i] * girth * 1.3;
    vx[i] = (trail[next] - trail[at]) * 5 + 0.01;
    vy[i] = (trail[next + 1] - trail[at + 1]) * 5;
    vz[i] = 0;
    bank[i] = 0.3;
    alarm[i] = 0;
    socialX[i] = socialY[i] = socialZ[i] = 0;
  };

  const sort = (): void => {
    starts.fill(0);
    for (let i = 0; i < count; i++) {
      const c = hash(Math.floor(x[i] / REACH), Math.floor(y[i] / REACH), Math.floor(z[i] / REACH));
      cell[i] = c;
      starts[c]++;
    }
    let sum = 0;
    for (let c = 0; c <= CELLS; c++) {
      sum += starts[c];
      starts[c] = sum;
    }
    // Each cell is filled from its end down, which leaves `starts` at its beginning.
    for (let i = count - 1; i >= 0; i--) {
      const slot = --starts[cell[i]];
      order[slot] = i;
      atX[slot] = x[i];
      atY[slot] = y[i];
      atZ[slot] = z[i];
      atVx[slot] = vx[i];
      atVy[slot] = vy[i];
      atVz[slot] = vz[i];
      atAlarm[slot] = alarm[i];
    }
  };

  /** Fly as the neighbours do, a little apart from them, and take fright when they do. */
  const mind = (i: number, slot: number, calm: number): void => {
    const px = x[i];
    const py = y[i];
    const pz = z[i];
    const cx = Math.floor(px / REACH);
    const cy = Math.floor(py / REACH);
    const cz = Math.floor(pz / REACH);
    // A search that stops at eight has seen more of the side it began on. Beginning on the
    // other side every other time keeps the whole flock from drifting that way.
    const flip = ((i >> 1) + (ticks >> 1)) & 1 ? 1 : -1;
    let found = 0;
    let looked = 0;
    let withX = 0;
    let withY = 0;
    let withZ = 0;
    let offX = 0;
    let offY = 0;
    let offZ = 0;
    let fright = 0;
    search: for (let n = 0; n < AROUND.length; n++) {
      const step = AROUND[n];
      const c = hash(cx + step[0] * flip, cy + step[1] * flip, cz + step[2] * flip);
      for (let k = starts[c]; k < starts[c + 1]; k++) {
        if (k === slot) continue;
        if (++looked > LOOKS_AT) break search;
        const dx = px - atX[k];
        const dy = py - atY[k];
        const dz = pz - atZ[k];
        const far = dx * dx + dy * dy + dz * dz;
        if (far > REACH * REACH) continue;
        const push = 1 / (far + 0.00018);
        withX += atVx[k];
        withY += atVy[k];
        withZ += atVz[k];
        offX += dx * push;
        offY += dy * push;
        offZ += dz * push;
        if (atAlarm[k] > fright) fright = atAlarm[k];
        if (++found >= MINDS) break search;
      }
    }
    if (found === 0) {
      socialX[i] = socialY[i] = socialZ[i] = 0;
      return;
    }
    socialX[i] = (withX / found - vx[i]) * 5 + (offX / found) * 0.016;
    socialY[i] = (withY / found - vy[i]) * 5 + (offY / found) * 0.016;
    socialZ[i] = (withZ / found - vz[i]) * 5 + (offZ / found) * 0.016;
    // Fright goes from bird to bird and fades as it goes: a wave across the flock.
    alarm[i] = Math.max(alarm[i], fright * calm);
  };

  const step = (dt: number, hand: Hand, spread: number): void => {
    time += dt;
    ticks++;
    lead(dt, hand);
    sort();

    const calm = Math.exp(-4.4 * dt);
    const lean = 1 - Math.exp(-7.6 * dt);
    const together = 1 - 0.6 * hand.call;
    const sweepX = hand.hawkX - hand.fromX;
    const sweepY = hand.hawkY - hand.fromY;
    const sweep = sweepX * sweepX + sweepY * sweepY;

    for (let slot = 0; slot < count; slot++) {
      const i = order[slot];
      // Half the flock each tick. A bird does not make its mind up sixty times a second.
      if (((i + ticks) & 1) === 0) mind(i, slot, calm);
      const px = x[i];
      const py = y[i];
      const pz = z[i];
      let ax = socialX[i];
      let ay = socialY[i];
      let az = socialZ[i];

      const back = lag[i];
      const at = placeOf(back * (1 - 0.75 * hand.call));
      const girth = girthOf(back) * spread * together;
      ax += (trail[at] + sideX[i] * girth * 1.35 - px) * 3.4;
      ay += (trail[at + 1] + sideY[i] * girth - py) * 3.4;
      az += (trail[at + 2] + sideZ[i] * girth * 1.3 - pz) * 3.4;

      // Slow rolling air, which draws the edges out into veils.
      ax += 0.2 * Math.sin(py * 7 + time * 0.9) + 0.1 * Math.sin(pz * 11 - time);
      ay += 0.17 * Math.sin(px * 6 - time * 0.8) + 0.09 * Math.sin(pz * 9 + time * 1.2);
      az += 0.15 * Math.sin(px * 5 + py * 4 + time * 0.7);

      // Back into the sky, softly, from wherever they were chased or left behind.
      const near = nearness(pz);
      const seenX = px * near;
      const seenY = py * near;
      ax -= 9 * (seenX - clamp(seenX, -halfWidth * 0.94, halfWidth * 0.94));
      ay -= 9 * (seenY - clamp(seenY, -halfHeight * 0.76, halfHeight * 0.92));

      let fear = 0;
      if (hand.hawk > 0.01) {
        // From the nearest point of its sweep, or a quick hand would jump over birds. It is
        // where they are seen that counts, so that the hole opens under the cursor.
        const along =
          sweep > 0
            ? clamp(((seenX - hand.fromX) * sweepX + (seenY - hand.fromY) * sweepY) / sweep, 0, 1)
            : 1;
        const dx = seenX - (hand.fromX + sweepX * along);
        const dy = seenY - (hand.fromY + sweepY * along);
        const far = Math.sqrt(dx * dx + dy * dy) + 0.001;
        fear = Math.max(0, 1 - far / DREAD) * hand.hawk;
        ax += ((dx * fear) / far) * 7.5;
        ay += ((dy * fear) / far) * 7.5;
        az += (pz >= 0 ? 1.2 : -1.2) * fear;
      }
      alarm[i] = fear > 0.25 ? 1 : alarm[i] * Math.exp(-3 * dt);

      const speed = Math.sqrt(vx[i] * vx[i] + vy[i] * vy[i] + vz[i] * vz[i]) + 1e-6;
      const ahead = (ax * vx[i] + ay * vy[i] + az * vz[i]) / speed;
      const all = ax * ax + ay * ay + az * az;
      const across = Math.sqrt(Math.max(0, all - ahead * ahead));
      bank[i] += (Math.min(1, across * 0.5) - bank[i]) * lean;

      const give = (4.5 / Math.max(4.5, Math.sqrt(all))) * dt;
      const nx = vx[i] + ax * give;
      const ny = vy[i] + ay * give;
      const nz = vz[i] + az * give;
      // A bird can neither stop in the air nor fly as fast as it likes.
      const now = Math.sqrt(nx * nx + ny * ny + nz * nz) + 1e-6;
      const keep = clamp(now, 0.24, 0.85 + 0.4 * alarm[i]) / now;
      vx[i] = nx * keep;
      vy[i] = ny * keep;
      vz[i] = nz * keep;
      x[i] = px + vx[i] * dt;
      y[i] = py + vy[i] * dt;
      z[i] = pz + vz[i] * dt;
      beat[i] = (beat[i] + (17 + 9 * alarm[i]) * dt) % TAU;
    }
  };

  return {
    get count() {
      return count;
    },
    x,
    y,
    z,
    vx,
    vy,
    vz,
    bank,
    beat,
    setCount(wanted) {
      const next = clamp(Math.round(wanted), 0, MAX_BIRDS);
      for (let i = count; i < next; i++) join(i);
      count = next;
    },
    reshape(width, height) {
      halfWidth = width;
      halfHeight = height;
    },
    step,
  };
}
