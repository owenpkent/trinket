import { TOP_BAR, clamp, damp, defineToy, type ToyInstance } from '@sdk';
import { MAX_BIRDS, createFlock, nearness, restingHand } from './flock';
import { LOOKS, SHADES, isLook, type LookId } from './looks';

/** The flock never has less than this to each side, in its own lengths. */
const ROOM = 0.95;
/** A hand that has rested this long, in seconds, lets the flock go its own way. */
const BORED = 8;

export default defineToy({
  id: 'murmuration',
  name: 'Murmuration',
  blurb:
    'Starlings over their roost. Move and they follow, click or hold to be the hawk, right-hold to call them in close.',
  author: 'OK Studio',
  tags: ['2d', 'simulation', 'calm'],
  accent: '#f0a27c',
  surface: '2d',
  tickRate: 60,
  panel: 'dials',
  controls: [
    {
      id: 'look',
      type: 'select',
      label: 'Look',
      default: 'dusk',
      options: Object.entries(LOOKS).map(([value, { label }]) => ({ value, label })),
    },
    {
      id: 'birds',
      type: 'range',
      label: 'Birds',
      min: 1000,
      max: MAX_BIRDS,
      step: 500,
      default: 4000,
    },
    {
      id: 'spread',
      type: 'range',
      label: 'Spread',
      min: 0.6,
      max: 1.6,
      step: 0.1,
      default: 1,
      unit: 'x',
      help: 'How loosely they fly. The wheel turns it too.',
    },
    {
      id: 'pace',
      type: 'range',
      label: 'Pace',
      min: 0.5,
      max: 1.5,
      step: 0.1,
      default: 1,
      unit: 'x',
    },
  ],
  setup(ctx) {
    const { c2d, params, pointer, rng } = ctx;

    /** Where the flock's 0, 0 is on the canvas, and how many pixels its 1 is. */
    let midX = 0;
    let midY = 0;
    let unit = 1;
    let halfWidth = 1;
    let halfHeight = 1;
    const measure = (): void => {
      // Under the bar, unless the window is so low that there is little else.
      const top = Math.min(TOP_BAR * ctx.dpr, ctx.height * 0.3);
      const tall = ctx.height - top;
      midX = ctx.width / 2;
      midY = top + tall / 2;
      unit = Math.max(1, Math.min(tall / 2, midX / ROOM));
      halfWidth = midX / unit;
      halfHeight = tall / 2 / unit;
    };
    measure();

    const flock = createFlock(rng, halfWidth, halfHeight);
    flock.setCount(params.num('birds'));

    const back = document.createElement('canvas');
    const front = document.createElement('canvas');
    const backCtx = back.getContext('2d');
    const frontCtx = front.getContext('2d');
    if (!backCtx || !frontCtx) throw new Error('Trinket: could not draw the sky.');
    let painted: LookId | null = null;
    const wanted = (): LookId => {
      const look = params.str('look');
      return isLook(look) ? look : 'dusk';
    };
    const paint = (look: LookId): void => {
      painted = look;
      // Setting the size also wipes them.
      for (const canvas of [back, front]) {
        canvas.width = ctx.width;
        canvas.height = ctx.height;
      }
      LOOKS[look].back(backCtx, ctx.width, ctx.height);
      LOOKS[look].front(frontCtx, ctx.width, ctx.height);
    };
    paint(wanted());

    const hand = restingHand();
    let restX = NaN;
    let restY = NaN;
    let rested = 0;
    const toX = (x: number): number => (x - midX) / unit;
    const toY = (y: number): number => (midY - y) / unit;

    const hands = (dt: number): void => {
      const { stroke } = pointer;
      const hawk = stroke.active && stroke.primary;
      const call = stroke.active && stroke.secondary && !stroke.primary;
      if (hawk) {
        hand.fromX = toX(stroke.fromX);
        hand.fromY = toY(stroke.fromY);
        hand.hawkX = toX(stroke.toX);
        hand.hawkY = toY(stroke.toY);
        hand.hawk = 1;
      } else {
        // The hawk stays a moment, so that a click is enough to scatter them.
        hand.fromX = hand.hawkX;
        hand.fromY = hand.hawkY;
        hand.hawk = damp(hand.hawk, 0, 5, dt);
      }
      if (call) {
        hand.callX = toX(stroke.toX);
        hand.callY = toY(stroke.toY);
      }
      hand.call = damp(hand.call, call ? 1 : 0, call ? 5 : 1.6, dt);

      // Only a free hand is followed. What a held one does is the stroke's to say.
      const free = pointer.inside && !pointer.down && !stroke.active;
      if (free) {
        if (pointer.x === restX && pointer.y === restY) rested += dt;
        else rested = 0;
        restX = pointer.x;
        restY = pointer.y;
        hand.x = toX(restX);
        hand.y = toY(restY);
      } else if (stroke.active) {
        rested = 0;
      }
      hand.follow = damp(hand.follow, free && rested < BORED ? 1 : 0, 1.8, dt);
    };

    const update = (dt: number): void => {
      if (pointer.notches !== 0) {
        const spread = Math.round((params.num('spread') - pointer.notches * 0.1) * 10) / 10;
        params.set('spread', clamp(spread, 0.6, 1.6));
      }
      hands(dt);
      flock.setCount(params.num('birds'));
      flock.step(dt * params.num('pace'), hand, params.num('spread'));
    };

    // Where each bird is in this frame, by shade: a list for each, linked through `after`.
    const first = new Int32Array(SHADES);
    const after = new Int32Array(MAX_BIRDS);

    const render = (alpha: number): void => {
      const look = LOOKS[wanted()];
      if (painted !== wanted()) paint(wanted());
      c2d.setTransform(1, 0, 0, 1, 0, 0);
      c2d.globalAlpha = 1;
      c2d.globalCompositeOperation = 'source-over';
      c2d.drawImage(back, 0, 0);

      const { count, x, y, z, vx, vy, vz, bank, beat } = flock;
      // Between two ticks a bird is part of the way back along its own flight.
      const behind = ((alpha - 1) / 60) * params.num('pace');
      first.fill(-1);
      for (let i = 0; i < count; i++) {
        const shade = Math.floor((bank[i] * 0.75 + (nearness(z[i]) / 1.55 - 0.5) * 0.9) * SHADES);
        const k = clamp(shade, 0, SHADES - 1);
        after[i] = first[k];
        first[k] = i;
      }

      c2d.globalCompositeOperation = look.blend;
      // In a small window a bird would be less than a pixel, and the flock a haze.
      const body = Math.max(unit * 0.0076, 2.1 * ctx.dpr);

      if (look.streak) {
        const { seconds, colour } = look.streak;
        c2d.fillStyle = colour;
        for (let k = 0; k < SHADES; k++) {
          c2d.beginPath();
          for (let i = first[k]; i >= 0; i = after[i]) {
            const near = nearness(z[i]);
            const scale = near * unit;
            const sx = midX + (x[i] + vx[i] * behind) * scale;
            const sy = midY - (y[i] + vy[i] * behind) * scale;
            const flat = Math.sqrt(vx[i] * vx[i] + vy[i] * vy[i]) + 1e-6;
            const wide = (body * near * 0.34) / flat;
            c2d.moveTo(sx - vy[i] * wide, sy - vx[i] * wide);
            c2d.lineTo(sx + vy[i] * wide, sy + vx[i] * wide);
            c2d.lineTo(sx - vx[i] * seconds * scale, sy + vy[i] * seconds * scale);
          }
          c2d.fill();
        }
      }

      for (let k = 0; k < SHADES; k++) {
        c2d.fillStyle = look.birds[k];
        c2d.beginPath();
        for (let i = first[k]; i >= 0; i = after[i]) {
          const near = nearness(z[i]);
          const sx = midX + (x[i] + vx[i] * behind) * near * unit;
          const sy = midY - (y[i] + vy[i] * behind) * near * unit;
          const across = vx[i] * vx[i] + vy[i] * vy[i];
          const flat = Math.sqrt(across) + 1e-6;
          const speed = Math.sqrt(across + vz[i] * vz[i]) + 1e-6;
          const dx = vx[i] / flat;
          const dy = -vy[i] / flat;
          // One that flies at you is short, and one that banks shows all of its wings. That
          // is what makes the dark bands that run through a flock as it turns.
          const long = body * near * (0.45 + 0.75 * (flat / speed));
          const span = body * near * (0.24 + 0.85 * bank[i]) * (0.72 + 0.28 * Math.sin(beat[i]));
          const rootX = sx - dx * long * 0.3;
          const rootY = sy - dy * long * 0.3;
          c2d.moveTo(sx + dx * long * 0.55, sy + dy * long * 0.55);
          c2d.lineTo(rootX - dy * span, rootY + dx * span);
          c2d.lineTo(sx - dx * long * 0.12, sy - dy * long * 0.12);
          c2d.lineTo(rootX + dy * span, rootY - dx * span);
        }
        c2d.fill();
      }

      c2d.globalCompositeOperation = 'source-over';
      c2d.drawImage(front, 0, 0);
    };

    const instance: ToyInstance = {
      update,
      render,
      // The same flock, wherever it had got to, in a sky of another shape.
      resize() {
        measure();
        flock.reshape(halfWidth, halfHeight);
        paint(wanted());
      },
    };
    return instance;
  },
});
