import { TAU, damp, wrap, type Pointer, type Rng } from '@sdk';
import { canvasX, canvasY, ramp, sheetX, sheetY, type Look, type Sheet, type View } from './sheet';

/*
 * A Truchet tiling: square tiles that each sit at a quarter turn. Sweeping the
 * pointer over them turns them, and their marks join up across the plane.
 *
 * Cell i, j covers i to i + 1 and j to j + 1 in cell units, and cell units are
 * CELL sheet units. The state is an N by N grid read with wrap, so the plane has
 * no edge. A tile has the quarter it is heading for and the angle it is drawn
 * at, and only the tiles where those differ are stepped.
 */

export type FlipStyle = 'arcs' | 'corners';

export interface FlipSheet extends Sheet {
  /** The quarter turn (0..3) that cell i, j is at or on its way to. For the tests. */
  quarter(i: number, j: number): number;
}

/** The side of a cell in sheet units. */
const CELL = 0.55;
/** Cells along each side of the stored grid. */
const N = 256;
/** How fast a tile closes on its quarter, per second. */
const EASE_RATE = 14;
/** A tile this close to its quarter, in quarter turns, is there. */
const SNAP = 0.002;
/** A move over more cells than this in one tick is a jump, not a sweep. */
const MAX_SWEEP = 64;
/** How far a click's ripple runs, in cells. */
const RIPPLE_REACH = 7;
/** Seconds a ripple takes to cross one cell. */
const RIPPLE_DELAY = 0.045;
/** Ripples that can be running at once. */
const RIPPLES = 8;
/** How far from the middle a new pattern arrives as a wave, in cells. */
const WAVE_REACH = 40;
/** Seconds the wave of a new pattern takes to cross one cell. */
const WAVE_DELAY = 0.02;
/** Seconds between the single tiles that turn while nobody has touched the sheet. */
const IDLE_TURN_EVERY = 0.12;
/** How far from the middle those tiles are, in cells. */
const IDLE_TURN_REACH = 12;
/** Seconds between the ripples that run while nobody has touched the sheet. */
const IDLE_RIPPLE_EVERY = 3.5;
/** How far from the middle those ripples start, in cells. */
const IDLE_RIPPLE_REACH = 8;
/** Steps between the two colours of an arc tile. Odd, so halfway is one of them. */
const BLEND_STEPS = 17;

/** A ring running outward, turning each cell it reaches. */
interface Ripple {
  alive: boolean;
  /** The middle, in cell units. */
  x: number;
  y: number;
  age: number;
  /** The radius already dealt with. Below 0 so that the middle cell counts. */
  done: number;
}

/** Every cell a straight move enters after the one it starts in, in order. Coordinates are in cells. */
export function crossed(
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  each: (i: number, j: number) => void,
): void {
  let i = Math.floor(fromX);
  let j = Math.floor(fromY);
  const endI = Math.floor(toX);
  const endJ = Math.floor(toY);
  const stepI = Math.sign(endI - i);
  const stepJ = Math.sign(endJ - j);
  const dx = Math.abs(toX - fromX);
  const dy = Math.abs(toY - fromY);
  // How far along the move, 0..1, the next cell border of each direction is.
  let nextX = stepI === 0 ? Infinity : (stepI > 0 ? i + 1 - fromX : fromX - i) / dx;
  let nextY = stepJ === 0 ? Infinity : (stepJ > 0 ? j + 1 - fromY : fromY - j) / dy;
  // Counting the borders, and not comparing floats at the far end, means
  // rounding can never make the walk overshoot or run on.
  for (let left = Math.abs(endI - i) + Math.abs(endJ - j); left > 0; left--) {
    if (j === endJ || (i !== endI && nextX <= nextY)) {
      i += stepI;
      nextX += 1 / dx;
    } else {
      j += stepJ;
      nextY += 1 / dy;
    }
    each(i, j);
  }
}

const cellOf = (i: number, j: number): number => wrap(j, N) * N + wrap(i, N);
/** The cell a place on the sheet is in, along either axis. */
const cellAt = (sheet: number): number => Math.floor(sheet / CELL);

export function createFlip(rng: Rng, style: FlipStyle): FlipSheet {
  // Quarter turns each cell is heading for. Never wrapped, so that easing goes
  // the way the tile was turned.
  const turn = new Int32Array(N * N);
  /** The angle drawn, in quarter turns. */
  const shown = new Float32Array(N * N);
  const moving = new Uint8Array(N * N);
  const movers = new Int32Array(N * N);
  let moverCount = 0;

  const makeRipple = (): Ripple => ({ alive: false, x: 0, y: 0, age: 0, done: -1 });
  const ripples = Array.from({ length: RIPPLES }, makeRipple);
  const wave = makeRipple();

  let idle = true;
  let idleTurnClock = IDLE_TURN_EVERY;
  let idleRippleClock = IDLE_RIPPLE_EVERY;
  let wasSecondary = false;
  let wasInside = true;

  let seen: Look | null = null;
  let blend: string[] = [];

  for (let c = 0; c < N * N; c++) {
    turn[c] = rng.int(0, 4);
    shown[c] = turn[c];
  }

  const rotate = (i: number, j: number, by: number): void => {
    const c = cellOf(i, j);
    turn[c] += by;
    if (!moving[c]) {
      moving[c] = 1;
      movers[moverCount++] = c;
    }
  };

  const byHand = (i: number, j: number, by: number): void => {
    idle = false;
    rotate(i, j, by);
  };
  // Made once, so that a sweep allocates nothing.
  const forward = (i: number, j: number): void => byHand(i, j, 1);
  const back = (i: number, j: number): void => byHand(i, j, -1);

  const sweep = (
    view: View,
    fromX: number,
    fromY: number,
    toX: number,
    toY: number,
    each: (i: number, j: number) => void,
  ): void => {
    const ax = sheetX(view, fromX) / CELL;
    const ay = sheetY(view, fromY) / CELL;
    const bx = sheetX(view, toX) / CELL;
    const by = sheetY(view, toY) / CELL;
    const count =
      Math.abs(Math.floor(bx) - Math.floor(ax)) + Math.abs(Math.floor(by) - Math.floor(ay));
    if (count > MAX_SWEEP) each(Math.floor(bx), Math.floor(by));
    else crossed(ax, ay, bx, by, each);
  };

  /** Turn the cells between the ripple's last radius and its new one. */
  const stepRipple = (r: Ripple, dt: number, reach: number, delay: number): void => {
    r.age += dt;
    const radius = Math.min(r.age / delay, reach);
    const top = Math.floor(r.y - radius) - 1;
    const bottom = Math.floor(r.y + radius) + 1;
    const left = Math.floor(r.x - radius) - 1;
    const right = Math.floor(r.x + radius) + 1;
    for (let j = top; j <= bottom; j++) {
      for (let i = left; i <= right; i++) {
        const d = Math.hypot(i + 0.5 - r.x, j + 0.5 - r.y);
        if (d > r.done && d <= radius) rotate(i, j, r === wave ? rng.int(0, 4) : 1);
      }
    }
    r.done = radius;
    if (radius >= reach) r.alive = false;
  };

  const restart = (r: Ripple, x: number, y: number): void => {
    r.alive = true;
    r.x = x;
    r.y = y;
    r.age = 0;
    r.done = -1;
  };

  const startRipple = (i: number, j: number): void => {
    let slot = ripples[0];
    for (const r of ripples) {
      if (!r.alive) {
        slot = r;
        break;
      }
      if (r.age > slot.age) slot = r;
    }
    // A full pool finishes its oldest ring at once, so no tile is left out of it.
    if (slot.alive) stepRipple(slot, RIPPLE_REACH * RIPPLE_DELAY, RIPPLE_REACH, RIPPLE_DELAY);
    restart(slot, i + 0.5, j + 0.5);
  };

  const hand = (pointer: Pointer, view: View): void => {
    const { stroke } = pointer;

    if (pointer.pressed) {
      idle = false;
      startRipple(cellAt(sheetX(view, pointer.pressX)), cellAt(sheetY(view, pointer.pressY)));
    }
    if (pointer.secondary && !wasSecondary) {
      const x = stroke.active ? stroke.fromX : pointer.x;
      const y = stroke.active ? stroke.fromY : pointer.y;
      byHand(cellAt(sheetX(view, x)), cellAt(sheetY(view, y)), -1);
    }
    wasSecondary = pointer.secondary;

    if (stroke.active) {
      // The release tick still has a stroke though no button is down.
      const each = stroke.secondary && !stroke.primary ? back : forward;
      sweep(view, stroke.fromX, stroke.fromY, stroke.toX, stroke.toY, each);
    } else if (!pointer.down && pointer.inside && wasInside) {
      // Not on the tick it comes back: px is where it left, and the line from
      // there runs over tiles the hand never touched.
      sweep(view, pointer.px, pointer.py, pointer.x, pointer.y, forward);
    }
    wasInside = pointer.inside;

    if (pointer.inside && pointer.notches !== 0) {
      byHand(cellAt(sheetX(view, pointer.x)), cellAt(sheetY(view, pointer.y)), pointer.notches);
    }
  };

  /** A random cell within `reach` of the middle, handed to `each`. */
  const nearMiddle = (reach: number, each: (i: number, j: number) => void): void => {
    const radius = Math.sqrt(rng.next()) * reach;
    const angle = rng.next() * TAU;
    each(Math.floor(radius * Math.cos(angle)), Math.floor(radius * Math.sin(angle)));
  };
  const idleTurn = (i: number, j: number): void => rotate(i, j, 1);

  return {
    quarter: (i, j) => wrap(turn[cellOf(i, j)], 4),

    update(dt, pointer, view) {
      hand(pointer, view);

      if (idle) {
        idleTurnClock += dt;
        if (idleTurnClock >= IDLE_TURN_EVERY) {
          idleTurnClock = 0;
          nearMiddle(IDLE_TURN_REACH, idleTurn);
        }
        idleRippleClock += dt;
        if (idleRippleClock >= IDLE_RIPPLE_EVERY) {
          idleRippleClock = 0;
          nearMiddle(IDLE_RIPPLE_REACH, startRipple);
        }
      }

      for (const r of ripples) if (r.alive) stepRipple(r, dt, RIPPLE_REACH, RIPPLE_DELAY);
      if (wave.alive) stepRipple(wave, dt, WAVE_REACH, WAVE_DELAY);

      let kept = 0;
      for (let k = 0; k < moverCount; k++) {
        const c = movers[k];
        const next = damp(shown[c], turn[c], EASE_RATE, dt);
        if (Math.abs(turn[c] - next) < SNAP) {
          shown[c] = turn[c];
          moving[c] = 0;
        } else {
          shown[c] = next;
          movers[kept++] = c;
        }
      }
      moverCount = kept;
    },

    draw(c, view, look) {
      if (look !== seen) {
        seen = look;
        blend = ramp(look.rgb[0], look.rgb[2], BLEND_STEPS);
      }
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.fillStyle = look.line;
      c.fillRect(0, 0, view.width, view.height);

      const s = view.unit * CELL;
      const h = s / 2;
      const lined = view.lines > 0;
      c.strokeStyle = look.line;
      c.lineWidth = view.lines;
      // Round ends, so that an arc runs on into the one on the next tile with no nick.
      c.lineCap = 'round';

      const left = Math.floor(sheetX(view, 0) / CELL) - 1;
      const right = Math.floor(sheetX(view, view.width) / CELL) + 1;
      const top = Math.floor(sheetY(view, 0) / CELL) - 1;
      const bottom = Math.floor(sheetY(view, view.height) / CELL) + 1;

      // Tiles at rest first, each on whole pixels: two fills that meet between
      // pixels leave a hair of the other colour along every side of every tile.
      for (let j = top; j <= bottom; j++) {
        const y0 = Math.round(canvasY(view, j * CELL));
        const y1 = Math.round(canvasY(view, (j + 1) * CELL));
        for (let i = left; i <= right; i++) {
          const cell = cellOf(i, j);
          if (moving[cell]) continue;
          const x0 = Math.round(canvasX(view, i * CELL));
          const x1 = Math.round(canvasX(view, (i + 1) * CELL));
          const quarter = wrap(turn[cell], 4);
          const odd = (i + j) & 1;

          if (style === 'corners') {
            c.fillStyle = look.tiles[odd];
            c.fillRect(x0, y0, x1 - x0, y1 - y0);
            c.fillStyle = look.tiles[2 + odd];
            // The triangle has three of the four corners, and each quarter turn
            // leaves out the next one round.
            c.beginPath();
            if (quarter !== 2) c.moveTo(x0, y0);
            else c.moveTo(x1, y0);
            if (quarter !== 3 && quarter !== 2) c.lineTo(x1, y0);
            if (quarter !== 0) c.lineTo(x1, y1);
            if (quarter !== 1) c.lineTo(x0, y1);
            c.closePath();
            c.fill();
            if (lined) {
              c.beginPath();
              if (quarter & 1) {
                c.moveTo(x0, y0);
                c.lineTo(x1, y1);
              } else {
                c.moveTo(x1, y0);
                c.lineTo(x0, y1);
              }
              c.stroke();
            }
            continue;
          }

          // Each grid corner owns the region round it, coloured by the parity
          // of i + j. At an even quarter the arcs are centred on corners i, j
          // and i + 1, j + 1, whose parity is that of i + j. A quarter turn
          // moves them to the other diagonal, whose parity is the opposite.
          // So the discs have the parity of i + j + quarter, and the square
          // the other.
          const disc = (odd + quarter) & 1 ? 0 : BLEND_STEPS - 1;
          c.fillStyle = blend[disc];
          c.fillRect(x0, y0, x1 - x0, y1 - y0);
          c.fillStyle = blend[BLEND_STEPS - 1 - disc];
          const ax = quarter & 1 ? x1 : x0;
          const bx = quarter & 1 ? x0 : x1;
          // From the top corner the disc opens downward, to the left or the right.
          const from = quarter & 1 ? Math.PI / 2 : 0;
          c.beginPath();
          c.moveTo(ax, y0);
          c.arc(ax, y0, h, from, from + Math.PI / 2);
          c.closePath();
          c.moveTo(bx, y1);
          c.arc(bx, y1, h, from + Math.PI, from + Math.PI * 1.5);
          c.closePath();
          c.fill();
          if (lined) {
            c.beginPath();
            c.arc(ax, y0, h, from, from + Math.PI / 2);
            c.moveTo(bx + h * Math.cos(from + Math.PI), y1 + h * Math.sin(from + Math.PI));
            c.arc(bx, y1, h, from + Math.PI, from + Math.PI * 1.5);
            c.stroke();
          }
        }
      }

      // Then the tiles that are turning, as loose pieces over the rest, so that
      // their corners pass over their neighbours and the gap behind them shows.
      for (let k = 0; k < moverCount; k++) {
        const cell = movers[k];
        // The grid is read with wrap, so a cell can be on the canvas more than
        // once when the canvas is wider than the grid.
        const ci = cell % N;
        const cj = (cell - ci) / N;
        for (let j = top + wrap(cj - top, N); j <= bottom; j += N) {
          for (let i = left + wrap(ci - left, N); i <= right; i += N) {
            const angle = (shown[cell] * Math.PI) / 2;
            const cos = Math.cos(angle);
            const sin = Math.sin(angle);
            c.setTransform(
              cos,
              sin,
              -sin,
              cos,
              canvasX(view, (i + 0.5) * CELL),
              canvasY(view, (j + 0.5) * CELL),
            );
            const odd = (i + j) & 1;

            if (style === 'corners') {
              c.fillStyle = look.tiles[odd];
              c.fillRect(-h, -h, s, s);
              c.fillStyle = look.tiles[2 + odd];
              c.beginPath();
              c.moveTo(-h, -h);
              c.lineTo(h, -h);
              c.lineTo(-h, h);
              c.closePath();
              c.fill();
              if (lined) {
                c.beginPath();
                c.moveTo(h, -h);
                c.lineTo(-h, h);
                c.stroke();
              }
              continue;
            }

            // Between quarters the two colours cross over, since a tile that has
            // turned a quarter has its arcs on corners of the other colour.
            // Halfway round it is one flat colour.
            const whole = Math.floor(shown[cell]);
            const t = Math.round((shown[cell] - whole) * (BLEND_STEPS - 1));
            const disc = (odd + whole) & 1 ? t : BLEND_STEPS - 1 - t;
            c.fillStyle = blend[disc];
            c.fillRect(-h, -h, s, s);
            c.fillStyle = blend[BLEND_STEPS - 1 - disc];
            c.beginPath();
            c.moveTo(-h, -h);
            c.arc(-h, -h, h, 0, Math.PI / 2);
            c.closePath();
            c.moveTo(h, h);
            c.arc(h, h, h, Math.PI, Math.PI * 1.5);
            c.closePath();
            c.fill();
            if (lined) {
              c.beginPath();
              c.arc(-h, -h, h, 0, Math.PI / 2);
              c.moveTo(0, h);
              c.arc(h, h, h, Math.PI, Math.PI * 1.5);
              c.stroke();
            }
          }
        }
      }
      c.setTransform(1, 0, 0, 1, 0, 0);
    },

    fresh() {
      for (const r of ripples) r.alive = false;
      // Beyond the wave nothing is in sight, so it changes at once.
      for (let j = -N / 2; j < N / 2; j++) {
        for (let i = -N / 2; i < N / 2; i++) {
          if (Math.hypot(i + 0.5, j + 0.5) <= WAVE_REACH) continue;
          const c = cellOf(i, j);
          turn[c] = rng.int(0, 4);
          shown[c] = turn[c];
        }
      }
      restart(wave, 0, 0);
      idle = true;
      idleTurnClock = 0;
      idleRippleClock = 0;
    },
  };
}
