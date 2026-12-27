import { TAU, clamp, damp, lerp, type Rng } from '@sdk';

/**
 * The tank: water over a bed of gravel, and the fish in it. Nothing here draws.
 *
 * Lengths are in units of the tank's own: its width times its height is always
 * ten thousand of them, so a fish is the same share of the glass in a tall
 * window as in a wide one. A fish cannot slide sideways or back up. It has a
 * way it faces, a tilt and a speed, and gets anywhere by turning round and
 * swimming, which is most of what makes it look like a fish.
 */

export interface Species {
  name: string;
  /** From its nose to the end of its tail. */
  length: number;
  /** How fast it swims with nowhere to be, in units a second. */
  cruise: number;
  /** The part of the water it keeps to: 0 is the surface and 1 the gravel. */
  top: number;
  bottom: number;
  /** How closely it keeps with its own kind, from 0 to 1. */
  shoal: number;
  /** How hard it bolts at a tap on the glass. */
  nerve: number;
  /** It feeds off the gravel. */
  grubs: boolean;
  /** The steepest it points up or down, in radians. */
  tilt: number;
  /** Beats of its tail to one length swum. */
  beat: number;
  /** How far its fins reach above and below its middle, in lengths. */
  high: number;
  deep: number;
  /** How many colours it comes in. */
  looks: number;
}

export const SPECIES: readonly Species[] = [
  {
    name: 'neon tetra',
    length: 5.8,
    cruise: 9,
    top: 0.32,
    bottom: 0.8,
    shoal: 1,
    nerve: 1.25,
    grubs: false,
    tilt: 0.5,
    beat: 1.5,
    high: 0.2,
    deep: 0.2,
    looks: 1,
  },
  {
    name: 'tiger barb',
    length: 8,
    cruise: 8,
    top: 0.4,
    bottom: 0.88,
    shoal: 0.6,
    nerve: 1,
    grubs: false,
    tilt: 0.5,
    beat: 1.3,
    high: 0.3,
    deep: 0.3,
    looks: 1,
  },
  {
    name: 'angelfish',
    length: 13.5,
    cruise: 4,
    top: 0.2,
    bottom: 0.66,
    shoal: 0,
    nerve: 0.6,
    grubs: false,
    tilt: 0.28,
    beat: 0.9,
    high: 0.62,
    deep: 0.66,
    looks: 2,
  },
  {
    name: 'dwarf gourami',
    length: 9.5,
    cruise: 4.5,
    top: 0.03,
    bottom: 0.4,
    shoal: 0,
    nerve: 0.8,
    grubs: false,
    tilt: 0.38,
    beat: 1,
    high: 0.3,
    deep: 0.34,
    looks: 1,
  },
  {
    name: 'corydoras',
    length: 7.4,
    cruise: 6,
    top: 1,
    bottom: 1,
    shoal: 0,
    nerve: 1,
    grubs: true,
    tilt: 0.32,
    beat: 1.6,
    high: 0.3,
    deep: 0.17,
    looks: 1,
  },
  {
    name: 'guppy',
    length: 7,
    cruise: 6,
    top: 0.05,
    bottom: 0.55,
    shoal: 0.3,
    nerve: 1.1,
    grubs: false,
    tilt: 0.5,
    beat: 1.7,
    high: 0.24,
    deep: 0.24,
    looks: 3,
  },
];

/**
 * The kind of each fish in the order they are put in, so that any number of
 * them is a fair mix and has the tetras to make a shoal of.
 */
export const ORDER: readonly number[] = [
  0, 0, 0, 2, 4, 1, 0, 0, 5, 1, 3, 4, 0, 0, 1, 5, 2, 0, 0, 1, 4, 3, 5, 1,
];

export const MAX_FISH = 48;
export const MAX_FOOD = 260;
export const MAX_BUBBLES = 200;
export const RINGS = 12;
/** Seconds a ring on the glass lasts. */
export const RING = 0.75;
/** Colours a flake of food comes in. */
export const FLAKES = 4;

/** How fast a flake sinks, in units a second. */
const SINK = 3.2;
/** Seconds a flake lies on the gravel before it is gone. */
const LIES = 45;
/** How far off a fish sees a flake. */
const SIGHT = 85;
/** How far a tap on the glass is felt, and a finger held against it. */
const TAP = 36;
const FINGER = 17;
/** Bubbles a second from the air stone. */
const AIR = 13;

export interface Fish {
  kind: number;
  /** Which of its kind's colours it is. */
  look: number;
  x: number;
  y: number;
  /** How far back it is: 0 at the front glass, 1 at the back. */
  z: number;
  /** Which way it shows: 1 to the right, -1 to the left, between as it turns. */
  face: number;
  /** The way it means to face, 1 or -1. */
  way: number;
  /** Nose down, in radians. */
  tilt: number;
  speed: number;
  /** Where its tail is in its beat, in radians, and how hard it beats. */
  phase: number;
  beat: number;
  /** Its size against others of its kind. */
  scale: number;
  /** From 0, not there, to 1. A fish comes forward out of the murk and goes back into it. */
  shown: number;
  leaving: boolean;
  /** Where it is making for when it has nothing else to do. */
  homeX: number;
  homeShare: number;
  /** Its own place in the shoal. */
  offX: number;
  offY: number;
  /** Seconds until it thinks again, and until it may turn round again. */
  think: number;
  turn: number;
  /** The flake it is after, or -1. */
  after: number;
  /** Seconds of fright left, and where the fright came from. */
  fright: number;
  fromX: number;
  fromY: number;
  /** Seconds since it last swallowed. */
  gulp: number;
  /** Its own pace against its kind's. */
  pace: number;
}

export interface Tank {
  readonly width: number;
  readonly height: number;
  /** Where the water ends and the air begins. */
  readonly surface: number;
  /** Where the air stone sits. */
  readonly stone: number;
  /** How far down the top of the gravel is, at a place across the tank. */
  bed(x: number): number;
  /** Every fish, in the order they were put in, and from the back to the front. */
  readonly fish: Fish[];
  readonly byDepth: Fish[];
  /** How many fish there are, not counting those on their way out. */
  readonly count: number;
  readonly foodX: Float32Array;
  readonly foodY: Float32Array;
  readonly foodAge: Float32Array;
  readonly foodKind: Uint8Array;
  readonly foodLies: Uint8Array;
  readonly foodCount: number;
  readonly bubbleX: Float32Array;
  readonly bubbleY: Float32Array;
  readonly bubbleR: Float32Array;
  readonly bubbleCount: number;
  /** Rings on the glass where it was tapped. One older than RING is over. */
  readonly ringX: Float32Array;
  readonly ringY: Float32Array;
  readonly ringAge: Float32Array;
  readonly time: number;
  setFish(count: number): void;
  /** Move everything on. Light is from 0, the lamp out, to 1. */
  step(dt: number, bubbling: boolean, light: number): void;
  /** A pinch of food let go at a place. */
  pinch(x: number, y: number): void;
  /** Food sprinkled along a way, after a pinch. */
  feed(x0: number, y0: number, x1: number, y1: number): void;
  /** A tap on the glass. */
  tap(x: number, y: number): void;
  /** A finger kept against the glass, with how it moved, and taken off it. */
  hold(x0: number, y0: number, x1: number, y1: number): void;
  letGo(): void;
  /** The same tank behind a window of another shape. */
  reshape(aspect: number): void;
}

export function createTank(aspect: number, rng: Rng, bubbling = true): Tank {
  let width = 100;
  let height = 100;
  const size = (shape: number): void => {
    const k = Math.sqrt(clamp(shape, 0.4, 3));
    width = 100 * k;
    height = 100 / k;
  };
  size(aspect);
  const surface = 3.4;

  // Given across the tank as a share of its width, so that the gravel keeps its
  // shape when the window changes.
  const bed = (x: number): number => {
    const u = x / width;
    return height - (8.5 + 2.1 * Math.sin(u * 6.1 + 1) + Math.sin(u * 13.7 + 4));
  };

  const fish: Fish[] = [];
  const byDepth: Fish[] = [];
  let count = 0;
  let time = 0;

  const foodX = new Float32Array(MAX_FOOD);
  const foodY = new Float32Array(MAX_FOOD);
  const foodAge = new Float32Array(MAX_FOOD);
  const foodSway = new Float32Array(MAX_FOOD);
  const foodKind = new Uint8Array(MAX_FOOD);
  const foodLies = new Uint8Array(MAX_FOOD);
  let foodCount = 0;
  /** How far a hand has gone since its last flake. */
  let sprinkled = 0;

  const bubbleX = new Float32Array(MAX_BUBBLES);
  const bubbleY = new Float32Array(MAX_BUBBLES);
  const bubbleR = new Float32Array(MAX_BUBBLES);
  const bubbleFrom = new Float32Array(MAX_BUBBLES);
  const bubbleAge = new Float32Array(MAX_BUBBLES);
  let bubbleCount = 0;
  let air = 0;

  const ringX = new Float32Array(RINGS);
  const ringY = new Float32Array(RINGS);
  const ringAge = new Float32Array(RINGS).fill(RING);

  let fingerOn = false;
  let fingerX = 0;
  let fingerY = 0;
  let trailed = 0;

  const kinds = SPECIES.length;
  /** Where each shoal is making for. */
  const shoalX = new Float32Array(kinds);
  const shoalShare = new Float32Array(kinds);
  const shoalThink = new Float32Array(kinds);

  /** The highest and lowest the middle of a fish can be, at a place. */
  const roof = (f: Fish): number => surface + SPECIES[f.kind].high * SPECIES[f.kind].length + 0.4;
  const floor = (f: Fish, x: number): number =>
    bed(clamp(x, 0, width)) - SPECIES[f.kind].deep * SPECIES[f.kind].length * f.scale - 0.1;
  /** A height in the water for a fish, as a share of what it has. */
  const level = (f: Fish, x: number, share: number): number => lerp(roof(f), floor(f, x), share);

  // The fish ------------------------------------------------------------------

  const spawn = (kind: number, there: boolean): Fish => {
    const s = SPECIES[kind];
    const f: Fish = {
      kind,
      // Its kind's colours are taken in turn, so that two angelfish are not alike.
      // One on its way out has given its colour up.
      look:
        fish.reduce((sum, other) => sum + (other.kind === kind && !other.leaving ? 1 : 0), 0) %
        s.looks,
      x: rng.range(8, width - 8),
      y: 0,
      z: rng.range(0.04, 0.96),
      face: 1,
      way: rng.next() < 0.5 ? -1 : 1,
      tilt: 0,
      speed: s.cruise * 0.5,
      phase: rng.range(0, TAU),
      beat: 0.5,
      scale: rng.range(0.86, 1.1),
      shown: there ? 1 : 0,
      leaving: false,
      homeX: 0,
      homeShare: rng.range(s.top, s.bottom),
      offX: 0,
      offY: 0,
      think: rng.range(0, 2),
      turn: 0,
      after: -1,
      fright: 0,
      fromX: 0,
      fromY: 0,
      gulp: 9,
      pace: rng.range(0.85, 1.15),
    };
    f.face = f.way;
    if (s.shoal > 0 && shoalThink[kind] > 0) {
      // With the others of its kind, if there are any.
      f.x = clamp(shoalX[kind] + rng.range(-12, 12), 6, width - 6);
      f.homeShare = clamp(shoalShare[kind] + rng.range(-0.1, 0.1), s.top, s.bottom);
    }
    f.homeX = f.x;
    f.y = level(f, f.x, f.homeShare);
    return f;
  };

  const add = (f: Fish): void => {
    fish.push(f);
    let at = 0;
    while (at < byDepth.length && byDepth[at].z >= f.z) at++;
    byDepth.splice(at, 0, f);
  };

  const ponder = (f: Fish): void => {
    const s = SPECIES[f.kind];
    if (s.shoal > 0) {
      const loose = 1 - s.shoal;
      f.offX = rng.range(-1, 1) * (7 + 12 * loose);
      f.offY = rng.range(-1, 1) * (3.2 + 5 * loose);
      f.think = rng.range(2, 5);
      return;
    }
    if (s.grubs) {
      // Along the gravel in short runs, with a rest between.
      f.homeX = clamp(f.x + rng.range(-1, 1) * rng.range(4, 30), 5, width - 5);
      f.think = rng.range(1.5, 5);
      return;
    }
    if (rng.next() < 0.35) {
      f.homeX = clamp(f.x + rng.range(-9, 9), 6, width - 6);
    } else {
      f.homeX = rng.range(8, width - 8);
      f.homeShare = rng.range(s.top, s.bottom);
    }
    f.think = rng.range(3, 9);
  };

  /** The flake a fish would soonest have, or -1. */
  const choose = (f: Fish): number => {
    const s = SPECIES[f.kind];
    let best = -1;
    let least = SIGHT;
    for (let n = 0; n < foodCount; n++) {
      const dx = foodX[n] - f.x;
      const dy = (foodY[n] - f.y) * 1.3;
      let far = Math.sqrt(dx * dx + dy * dy);
      // Each to its own table: what lies on the gravel is first of all for
      // those that live there, and what is sinking for the rest.
      if (s.grubs !== (foodLies[n] === 1)) far *= s.grubs ? 3 : 2.2;
      if (far < least) {
        least = far;
        best = n;
      }
    }
    return best;
  };

  const eat = (n: number): void => {
    const last = --foodCount;
    foodX[n] = foodX[last];
    foodY[n] = foodY[last];
    foodAge[n] = foodAge[last];
    foodSway[n] = foodSway[last];
    foodKind[n] = foodKind[last];
    foodLies[n] = foodLies[last];
  };

  const swim = (f: Fish, dt: number, light: number): void => {
    const s = SPECIES[f.kind];
    const long = s.length * f.scale;
    f.think -= dt;
    f.turn -= dt;
    f.gulp += dt;

    if (fingerOn) {
      const dx = f.x - fingerX;
      const dy = f.y - fingerY;
      if (dx * dx + dy * dy < FINGER * FINGER) {
        f.fright = Math.max(f.fright, 0.4);
        f.fromX = fingerX;
        f.fromY = fingerY;
        f.after = -1;
      }
    }

    // Where it would like to be, and how fast it would go there.
    let tx: number;
    let ty: number;
    let want: number;
    const scared = f.fright > 0;
    if (scared) {
      f.fright -= dt;
      const dx = f.x - f.fromX;
      const dy = (f.y - f.fromY) * 0.6;
      const far = Math.hypot(dx, dy) || 1;
      tx = f.x + (dx / far) * 30;
      ty = f.y + (dy / far) * 30;
      want = s.cruise * (2.2 + 2.4 * Math.min(1, f.fright)) * s.nerve;
      if (f.fright <= 0) f.think = 0;
    } else {
      if (f.after >= foodCount) f.after = -1;
      if (f.think <= 0) {
        f.after = foodCount > 0 ? choose(f) : -1;
        if (f.after >= 0) f.think = rng.range(0.2, 0.45);
        else ponder(f);
      }
      if (f.after >= 0) {
        tx = foodX[f.after];
        ty = foodY[f.after];
        const far = Math.hypot(tx - f.x, ty - f.y);
        want = s.cruise * (s.grubs ? 1.9 : 2.5) * clamp(far / 3, 0.5, 1);
      } else {
        if (s.shoal > 0) {
          tx = shoalX[f.kind] + f.offX;
          ty = level(f, tx, shoalShare[f.kind]) + f.offY;
        } else {
          tx = f.homeX;
          ty = level(f, tx, f.homeShare);
        }
        const far = Math.hypot(tx - f.x, ty - f.y);
        // It idles when it is there, and the lamp going down slows the lot.
        want = s.cruise * f.pace * clamp(far / 8, 0.12, 1) * (0.5 + 0.5 * light);
      }
    }
    tx = clamp(tx, long * 0.6, width - long * 0.6);
    ty = clamp(ty, roof(f), floor(f, tx));

    const dx = tx - f.x;
    const dy = ty - f.y;
    // Round it goes, when what it wants is well behind it.
    if (dx * f.way < -Math.max(1.2, long * 0.5) && (f.turn <= 0 || scared)) {
      f.way = -f.way;
      f.turn = 0.9;
    }
    if (f.x < long * 0.6) f.way = 1;
    if (f.x > width - long * 0.6) f.way = -1;
    const round = (scared ? 6.5 : 2.6) * dt;
    f.face = f.face < f.way ? Math.min(f.way, f.face + round) : Math.max(f.way, f.face - round);
    const facing = Math.max(0, f.face * f.way);

    const far = Math.hypot(dx, dy);
    const steep = clamp(Math.atan2(dy, Math.abs(dx) + long * 0.5), -s.tilt, s.tilt);
    f.tilt = damp(f.tilt, steep * Math.min(1, far) * facing, 3.2, dt);
    want *= 0.15 + 0.85 * facing;
    f.speed = damp(f.speed, want, want > f.speed ? 3.6 : 1.5, dt);

    f.x += f.face * Math.cos(f.tilt) * f.speed * dt;
    // Its fins take it up and down a little with no tilt at all.
    f.y += (Math.sin(f.tilt) * f.speed + clamp(dy, -1, 1) * s.cruise * 0.14) * dt;
    f.x = clamp(f.x, long * 0.3, width - long * 0.3);
    f.y = clamp(f.y, roof(f), floor(f, f.x));

    f.phase = (f.phase + dt * TAU * (0.8 + (f.speed / long) * s.beat)) % TAU;
    f.beat = damp(f.beat, clamp(0.22 + f.speed / (s.cruise * 2.4), 0.22, 1), 5, dt);

    if (f.after >= 0 && f.after < foodCount) {
      const reach = long * 0.46 * f.face;
      const mx = f.x + reach * Math.cos(f.tilt) - foodX[f.after];
      const my = f.y + Math.abs(reach) * Math.sin(f.tilt) - foodY[f.after];
      const mouth = 0.9 + long * 0.07;
      if (mx * mx + my * my < mouth * mouth) {
        eat(f.after);
        f.after = -1;
        f.gulp = 0;
        f.think = rng.range(0.05, 0.2);
      }
    }
  };

  /** Fish at the same depth keep a little apart. */
  const jostle = (dt: number): void => {
    for (let a = 0; a < fish.length; a++) {
      const one = fish[a];
      for (let b = a + 1; b < fish.length; b++) {
        const other = fish[b];
        if (Math.abs(one.z - other.z) > 0.3) continue;
        const room =
          (SPECIES[one.kind].length * one.scale + SPECIES[other.kind].length * other.scale) * 0.36;
        const dx = other.x - one.x;
        const dy = (other.y - one.y) * 1.8;
        const far = Math.sqrt(dx * dx + dy * dy);
        if (far >= room || far === 0) continue;
        const push = ((room - far) / far) * 1.6 * dt;
        one.x -= dx * push;
        one.y -= dy * push * 0.5;
        other.x += dx * push;
        other.y += dy * push * 0.5;
      }
    }
  };

  const shoals = (dt: number): void => {
    for (let kind = 0; kind < kinds; kind++) {
      const s = SPECIES[kind];
      if (s.shoal === 0) continue;
      shoalThink[kind] -= dt;
      if (shoalThink[kind] > 0) continue;
      shoalX[kind] = rng.range(12, width - 12);
      shoalShare[kind] = rng.range(s.top, s.bottom);
      shoalThink[kind] = rng.range(5, 12);
    }
  };

  // Food, bubbles and rings -----------------------------------------------------

  const drop = (x: number, y: number): void => {
    if (foodCount === MAX_FOOD) return;
    const n = foodCount++;
    foodX[n] = clamp(x, 1, width - 1);
    foodY[n] = clamp(y, surface + 0.3, bed(foodX[n]) - 0.3);
    foodAge[n] = 0;
    foodSway[n] = rng.range(0, TAU);
    foodKind[n] = rng.int(0, FLAKES);
    foodLies[n] = 0;
  };

  const sink = (dt: number): void => {
    for (let n = foodCount - 1; n >= 0; n--) {
      foodAge[n] += dt;
      if (foodLies[n] === 1) {
        if (foodAge[n] > LIES) eat(n);
        continue;
      }
      // A flake comes down like a leaf, from side to side.
      foodX[n] = clamp(
        foodX[n] + Math.cos(foodAge[n] * 2.3 + foodSway[n]) * 0.9 * dt,
        1,
        width - 1,
      );
      foodY[n] += SINK * (1 + 0.2 * Math.sin(foodSway[n] * 3)) * dt;
      const down = bed(foodX[n]) - 0.3;
      if (foodY[n] < down) continue;
      foodY[n] = down;
      foodLies[n] = 1;
      foodAge[n] = 0;
    }
  };

  const stone = (): number => width * 0.83;

  const bubble = (dt: number, bubbling: boolean): void => {
    if (bubbling) air += AIR * dt;
    while (air >= 1) {
      air -= 1;
      if (bubbleCount === MAX_BUBBLES) continue;
      const n = bubbleCount++;
      bubbleFrom[n] = stone() + rng.range(-0.8, 0.8);
      bubbleX[n] = bubbleFrom[n];
      bubbleY[n] = bed(stone()) - 1.2;
      bubbleR[n] = rng.range(0.2, 0.62);
      bubbleAge[n] = rng.range(0, 1);
    }
    for (let n = bubbleCount - 1; n >= 0; n--) {
      bubbleAge[n] += dt;
      bubbleY[n] -= (8 + bubbleR[n] * 17) * dt;
      // They wander more the higher they are.
      const wide = Math.min(1.6, 0.25 + (bed(stone()) - bubbleY[n]) * 0.03);
      bubbleX[n] = bubbleFrom[n] + Math.sin(bubbleAge[n] * 5 + bubbleFrom[n] * 9) * wide;
      if (bubbleY[n] > surface + bubbleR[n]) continue;
      const last = --bubbleCount;
      bubbleX[n] = bubbleX[last];
      bubbleY[n] = bubbleY[last];
      bubbleR[n] = bubbleR[last];
      bubbleFrom[n] = bubbleFrom[last];
      bubbleAge[n] = bubbleAge[last];
    }
  };

  const ring = (x: number, y: number): void => {
    let oldest = 0;
    for (let n = 1; n < RINGS; n++) if (ringAge[n] > ringAge[oldest]) oldest = n;
    ringX[oldest] = x;
    ringY[oldest] = y;
    ringAge[oldest] = 0;
  };

  for (let kind = 0; kind < kinds; kind++) {
    shoalX[kind] = rng.range(12, width - 12);
    shoalShare[kind] = rng.range(SPECIES[kind].top, SPECIES[kind].bottom);
    shoalThink[kind] = rng.range(3, 8);
  }
  // The air has been on a while.
  for (let n = 0; n < 300; n++) bubble(1 / 60, bubbling);

  return {
    get width() {
      return width;
    },
    get height() {
      return height;
    },
    surface,
    get stone() {
      return stone();
    },
    bed,
    fish,
    byDepth,
    get count() {
      return count;
    },
    foodX,
    foodY,
    foodAge,
    foodKind,
    foodLies,
    get foodCount() {
      return foodCount;
    },
    bubbleX,
    bubbleY,
    bubbleR,
    get bubbleCount() {
      return bubbleCount;
    },
    ringX,
    ringY,
    ringAge,
    get time() {
      return time;
    },

    setFish(wanted) {
      const target = clamp(Math.round(wanted), 0, MAX_FISH);
      while (count < target) {
        // A tank is full of fish when it is first seen. After that they come.
        add(spawn(ORDER[count % ORDER.length], time === 0));
        count++;
      }
      for (let n = fish.length - 1; n >= 0 && count > target; n--) {
        if (fish[n].leaving) continue;
        fish[n].leaving = true;
        count--;
      }
    },

    step(dt, bubbling, light) {
      time += dt;
      sink(dt);
      bubble(dt, bubbling);
      for (let n = 0; n < RINGS; n++) if (ringAge[n] < RING) ringAge[n] += dt;
      shoals(dt);
      for (let n = fish.length - 1; n >= 0; n--) {
        const f = fish[n];
        f.shown = clamp(f.shown + (f.leaving ? -dt : dt) * 0.8, 0, 1);
        if (f.leaving && f.shown === 0) {
          fish.splice(n, 1);
          byDepth.splice(byDepth.indexOf(f), 1);
          continue;
        }
        swim(f, dt, light);
      }
      jostle(dt);
      for (const f of fish) {
        f.x = clamp(f.x, 1, width - 1);
        f.y = clamp(f.y, roof(f), floor(f, f.x));
      }
    },

    pinch(x, y) {
      sprinkled = 0;
      for (let n = 0; n < 6; n++) drop(x + rng.normal() * 1.5, y + rng.normal() * 0.9);
    },

    feed(x0, y0, x1, y1) {
      if (foodCount === MAX_FOOD) return;
      // Only the part of the way that is over the glass counts: a hand beside
      // the tank drops nothing, rather than heaping food against the wall.
      const dx = x1 - x0;
      const dy = y1 - y0;
      let enter = 0;
      let leave = 1;
      if (dx !== 0) {
        enter = Math.max(enter, Math.min(-x0 / dx, (width - x0) / dx));
        leave = Math.min(leave, Math.max(-x0 / dx, (width - x0) / dx));
      } else if (x0 < 0 || x0 > width) return;
      if (dy !== 0) {
        enter = Math.max(enter, Math.min(-y0 / dy, (height - y0) / dy));
        leave = Math.min(leave, Math.max(-y0 / dy, (height - y0) / dy));
      } else if (y0 < 0 || y0 > height) return;
      const far = Math.hypot(dx, dy) * (leave - enter);
      if (far <= 0) return;
      const ax = x0 + dx * enter;
      const ay = y0 + dy * enter;
      const bx = x0 + dx * leave;
      const by = y0 + dy * leave;
      sprinkled += far;
      while (sprinkled >= 2.4) {
        sprinkled -= 2.4;
        const t = 1 - sprinkled / far;
        drop(lerp(ax, bx, t) + rng.normal() * 0.7, lerp(ay, by, t) + rng.normal() * 0.7);
      }
    },

    tap(x, y) {
      ring(x, y);
      for (const f of fish) {
        const far = Math.hypot(f.x - x, f.y - y);
        if (far >= TAP) continue;
        f.fright = (0.45 + 0.9 * (1 - far / TAP)) * SPECIES[f.kind].nerve;
        f.fromX = x;
        f.fromY = y;
        f.after = -1;
      }
    },

    hold(x0, y0, x1, y1) {
      if (!fingerOn) trailed = 0;
      // A finger drawn along the glass leaves rings behind it.
      trailed += Math.hypot(x1 - x0, y1 - y0);
      if (trailed >= 5) {
        trailed = 0;
        ring(x1, y1);
      }
      fingerOn = true;
      fingerX = x1;
      fingerY = y1;
    },

    letGo() {
      fingerOn = false;
    },

    reshape(shape) {
      // Each thing keeps its place across the glass and its share of the water
      // under it, so what lay on the gravel still does. Its fields hold those
      // shares for a moment, between the old shape and the new.
      const was = width;
      const share = (x: number, y: number): number => (y - surface) / (bed(x) - surface);
      const depth = (x: number, part: number): number => surface + part * (bed(x) - surface);
      for (const f of fish) {
        f.y = share(f.x, f.y);
        f.x /= was;
        f.homeX /= was;
      }
      for (let n = 0; n < foodCount; n++) {
        foodY[n] = share(foodX[n], foodY[n]);
        foodX[n] /= was;
      }
      for (let n = 0; n < bubbleCount; n++) {
        bubbleY[n] = share(bubbleX[n], bubbleY[n]);
        bubbleX[n] -= stone();
        bubbleFrom[n] -= stone();
      }
      for (let kind = 0; kind < kinds; kind++) shoalX[kind] /= was;
      size(shape);
      for (const f of fish) {
        f.x *= width;
        f.homeX *= width;
        f.y = depth(f.x, f.y);
      }
      for (let n = 0; n < foodCount; n++) {
        foodX[n] *= width;
        foodY[n] = foodLies[n] === 1 ? bed(foodX[n]) - 0.3 : depth(foodX[n], foodY[n]);
      }
      for (let n = 0; n < bubbleCount; n++) {
        bubbleX[n] += stone();
        bubbleFrom[n] += stone();
        bubbleY[n] = depth(bubbleX[n], bubbleY[n]);
      }
      for (let kind = 0; kind < kinds; kind++) shoalX[kind] *= width;
      // A ring or a finger was at a place on the old glass.
      ringAge.fill(RING);
      fingerOn = false;
    },
  };
}
