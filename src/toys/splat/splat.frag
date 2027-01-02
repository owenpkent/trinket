#version 300 es
precision highp float;

// One throw, landed. The blobs add up to a field, and the paint is wherever
// the field is over a threshold, so blobs that lie close flow together.
// Drawn twice: once for the colour, once for how thick it lies.

const int MAX_BLOBS = 128;
// REACH in throw.ts, squared.
const float REACH2 = 3.0276;
const float EDGE = 0.3;

uniform sampler2D uMatter;
uniform vec4 uBlobs[MAX_BLOBS]; // x, y, radius, flew free
uniform int uCount;
uniform vec2 uCentre;
uniform vec3 uSquash; // which way the surface faces, and the stretch that undoes it
uniform float uOnThing;
uniform vec3 uInk;
uniform vec3 uFinish;
uniform float uCoat; // how thick one coat lies, below 1
uniform float uBevel; // scene pixels from the edge to the full thickness
uniform int uPass;

layout(location = 0) out vec4 oPaint;
layout(location = 1) out vec4 oFinish;

void main() {
  vec2 p = gl_FragCoord.xy - uCentre;
  vec2 q = p + uSquash.xy * dot(uSquash.xy, p) * uSquash.z;
  float body = 0.0;
  float loose = 0.0;
  for (int i = 0; i < uCount; i++) {
    vec4 blob = uBlobs[i];
    vec2 d = q - blob.xy;
    float w = max(0.0, 1.0 - dot(d, d) / (blob.z * blob.z * REACH2));
    w = w * w * w;
    if (blob.w > 0.5) loose += w;
    else body += w;
  }
  vec4 matter = texelFetch(uMatter, ivec2(gl_FragCoord.xy), 0);
  // The body stays on what it hit: a splat on the thing does not carry on
  // across the wall behind it. Drops that flew free land where they land.
  // An outline is a pixel or so of both, and the paint thins across it.
  float thing = clamp(2.0 * matter.g - 1.0, 0.0, 1.0);
  float same = uOnThing > 0.5 ? thing : 1.0 - thing;
  float whole = body + loose;
  // Rough ground breaks the edge up: thin paint runs on along the hollows and
  // stops short of the ridges.
  float over = body * same + loose - EDGE - 0.1 * (matter.r - 0.5);
  // Pixels in from the edge, near enough. The slope is taken from the smooth
  // field, for the mask and the grain have steps in them.
  float slope = length(vec2(dFdx(whole), dFdy(whole)));
  float inside = over / max(slope, 1e-5);

  if (uPass == 0) {
    // A little past the edge, so that no pixel that shows is short of colour.
    float c = clamp(inside + 2.5, 0.0, 1.0);
    oPaint = vec4(uInk, c);
    oFinish = vec4(uFinish, c);
  } else {
    float t = clamp(inside / uBevel, 0.0, 1.0);
    // Round at the edge like a drop, and a little fuller where more landed.
    float dome = sqrt(1.0 - (1.0 - t) * (1.0 - t));
    float a = uCoat * dome * (0.72 + 0.28 * (1.0 - exp(-1.2 * max(over, 0.0))));
    oPaint = vec4(0.0, 0.0, 0.0, a);
    oFinish = vec4(0.0, 0.0, 0.0, a);
  }
}
