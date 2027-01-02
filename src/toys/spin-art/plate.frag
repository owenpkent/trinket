#version 300 es
precision highp float;
precision highp sampler2D;

uniform sampler2D film;
uniform sampler2D coat;
uniform bool coated;
uniform bool dark;
uniform sampler2D ground;
uniform float groundScale;
uniform vec2 resolution;
uniform vec3 plate;
uniform vec2 turn;
uniform bool picture;
uniform vec4 wells;
uniform vec3 palette[8];
uniform int picked;
uniform int second;
uniform bool ribbon;
uniform vec3 ribbonInk;
uniform int hover;
uniform float dpr;
uniform vec3 cursor;
uniform float grip;
uniform vec2 drive;
uniform vec3 ink;
uniform int tool;
out vec4 result;

const vec3 SUN = vec3(-.3695, -.4953, .7862);

vec3 hash3(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973));
  q += dot(q, q.yxz + 33.33);
  return fract((q.xxy + q.yzz) * q.zyx);
}

// How much of the paint here is metallic, glitter and neon. The layer
// keeps each as a thickness, beside the thickness of all the paint it
// knew of. A tool may have added paint since, which is none of them.
vec3 kinds(vec2 uv, float height) {
  if (!coated) return vec3(0.);
  vec4 g = texture(coat, uv);
  return clamp(g.rgb / max(max(g.a, height), .02), 0., 1.);
}

// Fluorescent pigment is purer than any other, and has no dull shade.
vec3 vivid(vec3 pigment) {
  float grey = dot(pigment, vec3(.3, .59, .11));
  return clamp(mix(vec3(grey), pigment, 1.45), 0., 1.);
}

// Flakes lie in the paint at every angle, and each is a small mirror: it
// shows the lamp only when it happens to face halfway between the lamp
// and the eye. They turn with the plate, so they flash and go out. Two
// sizes, each with a place and a lean of its own.
vec3 flakes(vec2 uv, vec3 n) {
  vec3 sum = vec3(0.);
  for (int layer = 0; layer < 2; layer++) {
    // The two lots are scattered on grids that are turned against each
    // other, and not every square has a flake, so no grid shows through.
    float c = layer == 0 ? 1. : .8;
    float s = layer == 0 ? 0. : .6;
    vec2 q = mat2(c, s, -s, c) * (uv - .5) * (layer == 0 ? 170. : 290.);
    vec2 cell = floor(q) + 19. * float(layer);
    vec3 chance = hash3(cell);
    vec3 place = hash3(cell + 7.31);
    if (place.z > .55) continue;
    vec2 f = fract(q) - .5 - .6 * (place.xy - .5);
    float flake = 1. - smoothstep(.1 + .1 * chance.y, .18 + .16 * chance.y, length(f));
    float a = 6.2832 * chance.z;
    vec2 lean = (.12 + .5 * chance.x) * vec2(cos(a), sin(a));
    lean = mat2(turn.x, turn.y, -turn.y, turn.x) * lean;
    vec3 face = normalize(vec3(lean + n.xy, 1.));
    float flash = pow(max(dot(reflect(vec3(0., 0., -1.), face), SUN), 0.), 34.);
    // Cut film splits the light, so a flash is rarely plain white.
    vec3 tint = mix(vec3(1.), .55 + .45 * cos(6.2832 * (chance.y + vec3(0., .33, .67))), .6);
    sum += flake * (3.4 * flash + .09 * chance.x) * tint;
  }
  return sum;
}

// A neon pool lights what is beside it. Six looks around, and only
// under the black light, where it is the brightest thing in the room.
vec3 halo(vec2 uv) {
  vec3 sum = vec3(0.);
  for (int i = 0; i < 6; i++) {
    float a = 1.0472 * float(i) + .4;
    vec2 at = uv + .011 * vec2(cos(a), sin(a));
    vec4 f = texture(film, at);
    vec3 k = kinds(at, f.a);
    sum += k.b * smoothstep(.01, .39, f.a) * vivid(clamp(f.rgb / max(.13, f.a), 0., 1.));
  }
  return sum / 6.;
}

vec3 liquid(vec2 uv) {
  vec4 sampleInk = texture(film, uv);
  float height = sampleInk.a;
  vec3 base = vec3(.045, .074, .143);
  bool glowing = dark && coated;
  if (dark) base *= vec3(.35, .25, .7);
  if (height < .005) return glowing ? base + .3 * halo(uv) : base;
  vec3 pigment = clamp(sampleInk.rgb / max(.13, height), 0., 1.);
  vec2 h = vec2(.0018, 0.);
  // Light stays above the bench as the plate turns beneath it. The normal
  // comes from the thickness of the actual paint, including a new stroke.
  vec2 slope = vec2(texture(film, uv + h).a - texture(film, uv - h).a,
                    texture(film, uv + h.yx).a - texture(film, uv - h.yx).a);
  // A broad bevel catches the reflection of the softbox even where
  // the meniscus itself is narrower than a screen pixel.
  vec2 k = 3.8 * h;
  vec2 bevel = vec2(texture(film, uv+k).a - texture(film, uv-k).a,
                    texture(film, uv+k.yx).a - texture(film, uv-k.yx).a);
  slope = mat2(turn.x, turn.y, -turn.y, turn.x) * (.78 * slope + .45 * bevel);
  vec3 n = normalize(vec3(-1.75 * slope, 1.));
  vec3 sun = SUN;
  vec3 reflection = reflect(vec3(0.,0.,-1.),n);
  float facing = dot(reflection, sun);
  float shine = pow(max(facing, 0.), 22.);
  float rim = pow(max(dot(reflection, normalize(vec3(.86,.38,.62))), 0.), 14.);
  float fill = .66 + .32 * dot(n, sun) + .14 * height;
  vec3 colour = pigment * fill + .66 * shine * vec3(1., .98, .95) + .24 * rim * vec3(.76,.93,1.);

  vec3 kind = kinds(uv, height);
  vec3 sparkle = vec3(0.);
  if (kind.r > 0.) {
    // Metal has no colour of its own in the shade. It shows the lamp and
    // the dark room in turn, tinted, with a fine grain that keeps a flat
    // pool from reading as plain paint.
    float sky = smoothstep(.3, 1., facing);
    float grain = hash3(floor(uv * 700.)).x - .5;
    vec3 metal = pigment * (.16 + 1.2 * sky * sky + .1 * grain);
    metal += 1.1 * pow(max(facing, 0.), 48.) * mix(vec3(1.), pigment, .5) + .35 * rim * pigment;
    colour = mix(colour, metal, kind.r);
  }
  if (kind.g > 0.) {
    sparkle = flakes(uv, n);
    colour = mix(colour, .88 * colour + sparkle, kind.g);
  }
  vec3 bright = vivid(pigment);
  if (kind.b > 0.) colour = mix(colour, bright * (1.02 + .12 * fill) + .5 * shine, kind.b);
  if (dark) {
    // The violet lamp shows little of ordinary paint. White answers it in
    // blue, as washing powder does, and neon gives the light back as its own.
    // Not metal, which has nothing in it to answer with.
    float white = (1. - kind.r) * smoothstep(.5, .92, min(pigment.r, min(pigment.g, pigment.b)));
    vec3 lit = colour * vec3(.12, .07, .30) + .5 * white * fill * vec3(.26, .34, .95)
             + .55 * shine * vec3(.5, .32, 1.) + .8 * kind.g * sparkle * vec3(.75, .6, 1.);
    colour = mix(lit, bright * (1.18 + .2 * fill) + .35 * shine, kind.b);
  }
  colour = mix(base, colour, smoothstep(.01, .39, height));
  return glowing ? colour + .3 * halo(uv) : colour;
}

float disc(float distanceToCentre, float radius) {
  return 1. - smoothstep(radius - .7, radius + .7, distanceToCentre);
}

void main() {
  // A readPixels row goes straight into the saved image, top row first.
  vec2 px = gl_FragCoord.xy;
  if (!picture) px.y = resolution.y - px.y;
  vec2 p = (px - plate.xy) / plate.z;
  float r = length(p);
  vec2 local = mat2(turn.x, -turn.y, turn.y, turn.x) * p;
  vec3 paint = r <= 1.002 ? liquid(.5 + .5 * local) : vec3(0.);
  float face = disc(r * plate.z, plate.z);
  if (picture) {
    result = vec4(paint, face);
    return;
  }

  vec3 colour = mix(vec3(.13,.19,.27), vec3(.034,.054,.085), smoothstep(.3, 1.9, r));
  // The worktop follows the centre and scale of the disc but never
  // turns with it. The rim, paint wells and tools sit above the stains.
  vec2 at = vec2(p.x, -p.y) * groundScale;
  if (r > 1. && max(abs(at.x),abs(at.y)) < .5) {
    vec4 stain = texture(ground, .5 + at);
    colour = stain.rgb + colour * (1. - stain.a);
  }
  if (r < 1.18) {
    colour *= .34 + .66 * smoothstep(1.04, 1.15, length(p - vec2(0.,.034)));
    vec2 n = p / max(r, .001);
    float glint = dot(n, vec2(-.63,-.77));
    float light = .15 + .17 * glint + .62 * pow(abs(glint), 6.) + .26 * pow(abs(n.x), 22.);
    vec3 steel = vec3(.14,.2,.28) + light * vec3(.68,.72,.76);
    colour = mix(colour, steel, disc(r * plate.z, 1.053 * plate.z));
    colour = mix(colour, vec3(.036,.066,.105), disc(r * plate.z, 1.045 * plate.z));
    colour = mix(colour, steel, disc(r * plate.z, 1.029 * plate.z));
    colour = mix(colour, vec3(.021,.033,.066), disc(r * plate.z, 1.011 * plate.z));
    if (r > 1.011 && r < 1.053) {
      float ticks = pow(max(cos(96. * atan(local.y,local.x)),0.), 3.);
      float band = 1. - smoothstep(.008,.014,abs(r - 1.032));
      colour += band * (.16 + grip * .45) * ticks * vec3(.66,.88,1.);
      colour = mix(colour, vec3(.12,.86,.94), grip * (.28 + .38 * band));

      // The outer scale is fixed to the housing. The arc grows from
      // twelve o'clock in the direction of travel. The short white mark
      // shows where the motor is headed while the plate catches up.
      float bearing = atan(p.x,-p.y);
      float speed = 2.62 * clamp(drive.x, -1., 1.);
      float along = bearing * sign(speed);
      float lit = smoothstep(0.,.012,along) * (1.-smoothstep(0.,.012,along-abs(speed)));
      float strip = 1.-smoothstep(.004,.007,abs(r-1.046));
      vec3 cyan = mix(vec3(.035,.44,.59),vec3(.23,.98,1.),clamp(along/max(.01,abs(speed)),0.,1.));
      colour = mix(colour,cyan,lit*strip);
      float mark = 1.-smoothstep(.005,.013,abs(bearing-2.62*drive.y));
      float catching = smoothstep(.01,.07,abs(drive.x-drive.y));
      colour = mix(colour,vec3(.9,1.,1.),mark*catching*smoothstep(1.024,1.034,r));
    }
    colour = mix(colour, vec3(.39,.92,1.), disc(length(local - vec2(0., -1.037)) * plate.z, .009 * plate.z));
    // With the room lights off the bench and the rim are shapes in violet.
    if (dark) colour = colour * vec3(.2, .13, .4) + vec3(.008, 0., .02);
    paint *= 1. - .39 * smoothstep(.95, 1., r);
    paint += (dark ? vec3(.012,.008,.03) : vec3(.04,.06,.09)) * smoothstep(.28, 1., -.5 * p.x - .83 * p.y);
    colour = mix(colour, paint, face);
  } else if (dark) colour = colour * vec3(.2, .13, .4) + vec3(.008, 0., .02);
  if (wells.z + wells.w > 0.) {
    vec2 delta = px - wells.xy;
    int i = int(clamp(round(dot(delta, wells.zw) / dot(wells.zw, wells.zw)), 0., 7.));
    vec2 d = (delta - float(i) * wells.zw) / dpr;
    float l = length(d);
    if (i == picked || i == hover)
      colour = mix(colour, i == picked ? vec3(1.) : vec3(.51,.62,.73), disc(l, 20.));
    if (i == second && (i != picked || d.x > 0.))
      colour = mix(colour, vec3(.18,.91,1.), disc(l, 21.));
    colour = mix(colour, vec3(.018,.033,.073), disc(l, 18.));
    colour = mix(colour, palette[i] * (1.04 - .22 * smoothstep(9., 16., l)), disc(l, 15.));
    colour = mix(colour, vec3(1.), .55 * disc(length(d + vec2(6.,7.)), 2.8));
  }
  if (cursor.z > 0.) {
    float d = length(px - cursor.xy);
    float edge = abs(d - cursor.z);
    colour = mix(colour, vec3(.02,.03,.08), disc(edge, 1.8 * dpr));
    colour = mix(colour, vec3(1.), disc(edge, .85 * dpr));
    if (tool == 1) {
      vec3 tip = ribbon && px.x > cursor.x ? ribbonInk : ink;
      colour = mix(colour, tip, .86 * disc(d, cursor.z - dpr));
    }
  }
  result = vec4(colour, 1.);
}
