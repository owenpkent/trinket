import {
  SAVE_CORNER,
  TAU,
  clamp,
  copyCanvas,
  damp,
  defineToy,
  lerp,
  clickOver,
  createDetent,
  knobClick,
  type ToyInstance,
} from '@sdk';

/** Sand colours: the flat colour, as 0..255 channels. Same six as the Sand Table. */
const SANDS: Record<string, readonly [number, number, number]> = {
  pale: [238, 223, 192],
  golden: [219, 176, 104],
  rose: [229, 184, 172],
  white: [244, 240, 232],
  slate: [160, 167, 176],
  charcoal: [84, 86, 94],
};

const ACCENT = '#d9a648';
const MAX_GLASSES = 5;

/** Heights as a fraction of the tallest glass, in left to right order. */
const SCALES = [0.78, 1, 0.58, 0.88, 0.68];
/** How much of its sand each glass still holds in the top bulb when the toy opens. */
const SPLITS = [0.55, 0.3, 0.85, 0.7, 0.2];
/** The choices on the Time dial, in seconds: a full upper bulb empties in this long. */
const TIMES: readonly number[] = [30, 60, 120, 180, 300, 600, 900, 1200, 1800, 3600];
const DEFAULT_TIME = 1;
/** Seconds an emptied glass waits, with its last grain landed, before it turns itself. */
const PAUSE = 1.5;
/**
 * The height, in device pixels, of the tallest glass in the 1100 by 720 window
 * the grain grids are sized for. A glass's rows and columns come from its own
 * scale and this alone, never from the window or the pixel ratio, so a resize
 * cannot change a grid, lose a grain or reseed. The renderer samples the grain
 * field bilinearly at device resolution, so a fixed grid drawn larger stays smooth.
 */
const GRID_TALL = 475;
/** Steps the opening pass may run to relax the hand-built piles. */
const SETTLE_STEPS = 30;

/** Cellular-automaton steps per second. The neck's credit, not this, sets the pace. */
const BASE_RATE = 150;
/** Most steps one tick may run, so a slow frame cannot snowball. */
const MAX_STEPS = 40;
/** Fraction of one bulb's cells that the sand fills, so a bulb is never brim full. */
const FILL = 0.62;

/** The 8 gravity directions in a glass's own frame, y down. Neighbours are the alternates. */
const DX = [1, 1, 0, -1, -1, -1, 0, 1];
const DY = [0, 1, 1, 1, 0, -1, -1, -1];
const EIGHTH = Math.PI / 4;

/* Glass proportions, as fractions of the cap radius R. */
const BODY = 0.74;
/** The strip at the top kept clear for the shell's bar, in CSS pixels. */
const TOOLBAR = 60;
/** Below this height, in CSS pixels, there is no room for the controls under the glasses. */
const LOW = 260;
const CAP_THICK = 0.14;
const CAP_RY = 0.09;
const PILLAR_X = 0.86;
const PILLAR_W = 0.06;
const SHOULDER = 0.14;
const BULGE = 0.9;

/** Seconds a flip takes, and how far the settle overshoots (easeOutBack's c1). */
const FLIP_SECONDS = 0.7;
const OVERSHOOT = 0.75;
/** A glass that turns itself is slower and heavier, and settles with a small overshoot. */
const SLOW_FLIP = 1.6;
const SLOW_OVERSHOOT = 0.03;
const NUDGE = (15 * Math.PI) / 180;
const NUDGE_HOLD = 1.3;
const SPRING_K = 144;
const SPRING_C = 19;
/** A press that moves further than this, in CSS pixels, is a drag and not a click. */
const DRAG_PX = 8;

/*
 * The sand is lit like the Sand Table's: a lamp to the upper left and a little
 * in front, a cool ambient, and per-pixel grain. The mass is a smoothed field
 * of the grains, so its edges are curves and not steps, and it is shaded as
 * the inside of a round bulb, so it is lit on the left and falls dark toward
 * the walls.
 */
const LIGHT_X = -0.55;
const LIGHT_Y = -0.62;
const LIGHT_Z = 0.56;
const AMBIENT = 0.36;
const DIFFUSE = 0.84;
/** How strongly the top of a pile catches the light, against the round of the bulb. */
const EDGE_TILT = 0.95;
/** Density at which the smoothed sand turns from air to sand, with a soft edge. */
const EDGE_LO = 0.14;
const EDGE_HI = 0.44;
/** A grain this alone falls as a round grain of its own, not part of the mass. */
const LONE = 0.22;
/** Share of pixels that glint, and how bright. */
const GLINTS = 0.01;
const GLINT_GAIN = 0.9;
/** Pixels over which sand darkens where it meets the glass wall. */
const CONTACT = 3;
/** Seconds over which the drawn sand density follows the grains, so edges glide. */
const RELAX = 0.1;

/*
 * The falling stream is drawn from a small pool of display grains, fed by the
 * grains that cross the neck, and not from the automaton's own falling cells.
 */
const POOL = 160;
const POOL_STRIDE = 7;
const MAX_BOUNCE = 24;
/** Wide columns about the middle that the automaton's stream cells are hidden in. */
const STREAM_COLS = 2;
const TWINKLES = 5;
const TWINKLE_STRIDE = 4;

/** The Time dial and the Run switch. The dial turns through 270 degrees. */
const DIAL_START = 0.75 * Math.PI;
const DIAL_SWEEP = 1.5 * Math.PI;
/** CSS pixels of upward drag that turn the dial from one end to the other. */
const DIAL_DRAG = 180;
/** Seconds the Run lever takes to throw. */
const THROW = 0.3;

interface Glass {
  /* Layout, in device pixels. */
  x: number;
  baseY: number;
  hs: number;
  r: number;
  /** Height of the grain area in device pixels, and the pixels one cell covers. */
  hi: number;
  cellX: number;
  cellY: number;
  w: number;
  h: number;
  neckRow: number;
  /* Grain grid in the glass's own frame. 0 is empty, 1..8 is a grain's tint. */
  cells: Uint8Array;
  mask: Uint8Array;
  rows: Uint16Array;
  /** The step on which a cell was last vacated, so it cannot be refilled that same step. */
  lock: Uint16Array;
  stamp: number;
  image: ImageData;
  pixels: Uint32Array;
  /** Each cell's share of grains among its glass neighbours, smoothed over 3x3. */
  dens: Float32Array;
  /** The slope of that field at each cell, for the light. */
  slopeX: Float32Array;
  slopeY: Float32Array;
  /** Per-pixel grain: 0..254 is tone, 255 a glint. Fixed to the glass. */
  tex: Uint8Array;
  /** Half the inside width of the glass on each pixel row. */
  halfPx: Float32Array;
  /** The sand buffer in device pixels, and its own size, whatever the grid is. */
  pw: number;
  ph: number;
  /** Cells moved since the last paint, as a box, so a paint redoes only that. */
  dx0: number;
  dx1: number;
  dy0: number;
  dy1: number;
  /** The angle the sand was last lit at; a turn relights all of it. */
  litAngle: number;
  sand: HTMLCanvasElement;
  sandCtx: CanvasRenderingContext2D;
  back: HTMLCanvasElement;
  front: HTMLCanvasElement;
  /* Simulation. */
  dir: number;
  acc: number;
  /** Grains the neck may still pass, earned at the pace the Time dial sets. */
  credit: number;
  /** Grains that crossed the neck since the last tick, for the display stream. */
  crossed: number;
  total: number;
  dirty: boolean;
  /** The smoothed density the light sees, and the raw density it follows. */
  raw: Float32Array;
  /** True when a tick has run since the last paint, so the density may relax. */
  fresh: boolean;
  /* The stream: 0 when the glass is turning, else the way down in its own frame. */
  streamS: number;
  /** Display grains: distance from the neck, speed, x, glint place, kind, size, vx. */
  ps: Float32Array;
  np: number;
  nb: number;
  /** Distance from the neck to where the stream lands, in pixels, smoothed. */
  landD: number;
  glow: number;
  /** Rows of the automaton's own stream that are not drawn, inclusive. */
  zy0: number;
  zy1: number;
  tw: Float32Array;
  /** 1 once the glass is upright and still, for effects that live in its frame. */
  calm: number;
  /* The glass's own state: 0 resting, 1 pouring, 2 empty and waiting to turn. */
  phase: number;
  seen: boolean;
  timer: number;
  slow: boolean;
  /** How strongly the running glass is picked out, in One at a time. */
  spot: number;
  /** The glass without its caps, and with them, as paths in its own frame. */
  bulb: Path2D;
  body: Path2D;
  /* Motion. */
  theta: number;
  omega: number;
  goal: number;
  tweenOn: boolean;
  tweenT: number;
  tweenDur: number;
  tweenFrom: number;
  nudge: number;
  nudgeT: number;
  delay: number;
  hover: number;
  cy: number;
  /* Hand. */
  dragging: boolean;
  refSet: boolean;
  refAng: number;
  refTheta: number;
  prevAng: number;
  unwrapped: number;
  dragTarget: number;
}

const context = (canvas: HTMLCanvasElement): CanvasRenderingContext2D => {
  const c = canvas.getContext('2d');
  if (!c) throw new Error('Hourglasses: could not create a 2D buffer.');
  return c;
};

const makeGlass = (): Glass => {
  const sand = document.createElement('canvas');
  const sandCtx = context(sand);
  return {
    x: 0,
    baseY: 0,
    hs: 1,
    r: 1,
    hi: 1,
    cellX: 1,
    cellY: 1,
    w: 1,
    h: 1,
    neckRow: 0,
    cells: new Uint8Array(0),
    mask: new Uint8Array(0),
    rows: new Uint16Array(0),
    lock: new Uint16Array(0),
    stamp: 0,
    image: sandCtx.createImageData(1, 1),
    pixels: new Uint32Array(1),
    dens: new Float32Array(0),
    slopeX: new Float32Array(0),
    slopeY: new Float32Array(0),
    tex: new Uint8Array(0),
    halfPx: new Float32Array(0),
    pw: 1,
    ph: 1,
    dx0: 0,
    dx1: -1,
    dy0: 0,
    dy1: -1,
    litAngle: NaN,
    sand,
    sandCtx,
    back: document.createElement('canvas'),
    front: document.createElement('canvas'),
    dir: 2,
    acc: 0,
    credit: 0,
    crossed: 0,
    total: 0,
    dirty: true,
    raw: new Float32Array(0),
    fresh: false,
    streamS: 0,
    ps: new Float32Array(POOL * POOL_STRIDE),
    np: 0,
    nb: 0,
    landD: -1,
    glow: 0,
    zy0: 0,
    zy1: -1,
    tw: new Float32Array(TWINKLES * TWINKLE_STRIDE),
    calm: 0,
    phase: 1,
    seen: true,
    timer: 0,
    slow: false,
    spot: 0,
    bulb: new Path2D(),
    body: new Path2D(),
    theta: 0,
    omega: 0,
    goal: 0,
    tweenOn: false,
    tweenT: 0,
    tweenDur: FLIP_SECONDS,
    tweenFrom: 0,
    nudge: 0,
    nudgeT: 0,
    delay: 0,
    hover: 0,
    cy: 0,
    dragging: false,
    refSet: false,
    refAng: 0,
    refTheta: 0,
    prevAng: 0,
    unwrapped: 0,
    dragTarget: 0,
  };
};

/** Half width of the glass at height t (0 top, 1 bottom), as a fraction of the widest. */
const profile = (t: number, neck: number): number => {
  const u = (t < 0.5 ? t : 1 - t) * 2;
  if (u < SHOULDER) {
    // The flat top is a little narrower than the bulb, with a rounded shoulder.
    const k = (SHOULDER - u) / SHOULDER;
    return 0.8 + 0.2 * Math.sqrt(1 - k * k);
  }
  const s = (u - SHOULDER) / (1 - SHOULDER);
  return neck + (1 - neck) * Math.pow(0.5 * (1 + Math.cos(s * Math.PI)), BULGE);
};

/** Pull the angle error back into one turn either side, so a drag never jumps. */
const turn = (a: number): number => a - TAU * Math.round(a / TAU);

/** Eased spin with a small overshoot: a slow start, then easeOutBack. */
const flipEase = (t: number): number => {
  const s = t * t * (3 - 2 * t) - 1;
  return 1 + (OVERSHOOT + 1) * s * s * s + OVERSHOOT * s * s;
};

/** The glass turning itself over: a long, even swing that overshoots a little and settles. */
const slowEase = (t: number): number => {
  const turnEnd = 0.8;
  if (t < turnEnd) {
    const x = t / turnEnd;
    return (1 + SLOW_OVERSHOOT) * x * x * x * (x * (6 * x - 15) + 10);
  }
  const x = (t - turnEnd) / (1 - turnEnd);
  return 1 + SLOW_OVERSHOOT * (1 - x * x * (3 - 2 * x));
};

export default defineToy({
  id: 'hourglasses',
  name: 'Hourglasses',
  blurb:
    'Brass hourglasses that turn themselves over: click one to flip it, drag it round, or set the time on the dial.',
  author: 'OK Studio',
  tags: ['2d', 'calm', 'sand'],
  accent: ACCENT,
  surface: '2d',
  tickRate: 60,
  panel: 'dials',
  controls: [
    {
      id: 'glasses',
      type: 'range',
      label: 'Glasses',
      min: 1,
      max: MAX_GLASSES,
      step: 1,
      default: 3,
    },
    {
      id: 'auto',
      type: 'toggle',
      label: 'Flip when empty',
      default: true,
      help: 'A glass that has run out waits a moment and turns itself over. With it off, a glass stays as it is until you turn it.',
    },
    {
      id: 'sand',
      type: 'select',
      label: 'Sand',
      default: 'golden',
      options: [
        { value: 'pale', label: 'Pale' },
        { value: 'golden', label: 'Golden' },
        { value: 'rose', label: 'Rose' },
        { value: 'white', label: 'White' },
        { value: 'slate', label: 'Slate' },
        { value: 'charcoal', label: 'Charcoal' },
      ],
    },
    { id: 'flip', type: 'action', label: 'Flip them all' },
  ],

  setup(ctx) {
    const { c2d, pointer, params } = ctx;

    const glasses: Glass[] = [];
    for (let i = 0; i < MAX_GLASSES; i++) glasses.push(makeGlass());
    const tableSprite = document.createElement('canvas');
    const tableCtx = context(tableSprite);
    const shadowSprite = document.createElement('canvas');
    const shadowCtx = context(shadowSprite);
    const lightSprite = document.createElement('canvas');
    const warmSprite = document.createElement('canvas');

    // A xorshift of our own: the automaton draws millions of numbers a second,
    // and a method call per grain is the one place that would show.
    let seed = ctx.rng.int(1, 0x7fffffff);
    const rnd = (): number => {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      return (seed >>> 0) / 4294967296;
    };

    let count = 0;
    let sandKey = '';
    let grainFill = '#dbb068';
    let held = -1;
    let startX = 0;
    let startY = 0;
    let tick = 1 / 60;
    let flipSide = false;
    // Grain colours: 8 tints of the sand, each a slightly different tone with a
    // touch of warm or cool, so the mass is not one flat colour. Index 0 is the
    // tint for the soft edge, where no one grain is nearest.
    const tintR = new Float32Array(9);
    const tintG = new Float32Array(9);
    const tintB = new Float32Array(9);

    const buildLut = (): void => {
      sandKey = params.str('sand');
      const base = SANDS[sandKey] ?? SANDS.golden;
      for (let k = 0; k <= 8; k++) {
        const tone = k === 0 ? 1 : 0.955 + 0.013 * (k - 1);
        const warm = k === 0 ? 0 : ((k % 3) - 1) * 3;
        tintR[k] = base[0] * tone + warm;
        tintG[k] = base[1] * tone;
        tintB[k] = base[2] * tone - warm;
      }
      for (const g of glasses) g.dirty = true;
      // The display grains: a touch lighter than the lit heap, as a grain in the lamp is.
      const lit = (v: number): number => Math.min(255, Math.round(v * 1.04 + 4));
      grainFill = `rgb(${lit(base[0])}, ${lit(base[1])}, ${lit(base[2])})`;
    };

    /* ---- the grain automaton ---- */

    /** One step: every grain tries to move one cell along gravity, then sideways-down. */
    const step = (g: Glass): void => {
      const { w, h, cells, mask, rows, lock } = g;
      const dx = DX[g.dir];
      const dy = DY[g.dir];
      // A vacancy may be filled only on the next step. Otherwise it runs up a
      // whole column in one go, the walls drain before the middle, and the pile
      // above the neck becomes a mound instead of a crater.
      if (++g.stamp > 60000) {
        lock.fill(0);
        g.stamp = 1;
      }
      const stamp = g.stamp;
      const alt1 = (g.dir + 1) & 7;
      const alt2 = (g.dir + 7) & 7;
      // Visit the downstream cells first, so a grain moves once per step and a
      // column of them falls together instead of waiting for the one below.
      const y0 = dy > 0 ? h - 1 : 0;
      const ys = dy > 0 ? -1 : 1;
      if (dx === 0) flipSide = !flipSide;
      const rtl = dx > 0 || (dx === 0 && flipSide);
      const xs = rtl ? -1 : 1;
      for (let n = 0, y = y0; n < h; n++, y += ys) {
        if (rows[y] === 0) continue;
        const row = y * w;
        for (let m = 0, x = rtl ? w - 1 : 0; m < w; m++, x += xs) {
          const i = row + x;
          const v = cells[i];
          if (v === 0) continue;
          // The neck passes one grain for each whole credit the Time dial has
          // earned: that is what turns a fast automaton into a slow, steady
          // trickle, and it keeps the pour on time whatever the glass's size.
          const neck = mask[i] === 2;
          if (neck && (g.credit < 1 || rnd() > 0.5 * g.credit)) continue;
          let tx = x + dx;
          let ty = y + dy;
          let j = ty * w + tx;
          if (
            tx >= 0 &&
            tx < w &&
            ty >= 0 &&
            ty < h &&
            cells[j] === 0 &&
            mask[j] !== 0 &&
            lock[j] !== stamp
          ) {
            cells[j] = v;
            cells[i] = 0;
            lock[i] = stamp;
            rows[y]--;
            rows[ty]++;
            if (neck && ty !== y) {
              g.credit--;
              g.crossed++;
            }
            if (x < g.dx0) g.dx0 = x;
            if (x > g.dx1) g.dx1 = x;
            if (y < g.dy0) g.dy0 = y;
            if (y > g.dy1) g.dy1 = y;
            if (tx < g.dx0) g.dx0 = tx;
            if (tx > g.dx1) g.dx1 = tx;
            if (ty < g.dy0) g.dy0 = ty;
            if (ty > g.dy1) g.dy1 = ty;
            continue;
          }
          const first = rnd() < 0.5 ? alt1 : alt2;
          const second = first === alt1 ? alt2 : alt1;
          for (let k = 0; k < 2; k++) {
            const d = k === 0 ? first : second;
            tx = x + DX[d];
            ty = y + DY[d];
            if (tx < 0 || tx >= w || ty < 0 || ty >= h) continue;
            j = ty * w + tx;
            if (cells[j] !== 0 || mask[j] === 0 || lock[j] === stamp) continue;
            cells[j] = v;
            cells[i] = 0;
            lock[i] = stamp;
            rows[y]--;
            rows[ty]++;
            if (neck && ty !== y) {
              g.credit--;
              g.crossed++;
            }
            if (x < g.dx0) g.dx0 = x;
            if (x > g.dx1) g.dx1 = x;
            if (y < g.dy0) g.dy0 = y;
            if (y > g.dy1) g.dy1 = y;
            if (tx < g.dx0) g.dx0 = tx;
            if (tx > g.dx1) g.dx1 = tx;
            if (ty < g.dy0) g.dy0 = ty;
            if (ty > g.dy1) g.dy1 = ty;
            break;
          }
        }
      }
    };

    /**
     * Build a glass part way through its pour, directly. The automaton leaves a
     * flat pile with a 45 degree crater above the neck, a 45 degree cone below,
     * and a thin stream between, so those are laid down by shape and then a few
     * steps relax them. Running the automaton from a full bulb to the wanted
     * split took over a second on a large window.
     */
    const seedSand = (g: Glass, split: number, amount = g.total): void => {
      const { w, h, cells, mask, rows } = g;
      const mid = (w - 1) / 2;
      cells.fill(0);
      rows.fill(0);
      g.lock.fill(0);
      g.stamp = 0;
      g.dir = 2;
      const nr = g.neckRow;
      const keep = Math.round(split * amount);

      // Count the grains in a pile whose surface in column x is at row `surf(x)`.
      let wanted = 0;
      const top = (sc: number, level: number, place: boolean): number => {
        let n = 0;
        for (let y = 0; y < nr; y++) {
          for (let x = 0; x < w; x++) {
            if (mask[y * w + x] === 0) continue;
            if (y < Math.max(level, sc - Math.abs(x - mid))) continue;
            n++;
            if (place) {
              cells[y * w + x] = 1 + Math.floor(rnd() * 8);
              rows[y]++;
            }
          }
        }
        return n;
      };
      // The flat level: the highest row of a full top bulb that holds `total`.
      let level = nr;
      for (let held = 0; level > 0 && held < g.total;) {
        level--;
        for (let x = 0; x < w; x++) if (mask[level * w + x] !== 0) held++;
      }
      // The crater: the shallowest cone that leaves no more than `keep`.
      let lo = level;
      let hi = nr + w;
      while (lo < hi) {
        const m = (lo + hi) >> 1;
        if (top(m, level, false) <= keep) hi = m;
        else lo = m + 1;
      }
      wanted += top(lo, level, true);

      // The cone below takes the rest, less a guess at what is in the stream.
      // Grains a step the neck passes at the default pace, as a share of a cell.
      const flux = Math.min(0.6, g.total / TIMES[DEFAULT_TIME] / BASE_RATE);
      const streamGuess = wanted > 0 ? Math.round(flux * (h - nr) * 0.5) : 0;
      const bottom = (sb: number, place: boolean): number => {
        let n = 0;
        for (let y = nr + 1; y < h; y++) {
          for (let x = 0; x < w; x++) {
            if (mask[y * w + x] === 0) continue;
            if (y < sb + Math.abs(x - mid)) continue;
            n++;
            if (place) {
              cells[y * w + x] = 1 + Math.floor(rnd() * 8);
              rows[y]++;
            }
          }
        }
        return n;
      };
      const need = Math.max(0, amount - wanted - streamGuess);
      lo = nr + 1;
      hi = h + w;
      while (lo < hi) {
        const m = (lo + hi) >> 1;
        if (bottom(m, false) <= need) hi = m;
        else lo = m + 1;
      }
      // The cone is the largest whole one that fits. What is left over starts
      // the next layer, so a pile laid again holds exactly the sand it held.
      let spare = need - bottom(lo, true);
      for (let y = h - 1; y > nr && spare > 0; y--) {
        for (let x = 0; x < w && spare > 0; x++) {
          const i = y * w + x;
          if (mask[i] === 0 || cells[i] !== 0 || y < lo - 1 + Math.abs(x - mid)) continue;
          cells[i] = 1 + Math.floor(rnd() * 8);
          rows[y]++;
          spare--;
        }
      }

      // The stream: grains falling down the middle column, from the neck to
      // the top of the cone, as thick as the neck lets them be.
      if (wanted > 0) {
        const x = (w - 1) / 2;
        for (let y = nr; y < h && cells[y * w + x] === 0; y++) {
          if (rnd() < flux) {
            cells[y * w + x] = 1 + Math.floor(rnd() * 8);
            rows[y]++;
          }
        }
      }
      g.credit = flux * SETTLE_STEPS;
      for (let k = 0; k < SETTLE_STEPS; k++) step(g);
      g.credit = 0;
      g.crossed = 0;
      g.dx0 = w;
      g.dx1 = -1;
      g.dy0 = h;
      g.dy1 = -1;
      g.dirty = true;
    };

    /* ---- painting the sprites ---- */

    /** Turned brass across a round part: a dark limb, a narrow hot highlight left of centre. */
    const brass = (c: CanvasRenderingContext2D, x0: number, x1: number): CanvasGradient => {
      const grad = c.createLinearGradient(x0, 0, x1, 0);
      grad.addColorStop(0, '#2e1f07');
      grad.addColorStop(0.08, '#7a5520');
      grad.addColorStop(0.22, '#d2a85a');
      grad.addColorStop(0.3, '#fbe9b4');
      grad.addColorStop(0.38, '#d9b063');
      grad.addColorStop(0.62, '#a77b30');
      grad.addColorStop(0.86, '#5e4013');
      grad.addColorStop(1, '#24170a');
      return grad;
    };

    /**
     * A cap seen from just above: a turned band with a curved lower edge, fine
     * lathe marks and an incised ring round it, and a top face with a lit rim
     * and concentric tool marks.
     */
    const paintCap = (
      c: CanvasRenderingContext2D,
      r: number,
      yEdge: number,
      face: number,
      hasFace: boolean,
    ): void => {
      const t = CAP_THICK * r;
      const ry = CAP_RY * r;
      const line = Math.max(1, ctx.dpr);
      c.beginPath();
      c.moveTo(-r, yEdge);
      c.lineTo(-r, yEdge + t);
      c.ellipse(0, yEdge + t, r, ry, 0, Math.PI, 0, true);
      c.lineTo(r, yEdge);
      c.closePath();
      c.fillStyle = brass(c, -r, r);
      c.fill();
      c.save();
      c.clip();
      // Lit from above: the upper edge catches the lamp, the lower one turns away.
      const shade = c.createLinearGradient(0, yEdge, 0, yEdge + t + ry);
      shade.addColorStop(0, 'rgba(255, 238, 196, 0.32)');
      shade.addColorStop(0.3, 'rgba(255, 238, 196, 0)');
      shade.addColorStop(0.7, 'rgba(20, 12, 2, 0.15)');
      shade.addColorStop(1, 'rgba(20, 12, 2, 0.6)');
      c.fillStyle = shade;
      c.fillRect(-r, yEdge, 2 * r, t + ry);
      // Lathe marks, curving round the band as the band curves round.
      c.lineWidth = Math.max(0.6, 0.5 * line);
      const marks = Math.max(4, Math.round(t / (1.6 * line)));
      for (let k = 0; k < marks; k++) {
        const y = yEdge + (t * (k + 0.5)) / marks;
        c.strokeStyle = k % 2 ? 'rgba(255, 236, 190, 0.1)' : 'rgba(30, 18, 4, 0.14)';
        c.beginPath();
        c.ellipse(0, y, r, ry, 0, 0.05, Math.PI - 0.05);
        c.stroke();
      }
      // An incised ring a third of the way down: a dark cut with a lit lip below.
      const cut = yEdge + t * 0.36;
      c.lineWidth = line;
      c.strokeStyle = 'rgba(24, 14, 3, 0.7)';
      c.beginPath();
      c.ellipse(0, cut, r, ry, 0, 0.02, Math.PI - 0.02);
      c.stroke();
      c.strokeStyle = 'rgba(255, 234, 186, 0.45)';
      c.beginPath();
      c.ellipse(0, cut + line, r, ry, 0, 0.02, Math.PI - 0.02);
      c.stroke();
      // The lamp's reflection: a soft hot spot on the left of the band.
      c.save();
      c.translate(-0.42 * r, yEdge + t * 0.55);
      c.scale(0.2 * r, t * 0.75);
      const spot = c.createRadialGradient(0, 0, 0, 0, 0, 1);
      spot.addColorStop(0, 'rgba(255, 248, 220, 0.6)');
      spot.addColorStop(1, 'rgba(255, 248, 220, 0)');
      c.fillStyle = spot;
      c.beginPath();
      c.arc(0, 0, 1, 0, TAU);
      c.fill();
      c.restore();
      c.restore();
      c.strokeStyle = 'rgba(30, 18, 4, 0.75)';
      c.lineWidth = line;
      c.beginPath();
      c.ellipse(0, yEdge + t, r - 0.5, ry, 0, 0, Math.PI);
      c.stroke();
      if (!hasFace) return;
      // The top face: a bright bevelled rim round a plate turned with fine rings.
      const f = c.createLinearGradient(-r, face - ry, r, face + ry);
      f.addColorStop(0, '#fff0c4');
      f.addColorStop(0.35, '#d9b063');
      f.addColorStop(0.75, '#8a6224');
      f.addColorStop(1, '#4a3210');
      c.fillStyle = f;
      c.beginPath();
      c.ellipse(0, face, r, ry, 0, 0, TAU);
      c.fill();
      const plate = c.createLinearGradient(-r, face - ry, r, face + ry);
      plate.addColorStop(0, '#b88a3e');
      plate.addColorStop(0.5, '#9a7130');
      plate.addColorStop(1, '#6e4e1c');
      c.fillStyle = plate;
      c.beginPath();
      c.ellipse(0, face + ry * 0.05, r * 0.86, ry * 0.78, 0, 0, TAU);
      c.fill();
      c.lineWidth = Math.max(0.6, 0.5 * line);
      let n = 0;
      for (let k = 0.82; k > 0.1; k -= 0.06) {
        c.strokeStyle = n++ % 2 ? 'rgba(255, 236, 190, 0.06)' : 'rgba(40, 24, 6, 0.08)';
        c.beginPath();
        c.ellipse(0, face + ry * 0.05, r * k, ry * 0.78 * (k / 0.86), 0, 0, TAU);
        c.stroke();
      }
      // The plate sits a step below the rim: dark on the far side, lit on the near.
      c.lineWidth = line;
      c.strokeStyle = 'rgba(30, 18, 4, 0.6)';
      c.beginPath();
      c.ellipse(0, face + ry * 0.05, r * 0.86, ry * 0.78, 0, Math.PI, TAU);
      c.stroke();
      c.strokeStyle = 'rgba(255, 238, 190, 0.55)';
      c.beginPath();
      c.ellipse(0, face + ry * 0.05, r * 0.86, ry * 0.78, 0, 0.1, Math.PI - 0.1);
      c.stroke();
    };

    /** How wide a turned pillar is at t (0 top, 1 bottom), as a share of its widest bead. */
    const pillarWidth = (t: number): number => {
      let wv = 0.5;
      // A flared foot at each end, a pair of beads near each, and a fat knop in the middle.
      wv += 0.55 * Math.exp(-(((t - 0) / 0.025) ** 2)) + 0.55 * Math.exp(-(((t - 1) / 0.025) ** 2));
      for (const at of [0.075, 0.925]) wv += 0.4 * Math.exp(-(((t - at) / 0.014) ** 2));
      for (const at of [0.42, 0.58]) wv += 0.25 * Math.exp(-(((t - at) / 0.012) ** 2));
      wv += 0.58 * Math.exp(-(((t - 0.5) / 0.045) ** 2));
      return Math.min(1, wv);
    };

    /** A turned brass pillar: a lathe profile with beads and a knop, lit from the left. */
    const paintPillar = (
      c: CanvasRenderingContext2D,
      x: number,
      top: number,
      bottom: number,
      r: number,
    ): void => {
      const pw = PILLAR_W * r * 2.1;
      const steps = Math.max(40, Math.ceil(bottom - top));
      c.beginPath();
      for (let k = 0; k <= steps; k++) {
        const tt = k / steps;
        const y = lerp(top, bottom, tt);
        const hw = (pw * pillarWidth(tt)) / 2;
        if (k === 0) c.moveTo(x + hw, y);
        else c.lineTo(x + hw, y);
      }
      for (let k = steps; k >= 0; k--) {
        const tt = k / steps;
        c.lineTo(x - (pw * pillarWidth(tt)) / 2, lerp(top, bottom, tt));
      }
      c.closePath();
      c.fillStyle = brass(c, x - pw / 2, x + pw / 2);
      c.fill();
      // The highlight sits at the same share of the width wherever the
      // pillar swells or narrows, as it would on a turned part.
      c.save();
      c.clip();
      c.lineWidth = Math.max(1, pw * 0.12);
      c.strokeStyle = 'rgba(255, 246, 214, 0.75)';
      c.beginPath();
      for (let k = 0; k <= steps; k++) {
        const tt = k / steps;
        const y = lerp(top, bottom, tt);
        const hx = x - pw * pillarWidth(tt) * 0.2;
        if (k === 0) c.moveTo(hx, y);
        else c.lineTo(hx, y);
      }
      c.stroke();
      c.restore();
    };

    const tracePath = (c: CanvasRenderingContext2D, g: Glass, half: number, neck: number): void => {
      const steps = 120;
      c.beginPath();
      for (let k = 0; k <= steps; k++) {
        const t = k / steps;
        const x = half * profile(t, neck);
        const y = (t - 0.5) * g.hi;
        if (k === 0) c.moveTo(x, y);
        else c.lineTo(x, y);
      }
      for (let k = steps; k >= 0; k--) {
        const t = k / steps;
        c.lineTo(-half * profile(t, neck), (t - 0.5) * g.hi);
      }
      c.closePath();
    };

    const paintGlass = (g: Glass): void => {
      const r = g.r;
      const t = CAP_THICK * r;
      const ry = CAP_RY * r;
      const sw = 2 * Math.ceil(r + 2);
      const sh = 2 * Math.ceil(g.hs / 2 + 2);
      const half = g.pw / 2;
      const cell = g.cellX;
      const neck = 3 / g.w;
      const line = Math.max(1, ctx.dpr);

      g.back.width = sw;
      g.back.height = sh;
      g.front.width = sw;
      g.front.height = sh;

      // Behind the sand: the pillar at the back, seen through the glass, and
      // the faint tint of the glass itself.
      const b = context(g.back);
      b.translate(sw / 2, sh / 2);
      b.globalAlpha = 0.5;
      paintPillar(b, 0, -g.hi / 2 - t, g.hi / 2 + ry, r);
      b.globalAlpha = 1;
      tracePath(b, g, half, neck);
      const tint = b.createLinearGradient(-half, 0, half, 0);
      // Thick glass darkens and cools what is seen through it, most where the
      // light crosses the most glass: at the walls.
      tint.addColorStop(0, 'rgba(150, 200, 225, 0.2)');
      tint.addColorStop(0.18, 'rgba(20, 34, 44, 0.16)');
      tint.addColorStop(0.5, 'rgba(20, 34, 44, 0.1)');
      tint.addColorStop(0.82, 'rgba(20, 34, 44, 0.18)');
      tint.addColorStop(1, 'rgba(120, 170, 200, 0.16)');
      b.fillStyle = tint;
      b.fill();

      // In front of the sand, back to front: the foot, the glass, the crown,
      // then the two pillars that stand nearest the eye.
      const f = context(g.front);
      f.translate(sw / 2, sh / 2);
      paintCap(f, r, g.hi / 2, g.hi / 2, true);

      tracePath(f, g, half, neck);
      const shade = f.createLinearGradient(-half, 0, half, 0);
      shade.addColorStop(0, 'rgba(255, 255, 255, 0.1)');
      shade.addColorStop(0.2, 'rgba(255, 255, 255, 0.02)');
      shade.addColorStop(0.62, 'rgba(0, 0, 0, 0)');
      shade.addColorStop(1, 'rgba(0, 0, 0, 0.3)');
      f.fillStyle = shade;
      f.fill();
      // The glass has thickness: a pale wall inside the line, so the stepped
      // edge of the sand never shows.
      f.lineJoin = 'round';
      f.strokeStyle = 'rgba(135, 190, 212, 0.24)';
      f.lineWidth = cell * 1.7;
      f.stroke();
      f.strokeStyle = 'rgba(190, 228, 245, 0.4)';
      f.lineWidth = line;
      f.stroke();
      f.save();
      tracePath(f, g, half + cell * 0.85, neck + (cell * 0.85) / half);
      f.strokeStyle = 'rgba(6, 12, 18, 0.7)';
      f.lineWidth = line * 1.2;
      f.stroke();
      f.restore();

      // The reflections: a bright streak down the left of each bulb, and a
      // thin pale one down the right.
      f.lineCap = 'round';
      const streak = (t0: number, t1: number, side: number, inset: number, alpha: number): void => {
        const y0 = (t0 - 0.5) * g.hi;
        const y1 = (t1 - 0.5) * g.hi;
        const grad = f.createLinearGradient(0, y0, 0, y1);
        grad.addColorStop(0, 'rgba(235, 248, 255, 0)');
        grad.addColorStop(0.25, `rgba(235, 248, 255, ${alpha})`);
        grad.addColorStop(0.75, `rgba(235, 248, 255, ${alpha * 0.8})`);
        grad.addColorStop(1, 'rgba(235, 248, 255, 0)');
        f.strokeStyle = grad;
        f.lineWidth = side < 0 ? Math.max(2, r * 0.05) : Math.max(1, r * 0.02);
        f.beginPath();
        const n = 28;
        for (let k = 0; k <= n; k++) {
          const tt = lerp(t0, t1, k / n);
          const x = side * half * profile(tt, neck) * inset;
          const y = (tt - 0.5) * g.hi;
          if (k === 0) f.moveTo(x, y);
          else f.lineTo(x, y);
        }
        f.stroke();
      };
      streak(0.06, 0.4, -1, 0.82, 0.8);
      streak(0.6, 0.94, -1, 0.82, 0.8);
      streak(0.1, 0.38, 1, 0.84, 0.22);
      streak(0.62, 0.9, 1, 0.84, 0.22);

      paintCap(f, r, -g.hi / 2 - t, -g.hi / 2 - t, true);
      for (const side of [-1, 1]) {
        paintPillar(f, side * PILLAR_X * r, -g.hi / 2 - t + ry * 0.45, g.hi / 2 + ry * 0.45, r);
      }

      // The outline of the glass alone, and of the whole piece with its caps and
      // pillars, for the lamp's highlight to be clipped to and for dimming.
      const bulb = new Path2D();
      const body = new Path2D();
      const pts = 80;
      for (let k = 0; k <= pts; k++) {
        const tt = k / pts;
        const x = half * profile(tt, neck);
        const y = (tt - 0.5) * g.hi;
        if (k === 0) bulb.moveTo(x, y);
        else bulb.lineTo(x, y);
      }
      for (let k = pts; k >= 0; k--) {
        const tt = k / pts;
        bulb.lineTo(-half * profile(tt, neck), (tt - 0.5) * g.hi);
      }
      bulb.closePath();
      body.addPath(bulb);
      body.rect(-r, -g.hi / 2 - t - ry, 2 * r, t + 2 * ry);
      body.rect(-r, g.hi / 2 - ry, 2 * r, t + 2 * ry);
      for (const side of [-1, 1]) {
        body.rect(
          side * PILLAR_X * r - PILLAR_W * r,
          -g.hi / 2 - t,
          2 * PILLAR_W * r,
          g.hi + t + ry,
        );
      }
      g.bulb = bulb;
      g.body = body;
    };

    /** Two soft round lights: a pale one for glints and glow, and a warm one for the table. */
    const paintLights = (): void => {
      const unit = 64;
      for (const [sprite, rgb] of [
        [lightSprite, '255, 240, 208'],
        [warmSprite, '255, 190, 112'],
      ] as const) {
        sprite.width = unit;
        sprite.height = unit;
        const c = context(sprite);
        const grad = c.createRadialGradient(unit / 2, unit / 2, 0, unit / 2, unit / 2, unit / 2);
        grad.addColorStop(0, `rgba(${rgb}, 1)`);
        grad.addColorStop(0.35, `rgba(${rgb}, 0.35)`);
        grad.addColorStop(1, `rgba(${rgb}, 0)`);
        c.fillStyle = grad;
        c.fillRect(0, 0, unit, unit);
      }
    };

    const paintShadow = (): void => {
      const unit = 64;
      shadowSprite.width = unit;
      shadowSprite.height = unit;
      const s = shadowCtx.createRadialGradient(unit / 2, unit / 2, 0, unit / 2, unit / 2, unit / 2);
      s.addColorStop(0, 'rgba(0, 0, 0, 0.95)');
      s.addColorStop(0.45, 'rgba(0, 0, 0, 0.5)');
      s.addColorStop(1, 'rgba(0, 0, 0, 0)');
      shadowCtx.fillStyle = s;
      shadowCtx.fillRect(0, 0, unit, unit);
    };

    /** The table: dark boards with grain, a pool of light behind each glass, a vignette. */
    const paintTable = (): void => {
      const W = ctx.width;
      const H = ctx.height;
      tableSprite.width = W;
      tableSprite.height = H;
      const c = tableCtx;
      const line = Math.max(1, ctx.dpr);
      // Fixed numbers, so the boards do not change every time the window does.
      let s = 0x2f6e2b1;
      const rand = (): number => {
        s ^= s << 13;
        s ^= s >>> 17;
        s ^= s << 5;
        return (s >>> 0) / 4294967296;
      };

      const base = c.createLinearGradient(0, 0, 0, H);
      base.addColorStop(0, '#1a1009');
      base.addColorStop(0.55, '#24160d');
      base.addColorStop(1, '#2d1c11');
      c.fillStyle = base;
      c.fillRect(0, 0, W, H);

      const boards = 6;
      for (let b = 0; b < boards; b++) {
        const y0 = (b / boards) * H;
        const y1 = ((b + 1) / boards) * H;
        c.fillStyle = rand() < 0.5 ? 'rgba(255, 190, 120, 0.025)' : 'rgba(0, 0, 0, 0.06)';
        c.fillRect(0, y0, W, y1 - y0);
        for (let k = 0; k < 26; k++) {
          const y = lerp(y0, y1, rand());
          const x = rand() * W * 1.1 - W * 0.1;
          const len = W * (0.25 + 0.6 * rand());
          const wob = (rand() - 0.5) * (y1 - y0) * 0.22;
          c.strokeStyle =
            rand() < 0.55
              ? `rgba(0, 0, 0, ${0.05 + 0.1 * rand()})`
              : `rgba(255, 196, 130, ${0.02 + 0.045 * rand()})`;
          c.lineWidth = (0.5 + 1.4 * rand()) * line;
          c.beginPath();
          c.moveTo(x, y);
          c.bezierCurveTo(x + len * 0.3, y + wob, x + len * 0.7, y - wob, x + len, y + wob * 0.3);
          c.stroke();
        }
        if (b > 0) {
          c.fillStyle = 'rgba(0, 0, 0, 0.5)';
          c.fillRect(0, y0 - line, W, line * 1.6);
          c.fillStyle = 'rgba(255, 200, 140, 0.06)';
          c.fillRect(0, y0 + line * 0.6, W, line);
        }
      }

      // One broad lamp over the row, then a smaller pool behind each glass.
      const pool = (x: number, y: number, rx: number, ry: number, alpha: number): void => {
        c.save();
        c.translate(x, y);
        c.scale(rx, ry);
        const grad = c.createRadialGradient(0, 0, 0, 0, 0, 1);
        grad.addColorStop(0, `rgba(255, 208, 150, ${alpha})`);
        grad.addColorStop(0.6, `rgba(255, 190, 120, ${alpha * 0.3})`);
        grad.addColorStop(1, 'rgba(255, 190, 120, 0)');
        c.fillStyle = grad;
        c.beginPath();
        c.arc(0, 0, 1, 0, TAU);
        c.fill();
        c.restore();
      };
      if (count > 0) {
        pool(W / 2, H * 0.5, W * 0.62, H * 0.5, 0.13);
        for (let i = 0; i < count; i++) {
          const g = glasses[i];
          pool(g.x, g.baseY - g.hs * 0.55, g.r * 2.1, g.hs * 0.62, 0.12);
        }
      }

      const vig = c.createRadialGradient(
        W / 2,
        H * 0.5,
        Math.min(W, H) * 0.3,
        W / 2,
        H * 0.5,
        Math.hypot(W, H) * 0.55,
      );
      vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
      vig.addColorStop(1, 'rgba(0, 0, 0, 0.62)');
      c.fillStyle = vig;
      c.fillRect(0, 0, W, H);
    };

    /**
     * The grain grid of glass `i`: its rows, columns, shape and pace. It depends
     * on the glass's scale and the constants above and nothing else, so it is
     * built once and a resize never touches it.
     */
    const buildGrid = (g: Glass, i: number): void => {
      const rHere = 0.25 * SCALES[i] * GRID_TALL;
      const cap = 2 * (CAP_THICK + CAP_RY) * rHere;
      // An odd count of rows and columns gives one centre row for the neck
      // and a middle column for the stream to fall down.
      let rows = Math.max(15, Math.round((SCALES[i] * GRID_TALL - cap) / 2));
      if (rows % 2 === 0) rows++;
      let cols = Math.max(9, Math.round(BODY * rHere));
      if (cols % 2 === 0) cols++;
      g.w = cols;
      g.h = rows;
      g.neckRow = (rows - 1) / 2;
      g.cells = new Uint8Array(cols * rows);
      g.mask = new Uint8Array(cols * rows);
      g.rows = new Uint16Array(rows);
      g.lock = new Uint16Array(cols * rows);
      g.dens = new Float32Array(cols * rows);
      g.slopeX = new Float32Array(cols * rows);
      g.slopeY = new Float32Array(cols * rows);
      g.raw = new Float32Array(cols * rows);
      // The shape of the glass, as cells: the neck is three cells wide, in the
      // one centre row, and its credit sets the pace.
      const neck = 3 / cols;
      for (let y = 0; y < rows; y++) {
        const wide = profile((y + 0.5) / rows, neck);
        for (let cx = 0; cx < cols; cx++) {
          const inside = Math.abs((cx + 0.5 - cols / 2) / (cols / 2)) < wide;
          g.mask[y * cols + cx] = inside ? (y === g.neckRow ? 2 : 1) : 0;
        }
      }
      let capacity = 0;
      for (let y = 0; y < g.neckRow; y++) {
        for (let cx = 0; cx < cols; cx++) if (g.mask[y * cols + cx] !== 0) capacity++;
      }
      g.total = Math.round(FILL * capacity);
    };

    /**
     * Size the pixel side of a glass: the sand image, its grain texture and the
     * per-row widths. These follow the glass's size on screen, so they are
     * rebuilt when that changes in either direction, whatever the grid is doing.
     */
    const sizePixels = (g: Glass, pw: number, ph: number): void => {
      if (g.image.width === pw && g.image.height === ph) return;
      g.pw = pw;
      g.ph = ph;
      g.sand.width = pw;
      g.sand.height = ph;
      g.image = g.sandCtx.createImageData(pw, ph);
      g.pixels = new Uint32Array(g.image.data.buffer);
      g.tex = new Uint8Array(pw * ph);
      g.halfPx = new Float32Array(ph);
      const neck = 3 / g.w;
      for (let py = 0; py < ph; py++) g.halfPx[py] = (pw / 2) * profile((py + 0.5) / ph, neck);
      // The grain: fine speckle over soft blotches a few pixels across,
      // and a few grains that catch the lamp.
      const coarse = 5;
      const bw = Math.ceil(pw / coarse) + 2;
      const bh = Math.ceil(ph / coarse) + 2;
      const blot = new Float32Array(bw * bh);
      for (let k = 0; k < blot.length; k++) blot[k] = rnd() - 0.5;
      for (let py = 0; py < ph; py++) {
        const v = py / coarse;
        const vi = Math.floor(v);
        const vt = v - vi;
        for (let px = 0; px < pw; px++) {
          const u = px / coarse;
          const ui = Math.floor(u);
          const ut = u - ui;
          const c = vi * bw + ui;
          const soft = lerp(
            lerp(blot[c], blot[c + 1], ut),
            lerp(blot[c + bw], blot[c + bw + 1], ut),
            vt,
          );
          const t = 127 + 120 * soft + 80 * (rnd() - 0.5);
          g.tex[py * pw + px] = rnd() < GLINTS ? 255 : clamp(Math.round(t), 0, 254);
        }
      }
    };

    /**
     * Work out where each glass stands and size what is drawn from it. The grain
     * grids are left alone unless the number of glasses changed, in which case
     * every glass starts again.
     */
    const layout = (): void => {
      const n = Math.round(params.num('glasses'));
      const reseed = n !== count;
      count = n;
      const H = ctx.height;
      placeControls();

      let sum = 0;
      for (let i = 0; i < n; i++) sum += SCALES[i];
      // Tallest glass: as tall as 66 percent of the window, or as wide as fits.
      const gap = 0.14;
      const tallest = Math.min(
        0.66 * H,
        (0.9 * glassRoom) / (0.5 * sum + gap * (n - 1)),
        stripTop - (TOOLBAR + 2) * ctx.dpr,
      );
      const total = tallest * (0.5 * sum + gap * (n - 1));
      let x = (glassRoom - total) / 2;
      const baseY = Math.max(
        Math.min(0.52 * H + tallest / 2, stripTop - 2 * ctx.dpr),
        TOOLBAR * ctx.dpr + tallest,
      );

      for (let i = 0; i < n; i++) {
        const g = glasses[i];
        const hsWanted = SCALES[i] * tallest;
        const r = 0.25 * hsWanted;
        const cap = 2 * (CAP_THICK + CAP_RY) * r;
        if (g.cells.length === 0) buildGrid(g, i);
        // Even pixel sizes, so a glass at rest lands on whole pixels.
        const ph = 2 * Math.max(1, Math.round((hsWanted - cap) / 2));
        g.cellY = ph / g.h;
        const pw = 2 * Math.max(1, Math.round((g.w * g.cellY) / 2));
        g.cellX = pw / g.w;
        g.r = r;
        g.hi = ph;
        g.hs = ph + cap;
        g.x = x + r;
        g.baseY = baseY;
        x += 2 * r + gap * tallest;
        sizePixels(g, pw, ph);
        if (reseed) {
          g.theta = 0;
          g.omega = 0;
          g.goal = 0;
          g.tweenOn = false;
          g.nudge = 0;
          seedSand(g, SPLITS[i]);
        }
        g.cy = g.baseY - g.hs / 2;
        g.dirty = true;
        // Pixel sizes may have changed, so the display stream starts again.
        g.streamS = 0;
        g.np = 0;
        g.nb = 0;
        paintGlass(g);
      }
      if (reseed) {
        held = -1;
        for (let i = 0; i < n; i++) {
          glasses[i].phase = 1;
          glasses[i].seen = true;
          glasses[i].timer = 0;
        }
        if (relayOn()) toRelay();
      }
      paintShadow();
      paintLights();
      paintTable();
    };

    /* ---- the hand ---- */

    /** The glass under a point, or -1. Tests in the glass's own tilted frame. */
    const pick = (px: number, py: number): number => {
      let best = -1;
      let bestD = Infinity;
      for (let i = 0; i < count; i++) {
        const g = glasses[i];
        const dx = px - g.x;
        const dy = py - g.cy;
        const lx = dx * Math.cos(g.theta) + dy * Math.sin(g.theta);
        const ly = -dx * Math.sin(g.theta) + dy * Math.cos(g.theta);
        if (Math.abs(lx) > g.r * 1.02 || Math.abs(ly) > g.hs / 2) continue;
        const d = dx * dx + dy * dy;
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
      return best;
    };

    /* ---- the brass dial and lever ---- */

    /** A fixed scatter of numbers, so the tool marks are the same after every resize. */
    const scatter = (n: number): number => {
      const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
      return v - Math.floor(v);
    };

    const dialBase = document.createElement('canvas');
    const dialBody = document.createElement('canvas');
    const dialLight = document.createElement('canvas');
    const dialScale = document.createElement('canvas');
    const leverBezel = document.createElement('canvas');
    const knobSprite = document.createElement('canvas');
    const dial = {
      x: 0,
      y: 0,
      r: 1,
      /** Its setting, 0 to 1 along the scale, and always on one of the times. */
      norm: DEFAULT_TIME / (TIMES.length - 1),
      /** Where the hand has turned it to, which can be between two of them. */
      turn: 0,
      /** How it moves as drawn: it gives under the hand, and springs from click to click. */
      feel: createDetent(DEFAULT_TIME / (TIMES.length - 1), TIMES.length - 1),
      held: false,
      hover: 0,
      press: 0,
      flash: 0,
    };
    const lever = {
      x: 0,
      y: 0,
      right: 0,
      /** The lever's setting, and how far through its throw it has got. */
      relay: false,
      shown: 0,
      hover: 0,
      textX: 0,
    };
    let controlFont = '';
    let stripTop = 0;
    /** The glasses stand in this much of the width, from the left. */
    let glassRoom = 0;

    const timeIndex = (): number => Math.round(dial.norm * (TIMES.length - 1));
    const timeLabel = (seconds: number): string =>
      seconds < 60 ? `${seconds} S` : `${seconds / 60} MIN`;
    const dialAngle = (norm: number): number => DIAL_START + DIAL_SWEEP * norm;
    const relayOn = (): boolean => lever.relay && count > 1;

    /** The dial's seat, its knurled brass body, the lamp on it, its scale, and the lever's parts. */
    const paintControls = (): void => {
      const u = ctx.dpr;
      const r = dial.r;
      const size = Math.ceil(r * 3.6);
      const mid = size / 2;
      const cap = r * 0.74;
      const reach = r * Math.SQRT1_2;
      for (const canvas of [dialBase, dialBody, dialLight, dialScale, leverBezel]) {
        canvas.width = size;
        canvas.height = size;
      }
      const base = context(dialBase);
      const shadow = base.createRadialGradient(
        mid + r * 0.18,
        mid + r * 0.22,
        r * 0.7,
        mid + r * 0.18,
        mid + r * 0.22,
        r * 1.6,
      );
      shadow.addColorStop(0, 'rgba(0,0,0,0.66)');
      shadow.addColorStop(1, 'rgba(0,0,0,0)');
      base.fillStyle = shadow;
      base.fillRect(0, 0, size, size);
      const seat = base.createRadialGradient(mid, mid, r * 0.9, mid, mid, r * 1.15);
      seat.addColorStop(0, '#040507');
      seat.addColorStop(1, '#141922');
      base.fillStyle = seat;
      base.beginPath();
      base.arc(mid, mid, r * 1.15, 0, TAU);
      base.fill();
      const lip = base.createLinearGradient(mid - reach, mid - reach, mid + reach, mid + reach);
      lip.addColorStop(0, 'rgba(0,0,0,0.7)');
      lip.addColorStop(1, 'rgba(255,255,255,0.2)');
      base.strokeStyle = lip;
      base.lineWidth = 1.5 * u;
      base.stroke();

      const body = context(dialBody);
      const skirt = body.createRadialGradient(mid, mid, cap, mid, mid, r);
      skirt.addColorStop(0, '#b58838');
      skirt.addColorStop(0.65, '#8f6828');
      skirt.addColorStop(1, '#4c3412');
      body.fillStyle = skirt;
      body.beginPath();
      body.arc(mid, mid, r, 0, TAU);
      body.fill();
      // Knurling: each tooth has a bright flank and a dark one.
      const teeth = 60;
      const pitch = TAU / teeth;
      body.lineWidth = Math.max(1, r * pitch * 0.42);
      body.lineCap = 'butt';
      for (let i = 0; i < teeth; i++) {
        for (let side = 0; side < 2; side++) {
          const a = (i + side * 0.5) * pitch;
          body.strokeStyle = side ? 'rgba(34,20,4,0.62)' : 'rgba(255,230,165,0.5)';
          body.beginPath();
          body.moveTo(mid + Math.cos(a) * cap * 1.07, mid + Math.sin(a) * cap * 1.07);
          body.lineTo(mid + Math.cos(a) * r * 0.985, mid + Math.sin(a) * r * 0.985);
          body.stroke();
        }
      }
      body.strokeStyle = 'rgba(28,16,3,0.8)';
      body.lineWidth = 2 * u;
      body.beginPath();
      body.arc(mid, mid, cap * 1.045, 0, TAU);
      body.stroke();
      // The cap, faced on a lathe: flat brass with fine concentric tool marks.
      const face = body.createRadialGradient(mid, mid, 0, mid, mid, cap);
      face.addColorStop(0, '#d3aa58');
      face.addColorStop(0.8, '#c79c4b');
      face.addColorStop(1, '#b0863a');
      body.fillStyle = face;
      body.beginPath();
      body.arc(mid, mid, cap, 0, TAU);
      body.fill();
      body.lineWidth = Math.max(0.6, 0.7 * u);
      let n = 0;
      for (let ring = cap * 0.1; ring < cap * 0.97; ring += 1.5 * u) {
        const tone = scatter(n++ + 0.5);
        body.strokeStyle =
          tone > 0.5
            ? `rgba(255,238,190,${0.05 + 0.12 * (tone - 0.5)})`
            : `rgba(60,36,6,${0.05 + 0.16 * (0.5 - tone)})`;
        body.beginPath();
        body.arc(mid, mid, ring, 0, TAU);
        body.stroke();
      }
      // The pointer: a slot milled into the cap and filled with pale enamel.
      body.lineCap = 'round';
      body.strokeStyle = '#1d1306';
      body.lineWidth = r * 0.14;
      body.beginPath();
      body.moveTo(mid, mid - cap * 0.4);
      body.lineTo(mid, mid - cap * 0.86);
      body.stroke();
      body.strokeStyle = '#fbf2da';
      body.lineWidth = r * 0.065;
      body.beginPath();
      body.moveTo(mid, mid - cap * 0.4);
      body.lineTo(mid, mid - cap * 0.86);
      body.stroke();

      const light = context(dialLight);
      const across = (near: string, far: string): CanvasGradient => {
        const grad = light.createLinearGradient(mid - reach, mid - reach, mid + reach, mid + reach);
        grad.addColorStop(0, near);
        grad.addColorStop(0.5, 'rgba(0,0,0,0)');
        grad.addColorStop(1, far);
        return grad;
      };
      // Turned metal throws the light back in a bow tie: two bright fans
      // along the light and two dark ones across it. The light does not turn
      // with the dial, so it is a layer of its own.
      light.beginPath();
      light.arc(mid, mid, cap, 0, TAU);
      if (typeof light.createConicGradient === 'function') {
        const fan = light.createConicGradient(-Math.PI * 0.75, mid, mid);
        const bright = 'rgba(255,247,224,';
        const dark = 'rgba(52,30,0,';
        fan.addColorStop(0, `${bright}0.62)`);
        fan.addColorStop(0.06, `${bright}0.2)`);
        fan.addColorStop(0.16, `${dark}0.16)`);
        fan.addColorStop(0.3, `${dark}0.26)`);
        fan.addColorStop(0.43, `${bright}0.12)`);
        fan.addColorStop(0.5, `${bright}0.4)`);
        fan.addColorStop(0.57, `${bright}0.12)`);
        fan.addColorStop(0.7, `${dark}0.26)`);
        fan.addColorStop(0.84, `${dark}0.16)`);
        fan.addColorStop(0.94, `${bright}0.2)`);
        fan.addColorStop(1, `${bright}0.62)`);
        light.fillStyle = fan;
      } else {
        light.fillStyle = across('rgba(255,247,224,0.5)', 'rgba(52,30,0,0.3)');
      }
      light.fill();
      light.strokeStyle = across('rgba(255,250,232,0.85)', 'rgba(0,0,0,0.5)');
      light.lineWidth = 1.4 * u;
      light.beginPath();
      light.arc(mid, mid, cap - 0.7 * u, 0, TAU);
      light.stroke();
      light.strokeStyle = across('rgba(255,240,200,0.3)', 'rgba(0,0,0,0.55)');
      light.lineWidth = r - cap * 1.07;
      light.beginPath();
      light.arc(mid, mid, (r + cap * 1.07) / 2, 0, TAU);
      light.stroke();
      light.strokeStyle = across('rgba(255,246,218,0.75)', 'rgba(0,0,0,0.65)');
      light.lineWidth = 1.2 * u;
      light.beginPath();
      light.arc(mid, mid, r - 0.6 * u, 0, TAU);
      light.stroke();

      // The scale: a tick per time, the ends and the middle marked longer.
      const sc = context(dialScale);
      sc.lineCap = 'round';
      const last = TIMES.length - 1;
      for (let i = 0; i <= last; i++) {
        const a = dialAngle(i / last);
        const major = i === 0 || i === last || i === DEFAULT_TIME;
        const r1 = r * (major ? 1.47 : 1.37);
        sc.strokeStyle = major ? 'rgba(224,180,106,0.85)' : 'rgba(190,198,212,0.32)';
        sc.lineWidth = (major ? 2 : 1.2) * u;
        sc.beginPath();
        sc.moveTo(mid + Math.cos(a) * r * 1.27, mid + Math.sin(a) * r * 1.27);
        sc.lineTo(mid + Math.cos(a) * r1, mid + Math.sin(a) * r1);
        sc.stroke();
      }

      // The lever's bezel: a turned brass ring round a dark well.
      const bz = context(leverBezel);
      const outer = r * 0.97;
      const inner = r * 0.76;
      const turned = bz.createLinearGradient(mid - reach, mid - reach, mid + reach, mid + reach);
      turned.addColorStop(0, '#f0d28c');
      turned.addColorStop(0.45, '#b98a3c');
      turned.addColorStop(1, '#4e3411');
      bz.fillStyle = turned;
      bz.beginPath();
      bz.arc(mid, mid, outer, 0, TAU);
      bz.arc(mid, mid, inner, 0, TAU, true);
      bz.fill();
      bz.lineWidth = Math.max(0.6, 0.7 * u);
      n = 0;
      for (let ring = inner + 1.2 * u; ring < outer - 0.8 * u; ring += 1.4 * u) {
        const tone = scatter(n++ + 0.25);
        bz.strokeStyle =
          tone > 0.5
            ? `rgba(255,238,190,${0.06 + 0.14 * (tone - 0.5)})`
            : `rgba(60,36,6,${0.06 + 0.18 * (0.5 - tone)})`;
        bz.beginPath();
        bz.arc(mid, mid, ring, 0, TAU);
        bz.stroke();
      }
      bz.strokeStyle = 'rgba(28,16,3,0.85)';
      bz.lineWidth = 1.2 * u;
      bz.beginPath();
      bz.arc(mid, mid, outer, 0, TAU);
      bz.stroke();
      const well = bz.createRadialGradient(mid, mid, r * 0.2, mid, mid, inner);
      well.addColorStop(0, '#140d04');
      well.addColorStop(1, '#050302');
      bz.fillStyle = well;
      bz.beginPath();
      bz.arc(mid, mid, inner, 0, TAU);
      bz.fill();

      // The lever's ball: a brass dome with the lamp on its upper left.
      const kr = Math.ceil(r * 0.42);
      knobSprite.width = 2 * kr;
      knobSprite.height = 2 * kr;
      const k = context(knobSprite);
      const dome = k.createRadialGradient(kr - kr * 0.32, kr - kr * 0.38, 0, kr, kr, kr * 0.92);
      dome.addColorStop(0, '#fbe6ae');
      dome.addColorStop(0.35, '#d0a650');
      dome.addColorStop(0.8, '#9c722c');
      dome.addColorStop(1, '#5a3d12');
      k.fillStyle = dome;
      k.beginPath();
      k.arc(kr, kr, kr * 0.92, 0, TAU);
      k.fill();
      k.strokeStyle = 'rgba(28,16,3,0.8)';
      k.lineWidth = Math.max(1, u);
      k.stroke();
    };

    /**
     * Where the controls go: the dial at the lower right of the table, the
     * lever to its left with its two engravings beside it. They sit in a strip
     * under the row of glasses, which stays clear of them at every size, beside
     * the shell's Save picture button, or above it in a narrow window. A canvas
     * too low for a strip has them at the right of the glasses. That only comes
     * of controls docked under it, and then the button is not over the canvas.
     */
    const placeControls = (): void => {
      const u = ctx.dpr;
      const top = TOOLBAR * u;
      const low = ctx.height < LOW * u;
      const r = low
        ? clamp((ctx.height - top) * 0.16, 11 * u, 20 * u)
        : clamp(Math.min(ctx.width, ctx.height) * 0.034, 11 * u, 26 * u);
      dial.r = r;
      const beside = ctx.width >= 560 * u;
      dial.x = ctx.width - 10 * u - 1.55 * r - (beside && !low ? SAVE_CORNER.width * u : 0);
      dial.y = ctx.height - 2.0 * r - 4 * u - (beside ? 0 : SAVE_CORNER.height * u);
      if (low) dial.y = (top + ctx.height) / 2 - 0.25 * r;
      stripTop = low ? ctx.height - 4 * u : dial.y - 1.5 * r;
      controlFont = `600 ${Math.max(9 * u, Math.round(r * 0.4))}px system-ui, sans-serif`;
      c2d.font = controlFont;
      c2d.letterSpacing = `${1.2 * u}px`;
      const labelWidth = Math.max(
        c2d.measureText('TOGETHER').width,
        c2d.measureText('ONE AT A TIME').width,
      );
      // Clear of the dial's ticks and of the wider of its readouts.
      const readout = c2d.measureText('TIME  30 MIN').width / 2;
      lever.right = dial.x - Math.max(1.75 * r, readout) - 8 * u;
      lever.textX = lever.right - labelWidth;
      lever.x = lever.textX - 1.45 * r;
      lever.y = dial.y;
      glassRoom = low ? lever.x - 1.3 * r : ctx.width;
      paintControls();
    };

    const overDial = (x: number, y: number): boolean =>
      Math.hypot(x - dial.x, y - dial.y) < dial.r * 1.25;
    const overLever = (x: number, y: number): boolean =>
      x >= lever.x - 1.3 * dial.r && x <= lever.right && Math.abs(y - lever.y) < 1.5 * dial.r;
    const overControls = (x: number, y: number): boolean => overDial(x, y) || overLever(x, y);

    /* ---- the stream, the hand and the glass's own turning ---- */

    const flipped = (g: Glass): boolean => Math.abs(g.goal) % 2 === 1;

    /** Grains still in the bulb the sand is falling from. */
    const topCount = (g: Glass, inverted: boolean): number => {
      const nr = g.neckRow;
      let n = 0;
      if (inverted) for (let y = nr; y < g.h; y++) n += g.rows[y];
      else for (let y = 0; y <= nr; y++) n += g.rows[y];
      return n;
    };

    /** The speed grains leave the neck at, and how hard they speed up, in pixels. */
    const fallSpeed = (g: Glass): number => BASE_RATE * g.cellY;

    /**
     * Find where the stream lands and which of the automaton's own cells the
     * display stream stands in for. The heap's apex is the first place three
     * rows in a row are full across the middle three columns; a stream a cell
     * or two wide is never that dense. Rows between the neck and the apex are
     * not drawn from the grid, so a grain is never drawn twice.
     */
    const refreshStream = (g: Glass, dt: number): void => {
      const s = g.streamS;
      const { w, h, cells, neckRow: nr } = g;
      const mid = (w - 1) / 2;
      const full = (y: number): boolean => {
        if (y < 0 || y >= h) return true;
        const row = y * w + mid;
        return cells[row - 1] !== 0 && cells[row] !== 0 && cells[row + 1] !== 0;
      };
      let apex = s > 0 ? h - 1 : 0;
      for (let y = nr + s; y >= 0 && y < h; y += s) {
        if (full(y) && full(y + s) && full(y + 2 * s)) {
          apex = y;
          break;
        }
      }
      const aim = (Math.abs(apex - nr) - 0.2) * g.cellY;
      g.landD = g.landD < 0 ? aim : damp(g.landD, aim, 10, dt);
      const lo = s > 0 ? nr + 1 : apex + 1;
      const hi = s > 0 ? apex - 1 : nr - 1;
      g.zy0 = lo;
      g.zy1 = hi;
    };

    /** Start a display grain `age` seconds after it crossed the neck. */
    const addGrain = (g: Glass, d: number, v: number, x: number, glint: boolean): void => {
      if (g.np >= POOL) return;
      const o = g.np++ * POOL_STRIDE;
      const ps = g.ps;
      ps[o] = d;
      ps[o + 1] = v;
      ps[o + 2] = x;
      ps[o + 3] = glint ? (0.12 + 0.76 * rnd()) * Math.max(g.landD, 1) : -1;
      ps[o + 4] = 0;
      ps[o + 5] = 0.85 + 0.3 * rnd();
      ps[o + 6] = 0;
    };

    /** Fill the display stream from the automaton's own falling cells, where one starts or resumes. */
    const seedStream = (g: Glass): void => {
      g.np = 0;
      g.nb = 0;
      const { w, cells, neckRow: nr } = g;
      const mid = (w - 1) / 2;
      const v0 = 0.45 * fallSpeed(g);
      const a = (2.05 * fallSpeed(g) ** 2) / g.hi;
      for (let y = g.zy0; y <= g.zy1; y++) {
        for (let x = mid - STREAM_COLS; x <= mid + STREAM_COLS; x++) {
          if (cells[y * w + x] === 0) continue;
          const d = Math.abs(y - nr) * g.cellY;
          addGrain(g, d, Math.sqrt(v0 * v0 + 2 * a * d), (x - mid) * g.cellX, rnd() < 0.12);
        }
      }
    };

    const stepStream = (g: Glass, dt: number): void => {
      const ps = g.ps;
      const v0 = 0.45 * fallSpeed(g);
      const a = (2.05 * fallSpeed(g) ** 2) / g.hi;
      const slope = g.cellY / g.cellX;
      const unit = g.cellY / 2.2;
      const stop = g.landD - 0.3 * g.cellY;
      // New grains: one for each that crossed the neck, spread over the tick.
      for (let k = 0; k < g.crossed; k++) {
        const age = rnd() * dt;
        addGrain(
          g,
          v0 * age + 0.5 * a * age * age,
          v0 + a * age,
          (rnd() - 0.5) * 1.4 * g.cellX,
          rnd() < 0.12,
        );
      }
      g.crossed = 0;
      for (let k = g.np - 1; k >= 0; k--) {
        const o = k * POOL_STRIDE;
        const bounce = ps[o + 4] === 1;
        ps[o + 1] += a * dt;
        ps[o] += ps[o + 1] * dt;
        let gone = false;
        if (bounce) {
          ps[o + 2] += ps[o + 6] * dt;
          gone = ps[o] >= g.landD + Math.abs(ps[o + 2]) * slope;
          if (gone) g.nb--;
        } else if (ps[o] >= stop) {
          gone = true;
          g.glow = Math.min(0.8, g.glow + 0.12);
          // A grain or two in a few come off the heap and settle a little way off.
          if (g.nb < MAX_BOUNCE && g.np < POOL - 1 && rnd() < 0.4) {
            const x = ps[o + 2];
            const b = g.np++ * POOL_STRIDE;
            ps[b] = stop;
            ps[b + 1] = -(35 + 55 * rnd()) * unit;
            ps[b + 2] = x;
            ps[b + 3] = -1;
            ps[b + 4] = 1;
            ps[b + 5] = 0.8 + 0.2 * rnd();
            ps[b + 6] = (rnd() < 0.5 ? -1 : 1) * (10 + 30 * rnd()) * unit;
            g.nb++;
          }
        }
        if (gone) {
          const last = --g.np * POOL_STRIDE;
          if (last !== o) for (let j = 0; j < POOL_STRIDE; j++) ps[o + j] = ps[last + j];
        }
      }
      g.glow *= Math.exp(-dt / 0.22);
    };

    /** The first row down from the top of a bulb's sand in a column, or -1. */
    const surfaceRow = (g: Glass, col: number, lower: boolean): number => {
      const s = g.streamS;
      const { w, h, raw, neckRow: nr } = g;
      let y = lower ? nr + s : s > 0 ? 0 : h - 1;
      const end = lower ? (s > 0 ? h : -1) : nr;
      for (; y !== end; y += s) {
        if (raw[y * w + col] >= 0.55) return y;
      }
      return -1;
    };

    const stepTwinkles = (g: Glass, dt: number): void => {
      const tw = g.tw;
      let free = -1;
      for (let k = 0; k < TWINKLES; k++) {
        const o = k * TWINKLE_STRIDE;
        if (tw[o + 3] > 0) {
          tw[o + 2] += dt;
          if (tw[o + 2] >= tw[o + 3]) tw[o + 3] = 0;
        }
        if (tw[o + 3] <= 0) free = k;
      }
      // About one new glint every couple of seconds on each glass, no more.
      if (free >= 0 && g.calm > 0.9 && rnd() < dt * 0.5) {
        const o = free * TWINKLE_STRIDE;
        tw[o] = 2 + Math.floor(rnd() * (g.w - 4));
        tw[o + 1] = rnd() < 0.5 ? 0 : 1;
        tw[o + 2] = 0;
        tw[o + 3] = 2.6 + 2 * rnd();
      }
    };

    /** Put all of a glass's sand in the bulb it would rest in, the way up it now is. */
    const settleBottom = (g: Glass): void => {
      const inverted = flipped(g);
      let amount = 0;
      for (let y = 0; y < g.h; y++) amount += g.rows[y];
      seedSand(g, 0, amount);
      if (inverted) {
        const { w, h, cells, rows } = g;
        for (let y = 0; y < h >> 1; y++) {
          const a = y * w;
          const b = (h - 1 - y) * w;
          for (let x = 0; x < w; x++) {
            const t = cells[a + x];
            cells[a + x] = cells[b + x];
            cells[b + x] = t;
          }
          const n = rows[y];
          rows[y] = rows[h - 1 - y];
          rows[h - 1 - y] = n;
        }
        g.dir = 6;
      }
      g.np = 0;
      g.nb = 0;
      g.streamS = 0;
      g.phase = 0;
      g.seen = false;
      g.timer = 0;
      g.dirty = true;
    };

    /** In One at a time the glass with most to pour keeps going and the rest come to rest. */
    const toRelay = (): void => {
      // Turns still queued by "Flip them all" are dropped: the lever is newer.
      for (let i = 0; i < count; i++) glasses[i].delay = 0;
      let keep = -1;
      let best = 0;
      for (let i = 0; i < count; i++) {
        const g = glasses[i];
        const v = topCount(g, flipped(g)) + g.np;
        if (v > best) {
          best = v;
          keep = i;
        }
      }
      for (let i = 0; i < count; i++) if (i !== keep) settleBottom(glasses[i]);
    };

    /** Back to All together: the glasses that were resting turn themselves over, one after another. */
    const toTogether = (): void => {
      for (let i = 0; i < count; i++) {
        const g = glasses[i];
        if (g.phase === 0 && !g.seen) g.timer = -i * 0.4;
      }
    };

    const setRelay = (on: boolean): void => {
      if (on === lever.relay) return;
      lever.relay = on;
      if (relayOn()) toRelay();
      else toTogether();
    };

    const flip = (g: Glass, slow = false): void => {
      g.goal += 1;
      g.tweenFrom = g.theta;
      g.tweenT = 0;
      g.tweenOn = true;
      g.slow = slow;
      g.nudge = 0;
      g.nudgeT = 0;
      g.phase = 1;
      g.seen = false;
      g.timer = 0;
      // A flip started mid-turn has less far to go, so it takes less time.
      const left = clamp(Math.abs(g.goal * Math.PI - g.theta) / Math.PI, 0.5, 1.2);
      g.tweenDur = (slow ? SLOW_FLIP : FLIP_SECONDS) * left;
    };

    const stopFlip = params.onAction('flip', () => {
      for (let i = 0; i < count; i++) {
        glasses[i].delay = 0.001 + i * 0.09;
      }
    });

    /** The next glass to the right, wrapping round, that is resting, or -1. */
    const nextResting = (from: number): number => {
      for (let k = 1; k < count; k++) {
        const j = (from + k) % count;
        if (glasses[j].phase === 0 && glasses[j].delay <= 0) return j;
      }
      return -1;
    };

    /** Whether any glass but this one is still pouring, or waiting to hand on its turn. */
    const othersRunning = (self: number): boolean => {
      for (let i = 0; i < count; i++) if (i !== self && glasses[i].phase > 0) return true;
      return false;
    };

    layout();
    buildLut();

    let autoWas = true;
    let idleFor = 0;

    /** The hand has turned the dial to one of the times, perhaps the one it was on. */
    const turnTo = (index: number): void => {
      const from = timeIndex();
      if (index === from) return;
      knobClick(index > from);
      dial.norm = index / (TIMES.length - 1);
    };

    /** Hands and the wheel on the dial and the lever. Returns true if the pointer is on either. */
    const handleControls = (dt: number): boolean => {
      const over = pointer.inside && overDial(pointer.x, pointer.y);
      // A press lands where the button went down, not where the hand is by now.
      const grabbed = pointer.pressed && overDial(pointer.pressX, pointer.pressY);
      if (grabbed) {
        dial.held = true;
        dial.turn = dial.norm;
      }
      const thrown = pointer.pressed && overLever(pointer.pressX, pointer.pressY);
      if (thrown) setRelay(!lever.relay);
      const onLever = pointer.inside && overLever(pointer.x, pointer.y);
      if (dial.held) {
        // Drag up to turn it up and down to turn it down, from click to click.
        const dy = pointer.stroke.toY - pointer.stroke.fromY;
        dial.turn = clamp(dial.turn - dy / (DIAL_DRAG * ctx.dpr), 0, 1);
        turnTo(clickOver(dial.turn * (TIMES.length - 1), timeIndex()));
        if (!pointer.primary) dial.held = false;
      }
      if (pointer.notches !== 0 && over) {
        // The wheel clicks the dial round one detent at a time.
        const at = timeIndex() - pointer.notches;
        turnTo(clamp(at, 0, TIMES.length - 1));
        // A hand holding it drags on from here, or it would pull the dial back.
        dial.turn = dial.norm;
        dial.flash = 1;
      }
      dial.hover = damp(dial.hover, over ? 1 : 0, 18, dt);
      dial.press = damp(dial.press, dial.held ? 1 : 0, 26, dt);
      dial.flash = damp(dial.flash, 0, 8, dt);
      dial.feel.update(dt, dial.norm, dial.held ? dial.turn : dial.norm);
      lever.hover = damp(lever.hover, onLever ? 1 : 0, 18, dt);
      const goal = lever.relay ? 1 : 0;
      lever.shown += clamp(goal - lever.shown, -dt / THROW, dt / THROW);
      return over || onLever || grabbed || thrown || dial.held;
    };

    const update = (dt: number): void => {
      tick = dt;
      if (Math.round(params.num('glasses')) !== count) layout();
      if (params.str('sand') !== sandKey) buildLut();
      const dpr = ctx.dpr;
      const auto = params.bool('auto');
      if (auto && !autoWas) for (let i = 0; i < count; i++) glasses[i].timer = -i * 0.3;
      autoWas = auto;
      const seconds = TIMES[timeIndex()];

      const onControls = handleControls(dt);
      const relay = relayOn();
      const hit = !onControls && (pointer.inside || held >= 0) ? pick(pointer.x, pointer.y) : -1;

      /* Press, drag and release. A press that never travels is a click: a flip. */
      // Where the press began, not where the pointer is when the tick runs: a
      // hand that moved on before the tick would otherwise lose its first travel.
      const pressHit =
        held < 0 && pointer.pressed && !overControls(pointer.pressX, pointer.pressY)
          ? pick(pointer.pressX, pointer.pressY)
          : -1;
      if (pressHit >= 0) {
        held = pressHit;
        startX = pointer.pressX;
        startY = pointer.pressY;
        glasses[held].dragging = false;
      }
      if (held >= 0) {
        const g = glasses[held];
        const { stroke } = pointer;
        if (!g.dragging && Math.hypot(stroke.toX - startX, stroke.toY - startY) > DRAG_PX * dpr) {
          g.dragging = true;
          g.tweenOn = false;
          g.refSet = false;
          g.omega = 0;
          g.nudge = 0;
          g.dragTarget = g.theta;
          // Turn from where the hand took hold, so the move that crossed the
          // drag threshold counts. Pressed near the centre, the angle is noise,
          // so the reference waits for the first move outside it.
          const pdx = startX - g.x;
          const pdy = startY - g.cy;
          if (Math.hypot(pdx, pdy) > 0.2 * g.hs) {
            g.refSet = true;
            g.refTheta = g.theta;
            g.prevAng = Math.atan2(pdy, pdx);
            g.unwrapped = 0;
          }
        }
        if (g.dragging) {
          const dx = stroke.toX - g.x;
          const dy = stroke.toY - g.cy;
          // Close to the centre the angle is noise, so it is left alone.
          if (Math.hypot(dx, dy) > 0.2 * g.hs) {
            const ang = Math.atan2(dy, dx);
            if (!g.refSet) {
              g.refSet = true;
              g.refTheta = g.theta;
              g.prevAng = ang;
              g.unwrapped = 0;
            } else {
              g.unwrapped += turn(ang - g.prevAng);
              g.prevAng = ang;
            }
            g.dragTarget = g.refTheta + g.unwrapped;
          }
          const next = damp(g.theta, g.dragTarget, 30, dt);
          g.omega = (next - g.theta) / dt;
          g.theta = next;
        }
        // Letting go comes after the last of the drag, which arrives with it.
        if (!pointer.primary) {
          if (!g.dragging) {
            flip(g);
          } else {
            // Spring to whichever upright is nearer, counting where it is heading.
            g.goal = Math.round((g.theta + clamp(g.omega, -12, 12) * 0.12) / Math.PI);
            g.omega = clamp(g.omega, -12, 12);
          }
          g.dragging = false;
          held = -1;
        }
      }

      /* The wheel tips the glass under it, and it springs back after a moment. */
      if (pointer.notches !== 0 && hit >= 0 && held < 0) {
        const g = glasses[hit];
        if (!g.tweenOn) {
          g.nudge = clamp(g.nudge + pointer.notches * NUDGE, -4 * NUDGE, 4 * NUDGE);
          g.nudgeT = NUDGE_HOLD;
        }
      }

      let anyRunning = false;
      let allStill = true;
      for (let i = 0; i < count; i++) {
        const g = glasses[i];

        if (g.delay > 0) {
          g.delay -= dt;
          if (g.delay <= 0) flip(g);
        }

        const hovered = i === hit && (held < 0 || held === i);
        g.hover = damp(g.hover, hovered ? 1 : 0, 12, dt);

        if (held === i && g.dragging) {
          // The hand has it.
        } else if (g.tweenOn) {
          g.tweenT += dt;
          const u = Math.min(1, g.tweenT / g.tweenDur);
          const goal = g.goal * Math.PI;
          const next = g.tweenFrom + (goal - g.tweenFrom) * (g.slow ? slowEase(u) : flipEase(u));
          g.omega = (next - g.theta) / dt;
          g.theta = next;
          if (u >= 1) {
            g.tweenOn = false;
            g.theta = goal;
            g.omega = 0;
          }
        } else if (held !== i) {
          if (g.nudgeT > 0) {
            g.nudgeT -= dt;
            if (g.nudgeT <= 0) g.nudge = 0;
          }
          const target = g.goal * Math.PI + g.nudge;
          g.omega += (-SPRING_K * (g.theta - target) - SPRING_C * g.omega) * dt;
          g.theta += g.omega * dt;
          if (Math.abs(g.theta - target) < 1e-4 && Math.abs(g.omega) < 1e-3) {
            g.theta = target;
            g.omega = 0;
          }
        }

        // The glass rises while it turns, and a little when the cursor is on it,
        // so a corner never goes through the table.
        const lift = 5 * dpr * g.hover + 0.45 * 2 * g.r * Math.abs(Math.sin(g.theta));
        g.cy = g.baseY - g.hs / 2 - lift;

        /* Which way is down, in the glass's own frame, held to one of eight. */
        const ang = Math.atan2(Math.cos(g.theta), Math.sin(g.theta));
        // A little hysteresis, so a glass held at a boundary does not chatter.
        if (Math.abs(turn(ang - g.dir * EIGHTH)) > EIGHTH / 2 + 0.09) {
          g.dir = (((Math.round(ang / EIGHTH) % 8) + 8) % 8) | 0;
        }

        /* Upright and still: the stream is drawn as a thread of display grains. */
        const inverted = flipped(g);
        const still =
          !g.tweenOn &&
          !(held === i && g.dragging) &&
          g.delay <= 0 &&
          g.dir === (inverted ? 6 : 2) &&
          Math.abs(g.theta - g.goal * Math.PI) < 0.04 &&
          Math.abs(g.omega) < 0.2;
        const s = still ? (inverted ? -1 : 1) : 0;
        if (s !== g.streamS) {
          g.streamS = s;
          g.np = 0;
          g.nb = 0;
          g.landD = -1;
          g.dirty = true;
          g.zy0 = 0;
          g.zy1 = -1;
          if (s !== 0) {
            refreshStream(g, dt);
            seedStream(g);
          }
        }
        g.calm = damp(g.calm, s !== 0 ? 1 : 0, 4, dt);
        allStill = allStill && s !== 0;

        // The pace: this glass earns the grains of a full pour over the time set.
        // A second of the set time goes on the turn and the last grains landing.
        const perStep = g.total / (seconds - 1) / BASE_RATE;
        g.acc += BASE_RATE * dt;
        const steps = Math.min(MAX_STEPS, Math.floor(g.acc));
        g.acc = Math.min(g.acc - steps, 1);
        for (let k = 0; k < steps; k++) {
          g.credit = Math.min(g.credit + perStep, 2);
          step(g);
        }
        g.fresh = true;

        if (s !== 0) {
          refreshStream(g, dt);
          stepStream(g, dt);
          stepTwinkles(g, dt);
        } else {
          g.crossed = 0;
          g.tw.fill(0);
        }

        /* Running dry: a glass with nothing left above and nothing in the air waits, then turns. */
        if (s !== 0) {
          const top = topCount(g, inverted);
          if (top > 0) {
            g.seen = true;
            g.phase = 1;
            g.timer = 0;
          } else if (g.np === 0) {
            g.phase = g.seen ? 2 : 0;
            if (!auto) g.timer = 0;
            else if (!relay || g.seen) {
              g.timer += dt;
              if (g.timer >= PAUSE) {
                g.seen = false;
                g.timer = 0;
                if (!relay) {
                  flip(g, true);
                } else {
                  g.phase = 0;
                  // A click can set a second glass going. The first to finish
                  // then just rests, so the run comes back to one at a time.
                  const j = othersRunning(i) ? -1 : nextResting(i);
                  if (j >= 0) flip(glasses[j], true);
                }
              }
            }
          }
        }
        if (g.phase > 0) anyRunning = true;

        // The running glass is picked out in One at a time, easing over about a
        // second. It shows only as far as the lever is thrown, and a glass on
        // its own counts as running too, or it would stay dimmed.
        g.spot = damp(g.spot, g.phase > 0 ? 1 : 0, 3, dt);
      }

      // If every glass is at rest in One at a time, the first starts the run again.
      idleFor = relay && auto && !anyRunning && allStill ? idleFor + dt : 0;
      if (idleFor >= PAUSE) {
        idleFor = 0;
        flip(glasses[0], true);
      }
    };

    /**
     * Paint the sand into the glass's buffer at full resolution. The grains
     * are smoothed into a field, so the mass has curved edges; it is shaded as
     * the inside of a round bulb lit from the upper left, its top edges tilt
     * toward the light, and lone grains in the stream are drawn as round
     * grains. Only the box of cells that moved is redone, unless the glass has
     * turned, which relights all of it.
     */
    const paintSand = (g: Glass, angle: number): void => {
      const { w, h, cells, mask, raw, dens, slopeX, slopeY, tex, halfPx, pixels, pw } = g;
      const snap = g.dirty;
      const full = snap || !(Math.abs(angle - g.litAngle) < 0.003);
      // The box the grains moved in, kept to carry on with if the density has
      // not yet caught up with them.
      const kx0 = g.dx0;
      const kx1 = g.dx1;
      const ky0 = g.dy0;
      const ky1 = g.dy1;
      let x0: number;
      let x1: number;
      let y0: number;
      let y1: number;
      if (full) {
        x0 = 0;
        x1 = w - 1;
        y0 = 0;
        y1 = h - 1;
      } else {
        if (g.dx1 < g.dx0) return;
        x0 = Math.max(0, g.dx0 - 4);
        x1 = Math.min(w - 1, g.dx1 + 4);
        y0 = Math.max(0, g.dy0 - 4);
        y1 = Math.min(h - 1, g.dy1 + 4);
      }
      g.dx0 = w;
      g.dx1 = -1;
      g.dy0 = h;
      g.dy1 = -1;
      g.dirty = false;
      g.litAngle = angle;

      // The raw field: grains over glass cells in each 3x3, so the sand stays
      // solid right up to the walls. The stream's own cells are left out where
      // the display grains stand in for them.
      const midc = (w - 1) / 2;
      const zy0 = g.zy0;
      const zy1 = g.zy1;
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          let n = 0;
          let s = 0;
          for (let j = -1; j <= 1; j++) {
            const yy = y + j;
            if (yy < 0 || yy >= h) continue;
            const hidden = yy >= zy0 && yy <= zy1;
            for (let i = -1; i <= 1; i++) {
              const xx = x + i;
              if (xx < 0 || xx >= w) continue;
              const c = yy * w + xx;
              if (mask[c] === 0) continue;
              n++;
              if (cells[c] !== 0 && !(hidden && Math.abs(xx - midc) <= STREAM_COLS)) s++;
            }
          }
          raw[y * w + x] = n > 0 ? s / n : 0;
        }
      }
      // What the light sees follows it with a short lag, so a surface that
      // drains one cell at a time is drawn gliding.
      const follow = snap ? 1 : g.fresh ? 1 - Math.exp(-tick / RELAX) : 0;
      g.fresh = false;
      let behind = 0;
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const c = y * w + x;
          const d = dens[c] + (raw[c] - dens[c]) * follow;
          dens[c] = d;
          const off = raw[c] - d;
          if (off > behind) behind = off;
          else if (-off > behind) behind = -off;
        }
      }
      if (behind > 0.004) {
        if (full) {
          g.dx0 = 0;
          g.dx1 = w - 1;
          g.dy0 = 0;
          g.dy1 = h - 1;
        } else {
          g.dx0 = kx0;
          g.dx1 = kx1;
          g.dy0 = ky0;
          g.dy1 = ky1;
        }
      }
      // Its slope, across four cells, so the light falls on the whole face of
      // a pile and not only on its last grain, and grains falling in a loose
      // lattice do not light up in stripes.
      for (let y = y0; y <= y1; y++) {
        const up = Math.max(0, y - 2) * w;
        const dn = Math.min(h - 1, y + 2) * w;
        for (let x = x0; x <= x1; x++) {
          const l = Math.max(0, x - 2);
          const r = Math.min(w - 1, x + 2);
          slopeX[y * w + x] = (dens[y * w + r] - dens[y * w + l]) * 0.25;
          slopeY[y * w + x] = (dens[dn + x] - dens[up + x]) * 0.25;
        }
      }

      // The lamp, turned into the glass's own frame.
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const ln = Math.hypot(LIGHT_X, LIGHT_Y, LIGHT_Z);
      const lx = (LIGHT_X * cos + LIGHT_Y * sin) / ln;
      const ly = (-LIGHT_X * sin + LIGHT_Y * cos) / ln;
      const lz = LIGHT_Z / ln;

      const kx = g.cellX;
      const ky = g.cellY;
      const kd = 0.5 * (kx + ky);
      const mid = pw / 2;
      const px0 = Math.floor(x0 * kx);
      const px1 = Math.min(pw, Math.ceil((x1 + 1) * kx));
      const py0 = Math.floor(y0 * ky);
      const py1 = Math.min(g.ph, Math.ceil((y1 + 1) * ky));
      for (let py = py0; py < py1; py++) {
        const half = halfPx[py];
        const fy = (py + 0.5) / ky - 0.5;
        let cy0 = Math.floor(fy);
        let ty = fy - cy0;
        if (cy0 < 0) {
          cy0 = 0;
          ty = 0;
        } else if (cy0 > h - 2) {
          cy0 = h - 2;
          ty = 1;
        }
        const ny = Math.min(h - 1, Math.max(0, Math.round(fy)));
        const ry = fy - ny;
        for (let px = px0; px < px1; px++) {
          const p = py * pw + px;
          const across = px + 0.5 - mid;
          if (Math.abs(across) >= half) {
            pixels[p] = 0;
            continue;
          }
          const fx = (px + 0.5) / kx - 0.5;
          let cx0 = Math.floor(fx);
          let tx = fx - cx0;
          if (cx0 < 0) {
            cx0 = 0;
            tx = 0;
          } else if (cx0 > w - 2) {
            cx0 = w - 2;
            tx = 1;
          }
          const a = cy0 * w + cx0;
          const d00 = dens[a];
          const d10 = dens[a + 1];
          const d01 = dens[a + w];
          const d11 = dens[a + w + 1];
          const top = d00 + (d10 - d00) * tx;
          const bot = d01 + (d11 - d01) * tx;
          const d = top + (bot - top) * ty;
          let cover = d <= EDGE_LO ? 0 : d >= EDGE_HI ? 1 : (d - EDGE_LO) / (EDGE_HI - EDGE_LO);
          cover = cover * cover * (3 - 2 * cover);

          const nx = Math.min(w - 1, Math.max(0, Math.round(fx)));
          const near = ny * w + nx;
          const v = cells[near];
          const streamCell = ny >= zy0 && ny <= zy1 && Math.abs(nx - midc) <= STREAM_COLS;
          if (v !== 0 && raw[near] < LONE && !streamCell) {
            // A grain on its own: a round grain, its edge smoothed over a pixel.
            const rx = fx - nx;
            const dist = Math.sqrt(rx * rx + ry * ry);
            const dot = (0.62 - dist) * kd;
            if (dot > cover) cover = dot > 1 ? 1 : dot;
          }
          if (cover <= 0.01) {
            pixels[p] = 0;
            continue;
          }

          // The normal: the round of the bulb, tipped toward the open air at
          // the top of a pile.
          const xn = across / half;
          let nX = xn * 0.85;
          let nZ = Math.sqrt(Math.max(0.02, 1 - nX * nX));
          let nY = 0;
          const sx0 = slopeX[a] + (slopeX[a + 1] - slopeX[a]) * tx;
          const sx1 = slopeX[a + w] + (slopeX[a + w + 1] - slopeX[a + w]) * tx;
          const sy0 = slopeY[a] + (slopeY[a + 1] - slopeY[a]) * tx;
          const sy1 = slopeY[a + w] + (slopeY[a + w + 1] - slopeY[a + w]) * tx;
          const gx = sx0 + (sx1 - sx0) * ty;
          const gy = sy0 + (sy1 - sy0) * ty;
          const gl = Math.sqrt(gx * gx + gy * gy);
          if (gl > 0.02) {
            const e = Math.min(1, gl * 3.2) * EDGE_TILT;
            nX -= (gx / gl) * e;
            nY -= (gy / gl) * e;
            const nl = Math.sqrt(nX * nX + nY * nY + nZ * nZ);
            nX /= nl;
            nY /= nl;
            nZ /= nl;
          }
          let lit = nX * lx + nY * ly + nZ * lz;
          if (lit < 0) lit = 0;
          let shade = AMBIENT + DIFFUSE * lit;
          // Darker where it presses against the glass.
          const gap = half - Math.abs(across);
          if (gap < CONTACT) shade *= 0.72 + (0.28 * gap) / CONTACT;

          const t = tex[p];
          let glint = 0;
          if (t === 255) {
            if (lit > 0.55) glint = GLINT_GAIN * (lit - 0.55) * 255;
          } else {
            shade *= 0.9 + (t / 254) * 0.2;
          }
          const tint = v;
          // Shadows run warm, as they do in real sand: blue falls away first.
          const r = tintR[tint] * shade + glint;
          const gg = tintG[tint] * shade * (0.9 + 0.1 * shade) + glint;
          const b = tintB[tint] * shade * (0.75 + 0.25 * shade) + glint;
          pixels[p] =
            ((Math.round(cover * 255) << 24) |
              ((b > 255 ? 255 : b) << 16) |
              ((gg > 255 ? 255 : gg) << 8) |
              (r > 255 ? 255 : r)) >>>
            0;
        }
      }
      g.sandCtx.putImageData(g.image, 0, 0, px0, py0, px1 - px0, py1 - py0);
    };

    /** The display stream, its landing glow and the glints on the sand, in the glass's own frame. */
    const drawStream = (g: Glass, alpha: number): void => {
      const s = g.streamS;
      if (s === 0) return;
      const ps = g.ps;
      const sz = 0.55 * (g.cellX + g.cellY);
      const unit = Math.max(1, ctx.dpr);
      const reach = 0.05 * g.hi;
      c2d.globalAlpha = 0.96;
      c2d.fillStyle = grainFill;
      for (let k = 0; k < g.np; k++) {
        const o = k * POOL_STRIDE;
        const bounce = ps[o + 4] === 1;
        const d = ps[o] + ps[o + 1] * alpha * tick;
        const size = sz * ps[o + 5];
        // A falling grain is a touch longer than it is wide: it is moving.
        const len = bounce ? size : size + Math.max(0, ps[o + 1]) * 0.0045;
        c2d.fillRect(ps[o + 2] - size / 2, s * d - len / 2, size, len);
      }
      // A few grains catch the lamp as they pass through its light.
      c2d.fillStyle = '#fff6dc';
      for (let k = 0; k < g.np; k++) {
        const o = k * POOL_STRIDE;
        const at = ps[o + 3];
        if (at < 0) continue;
        const d = ps[o] + ps[o + 1] * alpha * tick;
        const near = (d - at) / reach;
        const lit = Math.exp(-near * near);
        if (lit < 0.1) continue;
        const size = sz * (1.1 + 0.9 * lit);
        const x = ps[o + 2];
        const y = s * d;
        c2d.globalAlpha = 0.85 * lit;
        c2d.fillRect(x - size / 2, y - size / 2, size, size);
        c2d.globalAlpha = 0.3 * lit;
        c2d.fillRect(x - size * 0.9, y - unit * 0.3, size * 1.8, unit * 0.6);
        c2d.fillRect(x - unit * 0.3, y - size * 0.9, unit * 0.6, size * 1.8);
      }
      c2d.globalAlpha = 1;
      // Where it lands, the heap brightens a little.
      if (g.glow > 0.01) {
        const rg = g.r * 0.34;
        c2d.globalCompositeOperation = 'lighter';
        c2d.globalAlpha = Math.min(0.5, g.glow * 0.5);
        c2d.drawImage(lightSprite, -rg, s * g.landD - rg, 2 * rg, 2 * rg);
        c2d.globalCompositeOperation = 'source-over';
        c2d.globalAlpha = 1;
      }
    };

    /** Slow glints on the surfaces of the sand, like light catching quartz. */
    const drawTwinkles = (g: Glass): void => {
      if (g.calm < 0.02) return;
      const s = g.streamS;
      if (s === 0) return;
      const tw = g.tw;
      const unit = Math.max(1, ctx.dpr);
      const rg = 3.2 * unit;
      for (let k = 0; k < TWINKLES; k++) {
        const o = k * TWINKLE_STRIDE;
        if (tw[o + 3] <= 0) continue;
        const col = tw[o];
        const row = surfaceRow(g, col, tw[o + 1] === 1);
        if (row < 0) continue;
        const life = Math.sin((Math.PI * tw[o + 2]) / tw[o + 3]);
        const a = 0.55 * life * life * g.calm;
        const x = (col + 0.5 - g.w / 2) * g.cellX;
        const y = (row + 0.5 - g.h / 2) * g.cellY - s * 0.5 * g.cellY;
        c2d.globalCompositeOperation = 'lighter';
        c2d.globalAlpha = a;
        c2d.drawImage(lightSprite, x - rg, y - rg, 2 * rg, 2 * rg);
        c2d.globalCompositeOperation = 'source-over';
        c2d.globalAlpha = a * 0.7;
        c2d.fillStyle = '#fff6dc';
        c2d.fillRect(x - rg, y - unit * 0.3, 2 * rg, unit * 0.6);
        c2d.fillRect(x - unit * 0.3, y - rg, unit * 0.6, 2 * rg);
      }
      c2d.globalAlpha = 1;
    };

    const drawGlass = (g: Glass, alpha: number): void => {
      const angle = g.theta + (g.tweenOn || g.dragging ? 0 : g.omega * alpha * tick);
      // The glass looks the same upside down, so the frame is drawn at the
      // nearest upright and only the sand turns all the way round.
      const frame = angle - Math.PI * Math.round(angle / Math.PI);
      const still = Math.abs(frame) < 0.002;
      const lift = g.baseY - g.hs / 2 - g.cy;
      const cx = Math.round(g.x);
      const cy = still ? Math.round(g.cy) : g.cy;

      // The shadow stays on the table and softens as the glass leaves it.
      const sin = Math.abs(Math.sin(angle));
      const cos = Math.abs(Math.cos(angle));
      const hw = 1.2 * g.r * cos + 1.05 * (g.hs / 2) * sin;
      const air = clamp(lift / (2 * g.r), 0, 1);
      const spread = 1 + 0.35 * air + 0.08 * g.hover;
      const shadowY = g.baseY - 0.05 * g.r;
      c2d.globalAlpha = (0.78 - 0.4 * air) * (1 - 0.1 * g.hover);
      c2d.drawImage(
        shadowSprite,
        g.x - hw * spread,
        shadowY - 0.17 * g.r * spread,
        2 * hw * spread,
        0.34 * g.r * spread,
      );
      c2d.globalAlpha = 0.5 - 0.25 * air;
      c2d.drawImage(shadowSprite, g.x - hw * 0.62, shadowY - 0.08 * g.r, hw * 1.24, 0.18 * g.r);
      c2d.globalAlpha = 1;

      paintSand(g, angle);

      c2d.save();
      c2d.translate(cx, cy);
      c2d.rotate(frame);
      c2d.drawImage(g.back, -g.back.width / 2, -g.back.height / 2);
      c2d.restore();

      c2d.save();
      c2d.translate(cx, cy);
      c2d.rotate(angle);
      c2d.drawImage(g.sand, -g.pw / 2, -g.ph / 2);
      drawStream(g, alpha);
      drawTwinkles(g);
      c2d.restore();

      c2d.save();
      c2d.translate(cx, cy);
      c2d.rotate(frame);
      c2d.drawImage(g.front, -g.front.width / 2, -g.front.height / 2);
      // The lamp's highlight stays where the lamp is, so that as the glass
      // turns, the light slides across the curved glass.
      c2d.clip(g.bulb);
      c2d.rotate(-frame);
      c2d.globalCompositeOperation = 'lighter';
      c2d.translate(-0.4 * g.r, -0.12 * g.hs);
      c2d.rotate(0.14);
      c2d.globalAlpha = 0.2;
      c2d.drawImage(lightSprite, -0.16 * g.r, -0.46 * g.hs, 0.32 * g.r, 0.92 * g.hs);
      c2d.globalAlpha = 0.34;
      c2d.drawImage(lightSprite, -0.04 * g.r, -0.4 * g.hs, 0.08 * g.r, 0.8 * g.hs);
      c2d.restore();

      // In One at a time the glasses that are not running are a little dimmer.
      const dim = 0.17 * lever.shown * (1 - g.spot);
      if (dim > 0.004) {
        c2d.save();
        c2d.translate(cx, cy);
        c2d.rotate(frame);
        c2d.globalAlpha = dim;
        c2d.fillStyle = '#0a0604';
        c2d.fill(g.body);
        c2d.restore();
      }
    };

    /** The dial and the lever, drawn on the table at the lower right. */
    const drawControls = (): void => {
      const u = ctx.dpr;
      const r = dial.r;
      const mid = dialBase.width / 2;
      c2d.globalAlpha = 1;
      c2d.font = controlFont;
      c2d.letterSpacing = `${1.2 * u}px`;
      c2d.textBaseline = 'middle';

      /* The Time dial. */
      c2d.drawImage(dialBase, dial.x - mid, dial.y - mid);
      c2d.drawImage(dialScale, dial.x - mid, dial.y - mid);
      // The run of the scale that is turned on, in lit brass.
      const a = dialAngle(dial.feel.shown);
      if (dial.feel.glint > 0.02) {
        // The mark it has just clicked to catches the light for a moment.
        const to = dialAngle(dial.norm);
        c2d.strokeStyle = `rgba(255, 226, 160, ${dial.feel.glint})`;
        c2d.lineWidth = 2.6 * u;
        c2d.lineCap = 'round';
        c2d.beginPath();
        c2d.moveTo(dial.x + Math.cos(to) * r * 1.27, dial.y + Math.sin(to) * r * 1.27);
        c2d.lineTo(dial.x + Math.cos(to) * r * 1.44, dial.y + Math.sin(to) * r * 1.44);
        c2d.stroke();
      }
      const lit = Math.max(dial.hover, dial.press, dial.flash);
      c2d.strokeStyle = `rgba(240,200,120,${0.55 + 0.35 * lit})`;
      c2d.lineWidth = 2 * u;
      c2d.lineCap = 'round';
      c2d.beginPath();
      c2d.arc(dial.x, dial.y, r * 1.2, DIAL_START, Math.max(DIAL_START + 0.001, a));
      c2d.stroke();
      const scale = 1 - 0.05 * dial.press;
      c2d.save();
      c2d.translate(dial.x, dial.y);
      c2d.scale(scale, scale);
      c2d.rotate(a + Math.PI / 2);
      c2d.drawImage(dialBody, -mid, -mid);
      c2d.rotate(-(a + Math.PI / 2));
      c2d.drawImage(dialLight, -mid, -mid);
      c2d.restore();
      c2d.textAlign = 'center';
      c2d.fillStyle = 'rgba(224, 180, 106, 0.66)';
      const text = `TIME  ${timeLabel(TIMES[timeIndex()])}`;
      const half = c2d.measureText(text).width / 2;
      const x = Math.max(half + 4 * u, Math.min(ctx.width - half - 4 * u, dial.x));
      c2d.fillText(text, x, dial.y + r * 1.62);

      /* The Run lever: a bat on a brass bezel, thrown up for Together and down for One at a time. */
      const e = lever.shown * lever.shown * (3 - 2 * lever.shown);
      c2d.drawImage(dialBase, lever.x - mid, lever.y - mid);
      c2d.drawImage(leverBezel, lever.x - mid, lever.y - mid);
      const phi = Math.PI * e;
      const reach = 0.78 * r;
      const tipX = lever.x + 0.16 * r * Math.sin(phi);
      const tipY = lever.y - Math.cos(phi) * reach;
      c2d.lineCap = 'round';
      c2d.strokeStyle = 'rgba(8, 5, 1, 0.75)';
      c2d.lineWidth = r * 0.26;
      c2d.beginPath();
      c2d.moveTo(lever.x + 0.04 * r, lever.y + 0.05 * r);
      c2d.lineTo(tipX + 0.05 * r, tipY + 0.07 * r);
      c2d.stroke();
      c2d.strokeStyle = '#a97c30';
      c2d.lineWidth = r * 0.2;
      c2d.beginPath();
      c2d.moveTo(lever.x, lever.y);
      c2d.lineTo(tipX, tipY);
      c2d.stroke();
      c2d.strokeStyle = 'rgba(255, 238, 190, 0.7)';
      c2d.lineWidth = r * 0.05;
      c2d.beginPath();
      c2d.moveTo(lever.x - 0.05 * r, lever.y);
      c2d.lineTo(tipX - 0.05 * r, tipY);
      c2d.stroke();
      const kr = knobSprite.width / 2;
      const grow = 1 + 0.3 * Math.sin(phi);
      c2d.drawImage(knobSprite, tipX - kr * grow, tipY - kr * grow, 2 * kr * grow, 2 * kr * grow);
      c2d.fillStyle = 'rgba(255, 236, 190, 0.2)';
      if (lever.hover > 0.01) {
        c2d.globalAlpha = 0.25 * lever.hover;
        c2d.beginPath();
        c2d.arc(lever.x, lever.y, r * 0.97, 0, TAU);
        c2d.fill();
        c2d.globalAlpha = 1;
      }
      // The two engravings: the one the lever points at is lit.
      c2d.textAlign = 'left';
      c2d.fillStyle = `rgba(224, 180, 106, ${0.88 - 0.5 * e})`;
      c2d.fillText('TOGETHER', lever.textX, lever.y - 0.72 * r);
      c2d.fillStyle = `rgba(224, 180, 106, ${0.38 + 0.5 * e})`;
      c2d.fillText('ONE AT A TIME', lever.textX, lever.y + 0.72 * r);
    };

    const drawTable = (alpha: number): void => {
      c2d.globalAlpha = 1;
      c2d.drawImage(tableSprite, 0, 0);
      // In One at a time the running glass stands in a warm pool of light on the table.
      c2d.globalCompositeOperation = 'lighter';
      for (let i = 0; i < count; i++) {
        const g = glasses[i];
        const lamp = 0.5 * g.spot * lever.shown;
        if (lamp < 0.01) continue;
        c2d.globalAlpha = lamp;
        c2d.drawImage(warmSprite, g.x - 2.5 * g.r, g.baseY - 0.7 * g.r, 5 * g.r, 1.3 * g.r);
        c2d.globalAlpha = lamp * 0.4;
        c2d.drawImage(warmSprite, g.x - 1.5 * g.r, g.baseY - g.hs * 0.9, 3 * g.r, g.hs * 1.0);
      }
      c2d.globalCompositeOperation = 'source-over';
      c2d.globalAlpha = 1;
      // Glasses at rest first, so one being turned passes in front of its neighbours.
      for (let pass = 0; pass < 2; pass++) {
        for (let i = 0; i < count; i++) {
          const g = glasses[i];
          const moving = g.tweenOn || g.dragging || Math.abs(g.theta - g.goal * Math.PI) > 0.02;
          if (moving === (pass === 1)) drawGlass(g, alpha);
        }
      }
    };

    const render = (alpha: number): void => {
      drawTable(alpha);
      drawControls();
    };

    const instance: ToyInstance = {
      update,
      render,
      resize: layout,
      picture() {
        drawTable(1);
        const picture = copyCanvas(ctx.canvas);
        // Put back before the next frame, or the dial would blink.
        drawControls();
        return picture;
      },
      dispose: stopFlip,
    };
    return instance;
  },
});
