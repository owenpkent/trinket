import { mixRgb, rgbToHex, type Pointer } from '@sdk';

/*
 * What the tilings of this toy have in common. Each is a sheet: a plane of tiles
 * with no edge to it, measured in units of one tile, with 0, 0 at the middle of
 * the canvas. So a window that changes size shows more or less of the same sheet
 * and nothing on it moves or is lost.
 */

/** A colour as the SDK's helpers take it. */
export type Rgb = readonly [number, number, number];

/** The colours a sheet is drawn in. One of these is made per palette and never changed. */
export interface Look {
  /** Four colours for tiles, as CSS. Number 0 and number 2 are the furthest apart. */
  readonly tiles: readonly string[];
  /** The same four, for mixing. */
  readonly rgb: readonly Rgb[];
  /** The lines between tiles, and whatever shows behind them. */
  readonly line: string;
  readonly lineRgb: Rgb;
}

/** How much of a sheet is seen. The toy keeps one of these and changes it in place. */
export interface View {
  /** The canvas, in device pixels. */
  width: number;
  height: number;
  /** Device pixels to one unit of the sheet, which is the side of a tile or near it. */
  unit: number;
  /** How wide the lines between tiles are, in device pixels. It can be 0. */
  lines: number;
  dpr: number;
}

export interface Sheet {
  /** One fixed tick. The pointer is the toy's own, in device pixels. */
  update(dt: number, pointer: Pointer, view: View): void;
  /**
   * Draw the whole canvas. `clean` leaves out whatever is there only for the
   * hand, such as handles, for a picture that is being saved.
   */
  draw(c: CanvasRenderingContext2D, view: View, look: Look, clean: boolean): void;
  /** Another pattern, when New pattern is pressed. */
  fresh(): void;
}

/** A sheet's x for a place on the canvas, and back. */
export const sheetX = (view: View, x: number): number => (x - view.width / 2) / view.unit;
export const sheetY = (view: View, y: number): number => (y - view.height / 2) / view.unit;
export const canvasX = (view: View, x: number): number => view.width / 2 + x * view.unit;
export const canvasY = (view: View, y: number): number => view.height / 2 + y * view.unit;

/**
 * Colours from one to another as CSS, both ends included. Made when the palette
 * changes, so that a tile on its way between two colours costs no string a frame.
 */
export function ramp(from: Rgb, to: Rgb, steps: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < steps; i++) {
    const [r, g, b] = mixRgb(from, to, steps > 1 ? i / (steps - 1) : 0);
    out.push(rgbToHex(r, g, b));
  }
  return out;
}
