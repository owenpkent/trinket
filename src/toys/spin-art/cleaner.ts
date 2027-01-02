import {
  clamp,
  createFullscreenShader,
  createRenderTarget,
  damp,
  TAU,
  wrap,
  type Fit,
  type RenderTarget,
  type ToyGLContext,
} from '@sdk';

// A small mop robot that lives on the bench. It surveys the worktop for
// splashes, drives round the plate to the nearest one, scrubs it away and
// parks against the rim when there is nothing left to do.
//
// Everything here is measured in plate radii from the plate's centre, with y
// down the screen. A place on the bench is a bearing and a reach: the robot
// goes round the plate, never across it.

/** The survey cuts the bench into this many patches round the plate. */
export const SECTORS = 64;
/** And into this many rings, from the rim out to where the longest drop lands. */
export const RINGS = 8;
export const NEAR = 1.05;
export const FAR = 2.45;
// Less paint than this in a patch is a speck the mop has already thinned out.
const SPECK = 0.003;
// The body's radius, and how far round its centre the mop reaches.
const BODY = 0.09;
const MOP = 0.125;
// The closest the robot's centre comes to the plate, and where it parks.
export const INSIDE = NEAR + BODY + 0.02;
const REST = 1.2;
// Plate radii a second.
const CRUISE = 1.1;
// A scrub is one small circle over a patch, wide enough to reach its corners.
const SCRUB = 0.32;
const CIRCLE = 0.05;
const SURVEY = 0.4;
const TRAIL = 16;
const TRAIL_EVERY = 0.09;
const TRAIL_LASTS = 1.5;

export interface Place {
  bearing: number;
  reach: number;
}

/** The middle of a survey patch. */
export const patch = (index: number): Place => ({
  bearing: (((index % SECTORS) + 0.5) * TAU) / SECTORS,
  reach: NEAR + ((Math.floor(index / SECTORS) + 0.5) * (FAR - NEAR)) / RINGS,
});

// No part of a patch is farther than this from its middle. A patch is wider
// round the plate than it is deep, and widest in the outermost ring.
const SPAN = Math.hypot((FAR - NEAR) / RINGS / 2, (FAR * Math.PI) / SECTORS);

/** Whether any of the patch with its middle here may be between these edges. */
export const inSight = (
  x: number,
  y: number,
  left: number,
  right: number,
  top: number,
  bottom: number,
): boolean => x + SPAN >= left && x - SPAN <= right && y + SPAN >= top && y - SPAN <= bottom;

/** The shorter way round from one bearing to another, signed. */
const round = (from: number, to: number): number => wrap(to - from + Math.PI, TAU) - Math.PI;

/** How far the robot has to drive between two places, going round the plate. */
export const driveBetween = (from: Place, to: Place): number =>
  Math.hypot(
    round(from.bearing, to.bearing) * Math.min(from.reach, to.reach),
    to.reach - from.reach,
  );

/**
 * The messy patch that is the shortest drive away, or -1 on a clean bench.
 * `mess` holds four numbers a patch, as the survey reads them back: the
 * paint's colour, then how much of the patch it covers.
 */
export function nearestMess(
  mess: ArrayLike<number>,
  from: Place,
  inView: (x: number, y: number) => boolean,
): number {
  let best = -1;
  let least = Infinity;
  for (let i = 0; i < SECTORS * RINGS; i++) {
    if (!(mess[4 * i + 3] > SPECK)) continue;
    const to = patch(i);
    if (!inView(to.reach * Math.cos(to.bearing), to.reach * Math.sin(to.bearing))) continue;
    const far = driveBetween(from, to);
    if (far < least) {
      least = far;
      best = i;
    }
  }
  return best;
}

/** One step of at most `step` radii towards a place, round the plate. */
export function driveTowards(from: Place, to: Place, step: number): Place {
  const reach = Math.max(INSIDE, to.reach);
  const arc = round(from.bearing, to.bearing) * from.reach;
  const out = reach - from.reach;
  const far = Math.hypot(arc, out);
  if (far <= step) return { bearing: wrap(to.bearing, TAU), reach };
  return {
    bearing: wrap(from.bearing + ((arc / far) * step) / from.reach, TAU),
    reach: from.reach + (out / far) * step,
  };
}

const survey = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D ground;
uniform float groundScale;
uniform float sequence;
out vec4 mess;

void main() {
  vec2 cell = floor(gl_FragCoord.xy);
  vec4 sum = vec4(0.);
  // Fresh places every time, so that a speck between two of them is found
  // by a later look.
  for (int i = 0; i < 8; i++) for (int j = 0; j < 8; j++) {
    vec3 seed = fract(vec3(cell * 8. + vec2(i, j), sequence) * vec3(.1031,.1030,.0973));
    seed += dot(seed, seed.yzx + 33.33);
    vec2 noise = fract((seed.xx + seed.yz) * seed.zy);
    float a = 6.2831853 * (cell.x + (float(i) + noise.x) / 8.) / ${SECTORS}.;
    float r = ${NEAR} + ${FAR - NEAR} * (cell.y + (float(j) + noise.y) / 8.) / ${RINGS}.;
    vec2 p = r * vec2(cos(a), sin(a));
    sum += texture(ground, .5 + vec2(p.x, -p.y) * groundScale);
  }
  mess = sum / 64.;
}`;

// Drawn over the worktop's stains with a blend that only takes paint away.
const mop = `#version 300 es
precision highp float;
uniform vec4 stroke;
uniform float reach;
out vec4 result;

void main() {
  vec2 q = gl_FragCoord.xy - stroke.xy;
  vec2 along = stroke.zw - stroke.xy;
  float t = clamp(dot(q, along) / max(dot(along, along), 1e-6), 0., 1.);
  float d = length(q - along * t);
  result = vec4(0., 0., 0., .5 * (1. - smoothstep(.72 * reach, reach, d)));
}`;

const body = `#version 300 es
precision highp float;
uniform vec2 resolution;
uniform vec3 plate;
// Where it is, which way it faces, and how far it has grown into view.
uniform vec4 robot;
uniform vec3 trail[${TRAIL}];
// The paint in the pads, and how much of it.
uniform vec4 load;
uniform float awake;
uniform float blink;
uniform float spin;
uniform bool dark;
out vec4 result;

float disc(float d, float r, float soft) {
  return 1. - smoothstep(r - soft, r + soft, d);
}

void lay(vec3 colour, float alpha) {
  result = vec4(colour * alpha, alpha) + result * (1. - alpha);
}

void main() {
  vec2 px = vec2(gl_FragCoord.x, resolution.y - gl_FragCoord.y);
  vec2 p = (px - plate.xy) / plate.z;
  result = vec4(0.);

  // The bench stays wet for a moment where the mop has been.
  float wet = 0.;
  for (int i = 0; i < ${TRAIL}; i++)
    wet = max(wet, trail[i].z * (1. - smoothstep(.55 * ${MOP}, ${MOP}, length(p - trail[i].xy))));
  wet *= smoothstep(1.056, 1.075, length(p));
  float streak = .55 + .45 * smoothstep(-.2, .5, -.6 * p.x - .8 * p.y + .35 * sin(9. * p.x + 7. * p.y));
  lay(dark ? vec3(.2,.1,.5) : vec3(.5,.7,.9), .15 * wet * streak);

  float s = ${BODY} * robot.w;
  if (s <= 0.) return;
  vec2 d = p - robot.xy;
  lay(vec3(0.), .5 * (1. - smoothstep(.7, 1.4, length(d / s - vec2(.12,.18)))));

  // Nose along +x.
  float c = cos(robot.z), sn = sin(robot.z);
  vec2 q = vec2(c * d.x + sn * d.y, -sn * d.x + c * d.y) / s;
  float e = 1. / (plate.z * s);
  // The room's light comes from the top left of the screen whichever way
  // the robot is facing.
  vec2 sun = vec2(-.6 * c - .8 * sn, .6 * sn - .8 * c);
  vec3 gloom = vec3(.2,.13,.4);

  // Two round pads under the nose, turning against one another.
  for (int k = 0; k < 2; k++) {
    float side = k == 0 ? 1. : -1.;
    vec2 m = q - vec2(.62, .43 * side);
    float l = length(m);
    float swirl = .5 + .5 * cos(3. * (atan(m.y, m.x) + side * spin) + 5. * l);
    // Under the black light a white cloth shows blue, as white paint does.
    vec3 cloth = dark
      ? mix(vec3(.24,.4,1.), .3 * load.rgb, load.a)
      : mix(vec3(.78,.83,.89), load.rgb, load.a);
    lay(cloth * (.66 + .34 * swirl), disc(l, .45, e));
  }

  float l = length(q);
  vec3 n = vec3(q / .93, sqrt(max(0., 1. - l * l / .8649)));
  float lit = clamp(dot(n, normalize(vec3(.6 * sun, .8))), 0., 1.);
  vec3 shell = vec3(.88,.91,.95) * (.34 + .74 * lit);
  // A dark bumper round the edge and a dark visor across the nose.
  shell = mix(shell, vec3(.1,.14,.2) * (.55 + .8 * lit), smoothstep(.76, .76 + 2. * e, l));
  float visor = smoothstep(.22, .22 + 2. * e, q.x) * (1. - smoothstep(.7, .7 + 2. * e, l));
  shell = mix(shell, vec3(.04,.065,.11), visor);
  // The turret at the back, with the lamp that says it is working.
  vec2 t = q - vec2(-.3, 0.);
  float tl = length(t);
  shell = mix(shell, vec3(.74,.79,.86) * (.45 + .7 * lit), disc(tl, .31, e));
  shell = mix(shell, vec3(.05,.08,.13), disc(tl, .2, e));
  if (dark) shell = shell * gloom + vec3(.008,0.,.02);
  float lamp = disc(tl, .14, e) * (.35 + .65 * awake);
  shell = mix(shell, vec3(.25,.95,1.), lamp);

  // Two eyes, which close to a line when it dozes and when it blinks.
  float lid = max(.16, mix(.3, 1., awake) * (1. - blink));
  vec2 eye = vec2((q.x - .47) / lid, abs(q.y) - .25);
  float eyes = disc(length(eye), .125, e / lid);
  shell = mix(shell, vec3(.45,1.,1.), eyes);
  lay(shell, disc(l, .93, e));

  // The lights spill a little, and more with the room lights off.
  float glow = exp(-14. * dot(q - vec2(.5,0.), q - vec2(.5,0.))) * (.5 + .5 * awake);
  glow += .6 * exp(-30. * tl * tl) * awake;
  result.rgb += (dark ? .5 : .16) * glow * vec3(.2,.85,1.);
}`;

export function createCleaner(ctx: ToyGLContext, ground: RenderTarget, groundScale: number) {
  const { gl } = ctx;
  const seen = createRenderTarget(gl, {
    width: SECTORS,
    height: RINGS,
    formats: ['rgba16f'],
    filter: 'nearest',
  });
  const look = createFullscreenShader(gl, survey);
  const wipe = createFullscreenShader(gl, mop);
  const show = createFullscreenShader(gl, body);
  const patches = SECTORS * RINGS;
  // What the last survey found, and the survey that is still on its way
  // back from the graphics chip. It is read without holding the frame up.
  const mess = new Float32Array(4 * patches);
  const arriving = new Float32Array(4 * patches);
  const shelf = gl.createBuffer();
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, shelf);
  gl.bufferData(gl.PIXEL_PACK_BUFFER, arriving.byteLength, gl.STREAM_READ);
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
  let waiting: WebGLSync | null = null;
  // The tick a patch was last scrubbed, and the tick the survey on its way
  // was taken: an older look must not bring a scrubbed patch back.
  const scrubbed = new Int32Array(patches);
  let tick = 1;
  let looked = 0;
  let sequence = 0;
  let sinceLook = SURVEY;

  // The edges of the canvas, as the robot measures the bench.
  let left = -FAR;
  let right = FAR;
  let top = -FAR;
  let bottom = FAR;
  let plateX = 0;
  let plateY = 0;
  let plateR = 1;
  // Where the bar across the top of the window ends. Splashes show through
  // it, so the robot cleans under it, but it does not park there.
  let clear = -FAR;
  /** Whether any of the patch round this place may be on the canvas. */
  const onCanvas = (x: number, y: number): boolean => inSight(x, y, left, right, top, bottom);
  /** Whether the whole robot can be seen here. */
  const inView = (x: number, y: number): boolean =>
    x - BODY >= left && x + BODY <= right && y - BODY >= clear && y + BODY <= bottom;
  const home = (): Place => {
    // Park in the first of these corners that the canvas has room for.
    for (const bearing of [0.5, Math.PI / 2, -Math.PI / 2, Math.PI - 0.5, 0, Math.PI]) {
      if (inView(REST * Math.cos(bearing), REST * Math.sin(bearing)))
        return { bearing: wrap(bearing, TAU), reach: REST };
    }
    return { bearing: 0.5, reach: REST };
  };

  let at: Place = home();
  let placed = false;
  let heading = at.bearing + Math.PI / 2;
  let x = at.reach * Math.cos(at.bearing);
  let y = at.reach * Math.sin(at.bearing);
  let beforeX = x;
  let beforeY = y;
  let shown = 0;
  let goal = -1;
  let scrubbing = 0;
  let awake = 0;
  let spin = 0;
  let blink = 0;
  let untilBlink = 3;
  const load = [0.78, 0.83, 0.89, 0];
  const trail = new Float32Array(3 * TRAIL);
  let newest = 0;
  let sinceMark = 0;

  const takeSurvey = (): void => {
    seen.bind();
    look.use(SECTORS, RINGS);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, ground.textures[0]);
    gl.uniform1i(look.uniform('ground'), 0);
    gl.uniform1f(look.uniform('groundScale'), groundScale);
    sequence = (sequence + 1) % 4096;
    gl.uniform1f(look.uniform('sequence'), sequence);
    look.draw();
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, shelf);
    gl.readPixels(0, 0, SECTORS, RINGS, gl.RGBA, gl.FLOAT, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    waiting = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    looked = tick;
  };

  const collectSurvey = (): void => {
    if (!waiting) return;
    const state = gl.clientWaitSync(waiting, 0, 0);
    if (state !== gl.ALREADY_SIGNALED && state !== gl.CONDITION_SATISFIED) return;
    gl.deleteSync(waiting);
    waiting = null;
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, shelf);
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, arriving);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    mess.set(arriving);
    for (let i = 0; i < patches; i++) if (scrubbed[i] >= looked) mess[4 * i + 3] = 0;
  };

  const forget = (): void => {
    if (waiting) gl.deleteSync(waiting);
    waiting = null;
    mess.fill(0);
    goal = -1;
    scrubbing = 0;
    sinceLook = SURVEY;
  };

  // Take the paint off the worktop between two places the mop has been.
  const mopBetween = (x0: number, y0: number, x1: number, y1: number): void => {
    const side = ground.width;
    const k = groundScale * side;
    const ax = side / 2 + x0 * k;
    const ay = side / 2 - y0 * k;
    const bx = side / 2 + x1 * k;
    const by = side / 2 - y1 * k;
    const reach = MOP * k;
    const lowX = clamp(Math.floor(Math.min(ax, bx) - reach - 1), 0, side);
    const lowY = clamp(Math.floor(Math.min(ay, by) - reach - 1), 0, side);
    const highX = clamp(Math.ceil(Math.max(ax, bx) + reach + 1), 0, side);
    const highY = clamp(Math.ceil(Math.max(ay, by) + reach + 1), 0, side);
    if (highX <= lowX || highY <= lowY) return;
    ground.bind();
    wipe.use(side, side);
    gl.viewport(lowX, lowY, highX - lowX, highY - lowY);
    gl.uniform4f(wipe.uniform('stroke'), ax, ay, bx, by);
    gl.uniform1f(wipe.uniform('reach'), reach);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ZERO, gl.ONE_MINUS_SRC_ALPHA);
    wipe.draw();
    gl.disable(gl.BLEND);
  };

  return {
    layout(fit: Fit, radius: number, bar: number) {
      plateX = fit.x;
      plateY = fit.y;
      plateR = radius;
      left = -fit.x / radius;
      right = (ctx.width - fit.x) / radius;
      top = -fit.y / radius;
      clear = (bar - fit.y) / radius;
      bottom = (ctx.height - fit.y) / radius;
      if (!placed) {
        at = home();
        heading = at.bearing + Math.PI / 2;
        beforeX = x = at.reach * Math.cos(at.bearing);
        beforeY = y = at.reach * Math.sin(at.bearing);
      }
    },
    update(dt: number, on: boolean) {
      tick++;
      shown = clamp(shown + (on ? dt : -dt) / 0.28, 0, 1);
      for (let i = 0; i < TRAIL; i++)
        trail[3 * i + 2] = Math.max(0, trail[3 * i + 2] - dt / TRAIL_LASTS);
      beforeX = x;
      beforeY = y;
      if (!on) {
        if (waiting || goal >= 0) forget();
        awake = damp(awake, 0, 6, dt);
        return;
      }
      placed = true;
      collectSurvey();
      sinceLook += dt;
      if (!waiting && sinceLook >= SURVEY) {
        sinceLook = 0;
        takeSurvey();
      }

      // Someone else may have wiped the patch it was heading for.
      if (goal >= 0 && !scrubbing && !(mess[4 * goal + 3] > SPECK)) goal = -1;
      if (goal < 0) goal = nearestMess(mess, at, onCanvas);

      let to: Place;
      if (goal >= 0) {
        to = patch(goal);
        if (
          scrubbing > 0 ||
          driveBetween(at, { ...to, reach: Math.max(INSIDE, to.reach) }) < 0.02
        ) {
          if (scrubbing === 0) {
            // The pads take up the colour they are about to clean away.
            const a = mess[4 * goal + 3];
            for (let c = 0; c < 3; c++) load[c] = clamp(mess[4 * goal + c] / a, 0, 1);
            load[3] = Math.min(0.85, load[3] + 0.5);
          }
          scrubbing += dt;
          const turn = (TAU * scrubbing) / SCRUB;
          const px = to.reach * Math.cos(to.bearing) + CIRCLE * Math.sin(turn);
          const py = to.reach * Math.sin(to.bearing) + CIRCLE * (1 - Math.cos(turn));
          to = { bearing: Math.atan2(py, px), reach: Math.hypot(px, py) };
          if (scrubbing >= SCRUB) {
            mess[4 * goal + 3] = 0;
            scrubbed[goal] = tick;
            goal = -1;
            scrubbing = 0;
          }
        }
      } else {
        const near = { bearing: at.bearing, reach: REST };
        to = inView(REST * Math.cos(at.bearing), REST * Math.sin(at.bearing)) ? near : home();
      }
      const busy = goal >= 0 || scrubbing > 0;
      at = driveTowards(at, to, CRUISE * dt * shown);
      x = at.reach * Math.cos(at.bearing);
      y = at.reach * Math.sin(at.bearing);
      const moved = Math.hypot(x - beforeX, y - beforeY);
      if (moved > 1e-5) {
        const wanted = Math.atan2(y - beforeY, x - beforeX);
        heading += round(heading, wanted) * (1 - Math.exp(-11 * dt));
        spin = wrap(spin + 9 * dt, TAU);
      }
      awake = damp(awake, busy || moved > 1e-5 ? 1 : 0, busy ? 9 : 2.2, dt);
      load[3] = Math.max(0, load[3] - dt / 14);
      untilBlink -= dt;
      if (untilBlink <= 0) untilBlink = 2.6 + 2.8 * Math.abs(Math.sin(12.9898 * tick));
      blink = untilBlink < 0.13 ? 1 : 0;

      if (shown < 1 || moved <= 1e-5) return;
      mopBetween(beforeX, beforeY, x, y);
      sinceMark += dt;
      if (sinceMark >= TRAIL_EVERY) {
        sinceMark = 0;
        newest = (newest + 1) % TRAIL;
        trail.set([x, y, 1], 3 * newest);
      }
    },
    /** Over the worktop and under the drops in flight and the tools. */
    draw(alpha: number, dark: boolean) {
      let low = Infinity;
      let high = -Infinity;
      let lowY = Infinity;
      let highY = -Infinity;
      const cover = (cx: number, cy: number, r: number): void => {
        low = Math.min(low, cx - r);
        high = Math.max(high, cx + r);
        lowY = Math.min(lowY, cy - r);
        highY = Math.max(highY, cy + r);
      };
      const nowX = beforeX + (x - beforeX) * alpha;
      const nowY = beforeY + (y - beforeY) * alpha;
      if (shown > 0) cover(nowX, nowY, 1.7 * BODY);
      for (let i = 0; i < TRAIL; i++)
        if (trail[3 * i + 2] > 0) cover(trail[3 * i], trail[3 * i + 1], MOP);
      if (high < low) return;
      // The canvas counts its rows from the bottom.
      const x0 = clamp(Math.floor(plateX + low * plateR), 0, ctx.width);
      const x1 = clamp(Math.ceil(plateX + high * plateR), 0, ctx.width);
      const y0 = clamp(Math.floor(ctx.height - plateY - highY * plateR), 0, ctx.height);
      const y1 = clamp(Math.ceil(ctx.height - plateY - lowY * plateR), 0, ctx.height);
      if (x1 <= x0 || y1 <= y0) return;
      show.use(ctx.width, ctx.height);
      gl.viewport(x0, y0, x1 - x0, y1 - y0);
      gl.uniform2f(show.uniform('resolution'), ctx.width, ctx.height);
      gl.uniform3f(show.uniform('plate'), plateX, plateY, plateR);
      // Ease the pop into view, so that it lands softly.
      const grown = shown * shown * (3 - 2 * shown);
      gl.uniform4f(show.uniform('robot'), nowX, nowY, heading, grown);
      gl.uniform3fv(show.uniform('trail[0]'), trail);
      gl.uniform4f(show.uniform('load'), load[0], load[1], load[2], load[3]);
      gl.uniform1f(show.uniform('awake'), awake);
      gl.uniform1f(show.uniform('blink'), blink);
      gl.uniform1f(show.uniform('spin'), spin);
      gl.uniform1i(show.uniform('dark'), Number(dark));
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      show.draw();
      gl.disable(gl.BLEND);
      // The drops in flight are drawn next, across the whole canvas.
      gl.viewport(0, 0, ctx.width, ctx.height);
    },
    /** The worktop has been cleaned by other means. */
    clear() {
      forget();
      trail.fill(0);
    },
    dispose() {
      if (waiting) gl.deleteSync(waiting);
      gl.deleteBuffer(shelf);
      seen.dispose();
      look.dispose();
      wipe.dispose();
      show.dispose();
    },
  };
}
