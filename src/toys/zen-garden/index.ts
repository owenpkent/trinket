import { TAU, clamp, defineToy, lerp, smoothstep, type ToyInstance } from '@sdk';

/** Sand colours: the flat colour, as 0..255 channels. */
const SANDS: Record<string, readonly [number, number, number]> = {
  pale: [238, 223, 192],
  golden: [219, 176, 104],
  rose: [229, 184, 172],
  white: [244, 240, 232],
  slate: [160, 167, 176],
  charcoal: [84, 86, 94],
};

/* Lengths below are CSS pixels; they are scaled by the pixel ratio in use. */

/** Aim for cells this big, and never more than MAX_CELLS of them. */
const CELL_CSS = 1;
const MAX_CELLS = 800_000;
/** Distance between rake tines. */
const SPACING = 14;
/** A tine's groove is this wide (radius), and its piled ridge ends here. */
const GROOVE = 4;
const REACH = 7.6;
/** Depth of a groove and height of the ridge beside it, in height units. */
const DEPTH = 1;
const RIDGE = 0.62;
/** How hard one stamp pulls the sand toward the profile. */
const GRIP = 1;
/**
 * The stroke direction is read off the path this far back, so a hand's tremor
 * and the whole-pixel steps of a mouse do not shake the tines. It then eases
 * toward that over about TURN of travel.
 */
const LOOK_BACK = 30;
const TURN = 16;
const HISTORY = 160;
/** The garden is raked in lines this far apart and rings this far apart. */
const MIN_TINES = 1;
const MAX_TINES = 9;
const MAX_STONES = 5;

/** Smoothing brush (right-drag), radius and per-stamp strength. */
const BRUSH = 22;
const BRUSH_GRIP = 0.4;

/** Seconds the cursor preview stays bright after a wheel notch. */
const FLASH = 0.4;
/** Seconds the "Smooth it over" front takes to cross the garden. */
const SWEEP = 0.8;
/** How far behind the front the sand is still softening. */
const SWEEP_BAND = 60;
/** A resize this soon after opening is the layout settling, not the user. */
const OPENING = 0.5;

/**
 * Shading. The light is a unit vector from the upper left and fairly low, so
 * relief throws shadows. The slope scale is what makes a groove read as deep.
 */
const LIGHT_X = -0.58;
const LIGHT_Y = -0.6;
const LIGHT_Z = 0.55;
const SLOPE = 1.7;
/** A shadow clears this much height per CSS pixel from whatever casts it. */
const SHADOW_RISE = 0.26;
const SHADOW_REACH: readonly number[] = [1.5, 3.5, 6];
const SHADOW_DEPTH = 0.42;
/** Single grains: their relief, their tone, the blotches between them, the glitter. */
const BUMP = 0.085;
const GRAIN = 0.035;
const MOTTLE = 0.022;
const MOTTLE_SIZE = 22;
const GLINT_SHARE = 0.022;
const GLINT_GAIN = 0.55;
const CAVITY = 0.3;
/** Flat sand sits below full brightness, so lit slopes have somewhere to go. */
const EXPOSURE = 0.87;
const SHOULDER = 205;
/** The fill light is cool and the key light warm; on flat sand they add up to 1. */
const AMBIENT: readonly [number, number, number] = [0.47, 0.47, 0.5];
/** Stroke ends remembered, so the next piece of the same stroke can join on. */
const JOINS = 12;

const OUTLINE = 64;

interface Stone {
  x: number;
  y: number;
  /** Where it was last put. A window too small for that holds it at the edge. */
  homeX: number;
  homeY: number;
  /** Mean and largest radius of the outline, in device pixels. */
  mean: number;
  reach: number;
  /** Outline radius at evenly spaced angles from -PI. */
  radii: Float32Array;
  rings: number;
  sprite: HTMLCanvasElement;
  /** Distance from the sprite centre to its edge. */
  half: number;
}

export default defineToy({
  id: 'zen-garden',
  name: 'Zen Garden',
  blurb: "Drag to rake the sand. The wheel sets the rake's width, and right-drag smooths it flat.",
  author: 'OK Studio',
  tags: ['2d', 'tactile', 'calm'],
  accent: '#e2c79a',
  surface: '2d',
  mouse: { right: 'Smooth', wheel: { label: 'Rake' } },
  tickRate: 60,
  panel: 'bar',
  controls: [
    {
      id: 'tines',
      type: 'range',
      label: 'Rake width',
      min: MIN_TINES,
      max: MAX_TINES,
      step: 1,
      default: 5,
    },
    { id: 'stones', type: 'range', label: 'Stones', min: 0, max: MAX_STONES, step: 1, default: 3 },
    {
      id: 'sand',
      type: 'select',
      label: 'Sand',
      default: 'pale',
      options: [
        { value: 'pale', label: 'Pale' },
        { value: 'golden', label: 'Golden' },
        { value: 'rose', label: 'Rose' },
        { value: 'white', label: 'White' },
        { value: 'slate', label: 'Slate' },
        { value: 'charcoal', label: 'Charcoal' },
      ],
    },
    { id: 'smooth', type: 'action', label: 'Smooth it over' },
    { id: 'pattern', type: 'action', label: 'Rake it for me' },
  ],

  setup(ctx) {
    const { c2d, pointer, params, rng } = ctx;

    const sandCanvas = document.createElement('canvas');
    const sandCtx = sandCanvas.getContext('2d');
    if (!sandCtx) throw new Error('Zen Garden: could not create a 2D buffer.');

    /* The height field. Cells are `cell` device pixels wide. */
    let cell = 2;
    let gw = 0;
    let gh = 0;
    let built = '';
    /** One CSS pixel, in cells. */
    let css = 1;
    let h = new Float32Array(0);
    /**
     * The whole garden, as far as the window has ever reached. Its cell size is
     * fixed when the garden is made, whatever the window's becomes, so that no
     * resize can wear it away. Each row is only as long as the widest view that
     * had it, so nothing ever has to be cut off to save memory. `h` is the part
     * in view, and `loaded` is `h` as it was taken from here: only cells that
     * differ from it are written back.
     */
    let kept: Float32Array[] = [];
    let keptCell = 1;
    let loaded = new Float32Array(0);
    /** The person has done something here, so no resize may start it afresh. */
    let touched = false;
    /** The garden was last raked and not smoothed, so new ground comes raked too. */
    let raked = false;
    let grain = new Float32Array(0);
    /** Each grain's own tilt, and the few that catch the light. */
    let bumpX = new Int8Array(0);
    let bumpY = new Int8Array(0);
    let glint = new Uint8Array(0);
    /** Cells to step toward the light for each shadow sample, and for the cavity. */
    const shadowStep = new Int32Array(SHADOW_REACH.length);
    const shadowRise = new Float32Array(SHADOW_REACH.length);
    let around = 1;
    /** Where recent pieces of strokes ended, and which way they were heading. */
    const joinX = new Float64Array(JOINS).fill(NaN);
    const joinY = new Float64Array(JOINS).fill(NaN);
    const joinUx = new Float64Array(JOINS);
    const joinUy = new Float64Array(JOINS);
    let joinNext = 0;
    let image: ImageData = new ImageData(1, 1);
    let pixels = new Uint32Array(0);

    /* Cells touched since the last draw. Empty when min is past max. */
    let dirtyX0 = 0;
    let dirtyY0 = 0;
    let dirtyX1 = -1;
    let dirtyY1 = -1;

    let sand = 'pale';
    let stones: Stone[] = [];
    let stoneCount = -1;

    /* The rake. Tine positions are kept between ticks so a curve sweeps. */
    const prevX = new Float32Array(MAX_TINES);
    const prevY = new Float32Array(MAX_TINES);
    const nowX = new Float32Array(MAX_TINES);
    const nowY = new Float32Array(MAX_TINES);
    let dirX = 1;
    let dirY = 0;
    let lastX = pointer.x;
    let lastY = pointer.y;
    let stroking = false;
    let fresh = false;
    /** The next cut is the first of a stroke, and starts with a round end. */
    let cap = false;
    let strokeTines = 0;
    let held = -1;
    let heldDx = 0;
    let heldDy = 0;
    let flash = 0;
    /* Recent pointer positions, newest last, for reading the heading. */
    const histX = new Float32Array(HISTORY);
    const histY = new Float32Array(HISTORY);
    let histCount = 0;
    let histHead = 0;

    /** Front of the "Smooth it over" sweep in cells, or -1 when idle. */
    let front = -1;
    let sweepFrom = 0;

    const markDirty = (x0: number, y0: number, x1: number, y1: number): void => {
      if (dirtyX1 < dirtyX0) {
        dirtyX0 = x0;
        dirtyY0 = y0;
        dirtyX1 = x1;
        dirtyY1 = y1;
        return;
      }
      if (x0 < dirtyX0) dirtyX0 = x0;
      if (y0 < dirtyY0) dirtyY0 = y0;
      if (x1 > dirtyX1) dirtyX1 = x1;
      if (y1 > dirtyY1) dirtyY1 = y1;
    };
    const markAll = (): void => {
      dirtyX0 = 0;
      dirtyY0 = 0;
      dirtyX1 = gw - 1;
      dirtyY1 = gh - 1;
    };

    /* ----- stones ----- */

    const radiusAt = (stone: Stone, angle: number): number => {
      const f = ((angle + Math.PI) / TAU) * OUTLINE;
      const i = Math.floor(f);
      const t = f - i;
      const a = stone.radii[i % OUTLINE];
      const b = stone.radii[(i + 1) % OUTLINE];
      return a + (b - a) * t;
    };

    /** True when a device-pixel point is on the stone, or within `extra` of it. */
    const onStone = (stone: Stone, x: number, y: number, extra: number): boolean => {
      const dx = x - stone.x;
      const dy = y - stone.y;
      const d2 = dx * dx + dy * dy;
      const limit = stone.reach + extra;
      if (d2 >= limit * limit) return false;
      return Math.sqrt(d2) < radiusAt(stone, Math.atan2(dy, dx)) + extra;
    };

    /** Paint a stone once: a dome lit from the upper left, with its shadow. */
    const paintStone = (stone: Stone): void => {
      const size = Math.ceil(stone.half * 2);
      const canvas = stone.sprite;
      canvas.width = size;
      canvas.height = size;
      const g = canvas.getContext('2d');
      if (!g) return;
      const out = g.createImageData(size, size);
      const px = new Uint32Array(out.data.buffer);
      const centre = size / 2;
      const lift = stone.mean * 0.85;
      const z = new Float32Array(size * size);
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const dx = x + 0.5 - centre;
          const dy = y + 0.5 - centre;
          const q = Math.hypot(dx, dy) / radiusAt(stone, Math.atan2(dy, dx));
          z[y * size + x] = q < 1 ? lift * Math.sqrt(1 - q * q) : 0;
        }
      }
      // Light from the upper left, a little above the surface.
      const lx = -0.55;
      const ly = -0.62;
      const lz = 0.56;
      const shadowX = stone.mean * 0.2;
      const shadowY = stone.mean * 0.26;
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const dx = x + 0.5 - centre;
          const dy = y + 0.5 - centre;
          const dist = Math.hypot(dx, dy);
          const edge = radiusAt(stone, Math.atan2(dy, dx));
          const q = dist / edge;
          const i = y * size + x;
          // A soft shadow thrown to the lower right, and a tight dark line
          // where the stone meets the sand. The stone is composited over it.
          const sx = dx - shadowX;
          const sy = dy - shadowY;
          const sq = Math.hypot(sx, sy) / radiusAt(stone, Math.atan2(sy, sx));
          const soft = 0.42 * (1 - smoothstep(0.8, 1.5, sq));
          const tight = 0.3 * (1 - smoothstep(1.04, 1.2, q));
          const shadow = q < 1 ? 0.5 : 1 - (1 - soft) * (1 - tight);
          let r = 0;
          let gc = 0;
          let b = 0;
          let body = 0;
          if (q < 1.04) {
            const gx =
              (z[y * size + Math.min(size - 1, x + 1)] - z[y * size + Math.max(0, x - 1)]) / 2;
            const gy =
              (z[Math.min(size - 1, y + 1) * size + x] - z[Math.max(0, y - 1) * size + x]) / 2;
            const inv = 1 / Math.sqrt(1 + gx * gx + gy * gy);
            const dot = Math.max(0, (-gx * lx - gy * ly + lz) * inv);
            const rim = 0.55 + 0.45 * smoothstep(0, 0.22, 1 - q);
            const speck = 0.9 + 0.2 * rng.next();
            const lum = (0.1 + 0.9 * dot ** 1.3) * rim * speck;
            const shine = dot ** 28 * 0.25;
            r = clamp(30 + 150 * lum + 255 * shine, 0, 255);
            gc = clamp(30 + 148 * lum + 255 * shine, 0, 255);
            b = clamp(34 + 150 * lum + 255 * shine, 0, 255);
            body = clamp(edge - dist + 0.5, 0, 1);
          }
          const alpha = body + (1 - body) * shadow;
          const mix = alpha > 0 ? body / alpha : 0;
          px[i] =
            ((Math.round(alpha * 255) << 24) |
              (Math.round(b * mix) << 16) |
              (Math.round(gc * mix) << 8) |
              Math.round(r * mix)) >>>
            0;
        }
      }
      g.putImageData(out, 0, 0);
    };

    /* ----- carving ----- */

    /** True when a cell centre is under a stone. */
    const covered = (i: number, j: number): boolean => {
      const x = (i + 0.5) * cell;
      const y = (j + 0.5) * cell;
      for (let k = 0; k < stones.length; k++) {
        if (onStone(stones[k], x, y, 0)) return true;
      }
      return false;
    };

    /**
     * Press a profile into the sand along a segment (cell units): a round
     * groove inside r0 and a ridge of piled grains out to r1. It overwrites,
     * so a new stroke across an old one erases it, as a real rake does.
     *
     * The profile is measured from the segment, not from a point, and the
     * cells behind its start are left alone unless `back` asks for a round end.
     * Stamping points one after another would let the tail of the profile
     * (the ridge) overwrite the groove the tine had just cut.
     *
     * Where a piece starts at the end of an earlier one and turns, the wedge
     * on the outside of the turn belongs to neither, so it is measured from
     * the corner.
     */
    const strip = (
      ax: number,
      ay: number,
      bx: number,
      by: number,
      r0: number,
      r1: number,
      depth: number,
      ridge: number,
      grip: number,
      back: boolean,
      fwd: boolean,
    ): void => {
      let ux = bx - ax;
      let uy = by - ay;
      const length = Math.hypot(ux, uy);
      let joined = false;
      let wx = 0;
      let wy = 0;
      if (length > 1e-6) {
        ux /= length;
        uy /= length;
        let slot = -1;
        for (let n = 0; n < JOINS; n++) {
          if (Math.abs(ax - joinX[n]) < 1e-3 && Math.abs(ay - joinY[n]) < 1e-3) {
            slot = n;
            break;
          }
        }
        if (slot >= 0) {
          joined = true;
          wx = joinUx[slot];
          wy = joinUy[slot];
        } else {
          slot = joinNext;
          joinNext = (joinNext + 1) % JOINS;
        }
        joinX[slot] = bx;
        joinY[slot] = by;
        joinUx[slot] = ux;
        joinUy[slot] = uy;
      } else {
        ux = 1;
        uy = 0;
      }
      const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - r1));
      const x1 = Math.min(gw - 1, Math.ceil(Math.max(ax, bx) + r1));
      const y0 = Math.max(0, Math.floor(Math.min(ay, by) - r1));
      const y1 = Math.min(gh - 1, Math.ceil(Math.max(ay, by) + r1));
      if (x1 < x0 || y1 < y0) return;
      const fade = r1 * 0.9;
      for (let j = y0; j <= y1; j++) {
        const py = j + 0.5 - ay;
        for (let i = x0; i <= x1; i++) {
          const px = i + 0.5 - ax;
          const along = px * ux + py * uy;
          const across = py * ux - px * uy;
          let d: number;
          if (along < 0) {
            if (back) {
              d = Math.hypot(along, across);
              if (d >= r0) continue;
            } else if (joined && px * wx + py * wy > 0) {
              d = Math.hypot(along, across);
            } else {
              continue;
            }
          } else if (along > length) {
            if (!fwd) continue;
            d = Math.hypot(along - length, across);
            // A round end for the groove only. The ridge is left to the next
            // piece, which would otherwise find grains piled across its way.
            if (d >= r0) continue;
          } else {
            d = across < 0 ? -across : across;
          }
          if (d >= r1) continue;
          if (stones.length > 0 && covered(i, j)) continue;
          let target: number;
          if (d < r0) {
            const t = d / r0;
            target = -depth * (1 - t * t);
          } else {
            target = ridge * Math.sin((Math.PI * (d - r0)) / (r1 - r0));
          }
          const g = d < fade ? grip : grip * (1 - smoothstep(fade, r1, d));
          const k = j * gw + i;
          h[k] += (target - h[k]) * g;
        }
      }
      markDirty(x0, y0, x1, y1);
    };

    /** A strip cut in short pieces, so a long one never scans a huge box. */
    const sweep = (
      ax: number,
      ay: number,
      bx: number,
      by: number,
      r0: number,
      r1: number,
      depth: number,
      ridge: number,
      grip: number,
      back: boolean,
      fwd: boolean,
    ): void => {
      const pieces = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 5));
      for (let p = 0; p < pieces; p++) {
        strip(
          lerp(ax, bx, p / pieces),
          lerp(ay, by, p / pieces),
          lerp(ax, bx, (p + 1) / pieces),
          lerp(ay, by, (p + 1) / pieces),
          r0,
          r1,
          depth,
          ridge,
          grip,
          back && p === 0,
          fwd && p === pieces - 1,
        );
      }
    };

    /** One tine's cut, between two positions in cells. */
    const carve = (ax: number, ay: number, bx: number, by: number, back: boolean, fwd: boolean) =>
      sweep(ax, ay, bx, by, GROOVE * css, REACH * css, DEPTH, RIDGE, GRIP, back, fwd);

    /** Lay all tines of a rake centred at (x, y) (device px), facing (ux, uy). */
    const placeTines = (
      outX: Float32Array,
      outY: Float32Array,
      n: number,
      x: number,
      y: number,
      ux: number,
      uy: number,
    ): void => {
      const gap = SPACING * ctx.dpr;
      for (let t = 0; t < n; t++) {
        const off = (t - (n - 1) / 2) * gap;
        outX[t] = (x - uy * off) / cell;
        outY[t] = (y + ux * off) / cell;
      }
    };

    /** The classic pattern: lines across, flattened clearings and rings round the stones. */
    const rakePattern = (): void => {
      h.fill(0);
      forgetKept();
      raked = true;
      const gap = SPACING * ctx.dpr;
      const lines = Math.ceil(ctx.height / gap);
      for (let k = 0; k < lines; k++) {
        const y = ((k + 0.5) * gap) / cell;
        carve(-REACH * css, y, gw + REACH * css, y, false, false);
      }
      // Rings overwrite the lines near each stone. The area inside the outer
      // ring is smoothed first, so the lines stop at the ring.
      for (const stone of stones) {
        const ringAt = (k: number, angle: number): number => {
          const outline = radiusAt(stone, angle);
          return stone.mean + (outline - stone.mean) * 0.7 ** (k + 1) + (13 + 14 * k) * ctx.dpr;
        };
        const last = stone.rings - 1;
        const span = stone.reach + (13 + 14 * last + REACH + 2) * ctx.dpr;
        const x0 = Math.max(0, Math.floor((stone.x - span) / cell));
        const x1 = Math.min(gw - 1, Math.ceil((stone.x + span) / cell));
        const y0 = Math.max(0, Math.floor((stone.y - span) / cell));
        const y1 = Math.min(gh - 1, Math.ceil((stone.y + span) / cell));
        for (let j = y0; j <= y1; j++) {
          for (let i = x0; i <= x1; i++) {
            const dx = (i + 0.5) * cell - stone.x;
            const dy = (j + 0.5) * cell - stone.y;
            if (Math.hypot(dx, dy) < ringAt(last, Math.atan2(dy, dx)) + GROOVE * ctx.dpr) {
              h[j * gw + i] = 0;
            }
          }
        }
        for (let k = 0; k < stone.rings; k++) {
          const first = ringAt(k, Math.PI);
          const steps = Math.max(24, Math.ceil((TAU * first) / (cell * 4)));
          let px = 0;
          let py = 0;
          for (let s = 0; s <= steps; s++) {
            const angle = -Math.PI + (s / steps) * TAU;
            const radius = ringAt(k, angle);
            const x = (stone.x + Math.cos(angle) * radius) / cell;
            const y = (stone.y + Math.sin(angle) * radius) / cell;
            if (s > 0) carve(px, py, x, y, false, false);
            px = x;
            py = y;
          }
        }
      }
      markAll();
    };

    /** Drop the stones in the middle of the garden, clear of each other. */
    const placeStones = (count: number): void => {
      const w = ctx.width;
      const hh = ctx.height;
      const small = Math.min(w, hh);
      stones = [];
      let room = 1;
      for (let n = 0; n < count; n++) {
        const base = clamp(small * rng.range(0.055, 0.085), 20 * ctx.dpr, 52 * ctx.dpr);
        const phase2 = rng.range(0, TAU);
        const phase3 = rng.range(0, TAU);
        const phase5 = rng.range(0, TAU);
        const amp2 = rng.range(0.05, 0.12);
        const amp3 = rng.range(0.03, 0.08);
        const amp5 = rng.range(0.01, 0.04);
        const radii = new Float32Array(OUTLINE);
        let reach = 0;
        for (let k = 0; k < OUTLINE; k++) {
          const a = -Math.PI + (k / OUTLINE) * TAU;
          const r =
            base *
            (1 +
              amp2 * Math.cos(2 * a + phase2) +
              amp3 * Math.cos(3 * a + phase3) +
              amp5 * Math.cos(5 * a + phase5));
          radii[k] = r;
          if (r > reach) reach = r;
        }
        const rings = rng.int(3, 5);
        const clearing = (13 + 14 * (rings - 1) + REACH) * ctx.dpr;
        const margin = reach * 1.05;
        let x = w / 2;
        let y = hh / 2;
        for (let attempt = 0; attempt < 120; attempt++) {
          const tx = rng.range(w * 0.15 + margin * 0.3, w * 0.85 - margin * 0.3);
          const ty = rng.range(hh * 0.15 + margin * 0.3, hh * 0.85 - margin * 0.3);
          let fine = true;
          for (const other of stones) {
            const need =
              (reach + other.reach + 0.7 * (clearing + other.rings * 14 * ctx.dpr)) * room;
            if (Math.hypot(tx - other.x, ty - other.y) < need) {
              fine = false;
              break;
            }
          }
          x = tx;
          y = ty;
          if (fine) break;
          if (attempt % 30 === 29) room *= 0.8;
        }
        const half = reach * 1.6;
        stones.push({
          x,
          y,
          homeX: x,
          homeY: y,
          mean: base,
          reach,
          radii,
          rings,
          sprite: document.createElement('canvas'),
          half,
        });
        paintStone(stones[stones.length - 1]);
      }
      held = -1;
    };

    /* ----- shading ----- */

    /**
     * The grains, into the image. A warm key light from the upper left on the
     * slopes and on each grain's own tilt, a cool fill in the hollows, short
     * shadows thrown by the ridges, and the odd grain that glitters.
     */
    const shade = (x0: number, y0: number, x1: number, y1: number): void => {
      const base = SANDS[sand] ?? SANDS.pale;
      const br = base[0] * EXPOSURE;
      const bg = base[1] * EXPOSURE;
      const bb = base[2] * EXPOSURE;
      const ar = AMBIENT[0];
      const ag = AMBIENT[1];
      const ab = AMBIENT[2];
      const kr = (1 - ar) / LIGHT_Z;
      const kg = (1 - ag) / LIGHT_Z;
      const kb = (1 - ab) / LIGHT_Z;
      const slope = SLOPE * css * 0.5;
      const bump = BUMP / 127;
      const s0 = shadowStep[0];
      const s1 = shadowStep[1];
      const s2 = shadowStep[2];
      const rise0 = shadowRise[0];
      const rise1 = shadowRise[1];
      const rise2 = shadowRise[2];
      const head = SHOULDER;
      const room = 255 - SHOULDER;
      for (let j = y0; j <= y1; j++) {
        const up = (j > 0 ? j - 1 : j) * gw;
        const down = (j < gh - 1 ? j + 1 : j) * gw;
        const row = j * gw;
        const north = (j >= around ? j - around : 0) * gw;
        const south = (j + around < gh ? j + around : gh - 1) * gw;
        for (let i = x0; i <= x1; i++) {
          const k = row + i;
          const height = h[k];
          // Loose grains piled on a ridge are rough; a raked floor is packed smooth.
          let rough = 1 + (height < 0 ? 0.65 : 0.5) * height;
          rough = rough < 0.35 ? 0.35 : rough > 1.15 ? 1.15 : rough;
          const a =
            (h[k + (i < gw - 1 ? 1 : 0)] - h[k - (i > 0 ? 1 : 0)]) * slope +
            bumpX[k] * bump * rough;
          const b = (h[down + i] - h[up + i]) * slope + bumpY[k] * bump * rough;
          let lit = (LIGHT_Z - a * LIGHT_X - b * LIGHT_Y) / Math.sqrt(1 + a * a + b * b);
          if (lit < 0) lit = 0;
          // Whatever stands toward the light, higher than the light clears, shades this cell.
          let over = 0;
          if (i >= s2 && j >= s2) {
            const e0 = h[k - s0 * gw - s0] - height - rise0;
            const e1 = h[k - s1 * gw - s1] - height - rise1;
            const e2 = h[k - s2 * gw - s2] - height - rise2;
            over = e0 > e1 ? e0 : e1;
            if (e2 > over) over = e2;
          }
          if (over > 0) lit *= 1 - SHADOW_DEPTH * (over > 0.45 ? 1 : over / 0.45);
          // Hollows see less of the sky, which also keeps a groove that runs
          // along the light visible.
          const ring =
            h[row + (i >= around ? i - around : 0)] +
            h[row + (i + around < gw ? i + around : gw - 1)] +
            h[north + i] +
            h[south + i];
          let sky = 1 + CAVITY * (height - ring * 0.25) + 0.2 * height;
          sky = sky < 0.45 ? 0.45 : sky > 1.3 ? 1.3 : sky;
          const tone = 1 + grain[k] * rough;
          let r = br * tone * (ar * sky + kr * lit);
          let g = bg * tone * (ag * sky + kg * lit);
          let bl = bb * tone * (ab * sky + kb * lit);
          const spark = glint[k];
          if (spark !== 0) {
            const s = spark * lit * lit * GLINT_GAIN;
            r += s;
            g += s;
            bl += s * 0.92;
          }
          // A soft shoulder, so bright slopes keep their colour and do not clip.
          if (r > head) r = head + (room * (r - head)) / (r - head + room);
          if (g > head) g = head + (room * (g - head)) / (g - head + room);
          if (bl > head) bl = head + (room * (bl - head)) / (bl - head + room);
          pixels[k] = (0xff000000 | ((bl | 0) << 16) | ((g | 0) << 8) | (r | 0)) >>> 0;
        }
      }
    };

    /* ----- the whole garden ----- */

    /** Flatten the whole garden but the view, all of which is written back next time. */
    const forgetKept = (): void => {
      kept = [];
      keptCell = cell;
      loaded.fill(NaN);
    };

    /** Write what has changed in view back into the whole garden. */
    const storeView = (): void => {
      const ratio = keptCell / cell;
      // Not a whole cell more for a rounding error in the product.
      const wide = Math.ceil(gw / ratio - 1e-6);
      const high = Math.ceil(gh / ratio - 1e-6);
      for (let j = 0; j < high; j++) {
        let row = kept[j] ?? new Float32Array(0);
        if (row.length < wide) {
          const longer = new Float32Array(wide);
          longer.set(row);
          row = longer;
          kept[j] = row;
        }
        const at = Math.min(gh - 1, Math.floor((j + 0.5) * ratio)) * gw;
        for (let i = 0; i < wide; i++) {
          const k = at + Math.min(gw - 1, Math.floor((i + 0.5) * ratio));
          if (h[k] !== loaded[k]) row[i] = h[k];
        }
      }
    };

    /** Carry the lines on over ground that has not been in view before. */
    const rakeNewGround = (): void => {
      const ratio = cell / keptCell;
      const gap = (SPACING * ctx.dpr) / cell;
      for (let y = gap / 2; y < gh + gap / 2; y += gap) {
        // The lower edge of the line, so that one cut off by the old edge is made whole.
        const row = kept[Math.floor((y + gap / 2) * ratio)];
        const from = row ? row.length / ratio : 0;
        if (from < gw) carve(from - REACH * css, y, gw + REACH * css, y, false, false);
      }
    };

    /**
     * Bring the part of the whole garden that is in view into `h`. Ground that
     * is new keeps what `h` has, and counts as changed, so that it is stored.
     */
    const loadView = (): void => {
      const ratio = cell / keptCell;
      loaded.fill(NaN);
      for (let y = 0; y < gh; y++) {
        const v = Math.max(0, (y + 0.5) * ratio - 0.5);
        const j = Math.floor(v);
        if (j >= kept.length) break;
        const row = kept[j];
        const below = j + 1 < kept.length ? kept[j + 1] : row;
        for (let x = 0; x < gw; x++) {
          const u = Math.max(0, (x + 0.5) * ratio - 0.5);
          const i = Math.floor(u);
          if (i >= row.length) break;
          const right = i + 1 < row.length ? i + 1 : i;
          const top = lerp(row[i], row[right], u - i);
          // Past the end of a shorter row there is nothing below to blend with.
          const k = y * gw + x;
          h[k] = right < below.length ? lerp(top, lerp(below[i], below[right], u - i), v - j) : top;
          loaded[k] = h[k];
        }
      }
    };

    /** Flatten the view from a band behind this column to its right edge. */
    const clearFrom = (column: number): void => {
      const from = Math.max(0, Math.floor(column - SWEEP_BAND * css));
      for (let j = 0; j < gh; j++) h.fill(0, j * gw + from, (j + 1) * gw);
    };

    /* ----- allocation ----- */

    const allocate = (): void => {
      const key = `${ctx.width}x${ctx.height}`;
      if (key === built) return;
      // The first layout pass often measures the container before it has
      // settled, so a resize that soon is still the opening: seed afresh. After
      // that, or once a hand has been in it, a resize keeps the garden.
      const keep = built !== '' && (touched || ctx.time > OPENING);
      if (keep) {
        // A resize finishes "Smooth it over" at once. What the front had still
        // to reach was cleared when it set off, and must not be kept.
        if (front >= 0) clearFrom(sweepFrom);
        front = -1;
        storeView();
      }
      const oldGrain = grain;
      const oldBumpX = bumpX;
      const oldBumpY = bumpY;
      const oldGlint = glint;
      const oldW = gw;
      const oldRows = gh;
      const oldCell = cell;
      built = key;
      let size = Math.max(1, CELL_CSS * ctx.dpr);
      if ((ctx.width * ctx.height) / (size * size) > MAX_CELLS) {
        size = Math.sqrt((ctx.width * ctx.height) / MAX_CELLS);
      }
      cell = size;
      css = ctx.dpr / cell;
      gw = Math.max(1, Math.ceil(ctx.width / cell));
      gh = Math.max(1, Math.ceil(ctx.height / cell));
      h = new Float32Array(gw * gh);
      loaded = new Float32Array(gw * gh);
      grain = new Float32Array(gw * gh);
      bumpX = new Int8Array(gw * gh);
      bumpY = new Int8Array(gw * gh);
      glint = new Uint8Array(gw * gh);
      for (let n = 0; n < SHADOW_REACH.length; n++) {
        shadowStep[n] = Math.max(1, Math.round(SHADOW_REACH[n] * css * Math.SQRT1_2));
        shadowRise[n] = (SHADOW_RISE * shadowStep[n] * Math.SQRT2) / css;
      }
      around = Math.max(1, Math.round(3 * css));
      // Blotches: a coarse grid of tones, smoothed between its corners.
      const coarse = Math.max(2, MOTTLE_SIZE * css);
      const cw = Math.ceil(gw / coarse) + 2;
      const ch = Math.ceil(gh / coarse) + 2;
      const blotch = new Float32Array(cw * ch);
      for (let k = 0; k < blotch.length; k++) blotch[k] = (rng.next() - 0.5) * 2 * MOTTLE;
      for (let j = 0; j < gh; j++) {
        const v = j / coarse;
        const vj = Math.floor(v);
        const vt = smoothstep(0, 1, v - vj);
        for (let i = 0; i < gw; i++) {
          const k = j * gw + i;
          const u = i / coarse;
          const ui = Math.floor(u);
          const ut = smoothstep(0, 1, u - ui);
          const c = vj * cw + ui;
          const soft = lerp(
            lerp(blotch[c], blotch[c + 1], ut),
            lerp(blotch[c + cw], blotch[c + cw + 1], ut),
            vt,
          );
          grain[k] = soft + (rng.next() - 0.5) * 2 * GRAIN;
          bumpX[k] = Math.round((rng.next() - 0.5) * 254);
          bumpY[k] = Math.round((rng.next() - 0.5) * 254);
          glint[k] = rng.next() < GLINT_SHARE ? 90 + Math.floor(rng.next() * 165) : 0;
        }
      }
      sandCanvas.width = gw;
      sandCanvas.height = gh;
      image = sandCtx.createImageData(gw, gh);
      pixels = new Uint32Array(image.data.buffer);
      stroking = false;
      if (keep) {
        if (raked) rakeNewGround();
        loadView();
        // The grains carry over too, so the sand does not shimmer: each new cell
        // takes those of the old cell under its centre.
        const ratio = cell / oldCell;
        for (let j = 0; j < gh; j++) {
          const oj = Math.floor((j + 0.5) * ratio);
          if (oj >= oldRows) continue;
          for (let i = 0; i < gw; i++) {
            const oi = Math.floor((i + 0.5) * ratio);
            if (oi >= oldW) continue;
            const k = j * gw + i;
            const ok = oj * oldW + oi;
            grain[k] = oldGrain[ok];
            bumpX[k] = oldBumpX[ok];
            bumpY[k] = oldBumpY[ok];
            glint[k] = oldGlint[ok];
          }
        }
        // Stones stay where they were, pulled in while the window is too small for that.
        for (const stone of stones) {
          stone.x = clamp(stone.homeX, 0, ctx.width);
          stone.y = clamp(stone.homeY, 0, ctx.height);
        }
        held = -1;
        markAll();
        return;
      }
      stoneCount = clamp(Math.round(params.num('stones')), 0, MAX_STONES);
      placeStones(stoneCount);
      rakePattern();
      front = -1;
    };

    allocate();
    sand = params.str('sand');

    const stopSmooth = params.onAction('smooth', () => {
      front = 0;
      sweepFrom = 0;
      touched = true;
      raked = false;
      forgetKept();
    });
    const stopPattern = params.onAction('pattern', () => {
      front = -1;
      touched = true;
      rakePattern();
    });

    /* ----- update ----- */

    const stoneUnder = (x: number, y: number): number => {
      for (let k = stones.length - 1; k >= 0; k--) {
        if (onStone(stones[k], x, y, 2 * ctx.dpr)) return k;
      }
      return -1;
    };

    const update = (dt: number): void => {
      allocate();
      if (pointer.down) touched = true;
      const wantStones = clamp(Math.round(params.num('stones')), 0, MAX_STONES);
      if (wantStones !== stoneCount) {
        stoneCount = wantStones;
        placeStones(stoneCount);
        rakePattern();
        front = -1;
      }
      const wantSand = params.str('sand');
      if (wantSand !== sand) {
        sand = wantSand;
        markAll();
      }
      if (flash > 0) flash = Math.max(0, flash - dt);

      /* "Smooth it over": a front crossing the garden, softening as it goes. */
      if (front >= 0) {
        const next = front + (gw / SWEEP) * dt;
        const band = SWEEP_BAND * css;
        const from = Math.max(0, Math.floor(sweepFrom - band));
        const to = Math.min(gw - 1, Math.ceil(next));
        for (let j = 0; j < gh; j++) {
          for (let i = from; i <= to; i++) {
            const k = j * gw + i;
            h[k] = i < next - band ? 0 : h[k] * 0.45;
          }
        }
        markDirty(from, 0, to, gh - 1);
        sweepFrom = Math.max(0, next - band);
        front = next >= gw + band ? -1 : next;
        if (front < 0) {
          clearFrom(gw);
          markDirty(Math.max(0, Math.floor(gw - band)), 0, gw - 1, gh - 1);
        }
      }

      // While a hand holds the rake or a stone, both go where it went holding
      // them, and not where the cursor has gone since.
      const { stroke } = pointer;
      const holding = stroke.active || stroking || held >= 0;
      const px = holding ? stroke.toX : pointer.x;
      const py = holding ? stroke.toY : pointer.y;
      let moved = Math.hypot(px - lastX, py - lastY);

      /* The wheel adds and removes tines. Rolled away from you widens it. */
      if (pointer.notches !== 0 && (pointer.inside || pointer.stepped)) {
        const now = Math.round(params.num('tines'));
        const next = clamp(
          now - Math.sign(pointer.notches) * Math.min(9, Math.abs(pointer.notches)),
          MIN_TINES,
          MAX_TINES,
        );
        if (next !== now) params.set('tines', next);
        flash = FLASH;
      }
      const tines = clamp(Math.round(params.num('tines')), MIN_TINES, MAX_TINES);

      /* Grabbing a stone. */
      if (pointer.pressed) {
        // Act where the button went down: by this tick the hand may have moved on.
        const grabbed = stoneUnder(pointer.pressX, pointer.pressY);
        if (grabbed >= 0) {
          held = grabbed;
          heldDx = stones[grabbed].x - pointer.pressX;
          heldDy = stones[grabbed].y - pointer.pressY;
          // Lift it to the top of the pile, so it draws over the others.
          const [stone] = stones.splice(grabbed, 1);
          stones.push(stone);
          held = stones.length - 1;
        } else {
          stroking = true;
          fresh = true;
          histCount = 0;
          // The stroke starts where the button went down, not where the cursor
          // was before it, and the travel since then counts toward the drag.
          lastX = pointer.pressX;
          lastY = pointer.pressY;
          moved = Math.hypot(px - lastX, py - lastY);
        }
      }
      /* The stroke direction follows the path, a little behind it. */
      if (moved > 0.25) {
        const mx = (px - lastX) / moved;
        const my = (py - lastY) / moved;
        histHead = (histHead + 1) % HISTORY;
        histX[histHead] = px;
        histY[histHead] = py;
        if (histCount < HISTORY) histCount++;
        if (stroking && fresh) {
          dirX = mx;
          dirY = my;
        } else {
          // Walk back along the path to a point far enough away to read.
          const want = LOOK_BACK * ctx.dpr;
          let tx = px - lastX;
          let ty = py - lastY;
          for (let n = 1; n < histCount; n++) {
            const at = (histHead - n + HISTORY) % HISTORY;
            tx = px - histX[at];
            ty = py - histY[at];
            if (tx * tx + ty * ty >= want * want) break;
          }
          const span = Math.hypot(tx, ty);
          if (span >= 3 * ctx.dpr) {
            const k = 1 - Math.exp(-moved / (TURN * ctx.dpr));
            let nx = dirX + (tx / span - dirX) * k;
            let ny = dirY + (ty / span - dirY) * k;
            const len = Math.hypot(nx, ny);
            if (len < 1e-3) {
              nx = tx / span;
              ny = ty / span;
            } else {
              nx /= len;
              ny /= len;
            }
            dirX = nx;
            dirY = ny;
          }
        }
      }

      if (held >= 0) {
        const stone = stones[held];
        const nx = clamp(px + heldDx, 0, ctx.width);
        const ny = clamp(py + heldDy, 0, ctx.height);
        const ax = stone.x / cell;
        const ay = stone.y / cell;
        const bx = nx / cell;
        const by = ny / cell;
        stone.x = nx;
        stone.y = ny;
        stone.homeX = nx;
        stone.homeY = ny;
        // One wide, shallow stamp walked along the path: a smooth trench.
        const r0 = (stone.mean * 0.55) / cell;
        const r1 = (stone.mean * 1.35) / cell;
        sweep(ax, ay, bx, by, r0, r1, 0.45, 0.3, 0.6, false, true);
      } else if (stroking) {
        if (fresh) {
          // A stroke starts where the button went down, facing the way the
          // hand first moves: never from where the cursor was before.
          if (moved > 0.25) {
            placeTines(prevX, prevY, tines, lastX, lastY, dirX, dirY);
            fresh = false;
            cap = true;
            strokeTines = tines;
          }
        } else if (tines !== strokeTines) {
          placeTines(prevX, prevY, tines, lastX, lastY, dirX, dirY);
          strokeTines = tines;
        }
        if (!fresh) {
          placeTines(nowX, nowY, tines, px, py, dirX, dirY);
          let longest = 0;
          for (let t = 0; t < tines; t++) {
            longest = Math.max(longest, Math.hypot(nowX[t] - prevX[t], nowY[t] - prevY[t]));
          }
          if (longest > 0) {
            for (let t = 0; t < tines; t++) {
              carve(prevX[t], prevY[t], nowX[t], nowY[t], cap, true);
              prevX[t] = nowX[t];
              prevY[t] = nowY[t];
            }
            cap = false;
          }
        }
      }

      /* Right-drag: the back of the rake. */
      if (stroke.secondary) {
        const ax = stroke.fromX / cell;
        const ay = stroke.fromY / cell;
        const bx = px / cell;
        const by = py / cell;
        const radius = BRUSH * css;
        const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / (radius * 0.35)));
        for (let s = 1; s <= steps; s++) {
          const t = s / steps;
          flatten(lerp(ax, bx, t), lerp(ay, by, t), radius);
        }
      }

      // Letting go comes last: the tick the button comes up has a stroke too.
      if (!pointer.primary) {
        stroking = false;
        held = -1;
      }

      lastX = px;
      lastY = py;
    };

    /** Pull the sand toward flat under a soft round brush. */
    const flatten = (cx: number, cy: number, radius: number): void => {
      const x0 = Math.max(0, Math.floor(cx - radius));
      const x1 = Math.min(gw - 1, Math.ceil(cx + radius));
      const y0 = Math.max(0, Math.floor(cy - radius));
      const y1 = Math.min(gh - 1, Math.ceil(cy + radius));
      for (let j = y0; j <= y1; j++) {
        for (let i = x0; i <= x1; i++) {
          const d = Math.hypot(i + 0.5 - cx, j + 0.5 - cy);
          if (d >= radius) continue;
          if (stones.length > 0 && covered(i, j)) continue;
          const k = j * gw + i;
          h[k] *= 1 - BRUSH_GRIP * (1 - smoothstep(0.25 * radius, radius, d));
        }
      }
      if (x1 >= x0 && y1 >= y0) markDirty(x0, y0, x1, y1);
    };

    /* ----- draw ----- */

    const render = (): void => {
      if (dirtyX1 >= dirtyX0 && dirtyY1 >= dirtyY0) {
        // A changed cell can shade its neighbours as far as the longest shadow.
        const pad = shadowStep[SHADOW_REACH.length - 1] + 1;
        const x0 = Math.max(0, dirtyX0 - pad);
        const y0 = Math.max(0, dirtyY0 - pad);
        const x1 = Math.min(gw - 1, dirtyX1 + pad);
        const y1 = Math.min(gh - 1, dirtyY1 + pad);
        shade(x0, y0, x1, y1);
        sandCtx.putImageData(image, 0, 0, x0, y0, x1 - x0 + 1, y1 - y0 + 1);
        dirtyX0 = 0;
        dirtyY0 = 0;
        dirtyX1 = -1;
        dirtyY1 = -1;
      }
      c2d.globalAlpha = 1;
      c2d.imageSmoothingEnabled = true;
      c2d.drawImage(sandCanvas, 0, 0, gw * cell, gh * cell);

      for (const stone of stones) {
        c2d.drawImage(stone.sprite, stone.x - stone.half, stone.y - stone.half);
      }

      if (pointer.inside && !pointer.down) {
        const tines = clamp(Math.round(params.num('tines')), MIN_TINES, MAX_TINES);
        const gap = SPACING * ctx.dpr;
        const boost = flash / FLASH;
        const alpha = 0.34 + 0.5 * boost;
        const reach = ((tines - 1) / 2) * gap + 7 * ctx.dpr;
        const ux = -dirY;
        const uy = dirX;
        c2d.lineCap = 'round';
        c2d.strokeStyle = `rgba(255, 255, 255, ${alpha * 0.55})`;
        c2d.lineWidth = 3.4 * ctx.dpr;
        c2d.beginPath();
        c2d.moveTo(pointer.x - ux * reach, pointer.y - uy * reach);
        c2d.lineTo(pointer.x + ux * reach, pointer.y + uy * reach);
        c2d.stroke();
        c2d.strokeStyle = `rgba(52, 40, 28, ${alpha})`;
        c2d.lineWidth = 1.4 * ctx.dpr;
        c2d.stroke();
        for (let t = 0; t < tines; t++) {
          const off = (t - (tines - 1) / 2) * gap;
          const x = pointer.x + ux * off;
          const y = pointer.y + uy * off;
          c2d.fillStyle = `rgba(255, 255, 255, ${alpha * 0.6})`;
          c2d.beginPath();
          c2d.arc(x, y, 3.6 * ctx.dpr, 0, TAU);
          c2d.fill();
          c2d.fillStyle = `rgba(52, 40, 28, ${alpha + 0.1})`;
          c2d.beginPath();
          c2d.arc(x, y, 2.2 * ctx.dpr, 0, TAU);
          c2d.fill();
        }
      }
    };

    const instance: ToyInstance = {
      update,
      render,
      resize: allocate,
      dispose() {
        stopSmooth();
        stopPattern();
      },
    };
    return instance;
  },
});
