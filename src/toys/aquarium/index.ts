import { TAU, clamp, defineToy, type ToyInstance } from '@sdk';
import { paintFish } from './fish';
import { drawBack, drawFront, drawMiddle, drawRay, growPlants, rimFor, type Layout } from './scene';
import { MAX_FISH, RING, RINGS, createTank } from './tank';

/** The shell's bar covers this much of the top, in CSS pixels. */
const BAR = 60;
/** The colours of a flake of food. */
const FLAKES = ['#e8563a', '#f2a23a', '#f3d86a', '#8fbf4f'];
/** Shafts of light through the water. */
const RAYS = 7;

export default defineToy({
  id: 'aquarium',
  name: 'Aquarium',
  blurb:
    'A planted tank of tropical fish. Click to feed them, right-click to tap the glass, and turn the wheel to dim the lamp.',
  author: 'OK Studio',
  tags: ['2d', 'simulation', 'calm'],
  accent: '#4cc4c2',
  surface: '2d',
  mouse: { right: 'Tap', wheel: { label: 'Lamp' } },
  tickRate: 60,
  panel: 'dials',
  controls: [
    { id: 'fish', type: 'range', label: 'Fish', min: 6, max: MAX_FISH, step: 6, default: 24 },
    {
      id: 'lamp',
      type: 'range',
      label: 'Lamp',
      min: 0,
      max: 1,
      step: 0.1,
      default: 1,
      help: 'From moonlight to full day. The wheel turns it too.',
    },
    { id: 'bubbles', type: 'toggle', label: 'Bubbles', default: true },
    {
      id: 'feed',
      type: 'action',
      label: 'Feed them',
      help: 'A few pinches of food across the top of the water.',
    },
  ],
  setup(ctx) {
    const { c2d, params, pointer, rng } = ctx;

    /** The glass, in CSS pixels: all of the window but the bar and a thin rim. */
    const glass = (): { x: number; y: number; w: number; h: number; rim: number } => {
      const rim = rimFor(ctx.cssWidth, ctx.cssHeight);
      const top = Math.min(BAR, ctx.cssHeight * 0.4);
      return {
        x: rim,
        y: top + rim,
        w: Math.max(40, ctx.cssWidth - 2 * rim),
        h: Math.max(30, ctx.cssHeight - top - 2 * rim),
        rim,
      };
    };

    const first = glass();
    const tank = createTank(first.w / first.h, rng, params.bool('bubbles'));
    tank.setFish(params.num('fish'));

    const back = document.createElement('canvas');
    const middle = document.createElement('canvas');
    const front = document.createElement('canvas');
    const ray = document.createElement('canvas');
    const backCtx = back.getContext('2d');
    const middleCtx = middle.getContext('2d');
    const frontCtx = front.getContext('2d');
    if (!backCtx || !middleCtx || !frontCtx) throw new Error('Trinket: could not draw the tank.');
    drawRay(ray);
    const at: Layout = { x: 0, y: 0, w: 1, h: 1, unit: 1, rim: 1, dpr: 1 };
    let shoal = paintFish(1);
    /** The light that comes in at the top of the water and is gone a little way down. */
    let glow: CanvasGradient | null = null;
    let plants = growPlants(c2d, at, tank);

    const layout = (): void => {
      const { dpr } = ctx;
      const pane = glass();
      tank.reshape(pane.w / pane.h);
      // A window too long or too tall for any tank leaves some rim over.
      const unit = Math.min(pane.w / tank.width, pane.h / tank.height) * dpr;
      at.dpr = dpr;
      at.unit = unit;
      at.rim = pane.rim * dpr;
      at.w = tank.width * unit;
      at.h = tank.height * unit;
      at.x = (pane.x + pane.w / 2) * dpr - at.w / 2;
      at.y = (pane.y + pane.h / 2) * dpr - at.h / 2;
      for (const canvas of [back, middle, front]) {
        canvas.width = ctx.width;
        canvas.height = ctx.height;
      }
      drawBack(backCtx, at, tank, ctx.width, ctx.height);
      drawMiddle(middleCtx, at, tank, ctx.width, ctx.height);
      drawFront(frontCtx, at, ctx.width, ctx.height);
      shoal = paintFish(unit);
      const level = at.y + tank.surface * unit;
      glow = c2d.createLinearGradient(0, level, 0, level + 7 * unit);
      glow.addColorStop(0, 'rgba(215,255,245,0.42)');
      glow.addColorStop(1, 'rgba(215,255,245,0)');
      plants = growPlants(c2d, at, tank);
    };
    layout();

    const unitX = (x: number): number => (x - at.x) / at.unit;
    const unitY = (y: number): number => (y - at.y) / at.unit;
    const inside = (x: number, y: number): boolean =>
      x >= 0 && y >= 0 && x <= tank.width && y <= tank.height;

    params.onAction('feed', () => {
      for (const part of [0.25, 0.5, 0.75]) {
        tank.pinch(tank.width * (part + rng.range(-0.08, 0.08)), tank.surface);
      }
    });

    let feeding = false;
    let touching = false;

    const hands = (): void => {
      const { stroke } = pointer;
      if (pointer.pressed) {
        const x = unitX(pointer.pressX);
        const y = unitY(pointer.pressY);
        feeding = inside(x, y);
        if (feeding) tank.pinch(x, y);
      }
      if (feeding && stroke.active && stroke.primary) {
        tank.feed(unitX(stroke.fromX), unitY(stroke.fromY), unitX(stroke.toX), unitY(stroke.toY));
      }
      if (!pointer.primary) feeding = false;

      if (stroke.active && stroke.secondary && !stroke.primary) {
        if (!touching) tank.tap(unitX(stroke.fromX), unitY(stroke.fromY));
        touching = true;
        tank.hold(unitX(stroke.fromX), unitY(stroke.fromY), unitX(stroke.toX), unitY(stroke.toY));
      }
      if (touching && !pointer.secondary) {
        touching = false;
        tank.letGo();
      }
    };

    const update = (dt: number): void => {
      if (pointer.notches !== 0) {
        const lamp = Math.round((params.num('lamp') - pointer.notches * 0.1) * 10) / 10;
        params.set('lamp', clamp(lamp, 0, 1));
      }
      hands();
      tank.setFish(params.num('fish'));
      tank.step(dt, params.bool('bubbles'), params.num('lamp'));
    };

    const drawRays = (light: number): void => {
      const { x, y, w, h } = at;
      const time = tank.time;
      for (let n = 0; n < RAYS; n++) {
        const across = (n + 0.5) / RAYS + Math.sin(time * 0.11 + n * 2.1) * 0.05;
        const wide = w * (0.07 + 0.03 * Math.sin(n * 1.7 + 1));
        const slant = w * 0.1 + Math.sin(time * 0.17 + n) * w * 0.02;
        c2d.globalAlpha = light * (0.17 + 0.1 * Math.sin(time * 0.4 + n * 1.3));
        c2d.setTransform(wide / 48, 0, slant / 128, (h * 0.95) / 128, x + w * across - wide / 2, y);
        c2d.drawImage(ray, 0, 0);
      }
      c2d.setTransform(1, 0, 0, 1, 0, 0);
      c2d.globalAlpha = 1;
    };

    /** Fish from the back of the tank to halfway, or from there to the front. */
    const drawFish = (near: boolean): void => {
      const { x, y, unit } = at;
      for (const fish of tank.byDepth) {
        if (fish.z <= 0.5 !== near) continue;
        shoal.draw(c2d, fish, x + fish.x * unit, y + fish.y * unit);
      }
      c2d.setTransform(1, 0, 0, 1, 0, 0);
      c2d.globalAlpha = 1;
    };

    const drawBubbles = (): void => {
      const { x, y, unit } = at;
      c2d.lineWidth = Math.max(1, 0.12 * unit);
      c2d.strokeStyle = 'rgba(235,255,255,0.7)';
      c2d.fillStyle = 'rgba(220,250,250,0.16)';
      c2d.beginPath();
      for (let n = 0; n < tank.bubbleCount; n++) {
        const bx = x + tank.bubbleX[n] * unit;
        const by = y + tank.bubbleY[n] * unit;
        const r = tank.bubbleR[n] * unit;
        c2d.moveTo(bx + r, by);
        c2d.arc(bx, by, r, 0, TAU);
      }
      c2d.fill();
      c2d.stroke();
    };

    const drawFood = (): void => {
      const { x, y, unit } = at;
      const long = Math.max(2, 0.62 * unit);
      for (let n = 0; n < tank.foodCount; n++) {
        const age = tank.foodAge[n];
        // A flake turns over as it sinks, and lies flat once it is down.
        const turn = tank.foodLies[n] === 1 ? 0.2 : Math.cos(age * 3 + n);
        c2d.fillStyle = FLAKES[tank.foodKind[n]];
        c2d.globalAlpha = tank.foodLies[n] === 1 ? clamp((45 - age) / 6, 0, 1) : 1;
        c2d.beginPath();
        c2d.ellipse(
          x + tank.foodX[n] * unit,
          y + tank.foodY[n] * unit,
          long,
          long * (0.25 + 0.5 * Math.abs(turn)),
          n * 1.3,
          0,
          TAU,
        );
        c2d.fill();
      }
      c2d.globalAlpha = 1;
    };

    /** The air over the water, and the light along the underside of its surface. */
    const drawSurface = (light: number): void => {
      const { x, y, w, unit } = at;
      const time = tank.time;
      const level = y + tank.surface * unit;
      const wave = (px: number): number =>
        level +
        (Math.sin(px / (unit * 5.5) + time * 1.3) +
          Math.sin(px / (unit * 2.3) - time * 1.9) * 0.5) *
          unit *
          0.22;
      const step = Math.max(4, unit * 0.9);
      if (glow) {
        c2d.fillStyle = glow;
        c2d.globalAlpha = light;
        c2d.fillRect(x, level, w, 7 * unit);
        c2d.globalAlpha = 1;
      }
      c2d.fillStyle = '#16343c';
      c2d.beginPath();
      c2d.moveTo(x, y);
      for (let px = x; px < x + w + step; px += step) c2d.lineTo(px, wave(px));
      c2d.lineTo(x + w, y);
      c2d.closePath();
      c2d.fill();
      c2d.strokeStyle = '#e6fffa';
      c2d.globalAlpha = 0.35 + 0.5 * light;
      c2d.lineWidth = Math.max(1.5, unit * 0.3);
      c2d.beginPath();
      for (let px = x; px < x + w + step; px += step) c2d.lineTo(px, wave(px));
      c2d.stroke();
      c2d.globalAlpha = 1;
    };

    const drawRings = (): void => {
      const { x, y, unit } = at;
      c2d.strokeStyle = '#f0ffff';
      for (let n = 0; n < RINGS; n++) {
        const age = tank.ringAge[n] / RING;
        if (age >= 1) continue;
        c2d.globalAlpha = 0.55 * (1 - age) ** 1.5;
        for (let k = 0; k < 2; k++) {
          const r = (1 + (age * 9 + k * 2.2) * (1 - k * 0.2)) * unit;
          c2d.lineWidth = Math.max(1, unit * 0.32 * (1 - age));
          c2d.beginPath();
          c2d.arc(x + tank.ringX[n] * unit, y + tank.ringY[n] * unit, r, 0, TAU);
          c2d.stroke();
        }
      }
      c2d.globalAlpha = 1;
    };

    const render = (): void => {
      const light = params.num('lamp');
      c2d.imageSmoothingEnabled = true;
      c2d.setTransform(1, 0, 0, 1, 0, 0);
      c2d.globalAlpha = 1;
      c2d.drawImage(back, 0, 0);
      c2d.save();
      c2d.beginPath();
      c2d.rect(at.x, at.y, at.w, at.h);
      c2d.clip();
      drawRays(light);
      plants.draw(c2d, 0, tank.time);
      drawFish(false);
      c2d.drawImage(middle, 0, 0);
      plants.draw(c2d, 1, tank.time);
      drawBubbles();
      drawFish(true);
      drawFood();
      plants.draw(c2d, 2, tank.time);
      drawSurface(light);
      drawRings();
      if (light < 1) {
        // With the lamp down the room's own light is all there is: dim and blue.
        c2d.fillStyle = '#040c26';
        c2d.globalAlpha = (1 - light) * 0.8;
        c2d.fillRect(at.x, at.y, at.w, at.h);
        c2d.globalAlpha = 1;
      }
      c2d.restore();
      c2d.drawImage(front, 0, 0);
    };

    const instance: ToyInstance = {
      update,
      render,
      // The tank is somebody's by now, with what they fed it still sinking, so
      // another window only shows the same tank in another shape.
      resize: layout,
    };
    return instance;
  },
});
