#version 300 es
precision highp float;

// The track a run of paint leaves in one tick, and the specks that fly off a
// swung hand. Drawn twice, like a splat: the colour, then how thick it lies.

uniform sampler2D uMatter;
uniform int uPass;

in vec2 vAt;
flat in vec4 vLine;
flat in vec4 vShape;
flat in vec3 vInk;
flat in vec3 vFinish;

layout(location = 0) out vec4 oPaint;
layout(location = 1) out vec4 oFinish;

void main() {
  vec2 pa = vAt - vLine.xy;
  vec2 ba = vLine.zw - vLine.xy;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
  float r = mix(vShape.x, vShape.y, h);
  float grain = texelFetch(uMatter, ivec2(gl_FragCoord.xy), 0).r;
  float inside = r - length(pa - ba * h) - 1.4 * (grain - 0.5);
  if (uPass == 0) {
    float c = clamp(inside + 2.5, 0.0, 1.0);
    oPaint = vec4(vInk, c);
    oFinish = vec4(vFinish, c);
  } else {
    float t = clamp(inside / max(r, 1.0), 0.0, 1.0);
    float a = vShape.z * sqrt(1.0 - (1.0 - t) * (1.0 - t));
    oPaint = vec4(0.0, 0.0, 0.0, a);
    oFinish = vec4(0.0, 0.0, 0.0, a);
  }
}
