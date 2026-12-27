import { TAU, createRng } from '@sdk';
import { SPECIES, type Fish } from './tank';

/**
 * The fish, as pictures. Each kind is painted once, facing right, in each of
 * its colours and at three depths of water. A swimming fish is that picture cut
 * into upright strips: a fish bends towards and away from whoever looks at it
 * from the side, so each strip is drawn as narrow as the bend there turns it
 * from view. That is all the swimming there is, and it is nearly free.
 */

type C = CanvasRenderingContext2D;

/** How much of the water's colour a fish takes on, nearest to furthest. */
const HAZE = [0, 0.2, 0.4];
/** The colour things fade to with distance. */
export const MURK = '#2c8794';
/** The largest a fish of its kind is drawn, against its kind's length. */
const LARGEST = 1.12;

interface Picture {
  canvas: HTMLCanvasElement;
  /** How long the fish in it is, in pixels, and where its middle is. */
  long: number;
  midX: number;
  midY: number;
}

// The parts of a fish, in lengths of it, with its nose at the right ------------

/** A body like a spindle, from its nose back to where the tail begins. */
const spindle = (
  c: C,
  nose: number,
  back: number,
  up: number,
  down: number,
  stalk: number,
): void => {
  c.beginPath();
  c.moveTo(nose, 0.005);
  c.bezierCurveTo(nose - 0.09, -up * 1.15, back + 0.3, -up * 1.3, back, -stalk);
  c.lineTo(back, stalk);
  c.bezierCurveTo(back + 0.3, down * 1.3, nose - 0.09, down * 1.15, nose, 0.005);
  c.closePath();
};

/** A tail with two lobes, or with none when the fork is 0. */
const tail = (c: C, at: number, stalk: number, reach: number, spread: number, fork: number) => {
  c.beginPath();
  c.moveTo(at + 0.03, -stalk);
  c.quadraticCurveTo(at - reach * 0.45, -spread * 0.75, at - reach, -spread);
  c.quadraticCurveTo(at - reach * (1 - fork * 0.5), -spread * 0.3, at - reach * (1 - fork), 0);
  c.quadraticCurveTo(at - reach * (1 - fork * 0.5), spread * 0.3, at - reach, spread);
  c.quadraticCurveTo(at - reach * 0.45, spread * 0.75, at + 0.03, stalk);
  c.closePath();
};

/** Fine lines fanning out over a fin from where it joins the body. */
const rays = (c: C, x: number, y: number, tips: readonly number[], colour: string): void => {
  c.strokeStyle = colour;
  c.lineWidth = 0.006;
  c.beginPath();
  for (let n = 0; n < tips.length; n += 2) {
    c.moveTo(x, y);
    c.lineTo(tips[n], tips[n + 1]);
  }
  c.stroke();
};

const eye = (c: C, x: number, y: number, r: number, iris: string): void => {
  c.fillStyle = iris;
  c.beginPath();
  c.arc(x, y, r, 0, TAU);
  c.fill();
  c.fillStyle = '#0c0d10';
  c.beginPath();
  c.arc(x + r * 0.08, y, r * 0.6, 0, TAU);
  c.fill();
  c.fillStyle = 'rgba(255,255,255,0.9)';
  c.beginPath();
  c.arc(x + r * 0.3, y - r * 0.3, r * 0.24, 0, TAU);
  c.fill();
};

/** Dark along the back, pale along the belly, as nearly every fish is. */
const flank = (c: C, up: number, down: number, stops: readonly string[]): CanvasGradient => {
  const shade = c.createLinearGradient(0, -up, 0, down);
  stops.forEach((colour, n) => shade.addColorStop(n / (stops.length - 1), colour));
  return shade;
};

/** The light from above on a wet side, and the shadow under the belly. */
const gloss = (c: C, x: number, y: number, long: number, high: number): void => {
  const lit = c.createRadialGradient(x, y, 0, x, y, long);
  lit.addColorStop(0, 'rgba(255,255,255,0.5)');
  lit.addColorStop(1, 'rgba(255,255,255,0)');
  c.save();
  c.translate(x, y);
  c.scale(1, high / long);
  c.translate(-x, -y);
  c.fillStyle = lit;
  c.fillRect(x - long, y - long, long * 2, long * 2);
  c.restore();
};

// The kinds ---------------------------------------------------------------------

const tetra = (c: C): void => {
  c.fillStyle = 'rgba(215,235,232,0.5)';
  tail(c, -0.27, 0.03, 0.23, 0.15, 0.55);
  c.fill();
  c.beginPath();
  c.moveTo(0.1, -0.1);
  c.quadraticCurveTo(0.02, -0.24, -0.06, -0.22);
  c.lineTo(-0.04, -0.09);
  c.moveTo(-0.04, 0.1);
  c.quadraticCurveTo(-0.14, 0.22, -0.22, 0.14);
  c.lineTo(-0.2, 0.05);
  c.fill();

  spindle(c, 0.5, -0.27, 0.12, 0.135, 0.032);
  c.fillStyle = flank(c, 0.14, 0.15, ['#566447', '#9fb09a', '#e4ece6', '#f6f7f1']);
  c.fill();
  c.save();
  c.clip();
  // The red half, low and to the rear.
  const red = c.createLinearGradient(0.1, 0, -0.3, 0);
  red.addColorStop(0, 'rgba(255,40,40,0)');
  red.addColorStop(0.25, '#ff2d2d');
  red.addColorStop(1, '#e01818');
  c.fillStyle = red;
  c.fillRect(-0.32, -0.012, 0.44, 0.16);
  // And the stripe it is named for, which glows.
  const glow = c.createLinearGradient(0, -0.085, 0, 0.005);
  glow.addColorStop(0, 'rgba(40,230,255,0)');
  glow.addColorStop(0.5, 'rgba(60,235,255,0.95)');
  glow.addColorStop(1, 'rgba(40,150,255,0)');
  c.fillStyle = glow;
  c.fillRect(-0.14, -0.085, 0.58, 0.09);
  c.fillStyle = '#c8fbff';
  c.fillRect(-0.1, -0.046, 0.5, 0.012);
  gloss(c, 0.15, -0.09, 0.3, 0.03);
  c.restore();
  eye(c, 0.395, -0.022, 0.036, '#dfe9ea');
};

const barb = (c: C): void => {
  c.fillStyle = 'rgba(236,150,70,0.7)';
  tail(c, -0.27, 0.05, 0.23, 0.2, 0.5);
  c.fill();
  // The back fin is black with a red edge, and the rest are red.
  const sail = c.createLinearGradient(0.05, -0.18, 0.05, -0.4);
  sail.addColorStop(0, '#15120f');
  sail.addColorStop(0.6, '#2a1a12');
  sail.addColorStop(1, '#e8482a');
  c.fillStyle = sail;
  c.beginPath();
  c.moveTo(0.17, -0.19);
  c.quadraticCurveTo(0.1, -0.4, -0.02, -0.37);
  c.lineTo(-0.06, -0.17);
  c.fill();
  c.fillStyle = 'rgba(232,70,40,0.9)';
  c.beginPath();
  c.moveTo(0.12, 0.2);
  c.quadraticCurveTo(0.06, 0.34, -0.02, 0.3);
  c.lineTo(0.02, 0.19);
  c.moveTo(-0.1, 0.17);
  c.quadraticCurveTo(-0.17, 0.3, -0.24, 0.2);
  c.lineTo(-0.22, 0.1);
  c.fill();

  spindle(c, 0.5, -0.27, 0.19, 0.2, 0.05);
  c.fillStyle = flank(c, 0.23, 0.24, ['#8c6a1c', '#e3b23e', '#f6d572', '#fbf0c4']);
  c.fill();
  c.save();
  c.clip();
  c.fillStyle = 'rgba(18,16,14,0.88)';
  for (const [x, wide] of [
    [0.385, 0.034],
    [0.19, 0.06],
    [-0.03, 0.066],
    [-0.235, 0.05],
  ]) {
    c.beginPath();
    c.ellipse(x, 0, wide / 2, 0.3, 0.06, 0, TAU);
    c.fill();
  }
  const snout = c.createRadialGradient(0.5, 0.02, 0, 0.5, 0.02, 0.1);
  snout.addColorStop(0, 'rgba(235,70,40,0.95)');
  snout.addColorStop(1, 'rgba(235,70,40,0)');
  c.fillStyle = snout;
  c.fillRect(0.38, -0.1, 0.14, 0.24);
  gloss(c, 0.12, -0.12, 0.3, 0.045);
  c.restore();
  eye(c, 0.388, -0.03, 0.04, '#f3e6c0');
};

const angel = (c: C, look: number): void => {
  const gold = look === 1;
  const fin = gold ? 'rgba(247,214,150,0.72)' : 'rgba(206,218,222,0.7)';
  const line = gold ? 'rgba(170,110,40,0.35)' : 'rgba(40,50,58,0.35)';
  // Two tall fins swept back, and a tail like a fan.
  c.fillStyle = fin;
  c.beginPath();
  c.moveTo(0.2, -0.25);
  c.quadraticCurveTo(0.04, -0.5, -0.24, -0.62);
  c.quadraticCurveTo(-0.1, -0.36, -0.15, -0.05);
  c.closePath();
  c.moveTo(0.2, 0.25);
  c.quadraticCurveTo(0.02, 0.5, -0.26, 0.66);
  c.quadraticCurveTo(-0.1, 0.36, -0.15, 0.05);
  c.closePath();
  c.fill();
  rays(c, 0.1, -0.22, [-0.02, -0.44, -0.1, -0.5, -0.2, -0.58, -0.13, -0.3], line);
  rays(c, 0.1, 0.22, [-0.02, 0.44, -0.1, 0.5, -0.22, 0.61, -0.13, 0.3], line);
  c.fillStyle = fin;
  c.beginPath();
  c.moveTo(-0.12, -0.05);
  c.quadraticCurveTo(-0.3, -0.1, -0.5, -0.24);
  c.quadraticCurveTo(-0.4, 0, -0.5, 0.24);
  c.quadraticCurveTo(-0.3, 0.1, -0.12, 0.05);
  c.fill();
  rays(c, -0.14, 0, [-0.46, -0.2, -0.42, -0.1, -0.41, 0, -0.42, 0.1, -0.46, 0.2], line);
  // The feelers it trails beneath it.
  c.strokeStyle = gold ? 'rgba(240,200,130,0.85)' : 'rgba(215,225,228,0.85)';
  c.lineWidth = 0.014;
  c.lineCap = 'round';
  c.beginPath();
  c.moveTo(0.22, 0.24);
  c.quadraticCurveTo(0.2, 0.46, 0.04, 0.64);
  c.moveTo(0.19, 0.25);
  c.quadraticCurveTo(0.14, 0.42, -0.02, 0.56);
  c.stroke();

  c.beginPath();
  c.moveTo(0.44, 0.02);
  c.bezierCurveTo(0.36, -0.16, 0.24, -0.28, 0.1, -0.28);
  c.bezierCurveTo(-0.02, -0.28, -0.1, -0.12, -0.15, -0.05);
  c.lineTo(-0.15, 0.05);
  c.bezierCurveTo(-0.1, 0.12, -0.02, 0.28, 0.1, 0.28);
  c.bezierCurveTo(0.24, 0.28, 0.36, 0.18, 0.44, 0.02);
  c.closePath();
  c.fillStyle = gold
    ? flank(c, 0.28, 0.28, ['#d98a2a', '#f3c467', '#fbe7b4', '#fff6dd'])
    : flank(c, 0.28, 0.28, ['#77848b', '#c9d3d6', '#ecf0ef', '#f8f8f3']);
  c.fill();
  c.save();
  c.clip();
  if (gold) {
    const crown = c.createRadialGradient(0.26, -0.2, 0, 0.26, -0.2, 0.2);
    crown.addColorStop(0, 'rgba(236,110,30,0.9)');
    crown.addColorStop(1, 'rgba(236,110,30,0)');
    c.fillStyle = crown;
    c.fillRect(0, -0.4, 0.5, 0.4);
  } else {
    c.fillStyle = 'rgba(20,22,26,0.82)';
    for (const [x, wide] of [
      [0.335, 0.03],
      [0.13, 0.07],
      [-0.09, 0.055],
    ]) {
      c.beginPath();
      c.ellipse(x, 0, wide / 2, 0.34, -0.05, 0, TAU);
      c.fill();
    }
  }
  gloss(c, 0.14, -0.1, 0.24, 0.1);
  c.restore();
  if (!gold) {
    // Its bars run on up and down the fins.
    c.strokeStyle = 'rgba(20,22,26,0.5)';
    c.lineWidth = 0.05;
    c.beginPath();
    c.moveTo(0.12, -0.27);
    c.quadraticCurveTo(0.02, -0.42, -0.1, -0.5);
    c.moveTo(0.12, 0.27);
    c.quadraticCurveTo(0.02, 0.42, -0.1, 0.52);
    c.stroke();
  }
  eye(c, 0.335, -0.04, 0.042, gold ? '#f0a24a' : '#e2653a');
};

const gourami = (c: C): void => {
  // Long low fins the whole length of it, and a round tail.
  const edge = c.createLinearGradient(0, -0.36, 0, 0.4);
  edge.addColorStop(0, 'rgba(240,120,50,0.9)');
  edge.addColorStop(0.3, 'rgba(60,170,205,0.85)');
  edge.addColorStop(0.7, 'rgba(50,150,200,0.85)');
  edge.addColorStop(1, 'rgba(232,80,50,0.9)');
  c.fillStyle = edge;
  c.beginPath();
  c.moveTo(0.2, -0.22);
  c.bezierCurveTo(0.1, -0.36, -0.2, -0.38, -0.33, -0.2);
  c.lineTo(-0.28, -0.07);
  c.closePath();
  c.moveTo(0.16, 0.24);
  c.bezierCurveTo(0.06, 0.4, -0.2, 0.42, -0.34, 0.22);
  c.lineTo(-0.28, 0.07);
  c.closePath();
  c.fill();
  const fan = c.createLinearGradient(-0.26, 0, -0.5, 0);
  fan.addColorStop(0, 'rgba(60,165,205,0.9)');
  fan.addColorStop(1, 'rgba(238,120,60,0.85)');
  c.fillStyle = fan;
  tail(c, -0.28, 0.08, 0.22, 0.19, 0.06);
  c.fill();
  rays(c, -0.26, 0, [-0.48, -0.15, -0.5, -0.05, -0.5, 0.05, -0.48, 0.15], 'rgba(20,60,90,0.3)');

  spindle(c, 0.5, -0.29, 0.22, 0.25, 0.085);
  c.fillStyle = flank(c, 0.27, 0.3, ['#175f86', '#2fa6cc', '#57c3d6', '#a7e0d6']);
  c.fill();
  c.save();
  c.clip();
  c.strokeStyle = 'rgba(236,96,40,0.9)';
  c.lineWidth = 0.026;
  c.beginPath();
  for (let x = -0.3; x < 0.34; x += 0.062) {
    c.moveTo(x + 0.05, -0.32);
    c.lineTo(x - 0.03, 0.34);
  }
  c.stroke();
  const throat = c.createRadialGradient(0.42, 0.1, 0, 0.42, 0.1, 0.16);
  throat.addColorStop(0, 'rgba(30,80,160,0.9)');
  throat.addColorStop(1, 'rgba(30,80,160,0)');
  c.fillStyle = throat;
  c.fillRect(0.2, -0.1, 0.32, 0.4);
  gloss(c, 0.14, -0.13, 0.3, 0.05);
  c.restore();
  // The two threads it feels about with.
  c.strokeStyle = 'rgba(245,170,90,0.9)';
  c.lineWidth = 0.012;
  c.lineCap = 'round';
  c.beginPath();
  c.moveTo(0.26, 0.2);
  c.quadraticCurveTo(0.1, 0.36, -0.16, 0.34);
  c.stroke();
  eye(c, 0.395, -0.05, 0.04, '#e2553a');
};

const cory = (c: C): void => {
  const fin = 'rgba(214,196,160,0.72)';
  c.fillStyle = fin;
  tail(c, -0.28, 0.045, 0.22, 0.2, 0.5);
  c.fill();
  c.beginPath();
  c.moveTo(0.22, -0.18);
  c.quadraticCurveTo(0.16, -0.42, 0.06, -0.4);
  c.lineTo(0, -0.17);
  c.closePath();
  c.moveTo(-0.14, -0.1);
  c.lineTo(-0.22, -0.17);
  c.lineTo(-0.23, -0.06);
  c.closePath();
  c.fill();
  rays(c, 0.11, -0.18, [0.15, -0.38, 0.1, -0.39, 0.05, -0.36], 'rgba(70,50,30,0.4)');
  rays(c, -0.28, 0, [-0.47, -0.17, -0.44, -0.08, -0.44, 0.08, -0.47, 0.17], 'rgba(70,50,30,0.35)');

  // An arched back and a flat belly, for a fish that lives on the bottom.
  c.beginPath();
  c.moveTo(0.5, 0.06);
  c.bezierCurveTo(0.47, -0.12, 0.3, -0.2, 0.14, -0.19);
  c.bezierCurveTo(-0.05, -0.17, -0.2, -0.08, -0.29, -0.045);
  c.lineTo(-0.29, 0.05);
  c.bezierCurveTo(-0.1, 0.11, 0.2, 0.15, 0.42, 0.14);
  c.quadraticCurveTo(0.5, 0.13, 0.5, 0.06);
  c.closePath();
  c.fillStyle = flank(c, 0.2, 0.15, ['#5d4a2c', '#a98858', '#dcc296', '#f5e7ca']);
  c.fill();
  c.save();
  c.clip();
  const saddle = c.createRadialGradient(0.2, -0.1, 0, 0.2, -0.1, 0.2);
  saddle.addColorStop(0, 'rgba(50,84,70,0.75)');
  saddle.addColorStop(1, 'rgba(50,84,70,0)');
  c.fillStyle = saddle;
  c.fillRect(-0.05, -0.3, 0.5, 0.4);
  const specks = createRng(11);
  c.fillStyle = 'rgba(52,38,22,0.55)';
  for (let n = 0; n < 60; n++) {
    c.beginPath();
    c.arc(specks.range(-0.3, 0.44), specks.range(-0.17, 0.07), specks.range(0.005, 0.013), 0, TAU);
    c.fill();
  }
  gloss(c, 0.16, -0.12, 0.26, 0.035);
  c.restore();
  // Whiskers, and a fin to prop itself on.
  c.strokeStyle = 'rgba(190,160,120,0.95)';
  c.lineWidth = 0.012;
  c.lineCap = 'round';
  c.beginPath();
  c.moveTo(0.48, 0.1);
  c.lineTo(0.5, 0.165);
  c.moveTo(0.455, 0.12);
  c.lineTo(0.46, 0.17);
  c.stroke();
  c.fillStyle = fin;
  c.beginPath();
  c.moveTo(0.33, 0.09);
  c.quadraticCurveTo(0.24, 0.2, 0.12, 0.17);
  c.lineTo(0.22, 0.09);
  c.fill();
  eye(c, 0.385, -0.07, 0.04, '#d9b25a');
};

const GUPPIES: readonly (readonly [inner: string, outer: string, spot: string])[] = [
  ['#ffb64a', '#f2412a', 'rgba(40,20,20,0.55)'],
  ['#74d8ff', '#3f48dc', 'rgba(16,20,70,0.5)'],
  ['#fff27e', '#f79a1c', 'rgba(30,24,20,0.6)'],
];

const guppy = (c: C, look: number): void => {
  const [inner, outer, spot] = GUPPIES[look];
  // Most of a guppy is its tail.
  const fan = c.createLinearGradient(-0.08, 0, -0.5, 0);
  fan.addColorStop(0, inner);
  fan.addColorStop(1, outer);
  c.fillStyle = fan;
  c.globalAlpha = 0.9;
  c.beginPath();
  c.moveTo(-0.05, -0.04);
  c.bezierCurveTo(-0.2, -0.12, -0.36, -0.27, -0.5, -0.24);
  c.quadraticCurveTo(-0.44, 0, -0.5, 0.24);
  c.bezierCurveTo(-0.36, 0.27, -0.2, 0.12, -0.05, 0.04);
  c.closePath();
  c.fill();
  c.beginPath();
  c.moveTo(0.1, -0.09);
  c.bezierCurveTo(0.02, -0.2, -0.12, -0.27, -0.24, -0.24);
  c.quadraticCurveTo(-0.12, -0.14, -0.06, -0.06);
  c.closePath();
  c.fill();
  c.globalAlpha = 1;
  const spots = createRng(5 + look);
  c.fillStyle = spot;
  for (let n = 0; n < 16; n++) {
    const far = spots.range(0.16, 0.4);
    const turn = spots.range(-0.48, 0.48);
    c.beginPath();
    c.arc(-0.06 - far * Math.cos(turn), far * Math.sin(turn), spots.range(0.008, 0.02), 0, TAU);
    c.fill();
  }
  rays(c, -0.06, 0, [-0.47, -0.2, -0.45, -0.1, -0.44, 0, -0.45, 0.1, -0.47, 0.2], spot);

  spindle(c, 0.5, -0.1, 0.095, 0.11, 0.04);
  c.fillStyle = flank(c, 0.12, 0.13, ['#6c7458', '#a9b29a', '#dfe4d6', '#f4f5ec']);
  c.fill();
  c.save();
  c.clip();
  // The colour of the tail begins on the body.
  const blush = c.createLinearGradient(0.2, 0, -0.1, 0);
  blush.addColorStop(0, 'rgba(255,255,255,0)');
  blush.addColorStop(1, inner);
  c.fillStyle = blush;
  c.globalAlpha = 0.85;
  c.fillRect(-0.12, -0.15, 0.34, 0.3);
  c.globalAlpha = 1;
  gloss(c, 0.24, -0.06, 0.2, 0.025);
  c.restore();
  eye(c, 0.405, -0.02, 0.034, '#e6ecea');
};

const PAINT: readonly ((c: C, look: number) => void)[] = [tetra, barb, angel, gourami, cory, guppy];

// The pictures ----------------------------------------------------------------

export interface Shoal {
  /** Draw a fish with its middle at a place, in pixels. */
  draw(c: C, fish: Fish, x: number, y: number): void;
}

/** Paint every kind of fish for a tank shown at so many pixels to a unit. */
export function paintFish(unit: number): Shoal {
  const pictures: Picture[][] = SPECIES.map((s, kind) => {
    const long = Math.max(8, s.length * LARGEST * unit);
    const list: Picture[] = [];
    for (let look = 0; look < s.looks; look++) {
      for (const haze of HAZE) {
        const canvas = document.createElement('canvas');
        const pad = 3;
        canvas.width = Math.ceil(long * 1.04) + pad * 2;
        canvas.height = Math.ceil(long * (s.high + s.deep) * 1.1) + pad * 2;
        const midX = canvas.width / 2;
        const midY = pad + long * s.high * 1.1;
        const c = canvas.getContext('2d');
        if (!c) throw new Error('Trinket: could not paint the fish.');
        c.setTransform(long, 0, 0, long, midX, midY);
        PAINT[kind](c, look);
        c.setTransform(1, 0, 0, 1, 0, 0);
        if (haze > 0) {
          // Further back there is more water between it and the glass.
          c.globalCompositeOperation = 'source-atop';
          c.globalAlpha = haze;
          c.fillStyle = MURK;
          c.fillRect(0, 0, canvas.width, canvas.height);
        }
        list.push({ canvas, long, midX, midY });
      }
    }
    return list;
  });

  return {
    draw(c, fish, x, y) {
      const s = SPECIES[fish.kind];
      const depth = fish.z < 0.34 ? 0 : fish.z < 0.67 ? 1 : 2;
      const picture = pictures[fish.kind][fish.look * HAZE.length + depth];
      const { canvas } = picture;
      // Smaller further back, and smaller still while it is coming or going.
      let size = (s.length * fish.scale * unit * (1 - 0.26 * fish.z)) / picture.long;
      size *= 0.72 + 0.28 * fish.shown;
      // A swallow is a quick swell.
      if (fish.gulp < 0.22) size *= 1 + 0.07 * Math.sin((fish.gulp / 0.22) * Math.PI);
      // Seen end on, as it turns round, it is as wide as it is thick.
      const side = (fish.face < 0 ? -1 : 1) * Math.max(Math.abs(fish.face), 0.17);
      const turn = fish.tilt * (side < 0 ? -1 : 1);
      const cos = Math.cos(turn) * size;
      const sin = Math.sin(turn) * size;
      c.globalAlpha = fish.shown;
      c.setTransform(cos * side, sin * side, -sin, cos, x, y);

      const strips = Math.min(26, Math.max(8, Math.round(canvas.width / 3.5)));
      const wide = canvas.width / strips;
      let at = canvas.width - picture.midX;
      for (let n = 0; n < strips; n++) {
        // The bend runs down the body from the head, and grows as it goes.
        const along = (n + 0.5) / strips;
        const bend = fish.beat * 1.05 * along ** 1.7 * Math.sin(fish.phase - along * 3.3);
        const shown = wide * Math.cos(bend);
        at -= shown;
        c.drawImage(
          canvas,
          canvas.width - (n + 1) * wide,
          0,
          wide,
          canvas.height,
          at,
          -picture.midY,
          // A hair over, or the joins between the strips show.
          shown + 0.6,
          canvas.height,
        );
      }
    },
  };
}
