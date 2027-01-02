#version 300 es
precision highp float;

// The light of the flake over a night sky. The light was drawn with no upper
// limit, so here it is brought back into what a screen can show, and its
// smaller copies are laid over it as the glow round the ice.

uniform sampler2D uLight;
uniform vec2 uRes;
uniform vec2 uMiddle;
uniform float uReach;
uniform float uGlow;
uniform vec3 uSkyNear;
uniform vec3 uSkyFar;

out vec4 outColor;

// A smaller copy read at four places round this one. Read at one place it shows
// its pixels as squares, which crawl as the flake turns.
vec3 soft(vec2 uv, float level) {
  vec2 texel = exp2(level) / uRes * 0.5;
  return 0.25 * (
    textureLod(uLight, uv + texel * vec2(1.0, 1.0), level).rgb +
    textureLod(uLight, uv + texel * vec2(-1.0, 1.0), level).rgb +
    textureLod(uLight, uv + texel * vec2(1.0, -1.0), level).rgb +
    textureLod(uLight, uv + texel * vec2(-1.0, -1.0), level).rgb
  );
}

float grain(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec3 light = textureLod(uLight, uv, 0.0).rgb;
  vec3 glow =
    soft(uv, 1.0) * 0.3 + soft(uv, 2.0) * 0.3 + soft(uv, 3.0) * 0.3 + soft(uv, 4.0) * 0.3 +
    soft(uv, 5.0) * 0.3 + soft(uv, 6.0) * 0.3;

  vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  float out01 = clamp(length(p - uMiddle) / uReach, 0.0, 1.0);
  vec3 sky = mix(uSkyNear, uSkyFar, smoothstep(0.0, 1.0, out01));

  vec3 lit = 1.0 - exp(-(light + glow * uGlow));
  vec3 color = sky + lit * (1.0 - sky);
  // A grain finer than one step of brightness, or the dark sky shows as rings.
  color += (grain(gl_FragCoord.xy) - 0.5) / 255.0;
  outColor = vec4(color, 1.0);
}
