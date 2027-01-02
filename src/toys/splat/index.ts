import {
  SAVE_CORNER,
  TOP_BAR,
  clamp,
  createFullscreenShader,
  createProgram,
  createRenderTarget,
  defineToy,
  hexToRgb,
  wrap,
} from '@sdk';
import { createSplatSound } from './sound';
import {
  FLIGHT,
  FLOOR,
  PER_UNIT,
  PITCH_COS,
  PITCH_SIN,
  SCENE_H,
  SCENE_W,
  carry,
  createSplat,
  fall,
  frame,
  makeSplat,
  onThingAt,
  smear,
  squash,
  thingMask,
  type ThrowKind,
} from './throw';
import dabVertex from './dab.vert?raw';
import dripSource from './drip.frag?raw';
import globSource from './glob.frag?raw';
import packSource from './pack.frag?raw';
import sceneSource from './scene.frag?raw';
import showSource from './show.frag?raw';
import splatSource from './splat.frag?raw';

const INKS = [
  '#ff3f5e',
  '#ff8a1f',
  '#ffd93b',
  '#3ecf6e',
  '#17bfd6',
  '#2f6df6',
  '#9b51f0',
  '#20232c',
];
const PALETTE = INKS.map(hexToRgb);

// The numbers the scene shader knows these by.
const THINGS = ['none', 'ball', 'vase', 'bust', 'blocks', 'duck'];
const WALLS = ['canvas', 'brick', 'concrete', 'planks', 'tile'];
const KINDS: ThrowKind[] = ['glob', 'balloon', 'bucket', 'spatter'];
const BALLOON = 1;
const BUCKET = 2;
const SPATTER = 3;
/** Not a throw of its own: what flies off a hand that is swung. */
const SPECK = 4;
// Shine, metal and glitter, as show.frag reads them.
const FINISHES = ['gloss', 'matte', 'metallic', 'glitter'];
const FINISH = new Float32Array([1, 0, 0, 0.06, 0, 0, 0.9, 1, 0, 0.75, 0, 1]);

// What the runs of paint know of the scene: one cell for this many pixels each way.
const CELL = 6;
const GRID_W = SCENE_W / CELL;
const GRID_H = SCENE_H / CELL;

/** Seconds of holding for the largest glob. */
const CHARGE = 1.1;

// One thing in the air: where from, where to, how long it has flown and of how long,
// radius, the way it goes and how hard, its kind, ink, finish, whether it is heard.
const SHOT = 16;
const MAX_SHOTS = 192;
// One run of paint: where it is, how far it has left and had, its width, how long
// until it starts, ink, finish, whether it is on the thing, and where its wander is.
const RUN = 12;
const MAX_RUNS = 320;
// One stroke for dab.vert: a line, its two radii, thickness and kind, ink, finish.
const DAB = 14;
const MAX_DABS = 768;

export default defineToy({
  id: 'splat',
  name: 'Splat',
  blurb: 'Throw paint at a wall, and at whatever stands in front of it.',
  author: 'OK Studio',
  tags: ['webgl', 'drawing', 'sound'],
  accent: '#ff3f5e',
  panel: 'bar',
  surface: 'webgl',
  controls: [
    {
      id: 'throw',
      type: 'select',
      label: 'Throw',
      default: 'glob',
      help: 'Click to throw it straight in. Hold for more. Flick and let go to fling it. Swing while holding and specks fly off.',
      options: [
        { value: 'glob', label: 'Glob' },
        { value: 'balloon', label: 'Balloon' },
        { value: 'bucket', label: 'Bucket' },
        { value: 'spatter', label: 'Spatter' },
      ],
    },
    {
      id: 'ink',
      type: 'color',
      label: 'Paint',
      default: INKS[0],
      help: 'Click a pot at the side, or roll the wheel.',
    },
    {
      id: 'finish',
      type: 'select',
      label: 'Finish',
      default: 'gloss',
      help: 'Each throw keeps the finish it was thrown with. Move the pointer to tip the light.',
      options: [
        { value: 'gloss', label: 'Gloss' },
        { value: 'matte', label: 'Matte' },
        { value: 'metallic', label: 'Metallic' },
        { value: 'glitter', label: 'Glitter' },
      ],
    },
    { id: 'size', type: 'range', label: 'Size', min: 1, max: 10, step: 1, default: 5 },
    {
      id: 'drips',
      type: 'range',
      label: 'Drips',
      min: 0,
      max: 10,
      step: 1,
      default: 6,
      help: 'How far the paint runs. At zero it stays where it lands.',
    },
    {
      id: 'object',
      type: 'select',
      label: 'Target',
      default: 'duck',
      help: 'What stands on the table. A new one starts with a clean wall.',
      options: [
        { value: 'ball', label: 'Ball' },
        { value: 'vase', label: 'Vase' },
        { value: 'bust', label: 'Bust' },
        { value: 'blocks', label: 'Blocks' },
        { value: 'duck', label: 'Duck' },
        { value: 'none', label: 'Nothing' },
      ],
    },
    {
      id: 'wall',
      type: 'select',
      label: 'Wall',
      default: 'brick',
      help: 'Paint runs farthest on tile. The paint already thrown stays.',
      options: [
        { value: 'canvas', label: 'Canvas' },
        { value: 'brick', label: 'Brick' },
        { value: 'concrete', label: 'Concrete' },
        { value: 'planks', label: 'Planks' },
        { value: 'tile', label: 'Tile' },
      ],
    },
    { id: 'clear', type: 'action', label: 'Fresh wall' },
    { id: 'volume', type: 'range', label: 'Volume', min: 0, max: 1, step: 0.05, default: 0.5 },
  ],
  setup(ctx) {
    const { gl, params, pointer, rng } = ctx;

    const scene = createRenderTarget(gl, {
      width: SCENE_W,
      height: SCENE_H,
      formats: ['rgba16f', 'rgba16f', 'rgba16f'],
      mipmaps: true,
    });
    // The colour with how thick it lies, and the finish it was thrown with.
    const paint = createRenderTarget(gl, {
      width: SCENE_W,
      height: SCENE_H,
      formats: ['rgba16f', 'rgba16f'],
    });
    const small = createRenderTarget(gl, {
      width: GRID_W,
      height: GRID_H,
      formats: ['rgba32f'],
      filter: 'nearest',
    });
    const sceneShader = createFullscreenShader(gl, sceneSource);
    const packShader = createFullscreenShader(gl, packSource);
    const splatShader = createFullscreenShader(gl, splatSource);
    const show = createFullscreenShader(gl, showSource);
    const dripProgram = createProgram(gl, dabVertex, dripSource);
    const globProgram = createProgram(gl, dabVertex, globSource);
    const dripAt = {
      size: gl.getUniformLocation(dripProgram, 'uSize'),
      flip: gl.getUniformLocation(dripProgram, 'uFlip'),
      matter: gl.getUniformLocation(dripProgram, 'uMatter'),
      pass: gl.getUniformLocation(dripProgram, 'uPass'),
    };
    const globAt = {
      size: gl.getUniformLocation(globProgram, 'uSize'),
      flip: gl.getUniformLocation(globProgram, 'uFlip'),
    };
    const sound = createSplatSound();

    const dabs = new Float32Array(MAX_DABS * DAB);
    let dabCount = 0;
    const dabArray = gl.createVertexArray();
    const dabBuffer = gl.createBuffer();
    gl.bindVertexArray(dabArray);
    gl.bindBuffer(gl.ARRAY_BUFFER, dabBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, dabs.byteLength, gl.DYNAMIC_DRAW);
    for (const [at, count, offset] of [
      [0, 4, 0],
      [1, 4, 4],
      [2, 3, 8],
      [3, 3, 11],
    ]) {
      gl.enableVertexAttribArray(at);
      gl.vertexAttribPointer(at, count, gl.FLOAT, false, DAB * 4, offset * 4);
      gl.vertexAttribDivisor(at, 1);
    }
    gl.bindVertexArray(null);

    /** Normal x and y, which of wall, table and thing it is, and how thirsty: four to a cell. */
    const field = new Float32Array(GRID_W * GRID_H * 4);
    const cell = (x: number, y: number): number =>
      (clamp(Math.floor(y / CELL), 0, GRID_H - 1) * GRID_W +
        clamp(Math.floor(x / CELL), 0, GRID_W - 1)) *
      4;
    /** The same question of the thing, to the pixel. */
    const mask = new Uint8Array(SCENE_W * SCENE_H);
    const onThing = (x: number, y: number): boolean => onThingAt(mask, x, y);
    const onTable = (at: number): boolean => field[at + 2] > 0.25;

    const shots = new Float32Array(MAX_SHOTS * SHOT);
    let shotCount = 0;
    const runs = new Float32Array(MAX_RUNS * RUN);
    let runCount = 0;
    const splat = createSplat();
    const view = new Float32Array(3);
    const pull = new Float32Array(2);
    const squashed = new Float32Array(3);

    const bindTexture = (unit: number, texture: WebGLTexture): void => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
    };

    let thing = '';
    let wall = '';
    const buildScene = (): void => {
      thing = params.str('object');
      wall = params.str('wall');
      scene.bind();
      sceneShader.use(SCENE_W, SCENE_H);
      gl.uniform2f(sceneShader.uniform('uSize'), SCENE_W, SCENE_H);
      gl.uniform2f(sceneShader.uniform('uPitch'), PITCH_COS, PITCH_SIN);
      gl.uniform1f(sceneShader.uniform('uPerUnit'), PER_UNIT);
      gl.uniform1f(sceneShader.uniform('uFloor'), FLOOR);
      gl.uniform1i(sceneShader.uniform('uThing'), Math.max(0, THINGS.indexOf(thing)));
      gl.uniform1i(sceneShader.uniform('uWall'), Math.max(0, WALLS.indexOf(wall)));
      sceneShader.draw();
      // Large, and wanted only here: made when the scene is, and let go.
      const matter = new Float32Array(SCENE_W * SCENE_H * 4);
      gl.readBuffer(gl.COLOR_ATTACHMENT2);
      gl.readPixels(0, 0, SCENE_W, SCENE_H, gl.RGBA, gl.FLOAT, matter);
      gl.readBuffer(gl.COLOR_ATTACHMENT0);
      thingMask(matter, mask);
      // A small window shows the scene smaller than it was drawn.
      for (let i = 0; i < scene.textures.length; i++) {
        bindTexture(0, scene.textures[i]);
        gl.generateMipmap(gl.TEXTURE_2D);
      }
      small.bind();
      packShader.use(GRID_W, GRID_H);
      bindTexture(0, scene.textures[0]);
      bindTexture(1, scene.textures[2]);
      gl.uniform1i(packShader.uniform('uNormal'), 0);
      gl.uniform1i(packShader.uniform('uMatter'), 1);
      gl.uniform2f(packShader.uniform('uSize'), GRID_W, GRID_H);
      packShader.draw();
      gl.readPixels(0, 0, GRID_W, GRID_H, gl.RGBA, gl.FLOAT, field);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    };

    const wipe = (): void => {
      paint.bind();
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      shotCount = 0;
      runCount = 0;
    };

    /** Both passes of something drawn onto the paint: its colour, then how thick it lies. */
    const onPaint = (pass: (which: number) => void): void => {
      gl.enable(gl.BLEND);
      gl.colorMask(true, true, true, false);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      pass(0);
      // A coat is less than 1 thick, so coat upon coat comes towards 1 and never passes it.
      gl.colorMask(false, false, false, true);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      pass(1);
      gl.colorMask(true, true, true, true);
      gl.disable(gl.BLEND);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    };

    const pushDab = (
      x0: number,
      y0: number,
      x1: number,
      y1: number,
      r0: number,
      r1: number,
      thick: number,
      kind: number,
      red: number,
      green: number,
      blue: number,
      finish: number,
    ): void => {
      if (dabCount >= MAX_DABS) return;
      const o = dabCount++ * DAB;
      dabs[o] = x0;
      dabs[o + 1] = y0;
      dabs[o + 2] = x1;
      dabs[o + 3] = y1;
      dabs[o + 4] = r0;
      dabs[o + 5] = r1;
      dabs[o + 6] = thick;
      dabs[o + 7] = kind;
      dabs[o + 8] = red;
      dabs[o + 9] = green;
      dabs[o + 10] = blue;
      dabs[o + 11] = FINISH[finish * 3];
      dabs[o + 12] = FINISH[finish * 3 + 1];
      dabs[o + 13] = FINISH[finish * 3 + 2];
    };

    const sendDabs = (): void => {
      gl.bindVertexArray(dabArray);
      gl.bindBuffer(gl.ARRAY_BUFFER, dabBuffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, dabs, 0, dabCount * DAB);
    };

    /** Put this tick's strokes on the paint. */
    const layDabs = (): void => {
      if (dabCount === 0) return;
      paint.bind();
      gl.viewport(0, 0, SCENE_W, SCENE_H);
      gl.useProgram(dripProgram);
      sendDabs();
      bindTexture(0, scene.textures[2]);
      gl.uniform1i(dripAt.matter, 0);
      gl.uniform2f(dripAt.size, SCENE_W, SCENE_H);
      gl.uniform1f(dripAt.flip, 1);
      const count = dabCount;
      onPaint((which) => {
        gl.uniform1i(dripAt.pass, which);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
      });
      dabCount = 0;
    };

    const laySplat = (
      x: number,
      y: number,
      r: number,
      thick: number,
      red: number,
      green: number,
      blue: number,
      finish: number,
    ): void => {
      const at = cell(x, y);
      squash(field[at], field[at + 1], squashed);
      paint.bind();
      splatShader.use(SCENE_W, SCENE_H);
      bindTexture(0, scene.textures[2]);
      gl.uniform1i(splatShader.uniform('uMatter'), 0);
      gl.uniform4fv(splatShader.uniform('uBlobs[0]'), splat.blobs);
      gl.uniform1i(splatShader.uniform('uCount'), splat.count);
      gl.uniform2f(splatShader.uniform('uCentre'), x, y);
      gl.uniform3fv(splatShader.uniform('uSquash'), squashed);
      gl.uniform1f(splatShader.uniform('uOnThing'), Number(onThing(x, y)));
      gl.uniform3f(splatShader.uniform('uInk'), red, green, blue);
      gl.uniform3f(
        splatShader.uniform('uFinish'),
        FINISH[finish * 3],
        FINISH[finish * 3 + 1],
        FINISH[finish * 3 + 2],
      );
      gl.uniform1f(splatShader.uniform('uCoat'), thick);
      gl.uniform1f(splatShader.uniform('uBevel'), clamp(r * 0.14, 3.5, 9));
      // Only the pixels it could reach: a splat is small and the wall is not.
      const reach = Math.ceil(splat.reach) + 4;
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(Math.floor(x) - reach, Math.floor(y) - reach, 2 * reach, 2 * reach);
      onPaint((which) => {
        gl.uniform1i(splatShader.uniform('uPass'), which);
        splatShader.draw();
      });
      gl.disable(gl.SCISSOR_TEST);
    };

    /** Something lands, here, going this way. */
    const land = (
      x: number,
      y: number,
      r: number,
      kind: number,
      dirX: number,
      dirY: number,
      stretch: number,
      red: number,
      green: number,
      blue: number,
      finish: number,
      loud: boolean,
    ): void => {
      if (kind === SPECK) {
        // A short streak the way it was going, fatter at the front.
        const half = 0.5 * r * (1 + 2.5 * stretch);
        pushDab(
          x - dirX * half,
          y - dirY * half,
          x + dirX * half,
          y + dirY * half,
          r * 0.55,
          r,
          0.4,
          0,
          red,
          green,
          blue,
          finish,
        );
        if (loud) sound.speck(rng.next());
        return;
      }
      makeSplat(rng, splat, KINDS[kind], r, dirX, dirY, stretch);
      laySplat(x, y, r, kind === SPATTER ? 0.42 : 0.5, red, green, blue, finish);
      if (loud) sound.hit(clamp((r - 20) / 130, 0, 1), rng.next(), kind === BALLOON);

      const at = cell(x, y);
      fall(field[at], field[at + 1], pull);
      const steep = Math.hypot(pull[0], pull[1]);
      const runny = params.num('drips') / 10;
      // Nothing runs on the flat of the table, and a spatter has no body to run from.
      if (splat.body === 0 || steep < 0.12 || runny === 0) return;
      const downX = pull[0] / steep;
      const downY = pull[1] / steep;
      const thirst = Math.max(0.3, field[at + 3]);
      const count = Math.round((splat.body / 11) * runny * (kind === BUCKET ? 1.7 : 1));
      for (let i = 0; i < count && runCount < MAX_RUNS; i++) {
        // From along the lower edge of the body, as this surface has lower.
        const across = rng.range(-0.85, 0.85);
        const below = Math.sqrt(1 - across * across) * 0.75;
        const fromX = x + splat.body * (-downY * across * 0.8 + downX * below);
        const fromY = y + splat.body * (downX * across * 0.8 + downY * below);
        const far = (rng.next() ** 2 * 520 * runny * (r / 60)) / thirst + 12;
        const width = clamp(r * rng.range(0.035, 0.075), 1.8, 7);
        const wait = rng.range(0.05, 1.7);
        const wander = rng.next() * 6.283;
        if (onThing(fromX, fromY) !== onThing(x, y)) continue;
        const o = runCount++ * RUN;
        runs[o] = fromX;
        runs[o + 1] = fromY;
        runs[o + 2] = far;
        runs[o + 3] = far;
        runs[o + 4] = width;
        runs[o + 5] = wait;
        runs[o + 6] = red;
        runs[o + 7] = green;
        runs[o + 8] = blue;
        runs[o + 9] = finish;
        runs[o + 10] = Number(onThing(x, y));
        runs[o + 11] = wander;
      }
    };

    /** Set something flying from one place in the scene to another. */
    const launch = (
      x0: number,
      y0: number,
      x1: number,
      y1: number,
      r: number,
      kind: number,
      stretch: number,
      red: number,
      green: number,
      blue: number,
      finish: number,
      loud: boolean,
      wait: number,
      flight: number,
    ): void => {
      if (shotCount >= MAX_SHOTS) return;
      const far = Math.hypot(x1 - x0, y1 - y0);
      const o = shotCount++ * SHOT;
      shots[o] = x0;
      shots[o + 1] = y0;
      shots[o + 2] = x1;
      shots[o + 3] = y1;
      shots[o + 4] = -wait;
      shots[o + 5] = flight;
      shots[o + 6] = r;
      // Thrown straight in, it has no way of its own: the shader is given any.
      shots[o + 7] = far > 1e-3 ? (x1 - x0) / far : 1;
      shots[o + 8] = far > 1e-3 ? (y1 - y0) / far : 0;
      shots[o + 9] = stretch;
      shots[o + 10] = kind;
      shots[o + 11] = red;
      shots[o + 12] = green;
      shots[o + 13] = blue;
      shots[o + 14] = finish;
      shots[o + 15] = Number(loud);
    };

    const fly = (dt: number): void => {
      for (let i = shotCount - 1; i >= 0; i--) {
        const o = i * SHOT;
        shots[o + 4] += dt;
        if (shots[o + 4] < shots[o + 5]) continue;
        land(
          shots[o + 2],
          shots[o + 3],
          shots[o + 6],
          shots[o + 10],
          shots[o + 7],
          shots[o + 8],
          shots[o + 9],
          shots[o + 11],
          shots[o + 12],
          shots[o + 13],
          shots[o + 14],
          shots[o + 15] > 0.5,
        );
        shotCount--;
        shots.copyWithin(o, shotCount * SHOT, (shotCount + 1) * SHOT);
      }
    };

    const run = (dt: number): void => {
      for (let i = runCount - 1; i >= 0; i--) {
        const o = i * RUN;
        if (runs[o + 5] > 0) {
          runs[o + 5] -= dt;
          continue;
        }
        const x = runs[o];
        const y = runs[o + 1];
        const left = runs[o + 2];
        const at = cell(x, y);
        fall(field[at], field[at + 1], pull);
        const steep = Math.hypot(pull[0], pull[1]);
        const width = runs[o + 4] * (0.55 + 0.45 * Math.min(1, left / runs[o + 3]));
        let done = left < 1.5 || steep < 0.08;
        // It ends in a bead, unless it ran off the edge of the picture.
        let bead = true;
        if (!done) {
          // Quick while there is plenty behind it, and slower as that is used up.
          const speed = clamp(left * 1.5, 8, 220) * dt;
          const wander = 0.16 * steep * Math.sin(runs[o + 11] + y * 0.045);
          const toX = x + (pull[0] + wander) * speed;
          const toY = y + pull[1] * speed;
          const next = cell(toX, toY);
          if (toX < 0 || toX >= SCENE_W || toY < 0 || toY >= SCENE_H) {
            done = true;
            bead = false;
          } else if (onThing(toX, toY) !== runs[o + 10] > 0.5 || onTable(next) !== onTable(at)) {
            // The edge of what it was on, or the foot of the wall: it goes no farther.
            done = true;
          } else {
            pushDab(
              x,
              y,
              toX,
              toY,
              width,
              width,
              0.34,
              0,
              runs[o + 6],
              runs[o + 7],
              runs[o + 8],
              runs[o + 9],
            );
            runs[o] = toX;
            runs[o + 1] = toY;
            runs[o + 2] = left - Math.hypot(toX - x, toY - y) * Math.max(0.3, field[at + 3]);
          }
        }
        if (!done) continue;
        if (bead) {
          pushDab(
            x,
            y,
            x,
            y,
            width * 1.35,
            width * 1.35,
            0.5,
            0,
            runs[o + 6],
            runs[o + 7],
            runs[o + 8],
            runs[o + 9],
          );
        }
        runCount--;
        runs.copyWithin(o, runCount * RUN, (runCount + 1) * RUN);
      }
    };

    /* The pots, and the hand. Both are in canvas pixels. */

    let potX = 0;
    let potY = 0;
    let potDown = 0;
    let potAcross = 0;
    const layout = (): void => {
      frame(ctx.width, ctx.height, view);
      const d = ctx.dpr;
      const gap = 42 * d;
      const span = (INKS.length - 1) * gap;
      const top = (TOP_BAR + 36) * d;
      potDown = potAcross = 0;
      potX = 30 * d;
      if (ctx.height - top - 24 * d >= span) {
        potY = top;
        potDown = gap;
      } else if (
        ctx.width - (SAVE_CORNER.width + 50) * d >= span &&
        ctx.height >= (TOP_BAR + 110) * d
      ) {
        // No room down the side: along the bottom, short of Save picture.
        potY = ctx.height - 30 * d;
        potAcross = gap;
      }
    };
    const potAt = (x: number, y: number): number => {
      if (potDown === 0 && potAcross === 0) return -1;
      for (let i = 0; i < INKS.length; i++) {
        if (Math.hypot(x - potX - i * potAcross, y - potY - i * potDown) <= 20 * ctx.dpr) return i;
      }
      return -1;
    };

    let holding = false;
    let charge = 0;
    let handX = 0;
    let handY = 0;
    let speedX = 0;
    let speedY = 0;
    let shed = 0;
    let tick = 1 / 60;

    const size = (): number => 20 + 8.5 * params.num('size');
    const kindNow = (): number => Math.max(0, KINDS.indexOf(params.str('throw') as ThrowKind));
    const finishNow = (): number => Math.max(0, FINISHES.indexOf(params.str('finish')));
    const sceneX = (x: number): number => (x - view[0]) / view[2];
    const sceneY = (y: number): number => (y - view[1]) / view[2];

    const hand = (dt: number): void => {
      if (pointer.notches) {
        const now = INKS.indexOf(params.str('ink'));
        const from = now < 0 && pointer.notches < 0 ? 0 : now;
        params.set('ink', INKS[wrap(from + pointer.notches, INKS.length)]);
      }
      if (pointer.pressed) {
        const pot = potAt(pointer.pressX, pointer.pressY);
        holding = pot < 0;
        if (pot >= 0) params.set('ink', INKS[pot]);
        charge = 0;
        speedX = speedY = 0;
        shed = 0;
        handX = pointer.pressX;
        handY = pointer.pressY;
      }
      if (!holding) return;

      // The hand's speed, smoothed over about four hundredths of a second
      // from the moment of the press. A hand that stops before it lets go
      // reads as still, and the paint goes straight in.
      const s = pointer.stroke;
      let nowX = 0;
      let nowY = 0;
      if (s.active && s.primary) {
        nowX = (s.toX - s.fromX) / dt;
        nowY = (s.toY - s.fromY) / dt;
        handX = s.toX;
        handY = s.toY;
      }
      const share = 1 - Math.exp(-dt / 0.04);
      speedX += (nowX - speedX) * share;
      speedY += (nowY - speedY) * share;
      charge = Math.min(CHARGE, charge + dt);

      const ink = params.rgb('ink');
      const red = ink[0];
      const green = ink[1];
      const blue = ink[2];
      const finish = finishNow();
      const x = sceneX(handX);
      const y = sceneY(handY);

      // A hand swung fast enough throws specks off the glob it holds.
      const swing = Math.hypot(nowX, nowY) / view[2];
      if (swing > 900) shed += ((swing - 900) / 1500) * 40 * dt;
      while (shed >= 1) {
        shed -= 1;
        const angle = Math.atan2(nowY, nowX) + rng.range(-0.4, 0.4);
        const far = carry(swing * rng.range(0.5, 1.15));
        launch(
          x,
          y,
          x + Math.cos(angle) * far,
          y + Math.sin(angle) * far,
          rng.range(2.2, 4.2) * (0.7 + params.num('size') / 10),
          SPECK,
          smear(swing),
          red,
          green,
          blue,
          finish,
          rng.next() < 0.3,
          0,
          FLIGHT * rng.range(0.6, 1),
        );
      }

      if (pointer.primary) return;
      holding = false;
      const speed = Math.hypot(speedX, speedY) / view[2];
      const far = carry(speed);
      const dirX = speed > 1 ? speedX / view[2] / speed : 0;
      const dirY = speed > 1 ? speedY / view[2] / speed : 0;
      const kind = kindNow();
      const r =
        size() * (1 + (0.8 * charge) / CHARGE) * (kind === BUCKET || kind === BALLOON ? 1.12 : 1);
      launch(
        x,
        y,
        x + dirX * far,
        y + dirY * far,
        r,
        kind,
        smear(speed),
        red,
        green,
        blue,
        finish,
        true,
        0,
        FLIGHT,
      );
    };

    /** A wall that is already being painted, so that there is something to see at once. */
    const begin = (): void => {
      const x = SCENE_W / 2;
      const y = SCENE_H * 0.5;
      const spots = [
        [-0.31, -0.13, 58, 0, 1, 0.2, 0.55],
        [0.3, -0.2, 50, 4, 0.8, -0.5, 0.35],
        [-0.02, 0.19, 50, 2, 0, 1, 0],
        [0.1, -0.27, 30, 6, 1, 0, 0.8],
      ];
      for (const [across, down, r, ink, dirX, dirY, stretch] of spots) {
        const [red, green, blue] = PALETTE[ink];
        const far = Math.hypot(dirX, dirY) || 1;
        land(
          x + across * SCENE_W,
          y + down * SCENE_H,
          r,
          0,
          dirX / far,
          dirY / far,
          stretch,
          red,
          green,
          blue,
          0,
          false,
        );
      }
      const thrown = [
        [0.24, 0.06, 46, 3, 0.5, 0.5],
        [-0.17, -0.27, 52, 5, 1.1, 0.3],
        [0.05, 0.1, 44, 1, 1.7, 0.1],
      ];
      for (const [across, down, r, ink, wait, stretch] of thrown) {
        const [red, green, blue] = PALETTE[ink];
        const toX = x + across * SCENE_W;
        const toY = y + down * SCENE_H;
        launch(
          toX - 120 * across,
          toY + 150,
          toX,
          toY,
          r,
          0,
          stretch,
          red,
          green,
          blue,
          0,
          false,
          wait,
          FLIGHT,
        );
      }
    };

    buildScene();
    wipe();
    layout();
    begin();
    layDabs();
    params.onAction('clear', wipe);

    const update = (dt: number): void => {
      tick = dt;
      if (params.str('object') !== thing) {
        buildScene();
        wipe();
      } else if (params.str('wall') !== wall) {
        buildScene();
      }
      sound.update(params.num('volume'));
      hand(dt);
      fly(dt);
      run(dt);
      layDabs();
    };

    const draw = (width: number, height: number, picture: boolean): void => {
      show.use(width, height);
      bindTexture(0, scene.textures[0]);
      bindTexture(1, scene.textures[1]);
      bindTexture(2, scene.textures[2]);
      bindTexture(3, paint.textures[0]);
      bindTexture(4, paint.textures[1]);
      gl.uniform1i(show.uniform('uNormal'), 0);
      gl.uniform1i(show.uniform('uBase'), 1);
      gl.uniform1i(show.uniform('uMatter'), 2);
      gl.uniform1i(show.uniform('uPaint'), 3);
      gl.uniform1i(show.uniform('uFinish'), 4);
      gl.uniform2f(show.uniform('uRes'), width, height);
      gl.uniform2f(show.uniform('uScene'), SCENE_W, SCENE_H);
      if (picture) {
        gl.uniform3f(show.uniform('uView'), 0, 0, 1);
        gl.uniform2f(show.uniform('uLamp'), 0, 0);
        gl.uniform1f(show.uniform('uFlip'), 0);
      } else {
        gl.uniform3fv(show.uniform('uView'), view);
        // The shine leans towards the pointer while it is here, and not at
        // all once it has gone: where it went to is not the toy's to know.
        const over = pointer.inside;
        gl.uniform2f(
          show.uniform('uLamp'),
          over ? clamp((2 * pointer.x) / width - 1, -1, 1) : 0,
          over ? clamp(1 - (2 * pointer.y) / height, -1, 1) : 0,
        );
        gl.uniform1f(show.uniform('uFlip'), 1);
      }
      show.draw();
    };

    /** Everything that is paint but not on the wall, over the picture. */
    const overlay = (alpha: number): void => {
      const d = ctx.dpr;
      const scale = view[2];
      dabCount = 0;

      for (let i = 0; i < shotCount; i++) {
        const o = i * SHOT;
        const t = clamp((shots[o + 4] - (1 - alpha) * tick) / shots[o + 5], 0, 1);
        if (shots[o + 4] <= 0) continue;
        const speck = shots[o + 10] === SPECK;
        const r = shots[o + 6] * scale * (speck ? 1.6 - 0.6 * t : 1.9 - 1.05 * t * t);
        // It is nearest the eye as it leaves the hand, and rises a little on its way.
        const lift = Math.sin(Math.PI * t) * shots[o + 6] * scale * 0.5;
        const x = view[0] + (shots[o] + (shots[o + 2] - shots[o]) * t) * scale;
        const y = view[1] + (shots[o + 1] + (shots[o + 3] - shots[o + 1]) * t) * scale - lift;
        const back = Math.max(0, t - 0.1);
        const tailX = view[0] + (shots[o] + (shots[o + 2] - shots[o]) * back) * scale;
        const tailY =
          view[1] +
          (shots[o + 1] + (shots[o + 3] - shots[o + 1]) * back) * scale -
          Math.sin(Math.PI * back) * shots[o + 6] * scale * 0.5;
        if (!speck) {
          // Its shadow closes on it as it comes to the wall.
          const away = (1 - t) * shots[o + 6] * scale;
          pushDab(
            x + 1.1 * away,
            y + 1.5 * away + lift,
            x + 1.1 * away,
            y + 1.5 * away + lift,
            r * 1.15,
            r * 1.15,
            0.34 * t,
            1,
            0,
            0,
            0,
            0,
          );
        }
        pushDab(
          tailX,
          tailY,
          x,
          y,
          r * 0.6,
          r,
          1,
          0,
          shots[o + 11],
          shots[o + 12],
          shots[o + 13],
          0,
        );
      }

      const ink = params.rgb('ink');
      const red = ink[0];
      const green = ink[1];
      const blue = ink[2];
      if (holding) {
        const full = charge / CHARGE;
        const r = size() * scale * (1.15 + 0.75 * full) * (1 + 0.03 * Math.sin(ctx.time * 11));
        pushDab(handX, handY, handX, handY, r, r, 1, 0, red, green, blue, 0);
      }

      if (potDown !== 0 || potAcross !== 0) {
        const picked = INKS.indexOf(params.str('ink'));
        const hover = pointer.inside && !holding ? potAt(pointer.x, pointer.y) : -1;
        for (let i = 0; i < INKS.length; i++) {
          const x = potX + i * potAcross;
          const y = potY + i * potDown;
          const r = (i === picked ? 16 : i === hover ? 15 : 13) * d;
          pushDab(
            x + 2 * d,
            y + 3 * d,
            x + 2 * d,
            y + 3 * d,
            r * 1.25,
            r * 1.25,
            0.4,
            1,
            0,
            0,
            0,
            0,
          );
          pushDab(x, y, x, y, r, r, 1, 0, PALETTE[i][0], PALETTE[i][1], PALETTE[i][2], 0);
          if (i === picked) pushDab(x, y, x, y, r + 4 * d, r + 4 * d, 0.95, 2, 1, 1, 1, 0);
        }
      }
      // The paint in the hand, before it is picked up: it says which colour is next.
      if (pointer.inside && !holding && potAt(pointer.x, pointer.y) < 0) {
        const x = pointer.x + 15 * d;
        const y = pointer.y + 19 * d;
        pushDab(x, y, x, y, 6.5 * d, 6.5 * d, 1, 0, red, green, blue, 0);
        pushDab(x, y, x, y, 7.5 * d, 7.5 * d, 0.7, 2, 1, 1, 1, 0);
      }

      if (dabCount === 0) return;
      gl.viewport(0, 0, ctx.width, ctx.height);
      gl.useProgram(globProgram);
      sendDabs();
      gl.uniform2f(globAt.size, ctx.width, ctx.height);
      gl.uniform1f(globAt.flip, -1);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, dabCount);
      gl.disable(gl.BLEND);
      dabCount = 0;
    };

    const render = (alpha: number): void => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      draw(ctx.width, ctx.height, false);
      overlay(alpha);
    };

    // The whole scene at its own size, without the pots or the hand, however
    // much of it the window shows.
    const picture = (): HTMLCanvasElement => {
      const canvas = document.createElement('canvas');
      canvas.width = SCENE_W;
      canvas.height = SCENE_H;
      const c2d = canvas.getContext('2d');
      if (!c2d) throw new Error('This browser could not make a picture of the wall.');
      const pixels = c2d.createImageData(SCENE_W, SCENE_H);
      const buffer = gl.createFramebuffer();
      const colour = gl.createRenderbuffer();
      try {
        gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
        gl.bindRenderbuffer(gl.RENDERBUFFER, colour);
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, SCENE_W, SCENE_H);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, colour);
        if (
          !buffer ||
          !colour ||
          gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE
        )
          throw new Error('The graphics chip could not fit the picture.');
        draw(SCENE_W, SCENE_H, true);
        gl.readPixels(
          0,
          0,
          SCENE_W,
          SCENE_H,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          new Uint8Array(pixels.data.buffer),
        );
        c2d.putImageData(pixels, 0, 0);
        return canvas;
      } finally {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.deleteFramebuffer(buffer);
        gl.deleteRenderbuffer(colour);
      }
    };

    const dispose = (): void => {
      for (const resource of [scene, paint, small, sceneShader, packShader, splatShader, show]) {
        resource.dispose();
      }
      gl.deleteProgram(dripProgram);
      gl.deleteProgram(globProgram);
      gl.deleteVertexArray(dabArray);
      gl.deleteBuffer(dabBuffer);
      sound.dispose();
    };

    return { update, render, resize: layout, picture, dispose };
  },
});
