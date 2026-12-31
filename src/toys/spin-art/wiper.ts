import {
  createFullscreenShader,
  createRenderPair,
  damp,
  type Fit,
  type FullscreenShader,
  type RenderTarget,
  type ToyGLContext,
} from '@sdk';
import tool from './wiper.frag?raw';

const STRIP = 128;
const STEPS = 48;

// A strip of wet pigment rides on the tool. Read both surfaces before
// removing any colour, so a fast stroke can pick up even a thin stripe.
const collect = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D film;
uniform sampler2D ground;
uniform sampler2D wet;
uniform vec4 sweep;
uniform vec2 axis;
uniform vec2 turn;
uniform float span;
uniform float groundScale;
uniform bool sponge;
uniform bool fresh;
out vec4 result;

void main() {
  float u = gl_FragCoord.x / ${STRIP}.;
  vec2 side = (2. * u - 1.) * span * vec2(-axis.y,axis.x);
  vec4 stain = vec4(0.);
  for (int i=0; i<16; i++) {
    float t = float(i)/15.;
    vec2 p = mix(sweep.xy,sweep.zw,t) + side + span * axis * (2.*t-1.) * (sponge ? .52 : .10);
    float angle = mix(turn.x,turn.y,t);
    vec2 q = mat2(cos(angle),-sin(angle),sin(angle),cos(angle)) * p;
    vec2 at = p * vec2(2.,-2.) * groundScale;
    vec4 ink = length(p) < .5 ? texture(film, .5 + q) : texture(ground, .5 + at);
    if (max(abs(at.x),abs(at.y)) < .5 && ink.a > stain.a) stain = ink;
  }
  vec2 uv = vec2(u,0.);
  vec2 h = vec2(1./${STRIP}.,0.);
  vec4 old = .5 * texture(wet,uv) + .25 * (texture(wet,uv-h) + texture(wet,uv+h));
  // The foam holds the stain, the blade sheds its load more quickly.
  old *= fresh ? 0. : (sponge ? .996 : .985);
  result = stain + (1. - clamp(stain.a,0.,1.)) * old;
}`;

// A fast sweep can cross several colours between ticks. Each row holds
// the pigment at one point along the stroke, with the final load in row
// zero for the next tick. A stripe can only affect the trail past it.
const pickup = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D film;
uniform sampler2D wet;
uniform vec4 sweep;
uniform vec2 axis;
uniform float span;
uniform int steps;
uniform bool reverse;
uniform bool fresh;
out vec4 result;

vec4 readPaint(vec2 p) {
  if (length(p - .5) > .5) return vec4(0.);
  return texture(film,p);
}

void main() {
  float u = gl_FragCoord.x / ${STRIP}.;
  vec2 offset = span * (2.*u-1.) * vec2(-axis.y,axis.x);
  vec2 start = sweep.xy + offset;
  vec2 stride = (sweep.zw - sweep.xy) / float(4*steps);
  float travel = length(stride) / span;
  // Load from the back half on first contact. After that, sample the
  // leading edge so the foam cannot keep picking up its own trail.
  vec4 dye = vec4(0.);
  if (fresh) {
    for (int i=0; i<12; i++) {
      vec4 f = readPaint(start + axis * span * (float(i)*.055-.48));
      if (f.a > dye.a) dye = f;
    }
  } else {
    vec2 h = vec2(1./${STRIP}.,0.);
    vec2 uv = vec2(reverse ? 1.-u : u,0.);
    dye = .76*texture(wet,uv) + .12*(texture(wet,uv-h)+texture(wet,uv+h));
  }
  int count = 4*(steps-int(gl_FragCoord.y));
  float keep = exp(-.42*travel);
  for (int i=0; i<count; i++) {
    vec4 f = readPaint(start + (float(i)+.5)*stride + .14*span*axis);
    dye *= keep;
    float take = 1.-exp(-5.*travel*f.a);
    dye = mix(dye, f, take);
  }
  result = dye;
}`;

// Draw the swept contact patch straight into each surface using
// destination-out blending. No second worktop or colour readback.
const clean = `#version 300 es
precision highp float;
uniform vec4 sweep;
uniform vec2 axis;
uniform float span;
uniform float depth;
uniform bool sponge;
out vec4 result;

vec2 local(vec2 p) {
  return vec2(dot(axis,p),dot(vec2(-axis.y,axis.x),p)) / vec2(depth,span);
}
void main() {
  vec2 p = local(gl_FragCoord.xy - sweep.xy);
  vec2 d = local(sweep.zw - sweep.xy);
  float t = clamp(dot(p,d)/max(1e-7,dot(d,d)),0.,1.);
  vec2 q = abs(p - t*d);
  vec2 roundness = sponge ? vec2(.44,.30) : vec2(.55,.085);
  float edge = length(max(q-1.+roundness,0.) / roundness);
  float lift = 1. - smoothstep(.55,1.,edge);
  if (sponge) {
    // The centre blots on the first pass. Around the softer perimeter
    // the nap only reaches part of the film until scrubbed again.
    float grain = fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(.06711,.005837))));
    float rim = max(edge, .9 * max(q.x,q.y));
    lift = 1. - smoothstep(.57,1.04,rim+.105*(grain-.5));
  }
  result = vec4(0.,0.,0.,lift);
}`;

const grain = `
float hash(vec2 p) {
  vec3 a = fract(p.xyx * vec3(.121,.109,.157));
  a += dot(a,a.yzx+31.32);
  return fract((a.x+a.y)*a.z);
}

float grain(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),
             mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y);
}
`;

const smear = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D film;
uniform sampler2D wet;
uniform vec4 sweep;
uniform vec2 axis;
uniform float span;
uniform float steps;
uniform float travelled;
uniform float seed;
out vec4 result;
${grain}

void main() {
  vec2 uv = gl_FragCoord.xy / vec2(textureSize(film,0));
  if (length(uv-.5) > .5) discard;
  vec2 d = sweep.zw - sweep.xy;
  float width = length(d)/span;
  vec2 p = (uv-sweep.xy)/span;
  float x = dot(p,axis);
  float y = dot(p,vec2(-axis.y,axis.x));
  if (abs(y)>1. || x<-.13 || x>width+.13) discard;
  // Integrate a short contact patch. A slow stroke and a flick should
  // spend the same amount of pigment over the same distance.
  float touch = smoothstep(-.13,.13,x) - smoothstep(-.13,.13,x-width);
  float t = clamp(x/width,0.,1.);
  vec2 cell = vec2(travelled+x,y) * vec2(6.,21.) + vec2(seed,.39*seed);
  float cloud = grain(cell*vec2(.18,.30));
  float pores = grain(cell);
  float fleck = grain(cell*vec2(4.,1.8));
  float edge = 1.-smoothstep(.71,1.,abs(y)+.18*(cloud-.5));
  float row = (.5 + (1.-t)*steps)/float(textureSize(wet,0).y);
  vec4 dye = texture(wet,vec2(.5 + .5*y + .017*(pores-.5),row));
  float grainy = .32*cloud + .41*pores + .27*fleck;
  float contact = touch * edge * smoothstep(.44,.65,grainy+.15*dye.a);
  // Break up both the source and the trail, leaving paint between
  // the pores for another pass to pick up.
  vec4 old = texelFetch(film,ivec2(gl_FragCoord.xy),0);
  old *= 1.-.46*contact;
  dye.rgb *= .76+.33*fleck;
  result = old*(1.-contact*dye.a) + contact*dye;
}`;

// A single impression goes into the wet film on release. Broad patches of
// compression link tiny islands of paint, with gaps between the foam cells.
const imprint = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D wet;
uniform vec2 centre;
uniform vec2 axis;
uniform vec3 ink;
uniform float span;
uniform float depth;
uniform float size;
uniform float soak;
uniform float seed;
out vec4 result;

${grain}
void main() {
  if (length(gl_FragCoord.xy/size-.5) > .5) discard;
  vec2 p = (gl_FragCoord.xy-centre)/span;
  vec2 q = vec2(dot(p,axis), dot(p,vec2(-axis.y,axis.x)));
  vec2 corner = abs(q) - vec2(depth,1.) + .32;
  float edge = length(max(corner,0.)) + min(max(corner.x,corner.y),0.) - .32;
  if (edge > .18) discard;
  vec2 cell = q * 15. + vec2(seed, .39*seed);
  float cloud = grain(.27*cell);
  float pores = grain(cell);
  float fleck = grain(2.65*cell);
  float border = smoothstep(-.24,.16,edge + .23*(cloud-.5) + .12*(pores-.5));
  float contact = .28*cloud + .44*pores + .28*fleck - .53*border;
  float deposit = smoothstep(.49,.63,contact + .15*soak);
  // A little colour from the surface clings to the face of the pad.
  vec4 stain = texture(wet, vec2(.5+.5*q.y,0.));
  vec3 colour = mix(ink, stain.rgb/max(.01,stain.a), .22*stain.a*cloud);
  colour *= .80 + .31*fleck;
  float amount = deposit * (.59 + .28*soak + .12*pores);
  result = vec4(colour * amount, amount);
}`;

export function createWiper(
  ctx: ToyGLContext,
  ground: RenderTarget,
  groundScale: number,
  scratch: RenderTarget,
) {
  const { gl, pointer } = ctx;
  // Only pickup needs the intermediate rows. Other tools read and
  // write row zero, using clamp-to-edge at v=0.
  const wet = createRenderPair(gl, { width: STRIP, height: STEPS + 1, formats: ['rgba16f'] });
  const sample = createFullscreenShader(gl, collect);
  const contact = createFullscreenShader(gl, clean);
  const loadPad = createFullscreenShader(gl, pickup);
  const trail = createFullscreenShader(gl, smear);
  const stamp = createFullscreenShader(gl, imprint);
  const show = createFullscreenShader(gl, tool);
  let sponge = false;
  let down = false;
  let fresh = true;
  let moving = false;
  let angle = -0.64;
  let pending = false;
  let smearing = false;
  let travelled = 0;
  let lastX = 0;
  let lastY = 0;
  let soak = 0;
  let seed = 0;
  let lifted = false;
  let lift = 0;
  let pressure = 0;
  let span = 0;
  let depth = 0;

  const bind = (
    shader: FullscreenShader,
    name: string,
    unit: number,
    target: RenderTarget,
  ): void => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, target.textures[0]);
    gl.uniform1i(shader.uniform(name), unit);
  };

  // Only shade the small part of a target the tool can actually touch.
  const cover = (x: number, y: number, u: number, v: number, r: number): void => {
    gl.scissor(
      Math.floor(Math.min(x, u) - r),
      Math.floor(Math.min(y, v) - r),
      Math.ceil(Math.abs(x - u) + 2 * r) + 1,
      Math.ceil(Math.abs(y - v) + 2 * r) + 1,
    );
  };

  const dragPad = (film: RenderTarget, x: number, y: number, u: number, v: number): void => {
    const length = Math.hypot(u - x, v - y);
    if (length < 1e-6) return;
    const a = (u - x) / length,
      b = (v - y) / length;
    const steps = Math.min(STEPS, Math.ceil(length / 0.02));
    if (!smearing) {
      travelled = 0;
      seed = (seed + 37) % 997;
    }
    wet.to.bind();
    loadPad.use(STRIP, steps + 1);
    bind(loadPad, 'film', 0, film);
    bind(loadPad, 'wet', 1, wet.from);
    gl.uniform4f(loadPad.uniform('sweep'), x, y, u, v);
    gl.uniform2f(loadPad.uniform('axis'), a, b);
    gl.uniform1f(loadPad.uniform('span'), span);
    gl.uniform1i(loadPad.uniform('steps'), steps);
    gl.uniform1i(loadPad.uniform('fresh'), Number(!smearing));
    // On a backstroke the perpendicular axis also reverses. Mirror
    // the samples so the two sides don't trade colours.
    gl.uniform1i(loadPad.uniform('reverse'), Number(smearing && a * lastX + b * lastY < 0));
    lastX = a;
    lastY = b;
    loadPad.draw();
    wet.swap();

    const w = film.width;
    gl.enable(gl.SCISSOR_TEST);
    cover(x * w, y * w, u * w, v * w, 1.1 * span * w);
    // The advection pass is finished. Reuse its temporary surface to
    // read the original paint under just this scissored patch.
    scratch.copy(film);
    film.bind();
    trail.use(w, w);
    bind(trail, 'film', 0, scratch);
    bind(trail, 'wet', 1, wet.from);
    gl.uniform4f(trail.uniform('sweep'), x, y, u, v);
    gl.uniform2f(trail.uniform('axis'), a, b);
    gl.uniform1f(trail.uniform('span'), span);
    gl.uniform1f(trail.uniform('steps'), steps);
    gl.uniform1f(trail.uniform('travelled'), travelled);
    gl.uniform1f(trail.uniform('seed'), seed);
    trail.draw();
    gl.disable(gl.SCISSOR_TEST);
    smearing = true;
    travelled += length / span;
  };

  const wipeSurface = (
    target: RenderTarget,
    x: number,
    y: number,
    u: number,
    v: number,
    a: number,
    scale: number,
  ): void => {
    const w = target.width;
    const length = span * w * scale;
    target.bind();
    contact.use(w, w);
    gl.uniform4f(contact.uniform('sweep'), x * w, y * w, u * w, v * w);
    gl.uniform2f(contact.uniform('axis'), Math.cos(a), Math.sin(a));
    gl.uniform1f(contact.uniform('span'), length);
    gl.uniform1f(contact.uniform('depth'), depth * length);
    gl.uniform1i(contact.uniform('sponge'), Number(sponge));
    cover(x * w, y * w, u * w, v * w, 1.25 * length);
    contact.draw();
  };

  return {
    clear() {
      pending = lifted = smearing = false;
      lift = soak = 0;
    },
    update(dt: number, touching: boolean, tip: number, pad: boolean, fit: Fit, radius: number) {
      if (pad !== sponge) pressure = 0;
      fresh = !down || pad !== sponge || pointer.pressed;
      if (fresh || !touching) smearing = false;
      sponge = pad;
      down = touching;
      pressure = damp(pressure, down ? 1 : 0, down ? 24 : 14, dt);
      const s = pointer.stroke;
      if (fresh) moving = false;
      const dx = s.toX - s.fromX,
        dy = s.toY - s.fromY;
      // Judge the gesture in screen space. The plate can turn beneath
      // a stationary sponge without turning a dab into a smear.
      if (pointer.pressed) {
        pending =
          sponge && down && Math.hypot(pointer.pressX - fit.x, pointer.pressY - fit.y) <= radius;
        soak = 0;
      }
      const limit = Math.max(5 * ctx.dpr, 0.2 * radius * span);
      if (
        !sponge ||
        (!down && !pointer.released) ||
        Math.hypot(s.toX - pointer.pressX, s.toY - pointer.pressY) > limit
      )
        pending = false;
      if (pending) soak = damp(soak, 1, 4, dt);
      if (
        down ||
        !sponge ||
        Math.hypot(pointer.x - pointer.pressX, pointer.y - pointer.pressY) > limit
      )
        lifted = false;
      lift = down || !sponge ? 0 : damp(lift, lifted ? 1 : 0, 24, dt);
      if (down && !pending && Math.hypot(dx, dy) > 0.35 * ctx.dpr) {
        const diff = Math.atan2(dy, dx) - angle;
        // The handle trails a bend. On a backstroke the blade can flip
        // directly, without swinging a semicircle across untouched ink.
        const delta = Math.atan2(Math.sin(diff), Math.cos(diff));
        angle += moving && Math.abs(delta) < 2.36 ? damp(0, delta, sponge ? 14 : 29, dt) : delta;
        moving = true;
      }
      span = (0.04 + 2.55 * tip) * (sponge ? 0.74 + 0.11 * pressure : 1);
      depth = sponge ? 0.68 - 0.14 * pressure : 0.11;
      return pending && pointer.released;
    },
    setBlade(shader: FullscreenShader, turn: number, pushing: boolean) {
      gl.uniform3f(
        shader.uniform('blade'),
        Math.cos(angle - turn),
        Math.sin(angle - turn),
        pushing ? span : 0,
      );
    },
    sweep(
      film: RenderTarget,
      fit: Fit,
      radius: number,
      before: number,
      turn: number,
      x0: number,
      y0: number,
      x1: number,
      y1: number,
    ) {
      const s = pointer.stroke;
      const x = (s.fromX - fit.x) / (2 * radius),
        y = (s.fromY - fit.y) / (2 * radius);
      const u = (s.toX - fit.x) / (2 * radius),
        v = (s.toY - fit.y) / (2 * radius);
      // A stroke entirely on the bench can pick up splashes without
      // sampling the plate or tracking that dirt onto it on re-entry.
      const reach = 0.5 + 1.25 * span;
      const outside =
        Math.min(x, u) > reach ||
        Math.max(x, u) < -reach ||
        Math.min(y, v) > reach ||
        Math.max(y, v) < -reach;
      if (sponge && !pending && !outside) {
        dragPad(film, x0, y0, x1, y1);
        if (Math.max(Math.hypot(x, y), Math.hypot(u, v)) + 1.25 * span < 0.5) return;
      } else {
        smearing = false;
        wet.to.bind();
        sample.use(STRIP, 1);
        bind(sample, 'film', 0, film);
        bind(sample, 'ground', 1, ground);
        bind(sample, 'wet', 2, wet.from);
        gl.uniform4f(sample.uniform('sweep'), x, y, u, v);
        gl.uniform2f(sample.uniform('axis'), Math.cos(angle), Math.sin(angle));
        gl.uniform2f(sample.uniform('turn'), before, before + turn);
        gl.uniform1f(sample.uniform('span'), span);
        gl.uniform1f(sample.uniform('groundScale'), groundScale);
        gl.uniform1i(sample.uniform('sponge'), Number(sponge));
        gl.uniform1i(sample.uniform('fresh'), Number(fresh));
        sample.draw();
        wet.swap();
        if (pending) return;
      }

      gl.enable(gl.SCISSOR_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ZERO, gl.ONE_MINUS_SRC_ALPHA);
      if (!sponge && !outside) wipeSurface(film, x0, y0, x1, y1, angle - before - turn, 1);
      const k = 2 * groundScale;
      wipeSurface(ground, 0.5 + x * k, 0.5 - y * k, 0.5 + u * k, 0.5 - v * k, -angle, k);
      gl.disable(gl.BLEND);
      gl.disable(gl.SCISSOR_TEST);
    },
    dab(film: RenderTarget, fit: Fit, radius: number, turn: number) {
      pending = false;
      lifted = true;
      seed = (seed + 37) % 997;
      const w = film.width;
      const dx = (pointer.pressX - fit.x) / (2 * radius);
      const dy = (pointer.pressY - fit.y) / (2 * radius);
      const x = w * (0.5 + dx * Math.cos(turn) + dy * Math.sin(turn));
      const y = w * (0.5 + dy * Math.cos(turn) - dx * Math.sin(turn));
      film.bind();
      stamp.use(w, w);
      bind(stamp, 'wet', 0, wet.from);
      gl.uniform3fv(stamp.uniform('ink'), ctx.params.rgb('ink'));
      gl.uniform2f(stamp.uniform('centre'), x, y);
      gl.uniform2f(stamp.uniform('axis'), Math.cos(angle - turn), Math.sin(angle - turn));
      gl.uniform1f(stamp.uniform('span'), span * w);
      gl.uniform1f(stamp.uniform('depth'), depth);
      gl.uniform1f(stamp.uniform('size'), w);
      gl.uniform1f(stamp.uniform('seed'), seed);
      gl.uniform1f(stamp.uniform('soak'), soak);
      gl.enable(gl.SCISSOR_TEST);
      cover(x, y, x, y, 1.42 * span * w);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      stamp.draw();
      gl.disable(gl.BLEND);
      gl.disable(gl.SCISSOR_TEST);
    },
    draw(radius: number) {
      const width = 2 * radius * span;
      // Lift to one side so the new print is visible under a resting hand.
      const x = down ? pointer.stroke.toX : pointer.x - 1.5 * width * lift * Math.cos(angle);
      const y = down ? pointer.stroke.toY : pointer.y - 1.5 * width * lift * Math.sin(angle);
      if (width <= 0) return;
      show.use(ctx.width, ctx.height);
      bind(show, 'wet', 0, wet.from);
      gl.uniform2f(show.uniform('centre'), x, ctx.height - y);
      gl.uniform2f(show.uniform('axis'), Math.cos(angle), Math.sin(angle));
      gl.uniform1f(show.uniform('span'), width);
      gl.uniform1f(show.uniform('depth'), depth);
      gl.uniform1f(show.uniform('pressure'), pressure);
      gl.uniform1i(show.uniform('sponge'), Number(sponge));
      gl.uniform3fv(show.uniform('ink'), ctx.params.rgb('ink'));
      gl.uniform1f(show.uniform('loadInk'), down ? (pending ? 0.5 + 0.5 * soak : 0) : 0.52);
      gl.enable(gl.SCISSOR_TEST);
      cover(x, ctx.height - y, x, ctx.height - y, 1.48 * width);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      show.draw();
      gl.disable(gl.BLEND);
      gl.disable(gl.SCISSOR_TEST);
    },
    dispose() {
      wet.dispose();
      sample.dispose();
      contact.dispose();
      loadPad.dispose();
      trail.dispose();
      stamp.dispose();
      show.dispose();
    },
  };
}
