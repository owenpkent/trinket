/*
 * The shaders, one for each pass over the sky.
 *
 * Places are in heights of the sky: y goes up from 0 to 1 and x from 0 to uRound,
 * where it comes round to 0 again. Every texture repeats across, so nothing here
 * has to think about the join except what measures a distance.
 *
 * The textures do not hold the sky as it is seen but as the wind carries it: the
 * whole of it slides across the window, and the flow in it is only what a hand
 * added. Still air therefore moves nothing from cell to cell, and a cloud keeps its
 * shape for minutes. Moved through the grid by the wind it would be a smear in one.
 */

/** How many blobs of its own the sky can lay down in one tick. */
export const BLOBS = 12;

const HEAD = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform vec2 uSize;
uniform float uRound, uDt, uTime;
#define uv (gl_FragCoord.xy / uSize)

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
// Noise that comes round again after so many cells across, as the sky does.
float noise(vec2 p, float cells) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float l = mod(i.x, cells), r = mod(i.x + 1.0, cells);
  return mix(mix(hash(vec2(l, i.y)), hash(vec2(r, i.y)), f.x),
             mix(hash(vec2(l, i.y + 1.0)), hash(vec2(r, i.y + 1.0)), f.x), f.y);
}
// From a to p the short way round.
vec2 between(vec2 p, vec2 a) {
  vec2 d = p - a;
  d.x = mod(d.x + 0.5 * uRound, uRound) - 0.5 * uRound;
  return d;
}
`;

/** What the hand does in this tick, along its way. */
const HAND = `
uniform vec4 uWay;   // the hand's way in this tick, from xy to zw
uniform vec2 uHand;  // 1 while it puffs and -1 while it wipes, and how wide
float fromWay(vec2 p) {
  vec2 d = uWay.zw - uWay.xy, q = between(p, uWay.xy);
  float t = clamp(dot(q, d) / max(dot(d, d), 1e-9), 0.0, 1.0);
  return length(q - d * t);
}
`;

/** The air a hand has set moving: carried along by itself, and slowing. */
export const FLOW =
  HEAD +
  HAND +
  `uniform sampler2D uVel;
uniform vec3 uStir;  // how fast the hand goes, and how much of that the air takes
out vec4 o;
void main() {
  vec2 p = uv * vec2(uRound, 1.0);
  vec2 v = texture(uVel, uv).xy;
  // Read between four cells and not at one. The pressure below cannot see a flow
  // that turns about from each cell to the next, and it would grow into a chequer.
  vec2 back = uv - v * uDt / vec2(uRound, 1.0), e = 0.5 / uSize;
  v = 0.25 * (texture(uVel, back + e).xy + texture(uVel, back - e).xy
            + texture(uVel, back + vec2(e.x, -e.y)).xy + texture(uVel, back - vec2(e.x, -e.y)).xy);
  v *= exp(-1.2 * uDt);
  float close = 1.0 - smoothstep(0.0, uHand.y * 2.4, fromWay(p));
  v += (uStir.xy - v) * uStir.z * close;
  // Nothing blows out through the top of the sky, or into the ground.
  v.y *= smoothstep(0.0, 0.05, uv.y) * (1.0 - smoothstep(0.95, 1.0, uv.y));
  o = vec4(v, 0.0, 1.0);
}`;

export const DIVERGE =
  HEAD +
  `uniform sampler2D uVel;
out vec4 o;
void main() {
  vec2 e = 1.0 / uSize;
  float l = texture(uVel, uv - vec2(e.x, 0.0)).x, r = texture(uVel, uv + vec2(e.x, 0.0)).x;
  float b = texture(uVel, uv - vec2(0.0, e.y)).y, t = texture(uVel, uv + vec2(0.0, e.y)).y;
  o = vec4(0.5 * (r - l + t - b));
}`;

export const PRESSURE =
  HEAD +
  `uniform sampler2D uP, uDiv;
out vec4 o;
void main() {
  vec2 e = 1.0 / uSize;
  float sum = texture(uP, uv - vec2(e.x, 0.0)).x + texture(uP, uv + vec2(e.x, 0.0)).x
            + texture(uP, uv - vec2(0.0, e.y)).x + texture(uP, uv + vec2(0.0, e.y)).x;
  o = vec4((sum - texture(uDiv, uv).x) * 0.25);
}`;

/** Take out of the flow what would pile the air up: that is what makes it curl. */
export const PROJECT =
  HEAD +
  `uniform sampler2D uVel, uP;
out vec4 o;
void main() {
  vec2 e = 1.0 / uSize;
  float l = texture(uP, uv - vec2(e.x, 0.0)).x, r = texture(uP, uv + vec2(e.x, 0.0)).x;
  float b = texture(uP, uv - vec2(0.0, e.y)).x, t = texture(uP, uv + vec2(0.0, e.y)).x;
  o = vec4(texture(uVel, uv).xy - 0.5 * vec2(r - l, t - b), 0.0, 1.0);
}`;

/**
 * The sky itself: how much cloud is in each place, and how much rain is falling
 * through it. A cloud is whole at about 0.9. A hand that stays makes it heavier than
 * that, and what is over RAINS falls out of it as rain until it is light again.
 */
export const MOVE =
  HEAD +
  HAND +
  `uniform sampler2D uVel, uField;
uniform vec4 uBlobs[${BLOBS}];   // the sky's own: where, how wide, and how much of one
uniform vec2 uShapes[${BLOBS}];  // the height each is flat under, and how dense it may make it
uniform float uFades;            // how much cloud goes back into the air in a second
out vec4 o;

const float WHOLE = 0.9, RAINS = 1.15, HEAVIEST = 2.0, FALLS = 0.36;

// Half floats, rounded up or down by chance. Left to the graphics chip they may all
// go down, and then a cloud fades many times as fast as it is told to.
vec2 keep(vec2 v) {
  v = max(v, vec2(0.0));
  vec2 step_ = exp2(floor(log2(max(v, vec2(1e-3)))) - 10.0);
  vec2 q = gl_FragCoord.xy + fract(uTime * 7.13) * 311.0;
  return floor(v / step_ + vec2(hash(q * 0.731), hash(q * 0.417 + 3.1))) * step_;
}

void main() {
  vec2 p = uv * vec2(uRound, 1.0);
  vec2 back = uv - texture(uVel, uv).xy * uDt / vec2(uRound, 1.0);
  float d = textureLod(uField, back, 0.0).x * step(0.0, back.y) * step(back.y, 1.0);
  vec2 above = back + vec2(0.0, FALLS * uDt);
  float rain = textureLod(uField, above, 0.0).y * step(above.y, 1.0);

  // Nothing made of vapour has a clean edge. This one creeps while a hand holds still.
  float lump = noise(p * 22.5 + vec2(0.0, uTime * 0.6), 80.0)
             + 0.5 * noise(p * 45.0 - vec2(0.0, uTime * 0.9), 160.0) - 0.75;
  float close = 1.0 - smoothstep(0.15, 1.0, fromWay(p) / uHand.y + lump * 0.55);
  if (uHand.x > 0.5) {
    // Whole at once, and heavy only by staying.
    d = min(d + (max(WHOLE - d, 0.0) * 9.0 + close * 0.6) * close * uDt, max(d, HEAVIEST));
  } else if (uHand.x < -0.5) {
    float left = 1.0 - min(close * 12.0 * uDt, 1.0);
    d *= left;
    rain *= left;
  }

  for (int i = 0; i < ${BLOBS}; i++) {
    vec4 blob = uBlobs[i];
    if (blob.w <= 0.0) continue;
    float in_ = 1.0 - smoothstep(0.15, 1.0, length(between(p, blob.xy)) / blob.z + lump * 0.25);
    in_ *= smoothstep(uShapes[i].x - 0.004, uShapes[i].x + 0.022, p.y);
    d += max(uShapes[i].y - d, 0.0) * in_ * blob.w;
  }

  d -= uFades * uDt;
  float heavy = max(d - RAINS, 0.0);
  d -= heavy * 0.12 * uDt;
  rain = rain * exp(-0.3 * uDt) + heavy * 6.0 * uDt;
  o = vec4(keep(vec2(d, rain)), 0.0, 1.0);
}`;

/**
 * The picture. The texture only says roughly where cloud is, in cells six pixels
 * wide. What makes a heap of it is a pattern of round puffs with creases between,
 * which bites the edge into lobes and gives the light something to fall across.
 * Higher up the same puffs are half the size, a flock of small ones, and at the top
 * the pattern is fibres instead, for wisps of ice. Low over the hills it is mist.
 * The light itself is counted: from each pixel toward the sun, how much cloud is in
 * the way, and once more straight up, for the light of the sky.
 */
export const SHOW =
  HEAD +
  `uniform sampler2D uField;
uniform vec2 uView;      // how much of the sky is in view, across and up
uniform float uShift;    // how far the wind has carried it
uniform vec3 uZenith, uHorizon, uLight, uShade, uSunLight;
uniform vec2 uToLight;
uniform vec3 uSun, uMoon;  // where in the view, and how much it shows
uniform float uNight, uSlant;
uniform vec4 uCursor;    // where, how wide, and how much the ring shows
out vec4 o;

// 1 at the middle of a puff and 0 in the crease round it, and which way it rises.
vec3 puffs(vec2 p, float cells) {
  vec2 i = floor(p), f = fract(p), to = vec2(0.0);
  float sum = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 k = vec2(x, y), id = vec2(mod(i.x + k.x, cells), i.y + k.y);
    vec2 d = k + vec2(hash(id + 1.7), hash(id + 9.2)) - f;
    // Every puff near counts, the nearest most: a crease is a fold and not a cut.
    float counts = exp(-11.0 * dot(d, d));
    sum += counts;
    to += counts * d;
  }
  return vec3(clamp(1.0 + log(sum) / 11.0, 0.0, 1.0), 2.0 * to / sum);
}
// Three sizes of them, each on the last: a cauliflower.
vec3 heap(vec2 p, float cells) {
  vec3 s = vec3(0.0);
  float a = 0.5, finer = 1.0;
  for (int i = 0; i < 3; i++) {
    vec3 one = puffs(p, cells);
    s += a * vec3(one.x, one.yz * finer);
    p = p * 2.0 + vec2(13.0, 17.3);
    cells *= 2.0;
    finer *= 2.0;
    a *= 0.55;
  }
  return s / 0.92625;
}
float cloud(vec2 at) {
  return textureLod(uField, at, 0.0).x * step(0.0, at.y) * step(at.y, 1.0);
}
// A cubic read in four. The chip's own shows every cell as a facet at this size.
vec4 smoothRead(sampler2D t, vec2 u) {
  vec2 size = vec2(textureSize(t, 0)), p = u * size - 0.5, i = floor(p), f = p - i;
  vec2 w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0, w3 = f * f * f / 6.0;
  vec2 w1 = (4.0 - 6.0 * f * f + 3.0 * f * f * f) / 6.0, w2 = 1.0 - w0 - w1 - w3;
  vec2 g0 = w0 + w1, g1 = w2 + w3;
  vec2 a = (i - 0.5 + w1 / g0) / size, b = (i + 1.5 + w3 / g1) / size;
  // Always the texture at its full size: these places jump from cell to cell, and
  // the chip would take a jump for a reason to read a smaller copy.
  return g0.y * (g0.x * textureLod(t, a, 0.0) + g1.x * textureLod(t, vec2(b.x, a.y), 0.0))
       + g1.y * (g0.x * textureLod(t, vec2(a.x, b.y), 0.0) + g1.x * textureLod(t, b, 0.0));
}
float disc(vec2 d, float r) {
  return 1.0 - smoothstep(r - 1.5 * uView.y / uSize.y, r + 1.5 * uView.y / uSize.y, length(d));
}
float ridge(float x, float seed) {
  return noise(vec2(x, seed), 4096.0) + 0.45 * noise(vec2(x * 2.7, seed + 9.0), 4096.0);
}

void main() {
  vec2 w = vec2((uv.x - 0.5) * uView.x, 0.5 + (uv.y - 0.5) * uView.y);
  vec2 f = vec2(w.x - uShift, w.y);
  vec2 at = f / vec2(uRound, 1.0);
  // Spread evenly over the pixels, so that what it hides does not show as grain.
  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));

  /* The sky, and what hangs in it. */
  vec3 col = mix(uHorizon, uZenith, 1.0 - exp(-3.2 * clamp((uv.y - 0.05) / 0.95, 0.0, 1.0)));
  if (uNight > 0.0) {
    vec2 g = gl_FragCoord.xy * 46.0 / uSize.y, id = floor(g);
    vec2 star = id + 0.2 + 0.6 * vec2(hash(id + 1.0), hash(id + 2.0));
    float lit = step(0.8, hash(id + 3.0)) * (0.35 + 0.65 * hash(id + 4.0));
    lit *= 0.8 + 0.2 * sin(uTime * 1.7 + 40.0 * hash(id + 5.0));
    col += uNight * lit * (1.0 - smoothstep(0.0, 0.11, length(g - star))) * smoothstep(0.1, 0.45, uv.y);
    vec2 m = w - uMoon.xy;
    float moon = disc(m, 0.034) * (1.0 - disc(m - vec2(0.017, 0.007), 0.031));
    col += uMoon.z * (vec3(0.93, 0.95, 1.0) * moon + vec3(0.2, 0.25, 0.4) * exp(-length(m) * 9.0));
  }
  vec2 s = w - uSun.xy;
  col += uSunLight * (0.5 * exp(-length(s) * 4.5) + 0.35 * exp(-length(s) * 16.0));
  col = mix(col, mix(uSunLight, vec3(1.0), 0.6), disc(s, 0.036) * uSun.z);

  // Read a little to one side, by noise, so that no edge is as round as a brush.
  vec2 aside = vec2(noise(f * 9.84375, 35.0), noise(f * 9.84375 + vec2(31.0, 7.7), 35.0)) - 0.5;
  vec2 here = smoothRead(uField, at + aside * 0.03 / vec2(uRound, 1.0)).xy;

  /* Rain, which falls behind the cloud it comes from. */
  if (here.y > 0.002) {
    float streak = noise(vec2((f.x + f.y * uSlant) * 264.375, f.y * 6.0 + uTime * 7.0), 940.0);
    float rain = clamp(here.y * 1.5, 0.0, 1.0) * (0.35 + 0.65 * smoothstep(0.3, 0.8, streak));
    col = mix(col, mix(uShade * 0.7, uLight, 0.12), rain * 0.8);
  }

  /* The cloud. What kind it is goes by how high it is, as in any sky. */
  if (here.x > 0.01) {
    // A great mass of it is a heap at any height: the top of a tall one is not a
    // flock. How much there is round about is in the texture's own small copies.
    float slight = 1.0 - smoothstep(0.42, 0.68, textureLod(uField, at, 5.0).x);
    float high = smoothstep(0.67, 0.76, f.y);
    float wisps = high * slight;
    float flock = smoothstep(0.5, 0.58, f.y) * (1.0 - high) * slight;
    float mist = 1.0 - smoothstep(0.15, 0.25, f.y);
    float heaps = 1.0 - wisps - mist - flock;
    vec2 rises = vec2(0.0, uTime * 0.01);
    vec3 puffed = vec3(0.0);
    if (heaps > 0.001) puffed += heaps * heap(f * 7.03125 + rises, 25.0);
    // The same puffs at half the size, and lit more gently: they are not as deep.
    if (flock > 0.001) puffed += flock * vec3(1.0, 1.4, 1.4) * heap(f * 14.0625 + rises, 50.0);
    if (wisps > 0.001) {
      // Ice, which the wind combs out into fibres and leans over.
      vec2 g = f * vec2(5.625, 70.0) + vec2(f.y * uSlant * 40.0, 0.0);
      puffed.x += wisps * (1.0 - 0.6 * noise(g, 20.0) - 0.4 * noise(g * vec2(2.0, 2.3) + 7.0, 40.0));
    }
    if (mist > 0.001) puffed.x += mist * (1.0 - 0.6 * noise(f * 9.84375 + rises, 35.0));
    // Wisps and mist have no edge to speak of, and nothing in them to cast a shadow.
    float thin = wisps + mist;
    float bites = 0.8 * clamp(1.25 - here.x, 0.3, 1.0) * (1.0 - 0.4 * wisps);
    float body = here.x - (1.0 - puffed.x) * bites - 0.1 * (1.0 - thin) * noise(f * 112.5, 400.0);
    float solid = (1.0 - exp(-mix(9.0, 3.0, thin) * max(body, 0.0))) * (1.0 - 0.25 * thin);

    float tau = 0.0, stride = 0.009, along = stride * (0.5 + 0.5 * grain);
    for (int i = 0; i < 10; i++) {
      // What is far off shades less: light finds its way round a cloud, and a shadow
      // that kept its edge all the way down would stripe the one below it.
      tau += max(cloud(at + uToLight * along / vec2(uRound, 1.0)) - 0.3, 0.0) * stride / (1.0 + 7.0 * along);
      stride *= 1.38;
      along += stride;
    }
    float over = max(cloud(at + vec2(0.0, 0.03)) - 0.3, 0.0) * 0.03
               + max(cloud(at + vec2(0.0, 0.08)) - 0.3, 0.0) * 0.05
               + max(cloud(at + vec2(0.0, 0.16)) - 0.3, 0.0) * 0.08;
    // Each puff is lit as the dome it is: toward the light, and dark in the creases.
    vec3 normal = normalize(vec3(-puffed.yz * bites * 0.4, 1.0));
    float facing = dot(normal, normalize(vec3(uToLight, 0.55)));
    float lit = exp(-26.0 * tau) * mix(0.5, 1.0, smoothstep(-0.1, 0.6, facing));
    // A thin edge lets the light through, however much cloud lies behind it.
    lit = mix(lit, 1.0, 0.7 * (1.0 - solid));
    lit = mix(lit, 1.0, 0.5 * wisps);
    vec3 c = mix(uShade * (0.55 + 0.45 * exp(-11.0 * over)), uLight, lit);
    c *= 1.0 - 0.2 * smoothstep(0.95, 1.8, here.x);
    col = mix(col, c, solid);
  }

  /* The hills, in front of all of it, and the same from any window. */
  if (uv.y < 0.25) {
    float sharp = uSize.y / 1.5;
    float farHill = 0.07 + 0.05 * ridge(w.x * 1.6 + 3.0, 1.0);
    float nearHill = 0.025 + 0.045 * ridge(w.x * 2.9 + 40.0, 5.0);
    col = mix(col, mix(uShade, uHorizon, 0.35) * 0.62, clamp((farHill - uv.y) * sharp, 0.0, 1.0));
    col = mix(col, uShade * 0.3, clamp((nearHill - uv.y) * sharp, 0.0, 1.0));
  }

  float ring = abs(length(w - uCursor.xy) - uCursor.z) * uSize.y / uView.y;
  col = mix(col, vec3(1.0), 0.45 * uCursor.w * (1.0 - smoothstep(0.5, 1.8, ring)));
  o = vec4(col + (grain - 0.5) / 255.0, 1.0);
}`;
