import { describe, expect, it } from 'vitest';
import { createRenderPair, createRenderTarget } from '../src/sdk/gl';

/** A WebGL2 context that notes what is asked of it. */
function fakeGl({ floats = true, complete = true } = {}) {
  const calls: string[] = [];
  let made = 0;
  const gl = new Proxy({} as Record<string, unknown>, {
    get: (_, key: string) => {
      if (key === 'COLOR_ATTACHMENT0') return 100;
      if (/^[A-Z][A-Z0-9_]*$/.test(key)) return key;
      return (...args: unknown[]) => {
        calls.push(`${key}(${args.map((arg) => (arg as { name?: string })?.name ?? arg).join()})`);
        if (key === 'getExtension') return floats ? {} : null;
        if (key === 'checkFramebufferStatus') return complete ? 'FRAMEBUFFER_COMPLETE' : 'BAD';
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

  it('makes a texture for each format, with room for smaller copies when asked', () => {
    const { gl, calls } = fakeGl();
    expect(createRenderTarget(gl, { ...options, mipmaps: true }).textures).toHaveLength(2);
    expect(calls).toContain('texStorage2D(TEXTURE_2D,4,RGBA16F,8,4)');
    expect(calls).toContain('texStorage2D(TEXTURE_2D,4,R16F,8,4)');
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
