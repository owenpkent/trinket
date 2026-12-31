import {
  createFullscreenShader,
  createProgram,
  createRenderPair,
  damp,
  type RenderTarget,
  type ToyGLContext,
} from '@sdk';
import burner from './torch.frag?raw';

// Each site belongs to the rotating plate. Keep only the colour that
// rises there and the progress of its bloom, never a second painting.
const SIDE = 57;
const sites = `
vec3 speck(vec2 cell) {
  vec3 p = fract(cell.xyx * vec3(.1031,.1030,.0973));
  p += dot(p, p.yzx + 33.33);
  return fract((p.xxy + p.yzz) * p.zyx);
}
vec2 locationOf(vec2 cell, vec3 random) {
  return (cell + .05 + .9 * random.xy) / ${SIDE}.;
}
`;

const heat = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D film;
uniform sampler2D cells;
uniform vec4 sweep;
uniform float flame;
out vec4 result;
${sites}
void main() {
  vec2 cell = floor(gl_FragCoord.xy);
  vec3 random = speck(cell);
  vec2 p = locationOf(cell,random);
  vec2 d = sweep.zw - sweep.xy;
  float t = clamp(dot(p - sweep.xy,d) / max(1e-9,dot(d,d)),0.,1.);
  float r = length(p - sweep.xy - t*d);
  bool lit = r < flame * (.64 + .36*random.y);
  vec4 old = texelFetch(cells,ivec2(cell),0);
  result = vec4(0.);
  if (old.a > 0.) {
    // A quick pass still has time to open. A longer pass grows bigger
    // cells, then stops depositing ink until the flame moves on.
    if (lit || old.a < .53)
      result = vec4(old.rgb,min(1.,old.a+.068+.04*random.x));
    return;
  }
  if (!lit || length(p-.5)>.5) return;
  vec4 f = texture(film,p);
  if (f.a < .08) return;
  vec3 base = f.rgb / f.a;
  // Look for a contrasting band in the actual pour. In a single
  // colour the cell shows up as a variation in tone and a thin rim.
  vec3 dye = base;
  float best = 0.;
  for (int i=0; i<7; i++) {
    float a = 6.283185*random.x + 2.4*float(i);
    vec2 q = p + (.013 + .008*float(i))*vec2(cos(a),sin(a));
    vec4 sampleInk = texture(film,q);
    vec3 colour = sampleInk.rgb/max(.08,sampleInk.a);
    float contrast = length(colour-base) * sampleInk.a / (1.+.09*float(i));
    if (contrast > best && sampleInk.a > .14 && length(q-.5)<.5) {
      best = contrast;
      dye = colour;
    }
  }
  vec3 tint = mix(.65*base, mix(base,vec3(1.),.31),step(.5,random.y));
  result = vec4(mix(tint,dye,smoothstep(.06,.32,best)),.08);
}`;

const vertex = `#version 300 es
uniform highp sampler2D cells;
uniform float size;
out vec3 colour;
out float radius;
out float twist;
${sites}
void main() {
  ivec2 id = ivec2(gl_VertexID % ${SIDE},gl_VertexID / ${SIDE});
  vec4 bloom = texelFetch(cells,id,0);
  vec2 cell = vec2(id);
  vec3 random = speck(cell);
  vec2 centre = locationOf(cell,random);
  colour = bloom.rgb;
  twist = 6.283185*random.y;
  float grow = smoothstep(0.,.94,bloom.a);
  radius = size / ${SIDE}. * (.16+.82*random.z*random.z) * (.14+.86*grow);
  gl_PointSize = 2.*(1.3*radius+1.);
  gl_Position = vec4(2.*centre-1.,0.,1.);
  if (bloom.a<=0. || bloom.a>=1.) gl_Position.x=3.;
}`;

const fragment = `#version 300 es
precision highp float;
in vec3 colour;
in float radius;
in float twist;
out vec4 result;
void main() {
  vec2 p = (gl_PointCoord*2.-1.) * (1.3 + 1./radius);
  float a = atan(p.y,p.x+.00001);
  float r = length(p) * (1. + .095*sin(2.*a+twist) + .06*cos(3.*a-twist)
                         + .036*sin(5.*a+2.*twist));
  float opacity = (1.-smoothstep(-.7,.7,(r-1.)*radius)) * .65;
  float rim = 1.-smoothstep(.015,.14,abs(r-.88));
  float lip = 1.-smoothstep(.01,.12,abs(r-.70));
  float glint = smoothstep(.4,.95,dot(p,vec2(-.6,-.8)));
  float lace = .5+.5*sin(3.*a + twist + .7*sin(7.*a));
  vec3 dye = colour*(1.-.24*lip-.12*r);
  dye = mix(dye,vec3(1.),rim*(.13+.23*lace+.47*glint));
  result = vec4(dye*opacity,opacity);
}`;

const reachOf = (tip: number): number => 0.038 + 2.35 * tip;

export function createTorch(ctx: ToyGLContext) {
  const { gl, pointer } = ctx;
  const cells = createRenderPair(gl, { width: SIDE, height: SIDE, formats: ['rgba16f'] });
  const warm = createFullscreenShader(gl, heat);
  const open = createProgram(gl, vertex, fragment);
  const vao = gl.createVertexArray();
  const states = gl.getUniformLocation(open, 'cells');
  const size = gl.getUniformLocation(open, 'size');
  const show = createFullscreenShader(gl, burner);
  let cooling = 0;
  let flame = 0;
  let time = 0;
  let lit = false;
  return {
    clear() {
      cooling = flame = 0;
      lit = false;
      cells.from.bind();
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    },
    update(
      film: RenderTarget,
      dt: number,
      active: boolean,
      tip: number,
      x: number,
      y: number,
      u: number,
      v: number,
    ) {
      lit = active;
      flame = damp(flame, active ? 1 : 0, active ? 42 : 26, dt);
      if (flame > 0.001) time = (time + dt) % 60;
      if (active) cooling = 10;
      else if (!cooling) return;
      else cooling--;
      cells.to.bind();
      warm.use(SIDE, SIDE);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, film.textures[0]);
      gl.uniform1i(warm.uniform('film'), 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, cells.from.textures[0]);
      gl.uniform1i(warm.uniform('cells'), 1);
      gl.uniform4f(warm.uniform('sweep'), x, y, u, v);
      gl.uniform1f(warm.uniform('flame'), active ? reachOf(tip) : 0);
      warm.draw();
      cells.swap();

      film.bind();
      gl.viewport(0, 0, film.width, film.height);
      gl.useProgram(open);
      gl.bindVertexArray(vao);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, cells.from.textures[0]);
      gl.uniform1i(states, 0);
      gl.uniform1f(size, film.width);
      // Recolour the existing premultiplied film. Its thickness masks
      // the cells exactly, even at an open edge or a freshly wiped gap.
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(gl.DST_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
      gl.drawArrays(gl.POINTS, 0, SIDE * SIDE);
      gl.disable(gl.BLEND);
      gl.bindVertexArray(null);
    },
    draw(radius: number, tip: number) {
      const x = lit ? pointer.stroke.toX : pointer.x;
      const y = ctx.height - (lit ? pointer.stroke.toY : pointer.y);
      const scale = Math.min(ctx.dpr, radius / 220);
      const reach = 2 * radius * reachOf(tip);
      show.use(ctx.width, ctx.height);
      gl.uniform2f(show.uniform('tip'), x, y);
      gl.uniform4f(show.uniform('burner'), scale, flame, time, reach);
      const area = Math.ceil(Math.max(180 * scale, reach + 3));
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(Math.floor(x) - area, Math.floor(y) - area, 2 * area + 2, 2 * area + 2);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      show.draw();
      gl.disable(gl.BLEND);
      gl.disable(gl.SCISSOR_TEST);
    },
    dispose() {
      cells.dispose();
      warm.dispose();
      show.dispose();
      gl.deleteProgram(open);
      gl.deleteVertexArray(vao);
    },
  };
}
