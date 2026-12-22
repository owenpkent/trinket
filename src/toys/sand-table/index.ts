import { TAU, clamp, defineToy, lerp, smoothstep, wrap, type ToyInstance } from '@sdk';

/** Sand colours: the flat colour, as 0..255 channels. */
const SANDS: Record<string, readonly [number, number, number]> = {
  pale: [238, 223, 192],
  golden: [219, 176, 104],
  rose: [229, 184, 172],
  white: [244, 240, 232],
  slate: [160, 167, 176],
  charcoal: [84, 86, 94],
};

const BACKGROUND = '#0b0d12';
const BRASS = '#e0b46a';

/* Lengths below are CSS pixels; they are scaled by the pixel ratio in use. */

/** Aim for cells this big, and never more than MAX_CELLS of them. */
const CELL_CSS = 1;
const MAX_CELLS = 420_000;
/** The ball ploughs a groove this wide (radius) for its size, with its ridge out to REACH. */
const GROOVE = 0.59;
const REACH = 1.13;
const DEPTH = 1;
const RIDGE = 0.62;
const GRIP = 1;
/** The ball is this big, and the groove is stamped at least this often. */
const BALL = 8.5;
const MIN_BALL = 5;
const MAX_BALL = 14;
const STAMP_STEP = 2.5;

/** Smoothing brush (right-drag), radius and per-stamp strength. */
const BRUSH = 22;
const BRUSH_GRIP = 0.4;

/**
 * Shading. The light is a unit vector from the upper left and fairly low, so
 * relief throws shadows. The slope scale is what makes a groove read as deep.
 */
const LIGHT_X = -0.58;
const LIGHT_Y = -0.6;
const LIGHT_Z = 0.55;
const SLOPE = 2.1;
/** A shadow clears this much height per CSS pixel from whatever casts it. */
const SHADOW_RISE = 0.26;
const SHADOW_REACH: readonly number[] = [1.5, 3.5, 6];
const SHADOW_DEPTH = 0.62;
/** Single grains: their relief, their tone, the blotches between them, the glitter. */
const BUMP = 0.085;
const GRAIN = 0.035;
const MOTTLE = 0.022;
const MOTTLE_SIZE = 22;
const GLINT_SHARE = 0.022;
const GLINT_GAIN = 0.55;
const CAVITY = 0.4;
/** Flat sand sits below full brightness, so lit slopes have somewhere to go. */
const EXPOSURE = 0.87;
const SHOULDER = 205;
/** The fill light is cool and the key light warm; on flat sand they add up to 1. */
const AMBIENT: readonly [number, number, number] = [0.47, 0.47, 0.5];

/** Tray size, as a fraction of the smaller canvas dimension, and the toolbar strip kept clear. */
const TRAY = 0.42;
const TOOLBAR = 0.09;

/** How fast the ball follows a dragged cursor, in CSS pixels per second. */
const DRAG_SPEED = 900;
/** Seconds the ball takes to blend back onto its path after a drag. */
const RETURN_TIME = 1.5;
/** A press this short and this still is a click, not a drag. */
const CLICK_TIME = 0.25;
const CLICK_MOVE = 6;
/** Seconds of drawing done before the first frame. */
const PRE_RUN = 24;
/** Seconds the wiper takes to go once round. */
const WIPE_TIME = 1.2;
/** The wiper softens the sand this far behind it, in radians, then flattens it. */
const WIPE_BAND = 0.16;
/** The ball keeps this far, as a share of the tray, from the centre and the rim. */
const NEAR = 0.02;
const FAR = 0.98;
/** The most pieces one tick's movement is split into. */
const MAX_SUBSTEPS = 40;

/** Settling: the sand is faded a stripe of rows at a time, round robin. */
const FADE_STRIPES = 32;
/** The fade rate at the Fade control's top: a groove halves in about a minute. */
const FADE_RATE = Math.LN2 / 60;

/** The shape parameters the generator morphs and drifts. */
const P_OMEGA = 0;
const P_Q = 1;
const P_SPIN = 2;
const P_SWING = 3;
const P_CENTRE = 4;
const P_DEPTH = 5;
const P_SWEEP = 6;
const P_COUNT = 7;

/** Drift: how far each parameter wanders at Drift 1. */
const DRIFT_Q = 0.06;
const DRIFT_SWING = 0.2;
const DRIFT_CENTRE = 0.05;
const DRIFT_OMEGA = 0.15;
const DRIFT_SPIN = 0.05;
/** The second drift sine runs at this fraction of the first, so the two never line up. */
const GOLDEN = 0.618;

/** What the table draws. */
const ROSE = 0;
const RINGS = 1;
const SPIRAL = 2;
/** Petals per turn that make good rosettes, lowest first. */
const ROSETTES: readonly (readonly [number, number])[] = [
  [9, 7],
  [3, 2],
  [8, 5],
  [5, 3],
  [7, 4],
  [11, 6],
];
/** The slight offset that makes a rosette precess instead of retracing itself. */
const NUDGE = 0.003;
/** How many petals a ring figure gets when the Petals control leaves it open. */
const PETALS: readonly number[] = [3, 4, 5, 6, 7, 8, 10, 12];
/**
 * How the petals of one ring sit against those of the last: in line, a half
 * step round (scales), or drifting a little each ring (a swirl).
 */
const STAGGER: readonly number[] = [0, 0, 0.5, 0.08, -0.08];
/** How fast the ball moves along its path, in CSS pixels per second. */
const SPEED_ROSE: readonly [number, number] = [28, 46];
const SPEED_RINGS = 36;
const SPEED_SPIRAL = 52;
/** Seconds a quiet readout stays up after the wheel. */
const READOUT = 1.2;

/** The rounded triangle that sweeps rings and spirals in and out at an even pace. */
function tri(s: number): number {
  return (2 / Math.PI) * Math.asin(0.985 * Math.sin(s));
}

export default defineToy({
  id: 'sand-table',
  name: 'Sand Table',
  blurb:
    'A steel ball drifts through the sand, morphing from figure to figure. Drag to steer it, click for a new figure, and roll the wheel for more petals.',
  author: 'OK Studio',
  tags: ['2d', 'tactile', 'calm'],
  accent: BRASS,
  surface: '2d',
  tickRate: 60,
  controls: [
    {
      id: 'figures',
      type: 'select',
      label: 'Figures',
      default: 'mix',
      options: [
        { value: 'mix', label: 'A mix' },
        { value: 'roses', label: 'Rosettes' },
        { value: 'petals', label: 'Petal rings' },
        { value: 'spirals', label: 'Spirals' },
      ],
    },
    {
      id: 'petals',
      type: 'range',
      label: 'Petals',
      min: 0,
      max: 12,
      step: 1,
      default: 0,
      help: 'Petals on each ring. At 0 the table chooses.',
    },
    {
      id: 'speed',
      type: 'range',
      label: 'Speed',
      min: 0.25,
      max: 4,
      step: 0.05,
      default: 1,
    },
    {
      id: 'drift',
      type: 'range',
      label: 'Drift',
      min: 0,
      max: 1,
      step: 0.05,
      default: 0.5,
      help: 'How much the figure breathes and wanders by itself.',
    },
    {
      id: 'morph',
      type: 'range',
      label: 'Morph',
      min: 2,
      max: 90,
      step: 1,
      default: 25,
      unit: 's',
      help: 'How long a change takes to glide in.',
    },
    {
      id: 'every',
      type: 'range',
      label: 'New figure every',
      min: 0,
      max: 600,
      step: 15,
      default: 180,
      unit: 's',
      help: 'At 0 it keeps the figure it has.',
    },
    {
      id: 'fade',
      type: 'range',
      label: 'Fade',
      min: 0,
      max: 1,
      step: 0.05,
      default: 0.4,
      help: 'How fast old grooves settle away.',
    },
    {
      id: 'ball',
      type: 'range',
      label: 'Ball size',
      min: MIN_BALL,
      max: MAX_BALL,
      step: 0.5,
      default: BALL,
      unit: 'px',
    },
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
    { id: 'next', type: 'action', label: 'New figure' },
    { id: 'wipe', type: 'action', label: 'Wipe clean' },
  ],

  setup(ctx) {
    const { c2d, pointer, params, rng } = ctx;

    const sandCanvas = document.createElement('canvas');
    const sandCtx = sandCanvas.getContext('2d');
    if (!sandCtx) throw new Error('Sand Table: could not create a 2D buffer.');

    /* ----- layout, in device pixels ----- */

    let cx = 0;
    let cy = 0;
    let trayR = 1;
    let rimW = 1;
    let rhoMax = 1;
    let layoutKey = '';

    /* ----- the height field. Cells are `cell` device pixels wide ----- */

    let cell = 2;
    let gw = 0;
    let gridHalf = 0;
    /** One CSS pixel, in cells. */
    let css = 1;
    let h = new Float32Array(0);
    let grain = new Float32Array(0);
    /** Each grain's own tilt, and the few that catch the light. */
    let bumpX = new Int8Array(0);
    let bumpY = new Int8Array(0);
    let glint = new Uint8Array(0);
    /** Cells to step toward the light for each shadow sample, and for the cavity. */
    const shadowStep = new Int32Array(SHADOW_REACH.length);
    const shadowRise = new Float32Array(SHADOW_REACH.length);
    let around = 1;
    /** 0 outside the tray, 255 in it, with a soft edge. */
    let mask = new Uint8Array(0);
    /** Polar angle of each cell round the tray centre, for the wiper. */
    let cellAngle = new Float32Array(0);
    let image: ImageData = new ImageData(1, 1);
    let pixels = new Uint32Array(0);

    let dirtyX0 = 0;
    let dirtyY0 = 0;
    let dirtyX1 = -1;
    let dirtyY1 = -1;

    let sand = 'pale';
    /** The ball's radius in CSS pixels, from the Ball size control. */
    let ball = BALL;
    let font = '';
    /** The lamp's pool of light on the table, round the tray. */
    let pool: CanvasGradient | null = null;

    /* ----- the ball and its generator ----- */

    /** Wiper progress in radians, or -1 when idle. */
    let wipeAt = -1;
    const wipeFrom = -Math.PI / 2;

    /** The three phases, all integrated, so changing a rate never makes the ball jump. */
    let theta = 0;
    let psi = 0;
    let sigma = 0;
    /** Each shape parameter: its live (morphed) value, the morph's ends, and the value in use. */
    const live = new Float64Array(P_COUNT);
    const from = new Float64Array(P_COUNT);
    const to = new Float64Array(P_COUNT);
    const eff = new Float64Array(P_COUNT);
    let morphT = 0;
    let morphDur = 1;
    /** Drift: two sines per parameter, with fixed seeded phases and unrelated rates. */
    const driftA = new Float64Array(P_COUNT);
    const driftB = new Float64Array(P_COUNT);
    const spread = new Float64Array(P_COUNT);
    for (let i = 0; i < P_COUNT; i++) {
      driftA[i] = rng.next() * TAU;
      driftB[i] = rng.next() * TAU;
      const f = i * GOLDEN;
      spread[i] = 0.75 + 0.5 * (f - Math.floor(f));
    }

    /** The figure being drawn: its family and its key (a rosette's index, a ring's petals). */
    let family = ROSE;
    let key = 0;
    let wanderT = 0;
    let clock = 0;
    let readout = '';
    let readoutT = 0;
    let seenFigures = '';
    let seenPetals = 0;

    /** The generator's own point, and where the ball is (centre-relative, device pixels). */
    let genX = 0;
    let genY = 0;
    let posX = 0;
    let posY = 0;
    /** The ball in hand: it is led to the cursor, then blends back onto the path. */
    let dragging = false;
    let heldX = 0;
    let heldY = 0;
    let blendT = 1;
    let pending = false;
    let pressAt = 0;
    let pressX = 0;
    let pressY = 0;
    /** How far the ball went last tick, to decide how finely to split this one. */
    let lastStep = 0;
    let prevQx = 0;
    let prevQy = 0;
    let fadeStripe = 0;
    /** Stripes faded since the last draw, waiting to be shaded. */
    const stale = new Int32Array(FADE_STRIPES);
    let staleN = 0;
    /** The Speed control: time runs this much faster. */
    let pace = 1;

    /* Sprites, rebuilt on resize. */
    const frame = document.createElement('canvas');
    const ballSprite = document.createElement('canvas');

    /* Scratch for the ball's cell position, so nothing is allocated per tick. */
    let qx = 0;
    let qy = 0;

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
      dirtyY1 = gw - 1;
    };

    /* ----- carving ----- */

    /**
     * Press a profile into the sand along a segment (cell units): a round
     * groove inside r0 and a ridge of piled grains out to r1. The profile is
     * measured from the segment, not from a point, and the cells behind its
     * start are left alone unless `back` asks for a round end. Where a piece
     * starts at the end of the last one and turns, the wedge on the outside
     * of the turn belongs to neither, so it is measured from the corner.
     */
    let joinX = NaN;
    let joinY = NaN;
    let joinUx = 0;
    let joinUy = 0;
    const strip = (
      ax: number,
      ay: number,
      bx: number,
      by: number,
      r0: number,
      r1: number,
      back: boolean,
      fwd: boolean,
    ): void => {
      let ux = bx - ax;
      let uy = by - ay;
      const length = Math.hypot(ux, uy);
      if (length < 1e-6) return;
      ux /= length;
      uy /= length;
      const joined = Math.abs(ax - joinX) < 1e-3 && Math.abs(ay - joinY) < 1e-3;
      const wx = joinUx;
      const wy = joinUy;
      joinX = bx;
      joinY = by;
      joinUx = ux;
      joinUy = uy;
      const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - r1));
      const x1 = Math.min(gw - 1, Math.ceil(Math.max(ax, bx) + r1));
      const y0 = Math.max(0, Math.floor(Math.min(ay, by) - r1));
      const y1 = Math.min(gw - 1, Math.ceil(Math.max(ay, by) + r1));
      if (x1 < x0 || y1 < y0) return;
      const fade = r1 * 0.9;
      for (let j = y0; j <= y1; j++) {
        const py = j + 0.5 - ay;
        for (let i = x0; i <= x1; i++) {
          const k = j * gw + i;
          if (mask[k] === 0) continue;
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
            // A round end for the groove only: the ridge is left to the next
            // piece, which would otherwise find grains piled across its way.
            if (d >= r0) continue;
          } else {
            d = across < 0 ? -across : across;
          }
          if (d >= r1) continue;
          let target: number;
          if (d < r0) {
            const t = d / r0;
            target = -DEPTH * (1 - t * t);
          } else {
            target = RIDGE * Math.sin((Math.PI * (d - r0)) / (r1 - r0));
          }
          const g = d < fade ? GRIP : GRIP * (1 - smoothstep(fade, r1, d));
          h[k] += (target - h[k]) * g;
        }
      }
      markDirty(x0, y0, x1, y1);
    };

    /** Pull the sand toward flat under a soft round brush. */
    const flatten = (fx: number, fy: number, radius: number): void => {
      const x0 = Math.max(0, Math.floor(fx - radius));
      const x1 = Math.min(gw - 1, Math.ceil(fx + radius));
      const y0 = Math.max(0, Math.floor(fy - radius));
      const y1 = Math.min(gw - 1, Math.ceil(fy + radius));
      for (let j = y0; j <= y1; j++) {
        for (let i = x0; i <= x1; i++) {
          const d = Math.hypot(i + 0.5 - fx, j + 0.5 - fy);
          if (d >= radius) continue;
          const k = j * gw + i;
          if (mask[k] === 0) continue;
          h[k] *= 1 - BRUSH_GRIP * (1 - smoothstep(0.25 * radius, radius, d));
        }
      }
      if (x1 >= x0 && y1 >= y0) markDirty(x0, y0, x1, y1);
    };

    /* ----- sprites: one function per drawn thing ----- */

    /** A fixed scatter of numbers, so the wood is the same wood after every resize. */
    const scatter = (n: number): number => {
      const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
      return s - Math.floor(s);
    };

    /**
     * The tray: a turned wooden rim lit from the upper left, its shadow on the
     * table, and the shadow its near wall throws across the sand.
     */
    const paintRim = (): void => {
      const u = ctx.dpr;
      const pad = Math.max(14 * u, trayR * 0.2);
      const total = trayR + rimW + pad;
      const size = Math.ceil(total * 2);
      frame.width = size;
      frame.height = size;
      const g = frame.getContext('2d');
      if (!g) return;
      const mid = size / 2;
      const inner = trayR - 1.5 * u;
      const outer = inner + rimW;
      const disc = (radius: number): void => {
        g.beginPath();
        g.arc(mid, mid, radius, 0, TAU);
      };

      // The tray's shadow on the table, thrown down and to the right.
      const drop = rimW * 0.6;
      const table = g.createRadialGradient(
        mid + drop,
        mid + drop,
        outer * 0.92,
        mid + drop,
        mid + drop,
        outer + pad * 0.75,
      );
      table.addColorStop(0, 'rgba(0,0,0,0.62)');
      table.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = table;
      g.fillRect(0, 0, size, size);
      g.globalCompositeOperation = 'destination-out';
      g.fillStyle = '#000';
      disc(inner);
      g.fill();
      g.globalCompositeOperation = 'source-over';

      // On the sand: the long shadow of the wall nearest the light, and a
      // thin dark seam all round where the sand meets the wood.
      g.save();
      disc(inner);
      g.clip();
      const shade = Math.max(10 * u, trayR * 0.11);
      const off = shade * 0.6;
      const cast = g.createRadialGradient(
        mid + off,
        mid + off,
        inner - shade,
        mid + off,
        mid + off,
        inner + off * Math.SQRT2,
      );
      cast.addColorStop(0, 'rgba(10,8,16,0)');
      cast.addColorStop(0.5, 'rgba(10,8,16,0.2)');
      cast.addColorStop(0.85, 'rgba(10,8,16,0.5)');
      cast.addColorStop(1, 'rgba(10,8,16,0.68)');
      g.fillStyle = cast;
      g.fillRect(0, 0, size, size);
      const seam = g.createRadialGradient(mid, mid, inner - 5 * u, mid, mid, inner);
      seam.addColorStop(0, 'rgba(0,0,0,0)');
      seam.addColorStop(1, 'rgba(0,0,0,0.42)');
      g.fillStyle = seam;
      g.fillRect(0, 0, size, size);
      g.restore();

      // The wood, clipped to the ring.
      g.save();
      g.beginPath();
      g.arc(mid, mid, outer, 0, TAU);
      g.arc(mid, mid, inner, 0, TAU, true);
      g.clip();
      const wood = g.createLinearGradient(0, 0, size, size * 0.35);
      wood.addColorStop(0, '#6a4428');
      wood.addColorStop(0.5, '#7a5030');
      wood.addColorStop(1, '#5c3a21');
      g.fillStyle = wood;
      g.fillRect(0, 0, size, size);
      // Grain: long lines that wander a little, some dark, a few pale.
      const lines = Math.ceil(size / (1.7 * u));
      for (let n = 0; n < lines; n++) {
        const y = scatter(n) * size;
        const pale = scatter(n + 0.37) > 0.72;
        const alpha = 0.05 + 0.2 * scatter(n + 0.61) ** 2;
        g.strokeStyle = pale ? `rgba(214,160,104,${alpha * 0.8})` : `rgba(38,20,8,${alpha})`;
        g.lineWidth = (0.5 + 1.3 * scatter(n + 0.11)) * u;
        const f1 = (0.004 + 0.006 * scatter(n + 0.23)) / u;
        const f2 = (0.017 + 0.02 * scatter(n + 0.47)) / u;
        const p1 = scatter(n + 0.83) * TAU;
        const p2 = scatter(n + 0.91) * TAU;
        const sway = (3 + 9 * scatter(n + 0.05)) * u;
        g.beginPath();
        for (let x = 0; x <= size; x += 10 * u) {
          const yy = y + Math.sin(x * f1 + p1) * sway + Math.sin(x * f2 + p2) * sway * 0.18;
          if (x === 0) g.moveTo(x, yy);
          else g.lineTo(x, yy);
        }
        g.stroke();
      }
      // Its rounded section, as thin rings. The side of the round that faces
      // the light is bright and the side that faces away is dark, and which
      // side that is swaps between the near edge of the tray and the far one.
      const bands = 16;
      const reach = outer * Math.SQRT1_2;
      for (let n = 0; n < bands; n++) {
        const t = (n + 0.5) / bands;
        const lean = Math.cos(Math.PI * t);
        const near = lean > 0 ? `rgba(0,0,0,${0.62 * lean})` : `rgba(255,232,196,${-0.4 * lean})`;
        const far = lean > 0 ? `rgba(255,232,196,${0.3 * lean})` : `rgba(0,0,0,${-0.6 * lean})`;
        const lit = g.createLinearGradient(mid - reach, mid - reach, mid + reach, mid + reach);
        lit.addColorStop(0, near);
        lit.addColorStop(0.5, 'rgba(0,0,0,0)');
        lit.addColorStop(1, far);
        g.strokeStyle = lit;
        g.lineWidth = rimW / bands + 0.75;
        disc(inner + rimW * t);
        g.stroke();
      }
      // Both edges fall away into shade.
      const at = (radius: number): number => clamp(radius / outer, 0, 1);
      const edges = g.createRadialGradient(mid, mid, 0, mid, mid, outer);
      edges.addColorStop(at(inner), 'rgba(0,0,0,0.6)');
      edges.addColorStop(at(inner + rimW * 0.16), 'rgba(0,0,0,0)');
      edges.addColorStop(at(outer - rimW * 0.2), 'rgba(0,0,0,0)');
      edges.addColorStop(1, 'rgba(0,0,0,0.65)');
      g.fillStyle = edges;
      g.fillRect(0, 0, size, size);
      // A polish highlight where the round faces the light squarely.
      const glowX = mid - (inner + rimW * 0.68) * Math.SQRT1_2;
      const glow = g.createRadialGradient(glowX, glowX, 0, glowX, glowX, outer * 0.62);
      glow.addColorStop(0, 'rgba(255,240,214,0.5)');
      glow.addColorStop(0.5, 'rgba(255,240,214,0.12)');
      glow.addColorStop(1, 'rgba(255,240,214,0)');
      g.strokeStyle = glow;
      g.lineWidth = rimW * 0.12;
      disc(inner + rimW * 0.68);
      g.stroke();
      g.restore();
    };

    /**
     * The grains, into the image. A warm key light from the upper left on the
     * slopes and on each grain's own tilt, a cool fill in the hollows, short
     * shadows thrown by the ridges, and the odd grain that glitters.
     */
    const shadeDirty = (): void => {
      if (dirtyX1 < dirtyX0 || dirtyY1 < dirtyY0) return;
      // A changed cell can shade its neighbours as far as the longest shadow.
      const pad = shadowStep[SHADOW_REACH.length - 1] + 1;
      const x0 = Math.max(0, dirtyX0 - pad);
      const y0 = Math.max(0, dirtyY0 - pad);
      const x1 = Math.min(gw - 1, dirtyX1 + pad);
      const y1 = Math.min(gw - 1, dirtyY1 + pad);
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
        const down = (j < gw - 1 ? j + 1 : j) * gw;
        const row = j * gw;
        const north = (j >= around ? j - around : 0) * gw;
        const south = (j + around < gw ? j + around : gw - 1) * gw;
        for (let i = x0; i <= x1; i++) {
          const k = row + i;
          const cover = mask[k];
          if (cover === 0) {
            pixels[k] = 0;
            continue;
          }
          const height = h[k];
          // Loose grains piled on a ridge are rough; a ploughed floor is packed smooth.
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
          // Hollows see less of the sky.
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
          pixels[k] = ((cover << 24) | ((bl | 0) << 16) | ((g | 0) << 8) | (r | 0)) >>> 0;
        }
      }
      sandCtx.putImageData(image, 0, 0, x0, y0, x1 - x0 + 1, y1 - y0 + 1);
      dirtyX0 = 0;
      dirtyY0 = 0;
      dirtyX1 = -1;
      dirtyY1 = -1;
    };

    /**
     * The steel ball, seen from above: the dark room overhead in the middle
     * of it, the sand all round it reflected toward its edge, one hard
     * highlight, and its shadow on the sand.
     */
    const paintBall = (): void => {
      const r = ball * ctx.dpr;
      const size = Math.ceil(r * 6);
      const mid = size / 2;
      ballSprite.width = size;
      ballSprite.height = size;
      const g = ballSprite.getContext('2d');
      if (!g) return;
      const base = SANDS[sand] ?? SANDS.pale;
      const tint = (k: number): string =>
        `rgb(${Math.round(base[0] * k)},${Math.round(base[1] * k)},${Math.round(base[2] * k)})`;

      // The thrown shadow, long toward the lower right, then the dark under the ball.
      g.save();
      g.translate(mid + r * 0.55, mid + r * 0.6);
      g.rotate(Math.PI / 4);
      g.scale(1.45, 1);
      const thrown = g.createRadialGradient(0, 0, r * 0.2, 0, 0, r * 1.2);
      thrown.addColorStop(0, 'rgba(8,6,14,0.58)');
      thrown.addColorStop(1, 'rgba(8,6,14,0)');
      g.fillStyle = thrown;
      g.beginPath();
      g.arc(0, 0, r * 1.2, 0, TAU);
      g.fill();
      g.restore();
      const under = g.createRadialGradient(mid, mid, r * 0.8, mid, mid, r * 1.3);
      under.addColorStop(0, 'rgba(0,0,0,0.5)');
      under.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = under;
      g.beginPath();
      g.arc(mid, mid, r * 1.3, 0, TAU);
      g.fill();

      const body = g.createRadialGradient(mid - r * 0.1, mid - r * 0.12, 0, mid, mid, r);
      body.addColorStop(0, '#465062');
      body.addColorStop(0.34, '#232a36');
      body.addColorStop(0.56, tint(0.5));
      body.addColorStop(0.8, tint(0.95));
      body.addColorStop(0.93, tint(0.45));
      body.addColorStop(1, '#0b0d12');
      g.fillStyle = body;
      g.beginPath();
      g.arc(mid, mid, r, 0, TAU);
      g.fill();
      // The side away from the light is darker.
      const turn = g.createLinearGradient(mid - r, mid - r, mid + r, mid + r);
      turn.addColorStop(0.35, 'rgba(0,0,0,0)');
      turn.addColorStop(1, 'rgba(0,0,0,0.5)');
      g.fillStyle = turn;
      g.fill();
      // The lamp: a soft bloom, then the hard spot.
      const hx = mid - r * 0.36;
      const hy = mid - r * 0.4;
      const bloom = g.createRadialGradient(hx, hy, 0, hx, hy, r * 0.62);
      bloom.addColorStop(0, 'rgba(255,250,238,0.8)');
      bloom.addColorStop(0.35, 'rgba(255,250,238,0.28)');
      bloom.addColorStop(1, 'rgba(255,250,238,0)');
      g.fillStyle = bloom;
      g.fill();
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.arc(hx, hy, r * 0.15, 0, TAU);
      g.fill();
    };

    /** Shade what the ball touched, then each stripe the fade settled since the last draw. */
    const shadeSand = (): void => {
      shadeDirty();
      for (let n = 0; n < staleN; n++) {
        dirtyX0 = 0;
        dirtyX1 = gw - 1;
        dirtyY0 = Math.floor((stale[n] * gw) / FADE_STRIPES);
        dirtyY1 = Math.floor(((stale[n] + 1) * gw) / FADE_STRIPES);
        shadeDirty();
      }
      staleN = 0;
    };

    /* ----- allocation and layout ----- */

    const layout = (): void => {
      const u = ctx.dpr;
      const size = Math.min(ctx.width, ctx.height);
      rimW = Math.max(10 * u, size * 0.035);
      // Centred in the space under the toolbar, and never so big the rim meets an edge.
      trayR = Math.min(size * TRAY, ctx.height * 0.43 - rimW);
      cx = ctx.width / 2;
      cy = ctx.height * (TOOLBAR + 1) * 0.5;
      rhoMax = trayR - (ball + 2) * u;
    };

    const allocate = (): boolean => {
      const key2 = `${ctx.width}x${ctx.height}`;
      if (key2 === layoutKey) return false;
      layoutKey = key2;
      layout();
      let size = Math.max(1, CELL_CSS * ctx.dpr);
      if ((trayR * 2) ** 2 / (size * size) > MAX_CELLS) size = (trayR * 2) / Math.sqrt(MAX_CELLS);
      cell = size;
      css = ctx.dpr / cell;
      gw = Math.ceil((trayR * 2) / cell) + 2;
      gridHalf = (gw * cell) / 2;
      const count = gw * gw;
      h = new Float32Array(count);
      grain = new Float32Array(count);
      bumpX = new Int8Array(count);
      bumpY = new Int8Array(count);
      glint = new Uint8Array(count);
      mask = new Uint8Array(count);
      cellAngle = new Float32Array(count);
      for (let s = 0; s < SHADOW_REACH.length; s++) {
        shadowStep[s] = Math.max(1, Math.round(SHADOW_REACH[s] * css * Math.SQRT1_2));
        shadowRise[s] = (SHADOW_RISE * shadowStep[s] * Math.SQRT2) / css;
      }
      around = Math.max(1, Math.round(3 * css));
      // Blotches: a coarse grid of tones, smoothed between its corners.
      const coarse = Math.max(2, MOTTLE_SIZE * css);
      const cw = Math.ceil(gw / coarse) + 2;
      const blotch = new Float32Array(cw * cw);
      for (let k = 0; k < blotch.length; k++) blotch[k] = (rng.next() - 0.5) * 2 * MOTTLE;
      for (let j = 0; j < gw; j++) {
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
          const dx = (i + 0.5) * cell - gridHalf;
          const dy = (j + 0.5) * cell - gridHalf;
          mask[k] = Math.round(255 * clamp((trayR - Math.hypot(dx, dy)) / cell + 0.5, 0, 1));
          cellAngle[k] = Math.atan2(dy, dx);
        }
      }
      sandCanvas.width = gw;
      sandCanvas.height = gw;
      image = sandCtx.createImageData(gw, gw);
      pixels = new Uint32Array(image.data.buffer);
      paintRim();
      paintBall();
      markAll();
      staleN = 0;
      wipeAt = -1;
      font = `600 ${Math.round(13 * ctx.dpr)}px system-ui, sans-serif`;
      pool = c2d.createRadialGradient(
        cx,
        cy,
        trayR * 0.5,
        cx,
        cy,
        Math.max(ctx.width, ctx.height) * 0.72,
      );
      pool.addColorStop(0, '#1a202c');
      pool.addColorStop(0.45, '#11151d');
      pool.addColorStop(1, BACKGROUND);
      return true;
    };

    /* ----- the figures: parameter targets and the morph toward them ----- */

    /** Label for the quiet readout. */
    const describe = (fam: number, k: number): string => {
      if (fam === ROSE) return `rosette ${ROSETTES[k][0]}:${ROSETTES[k][1]}`;
      if (fam === RINGS) return k === 1 ? '1 petal' : `${k} petals`;
      return 'spiral';
    };

    /** The angular speed that moves the ball at about `speed` CSS px/s along this shape. */
    const omegaFor = (speed: number, centre: number, swing: number, q: number): number =>
      speed / ((rhoMax / ctx.dpr) * Math.hypot(centre, swing * q));

    /** Start a morph, from where every parameter is now, toward this figure. */
    const aim = (fam: number, k: number): void => {
      from.set(live);
      morphT = 0;
      morphDur = Math.max(1, params.num('morph'));
      const sign = rng.next() < 0.5 ? -1 : 1;
      if (fam === ROSE) {
        const q = (ROSETTES[k][0] / ROSETTES[k][1]) * (1 + NUDGE * sign);
        to[P_Q] = q;
        to[P_SWING] = 0.44;
        to[P_CENTRE] = 0.5;
        to[P_DEPTH] = rng.range(0, 0.05);
        to[P_OMEGA] = omegaFor(rng.range(SPEED_ROSE[0], SPEED_ROSE[1]), 0.5, 0.44, q);
        to[P_SPIN] = 0.03 * sign;
        to[P_SWEEP] = to[P_OMEGA] / (2 * 20);
      } else if (fam === RINGS) {
        const stagger = k === 1 ? 0.04 * sign : rng.pick(STAGGER);
        const q = k + stagger;
        const swing = k === 1 ? 0.2 : Math.min(0.085, 0.55 / k);
        to[P_Q] = q;
        to[P_SWING] = swing;
        to[P_CENTRE] = 0.5;
        to[P_DEPTH] = k === 1 ? 0.25 : 0.36;
        to[P_OMEGA] = omegaFor(SPEED_RINGS, 0.5, swing, q);
        to[P_SPIN] = 0.02 * sign;
        to[P_SWEEP] = to[P_OMEGA] / (2 * rng.range(8, 12));
      } else {
        to[P_Q] = 1;
        to[P_SWING] = 0;
        to[P_CENTRE] = 0.5;
        to[P_DEPTH] = 0.47;
        to[P_OMEGA] = omegaFor(SPEED_SPIRAL, 0.5, 0, 1);
        to[P_SPIN] = 0;
        to[P_SWEEP] = to[P_OMEGA] / (2 * rng.range(12, 16));
      }
      family = fam;
      key = k;
      wanderT = 0;
    };

    /** Pick the next figure as the Figures and Petals controls ask, and morph to it. */
    const nextFigure = (): void => {
      const want = params.str('figures');
      const asked = Math.round(params.num('petals'));
      let fam = ROSE;
      if (want === 'petals') fam = RINGS;
      else if (want === 'spirals') fam = SPIRAL;
      else if (want === 'mix') {
        if (asked > 0) {
          fam = RINGS;
        } else {
          for (let tries = 0; tries < 8; tries++) {
            const roll = rng.next();
            fam = roll < 0.4 ? ROSE : roll < 0.8 ? RINGS : SPIRAL;
            if (fam !== family) break;
          }
        }
      }
      let k: number;
      if (fam === ROSE) {
        k = rng.int(0, ROSETTES.length);
        for (let tries = 0; tries < 8 && fam === family && k === key; tries++) {
          k = rng.int(0, ROSETTES.length);
        }
      } else if (fam === RINGS) {
        k = asked > 0 ? asked : rng.pick(PETALS);
        for (let tries = 0; tries < 8 && asked <= 0 && fam === family && k === key; tries++) {
          k = rng.pick(PETALS);
        }
      } else {
        k = 0;
      }
      aim(fam, k);
    };

    /** Say something quiet near the bottom of the tray. */
    const say = (text: string): void => {
      readout = text;
      readoutT = READOUT;
    };

    /** One wheel notch is one more or one fewer petal, or the next rosette. */
    const wheelStep = (notches: number): void => {
      let fam = family;
      let k: number;
      if (family === RINGS) {
        k = clamp(key + notches, 1, 12);
      } else if (family === ROSE) {
        k = clamp(key + notches, 0, ROSETTES.length - 1);
      } else {
        fam = RINGS;
        k = notches > 0 ? 3 : 12;
      }
      if (fam === family && k === key) {
        say(describe(fam, k));
        return;
      }
      aim(fam, k);
      say(describe(fam, k));
      if (fam === RINGS && params.num('petals') !== 0) {
        params.set('petals', k);
        seenPetals = Math.round(params.num('petals'));
      }
    };

    /* ----- the generator ----- */

    /** Where the generator says the ball is, from its phases and the parameters in use. */
    const genPoint = (): void => {
      const base = eff[P_CENTRE] + eff[P_DEPTH] * tri(sigma);
      const share = clamp(base + eff[P_SWING] * Math.sin(psi), NEAR, FAR);
      const radius = share * rhoMax;
      genX = radius * Math.cos(theta);
      genY = radius * Math.sin(theta);
    };

    /** Morph the live parameters, drift them, and write the values to use into `eff`. */
    const shape = (dt: number): void => {
      if (morphT < morphDur) {
        morphT += dt;
        const u = Math.min(1, morphT / morphDur);
        const s = u * u * (3 - 2 * u);
        for (let i = 0; i < P_COUNT; i++) live[i] = from[i] + (to[i] - from[i]) * s;
      }
      const drift = clamp(params.num('drift'), 0, 1);
      const rate = TAU * (0.01 + 0.04 * drift);
      for (let i = 0; i < P_COUNT; i++) {
        driftA[i] += rate * spread[i] * dt;
        driftB[i] += rate * spread[i] * GOLDEN * dt;
        eff[i] = live[i];
      }
      const m = (i: number): number => 0.5 * (Math.sin(driftA[i]) + Math.sin(driftB[i])) * drift;
      eff[P_Q] += DRIFT_Q * m(P_Q);
      eff[P_SWING] *= 1 + DRIFT_SWING * m(P_SWING);
      eff[P_CENTRE] += DRIFT_CENTRE * m(P_CENTRE);
      eff[P_OMEGA] *= 1 + DRIFT_OMEGA * m(P_OMEGA);
      eff[P_SPIN] += DRIFT_SPIN * m(P_SPIN);
    };

    /** Settle part of the sand toward flat: one stripe of rows each tick, round robin. */
    const settle = (dt: number): void => {
      const rate = clamp(params.num('fade'), 0, 1) * FADE_RATE;
      if (rate <= 0) return;
      fadeStripe = (fadeStripe + 1) % FADE_STRIPES;
      const y0 = Math.floor((fadeStripe * gw) / FADE_STRIPES);
      const y1 = Math.floor(((fadeStripe + 1) * gw) / FADE_STRIPES);
      const keep = Math.exp(-rate * dt * FADE_STRIPES);
      for (let k = y0 * gw; k < y1 * gw; k++) {
        const v = h[k] * keep;
        h[k] = v < 1e-4 && v > -1e-4 ? 0 : v;
      }
      if (staleN < FADE_STRIPES) stale[staleN++] = fadeStripe;
    };

    /**
     * One tick of the ball, split into pieces short enough to plough as curves.
     * The phases always advance; the hand, when there is one, only moves the ball.
     */
    const run = (dt: number): void => {
      shape(dt);
      const startX = posX;
      const startY = posY;
      const u = ctx.dpr;
      const reach = Math.max(lastStep, dragging ? DRAG_SPEED * u * dt : 0) * 1.25;
      const n = clamp(Math.ceil(reach / (STAMP_STEP * u)), 1, MAX_SUBSTEPS);
      const sub = dt / n;
      const r0 = GROOVE * ball * css;
      const r1 = REACH * ball * css;
      for (let s = 0; s < n; s++) {
        theta += eff[P_OMEGA] * pace * sub;
        psi += (eff[P_Q] * eff[P_OMEGA] + eff[P_SPIN]) * pace * sub;
        sigma += eff[P_SWEEP] * pace * sub;
        genPoint();
        if (dragging) {
          let dx = pointer.x - cx - heldX;
          let dy = pointer.y - cy - heldY;
          const away = Math.hypot(dx, dy);
          const most = DRAG_SPEED * u * sub;
          if (away > most) {
            dx *= most / away;
            dy *= most / away;
          }
          heldX += dx;
          heldY += dy;
          const out = Math.hypot(heldX, heldY);
          if (out > rhoMax) {
            heldX *= rhoMax / out;
            heldY *= rhoMax / out;
          }
          posX = heldX;
          posY = heldY;
        } else if (blendT < 1) {
          blendT = Math.min(1, blendT + sub / RETURN_TIME);
          const w = smoothstep(0, 1, blendT);
          posX = lerp(heldX, genX, w);
          posY = lerp(heldY, genY, w);
        } else {
          posX = genX;
          posY = genY;
        }
        qx = (gridHalf + posX) / cell;
        qy = (gridHalf + posY) / cell;
        strip(prevQx, prevQy, qx, qy, r0, r1, false, true);
        prevQx = qx;
        prevQy = qy;
      }
      theta = wrap(theta, TAU);
      psi = wrap(psi, TAU);
      sigma = wrap(sigma, TAU);
      lastStep = Math.hypot(posX - startX, posY - startY);
      settle(dt);
    };

    /** The autonomous part of a tick: the Wander clock, then the ball. */
    const tick = (dt: number): void => {
      clock += dt;
      const every = params.num('every');
      wanderT += dt;
      if (every > 0 && wanderT >= every) nextFigure();
      run(dt);
    };

    /** Put the ball at the start of its path, then run ahead so the first frame shows a figure. */
    const preRun = (): void => {
      shape(0);
      genPoint();
      posX = genX;
      posY = genY;
      heldX = genX;
      heldY = genY;
      dragging = false;
      pending = false;
      blendT = 1;
      lastStep = 0;
      joinX = NaN;
      prevQx = (gridHalf + posX) / cell;
      prevQy = (gridHalf + posY) / cell;
      // The table is slow, so the warm-up runs its clock four times over to
      // show a whole figure without taking four times as long.
      const ticks = Math.round(PRE_RUN * 60);
      for (let i = 0; i < ticks; i++) tick(4 / 60);
      markAll();
      staleN = 0;
    };
    const refresh = (): void => {
      if (allocate()) preRun();
    };

    const stopNext = params.onAction('next', () => nextFigure());
    const stopWipe = params.onAction('wipe', () => {
      wipeAt = 0;
    });

    sand = params.str('sand');
    ball = clamp(params.num('ball'), MIN_BALL, MAX_BALL);
    pace = clamp(params.num('speed'), 0.25, 4);
    seenFigures = params.str('figures');
    seenPetals = Math.round(params.num('petals'));
    // The opening figure: a 5:3 rosette, already in place.
    allocate();
    aim(ROSE, 3);
    live.set(to);
    from.set(to);
    morphT = morphDur;
    preRun();

    /* ----- update ----- */

    const update = (dt: number): void => {
      refresh();
      const wantSand = params.str('sand');
      if (wantSand !== sand) {
        sand = wantSand;
        paintBall();
        markAll();
      }
      const wantBall = clamp(params.num('ball'), MIN_BALL, MAX_BALL);
      if (wantBall !== ball) {
        ball = wantBall;
        rhoMax = trayR - (ball + 2) * ctx.dpr;
        paintBall();
      }
      pace = clamp(params.num('speed'), 0.25, 4);
      readoutT = Math.max(0, readoutT - dt);

      // Changing Figures or Petals glides to a figure that fits, now.
      const wantFigures = params.str('figures');
      const wantPetals = Math.round(params.num('petals'));
      if (wantFigures !== seenFigures || wantPetals !== seenPetals) {
        seenFigures = wantFigures;
        seenPetals = wantPetals;
        nextFigure();
      }

      /* The hand: a press that stays or moves takes hold of the ball, a quick one is a click. */
      const inTray = Math.hypot(pointer.x - cx, pointer.y - cy) < trayR;
      if (pointer.pressed && inTray) {
        pending = true;
        pressAt = clock;
        pressX = pointer.x;
        pressY = pointer.y;
      }
      if (pending && pointer.primary) {
        const moved = Math.hypot(pointer.x - pressX, pointer.y - pressY);
        if (moved > CLICK_MOVE * ctx.dpr || clock - pressAt > CLICK_TIME) {
          pending = false;
          dragging = true;
          heldX = posX;
          heldY = posY;
        }
      }
      if (!pointer.primary) {
        if (pending) {
          nextFigure();
          pending = false;
        }
        if (dragging) {
          dragging = false;
          blendT = 0;
        }
      }

      if (pointer.notches !== 0 && pointer.inside) wheelStep(-pointer.notches);

      tick(dt);

      /* Right-drag smooths the sand under a broad brush. */
      if (pointer.secondary) {
        const bx = (pointer.x - cx + gridHalf) / cell;
        const by = (pointer.y - cy + gridHalf) / cell;
        const ax = bx - pointer.dx / cell;
        const ay = by - pointer.dy / cell;
        const radius = BRUSH * css;
        const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / (radius * 0.35)));
        for (let s = 1; s <= steps; s++) {
          flatten(lerp(ax, bx, s / steps), lerp(ay, by, s / steps), radius);
        }
      }

      /* The wiper: a front sweeping once round, flattening behind it. */
      if (wipeAt >= 0) {
        const before = wipeAt;
        const next = wipeAt + ((TAU + WIPE_BAND) / WIPE_TIME) * dt;
        for (let k = 0; k < h.length; k++) {
          if (mask[k] === 0) continue;
          const rel = wrap(cellAngle[k] - wipeFrom, TAU);
          if (rel > next || rel <= before - WIPE_BAND) continue;
          h[k] = rel < next - WIPE_BAND ? 0 : h[k] * 0.5;
        }
        markAll();
        wipeAt = next >= TAU + WIPE_BAND ? -1 : next;
      }
    };

    /* ----- draw ----- */

    const drawBall = (): void => {
      const half = ballSprite.width / 2;
      c2d.drawImage(ballSprite, cx + posX - half, cy + posY - half);
    };

    const drawWiper = (): void => {
      if (wipeAt < 0 || wipeAt > TAU) return;
      const a = wipeFrom + wipeAt;
      const length = trayR + rimW * 0.4;
      c2d.save();
      c2d.translate(cx, cy);
      c2d.rotate(a);
      c2d.fillStyle = 'rgba(0,0,0,0.3)';
      c2d.fillRect(0, 2 * ctx.dpr, length, 4 * ctx.dpr);
      c2d.fillStyle = '#8a6426';
      c2d.fillRect(0, -2 * ctx.dpr, length, 4 * ctx.dpr);
      c2d.fillStyle = '#f0d49a';
      c2d.fillRect(0, -2 * ctx.dpr, length, 1.5 * ctx.dpr);
      c2d.fillStyle = '#2a303a';
      c2d.beginPath();
      c2d.arc(0, 0, 6 * ctx.dpr, 0, TAU);
      c2d.fill();
      c2d.restore();
    };

    const drawReadout = (): void => {
      if (readoutT <= 0) return;
      c2d.globalAlpha = Math.min(1, readoutT / 0.4);
      c2d.font = font;
      c2d.letterSpacing = `${1.2 * ctx.dpr}px`;
      c2d.textAlign = 'center';
      c2d.textBaseline = 'middle';
      const y = cy + trayR * 0.82;
      c2d.fillStyle = 'rgba(10,8,16,0.55)';
      c2d.fillText(readout, cx + ctx.dpr, y + ctx.dpr);
      c2d.fillStyle = 'rgba(255,244,222,0.85)';
      c2d.fillText(readout, cx, y);
      c2d.globalAlpha = 1;
    };

    const render = (): void => {
      c2d.globalAlpha = 1;
      c2d.fillStyle = pool ?? BACKGROUND;
      c2d.fillRect(0, 0, ctx.width, ctx.height);

      shadeSand();
      c2d.imageSmoothingEnabled = true;
      c2d.drawImage(sandCanvas, cx - gridHalf, cy - gridHalf, gw * cell, gw * cell);
      c2d.drawImage(frame, cx - frame.width / 2, cy - frame.height / 2);
      drawBall();
      drawWiper();
      drawReadout();
    };

    const instance: ToyInstance = {
      update,
      render,
      resize: refresh,
      dispose() {
        stopNext();
        stopWipe();
      },
    };
    return instance;
  },
});
