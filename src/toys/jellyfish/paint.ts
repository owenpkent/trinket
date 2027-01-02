import { TAU, createRng } from '@sdk';
import type { Look, Rgb, Tint } from './looks';

/**
 * Everything the bloom is drawn with that is painted once and then only placed:
 * lights, the body of a bell, the washes and shafts in the water, and what lies
 * over it all. Painted when the look or the window changes, never in a frame.
 */

export type Sheet = [HTMLCanvasElement, CanvasRenderingContext2D];

export function sheet(): Sheet {
  const made = document.createElement('canvas');
  const made2d = made.getContext('2d');
  if (!made2d) throw new Error('Trinket: could not draw the water.');
  return [made, made2d];
}

const ink = ([r, g, b]: Rgb, alpha: number): string => `rgba(${r},${g},${b},${alpha})`;
/** A colour some of the way to white: what a thing looks like where it catches the light. */
const lit = ([r, g, b]: Rgb, by: number): Rgb => [
  Math.round(r + (255 - r) * by),
  Math.round(g + (255 - g) * by),
  Math.round(b + (255 - b) * by),
];

/** The side of the square a light is painted in, to be drawn at any size. */
const LAMP = 128;

/** A soft round light with a bright middle. */
export function paintLamp([made, c]: Sheet, colour: Rgb): void {
  // Setting the size also wipes it.
  made.width = LAMP;
  made.height = LAMP;
  const half = LAMP / 2;
  const light = c.createRadialGradient(half, half, 0, half, half, half);
  light.addColorStop(0, ink(colour, 1));
  light.addColorStop(0.18, ink(colour, 0.52));
  light.addColorStop(0.5, ink(colour, 0.14));
  light.addColorStop(1, ink(colour, 0));
  c.fillStyle = light;
  c.fillRect(0, 0, LAMP, LAMP);
}

/** A light with no middle to speak of, for colouring a great deal of water at once. */
export function paintWash([made, c]: Sheet, colour: Rgb): void {
  made.width = LAMP * 2;
  made.height = LAMP * 2;
  const light = c.createRadialGradient(LAMP, LAMP, 0, LAMP, LAMP, LAMP);
  // Near enough the bell of a bell curve: no edge anywhere to see drifting.
  for (let k = 0; k <= 10; k++) {
    const far = k / 10;
    light.addColorStop(far, ink(colour, Math.exp(-far * far * 4.2) * (1 - far * far)));
  }
  c.fillStyle = light;
  c.fillRect(0, 0, LAMP * 2, LAMP * 2);
}

/** A light out of focus in front of everything: a disc, a little brighter at its edge. */
export function paintBokeh([made, c]: Sheet, colour: Rgb): void {
  made.width = LAMP;
  made.height = LAMP;
  const half = LAMP / 2;
  const disc = c.createRadialGradient(half, half, 0, half, half, half);
  disc.addColorStop(0, ink(colour, 0.62));
  disc.addColorStop(0.62, ink(colour, 0.66));
  disc.addColorStop(0.8, ink(colour, 0.82));
  disc.addColorStop(0.9, ink(colour, 0.5));
  disc.addColorStop(1, ink(colour, 0));
  c.fillStyle = disc;
  c.fillRect(0, 0, LAMP, LAMP);
}

/** How wide and how tall a shaft of light is painted. It is drawn from the middle of its top. */
export const SHAFT = { width: 96, height: 384 } as const;

/** A shaft of daylight: soft at both sides, and gone before it reaches the bottom. */
export function paintShaft([made, c]: Sheet, colour: Rgb): void {
  made.width = SHAFT.width;
  made.height = SHAFT.height;
  const across = c.createLinearGradient(0, 0, SHAFT.width, 0);
  across.addColorStop(0, ink(colour, 0));
  across.addColorStop(0.5, ink(colour, 1));
  across.addColorStop(1, ink(colour, 0));
  c.fillStyle = across;
  c.fillRect(0, 0, SHAFT.width, SHAFT.height);
  // What is there already is kept only as far as this lets it be.
  const down = c.createLinearGradient(0, 0, 0, SHAFT.height);
  down.addColorStop(0, 'rgba(0,0,0,1)');
  down.addColorStop(0.5, 'rgba(0,0,0,0.42)');
  down.addColorStop(1, 'rgba(0,0,0,0)');
  c.globalCompositeOperation = 'destination-in';
  c.fillStyle = down;
  c.fillRect(0, 0, SHAFT.width, SHAFT.height);
  c.globalCompositeOperation = 'source-over';
}

/**
 * The body of a bell is painted for a bell 1 wide to each side of its middle
 * and 1 tall, this many pixels to that 1, with room round it for its own light.
 */
const BELL = 132;
/** What part of the picture the bell is in, in bells: for drawing it at any size. */
export const BELL_BOX = { left: -1.25, top: -1.3, width: 2.5, height: 1.6 } as const;

/** The outline of a bell 1 by 1, crown up, flat across its rim at 0. */
const unitDome = (c: CanvasRenderingContext2D, scale = 1, tall = 1): void => {
  c.beginPath();
  c.moveTo(-scale, 0);
  c.bezierCurveTo(-scale * 1.04, -tall * 0.66, -scale * 0.6, -tall, 0, -tall);
  c.bezierCurveTo(scale * 0.6, -tall, scale * 1.04, -tall * 0.66, scale, 0);
};

/**
 * All of a bell above its rim: thick jelly that is densest at the crown, lit
 * round its edge as anything clear is, with the light of what it has eaten low
 * in the middle, the canals that run from the crown, and the four rings.
 * A squeeze only makes a bell narrower and taller, so one picture does for all.
 */
export function paintBell([made, c]: Sheet, tint: Tint): void {
  made.width = Math.round(BELL_BOX.width * BELL);
  made.height = Math.round(BELL_BOX.height * BELL);
  c.setTransform(BELL, 0, 0, BELL, -BELL_BOX.left * BELL, -BELL_BOX.top * BELL);
  const pale = lit(tint.body, 0.55);

  // Its own light, a little way out into the water all round.
  c.save();
  c.shadowColor = ink(tint.body, 0.55);
  c.shadowBlur = BELL * 0.16;
  unitDome(c);
  c.closePath();
  c.fillStyle = ink(tint.body, 0.12);
  c.fill();
  c.restore();

  c.save();
  unitDome(c);
  c.closePath();
  c.clip();

  const body = c.createLinearGradient(0, -1, 0, 0);
  body.addColorStop(0, ink(tint.body, 0.42));
  body.addColorStop(0.55, ink(tint.body, 0.2));
  body.addColorStop(1, ink(tint.body, 0.1));
  c.fillStyle = body;
  c.fillRect(-1.2, -1.2, 2.4, 1.4);

  // The hollow under the bell, seen through it.
  unitDome(c, 0.76, 0.7);
  c.closePath();
  c.fillStyle = ink(tint.body, 0.12);
  c.fill();

  const core = c.createRadialGradient(0, -0.34, 0, 0, -0.34, 0.72);
  core.addColorStop(0, ink(tint.core, 0.5));
  core.addColorStop(0.5, ink(tint.core, 0.16));
  core.addColorStop(1, ink(tint.core, 0));
  c.fillStyle = core;
  c.fillRect(-1.2, -1.2, 2.4, 1.4);

  // The edge of anything clear is where the most of it is looked through.
  c.lineJoin = 'round';
  for (const [wide, alpha] of [
    [0.62, 0.05],
    [0.36, 0.08],
    [0.18, 0.14],
    [0.07, 0.42],
  ]) {
    unitDome(c);
    c.strokeStyle = ink(pale, alpha);
    c.lineWidth = wide;
    c.stroke();
  }

  c.strokeStyle = ink(pale, 0.13);
  c.lineWidth = 0.014;
  c.beginPath();
  for (const k of [-0.86, -0.6, -0.31, 0, 0.31, 0.6, 0.86]) {
    c.moveTo(0, -1);
    c.quadraticCurveTo(k * 1.14, -0.6, k, 0.02);
  }
  c.stroke();

  // A clover seen from a little below: its far leaf is higher and fainter, and
  // the two at the sides are seen edge on.
  c.shadowColor = ink(tint.core, 0.9);
  c.shadowBlur = BELL * 0.05;
  c.lineWidth = 0.038;
  for (const [across, back, wide, alpha] of [
    [0, -1, 0.2, 0.3],
    [-0.3, 0, 0.12, 0.55],
    [0.3, 0, 0.12, 0.55],
    [0, 1, 0.22, 0.75],
  ]) {
    c.strokeStyle = ink(lit(tint.core, 0.25), alpha);
    c.beginPath();
    c.ellipse(across, -0.5 + back * 0.1, wide, 0.075, 0, 0, TAU);
    c.stroke();
  }
  c.shadowBlur = 0;

  // Where the light from above lands on it.
  const shine = c.createRadialGradient(-0.34, -0.74, 0, -0.34, -0.74, 0.34);
  shine.addColorStop(0, 'rgba(255,255,255,0.34)');
  shine.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = shine;
  c.fillRect(-1.2, -1.2, 2.4, 1.4);
  c.restore();
  c.setTransform(1, 0, 0, 1, 0, 0);
}

/** The side of the square of grain that is laid over the picture, again and again. */
const GRAIN = 192;

/**
 * What lies over everything: darker towards the corners, as through a lens, and
 * a fine grain. The grain is what keeps so much slow dark colour from showing
 * the steps it is made of.
 */
export function paintFront(
  [made, c]: Sheet,
  grain: Sheet,
  look: Look,
  width: number,
  height: number,
): void {
  made.width = width;
  made.height = height;
  // A circle about the middle, stretched to the shape of the window.
  c.setTransform(width / 2, 0, 0, height / 2, width / 2, height / 2);
  const lens = c.createRadialGradient(0, 0, 0.55, 0, 0, 1.5);
  lens.addColorStop(0, 'rgba(0,0,0,0)');
  lens.addColorStop(1, `rgba(0,0,0,${look.vignette})`);
  c.fillStyle = lens;
  c.fillRect(-1, -1, 2, 2);
  c.setTransform(1, 0, 0, 1, 0, 0);

  const [tile, tile2d] = grain;
  tile.width = GRAIN;
  tile.height = GRAIN;
  const image = tile2d.createImageData(GRAIN, GRAIN);
  // The same grain every time, so that two pictures of one moment are one picture.
  const rng = createRng(77);
  for (let k = 0; k < GRAIN * GRAIN; k++) {
    const shade = rng.next() < 0.5 ? 0 : 255;
    image.data[k * 4] = shade;
    image.data[k * 4 + 1] = shade;
    image.data[k * 4 + 2] = shade;
    image.data[k * 4 + 3] = rng.int(0, 9);
  }
  tile2d.putImageData(image, 0, 0);
  const pattern = c.createPattern(tile, 'repeat');
  if (pattern) {
    c.fillStyle = pattern;
    c.fillRect(0, 0, width, height);
  }
}
