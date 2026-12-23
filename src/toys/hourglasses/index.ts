import { TAU, clamp, damp, defineToy, lerp, type ToyInstance } from '@sdk';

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
/**
 * A glass of scale 0.78 is aimed at this many seconds for a full pour at Flow
 * 1, and the others scale with height to the power 1.5. Measured on the
 * automaton: about 47 s at scale 0.58, 74 s at 0.78 and 110 s at 1.0, the
 * tallest, which is the middle glass of the default three.
 */
const MEDIUM_SECONDS = 75;
const MEDIUM_SCALE = 0.78;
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

/** Cellular-automaton steps per second at Flow 1. The neck, not this, sets the pace. */
const BASE_RATE = 150;
/** Most steps one tick may run, so a high Flow cannot starve the frame. */
const MAX_STEPS = 40;
/** Fraction of one bulb's cells that the sand fills, so a bulb is never brim full. */
const FILL = 0.62;

/** The 8 gravity directions in a glass's own frame, y down. Neighbours are the alternates. */
const DX = [1, 1, 0, -1, -1, -1, 0, 1];
const DY = [0, 1, 1, 1, 0, -1, -1, -1];
const EIGHTH = Math.PI / 4;

/* Glass proportions, as fractions of the cap radius R. */
const BODY = 0.74;
const CAP_THICK = 0.14;
const CAP_RY = 0.09;
const PILLAR_X = 0.86;
const PILLAR_W = 0.06;
const SHOULDER = 0.14;
const BULGE = 0.9;

/** Seconds a flip takes, and how far the settle overshoots (easeOutBack's c1). */
const FLIP_SECONDS = 0.7;
const OVERSHOOT = 0.75;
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
  pass: number;
  total: number;
  dirty: boolean;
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
    pass: 0,
    total: 0,
    dirty: true,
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

export default defineToy({
  id: 'hourglasses',
  name: 'Hourglasses',
  blurb:
    'Hourglasses of different heights, each already pouring at a different stage. Click one to flip it, drag it round by hand, or roll the wheel to tip it.',
  author: 'OK Studio',
  tags: ['2d', 'calm', 'sand'],
  accent: ACCENT,
  surface: '2d',
  tickRate: 60,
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
      id: 'flow',
      type: 'range',
      label: 'Flow',
      min: 0.25,
      max: 4,
      step: 0.05,
      default: 1,
      unit: 'x',
      help: 'How fast the sand runs. At 1x a full pour takes about 50 seconds for the shortest of the three default glasses and 110 for the tallest, and taller glasses take longer.',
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
    };

    /* ---- the grain automaton ---- */

    /** One step: every grain tries to move one cell along gravity, then sideways-down. */
    const step = (g: Glass, throttle: number): void => {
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
          // The neck lets only a fraction of grains through each step: that is
          // what turns a fast automaton into a slow, steady trickle.
          if (mask[i] === 2 && rnd() > throttle) continue;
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
    const seedSand = (g: Glass, split: number): void => {
      const { w, h, cells, mask, rows } = g;
      const mid = (w - 1) / 2;
      cells.fill(0);
      rows.fill(0);
      g.lock.fill(0);
      g.stamp = 0;
      g.dir = 2;
      const nr = g.neckRow;
      const keep = Math.round(split * g.total);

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
      const flux = g.pass / (1 + g.pass);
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
      const need = Math.max(0, g.total - wanted - streamGuess);
      lo = nr + 1;
      hi = h + w;
      while (lo < hi) {
        const m = (lo + hi) >> 1;
        if (bottom(m, false) <= need) hi = m;
        else lo = m + 1;
      }
      bottom(lo, true);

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
      for (let k = 0; k < SETTLE_STEPS; k++) step(g, g.pass);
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
      // The shape of the glass, as cells: the neck is 1.5 cells wide, in the
      // one centre row, which is also what sets the pace.
      const neck = 3 / cols;
      let neckCells = 0;
      for (let y = 0; y < rows; y++) {
        const wide = profile((y + 0.5) / rows, neck);
        for (let cx = 0; cx < cols; cx++) {
          const inside = Math.abs((cx + 0.5 - cols / 2) / (cols / 2)) < wide;
          g.mask[y * cols + cx] = inside ? (y === g.neckRow ? 2 : 1) : 0;
          if (inside && y === g.neckRow) neckCells++;
        }
      }
      let capacity = 0;
      for (let y = 0; y < g.neckRow; y++) {
        for (let cx = 0; cx < cols; cx++) if (g.mask[y * cols + cx] !== 0) capacity++;
      }
      g.total = Math.round(FILL * capacity);
      // Pace: the neck passes `p` of its grains each step, so the glass runs
      // through in about the time wanted. Small glasses run quicker, tall ones slower.
      const seconds = MEDIUM_SECONDS * Math.pow(SCALES[i] / MEDIUM_SCALE, 1.5);
      // A neck cell refills the step after it empties, so each one passes
      // p / (1 + p) grains a step, not p.
      const rate = Math.min(0.45, g.total / (Math.max(1, neckCells) * BASE_RATE * seconds));
      g.pass = clamp(rate / (1 - rate), 0.02, 1);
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
      const W = ctx.width;
      const H = ctx.height;

      let sum = 0;
      for (let i = 0; i < n; i++) sum += SCALES[i];
      // Tallest glass: as tall as 66 percent of the window, or as wide as fits.
      const gap = 0.14;
      const tallest = Math.min(0.66 * H, (0.9 * W) / (0.5 * sum + gap * (n - 1)));
      const total = tallest * (0.5 * sum + gap * (n - 1));
      let x = (W - total) / 2;
      const baseY = 0.52 * H + tallest / 2;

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
        paintGlass(g);
      }
      if (reseed) held = -1;
      paintShadow();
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

    const flip = (g: Glass): void => {
      g.goal += 1;
      g.tweenFrom = g.theta;
      g.tweenT = 0;
      g.tweenOn = true;
      g.nudge = 0;
      g.nudgeT = 0;
      // A flip started mid-turn has less far to go, so it takes less time.
      g.tweenDur = FLIP_SECONDS * clamp(Math.abs(g.goal * Math.PI - g.theta) / Math.PI, 0.5, 1.2);
    };

    const stopFlip = params.onAction('flip', () => {
      for (let i = 0; i < count; i++) {
        glasses[i].delay = 0.001 + i * 0.09;
      }
    });

    layout();
    buildLut();

    const update = (dt: number): void => {
      tick = dt;
      if (Math.round(params.num('glasses')) !== count) layout();
      if (params.str('sand') !== sandKey) buildLut();
      const flow = params.num('flow');
      const dpr = ctx.dpr;

      const hit = pointer.inside || held >= 0 ? pick(pointer.x, pointer.y) : -1;

      /* Press, drag and release. A press that never travels is a click: a flip. */
      // Where the press began, not where the pointer is when the tick runs: a
      // hand that moved on before the tick would otherwise lose its first travel.
      const pressHit = held < 0 && pointer.pressed ? pick(pointer.pressX, pointer.pressY) : -1;
      if (pressHit >= 0) {
        held = pressHit;
        startX = pointer.pressX;
        startY = pointer.pressY;
        glasses[held].dragging = false;
      }
      if (held >= 0) {
        const g = glasses[held];
        if (pointer.released || !pointer.primary) {
          if (!g.dragging) {
            flip(g);
          } else {
            // Spring to whichever upright is nearer, counting where it is heading.
            g.goal = Math.round((g.theta + clamp(g.omega, -12, 12) * 0.12) / Math.PI);
            g.omega = clamp(g.omega, -12, 12);
          }
          g.dragging = false;
          held = -1;
        } else {
          if (!g.dragging && Math.hypot(pointer.x - startX, pointer.y - startY) > DRAG_PX * dpr) {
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
            const dx = pointer.x - g.x;
            const dy = pointer.y - g.cy;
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
          const next = g.tweenFrom + (goal - g.tweenFrom) * flipEase(u);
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

        g.acc += BASE_RATE * flow * dt;
        const steps = Math.min(MAX_STEPS, Math.floor(g.acc));
        g.acc = Math.min(g.acc - steps, 1);
        for (let k = 0; k < steps; k++) step(g, g.pass);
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
      const { w, h, cells, mask, dens, slopeX, slopeY, tex, halfPx, pixels, pw } = g;
      const full = g.dirty || !(Math.abs(angle - g.litAngle) < 0.003);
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

      // The smoothed field: grains over glass cells in each 3x3, so the sand
      // stays solid right up to the walls.
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          let n = 0;
          let s = 0;
          for (let j = -1; j <= 1; j++) {
            const yy = y + j;
            if (yy < 0 || yy >= h) continue;
            for (let i = -1; i <= 1; i++) {
              const xx = x + i;
              if (xx < 0 || xx >= w) continue;
              const c = yy * w + xx;
              if (mask[c] === 0) continue;
              n++;
              if (cells[c] !== 0) s++;
            }
          }
          dens[y * w + x] = n > 0 ? s / n : 0;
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
          if (v !== 0 && dens[near] < LONE) {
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
      c2d.restore();

      c2d.save();
      c2d.translate(cx, cy);
      c2d.rotate(frame);
      c2d.drawImage(g.front, -g.front.width / 2, -g.front.height / 2);
      c2d.restore();
    };

    const render = (alpha: number): void => {
      c2d.globalAlpha = 1;
      c2d.drawImage(tableSprite, 0, 0);
      // Glasses at rest first, so one being turned passes in front of its neighbours.
      for (let pass = 0; pass < 2; pass++) {
        for (let i = 0; i < count; i++) {
          const g = glasses[i];
          const moving = g.tweenOn || g.dragging || Math.abs(g.theta - g.goal * Math.PI) > 0.02;
          if (moving === (pass === 1)) drawGlass(g, alpha);
        }
      }
    };

    const instance: ToyInstance = {
      update,
      render,
      resize: layout,
      dispose: stopFlip,
    };
    return instance;
  },
});
