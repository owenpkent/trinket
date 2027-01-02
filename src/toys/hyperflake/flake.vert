#version 300 es
precision highp float;

// One segment of the crystal for each instance: its two ends in every plane, a
// plane being a complex number, and then when it grows, how heavy it is and
// which plane it runs in.
layout(location = 0) in vec4 aFrom0;
layout(location = 1) in vec4 aFrom1;
layout(location = 2) in vec4 aTo0;
layout(location = 3) in vec4 aTo1;
layout(location = 4) in vec4 aAbout;

// How much of each plane is seen, and turned how far: a complex number for each.
uniform vec4 uView0;
uniform vec4 uView1;
uniform vec2 uRes;
// The middle of the flake, in pixels from the top left, and pixels for each of its units.
uniform vec2 uMiddle;
uniform float uScale;
uniform float uGrow;
// Half the width of the heaviest line, and how much wider a line gets for each
// unit it lies out of view, both in pixels.
uniform float uLine;
uniform float uHaze;
uniform float uBright;
uniform vec3 uTint[4];

flat out vec4 vEnds;
flat out vec2 vRadii;
flat out vec3 vFrom;
flat out vec3 vTo;
out vec2 vAt;

vec2 turned(vec2 w, vec2 q) {
  return vec2(w.x * q.x - w.y * q.y, w.x * q.y + w.y * q.x);
}

// Where a place in the crystal falls on the screen.
vec2 shadow(vec4 q0, vec4 q1) {
  return turned(uView0.xy, q0.xy) + turned(uView0.zw, q0.zw) + turned(uView1.xy, q1.xy) +
    turned(uView1.zw, q1.zw);
}

// How much of a place lies out of the plane of the screen. In x, as a distance:
// what is left of its distance from the middle once the part that is seen is
// taken away. In y, as a share of it, 0 for a place seen whole and 1 for one
// seen end on.
vec2 hidden(vec4 q0, vec4 q1, vec2 seen) {
  float all = dot(q0, q0) + dot(q1, q1);
  float out2 = max(all - dot(seen, seen), 0.0);
  return vec2(sqrt(out2), all > 1e-8 ? min(out2 / all, 1.0) : -1.0);
}

void main() {
  float grown = clamp((uGrow - aAbout.x) / max(aAbout.y - aAbout.x, 1e-5), 0.0, 1.0);
  if (grown <= 0.0) {
    // Not grown yet: nowhere on the screen.
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vEnds = vec4(0.0);
    vRadii = vec2(1.0);
    vFrom = vec3(0.0);
    vTo = vec3(0.0);
    vAt = vec2(0.0);
    return;
  }
  vec4 to0 = mix(aFrom0, aTo0, grown);
  vec4 to1 = mix(aFrom1, aTo1, grown);
  vec2 a = shadow(aFrom0, aFrom1);
  vec2 b = shadow(to0, to1);
  vec2 hiddenA = hidden(aFrom0, aFrom1, a);
  vec2 hiddenB = hidden(to0, to1, b);
  vec2 deep = vec2(hiddenA.x, hiddenB.x);
  // The very middle is in every plane and out of none, so an arm is judged by its tip.
  vec2 share = vec2(hiddenA.y < 0.0 ? hiddenB.y : hiddenA.y, hiddenB.y);

  vec2 pa = uMiddle + a * uScale;
  vec2 pb = uMiddle + b * uScale;
  float core = uLine * (0.5 + 0.5 * aAbout.z);
  vec2 radii = core + uHaze * deep;
  // What lies out of view is out of focus, wider and so fainter, and what is
  // seen end on is not drawn at all, or it would pile up as a glare in the middle.
  vec2 light = uBright * aAbout.z * (core / radii) * (1.0 - smoothstep(0.5, 1.0, share));
  vec3 tint = uTint[int(aAbout.w + 0.5)];
  // White where it lies in the screen, and its plane's own colour as it leaves.
  vFrom = mix(vec3(1.0), tint, 0.3 + 0.7 * smoothstep(0.05, 0.6, share.x)) * light.x;
  vTo = mix(vec3(1.0), tint, 0.3 + 0.7 * smoothstep(0.05, 0.6, share.y)) * light.y;
  vEnds = vec4(pa, pb);
  vRadii = radii;

  vec2 along = pb - pa;
  float len = length(along);
  vec2 dir = len > 1e-4 ? along / len : vec2(1.0, 0.0);
  vec2 side = vec2(-dir.y, dir.x);
  // As far out as the light of the wider end still shows.
  float reach = 2.4 * max(radii.x, radii.y);
  float end = float(gl_VertexID & 1);
  float across = float(gl_VertexID >> 1) * 2.0 - 1.0;
  vec2 at = mix(pa - dir * reach, pb + dir * reach, end) + side * reach * across;
  vAt = at;
  gl_Position = vec4(at.x / uRes.x * 2.0 - 1.0, 1.0 - at.y / uRes.y * 2.0, 0.0, 1.0);
}
