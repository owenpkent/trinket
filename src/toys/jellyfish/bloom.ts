import { TAU, clamp, damp, lerp, smoothstep, type Rng } from '@sdk';
import { createWater, type Water } from './water';

/**
 * A bloom of jellyfish, in a tank measured in its own lengths: about one from
 * top to bottom, whatever the window. Everything here is numbers, so that it can
 * be tested without a canvas. index.ts draws it.
 */

export const MAX_JELLIES = 14;
export const TENTACLES = 9;
export const TENTACLE_NODES = 14;
export const ARMS = 4;
export const ARM_NODES = 9;
/** Points on the tentacles and the arms of one jelly together. */
export const NODES = TENTACLES * TENTACLE_NODES + ARMS * ARM_NODES;
export const MOTES = 320;
export const RINGS = 4;

/** The share of a beat spent squeezing. The rest is the bell opening, and a glide. */
export const SQUEEZE = 0.3;
/** How far a touch is felt, and how fast the news of it travels, a second. */
export const TOUCH_REACH = 0.62;
export const TOUCH_SPEED = 0.95;

/** The radius of a bell of the middle size, half way back in the tank. */
const BELL = 0.062;
/** A beat at full effort, as a push in bell radii a second, a second. */
const THRUST = 6;
/** A bell is a little heavier than water, in the same measure. */
const SINK = 0.5;
/** How quickly a bell comes to the speed of the water round it, per second. */
const DRAG = 1.4;
/** The same for a tentacle, which is nearly all surface, and for the thicker arms. */
const TENTACLE_DRAG = 5;
const ARM_DRAG = 3.2;
/** How quickly a thread sinks, in tank lengths a second, a second. */
const THREAD_SINK = 0.16;
/** How quickly a bell turns to where it wants to go, per second. */
const TURN = 0.85;
/** How hard water passing a bell tips it over, in radians for each length it passes. */
const TIP = 2;
/** The water a squeeze throws out behind, in bell radii a second. */
const JET = 3;
/** Water faster than this, in lengths a second, sets a mote alight. */
const SPARK_AT = 0.16;
/** Where the arms hang from, across the rim, -1 to 1. */
const ARM_AT = [-0.34, -0.12, 0.12, 0.34];

/** How far in a bell is, 0 open to 1 squeezed, at a point in its beat. */
export function squeeze(phase: number): number {
  return phase < SQUEEZE ? smoothstep(0, SQUEEZE, phase) : 1 - smoothstep(SQUEEZE, 0.86, phase);
}

/** Half the width of a bell across its rim, which a squeeze draws in. */
export function rimWidth(size: number, squeezed: number): number {
  return size * (1 - 0.26 * squeezed);
}

/** How open the rim is seen, as the short half of an ellipse. */
export function rimDepth(size: number, squeezed: number): number {
  return rimWidth(size, squeezed) * (0.21 - 0.07 * squeezed);
}

/** How large a jelly is for how near it is, 0 at the back to 1 at the front. */
export function nearness(depth: number): number {
  return 0.55 + 0.6 * depth;
}

/** The light a held button makes, which they come to. */
export interface Hand {
  /** 0 with no light, to 1. */
  light: number;
  x: number;
  y: number;
}

export const restingHand = (): Hand => ({ light: 0, x: 0, y: 0 });

/** What a bloom that is listening has heard this tick, each 0 to 1. */
export interface Heard {
  level: number;
  treble: number;
  /** A beat fell. */
  beat: boolean;
}

export const silence = (): Heard => ({ level: 0, treble: 0, beat: false });

const SILENCE: Heard = silence();
/** How long a beat takes to cross the bloom, front to back, in seconds. */
const BEAT_CROSSES = 0.14;
/** Seconds in which the bottom of the glass comes up under a jelly put in below it. */
export const RISE = 2;
/** How far under the bottom one is put in, in bell radii from where the glass holds it. */
const UNDER = 1.8;

const shortest = (angle: number): number => angle - TAU * Math.round(angle / TAU);

export interface Bloom {
  /** How many are wanted. The rest fade out where they are. */
  readonly count: number;
  readonly wide: number;
  readonly high: number;
  readonly water: Water;
  /** Seconds it has run. */
  readonly time: number;
  /** Every jelly's index, from the back of the tank to the front. */
  readonly order: Int32Array;

  /** For each jelly: where its bell is and was a tick ago, and how fast it goes. */
  readonly x: Float32Array;
  readonly y: Float32Array;
  readonly px: Float32Array;
  readonly py: Float32Array;
  readonly vx: Float32Array;
  readonly vy: Float32Array;
  /** Which way its crown points, in radians clockwise from straight up. */
  readonly turn: Float32Array;
  /** Where it is in its beat, 0 to 1. */
  readonly phase: Float32Array;
  /** The radius of its bell. */
  readonly size: Float32Array;
  /** 0 at the back of the tank to 1 at the front. */
  readonly depth: Float32Array;
  /** Its own light, 0 to 1, and the seconds since it was last lit. */
  readonly lit: Float32Array;
  readonly since: Float32Array;
  /** 0 when it is not there, to 1. */
  readonly shown: Float32Array;
  /** Which of a look's colours it wears. */
  readonly tint: Uint8Array;

  /**
   * The points of every tentacle and then every arm, jelly by jelly, NODES to
   * each: where they are and where they were a tick ago.
   */
  readonly nx: Float32Array;
  readonly ny: Float32Array;
  readonly ox: Float32Array;
  readonly oy: Float32Array;

  /** The motes in the water: where, how near, and how brightly each is alight. */
  readonly mx: Float32Array;
  readonly my: Float32Array;
  readonly mz: Float32Array;
  readonly spark: Float32Array;

  /** Touches still spreading: where, and for how many seconds. Below 0 is none. */
  readonly ringX: Float32Array;
  readonly ringY: Float32Array;
  readonly ringAge: Float32Array;

  setCount(count: number): void;
  /** The same bloom in a tank of another shape. */
  reshape(wide: number, high: number): void;
  /** A hand went through the water, from one place to another in `dt` seconds. */
  stir(x0: number, y0: number, x1: number, y1: number, dt: number): void;
  /** A touch: its light spreads, and whatever it reaches lights up and starts. */
  touch(x: number, y: number): void;
  /**
   * `big` and `long` are the size of the bells and the length of what trails.
   * With something `heard`, they squeeze on the beat, glow with the loudness,
   * and the motes glint with the high notes.
   */
  step(dt: number, hand: Hand, big: number, long: number, heard?: Heard): void;
}

export function createBloom(
  rng: Rng,
  wide: number,
  high: number,
  count: number,
  big = 1,
  long = 1,
): Bloom {
  let W = wide;
  let H = high;
  let wanted = clamp(Math.round(count), 0, MAX_JELLIES);
  let water = createWater(W, H);
  let time = 0;
  let nextRing = 0;

  const each = (): Float32Array => new Float32Array(MAX_JELLIES);
  const [x, y, px, py, vx, vy] = [each(), each(), each(), each(), each(), each()];
  const [turn, spin, phase, effort, wander] = [each(), each(), each(), each(), each()];
  const [size, depth, vary, homeX, homeY, period] = [
    each(),
    each(),
    each(),
    each(),
    each(),
    each(),
  ];
  const [fire, lit, since, shown, eager] = [each(), each(), each(), each(), each()];
  /** Seconds until a beat that has fallen reaches each one. None when not above 0. */
  const due = each();
  const tint = new Uint8Array(MAX_JELLIES);
  const parked = new Uint8Array(MAX_JELLIES).fill(1);
  /** Seconds since each was put in, up to `RISE`. See `swim`. */
  const inFor = new Float32Array(MAX_JELLIES).fill(RISE);
  const order = new Int32Array(MAX_JELLIES);
  const tentacleLength = new Float32Array(MAX_JELLIES * TENTACLES);
  const armLength = new Float32Array(MAX_JELLIES * ARMS);

  const nx = new Float32Array(MAX_JELLIES * NODES);
  const ny = new Float32Array(MAX_JELLIES * NODES);
  const ox = new Float32Array(MAX_JELLIES * NODES);
  const oy = new Float32Array(MAX_JELLIES * NODES);

  const mx = new Float32Array(MOTES);
  const my = new Float32Array(MOTES);
  const mz = new Float32Array(MOTES);
  const spark = new Float32Array(MOTES);

  const ringX = new Float32Array(RINGS);
  const ringY = new Float32Array(RINGS);
  const ringAge = new Float32Array(RINGS).fill(-1);
  // Which jellies each touch has reached, a bit for each: one swimming towards
  // a touch would otherwise be inside its edge before the edge ever crossed it.
  const ringMet = new Uint16Array(RINGS);

  for (let i = 0; i < MAX_JELLIES; i++) {
    // Each new one goes where the others are thinnest, however many there are.
    homeX[i] = 0.08 + 0.84 * ((0.5 + (i + 1) * 0.7548776662) % 1);
    homeY[i] = 0.2 + 0.4 * ((0.5 + (i + 1) * 0.569840291) % 1);
    depth[i] = (0.37 + i * 0.6180339887) % 1;
    vary[i] = rng.next();
    period[i] = 2.1 + 0.9 * depth[i] + rng.range(-0.25, 0.25);
    tint[i] = i % 4;
    for (let t = 0; t < TENTACLES; t++) tentacleLength[i * TENTACLES + t] = rng.range(4.2, 6.4);
    for (let a = 0; a < ARMS; a++) armLength[i * ARMS + a] = rng.range(1.7, 2.6);
  }
  Array.from(order.keys())
    .sort((a, b) => depth[a] - depth[b])
    .forEach((index, place) => (order[place] = index));
  for (let m = 0; m < MOTES; m++) {
    mx[m] = rng.range(0, W);
    my[m] = rng.range(0, H);
    mz[m] = rng.next();
  }

  const sizeOf = (i: number): number => BELL * big * nearness(depth[i]) * (0.85 + 0.3 * vary[i]);

  /**
   * Move one thread: its first point to where it is tied, and each of the rest
   * with the water, and no further from the one before it than a thread's length.
   */
  const thread = (
    first: number,
    points: number,
    tiedX: number,
    tiedY: number,
    length: number,
    take: number,
    sink: number,
    dt: number,
  ): void => {
    ox[first] = nx[first];
    oy[first] = ny[first];
    nx[first] = tiedX;
    ny[first] = tiedY;
    for (let n = first + 1; n < first + points; n++) {
      let dx = nx[n] - ox[n];
      let dy = ny[n] - oy[n];
      water.at(nx[n], ny[n]);
      dx += (water.ux * dt - dx) * take;
      dy += (water.uy * dt - dy) * take + sink;
      ox[n] = nx[n];
      oy[n] = ny[n];
      const ex = nx[n] + dx - nx[n - 1];
      const ey = ny[n] + dy - ny[n - 1];
      const far = Math.sqrt(ex * ex + ey * ey);
      if (far > 1e-9) {
        nx[n] = nx[n - 1] + (ex / far) * length;
        ny[n] = ny[n - 1] + (ey / far) * length;
      } else {
        nx[n] = nx[n - 1];
        ny[n] = ny[n - 1] + length;
      }
    }
  };

  /** Everything that hangs from jelly `i`. With no time, they are only tied on. */
  const threads = (i: number, dt: number): void => {
    const r = size[i];
    const squeezed = squeeze(phase[i]);
    const w = rimWidth(r, squeezed);
    const d = rimDepth(r, squeezed);
    const sin = Math.sin(turn[i]);
    const cos = Math.cos(turn[i]);
    const sink = THREAD_SINK * nearness(depth[i]) * dt * dt;
    const takeThin = 1 - Math.exp(-TENTACLE_DRAG * dt);
    const takeThick = 1 - Math.exp(-ARM_DRAG * dt);
    let first = i * NODES;
    for (let t = 0; t < TENTACLES; t++) {
      // Evenly round the rim, which is a circle seen from the side.
      const around = ((t + 0.5) / TENTACLES) * TAU;
      const lx = Math.cos(around) * w * 0.97;
      const ly = Math.sin(around) * d;
      const length = (r * long * tentacleLength[i * TENTACLES + t]) / (TENTACLE_NODES - 1);
      const tiedX = x[i] + cos * lx - sin * ly;
      const tiedY = y[i] + sin * lx + cos * ly;
      thread(first, TENTACLE_NODES, tiedX, tiedY, length, takeThin, sink, dt);
      first += TENTACLE_NODES;
    }
    for (let a = 0; a < ARMS; a++) {
      const lx = ARM_AT[a] * w;
      const ly = d * 0.3;
      const length = (r * (0.55 + 0.45 * long) * armLength[i * ARMS + a]) / (ARM_NODES - 1);
      const tiedX = x[i] + cos * lx - sin * ly;
      const tiedY = y[i] + sin * lx + cos * ly;
      thread(first, ARM_NODES, tiedX, tiedY, length, takeThick, sink, dt);
      first += ARM_NODES;
    }
  };

  /** Put jelly `i` in the tank: at its own place, or just under the bottom to swim up. */
  const place = (i: number, below: boolean): void => {
    size[i] = sizeOf(i);
    x[i] = homeX[i] * W + (below ? 0 : rng.range(-0.04, 0.04));
    y[i] = below ? H + size[i] * (UNDER - 1) : homeY[i] * H + rng.range(-0.08, 0.08);
    px[i] = x[i];
    py[i] = y[i];
    vx[i] = 0;
    // Already on its way up, so that it is seen at once.
    vy[i] = below ? -size[i] * 1.6 : 0;
    turn[i] = rng.range(-0.3, 0.3);
    spin[i] = 0;
    phase[i] = rng.next();
    effort[i] = below ? 1 : 0.5;
    wander[i] = rng.range(-0.3, 0.3);
    eager[i] = 0;
    due[i] = 0;
    fire[i] = 0;
    lit[i] = 0;
    since[i] = 99;
    shown[i] = below ? 0 : 1;
    parked[i] = 0;
    inFor[i] = below ? 0 : RISE;
    // Collapsed on to the rim, and then let out behind it at their lengths.
    nx.fill(x[i], i * NODES, (i + 1) * NODES);
    ny.fill(y[i], i * NODES, (i + 1) * NODES);
    threads(i, 0);
    const sin = Math.sin(turn[i]);
    const cos = Math.cos(turn[i]);
    let first = i * NODES;
    for (let chain = 0; chain < TENTACLES + ARMS; chain++) {
      const arm = chain >= TENTACLES;
      const points = arm ? ARM_NODES : TENTACLE_NODES;
      const length = arm
        ? (size[i] * (0.55 + 0.45 * long) * armLength[i * ARMS + chain - TENTACLES]) / (points - 1)
        : (size[i] * long * tentacleLength[i * TENTACLES + chain]) / (points - 1);
      for (let n = 1; n < points; n++) {
        nx[first + n] = nx[first] - sin * length * n;
        ny[first + n] = ny[first] + cos * length * n;
      }
      first += points;
    }
    ox.set(nx.subarray(i * NODES, (i + 1) * NODES), i * NODES);
    oy.set(ny.subarray(i * NODES, (i + 1) * NODES), i * NODES);
  };

  /** A touch has reached jelly `i`. */
  const startle = (i: number, strength: number, fromX: number, fromY: number): void => {
    // Topped up and never cut: a hand that clicks fast holds the light, and nothing blinks.
    if (strength > fire[i]) fire[i] = strength;
    since[i] = 0;
    if (phase[i] > 0.45) phase[i] = 0;
    const away = Math.atan2(x[i] - fromX, fromY - y[i]);
    spin[i] += shortest(away - turn[i]) * 1.1 * strength;
  };

  const swim = (i: number, dt: number, hand: Hand, heard: Heard): void => {
    const r = size[i];
    if (due[i] > 0) {
      due[i] -= dt;
      if (due[i] <= 0) {
        // On the beat if it is ready to, and it sits this one out if it has only just squeezed.
        if (phase[i] > 0.45) {
          phase[i] = 0;
          since[i] = 0;
        }
        fire[i] = Math.max(fire[i], 0.3 + 0.5 * heard.level);
      }
    }
    fire[i] = Math.max(fire[i], heard.level * 0.45);
    const sin = Math.sin(turn[i]);
    const cos = Math.cos(turn[i]);
    // Its crown points along (sin, -cos): the canvas has y downwards.
    // One that is coming to a light beats faster and harder.
    phase[i] += (dt / period[i]) * (0.75 + 0.5 * effort[i]) * (1 + 0.4 * eager[i]);
    if (phase[i] >= 1) phase[i] -= Math.floor(phase[i]);
    const beat = phase[i] < SQUEEZE ? Math.sin((Math.PI * phase[i]) / SQUEEZE) : 0;
    const push = THRUST * r * effort[i] * beat * (1 + 0.8 * eager[i]);

    // The water it meets, ahead of it: what it has just thrown out behind is not in its way.
    water.at(x[i] + sin * r * 0.5, y[i] - cos * r * 0.5);
    const flowX = water.ux - vx[i];
    const flowY = water.uy - vy[i];
    const take = 1 - Math.exp(-DRAG * dt);
    vx[i] += sin * push * dt + flowX * take;
    vy[i] += (SINK * r - cos * push) * dt + flowY * take;
    px[i] = x[i];
    py[i] = y[i];
    x[i] += vx[i] * dt;
    y[i] += vy[i] * dt;
    // A light held at the glass out-pulls the turn away from it, so the glass
    // itself stops the bell. One put in under the bottom is brought up by the
    // glass too: its floor starts where the bell does and is in place after
    // `RISE`, whatever the bell would sooner do, so none is ever left outside.
    inFor[i] = Math.min(RISE, inFor[i] + dt);
    const floor = H - r + UNDER * r * (1 - smoothstep(0, RISE, inFor[i]));
    const inside = clamp(x[i], r, W - r);
    if (inside !== x[i]) {
      x[i] = inside;
      vx[i] = 0;
    }
    if (y[i] < r) {
      y[i] = r;
      vy[i] = Math.max(0, vy[i]);
    } else if (y[i] > floor) {
      y[i] = floor;
      vy[i] = Math.min(0, vy[i]);
    }

    // What it throws out behind, which is what streams its own tentacles.
    if (beat > 0 && shown[i] > 0.5) {
      const jet = JET * r * effort[i];
      const backX = x[i] - sin * r * 1.6;
      const backY = y[i] + cos * r * 1.6;
      water.push(backX, backY, backX, backY, -sin * jet, cos * jet, r * 1.2, beat * 0.12);
    }

    // Water going by fast enough lights it a little, as it does the motes.
    const flow = Math.sqrt(flowX * flowX + flowY * flowY);
    const brushed = clamp((flow - 0.35) / 1.2, 0, 0.6);
    if (brushed > fire[i]) {
      if (lit[i] < 0.08) since[i] = 0;
      fire[i] = brushed;
    }

    // It keeps near a place of its own, and turns back from the sides.
    wander[i] += -0.4 * wander[i] * dt + 0.4 * Math.sqrt(dt) * rng.normal();
    let want = wander[i] + clamp((homeX[i] * W - x[i]) / 0.3, -1, 1) * 0.55;
    want += 1.1 * (1 - smoothstep(0, 0.1, x[i])) - 1.1 * smoothstep(W - 0.1, W, x[i]);
    // Swimming is how it stays up: harder below its own level, and idler above.
    let work = clamp(0.45 + (y[i] - homeY[i] * H) / 0.12, 0.1, 1);
    // One that has to climb points up: leaning over, its beat would not hold it.
    want = clamp(want, -1.4, 1.4) * (1 - 0.7 * smoothstep(0.6, 1, work));
    let quick = 1;
    let pulled = 0;
    if (hand.light > 0) {
      const dx = hand.x - x[i];
      const dy = hand.y - y[i];
      const far = Math.sqrt(dx * dx + dy * dy);
      // Not from right beside it, where the way there swings about.
      const pull = hand.light * smoothstep(1.2 * r, 3 * r, far);
      // Aimed above the light by as much as it sinks on the way, or it arrives underneath.
      want += shortest(Math.atan2(dx / far, 0.7 - dy / far) - want) * pull;
      work = lerp(work, clamp((far - 1.5 * r) / (5 * r), 0.1, 1), hand.light);
      quick += pull;
      pulled = pull;
    }
    eager[i] = damp(eager[i], pulled, 1.5, dt);
    effort[i] = damp(effort[i], work, 0.8, dt);

    spin[i] = damp(spin[i], 0, 3, dt);
    const tip = (sin * flowY + cos * flowX) * TIP;
    turn[i] += shortest(want - turn[i]) * (1 - Math.exp(-TURN * quick * dt)) + (spin[i] + tip) * dt;
    turn[i] = shortest(turn[i]);

    fire[i] = damp(fire[i], 0, 0.9, dt);
    lit[i] = damp(lit[i], fire[i], 9, dt);
    since[i] += dt;
  };

  const bloom: Bloom = {
    get count() {
      return wanted;
    },
    get wide() {
      return W;
    },
    get high() {
      return H;
    },
    get water() {
      return water;
    },
    get time() {
      return time;
    },
    order,
    x,
    y,
    px,
    py,
    vx,
    vy,
    turn,
    phase,
    size,
    depth,
    lit,
    since,
    shown,
    tint,
    nx,
    ny,
    ox,
    oy,
    mx,
    my,
    mz,
    spark,
    ringX,
    ringY,
    ringAge,

    setCount(next) {
      wanted = clamp(Math.round(next), 0, MAX_JELLIES);
    },

    reshape(nextWide, nextHigh) {
      const fx = nextWide / W;
      const fy = nextHigh / H;
      for (let i = 0; i < MAX_JELLIES; i++) {
        if (parked[i]) continue;
        // Each keeps its place in the tank, and its threads go along as they were.
        const dx = x[i] * (fx - 1);
        const dy = y[i] * (fy - 1);
        x[i] += dx;
        y[i] += dy;
        px[i] += dx;
        py[i] += dy;
        for (let n = i * NODES; n < (i + 1) * NODES; n++) {
          nx[n] += dx;
          ny[n] += dy;
          ox[n] += dx;
          oy[n] += dy;
        }
      }
      for (let m = 0; m < MOTES; m++) {
        mx[m] *= fx;
        my[m] *= fy;
      }
      for (let k = 0; k < RINGS; k++) {
        ringX[k] *= fx;
        ringY[k] *= fy;
      }
      W = nextWide;
      H = nextHigh;
      water = createWater(W, H);
    },

    stir(x0, y0, x1, y1, dt) {
      const dx = x1 - x0;
      const dy = y1 - y0;
      const far = Math.sqrt(dx * dx + dy * dy);
      if (far < 1e-7 || dt <= 0) return;
      // A hand is not a paddle: the water gets some of its speed, and no more than so much.
      const speed = Math.min(far / dt, 3) * 0.6;
      water.push(x0, y0, x1, y1, (dx / far) * speed, (dy / far) * speed, 0.11, 0.5);
    },

    touch(tx, ty) {
      ringX[nextRing] = tx;
      ringY[nextRing] = ty;
      ringAge[nextRing] = 0;
      ringMet[nextRing] = 0;
      nextRing = (nextRing + 1) % RINGS;
      water.burst(tx, ty, 0.2, 0.35);
    },

    step(dt, hand, nextBig, nextLong, heard = SILENCE) {
      big = nextBig;
      long = nextLong;
      time += dt;
      water.step(dt);
      // The near ones first, so that a beat is seen to go through the bloom.
      if (heard.beat) {
        for (let i = 0; i < MAX_JELLIES; i++) due[i] = 0.01 + (1 - depth[i]) * BEAT_CROSSES;
      }
      // A high note is a glint here and there, more of them the more of it there is.
      if (heard.treble > 0) {
        for (let n = Math.floor(heard.treble * 360 * dt + rng.next()); n > 0; n--) {
          const m = rng.int(0, MOTES);
          spark[m] = Math.max(spark[m], 0.35 + 0.65 * heard.treble);
        }
      }

      for (let i = 0; i < MAX_JELLIES; i++) {
        const here = i < wanted;
        if (parked[i]) {
          if (!here) continue;
          place(i, true);
        }
        shown[i] = damp(shown[i], here ? 1 : 0, here ? 1.2 : 1.6, dt);
        if (!here && shown[i] < 0.004) {
          shown[i] = 0;
          parked[i] = 1;
          continue;
        }
        size[i] = sizeOf(i);
        swim(i, dt, hand, heard);
      }

      // Two that are as near as each other do not swim through one another.
      for (let i = 1; i < MAX_JELLIES; i++) {
        if (parked[i]) continue;
        for (let j = 0; j < i; j++) {
          if (parked[j] || Math.abs(depth[i] - depth[j]) > 0.3) continue;
          const dx = x[i] - x[j];
          const dy = y[i] - y[j];
          const room = (size[i] + size[j]) * 1.3;
          const far = Math.sqrt(dx * dx + dy * dy);
          if (far >= room || far < 1e-6) continue;
          const apart = ((1 - far / room) * 0.25 * dt) / far;
          vx[i] += dx * apart;
          vy[i] += dy * apart;
          vx[j] -= dx * apart;
          vy[j] -= dy * apart;
        }
      }

      for (let i = 0; i < MAX_JELLIES; i++) if (!parked[i]) threads(i, dt);

      for (let m = 0; m < MOTES; m++) {
        water.at(mx[m], my[m]);
        const carried = 0.55 + 0.45 * mz[m];
        mx[m] += (water.ux * carried + 0.004 * Math.sin(time * 0.3 + m)) * dt;
        my[m] += (water.uy * carried + 0.005 + 0.01 * mz[m]) * dt;
        // What leaves at one side comes back at the other: the same water, from further on.
        if (mx[m] < -0.03) mx[m] += W + 0.06;
        else if (mx[m] > W + 0.03) mx[m] -= W + 0.06;
        if (my[m] < -0.03) my[m] += H + 0.06;
        else if (my[m] > H + 0.03) my[m] -= H + 0.06;
        const speed = Math.sqrt(water.ux * water.ux + water.uy * water.uy);
        const alight = clamp((speed - SPARK_AT) / 0.7, 0, 1);
        spark[m] = Math.max(damp(spark[m], 0, 1.4, dt), alight);
      }

      for (let k = 0; k < RINGS; k++) {
        if (ringAge[k] < 0) continue;
        const from = ringAge[k] * TOUCH_SPEED;
        ringAge[k] += dt;
        const to = ringAge[k] * TOUCH_SPEED;
        if (from > TOUCH_REACH) {
          ringAge[k] = -1;
          continue;
        }
        for (let i = 0; i < MAX_JELLIES; i++) {
          if (parked[i]) continue;
          if (ringMet[k] & (1 << i)) continue;
          const far = Math.hypot(x[i] - ringX[k], y[i] - ringY[k]);
          if (far >= to || far >= TOUCH_REACH) continue;
          ringMet[k] |= 1 << i;
          startle(i, 1 - (far / TOUCH_REACH) ** 2, ringX[k], ringY[k]);
        }
        for (let m = 0; m < MOTES; m++) {
          const far = Math.hypot(mx[m] - ringX[k], my[m] - ringY[k]);
          if (far < from || far >= to || far >= TOUCH_REACH) continue;
          spark[m] = Math.max(spark[m], 0.9 * (1 - (far / TOUCH_REACH) ** 2));
        }
      }
    },
  };

  for (let i = 0; i < wanted; i++) place(i, false);
  // So that it opens in the middle of things, with every thread already trailing.
  const still = restingHand();
  for (let n = 0; n < 180; n++) bloom.step(1 / 60, still, big, long);
  time = 0;
  return bloom;
}
