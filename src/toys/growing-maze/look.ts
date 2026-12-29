import { TAU } from '@sdk';

const FLOOR = [9, 13, 27] as const;
export const FLOOR_CSS = '#090d1b';

/** The waters, in the order drops take them. Each drifts toward the next as it travels. */
export const WATERS = [
  [38, 205, 196],
  [72, 132, 255],
  [158, 112, 255],
  [255, 108, 160],
  [255, 170, 82],
] as const;
/** Steps of colour in one drift out and back, and the cells travelled for each. */
export const SHADES = 64;
export const CELLS_PER_SHADE = 2;

/** A soft round light, to be blitted additively. */
export function glowSprite(red: number, green: number, blue: number): HTMLCanvasElement {
  const sprite = document.createElement('canvas');
  sprite.width = 64;
  sprite.height = 64;
  const c = sprite.getContext('2d');
  if (!c) throw new Error('Growing Maze: could not create a 2D buffer.');
  const fill = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  const rgb = `${red}, ${green}, ${blue}`;
  fill.addColorStop(0, `rgba(${rgb}, 0.9)`);
  fill.addColorStop(0.3, `rgba(${rgb}, 0.45)`);
  fill.addColorStop(0.65, `rgba(${rgb}, 0.1)`);
  fill.addColorStop(1, `rgba(${rgb}, 0)`);
  c.fillStyle = fill;
  c.fillRect(0, 0, 64, 64);
  return sprite;
}

export function layer(): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  const c = canvas.getContext('2d');
  if (!c) throw new Error('Growing Maze: could not create a 2D buffer.');
  return [canvas, c];
}

/** The colour of each water at each step of its drift: settled on the floor, and at full. */
export function waterColours(): { calm: string[][]; bright: string[][] } {
  /* Colours, worked out once so that painting a cell builds no strings. */
  const calm: string[][] = [];
  const bright: string[][] = [];
  for (let p = 0; p < WATERS.length; p++) {
    const own = WATERS[p];
    const next = WATERS[(p + 1) % WATERS.length];
    calm.push([]);
    bright.push([]);
    for (let s = 0; s < SHADES; s++) {
      const drift = 0.35 * (1 - Math.cos((s / SHADES) * TAU));
      const rgb = own.map((v, i) => v + (next[i] - v) * drift);
      calm[p].push(`rgb(${rgb.map((v, i) => Math.round(FLOOR[i] + (v - FLOOR[i]) * 0.52))})`);
      bright[p].push(`rgb(${rgb.map(Math.round)})`);
    }
  }
  return { calm, bright };
}
