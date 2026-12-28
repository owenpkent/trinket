import {
  clamp,
  copyCanvas,
  createFullscreenShader,
  createRenderPair,
  createRenderTarget,
  damp,
  defineToy,
  smoothstep,
  wrap,
  type FullscreenShader,
  type ToyInstance,
} from '@sdk';
import * as passes from './passes';
import { KINDS, OPENING, begin as beginCloud, blobOf, newMaking, nextKind } from './kinds';
import type { Asked, Making } from './kinds';
import { ROUND, fitSky, newSky, skyAt } from './sky';

/*
 * A sky to sculpt. The cloud is a small texture of vapour on the graphics chip, which
 * a hand puffs up and wipes away; the picture of it, with its light, is made fresh
 * from that every frame. passes.ts has the shaders, sky.ts the hour of the day, and
 * kinds.ts the clouds that the sky makes of its own.
 */

/** Rows of the sky, and of the air that a hand moves in it. */
const ROWS = 180;
const FLOW_ROWS = 90;
/** Rounds of the pressure. Few are enough: the air only has to curl behind a hand. */
const ROUNDS = 12;

/** The fastest a hand can drag the air along, in heights a second. */
const FASTEST = 1.6;
/** From the slower of these a hand starts to drag the air with it, in heights a second. */
const GUST = [0.5, 1.6] as const;
/** Heights a second that the sky drifts for each step of Wind. */
const DRIFT = 0.015;
/** How much of a whole cloud goes back into the air in a second. */
const FADES = 1 / 170;
/** Seconds that the ring round the cursor stays after the hand stops. */
const RING_STAYS = 1.5;

/** Seconds between two clouds of the sky's own at Clouds 1. At 3 that keeps about four. */
const CLOUD_EVERY = 100;
const FIRST_CLOUD = 12;

export default defineToy({
  id: 'clouds',
  name: 'Clouds',
  blurb:
    'A sky to sculpt. Hold to puff up a cloud: high up for wisps, low for heaps, and held long enough it rains. Right-hold wipes.',
  author: 'OK Studio',
  tags: ['fluid', 'webgl', 'calm', 'drawing'],
  accent: '#8ecbff',
  surface: 'webgl',
  panel: 'dials',
  mouse: { right: 'Wipe', wheel: { label: 'Puff' } },
  controls: [
    {
      id: 'hour',
      type: 'range',
      label: 'Hour',
      min: 6,
      max: 21,
      step: 1,
      default: 18,
      unit: 'h',
      help: 'From sunrise at 6, over noon, to moonlight at 21.',
    },
    {
      id: 'wind',
      type: 'range',
      label: 'Wind',
      min: -4,
      max: 4,
      step: 1,
      default: 1,
      help: 'Which way the sky drifts, and how fast.',
    },
    {
      id: 'puff',
      type: 'range',
      label: 'Puff',
      min: 20,
      max: 120,
      step: 10,
      default: 60,
      help: 'How wide a puff is. The mouse wheel changes this too.',
    },
    {
      id: 'cover',
      type: 'range',
      label: 'Clouds',
      min: 0,
      max: 8,
      step: 1,
      default: 3,
      help: 'How many the sky makes of its own. At 0, only yours.',
    },
    {
      id: 'sky',
      type: 'select',
      label: 'Sky',
      default: 'mixed',
      options: [
        { value: 'mixed', label: 'A bit of each' },
        ...Object.entries(KINDS).map(([value, { label }]) => ({ value, label })),
      ],
      help: 'The kind of cloud the sky makes of its own. Yours go by height: wisps high up, heaps lower, mist on the hills.',
    },
    { id: 'clear', type: 'action', label: 'Clear sky' },
  ],

  setup(ctx) {
    const { gl, params, pointer, rng } = ctx;

    const shaders: FullscreenShader[] = [];
    const pass = (source: string): FullscreenShader => {
      const shader = createFullscreenShader(gl, source);
      shaders.push(shader);
      return shader;
    };
    const flow = pass(passes.FLOW);
    const diverge = pass(passes.DIVERGE);
    const pressure = pass(passes.PRESSURE);
    const project = pass(passes.PROJECT);
    const move = pass(passes.MOVE);
    const show = pass(passes.SHOW);

    const sized = (rows: number) => ({ width: Math.round(rows * ROUND), height: rows });
    const velocity = createRenderPair(gl, { ...sized(FLOW_ROWS), formats: ['rg16f'] });
    const press = createRenderPair(gl, { ...sized(FLOW_ROWS), formats: ['r16f'] });
    const divergence = createRenderTarget(gl, { ...sized(FLOW_ROWS), formats: ['r16f'] });
    // With smaller copies of itself, which say how much cloud there is round about.
    const field = createRenderPair(gl, { ...sized(ROWS), formats: ['rg16f'], mipmaps: true });
    const all = [
      velocity.from,
      velocity.to,
      press.from,
      press.to,
      divergence,
      field.from,
      field.to,
    ];
    // The sky goes round, so a read past one end has to find the other.
    for (const target of all) {
      for (const texture of target.textures) {
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      }
    }

    let time = 0;
    let fit = fitSky(ctx.width, ctx.height);
    /** The hour that shows, which follows the dial so that the sun never jumps. */
    let hour = params.num('hour');
    const sky = newSky();
    /** How far the wind has carried the sky, and how far it goes in a tick. */
    let shift = 0;
    let drifts = 0;

    /* The hand, in the sky as the wind carries it. */
    let wayX = 0;
    let wayY = 0;
    let toX = 0;
    let toY = 0;
    let stirX = 0;
    let stirY = 0;
    let stir = 0;
    /** 1 while it puffs, -1 while it wipes. */
    let hand = 0;
    let ring = 0;
    let ringX = 0;
    let ringY = 0;

    /* The sky's own clouds. */
    const making: Making[] = Array.from({ length: 6 }, newMaking);
    const blobs = new Float32Array(passes.BLOBS * 4);
    const shapes = new Float32Array(passes.BLOBS * 2);
    let asked = params.str('sky') as Asked;
    let nextCloud = FIRST_CLOUD;
    /** The way the wind leans a wisp or an anvil. Still air leans them as a west wind would. */
    const lean = (): number => (params.num('wind') < 0 ? -1 : 1);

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
      gl.uniform1f(shader.uniform('uRound'), ROUND);
      gl.uniform1f(shader.uniform('uDt'), dt);
      gl.uniform1f(shader.uniform('uTime'), time);
    };
    const tellHand = (shader: FullscreenShader): void => {
      gl.uniform4f(shader.uniform('uWay'), wayX, wayY, toX, toY);
      gl.uniform2f(shader.uniform('uHand'), hand, params.num('puff') / 1000);
    };

    const shrink = (): void => {
      gl.bindTexture(gl.TEXTURE_2D, field.from.textures[0]);
      gl.generateMipmap(gl.TEXTURE_2D);
    };
    const moveSky = (dt: number): void => {
      begin(move, field.to, dt);
      tellHand(move);
      read(move, 'uVel', 0, velocity.from.textures[0]);
      read(move, 'uField', 1, field.from.textures[0]);
      gl.uniform4fv(move.uniform('uBlobs'), blobs);
      gl.uniform2fv(move.uniform('uShapes'), shapes);
      gl.uniform1f(move.uniform('uFades'), FADES);
      move.draw();
      field.swap();
      shrink();
    };

    /** One more blob of a cloud, for the next pass over the sky. */
    const lay = (slot: number, cloud: Making, nth: number, howMuch: number): void => {
      blobOf(rng, cloud, nth, blobs, slot * 4, shapes, slot * 2);
      blobs[slot * 4 + 3] = howMuch;
    };

    const empty = (): void => {
      for (const target of [velocity.from, press.from, field.from]) {
        target.bind();
        gl.clearColor(0, 0, 0, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
      }
      shrink();
      for (const cloud of making) cloud.left = 0;
      blobs.fill(0);
    };

    /**
     * A sky that already has its clouds, since nobody opens a toy to wait for weather.
     * Unless Clouds was left at 0: then it is for the hand alone, and opens bare.
     */
    const fill = (): void => {
      empty();
      const [cloud] = making;
      const opening = OPENING[asked];
      let slot = 0;
      opening.forEach((kind, i) => {
        beginCloud(
          rng,
          cloud,
          kind,
          ((i + rng.range(0.25, 0.75)) / opening.length) * ROUND,
          lean(),
        );
        for (let nth = 0; nth < KINDS[kind].blobs; nth++) {
          lay(slot++, cloud, nth, 1);
          if (slot < passes.BLOBS) continue;
          moveSky(0);
          blobs.fill(0);
          slot = 0;
        }
      });
      moveSky(0);
      blobs.fill(0);
      cloud.left = 0;
    };
    if (params.num('cover') > 0) fill();
    else empty();

    params.onAction('clear', () => {
      empty();
      nextCloud = FIRST_CLOUD;
    });

    /**
     * What the hand does in this tick. With no button down it only shows the ring, where
     * it would puff: passing over the sky on the way to something else leaves it alone.
     */
    const takeHand = (dt: number): void => {
      const { stroke } = pointer;
      hand = !stroke.active ? 0 : stroke.primary ? 1 : stroke.secondary ? -1 : 0;
      if (stroke.active) {
        wayX = fit.x(stroke.fromX) - shift;
        wayY = fit.y(stroke.fromY);
        toX = fit.x(stroke.toX) - shift;
        toY = fit.y(stroke.toY);
      } else {
        wayX = toX;
        wayY = toY;
      }
      const long = Math.hypot(toX - wayX, toY - wayY);
      // A slow hand is shaping a cloud, and the air must leave it where it is put.
      stir = 0.5 * smoothstep(GUST[0], GUST[1], long / dt);
      const slower = Math.min(1, FASTEST / (long / dt + 1e-6)) / dt;
      stirX = (toX - wayX) * slower;
      stirY = (toY - wayY) * slower;

      if (pointer.inside) {
        ringX = fit.x(pointer.x);
        ringY = fit.y(pointer.y);
      }
      const shows = pointer.speed > 0 || pointer.notches !== 0 || hand !== 0;
      ring = shows ? RING_STAYS : Math.max(0, ring - dt);
    };

    /** A recipe that is not making anything, if there is one. */
    const idle = (): Making | undefined => making.find((one) => one.left <= 0);
    /** Set one more cloud swelling, here in the sky as the wind carries it. */
    const swell = (cloud: Making, x: number): void =>
      beginCloud(rng, cloud, nextKind(rng, asked), x, lean());

    /** The sky's own clouds swell up a blob at a time, wherever the wind has room. */
    const growClouds = (dt: number): void => {
      blobs.fill(0);
      const cover = params.num('cover');
      // At 0 the sky makes nothing, so what was still swelling stops where it is.
      if (cover <= 0) for (const cloud of making) cloud.left = 0;
      let slot = 0;
      for (const cloud of making) {
        if (cloud.left <= 0) continue;
        cloud.wait -= dt;
        if (cloud.wait > 0) continue;
        const kind = KINDS[cloud.kind];
        cloud.wait += kind.every;
        cloud.left--;
        lay(slot++, cloud, kind.blobs - 1 - cloud.left, kind.swells);
      }
      if (params.str('sky') !== asked) {
        // Whoever asks for another sky wants to see it, and not in a few minutes: two
        // of the new kind swell up in view at once. What is there already is left
        // alone, since it may be something that was made by hand.
        asked = params.str('sky') as Asked;
        if (cover > 0) {
          let first: Making | undefined;
          for (const side of [-1, 1]) {
            // With all of them busy, the one nearest done loses the least by being cut
            // short. Never the first of this pair, which has only just begun.
            const cloud: Making =
              idle() ??
              making
                .filter((one) => one !== first)
                .reduce((best, one) => (one.left < best.left ? one : best));
            swell(cloud, side * rng.range(0.12, 0.3) * fit.view[0] - shift);
            first = cloud;
          }
          nextCloud = CLOUD_EVERY / cover;
        }
      }
      if (cover <= 0) return;
      nextCloud -= dt;
      if (nextCloud > 0) return;
      nextCloud = (rng.range(0.6, 1.4) * CLOUD_EVERY) / cover;
      // The sky's own can wait for a recipe to come free.
      const cloud = idle();
      if (cloud) swell(cloud, rng.range(0, ROUND));
    };

    const update = (dt: number): void => {
      time += dt;
      hour = damp(hour, params.num('hour'), 2.2, dt);
      drifts = params.num('wind') * DRIFT * dt;
      shift = wrap(shift + drifts, ROUND);
      if (pointer.notches !== 0) {
        // Away from the hand is wider, as with every brush on this shelf.
        params.set('puff', clamp(params.num('puff') - pointer.notches * 10, 20, 120));
      }
      takeHand(dt);
      growClouds(dt);

      begin(flow, velocity.to, dt);
      tellHand(flow);
      read(flow, 'uVel', 0, velocity.from.textures[0]);
      gl.uniform3f(flow.uniform('uStir'), stirX, stirY, stir);
      flow.draw();
      velocity.swap();

      begin(diverge, divergence, dt);
      read(diverge, 'uVel', 0, velocity.from.textures[0]);
      diverge.draw();

      for (let i = 0; i < ROUNDS; i++) {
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

      moveSky(dt);
    };

    /** `ahead` is how far into the next tick the frame falls, so the drift never steps. */
    const draw = (withRing: boolean, ahead: number): void => {
      skyAt(hour, sky);
      begin(show, ctx, 0);
      read(show, 'uField', 0, field.from.textures[0]);
      gl.uniform2f(show.uniform('uView'), fit.view[0], fit.view[1]);
      gl.uniform1f(show.uniform('uShift'), shift + drifts * ahead);
      gl.uniform3fv(show.uniform('uZenith'), sky.zenith);
      gl.uniform3fv(show.uniform('uHorizon'), sky.horizon);
      gl.uniform3fv(show.uniform('uLight'), sky.light);
      gl.uniform3fv(show.uniform('uShade'), sky.shade);
      gl.uniform3fv(show.uniform('uSunLight'), sky.sunLight);
      gl.uniform2fv(show.uniform('uToLight'), sky.toLight);
      // In a wide window the sun still rises and sets where it can be seen.
      const half = Math.min(fit.view[0], 2.4) / 2;
      gl.uniform3f(show.uniform('uSun'), sky.sun[0] * half, sky.sun[1], sky.sun[2]);
      gl.uniform3f(show.uniform('uMoon'), sky.moon[0] * half, sky.moon[1], sky.moon[2]);
      gl.uniform1f(show.uniform('uNight'), sky.night);
      gl.uniform1f(show.uniform('uSlant'), params.num('wind') * 0.05);
      const shown = withRing && pointer.inside ? clamp(ring * 2, 0, 1) : 0;
      gl.uniform4f(show.uniform('uCursor'), ringX, ringY, params.num('puff') / 1000, shown);
      show.draw();
    };

    const instance: ToyInstance = {
      update,
      render: (alpha) => draw(true, alpha),
      resize(): void {
        fit = fitSky(ctx.width, ctx.height);
      },
      picture() {
        draw(false, 0);
        return copyCanvas(ctx.canvas);
      },
      dispose(): void {
        for (const shader of shaders) shader.dispose();
        for (const kept of [velocity, press, divergence, field]) kept.dispose();
      },
    };
    return instance;
  },
});
