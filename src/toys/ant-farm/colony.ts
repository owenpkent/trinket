import { TAU, clamp, damp, type Rng } from '@sdk';

/**
 * The colony, with no drawing in it. Everything is measured in cells, one grain
 * of sand each, with y down. The farm keeps its size for as long as it lives:
 * the window only changes how large it is shown.
 *
 * Three ideas carry it:
 *
 * - The sand is a grid, and packed sand stays where it is, as damp sand between
 *   two panes does. Only loose grains fall, and they are packed once they lie.
 * - A plan (`want`) says which sand should go. Heads creep forward and add to the
 *   plan, the ants take away whatever is planned, and neither knows of the other.
 *   So a tunnel someone fills in is dug out again with no code for it.
 * - An ant finds its way by walking downhill on a map of distances. There is one
 *   map for each thing worth walking to, over a grid four times as coarse.
 */

/** Cells along one side of a square of the coarse grid. */
const COARSE = 4;
/** Open cells a coarse square needs for an ant to walk there, of 16. */
const WALKABLE = 9;
/** No way there from here. */
const FAR = 65535;

/** What the plan says about a cell. */
const LEAVE = 0;
const OPEN = 1;
const FILL = 2;

/** Half the width of a tunnel. An ant and its legs take up most of it. */
export const TUNNEL = 6.8;
/** From the jaws to the tail. */
export const ANT = 17;
/** Grains to a mouthful. */
const BITE = 18;
/** How much of a mouthful reaches the hill. The rest is tamped into the walls. */
const HAULED = 0.6;
/** The share of the ground that is dug out before old tunnels are filled in. */
const HOLLOW = 0.17;
/** Cells per second at a speed of 1. */
const WALK = 42;
/** A gap in the ground narrower than twice this is a way in, not a valley. */
const BRIDGE = 13;
/** How deep such a gap is before it counts. */
const WAY_IN = 8;
export const MAX_ANTS = 120;
export const MAX_LOOSE = 5000;
const MAX_FOOD = 8;
/** Bites in a fresh piece of food. */
const MORSELS = 36;
const MAX_STORES = 60;

export interface Ant {
  x: number;
  y: number;
  /** Which way it faces. */
  a: number;
  /** On top of the ground, walking its outline, and not in a tunnel. */
  outside: boolean;
  /**
   * Dig, and haul it up. Fetch sand from a hill, and pack it into an old tunnel.
   * Forage, and store what was found.
   */
  task: 'idle' | 'dig' | 'haul' | 'fetch' | 'pack' | 'forage' | 'store';
  /** Grains or a crumb in the jaws. */
  load: number;
  tone: number;
  /** Seconds left of standing still. */
  rest: number;
  /** Seconds until it thinks about what to do next. */
  think: number;
  /** Where it is going, outside. */
  goal: number;
  /** Which way a stroll goes, in a tunnel. */
  aim: number;
  /** How far its legs have come, for the gait. */
  stride: number;
  /** A little faster or slower than the others. */
  pace: number;
}

export interface Food {
  x: number;
  y: number;
  vy: number;
  left: number;
  kind: number;
  taken: number;
}

/** A crumb put by, in a chamber. */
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

/** The middle line of a tunnel, from where it began. */
interface Path {
  xs: number[];
  ys: number[];
  parent: Path | null;
  room: Room | null;
  /** Comes in from the top. The way in and out is never filled. */
  shaft: boolean;
  /** Dug by a hand, and not known to join the others yet. */
  loose: boolean;
}

/** The working end of a tunnel. */
interface Head {
  path: Path;
  x: number;
  y: number;
  a: number;
  turn: number;
  left: number;
  /** Seconds that nobody has come to dig here. */
  waited: number;
  /** Straight to here, when it is to join something up. */
  goal: { x: number; y: number } | null;
}

export interface Colony {
  readonly width: number;
  readonly height: number;
  /** 0 is open, anything else is a grain and its tone. */
  readonly sand: Uint8Array;
  /** Where the ground was at first, for each column. */
  readonly ground: Int16Array;
  /** The top of the ground, carried across the ways in. */
  readonly bridge: Int16Array;
  /** Squares of 16 cells that look different from when they were last drawn. */
  readonly dirty: Uint8Array;
  readonly tilesX: number;
  readonly tilesY: number;
  readonly ants: Ant[];
  readonly food: Food[];
  readonly stores: Crumb[];
  readonly looseX: Float32Array;
  readonly looseY: Float32Array;
  readonly looseTone: Uint8Array;
  readonly looseCount: number;
  /** How much of the ground is open, 0 to 1. */
  readonly hollow: number;
  setAnts(count: number): void;
  step(dt: number, speed: number, digging: boolean): void;
  /** Dig by hand from one place to the next. */
  carve(x0: number, y0: number, x1: number, y1: number): void;
  /** The hand is done: the ants carry on from where it stopped. */
  carved(): void;
  /** Loose sand along a line. */
  pour(x0: number, y0: number, x1: number, y1: number, radius: number): void;
  drop(x: number, y: number, kind: number): void;
  shake(): void;
}

/** Tones run through eight layers of 31, so a grain shows how deep it came from. */
export const LAYERS = 8;
export const toneOf = (layer: number, shade: number): number =>
  1 + clamp(Math.floor(layer), 0, LAYERS - 1) * 31 + clamp(Math.floor(shade * 31), 0, 30);

/** Another grain from the same layer. A mouthful is not all of one shade. */
const likeIt = (tone: number, rng: Rng): number => toneOf(Math.floor((tone - 1) / 31), rng.next());

/** The signed way round from one angle to another, within half a turn. */
const turnTo = (from: number, to: number): number => {
  const gap = (to - from) % TAU;
  return gap > Math.PI ? gap - TAU : gap < -Math.PI ? gap + TAU : gap;
};

export function createColony(width: number, height: number, rng: Rng): Colony {
  const cells = width * height;
  const sand = new Uint8Array(cells);
  const want = new Uint8Array(cells);
  const ground = new Int16Array(width);
  const top = new Int16Array(width);
  const bridge = new Int16Array(width);
  const widened = new Int16Array(width);

  const cw = Math.ceil(width / COARSE);
  const ch = Math.ceil(height / COARSE);
  const coarse = cw * ch;
  /** Open cells, cells to dig and cells to fill in, for each coarse square. */
  const open = new Uint8Array(coarse);
  const todo = new Uint8Array(coarse);
  const hollows = new Uint8Array(coarse);
  const walkable = new Uint8Array(coarse);
  const queue = new Int32Array(coarse);
  const field = (): Uint16Array => new Uint16Array(coarse).fill(FAR);
  const toOut = field();
  const toDig = field();
  const toFood = field();
  const toStore = field();
  const toFill = field();

  const tilesX = Math.ceil(width / 16);
  const tilesY = Math.ceil(height / 16);
  const dirty = new Uint8Array(tilesX * tilesY).fill(1);

  const ants: Ant[] = [];
  const food: Food[] = [];
  const stores: Crumb[] = [];
  let paths: Path[] = [];
  let heads: Head[] = [];
  /** Middles of the ways in. */
  let holes: number[] = [];
  /** Middles of where digging starts from the top, for there is no way in yet. */
  let starts: number[] = [];
  /** The tunnel being filled in, and how often no way to it was found. */
  let job: { path: Path; at: number; room: boolean; waited: number; shut: number } | null = null;

  const looseX = new Float32Array(MAX_LOOSE);
  const looseY = new Float32Array(MAX_LOOSE);
  const looseV = new Float32Array(MAX_LOOSE);
  const looseTone = new Uint8Array(MAX_LOOSE);
  let looseCount = 0;

  /** Cells under the first ground, and how many of them are open. */
  let below = 0;
  let openBelow = 0;
  let tick = 0;
  let profileOld = true;
  /** The line a hand is digging. */
  let hand: Path | null = null;

  const inside = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < width && y < height;
  /** Is there sand here. The sides and the floor of the farm count as sand. */
  const solid = (x: number, y: number): boolean =>
    x < 0 || x >= width || y >= height || (y >= 0 && sand[y * width + x] !== 0);
  const squareAt = (x: number, y: number): number =>
    clamp(Math.floor(y / COARSE), 0, ch - 1) * cw + clamp(Math.floor(x / COARSE), 0, cw - 1);

  /** Shading looks up to six cells round itself, so a change reaches that far. */
  const mark = (x: number, y: number): void => {
    const x0 = Math.max(0, (x - 6) >> 4);
    const x1 = Math.min(tilesX - 1, (x + 6) >> 4);
    const y0 = Math.max(0, (y - 6) >> 4);
    const y1 = Math.min(tilesY - 1, (y + 6) >> 4);
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) dirty[ty * tilesX + tx] = 1;
    }
  };

  /** The only two ways the grid and the plan ever change, so the counts hold. */
  const setSand = (x: number, y: number, tone: number): void => {
    const i = y * width + x;
    if ((sand[i] === 0) === (tone === 0)) {
      sand[i] = tone;
      return;
    }
    const c = squareAt(x, y);
    const by = tone === 0 ? 1 : -1;
    open[c] += by;
    if (want[i] === OPEN) todo[c] -= by;
    if (want[i] === FILL) hollows[c] += by;
    if (y > ground[x]) openBelow += by;
    sand[i] = tone;
    if (tone === 0) {
      if (y === top[x]) {
        let down = y;
        while (down < height && sand[down * width + x] === 0) down++;
        top[x] = down;
        profileOld = true;
      }
    } else if (y < top[x]) {
      top[x] = y;
      profileOld = true;
    }
    mark(x, y);
  };

  const setWant = (x: number, y: number, to: number): void => {
    const i = y * width + x;
    if (want[i] === to) return;
    const c = squareAt(x, y);
    const full = sand[i] !== 0;
    if (want[i] === OPEN && full) todo[c]--;
    if (want[i] === FILL && !full) hollows[c]--;
    want[i] = to;
    if (to === OPEN && full) todo[c]++;
    if (to === FILL && !full) hollows[c]++;
  };

  /** Visit the cells of an ellipse. */
  const each = (
    x: number,
    y: number,
    rx: number,
    ry: number,
    visit: (x: number, y: number) => void,
  ): void => {
    const y0 = Math.max(0, Math.ceil(y - ry));
    const y1 = Math.min(height - 1, Math.floor(y + ry));
    for (let cy = y0; cy <= y1; cy++) {
      const half = rx * Math.sqrt(Math.max(0, 1 - ((cy - y) / ry) ** 2));
      const x1 = Math.min(width - 1, Math.floor(x + half));
      for (let cx = Math.max(0, Math.ceil(x - half)); cx <= x1; cx++) visit(cx, cy);
    }
  };

  const planOpen = (x: number, y: number): void => setWant(x, y, OPEN);
  const planFill = (x: number, y: number): void => setWant(x, y, FILL);
  const planNothing = (x: number, y: number): void => {
    if (want[y * width + x] === FILL) setWant(x, y, LEAVE);
  };
  let counted = 0;
  const countSand = (x: number, y: number): void => {
    if (sand[y * width + x] !== 0) counted++;
  };
  const countOpen = (x: number, y: number): void => {
    if (sand[y * width + x] === 0) counted++;
  };

  // The outline of the ground -------------------------------------------------

  /**
   * Carry the outline across every gap too narrow to be a valley. What is left
   * between the two outlines is a way in, whoever dug it and wherever the hill
   * round it has grown to.
   */
  const outline = (): void => {
    profileOld = false;
    for (let x = 0; x < width; x++) {
      let high = height;
      const to = Math.min(width - 1, x + BRIDGE);
      for (let n = Math.max(0, x - BRIDGE); n <= to; n++) if (top[n] < high) high = top[n];
      widened[x] = high;
    }
    holes = [];
    let from = -1;
    for (let x = 0; x < width; x++) {
      let low = 0;
      const to = Math.min(width - 1, x + BRIDGE);
      for (let n = Math.max(0, x - BRIDGE); n <= to; n++) if (widened[n] > low) low = widened[n];
      // A dip that shallow is a valley between two hills, and open to the sky.
      if (top[x] - low <= WAY_IN) low = top[x];
      // The outline is where a cell stops being sky, so its colour changes too.
      if (low !== bridge[x]) {
        for (let y = Math.min(low, bridge[x]); y <= Math.max(low, bridge[x]); y += 8) mark(x, y);
        bridge[x] = low;
      }
      const hole = top[x] - low > WAY_IN;
      if (hole && from < 0) from = x;
      if ((!hole || x === width - 1) && from >= 0) {
        if (x - from >= 6) holes.push((from + x - 1) / 2);
        from = -1;
      }
    }
    starts = [];
    from = -1;
    for (let x = 0; x <= width; x++) {
      const start =
        x < width &&
        top[x] < height &&
        top[x] - bridge[x] <= WAY_IN &&
        want[top[x] * width + x] === OPEN;
      if (start && from < 0) from = x;
      if (start || from < 0) continue;
      starts.push((from + x - 1) / 2);
      from = -1;
    }
  };

  /** The ground an ant walks on, evened out over its own length. */
  const surface = (x: number): number => {
    const at = clamp(Math.round(x), 0, width - 1);
    let sum = 0;
    for (let d = -4; d <= 4; d += 2) sum += bridge[clamp(at + d, 0, width - 1)];
    return sum / 5;
  };

  // The maps ------------------------------------------------------------------

  const survey = (): void => {
    for (let cy = 0; cy < ch; cy++) {
      const y = cy * COARSE + 2;
      for (let cx = 0; cx < cw; cx++) {
        const c = cy * cw + cx;
        const x = Math.min(width - 1, cx * COARSE + 2);
        walkable[c] = open[c] >= WALKABLE && y > bridge[x] ? 1 : 0;
      }
    }
  };

  /** Fill in the distance to the nearest of the squares already in the queue. */
  const spread = (map: Uint16Array, count: number): void => {
    for (let n = 0; n < count; n++) {
      const c = queue[n];
      const cx = c % cw;
      const next = map[c] + 1;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = cx + dx;
          const to = c + dy * cw + dx;
          if (nx < 0 || nx >= cw || to < 0 || to >= coarse) continue;
          if (walkable[to] === 0 || map[to] <= next) continue;
          // Never across a corner of sand. So a straight line from anywhere in one
          // square to the middle of the next is open all the way.
          if (dx !== 0 && dy !== 0 && !(walkable[c + dx] && walkable[c + dy * cw])) continue;
          map[to] = next;
          queue[count++] = to;
        }
      }
    }
  };

  const chart = (map: Uint16Array, is: (c: number, cx: number, cy: number) => boolean): void => {
    let count = 0;
    for (let c = 0; c < coarse; c++) {
      map[c] = FAR;
      if (walkable[c] !== 0 && is(c, c % cw, (c / cw) | 0)) {
        map[c] = 0;
        queue[count++] = c;
      }
    }
    spread(map, count);
  };

  /** Does this square, or one beside it, have any of these cells. */
  const beside = (counts: Uint8Array, cx: number, cy: number): boolean => {
    const x1 = Math.min(cw - 1, cx + 1);
    const y1 = Math.min(ch - 1, cy + 1);
    for (let y = Math.max(0, cy - 1); y <= y1; y++) {
      for (let x = Math.max(0, cx - 1); x <= x1; x++) if (counts[y * cw + x] > 0) return true;
    }
    return false;
  };

  const chartOut = (): void =>
    chart(toOut, (_c, cx, cy) => {
      const x = Math.min(width - 1, cx * COARSE + 2);
      return top[x] - bridge[x] > WAY_IN && cy * COARSE < bridge[x] + 7;
    });
  const chartDig = (): void => {
    // A tunnel somebody dug by hand is joined up before anything else is done.
    const first = heads.find((head) => head.goal);
    chart(toDig, (_c, cx, cy) => {
      if (first && Math.hypot(first.x - cx * COARSE - 2, first.y - cy * COARSE - 2) > 20)
        return false;
      return beside(todo, cx, cy);
    });
  };
  /** The far end first, or the near one would shut the rest off half filled. */
  const chartFill = (): void => {
    let far = -1;
    for (let c = 0; job && c < coarse; c++) {
      if (walkable[c] === 0 || toOut[c] === FAR || toOut[c] <= far) continue;
      if (beside(hollows, c % cw, (c / cw) | 0)) far = toOut[c];
    }
    if (job) job.shut = far < 0 ? job.shut + 1 : 0;
    chart(toFill, (c, cx, cy) => far >= 0 && toOut[c] >= far - 2 && beside(hollows, cx, cy));
  };
  const chartFood = (): void => {
    chart(toFood, (_c, cx, cy) => {
      for (const f of food) {
        const near = Math.abs(f.x - cx * COARSE - 2) < 8 && Math.abs(f.y - cy * COARSE - 2) < 8;
        if (near && f.left > 0 && isInside(f)) return true;
      }
      return false;
    });
  };
  /** Food goes to the newest finished chamber, or else to the end of a tunnel. */
  const larder = { x: 0, y: 0, rx: 5, ry: 4, any: false };
  const chartStore = (): void => {
    larder.any = false;
    for (const path of paths) {
      if (job?.path === path || heads.some((head) => head.path === path)) continue;
      const last = path.xs.length - 1;
      const { x, y, rx, ry } = path.room ?? { x: path.xs[last], y: path.ys[last], rx: 5, ry: 4 };
      if (larder.any && !path.room) continue;
      if (!inside(Math.round(x), Math.round(y)) || toOut[squareAt(x, y)] === FAR) continue;
      Object.assign(larder, { x, y, rx, ry, any: true });
    }
    chart(toStore, (_c, cx, cy) => {
      const dx = cx * COARSE + 2 - larder.x;
      const dy = cy * COARSE + 2 - larder.y;
      return larder.any && dx * dx + dy * dy < 40;
    });
  };
  const charts = [chartOut, chartDig, chartFood, chartStore, chartFill];

  // Loose sand ----------------------------------------------------------------

  const loosen = (x: number, y: number, tone: number): void => {
    if (looseCount === MAX_LOOSE) return;
    looseX[looseCount] = clamp(Math.round(x), 0, width - 1);
    looseY[looseCount] = Math.max(0, Math.round(y));
    looseV[looseCount] = 0.5;
    looseTone[looseCount++] = tone;
  };

  const settle = (n: number): void => {
    const y = Math.floor(looseY[n]);
    if (y >= 0) setSand(looseX[n], y, looseTone[n]);
    looseCount--;
    looseX[n] = looseX[looseCount];
    looseY[n] = looseY[looseCount];
    looseV[n] = looseV[looseCount];
    looseTone[n] = looseTone[looseCount];
  };

  const fall = (): void => {
    for (let n = looseCount - 1; n >= 0; n--) {
      looseV[n] = Math.min(3.5, looseV[n] + 0.09);
      // Another came to rest here first. It goes on top and rolls from there, or
      // grains that land together would stand on each other as a pole.
      while (looseY[n] >= 0 && solid(looseX[n], Math.floor(looseY[n]))) looseY[n]--;
      let y = Math.floor(looseY[n]);
      const end = looseY[n] + looseV[n];
      let resting = false;
      while (y < end) {
        const x = looseX[n];
        if (!solid(x, y + 1)) {
          y++;
          continue;
        }
        // It rolls to where the ground is lower, one step along or two, which
        // is what makes a hill lie at a gentle slope and not at a steep one.
        const first = rng.next() < 0.5 ? -1 : 1;
        let rolled = 0;
        for (const way of [first, -first]) {
          if (solid(x + way, y)) continue;
          if (!solid(x + way, y + 1)) rolled = way;
          else if (!solid(x + 2 * way, y) && !solid(x + 2 * way, y + 1)) rolled = 2 * way;
          if (rolled === 0) continue;
          // Not down a way in: a hill has to grow round it, not into it.
          const to = x + rolled;
          if (top[to] - bridge[to] > WAY_IN && top[x] - bridge[x] <= WAY_IN) rolled = 0;
          else break;
        }
        if (rolled === 0) {
          resting = true;
          break;
        }
        looseX[n] = x + rolled;
        looseV[n] = Math.min(looseV[n], 1.5);
        y++;
      }
      looseY[n] = resting ? y : end;
      if (resting) settle(n);
    }
  };

  // Planning ------------------------------------------------------------------

  /** How little room there is that way: 0 is all untouched sand. */
  const crowd = (x: number, y: number, a: number): number => {
    let cost = 0;
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    for (let d = 14; d <= 38; d += 6) {
      for (let s = -10; s <= 10; s += 10) {
        const px = Math.round(x + dx * d - dy * s);
        const py = Math.round(y + dy * d + dx * s);
        if (px < 12 || px > width - 12 || py > height - 12) cost += 1.6;
        else if (py < bridge[px] + 26 || py < ground[px] + 14) cost += 1.2;
        else if (sand[py * width + px] === 0 || want[py * width + px] !== LEAVE) cost += 1;
      }
    }
    return cost;
  };

  const headAt = (path: Path, x: number, y: number, a: number, left: number): Head => {
    const head: Head = { path, x, y, a, turn: 0, left, waited: 0, goal: null };
    heads.push(head);
    return head;
  };

  const newPath = (parent: Path | null, shaft: boolean, loose = false): Path => {
    const path: Path = { xs: [], ys: [], parent, room: null, shaft, loose };
    paths.push(path);
    return path;
  };

  /** Creep on by one step, and add that to the plan. False once it is done. */
  const creep = (head: Head): boolean => {
    const { path, goal } = head;
    if (goal) {
      head.a = Math.atan2(goal.y - head.y, goal.x - head.x) + head.turn;
      head.turn = clamp(head.turn + rng.normal() * 0.12, -0.5, 0.5);
      if (Math.hypot(goal.x - head.x, goal.y - head.y) < TUNNEL) return false;
    } else if (path.shaft && path.xs.length < 14) {
      // Straight down at first, or the hole would be too wide to be a way in.
      head.a = damp(head.a, Math.PI / 2, 4, 0.1);
    } else {
      let best = Infinity;
      let bend = 0;
      for (let k = -4; k <= 4; k++) {
        const cost = crowd(head.x, head.y, head.a + k * 0.3) + Math.abs(k) * 0.3;
        if (cost < best) {
          best = cost;
          bend = k * 0.3;
        }
      }
      if (best > 8) return false;
      head.turn = clamp(head.turn * 0.88 + rng.normal() * 0.05 + bend * 0.12, -0.3, 0.3);
      head.a += head.turn;
    }
    head.x += Math.cos(head.a) * 2;
    head.y += Math.sin(head.a) * 2;
    head.left -= 2;
    path.xs.push(head.x);
    path.ys.push(head.y);
    const r = TUNNEL * (0.94 + 0.12 * rng.next());
    each(head.x, head.y, r, r, planOpen);
    return head.left > 0 || goal !== null;
  };

  /** Some tunnels end in a chamber. */
  const finish = (head: Head): void => {
    const { path } = head;
    if (head.goal || path.xs.length < 12 || rng.next() > 0.7) return;
    const rx = rng.range(17, 27);
    const ry = rng.range(9, 12.5);
    const x = clamp(head.x + Math.cos(head.a) * rx * 0.6, rx + 5, width - rx - 5);
    const y = clamp(head.y + Math.sin(head.a) * ry * 0.6, 0, height - ry - 6);
    if (y - ry < bridge[Math.round(x)] + 18) return;
    path.room = { x, y, rx, ry };
    each(x, y, rx, ry, planOpen);
  };

  /** How many tunnels are dug at a time. A larger colony gets on with more. */
  const headsWanted = (): number =>
    clamp(Math.round(width / 220), 1, 4) + Math.floor(ants.length / 50);
  const shaftsWanted = clamp(Math.round(width / 230), 1, 4);

  /** Look for a place with room round it, and set out from there. */
  const setOut = (): boolean => {
    const shafts = paths.filter((path) => path.shaft);
    // The ways in come first, and after that now and then.
    const none = shafts.length === paths.length;
    if (shafts.length < shaftsWanted && (none || rng.next() < 0.3)) {
      for (let attempt = 0; attempt < 12; attempt++) {
        const x = Math.round(rng.range(width * 0.12, width * 0.88));
        if (shafts.some((path) => Math.abs(path.xs[0] - x) < width / (shaftsWanted + 1.5)))
          continue;
        if (crowd(x, bridge[x] + 24, Math.PI / 2) > 3) continue;
        const path = newPath(null, true);
        path.xs.push(x);
        path.ys.push(top[x]);
        each(x, top[x], TUNNEL, TUNNEL, planOpen);
        headAt(path, x, top[x], Math.PI / 2, rng.range(130, 260));
        return true;
      }
    }
    let best = 4.5;
    let from: Path | null = null;
    let at = 0;
    let a = 0;
    for (let attempt = 0; attempt < 30 && paths.length > 0; attempt++) {
      const path = rng.pick(paths);
      const last = path.xs.length - 1;
      if (last < 18 || path === job?.path || path.loose) continue;
      const n = rng.int(path.shaft ? 16 : 8, last);
      const along = Math.atan2(path.ys[n] - path.ys[n - 4], path.xs[n] - path.xs[n - 4]);
      const way = along + (rng.next() < 0.5 ? -1 : 1) * rng.range(0.8, 1.6);
      // Across and down is where a colony likes to go.
      const cost = crowd(path.xs[n], path.ys[n], way) + (Math.sin(way) < -0.3 ? 1.5 : 0);
      if (cost >= best || toOut[squareAt(path.xs[n], path.ys[n])] === FAR) continue;
      best = cost;
      from = path;
      at = n;
      a = way;
    }
    if (!from) return false;
    headAt(newPath(from, false), from.xs[at], from.ys[at], a, rng.range(70, 210));
    return true;
  };

  /** Is an ellipse well clear of every tunnel and chamber but this one's. */
  const isApart = (path: Path, x: number, y: number, rx: number, ry: number): boolean => {
    const wide = rx + TUNNEL + 1;
    const high = ry + TUNNEL + 1;
    for (const other of paths) {
      if (other === path) continue;
      const { room, xs, ys } = other;
      if (room && ((room.x - x) / (rx + room.rx)) ** 2 + ((room.y - y) / (ry + room.ry)) ** 2 < 1) {
        return false;
      }
      for (let n = 0; n < xs.length; n += 2) {
        if (((xs[n] - x) / wide) ** 2 + ((ys[n] - y) / high) ** 2 < 1) return false;
      }
    }
    return true;
  };

  /** Fill the oldest dead end, so that there is always sand left to dig. */
  const fillOldest = (): void => {
    for (const path of paths) {
      if (path.shaft || heads.some((head) => head.path === path)) continue;
      if (paths.some((other) => other.parent === path)) continue;
      job = { path, at: path.xs.length - 1, room: path.room !== null, waited: 0, shut: 0 };
      planJob();
      return;
    }
  };
  /** The part of it that is filled next. Never where that would shut another too. */
  const planJob = (): void => {
    if (!job) return;
    const { x, y, rx, ry } = part(job);
    if (isApart(job.path, x, y, rx, ry)) each(x, y, rx, ry, planFill);
  };
  const part = ({ path, at, room }: { path: Path; at: number; room: boolean }): Room => {
    if (room && path.room) {
      const { x, y, rx, ry } = path.room;
      return { x, y, rx: rx + 1, ry: ry + 1 };
    }
    // Wider than it was dug, to take in the mouths of side tunnels already filled.
    return { x: path.xs[at], y: path.ys[at], rx: TUNNEL + 4, ry: TUNNEL + 4 };
  };
  const fillOn = (dt: number): void => {
    if (!job) return;
    const { path } = job;
    const { x, y, rx, ry } = part(job);
    counted = 0;
    each(x, y, rx, ry, (cx, cy) => {
      if (want[cy * width + cx] === FILL && sand[cy * width + cx] === 0) counted++;
    });
    job.waited += dt;
    const done = counted < rx * ry * 0.4;
    if (!done && job.waited < 60 && job.shut < 3) return;
    // The last of it trickles in from the sides, and so does what is shut off.
    each(x, y, rx, ry, (cx, cy) => {
      if (want[cy * width + cx] !== FILL || sand[cy * width + cx] !== 0) return;
      if (done || rng.next() < 0.3) setSand(cx, cy, toneOf(layerAt(cx, cy), rng.next()));
    });
    if (!done) return;
    each(x, y, rx, ry, planNothing);
    job.waited = 0;
    job.shut = 0;
    if (job.room) job.room = false;
    else job.at -= 4;
    if (job.at < 0) {
      paths = paths.filter((other) => other !== path);
      job = null;
    } else planJob();
  };

  /** Give a tunnel dug by hand a way to the others, if it has none. */
  const joinUp = (): void => {
    for (const path of paths) {
      if (!path.loose || path === hand) continue;
      const last = path.xs.length - 1;
      let nearest = Infinity;
      let to = 0;
      let from: Path | null = null;
      let at = 0;
      for (let n = 0; n <= last; n += 2) {
        const x = path.xs[n];
        const y = path.ys[n];
        if (toOut[squareAt(x, y)] !== FAR) {
          path.loose = false;
          break;
        }
        // Straight up is one way out.
        const rise = y - bridge[clamp(Math.round(x), 0, width - 1)] + 10;
        if (rise < nearest && x > 14 && x < width - 14) {
          nearest = rise;
          to = n;
          from = null;
        }
        for (const other of paths) {
          if (other.loose || other === job?.path) continue;
          for (let m = other.shaft ? 14 : 0; m < other.xs.length; m += 3) {
            const gap = Math.hypot(other.xs[m] - x, other.ys[m] - y);
            if (gap >= nearest || toOut[squareAt(other.xs[m], other.ys[m])] === FAR) continue;
            nearest = gap;
            to = n;
            from = other;
            at = m;
          }
        }
      }
      if (!path.loose) continue;
      const goal = { x: path.xs[to], y: path.ys[to] };
      const link = newPath(from, from === null);
      const x = from ? from.xs[at] : Math.round(goal.x);
      const y = from ? from.ys[at] : top[Math.round(goal.x)];
      link.xs.push(x);
      link.ys.push(y);
      each(x, y, TUNNEL, TUNNEL, planOpen);
      headAt(link, x, y, 0, 0).goal = goal;
      path.parent = link;
      path.loose = false;
      return;
    }
  };

  const advance = (dt: number): void => {
    let done = false;
    for (const head of heads) {
      counted = 0;
      each(head.x, head.y, TUNNEL * 0.8, TUNNEL * 0.8, countSand);
      if (counted > 14) {
        // Cut off, perhaps, by sand someone poured. The colony gives it up.
        head.waited += dt;
        if (head.waited < 60 || head.goal) continue;
        each(head.x, head.y, TUNNEL + 1, TUNNEL + 1, (x, y) => {
          if (sand[y * width + x] !== 0) setWant(x, y, LEAVE);
        });
        head.left = -1;
        done = true;
        continue;
      }
      head.waited = 0;
      if (creep(head)) continue;
      finish(head);
      head.left = -1;
      head.goal = null;
      done = true;
    }
    if (done) heads = heads.filter((head) => head.left > 0 || head.goal !== null);
  };

  /** A way in that sand has closed is dug out again, from the top. */
  const reopen = (): void => {
    for (const path of paths) {
      if (!path.shaft) continue;
      const x = clamp(Math.round(path.xs[0]), 0, width - 1);
      if (top[x] - bridge[x] > WAY_IN) continue;
      for (let cx = Math.max(0, x - 6); cx <= Math.min(width - 1, x + 6); cx++) {
        for (let y = top[cx]; y < Math.min(height, path.ys[0] + 8); y++) setWant(cx, y, OPEN);
      }
      profileOld = true;
    }
  };

  const plan = (dt: number): void => {
    reopen();
    joinUp();
    fillOn(dt);
    const hollow = openBelow / below;
    if (!job && hollow > HOLLOW) fillOldest();
    if (heads.length < headsWanted() && hollow < HOLLOW) {
      // With no room left anywhere, room is made.
      if (!setOut() && heads.length === 0 && !job) fillOldest();
    }
  };

  // The ants ------------------------------------------------------------------

  const isInside = (f: Food): boolean => f.y > bridge[clamp(Math.round(f.x), 0, width - 1)] + 7;

  /** Take a mouthful of planned sand, starting with the nearest grain. */
  const bite = (ant: Ant): boolean => {
    let nearest = 13 * 13;
    let nx = -1;
    let ny = -1;
    const cx = Math.round(ant.x);
    const cy = Math.round(ant.y);
    for (let y = Math.max(0, cy - 12); y <= Math.min(height - 1, cy + 12); y++) {
      for (let x = Math.max(0, cx - 12); x <= Math.min(width - 1, cx + 12); x++) {
        const i = y * width + x;
        if (want[i] !== OPEN || sand[i] === 0) continue;
        const d = (x - ant.x) ** 2 + (y - ant.y) ** 2;
        if (d >= nearest) continue;
        nearest = d;
        nx = x;
        ny = y;
      }
    }
    if (nx < 0) return false;
    ant.load = 0;
    ant.tone = sand[ny * width + nx];
    ant.a += clamp(turnTo(ant.a, Math.atan2(ny - ant.y, nx - ant.x)), -0.6, 0.6);
    each(nx, ny, 3.6, 3.6, (x, y) => {
      const i = y * width + x;
      if (want[i] !== OPEN || sand[i] === 0 || ant.load >= BITE) return;
      setSand(x, y, 0);
      ant.load++;
    });
    return true;
  };

  /** Pack a mouthful into the nearest place that is to be filled. */
  const pack = (ant: Ant): void => {
    for (let r = 0; r <= 13 && ant.load > 0; r++) {
      const x0 = Math.round(ant.x);
      const y0 = Math.round(ant.y);
      for (let dy = -r; dy <= r && ant.load > 0; dy++) {
        // Only the edge of each larger square, for the rest has been looked at.
        const hop = Math.abs(dy) === r ? 1 : Math.max(1, 2 * r);
        for (let dx = -r; dx <= r && ant.load > 0; dx += hop) {
          const x = x0 + dx;
          const y = y0 + dy;
          if (!inside(x, y) || want[y * width + x] !== FILL || sand[y * width + x] !== 0) continue;
          setSand(x, y, likeIt(ant.tone, rng));
          ant.load--;
        }
      }
    }
    ant.load = 0;
  };

  /** Are there enough of them just inside already. */
  const crowdedAt = (x: number): boolean => {
    const y = bridge[Math.round(x)] + 10;
    let there = 0;
    for (const ant of ants) {
      if (!ant.outside && Math.abs(ant.x - x) < 22 && Math.abs(ant.y - y) < 30) there++;
    }
    return there > 5;
  };

  /** Which way in to take: the nearest, counting the walk once inside. */
  const wayIn = (ant: Ant, map: Uint16Array | null): number => {
    let best = Infinity;
    let at = -1;
    for (const x of holes) {
      let walk = 0;
      if (map) {
        const c = squareAt(x, bridge[Math.round(x)] + 10);
        walk = Math.min(map[c], map[Math.min(coarse - 1, c + cw)]);
        if (walk === FAR || (map === toDig && crowdedAt(x))) continue;
      }
      const cost = Math.abs(x - ant.x) + walk * COARSE;
      if (cost >= best) continue;
      best = cost;
      at = x;
    }
    return at;
  };

  /** Somewhere to put a mouthful: past the rim, on the lower side as a rule. */
  const dumpAt = (ant: Ant): number => {
    let best = -Infinity;
    let at = ant.x;
    for (let attempt = 0; attempt < 5; attempt++) {
      const x = ant.x + (rng.next() < 0.5 ? -1 : 1) * (15 + Math.abs(rng.normal()) * 34);
      if (x < 5 || x > width - 6) continue;
      if (holes.some((hole) => Math.abs(hole - x) < 13)) continue;
      const score = bridge[Math.round(x)] - Math.abs(x - ant.x) * 0.25 + rng.next() * 16;
      if (score <= best) continue;
      best = score;
      at = x;
    }
    return at;
  };

  /** Somewhere to fetch sand from: high up on a hill, and not far. -1 for none. */
  const hillAt = (ant: Ant): number => {
    let best = 4;
    let at = -1;
    for (let attempt = 0; attempt < 8; attempt++) {
      const x = Math.round(ant.x + rng.normal() * width * 0.25);
      if (x < 6 || x > width - 7 || holes.some((hole) => Math.abs(hole - x) < 14)) continue;
      const rise = ground[x] - bridge[x];
      const score = rise - Math.abs(x - ant.x) * 0.06;
      if (rise < 4 || score <= best) continue;
      best = score;
      at = x;
    }
    return at;
  };

  /** Take a mouthful off the top of a hill, and none from below the ground. */
  const scoop = (ant: Ant): void => {
    const x0 = Math.max(1, Math.round(ant.x) - 7);
    const x1 = Math.min(width - 2, Math.round(ant.x) + 7);
    const isHole = (x: number): boolean => top[x] - bridge[x] > WAY_IN;
    while (ant.load < BITE) {
      let high = -1;
      for (let x = x0; x <= x1; x++) {
        if (top[x] >= ground[x] || isHole(x)) continue;
        if (high < 0 || top[x] < top[high]) high = x;
      }
      if (high < 0) break;
      ant.tone = sand[top[high] * width + high];
      setSand(high, top[high], 0);
      ant.load++;
    }
    // The dip it leaves has steep sides, and they slide in.
    for (let x = x0 - 1; x <= x1 + 1; x++) {
      for (const to of [x - 1, x + 1]) {
        if (to < 0 || to >= width || isHole(x) || isHole(to) || top[x] >= ground[x]) continue;
        if (top[to] - top[x] < 3) continue;
        const y = top[x];
        const tone = sand[y * width + x];
        setSand(x, y, 0);
        loosen(to, y, tone);
      }
    }
    ant.task = ant.load > 0 ? 'pack' : 'idle';
  };

  let foraging = 0;
  let diggers = 0;
  let fillers = 0;
  /** Decide what to do next. An ant with something in its jaws does not. */
  const rethink = (ant: Ant, digging: boolean): void => {
    ant.think = rng.range(0.8, 2.6);
    let bites = 0;
    let found = 0;
    for (const f of food) {
      bites += f.left;
      found += f.taken;
    }
    // Two or three find it, and the more they bring home the more follow.
    if (bites > 0 && foraging < Math.min(bites, 3 + found * 1.4, ants.length * 0.35)) {
      ant.task = 'forage';
      foraging++;
      return;
    }
    // No more to a tunnel than fit, or they stand on each other.
    if (digging && diggers < 4 + heads.length * 8 && rng.next() < 0.8) {
      const c = squareAt(ant.x, ant.y);
      // Where it is there may be nothing to do, and then it goes over to where there is.
      const work = ant.outside
        ? starts.length > 0 || wayIn(ant, toDig) >= 0
        : toDig[c] !== FAR || (toOut[c] !== FAR && heads.length > 0);
      if (work) {
        ant.task = 'dig';
        diggers++;
        return;
      }
    }
    if (digging && job && fillers < 14 && rng.next() < 0.8) {
      if (ant.outside ? wayIn(ant, toFill) >= 0 : toOut[squareAt(ant.x, ant.y)] !== FAR) {
        ant.goal = hillAt(ant);
        if (ant.goal >= 0) {
          ant.task = 'fetch';
          fillers++;
          return;
        }
      }
    }
    ant.task = 'idle';
    if (rng.next() < 0.4) ant.rest = rng.range(0.6, 3);
    if (ant.outside) {
      // Back in, now and then, and otherwise a stroll.
      ant.goal = clamp(ant.x + rng.normal() * 60, 8, width - 8);
    }
  };

  const face = (ant: Ant, to: number, dt: number, speed: number): number => {
    const gap = turnTo(ant.a, to);
    const most = 7 * dt * Math.max(1, speed);
    ant.a = turnTo(0, ant.a + clamp(gap, -most, most));
    return Math.max(0.2, Math.cos(gap));
  };

  /** Walk the outline to a place on it. True once there. */
  const walkTo = (ant: Ant, x: number, dt: number, speed: number): boolean => {
    const gap = x - ant.x;
    const way = Math.sign(gap);
    const slope = (surface(ant.x + 5) - surface(ant.x - 5)) / 10;
    const reach = (WALK * speed * ant.pace * dt) / Math.sqrt(1 + slope * slope);
    if (Math.abs(gap) <= Math.max(1, reach)) {
      ant.x = x;
      return true;
    }
    const before = ant.x;
    // On top it turns at once: it has the whole of the ground to do it on.
    ant.x += way * reach * face(ant, Math.atan2(slope * way, way), dt, speed * 2);
    ant.stride += Math.abs(ant.x - before) * Math.sqrt(1 + slope * slope);
    return false;
  };

  const walkOutside = (ant: Ant, dt: number, speed: number): void => {
    ant.y = damp(ant.y, surface(ant.x) - 3.5, 14, dt * Math.max(1, speed));
    let x = ant.goal;
    let enter = false;
    if (ant.task === 'dig') {
      x = wayIn(ant, toDig);
      enter = x >= 0;
      if (!enter && starts.length > 0) {
        // Each has one it favours, so they share the work out.
        x = starts[Math.floor(ant.pace * 1000) % starts.length];
        // Bite from beside the hole and not from over it.
        if (Math.abs(x - ant.x) < 7) {
          ant.think = 0.5;
          if (bite(ant)) {
            ant.task = 'haul';
            ant.goal = dumpAt(ant);
            ant.rest = 0.5 / Math.max(1, speed);
          } else ant.task = 'idle';
          return;
        }
      } else if (!enter) {
        ant.task = 'idle';
        return;
      }
    } else if (ant.task === 'forage') {
      let near = Infinity;
      for (const f of food) {
        if (f.left <= 0 || isInside(f) || Math.abs(f.x - ant.x) >= near) continue;
        near = Math.abs(f.x - ant.x);
        x = f.x;
      }
      if (near === Infinity) {
        x = wayIn(ant, toFood);
        enter = x >= 0;
        if (!enter) ant.task = 'idle';
      } else if (near < 9 && taste(ant, speed)) return;
    } else if (ant.task === 'pack') {
      x = wayIn(ant, toFill);
      enter = x >= 0;
      if (!enter) {
        // Filled already, so it goes back on the hill.
        ant.task = 'haul';
        ant.goal = x = dumpAt(ant);
      }
    } else if (ant.task === 'store') {
      x = wayIn(ant, toStore);
      enter = x >= 0;
      if (!enter) {
        // Nowhere to keep it, so it is eaten.
        ant.rest = 1;
        ant.load = 0;
        ant.task = 'idle';
        return;
      }
    }
    if (!walkTo(ant, x, dt, speed)) return;
    if (enter) {
      ant.outside = false;
      ant.y = bridge[Math.round(ant.x)] + 5;
      return;
    }
    if (ant.task === 'haul') {
      const grains = Math.round(ant.load * HAULED);
      for (let n = 0; n < grains; n++) {
        loosen(ant.x + (n % 3) - 1, ant.y - ((n / 3) | 0), likeIt(ant.tone, rng));
      }
      ant.load = 0;
      ant.task = 'dig';
      ant.think = 0;
    } else if (ant.task === 'fetch') {
      scoop(ant);
      ant.rest = 0.5 / Math.max(1, speed);
    } else if (ant.task === 'idle' && rng.next() < 0.35) {
      // A stroll ends at the door as often as not.
      const door = wayIn(ant, null);
      if (door >= 0 && Math.abs(door - ant.x) < 2) {
        ant.outside = false;
        ant.y = bridge[Math.round(ant.x)] + 5;
      } else if (door >= 0) ant.goal = door;
    }
  };

  /** Take a bite of the food within reach, if there is any. */
  const taste = (ant: Ant, speed: number): boolean => {
    for (const f of food) {
      if (f.left <= 0 || Math.hypot(f.x - ant.x, f.y - ant.y) > 15) continue;
      f.left--;
      f.taken++;
      ant.load = 1;
      ant.tone = f.kind;
      ant.task = 'store';
      ant.rest = 0.5 / Math.max(1, speed);
      return true;
    }
    return false;
  };

  const comeOut = (ant: Ant): void => {
    ant.outside = true;
    if (ant.task === 'haul') ant.goal = dumpAt(ant);
    else if (ant.task !== 'fetch') ant.goal = ant.x;
  };

  /** Sand has come down on it, or the tunnel was filled: struggle to the open. */
  const struggle = (ant: Ant, dt: number, speed: number): void => {
    const cx = clamp(Math.floor(ant.x / COARSE), 0, cw - 1);
    const cy = clamp(Math.floor(ant.y / COARSE), 0, ch - 1);
    let near = Infinity;
    let tx = ant.x;
    let ty = -10;
    for (let y = Math.max(0, cy - 14); y <= Math.min(ch - 1, cy + 14); y++) {
      for (let x = Math.max(0, cx - 14); x <= Math.min(cw - 1, cx + 14); x++) {
        if (walkable[y * cw + x] === 0) continue;
        const d = (x - cx) ** 2 + (y - cy) ** 2;
        if (d >= near) continue;
        near = d;
        tx = x * COARSE + 2;
        ty = y * COARSE + 2;
      }
    }
    // A step to the side is a step. More than that is through the sand, slowly.
    const reach = WALK * speed * dt * (near < 5 ? 0.9 : 0.35);
    const a = Math.atan2(ty - ant.y, tx - ant.x);
    face(ant, a, dt, speed);
    ant.x += Math.cos(a) * reach;
    ant.y += Math.sin(a) * reach;
    ant.stride += reach * 1.5;
    if (ant.y < bridge[clamp(Math.round(ant.x), 0, width - 1)]) comeOut(ant);
  };

  /** The neighbour of a square that is nearest to what the map leads to. */
  const downhill = (map: Uint16Array, c: number): number => {
    let best = c;
    const cx = c % cw;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = cx + dx;
        const to = c + dy * cw + dx;
        if (nx < 0 || nx >= cw || to < 0 || to >= coarse || map[to] >= map[best]) continue;
        if (dx !== 0 && dy !== 0 && !(walkable[c + dx] && walkable[c + dy * cw])) continue;
        best = to;
      }
    }
    return best;
  };

  const walkInside = (ant: Ant, dt: number, speed: number): void => {
    const c = squareAt(ant.x, ant.y);
    if (walkable[c] === 0) {
      struggle(ant, dt, speed);
      return;
    }
    let map: Uint16Array | null = null;
    if (ant.task === 'dig') map = toDig[c] !== FAR ? toDig : toOut;
    else if (ant.task === 'haul') map = job && toFill[c] !== FAR ? toFill : toOut;
    else if (ant.task === 'forage') map = toFood[c] !== FAR ? toFood : toOut;
    else if (ant.task === 'store') map = toStore;
    else if (ant.task === 'fetch') map = toOut;
    else if (ant.task === 'pack') map = toFill[c] !== FAR ? toFill : toOut;

    if (map && map[c] === FAR) {
      if (ant.load > 0) {
        // No way out. It is tamped down, or eaten, sooner or later.
        ant.rest = 2;
        ant.load = 0;
      }
      ant.task = 'idle';
      map = null;
    }

    let reach = WALK * speed * ant.pace * dt * (ant.load > 0 ? 0.88 : 1);
    if (!map) {
      // A stroll: on along the tunnel, and round at the end of it.
      if (rng.next() < dt * 1.2) ant.aim = ant.a + rng.normal() * 0.8;
      const ahead = squareAt(ant.x + Math.cos(ant.aim) * 6, ant.y + Math.sin(ant.aim) * 6);
      if (walkable[ahead] === 0) ant.aim += (rng.next() < 0.5 ? -1 : 1) * rng.range(0.3, 1.2);
      reach *= 0.5 * face(ant, ant.aim, dt, speed);
      const x = ant.x + Math.cos(ant.a) * reach;
      const y = ant.y + Math.sin(ant.a) * reach;
      if (walkable[squareAt(x, y)] !== 0) {
        ant.x = x;
        ant.y = y;
        ant.stride += reach;
      }
      return;
    }

    if (map[c] === 0) {
      arrive(ant, map, speed);
      return;
    }
    const next = downhill(map, c);
    const after = downhill(map, next);
    let tx = (after % cw) * COARSE + 2;
    let ty = ((after / cw) | 0) * COARSE + 2;
    // Each keeps to its own right, so the ones going down pass the ones coming up.
    const way = Math.atan2(ty - ant.y, tx - ant.x);
    tx -= Math.sin(way) * 2.6;
    ty += Math.cos(way) * 2.6;
    reach *= queueing(ant);
    const turned = face(ant, Math.atan2(ty - ant.y, tx - ant.x), dt, speed);
    let x = ant.x + Math.cos(ant.a) * reach * turned;
    let y = ant.y + Math.sin(ant.a) * reach * turned;
    const into = squareAt(x, y);
    if (into !== c && map[into] >= map[c]) {
      // It cut a corner. Every other step brings it nearer, so it always gets there.
      const straight = Math.atan2(
        ((next / cw) | 0) * COARSE + 2 - ant.y,
        (next % cw) * COARSE + 2 - ant.x,
      );
      x = ant.x + Math.cos(straight) * reach;
      y = ant.y + Math.sin(straight) * reach;
    }
    ant.x = x;
    ant.y = y;
    ant.stride += reach;
  };

  /** How fast it can go for the one ahead of it, if that goes the same way. */
  const queueing = (ant: Ant): number => {
    let pace = 1;
    const dx = Math.cos(ant.a);
    const dy = Math.sin(ant.a);
    for (const other of ants) {
      if (other === ant || other.outside) continue;
      const gx = other.x - ant.x;
      const gy = other.y - ant.y;
      const ahead = gx * dx + gy * dy;
      if (ahead < 1 || ahead > 13 || Math.abs(gx * dy - gy * dx) > 4) continue;
      if (Math.cos(other.a) * dx + Math.sin(other.a) * dy > 0.4) {
        pace = Math.min(pace, ahead < 9 ? 0.12 : 0.5);
      }
    }
    return pace;
  };

  const arrive = (ant: Ant, map: Uint16Array, speed: number): void => {
    const quick = Math.max(1, speed);
    if (map === toDig) {
      if (bite(ant)) {
        ant.task = 'haul';
        ant.rest = rng.range(0.4, 0.8) / quick;
      } else {
        // Someone else had the last of it, and the map does not know yet.
        ant.task = 'idle';
        ant.think = 0.5;
      }
    } else if (map === toFill) {
      // Sand from a hill is loose, and takes up again what tamping took off it.
      if (ant.task === 'pack') ant.load = Math.round(ant.load / HAULED);
      ant.task = ant.task === 'pack' ? 'fetch' : 'dig';
      ant.goal = hillAt(ant);
      if (ant.goal < 0 && ant.task === 'fetch') ant.task = 'idle';
      pack(ant);
      ant.rest = 0.4 / quick;
    } else if (map === toOut) {
      comeOut(ant);
    } else if (map === toFood) {
      if (!taste(ant, speed)) ant.task = 'idle';
    } else {
      if (stores.length === MAX_STORES) stores.shift();
      const x = clamp(larder.x + rng.normal() * 0.28 * larder.rx, 2, width - 3);
      stores.push({ x, y: larder.y, kind: ant.tone, age: 0 });
      ant.load = 0;
      ant.task = 'idle';
      ant.rest = 0.5 / quick;
    }
  };

  const move = (ant: Ant, dt: number, speed: number, digging: boolean): void => {
    if (ant.rest > 0) {
      ant.rest -= dt;
      if (ant.outside) ant.y = damp(ant.y, surface(ant.x) - 3.5, 14, dt);
      return;
    }
    ant.think -= dt * Math.max(1, speed);
    if (ant.think <= 0 && ant.load === 0) {
      if (ant.task === 'forage') foraging--;
      if (ant.task === 'dig') diggers--;
      if (ant.task === 'fetch') fillers--;
      rethink(ant, digging);
    }
    if (ant.outside) walkOutside(ant, dt, speed);
    else walkInside(ant, dt, speed);
  };

  const hatch = (): Ant => {
    const ant: Ant = {
      x: rng.range(10, width - 10),
      y: 0,
      a: rng.next() < 0.5 ? 0 : Math.PI,
      outside: true,
      task: 'idle',
      load: 0,
      tone: 1,
      rest: 0,
      think: rng.range(0, 2),
      goal: rng.range(10, width - 10),
      aim: rng.range(0, TAU),
      stride: rng.range(0, 20),
      pace: rng.range(0.85, 1.15),
    };
    ant.y = surface(ant.x) - 3.5;
    // Most of them are below, somewhere along the tunnels.
    if (paths.length > 0 && rng.next() < 0.75) {
      const path = rng.pick(paths);
      const n = rng.int(0, path.xs.length);
      if (path.xs.length > 0 && walkable[squareAt(path.xs[n], path.ys[n])] !== 0) {
        ant.x = path.xs[n];
        ant.y = path.ys[n];
        ant.a = ant.aim;
        ant.outside = false;
      }
    }
    return ant;
  };

  // The sand to begin with ------------------------------------------------------

  const phase = [rng.range(0, 9), rng.range(0, 9), rng.range(0, 9)];
  /** The layers dip and swell, and no two are of a thickness. */
  const layerAt = (x: number, y: number): number => {
    const swell =
      Math.sin(x * 0.011 + phase[0]) * 9 +
      Math.sin(x * 0.027 + phase[1]) * 4 +
      Math.sin(x * 0.006 + y * 0.02 + phase[2]) * 7;
    const depth = (y + swell - height * 0.36) / (height * 0.66);
    return clamp(depth * LAYERS, 0, LAYERS - 0.01);
  };

  const rebuild = (level: (x: number) => number, tone: (x: number, y: number) => number): void => {
    open.fill(0);
    todo.fill(0);
    hollows.fill(0);
    want.fill(LEAVE);
    openBelow = 0;
    below = 0;
    for (let x = 0; x < width; x++) {
      top[x] = ground[x] = clamp(Math.round(level(x)), 0, height - 1);
      below += height - 1 - ground[x];
      for (let y = 0; y < height; y++) {
        sand[y * width + x] = y < top[x] ? 0 : tone(x, y);
        if (y < top[x]) open[squareAt(x, y)]++;
      }
    }
    dirty.fill(1);
    outline();
    survey();
  };

  rebuild(
    (x) => height * 0.36 + Math.sin(x * 0.013 + phase[1]) * 2.5,
    (x, y) => toneOf(layerAt(x, y) + (rng.next() - 0.5) * 0.25, rng.next()),
  );

  /**
   * A farm that has been going for a while. The same heads dig the same way, only
   * all at once, and what they take out is let fall by the way in.
   */
  const settleIn = (): void => {
    const dug: number[] = [];
    const empty = (x: number, y: number): void => {
      if (sand[y * width + x] === 0) return;
      dug.push(sand[y * width + x]);
      setSand(x, y, 0);
    };
    const digOut = (head: Head): void => {
      while (creep(head)) each(head.x, head.y, TUNNEL, TUNNEL, empty);
      each(head.x, head.y, TUNNEL, TUNNEL, empty);
      finish(head);
      const { room } = head.path;
      if (room) each(room.x, room.y, room.rx, room.ry, empty);
      heads.length = 0;
    };
    for (let s = 0; s < shaftsWanted; s++) {
      const x = Math.round((width * (s + 0.5 + rng.range(-0.18, 0.18))) / shaftsWanted);
      const shaft = newPath(null, true);
      shaft.xs.push(x);
      shaft.ys.push(top[x]);
      const mouth = top[x];
      each(x, mouth, TUNNEL, TUNNEL, planOpen);
      each(x, mouth, TUNNEL, TUNNEL, empty);
      digOut(headAt(shaft, x, mouth, Math.PI / 2, height * rng.range(0.24, 0.44)));
      outline();
      survey();
      chartOut();
      for (let n = 0; n < 2; n++) {
        const at = rng.int(18, shaft.xs.length - 1);
        const side = (n === 0) === x < width / 2 ? 1 : -1;
        const a = Math.PI / 2 - side * rng.range(1, 1.4);
        const branch = newPath(shaft, false);
        digOut(headAt(branch, shaft.xs[at], shaft.ys[at], a, rng.range(50, 130)));
      }
      for (let n = 0; n < dug.length * HAULED; n++) {
        const side = n % 2 === 0 ? 1 : -1;
        loosen(x + side * (10 + Math.abs(rng.normal()) * 30), 2, dug[(n / HAULED) | 0]);
        if (looseCount === MAX_LOOSE) while (looseCount > 0) fall();
      }
      while (looseCount > 0) fall();
      dug.length = 0;
      outline();
    }
    survey();
    for (const make of charts) make();
  };
  settleIn();

  /** Does a crumb lie on others that were there before it, so that they heap up. */
  const propped = (n: number): boolean => {
    const { x, y } = stores[n];
    for (let m = 0; m < n; m++) {
      const gap = stores[m].y - y;
      if (gap > 0 && gap < 2.6 && Math.abs(stores[m].x - x) < 2.6) return true;
    }
    return false;
  };

  // The world outside -----------------------------------------------------------

  const step = (dt: number, speed: number, digging: boolean): void => {
    tick++;
    fall();
    // One map at a time, so that no tick has all the work.
    if (tick % 4 === 0) {
      if (profileOld) outline();
      survey();
      charts[(tick / 4) % charts.length]();
    }
    if (digging && speed > 0) {
      if (tick % 5 === 0) advance(5 * dt);
      if (tick % 60 === 0) plan(60 * dt);
    }

    for (let n = food.length - 1; n >= 0; n--) {
      const f = food[n];
      if (f.left <= 0) {
        food.splice(n, 1);
        continue;
      }
      const x = Math.round(f.x);
      const r = foodRadius(f);
      if (!solid(x, Math.floor(f.y + r))) {
        f.vy = Math.min(5, f.vy + 14 * dt);
        f.y += f.vy;
        while (solid(x, Math.floor(f.y + r - 1))) f.y--;
      } else {
        f.vy = 0;
        // Sand poured over it lifts it, or nobody would ever find it.
        if (solid(x, Math.floor(f.y + r - 2))) f.y -= 0.5;
      }
    }
    for (let n = stores.length - 1; n >= 0; n--) {
      const crumb = stores[n];
      crumb.age += dt;
      const x = Math.round(crumb.x);
      if (crumb.age > 150 || solid(x, Math.round(crumb.y))) stores.splice(n, 1);
      else if (!solid(x, Math.round(crumb.y) + 2) && !propped(n)) crumb.y += 0.8;
    }

    if (speed <= 0) return;
    foraging = 0;
    diggers = 0;
    fillers = 0;
    for (const ant of ants) {
      if (ant.task === 'forage' || ant.task === 'store') foraging++;
      if (ant.task === 'dig' || ant.task === 'haul') diggers++;
      if (ant.task === 'fetch' || ant.task === 'pack') fillers++;
    }
    for (const ant of ants) move(ant, dt, speed, digging);
  };

  const along = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    visit: (x: number, y: number) => void,
  ): void => {
    const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 2));
    for (let n = 1; n <= steps; n++) {
      visit(x0 + ((x1 - x0) * n) / steps, y0 + ((y1 - y0) * n) / steps);
    }
  };

  return {
    width,
    height,
    sand,
    ground,
    bridge,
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
    setAnts(count) {
      while (ants.length > count) ants.pop();
      while (ants.length < Math.min(count, MAX_ANTS)) ants.push(hatch());
    },
    step,
    carve(x0, y0, x1, y1) {
      along(x0, y0, x1, y1, (x, y) => {
        counted = 0;
        each(x, y, TUNNEL, TUNNEL, countSand);
        const grains = counted;
        each(x, y, TUNNEL, TUNNEL, (cx, cy) => {
          // Only underground. A slope someone flattens is not to be kept open.
          if (cy > ground[cx]) setWant(cx, cy, OPEN);
          setSand(cx, cy, 0);
        });
        const under = inside(Math.round(x), Math.round(y)) && y > ground[Math.round(x)];
        if (!under || (grains === 0 && !hand)) return;
        hand ??= newPath(null, false, true);
        hand.xs.push(x);
        hand.ys.push(y);
      });
    },
    carved() {
      const path = hand;
      hand = null;
      if (!path) return;
      const last = path.xs.length - 1;
      if (last < 5) {
        paths = paths.filter((other) => other !== path);
        return;
      }
      const from = Math.max(0, last - 6);
      const a = Math.atan2(path.ys[last] - path.ys[from], path.xs[last] - path.xs[from]);
      // Begun at the top, it is a way in like any other.
      const start = clamp(Math.round(path.xs[0]), 0, width - 1);
      path.shaft = path.ys[0] < bridge[start] + 14;
      headAt(path, path.xs[last], path.ys[last], a, rng.range(60, 130));
    },
    pour(x0, y0, x1, y1, radius) {
      along(x0, y0, x1, y1, (x, y) => {
        for (let n = 0; n < 14; n++) {
          const px = Math.round(x + rng.normal() * radius * 0.5);
          const py = Math.round(y + rng.normal() * radius * 0.5);
          if (px < 0 || px >= width || py < 0 || solid(px, py)) continue;
          loosen(px, py, toneOf(layerAt(px, height * 0.4), rng.next()));
        }
      });
    },
    drop(x, y, kind) {
      const at = clamp(x, 8, width - 8);
      if (food.length === MAX_FOOD) food.shift();
      // In solid sand there is no room for it, so it comes from above.
      counted = 0;
      each(at, y, 5, 5, countOpen);
      food.push({ x: at, y: counted > 40 ? y : 4, vy: 0, left: MORSELS, kind, taken: 0 });
    },
    shake() {
      for (let n = 0; n < looseCount; n++) looseV[n] = 0;
      looseCount = 0;
      let grains = 0;
      for (let i = 0; i < cells; i++) if (sand[i] !== 0) grains++;
      const level = height - grains / width;
      const old = sand.slice();
      paths = [];
      heads = [];
      job = null;
      hand = null;
      stores.length = 0;
      rebuild(
        (x) => level + Math.sin(x * 0.02 + phase[0]) * 2,
        (x, y) => {
          // From somewhere near, so the layers smear and do not vanish.
          const from = clamp(Math.round(y + rng.normal() * 26), 0, height - 1);
          const side = clamp(Math.round(x + rng.normal() * 14), 0, width - 1);
          return old[from * width + side] || toneOf(layerAt(x, y), rng.next());
        },
      );
      for (const make of charts) make();
    },
  };
}

/** Food gets smaller as it is carried off. */
export const foodRadius = (f: Food): number => 3 + 5 * Math.sqrt(f.left / MORSELS);
