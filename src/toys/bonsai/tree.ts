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
/**
 * Segments in a trunk, after the first. They are short, and so are a branch's, so
 * that a bend is a curve and not a row of corners.
 */
const TRUNK = 18;
/** The joints a pull on one segment is shared among, from there toward the foot. */
const CHAIN = 10;
/** Growth stops at these edges, so that the tree stays in its picture. */
const REACH = 1.32;
const CEILING = 1.7;

/** Segments kept back from growth. */
const ROOM = 48;
/** Seconds between one twig and the next taking it into its head to grow on. */
const RESTLESS = 3;

const CONTINUED = 1;
const BRANCHED = 2;

/** Seconds of growing in which wired wood takes the shape it is held in. */
const SETTING = 30;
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
  plant(seconds: number): void;
  /** One tick. `floor` is how far down a cut piece falls before it is gone. */
  step(dt: number, pace: number, breeze: number, floor: number): void;
  /** A hand passing at this place and speed, for the next step only. */
  brush(x: number, y: number, vx: number, vy: number): void;
  /** A breath of air from a place. */
  puff(x: number, y: number): void;
  /** The segment at a place, or -1. `where` is then how far along it, 0 to 1. */
  hit(x: number, y: number, reach: number): number;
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
  /** The hand has let go: wood that no wire holds goes back to how it grew. */
  release(): void;
}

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

  /** This tree's own way of winding, and of leaning. */
  let wind = 0;
  let sway = 1;
  let lean = 0;
  let clock = 0;
  let urge = 0;
  let where = 0;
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
    wait[i] = rng.range(0.5, 5);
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
    // Shoots come from alternate sides. The trunk and the branches put one out at every
    // other segment, so theirs changes sides half as often.
    side[j] = rank < 2 && index[j] % 2 === 1 ? side[i] : -side[i];
    hand[j] = hand[i];
    lift[j] = lift[i];
    vigour[j] = Math.max(1, vigour[i] * 0.97);
    full[j] = LENGTH[rank] * SHORTER[rank] ** index[j] * rng.range(0.85, 1.15);
    // New wood goes where this kind of limb wants to go, whichever way the old was bent.
    let wish: number;
    let hold: number;
    let stray: number;
    if (rank === 0) {
      wish = UP + lean + Math.sin(index[j] * 0.6 + wind) * 0.5 * sway;
      hold = 1;
      stray = 0.05;
    } else if (rank === 1) {
      const rise = lift[i] + Math.sin(index[j] * 0.7 + phase[i]) * 0.22;
      wish = hand[i] > 0 ? rise : Math.PI - rise;
      hold = 0.4;
      stray = 0.08;
    } else {
      wish = UP - hand[i] * (rank === 2 ? 0.85 : 0.3);
      hold = rank === 2 ? 0.35 : 0.4;
      stray = rank === 2 ? 0.25 : 0.3;
    }
    turn[j] = around(wish - angle[i]) * hold + rng.range(-stray, stray);
    grain[j] = turn[j];
    const tip = more[j] === 0;
    leaf(j, rank === 3 ? 6 : rank === 2 || tip ? 4 : rank === 1 && index[j] > 3 ? 1 : 0);
  };

  /** A shoot from the side of a segment, of the next kind down. */
  const shoot = (i: number, toward: number, segments: number): void => {
    const rank = order[i] + 1;
    const j = make(i, rank);
    if (j < 0) return;
    more[j] = segments;
    hand[j] = order[i] === 0 ? toward : hand[i];
    vigour[j] = Math.max(1, vigour[i] * 0.97);
    full[j] = LENGTH[rank] * rng.range(0.85, 1.15);
    if (rank === 1) {
      // A branch leaves the trunk level, low down, and reaches up near the top.
      const high = index[i] / TRUNK;
      lift[j] = -0.14 + 0.62 * high + rng.range(-0.08, 0.08);
      turn[j] = around((toward > 0 ? lift[j] : Math.PI - lift[j]) - angle[i]);
    } else {
      lift[j] = lift[i];
      turn[j] = toward * rng.range(0.55, 1);
    }
    grain[j] = turn[j];
    leaf(j, rank === 3 ? 6 : rank === 2 ? 4 : 0);
  };

  /** What a finished segment puts out from its side. */
  const branch = (i: number): void => {
    const rank = order[i];
    const tip = more[i] === 0;
    if (rank === 0) {
      const high = index[i] / TRUNK;
      if (tip) {
        // The crown: no leader, only what a branch would carry.
        shoot(i, 1, 3);
        shoot(i, -1, 3);
      } else if (index[i] >= 4 && index[i] % 2 === 0) {
        shoot(i, side[i], Math.round(12 - 9 * high) + rng.int(0, 3));
      }
      return;
    }
    if (rank === 3) return;
    if (tip) {
      shoot(i, 1, rank === 1 ? 2 : 1);
      shoot(i, -1, rank === 1 ? 2 : 1);
      return;
    }
    if (rank === 1 && (index[i] < 2 || index[i] % 2 === 1)) return;
    // A pad of leaves is flat below and domed above: what points down stays short.
    const down = Math.sin(angle[i] + side[i] * 0.8) < -0.15;
    shoot(i, side[i], down ? 0 : rng.int(1, rank === 1 ? 4 : 3));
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
    // A tree left alone does not stay as it was trained. Now and then a finished twig
    // grows on, straight up, and goes on until it is cut or runs out of room.
    urge += dt;
    while (urge > RESTLESS) {
      urge -= RESTLESS;
      const i = list[rng.int(0, live)];
      const idle = (done[i] & CONTINUED) !== 0 && kids[i] === 0 && length[i] >= full[i];
      if (!loose[i] && order[i] === 3 && more[i] === 0 && idle) {
        more[i] = rng.int(1, 3);
        done[i] &= ~CONTINUED;
      }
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

  const plant = (seconds: number): void => {
    parent.fill(FREE);
    piece.fill(-1);
    pieceNode.fill(-1);
    top = 0;
    spares = 0;
    urge = 0;
    wind = rng.range(0, Math.PI * 2);
    sway = rng.next() < 0.5 ? 1 : -1;
    lean = rng.range(-0.1, 0.1);
    const seed = make(ROOT, 0);
    more[seed] = TRUNK;
    turn[seed] = UP + lean + Math.sin(wind) * 0.5 * sway;
    grain[seed] = turn[seed];
    full[seed] = LENGTH[0] * rng.range(0.95, 1.1);
    sort();
    pose();
    // Grown in coarse steps: nothing here needs a fine one, and the air is left out.
    for (let t = 0; t < seconds; t += 0.25) {
      grow(0.25);
      thicken(0.25);
      pose();
    }
  };

  const hit = (px: number, py: number, reach: number): number => {
    let best = -1;
    let least = reach;
    for (let q = 0; q < live; q++) {
      const i = list[q];
      if (loose[i] || length[i] < 0.004) continue;
      const ax = x[i] - bx[i];
      const ay = y[i] - by[i];
      const along = clamp(((px - bx[i]) * ax + (py - by[i]) * ay) / (ax * ax + ay * ay), 0, 1);
      const thick = foot[i] + (radius[i] - foot[i]) * along;
      const far = Math.hypot(px - bx[i] - ax * along, py - by[i] - ay * along) - thick;
      if (far < least) {
        least = far;
        best = i;
        where = along;
      }
    }
    return best;
  };

  /**
   * Wood held by nothing goes back to its grain. It does not jump there: what it
   * was bent by becomes a swing, and the spring in the joint takes it home.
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

  const release = (): void => {
    for (let q = 0; q < live; q++) {
      const i = list[q];
      if (!wired[i] && !loose[i]) spring(i);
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

  const pull = (node: number, at: number, hx: number, hy: number, dt: number): void => {
    if (parent[node] === FREE || loose[node]) return;
    const gx = bx[node] + (x[node] - bx[node]) * at;
    const gy = by[node] + (y[node] - by[node]) * at;
    // Thin wood takes most of a bend, and thick wood gives slowly.
    let ease = 0;
    for (let j = node, n = 0; j >= 0 && n < CHAIN; j = parent[j], n++)
      ease += 1 / (radius[j] * radius[j] + 1e-6);
    const speed = (1 - Math.exp(-12 * dt)) * clamp(0.012 / (radius[node] + 1e-4), 0.12, 1);
    for (let j = node, n = 0; j >= 0 && n < CHAIN; j = parent[j], n++) {
      const px = gx - bx[j];
      const py = gy - by[j];
      const qx = hx - bx[j];
      const qy = hy - by[j];
      if (px * px + py * py < 1e-6 || qx * qx + qy * qy < 1e-6) continue;
      const off = Math.atan2(px * qy - py * qx, px * qx + py * qy);
      const share = 1 / (radius[j] * radius[j] + 1e-6) / ease;
      const next = turn[j] + off * speed * share;
      // The trunk stays out of the soil, and no joint folds back on itself.
      turn[j] = parent[j] < 0 ? clamp(next, UP - 1.15, UP + 1.15) : clamp(next, -2.3, 2.3);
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
    plant,
    step(dt, pace, breeze, floor) {
      if (pace > 0) {
        grow(dt * pace);
        set(dt * pace);
      }
      thicken(dt * Math.max(pace, 0.2));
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
    release,
  };
}
