import { TAU, clamp, type Rng } from '@sdk';

/**
 * The colony: sand between two panes, and the ants in it. Nothing here draws.
 *
 * Three things that do not know of each other make it work. Heads creep through
 * the sand and add to a plan of what should be open. Ants bite away whatever
 * sand is in the plan, a mouthful at a time, and carry it out. And the grains
 * they drop fall and pile up like any sand. So a tunnel that somebody fills in
 * is dug out again with no code for it, and a hill is only where the spoil fell.
 */

/** Sand comes in this many layers, each in a few shades. */
export const LAYERS = 8;
const SHADES = 31;
/** The tone of a grain: 0 is no grain at all. */
export const toneOf = (layer: number, shade: number): number =>
  1 + layer * SHADES + Math.min(SHADES - 1, Math.floor(shade * SHADES));

/** How long an ant is, in cells. */
export const ANT = 8;
/** Half the width of a tunnel, in cells: two ants can pass. */
export const TUNNEL = 5.5;
/** And of a way in at the top, where the whole colony comes and goes. */
const WAY_IN = 7.6;
export const MAX_ANTS = 200;
export const MAX_LOOSE = 4000;
const MAX_FOOD = 8;
const MAX_STORES = 90;
/** Points kept of a finger's way while it is down, before they are thinned. */
const MAX_STROKE = 512;
/** Tunnels a finger drew that can still be filled in, and the points of each. */
const MAX_DRAWN = 24;
const DRAWN_POINTS = 120;
/** Morsels in a piece of food. */
const MORSELS = 26;

const FAR = 65535;
/**
 * The digging is shared out between this many maps, a face to a map as far as
 * they go round. With one map every ant goes to the nearest face, and a tunnel
 * far from the way in is never dug at all. The first map is kept for what a
 * finger asked for, which is dug before anything the colony thought of.
 */
const SITES = 4;
/** The cells of sand to be dug that are looked at in one go. */
const FACES = 1 << 15;
const LEAVE = 0;
const OPEN = 1;
const FILL = 2;

// How far a cell is from sand is kept in thirds of a cell (3 across, 4 aslant).
// An ant's feet are on sand or it is not walking, so it keeps to within reach
// of a wall, and its body needs a little room.
// Out in the open that is close: an ant walks the ground and does not fly. In a
// tunnel it may cross a room from wall to wall, for the glass is there to cling to.
const NEAR_FAR = 60;
const ROOM_MIN = 5;
const ROOM_OUT = 16;
const ROOM_IN = 40;

/** Cells an ant reaches to bite or to pack. */
const REACH = 4.5;
/** Cells in a mouthful. */
const BITE = 12;
/** Dug sand lies looser than it was, but ants pack their hills: this much is left. */
const HAULED = 0.45;
/** Cells a second, at speed 1. */
const WALK = 26;
const TURN = 9;
/** Seconds to bite a mouthful off, or to pack one in. */
const WORK = 0.4;
/** The part of the ground that is hollow before the colony fills in behind it. */
const HOLLOW = 0.14;
/** And how much is dug when the farm is first seen. */
const STARTED = 0.05;
/** Ants keep this far apart, in cells. */
const APART = 3.4;
/** And this far behind one another in a file. */
const FILE = 6;
const GRAVITY = 260;
const TERMINAL = 200;
/** Seconds a shake lasts. */
export const SHAKE = 1.2;

const DX = [1, -1, 0, 0, 1, 1, -1, -1];
const DY = [0, 0, 1, -1, 1, -1, 1, -1];
/** How far a shaken grain may go to a lower column, tried in this order. */
const SPANS = [27, 9, 3, 1, 3, 1];
/** The squares of how far the cells of a mouthful are from its middle. */
const RINGS = [0, 1, 2, 4, 5, 8];

export type Task = 'idle' | 'dig' | 'haul' | 'scoop' | 'pack' | 'forage' | 'store';

export interface Ant {
  x: number;
  y: number;
  /** The way it faces. */
  a: number;
  task: Task;
  /** Cells of sand it carries, or one morsel of food. */
  load: number;
  /** The tone of the sand it carries, or the kind of the food. */
  tone: number;
  /** How far through a bite it is, from 0 to 1. */
  work: number;
  /** The cell it is biting at, or -1. */
  aim: number;
  /** Seconds it will stand where it is. */
  rest: number;
  /** Which of the maps of the digging it goes by. */
  site: number;
  /** Seconds until it looks for something to do. */
  think: number;
  /** How far from the way in it carries its load, in steps. Below 0, not yet chosen. */
  reach: number;
  /** Cells walked, for its gait. */
  stride: number;
  pace: number;
  /** Seconds it has not got anywhere. */
  stuck: number;
  /** How its stroll is curving. */
  drift: number;
  /** Where it is strolling to: 0 nowhere, 1 a room, 2 out of doors, 3 a tunnel a finger drew. */
  roam: number;
}

export interface Food {
  x: number;
  y: number;
  kind: number;
  left: number;
}

export interface Crumb {
  x: number;
  y: number;
  kind: number;
  age: number;
}

interface Room {
  x: number;
  y: number;
  rx: number;
  ry: number;
}

/** A tunnel, as the line down its middle. */
interface Path {
  xs: number[];
  ys: number[];
  parent: Path | null;
  /** Tunnels that begin on this one. */
  kids: number;
  shaft: boolean;
  room: Room | null;
  /** Its head is still creeping. */
  growing: boolean;
  /**
   * Not to be filled in for now: there was no sand to do it with. The next
   * tunnel that is finished brings some up, and then it may be tried again.
   */
  kept: boolean;
  /** A finger drew it, and not the colony. */
  drawn: boolean;
}

interface Head {
  path: Path;
  x: number;
  y: number;
  a: number;
  /** Cells it has still to go. */
  left: number;
  /** 0 for a shaft, else the side it slants to. */
  dir: number;
  wobble: number;
  /** Seconds it has waited for the ants. */
  wait: number;
}

export interface Colony {
  readonly width: number;
  readonly height: number;
  /** A tone for each cell, 0 where it is open. */
  readonly sand: Uint8Array;
  /** How far each open cell is from sand, in thirds of a cell. */
  readonly near: Uint8Array;
  /** Where the ground was when the farm was filled, for each column. */
  readonly ground: Int16Array;
  /** The line of the ground now, carried across the mouths of tunnels. */
  readonly skin: Int16Array;
  /** Tiles of 16 by 16 cells whose picture is out of date. */
  readonly dirty: Uint8Array;
  readonly tilesX: number;
  readonly tilesY: number;
  readonly ants: readonly Ant[];
  readonly food: readonly Food[];
  readonly stores: readonly Crumb[];
  readonly looseX: Float32Array;
  readonly looseY: Float32Array;
  readonly looseTone: Uint8Array;
  readonly looseCount: number;
  /** The part of the ground that is open. */
  readonly hollow: number;
  /** From 1 as a shake begins to 0 when the sand is still. */
  readonly shaking: number;
  setAnts(count: number): void;
  step(dt: number, speed: number, digging: boolean): void;
  /** A finger drawn through the sand: a furrow at once, and a tunnel planned. */
  carve(x0: number, y0: number, x1: number, y1: number): void;
  /** The finger is lifted. */
  carved(): void;
  /** Points held of the finger's way while it is down. */
  readonly trail: number;
  pour(x0: number, y0: number, x1: number, y1: number, radius: number, layer: number): void;
  drop(x: number, y: number, kind: number): void;
  shake(): void;
}

export const foodRadius = (food: Food): number => 1.4 + Math.sqrt(food.left) * 0.62;

const turnBy = (from: number, to: number): number => {
  let d = (to - from) % TAU;
  if (d > Math.PI) d -= TAU;
  else if (d < -Math.PI) d += TAU;
  return d;
};

export function createColony(width: number, height: number, rng: Rng): Colony {
  const size = width * height;
  const sand = new Uint8Array(size);
  const want = new Uint8Array(size);
  const near = new Uint8Array(size).fill(NEAR_FAR);
  /** 1 where an ant can stand. */
  const ok = new Uint8Array(size);
  const ground = new Int16Array(width);
  const top = new Int16Array(width);
  const skin = new Int16Array(width);
  /** Columns at the mouth of a tunnel, where nothing is to be dropped. */
  const mouth = new Uint8Array(width);
  /** Columns of the hole itself. */
  const hole = new Uint8Array(width);

  const tilesX = Math.ceil(width / 16);
  const tilesY = Math.ceil(height / 16);
  const dirty = new Uint8Array(tilesX * tilesY).fill(1);
  /** Tiles to paint once more when the distances have caught up with the sand. */
  const stale = new Uint8Array(tilesX * tilesY);

  const toOut = new Uint16Array(size).fill(FAR);
  /** Steps from the nearest way in, for carrying a load away from it. */
  const away = new Uint16Array(size).fill(FAR);
  const toDigs = Array.from({ length: SITES }, () => new Uint16Array(size).fill(FAR));
  const faceAt = new Int32Array(FACES);
  /** 1 where it was a finger that wanted the cell open. */
  const asked = new Uint8Array(size);
  let asking = false;
  /** Which map the digging in each tile is on, or -1. */
  const tileSite = new Int8Array(tilesX * tilesY).fill(-1);
  const tileGroup = new Int16Array(tilesX * tilesY);
  const tileList = new Int32Array(tilesX * tilesY);
  const groupSite = new Int8Array(128);
  const siteLoad = new Int32Array(SITES);
  const toFood = new Uint16Array(size).fill(FAR);
  const toStore = new Uint16Array(size).fill(FAR);
  const toHaunt = new Uint16Array(size).fill(FAR);
  const toHill = new Uint16Array(size).fill(FAR);
  const toFill = new Uint16Array(size).fill(FAR);
  const queue = new Int32Array(size);

  const looseX = new Float32Array(MAX_LOOSE);
  const looseY = new Float32Array(MAX_LOOSE);
  const looseVX = new Float32Array(MAX_LOOSE);
  const looseVY = new Float32Array(MAX_LOOSE);
  const looseTone = new Uint8Array(MAX_LOOSE);
  let looseCount = 0;

  const ants: Ant[] = [];
  const pushX = new Float32Array(MAX_ANTS);
  const pushY = new Float32Array(MAX_ANTS);
  const slow = new Float32Array(MAX_ANTS);
  const food: Food[] = [];
  const stores: Crumb[] = [];
  const paths: Path[] = [];
  const heads: Head[] = [];
  const rooms: Room[] = [];
  /** The tunnel being filled in again. It is done when no ant can get into it. */
  let job: { path: Path; done: boolean } | null = null;
  /** Where a finger has been since it came down. */
  const stroke: number[] = [];
  /** How far apart its points now are at the least. It grows as they are thinned. */
  let strokeGap = 0;
  /**
   * Places along the tunnels a finger drew, the latest of them. The colony had
   * no use of its own for those tunnels, so ants are sent to look in on them,
   * or they would be dug and then stand empty.
   */
  const haunts: number[] = [];

  /** Sand in the plan that is still to dig, and open cells that are to be filled. */
  let todo = 0;
  let gaps = 0;
  let below = 1;
  let openBelow = 0;
  let changed = true;
  let tick = 0;
  let planClock = 0;
  let planCount = 0;
  let shaking = 0;
  /** While the first tunnels are made, sand in the plan is gone at once. */
  let instant = false;
  const spoil: number[] = [];
  let lastTone = toneOf(0, 0.5);

  const digOn = new Array<boolean>(SITES).fill(false);
  /** How many ants each map has digging for, and how many have gone. */
  const room = new Int32Array(SITES);
  const diggers = new Int32Array(SITES);
  let digTurn = 0;
  let foodOn = false;
  let storeOn = false;
  let hauntOn = false;
  let fillOn = false;
  let hillsLeft = true;
  let nForage = 0;
  let nFill = 0;

  // The sand ------------------------------------------------------------------

  const mark = (x: number, y: number): void => {
    // A grain changes the light on those within seven cells of it.
    const x0 = Math.max(0, (x - 7) >> 4);
    const x1 = Math.min(tilesX - 1, (x + 7) >> 4);
    const y0 = Math.max(0, (y - 7) >> 4);
    const y1 = Math.min(tilesY - 1, (y + 7) >> 4);
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        dirty[ty * tilesX + tx] = 1;
        stale[ty * tilesX + tx] = 1;
      }
    }
  };

  /** The only way sand is put or taken, so that what is counted stays right. */
  const setSand = (i: number, tone: number): void => {
    const was = sand[i];
    if ((was === 0) === (tone === 0)) {
      sand[i] = tone;
      return;
    }
    const x = i % width;
    const y = (i - x) / width;
    sand[i] = tone;
    const opened = tone === 0 ? 1 : -1;
    if (want[i] === OPEN) todo -= opened;
    else if (want[i] === FILL) gaps += opened;
    if (y >= ground[x]) openBelow += opened;
    changed = true;
    mark(x, y);
  };

  const setWant = (i: number, value: number): void => {
    const was = want[i];
    if (was === value) return;
    if (sand[i] !== 0) {
      if (was === OPEN) todo--;
      if (value === OPEN) todo++;
    } else {
      if (was === FILL) gaps--;
      if (value === FILL) gaps++;
    }
    want[i] = value;
  };

  /** A number from 0 to 1 for a cell, with no pattern to it from one cell to the next. */
  const grain = (i: number): number => {
    let h = Math.imul(i ^ (i >>> 15), 0x2c1b3c6d);
    h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
    return ((h ^ (h >>> 15)) >>> 24) / 255;
  };

  /** Add a round piece to the plan. Its edge is ragged, as bitten sand is. */
  const stamp = (cx: number, cy: number, rx: number, ry: number, value: number): void => {
    const x0 = Math.max(2, Math.floor(cx - rx - 1));
    const x1 = Math.min(width - 3, Math.ceil(cx + rx + 1));
    const y0 = Math.max(0, Math.floor(cy - ry - 1));
    const y1 = Math.min(height - 3, Math.ceil(cy + ry + 1));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = y * width + x;
        const dx = (x + 0.5 - cx) / rx;
        // A room has a flatter floor than roof.
        const dy = (y + 0.5 - cy) / (rx !== ry && y + 0.5 > cy ? ry * 0.72 : ry);
        const edge = 1 + (grain(i) - 0.5) * (0.9 / rx);
        if (dx * dx + dy * dy > edge * edge) continue;
        if (value === FILL) {
          // What is filled in is no longer wanted open, or it would be dug again.
          setWant(i, sand[i] === 0 && y > skin[x] + 2 ? FILL : LEAVE);
        } else {
          setWant(i, value);
          if (asking) asked[i] = 1;
          if (instant && sand[i] !== 0) {
            spoil.push(sand[i]);
            setSand(i, 0);
          }
        }
      }
    }
  };

  /** Bring the outline, and how far every open cell is from sand, up to date. */
  const survey = (): void => {
    changed = false;
    for (let x = 0; x < width; x++) {
      let y = 0;
      while (y < height && sand[y * width + x] === 0) y++;
      top[x] = y;
      skin[x] = y;
    }
    // The ground's line does not drop into a hole: it crosses it.
    for (let x = 1; x < width; x++) skin[x] = Math.min(skin[x], skin[x - 1] + 2);
    for (let x = width - 2; x >= 0; x--) skin[x] = Math.min(skin[x], skin[x + 1] + 2);
    mouth.fill(0);
    hole.fill(0);
    // A hole goes down into the ground. The foot of a cliff that scooping left
    // in a hill is far under that line too, and taken for a hole it would keep
    // the ants off all the sand beside it.
    for (let x = 0; x < width; x++) if (top[x] - skin[x] > 4 && top[x] > ground[x]) hole[x] = 1;
    // A way in is one even while sand lies in it.
    for (const path of paths) {
      if (!path.shaft) continue;
      const x = Math.floor(path.xs[0]);
      for (let n = Math.max(0, x - 3); n <= Math.min(width - 1, x + 3); n++) hole[n] = 1;
    }
    for (let x = 0; x < width; x++) {
      if (hole[x] === 0) continue;
      const to = Math.min(width - 1, x + 9);
      for (let n = Math.max(0, x - 9); n <= to; n++) mouth[n] = 1;
    }

    for (let y = 0, i = 0; y < height; y++) {
      for (let x = 0; x < width; x++, i++) {
        if (sand[i] !== 0) {
          near[i] = 0;
          continue;
        }
        let v = NEAR_FAR;
        if (x > 0 && near[i - 1] + 3 < v) v = near[i - 1] + 3;
        if (y > 0) {
          const up = i - width;
          if (near[up] + 3 < v) v = near[up] + 3;
          if (x > 0 && near[up - 1] + 4 < v) v = near[up - 1] + 4;
          if (x < width - 1 && near[up + 1] + 4 < v) v = near[up + 1] + 4;
        }
        near[i] = v;
      }
    }
    for (let y = height - 1, i = size - 1; y >= 0; y--) {
      for (let x = width - 1; x >= 0; x--, i--) {
        let v = near[i];
        if (v === 0) continue;
        // The floor of the farm is as good as sand to stand on.
        if (y === height - 1) v = Math.min(v, 3);
        else {
          const down = i + width;
          if (near[down] + 3 < v) v = near[down] + 3;
          if (x > 0 && near[down - 1] + 4 < v) v = near[down - 1] + 4;
          if (x < width - 1 && near[down + 1] + 4 < v) v = near[down + 1] + 4;
        }
        if (x < width - 1 && near[i + 1] + 3 < v) v = near[i + 1] + 3;
        near[i] = v;
      }
    }
    for (let y = 0, i = 0; y < height; y++) {
      for (let x = 0; x < width; x++, i++) {
        const v = near[i];
        ok[i] = v >= ROOM_MIN && v <= (y < skin[x] + 2 ? ROOM_OUT : ROOM_IN) ? 1 : 0;
      }
    }
    for (let n = 0; n < stale.length; n++) {
      if (stale[n] === 0) continue;
      stale[n] = 0;
      dirty[n] = 1;
    }
  };

  const walk = (i: number): boolean => ok[i] === 1;
  const walkAt = (x: number, y: number): boolean =>
    x >= 0 && y >= 0 && x < width && y < height && walk(Math.floor(y) * width + Math.floor(x));
  const outside = (x: number, y: number): boolean => y < skin[x] + 1;
  const free = (x: number, y: number): boolean =>
    x >= 0 && x < width && y < height && (y < 0 || sand[y * width + x] === 0);

  // Ways through the tunnels ---------------------------------------------------

  let seeds = 0;
  const seed = (field: Uint16Array, i: number): void => {
    if (field[i] === 0) return;
    field[i] = 0;
    queue[seeds++] = i;
  };
  /** Every cell an ant can stand on, within reach of a place, is where to go. */
  const seedRound = (field: Uint16Array, cx: number, cy: number, r: number): void => {
    const x0 = Math.max(0, Math.floor(cx - r));
    const x1 = Math.min(width - 1, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r));
    const y1 = Math.min(height - 1, Math.ceil(cy + r));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = y * width + x;
        if (!walk(i)) continue;
        const dx = x + 0.5 - cx;
        const dy = y + 0.5 - cy;
        if (dx * dx + dy * dy <= r * r) seed(field, i);
      }
    }
  };
  /** How many steps it is to the nearest seed, for every cell an ant can stand on. */
  const flood = (field: Uint16Array): void => {
    let head = 0;
    let tail = seeds;
    seeds = 0;
    while (head < tail) {
      const i = queue[head++];
      const d = field[i] + 1;
      const x = i % width;
      for (let k = 0; k < 8; k++) {
        const dx = DX[k];
        if ((dx < 0 && x === 0) || (dx > 0 && x === width - 1)) continue;
        const n = i + DY[k] * width + dx;
        if (n < 0 || n >= size || field[n] <= d) continue;
        if (ok[n] === 0) continue;
        field[n] = d;
        queue[tail++] = n;
      }
    }
  };

  const floodOut = (): void => {
    toOut.fill(FAR);
    for (let x = 0; x < width; x++) {
      const to = Math.min(height - 1, skin[x]);
      for (let y = Math.max(0, skin[x] - 8); y <= to; y++) {
        if (walk(y * width + x)) seed(toOut, y * width + x);
      }
    }
    flood(toOut);
    // How far along the ground it is from each hole, whether or not the hole
    // is open: were it measured from inside, a hole that sand had fallen into
    // would get every load tipped on top of it, and never be cleared.
    away.fill(FAR);
    for (let x = 0; x < width; x++) {
      if (hole[x] === 0) continue;
      const to = Math.min(height - 1, skin[x]);
      for (let y = Math.max(0, skin[x] - 8); y <= to; y++) {
        if (toOut[y * width + x] === 0) seed(away, y * width + x);
      }
    }
    flood(away);
  };

  const exposed = (i: number, x: number, y: number): boolean =>
    (x > 0 && sand[i - 1] === 0) ||
    (x < width - 1 && sand[i + 1] === 0) ||
    (y > 0 && sand[i - width] === 0) ||
    (y < height - 1 && sand[i + width] === 0);

  const exposedToSand = (i: number, x: number): boolean =>
    (x > 0 && sand[i - 1] !== 0) ||
    (x < width - 1 && sand[i + 1] !== 0) ||
    sand[i - width] !== 0 ||
    sand[i + width] !== 0;

  /**
   * Bring one of the maps of the digging up to date. Faces that are near each
   * other are one piece of work, and each piece stays on the map it was on,
   * or the ants on their way to it would all have to turn round.
   */
  const floodDig = (digging: boolean, site: number): void => {
    digOn[site] = false;
    room[site] = 0;
    if (!digging || todo === 0) return;
    tileGroup.fill(-1);
    let count = 0;
    for (let y = 0, i = 0; y < height; y++) {
      for (let x = 0; x < width; x++, i++) {
        if (want[i] !== OPEN || sand[i] === 0 || !exposed(i, x, y)) continue;
        if (asked[i] === 0) tileGroup[(y >> 4) * tilesX + (x >> 4)] = -2;
        if (count < FACES) faceAt[count++] = i;
      }
    }
    // Tiles with digging in them that touch are one group.
    let groups = 0;
    siteLoad.fill(0);
    for (let t = 0; t < tileGroup.length; t++) {
      if (tileGroup[t] !== -2) continue;
      const group = Math.min(groups++, groupSite.length - 1);
      let kept = -1;
      let listed = 0;
      tileGroup[t] = group;
      tileList[listed++] = t;
      for (let n = 0; n < listed; n++) {
        const u = tileList[n];
        if (kept < 0) kept = tileSite[u];
        const ux = u % tilesX;
        const uy = (u - ux) / tilesX;
        for (let k = 0; k < 8; k++) {
          const vx = ux + DX[k];
          const vy = uy + DY[k];
          if (vx < 0 || vy < 0 || vx >= tilesX || vy >= tilesY) continue;
          const v = vy * tilesX + vx;
          if (tileGroup[v] !== -2) continue;
          tileGroup[v] = group;
          tileList[listed++] = v;
        }
      }
      groupSite[group] = kept;
      if (kept >= 0) siteLoad[kept]++;
    }
    // A new piece of work goes on the map with the least on it.
    for (let group = 0; group < Math.min(groups, groupSite.length); group++) {
      if (groupSite[group] >= 0) continue;
      let least = 1;
      for (let k = 2; k < SITES; k++) if (siteLoad[k] < siteLoad[least]) least = k;
      groupSite[group] = least;
      siteLoad[least]++;
    }
    for (let t = 0; t < tileGroup.length; t++) {
      tileSite[t] = tileGroup[t] < 0 ? -1 : groupSite[tileGroup[t]];
    }

    const field = toDigs[site];
    field.fill(FAR);
    for (let f = 0; f < count; f++) {
      const x = faceAt[f] % width;
      const y = (faceAt[f] - x) / width;
      const on = asked[faceAt[f]] === 1 ? 0 : tileSite[(y >> 4) * tilesX + (x >> 4)];
      if (on === site) seedRound(field, x + 0.5, y + 0.5, REACH);
    }
    digOn[site] = seeds > 0;
    // As many ants as can get at it, and a few on their way.
    room[site] = seeds > 0 ? (site === 0 ? 6 : 2) + Math.floor(seeds / 5) : 0;
    flood(field);
  };

  const floodFood = (): void => {
    foodOn = food.length > 0;
    if (!foodOn) return;
    toFood.fill(FAR);
    for (const f of food) seedRound(toFood, f.x, f.y, foodRadius(f) + 4);
    flood(toFood);
  };

  const floodStore = (): void => {
    toStore.fill(FAR);
    for (const room of rooms) seedRound(toStore, room.x, room.y + room.ry * 0.25, room.rx * 0.45);
    if (seeds === 0) {
      // No room yet: the far end of every tunnel will do for a larder.
      for (const path of paths) {
        const end = path.xs.length - 1;
        if (end > 6 && !path.shaft) seedRound(toStore, path.xs[end], path.ys[end], 7);
      }
    }
    storeOn = seeds > 0;
    flood(toStore);
  };

  const floodHaunt = (): void => {
    hauntOn = false;
    if (haunts.length === 0) return;
    toHaunt.fill(FAR);
    for (let n = 0; n < haunts.length; n += 2) seedRound(toHaunt, haunts[n], haunts[n + 1], 4);
    hauntOn = seeds > 0;
    flood(toHaunt);
  };

  /** A column of a hill, with sand to spare that is not at a tunnel's mouth. */
  const hill = (x: number): boolean => top[x] <= ground[x] - 2 && mouth[x] === 0;

  const floodFill = (digging: boolean): void => {
    fillOn = false;
    if (!job || !digging) return;
    toHill.fill(FAR);
    for (let x = 2; x < width - 2; x++) {
      if (!hill(x)) continue;
      for (let y = Math.max(0, top[x] - 6); y < top[x]; y++) {
        if (walk(y * width + x)) seed(toHill, y * width + x);
      }
    }
    const hills = seeds > 0;
    hillsLeft = hills;
    flood(toHill);
    toFill.fill(FAR);
    // Ants pack the far end first, the cells furthest from the way out, or they
    // would wall off the part of the tunnel behind them and leave it hollow.
    let deepest = -1;
    for (let i = width; i < size; i++) {
      if (want[i] !== FILL || ok[i] === 0 || toOut[i] === FAR) continue;
      if (toOut[i] > deepest) deepest = toOut[i];
    }
    job.done = deepest < 0;
    for (let i = width; i < size && deepest >= 0; i++) {
      if (want[i] !== FILL || ok[i] === 0 || toOut[i] === FAR) continue;
      if (toOut[i] >= deepest - 5) seed(toFill, i);
    }
    fillOn = hills && seeds > 0;
    flood(toFill);
  };

  // Loose sand -----------------------------------------------------------------

  const spill = (x: number, y: number, vx: number, vy: number, tone: number): void => {
    if (looseCount >= MAX_LOOSE) return;
    const n = looseCount++;
    looseX[n] = clamp(x, 0.5, width - 0.5);
    looseY[n] = y;
    looseVX[n] = vx;
    looseVY[n] = vy;
    looseTone[n] = tone;
  };

  const fall = (dt: number): void => {
    for (let n = looseCount - 1; n >= 0; n--) {
      let x = looseX[n];
      let y = looseY[n];
      let vx = looseVX[n];
      const vy = Math.min(TERMINAL, looseVY[n] + GRAVITY * dt);
      const steps = Math.max(1, Math.ceil(Math.max(Math.abs(vx), Math.abs(vy)) * dt));
      let sx = (vx * dt) / steps;
      const sy = (vy * dt) / steps;
      let hit = false;
      for (let s = 0; s < steps; s++) {
        let nx = x + sx;
        const ny = y + sy;
        if (nx < 0.5 || nx > width - 0.5) {
          vx = -vx * 0.3;
          sx = -sx * 0.3;
          nx = x;
        }
        if (!free(Math.floor(nx), Math.floor(ny))) {
          hit = true;
          break;
        }
        x = nx;
        y = ny;
      }
      if (!hit) {
        looseX[n] = x;
        looseY[n] = y;
        looseVX[n] = vx;
        looseVY[n] = vy;
        continue;
      }
      const cx = Math.floor(x);
      let cy = Math.floor(y);
      // Something may have come to rest here since: lie on top of it.
      while (cy > 0 && !free(cx, cy)) cy--;
      let to = 0;
      if (free(cx, cy + 1)) {
        // It only caught a corner.
        looseX[n] = cx + 0.5;
        looseY[n] = cy + 1.5;
        looseVX[n] = vx * 0.5;
        looseVY[n] = 40;
        continue;
      }
      const first = vx > 2 ? 1 : vx < -2 ? -1 : rng.next() < 0.5 ? 1 : -1;
      for (let s = 0; s < 2 && to === 0; s++) {
        const d = s === 0 ? first : -first;
        if (!free(cx + d, cy)) continue;
        if (free(cx + d, cy + 1)) to = d;
        // A grain rolls on over a ledge two grains wide, and half of them over
        // one of three, so a heap lies far flatter than the diagonal of the cells.
        else if (!free(cx + 2 * d, cy)) continue;
        else if (free(cx + 2 * d, cy + 1)) to = 2 * d;
        else if (rng.next() < 0.5 && free(cx + 3 * d, cy) && free(cx + 3 * d, cy + 1)) to = 3 * d;
      }
      if (to !== 0) {
        looseX[n] = cx + to + 0.5;
        looseY[n] = cy + 1.5;
        looseVX[n] = to * 12;
        looseVY[n] = 30;
        continue;
      }
      if (cy >= 0) {
        setSand(cy * width + cx, looseTone[n]);
        if (cy < top[cx]) top[cx] = cy;
      }
      const last = --looseCount;
      looseX[n] = looseX[last];
      looseY[n] = looseY[last];
      looseVX[n] = looseVX[last];
      looseVY[n] = looseVY[last];
      looseTone[n] = looseTone[last];
    }
  };

  // The plan -------------------------------------------------------------------

  /** What a head would run into at a place: 0 is untouched sand. */
  const busy = (x: number, y: number, shaft: boolean): number => {
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    if (cx < 12 || cx > width - 13 || cy > height - 10 || cy < 0) return 2;
    if (!shaft && cy < skin[cx] + 14) return 2;
    const i = cy * width + cx;
    if (want[i] === OPEN) return 1;
    return sand[i] === 0 && cy > skin[cx] ? 1 : 0;
  };
  const crowd = (x: number, y: number, a: number, shaft: boolean): number => {
    let sum = 0;
    for (const far of [9, 13, 18]) {
      for (const off of [-0.45, 0, 0.45]) {
        sum += busy(x + Math.cos(a + off) * far, y + Math.sin(a + off) * far, shaft);
      }
    }
    return sum;
  };
  /** Sand still to dig near a head. It does not run ahead of the ants. */
  const pending = (cx: number, cy: number): number => {
    let count = 0;
    const x0 = Math.max(0, Math.floor(cx - 11));
    const x1 = Math.min(width - 1, Math.ceil(cx + 11));
    const y0 = Math.max(0, Math.floor(cy - 11));
    const y1 = Math.min(height - 1, Math.ceil(cy + 11));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = y * width + x;
        if (want[i] === OPEN && sand[i] !== 0) count++;
      }
    }
    return count;
  };

  const depth = (): number => height - ground[width >> 1];
  /** Lengths are in cells of a farm of the usual size, and shorter in a small one. */
  const scale = (): number => clamp(Math.min(width / 560, depth() / 220), 0.35, 1.4);

  const begin = (parent: Path | null, x: number, y: number, a: number, dir: number): Head => {
    const path: Path = {
      xs: [x],
      ys: [y],
      parent,
      kids: 0,
      shaft: dir === 0,
      room: null,
      growing: true,
      kept: false,
      drawn: false,
    };
    if (parent) parent.kids++;
    paths.push(path);
    const left = dir === 0 ? depth() * rng.range(0.2, 0.42) : rng.range(45, 130) * scale();
    const head: Head = { path, x, y, a, left, dir, wobble: rng.range(0, TAU), wait: 0 };
    heads.push(head);
    // A way in is worn wide at the top, where everything comes and goes.
    if (dir === 0) stamp(x, y + 3, WAY_IN, WAY_IN, OPEN);
    else stamp(x, y, TUNNEL, TUNNEL, OPEN);
    return head;
  };

  const branch = (path: Path, k: number, dir: number, steep: boolean): boolean => {
    const x = path.xs[k];
    const y = path.ys[k];
    if (y < skin[Math.floor(x)] + 18) return false;
    const slant = steep ? rng.range(0.9, 1.4) : rng.range(0.12, 0.75);
    const a = dir > 0 ? slant : Math.PI - slant;
    if (crowd(x, y, a, false) > 0) return false;
    begin(path, x, y, a, dir);
    return true;
  };

  const finish = (head: Head, room: boolean): void => {
    const { path } = head;
    path.growing = false;
    // There is new spoil on the hills, to try again with.
    for (const other of paths) other.kept = false;
    heads.splice(heads.indexOf(head), 1);
    const end = path.xs.length - 1;
    if (path.shaft) {
      // A way down is no use by itself.
      const first = rng.next() < 0.5 ? 1 : -1;
      branch(path, end, first, false);
      if (rng.next() < 0.7) branch(path, Math.max(0, end - 4), -first, false);
      return;
    }
    if (!room || end < 8 || rng.next() > 0.75) return;
    const rx = rng.range(11, 18) * clamp(scale(), 0.6, 1.1);
    const ry = rng.range(7.2, 9.4);
    const x = head.x + Math.cos(head.a) * rx * 0.5;
    const y = head.y;
    for (let n = 0; n < 8; n++) {
      const a = (n / 8) * TAU;
      const far = busy(x + Math.cos(a) * (rx + 7), y + Math.sin(a) * (ry + 7), false);
      // Its own tunnel comes in from behind, and is no reason not to make a room.
      if (far > 0 && Math.cos(a - head.a) > -0.3) return;
    }
    path.room = { x, y, rx, ry };
    rooms.push(path.room);
    stamp(x, y, rx, ry, OPEN);
  };

  const creep = (head: Head): void => {
    if (!instant && pending(head.x, head.y) > 90) {
      head.wait += 0.25;
      // Ants that cannot get to it never will.
      if (head.wait > 60) finish(head, false);
      return;
    }
    head.wait = 0;
    const shaft = head.dir === 0;
    const sway = Math.sin(head.wobble);
    const aim = shaft
      ? Math.PI / 2 + sway * 0.45
      : (head.dir > 0 ? 0.4 : Math.PI - 0.4) + sway * 0.4;
    let best = head.a;
    let least = Infinity;
    let inWay = 0;
    for (let k = -2; k <= 2; k++) {
      const a = head.a + k * 0.11;
      const met = crowd(head.x, head.y, a, shaft);
      const cost = Math.abs(turnBy(a, aim)) * 1.3 + met * 0.9 + rng.next() * 0.12;
      if (cost >= least) continue;
      least = cost;
      best = a;
      inWay = met;
    }
    if (inWay >= 3 && head.path.xs.length > 5) {
      finish(head, inWay < 6);
      return;
    }
    head.a = best;
    head.x += Math.cos(best) * 2;
    head.y += Math.sin(best) * 2;
    head.wobble += rng.range(0.16, 0.3);
    head.left -= 2;
    const r = TUNNEL + Math.sin(head.wobble * 1.7) * 0.5;
    stamp(head.x, head.y, r, r, OPEN);
    head.path.xs.push(head.x);
    head.path.ys.push(head.y);
    if (head.left <= 0) finish(head, true);
  };

  const advance = (): void => {
    for (let n = heads.length - 1; n >= 0; n--) creep(heads[n]);
    if (job) pack();
  };

  /** Want open again every tunnel and room there is, all but one. */
  const reopen = (but: Path): void => {
    for (const path of paths) {
      if (path === but) continue;
      for (let k = 0; k < path.xs.length; k++) {
        stamp(path.xs[k], path.ys[k], TUNNEL, TUNNEL, OPEN);
      }
    }
    for (const { x, y, rx, ry } of rooms) stamp(x, y, rx, ry, OPEN);
  };

  /** Whether there is still sand to dig out of a drawn tunnel. */
  const unfinished = (path: Path): boolean => {
    const r = Math.floor(TUNNEL) - 1;
    for (let n = 0; n < path.xs.length; n++) {
      const cx = Math.floor(path.xs[n]);
      const cy = Math.floor(path.ys[n]);
      for (let y = Math.max(0, cy - r); y <= Math.min(height - 1, cy + r); y++) {
        for (let x = Math.max(0, cx - r); x <= Math.min(width - 1, cx + r); x++) {
          const i = y * width + x;
          if (want[i] === OPEN && sand[i] !== 0) return true;
        }
      }
    }
    return false;
  };

  /**
   * Remember what a finger drew, and the way dug to it, as a tunnel that can be
   * filled in. Without it the sand somebody opened is never taken back, and
   * enough of it leaves the colony with nothing it may dig.
   */
  const remember = (link: number[]): void => {
    if (stroke.length < 4) return;
    const xs: number[] = [];
    const ys: number[] = [];
    // A scribble that will not go into so few points is taken more coarsely.
    for (let gap = 2; ; gap *= 1.5) {
      xs.length = ys.length = 0;
      for (const line of [stroke, link]) {
        for (let n = 0; n + 1 < line.length; n += 2) {
          const ax = line[Math.max(0, n - 2)];
          const ay = line[Math.max(1, n - 1)];
          const steps = Math.max(1, Math.ceil(Math.hypot(line[n] - ax, line[n + 1] - ay) / 2));
          for (let s = 1; s <= steps; s++) {
            const x = ax + ((line[n] - ax) * s) / steps;
            const y = ay + ((line[n + 1] - ay) * s) / steps;
            if (xs.every((px, k) => Math.hypot(px - x, ys[k] - y) >= gap)) {
              xs.push(x);
              ys.push(y);
            }
          }
        }
      }
      if (xs.length < DRAWN_POINTS) break;
    }
    // Both ends, whatever was near them.
    xs.push(stroke[stroke.length - 2]);
    ys.push(stroke[stroke.length - 1]);
    paths.push({
      xs,
      ys,
      parent: null,
      kids: 0,
      shaft: false,
      room: null,
      growing: false,
      kept: false,
      drawn: true,
    });
    let drawn = 0;
    for (const path of paths) if (path.drawn) drawn++;
    // The oldest is forgotten and stays dug, unless it is being filled just now.
    if (drawn > MAX_DRAWN) {
      const old = paths.findIndex((path) => path.drawn && path !== job?.path);
      paths.splice(old, 1);
    }
  };

  /** A tunnel with nothing growing from it is to be filled in again. */
  const fillIn = (path: Path): void => {
    job = { path, done: false };
    // Whether there is sand for it is not yet known: what the last job found
    // is no answer, and the first look at the hills for this one will say.
    hillsLeft = true;
    // A stub is left where it joined the tunnel it grew from. A drawn one grew
    // from nothing.
    for (let k = path.xs.length - 1; k >= (path.drawn ? 0 : 5); k--) {
      stamp(path.xs[k], path.ys[k], TUNNEL + 2, TUNNEL + 2, FILL);
    }
    // A finger goes where it likes, across ways the colony still uses, and
    // filling those would shut in all that is beyond them.
    if (path.drawn) reopen(path);
    if (!path.room) return;
    const { x, y, rx, ry } = path.room;
    stamp(x, y, rx + 1.6, ry + 1.6, FILL);
    rooms.splice(rooms.indexOf(path.room), 1);
    path.room = null;
  };

  /** See how the filling in goes. */
  const pack = (): void => {
    if (!job) return;
    const { path } = job;
    if (!job.done) {
      if (hillsLeft) return;
      // No sand left on the ground to do it with. Leave the tunnel as it is.
      for (let i = 0; i < size; i++) if (want[i] === FILL) setWant(i, LEAVE);
      path.kept = true;
      job = null;
      return;
    }
    // What the ants could not get at trickles in by itself.
    for (let i = width; i < size - width && gaps > 0; i++) {
      if (want[i] !== FILL || sand[i] !== 0) continue;
      setSand(i, lastTone);
      setWant(i, LEAVE);
    }
    paths.splice(paths.indexOf(path), 1);
    if (path.parent) path.parent.kids--;
    job = null;
  };

  const plan = (): void => {
    // A way in that sand has fallen on, or been poured on, is wanted open again.
    for (const path of paths) {
      if (!path.shaft) continue;
      // All the way up through whatever hill has grown beside it, too: sand
      // that leans in from one side can shut a hole without lying in it.
      const x = Math.floor(path.xs[0]);
      let high = top[x];
      for (let n = Math.max(0, x - 6); n <= Math.min(width - 1, x + 6); n++) {
        high = Math.min(high, top[n]);
      }
      for (let y = high; y < path.ys[0] + 4; y += 2) stamp(x + 0.5, y, WAY_IN, WAY_IN, OPEN);
    }
    if (heads.length >= clamp(Math.round(ants.length / 22), 2, 6)) return;
    if ((openBelow + todo) / below >= HOLLOW) {
      if (job || heads.length > 0) return;
      // Its own first. What was drawn goes only once it has been dug.
      const old =
        paths.find(
          (path) =>
            !path.drawn &&
            path.kids === 0 &&
            !path.shaft &&
            !path.growing &&
            !path.kept &&
            path.xs.length > 8,
        ) ?? paths.find((path) => path.drawn && path.kids === 0 && !path.kept && !unfinished(path));
      // With nothing to fill in, the colony digs on: a little more hollow is
      // better than ants with nothing to do, and it brings sand up.
      if (old) {
        fillIn(old);
        return;
      }
    }
    let shafts = 0;
    for (const path of paths) if (path.shaft) shafts++;
    if (shafts < clamp(Math.round(width / 300), 1, 3)) {
      let best = -1;
      let room = 0;
      for (let n = 0; n < 14; n++) {
        const x = rng.int(Math.floor(width * 0.12), Math.ceil(width * 0.88));
        let clear = Math.min(x, width - x) * 1.5;
        for (const path of paths) {
          if (path.shaft) clear = Math.min(clear, Math.abs(path.xs[0] - x));
        }
        if (clear > room) {
          room = clear;
          best = x;
        }
      }
      if (best >= 0 && room > Math.min(70, width * 0.2)) {
        begin(null, best + 0.5, top[best] + 1, Math.PI / 2, 0);
        return;
      }
    }
    for (let n = 0; n < 12; n++) {
      const path = rng.pick(paths);
      if (!path || path.kids >= 3 || path.xs.length < 6) continue;
      const end = path.xs.length - 1;
      const k = rng.next() < 0.4 ? end : rng.int(3, end + 1);
      if (branch(path, k, rng.next() < 0.5 ? 1 : -1, rng.next() < 0.25)) return;
    }
  };

  // The ants -------------------------------------------------------------------

  const place = (ant: Ant, inside: boolean): void => {
    for (let n = 0; n < 300; n++) {
      const x = rng.int(2, width - 2);
      const y = rng.int(0, height);
      const i = y * width + x;
      if (!walk(i) || toOut[i] === FAR || outside(x, y) === inside) continue;
      ant.x = x + 0.5;
      ant.y = y + 0.5;
      return;
    }
    const x = rng.int(4, width - 4);
    ant.x = x + 0.5;
    ant.y = skin[x] - 3.5;
  };

  const newAnt = (): Ant => ({
    x: 0,
    y: 0,
    a: rng.range(0, TAU),
    task: 'idle',
    load: 0,
    tone: 0,
    work: 0,
    aim: -1,
    rest: 0,
    site: 0,
    think: rng.range(0, 1.5),
    reach: -1,
    stride: rng.range(0, 20),
    pace: rng.range(0.85, 1.15),
    stuck: 0,
    drift: 0,
    roam: 0,
  });

  const idle = (ant: Ant, think = 0.3): void => {
    ant.task = 'idle';
    ant.roam = 0;
    ant.work = 0;
    ant.aim = -1;
    ant.stuck = 0;
    ant.think = think;
  };

  /** Turn towards a way and walk it, sliding along whatever is in the way. */
  const go = (ant: Ant, dx: number, dy: number, far: number, turn: number): number => {
    const off = turnBy(ant.a, Math.atan2(dy, dx));
    ant.a += clamp(off, -turn, turn);
    // An ant that has to turn round does it nearly on the spot.
    const step = far * Math.max(0.12, Math.cos(off));
    const nx = ant.x + Math.cos(ant.a) * step;
    const ny = ant.y + Math.sin(ant.a) * step;
    let moved = step;
    if (walkAt(nx, ny)) {
      ant.x = nx;
      ant.y = ny;
    } else if (walkAt(nx, ant.y)) {
      moved = Math.abs(nx - ant.x);
      ant.x = nx;
    } else if (walkAt(ant.x, ny)) {
      moved = Math.abs(ny - ant.y);
      ant.y = ny;
    } else {
      moved = 0;
    }
    ant.stride += moved;
    return moved;
  };

  let wayX = 0;
  let wayY = 0;
  /** The very next cell of that way, which can always be walked to. */
  let stepX = 0;
  let stepY = 0;
  /** Which way is downhill on a map, looking a few steps ahead. */
  const follow = (field: Uint16Array, ant: Ant): boolean => {
    let cx = Math.floor(ant.x);
    let cy = Math.floor(ant.y);
    let d = field[cy * width + cx];
    if (d === FAR) return false;
    const hx = Math.cos(ant.a);
    const hy = Math.sin(ant.a);
    let hops = 0;
    for (; hops < 5 && d > 0; hops++) {
      let best = -1;
      let least = d;
      let straight = -9;
      for (let k = 0; k < 8; k++) {
        const x = cx + DX[k];
        const y = cy + DY[k];
        if (x < 0 || y < 0 || x >= width || y >= height) continue;
        const f = field[y * width + x];
        if (f >= d || f > least) continue;
        // Of two ways as short, the one that needs the least turning.
        const along = (DX[k] * hx + DY[k] * hy) * (k < 4 ? 1 : 0.7071);
        if (f === least && along <= straight) continue;
        least = f;
        straight = along;
        best = k;
      }
      if (best < 0) break;
      cx += DX[best];
      cy += DY[best];
      d = least;
      if (hops === 0) {
        stepX = cx + 0.5;
        stepY = cy + 0.5;
      }
    }
    if (hops === 0) return false;
    const dx = cx + 0.5 - ant.x;
    const dy = cy + 0.5 - ant.y;
    const far = Math.hypot(dx, dy) || 1;
    // Keep to the right, so that two files can pass in a tunnel.
    wayX = dx / far - (dy / far) * 0.45;
    wayY = dy / far + (dx / far) * 0.45;
    return true;
  };

  /** Which way leads on from the nearest way in, out on the ground. */
  const climb = (ant: Ant): boolean => {
    let cx = Math.floor(ant.x);
    let cy = Math.floor(ant.y);
    let d = away[cy * width + cx];
    const hx = Math.cos(ant.a);
    const hy = Math.sin(ant.a);
    let hops = 0;
    for (; hops < 5; hops++) {
      let best = -1;
      let straight = -9;
      for (let k = 0; k < 8; k++) {
        const x = cx + DX[k];
        const y = cy + DY[k];
        if (x < 0 || y < 0 || x >= width || y >= height) continue;
        const f = away[y * width + x];
        if (f === FAR || f <= d) continue;
        const along = (DX[k] * hx + DY[k] * hy) * (k < 4 ? 1 : 0.7071);
        if (along <= straight) continue;
        straight = along;
        best = k;
      }
      if (best < 0) break;
      cx += DX[best];
      cy += DY[best];
      d++;
      if (hops === 0) {
        stepX = cx + 0.5;
        stepY = cy + 0.5;
      }
    }
    if (hops === 0) return false;
    const dx = cx + 0.5 - ant.x;
    const dy = cy + 0.5 - ant.y;
    const far = Math.hypot(dx, dy) || 1;
    wayX = dx / far;
    wayY = dy / far;
    return true;
  };

  /** Stroll: a way that curves a little, and turns at a wall. */
  const stroll = (ant: Ant, n: number, far: number, turn: number, dt: number): void => {
    ant.drift = clamp(ant.drift + rng.normal() * dt * 5, -1.6, 1.6);
    const a = ant.a + ant.drift * dt * 3;
    const moved = go(ant, Math.cos(a) + pushX[n], Math.sin(a) + pushY[n], far, turn);
    if (moved > far * 0.3) return;
    // Look for a way on, one side first and then the other.
    const first = rng.next() < 0.5 ? 1 : -1;
    for (let k = 1; k <= 4; k++) {
      for (const side of [first, -first]) {
        const b = ant.a + side * k * 0.7;
        if (!walkAt(ant.x + Math.cos(b) * 2.5, ant.y + Math.sin(b) * 2.5)) continue;
        ant.a += side * turn * 2;
        ant.drift = 0;
        return;
      }
    }
  };

  /** An ant where no ant can stand: sand fell on it, or was packed round it. */
  const rescue = (ant: Ant, far: number): void => {
    const cx = Math.floor(ant.x);
    const cy = Math.floor(ant.y);
    let best = -1;
    let least = Infinity;
    for (let wide = 0; wide < 2 && best < 0; wide++) {
      const reach = wide === 0 ? 6 : 18;
      const stride = wide === 0 ? 1 : 2;
      for (let dy = -reach; dy <= reach; dy += stride) {
        for (let dx = -reach; dx <= reach; dx += stride) {
          const x = cx + dx;
          const y = cy + dy;
          if (x < 0 || y < 0 || x >= width || y >= height || !walk(y * width + x)) continue;
          const d = dx * dx + dy * dy;
          if (d < least) {
            least = d;
            best = y * width + x;
          }
        }
      }
    }
    let dx = 0;
    let dy = -1;
    if (best >= 0) {
      dx = (best % width) + 0.5 - ant.x;
      dy = Math.floor(best / width) + 0.5 - ant.y;
    }
    const d = Math.hypot(dx, dy) || 1;
    ant.a += clamp(turnBy(ant.a, Math.atan2(dy, dx)), -0.3, 0.3);
    const step = Math.min(d, Math.max(far, 0.25));
    ant.x = clamp(ant.x + (dx / d) * step, 1, width - 1);
    ant.y = clamp(ant.y + (dy / d) * step, 1, height - 1);
    ant.stride += step;
  };

  /** The nearest sand in the plan within an ant's reach, or -1. */
  const face = (ant: Ant): number => {
    const cx = Math.floor(ant.x);
    const cy = Math.floor(ant.y);
    let best = -1;
    let least = (REACH + 1.5) ** 2;
    for (let dy = -6; dy <= 6; dy++) {
      for (let dx = -6; dx <= 6; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 0 || x >= width || y >= height) continue;
        const i = y * width + x;
        if (want[i] !== OPEN || sand[i] === 0 || !exposed(i, x, y)) continue;
        const d = dx * dx + dy * dy;
        if (d < least) {
          least = d;
          best = i;
        }
      }
    }
    return best;
  };

  /**
   * Where an ant puts the next grain of what it packs: against sand, within its
   * reach, and as far from the way out as it can, so nothing behind is left hollow.
   */
  const gap = (ant: Ant, outX: number, outY: number): number => {
    const cx = Math.floor(ant.x);
    const cy = Math.floor(ant.y);
    let best = -1;
    let most = -Infinity;
    for (let dy = -7; dy <= 7; dy++) {
      for (let dx = -7; dx <= 7; dx++) {
        const d = dx * dx + dy * dy;
        // Never onto the ant itself.
        if (d > 49 || d < 3) continue;
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 1 || x >= width || y >= height) continue;
        const i = y * width + x;
        if (want[i] !== FILL || sand[i] !== 0) continue;
        if (y < height - 1 && !exposedToSand(i, x)) continue;
        const deep = -(dx * outX + dy * outY) + dy * 0.3;
        if (deep > most) {
          most = deep;
          best = i;
        }
      }
    }
    return best;
  };

  const bite = (ant: Ant, at: number): void => {
    const cx = at % width;
    const cy = Math.floor(at / width);
    ant.tone = sand[at];
    let taken = 0;
    // The nearest first, so a mouthful is a lump and not a line.
    for (let ring = 0; ring < RINGS.length; ring++) {
      const reach = RINGS[ring];
      for (let dy = -2; dy <= 2 && taken < BITE; dy++) {
        for (let dx = -2; dx <= 2 && taken < BITE; dx++) {
          if (dx * dx + dy * dy !== reach) continue;
          const x = cx + dx;
          const y = cy + dy;
          if (x < 0 || y < 0 || x >= width || y >= height) continue;
          const i = y * width + x;
          if (want[i] !== OPEN || sand[i] === 0) continue;
          setSand(i, 0);
          taken++;
        }
      }
    }
    ant.load = taken;
    ant.task = taken > 0 ? 'haul' : 'idle';
    ant.reach = -1;
    ant.work = 0;
    ant.aim = -1;
    ant.stuck = 0;
  };

  /** Take a mouthful off the top of a hill, a grain at a time from the highest of it. */
  const scoop = (ant: Ant): void => {
    const cx = Math.floor(ant.x);
    const from = Math.max(2, cx - 5);
    const to = Math.min(width - 3, cx + 5);
    const share = Math.round(BITE * HAULED);
    let taken = 0;
    for (; taken < share; taken++) {
      let best = -1;
      for (let x = from; x <= to; x++) {
        if (hill(x) && (best < 0 || top[x] < top[best])) best = x;
      }
      if (best < 0) break;
      const i = top[best] * width + best;
      ant.tone = sand[i];
      setSand(i, 0);
      top[best]++;
    }
    ant.work = 0;
    ant.stuck = 0;
    if (taken === 0) {
      idle(ant);
      return;
    }
    ant.load = BITE;
    ant.task = 'pack';
  };

  /** Hold a point of the finger's way, in a fixed space however long it goes on. */
  const hold = (x: number, y: number): void => {
    let n = stroke.length;
    // The last point follows the finger until it is far enough on to stay.
    if (
      n >= 4 &&
      Math.hypot(stroke[n - 2] - stroke[n - 4], stroke[n - 1] - stroke[n - 3]) < strokeGap
    ) {
      stroke[n - 2] = x;
      stroke[n - 1] = y;
      return;
    }
    stroke.push(x, y);
    n += 2;
    if (n <= MAX_STROKE * 2) return;
    // Every other one goes, in place, and the two ends stay.
    let kept = 0;
    for (let i = 0; i < n - 2; i += 4) {
      stroke[kept++] = stroke[i];
      stroke[kept++] = stroke[i + 1];
    }
    stroke[kept++] = x;
    stroke[kept++] = y;
    stroke.length = kept;
    strokeGap = Math.max(2, strokeGap * 2);
  };

  /** Sand out of an ant's jaws, laid back on top of the column it is in. */
  const giveBack = (column: number, tone: number): void => {
    for (let n = 0; n < width; n++) {
      const x = (column + n) % width;
      let y = 0;
      while (y < height && sand[y * width + x] === 0) y++;
      // Full to the lid: the next column will have it.
      if (y === 0) continue;
      setSand((y - 1) * width + x, tone);
      return;
    }
  };

  const tip = (ant: Ant): void => {
    const grains = Math.round(ant.load * HAULED);
    for (let n = 0; n < grains; n++) {
      spill(
        ant.x + Math.cos(ant.a) * 2 + rng.range(-1, 1),
        ant.y - rng.range(0, 1.5),
        (Math.cos(ant.a) < 0 ? -1 : 1) * rng.range(3, 16),
        -rng.range(2, 14),
        ant.tone,
      );
    }
    ant.load = 0;
    idle(ant, 0);
    ant.rest = 0.12;
  };

  const rethink = (ant: Ant, i: number, n: number): void => {
    const count = ants.length;
    ant.think = rng.range(0.5, 1.6);
    if (foodOn && toFood[i] !== FAR) {
      let morsels = 0;
      for (const f of food) morsels += f.left;
      if (nForage < Math.min(morsels, Math.ceil(count * 0.45))) {
        ant.task = 'forage';
        nForage++;
        return;
      }
    }
    // One ant in four keeps house: it fetches food, but never digs. A nest
    // where every ant is at the one face has nobody at home in it.
    const works = n % 4 !== 0;
    // No more go to a face than can get at it, or most would walk all the way
    // down to find it already bitten back.
    for (let k = 0; works && k < SITES; k++) {
      const site = k === 0 ? 0 : 1 + ((n + k + tick) % (SITES - 1));
      if (!digOn[site] || toDigs[site][i] === FAR || diggers[site] >= room[site]) continue;
      ant.task = 'dig';
      ant.site = site;
      diggers[site]++;
      return;
    }
    if (works && fillOn && toHill[i] !== FAR && nFill < Math.min(Math.ceil(count * 0.5), 24)) {
      ant.task = 'scoop';
      nFill++;
      return;
    }
    // With nothing to do, some stand a while and the rest stroll: to a room,
    // out of doors, or nowhere in particular.
    const whim = rng.next();
    ant.roam = 0;
    if (whim < 0.2) ant.rest = rng.range(0.4, 2.2);
    else if (whim < 0.5 && storeOn && toStore[i] !== FAR) ant.roam = 1;
    else if (whim < 0.65 && hauntOn && toHaunt[i] !== FAR) ant.roam = 3;
    else if (whim < 0.8 && toOut[i] !== FAR && toOut[i] > 0) ant.roam = 2;
    if (ant.roam !== 0) ant.think = rng.range(4, 10);
  };

  /** Work at something for a moment, facing it. True when the moment is over. */
  const labour = (ant: Ant, x: number, y: number, dt: number, turn: number): boolean => {
    ant.a += clamp(turnBy(ant.a, Math.atan2(y - ant.y, x - ant.x)), -turn, turn);
    ant.work += dt / WORK;
    return ant.work >= 1;
  };

  const move = (ant: Ant, n: number, dt: number): void => {
    const cx = Math.floor(ant.x);
    const cy = Math.floor(ant.y);
    const i = cy * width + cx;
    const far = WALK * ant.pace * dt * slow[n] * (ant.load > 0 ? 0.88 : 1);
    if (!walk(i)) {
      rescue(ant, far);
      return;
    }
    const turn = TURN * dt;
    // Ants give each other room, at work or at rest.
    const px = ant.x + pushX[n] * dt * 7;
    const py = ant.y + pushY[n] * dt * 7;
    if (walkAt(px, py)) {
      ant.x = px;
      ant.y = py;
    }
    ant.think -= dt;
    if (ant.rest > 0) {
      ant.rest -= dt;
      return;
    }
    let field: Uint16Array | null = null;
    /** How far it walks this tick, along the map it follows. */
    let reach = far;
    switch (ant.task) {
      case 'idle':
        if (ant.think <= 0) rethink(ant, i, n);
        if (ant.task !== 'idle' || ant.rest > 0) return;
        if (ant.roam === 1) {
          if (storeOn && toStore[i] !== FAR && toStore[i] > 1) field = toStore;
          else {
            // There. It stands about a while, as ants in a room do.
            ant.roam = 0;
            ant.rest = rng.range(0.5, 3);
            return;
          }
        } else if (ant.roam === 2) {
          if (toOut[i] !== FAR && toOut[i] > 0) field = toOut;
          else ant.roam = 0;
        } else if (ant.roam === 3) {
          if (hauntOn && toHaunt[i] !== FAR && toHaunt[i] > 1) field = toHaunt;
          else {
            ant.roam = 0;
            ant.rest = rng.range(0.3, 1.5);
            return;
          }
        }
        if (!field) {
          stroll(ant, n, far * 0.55, turn, dt);
          return;
        }
        reach = far * 0.65;
        break;
      case 'dig': {
        const toDig = toDigs[ant.site];
        if (!digOn[ant.site] || toDig[i] === FAR) {
          idle(ant);
          return;
        }
        if (toDig[i] > 1) {
          field = toDig;
          break;
        }
        if (ant.aim < 0 || sand[ant.aim] === 0) ant.aim = face(ant);
        if (ant.aim < 0) {
          // Somebody else had it first.
          idle(ant, 0.2);
          return;
        }
        const x = (ant.aim % width) + 0.5;
        const y = Math.floor(ant.aim / width) + 0.5;
        if (labour(ant, x, y, dt, turn)) bite(ant, ant.aim);
        return;
      }
      case 'haul': {
        if (toOut[i] === 0) {
          if (ant.reach < 0) {
            ant.reach = (8 + rng.next() ** 2 * 70) * clamp(width / 560, 0.4, 1.3);
            ant.stuck = 0;
          }
          // Out in the open, it walks on from the way in until it has gone far
          // enough, or until there is no further to go.
          // A load put down on the slope that faces the way in, or on the very
          // top of a hill, rolls back down into it and is all to carry again.
          // So it goes over the top first, and a hill grows away from its hole.
          const way = Math.cos(ant.a) < 0 ? -4 : 4;
          const on = clamp(cx + way, 0, width - 1);
          const back = clamp(cx - way, 0, width - 1);
          const over = top[on] >= top[cx] && top[back] <= top[cx];
          const gone = away[i];
          if (gone === FAR) {
            // No hole anywhere to walk away from. It wanders a little first.
            ant.reach = Math.max(0, ant.reach - far);
            if (ant.reach > 0) {
              stroll(ant, n, far * 0.6, turn, dt);
              return;
            }
          } else if (!(gone >= ant.reach && over) && climb(ant)) {
            if (go(ant, wayX + pushX[n], wayY + pushY[n], far, turn) < far * 0.3) {
              go(ant, stepX - ant.x, stepY - ant.y, far, turn * 4);
            }
            return;
          }
          // Far enough, or as far as there is. But never down a hole.
          if (mouth[cx] !== 0 && ant.stuck < 4) {
            ant.stuck += dt;
            stroll(ant, n, far * 0.6, turn, dt);
          } else tip(ant);
          return;
        }
        if (toOut[i] === FAR) {
          // Shut in. It puts its load down and waits to be dug out.
          ant.stuck += dt;
          if (ant.stuck > 4) {
            ant.load = 0;
            idle(ant);
          } else stroll(ant, n, far * 0.5, turn, dt);
          return;
        }
        field = toOut;
        break;
      }
      case 'scoop':
        if (!fillOn || toHill[i] === FAR) {
          idle(ant);
          return;
        }
        if (toHill[i] > 1) {
          field = toHill;
          break;
        }
        if (labour(ant, ant.x, ant.y + 3, dt, turn)) scoop(ant);
        return;
      case 'pack': {
        if (!job || toFill[i] === FAR) {
          // Nowhere to put it now: back on the hill it goes.
          ant.task = 'haul';
          ant.reach = -1;
          return;
        }
        if (toFill[i] > 1) {
          field = toFill;
          break;
        }
        // Which way is out, so as to pack away from it.
        let outX = 0;
        let outY = 0;
        if (follow(toOut, ant)) {
          outX = wayX;
          outY = wayY;
        }
        if (ant.aim < 0 || sand[ant.aim] !== 0) ant.aim = gap(ant, outX, outY);
        if (ant.aim < 0) {
          ant.stuck += dt;
          if (ant.stuck > 1.5) {
            ant.task = 'haul';
            ant.reach = -1;
          } else stroll(ant, n, far * 0.5, turn, dt);
          return;
        }
        const x = (ant.aim % width) + 0.5;
        const y = Math.floor(ant.aim / width) + 0.5;
        if (!labour(ant, x, y, dt, turn)) return;
        lastTone = ant.tone;
        for (let k = 0; k < ant.load; k++) {
          const at = k === 0 ? ant.aim : gap(ant, outX, outY);
          if (at < 0) break;
          setSand(at, ant.tone);
          setWant(at, LEAVE);
        }
        ant.load = 0;
        idle(ant, 0);
        return;
      }
      case 'forage': {
        if (!foodOn || toFood[i] === FAR) {
          idle(ant);
          return;
        }
        if (toFood[i] > 1) {
          field = toFood;
          break;
        }
        let best: Food | null = null;
        let least = Infinity;
        for (const f of food) {
          const d = Math.hypot(f.x - ant.x, f.y - ant.y) - foodRadius(f);
          if (d < least) {
            least = d;
            best = f;
          }
        }
        if (!best || least > 8) {
          idle(ant);
          return;
        }
        if (!labour(ant, best.x, best.y, dt, turn)) return;
        best.left--;
        if (best.left <= 0) food.splice(food.indexOf(best), 1);
        ant.load = 1;
        ant.tone = best.kind;
        ant.task = 'store';
        ant.work = 0;
        ant.stuck = 0;
        return;
      }
      case 'store':
        if (storeOn && toStore[i] !== FAR && toStore[i] > 1) {
          field = toStore;
          break;
        }
        // In the larder, or with no larder to go to: put it down here.
        if (stores.length >= MAX_STORES) stores.shift();
        stores.push({ x: ant.x, y: ant.y, kind: ant.tone, age: 0 });
        ant.load = 0;
        idle(ant, 0);
        ant.rest = 0.3;
        return;
    }
    if (field && follow(field, ant)) {
      let moved = go(ant, wayX + pushX[n], wayY + pushY[n], reach, turn);
      // Looking ahead cut a corner that cannot be cut. One cell at a time, then.
      if (moved < reach * 0.3) moved = go(ant, stepX - ant.x, stepY - ant.y, reach, turn * 4);
      ant.stuck = moved < reach * 0.2 ? ant.stuck + dt : 0;
      // Two that meet head on in a narrow place: one of them steps aside.
      if (ant.stuck > 1.2) {
        ant.stuck = 0;
        ant.a += rng.range(-2, 2);
      }
    } else stroll(ant, n, far * 0.6, turn, dt);
  };

  /** Who is doing what, and who is in whose way. */
  const crowding = (): void => {
    nForage = nFill = 0;
    diggers.fill(0);
    const count = ants.length;
    for (let n = 0; n < count; n++) {
      pushX[n] = pushY[n] = 0;
      slow[n] = 1;
      const { task } = ants[n];
      if (task === 'dig') diggers[ants[n].site]++;
      else if (task === 'forage') nForage++;
      else if (task === 'scoop') nFill++;
    }
    for (let n = 0; n < count; n++) {
      const a = ants[n];
      for (let m = n + 1; m < count; m++) {
        const b = ants[m];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        if (dx > FILE || dx < -FILE || dy > FILE || dy < -FILE) continue;
        // Two going the same way keep further apart than two that only pass,
        // so that a file of ants is a file and not one long black line.
        const onA = a.rest <= 0 && a.work <= 0;
        const onB = b.rest <= 0 && b.work <= 0;
        const same = onA && onB && Math.cos(a.a - b.a) > 0;
        const reach = same ? FILE : APART;
        const d2 = dx * dx + dy * dy;
        if (d2 >= reach * reach) continue;
        const d = Math.sqrt(d2);
        // Two on the very same spot part along the way one of them faces.
        const ux = d > 0.01 ? dx / d : Math.cos(a.a);
        const uy = d > 0.01 ? dy / d : Math.sin(a.a);
        const push = 1 - d / reach;
        if (same) {
          pushX[n] -= ux * push;
          pushY[n] -= uy * push;
          pushX[m] += ux * push;
          pushY[m] += uy * push;
          // And the one behind waits its turn.
          const ahead = ux * Math.cos(a.a) + uy * Math.sin(a.a);
          const pace = clamp((d - 1.5) / 4, 0.3, 1);
          if (ahead > 0.6) slow[n] = Math.min(slow[n], pace);
          else if (ahead < -0.6) slow[m] = Math.min(slow[m], pace);
          continue;
        }
        // An ant on its way steps aside for one that is coming, or standing,
        // but is never pushed back by it: two files that meet in a tunnel
        // would stop each other dead. One standing is pushed any way at all.
        let side = onA ? -ux * -Math.sin(a.a) - uy * Math.cos(a.a) : 0;
        pushX[n] += onA ? -Math.sin(a.a) * side * push : -ux * push;
        pushY[n] += onA ? Math.cos(a.a) * side * push : -uy * push;
        side = onB ? ux * -Math.sin(b.a) + uy * Math.cos(b.a) : 0;
        pushX[m] += onB ? -Math.sin(b.a) * side * push : ux * push;
        pushY[m] += onB ? Math.cos(b.a) * side * push : uy * push;
      }
    }
  };

  // A shake --------------------------------------------------------------------

  const levelled = (from: number, to: number): void => {
    if (top[to] <= 1 || top[from] >= height) return;
    const at = top[from] * width + from;
    const tone = sand[at];
    sand[at] = 0;
    top[from]++;
    top[to]--;
    sand[top[to] * width + to] = tone;
  };

  /** One tick of a shake: the tunnels fall in and the hills slump flat. */
  const tumble = (dt: number): void => {
    for (let pass = 0; pass < 3; pass++) {
      for (let y = height - 1; y > 0; y--) {
        const row = y * width;
        for (let i = row; i < row + width; i++) {
          if (sand[i] !== 0 || sand[i - width] === 0) continue;
          sand[i] = sand[i - width];
          sand[i - width] = 0;
        }
      }
    }
    for (let x = 0; x < width; x++) {
      let y = 0;
      while (y < height && sand[y * width + x] === 0) y++;
      top[x] = y;
    }
    // Grains go to lower columns near and far, or a wide hill would take an age.
    for (let pass = 0; pass < SPANS.length; pass++) {
      const far = SPANS[pass];
      for (let x = 0; x + far < width; x++) {
        const lean = top[x + far] - top[x];
        if (lean >= 2) levelled(x, x + far);
        else if (lean <= -2) levelled(x + far, x);
      }
    }
    for (let x = 0; x < width; x++) skin[x] = top[x];
    dirty.fill(1);
    for (const ant of ants) {
      // Thrown about, and so not left in a heap over the way in they were under.
      const x = clamp(Math.floor(ant.x + rng.range(-7, 7)), 2, width - 3);
      ant.x = x + 0.5;
      ant.y = Math.max(2, top[x] - 3.5);
      ant.a += rng.range(-0.6, 0.6);
    }
    for (const f of food)
      f.y = Math.max(2, top[clamp(Math.floor(f.x), 0, width - 1)] - foodRadius(f));
    shaking = Math.max(0, shaking - dt);
    if (shaking > 0) {
      // The light in what is left of the tunnels, now and then.
      if (tick % 4 === 0) survey();
      return;
    }
    // Still again. Where the sand lies now is the ground, and nothing is planned.
    below = 1;
    openBelow = 0;
    for (let x = 0; x < width; x++) {
      ground[x] = top[x];
      below += height - top[x];
      for (let y = top[x]; y < height; y++) if (sand[y * width + x] === 0) openBelow++;
    }
    survey();
    floodOut();
  };

  // The farm as it is first seen -------------------------------------------------

  const fillFarm = (): void => {
    const y0 = Math.round(height * 0.3);
    const p = [rng.range(0, TAU), rng.range(0, TAU), rng.range(0, TAU), rng.range(0, TAU)];
    // Layers of uneven thickness, as they are laid down.
    const bounds: number[] = [];
    let sum = 0;
    for (let n = 0; n < LAYERS; n++) bounds.push((sum += rng.range(0.6, 1.5)));
    below = 1;
    for (let x = 0; x < width; x++) {
      ground[x] = Math.round(
        y0 +
          Math.sin(x * 0.011 + p[0]) * height * 0.014 +
          Math.sin(x * 0.031 + p[1]) * height * 0.006,
      );
      below += height - ground[x];
      const warp = Math.sin(x * 0.013 + p[2]) * 0.035 + Math.sin(x * 0.0041 + p[3]) * 0.05;
      for (let y = ground[x]; y < height; y++) {
        const deep = (y - ground[x]) / (height - y0) + warp + (rng.next() - 0.5) * 0.014;
        let layer = 0;
        while (layer < LAYERS - 1 && deep * sum > bounds[layer]) layer++;
        sand[y * width + x] = toneOf(layer, rng.next());
      }
    }
  };

  const settleIn = (): void => {
    survey();
    instant = true;
    for (let n = 0; n < 900 && openBelow / below < STARTED; n++) {
      if (n % 3 === 0) plan();
      advance();
    }
    instant = false;
    survey();
    // What came out of them lies beside the ways in, as it would if ants had
    // carried it: let it fall there now, before anyone is looking.
    const shafts = paths.filter((path) => path.shaft);
    const grains = Math.round(spoil.length * HAULED);
    for (let n = 0; n < grains && shafts.length > 0;) {
      for (; n < grains && looseCount < MAX_LOOSE / 4; n++) {
        const shaft = rng.pick(shafts);
        const far = (10 + rng.next() ** 2 * 70) * clamp(width / 560, 0.4, 1.3);
        const x = clamp(Math.round(shaft.xs[0] + (rng.next() < 0.5 ? far : -far)), 2, width - 3);
        spill(x + 0.5, top[x] - 2, 0, 0, spoil[Math.floor((n / grains) * spoil.length)]);
      }
      for (let t = 0; t < 12; t++) fall(1 / 60);
    }
    for (let t = 0; t < 600 && looseCount > 0; t++) fall(1 / 60);
    looseCount = 0;
    // Some of it rolled back into the ways in. The ants have had it out since.
    for (let i = 0; i < size; i++) if (want[i] === OPEN && sand[i] !== 0) setSand(i, 0);
    spoil.length = 0;
    survey();
    floodOut();
    for (let site = 0; site < SITES; site++) floodDig(true, site);
  };

  fillFarm();
  settleIn();

  return {
    width,
    height,
    sand,
    near,
    ground,
    skin,
    dirty,
    tilesX,
    tilesY,
    ants,
    food,
    stores,
    looseX,
    looseY,
    looseTone,
    get looseCount() {
      return looseCount;
    },
    get hollow() {
      return openBelow / below;
    },
    get shaking() {
      return shaking / SHAKE;
    },
    get trail() {
      return stroke.length / 2;
    },

    setAnts(count) {
      const wanted = clamp(Math.round(count), 0, MAX_ANTS);
      while (ants.length > wanted) ants.pop();
      while (ants.length < wanted) {
        const ant = newAnt();
        place(ant, rng.next() < 0.75);
        ants.push(ant);
      }
    },

    step(dt, speed, digging) {
      tick++;
      fall(dt);
      if (shaking > 0) {
        tumble(dt);
        return;
      }
      switch (tick % 8) {
        case 0:
          if (changed) survey();
          break;
        case 1:
          floodOut();
          break;
        case 2:
          floodDig(digging, digTurn);
          digTurn = (digTurn + 1) % SITES;
          break;
        case 3:
          floodFood();
          break;
        case 4:
          floodStore();
          break;
        case 5:
          floodFill(digging);
          break;
        case 6:
          floodHaunt();
          break;
      }
      for (const f of food) {
        const x = clamp(Math.floor(f.x), 0, width - 1);
        const under = Math.floor(f.y + foodRadius(f));
        if (free(x, under)) f.y += 1.2;
      }
      for (let n = stores.length - 1; n >= 0; n--) {
        const crumb = stores[n];
        crumb.age += dt * speed;
        if (crumb.age > 240) stores.splice(n, 1);
        else if (free(Math.floor(crumb.x), Math.floor(crumb.y + 1.2))) crumb.y += 0.8;
      }
      if (speed <= 0) return;
      if (digging) {
        planClock += dt * speed;
        while (planClock >= 0.25) {
          planClock -= 0.25;
          advance();
          if (++planCount % 4 === 0) plan();
        }
      }
      crowding();
      const count = ants.length;
      for (let n = 0; n < count; n++) move(ants[n], n, dt * speed);
    },

    carve(x0, y0, x1, y1) {
      const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
      for (let s = 0; s <= steps; s++) {
        const x = x0 + ((x1 - x0) * s) / steps;
        const y = y0 + ((y1 - y0) * s) / steps;
        const cx = Math.floor(x);
        const cy = Math.floor(y);
        if (cx < 3 || cx > width - 4 || cy < 0 || cy > height - 4) continue;
        if (cy < skin[cx] - 6) continue;
        asking = true;
        stamp(x, y, TUNNEL, TUNNEL, OPEN);
        asking = false;
        hold(x, y);
        // The fingertip itself goes through the sand at once, and kicks some up.
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            if (dx * dx + dy * dy > 3.3) continue;
            const i = (cy + dy) * width + cx + dx;
            if (cy + dy < 0 || sand[i] === 0) continue;
            if (rng.next() < 0.22) {
              spill(cx + dx + 0.5, cy + dy - 1, rng.range(-26, 26), -rng.range(20, 70), sand[i]);
            }
            setSand(i, 0);
          }
        }
      }
    },

    carved() {
      // Ants can only dig where they can get to. If no part of this is within
      // reach of a tunnel or of the ground, plan the shortest way to one.
      let best = -1;
      let least = Infinity;
      let toX = 0;
      let toY = 0;
      const stride = Math.max(2, Math.floor(stroke.length / 80) * 2);
      for (let n = 0; n < stroke.length; n += stride) {
        const x = stroke[n];
        const y = stroke[n + 1];
        const cx = Math.floor(x);
        const up = y - skin[cx];
        if (up < least) {
          least = up;
          best = n;
          toX = x;
          toY = skin[cx];
        }
        for (let reach = 2; reach < least; reach += 3) {
          for (let k = 0; k < 16; k++) {
            const a = (k / 16) * TAU;
            const px = Math.floor(x + Math.cos(a) * reach);
            const py = Math.floor(y + Math.sin(a) * reach);
            if (px < 0 || py < 0 || px >= width || py >= height) continue;
            if (toOut[py * width + px] === FAR) continue;
            least = reach;
            best = n;
            toX = px + 0.5;
            toY = py + 0.5;
          }
        }
      }
      const link: number[] = [];
      if (best >= 0 && least > REACH) {
        const x = stroke[best];
        const y = stroke[best + 1];
        const steps = Math.ceil(Math.hypot(toX - x, toY - y) / 2);
        asking = true;
        for (let s = 0; s <= steps; s++) {
          stamp(x + ((toX - x) * s) / steps, y + ((toY - y) * s) / steps, TUNNEL, TUNNEL, OPEN);
        }
        asking = false;
        link.push(x, y, toX, toY);
      }
      remember(link);
      // Both ends and the middle, of the last four strokes.
      if (stroke.length >= 2) {
        const last = stroke.length - 2;
        const mid = (last >> 2) << 1;
        haunts.push(
          stroke[0],
          stroke[1],
          stroke[mid],
          stroke[mid + 1],
          stroke[last],
          stroke[last + 1],
        );
        if (haunts.length > 24) haunts.splice(0, haunts.length - 24);
      }
      stroke.length = 0;
      strokeGap = 0;
    },

    pour(x0, y0, x1, y1, radius, layer) {
      const far = Math.hypot(x1 - x0, y1 - y0);
      const grains = clamp(Math.round(6 + far * 0.8), 6, 40);
      for (let n = 0; n < grains; n++) {
        const t = rng.next();
        const x = clamp(x0 + (x1 - x0) * t + rng.normal() * radius * 0.4, 1, width - 1);
        // Out of a spout, never out of the middle of the sand.
        const y = Math.min(y0 + (y1 - y0) * t, top[Math.floor(x)] - 1.5);
        spill(
          x,
          y + rng.range(-2, 2),
          rng.range(-5, 5),
          rng.range(40, 90),
          toneOf(layer, rng.next()),
        );
      }
    },

    drop(x, y, kind) {
      const cx = clamp(Math.floor(x), 2, width - 3);
      const cy = clamp(Math.floor(y), 0, height - 1);
      const item: Food = { x: cx + 0.5, y, kind, left: MORSELS };
      // Food cannot be put through sand: it lands on the ground above.
      if (sand[cy * width + cx] !== 0) item.y = skin[cx] - foodRadius(item) - 1;
      if (food.length >= MAX_FOOD) food.shift();
      food.push(item);
    },

    shake() {
      if (shaking > 0) return;
      shaking = SHAKE;
      // Everything the colony meant to do is forgotten with the tunnels.
      want.fill(LEAVE);
      todo = gaps = 0;
      paths.length = heads.length = rooms.length = stores.length = 0;
      job = null;
      foodOn = storeOn = hauntOn = fillOn = false;
      haunts.length = 0;
      digOn.fill(false);
      tileSite.fill(-1);
      asked.fill(0);
      for (const field of [toOut, toFood, toStore, toHaunt, toHill, toFill, ...toDigs])
        field.fill(FAR);
      for (const ant of ants) {
        // What it carries falls with the rest. Food is not sand, and one packing
        // took only the looser share of its load off the hill.
        const carried =
          ant.task === 'haul' ? ant.load : ant.task === 'pack' ? Math.round(ant.load * HAULED) : 0;
        for (let n = 0; n < carried; n++)
          giveBack(clamp(Math.floor(ant.x), 0, width - 1), ant.tone);
        ant.load = 0;
        idle(ant, rng.range(0.2, 1.5));
        ant.rest = 0;
      }
    },
  };
}
