import { TAU } from '@sdk';

/**
 * Everything about Swirl that is a limit and not a taste. A turning spiral is a
 * moving striped pattern, and striped patterns can set off seizures in the few
 * people who are sensitive to them. docs/VISUAL_HYPNOSIS.md has the sources for
 * each number here, and tests/swirl.test.ts holds the toy to all of them.
 */

/** The most light-dark pairs that may pass any one pixel in a second. */
export const PAIRS_LIMIT = 2.5;

/**
 * The most that the two colours of a palette may differ in brightness, as
 * (light - dark) / (light + dark). Seizure risk climbs steeply from 0.2.
 */
export const CONTRAST_LIMIT = 0.2;

/**
 * The most they may differ as a share of full white. A change smaller than a
 * tenth is not a flash at all, as the web's rule counts them.
 */
export const STEP_LIMIT = 0.1;

/** The most of the canvas the turning part may cover. The guidelines start at a quarter. */
export const AREA_SHARE = 0.2;

/** The still rim round it and the shade it throws, as a share of the radius. */
export const SURROUND = 0.12;
/** Whole arms only: a part of an arm would leave a seam. */
export const MAX_ARMS = 4;

/** Where the pattern begins and where it is at full strength, as shares of the radius. */
export const FADE_FROM = 0.08;
export const FADE_TO = 0.22;

/** How far the winding reaches into the middle, in the logarithm it is drawn with. */
export const REACH = Math.log(1 / FADE_FROM);

/** The most light-dark pairs along a radius, so that no line crosses five. */
export const RADIAL_PAIRS = 2;

/** The tightest winding that keeps to that. */
export const MAX_WINDING = Math.floor(((RADIAL_PAIRS * TAU) / REACH) * 10) / 10;

/** The fastest the winding may change, in its own units a second. */
export const WIND_RATE = 0.8;

/**
 * Seconds the disc must stay where it is, after a resize has moved it, before the
 * bands come back. Moving it sweeps them past a pixel at no speed we can cap, so
 * they are not shown while it moves. The wait is what stops a window that keeps
 * changing from blinking them: it must be over 1 / (2 * PAIRS_LIMIT), 0.2.
 */
export const REST = 0.25;

/**
 * Light-dark pairs a second at the pixel that sees the most of them. Turning
 * moves every pixel alike. Winding moves the middle most, and the two can add.
 */
export function pairsPerSecond(arms: number, spin: number, wind: number): number {
  return (arms * Math.abs(spin) + Math.abs(wind) * REACH) / TAU;
}

/** The fastest it may turn, in radians a second, while the winding changes this fast. */
export function topSpin(arms: number, wind: number): number {
  return Math.max(0, PAIRS_LIMIT * TAU - Math.abs(wind) * REACH) / arms;
}

/** The pattern at one place, from -1 to 1. swirl.frag draws exactly this. */
export function band(
  angle: number,
  radius: number,
  arms: number,
  winding: number,
  turn: number,
): number {
  return Math.sin(arms * (angle - turn) + winding * Math.log(radius));
}

/** How much of the pattern shows at this share of the radius. */
export function strength(radius: number): number {
  const t = Math.min(1, Math.max(0, (radius - FADE_FROM) / (FADE_TO - FADE_FROM)));
  return t * t * (3 - 2 * t);
}

export type Rgb = readonly [number, number, number];

/** A colour as the screen is told it, to the light it gives off. */
export function toLinear(hex: string): Rgb {
  const channel = (at: number): number => {
    const c = parseInt(hex.slice(at, at + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return [channel(1), channel(3), channel(5)];
}

/** How bright a colour is, 0 to 1, as the web's rule measures it. */
export function brightness(rgb: ArrayLike<number>): number {
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

export interface Palette {
  label: string;
  /** The two colours the bands run between. */
  light: string;
  dark: string;
}

/**
 * The only colours there are. Each pair is two neighbouring hues scaled to the
 * same two brightnesses, 0.205 and 0.155, so the bands differ mostly in hue. No
 * free colour control: a pair picked by eye could be far apart in brightness.
 * No red, which is the colour that provokes most.
 */
export const PALETTES: Record<string, Palette> = {
  lagoon: { label: 'Lagoon', light: '#128c82', dark: '#356cc6' },
  dusk: { label: 'Dusk', light: '#8f67d9', dark: '#346cc4' },
  moss: { label: 'Moss', light: '#568a3c', dark: '#167b71' },
  brass: { label: 'Brass', light: '#98791b', dark: '#6a7329' },
};

export const DEFAULT_PALETTE = 'lagoon';

/** The choice that is no one set: the colours pass slowly through all of them. */
export const MORPHING = 'morphing';
/**
 * The sets in the order of their hues. This is the road the morphing colours
 * travel, there and back. Neighbours here are neighbours in hue, so no mixture
 * on the way passes through grey.
 */
export const ROAD: readonly string[] = ['brass', 'moss', 'lagoon', 'dusk'];
/** Seconds from one set to the next. Slow: a change of colour is never an event. */
export const LEG = 12;

const LIGHTS = ROAD.map((name) => toLinear(PALETTES[name].light));
const DARKS = ROAD.map((name) => toLinear(PALETTES[name].dark));

/**
 * The two colours at a place along the road: 0 is its first set, and each set
 * after is one further. Between two sets it is a mixture of them in linear
 * light, so each brightness lies between theirs, and the mixture is no further
 * apart in brightness than the measured sets it is made of.
 */
export function mixture(place: number, light: Float32Array, dark: Float32Array): void {
  const from = Math.min(ROAD.length - 2, Math.max(0, Math.floor(place)));
  const t = Math.min(1, Math.max(0, place - from));
  for (let i = 0; i < 3; i++) {
    light[i] = LIGHTS[from][i] + (LIGHTS[from + 1][i] - LIGHTS[from][i]) * t;
    dark[i] = DARKS[from][i] + (DARKS[from + 1][i] - DARKS[from][i]) * t;
  }
}
