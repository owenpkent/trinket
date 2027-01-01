import {
  createFullscreenShader,
  createProgram,
  createRenderTarget,
  type RenderTarget,
  type Fit,
  type ToyGLContext,
} from '@sdk';

// One row per simulation tick. A drop only needs its launch state. Keeping it
// on the GPU avoids a synchronous readback of the paint under each drop.
const SAMPLES = 128;
// Even the longest flight and its impact fit in 22 ticks. Older drops
// have been painted into a single texture fixed to the worktop.
const TICKS = 24;
const SIDE = 1536;
const RADII = 5;

const release = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D film;
uniform sampler2D velocity;
uniform vec3 rotation;
uniform vec2 tilt;
uniform bool flowing;
uniform float sequence;
layout(location=0) out vec4 launch;
layout(location=1) out vec4 dye;

void main() {
  launch = dye = vec4(0.);
  if (!flowing) return;
  // Jitter the probes around the rim. A narrow tongue of paint can pass
  // between fixed probes forever, particularly with the motor stopped.
  vec3 seed = fract(vec3(gl_FragCoord.x, sequence, gl_FragCoord.x) * vec3(.1031,.1030,.0973));
  seed += dot(seed, seed.yzx + 33.33);
  vec3 noise = fract((seed.xxy + seed.yzz) * seed.zyx);
  float a = 6.2831853 * (gl_FragCoord.x + noise.x - .5) / ${SAMPLES}.;
  vec2 n = vec2(cos(a), sin(a));
  vec4 motion = texture(velocity, .5 + .5 * n);
  vec2 drift = motion.xy + motion.zw + tilt;
  float outward = dot(n, drift);
  if (outward <= 0.) return;
  // Sample halfway through the strip that crosses the edge this tick.
  vec4 ink = texture(film, .5 + .499 * n - .5 * drift);
  if (ink.a < .06 || noise.y > min(.24, 54. * outward * ink.a)) return;

  // Convert the relative velocity from plate widths to radii. After
  // takeoff a drop keeps the rim's tangential speed even if we brake.
  mat2 world = mat2(rotation.x, rotation.y, -rotation.y, rotation.x);
  vec2 tangent = vec2(-n.y, n.x);
  vec2 v = 2. * drift + rotation.z * tangent;
  v += (.003 + .009 * noise.x) * n;
  launch = vec4(world * n, world * v);
  float radius = (.004 + .014 * noise.z * noise.z * noise.z) * sqrt(ink.a);
  dye = vec4(ink.rgb / ink.a, radius);
}`;

const vertex = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D launches;
uniform sampler2D drops;
uniform vec3 plate;
uniform vec2 resolution;
uniform float newest;
uniform bool deposit;
uniform vec4 wells;
out vec4 colour;
out vec2 axis;
out float stretch;
out float width;

void main() {
  ivec2 size = textureSize(drops, 0);
  ivec2 cell = ivec2(gl_VertexID % size.x, gl_VertexID / size.x);
  vec4 drop = texelFetch(drops, cell, 0);
  float age = mod(newest - float(cell.y), float(size.y));
  float landing = 8. + 12. * fract(float(gl_VertexID) * .618034);
  // Stamp once, on the first full tick after the drop flattens. Only
  // airborne drops are drawn with the screen's interpolated clock.
  float impact = floor(landing) + 2.;
  bool visible = deposit ? age == impact : age < impact;
  if (!visible || drop.w == 0.) {
    gl_Position = vec4(2.,2.,0.,1.);
    gl_PointSize = 1.;
    return;
  }
  vec4 start = texelFetch(launches, cell, 0);
  vec2 v = start.zw;
  // Seen from above, the drop travels in a straight line until it hits
  // the worktop. It flattens into a wider, round speck on impact.
  // Air resistance slows a hard flick before it can overshoot the
  // worktop. Use the same path in flight and for the permanent mark.
  // Allow one radius for the plate, one for free flight and .05 for
  // the flattened drop. Extra travel approaches the remaining margin.
  float margin = .5 * ${RADII}. - 2.05;
  float speed = length(v);
  axis = v / max(speed, 1e-6);
  float travel = speed * min(age, landing);
  float extra = max(0., travel - 1.);
  vec2 position = start.xy + axis * (min(travel, 1.) + margin * extra / (margin + extra));
  vec2 pos = plate.xy + plate.z * position;
  float wet = smoothstep(landing - 1., landing + 1., age);
  float opacity = 1.;
  if (!deposit && wells.z + wells.w > 0.) {
    vec2 d = pos - wells.xy;
    float i = clamp(round(dot(d, wells.zw) / dot(wells.zw, wells.zw)), 0., 7.);
    opacity *= smoothstep(.52, .78, length(d - i * wells.zw) / length(wells.zw));
  }
  colour = vec4(drop.rgb, opacity * (1. - .24 * wet));
  stretch = 1. + min(3.8, 55. * speed) * (1. - wet);
  float radius = deposit ? ${SIDE}. / ${RADII}. : plate.z;
  width = max(1., radius * drop.w) * (1. + .35 * wet);
  gl_PointSize = 2. * (width * stretch + 1.);
  vec2 clip = deposit ? 2. * position / ${RADII}. : 2. * pos / resolution - 1.;
  gl_Position = vec4(clip * vec2(1.,-1.), 0., 1.);
}`;

const fragment = `#version 300 es
precision highp float;
in vec4 colour;
in vec2 axis;
in float stretch;
in float width;
out vec4 result;

void main() {
  vec2 p = (gl_PointCoord * 2. - 1.) * (stretch + 1. / width);
  // Pull a taper behind the round leading bead while it is in flight.
  float along = dot(axis, p) / stretch;
  float tail = (1. - 1. / stretch) * smoothstep(-.4, .9, -along);
  p = (p - axis * along * stretch) / (1. - .77 * tail) + axis * along;
  float d = length(p);
  float alpha = colour.a * (1. - smoothstep(1. - .65 / width, 1. + .65 / width, d));
  float glint = 1. - smoothstep(.06, .38, length(p + vec2(.27,.35)));
  vec3 rgb = colour.rgb * (1.12 - .27 * d) + .62 * glint;
  result = vec4(rgb * alpha, alpha);
}`;

export function createSpray(ctx: ToyGLContext) {
  const { gl } = ctx;
  const history = createRenderTarget(gl, {
    width: SAMPLES,
    height: TICKS,
    formats: ['rgba16f', 'rgba16f'],
    filter: 'nearest',
  });
  // Size this once in plate radii, independent of window layout. A
  // resize can reveal old splashes without stretching or losing them.
  const ground = createRenderTarget(gl, { width: SIDE, height: SIDE, formats: ['rgba16f'] });
  const emit = createFullscreenShader(gl, release);
  const points = createProgram(gl, vertex, fragment);
  const vao = gl.createVertexArray();
  const newest = gl.getUniformLocation(points, 'newest');
  const deposit = gl.getUniformLocation(points, 'deposit');
  const plate = gl.getUniformLocation(points, 'plate');
  const resolution = gl.getUniformLocation(points, 'resolution');
  const wells = gl.getUniformLocation(points, 'wells');
  gl.useProgram(points);
  gl.uniform1i(gl.getUniformLocation(points, 'launches'), 0);
  gl.uniform1i(gl.getUniformLocation(points, 'drops'), 1);
  let row = 0;
  let remaining = 0;
  let sequence = 0;

  const paintDrops = (stamp: boolean, alpha: number): void => {
    gl.useProgram(points);
    gl.bindVertexArray(vao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, history.textures[0]);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, history.textures[1]);
    gl.uniform1f(newest, row + alpha);
    gl.uniform1i(deposit, Number(stamp));
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.POINTS, 0, SAMPLES * TICKS);
    gl.disable(gl.BLEND);
  };

  return {
    ground,
    groundScale: 1 / RADII,
    layout(fit: Fit, radius: number, wellX: number, wellY: number, across: number, down: number) {
      gl.useProgram(points);
      gl.uniform3f(plate, fit.x, fit.y, radius);
      gl.uniform2f(resolution, ctx.width, ctx.height);
      gl.uniform4f(wells, wellX, wellY, across, down);
    },
    update(
      film: RenderTarget,
      velocity: RenderTarget,
      angle: number,
      turn: number,
      flowing: boolean,
      tiltX: number,
      tiltY: number,
    ) {
      remaining = flowing ? TICKS : Math.max(0, remaining - 1);
      if (!remaining) return;
      // Keep writing empty rows while the last drops land, so a new
      // pour cannot bring back an old spray.
      row = (row + 1) % TICKS;
      history.bind();
      emit.use(SAMPLES, 1);
      gl.viewport(0, row, SAMPLES, 1);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, film.textures[0]);
      gl.uniform1i(emit.uniform('film'), 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, velocity.textures[0]);
      gl.uniform1i(emit.uniform('velocity'), 1);
      gl.uniform3f(emit.uniform('rotation'), Math.cos(angle), Math.sin(angle), turn);
      gl.uniform1i(emit.uniform('flowing'), Number(flowing));
      gl.uniform2f(emit.uniform('tilt'), tiltX, tiltY);
      // Vary the landing sites independently of the short history ring.
      sequence = (sequence + 1) % 4096;
      gl.uniform1f(emit.uniform('sequence'), sequence);
      emit.draw();

      ground.bind();
      gl.viewport(0, 0, SIDE, SIDE);
      paintDrops(true, 0);
    },
    draw(alpha: number) {
      if (remaining) paintDrops(false, alpha);
    },
    clear() {
      remaining = 0;
      history.bind();
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      ground.bind();
      gl.clear(gl.COLOR_BUFFER_BIT);
    },
    dispose() {
      history.dispose();
      ground.dispose();
      emit.dispose();
      gl.deleteProgram(points);
      gl.deleteVertexArray(vao);
    },
  };
}
