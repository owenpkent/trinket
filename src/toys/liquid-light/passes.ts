/*
 * The shaders, one for each pass over the dish.
 *
 * Places are in heights of the dish: y goes up from 0 to 1 and x from 0 to uWide.
 * A dye is how much red, green and blue light it takes away, so dyes add up where
 * they meet, and the light that is left is exp(-dye).
 *
 * The oil and the water each have a dye of their own everywhere, also where the
 * other liquid is. Only `phase` says which of the two is there. That keeps the
 * colours from ever leaking across the edge between them.
 */

const HEAD = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform vec2 uSize;
uniform float uWide, uDt, uTime, uSeed;
#define uv (gl_FragCoord.xy / uSize)

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
             mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
`;

/** What is poured in: along the hand's way, and the toy's own drops. */
const POURED = `
uniform vec4 uWay;      // the hand's way in this tick, from xy to zw
uniform vec2 uPour;     // 1 while it pours, and how wide
uniform vec4 uDye;      // what it pours, and 1 for oil
uniform vec4 uDrop;     // the toy's own drop: place, radius, and 1 while it falls
uniform vec4 uDropDye;
float fromWay(vec2 p) {
  vec2 d = uWay.zw - uWay.xy;
  float t = clamp(dot(p - uWay.xy, d) / max(dot(d, d), 1e-9), 0.0, 1.0);
  return length(p - uWay.xy - d * t);
}
`;

/** Catmull-Rom, in five reads. The chip's own filter blurs thin streaks away in seconds. */
const CUBIC = `
vec4 cubic(sampler2D t, vec2 u) {
  vec2 size = vec2(textureSize(t, 0)), p = u * size - 0.5, i = floor(p), f = p - i;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f), w12 = w1 + w2;
  vec2 t0 = (i - 0.5) / size, t3 = (i + 2.5) / size, t12 = (i + 0.5 + w2 / w12) / size;
  vec4 s = texture(t, t12) * w12.x * w12.y
         + texture(t, vec2(t12.x, t0.y)) * w12.x * w0.y + texture(t, vec2(t0.x, t12.y)) * w0.x * w12.y
         + texture(t, vec2(t3.x, t12.y)) * w3.x * w12.y + texture(t, vec2(t12.x, t3.y)) * w12.x * w3.y;
  return s / (w12.x * w12.y + w12.x * w0.y + w0.x * w12.y + w3.x * w12.y + w12.x * w3.y);
}
`;

/**
 * Half floats, rounded up or down by chance. Left to the graphics chip they may all
 * go down, and sixty times a second that bleaches the whole dish within minutes.
 */
const KEEP = `
vec3 keep(vec3 v) {
  v = max(v, vec3(1e-4));
  vec3 step_ = exp2(floor(log2(v)) - 10.0);
  vec2 q = gl_FragCoord.xy + fract(uTime * 7.13) * 311.0;
  vec3 chance = vec3(hash(q * 0.731), hash(q * 0.417 + 3.1), hash(q * 0.913 + 7.7));
  return floor(v / step_ + chance) * step_;
}
`;

/** A dish as it is poured: marbled already, by bending the space that noise is read in. */
const SCENE = `
uniform float uScale, uCells, uPink;
float fbm(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { s += a * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.1; a *= 0.5; }
  return s;
}
float oilAt(vec2 p) {
  vec2 q = p * 1.15 * uScale + uSeed * 3.7;
  vec2 w = vec2(fbm(q + 3.1), fbm(q + 9.7)) - 0.5;
  float sheet = noise(q + w * 1.5) - mix(0.56, 0.52, uCells);
  vec2 c = p * 5.0 * uScale + uSeed, i = floor(c);
  float drop = -1.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 k = i + vec2(x, y);
    if (hash(k + 5.0) < mix(0.84, 0.5, uCells)) continue;
    vec2 at = k + 0.25 + 0.5 * vec2(hash(k + 1.0), hash(k + 2.0));
    drop = max(drop, mix(0.17, 0.44, hash(k + 9.0)) - length(c - at));
  }
  return max(sheet * 1.1, drop * 0.2);
}
vec3 waterDye(vec2 p) {
  vec2 q = p * 1.3 * uScale + uSeed * 1.3;
  vec2 a = vec2(fbm(q), fbm(q + 5.2)) - 0.5;
  vec2 b = vec2(fbm(q + 3.5 * a + 1.7), fbm(q + 3.5 * a + 8.3)) - 0.5;
  float n = fbm(q * 1.4 + 5.0 * b), m = fbm(q * 0.9 + 3.0 * a + 13.0), fine = fbm(q * 5.0 + 11.0 * b);
  float blue = 0.22 + 1.9 * smoothstep(0.32, 0.62, m) * (0.55 + 0.9 * fine);
  blue *= 1.0 - 0.6 * smoothstep(0.55, 0.68, n);
  float yellow = 1.25 * smoothstep(0.46, 0.60, n) * (0.35 + 1.1 * fine)
               + 0.7 * (1.0 - smoothstep(0.3, 0.42, m)) * smoothstep(0.4, 0.6, fbm(q * 0.8 + 21.0));
  return blue * vec3(2.21, 0.64, 0.03) + yellow * vec3(0.0, 0.12, 2.6);
}
vec3 oilDye(vec2 p) {
  vec2 q = p * 1.5 * uScale + uSeed * 2.1;
  vec2 a = vec2(fbm(q + 2.0), fbm(q + 7.0)) - 0.5;
  float n = fbm(q * 0.8 + 2.4 * a), fine = fbm(q * 3.0 + 6.0 * a + 30.0);
  float heat = clamp((n - 0.26) * 3.3 + (fine - 0.47) * 0.8, 0.0, 1.35);
  return smoothstep(0.02, 0.45, heat) * vec3(0.0, 0.1, 2.4)
       + smoothstep(0.35, 0.8, heat) * vec3(0.0, 0.85, 0.6)
       + smoothstep(0.75, 1.25, heat) * vec3(0.06, 1.7, 0.6);
}
`;

export const POUR_PHASE =
  HEAD +
  SCENE +
  `out vec4 o;
void main() { o = vec4(smoothstep(-0.012, 0.012, oilAt(uv * vec2(uWide, 1.0)))); }`;

export const POUR_DYES =
  HEAD +
  SCENE +
  `layout(location = 0) out vec4 water;
layout(location = 1) out vec4 oil;
void main() {
  vec2 p = uv * vec2(uWide, 1.0);
  vec3 w = waterDye(p), l = oilDye(p);
  water = vec4(uPink > 0.5 ? w.gbr : w, 1.0);
  oil = vec4(uPink > 0.5 ? l.gbr : l, 1.0);
}`;

/** The oil and both dyes at the size of the flow, for whatever needs a smooth or a mean one. */
export const SHRINK =
  HEAD +
  `uniform sampler2D uPhase, uWater, uOil;
layout(location = 0) out vec4 a;
layout(location = 1) out vec4 b;
void main() {
  float s = 0.0;
  for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++)
    s += texture(uPhase, uv + (vec2(x, y) - 1.5) * 0.8 / uSize).x;
  a = vec4(s / 16.0, texture(uWater, uv).rgb);
  b = vec4(texture(uOil, uv).rgb, 1.0);
}`;

export const FLOW =
  HEAD +
  POURED +
  `uniform sampler2D uVel, uSmall;
uniform float uWarmth;
uniform vec3 uStir;     // how fast the hand goes, and how much of that the liquid takes over
out vec4 o;
const float DRAG = 1.6, TENSION = 0.8;
float oil(vec2 u) { return textureLod(uSmall, u, 0.0).x; }
vec2 slope(vec2 u, vec2 t) {
  return vec2(oil(u + vec2(t.x, 0)) - oil(u - vec2(t.x, 0)), oil(u + vec2(0, t.y)) - oil(u - vec2(0, t.y)));
}
vec2 facing(vec2 u, vec2 t) { vec2 g = slope(u, t); return g / (length(g) + 0.06); }
float drift(vec2 p) {
  return noise(p * 1.7 + vec2(uTime * 0.05, 3.0)) + 0.45 * noise(p * 3.9 + vec2(9.0, -uTime * 0.07));
}
void main() {
  vec2 dish = vec2(uWide, 1.0), t = 1.0 / uSize, p = uv * dish;
  vec2 v = texture(uVel, uv - uDt * texture(uVel, uv).xy / dish).xy;
  // Between two plates of glass a liquid stops almost as soon as it is let go of.
  v *= exp(-DRAG * uDt);
  // The skin of the oil pulls its edges round.
  float bend = 0.5 * (facing(uv + vec2(t.x, 0), t).x - facing(uv - vec2(t.x, 0), t).x
                    + facing(uv + vec2(0, t.y), t).y - facing(uv - vec2(0, t.y), t).y);
  v -= TENSION * uDt * clamp(bend, -0.3, 0.3) * slope(uv, t);
  // The lamp warms it: slow eddies that never settle.
  const float e = 0.01;
  vec2 eddy = vec2(drift(p + vec2(0, e)) - drift(p - vec2(0, e)), drift(p - vec2(e, 0)) - drift(p + vec2(e, 0)));
  v += uWarmth * 0.016 * eddy / (2.0 * e) * DRAG * uDt;
  float d = fromWay(p) / 0.10;
  v = mix(v, uStir.xy, uStir.z * exp(-d * d));
  v *= smoothstep(vec2(0.0), 2.5 * t, min(uv, 1.0 - uv));
  o = vec4(v, 0.0, 1.0);
}`;

export const DIVERGE =
  HEAD +
  POURED +
  `uniform sampler2D uVel;
uniform vec3 uPress;    // where the glass is pressed, and how hard. Less than 0 lifts it.
out vec4 o;
void main() {
  vec2 t = 1.0 / uSize, p = uv * vec2(uWide, 1.0);
  float d = 0.5 * (texture(uVel, uv + vec2(t.x, 0)).x - texture(uVel, uv - vec2(t.x, 0)).x
                 + texture(uVel, uv + vec2(0, t.y)).y - texture(uVel, uv - vec2(0, t.y)).y);
  // What is pressed or poured pushes everything outward from there.
  float a = length(p - uPress.xy) / 0.20, b = fromWay(p) / uPour.y, c = length(p - uDrop.xy) / uDrop.z;
  d -= t.y * (uPress.z * exp(-a * a) + 1.6 * uPour.x * exp(-b * b) + 0.9 * uDrop.w * exp(-c * c));
  o = vec4(d);
}`;

export const PRESSURE =
  HEAD +
  `uniform sampler2D uP, uDiv;
out vec4 o;
void main() {
  vec2 t = 1.0 / uSize;
  o = vec4(0.25 * (texture(uP, uv + vec2(t.x, 0)).x + texture(uP, uv - vec2(t.x, 0)).x
                 + texture(uP, uv + vec2(0, t.y)).x + texture(uP, uv - vec2(0, t.y)).x - texture(uDiv, uv).x));
}`;

export const PROJECT =
  HEAD +
  `uniform sampler2D uVel, uP;
out vec4 o;
void main() {
  vec2 t = 1.0 / uSize;
  vec2 g = vec2(texture(uP, uv + vec2(t.x, 0)).x - texture(uP, uv - vec2(t.x, 0)).x,
                texture(uP, uv + vec2(0, t.y)).x - texture(uP, uv - vec2(0, t.y)).x);
  o = vec4(texture(uVel, uv).xy - 0.5 * g, 0.0, 1.0);
}`;

export const MOVE_PHASE =
  HEAD +
  POURED +
  CUBIC +
  KEEP +
  `uniform sampler2D uVel, uPhase;
out vec4 o;
float round_(float d, float r) { return 1.0 - smoothstep(r - 0.004, r + 0.004, d); }
void main() {
  vec2 dish = vec2(uWide, 1.0), p = uv * dish;
  float f = clamp(cubic(uPhase, uv - uDt * texture(uVel, uv).xy / dish).x, 0.0, 1.0);
  f = mix(f, uDye.w, uPour.x * round_(fromWay(p), uPour.y));
  f = mix(f, uDropDye.w, uDrop.w * round_(length(p - uDrop.xy), uDrop.z));
  o = vec4(keep(vec3(f)).x);
}`;

/** Pulls the oil and the water apart again: spread a little, and squeeze back across the edge. */
export const SEPARATE =
  HEAD +
  KEEP +
  `uniform sampler2D uPhase, uSmall;
uniform float uOilShare;
out vec4 o;
float across(float slope, vec2 g, float a, float b) {
  return 1.3 * slope - 0.25 * (a + b) * (2.0 - a - b) * slope / (length(g) + 0.01);
}
void main() {
  ivec2 i = ivec2(gl_FragCoord.xy), m = textureSize(uPhase, 0) - 1;
  float f[9];
  for (int y = 0; y < 3; y++) for (int x = 0; x < 3; x++)
    f[y * 3 + x] = texelFetch(uPhase, clamp(i + ivec2(x - 1, y - 1), ivec2(0), m), 0).x;
  vec2 r = vec2(f[5] - f[4], (f[7] + f[8] - f[1] - f[2]) * 0.25);
  vec2 l = vec2(f[4] - f[3], (f[6] + f[7] - f[0] - f[1]) * 0.25);
  vec2 u = vec2((f[5] + f[8] - f[3] - f[6]) * 0.25, f[7] - f[4]);
  vec2 d = vec2((f[2] + f[5] - f[0] - f[3]) * 0.25, f[4] - f[1]);
  float s = across(r.x, r, f[4], f[5]) - across(l.x, l, f[3], f[4])
          + across(u.y, u, f[4], f[7]) - across(d.y, d, f[1], f[4]);
  float k = f[4], edge = k * (1.0 - k);
  // What is nearly one liquid becomes it, or thin spots inside would gather into speckle.
  k += 0.16 * edge * (2.0 * k - 1.0);
  // Drops are lost and poured in, so the whole goes back, slowly, to its share of oil.
  k += 0.6 * clamp(uOilShare - textureLod(uSmall, vec2(0.5), 12.0).x, -0.02, 0.02) * edge;
  o = vec4(min(keep(vec3(clamp(k + 0.15 * s, 0.0, 1.0))).x, 1.0));
}`;

export const MOVE_DYES =
  HEAD +
  POURED +
  CUBIC +
  KEEP +
  `uniform sampler2D uVel, uWater, uOil, uSmall, uSmallOil, uFreshWater, uFreshOil;
layout(location = 0) out vec4 water;
layout(location = 1) out vec4 oil;
// Stirred for long enough, any colours become one. So new colour seeps in: quickly where
// a dish has gone flat, and everywhere else so slowly that it takes minutes to show.
vec3 seep(vec3 v, vec3 mean, vec3 fresh) {
  float dull = 1.0 - smoothstep(0.2, 1.0, length(v - mean));
  return mix(v, fresh, uDt * (dull / 14.0 + 0.002));
}
// A sharp filter overshoots, and what overshoots every tick grows into noise.
vec3 within(sampler2D t, vec2 u, vec3 v) {
  ivec2 m = textureSize(t, 0) - 1, i = ivec2(floor(u * vec2(m + 1) - 0.5));
  vec3 a = texelFetch(t, clamp(i, ivec2(0), m), 0).rgb, b = texelFetch(t, clamp(i + ivec2(1, 0), ivec2(0), m), 0).rgb;
  vec3 c = texelFetch(t, clamp(i + ivec2(0, 1), ivec2(0), m), 0).rgb, d = texelFetch(t, clamp(i + 1, ivec2(0), m), 0).rgb;
  return clamp(v, min(min(a, b), min(c, d)), max(max(a, b), max(c, d)));
}
float soft(float d, float r) { return 1.0 - smoothstep(r * 0.75, r * 1.15, d); }
void main() {
  vec2 dish = vec2(uWide, 1.0), p = uv * dish, from = uv - uDt * texture(uVel, uv).xy / dish;
  vec3 w = within(uWater, from, cubic(uWater, from).rgb), l = texture(uOil, from).rgb;
  vec2 q = uv + 0.13 * vec2(sin(uTime * 0.031), cos(uTime * 0.023));
  q = 1.0 - abs(1.0 - mod(q, 2.0));
  w = seep(w, textureLod(uSmall, vec2(0.5), 12.0).yzw, texture(uFreshWater, q).rgb);
  l = seep(l, textureLod(uSmallOil, vec2(0.5), 12.0).rgb, texture(uFreshOil, q).rgb);
  float h = uPour.x * soft(fromWay(p), uPour.y), d = uDrop.w * soft(length(p - uDrop.xy), uDrop.z);
  w = mix(w, uDye.rgb, h * (1.0 - uDye.w));
  l = mix(l, uDye.rgb, h * uDye.w);
  w = mix(w, uDropDye.rgb, d * (1.0 - uDropDye.w));
  l = mix(l, uDropDye.rgb, d * uDropDye.w);
  water = vec4(keep(w), 1.0);
  oil = vec4(keep(l), 1.0);
}`;

/** The first of the points are bubbles, and the rest are specks. */
export const BUBBLES = 14;
export const POINTS = 90;

/** Where each bubble and speck is: place, radius, and 1 for a bubble. */
export const MOVE_POINTS =
  HEAD +
  `uniform sampler2D uVel, uPoints;
uniform float uStart;
out vec4 o;
void main() {
  ivec2 i = ivec2(gl_FragCoord.xy);
  vec4 b = texelFetch(uPoints, i, 0);
  vec2 dish = vec2(uWide, 1.0);
  if (uStart > 0.5) {
    float k = float(i.x) * 1.618 + uSeed * 7.0 + 0.37, s = hash(vec2(k, 3.0));
    bool bubble = i.x < ${BUBBLES};
    b.xy = fract(sin(vec2(k * 12.9898, k * 78.233 + 1.0)) * vec2(43758.5453, 24634.6345)) * dish;
    b.zw = bubble ? vec2(mix(0.010, 0.034, s * s), 1.0) : vec2(mix(0.0012, 0.004, s * s), 0.0);
  }
  b.xy = clamp(b.xy + uDt * texture(uVel, b.xy / dish).xy, vec2(0.005), dish - 0.005);
  o = b;
}`;

/* On screen the dish is as large as it has to be to fill the canvas, and the rest is out of view. */

export const POINT_VERTEX = `#version 300 es
precision highp float;
uniform sampler2D uPoints;
uniform float uWide, uTall;   // uTall is the height of the dish in pixels
uniform vec2 uView;           // the share of the dish in view
flat out float vBubble, vSize;
void main() {
  vec4 b = texelFetch(uPoints, ivec2(gl_VertexID, 0), 0);
  vBubble = b.w;
  vSize = max(2.0, 2.0 * b.z * uTall);
  gl_PointSize = vSize;
  gl_Position = vec4((b.xy / vec2(uWide, 1.0) * 2.0 - 1.0) / uView, 0.0, 1.0);
}`;

export const POINT_FRAGMENT = `#version 300 es
precision highp float;
flat in float vBubble, vSize;
out vec4 o;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float d = length(q), px = 2.0 / vSize;
  if (vBubble < 0.5) {
    o = vec4(0.02, 0.03, 0.05, 1.0) * 0.85 * (1.0 - smoothstep(0.6, 0.6 + 2.0 * px, d));
    return;
  }
  float all = 1.0 - smoothstep(0.96 - px, 0.96, d), ring = smoothstep(0.55, 0.86, d) * all;
  vec2 s = q + vec2(0.25, 0.3);
  float white = (all - ring) * (0.28 + 0.5 * exp(-14.0 * dot(s, s)));
  o = vec4(vec3(0.93, 0.98, 1.0) * white, ring * 0.93 + white);
}`;

export const SHOW =
  HEAD +
  CUBIC +
  `uniform sampler2D uPhase, uSmall, uWater, uOil;
uniform vec2 uView;
uniform float uTall, uPink, uLamp;
uniform vec3 uPressed;    // where the glass is pressed, and how far down it is
uniform vec4 uCursor;     // place, radius, and how much of it shows
uniform vec3 uCursorDye;
out vec4 o;

vec3 dish(vec2 u, float blur) {
  vec2 wide = vec2(uWide, 1.0), t = 1.0 / vec2(textureSize(uPhase, 0));
  float f = cubic(uPhase, u).x, around = textureLod(uSmall, u, 0.0).x;
  vec2 g = 0.5 * vec2(cubic(uPhase, u + vec2(t.x, 0)).x - cubic(uPhase, u - vec2(t.x, 0)).x,
                      cubic(uPhase, u + vec2(0, t.y)).x - cubic(uPhase, u - vec2(0, t.y)).x);
  float cell = t.y * uTall, steep = length(g), s = uTall / 720.0;
  // How far into the oil this is, in pixels. A grid far coarser than the screen still has a clean edge.
  float d = (f - 0.5) / max(steep / cell, 0.02 / cell);
  vec2 n = g / (steep + 1e-4);
  // The round edge of the oil is a lens: it bends what is behind it.
  float lens = exp(-d * d / (90.0 * s * s)) * smoothstep(0.0, 0.05, steep);
  vec2 b = u + n * lens * 7.0 * s / (uTall * wide);
  vec3 w = texture(uWater, b).rgb, l = texture(uOil, b).rgb;
  float side = 0.5 + 0.5 * dot(n, normalize(vec2(-0.8, 0.6))), soft = 0.8 + blur;
  float oil = smoothstep(-soft, soft, d + 1.5 * s), water = 1.0 - smoothstep(-soft, soft, d - 1.5 * s);
  // One liquid lies a little over the other, and there both dyes take their light away.
  float under = smoothstep(0.06, 0.5, around) * (1.0 - oil) * (0.12 + 0.88 * side * side)
              * (0.35 + 1.1 * noise(u * wide * 3.0 + uSeed));
  float over = (1.0 - smoothstep(0.5, 0.88, around)) * (1.0 - water) * 0.18;
  vec3 dye = l * max(oil, under) + w * max(water, over) + vec3(0.9, 0.7, 0.35) * under * under;
  // Pressed thin, it lets more light through.
  float p = length(u * wide - uPressed.xy) / 0.24;
  dye *= 1.0 - 0.45 * uPressed.z * exp(-p * p);
  vec3 light = vec3(0.90, 0.955, 1.0) * (1.03 - 0.32 * dot(uv - 0.5, uv - 0.5));
  vec3 c = light * exp(-dye);
  // At its steepest the edge lets nothing through, and beside that it gathers the light.
  float there = smoothstep(0.0, 0.12, steep);
  float rim = (d - 0.5 * s) / (mix(1.5, 4.2, side) * s + blur), glint = (d - 7.0 * s) / (2.2 * s + blur);
  c *= 1.0 - mix(0.62, 0.95, side) * exp(-rim * rim) * there;
  c += 0.22 * exp(-glint * glint) * (1.0 - side) * there * light;
  // Oil stands up from the dish: lit on the shoulder toward the lamp, and shading the
  // water on its far side.
  float beside = max(-d, 0.0) / (13.0 * s), shoulder = exp(-max(d, 0.0) / (15.0 * s)) * oil * there;
  c *= 1.0 - 0.45 * exp(-beside * beside) * (1.0 - oil) * side * there;
  c *= 1.0 + 0.35 * shoulder * dot(-n, normalize(vec2(-0.7, 0.7)));
  // The dye has folds, lit from the same side. Measured over a share of the dish and not
  // of the grid, so Fine detail does not flatten them.
  vec2 e = vec2(-1.0, 1.0) * 0.0037 / wide;
  vec3 fold = mix(texture(uWater, u - e).rgb - texture(uWater, u + e).rgb,
                  texture(uOil, u - e).rgb - texture(uOil, u + e).rgb, oil);
  return c * (1.0 + clamp(0.3 * dot(fold, vec3(1.0)), -0.22, 0.22));
}

void main() {
  vec2 u = 0.5 + (uv - 0.5) * uView, wide = vec2(uWide, 1.0);
  vec3 c = dish(u, uLamp * 1.6);
  if (uPink > 0.5) {
    // Two lamps on one wall in a dark room: each picture is deep, and they add. The
    // second is this same dish turned, close up and out of focus, with other dyes.
    vec2 v = fract(mat2(0.80, 0.60, -0.60, 0.80) * (u - 0.5) * wide * 0.42 / wide + 0.5);
    vec3 far = vec3(0.0);
    for (int i = 0; i < 12; i++) {
      float a = float(i) * 2.4;
      vec2 k = v + vec2(cos(a), sin(a)) * sqrt(float(i) + 0.5) * 0.0045 / wide;
      far += exp(-mix(texture(uWater, k).rgb, texture(uOil, k).rgb, textureLod(uSmall, k, 0.0).x).brg);
    }
    c = min(pow(c, vec3(1.9)) * 0.86 + pow(far / 12.0, vec3(3.2)) * 0.62, 1.0);
  }
  if (uLamp > 0.5) {
    vec2 q = (uv - 0.5) * vec2(uSize.x / uSize.y, 1.0);
    c = pow(c, vec3(1.15)) * vec3(1.06, 0.97, 0.84) * (1.12 - 0.62 * min(dot(q, q), 1.2));
  }
  // The bottle in the hand: a ring as wide as it pours, in its colour.
  float r = (length(u * wide - uCursor.xy) - uCursor.z) * uTall, s = max(1.0, uTall / 720.0);
  c = mix(c, vec3(0.02), uCursor.w * 0.7 * (1.0 - smoothstep(2.6 * s, 3.8 * s, abs(r))));
  c = mix(c, exp(-uCursorDye), uCursor.w * (1.0 - smoothstep(1.3 * s, 2.3 * s, abs(r))));
  o = vec4(c, 1.0);
}`;
