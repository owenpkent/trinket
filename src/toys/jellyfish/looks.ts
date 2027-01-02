/** The three waters the bloom can swim in, and what a jelly is made of in each. */
export type LookId = 'deep' | 'abyss' | 'lagoon';

export type Rgb = readonly [number, number, number];

export interface Tint {
  /** The bell and the tentacles, as a colour to draw lines with. */
  bell: string;
  /** What shows through the bell, and the arms under it. */
  organs: string;
  /** The same two as numbers, for what is painted from them. */
  body: Rgb;
  core: Rgb;
}

export interface Look {
  label: string;
  /** A jelly wears one of these four, by its own number. */
  tints: readonly Tint[];
  /** A mote in the water with no light of its own. */
  mote: string;
  /** A mote alight, and the light in a hand. */
  spark: Rgb;
  /** The edge of a touch as it spreads. */
  ring: string;
  /** Great slow lights that drift through the water, and how strong each is. */
  washes: readonly (readonly [colour: Rgb, strength: number])[];
  /** Shafts of light from the surface, if any reach this far down. */
  shafts: readonly [colour: Rgb, strength: number] | null;
  /** How dark the corners are, 0 to 1. */
  vignette: number;
  /** How much of its own light a jelly shows: less in water that is bright already. */
  gain: number;
  /** The water, with nothing in it. */
  back(c: CanvasRenderingContext2D, w: number, h: number): void;
}

const rgb = ([r, g, b]: Rgb): string => `rgb(${r},${g},${b})`;
const tint = (body: Rgb, core: Rgb): Tint => ({ bell: rgb(body), organs: rgb(core), body, core });

const fall = (
  c: CanvasRenderingContext2D,
  w: number,
  h: number,
  stops: readonly (readonly [number, string])[],
): void => {
  const water = c.createLinearGradient(0, 0, 0, h);
  for (const [at, colour] of stops) water.addColorStop(at, colour);
  c.fillStyle = water;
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

export const LOOKS: Readonly<Record<LookId, Look>> = {
  // Blue hour under water: indigo below, and violet and rose drifting through it.
  deep: {
    label: 'Deep',
    tints: [
      tint([96, 214, 255], [255, 130, 214]),
      tint([176, 196, 255], [255, 168, 120]),
      tint([190, 140, 255], [110, 236, 255]),
      tint([110, 240, 214], [255, 150, 190]),
    ],
    mote: 'rgb(130,160,230)',
    spark: [110, 225, 255],
    ring: 'rgb(150,225,255)',
    washes: [
      [[44, 120, 255], 0.2],
      [[150, 60, 255], 0.17],
      [[255, 60, 170], 0.1],
    ],
    shafts: [[120, 190, 255], 0.11],
    vignette: 0.62,
    gain: 1,
    back(c, w, h) {
      fall(c, w, h, [
        [0, '#0c2a5c'],
        [0.42, '#0b1543'],
        [1, '#04051a'],
      ]);
      glow(
        c,
        w,
        h,
        [w * 0.5, -h * 0.3, h * 1.2],
        [
          [0, 'rgba(96,170,255,0.3)'],
          [0.5, 'rgba(70,110,235,0.09)'],
          [1, 'rgba(70,110,235,0)'],
        ],
      );
    },
  },
  // No daylight at all: only what the water makes for itself.
  abyss: {
    label: 'Abyss',
    tints: [
      tint([255, 84, 200], [255, 200, 96]),
      tint([70, 150, 255], [120, 255, 232]),
      tint([96, 255, 176], [255, 236, 120]),
      tint([255, 160, 64], [255, 90, 140]),
    ],
    mote: 'rgb(90,110,160)',
    spark: [110, 255, 214],
    ring: 'rgb(150,255,225)',
    washes: [
      [[90, 30, 210], 0.16],
      [[0, 150, 150], 0.1],
      [[210, 30, 120], 0.08],
    ],
    shafts: null,
    vignette: 0.7,
    gain: 1,
    back(c, w, h) {
      fall(c, w, h, [
        [0, '#06061a'],
        [1, '#010106'],
      ]);
      glow(
        c,
        w,
        h,
        [w * 0.5, h * 1.3, h * 1.1],
        [
          [0, 'rgba(84,40,160,0.32)'],
          [1, 'rgba(84,40,160,0)'],
        ],
      );
    },
  },
  // A warm afternoon a little way under the surface.
  lagoon: {
    label: 'Lagoon',
    tints: [
      tint([226, 244, 250], [255, 140, 190]),
      tint([255, 220, 236], [255, 170, 120]),
      tint([206, 236, 255], [200, 160, 255]),
      tint([255, 236, 206], [255, 130, 150]),
    ],
    mote: 'rgb(190,235,240)',
    spark: [235, 252, 255],
    ring: 'rgb(235,252,255)',
    washes: [
      [[90, 230, 220], 0.16],
      [[255, 214, 150], 0.1],
      [[70, 130, 255], 0.14],
    ],
    shafts: [[220, 250, 240], 0.2],
    vignette: 0.5,
    gain: 0.6,
    back(c, w, h) {
      fall(c, w, h, [
        [0, '#2a8ba0'],
        [0.45, '#11557c'],
        [1, '#07254c'],
      ]);
      glow(
        c,
        w,
        h,
        [w * 0.5, -h * 0.3, h * 1.1],
        [
          [0, 'rgba(210,250,240,0.34)'],
          [1, 'rgba(210,250,240,0)'],
        ],
      );
    },
  },
};

export const isLook = (value: string): value is LookId => value in LOOKS;
