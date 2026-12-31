import type { Rng } from '@sdk';

/**
 * The watering can, the water that comes out of it, and how wet the soil is.
 * Everything is in the tree's units, with y going up.
 */

/** The can's own unit: its body is a little over one of these wide. */
export const CAN = 0.16;
/** Drops in the air at once. */
export const MAX_DROPS = 400;

/** Where the can stands when nobody has it: on the table, beside the stand. */
const HOME_X = 1.16;
const HOME_Y = -0.4 + 0.6 * CAN;
/** How far it tips to pour, in radians. */
const POUR = 0.8;
/** The end of the spout, from the middle of the can, in the can's units. */
const SPOUT_X = -1.8;
const SPOUT_Y = 0.78;
/** Where the spout's end is when the can is tipped right over, which is where the hand is. */
const TIP_X = (SPOUT_X * Math.cos(POUR) - SPOUT_Y * Math.sin(POUR)) * CAN;
const TIP_Y = (SPOUT_X * Math.sin(POUR) + SPOUT_Y * Math.cos(POUR)) * CAN;
/** Drops a second, and what each is worth to the soil. */
const FLOW = 150;
const DROP = 0.0028;
/** The soil's surface, and how far it reaches to each side of the middle of the pot. */
const SOIL_TOP = 0.012;
const SOIL_WIDE = 0.5;
/** Seconds for soaked soil to dry right out. */
const DRYING = 240;

export interface Water {
  /** How wet the soil is, 0 to 1. */
  readonly moist: number;
  /** The middle of the can, and how far it is tipped. */
  readonly x: number;
  readonly y: number;
  readonly tilt: number;
  readonly carried: boolean;
  /** Drops in the air. */
  readonly count: number;
  readonly dropX: Float32Array;
  readonly dropY: Float32Array;
  readonly dropVx: Float32Array;
  readonly dropVy: Float32Array;
  /** Whether a place is on the can where it stands on the table, or on where it stood. */
  over(x: number, y: number): boolean;
  lift(): void;
  put(): void;
  /**
   * One tick. While the can is carried it stays by the hand, and while it is
   * told to pour it tips until the end of its spout is where the hand is.
   */
  step(dt: number, handX: number, handY: number, pour: boolean): void;
  /** How far the soil reaches to each side of the middle of the pot. */
  pot(half: number): void;
  /** Start again: the can at home, nothing in the air, the soil as wet as this. */
  reset(moist: number): void;
}

/** `potX` is where the middle of the pot is. */
export function createWater(rng: Rng, potX: number): Water {
  const dropX = new Float32Array(MAX_DROPS);
  const dropY = new Float32Array(MAX_DROPS);
  const dropVx = new Float32Array(MAX_DROPS);
  const dropVy = new Float32Array(MAX_DROPS);
  let count = 0;
  let moist = 0;
  let x = HOME_X;
  let y = HOME_Y;
  let tilt = 0;
  let carried = false;
  let flow = 0;
  let soil = SOIL_WIDE;

  const step = (dt: number, handX: number, handY: number, pour: boolean): void => {
    const wasX = x;
    const wasY = y;
    const near = 1 - Math.exp(-16 * dt);
    const toX = carried ? handX - TIP_X : HOME_X;
    const toY = carried ? handY - TIP_Y : HOME_Y;
    // It is tipped only once it has come to the hand, or it would pour all the way there.
    const arrived = Math.hypot(toX - x, toY - y) < 0.25;
    x += (toX - x) * near;
    y += (toY - y) * near;
    tilt += ((carried && pour && arrived ? POUR : 0) - tilt) * (1 - Math.exp(-7 * dt));

    // It pours once it is tipped far enough, and not a drop before.
    if (carried && tilt > POUR * 0.7) flow += dt * FLOW;
    else flow = 0;
    // A drop goes along with the can, but a can snatched away does not fling it across the room.
    const alongX = Math.max(-0.8, Math.min(0.8, ((x - wasX) / dt) * 0.5));
    const alongY = Math.max(-0.8, Math.min(0.8, ((y - wasY) / dt) * 0.5));
    const cos = Math.cos(tilt);
    const sin = Math.sin(tilt);
    while (flow >= 1) {
      flow -= 1;
      if (count >= MAX_DROPS) continue;
      const n = count++;
      const wide = rng.range(-0.02, 0.02);
      dropX[n] = x + (SPOUT_X * cos - SPOUT_Y * sin) * CAN + wide;
      dropY[n] = y + (SPOUT_X * sin + SPOUT_Y * cos) * CAN + rng.range(-0.01, 0.01);
      // Out along the spout, and along with the can if it is moving.
      dropVx[n] = (-0.76 * cos - 0.65 * sin) * 0.3 + alongX + wide * 3;
      dropVy[n] = (-0.76 * sin + 0.65 * cos) * 0.3 + alongY;
    }

    for (let n = 0; n < count; n++) {
      const above = dropY[n] > SOIL_TOP;
      dropVy[n] -= 3.2 * dt;
      dropX[n] += dropVx[n] * dt;
      dropY[n] += dropVy[n] * dt;
      // Only what comes down onto the soil wets it. The rest runs off the table.
      const landed = above && dropY[n] <= SOIL_TOP && Math.abs(dropX[n] - potX) < soil;
      if (landed) moist = Math.min(1, moist + DROP);
      if (landed || dropY[n] < -0.42) {
        const last = --count;
        dropX[n] = dropX[last];
        dropY[n] = dropY[last];
        dropVx[n] = dropVx[last];
        dropVy[n] = dropVy[last];
        n--;
      }
    }
    moist = Math.max(0, moist - dt / DRYING);
  };

  return {
    get moist() {
      return moist;
    },
    get x() {
      return x;
    },
    get y() {
      return y;
    },
    get tilt() {
      return tilt;
    },
    get carried() {
      return carried;
    },
    get count() {
      return count;
    },
    dropX,
    dropY,
    dropVx,
    dropVy,
    // All of it and a little round it: it is there to be picked up.
    over: (px, py) =>
      px > HOME_X - 2 * CAN &&
      px < HOME_X + 1.5 * CAN &&
      py > HOME_Y - 1.3 * CAN &&
      py < HOME_Y + CAN,
    lift() {
      carried = true;
    },
    put() {
      carried = false;
    },
    step,
    pot(half) {
      soil = half;
    },
    reset(wet) {
      moist = wet;
      x = HOME_X;
      y = HOME_Y;
      tilt = 0;
      carried = false;
      count = 0;
      flow = 0;
    },
  };
}
