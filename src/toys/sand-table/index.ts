import {
  SAVE_CORNER,
  TAU,
  clamp,
  copyCanvas,
  damp,
  defineToy,
  lerp,
  smoothstep,
  wrap,
  clickOver,
  createDetent,
  knobClick,
  type ToyInstance,
  type Detent,
} from '@sdk';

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
const MIN_BALL = 5.5;
const MAX_BALL = 13.5;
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
/** The dials turn through 270 degrees, from the lower left round over the top. */
const DIAL_START = 0.75 * Math.PI;
const DIAL_SWEEP = 1.5 * Math.PI;
/** CSS pixels of upward drag from one end of a dial to the other, and the least for a click. */
const DIAL_DRAG = 220;
const DIAL_APART = 12;
/** The slowest and fastest the ball runs, as multiples of its natural pace. */
const MIN_PACE = 0.25;
/** The positions of the Figures and Sand selector dials, in order. */
const FIGURE_KEYS: readonly string[] = ['mix', 'roses', 'petals', 'spirals'];
const FIGURE_NAMES: readonly string[] = ['MIX', 'ROSETTES', 'RINGS', 'SPIRALS'];
const SAND_KEYS: readonly string[] = ['pale', 'golden', 'rose', 'white', 'slate', 'charcoal'];
const MAX_PACE = 4;

/** How fast the ball follows a dragged cursor, in CSS pixels per second. */
const DRAG_SPEED = 900;
/**
 * Seconds over which a ball let go off its figure's reach (inside the
 * innermost ring, say) eases its figure back to its own size.
 */
const SETTLE_TIME = 8;
/** Steps round the sweep phase searched for a figure through the ball's new place. */
const REPHASE_STEPS = 96;
/** A press this short and this still is a click, not a drag. */
const CLICK_TIME = 0.25;
const CLICK_MOVE = 6;
/** Seconds of drawing done before the first frame. */
const PRE_RUN = 24;
/** A resize this soon after opening is the layout settling, not the user. */
const OPENING = 0.5;
/** Seconds the wiper's arm takes to go once round, easing in and out. */
const WIPE_TIME = 4.5;
/** Seconds the arm takes to lower onto the sand before it moves, and to lift after. */
const WIPE_LIFT = 0.35;
/** The radius of the arm's hub, in CSS pixels. */
const WIPER_HUB = 10;
/** The sand the arm pushes heaps up ahead of it: how far, in CSS pixels, and how high. */
const BERM_REACH = 24;
/** How far ahead of the rod, in CSS pixels, the heap is highest. */
const BERM_CREST = 7;
const BERM = 1.8;
/** The fine combing its tines leave behind: the pitch, in CSS pixels, and the depth. */
const COMB_PITCH = 7;
const COMB = 0.14;
/** The ball keeps this far, as a share of the tray, from the centre and the rim. */
const NEAR = 0.02;
const FAR = 0.98;
/** The most pieces one tick's movement is split into. */
const MAX_SUBSTEPS = 40;

/** Settling: the sand is faded a stripe of rows at a time, round robin. */
const FADE_STRIPES = 32;
/** The fade rate at the Fade control's top: a groove halves in about four minutes. */
const FADE_RATE = Math.LN2 / 240;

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
const SPEED_ROSE: readonly [number, number] = [7, 12];
const SPEED_RINGS = 9;
const SPEED_SPIRAL = 13;
/** Seconds a quiet readout stays up after the wheel. */
const READOUT = 1.2;

/** The rounded triangle that sweeps rings and spirals in and out at an even pace. */
function tri(s: number): number {
  return (2 / Math.PI) * Math.asin(0.985 * Math.sin(s));
}

/**
 * A brass dial beside the tray. `norm` is its setting, 0 to 1 along the scale,
 * and always on one of its detents.
 */
interface Dial {
  label: string;
  norm: number;
  /** Where the hand has turned it to, which can be between two detents. */
  turn: number;
  /** How it moves as drawn: it gives under the hand, and springs from click to click. */
  feel: Detent;
  detents: number;
  x: number;
  y: number;
  held: boolean;
  hover: number;
  press: number;
  flash: number;
  scale: HTMLCanvasElement;
  /** What it is set to, as words on the label. */
  text: () => string;
}

/** Where on the dial's face a setting points, as a canvas angle. */
function dialAngle(norm: number): number {
  return DIAL_START + DIAL_SWEEP * norm;
}

export default defineToy({
  id: 'sand-table',
  name: 'Sand Table',
  blurb:
    'A steel ball drifts through the sand, morphing from figure to figure. Drag to steer it, click for a new figure, and turn the brass dials.',
  author: 'OK Studio',
  tags: ['2d', 'tactile', 'calm'],
  accent: BRASS,
  surface: '2d',
  mouse: { right: 'Smooth', wheel: { label: 'Shape' } },
  tickRate: 60,
  // Every setting is a brass dial on the canvas, so the shell shows no panel.
  controls: [],

  setup(ctx) {
    const { c2d, pointer, rng } = ctx;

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
    /** Each cell's distance from the tray centre, in device pixels, for the wiper. */
    let cellRad = new Float32Array(0);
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

    /** Seconds since the wipe began, or -1 when idle. */
    let wipeT = -1;
    /** How far round the wiper's arm is, in radians, or -1 before it moves. */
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

    /** The dials, top to bottom: Speed, Petals, Drift. */
    const makeDial = (label: string, norm: number, detents: number, text: () => string): Dial => ({
      text,
      label,
      norm,
      turn: norm,
      feel: createDetent(norm, detents),
      detents,
      x: 0,
      y: 0,
      held: false,
      hover: 0,
      press: 0,
      flash: 0,
      scale: document.createElement('canvas'),
    });
    const at = (dial: Dial): number => Math.round(dial.norm * dial.detents);
    const speedDial = makeDial('SPEED', 0.5, 8, () => {
      const v = MIN_PACE * (MAX_PACE / MIN_PACE) ** speedDial.norm;
      return `${v < 1 ? v.toFixed(2) : v.toFixed(1)}x`;
    });
    const petalDial = makeDial('PETALS', 0, 12, () => {
      const k = at(petalDial);
      return k === 0 ? 'AUTO' : `${k}`;
    });
    const figureDial = makeDial('FIGURES', 0, 3, () => FIGURE_NAMES[at(figureDial)]);
    const driftDial = makeDial('DRIFT', 0.5, 10, () => {
      return `${Math.round(driftDial.norm * 100)}%`;
    });
    // 40 seconds, on a scale from 2.5 to 80 that doubles every two detents.
    const morphDial = makeDial('MORPH', 8 / 10, 10, () => {
      return `${Math.round(2.5 * 32 ** morphDial.norm)}s`;
    });
    // Six minutes, on a scale from off to ten minutes, minute by minute.
    const everyDial = makeDial('EVERY', 6 / 10, 10, () => {
      const v = at(everyDial) * 60;
      if (v === 0) return 'OFF';
      return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`;
    });
    const fadeDial = makeDial('FADE', 0.4, 10, () => {
      return `${Math.round(fadeDial.norm * 100)}%`;
    });
    const ballDial = makeDial('BALL', (BALL - MIN_BALL) / (MAX_BALL - MIN_BALL), 8, () => {
      return (MIN_BALL + (MAX_BALL - MIN_BALL) * ballDial.norm).toFixed(1);
    });
    const sandDial = makeDial('SAND', 0, 5, () => SAND_KEYS[at(sandDial)].toUpperCase());
    /** Two columns: how it moves on the left, the rest beside it. */
    const dials: readonly Dial[] = [
      speedDial,
      petalDial,
      figureDial,
      driftDial,
      morphDial,
      everyDial,
      fadeDial,
      ballDial,
      sandDial,
    ];
    const COLUMN = 5;
    /** The brass push button under the second column that wipes the tray. */
    const wipeButton = { x: 0, y: 0, hover: 0, press: 0, held: false };
    const buttonBezel = document.createElement('canvas');
    const buttonCap = document.createElement('canvas');
    const dialBase = document.createElement('canvas');
    const dialBody = document.createElement('canvas');
    const dialLight = document.createElement('canvas');
    let dialR = 1;
    let dialFont = '';
    /** What the dials are set to, as the table uses them. */
    const paceNow = (): number => MIN_PACE * (MAX_PACE / MIN_PACE) ** speedDial.norm;
    const petalsNow = (): number => Math.round(petalDial.norm * petalDial.detents);
    const driftNow = (): number => driftDial.norm;
    const figuresNow = (): string => FIGURE_KEYS[Math.round(figureDial.norm * figureDial.detents)];
    const morphNow = (): number => 2.5 * 32 ** morphDial.norm;
    const everyNow = (): number => Math.round(everyDial.norm * everyDial.detents) * 60;
    const fadeNow = (): number => fadeDial.norm;
    const ballNow = (): number => MIN_BALL + (MAX_BALL - MIN_BALL) * ballDial.norm;
    const sandNow = (): string => SAND_KEYS[Math.round(sandDial.norm * sandDial.detents)];

    /** The generator's own point, and where the ball is (centre-relative, device pixels). */
    let genX = 0;
    let genY = 0;
    let posX = 0;
    let posY = 0;
    /** The ball in hand: it is led to the cursor, and carries on from where it is let go. */
    let dragging = false;
    let heldX = 0;
    let heldY = 0;
    /**
     * What the figure's radius share lacks to reach where the ball was let
     * go, when no phase of it reaches there. It eases away to nothing.
     */
    let shareOff = 0;
    let pending = false;
    let pressAt = 0;
    let pressX = 0;
    let pressY = 0;
    /** The brush's cell position last tick, while the right button has stayed down. */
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

    /* ----- the wiper ----- */

    /** The wiper's arm, which turns, and its hub, which does not, so its light stays put. */
    const wiperArm = document.createElement('canvas');
    const wiperHub = document.createElement('canvas');
    /** Where the pivot sits in the arm's sprite. */
    let armOx = 0;
    let armOy = 0;

    /** The fresh combing the wiper leaves at a distance r (device pixels) from the centre. */
    const combAt = (r: number): number => {
      const pitch = COMB_PITCH * ctx.dpr;
      const hub = WIPER_HUB * ctx.dpr;
      return (
        COMB *
        Math.cos((TAU * r) / pitch) *
        smoothstep(hub, hub + pitch, r) *
        smoothstep(0, pitch, trayR - r)
      );
    };

    /**
     * Paint the wiper: a round brass rod from the centre out onto the rim,
     * with a steel tine under its trailing edge over each groove it combs, a
     * roller at its tip, and a domed hub.
     */
    const paintWiper = (): void => {
      const u = ctx.dpr;
      const hubR = WIPER_HUB * u;
      const length = trayR + rimW * 0.45;
      const w0 = 5.5 * u;
      const w1 = 3.5 * u;
      const tine = 3.5 * u;
      const pad = 3 * u;
      armOx = pad;
      armOy = w0 + tine + pad;
      wiperArm.width = Math.ceil(armOx + length + w1 * 2 + pad);
      wiperArm.height = Math.ceil(armOy * 2);
      const g = wiperArm.getContext('2d');
      if (g) {
        g.translate(armOx, armOy);
        // The tines trail the rod (it turns toward +y), one over each groove.
        g.fillStyle = '#23272e';
        const pitch = COMB_PITCH * u;
        for (let k = 0; ; k++) {
          const at = pitch * (k + 0.5);
          if (at > trayR - pitch * 0.5) break;
          if (at < hubR) continue;
          g.beginPath();
          g.roundRect(at - 0.9 * u, -w0 - tine, 1.8 * u, tine + w0 * 0.6, 0.9 * u);
          g.fill();
        }
        // The rod, round in section: bright along its spine, dark at its edges.
        const rod = g.createLinearGradient(0, -w0, 0, w0);
        rod.addColorStop(0, '#4a3210');
        rod.addColorStop(0.28, '#b8873a');
        rod.addColorStop(0.44, '#f4dc9e');
        rod.addColorStop(0.62, '#b8873a');
        rod.addColorStop(1, '#3e2a0c');
        g.fillStyle = rod;
        g.beginPath();
        g.moveTo(0, -w0);
        g.lineTo(length, -w1);
        g.arc(length, 0, w1, -Math.PI / 2, Math.PI / 2);
        g.lineTo(0, w0);
        g.closePath();
        g.fill();
        g.strokeStyle = 'rgba(20,12,2,0.75)';
        g.lineWidth = 0.8 * u;
        g.stroke();
        // The roller its tip runs on, over the rim.
        const roll = g.createRadialGradient(
          length - w1 * 0.6,
          -w1 * 0.5,
          0,
          length - w1 * 0.3,
          0,
          w1 * 1.3,
        );
        roll.addColorStop(0, '#f2f4f8');
        roll.addColorStop(0.5, '#8d95a3');
        roll.addColorStop(1, '#2b3038');
        g.fillStyle = roll;
        g.beginPath();
        g.arc(length - w1 * 0.3, 0, w1 * 1.3, 0, TAU);
        g.fill();
      }
      const hs = Math.ceil(hubR * 2 + pad * 2);
      wiperHub.width = hs;
      wiperHub.height = hs;
      const hb = wiperHub.getContext('2d');
      if (hb) {
        const m = hs / 2;
        const dome = hb.createRadialGradient(m - hubR * 0.35, m - hubR * 0.4, 0, m, m, hubR);
        dome.addColorStop(0, '#f6e0a4');
        dome.addColorStop(0.35, '#d0a650');
        dome.addColorStop(0.8, '#9c722c');
        dome.addColorStop(1, '#5a3d12');
        hb.fillStyle = dome;
        hb.beginPath();
        hb.arc(m, m, hubR, 0, TAU);
        hb.fill();
        hb.strokeStyle = 'rgba(28,16,3,0.85)';
        hb.lineWidth = 1.2 * u;
        hb.stroke();
        hb.fillStyle = 'rgba(255,250,235,0.8)';
        hb.beginPath();
        hb.ellipse(
          m - hubR * 0.32,
          m - hubR * 0.38,
          hubR * 0.24,
          hubR * 0.14,
          -Math.PI / 4,
          0,
          TAU,
        );
        hb.fill();
      }
    };

    /* ----- the brass dials ----- */

    /**
     * Paint the dial sprites: a seat and shadow (still), a knurled brass body
     * with a lathe-turned cap and a pointer (turns), the light on it (still,
     * because the light does not turn with the dial), and each dial's scale.
     */
    const paintDials = (): void => {
      const u = ctx.dpr;
      const size = Math.ceil(dialR * 3.6);
      const mid = size / 2;
      const r = dialR;
      const cap = r * 0.74;
      const reach = r * Math.SQRT1_2;
      for (const canvas of [dialBase, dialBody, dialLight]) {
        canvas.width = size;
        canvas.height = size;
      }

      const base = dialBase.getContext('2d');
      if (base) {
        const sx = mid + r * 0.18;
        const sy = mid + r * 0.22;
        const shadow = base.createRadialGradient(sx, sy, r * 0.7, sx, sy, r * 1.6);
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
      }

      const body = dialBody.getContext('2d');
      if (body) {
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
      }

      const light = dialLight.getContext('2d');
      if (light) {
        const across = (near: string, far: string): CanvasGradient => {
          const grad = light.createLinearGradient(
            mid - reach,
            mid - reach,
            mid + reach,
            mid + reach,
          );
          grad.addColorStop(0, near);
          grad.addColorStop(0.5, 'rgba(0,0,0,0)');
          grad.addColorStop(1, far);
          return grad;
        };
        // Turned metal throws the light back in a bow tie: two bright fans
        // along the light and two dark ones across it.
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
      }

      // The push button: a turned brass bezel, still, round a domed cap that
      // sinks when pressed. The cap is engraved with the sweep it starts; its
      // hand is drawn live, so that it turns with the wiper.
      for (const canvas of [buttonBezel, buttonCap]) {
        canvas.width = size;
        canvas.height = size;
      }
      const bz = buttonBezel.getContext('2d');
      if (bz) {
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
        let n = 0;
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
        // The well the cap sits in, and its lip, which faces the light below.
        const well = bz.createRadialGradient(mid, mid, r * 0.55, mid, mid, inner);
        well.addColorStop(0, '#140d04');
        well.addColorStop(1, '#050302');
        bz.fillStyle = well;
        bz.beginPath();
        bz.arc(mid, mid, inner, 0, TAU);
        bz.fill();
        const lip = bz.createLinearGradient(mid - reach, mid - reach, mid + reach, mid + reach);
        lip.addColorStop(0, 'rgba(0,0,0,0.6)');
        lip.addColorStop(1, 'rgba(255,236,190,0.45)');
        bz.strokeStyle = lip;
        bz.lineWidth = 1.2 * u;
        bz.stroke();
      }
      const b = buttonCap.getContext('2d');
      if (b) {
        const cr = r * 0.68;
        const dome = b.createRadialGradient(mid - cr * 0.35, mid - cr * 0.4, 0, mid, mid, cr);
        dome.addColorStop(0, '#f3d995');
        dome.addColorStop(0.35, '#d0a650');
        dome.addColorStop(0.8, '#9c722c');
        dome.addColorStop(1, '#5a3d12');
        b.fillStyle = dome;
        b.beginPath();
        b.arc(mid, mid, cr, 0, TAU);
        b.fill();
        b.strokeStyle = 'rgba(28,16,3,0.8)';
        b.lineWidth = 1.2 * u;
        b.stroke();
        // The engraving: the tray in miniature, combed in rings, for the hand
        // to sweep. It is cut in, so its lower edge catches the light.
        b.lineWidth = Math.max(0.8, cr * 0.05);
        for (let pass = 0; pass < 2; pass++) {
          const off = pass === 0 ? 0.7 * u : 0;
          b.strokeStyle = pass === 0 ? 'rgba(255,240,200,0.35)' : 'rgba(52,32,6,0.7)';
          for (const ring of [0.3, 0.48, 0.66]) {
            b.beginPath();
            b.arc(mid + off, mid + off, cr * ring, 0, TAU);
            b.stroke();
          }
        }
        b.fillStyle = 'rgba(255,250,235,0.7)';
        b.beginPath();
        b.ellipse(mid - cr * 0.34, mid - cr * 0.4, cr * 0.2, cr * 0.11, -Math.PI / 4, 0, TAU);
        b.fill();
      }

      // Each dial's scale: a tick per detent round 270 degrees, the ends and
      // the middle marked longer.
      for (const dial of dials) {
        const canvas = dial.scale;
        canvas.width = size;
        canvas.height = size;
        const g = canvas.getContext('2d');
        if (!g) continue;
        g.lineCap = 'round';
        for (let i = 0; i <= dial.detents; i++) {
          const a = dialAngle(i / dial.detents);
          const major = i === 0 || i === dial.detents || 2 * i === dial.detents;
          const r0 = r * 1.27;
          const r1 = r * (major ? 1.47 : 1.37);
          g.strokeStyle = major ? 'rgba(224,180,106,0.85)' : 'rgba(190,198,212,0.32)';
          g.lineWidth = (major ? 2 : 1.2) * u;
          g.beginPath();
          g.moveTo(mid + Math.cos(a) * r0, mid + Math.sin(a) * r0);
          g.lineTo(mid + Math.cos(a) * r1, mid + Math.sin(a) * r1);
          g.stroke();
        }
      }
    };

    /**
     * Where the dials go: one column each side of the tray, which is centred
     * between them and as big as the room between them allows. `foot` is how
     * much of the height to leave free under them.
     */
    const placeDials = (foot = 0): void => {
      const u = ctx.dpr;
      const size = Math.min(ctx.width, ctx.height);
      const room = ctx.height * (1 - TOOLBAR) - 16 * u - foot;
      dialR = clamp(Math.min(size * 0.055, room / (COLUMN * 3.4)), 15 * u, 42 * u);
      const reach = dialR * 1.55;
      const edge = 16 * u + reach;
      const between = ctx.width - 2 * (edge + reach + 18 * u);
      trayR = Math.max(40 * u, Math.min(trayR, between / 2 - rimW));
      // The columns sit close to the rim when the window is wide.
      const gap = Math.max(edge, cx - trayR - rimW - reach - 26 * u);
      const pitch = dialR * 3.4;
      const top = cy - foot / 2 - (pitch * (COLUMN - 1)) / 2 - dialR * 0.3;
      for (let i = 0; i < dials.length; i++) {
        const col = i < COLUMN ? 0 : 1;
        dials[i].x = col === 0 ? gap : ctx.width - gap;
        dials[i].y = top + (col === 0 ? i : i - COLUMN) * pitch;
      }
      wipeButton.x = ctx.width - gap;
      wipeButton.y = top + (COLUMN - 1) * pitch;
      // Room for the shell's button too, unless the window is wide enough for both.
      if (foot === 0 && ctx.width - gap + reach > ctx.width - SAVE_CORNER.width * u) {
        placeDials((SAVE_CORNER.height - 14) * u);
        return;
      }
      dialFont = `600 ${Math.max(9, Math.round(dialR * 0.26))}px system-ui, sans-serif`;
    };

    /** The dial under the pointer, if any. */
    const dialAt = (x: number, y: number): Dial | null => {
      for (const dial of dials) {
        if (Math.hypot(x - dial.x, y - dial.y) < dialR * 1.2) return dial;
      }
      return null;
    };

    /** A dial's value changed: let the table follow it. */
    const dialMoved = (dial: Dial): void => {
      if (dial === petalDial) {
        const k = petalsNow();
        if (k !== seenPetals) {
          seenPetals = k;
          nextFigure();
          say(k === 0 ? 'any petals' : `${k} petals`);
        }
      }
    };

    /** The hand has turned a dial to one of its detents, perhaps the one it was on. */
    const turnTo = (dial: Dial, detent: number): void => {
      const norm = detent / dial.detents;
      if (norm === dial.norm) return;
      knobClick(norm > dial.norm);
      dial.norm = norm;
    };

    /** The last press was on a dial or the button, wherever the hand is by now. */
    let pressedControl = false;

    /** Hands and the wheel on the dials. Returns true if the pointer was busy with one. */
    const handleDials = (dt: number): boolean => {
      const over = pointer.inside ? dialAt(pointer.x, pointer.y) : null;
      // A press lands where the button went down, not where the hand is by now.
      const grabbed = pointer.pressed ? dialAt(pointer.pressX, pointer.pressY) : null;
      if (grabbed) {
        grabbed.held = true;
        grabbed.turn = grabbed.norm;
      }
      const { stroke } = pointer;
      const overButton = (x: number, y: number): boolean =>
        Math.hypot(x - wipeButton.x, y - wipeButton.y) < dialR * 1.1;
      const onButton = pointer.inside && overButton(pointer.x, pointer.y);
      const pressedButton = pointer.pressed && overButton(pointer.pressX, pointer.pressY);
      if (pressedButton) wipeButton.held = true;
      if (pointer.pressed) pressedControl = grabbed !== null || pressedButton;
      if (!pointer.primary && wipeButton.held) {
        // It wipes the tray when it is pressed and let go on.
        wipeButton.held = false;
        if (overButton(stroke.toX, stroke.toY) && wipeT < 0) wipeT = 0;
      }
      wipeButton.hover = damp(wipeButton.hover, onButton ? 1 : 0, 18, dt);
      // It latches half down while the wiper goes round, and pops up after.
      const down = wipeButton.held ? 1 : wipeT >= 0 ? 0.55 : 0;
      wipeButton.press = damp(wipeButton.press, down, 24, dt);
      let busy = false;
      for (const dial of dials) {
        if (dial.held) {
          busy = true;
          // Drag up to turn it up and down to turn it down, as dials on a
          // screen usually do. Sideways does nothing, so the hand can wander.
          // It clicks from detent to detent on the way.
          const whole = Math.max(DIAL_DRAG, DIAL_APART * dial.detents);
          const travel = (stroke.fromY - stroke.toY) / (whole * ctx.dpr);
          dial.turn = clamp(dial.turn + travel, 0, 1);
          turnTo(dial, clickOver(dial.turn * dial.detents, Math.round(dial.norm * dial.detents)));
          if (!pointer.primary) dial.held = false;
          dialMoved(dial);
        }
        dial.hover = damp(dial.hover, dial === over ? 1 : 0, 18, dt);
        dial.press = damp(dial.press, dial.held ? 1 : 0, 26, dt);
        dial.flash = damp(dial.flash, 0, 8, dt);
        dial.feel.update(dt, dial.norm, dial.held ? dial.turn : dial.norm);
      }
      // Notches from the shell's buttons say nothing about the dial under the
      // pointer: they are for the figure, however a dial is being held.
      if (pointer.notches !== 0 && over && !pointer.stepped) {
        // The wheel clicks a dial round one detent at a time.
        const step = Math.round(over.norm * over.detents) - pointer.notches;
        turnTo(over, clamp(step, 0, over.detents));
        // A hand holding it drags on from here, or it would pull the dial back.
        over.turn = over.norm;
        over.flash = 1;
        dialMoved(over);
        busy = true;
      }
      return busy || over !== null || grabbed !== null || onButton || wipeButton.held;
    };

    const drawButton = (): void => {
      const mid = dialBase.width / 2;
      const { x, y } = wipeButton;
      const u = ctx.dpr;
      c2d.globalAlpha = 1;
      c2d.drawImage(dialBase, x - mid, y - mid);
      c2d.drawImage(buttonBezel, x - mid, y - mid);
      const press = wipeButton.press;
      const scale = 1 - 0.06 * press;
      const cr = dialR * 0.68;
      c2d.save();
      c2d.translate(x, y + 1.2 * u * press);
      c2d.scale(scale, scale);
      c2d.drawImage(buttonCap, -mid, -mid);
      // The hand points where the wiper's arm is, so it goes round with it.
      const a = wipeFrom + Math.max(0, wipeAt);
      const reachX = Math.cos(a) * cr * 0.46;
      const reachY = Math.sin(a) * cr * 0.46;
      c2d.lineCap = 'round';
      c2d.lineWidth = cr * 0.1;
      for (let pass = 0; pass < 2; pass++) {
        const off = pass === 0 ? 0.8 * u : 0;
        c2d.strokeStyle = pass === 0 ? 'rgba(255,240,200,0.4)' : 'rgba(52,32,6,0.9)';
        c2d.fillStyle = c2d.strokeStyle;
        c2d.beginPath();
        c2d.moveTo(off, off);
        c2d.lineTo(reachX + off, reachY + off);
        c2d.stroke();
        c2d.beginPath();
        c2d.arc(off, off, cr * 0.11, 0, TAU);
        c2d.fill();
      }
      // A pressed cap sits in its own shade; a hovered one catches more light.
      const shade = 0.24 * press - 0.08 * wipeButton.hover;
      c2d.fillStyle = shade > 0 ? `rgba(20,12,2,${shade})` : `rgba(255,236,190,${-shade})`;
      c2d.beginPath();
      c2d.arc(0, 0, cr, 0, TAU);
      c2d.fill();
      c2d.restore();
      c2d.font = dialFont;
      c2d.letterSpacing = `${1.4 * u}px`;
      c2d.textAlign = 'center';
      c2d.textBaseline = 'middle';
      c2d.fillStyle = 'rgba(224, 180, 106, 0.66)';
      c2d.fillText('WIPE', x, y + dialR * 1.62);
    };

    const drawDial = (dial: Dial, value: string): void => {
      const size = dialBody.width;
      const mid = size / 2;
      const u = ctx.dpr;
      c2d.globalAlpha = 1;
      c2d.drawImage(dialBase, dial.x - mid, dial.y - mid);
      c2d.drawImage(dial.scale, dial.x - mid, dial.y - mid);
      // The mark on the body is all that points: no lit arc round the scale.
      const a = dialAngle(dial.feel.shown);
      if (dial.feel.glint > 0.02) {
        // The mark it has just clicked to catches the light for a moment.
        const to = dialAngle(dial.norm);
        c2d.strokeStyle = `rgba(255, 226, 160, ${dial.feel.glint})`;
        c2d.lineWidth = 2.6 * u;
        c2d.lineCap = 'round';
        c2d.beginPath();
        c2d.moveTo(dial.x + Math.cos(to) * dialR * 1.27, dial.y + Math.sin(to) * dialR * 1.27);
        c2d.lineTo(dial.x + Math.cos(to) * dialR * 1.44, dial.y + Math.sin(to) * dialR * 1.44);
        c2d.stroke();
      }
      // The body turns; the cap sinks a little while held.
      const scale = 1 - 0.05 * dial.press;
      c2d.save();
      c2d.translate(dial.x, dial.y);
      c2d.scale(scale, scale);
      c2d.rotate(a + Math.PI / 2);
      c2d.drawImage(dialBody, -mid, -mid);
      c2d.rotate(-(a + Math.PI / 2));
      c2d.drawImage(dialLight, -mid, -mid);
      c2d.restore();
      // The name, and what it is set to.
      c2d.font = dialFont;
      c2d.letterSpacing = `${1.4 * u}px`;
      c2d.textAlign = 'center';
      c2d.textBaseline = 'middle';
      const y = dial.y + dialR * 1.62;
      // It brightens under the hand, and when the dial moves by itself.
      const lit = Math.max(dial.hover, dial.press, dial.flash);
      c2d.fillStyle = `rgba(224, 180, 106, ${0.66 + 0.34 * lit})`;
      // At a narrow width the longest label is wider than the dial's distance
      // from the edge, so it slides in rather than running off the window.
      const text = `${dial.label}  ${value}`;
      const half = c2d.measureText(text).width / 2;
      const margin = 4 * u;
      const x = Math.max(half + margin, Math.min(ctx.width - half - margin, dial.x));
      c2d.fillText(text, x, y);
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
      placeDials();
      rhoMax = trayR - (ball + 2) * u;
    };

    const allocate = (): boolean => {
      const key2 = `${ctx.width}x${ctx.height}`;
      if (key2 === layoutKey) return false;
      layoutKey = key2;
      // The first layout pass often measures the container before it has
      // settled, so a resize that soon is still the opening: warm up afresh.
      // After that the tray is carried across, not rebuilt and run ahead.
      const keep = gw > 0 && ctx.time > OPENING;
      const oldH = h;
      const oldGrain = grain;
      const oldBumpX = bumpX;
      const oldBumpY = bumpY;
      const oldGlint = glint;
      const oldGw = gw;
      const oldHalf = gridHalf;
      const oldCell = cell;
      const oldTray = trayR;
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
      cellRad = new Float32Array(count);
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
          cellRad[k] = Math.hypot(dx, dy);
        }
      }
      sandCanvas.width = gw;
      sandCanvas.height = gw;
      image = sandCtx.createImageData(gw, gw);
      pixels = new Uint32Array(image.data.buffer);
      // How much bigger the old tray was: the sand keeps its place in the
      // tray, so a smaller tray holds the same pattern in less room.
      const s = oldTray / trayR;
      if (keep) {
        for (let j = 0; j < gw; j++) {
          const oj = Math.floor((oldHalf + ((j + 0.5) * cell - gridHalf) * s) / oldCell);
          if (oj < 0 || oj >= oldGw) continue;
          for (let i = 0; i < gw; i++) {
            const oi = Math.floor((oldHalf + ((i + 0.5) * cell - gridHalf) * s) / oldCell);
            if (oi < 0 || oi >= oldGw) continue;
            const k = j * gw + i;
            const ok = oj * oldGw + oi;
            h[k] = oldH[ok];
            grain[k] = oldGrain[ok];
            bumpX[k] = oldBumpX[ok];
            bumpY[k] = oldBumpY[ok];
            glint[k] = oldGlint[ok];
          }
        }
        // The ball and the last contact point keep their place in the tray too.
        posX /= s;
        posY /= s;
        heldX /= s;
        heldY /= s;
        lastStep /= s;
        joinX = (gridHalf + (joinX * oldCell - oldHalf) / s) / cell;
        joinY = (gridHalf + (joinY * oldCell - oldHalf) / s) / cell;
        prevQx = (gridHalf + posX) / cell;
        prevQy = (gridHalf + posY) / cell;
      }
      paintRim();
      paintBall();
      paintDials();
      paintWiper();
      markAll();
      staleN = 0;
      if (!keep) {
        wipeT = -1;
        wipeAt = -1;
      }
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
      return !keep;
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
      morphDur = Math.max(1, morphNow());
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
      const want = figuresNow();
      const asked = petalsNow();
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
      if (fam === RINGS && petalsNow() !== 0) {
        petalDial.norm = k / petalDial.detents;
        petalDial.flash = 1;
        seenPetals = k;
      }
    };

    /* ----- the generator ----- */

    /** Where the generator says the ball is, from its phases and the parameters in use. */
    const genPoint = (): void => {
      const base = eff[P_CENTRE] + eff[P_DEPTH] * tri(sigma);
      const share = clamp(base + eff[P_SWING] * Math.sin(psi), NEAR, FAR);
      const radius = clamp(share + shareOff, 0, 1) * rhoMax;
      genX = radius * Math.cos(theta);
      genY = radius * Math.sin(theta);
    };

    /**
     * Set the phases so that the figure runs through (x, y), where the hand
     * let the ball go, and the ball carries on from there with no jump. The
     * angle is the ball's own; the radius is found by trying sweep phases
     * nearest the present one first, each with the swing phase that fits,
     * keeping the one closest to the present direction of the swing. If no
     * phase reaches, the shortfall is made up by `shareOff`, which eases away.
     */
    const rephase = (x: number, y: number): void => {
      theta = wrap(Math.atan2(y, x), TAU);
      const want = Math.hypot(x, y) / rhoMax;
      const swing = eff[P_SWING];
      let bestErr = Infinity;
      let bestSigma = sigma;
      let bestPsi = psi;
      for (let j = 0; j < REPHASE_STEPS; j++) {
        const turn = (j % 2 === 0 ? 1 : -1) * Math.ceil(j / 2);
        const sg = sigma + (turn * TAU) / REPHASE_STEPS;
        const base = eff[P_CENTRE] + eff[P_DEPTH] * tri(sg);
        let ps = psi;
        if (Math.abs(swing) > 1e-4) {
          const a = Math.asin(clamp((want - base) / swing, -1, 1));
          const b = Math.PI - a;
          const da = Math.abs(wrap(a - psi + Math.PI, TAU) - Math.PI);
          const db = Math.abs(wrap(b - psi + Math.PI, TAU) - Math.PI);
          ps = da <= db ? a : b;
        }
        const err = Math.abs(want - clamp(base + swing * Math.sin(ps), NEAR, FAR));
        if (err < bestErr - 1e-4) {
          bestErr = err;
          bestSigma = sg;
          bestPsi = ps;
        }
      }
      sigma = wrap(bestSigma, TAU);
      psi = wrap(bestPsi, TAU);
      shareOff = 0;
      genPoint();
      shareOff = want - Math.hypot(genX, genY) / rhoMax;
      genPoint();
    };

    /** Morph the live parameters, drift them, and write the values to use into `eff`. */
    const shape = (dt: number): void => {
      if (morphT < morphDur) {
        morphT += dt;
        const u = Math.min(1, morphT / morphDur);
        const s = u * u * (3 - 2 * u);
        for (let i = 0; i < P_COUNT; i++) live[i] = from[i] + (to[i] - from[i]) * s;
      }
      const drift = clamp(driftNow(), 0, 1);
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
      const rate = clamp(fadeNow(), 0, 1) * FADE_RATE;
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
        if (shareOff !== 0 && !dragging) {
          shareOff *= Math.exp(-sub / SETTLE_TIME);
          if (Math.abs(shareOff) < 1e-4) shareOff = 0;
        }
        psi += (eff[P_Q] * eff[P_OMEGA] + eff[P_SPIN]) * pace * sub;
        sigma += eff[P_SWEEP] * pace * sub;
        genPoint();
        if (dragging) {
          let dx = pointer.stroke.toX - cx - heldX;
          let dy = pointer.stroke.toY - cy - heldY;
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
      const every = everyNow();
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
      shareOff = 0;
      lastStep = 0;
      joinX = NaN;
      prevQx = (gridHalf + posX) / cell;
      prevQy = (gridHalf + posY) / cell;
      // The table is slow, so the warm-up runs its clock sixteen times over to
      // show a whole figure without taking sixteen times as long.
      const ticks = Math.round(PRE_RUN * 60);
      for (let i = 0; i < ticks; i++) tick(16 / 60);
      markAll();
      staleN = 0;
    };
    const refresh = (): void => {
      if (allocate()) preRun();
    };

    sand = sandNow();
    ball = ballNow();
    pace = paceNow();
    seenFigures = figuresNow();
    seenPetals = petalsNow();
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
      const wantSand = sandNow();
      if (wantSand !== sand) {
        sand = wantSand;
        paintBall();
        markAll();
      }
      const wantBall = ballNow();
      if (wantBall !== ball) {
        ball = wantBall;
        rhoMax = trayR - (ball + 2) * ctx.dpr;
        paintBall();
      }
      readoutT = Math.max(0, readoutT - dt);

      // Changing Figures or Petals glides to a figure that fits, now.
      const wantFigures = figuresNow();
      if (wantFigures !== seenFigures) {
        seenFigures = wantFigures;
        nextFigure();
      }

      // The dials come first: a hand on one is not a hand in the sand.
      const onDial = handleDials(dt);
      pace = paceNow();

      /* The hand: a press that stays or moves takes hold of the ball, a quick one is a click. */
      const inTray = Math.hypot(pointer.pressX - cx, pointer.pressY - cy) < trayR;
      if (pointer.pressed && inTray && !pressedControl) {
        pending = true;
        pressAt = clock;
        pressX = pointer.pressX;
        pressY = pointer.pressY;
      }
      const { stroke } = pointer;
      if (pending && stroke.primary) {
        const moved = Math.hypot(stroke.toX - pressX, stroke.toY - pressY);
        if (moved > CLICK_MOVE * ctx.dpr || clock - pressAt > CLICK_TIME) {
          pending = false;
          dragging = true;
          heldX = posX;
          heldY = posY;
        }
      }
      if (!pointer.primary && pending) {
        nextFigure();
        pending = false;
      }

      // From the shell's buttons the notch is for the figure, wherever the
      // finger last was and whatever another pointer is holding or hovering.
      if (pointer.notches !== 0 && (pointer.stepped || (pointer.inside && !onDial))) {
        wheelStep(-pointer.notches);
      }

      tick(dt);

      // Let go of the ball only now: it had the last of the drag to follow.
      if (!pointer.primary && dragging) {
        dragging = false;
        rephase(heldX, heldY);
      }

      /* Right-drag smooths the sand under a broad brush. */
      if (stroke.secondary) {
        const ax = (stroke.fromX - cx + gridHalf) / cell;
        const ay = (stroke.fromY - cy + gridHalf) / cell;
        const bx = (stroke.toX - cx + gridHalf) / cell;
        const by = (stroke.toY - cy + gridHalf) / cell;
        const radius = BRUSH * css;
        const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / (radius * 0.35)));
        for (let s = 1; s <= steps; s++) {
          flatten(lerp(ax, bx, s / steps), lerp(ay, by, s / steps), radius);
        }
      }

      /*
       * The wiper: an arm that lowers, sweeps once round and lifts away. Its
       * tines comb the sand fresh behind it, and the sand it meets heaps up
       * ahead of it, more as it speeds up and less as it slows, so the heap
       * is gone by the time it comes round.
       */
      if (wipeT >= 0) {
        wipeT += dt;
        const p = clamp((wipeT - WIPE_LIFT) / WIPE_TIME, 0, 1);
        const before = wipeAt;
        const next = TAU * smoothstep(0, 1, p);
        if (p > 0 && before < TAU) {
          const push = BERM * Math.sqrt(4 * p * (1 - p));
          const reach = BERM_REACH * ctx.dpr;
          const crest = BERM_CREST * ctx.dpr;
          const hub = WIPER_HUB * ctx.dpr;
          for (let k = 0; k < h.length; k++) {
            if (mask[k] === 0) continue;
            const rel = wrap(cellAngle[k] - wipeFrom, TAU);
            const r = cellRad[k];
            if (rel <= next) {
              if (rel > before) h[k] = combAt(r);
              continue;
            }
            const d = (rel - next) * r;
            if (d >= reach) continue;
            // The heap crests just clear of the rod, where it can be seen,
            // and runs out in a long slope ahead; the grains make it lumpy.
            const shape = d < crest ? 0.8 + (0.2 * d) / crest : smoothstep(reach, crest, d);
            const lumps = 0.85 + (0.3 * bumpX[k]) / 254;
            const heap = push * shape * lumps * smoothstep(hub, hub + reach, r);
            if (heap > h[k]) h[k] = heap;
          }
          markAll();
          wipeAt = next;
        }
        if (wipeT >= WIPE_TIME + 2 * WIPE_LIFT) {
          wipeT = -1;
          wipeAt = -1;
        }
      }
    };

    /* ----- draw ----- */

    const drawBall = (): void => {
      const half = ballSprite.width / 2;
      c2d.drawImage(ballSprite, cx + posX - half, cy + posY - half);
    };

    const drawWiper = (): void => {
      if (wipeT < 0) return;
      const u = ctx.dpr;
      const end = WIPE_LIFT + WIPE_TIME;
      // It lowers onto the sand, goes round, and lifts away: its shadow
      // closes in as it comes down and spreads as it rises.
      const down = smoothstep(0, WIPE_LIFT, wipeT) * (1 - smoothstep(end, end + WIPE_LIFT, wipeT));
      const rise = 1 + 2 * (1 - down);
      const a = wipeFrom + Math.max(0, wipeAt);
      c2d.save();
      c2d.globalAlpha = down;
      c2d.shadowColor = 'rgba(0,0,0,0.5)';
      c2d.shadowBlur = 4 * u * rise;
      c2d.shadowOffsetX = 2.5 * u * rise;
      c2d.shadowOffsetY = 3.5 * u * rise;
      c2d.translate(cx, cy);
      c2d.rotate(a);
      c2d.drawImage(wiperArm, -armOx, -armOy);
      c2d.rotate(-a);
      c2d.drawImage(wiperHub, -wiperHub.width / 2, -wiperHub.height / 2);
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

    const drawTable = (): void => {
      c2d.globalAlpha = 1;
      c2d.fillStyle = pool ?? BACKGROUND;
      c2d.fillRect(0, 0, ctx.width, ctx.height);

      shadeSand();
      c2d.imageSmoothingEnabled = true;
      c2d.drawImage(sandCanvas, cx - gridHalf, cy - gridHalf, gw * cell, gw * cell);
      c2d.drawImage(frame, cx - frame.width / 2, cy - frame.height / 2);
      drawBall();
      drawWiper();
    };

    const drawControls = (): void => {
      drawReadout();
      for (const dial of dials) drawDial(dial, dial.text());
      drawButton();
    };

    const render = (): void => {
      drawTable();
      drawControls();
    };

    const instance: ToyInstance = {
      update,
      render,
      resize: refresh,
      picture() {
        drawTable();
        const picture = copyCanvas(ctx.canvas);
        // Put back before the next frame, or the dials would blink.
        drawControls();
        return picture;
      },
      dispose() {
        /* Nothing to free: the sprites are plain canvases. */
      },
    };
    return instance;
  },
});
