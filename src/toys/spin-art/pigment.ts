import { createFullscreenShader, createProgram, createRenderPair, type RenderTarget } from '@sdk';

export const LINKS = 64;

// A single texel per bead holds its colour and remaining load. Keep it
// separate from the film so a bead can cross a dry patch without losing
// all its paint, and sample all the beads before any leave a mark.
const pickup = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D coat;
uniform sampler2D film;
uniform vec4 travel[${LINKS}];
uniform bool fresh;
uniform bool dipped;
uniform vec3 ink;
out vec4 result;
void main() {
  int i = int(gl_FragCoord.x);
  vec4 line = travel[i];
  float distanceMoved = length(line.zw - line.xy);
  vec4 load = fresh ? (dipped ? vec4(ink,1.) : vec4(0.)) : texelFetch(coat,ivec2(i,0),0);
  vec4 sampled = vec4(0.);
  for (int j=0; j<12; j++) {
    vec2 p = mix(line.xy,line.zw,float(j)/11.);
    vec4 f = texture(film,p);
    if (length(p-.5)<.5 && f.a > sampled.a) sampled = f;
  }
  float covered = smoothstep(.05,.59,sampled.a);
  // Once a bead is coated, exchange pigment by distance travelled.
  // A pause should never bleach a mark by sampling it over and over.
  float soak = 1. - exp(-distanceMoved * (dipped ? 1.2 : 6.));
  float pick = covered * (fresh ? (dipped ? .76 : 1.) : max(1.-smoothstep(0.,.21,load.a),soak));
  if (covered>0.) {
    vec3 pigment=sampled.rgb/max(.04,sampled.a);
    load.rgb=load.a>0. ? mix(load.rgb,pigment,pick) : pigment;
  }
  load.a = max(load.a,covered*(dipped ? .52 : .84));
  load.a *= exp(-distanceMoved*(dipped ? 1.65 : 3.1));
  result = load;
}`;

// Draw only the narrow strip swept by each bead, directly into the wet
// film. Pulling across a link opens a wide petal. As the chain straightens
// and each bead follows the one ahead of it, the stroke tapers to a vein.
const vertex = `#version 300 es
uniform highp sampler2D coat;
uniform vec4 travel[${LINKS}];
uniform int count;
uniform float gap;
out vec2 local;
out vec2 at;
out vec4 paint;
flat out float lengthInRadii;
void main() {
  int i=gl_InstanceID;
  int corner=gl_VertexID%6;
  float u=corner==1 || corner>=4 ? 1. : 0.;
  float v=corner==2 || corner==3 || corner==5 ? 1. : -1.;
  if(gl_VertexID<6) {
    // The thin film between two beads sweeps a ribbon even when a
    // fast pull takes it many pixels across the plate in a single tick.
    int bead=min(count-1,i+int(u));
    vec4 link=travel[bead];
    at = v < 0. ? link.xy : link.zw;
    local=vec2(u,0.);
    lengthInRadii=-1.;
    paint=texelFetch(coat,ivec2(bead,0),0);
    paint.rgb*=paint.a;
    gl_Position=vec4(2.*at-1.,0.,1.);
    return;
  }
  vec4 line=travel[i];
  vec2 motion=line.zw-line.xy;
  float d=length(motion);
  vec2 axis=motion/max(d,1e-7);
  vec2 across=vec2(-axis.y,axis.x);
  vec2 link=travel[min(count-1,i+1)].xy-travel[max(0,i-1)].xy;
  float open=abs(dot(across,link))/max(length(link),.0001);
  paint=texelFetch(coat,ivec2(i,0),0);
  float radius=gap*(.064+.34*open)*(.64+.36*sqrt(paint.a));
  lengthInRadii=d/radius;
  local=vec2(mix(-1.,lengthInRadii+1.,u),v);
  at=line.xy+radius*(local.x*axis+v*across);
  gl_Position=vec4(2.*at-1.,0.,1.);
  paint.a*=smoothstep(.00001,.0018,d)*(.38+.62*smoothstep(0.,.46,open));
}`;

const fragment = `#version 300 es
precision highp float;
in vec2 local;
in vec2 at;
in vec4 paint;
flat in float lengthInRadii;
out vec4 result;
void main() {
  if(length(at-.5)>.5) discard;
  if(lengthInRadii<0.) {
    float vein=pow(abs(2.*local.x-1.),2.);
    float amount=sqrt(paint.a)*(.83+.06*vein);
    vec3 dye=paint.rgb/max(.001,paint.a);
    result=vec4(dye*(.71+.23*vein)*amount,amount);
    return;
  }
  float r=length(vec2(local.x-clamp(local.x,0.,lengthInRadii),local.y));
  if (r>1.) discard;
  float edge=1.-smoothstep(.45,1.,r);
  float ridge=1.-smoothstep(.08,.42,abs(local.y+.29));
  vec3 pigment=paint.rgb*(1.-.1*r+.08*ridge);
  float amount=paint.a*edge*.76;
  result=vec4(pigment*amount,amount);
}`;

export function createPigment(gl: WebGL2RenderingContext) {
  const wet = createRenderPair(gl, { width: LINKS, height: 1, formats: ['rgba16f'] });
  const sample = createFullscreenShader(gl, pickup);
  const mark = createProgram(gl, vertex, fragment);
  const vao = gl.createVertexArray();
  const paths = gl.getUniformLocation(mark, 'travel[0]');
  const coat = gl.getUniformLocation(mark, 'coat');
  const links = gl.getUniformLocation(mark, 'count');
  const pitch = gl.getUniformLocation(mark, 'gap');

  const bindCoat = (location: WebGLUniformLocation | null): void => {
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, wet.from.textures[0]);
    gl.uniform1i(location, 0);
  };

  return {
    bindCoat,
    transfer(
      film: RenderTarget,
      path: Float32Array,
      count: number,
      gap: number,
      dipped: boolean,
      fresh: boolean,
      ink: [number, number, number],
    ) {
      wet.to.bind();
      sample.use(count, 1);
      bindCoat(sample.uniform('coat'));
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, film.textures[0]);
      gl.uniform1i(sample.uniform('film'), 1);
      gl.uniform4fv(sample.uniform('travel[0]'), path);
      gl.uniform1i(sample.uniform('fresh'), Number(fresh));
      gl.uniform1i(sample.uniform('dipped'), Number(dipped));
      gl.uniform3fv(sample.uniform('ink'), ink);
      sample.draw();
      wet.swap();

      film.bind();
      gl.viewport(0, 0, film.width, film.height);
      gl.useProgram(mark);
      gl.bindVertexArray(vao);
      bindCoat(coat);
      gl.uniform4fv(paths, path);
      gl.uniform1f(pitch, gap);
      gl.uniform1i(links, count);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 12, count);
      gl.disable(gl.BLEND);
    },
    dispose() {
      wet.dispose();
      sample.dispose();
      gl.deleteVertexArray(vao);
      gl.deleteProgram(mark);
    },
  };
}
