import { TAU, clamp, createRng, hexToRgb, lerp, mixRgb, rgbToHex } from '@sdk';
import { MURK } from './fish';
import type { Tank } from './tank';

/**
 * Everything in the tank that is not a fish: the water, the gravel, the stones
 * and the wood, which are painted once, and the plants, which sway and so are
 * drawn again every frame.
 */

type C = CanvasRenderingContext2D;

export interface Layout {
  /** The glass, in device pixels. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Device pixels to one of the tank's units. */
  unit: number;
  /** How wide the rim round the glass is. */
  rim: number;
  dpr: number;
}

/** The colour of the rim, and of whatever of the window the tank does not fill. */
export const RIM = '#0c1115';

/** A colour some of the way to the murk, for what is further back. */
const hazed = (colour: string, by: number): string =>
  rgbToHex(...mixRgb(hexToRgb(colour), hexToRgb(MURK), by));

// What is painted once -----------------------------------------------------------

/** The water, the far plants that are too far off to be seen moving, and the gravel. */
export function drawBack(c: C, at: Layout, tank: Tank, width: number, height: number): void {
  const { x, y, w, h, unit } = at;
  c.fillStyle = RIM;
  c.fillRect(0, 0, width, height);
  c.save();
  c.beginPath();
  c.rect(x, y, w, h);
  c.clip();

  const water = c.createLinearGradient(0, y, 0, y + h);
  water.addColorStop(0, '#86d6d0');
  water.addColorStop(0.2, '#48aeb2');
  water.addColorStop(0.55, '#237f8e');
  water.addColorStop(1, '#0f4d5c');
  c.fillStyle = water;
  c.fillRect(x, y, w, h);
  // Lit from above and in the middle, as a lamp over a tank lights it.
  const lamp = c.createRadialGradient(x + w / 2, y, 0, x + w / 2, y, Math.max(w * 0.6, h));
  lamp.addColorStop(0, 'rgba(210,255,240,0.3)');
  lamp.addColorStop(1, 'rgba(210,255,240,0)');
  c.fillStyle = lamp;
  c.fillRect(x, y, w, h);

  const rng = createRng(91);
  const px = (u: number): number => x + u * unit;
  const py = (u: number): number => y + u * unit;
  // A thicket against the back glass, and a few dim stones.
  for (let pass = 0; pass < 2; pass++) {
    c.fillStyle = pass === 0 ? 'rgba(20,92,98,0.5)' : 'rgba(26,110,104,0.45)';
    for (let n = 0; n < 46; n++) {
      const u = rng.range(0, tank.width);
      const foot = tank.bed(u) + 0.5;
      const tall = rng.range(0.25, 0.92) * (foot - tank.surface);
      const lean = rng.range(-5, 5);
      const wide = rng.range(0.7, 1.9);
      c.beginPath();
      c.moveTo(px(u - wide / 2), py(foot));
      c.quadraticCurveTo(px(u + lean * 0.2), py(foot - tall * 0.6), px(u + lean), py(foot - tall));
      c.quadraticCurveTo(
        px(u + lean * 0.4 + wide),
        py(foot - tall * 0.5),
        px(u + wide / 2),
        py(foot),
      );
      c.fill();
    }
  }
  c.fillStyle = 'rgba(16,70,80,0.55)';
  for (const [part, size] of [
    [0.4, 9],
    [0.52, 6],
    [0.78, 8],
  ]) {
    const u = part * tank.width;
    c.beginPath();
    c.ellipse(px(u), py(tank.bed(u) + 1), size * unit, size * 0.62 * unit, 0, Math.PI, TAU);
    c.fill();
  }

  // The gravel is seen edge on, against the front glass.
  c.beginPath();
  c.moveTo(x, y + h);
  for (let u = 0; u <= tank.width + 1; u += 1) c.lineTo(px(u), py(tank.bed(u)));
  c.lineTo(x + w, y + h);
  c.closePath();
  const ground = c.createLinearGradient(0, py(tank.height - 12), 0, y + h);
  ground.addColorStop(0, '#b3a078');
  ground.addColorStop(0.5, '#8c7a58');
  ground.addColorStop(1, '#5d5038');
  c.fillStyle = ground;
  c.fill();
  c.save();
  c.clip();
  const stones = ['#d9cba6', '#a9956d', '#8b7957', '#c4b28b', '#6c5e47', '#e8dfc4', '#7d7466'];
  const many = Math.round(tank.width * 34);
  for (let n = 0; n < many; n++) {
    const u = rng.range(0, tank.width);
    const top = tank.bed(u);
    // Smaller stones work their way to the top.
    const down = rng.next() ** 1.4;
    const v = top - 0.2 + down * (tank.height - top + 0.4);
    const r = (0.22 + 0.3 * down + rng.range(0, 0.22)) * unit;
    c.fillStyle = stones[rng.int(0, stones.length)];
    c.globalAlpha = rng.range(0.55, 1);
    c.beginPath();
    c.ellipse(px(u), py(v), r, r * rng.range(0.6, 0.9), rng.range(0, 3), 0, TAU);
    c.fill();
  }
  c.globalAlpha = 1;
  // And it is in its own shadow lower down.
  const deep = c.createLinearGradient(0, py(tank.height - 9), 0, y + h);
  deep.addColorStop(0, 'rgba(10,30,36,0)');
  deep.addColorStop(1, 'rgba(10,30,36,0.5)');
  c.fillStyle = deep;
  c.fillRect(x, y, w, h);
  c.restore();
  c.restore();
}

/** A stone: lit from above, mossy on top, with a crack or two. */
const boulder = (c: C, x: number, y: number, r: number, squat: number, seed: number): void => {
  const rng = createRng(seed);
  const knobs = 9;
  c.beginPath();
  for (let n = 0; n <= knobs; n++) {
    // The top half of a lumpy round, standing on the gravel.
    const a = Math.PI + (n / knobs) * Math.PI;
    const far = r * (0.86 + rng.range(0, 0.22));
    const sx = x + Math.cos(a) * far;
    const sy = y + Math.sin(a) * far * squat;
    if (n === 0) c.moveTo(sx, y + r * 0.2);
    c.lineTo(sx, sy);
  }
  c.lineTo(x + r, y + r * 0.2);
  c.closePath();
  const shade = c.createLinearGradient(x - r * 0.4, y - r * squat, x + r * 0.5, y + r * 0.2);
  shade.addColorStop(0, '#a3aaa0');
  shade.addColorStop(0.45, '#6d7672');
  shade.addColorStop(1, '#2f3a3b');
  c.lineJoin = 'round';
  c.fillStyle = shade;
  c.fill();
  c.save();
  c.clip();
  const moss = c.createLinearGradient(0, y - r * squat, 0, y - r * squat * 0.45);
  moss.addColorStop(0, 'rgba(70,130,70,0.8)');
  moss.addColorStop(1, 'rgba(70,130,70,0)');
  c.fillStyle = moss;
  c.fillRect(x - r * 1.2, y - r * squat * 1.2, r * 2.4, r * squat);
  c.strokeStyle = 'rgba(20,28,30,0.45)';
  c.lineWidth = Math.max(1, r * 0.03);
  c.beginPath();
  for (let n = 0; n < 3; n++) {
    const from = x + rng.range(-0.6, 0.6) * r;
    c.moveTo(from, y - r * squat * rng.range(0.5, 0.9));
    c.lineTo(from + rng.range(-0.3, 0.3) * r, y - r * squat * rng.range(0, 0.35));
  }
  c.stroke();
  c.restore();
};

/** How many pieces a limb of the wood is drawn in. */
const PIECES = 28;

/**
 * A limb of the wood, thick at one end and thin at the other, bent smoothly
 * through its points. It is drawn three times over, each narrower and lighter
 * and a little higher, which rounds it.
 */
const limb = (c: C, points: readonly number[], thick: number, thin: number): void => {
  const count = points.length / 2;
  const at = (n: number, axis: number): number => points[clamp(n, 0, count - 1) * 2 + axis];
  /** Catmull-Rom: a curve that goes through every point given. */
  const curve = (t: number, axis: number): number => {
    const n = Math.min(count - 2, Math.floor(t));
    const f = t - n;
    const [a, b, d, e] = [at(n - 1, axis), at(n, axis), at(n + 1, axis), at(n + 2, axis)];
    return (
      0.5 *
      (2 * b + (d - a) * f + (2 * a - 5 * b + 4 * d - e) * f * f + (3 * b - a - 3 * d + e) * f ** 3)
    );
  };
  c.lineCap = 'round';
  for (const [colour, part, lift] of [
    ['#2f2017', 1, 0],
    ['#5d412d', 0.66, -0.13],
    ['#8a6747', 0.26, -0.27],
  ] as const) {
    c.strokeStyle = colour;
    for (let n = 0; n < PIECES; n++) {
      const from = (n / PIECES) * (count - 1);
      const to = ((n + 1) / PIECES) * (count - 1);
      const wide = lerp(thick, thin, n / (PIECES - 1));
      c.lineWidth = wide * part;
      c.beginPath();
      c.moveTo(curve(from, 0), curve(from, 1) + wide * lift);
      c.lineTo(curve(to, 0), curve(to, 1) + wide * lift);
      c.stroke();
    }
  }
};

/** The stones, the wood and the air stone: what a fish can swim behind. */
export function drawMiddle(c: C, at: Layout, tank: Tank, width: number, height: number): void {
  const { x, y, unit } = at;
  c.clearRect(0, 0, width, height);
  const px = (u: number): number => x + u * unit;
  const py = (u: number): number => y + u * unit;
  const stand = (part: number): [number, number] => {
    const u = part * tank.width;
    return [px(u), py(tank.bed(u) + 0.6)];
  };

  // The wood leans out of the stones at one side, up into the open water.
  const [rootX, rootY] = stand(0.655);
  const reach = Math.min(1, (tank.height - 20) / 50);
  const grow = (points: readonly number[]): number[] =>
    points.map((v, n) => (n % 2 === 0 ? rootX + v * unit * reach : rootY + v * unit * reach));
  limb(c, grow([-17, -12, -24, -11, -31, -14, -36, -21]), 2 * unit, 0.5 * unit);
  limb(c, grow([-9, -8, -8, -15, -3, -21, -1, -30]), 2.3 * unit, 0.5 * unit);
  limb(c, grow([5, 3, -3, -4, -10, -8, -18, -12, -25, -19, -28, -29]), 4.8 * unit, 0.8 * unit);

  boulder(c, ...stand(0.7), 6.2 * unit, 0.74, 3);
  boulder(c, ...stand(0.615), 3.4 * unit, 0.7, 4);
  boulder(c, ...stand(0.2), 5 * unit, 0.66, 5);
  boulder(c, ...stand(0.255), 2.6 * unit, 0.8, 6);
  boulder(c, ...stand(0.93), 3.6 * unit, 0.7, 7);

  // The air stone, and the line that feeds it, up the corner to the pump.
  const [airX, airY] = stand(tank.stone / tank.width);
  c.strokeStyle = 'rgba(205,230,228,0.3)';
  c.lineWidth = Math.max(1, 0.28 * unit);
  c.beginPath();
  c.moveTo(airX + 1.2 * unit, airY - 0.9 * unit);
  c.bezierCurveTo(
    airX + 7 * unit,
    airY - 1.5 * unit,
    px(tank.width - 1.2),
    airY - 6 * unit,
    px(tank.width - 1.2),
    y,
  );
  c.stroke();
  const stone = c.createLinearGradient(0, airY - 1.7 * unit, 0, airY);
  stone.addColorStop(0, '#8fa6ad');
  stone.addColorStop(1, '#3f545c');
  c.fillStyle = stone;
  c.beginPath();
  c.roundRect(airX - 1.5 * unit, airY - 1.7 * unit, 3 * unit, 1.5 * unit, 0.6 * unit);
  c.fill();
}

/** The rim, and the light on the glass. */
export function drawFront(c: C, at: Layout, width: number, height: number): void {
  const { x, y, w, h, rim, dpr } = at;
  c.clearRect(0, 0, width, height);
  // Darker into the corners, where a lamp does not reach.
  const corners = c.createRadialGradient(
    x + w / 2,
    y + h * 0.42,
    Math.min(w, h) * 0.35,
    x + w / 2,
    y + h * 0.42,
    Math.hypot(w, h) * 0.6,
  );
  corners.addColorStop(0, 'rgba(4,20,28,0)');
  corners.addColorStop(1, 'rgba(4,20,28,0.55)');
  c.fillStyle = corners;
  c.fillRect(x, y, w, h);
  const shine = c.createLinearGradient(x, y, x + w, y + h);
  shine.addColorStop(0, 'rgba(255,255,255,0.1)');
  shine.addColorStop(0.16, 'rgba(255,255,255,0.02)');
  shine.addColorStop(0.5, 'rgba(255,255,255,0)');
  shine.addColorStop(0.56, 'rgba(255,255,255,0.045)');
  shine.addColorStop(0.62, 'rgba(255,255,255,0)');
  c.fillStyle = shine;
  c.fillRect(x, y, w, h);

  c.fillStyle = RIM;
  c.beginPath();
  c.rect(0, 0, width, height);
  c.roundRect(x, y, w, h, Math.min(rim, 8 * dpr));
  c.fill('evenodd');
  c.lineWidth = 1.5 * dpr;
  c.strokeStyle = 'rgba(190,230,235,0.22)';
  c.beginPath();
  c.roundRect(x, y, w, h, Math.min(rim, 8 * dpr));
  c.stroke();
}

/** A shaft of light, soft at its edges and fading as it goes down. */
export function drawRay(canvas: HTMLCanvasElement): void {
  canvas.width = 48;
  canvas.height = 128;
  const c = canvas.getContext('2d');
  if (!c) throw new Error('Trinket: could not paint the light in the tank.');
  c.clearRect(0, 0, 48, 128);
  const down = c.createLinearGradient(0, 0, 0, 128);
  down.addColorStop(0, 'rgba(235,255,240,1)');
  down.addColorStop(0.5, 'rgba(235,255,240,0.45)');
  down.addColorStop(1, 'rgba(235,255,240,0)');
  c.fillStyle = down;
  c.fillRect(0, 0, 48, 128);
  const across = c.createLinearGradient(0, 0, 48, 0);
  across.addColorStop(0, 'rgba(0,0,0,1)');
  across.addColorStop(0.5, 'rgba(0,0,0,0)');
  across.addColorStop(1, 'rgba(0,0,0,1)');
  c.globalCompositeOperation = 'destination-out';
  c.fillStyle = across;
  c.fillRect(0, 0, 48, 128);
}

// The plants -------------------------------------------------------------------

/** Points up a leaf that its shape is drawn through. */
const JOINTS = 9;

interface Leaf {
  /** Where it is rooted, in device pixels, and how long it is. */
  x: number;
  y: number;
  long: number;
  /** How far its tip leans to the side, and how wide it is at its widest. */
  lean: number;
  wide: number;
  /** 0 a ribbon that tapers, 1 a leaf with a waist, 2 a stem with leaves in pairs. */
  shape: number;
  /** How far it bows out to one side on its way up. */
  bow: number;
  /** Where it is in its sway, and how far it sways. */
  phase: number;
  sway: number;
  fill: string | CanvasGradient;
  rib: string;
}

export interface Plants {
  /** Draw one row of them: 0 at the back, 1 in the middle, 2 against the glass. */
  draw(c: C, row: number, time: number): void;
}

export function growPlants(c: C, at: Layout, tank: Tank): Plants {
  const { x, y, unit } = at;
  const rng = createRng(23);
  const rows: Leaf[][] = [[], [], []];
  const top = y + (tank.surface + 0.5) * unit;

  /** From dark at the root to light at the tip, hazed for how far back it is. */
  const greens = (root: string, tip: string, foot: number, tall: number, haze: number) => {
    const shade = c.createLinearGradient(0, foot, 0, foot - tall);
    shade.addColorStop(0, hazed(root, haze));
    shade.addColorStop(1, hazed(tip, haze));
    return shade;
  };

  const clump = (
    row: number,
    part: number,
    leaves: number,
    shape: number,
    tall: readonly [number, number],
    wide: number,
    spread: number,
    colours: readonly [root: string, tip: string, rib: string],
  ): void => {
    const haze = row === 0 ? 0.42 : row === 1 ? 0.16 : 0;
    const u = part * tank.width;
    const foot = y + (tank.bed(u) + 0.7) * unit;
    const most = Math.min(tall[1], (tank.bed(u) - tank.surface) * 0.97);
    const fill = greens(colours[0], colours[1], foot, most * unit, haze);
    for (let n = 0; n < leaves; n++) {
      // Outward from the crown: the middle leaves stand and the outer ones lean.
      const out = leaves === 1 ? 0 : (n / (leaves - 1)) * 2 - 1;
      const long = Math.min(rng.range(tall[0], tall[1]), most) * (1 - 0.25 * out * out) * unit;
      rows[row].push({
        x: x + (u + out * spread * 0.25 + rng.range(-0.3, 0.3)) * unit,
        y: foot,
        long,
        lean: (out * spread + rng.range(-0.6, 0.6)) * unit,
        wide: wide * rng.range(0.8, 1.15) * unit,
        shape,
        bow: shape === 0 ? rng.range(-0.045, 0.045) * long : 0,
        phase: rng.range(0, TAU),
        sway: rng.range(0.035, 0.06) * long,
        fill,
        rib: hazed(colours[2], haze),
      });
    }
  };

  const tape = ['#1f6b3c', '#63c06a', '#8fd98a'] as const;
  const sword = ['#16582f', '#3fa650', '#7fce7a'] as const;
  const red = ['#5d9a48', '#d65f5a', '#ee7d72'] as const;
  const crypt = ['#2a5a2c', '#6f9d3c', '#a5c468'] as const;
  const grass = ['#2f8f3d', '#9be06a', '#9be06a'] as const;
  const depth = tank.height - tank.surface;

  // At the back, tape grass as tall as the water, and a stand of red stems.
  for (const part of [0.05, 0.14, 0.46, 0.55, 0.77, 0.96]) {
    clump(0, part, 8, 0, [depth * 0.5, depth * 1.1], 1.25, 7, tape);
  }
  clump(0, 0.35, 7, 2, [depth * 0.45, depth * 0.75], 1.1, 6, red);
  // In the middle, broad sword leaves beside the stones.
  clump(1, 0.29, 11, 1, [14, 25], 4.4, 13, sword);
  clump(1, 0.82, 8, 1, [10, 18], 3.6, 10, sword);
  clump(1, 0.43, 4, 2, [depth * 0.22, depth * 0.36], 1, 4, red);
  // Against the glass, low bushes in the corners and grass between them.
  clump(2, 0.02, 7, 1, [6, 12], 3, 7, crypt);
  clump(2, 0.985, 7, 1, [6, 11], 3, 7, crypt);
  for (const part of [0.1, 0.17, 0.38, 0.44, 0.58, 0.74, 0.89]) {
    clump(2, part, 9, 0, [2.2, 4.6], 0.34, 3.4, grass);
  }

  const midX = new Float32Array(JOINTS + 1);
  const midY = new Float32Array(JOINTS + 1);
  const half = new Float32Array(JOINTS + 1);

  /** One side of a leaf, as a smooth line through its points. */
  const side = (c2: C, sign: number, up: boolean): void => {
    const first = up ? 0 : JOINTS;
    const step = up ? 1 : -1;
    for (let k = 1; k < JOINTS; k++) {
      const n = first + step * k;
      const next = n + step;
      const ax = midX[n] + sign * half[n];
      const bx = midX[next] + sign * half[next];
      c2.quadraticCurveTo(ax, midY[n], (ax + bx) / 2, (midY[n] + midY[next]) / 2);
    }
    const last = first + step * JOINTS;
    c2.lineTo(midX[last] + sign * half[last], midY[last]);
  };

  const drawLeaf = (c2: C, leaf: Leaf, time: number): void => {
    const narrow = leaf.shape === 2 ? 0.16 : 1;
    for (let k = 0; k <= JOINTS; k++) {
      const t = k / JOINTS;
      const swing = Math.sin(time * 0.9 + leaf.phase - t * 2.3) * leaf.sway * t ** 1.4;
      let px = leaf.x + leaf.lean * t * t + swing;
      let py = leaf.y - leaf.long * t * (1 - 0.1 * t);
      px += leaf.bow * Math.sin(t * 3.4);
      if (py < top) py = top;
      midX[k] = px;
      midY[k] = py;
      const shape =
        leaf.shape === 1 ? Math.sin(Math.PI * (0.1 + 0.9 * t)) ** 0.75 : 1 - 0.8 * t * t * t;
      half[k] = leaf.wide * 0.5 * shape * narrow;
    }
    c2.fillStyle = leaf.fill;
    c2.beginPath();
    c2.moveTo(midX[0] - half[0], midY[0]);
    side(c2, -1, true);
    c2.lineTo(midX[JOINTS] + half[JOINTS], midY[JOINTS]);
    side(c2, 1, false);
    c2.closePath();
    c2.fill();
    if (leaf.shape !== 2 && leaf.wide > at.unit * 0.8) {
      // The rib up the middle of it catches the light.
      c2.strokeStyle = leaf.rib;
      c2.lineWidth = Math.max(1, leaf.wide * (leaf.shape === 1 ? 0.05 : 0.16));
      c2.globalAlpha = leaf.shape === 1 ? 1 : 0.4;
      c2.beginPath();
      c2.moveTo(midX[0], midY[0]);
      for (let k = 1; k <= JOINTS; k++) c2.lineTo(midX[k], midY[k]);
      c2.stroke();
      c2.globalAlpha = 1;
    } else if (leaf.shape === 2) {
      // Leaves in pairs up the stem, redder and smaller towards its tip.
      for (let k = 2; k <= JOINTS * 2; k++) {
        // Two pairs to a joint, the second halfway to the next.
        const n = Math.min(JOINTS, (k + 1) >> 1);
        const part = k % 2 === 0 ? 0 : 0.5;
        const t = k / (JOINTS * 2);
        const long = leaf.wide * (2.5 - 1.2 * t);
        const cx = lerp(midX[n], midX[n - 1], part);
        const cy = lerp(midY[n], midY[n - 1], part);
        const slope = Math.atan2(midY[n] - midY[n - 1], midX[n] - midX[n - 1]);
        c2.fillStyle = t > 0.72 ? leaf.rib : leaf.fill;
        // Seen through one another, so that a stem of them is not one flat shape.
        c2.globalAlpha = 0.78;
        for (let hand = -1; hand <= 1; hand += 2) {
          const turn = slope + hand * (1.15 + 0.1 * Math.sin(time * 0.9 + leaf.phase + k));
          c2.beginPath();
          c2.ellipse(
            cx + Math.cos(turn) * long * 0.5,
            cy + Math.sin(turn) * long * 0.5,
            long * 0.5,
            long * 0.26,
            turn,
            0,
            TAU,
          );
          c2.fill();
        }
      }
      c2.globalAlpha = 1;
    }
  };

  return {
    draw(c2, row, time) {
      for (const leaf of rows[row]) drawLeaf(c2, leaf, time);
    },
  };
}

/** How wide the rim is for a window, in CSS pixels. */
export const rimFor = (cssWidth: number, cssHeight: number): number =>
  clamp(Math.min(cssWidth, cssHeight) * 0.016, 5, 12);
