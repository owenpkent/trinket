import { SAVE_CORNER, TAU, clamp, damp, defineToy, lerp, wrap, type ToyInstance } from '@sdk';

/*
 * A toothed wheel rolls round a toothed ring with a pen through one of its
 * holes. Lengths are in units where one tooth is TAU long, so the radius of a
 * round gear is simply its number of teeth, and any gear is TAU times its teeth
 * round the edge. Angles go clockwise from the top. docs/SPIROGRAPHS.md has the
 * background.
 */

/** A place on an outline, or on the sheet, and the way it faces. */
export interface Place {
  x: number;
  y: number;
  a: number;
}

/**
 * The edge of a gear: arcs that run smoothly into each other, always turning the
 * same way. Two of these can roll on each other with no slipping and no
 * guesswork, because the place and direction are known at every tooth.
 */
export interface Outline {
  teeth: number;
  /** The tightest bend, as a radius. */
  least: number;
  /** The furthest any of it is from the middle. */
  far: number;
  /** The place this far along the edge, and which way is outward there. */
  at(along: number, out: Place): void;
}

/**
 * A gear with `lobes` corners of radius `corner`, joined by sides of radius
 * `flat`. One lobe is a circle. It starts in the middle of a corner or a side.
 */
function makeOutline(
  teeth: number,
  lobes = 1,
  corner = teeth,
  flat = teeth,
  cornerFirst = true,
): Outline {
  const whole = TAU * teeth;
  const arcs: { r: number; x: number; y: number; a: number; s: number }[] = [];
  if (lobes < 2 || flat <= corner) {
    arcs.push({ r: teeth, x: 0, y: 0, a: 0, s: 0 });
  } else {
    // What the corners do not use of the length and of the turn, the sides do.
    const side = (TAU * (teeth - corner)) / (lobes * (flat - corner));
    const bend = TAU / lobes - side;
    let a = 0;
    let s = 0;
    for (let i = 0; i <= lobes * 2; i++) {
      const isCorner = (i % 2 === 0) === cornerFirst;
      const r = isCorner ? corner : flat;
      const last = arcs[arcs.length - 1];
      // The new arc's centre is on the same normal, so the join is smooth.
      const shift = last ? last.r - r : 0;
      arcs.push({
        r,
        x: (last?.x ?? 0) + shift * Math.sin(a),
        y: (last?.y ?? 0) - shift * Math.cos(a),
        a,
        s,
      });
      const turned = (isCorner ? bend : side) * (i === 0 ? 0.5 : 1);
      a += turned;
      s += turned * r;
    }
  }
  let ox = 0;
  let oy = 0;
  const outline: Outline = {
    teeth,
    least: Math.min(...arcs.map((arc) => arc.r)),
    far: 0,
    at(along, out) {
      const laps = Math.floor(along / whole);
      const s = along - laps * whole;
      let i = arcs.length - 1;
      while (i > 0 && arcs[i].s > s) i--;
      const arc = arcs[i];
      const a = arc.a + (s - arc.s) / arc.r;
      out.x = arc.x + arc.r * Math.sin(a) - ox;
      out.y = arc.y - arc.r * Math.cos(a) - oy;
      out.a = a + laps * TAU;
    },
  };
  // The middle is the middle of the same place on every lobe.
  if (arcs.length > 1) {
    const spot = { x: 0, y: 0, a: 0 };
    let mx = 0;
    let my = 0;
    for (let i = 0; i < lobes; i++) {
      outline.at((whole * i) / lobes, spot);
      mx += spot.x / lobes;
      my += spot.y / lobes;
    }
    ox = mx;
    oy = my;
  }
  const spot = { x: 0, y: 0, a: 0 };
  for (let i = 0; i < 360; i++) {
    outline.at((whole * i) / 360, spot);
    outline.far = Math.max(outline.far, Math.hypot(spot.x, spot.y));
  }
  return outline;
}

/** Whether a place is within an outline, by being behind its edge all the way round. */
export function isWithin(outline: Outline, x: number, y: number, slack = 0): boolean {
  for (let i = 0; i < 90; i++) {
    outline.at((TAU * outline.teeth * i) / 90, edge);
    if ((x - edge.x) * Math.sin(edge.a) - (y - edge.y) * Math.cos(edge.a) > slack) return false;
  }
  return true;
}
const edge: Place = { x: 0, y: 0, a: 0 };

/** The wheels, by teeth, smallest first. */
export const WHEELS: readonly number[] = [
  24, 30, 32, 36, 40, 42, 45, 48, 50, 52, 56, 60, 63, 64, 72, 75, 80, 84,
];

/** What a wheel can be: its corners, and how tight they and how flat its sides are for its size. */
export const SHAPES: Readonly<
  Record<string, { label: string; lobes: number; corner: number; flat: number }>
> = {
  round: { label: 'Round', lobes: 1, corner: 1, flat: 1 },
  oval: { label: 'Oval', lobes: 2, corner: 0.5, flat: 3 },
  triangle: { label: 'Triangle', lobes: 3, corner: 0.3, flat: 8 },
  square: { label: 'Square', lobes: 4, corner: 0.3, flat: 8 },
  pentagon: { label: 'Pentagon', lobes: 5, corner: 0.3, flat: 8 },
};
const SHAPE_KEYS = Object.keys(SHAPES);

/** A round gear with a toothed hole in it, off to one side, for a wheel to roll in. */
export interface Hoop {
  rim: Outline;
  bore: Outline;
  /** How far the middle of the hole is from the middle of the hoop. */
  offset: number;
}

/** The least there is between the hole of a hoop and its rim. */
const WALL = 7;
const makeHoop = (rim: number, bore: number): Hoop => ({
  rim: makeOutline(rim),
  bore: makeOutline(bore),
  offset: rim - bore - WALL,
});
/** By the teeth on the rim. With these holes, most lines close within fifty laps. */
export const HOOPS: Readonly<Record<string, Hoop>> = {
  60: makeHoop(60, 40),
  84: makeHoop(84, 48),
};
const NO_HOOP = 'none';
const HOOP_KEYS = Object.keys(HOOPS);

export interface Ring {
  outline: Outline;
  /** What rolls goes round the outside of this ring, not the inside. */
  outside: boolean;
  /** The hoop that rolls on the ring, if the wheel is in one. */
  hoop?: Hoop;
}

export const RINGS: Readonly<Record<string, Ring>> = {
  in96: { outline: makeOutline(96), outside: false },
  in105: { outline: makeOutline(105), outside: false },
  inOval: { outline: makeOutline(144, 2, 66, 400, false), outside: false },
  inSquare: { outline: makeOutline(144, 4, 66, 2000, false), outside: false },
  inTriangle: { outline: makeOutline(144, 3, 66, 2000), outside: false },
  out144: { outline: makeOutline(144), outside: true },
  out150: { outline: makeOutline(150), outside: true },
  outOval: { outline: makeOutline(96, 2, 30, 300, false), outside: true },
  outSquare: { outline: makeOutline(96, 4, 20, 2000, false), outside: true },
  outTriangle: { outline: makeOutline(96, 3, 20, 2000), outside: true },
  outBar: { outline: makeOutline(96, 2, 16, 4000, false), outside: true },
};
const RING_KEYS = Object.keys(RINGS);

/** The rings as they lie in the tray: one piece, with teeth inside and out. */
const PIECES: readonly { label: string; inside?: string; outside: string }[] = [
  { label: '96 / 144', inside: 'in96', outside: 'out144' },
  { label: '105 / 150', inside: 'in105', outside: 'out150' },
  { label: 'Oval', inside: 'inOval', outside: 'outOval' },
  { label: 'Square', inside: 'inSquare', outside: 'outSquare' },
  { label: 'Triangle', inside: 'inTriangle', outside: 'outTriangle' },
  { label: 'Bar', outside: 'outBar' },
];
const pieceOf = (ringKey: string) =>
  PIECES.find((piece) => piece.inside === ringKey || piece.outside === ringKey) ?? PIECES[0];

/** The most teeth, or the flattest side, that rolls inside an outline without jamming. */
const roomWithin = (outline: Outline): number => outline.least * 0.985;
const roomIn = (ring: Ring): number =>
  ring.hoop ? roomWithin(ring.hoop.bore) : ring.outside ? Infinity : roomWithin(ring.outline);
export const fits = (ring: Ring, teeth: number): boolean => teeth <= roomIn(ring);

/** Every ring with every hoop that goes in it, so that a set is always the same object. */
const HOOPED = new Map<string, Ring>();
for (const key of RING_KEYS) {
  const ring = RINGS[key];
  for (const name of HOOP_KEYS) {
    const hoop = HOOPS[name];
    if (fits(ring, hoop.rim.teeth)) HOOPED.set(`${key} ${name}`, { ...ring, hoop });
  }
}
/** A ring with this hoop in it, or undefined if the hoop is too big. */
export const ringWith = (ringKey: string, hoopKey: string): Ring | undefined =>
  hoopKey === NO_HOOP ? RINGS[ringKey] : HOOPED.get(`${ringKey} ${hoopKey}`);

/**
 * A wheel for this ring. A large one is rounder than a small one of the same
 * shape when it has to roll inside, or its sides would jam.
 */
export function makeWheel(ring: Ring, teeth: number, shape: string): Outline {
  const { lobes, corner, flat } = SHAPES[shape];
  const side = Math.min(flat * teeth, roomIn(ring));
  if (lobes < 2 || side < teeth * 1.01) return makeOutline(teeth);
  return makeOutline(teeth, lobes, corner * teeth, side);
}

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

/**
 * How many teeth of the ring go by before the wheel and any hoop are back as they
 * were. In a hoop, that has to be a whole number of turns of the hoop.
 */
const periodOf = ({ hoop }: Ring, wheel: number): number =>
  hoop ? (hoop.rim.teeth * wheel) / gcd(hoop.bore.teeth, wheel) : wheel;
/** How many points the finished figure has, or with a hoop, how many times it repeats. */
export const pointsOf = (ring: Ring, wheel: number): number =>
  ring.outline.teeth / gcd(ring.outline.teeth, periodOf(ring, wheel));
/** How many times round the ring the wheel goes before the line meets itself. */
export const lapsOf = (ring: Ring, wheel: number): number =>
  periodOf(ring, wheel) / gcd(ring.outline.teeth, periodOf(ring, wheel));

/** Where a gear is once it has rolled this far along another, inside it or outside. */
function rollOn(fixed: Outline, gear: Outline, along: number, outside: boolean, out: Place): void {
  fixed.at(along, onFixed);
  // Outside, the gear's edge goes by the other way, and faces the other's.
  gear.at(outside ? -along : along, onGear);
  const spin = onFixed.a - onGear.a + (outside ? Math.PI : 0);
  const cos = Math.cos(spin);
  const sin = Math.sin(spin);
  out.x = onFixed.x - (cos * onGear.x - sin * onGear.y);
  out.y = onFixed.y - (sin * onGear.x + cos * onGear.y);
  out.a = spin;
}
const onFixed: Place = { x: 0, y: 0, a: 0 };
const onGear: Place = { x: 0, y: 0, a: 0 };

/** Where the middle of a hoop is at `turn`, and which way the thin side of it points. */
export function hoopAt(ring: Ring, hoop: Hoop, turn: number, out: Place): void {
  rollOn(ring.outline, hoop.rim, turn * ring.outline.teeth, ring.outside, out);
}

/**
 * Where the middle of the wheel is, and which way its line of holes points, once
 * it has rolled to `turn`: how much of the ring it has been along, with TAU for
 * all of it, from the top.
 *
 * This depends on `turn` alone, never on where a line began. So everything drawn
 * with one ring is lined up about the top, whichever wheel or hole drew it and
 * wherever it was started.
 *
 * In a hoop, the wheel is taken to press on the hole on the side where the hoop
 * presses on the ring, which is where a pen pushes them both.
 */
export function wheelAt(ring: Ring, wheel: Outline, turn: number, out: Place): void {
  const along = turn * ring.outline.teeth;
  const { hoop } = ring;
  if (!hoop) {
    rollOn(ring.outline, wheel, along, ring.outside, out);
    return;
  }
  hoopAt(ring, hoop, turn, onHoop);
  const share = hoop.bore.teeth / hoop.rim.teeth;
  rollOn(hoop.bore, wheel, (ring.outside ? -along : along) * share, false, out);
  const x = out.x;
  const y = out.y - hoop.offset;
  const cos = Math.cos(onHoop.a);
  const sin = Math.sin(onHoop.a);
  out.x = onHoop.x + cos * x - sin * y;
  out.y = onHoop.y + sin * x + cos * y;
  out.a += onHoop.a;
}
const onHoop: Place = { x: 0, y: 0, a: 0 };

/** Where the pen is then. `reach` is how far along the line of holes, either way. */
export function penAt(ring: Ring, wheel: Outline, reach: number, turn: number, out: Place): void {
  wheelAt(ring, wheel, turn, out);
  out.x += reach * Math.sin(out.a);
  out.y -= reach * Math.cos(out.a);
}

/** The pieces a roll is measured in, in teeth of the ring. */
const PIECE = 0.25;
/**
 * A prime, so that a figure sampled this often is not sampled at the same places
 * on every corner. At 5000, one that has 1000 corners was measured at five places
 * on each, and came out 15% livelier than it is.
 */
const MOST_PIECES = 4999;
/** The last piece of a roll is cut down to this, for a corner may begin inside it. */
const FINEST = PIECE / 64;
const before: Place = { x: 0, y: 0, a: 0 };
const after: Place = { x: 0, y: 0, a: 0 };

/** How far the wheel is seen to move between two turns: its parts, taken together. */
export function motionBetween(ring: Ring, wheel: Outline, from: number, to: number): number {
  wheelAt(ring, wheel, from, before);
  wheelAt(ring, wheel, to, after);
  const spin = (after.a - before.a) * wheel.teeth * Math.SQRT1_2;
  return Math.hypot(after.x - before.x, after.y - before.y, spin);
}

/** The motion there is for each radian of `turn`, on average over a whole figure. */
export function meanMotion(ring: Ring, wheel: Outline): number {
  const full = lapsOf(ring, wheel.teeth) * TAU;
  const piece = (TAU * PIECE) / ring.outline.teeth;
  // A figure of many laps is only sampled, for a new gear must not hold up a frame.
  const count = Math.min(Math.round(full / piece), MOST_PIECES);
  let sum = 0;
  for (let i = 0; i < count; i++) {
    const from = (i * full) / count;
    sum += motionBetween(ring, wheel, from, from + piece);
  }
  return sum / count / piece;
}

/**
 * How far to turn for the wheel to move as much as it does in an average `by`.
 *
 * At a steady pace along the ring, a gear with corners all but stops on each flat
 * side and then whips round the corner. So it is the motion that is kept steady.
 * For round gears the two are the same.
 */
export function evenRoll(
  ring: Ring,
  wheel: Outline,
  mean: number,
  turn: number,
  by: number,
): number {
  let piece = (Math.sign(by) * TAU * PIECE) / ring.outline.teeth;
  const finest = (TAU * FINEST) / ring.outline.teeth;
  let left = Math.abs(by) * mean;
  let gone = 0;
  if (by === 0) return 0;
  // Never more than once round, however little there is to see.
  while (Math.abs(gone) < TAU) {
    const motion = motionBetween(ring, wheel, turn + gone, turn + gone + piece);
    if (motion < left) {
      left -= motion;
      gone += piece;
    } else if (Math.abs(piece) <= finest) {
      return gone + (piece * left) / motion;
    } else {
      piece /= 2;
    }
  }
  return gone;
}

/** The outermost hole is this far in from the rim, and the innermost this share out. */
const HOLE_EDGE = 5;
const HOLE_INNER = 0.18;
const HOLE_PITCH = 3;
const HOLE_RADIUS = 1.25;

/**
 * The holes of a wheel, outermost first, as signed distances from its centre.
 * They lie on one line across it and take turns at either end, which leaves
 * twice the room between neighbours to aim at.
 */
export function holesOf(wheel: Outline): number[] {
  wheel.at(0, edge);
  const ahead = Math.hypot(edge.x, edge.y) - HOLE_EDGE;
  wheel.at((TAU * wheel.teeth) / 2, edge);
  const behind = Math.hypot(edge.x, edge.y) - HOLE_EDGE;
  const inner = wheel.teeth * HOLE_INNER;
  const count = clamp(Math.round((wheel.teeth - HOLE_EDGE - inner) / HOLE_PITCH), 5, 10);
  return Array.from({ length: count }, (_, i) => {
    const share = i / (count - 1);
    return i % 2 === 0 ? lerp(ahead, inner, share) : -lerp(behind, inner, share);
  });
}

/** The wheel turns by about this much between two points of a line. */
const STEP = 0.06;
/** About how far a line may be from the true curve, between two of its points. */
const LINE_ERROR = 0.1;

/** Everything one pen would draw before it met its own beginning, worked out once. */
export interface Figure {
  ring: Ring;
  wheel: Outline;
  reach: number;
  /** The turn at which it closes, and that of each stretch of it. */
  full: number;
  step: number;
  /** The first point of each stretch, and after the last, how many points there are. */
  starts: Uint32Array;
  /** x and y of each point. The one after the last is the first. */
  points: Float32Array;
  far: number;
}

export function makeFigure(ring: Ring, wheel: Outline, reach: number): Figure {
  const { teeth } = ring.outline;
  const full = lapsOf(ring, wheel.teeth) * TAU;
  // Finer for a wheel with corners, which swings round on them.
  const count = Math.ceil((full * teeth) / (STEP * Math.sqrt(wheel.least * wheel.teeth)));
  const step = full / count;
  const starts = new Uint32Array(count + 1);
  const found: number[] = [];
  const spot = { x: 0, y: 0, a: 0 };
  let far = 0;
  const add = (px: number, py: number): void => {
    found.push(px, py);
    far = Math.max(far, Math.hypot(px, py));
  };
  penAt(ring, wheel, reach, 0, spot);
  let { x, y } = spot;
  for (let i = 0; i < count; i++) {
    starts[i] = found.length / 2;
    penAt(ring, wheel, reach, (i + 0.5) * step, spot);
    const mx = spot.x;
    const my = spot.y;
    penAt(ring, wheel, reach, (i + 1) * step, spot);
    // On a corner of the ring the wheel swings right round, and one straight piece
    // would show. The error goes by the square of its length.
    const error = Math.hypot(mx - (x + spot.x) / 2, my - (y + spot.y) / 2);
    add(x, y);
    x = spot.x;
    y = spot.y;
    const pieces = Math.ceil(Math.sqrt(error / LINE_ERROR));
    for (let k = 1; k < pieces; k++) {
      penAt(ring, wheel, reach, (i + k / pieces) * step, spot);
      add(spot.x, spot.y);
    }
  }
  starts[count] = found.length / 2;
  return { ring, wheel, reach, full, step, starts, points: new Float32Array(found), far };
}

/** Where a turn comes among the points of a figure, counted on past its end. */
export function indexAt({ step, starts }: Figure, turn: number): number {
  const count = starts.length - 1;
  const stretch = Math.floor(turn / step);
  const laps = Math.floor(stretch / count);
  const i = stretch - laps * count;
  return laps * starts[count] + lerp(starts[i], starts[i + 1], turn / step - stretch);
}

/** The part of a figure that has been drawn, and how far it has been turned since. */
export interface Trace {
  figure: Figure;
  from: number;
  to: number;
  tilt: number;
}

/** How far a place is from a line, or Infinity if that is more than `limit`. */
export function distanceToLine(line: Trace, x: number, y: number, limit: number): number {
  const { points, far } = line.figure;
  if (Math.hypot(x, y) > far + limit) return Infinity;
  const c = Math.cos(line.tilt);
  const s = Math.sin(line.tilt);
  const px = c * x + s * y;
  const py = c * y - s * x;
  const count = points.length / 2;
  const first = Math.ceil(indexAt(line.figure, line.from));
  const last = Math.floor(indexAt(line.figure, line.to));
  let best = limit * limit;
  let found = false;
  let i = wrap(first, count);
  let ax = points[i * 2] - px;
  let ay = points[i * 2 + 1] - py;
  for (let n = first; n < last; n++) {
    i = i + 1 === count ? 0 : i + 1;
    const bx = points[i * 2] - px;
    const by = points[i * 2 + 1] - py;
    const dx = bx - ax;
    const dy = by - ay;
    // The nearest place on the piece from a to b, seen from the cursor.
    const long = dx * dx + dy * dy;
    const u = long > 0 ? clamp(-(ax * dx + ay * dy) / long, 0, 1) : 0;
    const ex = ax + u * dx;
    const ey = ay + u * dy;
    const d = ex * ex + ey * ey;
    if (d <= best) {
      best = d;
      found = true;
    }
    ax = bx;
    ay = by;
  }
  return found ? Math.sqrt(best) : Infinity;
}

/** A line on the sheet. The last one is always the one in the pen. */
interface Line extends Trace {
  ringKey: string;
  hoopKey: string;
  teeth: number;
  shape: string;
  hole: number;
  /** Which of the inks and widths it is drawn with. */
  ink: number;
  width: number;
  hidden: boolean;
  /** The part of it that is on the sheet already. */
  inkedFrom: number;
  inkedTo: number;
}

/** A gear in the hand. */
interface Held {
  outline: Outline;
  path: Path2D;
  /** Why it does not go in this ring, or an empty string if it does. */
  bar: (ringKey: string) => string;
  /** Where it would be in the ring that is there now. */
  at: (turn: number, out: Place) => void;
  /** Ask for it to be put in. */
  put: () => void;
}

/** Something on its way from the tray, or lifted off the sheet, to where it is let go. */
interface Carry {
  /** What a click does, for a hand that never moved. */
  click: () => void;
  drop: (x: number, y: number) => void;
  /** The wheel or hoop in the hand, or null if it is something else. */
  gear: Held | null;
  /** What to show under the cursor if it is not a gear. */
  paint?: (g: CanvasRenderingContext2D) => void;
  /** An ink looks for a line to land on. */
  ink: boolean;
  travel: number;
  moving: boolean;
  x: number;
  y: number;
}

/** The sheet as it was before something was done to it. */
interface Past {
  lines: Line[];
  turn: number;
}

/** Something to press on the bench. Places are in its column's own units. */
interface Button {
  left: boolean;
  /** It is above the column in a small window, and nowhere in any other. */
  head?: boolean;
  x: number;
  y: number;
  w: number;
  h: number;
  /** What it says, if that is all there is to draw. */
  label?: () => string;
  /** It is the one in use. */
  lit?: () => boolean;
  /** There is nothing for it to do. */
  off?: () => boolean;
  press: () => void;
  paint?: (g: CanvasRenderingContext2D) => void;
  /** What a hand takes when it drags this instead of clicking it. */
  take?: () => Pick<Carry, 'drop' | 'gear' | 'ink'>;
}

const BACKGROUND = '#0b0d13';
const INKS: readonly string[] = [
  '#5b9cff',
  '#ff6f85',
  '#ffd166',
  '#4fd6a0',
  '#b195ff',
  '#ff9c5b',
  '#53d3e6',
  '#f08cc4',
  '#a4e05f',
  '#e0486b',
  '#f3f0e8',
  '#93a0b2',
];
/** The Ink setting for a new colour with every line. */
const IN_TURN = 'turn';

/** The pen widths, in the bench's units, and the width of the gears' outlines, in CSS pixels. */
const WIDTHS: readonly number[] = [0.8, 1.5, 2.6, 4.5];
const EDGE_WIDTH = 1.2;
/** How far a tooth stands out of its gear, and the gap left between two gears. */
const TOOTH = 1.5;
const CLEARANCE = 0.3;
/** The ring is this wide. */
const BAND = 10;

/** The strip at the top kept clear for the shell's bar, and the bottom margin, in CSS pixels. */
const TOOLBAR = 60;
const MARGIN = 10;
/** The bench: a column each side, in units that are CSS pixels in a window of 1100 by 720. */
const COLUMN = 205;
const COLUMN_HEIGHT = 650;
/** The right one is shorter, to end above the Save picture button. */
const RIGHT_HEIGHT = 590;
const GUTTER = 12;
/**
 * A window that would make the bench smaller than this shows one column of it at
 * a time instead, at a size that can be read and pressed. Buttons above the
 * column swap it for the other and move it up and down.
 */
const COMPACT_BELOW = 0.75;
const COMPACT_UNIT = 0.9;
const COMPACT_HEAD = 32;
/** How far one press moves it. */
const SLIDE = 180;
/** Where the list of lines starts in its column. */
const LINES_AT = 354;
const GAP = 4;

/** Points in one stroke() call. A browser slows down badly on endless paths. */
const CHUNK = 300;
/**
 * The most lines kept, one for each place in the list. The oldest goes when one
 * more is begun: not for a pen that has yet to draw, which is not counted.
 */
const MAX_LINES = 24;
const MAX_PAST = 60;

/** Radians a second the wheel goes round the ring by itself at Speed 1. */
const PACE = TAU / 4.5;
const SPEEDS: readonly number[] = [0.25, 0.5, 1, 2, 4, 8];
/** Going back over ink that is there already, it hurries. */
const RETRACE = 3;
/** The fastest it can be thrown. */
const MAX_THROW = 12;
/** How quickly a thrown wheel comes back to its own pace, and stops for a hand. */
const FRICTION = 1.6;
const BRAKE = 12;
/** Decay rate of the hand velocity estimate, per second, as in the pointer tracker. */
const HAND_RATE = 25;
/** A release slower than this does not change which way the wheel goes by itself. */
const TURN_ROUND = 0.3;
/** Within this share of the arm from the centre, a drag turns the wheel less and less. */
const DEAD_CENTRE = 0.25;
/** A press that moves less than this, in CSS pixels, is a click. */
const CLICK_MOVE = 5;
/** How near a click has to be to a hole, and to a line, in CSS pixels. */
const HOLE_NEAR = 15;
const LINE_NEAR = 9;
/** Seconds the wheel stays stopped for a cursor moving over it, choosing a hole. */
const AIM_TIME = 1.2;
/** Seconds before it rolls on after a new gear is put in, so passing one by leaves no ink. */
const SETTLE_TIME = 0.7;

/** Seconds of stillness before the gears dim to show a finished drawing. */
const DIM_AFTER = 2.5;
const DIM = 0.16;
/** A new line in the same wheel takes the hole this share of the way along. */
const HOLE_SHARE = 1 / 3;
/** A saved picture is a square this many pixels across, with the drawing this much of it. */
const PICTURE_SIZE = 2400;
const PICTURE_FILL = 0.92;
/** The pixels of a picture for each of a pen's units, whatever the bench is set to. */
const PICTURE_PEN = 4;
/** How much of the other lines shows while one is being changed. */
const REST_OF_SHEET = 0.3;

/** Follow an outline at a distance from it that may change along the way, `up` from the middle. */
function follow(
  path: Path2D,
  outline: Outline,
  count: number,
  away: (along: number) => number,
  up = 0,
): void {
  const whole = TAU * outline.teeth;
  const spot = { x: 0, y: 0, a: 0 };
  for (let i = 0; i < count; i++) {
    const along = (i / count) * whole;
    outline.at(along, spot);
    const d = away(along);
    const x = spot.x + d * Math.sin(spot.a);
    const y = spot.y - d * Math.cos(spot.a) - up;
    if (i === 0) path.moveTo(x, y);
    else path.lineTo(x, y);
  }
  path.closePath();
}

/**
 * The edge of a toothed gear. `side` is 1 or -1, and says whether its first
 * tooth is a peak or a gap. `gap` moves the whole edge out.
 */
function toothPath(
  outline: Outline,
  side: number,
  gap: number,
  path = new Path2D(),
  up = 0,
): Path2D {
  // A cosine with its peaks flattened: near enough to a moulded tooth.
  follow(
    path,
    outline,
    outline.teeth * 12,
    (along) => gap + (side * TOOTH * Math.tanh(1.7 * Math.cos(along))) / Math.tanh(1.7),
    up,
  );
  return path;
}

export default defineToy({
  // The id is older than the name. Links and remembered settings go by it.
  id: 'drawing-gears',
  name: 'Spiro Gears',
  blurb:
    'A gear rolls round a ring and draws. Drag gears of any shape in from the tray, pick a pen, or click a line to change it.',
  author: 'OK Studio',
  tags: ['2d', 'calm', 'drawing'],
  accent: '#7fb0ff',
  shelfShape: 'round',
  surface: '2d',
  tickRate: 60,
  // All of these are on the bench. They are declared so that they are remembered.
  controls: [
    {
      id: 'ring',
      type: 'select',
      label: 'Ring',
      default: 'in105',
      options: RING_KEYS.map((key) => ({ value: key, label: key })),
      onCanvas: true,
    },
    {
      id: 'hoop',
      type: 'select',
      label: 'Hoop',
      default: NO_HOOP,
      options: [NO_HOOP, ...HOOP_KEYS].map((key) => ({ value: key, label: key })),
      onCanvas: true,
    },
    {
      id: 'wheel',
      type: 'select',
      label: 'Wheel',
      default: '48',
      options: WHEELS.map((teeth) => ({ value: String(teeth), label: String(teeth) })),
      onCanvas: true,
    },
    {
      id: 'shape',
      type: 'select',
      label: 'Shape',
      default: 'round',
      options: SHAPE_KEYS.map((key) => ({ value: key, label: SHAPES[key].label })),
      onCanvas: true,
    },
    {
      id: 'ink',
      type: 'select',
      label: 'Ink',
      default: IN_TURN,
      options: [IN_TURN, ...INKS.keys()].map((ink) => ({ value: String(ink), label: String(ink) })),
      onCanvas: true,
    },
    {
      id: 'width',
      type: 'range',
      label: 'Width',
      min: 0,
      max: WIDTHS.length - 1,
      step: 1,
      default: 1,
      onCanvas: true,
    },
    {
      id: 'speed',
      type: 'range',
      label: 'Speed',
      min: SPEEDS[0],
      max: SPEEDS[SPEEDS.length - 1],
      step: 0.25,
      default: 1,
      onCanvas: true,
    },
    { id: 'gears', type: 'toggle', label: 'Show gears', default: true, onCanvas: true },
    {
      id: 'seeThrough',
      type: 'toggle',
      label: 'See-through pictures',
      default: false,
      onCanvas: true,
    },
  ],

  setup(ctx) {
    const { c2d, pointer, params, rng } = ctx;

    /** The drawing, the lines picked out over it, and the bench. */
    const sheet = document.createElement('canvas');
    const marksSheet = document.createElement('canvas');
    const benchSheet = document.createElement('canvas');
    const ink = sheet.getContext('2d');
    const marks = marksSheet.getContext('2d');
    const bench = benchSheet.getContext('2d');
    if (!ink || !marks || !bench) {
      throw new Error('This browser would not give the toy more canvases to draw on.');
    }

    /* The gears in use. */
    let ringKey = '';
    let hoopKey = '';
    let ring = RINGS.in105;
    let teeth = 0;
    let shape = '';
    let wheel = ring.outline;
    let holes: number[] = [];
    let hole = 0;
    let ringPath = new Path2D();
    let wheelPath = new Path2D();
    let platePath = new Path2D();
    /** Where on the wheel its number is stamped. */
    let stampAt = 0;
    /** Radians round the ring until a line meets itself. */
    let full = TAU;
    /** The wheel's average motion for each radian, which its own pace is measured by. */
    let mean = 1;
    /** The tray's wheels, as they would be in this ring. */
    let trayPaths: Path2D[] = [];
    const piecePaths = PIECES.map((piece) => toothPath(RINGS[piece.outside].outline, 1, 0));
    /** The rim, and the hole in its place, ready to fill between. */
    const hoopPath = (name: string, side: number, gap: number): Path2D => {
      const { rim, bore, offset } = HOOPS[name];
      return toothPath(bore, 1, CLEARANCE, toothPath(rim, side, gap), offset);
    };
    const hoopPaths = HOOP_KEYS.map((name) => hoopPath(name, 1, 0));
    let hoopInUse = new Path2D();
    const shapePaths = SHAPE_KEYS.map((key) => toothPath(makeWheel(RINGS.out144, 24, key), 1, 0));

    /* Motion. `turn` is where the wheel is, `omega` how fast it goes round on average. */
    let turn = 0;
    let omega = 0;
    let direction = 1;
    /** Seconds left before the wheel may roll by itself. */
    let wait = 0;
    /** It rolls by itself. Only the Play button starts this: it is never on when the toy opens. */
    let playing = false;
    /** The pen is off the paper. */
    let lifted = false;

    /* The hand. */
    let grabbed = false;
    let dragging = false;
    let travel = 0;
    let slack = 0;
    let handOmega = 0;
    /** The same for the wheel in the hand, by how fast it is seen to move. */
    let seenOmega = 0;
    /** The right button is down, and how far it has gone since. */
    let rightDown = false;
    let rightTravel = 0;
    let carry: Carry | null = null;
    let still = 0;
    /** What the cursor is over: a hole, a line or a button. */
    let hoverHole = -1;
    let hoverLine: Line | null = null;
    let hoverButton = -1;

    /* The drawing. */
    const lines: Line[] = [];
    const past: Past[] = [];
    /** The line being changed. While there is one, the wheel waits. */
    let chosen: Line | null = null;

    /* The view: the middle of the ring, and device pixels a unit. The sheets keep the scale they were inked at. */
    let cx = 0;
    let cy = 0;
    /** How far there is room to draw from the middle. */
    let room = 1;
    let scale = 1;
    let sheetScale = 1;
    let stale = true;
    let marksStale = true;
    let gearsShown = 1;
    /* The bench: device pixels a unit, and where its columns are. */
    let unit = 1;
    let leftEdge = 0;
    let rightEdge = 0;
    let topEdge = 0;
    let benchLook = '';
    /** Only one column shows: the tray, or else the pen's, and how far up it has been moved. */
    let compact = false;
    let trayShown = false;
    let slid = 0;

    const spot = { x: 0, y: 0, a: 0 };

    const current = (): Line => lines[lines.length - 1];
    const isDone = (line: Line): boolean => line.to - line.from >= full - 1e-9;
    const isBlank = (line: Line): boolean => line.to === line.from;
    const isRunning = (): boolean => playing && !chosen && !carry && !isDone(current());

    /** Keep the sheet as it is, for Undo to come back to. */
    const remember = (): void => {
      if (past.length >= MAX_PAST) past.shift();
      past.push({ lines: lines.map((line) => ({ ...line })), turn });
    };

    /** The ink for a new line: the one picked, or the one after the last line's. */
    const inkForNext = (): number => {
      const picked = params.str('ink');
      if (picked !== IN_TURN) return Number(picked);
      return lines.length === 0 ? 0 : (current().ink + 1) % INKS.length;
    };

    /** The last figure worked out: the next line is often another of the same. */
    let figure: Figure | null = null;

    /** Start a line where the wheel is, in place of the last if that left no mark. */
    const beginLine = (): void => {
      // A whole number of figures on, so the wheel looks no different.
      turn = wrap(turn, full);
      if (lines.length > 0 && isBlank(current())) lines.pop();
      const reach = holes[hole];
      if (figure?.ring !== ring || figure.wheel !== wheel || figure.reach !== reach) {
        figure = makeFigure(ring, wheel, reach);
      }
      lines.push({
        figure,
        ringKey,
        hoopKey,
        teeth,
        shape,
        hole,
        ink: inkForNext(),
        width: params.num('width'),
        tilt: 0,
        hidden: false,
        from: turn,
        to: turn,
        inkedFrom: turn,
        inkedTo: turn,
      });
    };

    /** The pen's next hole: far enough on for the line to look different. */
    const nextHole = (): void => {
      hole = (hole + Math.max(1, Math.floor(holes.length * HOLE_SHARE))) % holes.length;
      beginLine();
    };

    /** Put in the gears the controls ask for. Returns whether they changed. */
    const syncGears = (): boolean => {
      const key = params.str('ring');
      let name = params.str('hoop');
      const wanted = Number(params.str('wheel'));
      const form = params.str('shape');
      const same = key === ringKey && name === hoopKey && form === shape;
      if (same && wanted === teeth) return false;
      // Keep the pen about as far out as it was.
      const share = holes.length > 1 ? hole / (holes.length - 1) : 0;
      let rig = ringWith(key, name);
      if (!rig) {
        // The biggest hoop that does go in. The smallest goes in every ring.
        name = HOOP_KEYS.filter((other) => ringWith(key, other)).pop() ?? NO_HOOP;
        params.set('hoop', name);
        rig = ringWith(key, name) ?? RINGS[key];
      }
      ringKey = key;
      hoopKey = name;
      ring = rig;
      if (!same) trayPaths = WHEELS.map((size) => toothPath(makeWheel(rig, size, form), 1, 0));
      shape = form;
      teeth = wanted;
      if (!fits(ring, teeth)) {
        teeth = WHEELS.filter((size) => fits(ring, size)).pop() ?? WHEELS[0];
        params.set('wheel', String(teeth));
      }
      wheel = makeWheel(ring, teeth, shape);
      holes = holesOf(wheel);
      hole = Math.round(share * (holes.length - 1));
      full = lapsOf(ring, teeth) * TAU;
      mean = meanMotion(ring, wheel);
      ringPath = toothPath(ring.outline, 1, ring.outside ? -CLEARANCE : CLEARANCE);
      follow(ringPath, ring.outline, 360, () => (ring.outside ? -BAND : BAND));
      // Outside a ring the two gears face each other, so a peak meets a gap.
      const side = ring.outside ? -1 : 1;
      const gap = ring.outside ? 0 : -CLEARANCE;
      if (ring.hoop) hoopInUse = hoopPath(hoopKey, side, gap);
      wheelPath = ring.hoop ? toothPath(wheel, 1, -CLEARANCE) : toothPath(wheel, side, gap);
      platePath = new Path2D();
      follow(platePath, wheel, 240, () => -2.6);
      wheel.at((TAU * teeth) / 4, spot);
      stampAt = Math.hypot(spot.x, spot.y) / 2;
      return true;
    };

    /** Roll the wheel, drawing as it goes. A finished line takes no more ink. */
    const roll = (by: number): void => {
      if (by === 0) return;
      const line = current();
      if (lifted) {
        turn += by;
        if (isBlank(line)) line.from = line.to = line.inkedFrom = line.inkedTo = turn;
        return;
      }
      if (isBlank(line)) {
        remember();
        if (lines.length > MAX_LINES) {
          lines.shift();
          hoverLine = null;
          stale = true;
        }
      }
      turn += by;
      if (isDone(line)) return;
      if (turn > line.to) line.to = Math.min(turn, line.from + full);
      if (turn < line.from) line.from = Math.max(turn, line.to - full);
    };

    const choose = (line: Line | null): void => {
      if (line === chosen) return;
      chosen = line;
      omega = 0;
      stale = true;
      marksStale = true;
    };

    /** The lines are about to be other lines, so nothing may still point at one. */
    const letGo = (): void => {
      choose(null);
      hoverLine = null;
      marksStale = true;
    };

    const wipe = (): void => {
      letGo();
      lines.length = 0;
      // A wheel still coasting would leave a scrap on the clean sheet.
      omega = 0;
      stale = true;
      beginLine();
    };

    const undo = (): void => {
      const before = past.pop();
      if (!before) return;
      letGo();
      lines.length = 0;
      lines.push(...before.lines);
      const line = current();
      params.set('ring', line.ringKey);
      params.set('hoop', line.hoopKey);
      params.set('wheel', String(line.teeth));
      params.set('shape', line.shape);
      syncGears();
      hole = line.hole;
      turn = before.turn;
      omega = 0;
      playing = false;
      stale = true;
    };

    /** Change the chosen line. The one in the pen is closed off first, where it is. */
    const change = (how: (line: Line) => void): void => {
      if (!chosen) return;
      remember();
      if (chosen === current()) beginLine();
      how(chosen);
      marksStale = true;
    };

    const discard = (): void => {
      if (!chosen) return;
      remember();
      const gone = chosen;
      const wasCurrent = gone === current();
      letGo();
      lines.splice(lines.indexOf(gone), 1);
      if (wasCurrent) beginLine();
    };

    /** Set the pen up afresh: a line half drawn stays, and a new one starts from here. */
    const newPen = (): void => {
      choose(null);
      beginLine();
      // Time to change it again, or a few clicks in a row would each leave a scrap.
      omega = 0;
      wait = SETTLE_TIME;
    };

    const moveHole = (to: number): void => {
      hole = clamp(to, 0, holes.length - 1);
      newPen();
    };

    /** Draw what is left of the line, all at once. */
    const finishLine = (): void => {
      const line = current();
      roll(direction > 0 ? line.from + full - turn : line.to - full - turn);
      omega = 0;
    };

    /** Something unexpected on a clean sheet, already drawn. */
    const surprise = (): void => {
      remember();
      let key = ringKey;
      let name = NO_HOOP;
      let size = teeth;
      // Neither a bare triangle nor a solid disc, and not what is there already.
      for (let i = 0; i < 200; i++) {
        key = rng.pick(RING_KEYS);
        name = rng.next() < 0.3 ? rng.pick(HOOP_KEYS) : NO_HOOP;
        size = rng.pick(WHEELS);
        const rig = ringWith(key, name);
        if (!rig || !fits(rig, size) || (key === ringKey && size === teeth)) continue;
        const points = pointsOf(rig, size);
        if (points >= (rig.hoop ? 3 : 5) && points <= 50 && lapsOf(rig, size) <= 50) break;
      }
      params.set('ring', key);
      params.set('hoop', name);
      params.set('wheel', String(size));
      params.set('shape', rng.next() < 0.4 ? 'round' : rng.pick(SHAPE_KEYS));
      syncGears();
      hole = rng.int(0, 2);
      lifted = false;
      playing = false;
      wipe();
      // All the way round, so the wheel ends where it began.
      current().to += full;
    };

    /* ---------------------------------------------------------------- */
    /* The bench                                                         */
    /* ---------------------------------------------------------------- */

    const buttons: Button[] = [];
    const titles: { left: boolean; y: number; text: () => string }[] = [];
    /** A row of buttons of equal width, across the column or part of it. */
    const row = (
      left: boolean,
      y: number,
      h: number,
      cells: readonly Omit<Button, 'left' | 'x' | 'y' | 'w' | 'h'>[],
      x = 0,
      width = COLUMN,
    ): void => {
      const w = (width - GAP * (cells.length - 1)) / cells.length;
      cells.forEach((cell, i) => buttons.push({ left, x: x + i * (w + GAP), y, w, h, ...cell }));
    };

    /* The tray. Everything in it can be clicked, or dragged to where it should go. */

    const pickGear = (id: string, value: string): void => {
      choose(null);
      params.set(id, value);
    };
    const putRing = (piece: (typeof PIECES)[number]): void =>
      pickGear('ring', (ring.outside ? undefined : piece.inside) ?? piece.outside);

    /** Whether a place on the canvas is inside the ring that is there. */
    const isInside = (x: number, y: number): boolean =>
      isWithin(ring.outline, (x - cx) / scale, (y - cy) / scale);
    /** The ring to use for a wheel let go there: the same piece, on that side of it. */
    const ringFor = (x: number, y: number): string => {
      const piece = pieceOf(ringKey);
      return (isInside(x, y) ? piece.inside : undefined) ?? piece.outside;
    };
    /** The tooth of a ring that faces a place on the canvas, as a turn. */
    const landing = (on: Ring, x: number, y: number): number => {
      const away = Math.hypot(x - cx, y - cy) || 1;
      let best = 0;
      let most = -Infinity;
      for (let i = 0; i < on.outline.teeth; i++) {
        on.outline.at(TAU * i, spot);
        const facing = (spot.x * (x - cx) + spot.y * (y - cy)) / away / Math.hypot(spot.x, spot.y);
        if (facing > most) {
          most = facing;
          best = i;
        }
      }
      return (TAU * best) / on.outline.teeth;
    };
    /** Take a gear in the hand. It is put in the ring at the tooth it is let go by. */
    const takeGear = (gear: Held): Pick<Carry, 'drop' | 'gear' | 'ink'> => ({
      ink: false,
      gear,
      drop: (x, y) => {
        const key = ringFor(x, y);
        if (gear.bar(key)) return;
        choose(null);
        params.set('ring', key);
        gear.put();
        syncGears();
        turn = landing(ring, x, y);
        newPen();
      },
    });
    const sideOf = (key: string): string => (RINGS[key].outside ? 'outside' : 'inside');
    /** A wheel, from the tray or off the sheet. */
    const takeWheel = (size: number, form: string): Pick<Carry, 'drop' | 'gear' | 'ink'> => {
      const outline = makeWheel(ring, size, form);
      return takeGear({
        outline,
        path: toothPath(outline, 1, 0),
        bar: (key) => {
          const rig = ringWith(key, hoopKey);
          if (!rig) return 'The hoop is too big to go inside';
          if (fits(rig, size)) return '';
          return rig.hoop ? 'Too big for the hoop' : `Too big to go ${sideOf(key)}`;
        },
        at: (to, out) => wheelAt(ring, outline, to, out),
        put: () => {
          params.set('wheel', String(size));
          params.set('shape', form);
        },
      });
    };
    const takeHoop = (i: number): Pick<Carry, 'drop' | 'gear' | 'ink'> => {
      const name = HOOP_KEYS[i];
      return takeGear({
        outline: HOOPS[name].rim,
        path: hoopPaths[i],
        bar: (key) => (ringWith(key, name) ? '' : `Too big to go ${sideOf(key)}`),
        at: (to, out) => hoopAt(ring, HOOPS[name], to, out),
        put: () => params.set('hoop', name),
      });
    };

    titles.push({ left: true, y: 0, text: () => 'Ring' });
    for (let i = 0; i < PIECES.length; i += 3) {
      row(
        true,
        18 + (i / 3) * 54,
        50,
        PIECES.slice(i, i + 3).map((piece, k) => {
          const { outline } = RINGS[piece.outside];
          outline.at(0, spot);
          const size = Math.min(26 / outline.far, 14 / Math.hypot(spot.x, spot.y));
          return {
            lit: () => pieceOf(ringKey) === piece,
            press: () => putRing(piece),
            take: () => ({ ink: false, gear: null, drop: () => putRing(piece) }),
            paint: (g: CanvasRenderingContext2D) => {
              g.save();
              g.translate(0, -6);
              g.scale(size, size);
              g.strokeStyle = 'rgba(205, 224, 255, 0.75)';
              g.lineWidth = 1.5 / size;
              g.stroke(piecePaths[i + k]);
              g.restore();
              g.fillStyle = '#b9c8de';
              g.font = '10px system-ui, sans-serif';
              g.fillText(piece.label, 0, 18);
            },
          };
        }),
      );
    }
    row(true, 126, 28, [
      {
        label: () => 'Roll inside',
        lit: () => !ring.outside,
        off: () => !pieceOf(ringKey).inside,
        press: () => pickGear('ring', pieceOf(ringKey).inside ?? ringKey),
      },
      {
        label: () => 'Roll outside',
        lit: () => ring.outside,
        press: () => pickGear('ring', pieceOf(ringKey).outside),
      },
    ]);
    titles.push({ left: true, y: 159, text: () => 'Off-centre hoop, for the wheel to roll in' });
    row(true, 176, 34, [
      {
        label: () => 'No hoop',
        lit: () => hoopKey === NO_HOOP,
        press: () => pickGear('hoop', NO_HOOP),
      },
      ...HOOP_KEYS.map((name, i) => ({
        lit: () => hoopKey === name,
        off: () => !ringWith(ringKey, name),
        press: () => pickGear('hoop', name),
        take: () => takeHoop(i),
        paint: (g: CanvasRenderingContext2D) => {
          g.save();
          g.translate(-13, 0);
          g.scale(0.16, 0.16);
          g.fillStyle = 'rgba(160, 195, 250, 0.2)';
          g.fill(hoopPaths[i], 'evenodd');
          g.strokeStyle = 'rgba(205, 224, 255, 0.8)';
          g.lineWidth = 6;
          g.stroke(hoopPaths[i]);
          g.restore();
          g.fillStyle = '#e4ecfa';
          g.font = '12px system-ui, sans-serif';
          g.fillText(name, 14, 0.5);
        },
      })),
    ]);
    titles.push({ left: true, y: 215, text: () => `Wheel shape: ${SHAPES[shape].label}` });
    row(
      true,
      232,
      36,
      SHAPE_KEYS.map((key, i) => ({
        lit: () => shape === key,
        press: () => pickGear('shape', key),
        take: () => takeWheel(teeth, key),
        paint: (g: CanvasRenderingContext2D) => {
          g.save();
          g.scale(0.45, 0.45);
          g.fillStyle = 'rgba(160, 195, 250, 0.2)';
          g.fill(shapePaths[i]);
          g.strokeStyle = 'rgba(205, 224, 255, 0.8)';
          g.lineWidth = 2.5;
          g.stroke(shapePaths[i]);
          g.restore();
        },
      })),
    );
    titles.push({ left: true, y: 273, text: () => 'Drag a wheel in, or click it' });
    for (let i = 0; i < WHEELS.length; i += 3) {
      row(
        true,
        290 + (i / 3) * 60,
        56,
        WHEELS.slice(i, i + 3).map((size, k) => ({
          lit: () => teeth === size,
          off: () => !fits(ring, size),
          press: () => pickGear('wheel', String(size)),
          take: () => takeWheel(size, shape),
          paint: (g: CanvasRenderingContext2D) => {
            g.save();
            g.translate(0, -7);
            g.scale(0.21, 0.21);
            g.fillStyle = 'rgba(160, 195, 250, 0.12)';
            g.fill(trayPaths[i + k]);
            g.strokeStyle = 'rgba(205, 224, 255, 0.45)';
            g.lineWidth = 4;
            g.stroke(trayPaths[i + k]);
            g.restore();
            g.fillStyle = '#e4ecfa';
            g.font = '600 13px system-ui, sans-serif';
            g.fillText(String(size), 0, -7);
            g.fillStyle = '#93a7c4';
            g.font = '10px system-ui, sans-serif';
            const points = pointsOf(ring, size);
            // In a hoop the tips are of several sizes, and it is the whole that repeats.
            g.fillText(ring.hoop ? `${points}-fold` : `${points} pts`, 0, 20);
          },
        })),
      );
    }

    titles.push({ left: false, y: 0, text: () => (chosen ? 'Ink of this line' : 'Pen') });
    for (let i = 0; i < INKS.length; i += 6) {
      row(
        false,
        17 + (i / 6) * 32,
        29,
        INKS.slice(i, i + 6).map((colour, k) => ({
          lit: () => (chosen ?? current()).ink === i + k,
          press: () => {
            if (chosen) {
              change((line) => (line.ink = i + k));
              return;
            }
            params.set('ink', String(i + k));
            newPen();
          },
          // Dropped on a line it colours that line, and anywhere else it is the pen's.
          take: () => ({
            ink: true,
            gear: null,
            drop: (x, y) => {
              const line = lineUnder(x, y);
              choose(line);
              if (line) {
                change((each) => (each.ink = i + k));
                choose(null);
              } else {
                params.set('ink', String(i + k));
                newPen();
              }
            },
          }),
          paint: (g: CanvasRenderingContext2D) => {
            g.fillStyle = colour;
            g.beginPath();
            g.arc(0, 0, 9, 0, TAU);
            g.fill();
          },
        })),
      );
    }
    row(
      false,
      82,
      30,
      [
        {
          label: () => 'In turn',
          lit: () => !chosen && params.str('ink') === IN_TURN,
          off: () => chosen !== null,
          press: () => {
            params.set('ink', IN_TURN);
            if (isBlank(current())) newPen();
          },
        },
      ],
      0,
      69,
    );
    row(
      false,
      82,
      30,
      WIDTHS.map((width, i) => ({
        lit: () => (chosen ?? current()).width === i,
        press: () => {
          if (chosen) {
            change((line) => (line.width = i));
            return;
          }
          params.set('width', i);
          // The same pen with another nib, so the ink does not move on.
          const { ink: same } = current();
          newPen();
          current().ink = same;
        },
        paint: (g: CanvasRenderingContext2D) => {
          g.strokeStyle = '#e4ecfa';
          g.lineWidth = width;
          g.beginPath();
          g.moveTo(-9, 0);
          g.lineTo(9, 0);
          g.stroke();
        },
      })),
      73,
      COLUMN - 73,
    );
    row(false, 116, 32, [
      {
        label: () => 'Hole in',
        off: () => hole === holes.length - 1,
        press: () => moveHole(hole + 1),
      },
      { label: () => 'Hole out', off: () => hole === 0, press: () => moveHole(hole - 1) },
    ]);
    row(false, 152, 32, [
      {
        label: () => (lifted ? 'Pen down' : 'Lift pen'),
        lit: () => lifted,
        press: () => {
          lifted = !lifted;
          newPen();
        },
      },
      {
        label: () => (params.bool('gears') ? 'Hide gears' : 'Show gears'),
        lit: () => !params.bool('gears'),
        press: () => params.set('gears', !params.bool('gears')),
      },
    ]);

    titles.push({ left: false, y: 192, text: () => 'Motion' });
    row(false, 208, 34, [
      {
        label: () => (isRunning() ? 'Pause' : 'Play'),
        lit: isRunning,
        press: () => {
          if (isRunning()) {
            playing = false;
            // At once, or it would go on drawing while it slows down.
            omega = 0;
            return;
          }
          choose(null);
          playing = true;
          wait = 0;
          if (isDone(current())) nextHole();
        },
      },
      {
        label: () => (direction > 0 ? 'Clockwise' : 'Anticlockwise'),
        press: () => {
          direction = -direction;
          omega = 0;
        },
      },
    ]);
    const nudge = (by: number) => (): void => {
      choose(null);
      playing = false;
      omega = 0;
      roll((by * TAU) / ring.outline.teeth);
    };
    row(false, 246, 31, [
      { label: () => 'Back 1 tooth', press: nudge(-1) },
      { label: () => 'On 1 tooth', press: nudge(1) },
    ]);
    const stepSpeed = (by: number) => (): void => {
      const now = params.num('speed');
      const next = by > 0 ? SPEEDS.find((s) => s > now) : SPEEDS.filter((s) => s < now).pop();
      if (next !== undefined) params.set('speed', next);
    };
    row(false, 281, 31, [
      { label: () => 'Slower', off: () => params.num('speed') <= SPEEDS[0], press: stepSpeed(-1) },
      {
        label: () => `${params.num('speed')}x`,
        press: () => params.set('speed', 1),
      },
      {
        label: () => 'Faster',
        off: () => params.num('speed') >= SPEEDS[SPEEDS.length - 1],
        press: stepSpeed(1),
      },
    ]);
    row(false, 316, 31, [
      {
        label: () => 'Finish this line',
        off: () => lifted || isDone(current()),
        press: () => {
          choose(null);
          finishLine();
        },
      },
    ]);

    titles.push({
      left: false,
      y: LINES_AT,
      text: () =>
        chosen
          ? `${SHAPES[chosen.shape].label} ${chosen.teeth}, ${chosen.hoopKey === NO_HOOP ? '' : `hoop ${chosen.hoopKey}, `}${chosen.figure.ring.outside ? 'outside' : 'inside'} ${pieceOf(chosen.ringKey).label}`
          : lines.length - (isBlank(current()) ? 1 : 0) >= MAX_LINES
            ? 'Full: the next line replaces the first'
            : 'Lines: click one to change it',
    });
    const listed = (i: number): Line | null =>
      i < lines.length && !isBlank(lines[i]) ? lines[i] : null;
    for (let first = 0; first < MAX_LINES; first += 8) {
      row(
        false,
        370 + (first / 8) * 25,
        22,
        Array.from({ length: 8 }, (_, k) => ({
          lit: () => chosen !== null && listed(first + k) === chosen,
          off: () => listed(first + k) === null,
          press: () => {
            const line = listed(first + k);
            choose(line === chosen ? null : line);
          },
          paint: (g: CanvasRenderingContext2D) => {
            const line = listed(first + k);
            if (!line) return;
            g.beginPath();
            g.arc(0, 0, 6, 0, TAU);
            g.fillStyle = g.strokeStyle = INKS[line.ink];
            g.lineWidth = 1.5;
            if (line.hidden) g.stroke();
            else g.fill();
          },
        })),
      );
    }
    /** A quarter of the way from one point of the figure to the next. */
    const twist = (by: number): void =>
      change((line) => (line.tilt += (by * TAU) / pointsOf(line.figure.ring, line.teeth) / 4));
    const none = (): boolean => chosen === null;
    row(false, 446, 29, [
      { label: () => 'Turn left', off: none, press: () => twist(-1) },
      { label: () => 'Turn right', off: none, press: () => twist(1) },
    ]);
    row(false, 479, 29, [
      {
        label: () => (chosen?.hidden ? 'Show' : 'Hide'),
        off: none,
        press: () => change((line) => (line.hidden = !line.hidden)),
      },
      { label: () => 'Delete', off: none, press: discard },
      { label: () => 'Done', off: none, press: () => choose(null) },
    ]);

    titles.push({ left: false, y: 516, text: () => 'Sheet' });
    row(false, 532, 27, [
      { label: () => 'Undo', off: () => past.length === 0, press: undo },
      {
        label: () => 'Clean',
        press: () => {
          remember();
          playing = false;
          wipe();
        },
      },
      { label: () => 'Surprise', press: surprise },
    ]);
    // For the shell's Save picture button, which cannot ask.
    row(false, 563, 27, [
      {
        label: () => `Picture background: ${params.bool('seeThrough') ? 'none' : 'dark'}`,
        lit: () => params.bool('seeThrough'),
        press: () => params.set('seeThrough', !params.bool('seeThrough')),
      },
    ]);

    /* In a small window. */
    const slide = (to: number): void => {
      const seen = (ctx.height - topEdge - MARGIN * ctx.dpr) / unit - COMPACT_HEAD;
      slid = clamp(to, 0, Math.max(0, (trayShown ? COLUMN_HEIGHT : RIGHT_HEIGHT) - seen));
    };
    const show = (tray: boolean, from = 0): void => {
      trayShown = tray;
      slide(from);
    };
    const canSlide = (by: number): boolean => {
      const before = slid;
      slide(slid + by);
      const can = slid !== before;
      slid = before;
      return can;
    };
    row(true, 0, 28, [
      { head: true, label: () => 'Gears', lit: () => trayShown, press: () => show(true) },
      { head: true, label: () => 'Pen', lit: () => !trayShown, press: () => show(false) },
      ...[-1, 1].map((way) => ({
        head: true,
        label: () => (way < 0 ? 'Up' : 'Down'),
        off: () => !canSlide(way),
        press: () => slide(slid + way * SLIDE),
      })),
    ]);

    /** Whether a button is in the column on show, or its title is. */
    const isShown = ({ left, head = false }: { left: boolean; head?: boolean }): boolean =>
      compact ? head || left === trayShown : !head;
    const columnAt = (left: boolean): number => (left || compact ? leftEdge : rightEdge);
    /** Where a column's own zero is, and where what shows of it begins. */
    const zeroOf = (head = false): number =>
      compact && !head ? topEdge + (COMPACT_HEAD - slid) * unit : topEdge;
    const columnTop = (): number => topEdge + (compact ? COMPACT_HEAD * unit : 0);

    const buttonAt = (x: number, y: number): number => {
      return buttons.findIndex((button) => {
        if (!isShown(button) || (!button.head && y < columnTop())) return false;
        const bx = (x - columnAt(button.left)) / unit;
        const by = (y - zeroOf(button.head)) / unit;
        // Half the gap belongs to each neighbour, so there is no dead strip.
        const edge = GAP / 2;
        return (
          bx >= button.x - edge &&
          bx < button.x + button.w + edge &&
          by >= button.y - edge &&
          by < button.y + button.h + edge
        );
      });
    };
    /** Whether a place belongs to the bench, on a button or beside one. */
    const onBench = (x: number): boolean =>
      x < leftEdge + COLUMN * unit || (!compact && x > rightEdge);

    const paintBench = (): void => {
      // Drawn again only when something on it would look different.
      let look = `${hoverButton} ${unit} ${compact} ${trayShown} ${slid} ${ringKey} ${hoopKey} ${teeth} ${shape}`;
      for (const title of titles) look += title.text();
      for (const button of buttons) {
        look += `${button.lit?.() ? 'L' : ''}${button.off?.() ? 'O' : ''}${button.label?.() ?? ''},`;
      }
      for (const line of lines) look += `${line.ink}${line.hidden ? 'h' : 's'}`;
      if (look === benchLook) return;
      benchLook = look;

      const g = bench;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, ctx.width, ctx.height);
      const place = (left: boolean, x: number, y: number, head = false): void =>
        g.setTransform(unit, 0, 0, unit, columnAt(left) + x * unit, zeroOf(head) + y * unit);
      g.save();
      // What has been moved up goes behind the buttons at the top.
      g.beginPath();
      g.rect(0, columnTop(), ctx.width, ctx.height);
      if (compact) g.clip();
      g.textBaseline = 'middle';
      g.textAlign = 'left';
      g.font = '11px system-ui, sans-serif';
      g.fillStyle = '#93a7c4';
      for (const title of titles) {
        if (!isShown(title)) continue;
        place(title.left, 0, title.y);
        g.fillText(title.text(), 1, 7, COLUMN - 2);
      }
      g.textAlign = 'center';
      const paintButton = (button: Button, i: number): void => {
        if (!isShown(button)) return;
        const lit = button.lit?.() ?? false;
        const off = button.off?.() ?? false;
        place(button.left, button.x + button.w / 2, button.y + button.h / 2, button.head);
        g.globalAlpha = off ? 0.35 : 1;
        g.beginPath();
        g.roundRect(-button.w / 2, -button.h / 2, button.w, button.h, 6);
        g.fillStyle = lit
          ? 'rgba(127, 176, 255, 0.26)'
          : i === hoverButton && !off
            ? 'rgba(150, 185, 235, 0.18)'
            : 'rgba(150, 185, 235, 0.07)';
        g.fill();
        g.strokeStyle = lit ? '#7fb0ff' : 'rgba(150, 185, 235, 0.2)';
        g.lineWidth = lit ? 1.5 : 1;
        g.stroke();
        if (button.label) {
          g.fillStyle = '#e4ecfa';
          g.font = '12px system-ui, sans-serif';
          g.fillText(button.label(), 0, 0.5);
        }
        button.paint?.(g);
      };
      buttons.forEach((button, i) => !button.head && paintButton(button, i));
      g.restore();
      g.textBaseline = 'middle';
      g.textAlign = 'center';
      buttons.forEach((button, i) => button.head && paintButton(button, i));
      g.globalAlpha = 1;
    };

    /* ---------------------------------------------------------------- */
    /* The sheet                                                         */
    /* ---------------------------------------------------------------- */

    /** The scale at which the gears and everything on the sheet can be seen. */
    const fitScale = (): number => {
      const rolling = ring.hoop?.rim ?? wheel;
      let radius = ring.outline.far + (ring.outside ? 2 * rolling.far + 3 : BAND + 1);
      // Stand back from a gear in the hand, to leave room outside the ring for it.
      if (carry?.moving && carry.gear) {
        radius = Math.max(radius, ring.outline.far + 1.6 * carry.gear.outline.far);
      }
      for (const line of lines) radius = Math.max(radius, line.figure.far + 2);
      return room / radius;
    };

    /** Draw the part of a line between two turns of the wheel. `width` is in the drawing's units. */
    const trace = (
      g: CanvasRenderingContext2D,
      line: Line,
      from: number,
      to: number,
      colour: string,
      width: number,
    ): void => {
      const { ring: on, wheel: rolling, reach, points } = line.figure;
      const count = points.length / 2;
      // Its own ends, and every point of the figure that lies between them.
      const first = Math.floor(indexAt(line.figure, from)) + 1;
      const last = Math.ceil(indexAt(line.figure, to));
      const cos = Math.cos(line.tilt);
      const sin = Math.sin(line.tilt);
      g.strokeStyle = colour;
      g.lineWidth = width;
      g.beginPath();
      for (let i = first - 1; i <= last; i++) {
        let px: number;
        let py: number;
        if (i < first || i === last) {
          penAt(on, rolling, reach, i === last ? to : from, spot);
          px = spot.x;
          py = spot.y;
        } else {
          const at = wrap(i, count) * 2;
          px = points[at];
          py = points[at + 1];
        }
        const x = cos * px - sin * py;
        const y = sin * px + cos * py;
        if (i < first) g.moveTo(x, y);
        else g.lineTo(x, y);
        if ((i - first) % CHUNK === CHUNK - 1 && i < last) {
          g.stroke();
          g.beginPath();
          g.moveTo(x, y);
        }
      }
      g.stroke();
    };
    /** A pen's width on the sheet: in the bench's unit, so it keeps up with the window's size. */
    const nib = (width: number): number => (width * unit) / sheetScale;
    const inkBetween = (line: Line, from: number, to: number): void =>
      trace(ink, line, from, to, INKS[line.ink], nib(WIDTHS[line.width]));

    const clearLayer = (g: CanvasRenderingContext2D): void => {
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, ctx.width, ctx.height);
      g.setTransform(sheetScale, 0, 0, sheetScale, cx, cy);
      g.lineCap = 'round';
      g.lineJoin = 'round';
    };

    /** Bring the sheet up to date: all of it if it is stale, else only what is new. */
    const inkSheet = (): void => {
      if (stale) {
        stale = false;
        marksStale = true;
        sheetScale = scale;
        clearLayer(ink);
        for (const line of lines) {
          // The chosen line is among the marks, where turning it is cheap.
          if (!isBlank(line) && !line.hidden && line !== chosen) {
            inkBetween(line, line.from, line.to);
          }
          line.inkedFrom = line.from;
          line.inkedTo = line.to;
        }
      } else {
        const line = current();
        if (line.to > line.inkedTo) inkBetween(line, line.inkedTo, line.to);
        if (line.from < line.inkedFrom) inkBetween(line, line.from, line.inkedFrom);
        line.inkedFrom = line.from;
        line.inkedTo = line.to;
      }
      if (marksStale) {
        marksStale = false;
        clearLayer(marks);
        if (chosen) {
          marks.globalAlpha = chosen.hidden ? 0.35 : 1;
          trace(marks, chosen, chosen.from, chosen.to, INKS[chosen.ink], nib(WIDTHS[chosen.width]));
          marks.globalAlpha = 1;
        }
        if (hoverLine && hoverLine !== chosen) {
          trace(marks, hoverLine, hoverLine.from, hoverLine.to, '#fdfeff', nib(1));
        }
      }
    };

    const layout = (): void => {
      for (const canvas of [sheet, marksSheet, benchSheet]) {
        canvas.width = ctx.width;
        canvas.height = ctx.height;
      }
      const { dpr } = ctx;
      topEdge = TOOLBAR * dpr;
      const tall = ctx.height - topEdge - MARGIN * dpr;
      const right = ctx.height - topEdge - SAVE_CORNER.height * dpr;
      const fit = Math.min(ctx.width / 1100, tall / COLUMN_HEIGHT, right / RIGHT_HEIGHT);
      compact = fit < COMPACT_BELOW * dpr;
      unit = compact ? COMPACT_UNIT * dpr : Math.min(fit, 1.7 * dpr);
      leftEdge = GUTTER * unit;
      rightEdge = ctx.width - (GUTTER + COLUMN) * unit;
      cx = ctx.width / 2;
      cy = topEdge + tall / 2;
      // A window can be next to nothing for a moment while it is being laid out.
      room = Math.max(1, Math.min(cx - (2 * GUTTER + COLUMN) * unit, tall / 2));
      if (compact) {
        // Beside the one column, and above the Save picture button.
        const from = leftEdge + (COLUMN + GUTTER) * unit;
        const wide = ctx.width - GUTTER * unit - from;
        cx = from + wide / 2;
        cy = topEdge + right / 2;
        room = Math.max(1, Math.min(wide, right) / 2);
        slide(slid);
      }
      scale = fitScale();
      stale = true;
      benchLook = '';
    };

    /** The line nearest to a place on the canvas, if any is near enough. */
    const lineUnder = (x: number, y: number): Line | null => {
      let limit = (LINE_NEAR * ctx.dpr) / scale;
      let found: Line | null = null;
      if (onBench(x)) return found;
      for (const line of lines) {
        if (line.hidden || isBlank(line)) continue;
        const d = distanceToLine(line, (x - cx) / scale, (y - cy) / scale, limit);
        if (d > limit) continue;
        limit = d;
        found = line;
      }
      return found;
    };

    /** The same place as the wheel sees it: from its middle, and turned as it is. */
    const onTheWheel = (x: number, y: number): boolean => {
      wheelAt(ring, wheel, turn, spot);
      const ux = (x - cx) / scale - spot.x;
      const uy = (y - cy) / scale - spot.y;
      const cos = Math.cos(spot.a);
      const sin = Math.sin(spot.a);
      return isWithin(wheel, cos * ux + sin * uy, cos * uy - sin * ux, TOOTH);
    };

    /**
     * What a click there would take: a hole of the wheel or a line. A hole wins
     * if it is close, then a line, then the nearest hole to anywhere on the wheel.
     */
    const findUnder = (x: number, y: number): void => {
      hoverHole = -1;
      const over = hoverLine;
      hoverLine = null;
      if (!onBench(x)) {
        let nearest = -1;
        let gap = Infinity;
        if (!chosen && params.bool('gears') && onTheWheel(x, y)) {
          wheelAt(ring, wheel, turn, spot);
          const ux = (x - cx) / scale - spot.x;
          const uy = (y - cy) / scale - spot.y;
          for (let i = 0; i < holes.length; i++) {
            const d = Math.hypot(
              ux - holes[i] * Math.sin(spot.a),
              uy + holes[i] * Math.cos(spot.a),
            );
            if (d < gap) {
              gap = d;
              nearest = i;
            }
          }
        }
        if (gap * scale > HOLE_NEAR * ctx.dpr) hoverLine = lineUnder(x, y);
        if (!hoverLine) hoverHole = nearest;
      }
      if (hoverLine !== over) marksStale = true;
    };

    /** How far the wheel goes along the ring for each radian the hand goes round it. */
    const leverage = (): number => {
      const { outline } = ring;
      const bearing = (along: number): number => {
        outline.at(along, spot);
        return Math.atan2(spot.x, -spot.y);
      };
      const along = turn * outline.teeth;
      const swept = wrap(bearing(along + 1) - bearing(along - 1) + Math.PI, TAU) - Math.PI;
      return 2 / outline.teeth / Math.max(swept, 0.2 / outline.teeth);
    };

    /** Follow the hand with whatever it carries, and let go when it does. */
    const moveCarry = (held: boolean): void => {
      if (!carry) return;
      const { stroke } = pointer;
      carry.travel += Math.hypot(stroke.toX - stroke.fromX, stroke.toY - stroke.fromY);
      carry.x = stroke.toX;
      carry.y = stroke.toY;
      if (carry.travel > CLICK_MOVE * ctx.dpr) carry.moving = true;
      if (held) return;
      const done = carry;
      carry = null;
      if (!done.moving) done.click();
      else if (!onBench(done.x)) done.drop(done.x, done.y);
    };

    syncGears();
    beginLine();
    layout();

    const update = (dt: number): void => {
      const { stroke } = pointer;

      /* The mouse wheel turns the chosen line, or else changes the gear. */
      if (pointer.notches !== 0 && !grabbed && !carry) {
        if (compact && onBench(pointer.x)) {
          slide(slid + (pointer.notches * SLIDE) / 3);
        } else if (chosen) {
          twist(-pointer.notches);
        } else {
          const sizes = WHEELS.filter((size) => fits(ring, size));
          const at = sizes.indexOf(teeth) - pointer.notches;
          params.set('wheel', String(sizes[clamp(at, 0, sizes.length - 1)]));
        }
      }

      /* The hand. */
      if (pointer.pressed && !carry) {
        still = 0;
        const pressed = buttonAt(pointer.pressX, pointer.pressY);
        if (pressed >= 0) {
          const { take, off, press } = buttons[pressed];
          const click = (): void => {
            if (!off?.()) press();
          };
          if (take) {
            const { paint } = buttons[pressed];
            const at = { x: pointer.pressX, y: pointer.pressY };
            carry = { ...take(), ...at, click, paint, travel: 0, moving: false };
          } else {
            click();
          }
        } else if (!onBench(pointer.pressX)) {
          grabbed = true;
          dragging = false;
          travel = 0;
          slack = 0;
          omega = 0;
          handOmega = 0;
          seenOmega = 0;
        }
      }
      if (carry && !rightDown) moveCarry(pointer.primary);
      if (syncGears()) newPen();
      if (grabbed) {
        const fx = stroke.fromX - cx;
        const fy = stroke.fromY - cy;
        const tx = stroke.toX - cx;
        const ty = stroke.toY - cy;
        // The wheel keeps up with the hand's angle about the centre of the ring.
        // Near the centre a pixel is a large angle, so there it counts for less.
        const grip = Math.hypot(tx, ty) / (DEAD_CENTRE * ring.outline.least * scale);
        const swept = Math.atan2(fx * ty - fy * tx, fx * tx + fy * ty) * Math.min(1, grip * grip);
        const by = chosen ? swept : swept * leverage();
        travel += Math.hypot(tx - fx, ty - fy);
        slack += by;
        let seen = 0;
        if (!dragging && travel > CLICK_MOVE * ctx.dpr) {
          dragging = true;
          if (chosen) {
            change(() => {});
          } else {
            // Going round a finished figure again would draw nothing.
            if (isDone(current()) && !lifted) nextHole();
          }
        }
        if (dragging) {
          if (chosen) {
            chosen.tilt += slack;
            marksStale = true;
          } else {
            // Only this tick's share, where the hand had some way to go first.
            const share = slack === 0 ? 0 : by / Math.abs(slack);
            seen = (motionBetween(ring, wheel, turn, turn + slack) / mean) * share;
            roll(slack);
          }
          slack = 0;
        }
        handOmega = damp(handOmega, by / dt, HAND_RATE, dt);
        seenOmega = damp(seenOmega, seen / dt, HAND_RATE, dt);
        if (!pointer.primary) {
          grabbed = false;
          if (!dragging) {
            findUnder(pointer.pressX, pointer.pressY);
            if (hoverHole >= 0) {
              if (hoverHole !== hole) moveHole(hoverHole);
            } else {
              choose(hoverLine);
              // To where it can be changed.
              if (compact && hoverLine) show(false, LINES_AT);
            }
          } else if (!chosen) {
            if (Math.abs(handOmega) > TURN_ROUND) direction = Math.sign(handOmega);
            // It leaves the hand as fast as it was seen to go there, and not as
            // fast as the hand: on a flat side it hardly moves, however near the
            // corner is.
            omega = clamp(seenOmega, -MAX_THROW, MAX_THROW);
            wait = 0;
          }
        }
      }
      /* The right button: a click takes back a line, a drag picks the wheel up. */
      if (stroke.active && stroke.secondary && !rightDown && !grabbed && !carry) {
        still = 0;
        rightDown = true;
        rightTravel = 0;
        if (!chosen && onTheWheel(stroke.fromX, stroke.fromY)) {
          const at = { x: stroke.fromX, y: stroke.fromY };
          carry = { ...takeWheel(teeth, shape), ...at, click: undo, travel: 0, moving: false };
        }
      }
      if (rightDown) {
        rightTravel += Math.hypot(stroke.toX - stroke.fromX, stroke.toY - stroke.fromY);
        const lifting = carry !== null;
        moveCarry(pointer.secondary);
        if (!pointer.secondary) {
          rightDown = false;
          if (!lifting && rightTravel <= CLICK_MOVE * ctx.dpr) undo();
        }
      }
      if (syncGears()) newPen();

      /* Hovering: the wheel stops for a cursor that is looking for a hole. */
      still = pointer.speed > 0 || grabbed || carry ? 0 : still + dt;
      const free = pointer.inside && !grabbed && !carry && !stroke.active;
      hoverButton = free ? buttonAt(pointer.x, pointer.y) : -1;
      if (free) {
        // A resting cursor is looked up only if the wheel is moving under it.
        if (still === 0 || omega !== 0) findUnder(pointer.x, pointer.y);
      } else {
        // An ink on its way shows which line it would land on.
        const over = carry?.ink && carry.moving ? lineUnder(carry.x, carry.y) : null;
        hoverHole = -1;
        if (hoverLine !== over) marksStale = true;
        hoverLine = over;
      }
      const aiming = hoverHole >= 0 && still < AIM_TIME;

      /* The wheel. */
      wait = Math.max(0, wait - dt);
      const line = current();
      if (!grabbed) {
        dragging = false;
        const rolls = isRunning() && !aiming && wait === 0;
        const over = turn < line.to - 1e-6 && turn > line.from + 1e-6 ? RETRACE : 1;
        const pace = rolls ? direction * params.num('speed') * PACE * over : 0;
        // Paused is stopped, not coasting: the button has to be exact.
        const stop = aiming || !playing;
        omega = damp(omega, pace, stop ? BRAKE : FRICTION, dt);
        if (Math.abs(omega) < 1e-3) omega = 0;
        if (chosen || carry) omega = 0;
        if (omega !== 0) roll(evenRoll(ring, wheel, mean, turn, omega * dt));
      }

      // One press of Play is one line. The next gear waits to be told as well.
      if (isDone(current())) playing = false;

      const target = fitScale();
      if (scale !== target) {
        scale = damp(scale, target, 7, dt);
        if (Math.abs(scale / target - 1) < 0.002) {
          scale = target;
          stale = true;
        }
      }
      const dim = chosen !== null || (isDone(current()) && still > DIM_AFTER);
      const shown = dim ? DIM : 1;
      const pace = dim && !chosen ? 1.5 : 8;
      // Hidden gears come back for a gear in the hand, or there is nowhere to drop it.
      const gears = params.bool('gears') || (carry?.moving && carry.gear) ? shown : 0;
      gearsShown = damp(gearsShown, gears, pace, dt);
      if (Math.abs(gearsShown - gears) < 0.002) gearsShown = gears;
    };

    const drawGears = (): void => {
      const px = ctx.dpr / scale;
      c2d.save();
      c2d.translate(cx, cy);
      c2d.scale(scale, scale);
      c2d.globalAlpha = gearsShown;

      c2d.fillStyle = 'rgba(150, 185, 235, 0.09)';
      c2d.fill(ringPath, 'evenodd');
      c2d.strokeStyle = 'rgba(190, 212, 245, 0.42)';
      c2d.lineWidth = EDGE_WIDTH * px;
      c2d.stroke(ringPath);

      if (ring.hoop) {
        hoopAt(ring, ring.hoop, turn, spot);
        c2d.save();
        c2d.translate(spot.x, spot.y);
        c2d.rotate(spot.a);
        c2d.fillStyle = 'rgba(160, 195, 250, 0.1)';
        c2d.fill(hoopInUse, 'evenodd');
        c2d.strokeStyle = 'rgba(205, 224, 255, 0.55)';
        c2d.stroke(hoopInUse);
        c2d.restore();
      }

      wheelAt(ring, wheel, turn, spot);
      c2d.translate(spot.x, spot.y);
      c2d.rotate(spot.a);
      // Lifted off by a right-drag, it leaves only a shadow where it was.
      if (rightDown && carry?.moving) c2d.globalAlpha = gearsShown * 0.25;
      c2d.fillStyle = grabbed ? 'rgba(160, 195, 250, 0.2)' : 'rgba(160, 195, 250, 0.13)';
      c2d.fill(wheelPath);
      c2d.strokeStyle = 'rgba(205, 224, 255, 0.72)';
      c2d.stroke(wheelPath);
      // The step where the teeth meet the plate, as on a moulded wheel.
      c2d.strokeStyle = 'rgba(205, 224, 255, 0.2)';
      c2d.stroke(platePath);

      const size = Math.max(HOLE_RADIUS, 2.2 * px);
      for (let i = 0; i < holes.length; i++) {
        const lit = i === hoverHole && i !== hole;
        c2d.beginPath();
        c2d.arc(0, -holes[i], lit ? size * 1.7 : size, 0, TAU);
        c2d.fillStyle = lit ? '#ffffff' : 'rgba(8, 10, 15, 0.75)';
        c2d.fill();
        c2d.strokeStyle = 'rgba(205, 224, 255, 0.55)';
        c2d.stroke();
      }

      // The number of teeth, stamped beside the holes.
      c2d.fillStyle = 'rgba(205, 224, 255, 0.5)';
      c2d.font = `${Math.max(5, stampAt * 0.32).toFixed(1)}px system-ui, sans-serif`;
      c2d.textAlign = 'center';
      c2d.textBaseline = 'middle';
      c2d.fillText(String(teeth), stampAt, 0);

      // The pen, which is an empty ring while it is off the paper.
      const colour = INKS[current().ink];
      c2d.beginPath();
      c2d.arc(0, -holes[hole], size * (lifted ? 2.1 : 1.5), 0, TAU);
      c2d.fillStyle = lifted ? 'rgba(8, 10, 15, 0.75)' : colour;
      c2d.fill();
      c2d.strokeStyle = lifted ? colour : '#ffffff';
      c2d.stroke();
      c2d.restore();
    };

    /** What the hand is carrying, where it would land, and what will come of it. */
    const drawCarry = (): void => {
      if (!carry?.moving) return;
      const { x, y } = carry;
      let says = onBench(x) ? 'Let go to put it back' : 'Drop it in';
      c2d.save();
      if (carry.gear) {
        const { path, bar, at } = carry.gear;
        const key = ringFor(x, y);
        const problem = bar(key);
        if (!onBench(x)) {
          says = problem || `Drop it ${sideOf(key)}`;
          if (!problem && key === ringKey) {
            // Where it would land, tooth for tooth.
            at(landing(ring, x, y), spot);
            c2d.save();
            c2d.translate(cx + spot.x * scale, cy + spot.y * scale);
            c2d.scale(scale, scale);
            c2d.rotate(spot.a);
            c2d.lineWidth = (1.5 * ctx.dpr) / scale;
            c2d.strokeStyle = '#7fb0ff';
            c2d.setLineDash([4, 3]);
            c2d.stroke(path);
            c2d.restore();
          }
        }
        c2d.translate(x, y);
        c2d.scale(scale, scale);
        c2d.fillStyle = problem ? 'rgba(255, 111, 133, 0.28)' : 'rgba(127, 176, 255, 0.28)';
        c2d.fill(path, 'evenodd');
        c2d.lineWidth = (EDGE_WIDTH * ctx.dpr) / scale;
        c2d.strokeStyle = problem ? '#ff6f85' : '#cfe0ff';
        c2d.stroke(path);
      } else {
        if (carry.ink && !onBench(x)) says = hoverLine ? 'Colour this line' : 'Use this ink';
        c2d.translate(x, y);
        c2d.scale(unit * 1.4, unit * 1.4);
        c2d.textAlign = 'center';
        c2d.textBaseline = 'middle';
        carry.paint?.(c2d);
      }
      c2d.restore();
      c2d.font = `600 ${(13 * unit).toFixed(1)}px system-ui, sans-serif`;
      c2d.textAlign = 'center';
      c2d.textBaseline = 'middle';
      c2d.fillStyle = '#e4ecfa';
      c2d.fillText(says, cx, topEdge + 8 * unit);
    };

    const render = (): void => {
      paintBench();
      inkSheet();
      c2d.globalAlpha = 1;
      c2d.fillStyle = BACKGROUND;
      c2d.fillRect(0, 0, ctx.width, ctx.height);
      // While the view is changing size, the sheets are stretched to match.
      const grow = scale / sheetScale;
      const x = cx - cx * grow;
      const y = cy - cy * grow;
      const w = ctx.width * grow;
      const h = ctx.height * grow;
      c2d.globalAlpha = chosen ? REST_OF_SHEET : 1;
      c2d.drawImage(sheet, x, y, w, h);
      c2d.globalAlpha = 1;
      if (chosen || hoverLine) c2d.drawImage(marksSheet, x, y, w, h);
      c2d.drawImage(benchSheet, 0, 0);
      drawGears();
      drawCarry();
    };

    /** The drawing alone: every line that is not hidden, without the gears or the bench. */
    const picture = (): HTMLCanvasElement | null => {
      const drawn = lines.filter((line) => !line.hidden && !isBlank(line));
      if (drawn.length === 0) return null;
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = PICTURE_SIZE;
      const g = canvas.getContext('2d');
      if (!g) throw new Error('This browser would not give the toy a canvas for the picture.');
      if (!params.bool('seeThrough')) {
        g.fillStyle = BACKGROUND;
        g.fillRect(0, 0, PICTURE_SIZE, PICTURE_SIZE);
      }
      const size = (PICTURE_SIZE * PICTURE_FILL) / 2 / Math.max(...drawn.map((l) => l.figure.far));
      g.setTransform(size, 0, 0, size, PICTURE_SIZE / 2, PICTURE_SIZE / 2);
      g.lineCap = 'round';
      g.lineJoin = 'round';
      for (const line of drawn) {
        const width = (WIDTHS[line.width] * PICTURE_PEN) / size;
        trace(g, line, line.from, line.to, INKS[line.ink], width);
      }
      return canvas;
    };

    const instance: ToyInstance = { update, render, resize: layout, picture };
    return instance;
  },
});
