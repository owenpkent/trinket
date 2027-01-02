#version 300 es
precision highp float;

// The wall, the table and whatever stands on it, drawn once into three
// textures that every later pass reads: which way each point faces, what
// colour it is and how much light reaches it, and what it is made of.
// A pixel here is a scene pixel, with y down.

uniform vec2 uSize;
uniform vec2 uPitch; // cos and sin of how far the camera looks down
uniform float uPerUnit; // scene pixels to a world unit
uniform float uFloor; // world units of table below the wall's foot
uniform int uThing;
uniform int uWall;

layout(location = 0) out vec4 oNormal; // fine normal xy, smooth normal xy, as the camera sees them
layout(location = 1) out vec4 oBase; // colour, and the light that reaches it
layout(location = 2) out vec4 oMatter; // height of the grain, wall 0 table 0.5 thing 1, shine, thirst

// The lamp, up and to the left of the camera. show.frag has the same one.
const vec3 LAMP = vec3(-0.5, 0.62, 0.6);
// Where the thing stands on the table.
const vec3 STAND = vec3(0.0, 0.0, 0.8);

struct Stuff {
  float h; // 0 to 1
  vec3 tint;
  float shine;
  float thirst; // how soon a run of paint is used up on it
  float depth; // world units from the bottom of the grain to the top
};

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

float hash(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

float noise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(
      mix(hash(i), hash(i + vec3(1.0, 0.0, 0.0)), f.x),
      mix(hash(i + vec3(0.0, 1.0, 0.0)), hash(i + vec3(1.0, 1.0, 0.0)), f.x),
      f.y
    ),
    mix(
      mix(hash(i + vec3(0.0, 0.0, 1.0)), hash(i + vec3(1.0, 0.0, 1.0)), f.x),
      mix(hash(i + vec3(0.0, 1.0, 1.0)), hash(i + vec3(1.0, 1.0, 1.0)), f.x),
      f.y
    ),
    f.z
  );
}

float fbm(vec2 p) {
  float sum = 0.0;
  float part = 0.5;
  for (int i = 0; i < 4; i++) {
    sum += part * noise(p);
    p = p * 2.03 + 17.0;
    part *= 0.5;
  }
  return sum;
}

float fbm(vec3 p) {
  float sum = 0.0;
  float part = 0.5;
  for (int i = 0; i < 4; i++) {
    sum += part * noise(p);
    p = p * 2.03 + 17.0;
    part *= 0.5;
  }
  return sum;
}

/* ---------------------------------------------------------------- */
/* Shapes                                                            */
/* ---------------------------------------------------------------- */

float ellipsoid(vec3 p, vec3 r) {
  float k0 = length(p / r);
  float k1 = length(p / (r * r));
  return k0 * (k0 - 1.0) / max(k1, 1e-6);
}

float box(vec3 p, vec3 size, float soft) {
  vec3 q = abs(p) - size + soft;
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - soft;
}

float capsule(vec3 p, vec3 a, vec3 b, float r) {
  vec3 pa = p - a;
  vec3 ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0)) - r;
}

float smin(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}

float smax(float a, float b, float k) {
  return -smin(-a, -b, k);
}

vec3 turn(vec3 p, float a) {
  float c = cos(a);
  float s = sin(a);
  return vec3(c * p.x - s * p.z, p.y, s * p.x + c * p.z);
}

float ball(vec3 q) {
  return length(q - vec3(0.0, 0.55, 0.0)) - 0.55;
}

float vase(vec3 q) {
  float r = length(q.xz);
  float y = q.y;
  float side = 0.15 + 0.3 * exp(-pow((y - 0.42) / 0.34, 2.0)) + 0.11 * smoothstep(0.98, 1.24, y);
  float d = r - side;
  // Open at the top, with a wall as thick as a finger.
  d = max(d, -max(r - (side - 0.03), 0.98 - y));
  d = max(d, y - 1.24);
  // The side leans, so the true distance is less than this.
  return max(d, -y) * 0.6;
}

float bust(vec3 q) {
  vec3 m = vec3(abs(q.x), q.y, q.z);
  float d = ellipsoid(q - vec3(0.0, 1.03, 0.02), vec3(0.235, 0.3, 0.27));
  d = smin(d, ellipsoid(q - vec3(0.0, 0.9, 0.07), vec3(0.17, 0.19, 0.19)), 0.08);
  d = smin(d, capsule(q, vec3(0.0, 0.5, -0.02), vec3(0.0, 0.85, 0.0), 0.105), 0.06);
  d = smin(d, ellipsoid(q - vec3(0.0, 0.3, -0.03), vec3(0.5, 0.25, 0.25)), 0.12);
  d = smin(d, ellipsoid(q - vec3(0.0, 0.975, 0.28), vec3(0.03, 0.085, 0.06)), 0.04);
  d = smax(d, -(length(m - vec3(0.092, 1.065, 0.285)) - 0.036), 0.035);
  d = smin(d, ellipsoid(m - vec3(0.235, 1.0, 0.02), vec3(0.03, 0.07, 0.045)), 0.02);
  d = smin(d, box(q - vec3(0.0, 0.07, -0.03), vec3(0.3, 0.07, 0.2), 0.02), 0.04);
  return max(d, -q.y);
}

float blocks(vec3 q) {
  float a = box(turn(q - vec3(-0.16, 0.26, 0.0), 0.35), vec3(0.26), 0.02);
  float b = box(turn(q - vec3(-0.1, 0.71, 0.02), -0.5), vec3(0.19), 0.02);
  float c = box(turn(q - vec3(0.42, 0.17, 0.12), 0.8), vec3(0.17), 0.02);
  return min(a, min(b, c));
}

float duck(vec3 q) {
  vec3 m = vec3(q.x, q.y, abs(q.z));
  float d = ellipsoid(q - vec3(-0.05, 0.33, 0.0), vec3(0.5, 0.33, 0.37));
  d = smin(d, ellipsoid(q - vec3(-0.5, 0.47, 0.0), vec3(0.17, 0.11, 0.17)), 0.14);
  d = smin(d, length(q - vec3(0.28, 0.8, 0.0)) - 0.24, 0.1);
  d = smin(d, ellipsoid(q - vec3(0.54, 0.77, 0.0), vec3(0.13, 0.05, 0.11)), 0.03);
  d = smin(d, length(m - vec3(0.38, 0.88, 0.19)) - 0.035, 0.01);
  d = smin(d, ellipsoid(m - vec3(-0.1, 0.4, 0.33), vec3(0.3, 0.17, 0.09)), 0.05);
  return max(d, -q.y);
}

float thing(vec3 p) {
  vec3 q = p - STAND;
  if (uThing == 1) return ball(q);
  if (uThing == 2) return vase(q);
  if (uThing == 3) return bust(q);
  if (uThing == 4) return blocks(q);
  if (uThing == 5) return duck(q);
  return 1e3;
}

vec3 thingNormal(vec3 p) {
  const vec2 e = vec2(0.0008, 0.0);
  return normalize(
    vec3(
      thing(p + e.xyy) - thing(p - e.xyy),
      thing(p + e.yxy) - thing(p - e.yxy),
      thing(p + e.yyx) - thing(p - e.yyx)
    )
  );
}

/* ---------------------------------------------------------------- */
/* What things are made of                                           */
/* ---------------------------------------------------------------- */

Stuff weave(vec2 uv) {
  vec2 t = uv * 95.0;
  vec2 cell = floor(t);
  vec2 f = fract(t);
  // Each thread goes over one and under the next.
  float over = mod(cell.x + cell.y, 2.0);
  float warp = sin(3.14159 * f.x);
  float weft = sin(3.14159 * f.y);
  float h = mix(warp * (0.55 + 0.45 * weft), weft * (0.55 + 0.45 * warp), over);
  h = 0.22 + 0.6 * h + 0.18 * fbm(uv * 30.0);
  vec3 tint = vec3(0.93, 0.9, 0.84) * (0.88 + 0.12 * h) * (0.95 + 0.1 * fbm(uv * 3.0));
  return Stuff(h, tint, 0.02, 1.1, 0.0028);
}

Stuff brick(vec2 uv) {
  const vec2 size = vec2(0.42, 0.135);
  vec2 t = uv / size;
  float row = floor(t.y);
  t.x += 0.5 * mod(row, 2.0);
  vec2 cell = vec2(floor(t.x), row);
  vec2 f = (fract(t) - 0.5) * size;
  vec2 gap = 0.5 * size - abs(f);
  float edge = min(gap.x, gap.y) + 0.004 * (noise(uv * 38.0) - 0.5);
  float face = smoothstep(0.007, 0.016, edge);
  float grit = fbm(uv * 42.0);
  float chips = smoothstep(0.62, 0.8, noise(uv * 17.0 + cell * 3.1));
  float h = mix(0.18 + 0.12 * noise(uv * 90.0), 0.72 + 0.2 * grit - 0.25 * chips, face);
  vec3 clay = mix(vec3(0.58, 0.25, 0.17), vec3(0.72, 0.36, 0.24), hash(cell));
  // The odd one that sat nearest the fire.
  clay = mix(clay, vec3(0.42, 0.2, 0.17), 0.7 * step(0.86, hash(cell + 9.0)));
  clay *= 0.8 + 0.34 * grit;
  vec3 mortar = vec3(0.74, 0.72, 0.68) * (0.85 + 0.2 * noise(uv * 70.0));
  return Stuff(h, mix(mortar, clay, face), 0.03, 1.15, 0.011);
}

Stuff concrete(vec2 uv) {
  float broad = fbm(uv * 2.2);
  float grain = noise(uv * 130.0);
  float pore = smoothstep(0.7, 0.86, noise(uv * 46.0)) * smoothstep(0.35, 0.6, noise(uv * 7.0 + 4.0));
  // The seams of the boards it was cast against, and the holes their ties left.
  const vec2 panel = vec2(1.05, 0.7);
  vec2 f = (fract(uv / panel) - 0.5) * panel;
  vec2 gap = 0.5 * panel - abs(f);
  float seam = 1.0 - smoothstep(0.0, 0.006, min(gap.x, gap.y));
  float tie = 1.0 - smoothstep(0.016, 0.022, length(gap - vec2(0.16, 0.14)));
  float h = 0.6 + 0.16 * (broad - 0.5) + 0.08 * (grain - 0.5) - 0.45 * pore - 0.3 * seam - 0.5 * tie;
  vec3 tint = vec3(0.63, 0.63, 0.61) * (0.8 + 0.4 * broad);
  tint *= 1.0 - 0.35 * pore - 0.2 * seam - 0.45 * tie;
  return Stuff(clamp(h, 0.0, 1.0), tint, 0.04, 1.0, 0.006);
}

/** Boards side by side, each `wide` across x and running along y. */
Stuff boards(vec2 uv, float wide, vec3 dark, vec3 pale) {
  float t = uv.x / wide;
  float id = floor(t);
  float f = (fract(t) - 0.5) * wide;
  float gap = 1.0 - smoothstep(0.003, 0.008, 0.5 * wide - abs(f));
  float own = hash(vec2(id, 3.0));
  // Lines of grain along the board, that wander a little and part round a knot or two.
  vec2 g = vec2(f * 7.0 + own * 31.0, uv.y * 0.7 + own * 17.0);
  float grain = 0.5 + 0.5 * sin(6.2832 * (f * 46.0 + 5.0 * fbm(g)));
  grain = grain * grain * (3.0 - 2.0 * grain);
  float fine = noise(vec2(f * 260.0, uv.y * 9.0 + own * 7.0));
  float h = 0.62 + 0.12 * (grain - 0.5) + 0.08 * (fine - 0.5) - 0.5 * gap;
  vec3 wood = mix(dark, pale, hash(vec2(id, 8.0)));
  wood *= (0.8 + 0.25 * grain + 0.1 * fine) * (1.0 - 0.6 * gap);
  return Stuff(h, wood, 0.06, 0.95, 0.005);
}

Stuff tile(vec2 uv) {
  const float size = 0.3;
  vec2 t = uv / size;
  vec2 cell = floor(t);
  vec2 f = (fract(t) - 0.5) * size;
  float edge = min(0.5 * size - abs(f.x), 0.5 * size - abs(f.y));
  // The glaze rounds over at the edge of each one.
  float face = smoothstep(0.004, 0.02, edge);
  float h = mix(0.12 + 0.1 * noise(uv * 80.0), 0.88 + 0.04 * noise(uv * 5.0), face);
  vec3 glaze = mix(vec3(0.9, 0.93, 0.94), vec3(0.96, 0.96, 0.93), hash(cell));
  vec3 grout = vec3(0.5, 0.51, 0.53) * (0.85 + 0.3 * noise(uv * 60.0));
  return Stuff(h, mix(grout, glaze, face), 0.85 * face, mix(1.0, 0.4, face), 0.008);
}

Stuff plaster(vec3 p) {
  float h = 0.5 + 0.3 * (fbm(p * 34.0) - 0.5) + 0.2 * (noise(p * 150.0) - 0.5);
  vec3 tint = vec3(0.95, 0.94, 0.91) * (0.95 + 0.1 * fbm(p * 5.0));
  return Stuff(h, tint, 0.05, 0.8, 0.0016);
}

/** `what` is 0 for the wall, 1 for the table and 2 for the thing. */
Stuff look(vec3 p, int what) {
  if (what == 2) return plaster(p);
  if (what == 1) return boards(p.zx, 0.45, vec3(0.7, 0.63, 0.53), vec3(0.8, 0.74, 0.64));
  if (uWall == 1) return brick(p.xy);
  if (uWall == 2) return concrete(p.xy);
  if (uWall == 3) return boards(p.xy, 0.27, vec3(0.64, 0.45, 0.27), vec3(0.8, 0.62, 0.4));
  if (uWall == 4) return tile(p.xy);
  return weave(p.xy);
}

/** The smooth normal, tipped by the slope of the grain. */
vec3 roughen(vec3 p, vec3 n, int what, Stuff here) {
  const float e = 0.0012;
  vec3 slope = vec3(
    look(p + vec3(e, 0.0, 0.0), what).h,
    look(p + vec3(0.0, e, 0.0), what).h,
    look(p + vec3(0.0, 0.0, e), what).h
  );
  slope = (slope - here.h) / e;
  slope -= n * dot(slope, n);
  return normalize(n - here.depth * slope);
}

/* ---------------------------------------------------------------- */

void shoot(vec2 at, out vec4 normal, out vec4 base, out vec4 matter) {
  vec3 right = vec3(1.0, 0.0, 0.0);
  vec3 up = vec3(0.0, uPitch.x, -uPitch.y);
  vec3 back = vec3(0.0, uPitch.y, uPitch.x);
  float sx = (at.x - 0.5 * uSize.x) / uPerUnit;
  float sy = (uSize.y - at.y) / uPerUnit - uFloor;
  vec3 from = right * sx + up * sy + back * 6.0;
  vec3 way = -back;

  // The wall is z = 0 and the table y = 0, and a ray meets the nearer first.
  float toWall = -from.z / way.z;
  float toTable = -from.y / way.y;
  int what = toWall < toTable ? 0 : 1;
  float t = min(toWall, toTable);

  if (uThing > 0) {
    // Nothing of any thing is outside this ball, so most rays need no march.
    vec3 oc = from - (STAND + vec3(0.0, 0.66, 0.0));
    float b = dot(oc, way);
    float disc = b * b - dot(oc, oc) + 0.95 * 0.95;
    if (disc > 0.0) {
      float root = sqrt(disc);
      float along = max(0.0, -b - root);
      float end = min(-b + root, t);
      for (int i = 0; i < 96 && along < end; i++) {
        float d = thing(from + way * along);
        if (d < 0.0004) {
          t = along;
          what = 2;
          break;
        }
        along += d;
      }
    }
  }

  vec3 p = from + way * t;
  vec3 n = what == 0 ? vec3(0.0, 0.0, 1.0) : what == 1 ? vec3(0.0, 1.0, 0.0) : thingNormal(p);
  Stuff here = look(p, what);
  vec3 fine = roughen(p, n, what, here);

  vec3 lamp = normalize(LAMP);
  vec3 toLamp = right * lamp.x + up * lamp.y + back * lamp.z;
  float light = 1.0;
  if (uThing > 0) {
    float along = 0.02;
    for (int i = 0; i < 48; i++) {
      float d = thing(p + n * 0.003 + toLamp * along);
      light = min(light, 9.0 * d / along);
      along += clamp(d, 0.012, 0.1);
      if (d < 0.0005 || along > 2.4) break;
    }
    light = clamp(light, 0.0, 1.0);
  }
  // Less light gets into a corner, whether of the room or under the thing.
  float shut = 0.0;
  float weight = 1.0;
  for (int i = 1; i <= 5; i++) {
    float lift = 0.035 * float(i);
    vec3 q = p + n * lift;
    shut += (lift - min(min(q.y, q.z), thing(q))) * weight;
    weight *= 0.7;
  }
  light *= clamp(1.0 - 1.5 * shut, 0.3, 1.0);

  normal = vec4(dot(fine, right), dot(fine, up), dot(n, right), dot(n, up));
  base = vec4(here.tint, light);
  matter = vec4(here.h, what == 0 ? 0.0 : what == 1 ? 0.5 : 1.0, here.shine, here.thirst);
}

// Four rays to a pixel, so that an outline is not a staircase.
const vec2 RAYS[4] = vec2[4](
  vec2(-0.125, -0.375),
  vec2(0.375, -0.125),
  vec2(-0.375, 0.125),
  vec2(0.125, 0.375)
);

void main() {
  vec4 normal = vec4(0.0);
  vec4 base = vec4(0.0);
  vec4 matter = vec4(0.0);
  for (int i = 0; i < 4; i++) {
    vec4 n;
    vec4 b;
    vec4 m;
    shoot(gl_FragCoord.xy + RAYS[i], n, b, m);
    normal += n;
    base += b;
    matter += m;
  }
  oNormal = normal * 0.25;
  oBase = base * 0.25;
  oMatter = matter * 0.25;
}
