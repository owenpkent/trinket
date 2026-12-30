import { createRng, type Rng } from '@sdk';

/** The three skies the flock can fly in, and what a bird looks like in each. */
export type LookId = 'dusk' | 'ink' | 'night';

/** Birds are drawn in this many shades, from far and level to near and banking. */
export const SHADES = 6;

export interface Look {
  label: string;
  /** What a bird is filled with, by shade. */
  birds: readonly string[];
  /** The streak behind it, how long it is in seconds of flight, and its colour. */
  streak: { seconds: number; colour: string } | null;
  blend: GlobalCompositeOperation;
  /** Everything behind the flock. */
  back(c: CanvasRenderingContext2D, w: number, h: number): void;
  /** What stands in front of it, on a clear canvas. */
  front(c: CanvasRenderingContext2D, w: number, h: number): void;
}

const shades = (make: (shade: number) => string): string[] =>
  Array.from({ length: SHADES }, (_, shade) => make(shade));

const sky = (
  c: CanvasRenderingContext2D,
  w: number,
  h: number,
  stops: readonly (readonly [number, string])[],
): void => {
  const fall = c.createLinearGradient(0, 0, 0, h);
  for (const [at, colour] of stops) fall.addColorStop(at, colour);
  c.fillStyle = fall;
  c.fillRect(0, 0, w, h);
};

const glow = (
  c: CanvasRenderingContext2D,
  w: number,
  h: number,
  at: readonly [number, number, number],
  stops: readonly (readonly [number, string])[],
): void => {
  const [x, y, r] = at;
  const light = c.createRadialGradient(x, y, 0, x, y, r);
  for (const [stop, colour] of stops) light.addColorStop(stop, colour);
  c.fillStyle = light;
  c.fillRect(0, 0, w, h);
};

/** A line of far hills or trees, filled down to the bottom. `rough` puts treetops on it. */
const ridge = (
  c: CanvasRenderingContext2D,
  rng: Rng,
  w: number,
  h: number,
  base: number,
  tall: number,
  rough: number,
  fill: string | CanvasGradient,
): void => {
  const phase = [rng.range(0, 9), rng.range(0, 9), rng.range(0, 9), rng.range(0, 9)];
  const step = Math.max(1.5, h / 400);
  c.fillStyle = fill;
  c.beginPath();
  c.moveTo(0, h);
  for (let x = 0; x < w + step; x += step) {
    const u = x / h;
    const hills = 0.5 + 0.3 * Math.sin(u * 2.6 + phase[0]) + 0.2 * Math.sin(u * 6.1 + phase[1]);
    const tops =
      Math.abs(Math.sin(u * 47 + phase[2])) * 0.6 + Math.abs(Math.sin(u * 113 + phase[3])) * 0.4;
    c.lineTo(x, h * (base - tall * hills - rough * tops));
  }
  c.lineTo(w, h);
  c.closePath();
  c.fill();
};

/** The reed bed that starlings sleep in, and gather over at dusk. */
const reeds = (
  c: CanvasRenderingContext2D,
  rng: Rng,
  w: number,
  h: number,
  colour: string,
): void => {
  c.fillStyle = colour;
  c.fillRect(0, h * 0.972, w, h);
  c.strokeStyle = colour;
  c.lineCap = 'round';
  // As many to the length whatever the size of the window, so it is the same reed bed.
  const every = h / 260;
  for (let x = 0; x < w; x += every) {
    const foot = x + rng.range(-every, every);
    const tall = h * (0.02 + 0.05 * rng.next() * rng.next());
    const bend = tall * rng.range(-0.18, 0.4);
    c.lineWidth = h * rng.range(0.0007, 0.0018);
    c.beginPath();
    c.moveTo(foot, h * 0.975);
    c.quadraticCurveTo(foot, h * 0.975 - tall * 0.6, foot + bend, h * 0.975 - tall);
    c.stroke();
    if (rng.next() < 0.16) {
      // A seed head, a little below the tip.
      c.lineWidth = h * 0.0042;
      c.beginPath();
      c.moveTo(foot + bend * 0.62, h * 0.975 - tall * 0.82);
      c.lineTo(foot + bend * 0.86, h * 0.975 - tall * 0.94);
      c.stroke();
    }
  }
};

export const LOOKS: Readonly<Record<LookId, Look>> = {
  dusk: {
    label: 'Dusk',
    birds: shades((k) => `rgba(${34 - k * 4},${26 - k * 3},${44 - k * 4},${0.6 + k * 0.08})`),
    streak: null,
    blend: 'source-over',
    back(c, w, h) {
      const rng = createRng(21);
      sky(c, w, h, [
        [0, '#4d6088'],
        [0.4, '#93849f'],
        [0.74, '#dc9d88'],
        [1, '#f7c98b'],
      ]);
      glow(
        c,
        w,
        h,
        [w * 0.68, h * 0.92, h * 0.8],
        [
          [0, 'rgba(255,234,184,0.9)'],
          [0.22, 'rgba(255,204,144,0.4)'],
          [1, 'rgba(255,190,130,0)'],
        ],
      );
      ridge(c, rng, w, h, 0.935, 0.045, 0.004, '#a77c86');
      ridge(c, rng, w, h, 0.955, 0.03, 0.009, '#6b5269');
    },
    front(c, w, h) {
      reeds(c, createRng(8), w, h, '#2a2236');
    },
  },
  ink: {
    label: 'Ink',
    birds: shades((k) => `rgba(26,30,40,${0.34 + k * 0.12})`),
    streak: { seconds: 0.13, colour: 'rgba(40,46,60,0.13)' },
    blend: 'source-over',
    back(c, w, h) {
      const rng = createRng(5);
      sky(c, w, h, [
        [0, '#f3eee3'],
        [1, '#e9e0ce'],
      ]);
      const r = h * 0.085;
      c.fillStyle = 'rgba(196,72,52,0.82)';
      c.beginPath();
      c.arc(w * 0.76, h * 0.3, r, 0, Math.PI * 2);
      c.fill();
      // Each hill is wet at its top edge and runs out to bare paper below: mist.
      for (const [base, tall, ink] of [
        [0.86, 0.15, 0.13],
        [0.93, 0.12, 0.2],
        [1, 0.09, 0.32],
      ]) {
        const wash = c.createLinearGradient(0, h * (base - tall), 0, h * (base + 0.05));
        wash.addColorStop(0, `rgba(58,68,84,${ink})`);
        wash.addColorStop(1, 'rgba(58,68,84,0)');
        ridge(c, rng, w, h, base, tall, 0.003, wash);
      }
    },
    front() {},
  },
  night: {
    label: 'Night',
    birds: shades((k) => `rgba(${50 + k * 34},${150 + k * 20},${215 + k * 8},${0.26 + k * 0.14})`),
    streak: { seconds: 0.1, colour: 'rgba(56,190,245,0.12)' },
    blend: 'lighter',
    back(c, w, h) {
      const rng = createRng(13);
      sky(c, w, h, [
        [0, '#050c1a'],
        [0.55, '#081730'],
        [1, '#103050'],
      ]);
      glow(
        c,
        w,
        h,
        [w * 0.3, h * 1.02, h * 0.75],
        [
          [0, 'rgba(56,214,245,0.3)'],
          [0.4, 'rgba(56,170,235,0.1)'],
          [1, 'rgba(56,170,235,0)'],
        ],
      );
      ridge(c, rng, w, h, 0.95, 0.06, 0.004, '#0a2038');
    },
    front(c, w, h) {
      ridge(c, createRng(31), w, h, 0.985, 0.035, 0.008, '#040a15');
    },
  },
};

export const isLook = (value: string): value is LookId => value in LOOKS;
