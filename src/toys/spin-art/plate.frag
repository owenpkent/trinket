#version 300 es
precision highp float;
precision highp sampler2D;

uniform sampler2D film;
uniform sampler2D ground;
uniform float groundScale;
uniform vec2 resolution;
uniform vec3 plate;
uniform vec2 turn;
uniform bool picture;
uniform vec4 wells;
uniform vec3 palette[8];
uniform int picked;
uniform int second;
uniform bool ribbon;
uniform vec3 ribbonInk;
uniform int hover;
uniform float dpr;
uniform vec3 cursor;
uniform float grip;
uniform vec2 drive;
uniform vec3 ink;
uniform int tool;
out vec4 result;

vec3 liquid(vec2 uv) {
  vec4 sampleInk = texture(film, uv);
  float height = sampleInk.a;
  vec3 base = vec3(.045, .074, .143);
  if (height < .005) return base;
  vec3 pigment = clamp(sampleInk.rgb / max(.13, height), 0., 1.);
  vec2 h = vec2(.0018, 0.);
  // Light stays above the bench as the plate turns beneath it. The normal
  // comes from the thickness of the actual paint, including a new stroke.
  vec2 slope = vec2(texture(film, uv + h).a - texture(film, uv - h).a,
                    texture(film, uv + h.yx).a - texture(film, uv - h.yx).a);
  // A broad bevel catches the reflection of the softbox even where
  // the meniscus itself is narrower than a screen pixel.
  vec2 k = 3.8 * h;
  vec2 bevel = vec2(texture(film, uv+k).a - texture(film, uv-k).a,
                    texture(film, uv+k.yx).a - texture(film, uv-k.yx).a);
  slope = mat2(turn.x, turn.y, -turn.y, turn.x) * (.78 * slope + .45 * bevel);
  vec3 n = normalize(vec3(-1.75 * slope, 1.));
  vec3 sun = normalize(vec3(-.47, -.63, 1.));
  vec3 reflection = reflect(vec3(0.,0.,-1.),n);
  float shine = pow(max(dot(reflection, sun), 0.), 22.);
  float rim = pow(max(dot(reflection, normalize(vec3(.86,.38,.62))), 0.), 14.);
  float fill = .66 + .32 * dot(n, sun) + .14 * height;
  vec3 colour = pigment * fill + .66 * shine * vec3(1., .98, .95) + .24 * rim * vec3(.76,.93,1.);
  return mix(base, colour, smoothstep(.01, .39, height));
}

float disc(float distanceToCentre, float radius) {
  return 1. - smoothstep(radius - .7, radius + .7, distanceToCentre);
}

void main() {
  // A readPixels row goes straight into the saved image, top row first.
  vec2 px = gl_FragCoord.xy;
  if (!picture) px.y = resolution.y - px.y;
  vec2 p = (px - plate.xy) / plate.z;
  float r = length(p);
  vec2 local = mat2(turn.x, -turn.y, turn.y, turn.x) * p;
  vec3 paint = r <= 1.002 ? liquid(.5 + .5 * local) : vec3(0.);
  float face = disc(r * plate.z, plate.z);
  if (picture) {
    result = vec4(paint, face);
    return;
  }

  vec3 colour = mix(vec3(.13,.19,.27), vec3(.034,.054,.085), smoothstep(.3, 1.9, r));
  // The worktop follows the centre and scale of the disc but never
  // turns with it. The rim, paint wells and tools sit above the stains.
  vec2 at = vec2(p.x, -p.y) * groundScale;
  if (r > 1. && max(abs(at.x),abs(at.y)) < .5) {
    vec4 stain = texture(ground, .5 + at);
    colour = stain.rgb + colour * (1. - stain.a);
  }
  if (r < 1.18) {
    colour *= .34 + .66 * smoothstep(1.04, 1.15, length(p - vec2(0.,.034)));
    vec2 n = p / max(r, .001);
    float glint = dot(n, vec2(-.63,-.77));
    float light = .15 + .17 * glint + .62 * pow(abs(glint), 6.) + .26 * pow(abs(n.x), 22.);
    vec3 steel = vec3(.14,.2,.28) + light * vec3(.68,.72,.76);
    colour = mix(colour, steel, disc(r * plate.z, 1.053 * plate.z));
    colour = mix(colour, vec3(.036,.066,.105), disc(r * plate.z, 1.045 * plate.z));
    colour = mix(colour, steel, disc(r * plate.z, 1.029 * plate.z));
    colour = mix(colour, vec3(.021,.033,.066), disc(r * plate.z, 1.011 * plate.z));
    if (r > 1.011 && r < 1.053) {
      float ticks = pow(max(cos(96. * atan(local.y,local.x)),0.), 3.);
      float band = 1. - smoothstep(.008,.014,abs(r - 1.032));
      colour += band * (.16 + grip * .45) * ticks * vec3(.66,.88,1.);
      colour = mix(colour, vec3(.12,.86,.94), grip * (.28 + .38 * band));

      // The outer scale is fixed to the housing. The arc grows from
      // twelve o'clock in the direction of travel. The short white mark
      // shows where the motor is headed while the plate catches up.
      float bearing = atan(p.x,-p.y);
      float speed = 2.62 * clamp(drive.x, -1., 1.);
      float along = bearing * sign(speed);
      float lit = smoothstep(0.,.012,along) * (1.-smoothstep(0.,.012,along-abs(speed)));
      float strip = 1.-smoothstep(.004,.007,abs(r-1.046));
      vec3 cyan = mix(vec3(.035,.44,.59),vec3(.23,.98,1.),clamp(along/max(.01,abs(speed)),0.,1.));
      colour = mix(colour,cyan,lit*strip);
      float mark = 1.-smoothstep(.005,.013,abs(bearing-2.62*drive.y));
      float catching = smoothstep(.01,.07,abs(drive.x-drive.y));
      colour = mix(colour,vec3(.9,1.,1.),mark*catching*smoothstep(1.024,1.034,r));
    }
    colour = mix(colour, vec3(.39,.92,1.), disc(length(local - vec2(0., -1.037)) * plate.z, .009 * plate.z));
    paint *= 1. - .39 * smoothstep(.95, 1., r);
    paint += vec3(.04,.06,.09) * smoothstep(.28, 1., -.5 * p.x - .83 * p.y);
    colour = mix(colour, paint, face);
  }
  if (wells.z + wells.w > 0.) {
    vec2 delta = px - wells.xy;
    int i = int(clamp(round(dot(delta, wells.zw) / dot(wells.zw, wells.zw)), 0., 7.));
    vec2 d = (delta - float(i) * wells.zw) / dpr;
    float l = length(d);
    if (i == picked || i == hover)
      colour = mix(colour, i == picked ? vec3(1.) : vec3(.51,.62,.73), disc(l, 20.));
    if (i == second && (i != picked || d.x > 0.))
      colour = mix(colour, vec3(.18,.91,1.), disc(l, 21.));
    colour = mix(colour, vec3(.018,.033,.073), disc(l, 18.));
    colour = mix(colour, palette[i] * (1.04 - .22 * smoothstep(9., 16., l)), disc(l, 15.));
    colour = mix(colour, vec3(1.), .55 * disc(length(d + vec2(6.,7.)), 2.8));
  }
  if (cursor.z > 0.) {
    float d = length(px - cursor.xy);
    float edge = abs(d - cursor.z);
    colour = mix(colour, vec3(.02,.03,.08), disc(edge, 1.8 * dpr));
    colour = mix(colour, vec3(1.), disc(edge, .85 * dpr));
    if (tool == 1) {
      vec3 tip = ribbon && px.x > cursor.x ? ribbonInk : ink;
      colour = mix(colour, tip, .86 * disc(d, cursor.z - dpr));
    }
  }
  result = vec4(colour, 1.);
}
