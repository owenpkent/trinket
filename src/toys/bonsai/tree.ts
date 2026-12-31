import { clamp, type Rng } from '@sdk';

/**
 * The tree, as numbers. A unit is roughly the height of the trunk's first third:
 * the whole tree stands about 1.6 tall, with its foot at 0, 0 and y going up.
 *
 * It is made of segments, each turned by its own angle from the one it grows out
 * of. A segment knows only that turn and its length, so bending one joint carries
 * everything beyond it along, and a cut piece falls in one piece.
 */

export const MAX_NODES = 1800;
/** Leaves a segment has room for. */
export const SLOTS = 6;
/** How thick the thinnest twig is, at its end. */
export const TWIG = 0.0045;

const MAX_PIECES = 10;
const UP = Math.PI / 2;
const ROOT = -1;
const FREE = -2;

/**
 * Thickness adds up toward the foot: a limb's thickness, raised to this, is the
 * sum of that of what it carries. Two would keep the area of the wood, as in a
 * real tree. A little less makes the fat trunk a bonsai is grown for.
 */
const PIPE = 1.8;
/** How fast a shoot lengthens, in units a second. */
const PACE = 0.022;
/** The first segment of a trunk, a branch, a side branch and a twig. */
const LENGTH = [0.1, 0.075, 0.08, 0.058];
/** Each segment after it is this much of the one before. */
const SHORTER = [0.95, 0.96, 0.9, 0.9];
/** The most joints one pull is shared among. */
const CHAIN = 48;
/** How far a joint can be bent from its grain, in radians. */
const SUPPLE = 1;
/** Growth stops at these edges, so that the tree stays in its picture. */
const REACH = 1.32;
const CEILING = 1.7;

/** Segments kept back from growth. */
const ROOM = 48;
/** Seconds between one part of a grown tree and the next taking it into its head to grow. */
const RESTLESS = 2.5;
/** A grown tree stops budding from old wood at this many segments, and only its twigs grow on. */
const BUSHY = 1000;

const CONTINUED = 1;
const BRANCHED = 2;

/** Seconds of growing in which wired wood takes the shape it is held in. */
const SETTING = 30;
/** Seconds for wood with no wire on it to lose most of a bend it was given. */
const FORGETTING = 22;
/** How far a joint can be sprung from its rest, in radians. */
const LIMBER = 2.6;

const SPRING = 40;
const DRAG = 6;

/** The nearest way round from one angle to another. */
const around = (angle: number): number => {
  let a = angle % (Math.PI * 2);
  if (a > Math.PI) a -= Math.PI * 2;
  if (a < -Math.PI) a += Math.PI * 2;
  return a;
};

export interface Tree {
  /** Segments in use, parents before what grows from them. */
  readonly list: Int32Array;
  readonly live: number;
  /** What each grows out of. Less than 0: the foot of the tree, or of a piece cut off. */
  readonly parent: Int32Array;
  /** Where each segment begins and ends. */
  readonly bx: Float32Array;
  readonly by: Float32Array;
  readonly x: Float32Array;
  readonly y: Float32Array;
  /** Which way it points, and how far it has been blown from its rest. */
  readonly angle: Float32Array;
  readonly bend: Float32Array;
  /** How thick it is at its end, and where it begins. */
  readonly radius: Float32Array;
  readonly foot: Float32Array;
  readonly length: Float32Array;
  readonly full: Float32Array;
  /** 0 for the trunk, 3 for a twig. */
  readonly order: Uint8Array;
  /** 1 once it has been cut off, and is falling. */
  readonly loose: Uint8Array;
  /** Leaves, SLOTS to a segment. A size of 0 is a place with no leaf. */
  readonly leafAt: Float32Array;
  readonly leafTurn: Float32Array;
  readonly leafSize: Float32Array;
  /** How far out it is, 0 to 1, and how long until it buds again. */
  readonly leafOut: Float32Array;
  readonly leafWait: Float32Array;
  /** Two numbers of its own, 0 to 1: when it turns with the season, and whether it has a leaf then. */
  readonly leafWhen: Float32Array;
  readonly leafLuck: Float32Array;
  /** Which of four tones, whether it is in front of the wood, and which season it is in (255: none yet). */
  readonly leafTone: Uint8Array;
  readonly leafFront: Uint8Array;
  readonly leafKind: Uint8Array;
  /** 1 where wire is wound round a segment. */
  readonly wired: Uint8Array;

  /** Start again from a seedling, and grow it for this many seconds at once. */
  plant(seconds: number, habit?: Habit): void;
  /** One tick. `floor` is how far down a cut piece falls before it is gone. */
  step(dt: number, pace: number, breeze: number, floor: number): void;
  /** A hand passing at this place and speed, for the next step only. */
  brush(x: number, y: number, vx: number, vy: number): void;
  /** A breath of air from a place. */
  puff(x: number, y: number): void;
  /**
   * The segment at a place, or -1. `where` is then how far along it, 0 to 1. With
   * `prefer`, thicker kinds of limb win over thinner ones that are this much nearer.
   */
  hit(x: number, y: number, reach: number, prefer?: number): number;
  readonly where: number;
  /** Bend the wood so that this place on a segment goes toward the hand. */
  pull(node: number, where: number, x: number, y: number, dt: number): void;
  /** Cut a segment through. What is beyond falls, and the stub buds again. */
  cut(node: number, where: number): void;
  /**
   * Wind wire along the whole limb a segment is part of, or take it off again.
   * Says whether it is wired now.
   */
  wire(node: number): boolean;
  /** Remember the tree as it is now, to go back to. Only the last few are remembered. */
  keep(): void;
  /** Go back to the tree as it was last remembered. False if nothing is. */
  undo(): boolean;
  /** How many times `undo` would still do something. */
  readonly undos: number;
  /** Mark the limb a segment is part of, and nothing else. -1 marks nothing. */
  mark(node: number): void;
  readonly marked: Uint8Array;
  /** The hand has let go. Wood that no wire holds keeps its bend, and loses it slowly. */
  release(): void;
}

/** How one kind of tree grows. */
export interface Habit {
  /** Segments in a trunk after the first, fewest and most. */
  tall: readonly [number, number];
  /** How far a trunk may lean, and how much it winds, least and most. */
  lean: number;
  curl: readonly [number, number];
  /** How high a bough is held at the foot of the trunk, how much higher at the top, and how that varies. */
  lift: readonly [number, number, number];
  /** How many segments a bough at the foot has, and how many fewer one at the top. */
  bough: readonly [number, number];
  /** How far a spray leans out from straight up, in radians. */
  pad: number;
  /** Whether sprays and twigs hang down, and how many more segments each then has. */
  weep: boolean;
  trail: number;
  /** How long the segments of each kind of limb are, against the usual. */
  long: readonly [number, number, number, number];
}

/** The tree every other is a change from. */
export const HABIT: Habit = {
  tall: [14, 21],
  lean: 0.26,
  curl: [0.22, 0.75],
  lift: [-0.2, 0.7, 0.2],
  bough: [12, 9],
  pad: 0.85,
  weep: false,
  trail: 0,
  long: [1, 1, 1, 1],
};

/** How many things done to the tree can be taken back, one after another. */
export const UNDOS = 8;
/** The numbers kept with each, besides the lists. */
const KEPT = 13;
type Numbers = Float32Array | Int32Array | Uint16Array | Uint8Array | Int8Array;

export function createTree(rng: Rng): Tree {
  const parent = new Int32Array(MAX_NODES).fill(FREE);
  const order = new Uint8Array(MAX_NODES);
  /** How far along its own limb, and how many more segments the limb is to have. */
  const index = new Uint8Array(MAX_NODES);
  const more = new Uint8Array(MAX_NODES);
  const done = new Uint8Array(MAX_NODES);
  /** Which side its next shoot comes from, and which side of the tree its limb is on. */
  const side = new Int8Array(MAX_NODES);
  const hand = new Int8Array(MAX_NODES);
  const turn = new Float32Array(MAX_NODES);
  const length = new Float32Array(MAX_NODES);
  const full = new Float32Array(MAX_NODES);
  const radius = new Float32Array(MAX_NODES);
  const foot = new Float32Array(MAX_NODES);
  /** How high a branch is held, and how far up the trunk it left. */
  const lift = new Float32Array(MAX_NODES);
  /** Until its side shoot opens, and how much faster than usual it grows. */
  const wait = new Float32Array(MAX_NODES);
  /** Until a cut end starts to grow again. */
  const pause = new Float32Array(MAX_NODES);
  /** The turn the wood itself has: what it springs back to when nothing holds it. */
  const grain = new Float32Array(MAX_NODES);
  const wired = new Uint8Array(MAX_NODES);
  const marked = new Uint8Array(MAX_NODES);
  /** Whether it is to put out a shoot, and how many segments back the last one was. */
  const fertile = new Uint8Array(MAX_NODES);
  const gap = new Uint8Array(MAX_NODES);
  /** A pull, worked out along its chain of joints before any of them is moved. */
  const chain = new Int32Array(CHAIN);
  const chainTurn = new Float32Array(CHAIN);
  const chainX = new Float32Array(CHAIN);
  const chainY = new Float32Array(CHAIN);
  const vigour = new Float32Array(MAX_NODES);
  const bend = new Float32Array(MAX_NODES);
  const swing = new Float32Array(MAX_NODES);
  const phase = new Float32Array(MAX_NODES);
  const angle = new Float32Array(MAX_NODES);
  const bx = new Float32Array(MAX_NODES);
  const by = new Float32Array(MAX_NODES);
  const x = new Float32Array(MAX_NODES);
  const y = new Float32Array(MAX_NODES);
  const loose = new Uint8Array(MAX_NODES);
  const piece = new Int8Array(MAX_NODES).fill(-1);
  const carried = new Float32Array(MAX_NODES);

  const leafAt = new Float32Array(MAX_NODES * SLOTS);
  const leafTurn = new Float32Array(MAX_NODES * SLOTS);
  const leafSize = new Float32Array(MAX_NODES * SLOTS);
  const leafOut = new Float32Array(MAX_NODES * SLOTS);
  const leafWait = new Float32Array(MAX_NODES * SLOTS);
  const leafWhen = new Float32Array(MAX_NODES * SLOTS);
  const leafLuck = new Float32Array(MAX_NODES * SLOTS);
  const leafTone = new Uint8Array(MAX_NODES * SLOTS);
  const leafFront = new Uint8Array(MAX_NODES * SLOTS);
  const leafKind = new Uint8Array(MAX_NODES * SLOTS);

  const list = new Int32Array(MAX_NODES);
  const kids = new Uint16Array(MAX_NODES);
  const kidStart = new Int32Array(MAX_NODES);
  const kidNext = new Int32Array(MAX_NODES);
  const kidList = new Int32Array(MAX_NODES);
  const spare = new Int32Array(MAX_NODES);
  const going = new Uint8Array(MAX_NODES);
  let spares = 0;
  let top = 0;
  let live = 0;
  let stale = false;

  /** Pieces that have been cut off, each falling as one. */
  const pieceNode = new Int32Array(MAX_PIECES).fill(-1);
  const pieceX = new Float32Array(MAX_PIECES);
  const pieceY = new Float32Array(MAX_PIECES);
  const pieceVx = new Float32Array(MAX_PIECES);
  const pieceVy = new Float32Array(MAX_PIECES);
  const pieceAngle = new Float32Array(MAX_PIECES);
  const pieceSpin = new Float32Array(MAX_PIECES);
  const pieceAge = new Float32Array(MAX_PIECES);

  /** Everything that makes the tree what it is, and room to keep all of it as it was. */
  const state: Numbers[] = [
    parent,
    order,
    index,
    more,
    done,
    side,
    hand,
    turn,
    length,
    full,
    radius,
    foot,
    lift,
    wait,
    pause,
    grain,
    wired,
    fertile,
    gap,
    vigour,
    bend,
    swing,
    phase,
    loose,
    piece,
    leafAt,
    leafTurn,
    leafSize,
    leafOut,
    leafWait,
    leafWhen,
    leafLuck,
    leafTone,
    leafFront,
    leafKind,
    list,
    kids,
    kidStart,
    kidNext,
    kidList,
    spare,
    going,
    pieceNode,
    pieceX,
    pieceY,
    pieceVx,
    pieceVy,
    pieceAngle,
    pieceSpin,
    pieceAge,
  ];
  const kept = state.map(
    (now) => new (now.constructor as new (size: number) => Numbers)(now.length * UNDOS),
  );
  const keptNumbers = new Float64Array(UNDOS * KEPT);
  let keeps = 0;
  let keepAt = 0;

  /** This tree's own way of winding and of leaning, how tall it means to be, and how far it has wandered. */
  let wind = 0;
  let sway = 1;
  let lean = 0;
  let curl = 0.5;
  let wave = 0.6;
  let tall = HABIT.tall[1];
  let habit = HABIT;
  let wander = 0;
  /** Boughs to the right, less boughs to the left. */
  let lopsided = 0;
  let clock = 0;
  let urge = 0;
  let where = 0;
  let heldX = 0;
  let heldY = 0;
  let handX = 0;
  let handY = 0;
  let handVx = 0;
  let handVy = 0;

  const make = (from: number, rank: number, cutting = false): number => {
    // Growth leaves room, so that there is always a segment to be had for a cut.
    if (!cutting && top - spares > MAX_NODES - ROOM) return -1;
    const i = spares > 0 ? spare[--spares] : top < MAX_NODES ? top++ : -1;
    if (i < 0) return -1;
    parent[i] = from;
    order[i] = rank;
    index[i] = 0;
    more[i] = 0;
    done[i] = 0;
    side[i] = rng.next() < 0.5 ? 1 : -1;
    hand[i] = 1;
    turn[i] = 0;
    length[i] = 0;
    full[i] = LENGTH[rank];
    radius[i] = 0;
    foot[i] = 0;
    lift[i] = 0;
    // Some shoots come at once and some are a long time coming.
    wait[i] = rng.range(0.4, 3) * (rng.next() < 0.3 ? 3.5 : 1);
    fertile[i] = 0;
    gap[i] = 0;
    pause[i] = 0;
    wired[i] = 0;
    vigour[i] = 1;
    bend[i] = 0;
    swing[i] = 0;
    phase[i] = rng.range(0, Math.PI * 2);
    piece[i] = -1;
    loose[i] = 0;
    for (let s = 0; s < SLOTS; s++) leafSize[i * SLOTS + s] = 0;
    stale = true;
    return i;
  };

  /** Give a segment its leaves: more of them the nearer it is to the outside of the tree. */
  const leaf = (i: number, count: number): void => {
    for (let s = 0; s < SLOTS; s++) {
      const k = i * SLOTS + s;
      if (s >= count) {
        leafSize[k] = 0;
        continue;
      }
      leafAt[k] = count === 1 ? 1 : 0.3 + (0.7 * s) / (count - 1);
      leafTurn[k] = (s % 2 === 0 ? 1 : -1) * side[i] * rng.range(0.35, 1.25);
      leafSize[k] = rng.range(0.75, 1.3);
      leafOut[k] = 0;
      leafWait[k] = 0;
      leafWhen[k] = rng.next();
      leafLuck[k] = rng.next();
      leafTone[k] = rng.int(0, 4);
      leafFront[k] = rng.next() < 0.55 ? 1 : 0;
      leafKind[k] = 255;
    }
  };

  /** Put the segments in order again, parents first, after one has come or gone. */
  const sort = (): void => {
    stale = false;
    kids.fill(0, 0, top);
    for (let i = 0; i < top; i++) if (parent[i] >= 0) kids[parent[i]]++;
    let at = 0;
    for (let i = 0; i < top; i++) {
      kidStart[i] = at;
      kidNext[i] = at;
      at += kids[i];
    }
    live = 0;
    for (let i = 0; i < top; i++) {
      const p = parent[i];
      if (p >= 0) kidList[kidNext[p]++] = i;
      else if (p === ROOT) {
        loose[i] = piece[i] >= 0 ? 1 : 0;
        list[live++] = i;
      }
    }
    for (let q = 0; q < live; q++) {
      const i = list[q];
      for (let k = kidStart[i]; k < kidStart[i] + kids[i]; k++) {
        loose[kidList[k]] = loose[i];
        list[live++] = kidList[k];
      }
    }
  };

  /** Where every segment is, from where its parent is. */
  const pose = (): void => {
    for (let q = 0; q < live; q++) {
      const i = list[q];
      const p = parent[i];
      if (p >= 0) {
        bx[i] = x[p];
        by[i] = y[p];
        angle[i] = angle[p] + turn[i] + bend[i];
      } else if (piece[i] >= 0) {
        bx[i] = pieceX[piece[i]];
        by[i] = pieceY[piece[i]];
        angle[i] = pieceAngle[piece[i]] + bend[i];
      } else {
        bx[i] = 0;
        by[i] = 0;
        angle[i] = turn[i] + bend[i];
      }
      x[i] = bx[i] + Math.cos(angle[i]) * length[i];
      y[i] = by[i] + Math.sin(angle[i]) * length[i];
    }
  };

  /** The next segment of the same limb. */
  const lengthen = (i: number): void => {
    const rank = order[i];
    const j = make(i, rank);
    if (j < 0) return;
    index[j] = index[i] + 1;
    more[j] = more[i] - 1;
    // Shoots mostly come from alternate sides, and now and then twice from the same.
    side[j] = rng.next() < 0.22 ? side[i] : -side[i];
    hand[j] = hand[i];
    lift[j] = lift[i];
    vigour[j] = Math.max(1, vigour[i] * 0.97);
    full[j] = LENGTH[rank] * habit.long[rank] * SHORTER[rank] ** index[j] * rng.range(0.7, 1.3);
    // New wood goes where this kind of limb wants to go, whichever way the old was bent.
    let wish: number;
    let hold: number;
    let stray: number;
    if (rank === 0) {
      wander = clamp(wander + rng.range(-0.11, 0.11), -0.32, 0.32);
      wish = UP + lean + wander + Math.sin(index[j] * wave + wind) * curl * sway;
      hold = 1;
      stray = 0.06;
    } else if (rank === 1) {
      const rise = lift[i] + Math.sin(index[j] * 0.7 + phase[i]) * 0.26;
      wish = hand[i] > 0 ? rise : Math.PI - rise;
      hold = 0.4;
      stray = 0.11;
    } else if (habit.weep) {
      // Down, in a long strand, and a little out from the trunk as it goes.
      wish = -UP + hand[i] * 0.1;
      hold = 0.5;
      stray = 0.14;
    } else {
      wish = UP - hand[i] * (rank === 2 ? habit.pad : 0.3);
      hold = rank === 2 ? 0.32 : 0.36;
      stray = rank === 2 ? 0.3 : 0.36;
    }
    // Now and then a limb takes a sharp turn for no reason at all, as they do.
    const kink = rng.next() < 0.06 ? 3 : 1;
    turn[j] = around(wish - angle[i]) * hold + rng.range(-stray, stray) * kink;
    grain[j] = turn[j];
    // Whether this one puts out a shoot is chance, but a limb is never bare for long.
    const from = rank === 0 ? 3 : rank === 1 ? 2 : 0;
    const chance = rank === 0 ? 0.42 : rank === 1 ? 0.5 : 0.8;
    fertile[j] = index[j] >= from && (rng.next() < chance || gap[i] >= 2) ? 1 : 0;
    gap[j] = fertile[j] || index[j] < from ? 0 : gap[i] + 1;
    const tip = more[j] === 0;
    // A young trunk is in leaf all the way up. It loses them as it thickens.
    leaf(j, rank === 3 ? 6 : rank === 2 || tip ? 4 : rank === 0 ? 2 : index[j] > 3 ? 1 : 0);
  };

  /** A shoot from the side of a segment, of the next kind down. */
  const shoot = (i: number, toward: number, segments: number): void => {
    const rank = order[i] + 1;
    const j = make(i, rank);
    if (j < 0) return;
    more[j] = segments;
    hand[j] = order[i] === 0 ? toward : hand[i];
    vigour[j] = Math.max(1, vigour[i] * 0.97);
    full[j] = LENGTH[rank] * habit.long[rank] * rng.range(0.7, 1.3);
    fertile[j] = rank === 2 && rng.next() < 0.8 ? 1 : 0;
    if (rank === 1) {
      // A branch leaves the trunk level, low down, and reaches up near the top. Mostly.
      const high = index[i] / tall;
      lift[j] = habit.lift[0] + habit.lift[1] * high + rng.range(-habit.lift[2], habit.lift[2]);
      turn[j] = around((toward > 0 ? lift[j] : Math.PI - lift[j]) - angle[i]);
      lopsided += toward;
    } else {
      lift[j] = lift[i];
      turn[j] = toward * rng.range(0.45, 1.1);
    }
    grain[j] = turn[j];
    leaf(j, rank === 3 ? 6 : rank === 2 ? 4 : 0);
  };

  /** Which side of the trunk the next bough comes from: either, but never three more on one. */
  const boughSide = (i: number): number =>
    lopsided >= 2
      ? -1
      : lopsided <= -2
        ? 1
        : rng.next() < 0.7
          ? -Math.sign(lopsided) || side[i]
          : side[i];

  /** What a finished segment puts out from its side. */
  const branch = (i: number): void => {
    const rank = order[i];
    const tip = more[i] === 0;
    if (rank === 0) {
      const high = index[i] / tall;
      if (tip) {
        // The crown: no leader, only what a branch would carry.
        shoot(i, 1, rng.int(2, 5));
        shoot(i, -1, rng.int(2, 5));
      } else if (fertile[i]) {
        // Long below and short above, give or take a good deal.
        const long = (habit.bough[0] - habit.bough[1] * high) * rng.range(0.55, 1.35);
        shoot(i, boughSide(i), Math.max(2, Math.round(long)));
      }
      return;
    }
    if (rank === 3) return;
    if (tip) {
      shoot(i, 1, rank === 1 ? rng.int(1, 4) : rng.int(0, 2));
      shoot(i, -1, rank === 1 ? rng.int(1, 4) : rng.int(0, 2));
      return;
    }
    if (!fertile[i]) return;
    // A pad of leaves is flat below and domed above: what points down stays short.
    // A tree that hangs is the other way about: its strands are what it is for.
    const down = !habit.weep && Math.sin(angle[i] + side[i] * 0.8) < -0.15;
    const trail = habit.weep ? (rank === 1 ? habit.trail : habit.trail >> 1) : 0;
    shoot(i, side[i], down ? 0 : rng.int(0, rank === 1 ? 5 : 3) + trail);
  };

  /**
   * A tree left alone does not stay as it was trained. Now and then something on
   * it grows that was finished: a twig goes on, straight up, or old wood buds.
   */
  const stir = (): void => {
    const i = list[rng.int(0, live)];
    const rank = order[i];
    const chance = rng.next();
    const toward = rng.next() < 0.5 ? 1 : -1;
    const long = rng.int(0, 3);
    const idle = (done[i] & CONTINUED) !== 0 && (done[i] & BRANCHED) !== 0;
    if (loose[i] || !idle || length[i] < full[i]) return;
    if (rank === 3) {
      if (more[i] === 0 && kids[i] === 0) {
        more[i] = 1 + long;
        done[i] &= ~CONTINUED;
      }
      return;
    }
    if (live > BUSHY || kids[i] > 2) return;
    const inside = Math.abs(x[i]) < REACH && y[i] < CEILING && y[i] > 0.04;
    if (!inside) return;
    // Old wood buds less readily the older and thicker it is.
    if (rank === 0 ? index[i] >= 2 && chance < 0.12 : chance < 0.5)
      shoot(i, rank === 0 ? boughSide(i) : toward, rank === 0 ? 2 + long * 2 : long);
  };

  const grow = (dt: number): void => {
    const count = live;
    for (let q = 0; q < count; q++) {
      const i = list[q];
      if (loose[i]) continue;
      const step = dt * vigour[i];
      if (pause[i] > 0) {
        pause[i] -= dt;
        continue;
      }
      if (length[i] < full[i]) {
        length[i] = Math.min(full[i], length[i] + PACE * step);
        continue;
      }
      const inside = Math.abs(x[i]) < REACH && y[i] < CEILING && y[i] > 0.04;
      if (!(done[i] & CONTINUED)) {
        done[i] |= CONTINUED;
        if (more[i] > 0 && inside) lengthen(i);
        // A limb that ran out of room ends here, and carries a tip's leaves.
        else if (more[i] > 0) more[i] = 0;
      }
      if (!(done[i] & BRANCHED)) {
        wait[i] -= step;
        if (wait[i] <= 0) {
          done[i] |= BRANCHED;
          if (inside) branch(i);
        }
      }
    }
    if (stale) sort();
    urge += dt;
    while (urge > RESTLESS) {
      urge -= RESTLESS;
      stir();
    }
    if (stale) sort();
  };

  /** How thick everything is, from what it carries. Wood never thins. */
  const thicken = (dt: number): void => {
    carried.fill(0, 0, top);
    const share = 1 - Math.exp(-0.9 * dt);
    const twig = TWIG ** PIPE;
    for (let q = live - 1; q >= 0; q--) {
      const i = list[q];
      const young = full[i] > 0 ? Math.max(0.12, length[i] / full[i]) : 1;
      const own = Math.max(carried[i], twig * young);
      const p = parent[i];
      if (p >= 0) carried[p] += own;
      if (loose[i]) continue;
      const wanted = own ** (1 / PIPE);
      if (wanted > radius[i]) radius[i] += (wanted - radius[i]) * share;
      // Old wood of the trunk carries no leaves of its own.
      if (order[i] === 0 && radius[i] > TWIG * 2.5 && leafSize[i * SLOTS] > 0)
        leafSize.fill(0, i * SLOTS, (i + 1) * SLOTS);
    }
    // A limb tapers along its length, and a shoot is only as thick as itself where it leaves.
    for (let q = 0; q < live; q++) {
      const i = list[q];
      const p = parent[i];
      if (p < 0) foot[i] = loose[i] ? radius[i] : radius[i] * 1.75;
      else if (order[p] === order[i])
        foot[i] = Math.max(radius[i], Math.min(radius[p], radius[i] * 1.6));
      else foot[i] = radius[i] * 1.2;
    }
  };

  /** How easily a segment is moved by the air: a twig wholly, the trunk hardly. */
  const give = (i: number): number => clamp((TWIG * 2.2) / (radius[i] + 1e-4), 0.03, 1);

  const blow = (dt: number, breeze: number): void => {
    clock += dt;
    const gust = (0.55 + 0.45 * Math.sin(clock * 0.31)) * breeze * 1.3;
    const brushing = handVx * handVx + handVy * handVy > 1e-4;
    for (let q = 0; q < live; q++) {
      const i = list[q];
      const soft = give(i);
      let push = soft * gust * Math.sin(clock * 1.25 + x[i] * 2.1 + phase[i]);
      if (brushing && !loose[i]) {
        const dx = x[i] - handX;
        const dy = y[i] - handY;
        const near = Math.exp(-(dx * dx + dy * dy) / 0.02);
        if (near > 0.01)
          push += soft * near * 16 * (Math.cos(angle[i]) * handVy - Math.sin(angle[i]) * handVx);
      }
      swing[i] += (push - SPRING * bend[i] - DRAG * swing[i]) * dt;
      bend[i] = clamp(bend[i] + swing[i] * dt, -LIMBER, LIMBER);
    }
    handVx = 0;
    handVy = 0;
  };

  /** Give back every segment of a piece that has fallen out of sight. */
  const clear = (slot: number): void => {
    going.fill(0, 0, top);
    for (let q = 0; q < live; q++) {
      const i = list[q];
      const p = parent[i];
      going[i] = p >= 0 ? going[p] : piece[i] === slot ? 1 : 0;
    }
    for (let i = 0; i < top; i++) {
      if (!going[i] || parent[i] === FREE) continue;
      parent[i] = FREE;
      piece[i] = -1;
      spare[spares++] = i;
    }
    pieceNode[slot] = -1;
    stale = true;
  };

  const fall = (dt: number, floor: number): void => {
    for (let k = 0; k < MAX_PIECES; k++) {
      if (pieceNode[k] < 0) continue;
      pieceAge[k] += dt;
      pieceVy[k] -= 3.4 * dt;
      pieceX[k] += pieceVx[k] * dt;
      pieceY[k] += pieceVy[k] * dt;
      pieceAngle[k] += pieceSpin[k] * dt;
      if (pieceY[k] < floor) clear(k);
    }
    if (stale) sort();
  };

  const plant = (seconds: number, kind: Habit = HABIT): void => {
    habit = kind;
    parent.fill(FREE);
    keeps = 0;
    piece.fill(-1);
    pieceNode.fill(-1);
    top = 0;
    spares = 0;
    urge = 0;
    wind = rng.range(0, Math.PI * 2);
    sway = rng.next() < 0.5 ? 1 : -1;
    // Some trunks wind a good deal and some hardly, in long curves or short ones.
    lean = rng.range(-habit.lean, habit.lean);
    curl = rng.range(habit.curl[0], habit.curl[1]);
    wave = rng.range(0.38, 0.85);
    tall = rng.int(habit.tall[0], habit.tall[1] + 1);
    wander = 0;
    lopsided = 0;
    const seed = make(ROOT, 0);
    more[seed] = tall;
    turn[seed] = UP + lean * 0.5 + Math.sin(wind) * curl * 0.6 * sway;
    grain[seed] = turn[seed];
    full[seed] = LENGTH[0] * rng.range(0.95, 1.1);
    leaf(seed, 2);
    sort();
    pose();
    // Grown in coarse steps: nothing here needs a fine one, and the air is left out.
    for (let t = 0; t < seconds; t += 0.25) {
      grow(0.25);
      thicken(0.25);
      pose();
    }
  };

  const hit = (px: number, py: number, reach: number, prefer = 0): number => {
    let best = -1;
    let least = Infinity;
    for (let q = 0; q < live; q++) {
      const i = list[q];
      if (loose[i] || length[i] < 0.004) continue;
      const ax = x[i] - bx[i];
      const ay = y[i] - by[i];
      const along = clamp(((px - bx[i]) * ax + (py - by[i]) * ay) / (ax * ax + ay * ay), 0, 1);
      const thick = foot[i] + (radius[i] - foot[i]) * along;
      const far = Math.hypot(px - bx[i] - ax * along, py - by[i] - ay * along) - thick;
      // Within reach at all, and then the nearest, with thick wood given a start.
      if (far < reach && far + order[i] * prefer < least) {
        least = far + order[i] * prefer;
        best = i;
        where = along;
      }
    }
    return best;
  };

  /**
   * Wood that wire is taken off goes back to its grain. It does not jump there:
   * what it was bent by becomes a swing, and the spring in the joint takes it home.
   */
  const spring = (i: number): void => {
    const off = turn[i] - grain[i];
    if (off === 0) return;
    bend[i] = clamp(bend[i] + off, -LIMBER, LIMBER);
    turn[i] = grain[i];
  };

  /** Under wire the grain follows the bend, a little with every season of growth. */
  const set = (dt: number): void => {
    const share = 1 - Math.exp(-dt / SETTING);
    for (let q = 0; q < live; q++) {
      const i = list[q];
      if (wired[i] && !loose[i]) grain[i] += (turn[i] - grain[i]) * share;
    }
  };

  /** With no wire on it, wood stays as it was bent for a while, and slowly forgets. */
  const forget = (dt: number): void => {
    const share = 1 - Math.exp(-dt / FORGETTING);
    for (let q = 0; q < live; q++) {
      const i = list[q];
      if (wired[i] || loose[i] || turn[i] === grain[i]) continue;
      turn[i] += (grain[i] - turn[i]) * share;
      if (Math.abs(turn[i] - grain[i]) < 1e-4) turn[i] = grain[i];
    }
  };

  /** Let go, a limb gives back a little of its bend at once, with a swing. */
  const release = (): void => {
    for (let q = 0; q < live; q++) {
      const i = list[q];
      if (wired[i] || loose[i]) continue;
      const back = (turn[i] - grain[i]) * 0.1;
      bend[i] = clamp(bend[i] + back, -LIMBER, LIMBER);
      turn[i] -= back;
    }
  };

  const wire = (node: number): boolean => {
    if (parent[node] === FREE || loose[node]) return false;
    // A limb is every segment of one kind in a row: back to where it began, on to its tip.
    let first = node;
    while (parent[first] >= 0 && order[parent[first]] === order[first]) first = parent[first];
    const on = wired[node] ? 0 : 1;
    for (let i = first; i >= 0;) {
      wired[i] = on;
      if (!on) spring(i);
      let next = -1;
      for (let k = kidStart[i]; k < kidStart[i] + kids[i]; k++)
        if (order[kidList[k]] === order[i]) next = kidList[k];
      i = next;
    }
    return on === 1;
  };

  /**
   * The joints a pull on a segment is shared among: back from it to where its bough
   * leaves the trunk, or down the trunk to the foot. Says how many, nearest first.
   */
  const reach = (node: number): number => {
    let n = 0;
    for (let j = node; j >= 0 && n < CHAIN; j = parent[j]) {
      chain[n++] = j;
      const p = parent[j];
      // The trunk does not give to a pull on a bough: only to one on itself.
      if (p >= 0 && order[p] === 0 && order[j] !== 0) break;
    }
    return n;
  };

  /** Where the joints of the chain are with these turns, and the place that is held. */
  const lay = (n: number, at: number): void => {
    const base = chain[n - 1];
    // What the base grows out of stays where it is, sway and all.
    let facing = angle[base] - turn[base] - bend[base];
    let px = bx[base];
    let py = by[base];
    for (let k = n - 1; k >= 0; k--) {
      chainX[k] = px;
      chainY[k] = py;
      facing += chainTurn[k];
      const long = length[chain[k]] * (k === 0 ? at : 1);
      px += Math.cos(facing) * long;
      py += Math.sin(facing) * long;
    }
    heldX = px;
    heldY = py;
  };

  const pull = (node: number, at: number, hx: number, hy: number, dt: number): void => {
    if (parent[node] === FREE || loose[node]) return;
    const n = reach(node);
    let thin = Infinity;
    for (let k = 0; k < n; k++) {
      chainTurn[k] = turn[chain[k]];
      thin = Math.min(thin, radius[chain[k]]);
    }
    // Each joint in turn swings the held place toward the hand, a few times over, so
    // that the limb comes round in one curve. The thin end gives a little more.
    for (let pass = 0; pass < 6; pass++) {
      for (let k = 0; k < n; k++) {
        lay(n, at);
        const px = heldX - chainX[k];
        const py = heldY - chainY[k];
        const qx = hx - chainX[k];
        const qy = hy - chainY[k];
        if (px * px + py * py < 1e-7 || qx * qx + qy * qy < 1e-7) continue;
        const j = chain[k];
        const off = Math.atan2(px * qy - py * qx, px * qx + py * qy);
        const soft = 0.5 * Math.sqrt((thin + 1e-4) / (radius[j] + 1e-4));
        const next = chainTurn[k] + off * soft;
        // No joint is bent further than wood bends, and the trunk stays out of the soil.
        // Thick wood less than thin: a trunk comes round in a long curve, and not at its foot.
        const most = SUPPLE * clamp(TWIG / (radius[j] + 1e-4), 0.05, 1) * (parent[j] < 0 ? 0.5 : 1);
        const turned = clamp(next, grain[j] - most, grain[j] + most);
        chainTurn[k] = parent[j] < 0 ? clamp(turned, UP - 1.15, UP + 1.15) : turned;
      }
    }
    // The hand has the limb at once if it is a twig, and after a moment if it is a trunk.
    const quick = clamp(0.25 / (radius[node] + 1e-4), 9, 30);
    const share = 1 - Math.exp(-quick * dt);
    for (let k = 0; k < n; k++) turn[chain[k]] += (chainTurn[k] - turn[chain[k]]) * share;
  };

  const keep = (): void => {
    for (let k = 0; k < state.length; k++) kept[k].set(state[k], keepAt * state[k].length);
    keptNumbers.set(
      [spares, top, live, wind, sway, lean, curl, wave, tall, wander, lopsided, clock, urge],
      keepAt * KEPT,
    );
    keepAt = (keepAt + 1) % UNDOS;
    keeps = Math.min(UNDOS, keeps + 1);
  };

  const undo = (): boolean => {
    if (keeps === 0) return false;
    keeps--;
    keepAt = (keepAt + UNDOS - 1) % UNDOS;
    for (let k = 0; k < state.length; k++) {
      const size = state[k].length;
      state[k].set(kept[k].subarray(keepAt * size, (keepAt + 1) * size));
    }
    const n = keepAt * KEPT;
    spares = keptNumbers[n];
    top = keptNumbers[n + 1];
    live = keptNumbers[n + 2];
    wind = keptNumbers[n + 3];
    sway = keptNumbers[n + 4];
    lean = keptNumbers[n + 5];
    curl = keptNumbers[n + 6];
    wave = keptNumbers[n + 7];
    tall = keptNumbers[n + 8];
    wander = keptNumbers[n + 9];
    lopsided = keptNumbers[n + 10];
    clock = keptNumbers[n + 11];
    urge = keptNumbers[n + 12];
    stale = false;
    marked.fill(0);
    pose();
    return true;
  };

  const mark = (node: number): void => {
    marked.fill(0, 0, top);
    if (node < 0 || parent[node] === FREE || loose[node]) return;
    let first = node;
    while (parent[first] >= 0 && order[parent[first]] === order[first]) first = parent[first];
    for (let i = first; i >= 0;) {
      marked[i] = 1;
      let next = -1;
      for (let k = kidStart[i]; k < kidStart[i] + kids[i]; k++)
        if (order[kidList[k]] === order[i]) next = kidList[k];
      i = next;
    }
  };

  const cut = (node: number, at: number): void => {
    if (parent[node] === FREE || loose[node]) return;
    // A stump is always left, and a sliver is never cut off.
    const share = clamp(at, parent[node] < 0 ? 0.5 : 0.1, 0.94);
    let slot = pieceNode.indexOf(-1);
    if (slot < 0) {
      // No room for one more falling piece: the one that has fallen longest goes.
      slot = 0;
      for (let k = 1; k < MAX_PIECES; k++) if (pieceAge[k] > pieceAge[slot]) slot = k;
      clear(slot);
      sort();
    }
    const off = make(ROOT, order[node], true);
    if (off < 0) return;
    for (let i = 0; i < top; i++) if (parent[i] === node) parent[i] = off;
    more[off] = 0;
    done[off] = CONTINUED | BRANCHED;
    length[off] = length[node] * (1 - share);
    full[off] = length[off];
    radius[off] = radius[node];
    wired[off] = wired[node];
    bend[off] = 0;
    for (let s = 0; s < SLOTS; s++) {
      const k = node * SLOTS + s;
      const to = off * SLOTS + s;
      leafSize[to] = 0;
      if (leafSize[k] === 0) continue;
      if (leafAt[k] <= share) {
        leafAt[k] /= share;
        continue;
      }
      leafAt[to] = (leafAt[k] - share) / (1 - share);
      leafTurn[to] = leafTurn[k];
      leafSize[to] = leafSize[k];
      leafOut[to] = leafOut[k];
      leafWait[to] = leafWait[k];
      leafWhen[to] = leafWhen[k];
      leafLuck[to] = leafLuck[k];
      leafTone[to] = leafTone[k];
      leafFront[to] = leafFront[k];
      leafKind[to] = leafKind[k];
      leafSize[k] = 0;
    }
    piece[off] = slot;
    pieceNode[slot] = off;
    pieceX[slot] = bx[node] + (x[node] - bx[node]) * share;
    pieceY[slot] = by[node] + (y[node] - by[node]) * share;
    pieceAngle[slot] = angle[node];
    // It tips over toward its own weight, which is out along the branch.
    const out = Math.cos(angle[node]);
    pieceVx[slot] = out * 0.12;
    pieceVy[slot] = 0.15;
    pieceSpin[slot] = -(out >= 0 ? 1 : -1) * rng.range(0.5, 1.3);
    pieceAge[slot] = 0;

    // The stub buds again, and what it grows is in a hurry.
    length[node] *= share;
    full[node] = length[node];
    more[node] = Math.max(more[node], 1);
    done[node] = 0;
    wait[node] = rng.range(1.5, 3);
    pause[node] = rng.range(0.7, 1.4);
    vigour[node] = 3.2;
    // Relieved of the weight, what is left springs up.
    for (let j = node, n = 0; j >= 0 && n < 5; j = parent[j], n++)
      swing[j] += give(j) * 1.6 * (out >= 0 ? 1 : -1);
    sort();
    pose();
  };

  return {
    list,
    get live() {
      return live;
    },
    parent,
    bx,
    by,
    x,
    y,
    angle,
    bend,
    radius,
    foot,
    length,
    full,
    order,
    loose,
    leafAt,
    leafTurn,
    leafSize,
    leafOut,
    leafWait,
    leafWhen,
    leafLuck,
    leafTone,
    leafFront,
    leafKind,
    wired,
    marked,
    plant,
    step(dt, pace, breeze, floor) {
      if (pace > 0) {
        grow(dt * pace);
        set(dt * pace);
      }
      thicken(dt * Math.max(pace, 0.2));
      // Time that is hurried on is hurried for this too.
      forget(dt * Math.max(1, pace));
      blow(dt, breeze);
      fall(dt, floor);
      pose();
    },
    brush(px, py, vx, vy) {
      handX = px;
      handY = py;
      handVx = vx;
      handVy = vy;
    },
    puff(px, py) {
      for (let q = 0; q < live; q++) {
        const i = list[q];
        const dx = x[i] - px;
        const dy = y[i] - py;
        const far = Math.hypot(dx, dy) + 1e-4;
        const near = Math.exp(-(far * far) / 0.09);
        swing[i] +=
          (give(i) * near * 2.5 * (Math.cos(angle[i]) * dy - Math.sin(angle[i]) * dx)) / far;
      }
    },
    hit,
    get where() {
      return where;
    },
    pull,
    cut,
    wire,
    mark,
    keep,
    undo,
    get undos() {
      return keeps;
    },
    release,
  };
}
