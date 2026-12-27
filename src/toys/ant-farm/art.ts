import { TAU, hexToRgb } from '@sdk';
import { ANT, LAYERS, toneOf, type Colony } from './colony';

/** Everything the ant farm looks like. Nothing here changes the colony. */

interface Palette {
  layers: readonly string[];
  /** The far pane, seen down a tunnel. */
  wall: string;
}

export const PALETTES: Record<string, Palette> = {
  natural: {
    layers: [
      '#ecd9ae',
      '#dfc18a',
      '#e8d2a2',
      '#cfa76c',
      '#e0c48f',
      '#c2955c',
      '#d8b680',
      '#b5874f',
    ],
    wall: '#a07d58',
  },
  layered: {
    layers: [
      '#f0e2c4',
      '#d9874f',
      '#f3d28c',
      '#a9493a',
      '#e9d9bd',
      '#5f8f8c',
      '#d8a24a',
      '#7a4a5e',
    ],
    wall: '#96775c',
  },
  white: {
    layers: [
      '#f6f3ec',
      '#e9e5dc',
      '#f3efe6',
      '#dedad0',
      '#efebe2',
      '#e2ddd2',
      '#f1ede4',
      '#d8d3c8',
    ],
    wall: '#8d7a68',
  },
  volcanic: {
    layers: [
      '#4a4c52',
      '#3a3b41',
      '#5b4a48',
      '#33353b',
      '#4b4d54',
      '#6a4a3f',
      '#3d3f45',
      '#2b2c31',
    ],
    wall: '#a58460',
  },
};

/** The colour of each of the 256 tones, as red, green and blue in turn. */
export function toneColours(palette: Palette): Uint8Array {
  const table = new Uint8Array(256 * 3);
  for (let layer = 0; layer < LAYERS; layer++) {
    const [r, g, b] = hexToRgb(palette.layers[layer]);
    for (let shade = 0; shade < 31; shade++) {
      // Now and then a grain of something darker, as in real sand.
      const light = shade < 1 ? 0.84 : 0.94 + (shade / 30) * 0.13;
      const at = toneOf(layer, (shade + 0.5) / 31) * 3;
      table[at] = Math.min(255, r * 255 * light);
      table[at + 1] = Math.min(255, g * 255 * light);
      table[at + 2] = Math.min(255, b * 255 * light);
    }
  }
  return table;
}

export interface SandPicture {
  readonly canvas: HTMLCanvasElement;
  /** The colour of a grain, for drawing one that is not in the picture. */
  css(tone: number): string;
  setPalette(name: string): void;
  /** Bring the picture up to date with the colony. */
  refresh(): void;
}

/** A number from 0 to 1 for a cell, with no pattern to it from one cell to the next. */
const speck = (i: number): number => {
  let h = Math.imul(i ^ (i >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 24) / 255;
};

export function createSandPicture(colony: Colony): SandPicture {
  const { width, height, sand, near, skin, dirty, tilesX, tilesY } = colony;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Trinket: could not create the ant farm back buffer.');
  const image = context.createImageData(width, height);
  const pixels = new Uint32Array(image.data.buffer);

  let colours = toneColours(PALETTES.natural);
  const wall = [0, 0, 0];
  const names: string[] = [];
  let current = '';

  /** Is a cell full, with the glass's edge as full and the air above as open. */
  const full = (x: number, y: number): boolean =>
    x < 0 || x >= width || y >= height || (y >= 0 && sand[y * width + x] !== 0);

  const paint = (tx: number, ty: number): void => {
    const x1 = Math.min(width, tx * 16 + 16);
    const y1 = Math.min(height, ty * 16 + 16);
    for (let y = ty * 16; y < y1; y++) {
      for (let x = tx * 16; x < x1; x++) {
        const i = y * width + x;
        const tone = sand[i];
        let light: number;
        let r: number;
        let g: number;
        let b: number;
        if (tone !== 0) {
          // Darker towards an opening, but its upper edges catch the light.
          light = 1;
          if (!full(x - 2, y)) light -= 0.05;
          if (!full(x + 2, y)) light -= 0.05;
          if (!full(x, y + 2)) light -= 0.09;
          if (!full(x - 5, y)) light -= 0.03;
          if (!full(x + 5, y)) light -= 0.03;
          if (!full(x, y + 5)) light -= 0.04;
          if (!full(x, y - 1)) light += 0.14;
          else if (!full(x, y - 3)) light += 0.06;
          r = colours[tone * 3];
          g = colours[tone * 3 + 1];
          b = colours[tone * 3 + 2];
        } else if (y >= skin[x]) {
          // The far pane, down a tunnel: darkest under the roof and against the
          // walls, so that a tunnel is a hollow and not a stripe of paint.
          const room = Math.min(near[i], 15) / 15;
          light = 0.74 + room * 0.3 + (speck(i) - 0.5) * 0.07;
          if (full(x, y - 1)) light -= 0.14;
          if (full(x, y - 3)) light -= 0.1;
          if (full(x, y - 6)) light -= 0.07;
          if (full(x, y + 2)) light += 0.05;
          [r, g, b] = wall;
        } else {
          pixels[i] = 0;
          continue;
        }
        r = Math.min(255, r * light);
        g = Math.min(255, g * light);
        b = Math.min(255, b * light);
        pixels[i] = ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
      }
    }
    context.putImageData(image, 0, 0, tx * 16, ty * 16, 16, 16);
  };

  return {
    canvas,
    css: (tone) => names[tone] ?? '#d8b680',
    setPalette(name) {
      if (name === current) return;
      current = name;
      const palette = PALETTES[name] ?? PALETTES.natural;
      colours = toneColours(palette);
      hexToRgb(palette.wall).forEach((part, n) => (wall[n] = part * 255));
      for (let tone = 0; tone < 256; tone++) {
        names[tone] = `rgb(${colours[tone * 3]},${colours[tone * 3 + 1]},${colours[tone * 3 + 2]})`;
      }
      dirty.fill(1);
    },
    refresh() {
      for (let ty = 0; ty < tilesY; ty++) {
        for (let tx = 0; tx < tilesX; tx++) {
          if (dirty[ty * tilesX + tx] === 0) continue;
          dirty[ty * tilesX + tx] = 0;
          paint(tx, ty);
        }
      }
    },
  };
}

// The ants --------------------------------------------------------------------

export const GAITS = 12;
/** A picture of an ant is this many times as wide as the ant is long. */
export const ROOM = 1.6;

/** One ant facing right, once for each step of its gait, side by side. */
export function drawGaits(canvas: HTMLCanvasElement, length: number): void {
  const side = Math.ceil(length * ROOM);
  canvas.width = side * GAITS;
  canvas.height = side;
  const c = canvas.getContext('2d');
  if (!c) throw new Error('Trinket: could not draw the ants.');
  for (let n = 0; n < GAITS; n++) {
    c.setTransform(length, 0, 0, length, side * (n + 0.5), side / 2);
    // An ant is small, and a leg thinner than most of a pixel is not there at all.
    drawAnt(c, (n / GAITS) * TAU, Math.max(0.055, 0.8 / length));
  }
}

function drawAnt(c: CanvasRenderingContext2D, phase: number, thin: number): void {
  c.strokeStyle = c.fillStyle = '#170b07';
  c.lineCap = c.lineJoin = 'round';
  c.lineWidth = thin;
  for (let leg = -1; leg <= 1; leg++) {
    for (const side of [-1, 1]) {
      // Three feet down at a time: front and back of one side, middle of the other.
      const swing = Math.sin(phase + ((leg + side) % 2 === 0 ? 0 : Math.PI)) * 0.08;
      const x = leg * 0.085 + 0.04;
      c.beginPath();
      c.moveTo(x, side * 0.04);
      c.lineTo(x + leg * 0.13 + swing * 0.5, side * 0.2);
      c.lineTo(x + leg * 0.27 + swing, side * 0.33);
      c.stroke();
    }
  }
  c.lineWidth = thin * 0.8;
  for (const side of [-1, 1]) {
    const wave = Math.sin(phase + side) * 0.025;
    c.beginPath();
    c.moveTo(0.36, side * 0.04);
    c.lineTo(0.46, side * 0.15 + wave);
    c.lineTo(0.6, side * 0.11 + wave);
    c.stroke();
  }
  const part = (x: number, y: number, rx: number, ry: number): void => {
    c.beginPath();
    c.ellipse(x, y, rx, ry, 0, 0, TAU);
    c.fill();
  };
  part(-0.3, 0, 0.19, 0.125);
  part(-0.1, 0, 0.045, 0.04);
  part(0.05, 0, 0.125, 0.07);
  part(0.29, 0, 0.1, 0.09);
  // A little shine, or a black ant is only a blot.
  c.fillStyle = 'rgba(206, 124, 82, 0.55)';
  part(-0.32, -0.04, 0.09, 0.032);
  part(0.29, -0.035, 0.045, 0.022);
}

/** Food by kind: its colour, its lit side and what a crumb of it looks like. */
export const FOODS: readonly (readonly [body: string, lit: string])[] = [
  ['#cf3f2c', '#ff8a6c'],
  ['#6fae45', '#b4e27c'],
  ['#e2b13c', '#ffe08a'],
  ['#5b4bb0', '#a596f0'],
];

// The farm round them -----------------------------------------------------------

export interface Layout {
  /** The pane, in device pixels. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Device pixels to a cell. */
  cell: number;
  /** How wide the frame is. */
  frame: number;
  dpr: number;
}

/** The line the farmyard stands on, and the size of everything in it. */
const yard = (at: Layout): { base: number; u: number } => ({
  base: at.y + at.h * 0.3,
  u: at.h / 760,
});

/** Where the hub of the windmill is, and how long its blades are. */
export const windmill = (at: Layout): { x: number; y: number; r: number } => {
  const { base, u } = yard(at);
  return { x: at.x + at.w * 0.13, y: base - 128 * u, r: 34 * u };
};

/** What the farmyard is cut out of: the same green plastic as the frame. */
export const YARD = '#3c9159';

/** Everything behind the sand: the room, the sky and the farmyard. */
export function drawBack(
  c: CanvasRenderingContext2D,
  at: Layout,
  width: number,
  height: number,
): void {
  const room = c.createLinearGradient(0, 0, 0, height);
  room.addColorStop(0, '#1a212c');
  room.addColorStop(1, '#0d1118');
  c.fillStyle = room;
  c.fillRect(0, 0, width, height);

  const { x, y, w, h } = at;
  const { base, u } = yard(at);
  c.save();
  c.beginPath();
  c.rect(x, y, w, h);
  c.clip();
  const sky = c.createLinearGradient(0, y, 0, base);
  sky.addColorStop(0, '#c4dde6');
  sky.addColorStop(1, '#f2eedd');
  c.fillStyle = sky;
  c.fillRect(x, y, w, h);

  const hills = (colour: string, lift: number, wave: number, phase: number): void => {
    c.fillStyle = colour;
    c.beginPath();
    c.moveTo(x, y + h);
    for (let n = 0; n <= 60; n++) {
      const t = n / 60;
      const up = lift + Math.sin(t * wave + phase) * 11 + Math.sin(t * wave * 2.3) * 5;
      c.lineTo(x + w * t, base - up * u);
    }
    c.lineTo(x + w, y + h);
    c.fill();
  };
  hills('#c3dcc3', 66, 8, 1.2);
  hills('#9fcaa6', 36, 6, 3.6);

  // The yard is one flat shape, as it is on the toy: a skyline pressed out of
  // the plastic of the frame. It is something to dig under, not to look at.
  c.fillStyle = YARD;
  const shape = (points: readonly (readonly [number, number])[], ox: number): void => {
    c.beginPath();
    for (const [px, py] of points) c.lineTo(ox + px * u, base + py * u);
    c.closePath();
    c.fill();
  };
  const barn = x + w * 0.44;
  c.beginPath();
  c.arc(barn + 80 * u, base - 118 * u, 16 * u, Math.PI, 0);
  c.lineTo(barn + 96 * u, base + 30 * u);
  c.lineTo(barn + 64 * u, base + 30 * u);
  c.fill();
  shape(
    [
      [-56, 30],
      [-56, -86],
      [-37, -124],
      [0, -148],
      [37, -124],
      [56, -86],
      [56, 30],
    ],
    barn,
  );
  for (const [part, size] of [
    [0.7, 1.05],
    [0.745, 0.85],
    [0.91, 1],
  ]) {
    const tx = x + w * part;
    const s = u * size;
    c.fillRect(tx - 3 * s, base - 62 * s, 6 * s, 100 * s);
    c.beginPath();
    for (const [px, py, r] of [
      [0, -84, 26],
      [-17, -68, 18],
      [17, -68, 18],
    ]) {
      c.moveTo(tx + (px + r) * s, base + py * s);
      c.arc(tx + px * s, base + py * s, r * s, 0, TAU);
    }
    c.fill();
  }
  // The windmill's tower. Its blades turn, so they are drawn as it runs.
  const mill = windmill(at);
  c.strokeStyle = YARD;
  c.lineWidth = 3.5 * u;
  c.lineJoin = 'round';
  c.beginPath();
  c.moveTo(mill.x - 17 * u, base + 30 * u);
  c.lineTo(mill.x, mill.y);
  c.lineTo(mill.x + 17 * u, base + 30 * u);
  c.moveTo(mill.x - 9 * u, base - 52 * u);
  c.lineTo(mill.x + 9 * u, base - 52 * u);
  c.moveTo(mill.x - 13 * u, base - 18 * u);
  c.lineTo(mill.x + 13 * u, base - 18 * u);
  c.stroke();
  // The barn's door and its hayloft, cut through to the sky.
  c.strokeStyle = c.fillStyle = '#e4ecd9';
  c.fillRect(barn - 9 * u, base - 116 * u, 18 * u, 18 * u);
  c.lineWidth = 3 * u;
  c.beginPath();
  c.rect(barn - 20 * u, base - 70 * u, 40 * u, 110 * u);
  c.moveTo(barn - 20 * u, base - 70 * u);
  c.lineTo(barn + 20 * u, base + 10 * u);
  c.moveTo(barn + 20 * u, base - 70 * u);
  c.lineTo(barn - 20 * u, base + 10 * u);
  c.stroke();
  c.restore();
}

/** Everything in front of it: the glass and the plastic frame. */
export function drawFront(c: CanvasRenderingContext2D, at: Layout): void {
  const { x, y, w, h, frame, dpr } = at;
  const shine = c.createLinearGradient(x, y, x + w, y + h);
  shine.addColorStop(0, 'rgba(255,255,255,0.2)');
  shine.addColorStop(0.18, 'rgba(255,255,255,0.03)');
  shine.addColorStop(0.5, 'rgba(255,255,255,0)');
  shine.addColorStop(0.56, 'rgba(255,255,255,0.07)');
  shine.addColorStop(0.63, 'rgba(255,255,255,0)');
  c.fillStyle = shine;
  c.fillRect(x, y, w, h);

  const corner = Math.min(14 * dpr, frame * 0.6);
  // The feet go behind the frame, and the frame's shadow falls on the glass.
  c.fillStyle = '#1a5f31';
  const foot = Math.min(150 * dpr, w * 0.2);
  for (const part of [0.14, 0.86]) {
    c.beginPath();
    c.roundRect(x + w * part - foot / 2, y + h + frame - 4 * dpr, foot, 14 * dpr, 5 * dpr);
    c.fill();
  }
  c.save();
  c.shadowColor = 'rgba(0,0,0,0.55)';
  c.shadowBlur = 16 * dpr;
  c.shadowOffsetY = 5 * dpr;
  const plastic = c.createLinearGradient(0, y - frame, 0, y + h + frame);
  plastic.addColorStop(0, '#43b368');
  plastic.addColorStop(0.5, '#2c8a4b');
  plastic.addColorStop(1, '#1f6d39');
  c.fillStyle = plastic;
  c.beginPath();
  c.roundRect(x - frame, y - frame, w + 2 * frame, h + 2 * frame, frame * 0.95);
  c.roundRect(x, y, w, h, corner);
  c.fill('evenodd');
  c.restore();
  c.lineWidth = 1.5 * dpr;
  c.strokeStyle = 'rgba(255,255,255,0.35)';
  c.beginPath();
  const inset = frame - 2.5 * dpr;
  c.roundRect(x - inset, y - inset, w + 2 * inset, h + 2 * inset, inset * 0.95);
  c.stroke();
  c.lineWidth = 3 * dpr;
  c.strokeStyle = 'rgba(0,0,0,0.35)';
  c.beginPath();
  c.roundRect(x, y, w, h, corner);
  c.stroke();
}

/** How long an ant is drawn, in device pixels. */
export const antLength = (at: Layout): number => ANT * at.cell;
