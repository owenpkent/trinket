import { damp, smoothstep, type Pointer, type Rng } from '@sdk';
import { ramp, type Look, type Sheet, type View } from './sheet';

/*
 * A Penrose tiling on a plane that the hand slides about.
 *
 * It is made by deflation: ten Robinson triangles stand round the middle, and
 * each cut replaces every triangle with two or three smaller ones, each edge
 * PHI times shorter. The first wheel is so big that the cuts leave tiles about
 * one world unit across, and whatever falls outside the canvas is dropped at
 * every cut, so the cost follows what is seen and not the size of the plane.
 * The wheel of the mouse asks for one cut more or one less, which splits every
 * tile where it lies or joins them back.
 *
 * A whole tile is two triangles that mirror each other across their shared B to
 * C edge. That edge is never outlined, and it is what both halves are coloured
 * and lit by, so that they always look like one piece.
 */

export type PenroseKind = 'kites' | 'rhombs';

/** Triangles in typed arrays: no objects, so cutting them allocates nothing. */
export interface Triangles {
  count: number;
  /** 0 or 1: which of the two triangles. */
  readonly type: Uint8Array;
  /** Six numbers each: ax, ay, bx, by, cx, cy. */
  readonly at: Float64Array;
}

type Box = readonly [number, number, number, number];

const PHI = (1 + Math.sqrt(5)) / 2;
// Cuts at level 0, which leaves a long edge one world unit long.
const DEPTH0 = 24;
// How many cuts fewer and more than that the wheel can ask for.
const LEVEL_MIN = -3;
const LEVEL_MAX = 3;
// Room in each list of triangles.
const MOST = 30000;
// World units built beyond the canvas, so that a gliding plane shows no bare edge.
const MARGIN = 2;
// How far from the middle the view may go, well inside the root wheel.
const REACH = PHI ** DEPTH0 / 4;
// Where the view starts, so the ten-fold middle is seen but not dead centre.
const START_X = 0.8;
const START_Y = 0.5;
// How far from the middle New pattern may jump, in world units.
const JUMP = 400;
// Speed of the drift before the first touch, in world units per second.
const DRIFT = 0.12;
// Direction the picture drifts, in radians below the horizontal.
const DRIFT_ANGLE = Math.PI / 9;
// How quickly the drag speed follows the hand (one over 60 ms).
const DRAG_RATE = 1 / 0.06;
// How quickly a thrown plane slows down.
const GLIDE_RATE = 2.2;
// A glide slower than this, in world units per second, has stopped.
const GLIDE_STOP = 0.01;
// Seconds for one picture to fade into the next.
const FADE = 0.35;
// Reach of the light round the pointer, in world units.
const GLOW = 2.2;
// How quickly that light comes and goes.
const GLOW_RATE = 8;
// Steps from a tile colour to white, both ends included.
const SHADES = 9;
// The brightest step used, about half way to white.
const LIT = 4;
// Fill groups: four tile colours, each at every brightness used.
const GROUPS = 4 * (LIT + 1);

export function createTriangles(most: number): Triangles {
  return { count: 0, type: new Uint8Array(most), at: new Float64Array(most * 6) };
}

/** Put one triangle on the list, unless the box misses it. False if there is no room. */
function add(
  into: Triangles,
  type: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  box?: Box,
): boolean {
  if (
    box &&
    (Math.max(ax, bx, cx) < box[0] ||
      Math.max(ay, by, cy) < box[1] ||
      Math.min(ax, bx, cx) > box[2] ||
      Math.min(ay, by, cy) > box[3])
  ) {
    return true;
  }
  const n = into.count;
  if (n >= into.type.length) return false;
  const at = into.at;
  const o = n * 6;
  into.type[n] = type;
  at[o] = ax;
  at[o + 1] = ay;
  at[o + 2] = bx;
  at[o + 3] = by;
  at[o + 4] = cx;
  at[o + 5] = cy;
  into.count = n + 1;
  return true;
}

/** The ten triangles round the middle that everything is cut from, with their rim at `radius`. */
export function wheel(kind: PenroseKind, radius: number, into: Triangles): void {
  into.count = 0;
  for (let i = 0; i < 10; i++) {
    const first = ((2 * i - 1) * Math.PI) / 10;
    const second = ((2 * i + 1) * Math.PI) / 10;
    // Every other one is mirrored, so that neighbours agree along their spoke.
    const b = i % 2 === 0 ? second : first;
    const c = i % 2 === 0 ? first : second;
    const bx = radius * Math.cos(b);
    const by = radius * Math.sin(b);
    const cx = radius * Math.cos(c);
    const cy = radius * Math.sin(c);
    if (kind === 'rhombs') add(into, 0, 0, 0, bx, by, cx, cy);
    else add(into, 0, bx, by, 0, 0, cx, cy);
  }
}

/**
 * Cut every triangle of `from` once, into `into` (which is emptied first). With a
 * box (minX, minY, maxX, maxY), children whose bounding box misses it are dropped.
 * Stops quietly, returning false, if `into` is full.
 */
export function cut(kind: PenroseKind, from: Triangles, into: Triangles, box?: Box): boolean {
  into.count = 0;
  const at = from.at;
  for (let i = 0; i < from.count; i++) {
    const o = i * 6;
    const ax = at[o];
    const ay = at[o + 1];
    const bx = at[o + 2];
    const by = at[o + 3];
    const cx = at[o + 4];
    const cy = at[o + 5];
    let room: boolean;
    if (kind === 'rhombs') {
      if (from.type[i] === 0) {
        const px = ax + (bx - ax) / PHI;
        const py = ay + (by - ay) / PHI;
        room =
          add(into, 0, cx, cy, px, py, bx, by, box) && add(into, 1, px, py, cx, cy, ax, ay, box);
      } else {
        const qx = bx + (ax - bx) / PHI;
        const qy = by + (ay - by) / PHI;
        const rx = bx + (cx - bx) / PHI;
        const ry = by + (cy - by) / PHI;
        room =
          add(into, 1, rx, ry, cx, cy, ax, ay, box) &&
          add(into, 1, qx, qy, rx, ry, bx, by, box) &&
          add(into, 0, rx, ry, qx, qy, ax, ay, box);
      }
    } else if (from.type[i] === 0) {
      const qx = ax + (bx - ax) / PHI;
      const qy = ay + (by - ay) / PHI;
      const rx = bx + (cx - bx) / PHI;
      const ry = by + (cy - by) / PHI;
      room =
        add(into, 1, rx, ry, qx, qy, bx, by, box) &&
        add(into, 0, qx, qy, ax, ay, rx, ry, box) &&
        add(into, 0, cx, cy, ax, ay, rx, ry, box);
    } else {
      const px = cx + (ax - cx) / PHI;
      const py = cy + (ay - cy) / PHI;
      room = add(into, 1, bx, by, px, py, ax, ay, box) && add(into, 0, px, py, cx, cy, bx, by, box);
    }
    if (!room) return false;
  }
  return true;
}

export function createPenrose(rng: Rng, kind: PenroseKind): Sheet {
  const radius = PHI ** DEPTH0;
  // Two lists to cut back and forth between, and one to hold the picture fading out.
  let shown = createTriangles(MOST);
  let spare = createTriangles(MOST);
  const old = createTriangles(MOST);
  const colours = new Uint8Array(MOST);
  const oldColours = new Uint8Array(MOST);
  const groups = new Uint8Array(MOST);
  const used = new Uint8Array(GROUPS);
  const box: [number, number, number, number] = [0, 0, 0, 0];

  let panX = START_X;
  let panY = START_Y;
  let level = 0;
  let vx = 0;
  let vy = 0;
  let dragging = false;
  let drifting = true;

  // What the list on show was built for. NaN makes the first build happen.
  let builtX = NaN;
  let builtY = NaN;
  let builtWidth = 0;
  let builtHeight = 0;
  let builtUnit = 0;
  let builtLevel = 0;
  // The most cuts that have fitted the list, for this level and this canvas.
  let fits = Infinity;

  let fading = 0;
  // After a jump the old picture stays where it was, or it would be out of sight.
  let jumped = false;
  let oldX = 0;
  let oldY = 0;

  let handX = 0;
  let handY = 0;
  let glow = 0;

  let seen: Look | null = null;
  let shades: string[] = [];

  function build(view: View): void {
    if (
      panX === builtX &&
      panY === builtY &&
      level === builtLevel &&
      view.width === builtWidth &&
      view.height === builtHeight &&
      view.unit === builtUnit
    ) {
      return;
    }
    const halfX = view.width / 2 / view.unit + MARGIN;
    const halfY = view.height / 2 / view.unit + MARGIN;
    box[0] = panX - halfX;
    box[1] = panY - halfY;
    box[2] = panX + halfX;
    box[3] = panY + halfY;

    // A limit holds while the plane slides, or tiles would split and join again
    // as their number went over and under it. Another canvas starts afresh.
    if (
      level !== builtLevel ||
      view.width !== builtWidth ||
      view.height !== builtHeight ||
      view.unit !== builtUnit
    ) {
      fits = Infinity;
    }
    const depth = Math.min(DEPTH0 + level, fits);
    wheel(kind, radius, shown);
    let made = 0;
    while (made < depth && cut(kind, shown, spare, box)) {
      const swap = shown;
      shown = spare;
      spare = swap;
      made++;
    }
    // A canvas with too many tiles for the list gets bigger tiles instead. The
    // level asked for is left alone, for a canvas that has room for it.
    if (made < depth) fits = made;

    const at = shown.at;
    for (let i = 0; i < shown.count; i++) {
      const o = i * 6;
      // Every B to C edge points an odd number of tenths of a half turn, so
      // the tenth comes off before rounding, or the rounding would be a toss.
      const angle = Math.atan2(at[o + 5] - at[o + 3], at[o + 4] - at[o + 2]);
      const k = Math.round((angle - Math.PI / 10) / (Math.PI / 5));
      colours[i] = shown.type[i] * 2 + (k & 1);
    }

    builtX = panX;
    builtY = panY;
    builtLevel = level;
    builtWidth = view.width;
    builtHeight = view.height;
    builtUnit = view.unit;
  }

  /** Keep the picture on show, to fade from. */
  function keep(jump: boolean): void {
    if (shown.count === 0) return;
    old.count = shown.count;
    old.at.set(shown.at);
    old.type.set(shown.type);
    oldColours.set(colours);
    oldX = builtX;
    oldY = builtY;
    jumped = jump;
    fading = FADE;
  }

  function paint(
    c: CanvasRenderingContext2D,
    view: View,
    look: Look,
    list: Triangles,
    colour: Uint8Array,
    viewX: number,
    viewY: number,
  ): void {
    const at = list.at;
    const unit = view.unit;
    const left = view.width / 2 - viewX * unit;
    const top = view.height / 2 - viewY * unit;

    used.fill(0);
    for (let i = 0; i < list.count; i++) {
      const o = i * 6;
      const dx = (at[o + 2] + at[o + 4]) / 2 - handX;
      const dy = (at[o + 3] + at[o + 5]) / 2 - handY;
      const squared = dx * dx + dy * dy;
      let step = 0;
      if (glow > 0 && squared < GLOW * GLOW) {
        step = Math.round(LIT * glow * (1 - smoothstep(0, GLOW, Math.sqrt(squared))));
      }
      const group = colour[i] * (LIT + 1) + step;
      groups[i] = group;
      used[group] = 1;
    }

    // One path to a colour. The stroke in the same colour hides the seam
    // between the two halves of a tile.
    //
    // Each triangle goes back to its first corner with a line, and closePath()
    // is never called. Chrome takes longer over every closePath() the longer the
    // path already is, so one for each of 30,000 triangles took a quarter of a
    // second a frame. The same triangles closed by a line took a few thousandths
    // of that, and fill and stroke the same ground.
    c.lineJoin = 'round';
    c.lineCap = 'round';
    c.lineWidth = 1;
    for (let group = 0; group < GROUPS; group++) {
      if (!used[group]) continue;
      const tile = Math.floor(group / (LIT + 1));
      const shade = shades[tile * SHADES + (group % (LIT + 1))];
      c.fillStyle = shade;
      c.strokeStyle = shade;
      c.beginPath();
      for (let i = 0; i < list.count; i++) {
        if (groups[i] !== group) continue;
        const o = i * 6;
        const ax = left + at[o] * unit;
        const ay = top + at[o + 1] * unit;
        c.moveTo(ax, ay);
        c.lineTo(left + at[o + 2] * unit, top + at[o + 3] * unit);
        c.lineTo(left + at[o + 4] * unit, top + at[o + 5] * unit);
        c.lineTo(ax, ay);
      }
      c.fill();
      c.stroke();
    }

    if (view.lines <= 0) return;
    c.strokeStyle = look.line;
    c.lineWidth = view.lines;
    c.beginPath();
    for (let i = 0; i < list.count; i++) {
      const o = i * 6;
      c.moveTo(left + at[o + 4] * unit, top + at[o + 5] * unit);
      c.lineTo(left + at[o] * unit, top + at[o + 1] * unit);
      c.lineTo(left + at[o + 2] * unit, top + at[o + 3] * unit);
    }
    c.stroke();
  }

  function update(dt: number, pointer: Pointer, view: View): void {
    fading = Math.max(0, fading - dt);
    const stroke = pointer.stroke;
    const held = stroke.active && stroke.primary;

    // A button already held when this sheet arrives counts as a fresh grab.
    if (pointer.pressed || (held && !dragging)) {
      dragging = true;
      drifting = false;
      vx = 0;
      vy = 0;
    }
    // The stroke is read before letting go: its last piece comes with the release.
    if (held) {
      const dx = (stroke.toX - stroke.fromX) / view.unit;
      const dy = (stroke.toY - stroke.fromY) / view.unit;
      panX -= dx;
      panY -= dy;
      vx = damp(vx, -dx / dt, DRAG_RATE, dt);
      vy = damp(vy, -dy / dt, DRAG_RATE, dt);
    }
    if (dragging && !pointer.primary) dragging = false;

    if (!dragging) {
      panX += vx * dt;
      panY += vy * dt;
      vx = damp(vx, 0, GLIDE_RATE, dt);
      vy = damp(vy, 0, GLIDE_RATE, dt);
      if (Math.hypot(vx, vy) < GLIDE_STOP) {
        vx = 0;
        vy = 0;
      }
    }

    if (pointer.notches !== 0) {
      drifting = false;
      // Joining goes from the tiles on show, so that no notch is spent on splits
      // there was no room for.
      const from = pointer.notches > 0 ? Math.min(level, fits - DEPTH0) : level;
      const next = Math.min(LEVEL_MAX, Math.max(LEVEL_MIN, from - pointer.notches));
      if (next !== level) {
        keep(false);
        level = next;
      }
    }

    // The view moves against the picture, hence the minus.
    if (drifting) {
      panX -= Math.cos(DRIFT_ANGLE) * DRIFT * dt;
      panY -= Math.sin(DRIFT_ANGLE) * DRIFT * dt;
    }

    const far = Math.hypot(panX, panY);
    if (far > REACH) {
      panX *= REACH / far;
      panY *= REACH / far;
    }

    if (pointer.inside) {
      handX = panX + (pointer.x - view.width / 2) / view.unit;
      handY = panY + (pointer.y - view.height / 2) / view.unit;
    }
    glow = damp(glow, pointer.inside ? 1 : 0, GLOW_RATE, dt);

    build(view);
  }

  function draw(c: CanvasRenderingContext2D, view: View, look: Look): void {
    if (look !== seen) {
      seen = look;
      shades = look.rgb.flatMap((rgb) => ramp(rgb, [1, 1, 1], SHADES));
    }
    build(view);

    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = look.line;
    c.fillRect(0, 0, view.width, view.height);

    if (fading > 0) {
      paint(c, view, look, old, oldColours, jumped ? oldX : panX, jumped ? oldY : panY);
      c.globalAlpha = 1 - fading / FADE;
    }
    paint(c, view, look, shown, colours, panX, panY);
    c.globalAlpha = 1;
  }

  function fresh(): void {
    keep(true);
    const angle = rng.range(0, Math.PI * 2);
    // The square root spreads the landing places evenly over the disc.
    const far = Math.sqrt(rng.next()) * JUMP;
    panX = Math.cos(angle) * far;
    panY = Math.sin(angle) * far;
    level = 0;
    fits = Infinity;
    vx = 0;
    vy = 0;
    dragging = false;
    drifting = true;
  }

  return { update, draw, fresh };
}
