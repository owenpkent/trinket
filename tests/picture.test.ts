import { afterEach, describe, expect, it, vi } from 'vitest';
import { downloadPicture, pictureName } from '../src/shell/picture';

describe('saving a picture', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('names it for the toy and the local time, in an order that sorts', () => {
    expect(pictureName('lava-lamp', new Date(2026, 0, 5, 9, 3, 7))).toBe(
      'trinket-lava-lamp-2026-01-05-090307.png',
    );
  });

  it('hands the PNG to the browser as a download', async () => {
    const link = { href: '', download: '', click: vi.fn() };
    vi.stubGlobal('document', { createElement: () => link });
    vi.stubGlobal('setTimeout', () => 0);
    vi.stubGlobal('URL', { createObjectURL: () => 'blob:picture' });
    const canvas = { toBlob: (done: (blob: unknown) => void, type: string) => done({ type }) };
    await downloadPicture(canvas as unknown as HTMLCanvasElement, 'spinner');
    expect(link.href).toBe('blob:picture');
    expect(link.download).toMatch(/^trinket-spinner-.*\.png$/);
    expect(link.click).toHaveBeenCalledOnce();
  });

  it('says so when the browser cannot make one', async () => {
    const canvas = { toBlob: (done: (blob: null) => void) => done(null) };
    await expect(
      downloadPicture(canvas as unknown as HTMLCanvasElement, 'spinner'),
    ).rejects.toThrow('could not make a picture');
  });
});
