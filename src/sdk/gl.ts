/**
 * Just enough WebGL2 to run a full-screen fragment shader.
 *
 * Several toys are "CPU does the physics, GPU does the look" and need nothing
 * more than one triangle and a pile of uniforms. Anything heavier should reach
 * for the raw context, which the toy already has.
 */

/**
 * Covers the viewport with a single oversized triangle generated from
 * gl_VertexID, so there are no buffers and no attributes to manage.
 */
const FULLSCREEN_VERT = `#version 300 es
void main() {
  vec2 corner = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
}`;

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('Trinket: could not create shader.');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) ?? 'unknown error';
    gl.deleteShader(shader);
    const kind = type === gl.VERTEX_SHADER ? 'vertex' : 'fragment';
    throw new Error(`Trinket: ${kind} shader failed to compile.\n${log}`);
  }
  return shader;
}

export function createProgram(
  gl: WebGL2RenderingContext,
  vertexSource: string,
  fragmentSource: string,
): WebGLProgram {
  const vertex = compile(gl, gl.VERTEX_SHADER, vertexSource);
  const fragment = compile(gl, gl.FRAGMENT_SHADER, fragmentSource);
  const program = gl.createProgram();
  if (!program) throw new Error('Trinket: could not create program.');
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  // The shaders are reference-counted by the program, so drop our handles now.
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program) ?? 'unknown error';
    gl.deleteProgram(program);
    throw new Error(`Trinket: program failed to link.\n${log}`);
  }
  return program;
}

export interface FullscreenShader {
  readonly program: WebGLProgram;
  /** Cached uniform location. Returns null for names the linker dropped. */
  uniform(name: string): WebGLUniformLocation | null;
  /** Bind the program and set the viewport. Set uniforms after this. */
  use(width: number, height: number): void;
  /** Draw the covering triangle. */
  draw(): void;
  dispose(): void;
}

export function createFullscreenShader(
  gl: WebGL2RenderingContext,
  fragmentSource: string,
): FullscreenShader {
  const program = createProgram(gl, FULLSCREEN_VERT, fragmentSource);
  const locations = new Map<string, WebGLUniformLocation | null>();
  // WebGL2 requires a bound vertex array even when no attributes are enabled.
  const vao = gl.createVertexArray();

  return {
    program,
    uniform(name) {
      if (!locations.has(name)) {
        locations.set(name, gl.getUniformLocation(program, name));
      }
      return locations.get(name) ?? null;
    },
    use(width, height) {
      gl.viewport(0, 0, width, height);
      gl.useProgram(program);
      gl.bindVertexArray(vao);
    },
    draw() {
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    dispose() {
      gl.deleteVertexArray(vao);
      gl.deleteProgram(program);
      locations.clear();
    },
  };
}

/** What a texture keeps per pixel: how many numbers, and of how many bits. */
export type TargetFormat = 'r16f' | 'rg16f' | 'rgba16f' | 'rgba32f';

export interface TargetOptions {
  width: number;
  height: number;
  /** One texture for each, all drawn to at once: `layout(location = n) out vec4`. */
  formats: readonly TargetFormat[];
  /** Read between pixels, or only at them. 'rgba32f' needs 'nearest'. Default 'linear'. */
  filter?: 'linear' | 'nearest';
  /** Leave room for smaller copies, which `gl.generateMipmap` fills in. Default false. */
  mipmaps?: boolean;
}

export interface RenderTarget {
  readonly width: number;
  readonly height: number;
  readonly textures: readonly WebGLTexture[];
  /** Draw into this from now on. To go back: `gl.bindFramebuffer(gl.FRAMEBUFFER, null)`. */
  bind(): void;
  /** Copy what is in another one with the same formats, stretched to fit. */
  copy(other: RenderTarget): void;
  dispose(): void;
}

/** Two of the same, for a pass that reads what it drew the last time. */
export interface RenderPair {
  /** Read from this one. */
  readonly from: RenderTarget;
  /** Draw into this one, and then `swap()`. */
  readonly to: RenderTarget;
  swap(): void;
  /** Change the size and keep what is in it, stretched to fit. If it throws, nothing changed. */
  resize(width: number, height: number): void;
  dispose(): void;
}

/** Textures of floating-point numbers to draw into. */
export function createRenderTarget(
  gl: WebGL2RenderingContext,
  options: TargetOptions,
): RenderTarget {
  if (!gl.getExtension('EXT_color_buffer_float')) {
    throw new Error(
      'Trinket: this graphics driver cannot draw to floating-point textures, so this toy cannot run.',
    );
  }
  const { formats, filter = 'linear', mipmaps = false } = options;
  // The driver calls a framebuffer complete in both of these cases, and then leaves
  // textures undrawn or reads them as black.
  const most = gl.getParameter(gl.MAX_DRAW_BUFFERS) as number;
  if (formats.length > most) {
    throw new Error(
      `Trinket: this pass draws to ${formats.length} textures at once, and this graphics driver can do ${most}.`,
    );
  }
  if (filter === 'linear' && formats.includes('rgba32f')) {
    throw new Error("Trinket: an 'rgba32f' texture can only be read with filter: 'nearest'.");
  }
  const width = Math.max(1, Math.round(options.width));
  const height = Math.max(1, Math.round(options.height));
  const internal = { r16f: gl.R16F, rg16f: gl.RG16F, rgba16f: gl.RGBA16F, rgba32f: gl.RGBA32F };
  const between = filter === 'linear' ? gl.LINEAR : gl.NEAREST;
  const betweenSmaller = filter === 'linear' ? gl.LINEAR_MIPMAP_NEAREST : gl.NEAREST_MIPMAP_NEAREST;
  const levels = mipmaps ? 1 + Math.floor(Math.log2(Math.max(width, height))) : 1;

  const framebuffer = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  const textures = formats.map((format, i) => {
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, levels, internal[format], width, height);
    const smaller = mipmaps ? betweenSmaller : between;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, smaller);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, between);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const point = gl.COLOR_ATTACHMENT0 + i;
    gl.framebufferTexture2D(gl.FRAMEBUFFER, point, gl.TEXTURE_2D, texture, 0);
    return texture;
  });
  const all = formats.map((_, i) => gl.COLOR_ATTACHMENT0 + i);
  // A blit writes the selected read buffer to every enabled attachment.
  // Reuse these masks when a tool copies a patch on every tick.
  const masks = all.map((point) => all.map((other) => (other === point ? point : gl.NONE)));
  gl.drawBuffers(all);
  const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);

  const target: RenderTarget & { framebuffer: WebGLFramebuffer | null } = {
    framebuffer,
    width,
    height,
    textures,
    bind: () => gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer),
    copy(other) {
      const source = other as typeof target;
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, source.framebuffer);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, framebuffer);
      const { width: w, height: h } = source;
      for (let i = 0; i < all.length; i++) {
        gl.readBuffer(all[i]);
        gl.drawBuffers(masks[i]);
        gl.blitFramebuffer(0, 0, w, h, 0, 0, width, height, gl.COLOR_BUFFER_BIT, between);
      }
      gl.drawBuffers(all);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    },
    dispose() {
      gl.deleteFramebuffer(framebuffer);
      for (const texture of textures) gl.deleteTexture(texture);
    },
  };
  if (status !== gl.FRAMEBUFFER_COMPLETE) {
    target.dispose();
    throw new Error(
      `Trinket: could not draw to ${formats.join(', ')} at ${width} by ${height} (${status}).`,
    );
  }
  return target;
}

export function createRenderPair(gl: WebGL2RenderingContext, options: TargetOptions): RenderPair {
  /** Both or neither: a pair that throws has given back what it made. */
  const makeBoth = (size: TargetOptions): [RenderTarget, RenderTarget] => {
    const one = createRenderTarget(gl, size);
    try {
      return [one, createRenderTarget(gl, size)];
    } catch (error) {
      one.dispose();
      throw error;
    }
  };
  let [from, to] = makeBoth(options);
  return {
    get from() {
      return from;
    },
    get to() {
      return to;
    },
    swap() {
      const previous = from;
      from = to;
      to = previous;
    },
    resize(width, height) {
      const next = makeBoth({ ...options, width, height });
      next[0].copy(from);
      from.dispose();
      to.dispose();
      [from, to] = next;
    },
    dispose() {
      from.dispose();
      to.dispose();
    },
  };
}
