import { clamp } from './math';

/**
 * The bottom right corner of every toy, in CSS pixels, where the shell puts its
 * Save picture button. Keep anything the user has to press out of it. The
 * button's own size is in the shell's styles.css.
 */
export const SAVE_CORNER = { width: 176, height: 62 } as const;

/** How much of the top of every toy lies under the shell's bar, in CSS pixels. */
export const TOP_BAR = 60;

/** Where something goes on the canvas, in device pixels. */
export interface Fit {
  /** Its middle. */
  x: number;
  y: number;
  /** Device pixels for each of its own units. */
  scale: number;
  /** The space it was given, which it fills one way or both. */
  width: number;
  height: number;
}

/**
 * Fit something `wide` by `tall` on the canvas, as large as it goes: below the
 * bar, clear of the Save picture button, and always in the middle from side to
 * side. `margin` is in CSS pixels, and less in a low window. A `round` thing may
 * use the space beside the button, for its corners are empty.
 */
export function fitCanvas(
  view: { width: number; height: number; dpr: number },
  wide: number,
  tall: number,
  margin = 20,
  round = false,
): Fit {
  const { width, height, dpr } = view;
  const edge = clamp((height / dpr) * 0.05, 4, margin) * dpr;
  const top = TOP_BAR * dpr + edge;
  const cornerX = width - SAVE_CORNER.width * dpr;
  const cornerY = height - SAVE_CORNER.height * dpr;
  const fit = (across: number, bottom: number): Fit => {
    const w = Math.max(1, across);
    const h = Math.max(1, bottom - top);
    const scale = Math.min(w / wide, h / tall);
    return { x: width / 2, y: top + h / 2, scale, width: w, height: h };
  };
  const full = fit(width - 2 * edge, height - edge);
  const right = full.x + (wide * full.scale) / 2;
  const clear = round
    ? Math.hypot(Math.max(0, cornerX - full.x), Math.max(0, cornerY - full.y)) >= right - full.x
    : right <= cornerX;
  if (clear) return full;
  const above = fit(width - 2 * edge, cornerY);
  const between = fit(width - 2 * SAVE_CORNER.width * dpr, height - edge);
  return between.scale > above.scale ? between : above;
}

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
