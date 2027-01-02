#version 300 es
precision highp float;
uniform vec2 tip;
uniform vec4 burner;
out vec4 result;

float box(vec2 p,vec2 b,float r) {
  vec2 q = abs(p)-b+r;
  return length(max(q,0.)) + min(max(q.x,q.y),0.) - r;
}

void layer(vec3 colour,float opacity) {
  result = mix(result,vec4(colour,1.),opacity);
}

float body(float d) {
  return 1.-smoothstep(-.72,.72,d*burner.x);
}

void main() {
  vec2 dp = (gl_FragCoord.xy-tip) * vec2(1.,-1.);
  float distanceToTip = length(dp);
  float heat = burner.y;
  float time = burner.z;
  vec2 axis = vec2(.8,.6);
  vec2 p = vec2(dot(dp,axis),dot(dp,vec2(-.6,.8)))/burner.x;
  result = vec4(0.);
  float r = distanceToTip / burner.w;
  layer(vec3(.7,.92,1.),.39*(1.-heat)*(1.-smoothstep(.3,1.3,abs(distanceToTip-burner.w))));
  layer(vec3(1.,.51,.14),heat*.32*exp(-3.6*r*r));
  layer(vec3(.35,.87,1.),heat*.48*exp(-21.*r*r));

  // The bright cone starts at the brass lip. The faint outer jet
  // wavers at its free end over the point of contact.
  float t = (58.-p.x)/max(3.,74.*heat);
  float wave = sin(28.*time-6.*t) + .46*cos(47.*time-10.*t);
  float y = abs(p.y + 1.22*t*wave);
  float fade = smoothstep(-.08,.05,t)*(1.-smoothstep(.62,1.08,t));
  float width = max(1.,7.+2.*sin(t*4.)-4.*t+.65*wave);
  layer(vec3(.04,.32,1.),.62*heat*fade*exp(-.32*y*y/(width*width)));
  layer(vec3(.06,.78,1.),.84*heat*fade*(1.-smoothstep(.42,1.16,y/width)));
  float cone = y - (5.6-9.*t);
  layer(vec3(.84,1.,1.),heat*fade*(1.-smoothstep(-1.,1.3,cone)));
  layer(vec3(.24,.58,.93),.75*heat*fade*(1.-smoothstep(-2.,-1.,cone)));

  // Brushed steel nozzle, perforations and a ridged enamel grip.
  vec2 shadow = p-vec2(7.,5.);
  float shade = min(box(shadow-vec2(86.,0.),vec2(30.,12.),4.),
                    box(shadow-vec2(148.,0.),vec2(44.,19.),10.));
  layer(vec3(.02,.03,.07),.55*(1.-smoothstep(-2.,8.,shade)));
  float strip = .5+.5*cos(.20*p.y+1.14);
  float shine = exp(-.26*(p.y+5.)*(p.y+5.));
  vec3 metal = mix(vec3(.09,.15,.21),vec3(.72,.80,.87),strip)+.29*shine;
  layer(metal,body(box(p-vec2(85.,0.),vec2(29.,10.),2.)));
  vec3 brass = mix(vec3(.41,.16,.04),vec3(1.,.78,.36),strip)+.35*shine;
  layer(brass,body(box(p-vec2(59.,0.),vec2(4.,11.),2.)));
  layer(vec3(.19,.71,1.),heat*.87*body(box(p-vec2(55.5,0.),vec2(1.2,9.),1.)));
  if (p.x>70. && p.x<98.) {
    float vent = box(vec2(mod(p.x-70.,7.)-3.5,p.y-1.),vec2(1.65,5.),1.6);
    layer(vec3(.035,.07,.11),body(vent));
  }
  layer(metal*.61,body(box(p-vec2(108.,0.),vec2(6.,14.),3.)));
  float grip = box(p-vec2(146.,0.),vec2(36.,18.),8.);
  vec3 teal = mix(vec3(.022,.08,.15),vec3(.02,.64,.68),.50+.46*cos(.136*p.y+.94));
  teal *= .93+.07*cos(1.25*p.x);
  layer(teal+.10*shine,body(grip));
  layer(metal,body(box(p-vec2(117.,0.),vec2(3.,18.),2.)));
  layer(vec3(.025,.08,.1),body(box(p-vec2(141.,-4.),vec2(14.,7.),6.)));
  float button = box(p-vec2(146.-8.*heat,-4.),vec2(7.,5.),4.);
  layer(mix(vec3(.19,.98,.98),vec3(1.,.53,.16),heat),body(button));
}
