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
/** The medium glass takes about this long to run through at Flow 1. */
const MEDIUM_SECONDS = 75;
const MEDIUM_SCALE = 0.78;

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

interface Glass {
  /* Layout, in device pixels. */
  x: number;
  baseY: number;
  hs: number;
  r: number;
  hi: number;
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
    'Hourglasses of different heights, already running. Click one to flip it, drag it round by hand, or roll the wheel to tip it.',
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
      help: 'How fast the sand runs. At 1x the middle glass takes about a minute and a quarter.',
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
    let cell = 2;
    let sandKey = '';
    let held = -1;
    let startX = 0;
    let startY = 0;
    let tick = 1 / 60;
    let flipSide = false;
    // Grain colours: 8 tints, then the same 8 lifted, for grains on a surface.
    const lut = new Uint32Array(17);

    const buildLut = (): void => {
      sandKey = params.str('sand');
      const base = SANDS[sandKey] ?? SANDS.golden;
      for (let k = 0; k < 8; k++) {
        const tone = 0.8 + 0.06 * k;
        // A touch of warm and cool as well, so the tints are not just brightness.
        const warm = (k % 3) - 1;
        for (let lift = 0; lift < 2; lift++) {
          const f = tone * (lift ? 1.16 : 1);
          const r = clamp(base[0] * f + warm * 4, 0, 255);
          const g = clamp(base[1] * f, 0, 255);
          const b = clamp(base[2] * f - warm * 4, 0, 255);
          lut[1 + k + lift * 8] =
            (0xff000000 | (Math.round(b) << 16) | (Math.round(g) << 8) | Math.round(r)) >>> 0;
        }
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
            break;
          }
        }
      }
    };

    /** Fill the top bulb flat, then let the automaton run until `split` of it remains. */
    const seedSand = (g: Glass, split: number): void => {
      const { w, cells, mask, rows } = g;
      cells.fill(0);
      rows.fill(0);
      let capacity = 0;
      for (let y = 0; y < g.neckRow; y++) {
        for (let x = 0; x < w; x++) if (mask[y * w + x] !== 0) capacity++;
      }
      g.total = Math.round(FILL * capacity);
      let placed = 0;
      for (let y = g.neckRow - 1; y >= 0 && placed < g.total; y--) {
        for (let x = 0; x < w && placed < g.total; x++) {
          const i = y * w + x;
          if (mask[i] === 0) continue;
          cells[i] = 1 + Math.floor(rnd() * 8);
          rows[y]++;
          placed++;
        }
      }
      g.dir = 2;
      const keep = Math.round(split * g.total);
      for (let steps = 0; steps < 30000; steps++) {
        step(g, 1);
        if ((steps & 3) === 3) {
          let top = 0;
          for (let y = 0; y < g.neckRow; y++) top += rows[y];
          if (top <= keep) break;
        }
      }
      g.dirty = true;
    };

    /* ---- painting the sprites ---- */

    const brass = (c: CanvasRenderingContext2D, x0: number, x1: number): CanvasGradient => {
      const grad = c.createLinearGradient(x0, 0, x1, 0);
      grad.addColorStop(0, '#6b4a18');
      grad.addColorStop(0.1, '#c79c4b');
      grad.addColorStop(0.28, '#f3d995');
      grad.addColorStop(0.5, '#d8ae5f');
      grad.addColorStop(0.78, '#9a7229');
      grad.addColorStop(1, '#5a3d12');
      return grad;
    };

    /** A cap seen from just above: a band with a curved lower edge, and a lit face. */
    const paintCap = (
      c: CanvasRenderingContext2D,
      r: number,
      yEdge: number,
      face: number,
      hasFace: boolean,
    ): void => {
      const t = CAP_THICK * r;
      const ry = CAP_RY * r;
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
      const shade = c.createLinearGradient(0, yEdge, 0, yEdge + t + ry);
      shade.addColorStop(0, 'rgba(255, 240, 200, 0.28)');
      shade.addColorStop(0.35, 'rgba(255, 240, 200, 0)');
      shade.addColorStop(1, 'rgba(30, 18, 4, 0.5)');
      c.fillStyle = shade;
      c.fillRect(-r, yEdge, 2 * r, t + ry);
      c.restore();
      c.strokeStyle = 'rgba(40, 24, 6, 0.65)';
      c.lineWidth = Math.max(1, ctx.dpr);
      c.beginPath();
      c.ellipse(0, yEdge + t, r - 0.5, ry, 0, 0, Math.PI);
      c.stroke();
      if (!hasFace) return;
      // The top face: a lit rim and a darker plate set into it.
      const f = c.createLinearGradient(-r, face - ry, r, face + ry);
      f.addColorStop(0, '#fbe8b0');
      f.addColorStop(0.45, '#d8ae5f');
      f.addColorStop(1, '#7a561f');
      c.fillStyle = f;
      c.beginPath();
      c.ellipse(0, face, r, ry, 0, 0, TAU);
      c.fill();
      c.fillStyle = 'rgba(48, 30, 8, 0.4)';
      c.beginPath();
      c.ellipse(0, face + ry * 0.04, r * 0.84, ry * 0.76, 0, 0, TAU);
      c.fill();
      c.strokeStyle = 'rgba(255, 238, 190, 0.5)';
      c.lineWidth = Math.max(1, ctx.dpr * 0.8);
      c.beginPath();
      c.ellipse(0, face + ry * 0.04, r * 0.84, ry * 0.76, 0, Math.PI * 0.05, Math.PI * 0.95);
      c.stroke();
    };

    /** A turned pillar: a rod with three beads, lit from the upper left. */
    const paintPillar = (
      c: CanvasRenderingContext2D,
      x: number,
      top: number,
      bottom: number,
      r: number,
    ): void => {
      const pw = PILLAR_W * r;
      const rod = pw * 0.62;
      c.fillStyle = brass(c, x - rod / 2, x + rod / 2);
      c.fillRect(x - rod / 2, top, rod, bottom - top);
      for (const at of [0.08, 0.3, 0.5, 0.7, 0.92]) {
        const y = lerp(top, bottom, at);
        const big = at === 0.5;
        const bw = pw * (big ? 1.5 : 1.15);
        const bh = pw * (big ? 1.7 : 0.8);
        c.fillStyle = brass(c, x - bw / 2, x + bw / 2);
        c.beginPath();
        c.roundRect(x - bw / 2, y - bh / 2, bw, bh, bh * 0.4);
        c.fill();
      }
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
      const half = (g.w * cell) / 2;
      const neck = (1.5 * cell) / half;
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
      tint.addColorStop(0, 'rgba(170, 215, 235, 0.13)');
      tint.addColorStop(0.5, 'rgba(150, 200, 225, 0.05)');
      tint.addColorStop(1, 'rgba(120, 170, 200, 0.1)');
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

    /** Work out where each glass stands and rebuild everything sized by it. */
    const layout = (): void => {
      const n = Math.round(params.num('glasses'));
      const keep = n === count;
      count = n;
      const W = ctx.width;
      const H = ctx.height;
      cell = 2 * Math.max(1, Math.round(ctx.dpr));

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
        // An odd count of rows and columns gives one centre row for the neck
        // and a middle column for the stream to fall down.
        let rows = Math.max(15, Math.round((hsWanted - cap) / cell));
        if (rows % 2 === 0) rows++;
        let cols = Math.max(9, Math.round((2 * BODY * r) / cell));
        if (cols % 2 === 0) cols++;
        g.r = r;
        g.hi = rows * cell;
        g.hs = g.hi + cap;
        g.x = x + r;
        g.baseY = baseY;
        x += 2 * r + gap * tallest;

        const resized = !keep || g.w !== cols || g.h !== rows || g.cells.length === 0;
        const old = { cells: g.cells, w: g.w, h: g.h };
        g.w = cols;
        g.h = rows;
        g.neckRow = (rows - 1) / 2;
        g.sand.width = cols;
        g.sand.height = rows;
        if (resized) {
          g.cells = new Uint8Array(cols * rows);
          g.mask = new Uint8Array(cols * rows);
          g.rows = new Uint16Array(rows);
          g.lock = new Uint16Array(cols * rows);
          g.image = g.sandCtx.createImageData(cols, rows);
          g.pixels = new Uint32Array(g.image.data.buffer);
        }
        // The shape of the glass, as cells. The one centre row is the neck.
        const half = (cols * cell) / 2;
        const neck = (1.5 * cell) / half;
        let neckCells = 0;
        for (let y = 0; y < rows; y++) {
          const wide = half * profile((y + 0.5) / rows, neck);
          for (let cx = 0; cx < cols; cx++) {
            const inside = Math.abs((cx + 0.5 - cols / 2) * cell) < wide;
            g.mask[y * cols + cx] = inside ? (y === g.neckRow ? 2 : 1) : 0;
            if (inside && y === g.neckRow) neckCells++;
          }
        }
        if (resized) {
          if (keep && old.cells.length > 0) {
            // A resize: carry the sand over by position, so the window can be
            // dragged larger without the glasses starting again.
            g.rows.fill(0);
            for (let y = 0; y < rows; y++) {
              const oy = Math.min(old.h - 1, Math.floor(((y + 0.5) / rows) * old.h));
              for (let cx = 0; cx < cols; cx++) {
                const ox = Math.min(old.w - 1, Math.floor(((cx + 0.5) / cols) * old.w));
                const v = old.cells[oy * old.w + ox];
                if (v !== 0 && g.mask[y * cols + cx] !== 0) {
                  g.cells[y * cols + cx] = v;
                  g.rows[y]++;
                }
              }
            }
            let capacity = 0;
            for (let y = 0; y < g.neckRow; y++) {
              for (let cx = 0; cx < cols; cx++) if (g.mask[y * cols + cx] !== 0) capacity++;
            }
            g.total = Math.round(FILL * capacity);
            g.dirty = true;
          } else {
            g.theta = 0;
            g.omega = 0;
            g.goal = 0;
            g.tweenOn = false;
            g.nudge = 0;
            seedSand(g, SPLITS[i]);
          }
        }
        // Pace: the neck passes `p` of its grains each step, so the glass runs
        // through in about the time wanted. Small glasses run quicker, tall ones slower.
        const seconds = MEDIUM_SECONDS * Math.pow(SCALES[i] / MEDIUM_SCALE, 1.5);
        // A neck cell refills the step after it empties, so each one passes
        // p / (1 + p) grains a step, not p.
        const rate = Math.min(0.45, g.total / (Math.max(1, neckCells) * BASE_RATE * seconds));
        g.pass = clamp(rate / (1 - rate), 0.02, 1);
        g.cy = g.baseY - g.hs / 2;
        g.dirty = true;
        paintGlass(g);
      }
      if (!keep) held = -1;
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
      if (held < 0 && pointer.pressed && hit >= 0) {
        held = hit;
        startX = pointer.x;
        startY = pointer.y;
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
          g.nudge = clamp(g.nudge + Math.sign(pointer.notches) * NUDGE, -4 * NUDGE, 4 * NUDGE);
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
          g.dirty = true;
        }

        g.acc += BASE_RATE * flow * dt;
        const steps = Math.min(MAX_STEPS, Math.floor(g.acc));
        g.acc = Math.min(g.acc - steps, 1);
        for (let k = 0; k < steps; k++) step(g, g.pass);
        if (steps > 0) g.dirty = true;
      }
    };

    /** Write the grains into the glass's pixel buffer, brighter where they meet the air. */
    const paintSand = (g: Glass): void => {
      const { w, h, cells, mask, pixels } = g;
      const dx = DX[g.dir];
      const dy = DY[g.dir];
      for (let y = 0; y < h; y++) {
        const ny = y - dy;
        const rowOk = ny >= 0 && ny < h;
        for (let x = 0; x < w; x++) {
          const i = y * w + x;
          const v = cells[i];
          if (v === 0) {
            pixels[i] = 0;
            continue;
          }
          const nx = x - dx;
          let open = false;
          if (rowOk && nx >= 0 && nx < w) {
            const j = ny * w + nx;
            open = cells[j] === 0 && mask[j] !== 0;
          }
          pixels[i] = lut[open ? v + 8 : v];
        }
      }
      g.sandCtx.putImageData(g.image, 0, 0);
      g.dirty = false;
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

      if (g.dirty) paintSand(g);

      c2d.save();
      c2d.translate(cx, cy);
      c2d.rotate(frame);
      c2d.drawImage(g.back, -g.back.width / 2, -g.back.height / 2);
      c2d.restore();

      c2d.save();
      c2d.translate(cx, cy);
      c2d.rotate(angle);
      // Crisp grains when the glass is upright, smoothed ones while it turns.
      c2d.imageSmoothingEnabled = !(still || Math.abs(frame) > Math.PI / 2 - 0.002);
      c2d.drawImage(g.sand, (-g.w * cell) / 2, -g.hi / 2, g.w * cell, g.hi);
      c2d.restore();
      c2d.imageSmoothingEnabled = true;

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
