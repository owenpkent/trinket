import { hexToRgb, mixRgb, rgbToHex } from '@sdk';

/**
 * Everything that stands still: the wall, the round window, the table, the stand
 * and the pot. It is painted once, when the window changes or the season does,
 * and the tree is drawn over it every frame.
 */

/** Where the tree's foot is on the canvas, and how many pixels its unit is. */
export interface Place {
  x: number;
  y: number;
  unit: number;
}

/** The space the whole picture is fitted into, in the tree's units. */
export const WIDE = 2.9;
export const TALL = 2.3;
/** How far the tree's foot is above the bottom of that space. */
export const FOOT = 0.52;

/** The top of the table, below the tree's foot. */
export const TABLE = -0.4;

/** How far the pot stands to one side of the trunk. */
export const POT_ASIDE = 0.05;

/** A pot: half its width at the rim and at the bottom, how deep it is, and how it is made. */
export interface Pot {
  id: string;
  label: string;
  rim: number;
  base: number;
  deep: number;
  /** Whether its sides swell, and whether it is on a stand or straight on the table. */
  round: boolean;
  stand: boolean;
  /** The colour it is glazed. */
  glaze: string;
}

export const POTS: readonly Pot[] = [
  {
    id: 'tray',
    label: 'Tray',
    rim: 0.52,
    base: 0.45,
    deep: 0.2,
    round: false,
    stand: true,
    glaze: '#3b6f78',
  },
  {
    id: 'oval',
    label: 'Oval',
    rim: 0.58,
    base: 0.4,
    deep: 0.14,
    round: true,
    stand: true,
    glaze: '#4a5f8a',
  },
  {
    id: 'bowl',
    label: 'Bowl',
    rim: 0.34,
    base: 0.22,
    deep: 0.24,
    round: true,
    stand: true,
    glaze: '#6f8f6a',
  },
  // For a tree that hangs: deep and narrow, and straight on the table.
  {
    id: 'tall',
    label: 'Tall',
    rim: 0.26,
    base: 0.21,
    deep: 0.3,
    round: false,
    stand: false,
    glaze: '#7a3f34',
  },
];

/** The pot with this name, or the first of them. */
export const potOf = (id: string): Pot => POTS.find((pot) => pot.id === id) ?? POTS[0];

interface Look {
  wall: [top: string, bottom: string];
  /** The window: its middle, its edge, and the glow it throws on the wall. */
  pane: [middle: string, edge: string];
  glow: string;
}

const LOOKS: readonly Look[] = [
  { wall: ['#171216', '#2b1d25'], pane: ['#e9b9c4', '#8b5567'], glow: 'rgba(214, 140, 160, 0.2)' },
  { wall: ['#0e1516', '#1a2826'], pane: ['#cfe0b4', '#557a62'], glow: 'rgba(150, 200, 150, 0.17)' },
  { wall: ['#17110d', '#2d1d12'], pane: ['#f2c98a', '#a05c26'], glow: 'rgba(230, 150, 70, 0.2)' },
  { wall: ['#0e1219', '#1c2533'], pane: ['#dde6ee', '#6d7f97'], glow: 'rgba(160, 190, 230, 0.17)' },
];

const shade = (hex: string, toward: string, by: number): string =>
  rgbToHex(...mixRgb(hexToRgb(hex), hexToRgb(toward), by));

export function paintScene(
  c: CanvasRenderingContext2D,
  width: number,
  height: number,
  place: Place,
  season: number,
  glaze: string,
  pot: Pot = POTS[0],
): void {
  const { x, y, unit } = place;
  const look = LOOKS[season] ?? LOOKS[1];
  const table = y - TABLE * unit;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.globalAlpha = 1;
  c.globalCompositeOperation = 'source-over';

  const wall = c.createLinearGradient(0, 0, 0, table);
  wall.addColorStop(0, look.wall[0]);
  wall.addColorStop(1, look.wall[1]);
  c.fillStyle = wall;
  c.fillRect(0, 0, width, height);

  // The window, and the light it lets onto the wall around it.
  const paneX = x + 0.14 * unit;
  const paneY = y - 0.9 * unit;
  const paneR = 0.94 * unit;
  const glow = c.createRadialGradient(paneX, paneY, paneR * 0.6, paneX, paneY, paneR * 2.3);
  glow.addColorStop(0, look.glow);
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  c.fillStyle = glow;
  c.fillRect(0, 0, width, table);
  const pane = c.createRadialGradient(
    paneX - paneR * 0.25,
    paneY - paneR * 0.3,
    paneR * 0.1,
    paneX,
    paneY,
    paneR,
  );
  pane.addColorStop(0, look.pane[0]);
  pane.addColorStop(1, look.pane[1]);
  c.fillStyle = pane;
  c.beginPath();
  c.arc(paneX, paneY, paneR, 0, Math.PI * 2);
  c.fill();
  c.lineWidth = Math.max(2, 0.03 * unit);
  c.strokeStyle = '#120d0b';
  c.stroke();
  c.lineWidth = Math.max(1, 0.006 * unit);
  c.strokeStyle = 'rgba(255, 240, 220, 0.16)';
  c.beginPath();
  c.arc(paneX, paneY, paneR + 0.02 * unit, 0, Math.PI * 2);
  c.stroke();

  // The table, with the light catching its edge.
  const wood = c.createLinearGradient(0, table, 0, Math.max(table + 1, height));
  wood.addColorStop(0, '#3a2516');
  wood.addColorStop(0.12, '#22150c');
  wood.addColorStop(1, '#0d0805');
  c.fillStyle = wood;
  c.fillRect(0, table, width, Math.max(0, height - table));
  c.fillStyle = 'rgba(255, 214, 170, 0.22)';
  c.fillRect(0, table, width, Math.max(1, 0.006 * unit));

  const potX = x + POT_ASIDE * unit;
  const rim = pot.rim * unit;
  const base = pot.base * unit;
  const lip = rim + 0.04 * unit;
  const rimTop = y + 0.025 * unit;
  const rimBottom = rimTop + 0.048 * unit;
  const potBottom = rimBottom + pot.deep * unit;
  const feetBottom = potBottom + 0.028 * unit;
  const slabBottom = feetBottom + 0.045 * unit;
  // No wider than leaves the can and the tools their room on the table.
  const slabHalf = Math.min(rim + 0.26 * unit, 0.8 * unit);

  c.fillStyle = 'rgba(0, 0, 0, 0.5)';
  c.beginPath();
  c.ellipse(
    potX,
    table + 0.012 * unit,
    (pot.stand ? slabHalf : lip) + 0.17 * unit,
    0.05 * unit,
    0,
    0,
    Math.PI * 2,
  );
  c.fill();

  if (pot.stand) {
    // The stand: a slab on two legs, as long as they need to be.
    const slab = c.createLinearGradient(0, feetBottom, 0, slabBottom);
    slab.addColorStop(0, '#5a3a22');
    slab.addColorStop(1, '#2a180d');
    c.fillStyle = '#1c100a';
    for (const aside of [-1, 1])
      c.fillRect(
        potX + aside * (slabHalf - 0.18 * unit) - 0.05 * unit,
        slabBottom,
        0.1 * unit,
        table - slabBottom,
      );
    c.fillStyle = slab;
    c.fillRect(potX - slabHalf, feetBottom, slabHalf * 2, slabBottom - feetBottom);
  }

  // The pot, glazed: lit from the left, and dark toward its far side.
  const body = c.createLinearGradient(potX - lip, 0, potX + lip, 0);
  body.addColorStop(0, shade(glaze, '#000000', 0.45));
  body.addColorStop(0.24, shade(glaze, '#ffffff', 0.2));
  body.addColorStop(0.5, glaze);
  body.addColorStop(1, shade(glaze, '#000000', 0.6));
  c.fillStyle = shade(glaze, '#000000', 0.55);
  const foot = Math.min(0.07 * unit, base * 0.3);
  for (const aside of [-1, 1])
    c.fillRect(potX + aside * base * 0.75 - foot, potBottom, foot * 2, feetBottom - potBottom);
  c.fillStyle = body;
  c.beginPath();
  c.moveTo(potX - rim, rimBottom);
  c.lineTo(potX + rim, rimBottom);
  if (pot.round) {
    // The sides swell out below the rim before they come in to the foot.
    const belly = rimBottom + (potBottom - rimBottom) * 0.8;
    c.quadraticCurveTo(potX + rim * 1.1, belly, potX + base, potBottom);
    c.lineTo(potX - base, potBottom);
    c.quadraticCurveTo(potX - rim * 1.1, belly, potX - rim, rimBottom);
  } else {
    c.lineTo(potX + base, potBottom);
    c.lineTo(potX - base, potBottom);
  }
  c.closePath();
  c.fill();
  c.fillStyle = 'rgba(0, 0, 0, 0.28)';
  c.fillRect(potX - rim, rimBottom, rim * 2, 0.018 * unit);

  // The soil is seen from a little above, inside the rim, with moss toward the trunk.
  c.fillStyle = body;
  c.fillRect(potX - lip, rimTop, lip * 2, rimBottom - rimTop);
  c.fillStyle = 'rgba(255, 255, 255, 0.2)';
  c.fillRect(potX - lip, rimTop, lip * 2, Math.max(1, 0.008 * unit));
  c.fillStyle = '#231913';
  c.beginPath();
  c.ellipse(potX, rimTop, rim, 0.04 * unit, 0, Math.PI, Math.PI * 2);
  c.fill();
  const snowy = season === 3;
  c.fillStyle = snowy ? '#e4ebf2' : '#3f5a2a';
  c.beginPath();
  c.ellipse(
    x - 0.02 * unit,
    rimTop,
    Math.min(0.3 * unit, rim * 0.8),
    0.045 * unit,
    0,
    Math.PI,
    Math.PI * 2,
  );
  c.fill();
  c.fillStyle = snowy ? '#f4f8fb' : '#56773a';
  c.beginPath();
  c.ellipse(x + 0.06 * unit, rimTop, 0.15 * unit, 0.032 * unit, 0, Math.PI, Math.PI * 2);
  c.fill();
  if (snowy) {
    c.fillStyle = '#eef3f7';
    c.fillRect(potX - lip, rimTop - 0.008 * unit, lip * 2, 0.016 * unit);
  }
}

/**
 * The watering can, with its spout to the left: its middle at x, y, `size` pixels
 * to its own unit, tipped over by `tilt` so that the spout goes down.
 */
export function paintCan(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  tilt: number,
): void {
  const s = size;
  c.save();
  c.translate(x, y);
  c.rotate(-tilt);
  // The handle is behind the body, and so is the spout where they meet.
  c.strokeStyle = '#7a4420';
  c.lineWidth = 0.14 * s;
  c.lineCap = 'round';
  c.beginPath();
  c.moveTo(0.55 * s, -0.4 * s);
  c.bezierCurveTo(1.4 * s, -0.62 * s, 1.4 * s, 0.34 * s, 0.62 * s, 0.36 * s);
  c.stroke();
  c.fillStyle = '#a9642f';
  c.beginPath();
  c.moveTo(-0.5 * s, 0.02 * s);
  c.lineTo(-1.72 * s, -0.86 * s);
  c.lineTo(-1.86 * s, -0.7 * s);
  c.lineTo(-0.56 * s, 0.44 * s);
  c.closePath();
  c.fill();
  // The rose: the flat head the water comes out of.
  c.fillStyle = '#7a4420';
  c.beginPath();
  c.ellipse(-1.8 * s, -0.79 * s, 0.2 * s, 0.075 * s, 0.86, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = '#bd7436';
  c.beginPath();
  c.moveTo(-0.6 * s, -0.55 * s);
  c.lineTo(0.6 * s, -0.55 * s);
  c.lineTo(0.7 * s, 0.6 * s);
  c.lineTo(-0.7 * s, 0.6 * s);
  c.closePath();
  c.fill();
  // Lit from the left, like the pot.
  c.fillStyle = '#e3a563';
  c.beginPath();
  c.moveTo(-0.4 * s, -0.55 * s);
  c.lineTo(-0.2 * s, -0.55 * s);
  c.lineTo(-0.23 * s, 0.6 * s);
  c.lineTo(-0.47 * s, 0.6 * s);
  c.closePath();
  c.fill();
  c.fillStyle = 'rgba(0, 0, 0, 0.26)';
  c.beginPath();
  c.moveTo(0.28 * s, -0.55 * s);
  c.lineTo(0.6 * s, -0.55 * s);
  c.lineTo(0.7 * s, 0.6 * s);
  c.lineTo(0.33 * s, 0.6 * s);
  c.closePath();
  c.fill();
  c.fillStyle = '#7a4420';
  c.fillRect(-0.66 * s, -0.63 * s, 1.32 * s, 0.11 * s);
  c.restore();
}

/** The two halves of the shears, and the turns of wire in the coil. */
const HALVES = [1, -1];
const RINGS = [1, 0.82, 0.64];

/**
 * The shears, with the ends of their blades at x, y and the rest of them going
 * off the way of `turn`. `open` is how far apart the blades are, 0 to 1.
 */
export function paintShears(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  turn: number,
  open: number,
): void {
  const s = size;
  c.save();
  c.translate(x, y);
  c.rotate(turn);
  c.lineCap = 'round';
  for (const half of HALVES) {
    c.save();
    // Each half turns about the rivet, and its blade is across from its handle.
    c.translate(0.95 * s, 0);
    c.rotate(half * open * 0.2);
    // Red handles: black ones would be lost on a dark table.
    c.strokeStyle = half < 0 ? '#d0583f' : '#9a3b2b';
    c.lineWidth = 0.14 * s;
    c.beginPath();
    c.moveTo(0, 0);
    c.lineTo(0.38 * s, half * 0.1 * s);
    c.stroke();
    c.beginPath();
    c.ellipse(0.95 * s, half * 0.36 * s, 0.6 * s, 0.27 * s, half * 0.12, 0, Math.PI * 2);
    c.stroke();
    c.fillStyle = half < 0 ? '#d9dee3' : '#9199a1';
    c.beginPath();
    c.moveTo(0.12 * s, -half * 0.15 * s);
    c.lineTo(-0.95 * s, 0);
    c.lineTo(0.12 * s, half * 0.04 * s);
    c.closePath();
    c.fill();
    c.restore();
  }
  c.fillStyle = '#6d737c';
  c.beginPath();
  c.arc(0.95 * s, 0, 0.075 * s, 0, Math.PI * 2);
  c.fill();
  c.restore();
}

/**
 * The coil of wire, standing on its edge, with its middle at x, y. Its loose end
 * reaches `out` of the way to a hand up and to the left.
 */
export function paintCoil(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  out: number,
): void {
  const s = size;
  c.save();
  c.translate(x, y);
  c.lineCap = 'round';
  c.lineWidth = 0.13 * s;
  c.strokeStyle = '#8a4f22';
  c.beginPath();
  for (const ring of RINGS) {
    c.moveTo(ring * s, 0);
    c.arc(0, 0, ring * s, 0, Math.PI * 2);
  }
  c.stroke();
  // Lit from the left, like everything else on the table.
  c.strokeStyle = '#e8ad6c';
  c.lineWidth = 0.07 * s;
  c.beginPath();
  for (const ring of RINGS) {
    c.moveTo(-ring * s * 0.98, -ring * s * 0.2);
    c.arc(0, 0, ring * s, Math.PI * 1.06, Math.PI * 1.55);
  }
  c.stroke();
  // The loose end, which is what goes round the wood.
  const far = (0.95 + 0.82 * out) * s;
  c.strokeStyle = '#d9914a';
  c.lineWidth = 0.1 * s;
  c.beginPath();
  c.moveTo(-0.7 * s, -0.7 * s);
  c.quadraticCurveTo(-0.75 * far, -1.05 * far, -far, -far);
  c.stroke();
  c.restore();
}
