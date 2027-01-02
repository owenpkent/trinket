import {
  clamp,
  createFullscreenShader,
  createProgram,
  createRenderTarget,
  damp,
  defineToy,
  fitCanvas,
  hexToRgb,
  lerp,
  TAU,
  type RenderTarget,
  type ToyInstance,
} from '@sdk';
import {
  growFlake,
  MAX_DETAIL,
  MAX_PLANES,
  MAX_SEGMENTS,
  SEGMENT_FLOATS,
  viewWeights,
  type Flake,
} from './flake';
import fragmentSource from './flake.frag?raw';
import vertexSource from './flake.vert?raw';
import glowSource from './glow.frag?raw';

/*
 * A snow crystal that lies in more dimensions than the screen has, and the
 * shadow it casts on the screen. flake.ts grows it and says why the shadow is
 * always six-sided. This file turns it by the cursor and draws it.
 *
 * Every segment is one instance of a four-cornered strip, and the graphics chip
 * works out where its ends fall for the view of the moment, so a turn costs
 * nothing here however many segments there are.
 */

/** How far the cursor is from the middle when the second plane shows as much as the first, in arms. */
const REACH = 0.5;
/** The furthest out a view is taken, however far off the cursor is. */
const FAR = 4.5;
/** How quickly the view comes round to where the cursor points. */
const FOLLOW = 5;
/** How far the view sways round a cursor at rest, so a held view is not a still one. */
const SWAY = 0.035;
/** How quickly the view lets go of where a cursor left it, when it drifts by itself again. */
const LET_GO = 0.25;

/** Radians a second it turns by itself, at a drift of 1. */
const REST_TURN = 0.045;
/** Radians a second that one notch of the wheel adds. */
const NOTCH = 0.55;
/**
 * The fastest it turns, in radians a second: a whole turn in about four seconds.
 * Six arms at this speed pass any place three times in two seconds, and a view
 * that shows the arms of two planes at once, three times in one. Faster than
 * that and thin bright lines sweeping past would start to flicker.
 */
export const MAX_TURN = 1.6;
/** How quickly a spin from the wheel runs down. */
const SETTLE = 0.7;

/** Seconds a flake takes to grow, and to melt back to nothing on a click. */
const GROW_TIME = 2.2;
const MELT_TIME = 0.4;
/** How much of it is there the moment the toy opens. */
const GROWN_AT_FIRST = 0.3;
/**
 * A press that moves further than this, in CSS pixels, is not a click. On a
 * touch screen a finger has to be down to steer at all, and steering must not
 * cost the flake that is being looked at.
 */
const SLOP = 6;

interface Look {
  label: string;
  /** One colour for each plane. */
  tints: Float32Array;
  skyNear: [number, number, number];
  skyFar: [number, number, number];
}

const look = (label: string, tints: string[], skyNear: string, skyFar: string): Look => ({
  label,
  tints: new Float32Array(tints.flatMap(hexToRgb)),
  skyNear: hexToRgb(skyNear),
  skyFar: hexToRgb(skyFar),
});

const LOOKS: Readonly<Record<string, Look>> = {
  aurora: look('Aurora', ['#bfeaff', '#57f0c0', '#a58bff', '#ff8fd2'], '#0b2038', '#02060e'),
  frost: look('Frost', ['#e4f5ff', '#8fd3ff', '#b9c4ff', '#8ff3ea'], '#0c2440', '#030912'),
  prism: look('Prism', ['#ffffff', '#ffd166', '#5ad1ff', '#ff6f91'], '#15152b', '#04040a'),
  ember: look('Ember', ['#fff0dc', '#ffb36b', '#ff7a66', '#ffe08a'], '#2a1218', '#070305'),
};
const DEFAULT_LOOK = 'aurora';

const DIMENSIONS = ['4', '6', '8'];
const DEFAULT_DIMENSIONS = '6';

export default defineToy({
  id: 'hyperflake',
  name: 'Hyperflake',
  blurb:
    'A snow crystal with more dimensions than the screen. Move to turn it through them, click to grow another, wheel to spin it.',
  author: 'owenpkent',
  tags: ['webgl', 'calm', 'pattern'],
  accent: '#7fd8ff',
  shelfShape: 'round',
  surface: 'webgl',
  tickRate: 60,
  controls: [
    {
      id: 'dimensions',
      type: 'select',
      label: 'Dimensions',
      default: DEFAULT_DIMENSIONS,
      options: DIMENSIONS.map((value) => ({ value, label: `${value}D` })),
      help: 'How many dimensions the crystal lies in. The screen shows two of them at a time, and each pair it cannot show has a colour of its own.',
    },
    {
      id: 'detail',
      type: 'range',
      label: 'Detail',
      min: 1,
      max: MAX_DETAIL,
      step: 1,
      default: 2,
    },
    {
      id: 'look',
      type: 'select',
      label: 'Colours',
      default: DEFAULT_LOOK,
      options: Object.entries(LOOKS).map(([value, { label }]) => ({ value, label })),
    },
    { id: 'glow', type: 'range', label: 'Glow', min: 0, max: 1, step: 0.05, default: 0.5 },
    {
      id: 'drift',
      type: 'range',
      label: 'Drift',
      min: 0,
      max: 2,
      step: 0.1,
      default: 1,
      unit: 'x',
      help: 'How fast it turns when left alone. At 0 it stays where the cursor left it.',
    },
    { id: 'fresh', type: 'action', label: 'New flake' },
  ],

  setup(ctx): ToyInstance {
    const { gl } = ctx;

    const program = createProgram(gl, vertexSource, fragmentSource);
    const at = (name: string): WebGLUniformLocation | null => gl.getUniformLocation(program, name);
    const uniforms = {
      view0: at('uView0'),
      view1: at('uView1'),
      res: at('uRes'),
      middle: at('uMiddle'),
      scale: at('uScale'),
      grow: at('uGrow'),
      line: at('uLine'),
      haze: at('uHaze'),
      bright: at('uBright'),
      tint: at('uTint'),
    };
    const glow = createFullscreenShader(gl, glowSource);

    const segments = new Float32Array(MAX_SEGMENTS * SEGMENT_FLOATS);
    const vao = gl.createVertexArray();
    const buffer = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, segments.byteLength, gl.DYNAMIC_DRAW);
    for (let i = 0; i < SEGMENT_FLOATS / 4; i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 4, gl.FLOAT, false, SEGMENT_FLOATS * 4, i * 16);
      // One segment for each strip, not for each corner of it.
      gl.vertexAttribDivisor(i, 1);
    }
    gl.bindVertexArray(null);

    // The light is drawn here first, with no upper limit and with smaller copies for the glow.
    let light: RenderTarget | null = null;
    const fit = { x: 0, y: 0, scale: 1 };
    const measure = (): void => {
      const { x, y, scale } = fitCanvas(ctx, 2, 2, 20, true);
      fit.x = x;
      fit.y = y;
      fit.scale = scale;
      if (light && light.width === ctx.width && light.height === ctx.height) return;
      light?.dispose();
      light = null;
      light = createRenderTarget(gl, {
        width: ctx.width,
        height: ctx.height,
        formats: ['rgba16f'],
        mipmaps: true,
      });
    };

    const planesNow = (): number => {
      const chosen = ctx.params.str('dimensions');
      // A stored value that is no longer offered falls to the usual one.
      const dimensions = DIMENSIONS.includes(chosen) ? chosen : DEFAULT_DIMENSIONS;
      return clamp(Number(dimensions) / 2, 2, MAX_PLANES);
    };
    const detailNow = (): number => clamp(Math.round(ctx.params.num('detail')), 1, MAX_DETAIL);

    let flake: Flake = { count: 0, radius: 1 };
    let planes = 0;
    let detail = 0;
    /** How much of the flake has grown, 0 to 1, now and a tick ago. */
    let grown = 0;
    let grownBefore = 0;
    let melting = false;
    /** Whether the press that is down now has moved too far to be a click. */
    let dragged = false;
    const grow = (): void => {
      planes = planesNow();
      detail = detailNow();
      flake = growFlake(segments, ctx.rng, planes, detail);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, segments, 0, flake.count * SEGMENT_FLOATS);
      grown = 0;
      grownBefore = 0;
      melting = false;
    };

    /** Where the view goes when nobody is steering: a slow path that never repeats soon. */
    const wander = { x: 0, y: 0 };
    const wanderTo = (age: number): void => {
      wander.x = 0.8 * Math.sin(0.21 * age + 0.35) + 0.45 * Math.sin(0.53 * age + 2.6);
      wander.y = 0.8 * Math.sin(0.17 * age + 0.2) + 0.45 * Math.sin(0.43 * age + 5.9);
    };

    let age = 0;
    wanderTo(age);
    /** The view, now and a tick ago: see `viewWeights`. */
    let mx = wander.x;
    let my = wander.y;
    let mxBefore = mx;
    let myBefore = my;
    /** How far from its own path the view was left by the cursor. */
    let leftX = 0;
    let leftY = 0;
    let steered = false;
    let spin = 0;
    let spinBefore = 0;
    let turn = 0;

    const view = new Float32Array(MAX_PLANES * 2);

    measure();
    grow();
    grown = GROWN_AT_FIRST;
    grownBefore = grown;
    ctx.params.onAction('fresh', () => {
      melting = true;
    });

    return {
      update(dt) {
        const p = ctx.pointer;
        const drift = ctx.params.num('drift');

        if (planesNow() !== planes || detailNow() !== detail) grow();
        if (p.pressed) dragged = false;
        const { stroke } = p;
        if (stroke.active && stroke.primary) {
          const moved = Math.hypot(stroke.toX - p.pressX, stroke.toY - p.pressY);
          if (moved > SLOP * ctx.dpr) dragged = true;
        }
        if (p.released && !dragged) melting = true;
        grownBefore = grown;
        if (melting) {
          grown -= dt / MELT_TIME;
          if (grown <= 0) grow();
        } else {
          grown = Math.min(1, grown + dt / GROW_TIME);
        }

        age += dt * drift;
        wanderTo(age);
        let toX: number;
        let toY: number;
        // A quick swipe of a finger has left the canvas by the tick that gets its
        // stroke, so a stroke steers wherever the pointer is by then.
        const held = stroke.active && stroke.primary;
        if (held || p.inside) {
          const unit = REACH * fit.scale;
          const x = held ? stroke.toX : p.x;
          const y = held ? stroke.toY : p.y;
          toX = (x - fit.x) / unit + SWAY * drift * Math.sin(0.83 * ctx.time);
          toY = (y - fit.y) / unit + SWAY * drift * Math.cos(0.61 * ctx.time);
          steered = true;
        } else {
          if (steered) {
            // Carry on from where the cursor left it, and not from where it would have been.
            leftX = mx - wander.x;
            leftY = my - wander.y;
            steered = false;
          }
          leftX = damp(leftX, 0, LET_GO * drift, dt);
          leftY = damp(leftY, 0, LET_GO * drift, dt);
          toX = wander.x + leftX;
          toY = wander.y + leftY;
        }
        const far = Math.hypot(toX, toY);
        if (far > FAR) {
          toX *= FAR / far;
          toY *= FAR / far;
        }
        mxBefore = mx;
        myBefore = my;
        mx = damp(mx, toX, FOLLOW, dt);
        my = damp(my, toY, FOLLOW, dt);

        turn = clamp(turn + p.notches * NOTCH, -MAX_TURN, MAX_TURN);
        turn = damp(turn, REST_TURN * drift, SETTLE, dt);
        spinBefore = spin;
        spin += turn * dt;
        if (Math.abs(spin) > TAU) {
          // Both, or the frame between them would turn it the long way round.
          const whole = Math.sign(spin) * TAU;
          spin -= whole;
          spinBefore -= whole;
        }
      },

      render(alpha) {
        if (!light) return;
        viewWeights(
          view,
          planes,
          lerp(mxBefore, mx, alpha),
          lerp(myBefore, my, alpha),
          lerp(spinBefore, spin, alpha),
        );
        // A crystal turned half out of view casts a smaller shadow, so come closer to it.
        let most = 0;
        for (let k = 0; k < MAX_PLANES; k++) {
          const seen = view[k * 2] * view[k * 2] + view[k * 2 + 1] * view[k * 2 + 1];
          most += seen * seen * seen;
        }
        const scale = (fit.scale * 0.9) / Math.pow(most, 1 / 6);
        // Quick at first and slower toward the tips, as ice is.
        const still = 1 - lerp(grownBefore, grown, alpha);
        const chosen = LOOKS[ctx.params.str('look')] ?? LOOKS[DEFAULT_LOOK];

        light.bind();
        gl.viewport(0, 0, ctx.width, ctx.height);
        gl.clearColor(0, 0, 0, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE);
        gl.useProgram(program);
        gl.bindVertexArray(vao);
        gl.uniform4f(uniforms.view0, view[0], view[1], view[2], view[3]);
        gl.uniform4f(uniforms.view1, view[4], view[5], view[6], view[7]);
        gl.uniform2f(uniforms.res, ctx.width, ctx.height);
        gl.uniform2f(uniforms.middle, fit.x, fit.y);
        gl.uniform1f(uniforms.scale, scale);
        gl.uniform1f(uniforms.grow, 1 - still * still);
        gl.uniform1f(uniforms.line, Math.max(0.7 * ctx.dpr, fit.scale * 0.004));
        gl.uniform1f(uniforms.haze, fit.scale * 0.006);
        gl.uniform1f(uniforms.bright, 0.95);
        gl.uniform3fv(uniforms.tint, chosen.tints);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, flake.count);
        gl.disable(gl.BLEND);

        gl.bindTexture(gl.TEXTURE_2D, light.textures[0]);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        glow.use(ctx.width, ctx.height);
        gl.uniform1i(glow.uniform('uLight'), 0);
        gl.uniform2f(glow.uniform('uRes'), ctx.width, ctx.height);
        gl.uniform2f(glow.uniform('uMiddle'), fit.x, fit.y);
        gl.uniform1f(glow.uniform('uReach'), Math.hypot(ctx.width, ctx.height) * 0.55);
        gl.uniform1f(glow.uniform('uGlow'), ctx.params.num('glow') * 0.5);
        gl.uniform3f(glow.uniform('uSkyNear'), ...chosen.skyNear);
        gl.uniform3f(glow.uniform('uSkyFar'), ...chosen.skyFar);
        glow.draw();
      },

      resize() {
        measure();
      },

      dispose() {
        light?.dispose();
        glow.dispose();
        gl.deleteBuffer(buffer);
        gl.deleteVertexArray(vao);
        gl.deleteProgram(program);
      },
    };
  },
});
