#version 300 es
precision highp float;

// A spiral behind a porthole. The CPU owns how far it has turned and how
// tightly it is wound; this only draws it. limits.ts has the same pattern in
// TypeScript, where the tests can measure it, so change the two together.

uniform vec2 uRes;
// The middle of the disc and its radius, in device pixels.
uniform vec2 uCentre;
uniform float uRadius;
uniform float uArms;
uniform float uWinding;
uniform float uTurn;
// 1 as a rule, and 0 while the number of arms changes.
uniform float uShow;
// Where the pattern begins and is at full strength, as shares of the radius.
uniform vec2 uFade;
// The two band colours, as light and not as screen values.
uniform vec3 uLight;
uniform vec3 uDark;

out vec4 fragColor;

const vec3 WALL = vec3(0.0075, 0.014, 0.027);
const float RIM = 0.075;

// Cheap value hash, used only to dither away gradient banding. It never
// changes with time: a dither that did would be a flicker of its own.
float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

vec3 toScreen(vec3 light) {
  vec3 low = light * 12.92;
  vec3 high = 1.055 * pow(max(light, 0.0), vec3(1.0 / 2.4)) - 0.055;
  return mix(low, high, step(0.0031308, light));
}

void main() {
  // The toy works in y-down screen coordinates; gl_FragCoord is y-up.
  vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 d = (p - uCentre) / uRadius;
  float r = length(d);
  float pixel = 1.0 / uRadius;

  vec3 mid = 0.5 * (uLight + uDark);

  // The pattern. The same line as band() in limits.ts.
  float wave = sin(uArms * (atan(d.y, d.x) - uTurn) + uWinding * log(max(r, 1e-4)));
  float show = uShow * smoothstep(uFade.x, uFade.y, r);
  vec3 disc = mix(uDark, uLight, 0.5 + 0.5 * wave * show);

  // A shallow bowl: darker toward the rim, which never moves. It scales both
  // colours alike, so it cannot add to the contrast between them.
  disc *= mix(1.0, 0.6, smoothstep(0.35, 1.0, r));
  // The still point the eye rests on.
  float hub = 1.0 - smoothstep(0.022, 0.022 + 2.0 * pixel, r);
  disc = mix(disc, mid * 1.5, hub);

  // The rim, lit from the upper left.
  float across = clamp((r - 1.0) / RIM, 0.0, 1.0);
  float lit = dot(normalize(d + 1e-5), vec2(-0.6, -0.8));
  vec3 rim = mix(mid * 0.5, vec3(0.36, 0.41, 0.47), 0.5);
  rim *= 0.55 + 0.35 * sin(across * 3.14159) + 0.2 * lit * (1.0 - 2.0 * across);

  // The wall it is set in, with the shade the rim throws on it.
  float beyond = r - 1.0 - RIM;
  vec3 wall = WALL * (1.0 + 0.9 * exp(-beyond * 2.2));
  wall *= 1.0 - 0.55 * exp(-max(beyond, 0.0) * 18.0);

  vec3 colour = disc;
  colour = mix(colour, rim, smoothstep(1.0 - pixel, 1.0 + pixel, r));
  colour = mix(colour, wall, smoothstep(-pixel, pixel, beyond));

  colour = toScreen(colour) + (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  fragColor = vec4(colour, 1.0);
}
