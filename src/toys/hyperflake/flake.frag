#version 300 es
precision highp float;

// A line of light with soft edges. It is added to whatever is there already, so
// where lines cross or pile up the ice is brighter.

flat in vec4 vEnds;
flat in vec2 vRadii;
flat in vec3 vFrom;
flat in vec3 vTo;
in vec2 vAt;

out vec4 outColor;

void main() {
  vec2 from = vEnds.xy;
  vec2 along = vEnds.zw - from;
  float t = clamp(dot(vAt - from, along) / max(dot(along, along), 1e-6), 0.0, 1.0);
  vec2 off = vAt - (from + along * t);
  float radius = mix(vRadii.x, vRadii.y, t);
  float light = exp(-dot(off, off) / (radius * radius));
  outColor = vec4(mix(vFrom, vTo, t) * light, 1.0);
}
