import { createProgram, type Fit, type RenderTarget, type ToyGLContext } from '@sdk';
import { createPigment, LINKS } from './pigment';

export const CHAIN = 7;
export const RAKE = 8;
export const LAY = 9;
const TEETH = 7;
const LOOSE_LINKS = 36;
const MAX_SWEEPS = 8;

// Every tip has a segment in plate coordinates, just like a brush stroke.
// The same segments drive the flow field and the visible steel beads.
export function createDragTools(ctx: ToyGLContext) {
  const { gl } = ctx;
  const path = new Float32Array(4 * LINKS);
  // A fast flick can cross a whole loop in one tick. Keep its curved
  // trajectory for the paint, and the full tick for the flow field.
  const sweeps = Array.from({ length: MAX_SWEEPS }, () => new Float32Array(path.length));
  let sweepCount = 0;
  let count = 0;
  let kind = 0;
  let held = false;
  let laying = false;
  let grabbed = 0;
  let offsetX = 0,
    offsetY = 0;
  let gap = 0;
  let normal = 0;
  let first = 0,
    last = 0;
  let startX = 0,
    startY = 0;
  let lifting = false;
  let fresh = true;
  let ink = ctx.params.str('ink');
  const paint = createPigment(gl);

  const point = (i: number, x: number, y: number): void => {
    path[i] = path[i + 2] = x;
    path[i + 1] = path[i + 3] = y;
  };

  // Start with slack across the plate. The curl unfolds one bead at a time
  // instead of all the weight travelling with the handle.
  const coil = (x: number, y: number): void => {
    count = LOOSE_LINKS;
    const a = Math.atan2(0.5 - y, 0.5 - x);
    for (let i = 0; i < count; i++) {
      point(4 * i, x, y);
      const bend = a + 1.62 * Math.sin(i * 0.28);
      x += gap * Math.cos(bend);
      y += gap * Math.sin(bend);
    }
  };

  const distance = (i: number, x: number, y: number): number =>
    Math.hypot(x - path[i + 2], y - path[i + 3]);

  const lay = (x: number, y: number): void => {
    // Keep both handles on the face. After the last bead, feed the
    // oldest one through so the working end always follows the cursor.
    const r = Math.hypot(x - 0.5, y - 0.5);
    if (r > 0.48) {
      x = 0.5 + (0.48 * (x - 0.5)) / r;
      y = 0.5 + (0.48 * (y - 0.5)) / r;
    }
    // The links sit a little way inside the balls when draped. Give
    // each one some play before a nudge starts pulling on the next bend.
    const pitch = 0.95 * gap;
    for (let fed = 0; fed < 2 * LINKS; fed++) {
      let i = (count - 1) * 4;
      const d = distance(i, x, y);
      if (d < pitch) break;
      if (count === LINKS) {
        path.copyWithin(0, 4);
        count--;
        i -= 4;
      }
      const part = pitch / d;
      point(i + 4, path[i + 2] * (1 - part) + x * part, path[i + 3] * (1 - part) + y * part);
      count++;
    }
  };

  // A generous hit area helps on a small plate. Always prefer the closest
  // link so a larger handle cannot steal its neighbour's press.
  const nearest = (x: number, y: number, radius: number): number => {
    let best = -1;
    let reach = Math.max(1.22 * gap, (7 * ctx.dpr) / radius);
    for (let i = 0; i < count; i++) {
      const d = distance(4 * i, x, y);
      if (d < reach) {
        reach = d;
        best = i;
      }
    }
    return best;
  };

  // Each bead stays put until the previous link goes taut. Once moving,
  // it slides partly towards its neighbour and partly along the overall
  // pull. This lets each bend fan out without swinging like a rigid bar.
  const tighten = (step: number): void => {
    const pin = 4 * grabbed + 2;
    const x = path[pin],
      y = path[pin + 1];
    for (let i = pin + step; i >= 4 * first && i <= 4 * last + 2; i += step) {
      const near = i - step;
      const u = path[near] - path[i],
        v = path[near + 1] - path[i + 1];
      const d = Math.hypot(u, v);
      // A push can fold the links, but two adjacent balls still have
      // to be far enough apart to pick either one up again.
      if (d < 0.72 * gap) {
        const oldX = path[near - 2] - path[i - 2],
          oldY = path[near - 1] - path[i - 1];
        const direction = d > 1e-7 ? Math.atan2(v, u) : Math.atan2(oldY, oldX);
        path[i] = path[near] - 0.72 * gap * Math.cos(direction);
        path[i + 1] = path[near + 1] - 0.72 * gap * Math.sin(direction);
        continue;
      }
      if (d <= gap + 1e-7) break;
      const a = x - path[i],
        b = y - path[i + 1];
      const scale = d / Math.max(Math.hypot(a, b), 1e-7);
      const k = 0.69;
      const mixX = k * scale * a + (1 - k) * u,
        mixY = k * scale * b + (1 - k) * v;
      const len = Math.hypot(mixX, mixY);
      const mx = mixX / Math.max(1e-7, len),
        my = mixY / Math.max(1e-7, len);
      const along = Math.max(0, mx * u + my * v);
      // Intersect the direction of travel with the circle swept by
      // the connecting link. At a tight corner it may miss, in which
      // case take the closest point and correct the remaining stretch.
      const delta = along - Math.sqrt(Math.max(0, along * along + gap * gap - d * d));
      const du = u - mx * delta,
        dv = v - my * delta;
      const correction = gap / Math.max(gap, Math.hypot(du, dv));
      path[i] = path[near] - du * correction;
      path[i + 1] = path[near + 1] - dv * correction;
    }
  };

  const pull = (x: number, y: number): void => {
    for (let i = 0; i < 4 * count; i += 4) {
      path[i] = path[i + 2];
      path[i + 1] = path[i + 3];
    }
    const pin = 4 * grabbed;
    const dx = x - path[pin],
      dy = y - path[pin + 1];
    const travel = Math.hypot(dx, dy);
    sweepCount = Math.max(1, Math.min(MAX_SWEEPS, Math.ceil(travel / (0.65 * gap))));
    const steps = Math.min(8, Math.max(1, Math.ceil(travel / (0.36 * gap * sweepCount))));
    for (let j = 0; j < sweepCount; j++) {
      const segment = sweeps[j];
      for (let i = 0; i < 4 * count; i += 4) {
        segment[i] = path[i + 2];
        segment[i + 1] = path[i + 3];
      }
      for (let n = 1; n <= steps; n++) {
        const k = (j + n / steps) / sweepCount;
        path[pin + 2] = path[pin] + dx * k;
        path[pin + 3] = path[pin + 1] + dy * k;
        if (grabbed > first) tighten(-4);
        if (grabbed < last) tighten(4);
      }
      for (let i = 0; i < 4 * count; i += 4) {
        segment[i + 2] = path[i + 2];
        segment[i + 3] = path[i + 3];
      }
    }
  };

  const rake = (x0: number, y0: number, x: number, y: number, starting: boolean): void => {
    count = TEETH;
    const dx = x - x0,
      dy = y - y0;
    if (starting) normal = Math.PI / 2;
    if (Math.hypot(dx, dy) > 0.001) {
      // Choose the nearer of two equivalent orientations. Reversing a
      // stroke should retrace the grooves without spinning the rake round.
      const target = Math.atan2(-dx, dy);
      const delta = 2 * (target - normal);
      normal += (starting ? 0.5 : 0.18) * Math.atan2(Math.sin(delta), Math.cos(delta));
    }
    for (let i = 0; i < count; i++) {
      const h = (i - (count - 1) / 2) * gap;
      const u = h * Math.cos(normal),
        v = h * Math.sin(normal);
      const j = 4 * i;
      path[j] = starting ? x0 + u : path[j + 2];
      path[j + 1] = starting ? y0 + v : path[j + 3];
      path[j + 2] = x + u;
      path[j + 3] = y + v;
    }
  };

  const clear = (): void => {
    count = first = last = 0;
    held = laying = lifting = false;
    fresh = true;
  };

  const release = (): void => {
    const end = grabbed === 0 || grabbed === count - 1;
    if (kind === LAY && !laying && end && distance(4 * grabbed, startX, startY) > gap) {
      held = false;
      lifting = true;
      return;
    }
    if (kind === RAKE || count < 2 || distance(4 * grabbed, 0.5, 0.5) >= 0.5) {
      clear();
      return;
    }
    held = laying = false;
  };

  // The hand can reach the window edge before the last loop is out.
  // Feed a link through the release point each tick. Keep the original
  // bead indices so that each one takes its own pigment with it.
  const lift = (): boolean => {
    if (first === last) {
      clear();
      return false;
    }
    const i = 4 * grabbed;
    if (grabbed === first) grabbed = ++first;
    else grabbed = --last;
    pull(path[i + 2], path[i + 3]);
    return true;
  };

  const program = createProgram(gl, vertex, fragment);
  const vao = gl.createVertexArray();
  const paths = gl.getUniformLocation(program, 'paths[0]');
  const view = gl.getUniformLocation(program, 'view');
  const turn = gl.getUniformLocation(program, 'turn');
  const scale = gl.getUniformLocation(program, 'scale');
  const ends = gl.getUniformLocation(program, 'ends');
  const comb = gl.getUniformLocation(program, 'comb');
  const picked = gl.getUniformLocation(program, 'picked');
  const string = gl.getUniformLocation(program, 'connector');
  const coat = gl.getUniformLocation(program, 'coat');
  const dip = gl.getUniformLocation(program, 'dip');

  return {
    path,
    get count() {
      return count;
    },
    get held() {
      return held;
    },
    clear,
    transfer(film: RenderTarget) {
      const colour = ctx.params.rgb('ink');
      for (let i = 0; i < sweepCount; i++) {
        paint.transfer(film, sweeps[i], count, gap, kind === LAY, fresh, colour);
        fresh = false;
      }
    },
    update(
      tool: number,
      touching: boolean,
      x0: number,
      y0: number,
      x: number,
      y: number,
      brush: number,
      radius: number,
    ): boolean {
      if (tool !== kind) clear();
      kind = tool;
      // At a button transition there can be a tick without a stroke
      // even though the primary button still holds the same bead.
      if (held && (ctx.pointer.pressed || (!touching && !ctx.pointer.primary))) release();
      // Picking the next colour must neither cut off the fan nor re-dip
      // the links on their way out. Only a new chain stroke replaces it.
      if (lifting) {
        if (!touching || !ctx.pointer.pressed) return lift();
        clear();
      }
      if (ink !== ctx.params.str('ink')) {
        ink = ctx.params.str('ink');
        if (kind === LAY) fresh = true;
      }
      if (!touching) return false;
      if (!held) {
        const hit = nearest(x0, y0, radius);
        grabbed = Math.max(0, hit);
        offsetX = hit >= 0 ? path[4 * hit + 2] - x0 : 0;
        offsetY = hit >= 0 ? path[4 * hit + 3] - y0 : 0;
        startX = x0 + offsetX;
        startY = y0 + offsetY;
        if (hit < 0) {
          first = 0;
          fresh = true;
          gap = kind === RAKE ? 0.024 + 1.35 * brush : 0.015 + 0.53 * brush;
          laying = kind === LAY;
          if (laying) {
            const scale = 0.48 / Math.max(0.48, Math.hypot(x0 - 0.5, y0 - 0.5));
            point(0, 0.5 + scale * (x0 - 0.5), 0.5 + scale * (y0 - 0.5));
            count = 1;
          } else if (kind === CHAIN) {
            coil(x0, y0);
            last = count - 1;
          }
        }
      }
      if (laying) {
        lay(x, y);
        last = count - 1;
      } else if (kind === RAKE) rake(x0, y0, x, y, !held);
      else pull(x + offsetX, y + offsetY);
      held = true;
      return !laying;
    },
    draw(fit: Fit, radius: number, angle: number) {
      if (count === 0) return;
      gl.useProgram(program);
      gl.bindVertexArray(vao);
      gl.uniform4fv(paths, path);
      paint.bindCoat(coat);
      const colour = ctx.params.rgb('ink');
      gl.uniform4f(dip, colour[0], colour[1], colour[2], fresh ? (kind === LAY ? 1 : 0) : -1);
      gl.uniform4f(view, fit.x, fit.y, ctx.width, ctx.height);
      gl.uniform2f(turn, Math.cos(angle), Math.sin(angle));
      gl.uniform2f(
        scale,
        2 * radius,
        Math.max(3.1 * ctx.dpr, 2 * radius * gap * (kind === RAKE ? 0.155 : 0.37)),
      );
      gl.uniform2i(ends, kind === RAKE ? (TEETH - 1) / 2 : first, kind === LAY ? last : -1);
      let selection = -1;
      if (kind !== RAKE && !laying && !lifting) {
        if (held) selection = grabbed;
        else if (ctx.pointer.inside && !ctx.pointer.down) {
          const x = (ctx.pointer.x - fit.x) / (2 * radius),
            y = (ctx.pointer.y - fit.y) / (2 * radius);
          selection = nearest(
            0.5 + x * Math.cos(angle) + y * Math.sin(angle),
            0.5 + y * Math.cos(angle) - x * Math.sin(angle),
            radius,
          );
        }
      }
      gl.uniform1i(picked, selection);
      gl.uniform3f(
        comb,
        Math.cos(normal + angle),
        Math.sin(normal + angle),
        kind === RAKE ? radius * gap : 0,
      );
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      if (kind !== RAKE) {
        gl.uniform1i(string, 1);
        gl.drawArrays(gl.LINE_STRIP, first, last - first + 1);
      }
      gl.uniform1i(string, 0);
      gl.drawArrays(gl.POINTS, first, kind === RAKE ? count : last - first + 1);
      gl.disable(gl.BLEND);
    },
    dispose() {
      paint.dispose();
      gl.deleteVertexArray(vao);
      gl.deleteProgram(program);
    },
  };
}

const vertex = `#version 300 es
uniform vec4 paths[${LINKS}];
uniform vec4 view;
uniform vec2 turn;
uniform vec2 scale;
uniform ivec2 ends;
uniform int picked;
out float selected;
uniform highp sampler2D coat;
uniform vec4 dip;
out vec4 tint;
uniform vec3 comb;
out float handle;
void main() {
  tint = dip.a < 0. ? texelFetch(coat,ivec2(gl_VertexID,0),0) : dip;
  vec2 p = paths[gl_VertexID].zw - .5;
  vec2 pos = view.xy + scale.x * mat2(turn.x,turn.y,-turn.y,turn.x) * p;
  gl_Position = vec4((2.*pos/view.zw-1.)*vec2(1.,-1.),0.,1.);
  handle = (gl_VertexID == ends.x || gl_VertexID == ends.y) ? 1. : 0.;
  selected = gl_VertexID == picked ? 1. : 0.;
  gl_PointSize = 2. * ((comb.z > 0. ? 1.28 * comb.z : scale.y * (1.+.53*handle + .32*selected)) + 2.);
}`;

const fragment = `#version 300 es
precision highp float;
uniform bool connector;
uniform vec3 comb;
uniform vec2 scale;
in float handle;
in float selected;
in vec4 tint;
out vec4 result;
void main() {
  if (connector) { result = vec4(.8,.88,.94,1.); return; }
  if (comb.z > 0.) {
    // The bar and the seven pins rotate together. Keep the point of
    // each pin at its actual contact with the ink.
    vec2 offset = (gl_PointCoord*2.-1.) * (1.28 + 2. / comb.z);
    vec2 q = vec2(dot(offset,comb.xy),dot(offset,vec2(-comb.y,comb.x)));
    float pin = length(vec2(q.x,q.y-clamp(q.y,-.84,0.))) - .099;
    float bar = max(abs(q.x)-1.01,abs(q.y+.84)-.14);
    float d = min(pin,bar);
    float shape = 1.-smoothstep(-.6,.6,d*comb.z);
    vec3 steel = mix(vec3(.35,.48,.62),vec3(.99,.99,1.),smoothstep(0.,.11,-d));
    float bead = 1.-smoothstep(.31,.4,length(q+vec2(0.,.84)));
    steel = mix(steel,vec3(.03,.89,.94),handle * bead);
    d = min(d, length(q+vec2(0.,.84))-.37*handle);
    shape = max(shape,handle*bead);
    result = vec4(steel*shape, max(shape,.85*(1.-smoothstep(.35,2.,d*comb.z))));
    return;
  }
  float r = scale.y * (1.+.53*handle + .32*selected);
  vec2 p = (gl_PointCoord*2.-1.)*(r+2.)/r;
  float d = length(p);
  float bead = 1.-smoothstep(.89,1.03,d);
  vec3 steel = mix(vec3(.82,.89,1.),tint.rgb,.86*tint.a);
  vec3 metal = mix(steel,vec3(.05,.94,1.),handle);
  metal = mix(metal,vec3(1.,.71,.14),selected);
  float band = .53 + .37*cos(5.*p.y+1.6*p.x+d*1.8);
  float glint = 1.-smoothstep(.12,.44,length(p+vec2(.29,.37)));
  vec3 rgb = metal * (band+.15*d) + glint;
  float shadow = .87*(1.-smoothstep(.98,1.+1.9/r,d));
  result = vec4(rgb*bead,max(bead,shadow));
}`;
