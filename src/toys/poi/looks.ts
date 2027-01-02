/** What the poi are: fire, lamps of one colour each, or lamps that run through them all. */

export type LookId = 'prism' | 'ember' | 'neon';
export type Rgb = readonly [number, number, number];

/** How many steps of colour there are along a trail, from its head to its end. */
export const AGES = 20;
/** How many colours the prism runs through. */
export const HUES = 60;

/** A trail's colours: at the head, a little way back, and where it gives out. */
export interface Tint {
  young: Rgb;
  mid: Rgb;
  old: Rgb;
  /** The glow about the head, and the sparks off it. */
  lamp: Rgb;
}

export interface Look {
  label: string;
  /** One for each poi. Fewer, and they go round again. */
  tints: readonly Tint[];
  /** Colour by when it was lit and not by how old it is: the tints are the heads only. */
  runs: boolean;
  /** Ragged, as a flame is, and not the even line of a lamp. */
  rough: boolean;
  /** The dark behind it all, from the middle outward. */
  back: readonly [string, string, string];
  /** Light from below, as off a floor, or none. */
  floor: string | null;
}

const lamp = (colour: Rgb): Tint => ({
  young: [
    Math.round(colour[0] + (255 - colour[0]) * 0.8),
    Math.round(colour[1] + (255 - colour[1]) * 0.8),
    Math.round(colour[2] + (255 - colour[2]) * 0.8),
  ],
  mid: colour,
  old: [Math.round(colour[0] * 0.4), Math.round(colour[1] * 0.4), Math.round(colour[2] * 0.4)],
  lamp: colour,
});

const FIRE: Tint = {
  young: [255, 240, 205],
  mid: [255, 140, 36],
  old: [150, 22, 6],
  lamp: [255, 160, 60],
};
const WHITE: Tint = {
  young: [255, 255, 255],
  mid: [255, 255, 255],
  old: [255, 255, 255],
  lamp: [235, 235, 255],
};

export const LOOKS: Record<LookId, Look> = {
  prism: {
    label: 'Prism',
    tints: [WHITE],
    runs: true,
    rough: false,
    back: ['#150b24', '#07040f', '#020104'],
    floor: null,
  },
  ember: {
    label: 'Ember',
    tints: [FIRE],
    runs: false,
    rough: true,
    back: ['#1c0e08', '#0a0403', '#020101'],
    floor: 'rgba(255,96,24,0.07)',
  },
  neon: {
    label: 'Neon',
    tints: [lamp([40, 210, 255]), lamp([255, 60, 190]), lamp([140, 255, 80]), lamp([255, 184, 50])],
    runs: false,
    rough: false,
    back: ['#0b1330', '#040712', '#010205'],
    floor: null,
  },
};

export const isLook = (id: string): id is LookId => id in LOOKS;

const css = ([r, g, b]: Rgb): string => `rgb(${r},${g},${b})`;
const between = (a: Rgb, b: Rgb, t: number): Rgb => [
  Math.round(a[0] + (b[0] - a[0]) * t),
  Math.round(a[1] + (b[1] - a[1]) * t),
  Math.round(a[2] + (b[2] - a[2]) * t),
];

/** The colour of a trail at each age, as text a canvas takes, worked out once. */
export function agesOf(tint: Tint): string[] {
  const made: string[] = [];
  for (let a = 0; a < AGES; a++) {
    const t = a / (AGES - 1);
    // White hot for the first fifth, and then a long cooling.
    made.push(
      css(
        t < 0.2
          ? between(tint.young, tint.mid, t / 0.2)
          : between(tint.mid, tint.old, (t - 0.2) / 0.8),
      ),
    );
  }
  return made;
}

/** Every colour of the prism, in order. */
export function huesOf(): string[] {
  const made: string[] = [];
  for (let k = 0; k < HUES; k++) made.push(`hsl(${Math.round((k * 360) / HUES)},100%,58%)`);
  return made;
}

export type Sheet = [HTMLCanvasElement, CanvasRenderingContext2D];

export function sheet(): Sheet {
  const made = document.createElement('canvas');
  const made2d = made.getContext('2d');
  if (!made2d) throw new Error('Trinket: could not draw the poi.');
  return [made, made2d];
}

const LAMP = 128;

/** A round soft light, to be placed at any size. */
export function paintLamp([canvas, c]: Sheet, [r, g, b]: Rgb): void {
  canvas.width = canvas.height = LAMP;
  const glow = c.createRadialGradient(LAMP / 2, LAMP / 2, 0, LAMP / 2, LAMP / 2, LAMP / 2);
  glow.addColorStop(0, `rgba(${r},${g},${b},1)`);
  glow.addColorStop(0.12, `rgba(${r},${g},${b},0.62)`);
  glow.addColorStop(0.4, `rgba(${r},${g},${b},0.16)`);
  glow.addColorStop(1, `rgba(${r},${g},${b},0)`);
  c.fillStyle = glow;
  c.fillRect(0, 0, LAMP, LAMP);
}

/** The dark it is spun in, darkest at the corners. */
export function paintBack([canvas, c]: Sheet, look: Look, width: number, height: number): void {
  // Setting the size also wipes it.
  canvas.width = width;
  canvas.height = height;
  const far = Math.hypot(width, height) / 2;
  const dark = c.createRadialGradient(width / 2, height * 0.52, 0, width / 2, height * 0.52, far);
  dark.addColorStop(0, look.back[0]);
  dark.addColorStop(0.55, look.back[1]);
  dark.addColorStop(1, look.back[2]);
  c.fillStyle = dark;
  c.fillRect(0, 0, width, height);
  if (!look.floor) return;
  const floor = c.createLinearGradient(0, height * 0.6, 0, height);
  floor.addColorStop(0, 'rgba(0,0,0,0)');
  floor.addColorStop(1, look.floor);
  c.fillStyle = floor;
  c.fillRect(0, height * 0.6, width, height * 0.4);
}
