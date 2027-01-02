#version 300 es
precision highp float;

// One stroke of paint: a line with a round end of its own radius at each
// end. A box is drawn round it and the fragment shader finds the shape.

layout(location = 0) in vec4 aLine; // x0, y0, x1, y1
layout(location = 1) in vec4 aShape; // radius at each end, how thick it lies, what kind it is
layout(location = 2) in vec3 aInk;
layout(location = 3) in vec3 aFinish;

uniform vec2 uSize;
uniform float uFlip; // -1 to draw to the screen, where y goes the other way

out vec2 vAt;
flat out vec4 vLine;
flat out vec4 vShape;
flat out vec3 vInk;
flat out vec3 vFinish;

void main() {
  vec2 corner = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  float r = max(aShape.x, aShape.y) + 3.0;
  vec2 low = min(aLine.xy, aLine.zw) - r;
  vec2 high = max(aLine.xy, aLine.zw) + r;
  vAt = mix(low, high, corner);
  vLine = aLine;
  vShape = aShape;
  vInk = aInk;
  vFinish = aFinish;
  vec2 clip = vAt / uSize * 2.0 - 1.0;
  gl_Position = vec4(clip.x, clip.y * uFlip, 0.0, 1.0);
}
