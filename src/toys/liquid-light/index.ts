import {
  clamp,
  copyCanvas,
  createFullscreenShader,
  createProgram,
  createRenderPair,
  createRenderTarget,
  damp,
  defineToy,
  type FullscreenShader,
  type ToyInstance,
} from '@sdk';
import * as passes from './passes';

/*
 * The light show of the 1960s: dyed oil and dyed water in a dish on a projector.
 * docs/LIQUID_LIGHT.md has the research.
 *
 * Everything in the dish lives on the graphics chip. A tick is a dozen passes over a
 * few textures: the flow, on a coarse grid; which liquid is where; and the dyes. The
 * toy itself only knows the hand.
 */

/** Red, green and blue light taken away, and 1 for oil or 0 for water. */
type Dye = readonly [r: number, g: number, b: number, oil: number];

const BOTTLES: Readonly<Record<string, { label: string; dye: Dye }>> = {
  orange: { label: 'Orange oil', dye: [0, 0.95, 3.2, 1] },
  red: { label: 'Red oil', dye: [0.05, 2.6, 3.4, 1] },
  violet: { label: 'Violet oil', dye: [1.0, 2.6, 0.1, 1] },
  clearOil: { label: 'Clear oil', dye: [0.02, 0.06, 0.25, 1] },
  blue: { label: 'Blue water', dye: [2.6, 0.75, 0.03, 0] },
  yellow: { label: 'Yellow water', dye: [0, 0.12, 2.6, 0] },
  pink: { label: 'Pink water', dye: [0.1, 2.4, 0.4, 0] },
  clear: { label: 'Clear water', dye: [0.12, 0.03, 0, 0] },
};
const BOTTLE_IDS = Object.keys(BOTTLES);

interface Dish {
  label: string;
  /** Larger is more, and smaller, of everything. */
  scale: number;
  /** The one it opens with, picked by eye. */
  seed: number;
  /** 1 for many round drops. */
  cells: number;
  /** 1 for pinks and greens, with a second dish shining on the same wall. */
  pink: number;
  /** 1 for a warm lamp, a little out of focus. */
  lamp: number;
  /** The share of oil it goes back to. */
  oil: number;
  /** What falls in while nobody pours. */
  drops: readonly Dye[];
}

const { orange, red, clearOil, blue, yellow, clear } = BOTTLES;
const DISHES: Readonly<Record<string, Dish>> = {
  backlit: {
    label: 'Backlit',
    scale: 1,
    seed: 3,
    cells: 0,
    pink: 0,
    lamp: 0,
    oil: 0.42,
    drops: [blue.dye, yellow.dye, clear.dye, orange.dye, red.dye, clearOil.dye],
  },
  projector: {
    label: 'Projector',
    scale: 1.5,
    seed: 8,
    cells: 1,
    pink: 0,
    lamp: 1,
    oil: 0.33,
    drops: [orange.dye, red.dye, clearOil.dye, orange.dye, yellow.dye, blue.dye],
  },
  double: {
    label: 'Two dishes',
    scale: 1.2,
    seed: 11,
    cells: 0,
    pink: 1,
    lamp: 0,
    oil: 0.42,
    drops: [
      [0.75, 0.03, 2.6, 0],
      [0.12, 2.6, 0, 0],
      [0.95, 3.2, 0, 1],
      [0.03, 0, 0.12, 0],
    ],
  },
};

/** The dish is always this shape, whatever the window is. */
const WIDE = 16 / 9;
/**
 * Rows of each grid, and rounds of the pressure. On the graphics part of a desktop
 * processor both hold 60 frames a second at 1080p, but the fine one leaves little over.
 */
const PLAIN = { dye: 540, phase: 360, flow: 96, rounds: 14 };
const FINE = { dye: 900, phase: 600, flow: 144, rounds: 24 };

/** The fastest the hand can drag the liquid along, in heights a second. */
const FASTEST = 1.6;
/** Seconds without a hand before a drop falls in, and between two of them. */
const FIRST_DROP = 4;
const DROP_EVERY = [3.5, 6.5] as const;
const DROP_LASTS = 0.7;
/** Seconds that the ring round the cursor stays after the hand stops. */
const RING_STAYS = 1.5;

/**
 * How the dish lies behind the canvas: as large as it has to be to cover it, and in the
 * middle. So a resize never touches the liquid, and what goes out of view comes back.
 */
export function fitDish(width: number, height: number) {
  /** Canvas pixels to one height of the dish. */
  const tall = Math.max(height, width / WIDE);
  return {
    tall,
    /** The share of it in view. */
    view: [width / (tall * WIDE), height / tall] as const,
    x: (x: number) => WIDE / 2 + (x - width / 2) / tall,
    /** The canvas counts down and the dish counts up. */
    y: (y: number) => 0.5 - (y - height / 2) / tall,
  };
}

export default defineToy({
  id: 'liquid-light',
  name: 'Liquid Light',
  blurb:
    'Dyed oil and water over a lamp. Hold to pour, or to stir with Stir on. Right-hold to press the glass.',
  author: 'OK Studio',
  tags: ['fluid', 'webgl', 'drawing'],
  accent: '#ff8a3d',
  surface: 'webgl',
  panel: 'dials',
  mouse: { right: 'Press', wheel: { label: 'Bottle', up: '◀', down: '▶' } },
  controls: [
    {
      id: 'dish',
      type: 'select',
      label: 'Dish',
      default: 'backlit',
      options: Object.entries(DISHES).map(([value, { label }]) => ({ value, label })),
      help: 'Each one is poured afresh.',
    },
    {
      id: 'bottle',
      type: 'select',
      label: 'Bottle',
      default: 'orange',
      options: Object.entries(BOTTLES).map(([value, { label }]) => ({ value, label })),
      help: 'What you pour. The mouse wheel changes this too.',
    },
    {
      id: 'stir',
      type: 'toggle',
      label: 'Stir',
      default: false,
      help: 'On, the left button stirs without pouring. Picking a bottle turns it off.',
    },
    {
      id: 'drop',
      type: 'range',
      label: 'Pour',
      min: 10,
      max: 80,
      step: 2,
      default: 28,
      help: 'How wide it pours.',
    },
    {
      id: 'warmth',
      type: 'range',
      label: 'Warmth',
      min: 0,
      max: 4,
      step: 0.25,
      default: 1,
      unit: 'x',
      help: 'How much the lamp moves it. At 0 it is still unless you move it.',
    },
    {
      id: 'fine',
      type: 'toggle',
      label: 'Fine detail',
      default: false,
      help: 'Thinner streaks, for a computer with a graphics card.',
    },
    { id: 'fresh', type: 'action', label: 'Fresh dish' },
  ],

  setup(ctx) {
    const { gl, params, pointer, rng } = ctx;

    /* The passes. */
    const shaders: FullscreenShader[] = [];
    const pass = (source: string): FullscreenShader => {
      const shader = createFullscreenShader(gl, source);
      shaders.push(shader);
      return shader;
    };
    const pourPhase = pass(passes.POUR_PHASE);
    const pourDyes = pass(passes.POUR_DYES);
    const shrink = pass(passes.SHRINK);
    const flow = pass(passes.FLOW);
    const diverge = pass(passes.DIVERGE);
    const pressure = pass(passes.PRESSURE);
    const project = pass(passes.PROJECT);
    const movePhase = pass(passes.MOVE_PHASE);
    const separate = pass(passes.SEPARATE);
    const moveDyes = pass(passes.MOVE_DYES);
    const movePoints = pass(passes.MOVE_POINTS);
    const show = pass(passes.SHOW);
    const points = createProgram(gl, passes.POINT_VERTEX, passes.POINT_FRAGMENT);
    const pointAt = {
      points: gl.getUniformLocation(points, 'uPoints'),
      wide: gl.getUniformLocation(points, 'uWide'),
      tall: gl.getUniformLocation(points, 'uTall'),
      view: gl.getUniformLocation(points, 'uView'),
    };
    // Points come from a texture, but there has to be a vertex array all the same.
    const nothing = gl.createVertexArray();

    /* The dish. */
    let fine = params.bool('fine');
    let grid = fine ? FINE : PLAIN;
    const sized = (rows: number) => ({ width: rows * WIDE, height: rows });
    const smallOnes = () =>
      createRenderTarget(gl, {
        ...sized(grid.flow),
        formats: ['rgba16f', 'rgba16f'],
        mipmaps: true,
      });
    const velocity = createRenderPair(gl, { ...sized(grid.flow), formats: ['rg16f'] });
    const press = createRenderPair(gl, { ...sized(grid.flow), formats: ['r16f'] });
    let divergence = createRenderTarget(gl, { ...sized(grid.flow), formats: ['r16f'] });
    let small = smallOnes();
    const phase = createRenderPair(gl, { ...sized(grid.phase), formats: ['r16f'] });
    const dyes = createRenderPair(gl, { ...sized(grid.dye), formats: ['rgba16f', 'rgba16f'] });
    /** The dyes as they were poured, to seep in where the dish has gone flat. */
    const fresh = createRenderTarget(gl, { ...sized(270), formats: ['rgba16f', 'rgba16f'] });
    const floating = createRenderPair(gl, {
      width: passes.POINTS,
      height: 1,
      formats: ['rgba32f'],
      filter: 'nearest',
    });

    let dishId = params.str('dish');
    let bottle = params.str('bottle');
    let dish = DISHES[dishId];
    let seed = dish.seed;
    let time = 0;
    let fit = fitDish(ctx.width, ctx.height);

    /* The hand, in the dish. */
    let wayX = 0;
    let wayY = 0;
    let toX = 0;
    let toY = 0;
    let stirX = 0;
    let stirY = 0;
    let stir = 0;
    let pours = 0;
    let pressX = 0;
    let pressY = 0;
    let push = 0;
    /** How far down the glass is. */
    let pressed = 0;
    let ring = 0;
    let ringX = 0;
    let ringY = 0;

    /* The toy's own drops. */
    let dropIn = FIRST_DROP;
    let dropLeft = 0;
    let dropX = 0;
    let dropY = 0;
    let dropSize = 0.02;
    let dropDye = dish.drops[0];

    const read = (shader: FullscreenShader, name: string, unit: number, from: WebGLTexture) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, from);
      gl.uniform1i(shader.uniform(name), unit);
    };
    /** Get ready for a pass over a target, or over the canvas if there is none. */
    const begin = (
      shader: FullscreenShader,
      to: { width: number; height: number; bind?: () => void },
      dt: number,
    ): void => {
      if (to.bind) to.bind();
      else gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      shader.use(to.width, to.height);
      gl.uniform2f(shader.uniform('uSize'), to.width, to.height);
      gl.uniform1f(shader.uniform('uWide'), WIDE);
      gl.uniform1f(shader.uniform('uDt'), dt);
      gl.uniform1f(shader.uniform('uTime'), time);
      gl.uniform1f(shader.uniform('uSeed'), seed);
    };
    const tellPoured = (shader: FullscreenShader): void => {
      const { dye } = BOTTLES[params.str('bottle')];
      gl.uniform4f(shader.uniform('uWay'), wayX, wayY, toX, toY);
      gl.uniform2f(shader.uniform('uPour'), pours, params.num('drop') / 1000);
      gl.uniform4f(shader.uniform('uDye'), dye[0], dye[1], dye[2], dye[3]);
      gl.uniform4f(shader.uniform('uDrop'), dropX, dropY, dropSize, dropLeft > 0 ? 1 : 0);
      gl.uniform4f(shader.uniform('uDropDye'), dropDye[0], dropDye[1], dropDye[2], dropDye[3]);
    };

    const shrinkAll = (): void => {
      begin(shrink, small, 0);
      read(shrink, 'uPhase', 0, phase.from.textures[0]);
      read(shrink, 'uWater', 1, dyes.from.textures[0]);
      read(shrink, 'uOil', 2, dyes.from.textures[1]);
      shrink.draw();
      for (const texture of small.textures) {
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.generateMipmap(gl.TEXTURE_2D);
      }
    };
    const separateOnce = (): void => {
      begin(separate, phase.to, 0);
      read(separate, 'uPhase', 0, phase.from.textures[0]);
      read(separate, 'uSmall', 1, small.textures[0]);
      gl.uniform1f(separate.uniform('uOilShare'), dish.oil);
      separate.draw();
      phase.swap();
    };
    const floatPoints = (dt: number, start: number): void => {
      begin(movePoints, floating.to, dt);
      read(movePoints, 'uVel', 0, velocity.from.textures[0]);
      read(movePoints, 'uPoints', 1, floating.from.textures[0]);
      gl.uniform1f(movePoints.uniform('uStart'), start);
      movePoints.draw();
      floating.swap();
    };

    const pour = (): void => {
      const scene = (shader: FullscreenShader): void => {
        gl.uniform1f(shader.uniform('uScale'), dish.scale);
        gl.uniform1f(shader.uniform('uCells'), dish.cells);
        gl.uniform1f(shader.uniform('uPink'), dish.pink);
      };
      begin(pourPhase, phase.from, 0);
      scene(pourPhase);
      pourPhase.draw();
      for (const to of [dyes.from, fresh]) {
        begin(pourDyes, to, 0);
        scene(pourDyes);
        pourDyes.draw();
      }
      for (const still of [velocity.from, press.from]) {
        still.bind();
        gl.clearColor(0, 0, 0, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
      }
      shrinkAll();
      // Drops too small to be round are gone before they are ever seen.
      for (let i = 0; i < 12; i++) separateOnce();
      shrinkAll();
      floatPoints(0, 1);
      pressed = 0;
      dropLeft = 0;
      dropIn = FIRST_DROP;
    };
    pour();

    params.onAction('fresh', () => {
      seed = rng.range(0, 60);
      pour();
    });

    const changeGrid = (): void => {
      fine = params.bool('fine');
      grid = fine ? FINE : PLAIN;
      const { width, height } = sized(grid.flow);
      velocity.resize(width, height);
      press.resize(width, height);
      divergence.dispose();
      divergence = createRenderTarget(gl, { width, height, formats: ['r16f'] });
      small.dispose();
      small = smallOnes();
      phase.resize(grid.phase * WIDE, grid.phase);
      dyes.resize(grid.dye * WIDE, grid.dye);
      shrinkAll();
    };

    /**
     * What the hand does in this tick. With no button down it only shows the ring, where
     * it would pour: passing over the dish on the way to something else leaves it alone.
     */
    const takeHand = (dt: number): void => {
      const { stroke } = pointer;
      pours = stroke.active && stroke.primary && !params.bool('stir') ? 1 : 0;
      const pressing = stroke.active && stroke.secondary;
      if (stroke.active) {
        wayX = fit.x(stroke.fromX);
        wayY = fit.y(stroke.fromY);
        toX = fit.x(stroke.toX);
        toY = fit.y(stroke.toY);
      } else {
        wayX = toX;
        wayY = toY;
      }
      const long = Math.hypot(toX - wayX, toY - wayY);
      // Pouring leaves its colour where it goes, so it drags less of it along.
      stir = long > 0 ? (pours ? 0.35 : 0.5) : 0;
      const slower = Math.min(1, FASTEST / (long / dt + 1e-6)) / dt;
      stirX = (toX - wayX) * slower;
      stirY = (toY - wayY) * slower;

      if (pressing) {
        pressX = toX;
        pressY = toY;
      }
      // Hardest at first, and let go of it flows back.
      push = pressing ? 0.55 * (1 - pressed) + 0.05 : -0.5 * pressed;
      pressed = damp(pressed, pressing ? 1 : 0, pressing ? 5 : 2.5, dt);
      if (!pressing && pressed < 0.002) pressed = 0;

      if (pointer.inside) {
        ringX = fit.x(pointer.x);
        ringY = fit.y(pointer.y);
      }
      const shows = pointer.speed > 0 || pointer.notches !== 0 || pours;
      ring = shows ? RING_STAYS : Math.max(0, ring - dt);
      if (stroke.active) dropIn = Math.max(dropIn, FIRST_DROP);
    };

    const letDropsFall = (dt: number): void => {
      dropLeft -= dt;
      if (params.num('warmth') === 0) return;
      dropIn -= dt;
      if (dropIn > 0) return;
      dropIn = rng.range(...DROP_EVERY);
      dropLeft = DROP_LASTS;
      dropSize = rng.range(0.012, 0.042);
      dropX = WIDE * rng.range(0.12, 0.88);
      dropY = rng.range(0.12, 0.88);
      dropDye = rng.pick(dish.drops);
    };

    const update = (dt: number): void => {
      time += dt;
      if (params.str('dish') !== dishId) {
        dishId = params.str('dish');
        dish = DISHES[dishId];
        seed = dish.seed;
        pour();
      }
      if (params.bool('fine') !== fine) changeGrid();
      if (pointer.notches !== 0) {
        const at = BOTTLE_IDS.indexOf(params.str('bottle')) + pointer.notches;
        const { length } = BOTTLE_IDS;
        params.set('bottle', BOTTLE_IDS[((at % length) + length) % length]);
      }
      if (params.str('bottle') !== bottle) {
        // Whoever picks up a bottle means to pour it.
        bottle = params.str('bottle');
        if (params.bool('stir')) params.set('stir', false);
      }
      takeHand(dt);
      letDropsFall(dt);

      shrinkAll();

      begin(flow, velocity.to, dt);
      tellPoured(flow);
      read(flow, 'uVel', 0, velocity.from.textures[0]);
      read(flow, 'uSmall', 1, small.textures[0]);
      gl.uniform1f(flow.uniform('uWarmth'), params.num('warmth'));
      gl.uniform3f(flow.uniform('uStir'), stirX, stirY, stir);
      flow.draw();
      velocity.swap();

      begin(diverge, divergence, dt);
      tellPoured(diverge);
      read(diverge, 'uVel', 0, velocity.from.textures[0]);
      gl.uniform3f(diverge.uniform('uPress'), pressX, pressY, push);
      diverge.draw();

      for (let i = 0; i < grid.rounds; i++) {
        begin(pressure, press.to, dt);
        read(pressure, 'uP', 0, press.from.textures[0]);
        read(pressure, 'uDiv', 1, divergence.textures[0]);
        pressure.draw();
        press.swap();
      }
      begin(project, velocity.to, dt);
      read(project, 'uVel', 0, velocity.from.textures[0]);
      read(project, 'uP', 1, press.from.textures[0]);
      project.draw();
      velocity.swap();

      begin(movePhase, phase.to, dt);
      tellPoured(movePhase);
      read(movePhase, 'uVel', 0, velocity.from.textures[0]);
      read(movePhase, 'uPhase', 1, phase.from.textures[0]);
      movePhase.draw();
      phase.swap();
      separateOnce();

      begin(moveDyes, dyes.to, dt);
      tellPoured(moveDyes);
      read(moveDyes, 'uVel', 0, velocity.from.textures[0]);
      read(moveDyes, 'uWater', 1, dyes.from.textures[0]);
      read(moveDyes, 'uOil', 2, dyes.from.textures[1]);
      read(moveDyes, 'uSmall', 3, small.textures[0]);
      read(moveDyes, 'uSmallOil', 4, small.textures[1]);
      read(moveDyes, 'uFreshWater', 5, fresh.textures[0]);
      read(moveDyes, 'uFreshOil', 6, fresh.textures[1]);
      moveDyes.draw();
      dyes.swap();

      floatPoints(dt, 0);
    };

    const draw = (withRing: boolean): void => {
      begin(show, ctx, 0);
      read(show, 'uPhase', 0, phase.from.textures[0]);
      read(show, 'uSmall', 1, small.textures[0]);
      read(show, 'uWater', 2, dyes.from.textures[0]);
      read(show, 'uOil', 3, dyes.from.textures[1]);
      gl.uniform2f(show.uniform('uView'), fit.view[0], fit.view[1]);
      gl.uniform1f(show.uniform('uTall'), fit.tall);
      gl.uniform1f(show.uniform('uPink'), dish.pink);
      gl.uniform1f(show.uniform('uLamp'), dish.lamp);
      gl.uniform3f(show.uniform('uPressed'), pressX, pressY, pressed);
      const { dye } = BOTTLES[params.str('bottle')];
      const shown = withRing && pointer.inside ? clamp(ring * 2, 0, 1) : 0;
      gl.uniform4f(show.uniform('uCursor'), ringX, ringY, params.num('drop') / 1000, shown);
      gl.uniform3f(show.uniform('uCursorDye'), dye[0], dye[1], dye[2]);
      show.draw();

      gl.useProgram(points);
      gl.bindVertexArray(nothing);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, floating.from.textures[0]);
      gl.uniform1i(pointAt.points, 0);
      gl.uniform1f(pointAt.wide, WIDE);
      gl.uniform1f(pointAt.tall, fit.tall);
      gl.uniform2f(pointAt.view, fit.view[0], fit.view[1]);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.drawArrays(gl.POINTS, 0, passes.POINTS);
      gl.disable(gl.BLEND);
    };

    const instance: ToyInstance = {
      update,
      render: () => draw(true),
      resize(): void {
        fit = fitDish(ctx.width, ctx.height);
      },
      picture() {
        draw(false);
        return copyCanvas(ctx.canvas);
      },
      dispose(): void {
        for (const shader of shaders) shader.dispose();
        gl.deleteProgram(points);
        gl.deleteVertexArray(nothing);
        for (const kept of [velocity, press, divergence, small, phase, dyes, fresh, floating]) {
          kept.dispose();
        }
      },
    };
    return instance;
  },
});
