import { TAU, clamp, defineToy, type ToyInstance } from '@sdk';
import {
  FOODS,
  GAITS,
  ROOM,
  antLength,
  createSandPicture,
  drawBack,
  drawFront,
  drawGaits,
  windmill,
  type Layout,
} from './art';
import { ANT, MAX_ANTS, createColony, foodRadius } from './colony';

/** The shell's bar covers this much of the top, in CSS pixels. */
const BAR = 60;
/** Cells the farm has at the most. More only makes the grains finer. */
const MOST_CELLS = 420_000;
/** The smallest a grain is, in CSS pixels. Below this it is not sand but fog. */
const GRAIN = 1.35;
/** How far a press moves before it is a drag and not a click, in CSS pixels. */
const DRAG = 5;
/** Cells an ant walks in one round of its gait. */
const STRIDE = 9;
/** Half the width of what the right button pours, in cells. */
const SPOUT = 8;
/** Seconds the frame shakes. */
const SHAKE = 0.6;

export default defineToy({
  id: 'ant-farm',
  name: 'Ant Farm',
  blurb:
    'Ants dig in sand between two panes. Drag to start a tunnel, click to drop food, right-drag to pour sand.',
  author: 'OK Studio',
  tags: ['2d', 'simulation', 'calm'],
  accent: '#58c47c',
  surface: '2d',
  tickRate: 60,
  panel: 'dials',
  controls: [
    { id: 'ants', type: 'range', label: 'Ants', min: 10, max: MAX_ANTS, step: 10, default: 40 },
    {
      id: 'speed',
      type: 'range',
      label: 'Speed',
      min: 0,
      max: 4,
      step: 0.5,
      default: 1,
      unit: 'x',
      help: 'How fast the ants walk and dig. The wheel turns it too.',
    },
    {
      id: 'sand',
      type: 'select',
      label: 'Sand',
      default: 'natural',
      options: [
        { value: 'natural', label: 'Natural' },
        { value: 'layered', label: 'Layered' },
        { value: 'white', label: 'White' },
        { value: 'volcanic', label: 'Volcanic' },
      ],
    },
    {
      id: 'digging',
      type: 'toggle',
      label: 'Digging',
      default: true,
      help: 'Off, the ants only stroll about and fetch food.',
    },
    {
      id: 'shake',
      type: 'action',
      label: 'Shake it',
      help: 'Shakes the sand flat, and the ants begin again.',
    },
  ],
  setup(ctx) {
    const { c2d, params, pointer, rng } = ctx;

    /** The space there is for the pane, in CSS pixels. */
    const space = (): { w: number; h: number; frame: number } => {
      const frame = clamp(Math.min(ctx.cssWidth, ctx.cssHeight) * 0.04, 9, 28);
      return {
        w: Math.max(60, ctx.cssWidth - 2 * frame - 20),
        h: Math.max(40, ctx.cssHeight - BAR - 2 * frame - 20),
        frame,
      };
    };

    const build = () => {
      const { w, h } = space();
      // Its shape is that of the window it was opened in, within reason.
      const aspect = clamp(w / h, 0.62, 2.1);
      const wide = Math.min(w, h * aspect);
      const high = wide / aspect;
      const cell = Math.max(GRAIN, Math.sqrt((wide * high) / MOST_CELLS));
      return createColony(
        Math.max(150, Math.round(wide / cell)),
        Math.max(110, Math.round(high / cell)),
        rng,
      );
    };

    let colony = build();
    let picture = createSandPicture(colony);
    colony.setAnts(params.num('ants'));

    const back = document.createElement('canvas');
    const front = document.createElement('canvas');
    const gaits = document.createElement('canvas');
    const backCtx = back.getContext('2d');
    const frontCtx = front.getContext('2d');
    if (!backCtx || !frontCtx) throw new Error('Trinket: could not draw the ant farm.');
    const at: Layout = { x: 0, y: 0, w: 1, h: 1, cell: 1, frame: 1, dpr: 1 };

    const layout = (): void => {
      const { dpr } = ctx;
      const { w, h, frame } = space();
      const cell = Math.min(w / colony.width, h / colony.height) * dpr;
      at.dpr = dpr;
      at.cell = cell;
      at.w = colony.width * cell;
      at.h = colony.height * cell;
      at.frame = frame * dpr;
      at.x = (ctx.width - at.w) / 2;
      at.y = BAR * dpr + at.frame + (h * dpr - at.h) / 2;
      for (const canvas of [back, front]) {
        canvas.width = ctx.width;
        canvas.height = ctx.height;
      }
      drawBack(backCtx, at, ctx.width, ctx.height);
      drawFront(frontCtx, at);
      drawGaits(gaits, antLength(at));
    };
    layout();

    let pressed = false;
    let digging = false;
    let kind = 0;
    let shaking = 0;
    let blades = 0;

    params.onAction('shake', () => {
      colony.shake();
      shaking = SHAKE;
    });

    const cellX = (x: number): number => (x - at.x) / at.cell;
    const cellY = (y: number): number => (y - at.y) / at.cell;

    const hands = (): void => {
      const { stroke } = pointer;
      if (pointer.pressed) {
        pressed = true;
        digging = false;
      }
      if (stroke.active && stroke.secondary && !stroke.primary) {
        colony.pour(
          cellX(stroke.fromX),
          cellY(stroke.fromY),
          cellX(stroke.toX),
          cellY(stroke.toY),
          SPOUT,
        );
      }
      if (!pressed) return;
      if (stroke.active && stroke.primary) {
        const { pressX, pressY } = pointer;
        const far = Math.hypot(stroke.toX - pressX, stroke.toY - pressY) > DRAG * ctx.dpr;
        if (digging || far) {
          // The first piece starts at the press, for that is where the hand did.
          const fromX = digging ? stroke.fromX : pressX;
          const fromY = digging ? stroke.fromY : pressY;
          digging = true;
          colony.carve(cellX(fromX), cellY(fromY), cellX(stroke.toX), cellY(stroke.toY));
        }
      }
      if (pointer.primary) return;
      pressed = false;
      if (digging) {
        digging = false;
        colony.carved();
        return;
      }
      const x = cellX(pointer.pressX);
      const y = cellY(pointer.pressY);
      if (x < 0 || y < 0 || x >= colony.width || y >= colony.height) return;
      colony.drop(x, y, kind);
      kind = (kind + 1) % FOODS.length;
    };

    const update = (dt: number): void => {
      if (pointer.notches !== 0) {
        params.set('speed', clamp(params.num('speed') - pointer.notches * 0.5, 0, 4));
      }
      hands();
      colony.setAnts(params.num('ants'));
      colony.step(dt, params.num('speed'), params.bool('digging'));
      shaking = Math.max(0, shaking - dt);
      blades = (blades + dt * 0.35) % TAU;
    };

    const drawMill = (): void => {
      const { x, y, r } = windmill(at);
      c2d.fillStyle = '#ece7da';
      for (let n = 0; n < 8; n++) {
        const a = blades + (n * TAU) / 8;
        const dx = Math.cos(a);
        const dy = Math.sin(a);
        const wide = r * 0.13;
        c2d.beginPath();
        c2d.moveTo(x + dx * r * 0.15 - dy * wide * 0.5, y + dy * r * 0.15 + dx * wide * 0.5);
        c2d.lineTo(x + dx * r - dy * wide, y + dy * r + dx * wide);
        c2d.lineTo(x + dx * r + dy * wide, y + dy * r - dx * wide);
        c2d.lineTo(x + dx * r * 0.15 + dy * wide * 0.5, y + dy * r * 0.15 - dx * wide * 0.5);
        c2d.fill();
      }
    };

    const dot = (x: number, y: number, r: number, colour: string): void => {
      c2d.fillStyle = colour;
      c2d.beginPath();
      c2d.arc(x, y, r, 0, TAU);
      c2d.fill();
    };

    const drawAnts = (ox: number, oy: number): void => {
      const { cell } = at;
      const length = antLength(at);
      const side = Math.ceil(length * ROOM);
      for (const ant of colony.ants) {
        const x = ox + ant.x * cell;
        const y = oy + ant.y * cell;
        const cos = Math.cos(ant.a);
        const sin = Math.sin(ant.a);
        const gait = Math.floor((ant.stride / STRIDE) * GAITS) % GAITS;
        c2d.setTransform(cos, sin, -sin, cos, x, y);
        c2d.drawImage(gaits, gait * side, 0, side, side, -side / 2, -side / 2, side, side);
        if (ant.load === 0) continue;
        const colour = ant.task === 'store' ? FOODS[ant.tone][0] : picture.css(ant.tone);
        dot(length * 0.5, 0, (ANT / 7.5) * cell, colour);
      }
      c2d.setTransform(1, 0, 0, 1, 0, 0);
    };

    const render = (): void => {
      picture.setPalette(params.str('sand'));
      picture.refresh();

      const { cell } = at;
      const sway = Math.sin(shaking * 55) * 7 * at.dpr * Math.min(1, (shaking / SHAKE) * 1.5) || 0;
      const ox = at.x + sway;
      const oy = at.y;
      c2d.imageSmoothingEnabled = true;
      c2d.drawImage(back, 0, 0);
      drawMill();
      c2d.drawImage(picture.canvas, ox, oy, at.w, at.h);

      const grain = Math.max(1, cell * 1.15);
      for (let n = 0; n < colony.looseCount; n++) {
        c2d.fillStyle = picture.css(colony.looseTone[n]);
        c2d.fillRect(ox + colony.looseX[n] * cell, oy + colony.looseY[n] * cell, grain, grain);
      }
      for (const crumb of colony.stores) {
        dot(ox + crumb.x * cell, oy + crumb.y * cell, 2.1 * cell, FOODS[crumb.kind][0]);
      }
      for (const f of colony.food) {
        const r = foodRadius(f) * cell;
        const x = ox + f.x * cell;
        const y = oy + f.y * cell;
        dot(x, y, r, FOODS[f.kind][0]);
        dot(x - r * 0.3, y - r * 0.34, r * 0.38, FOODS[f.kind][1]);
      }
      drawAnts(ox, oy);
      c2d.drawImage(front, 0, 0);
    };

    const instance: ToyInstance = {
      update,
      render,
      resize() {
        // Just opened, the window may still be finding its size. After that the
        // farm is somebody's, and is only ever shown larger or smaller.
        if (ctx.time < 0.5) {
          colony = build();
          picture = createSandPicture(colony);
          colony.setAnts(params.num('ants'));
        }
        layout();
      },
    };
    return instance;
  },
});
