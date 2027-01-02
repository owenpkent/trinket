#version 300 es
precision highp float;

// A small copy of what the runs of paint need to know, to be read back once
// and kept: which way each place faces, whether it is the thing, how thirsty.

uniform sampler2D uNormal;
uniform sampler2D uMatter;
uniform vec2 uSize;

out vec4 oField;

void main() {
  vec2 uv = gl_FragCoord.xy / uSize;
  vec4 matter = texture(uMatter, uv);
  oField = vec4(texture(uNormal, uv).zw, matter.g, matter.a);
}
