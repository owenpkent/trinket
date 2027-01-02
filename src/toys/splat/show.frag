#version 300 es
precision highp float;

// What is seen: the scene as it was drawn once, with the paint on it, lit.
// The paint is a colour and a thickness, and its shine comes from how the
// thickness rises and falls.

uniform sampler2D uNormal;
uniform sampler2D uBase;
uniform sampler2D uMatter;
uniform sampler2D uPaint;
uniform sampler2D uFinish;
uniform vec2 uRes;
uniform vec3 uView; // where the scene's corner is on the canvas, and canvas pixels to a scene pixel
uniform vec2 uScene;
uniform vec2 uLamp; // the pointer, -1 to 1 across the canvas, which the shine leans towards
uniform float uFlip; // 1 on the screen. A picture is read back top row first, and is not flipped.

out vec4 oColor;

// The same lamp as scene.frag, which cast the shadows.
const vec3 LAMP = vec3(-0.5, 0.62, 0.6);
// How steep a rise in the paint looks.
const float RELIEF = 6.5;

vec3 facing(vec2 xy) {
  return vec3(xy, sqrt(max(0.0, 1.0 - dot(xy, xy))));
}

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

void main() {
  vec2 at = vec2(gl_FragCoord.x, uFlip > 0.5 ? uRes.y - gl_FragCoord.y : gl_FragCoord.y);
  vec2 s = (at - uView.xy) / uView.z;
  vec2 uv = s / uScene;
  vec2 px = 1.0 / uScene;

  vec4 normals = texture(uNormal, uv);
  vec4 base = texture(uBase, uv);
  vec4 matter = texture(uMatter, uv);
  vec4 paint = texture(uPaint, uv);
  vec3 finish = texture(uFinish, uv).rgb;

  float a = paint.a;
  vec2 rise = 0.5 * vec2(
    texture(uPaint, uv + vec2(px.x, 0.0)).a - texture(uPaint, uv - vec2(px.x, 0.0)).a,
    texture(uPaint, uv + vec2(0.0, px.y)).a - texture(uPaint, uv - vec2(0.0, px.y)).a
  );
  // One pixel of edge at any size of window.
  float cover = clamp((a - 0.02) / max(fwidth(a), 1e-4) + 0.5, 0.0, 1.0);

  vec3 lamp = normalize(LAMP);
  vec3 fill = normalize(vec3(0.7, 0.2, 0.55));
  vec3 eye = vec3(0.0, 0.0, 1.0);
  vec3 mid = normalize(normalize(lamp + vec3(0.45 * uLamp, 0.0)) + eye);
  vec3 fine = facing(normals.xy);
  vec3 even = facing(normals.zw);
  float light = base.a;
  float dim = mix(0.55, 1.0, light);

  vec3 bare = base.rgb * (
    0.34 * dim + 0.78 * light * max(dot(fine, lamp), 0.0) + 0.14 * max(dot(fine, fill), 0.0)
  );
  // Glazed things have a shine of their own.
  bare += matter.b * light * 0.6 * pow(max(dot(fine, mid), 0.0), 70.0);
  // Thick paint stands off the wall, and shades the side away from the lamp.
  float lee = texture(uPaint, uv + px * vec2(-2.5, -2.5)).a;
  bare *= 1.0 - 0.3 * smoothstep(0.02, 0.25, lee);

  // A thick coat fills the grain under it, and a thin one follows it.
  float level = clamp(a * 1.5, 0.0, 0.8);
  vec3 n = normalize(
    vec3(
      mix(fine.xy, even.xy, level) + RELIEF * vec2(-rise.x, rise.y),
      mix(fine.z, even.z, level)
    )
  );
  float shine = finish.r;
  float metal = finish.g;
  float glitter = finish.b;

  vec3 lit = paint.rgb * (
    0.36 * dim + 0.74 * light * max(dot(n, lamp), 0.0) + 0.14 * max(dot(n, fill), 0.0)
  );
  // Where a ray from the eye goes once it has met the paint: into a window
  // up and to the left, or into the room.
  vec3 bounce = 2.0 * n.z * n - eye;
  vec2 seen = bounce.xy - 0.25 * uLamp;
  float window =
    smoothstep(0.16, 0.32, seen.y) *
    smoothstep(0.88, 0.72, seen.y) *
    smoothstep(-0.82, -0.66, seen.x) *
    smoothstep(0.04, -0.12, seen.x);
  float room = 0.5 + 0.5 * bounce.y;
  float spark = pow(max(dot(n, mid), 0.0), mix(12.0, 110.0, shine));
  vec3 wet = vec3(dim * (spark * mix(0.05, 0.85, shine) + 0.34 * shine * window));
  // Metal has little colour of its own: a broad sheen that comes and goes
  // with the way it faces, and the room in it.
  float sheen = pow(max(dot(n, mid), 0.0), 3.0);
  vec3 plated = paint.rgb * (0.3 + 0.95 * sheen + 0.2 * room + 1.1 * window + 1.4 * spark) * dim;
  lit = mix(lit, plated, metal);
  wet *= 1.0 - 0.7 * metal;
  // Flakes lying every which way, each catching the lamp in its own place.
  vec2 cell = floor(s / 2.4);
  vec3 flake = normalize(n + 0.6 * vec3(hash(cell + 3.1) - 0.5, hash(cell + 7.7) - 0.5, 0.0));
  float flash = pow(max(dot(flake, mid), 0.0), 90.0) * step(0.35, hash(cell));
  // Each flake is a little lighter or darker than the next, lit or not.
  lit *= 1.0 + glitter * 0.5 * (hash(cell + 1.7) - 0.5);
  wet += glitter * dim * 2.2 * flash * mix(vec3(1.0), paint.rgb, 0.35);

  vec3 colour = mix(bare, lit + wet, cover);
  // The room falls away into shade at its corners.
  vec2 corner = (at / uRes - 0.5) * vec2(1.0, 0.92);
  colour *= 1.0 - 0.3 * smoothstep(0.3, 0.85, length(corner));
  oColor = vec4(colour, 1.0);
}
