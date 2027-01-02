#version 300 es
precision highp float;

// Paint that is not on anything yet: a glob in the hand or in the air, the
// shadow it throws on its way in, and the pots to dip into. Drawn straight
// to the screen, in canvas pixels.

in vec2 vAt;
flat in vec4 vLine;
flat in vec4 vShape; // radius at each end, how solid, and 0 paint, 1 shadow, 2 ring
flat in vec3 vInk;

out vec4 oColor;

const vec3 LAMP = vec3(-0.5, 0.62, 0.6);

void main() {
  vec2 pa = vAt - vLine.xy;
  vec2 ba = vLine.zw - vLine.xy;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
  float r = mix(vShape.x, vShape.y, h);
  vec2 off = pa - ba * h;
  float d = length(off);

  if (vShape.w > 1.5) {
    // A ring, to say which pot is the one in the hand.
    float band = 1.0 - smoothstep(0.8, 2.2, abs(d - r));
    oColor = vec4(vInk, band * vShape.z);
    return;
  }
  if (vShape.w > 0.5) {
    float soft = 1.0 - smoothstep(0.35 * r, r, d);
    oColor = vec4(0.03, 0.03, 0.05, soft * vShape.z);
    return;
  }

  // Lit as a bead of wet paint: round, with the lamp in it.
  vec2 lean = off / max(r, 1e-3);
  lean.y = -lean.y;
  float up = sqrt(max(0.0, 1.0 - dot(lean, lean)));
  vec3 n = vec3(lean, up);
  vec3 lamp = normalize(LAMP);
  float lit = 0.42 + 0.58 * max(dot(n, lamp), 0.0);
  float glint = pow(max(dot(n, normalize(lamp + vec3(0.0, 0.0, 1.0))), 0.0), 48.0);
  vec3 colour = vInk * lit * (0.82 + 0.18 * up) + 0.75 * glint;
  oColor = vec4(colour, (1.0 - smoothstep(r - 1.5, r, d)) * vShape.z);
}
