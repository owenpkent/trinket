import { describe, expect, it } from 'vitest';
import { createRenderPair, createRenderTarget } from '../src/sdk/gl';

/** A WebGL2 context that notes what is asked of it, and can refuse the nth target. */
function fakeGl({ floats = true, complete = true, refuse = 0 } = {}) {
  const calls: string[] = [];
  let made = 0;
  let checks = 0;
  const gl = new Proxy({} as Record<string, unknown>, {
    get: (_, key: string) => {
      if (key === 'COLOR_ATTACHMENT0') return 100;
      if (/^[A-Z][A-Z0-9_]*$/.test(key)) return key;
      return (...args: unknown[]) => {
        calls.push(`${key}(${args.map((arg) => (arg as { name?: string })?.name ?? arg).join()})`);
        if (key === 'getParameter') return args[0] === 'MAX_DRAW_BUFFERS' ? 8 : null;
        if (key === 'getExtension') return floats ? {} : null;
        if (key === 'checkFramebufferStatus') {
          checks++;
          return complete && checks !== refuse ? 'FRAMEBUFFER_COMPLETE' : 'BAD';
        }
        if (key.startsWith('create')) return { name: `${key.slice(6)}${made++}` };
        return null;
      };
    },
  }) as unknown as WebGL2RenderingContext;
  const count = (name: string): number => calls.filter((c) => c.startsWith(`${name}(`)).length;
  return { gl, calls, count };
}

const options = { width: 8, height: 4, formats: ['rgba16f', 'r16f'] as const };

describe('render targets', () => {
  it('says so when the driver cannot draw to floats', () => {
    const { gl } = fakeGl({ floats: false });
    expect(() => createRenderTarget(gl, options)).toThrow(/floating-point/);
  });

  it('gives everything back when the target is refused, and says why', () => {
    const { gl, count } = fakeGl({ complete: false });
    expect(() => createRenderTarget(gl, options)).toThrow(/rgba16f, r16f at 8 by 4 \(BAD\)/);
    expect(count('deleteTexture')).toBe(2);
    expect(count('deleteFramebuffer')).toBe(1);
  });

  it('makes as many textures as the driver can draw to at once, and refuses one more', () => {
    const some = (n: number) => ({ width: 8, height: 4, formats: Array(n).fill('rgba16f') });
    expect(createRenderTarget(fakeGl().gl, some(8)).textures).toHaveLength(8);
    const { gl, count } = fakeGl();
    expect(() => createRenderTarget(gl, some(9))).toThrow(/9 textures at once.* 8/);
    expect(count('createTexture') + count('createFramebuffer')).toBe(0);
  });

  it('refuses to read between the pixels of a 32-bit texture', () => {
    const { gl, count } = fakeGl();
    const big = { width: 8, height: 4, formats: ['rgba32f'] as const };
    expect(() => createRenderTarget(gl, big)).toThrow(/rgba32f.*'nearest'/);
    expect(count('createTexture')).toBe(0);
    expect(createRenderTarget(gl, { ...big, filter: 'nearest' }).textures).toHaveLength(1);
  });

  it('makes a texture for each format, with room for smaller copies when asked', () => {
    const { gl, calls } = fakeGl();
    expect(createRenderTarget(gl, { ...options, mipmaps: true }).textures).toHaveLength(2);
    expect(calls).toContain('texStorage2D(TEXTURE_2D,4,RGBA16F,8,4)');
    expect(calls).toContain('texStorage2D(TEXTURE_2D,4,R16F,8,4)');
  });

  it('reads only at the pixels of the smaller copies too, when asked to', () => {
    const smaller = (filter: 'linear' | 'nearest'): string | undefined => {
      const { gl, calls } = fakeGl();
      createRenderTarget(gl, { ...options, filter, mipmaps: true });
      return calls.find((c) => c.includes('TEXTURE_MIN_FILTER'));
    };
    expect(smaller('nearest')).toBe(
      'texParameteri(TEXTURE_2D,TEXTURE_MIN_FILTER,NEAREST_MIPMAP_NEAREST)',
    );
    expect(smaller('linear')).toBe(
      'texParameteri(TEXTURE_2D,TEXTURE_MIN_FILTER,LINEAR_MIPMAP_NEAREST)',
    );
  });

  it('gives the first of a pair back when the second is refused', () => {
    const { gl, count } = fakeGl({ refuse: 2 });
    expect(() => createRenderPair(gl, options)).toThrow(/could not draw/);
    expect(count('createTexture')).toBe(4);
    expect(count('deleteTexture')).toBe(4);
    expect(count('deleteFramebuffer')).toBe(2);
  });

  it.each([3, 4])('keeps the pair it had when a resize is refused at target %i', (refuse) => {
    const { gl, calls, count } = fakeGl({ refuse });
    const pair = createRenderPair(gl, options);
    const { from, to } = pair;
    expect(() => pair.resize(16, 10)).toThrow(/could not draw/);
    expect(pair.from).toBe(from);
    expect(pair.to).toBe(to);
    for (const { name } of [...from.textures, ...to.textures] as { name: string }[]) {
      expect(calls).not.toContain(`deleteTexture(${name})`);
    }
    pair.dispose();
    expect(count('deleteTexture')).toBe(count('createTexture'));
    expect(count('deleteFramebuffer')).toBe(count('createFramebuffer'));
  });

  it('selects each attachment separately on every copy and restores all of them', () => {
    const { gl, calls } = fakeGl();
    const pair = createRenderPair(gl, options);
    for (let i = 0; i < 2; i++) {
      calls.length = 0;
      pair.to.copy(pair.from);
      expect(calls.filter((c) => /^(readBuffer|drawBuffers)\(/.test(c))).toEqual([
        'readBuffer(100)',
        'drawBuffers(100,NONE)',
        'readBuffer(101)',
        'drawBuffers(NONE,101)',
        'drawBuffers(100,101)',
      ]);
      pair.swap();
    }
  });

  it('swaps what is read and what is drawn', () => {
    const pair = createRenderPair(fakeGl().gl, options);
    const { from, to } = pair;
    expect(from).not.toBe(to);
    pair.swap();
    expect(pair.from).toBe(to);
    expect(pair.to).toBe(from);
  });

  it('keeps every texture of what is in it through a resize, and leaks nothing', () => {
    const { gl, calls, count } = fakeGl();
    const pair = createRenderPair(gl, options);
    pair.resize(16, 10);
    expect([pair.from.width, pair.from.height]).toEqual([16, 10]);
    expect([pair.to.width, pair.to.height]).toEqual([16, 10]);
    expect(calls.filter((c) => c.startsWith('blitFramebuffer(0,0,8,4,0,0,16,10'))).toHaveLength(2);
    pair.dispose();
    expect(count('deleteTexture')).toBe(count('createTexture'));
    expect(count('deleteFramebuffer')).toBe(count('createFramebuffer'));
  });
});
