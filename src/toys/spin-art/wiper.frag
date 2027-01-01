#version 300 es
precision highp float;
precision highp sampler2D;

uniform sampler2D wet;
uniform vec2 centre;
uniform vec2 axis;
uniform float span;
uniform float depth;
uniform float pressure;
uniform bool sponge;
uniform vec3 ink;
uniform float loadInk;
out vec4 result;

float box(vec2 p, vec2 size, float radius) {
  vec2 q = abs(p) - size + radius;
  return length(max(q,0.)) + min(max(q.x,q.y),0.) - radius;
}

float mask(float d) {
  return 1. - smoothstep(-.72,.72,d*span);
}

void layer(vec3 rgb, float opacity) {
  result = vec4(rgb,1.) * opacity + result * (1.-opacity);
}

float hash(vec2 p) {
  vec3 a = fract(p.xyx * vec3(.121,.109,.157));
  a += dot(a,a.yzx+31.32);
  return fract((a.x+a.y)*a.z);
}

void foam(vec2 p, vec2 shadow, vec2 light, vec4 stain) {
  vec2 size = vec2(depth,1.);
  float edge = box(p,size,.25);
  float under = box(p-shadow,size,.25);
  layer(vec3(.01,.02,.05),.57*(1.-smoothstep(-.06,.18,under)));
  // The scouring layer stays in contact as the foam compresses over it.
  layer(vec3(.02,.24,.25),mask(box(p-.52*shadow,size,.25)));
  layer(vec3(.08,.62,.55),mask(box(p-.34*shadow,size,.25)));
  vec2 cells = p * vec2(8./depth,14.);
  vec2 tile = floor(cells);
  vec2 pore = fract(cells)-.5 + .37*(vec2(hash(tile),hash(tile+21.))-.5);
  float r = length(pore)-.06-.25*hash(tile+81.);
  float fleck = hash(floor(cells*3.));
  vec3 gold = mix(vec3(1.,.56,.067),vec3(1.,.87,.31),.6+.38*dot(p,light));
  vec3 colour = stain.rgb / max(stain.a,.01);
  float soaked = smoothstep(.02,.52,sqrt(stain.a)*pressure) * smoothstep(.03,.87,abs(p.x)/depth+.34*fleck+.11*sin(12.*p.y));
  gold = mix(gold,colour,.79*soaked);
  float dip = smoothstep(.38,1.,-p.x/depth + .39*fleck + .09*sin(17.*p.y));
  gold = mix(gold,ink,loadInk*dip);
  gold *= .93+.13*fleck-.33*(1.-smoothstep(-.1,.08,r));
  gold += .16*(1.-smoothstep(.01,.1,abs(r-.08))) * max(0.,-4.*dot(pore,light));
  vec2 n = normalize(p - clamp(p,-size+.28,size-.28)+vec2(.0001));
  gold += (.3*dot(light,n)-.09)*smoothstep(-.18,0.,edge);
  layer(gold,mask(edge));
}

void blade(vec2 p, vec2 shadow, vec2 light, vec4 stain) {
  // The wet lip bows back at the ends as the rubber loads up.
  p.x += pressure*.055*p.y*p.y;
  vec2 grip = p + vec2(.49-.06*pressure,0.);
  vec2 bar = p + vec2(.085,0.);
  float handle = box(grip,vec2(.41,.151),.126);
  float beam = box(bar,vec2(.103,.936),.048);
  float rubber = box(p,vec2(.125,1.),.05);
  float bottom = min(box(grip-shadow,vec2(.41,.15),.125),box(p-.5*shadow,vec2(.15,1.),.06));
  layer(vec3(.01,.018,.034),.61*(1.-smoothstep(-.03,.14,bottom)));

  float amount = pressure * clamp(stain.a,0.,1.);
  float bead = .136*sqrt(amount) * (1.+.13*sin(p.y*14.)+.065*cos(p.y*33.));
  float x = p.x-.092-.7*bead;
  float d = length(vec2(x,max(0.,abs(p.y)-.97))) - bead;
  vec3 pigment = stain.rgb / max(.06,stain.a);
  float highlight = 1.-smoothstep(.002,.021,abs(x-.48*bead));
  float gloss = .21 + .43*pow(.5+.5*cos(15.*p.y),2.);
  layer(pigment*(1.06+.2*sin(11.*p.y)) + gloss*highlight,mask(d)*smoothstep(0.,.09,amount));

  layer(vec3(.013,.025,.046),mask(rubber));
  layer(vec3(.08,.18,.24),mask(rubber+.025));
  layer(vec3(.24,.47,.53),mask(abs(p.x-.083)-.012)*mask(rubber));
  layer(vec3(.055,.10,.16),mask(beam-.025));
  float metal = .52+.35*cos(29.*bar.x+1.)+.1*dot(p,light);
  layer(vec3(.11,.18,.25)+vec3(.82,.81,.79)*metal, mask(beam));
  float screw = length(vec2(bar.x,abs(bar.y)-.82));
  layer(vec3(.06,.13,.21),mask(screw-.05));
  layer(vec3(.89,.97,1.),mask(screw-.027));

  layer(vec3(.012,.026,.06),mask(handle-.034));
  float ridge = smoothstep(.25,.9,cos(grip.x*66.))*(1.-smoothstep(.19,.24,abs(grip.x)));
  vec3 cyan = mix(vec3(.012,.30,.41),vec3(.13,.96,.94),.55+.45*cos(grip.y*20.+.75));
  cyan *= 1.-.18*ridge;
  cyan += .25*(1.-smoothstep(.0,.021,abs(handle+.035)));
  layer(cyan,mask(handle));
  float hole = length(grip+vec2(.289,0.));
  layer(vec3(.78,.98,1.),mask(hole-.061));
  layer(vec3(.025,.064,.108),mask(hole-.038));
}

void main() {
  vec2 dp = (gl_FragCoord.xy - centre)*vec2(1.,-1.) / span;
  mat2 local = mat2(axis.x,-axis.y,axis.y,axis.x);
  vec2 p = local*dp;
  vec2 light = local*vec2(-.6,-.8);
  vec2 shadow = -light*(.19-.115*pressure);
  vec4 stain = texture(wet,vec2(.5+.5*p.y,0.));
  result = vec4(0.);
  if (sponge) foam(p,shadow,light,stain);
  else blade(p,shadow,light,stain);
}
