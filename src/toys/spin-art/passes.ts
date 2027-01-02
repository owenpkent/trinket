import { CHAIN, LAY, RAKE } from './drag';
import { LINKS } from './pigment';

// Coordinates run from 0 to 1 down the plate. The liquid carries pigment
// and thickness together, so pulling on a bare edge draws out a fine thread.
const header = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform float size;
uniform sampler2D velocity;
uniform sampler2D film;
uniform vec4 stroke;
uniform vec2 tilt;
uniform float brush;
uniform int tool;
uniform float flow;
uniform float spin;
out vec4 result;

vec2 along(vec2 uv) {
  vec2 d = stroke.zw - stroke.xy;
  return stroke.xy + d * clamp(dot(uv - stroke.xy, d) / max(1e-9, dot(d, d)), 0., 1.);
}
vec2 across(vec2 p) { return vec2(-p.y, p.x); }

// Gravity moves the whole film equally, including near the rim. Keep
// it out of the spreading pool (zw), which stirs up eddies as it runs.
vec2 current(vec2 p) {
  vec4 v = texture(velocity, p);
  return v.xy + v.zw + tilt;
}

// Sample at the middle of a step. Following just the tangent would
// expand every tightly turning eddy, even if the flow has zero divergence.
vec2 travel(vec2 p, float direction) {
  return direction * current(p + .5 * direction * current(p));
}
`;

// Velocity in plate widths per tick. Dragging the tip pulls the liquid
// with it. A pour also makes room for the incoming drop and flings some
// ink outwards. A change of speed slips the whole film over the plate.
export const move =
  header +
  `
uniform float slip;
uniform float surge;
uniform float marble;
uniform vec3 blade;
uniform vec4 contacts[${LINKS}];
uniform int contactCount;

// Rotating a small patch about its own centre gives a closed current.
// Separate centres drift past one another so the folds never just rotate
// in lockstep with the plate.
vec2 eddy(vec2 q, float width) {
  vec2 t = q / width;
  return across(t) * exp(-dot(t,t));
}

// Feed a constant volume per tick. The same amount must pass each
// circumference around the spout, so speed falls as 1/r. The soft core
// keeps the centre continuous.
vec2 runoff(vec2 uv, vec2 p) {
  vec2 old = texture(velocity, uv).zw;
  float mobility = flow * flow;
  float response = mix(.09, .016, flow);
  vec2 target = vec2(0.);
  if (tool == 1) {
    vec2 q = uv - .5 * (stroke.xy + stroke.zw);
    float d2 = dot(q,q);
    float area = brush * brush;
    target = q * (1.8 * area / (d2 + 2. * area)) * exp(-5. * d2);
    // The surface lifts straight away under the stream. The broad pool
    // responds more slowly and carries on spreading after the hand lifts.
    response += .28 * exp(-d2 / (6. * area));
  }
  // As a pour levels out the film gets thinner and the outward flow eases.
  // Let the drag of the plate turn the runs into curved ribbons.
  float spinForce = min(3., spin * spin);
  target += .009 * surge * spinForce * (p - .18 * spin * across(p));
  return mix(old, mobility * target, response);
}

void main() {
  vec2 uv = gl_FragCoord.xy / size;
  vec2 p = uv - .5;
  float r = length(p);
  // Extend velocity one grid cell past the edge for bilinear sampling.
  if (r > .5 + 1. / size) { result = vec4(0); return; }
  vec2 v = texture(velocity, uv + travel(uv, -1.)).xy * mix(.91, .972, flow);
  v += slip * across(p) * (1. - 2.8 * r * r);

  if (tool == 1 || tool == 2) {
    vec2 d = stroke.zw - stroke.xy;
    vec2 offset = uv - along(uv);
    float width = tool == 2 ? 2.7 * brush + .022 : 1.55 * brush + .008;
    float w = exp(-dot(offset, offset) / (width * width));
    vec2 hand = d / max(1., length(d) / .048);
    if (tool == 2) {
      // A pair of eddies carries paint forward under the tip and back
      // along its sides. A straight shove alone stretches a dab into
      // a much larger puddle before the pressure solve can catch up.
      vec2 q = offset / width;
      vec2 pull = hand + 2. * (q * dot(q, hand) - hand * dot(q, q));
      v += w * (.55 * pull - .5 * v) * (.74 + .36 * flow);
    } else {
      // The stream also pushes a small wake through the existing colours.
      v += w * flow * (.16 * hand - .32 * v + .012 * spin * spin * p);
    }
  }
  if (tool == 3 && blade.z > 0.) {
    // Pressure ahead of the rubber lip parts the film. Paint that
    // escapes around either end of the blade rolls back into the wake.
    vec2 q = (uv - along(uv)) / blade.z;
    vec2 hand = stroke.zw - stroke.xy;
    hand /= max(1., length(hand) / .036);
    float forward = dot(q,blade.xy);
    float side = dot(q,across(blade.xy));
    float contact = exp(-9.*forward*forward) * (1.-smoothstep(.82,1.15,abs(side)));
    vec2 pull = hand + .72 * across(blade.xy) * side * abs(dot(hand,blade.xy));
    v += contact * ((.34 + .20 * flow) * pull - .65 * v);
  }
  if (tool >= ${CHAIN}) {
    // A moving bead draws a tongue of paint behind it. Its neighbours
    // share the load when the chain folds back across itself.
    float width = tool == ${RAKE} ? .0085 + .35*brush : .006 + .28*brush;
    vec2 pull = vec2(0.);
    float contact = 0.;
    for (int i=0; i<contactCount; i++) {
      vec4 line = contacts[i];
      vec2 d = line.zw - line.xy;
      float t = clamp(dot(uv-line.xy,d) / max(1e-9,dot(d,d)),0.,1.);
      vec2 q = (uv-line.xy-t*d) / width;
      float rr = dot(q,q);
      if (rr > 6.) continue;
      vec2 hand = d / max(1.,length(d)/.045);
      float w = exp(-rr);
      pull += w * (hand + 1.72 * (q * dot(q, hand) - hand * rr));
      contact += w;
    }
    // The thin bead trails need much less of a wake than the rake.
    float drag = tool == ${RAKE} ? .83 : (tool == ${LAY} ? .071 : .21);
    v += (drag * pull - .72 * contact * v) / max(1.,contact);
  }
  if (tool == 5) {
    vec2 q = (uv - along(uv)) / (.04 + 3.8 * brush);
    float w = exp(-dot(q,q));
    float direction = spin < 0. ? -1. : 1.;
    v += w * (.0052 * direction * across(q) - .29 * v);
  }
  if (marble > 0.) {
    vec2 a = vec2(cos(marble), sin(marble));
    vec2 b = vec2(sin(1.5 * marble), cos(1.5 * marble));
    vec2 fold = eddy(p - .21*a, .16) - eddy(p + .24*a, .14)
              + .84 * eddy(p + .16*b, .12) - .75 * eddy(p - .29*b, .115);
    v += .00019 * flow * smoothstep(0., .45, abs(spin)) * fold * (1. - smoothstep(.32, .47, r));
  }
  vec2 slide = runoff(uv, p);
  // The front of a spreading pool folds on itself. Add small eddies to
  // the swirl only where the paint is running, leaving still areas alone.
  vec2 a = 36. * p + 1.7 * sin(19. * p.yx + vec2(1.7, .6));
  vec2 b = 91. * p + 2.5 * cos(32. * p.yx);
  vec2 curls = sin(a) * cos(a.yx) + .62 * cos(b) * sin(b.yx);
  v += min(length(slide), .002) * .058 * curls * vec2(1., -1.);
  result = vec4(v / max(1., length(v) / .05), slide);
}
`;

// Remove compression so a stir rolls pigment up on either side of the
// stroke. Without this step even one fast sweep can swallow a whole pool.
export const divergence =
  header +
  `
void main() {
  vec2 p = gl_FragCoord.xy / size;
  vec2 h = vec2(1. / size, 0.);
  float div = texture(velocity, p + h).x - texture(velocity, p - h).x
            + texture(velocity, p + h.yx).y - texture(velocity, p - h.yx).y;
  result = vec4(.5 * div, 0., 0., 0.);
}
`;

export const relax =
  header +
  `
uniform sampler2D pressure;
uniform sampler2D div;
void main() {
  vec2 p = gl_FragCoord.xy / size;
  vec2 h = vec2(1. / size, 0.);
  float sum = texture(pressure, p + h).x + texture(pressure, p - h).x
            + texture(pressure, p + h.yx).x + texture(pressure, p - h.yx).x;
  result = vec4(.25 * (sum - texture(div, p).x), 0., 0., 0.);
}
`;

export const project =
  header +
  `
uniform sampler2D pressure;
void main() {
  vec2 p = gl_FragCoord.xy / size;
  vec2 h = vec2(1. / size, 0.);
  vec2 gradient = vec2(texture(pressure, p + h).x - texture(pressure, p - h).x,
    texture(pressure, p + h.yx).x - texture(pressure, p - h.yx).x);
  vec4 motion = texture(velocity, p);
  vec2 v = motion.xy - .5 * gradient;
  // The edge is open. Once the flow takes pigment across it, the plate
  // has no wall to turn the current back or collect a permanent ring.
  result = vec4(v, motion.zw);
}
`;

export const carry =
  header +
  `
void main() {
  vec2 p = gl_FragCoord.xy / size;
  result = texture(film, p + travel(p, -1.));
}
`;

export const paint =
  header +
  `
uniform sampler2D carried;
uniform vec3 ink;
uniform float poured;
uniform bool ribbon;
uniform vec3 ribbonInk;
uniform vec2 ribbonNormal;

vec4 transport(vec2 p) {
  vec2 v = -travel(p, -1.);
  vec4 old = texture(film, p);
  if (dot(v, v) < 1e-10) return old;
  // A tilt can draw from beyond the disc. Leave the trailing edge bare,
  // even on the axes where sampling would clamp to the last painted texel.
  if (length(p - v - .5) >= .5) return vec4(0.);
  // MacCormack correction. Trace the pigment back again to estimate how
  // much detail the first pass lost. Limit it to the four source texels
  // so the correction cannot invent brighter colours or negative ink.
  vec4 moved = texture(carried, p) + .5 * (old - texture(carried, p + travel(p, 1.)));
  ivec2 q = clamp(ivec2(floor((p - v) * size - .5)), ivec2(0), ivec2(int(size) - 2));
  vec4 a = texelFetch(film, q, 0);
  vec4 b = texelFetch(film, q + ivec2(1, 0), 0);
  vec4 c = texelFetch(film, q + ivec2(0, 1), 0);
  vec4 d = texelFetch(film, q + ivec2(1), 0);
  return clamp(moved, min(min(a,b),min(c,d)), max(max(a,b),max(c,d)));
}

void main() {
  vec2 p = gl_FragCoord.xy / size;
  if (length(p - .5) > .5) { result = vec4(0); return; }
  vec4 f = transport(p);
  if (tool == 1) {
    float d = length(p - along(p)) / brush;
    float amount = 1. - smoothstep(.72, 1.05, d);
    // Give the stream a rounded cross-section, with a little relief
    // between the bands so the wet ridges catch the overhead light.
    float depth = max(f.a, .62 + .36 * (1. - smoothstep(0., 1., d)));
    // Fine changes in the concentration of the stream travel with
    // the paint. A single colour can still show its folds after tilting.
    float t = poured + 1.8 * d;
    float tone = sin(t + .65 * sin(t * 1.7)) + .48 * sin(3.2 * t);
    float vein = smoothstep(.89, 1., sin(2.3 * t + .9 * cos(t)));
    vec3 colour = ink * (1. - flow * (.10 + .10 * tone));
    colour = mix(colour, vec3(1.), .26 * flow * vein);
    if (ribbon) {
      // Stripes of pigment share the spout. Across a sweep they lie
      // side by side, while a still pour nests them inside one another.
      float side = dot((p - along(p)) / brush, ribbonNormal);
      float stripe = fract(.34 * poured + .66 * side);
      float lane = smoothstep(.39, .46, stripe) * (1. - smoothstep(.87, .94, stripe));
      colour = mix(ink, ribbonInk, lane) * (1. - .06*flow*(1. + tone));
      depth *= .96 + .04 * cos(6.283185 * stripe);
    }
    depth *= 1. - flow * .08 * (.9 - .55 * tone);
    f = mix(f, vec4(colour * depth, depth), amount);
  }
  // The half-float targets can round down on every write. Quantise to a
  // step they represent exactly, including after hundreds of passes.
  result = round(clamp(f, 0., 1.) * 1024.) / 1024.;
}
`;

// A first pour of marbled inks. This runs once into the very same texture
// as the player's strokes, so the opening colours can be pulled apart too.
export const start =
  header +
  `
vec2 curl(vec2 p, vec2 centre, float radius, float angle) {
  vec2 v = p - centre;
  float a = angle * exp(-dot(v, v) / (radius * radius));
  return centre + cos(a) * v + sin(a) * across(v);
}

void main() {
  vec2 p = 2. * gl_FragCoord.xy / size - 1.;
  if (length(p) > 1.) { result = vec4(0); return; }
  p = curl(p, vec2(.46,-.3), .31, 3.8);
  p = curl(p, vec2(-.51,.17), .29, -4.2);
  p = curl(p, vec2(.04,.56), .24, 3.);
  p = curl(p, vec2(-.28,-.46), .17, -2.5);
  p = curl(p, vec2(-.04,-.02), .34, 3.9);
  float r = length(p);
  float a = atan(p.y, p.x) + r * 2.9;
  float ripples = sin(5. * a + sin(3. * a)) + .32 * sin(9. * a - 3. * r);
  float band = r + .056 * sin(2. * a) + .042 * ripples;
  float lane = band * 3.27 + .12 * sin(3. * a);
  float t = fract(lane);
  vec3 coral = vec3(1., .20, .32);
  vec3 gold = vec3(1., .65, .15);
  vec3 teal = vec3(.035, .89, .83);
  vec3 blue = vec3(.09, .26, .81);
  vec3 cream = vec3(1., .95, .77);
  vec3 colour = mix(blue, teal, smoothstep(.15, .43, t));
  colour = mix(colour, coral, smoothstep(.46, .485, t));
  colour = mix(colour, gold, smoothstep(.62, .8, t));
  colour = mix(colour, blue, smoothstep(.84, .99, t));
  colour = mix(colour, cream, 1. - smoothstep(.012, .032, abs(t - .805)));
  colour = mix(colour, cream, .84 * (1. - smoothstep(.004, .012, abs(t - .427))));
  float h = (.74 + .11 * sin(23. * lane) + .05 * cos(71. * lane)) *
    smoothstep(.025, .09, t) * (1. - smoothstep(.84, .97, t));
  h *= (1. - smoothstep(.77, .87, band + .07 * sin(6. * a))) * smoothstep(.025, .14, r);
  result = vec4(colour * h, h);
}
`;

// What kind of paint is where: metallic, glitter and neon, each as the
// thickness of paint of that kind, with the whole thickness beside them.
// It is a layer of its own that the film never reads, so a plate of plain
// paint does none of this work. It is carried by the same current as the
// film, laid by the same stream, and then brought into line with the film,
// which the tools have been at since: paint a tool took away takes its share
// of each kind with it, and paint a tool brought is of the kind already
// there, or of the chosen kind if the tool prints fresh ink.
export const finish =
  header +
  `
uniform sampler2D coat;
uniform sampler2D carriedCoat;
uniform bool moved;
uniform bool fresh;
uniform vec3 kind;

vec4 transport(vec2 p) {
  vec2 v = -travel(p, -1.);
  vec4 old = texture(coat, p);
  if (dot(v, v) < 1e-10) return old;
  if (length(p - v - .5) >= .5) return vec4(0.);
  // The same correction and the same limits as the film has, or the two
  // would drift apart along every fine thread.
  vec4 back = texture(carriedCoat, p) + .5 * (old - texture(carriedCoat, p + travel(p, 1.)));
  ivec2 q = clamp(ivec2(floor((p - v) * size - .5)), ivec2(0), ivec2(int(size) - 2));
  vec4 a = texelFetch(coat, q, 0);
  vec4 b = texelFetch(coat, q + ivec2(1, 0), 0);
  vec4 c = texelFetch(coat, q + ivec2(0, 1), 0);
  vec4 d = texelFetch(coat, q + ivec2(1), 0);
  return clamp(back, min(min(a,b),min(c,d)), max(max(a,b),max(c,d)));
}

void main() {
  vec2 p = gl_FragCoord.xy / size;
  if (length(p - .5) > .5) { result = vec4(0); return; }
  vec4 g = moved ? transport(p) : texture(coat, p);
  if (moved && tool == 1) {
    float d = length(p - along(p)) / brush;
    float amount = 1. - smoothstep(.72, 1.05, d);
    float depth = max(g.a, .62 + .36 * (1. - smoothstep(0., 1., d)));
    g = mix(g, vec4(kind * depth, depth), amount);
  }
  float height = texture(film, p).a;
  float more = height - g.a;
  if (more > 0.) g.rgb += (fresh ? kind : (g.a > .02 ? g.rgb / g.a : vec3(0.))) * more;
  else g.rgb *= height / max(g.a, 1e-4);
  g.a = height;
  result = round(clamp(g, 0., 1.) * 1024.) / 1024.;
}
`;
