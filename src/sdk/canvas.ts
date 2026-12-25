/**
 * The bottom right corner of every toy, in CSS pixels, where the shell puts its
 * Save picture button. Keep anything the user has to press out of it. The
 * button's own size is in the shell's styles.css.
 */
export const SAVE_CORNER = { width: 176, height: 62 } as const;

/** What a canvas shows now, on a canvas of its own. */
export function copyCanvas(source: HTMLCanvasElement): HTMLCanvasElement {
  const copy = document.createElement('canvas');
  copy.width = source.width;
  copy.height = source.height;
  const c2d = copy.getContext('2d');
  if (!c2d) throw new Error('This browser refused a canvas for the picture.');
  c2d.drawImage(source, 0, 0);
  return copy;
}
