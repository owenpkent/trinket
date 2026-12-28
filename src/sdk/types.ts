/**
 * The Trinket toy API.
 *
 * A toy is a self-contained fidget: it owns a canvas, gets a fixed-step update
 * loop, a live pointer, and whatever controls it declares. The shell builds the
 * UI, handles resizing, and manages the lifecycle. A toy never touches the DOM
 * outside its own canvas.
 *
 * See docs/TOY_API.md for a walkthrough.
 */

/** Which drawing context a toy wants. */
export type Surface = '2d' | 'webgl';

/* ------------------------------------------------------------------ */
/* Controls                                                            */
/* ------------------------------------------------------------------ */

interface ControlBase {
  /** Stable key used to read the value, as in params.num('heat'). */
  id: string;
  /** Shown next to the widget. */
  label: string;
  /** Optional one-liner shown as a tooltip. */
  help?: string;
  /**
   * The toy draws this one itself, so the shell leaves it out of the panel. It
   * is remembered and reset like any other.
   */
  onCanvas?: boolean;
}

export interface RangeControl extends ControlBase {
  type: 'range';
  min: number;
  max: number;
  step?: number;
  default: number;
  /** Optional unit suffix shown beside the readout, such as x or %. */
  unit?: string;
}

export interface ToggleControl extends ControlBase {
  type: 'toggle';
  default: boolean;
}

export interface SelectControl extends ControlBase {
  type: 'select';
  options: ReadonlyArray<{ value: string; label: string }>;
  default: string;
}

export interface ColorControl extends ControlBase {
  type: 'color';
  /** CSS hex, such as #ff7a3d. */
  default: string;
}

/** A momentary button. Read it with params.onAction(id, fn). */
export interface ActionControl extends ControlBase {
  type: 'action';
}

export type Control = RangeControl | ToggleControl | SelectControl | ColorControl | ActionControl;

/**
 * How the shell lays out a toy's controls: in a column at the side, or along the
 * bottom as bars or as dials.
 */
export type PanelStyle = 'column' | 'bar' | 'dials';

/** What the wheel does in a toy, in words short enough for a button. */
export interface WheelUse {
  /** What it changes, in a word, such as Brush. */
  label: string;
  /**
   * What goes on the button for one notch rolled away from the user, which a
   * toy reads as `notches` of -1. Left out, it is a plus sign.
   */
  up?: string;
  /** The same for one notch rolled toward the user. Left out, a minus sign. */
  down?: string;
}

/**
 * What a toy does with the mouse beyond its left button. A finger has no right
 * button and no wheel, so on a touch screen the shell puts a button on the
 * stage for each one named here, and two fingers do the same without one.
 */
export interface MouseUse {
  /** What the right button does, in a word, such as Erase. */
  right?: string;
  wheel?: WheelUse;
}

/* ------------------------------------------------------------------ */
/* Runtime services handed to a toy                                    */
/* ------------------------------------------------------------------ */

/**
 * The movement of this tick made with a button held, from (fromX, fromY) to
 * (toX, toY) in device pixels. Joined up over the ticks of a drag, strokes run
 * from exactly where the button went down to exactly where it came up, each part
 * once, wherever the cursor was before or went after.
 *
 * The last part comes on the tick the button is found to be up, so read the
 * stroke first and let go second.
 */
export interface Stroke {
  /** True when there is a stroke this tick, made with any button. */
  active: boolean;
  /** Made with the left button, or with the right. */
  primary: boolean;
  secondary: boolean;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
}

/** Live pointer state, refreshed before every update tick. */
export interface Pointer {
  /** Position in device pixels, matching the drawing buffer. */
  x: number;
  y: number;
  /**
   * Where the most recent primary press began, in device pixels like `x`, `y`.
   * Latched when the pointerdown event arrives, not at the commit, so a hand
   * that moves on before the tick does not move it. It holds until the next
   * press. On the tick `pressed` is true, hit-test at (pressX, pressY), not at
   * `x, y`, which can include hover motion from after the press.
   */
  pressX: number;
  pressY: number;
  /**
   * What a hand holding a button did this tick. Draw, drag and throw with this.
   * `x, y`, `px, py`, `dx, dy` and `vx, vy` follow the cursor whether a button
   * is held or not, which is right for hovering and brushing and nothing else.
   */
  readonly stroke: Stroke;
  /** Position at the previous tick. */
  px: number;
  py: number;
  /** Movement since the previous tick, in device pixels. */
  dx: number;
  dy: number;
  /** Magnitude of (dx, dy), in device pixels per tick. */
  speed: number;
  /**
   * Velocity in device pixels per second, smoothed over the last few ticks.
   * Hover counts, so a throw is better measured from `stroke`.
   */
  vx: number;
  vy: number;
  /** True while any button is held. */
  down: boolean;
  /** True while the primary (left) button is held. */
  primary: boolean;
  /** True while the secondary (right) button is held. */
  secondary: boolean;
  /**
   * True for exactly one tick when the primary button goes down. A click
   * shorter than a tick still counts: it is held for one tick, then released.
   * A second click in the same tick waits for the ticks after it, so no two
   * presses ever merge.
   */
  pressed: boolean;
  /** True for exactly one tick when the primary button comes up. */
  released: boolean;
  /** True while the cursor is over the canvas. */
  inside: boolean;
  /** Wheel movement accumulated since the last tick, then reset to 0. */
  wheel: number;
  /**
   * Whole wheel notches since the last tick, signed like `wheel`: positive is
   * the wheel rolled toward the user. One click of a detented wheel is 1.
   */
  notches: number;
  /**
   * True on a tick whose notches came from the shell's wheel buttons on a touch
   * screen, and not from a wheel or from fingers on the toy. The finger that
   * pressed them is not on the canvas, so `x, y` are only where a pointer last
   * was, and `inside` is true only if some other pointer is over the canvas
   * just then. Look at this first: notches with `stepped` set are for what the
   * toy declares its wheel as in `mouse`, and never for whatever is under a
   * pointer, however it is being held.
   */
  stepped: boolean;
}

/** Typed reader for the values behind a toy's declared controls. */
export interface Params {
  num(id: string): number;
  bool(id: string): boolean;
  str(id: string): string;
  /** Hex color as normalized rgb in 0..1. */
  rgb(id: string): [number, number, number];
  /** Subscribe to an action control. Returns an unsubscribe function. */
  onAction(id: string, handler: () => void): () => void;
  /** Set a value from inside the toy. The UI follows. */
  set(id: string, value: number | boolean | string): void;
}

/** Small deterministic PRNG so sims can be seeded and tested. */
export interface Rng {
  /** Uniform in [0, 1). */
  next(): number;
  /** Uniform in [min, max). */
  range(min: number, max: number): number;
  /** Integer in [min, max). */
  int(min: number, max: number): number;
  /** Approximately standard-normal. */
  normal(): number;
  pick<T>(items: ReadonlyArray<T>): T;
}

interface BaseContext {
  canvas: HTMLCanvasElement;
  /** Drawing buffer size, in device pixels. Use this for simulation extents. */
  width: number;
  height: number;
  /** Layout size, in CSS pixels. */
  cssWidth: number;
  cssHeight: number;
  /** Device pixel ratio the buffer was sized with. */
  dpr: number;
  pointer: Pointer;
  params: Params;
  rng: Rng;
  /** Seconds since this toy was created. */
  readonly time: number;
}

export interface Toy2DContext extends BaseContext {
  surface: '2d';
  c2d: CanvasRenderingContext2D;
}

export interface ToyGLContext extends BaseContext {
  surface: 'webgl';
  gl: WebGL2RenderingContext;
}

export type ContextFor<S extends Surface> = S extends '2d' ? Toy2DContext : ToyGLContext;

export type ToyContext = Toy2DContext | ToyGLContext;

/* ------------------------------------------------------------------ */
/* The toy itself                                                      */
/* ------------------------------------------------------------------ */

/** The running instance returned by setup. */
export interface ToyInstance {
  /**
   * Advance the simulation by exactly dt seconds. Called zero or more times per
   * frame so the sim runs at a steady rate regardless of display refresh.
   */
  update?(dt: number): void;
  /**
   * Draw. alpha is the 0..1 blend position between the last two update ticks,
   * for toys that want to interpolate. Ignore it if you do not.
   */
  render(alpha: number): void;
  /** The canvas was resized. Context width and height are already updated. */
  resize?(): void;
  /**
   * What "Save picture" saves, on a canvas of its own, or null if there is
   * nothing to save yet. Leave it out and the shell saves the toy as it looks.
   */
  picture?(): HTMLCanvasElement | null;
  /** Release GPU resources and timers. Always called before the toy is swapped out. */
  dispose?(): void;
}

export interface ToyDefinition<S extends Surface = Surface> {
  /** URL-safe, stable, unique. Used in the hash route, as in #/lava-lamp. */
  id: string;
  name: string;
  /** One sentence for the shelf card. */
  blurb: string;
  /** Who made it. Shown on the card. */
  author: string;
  /** Free-form, used for filtering. */
  tags?: readonly string[];
  /** CSS color used to tint the toy's card and its control panel. */
  accent: string;
  surface: S;
  /** Declared up front. The shell renders the panel for you. */
  controls?: readonly Control[];
  /**
   * How the panel looks until the user picks another. Defaults to 'column',
   * which suits long lists; a wide toy is better off with 'bar' or 'dials'.
   * On a phone the shell starts with whichever there is room for.
   */
  panel?: PanelStyle;
  /**
   * What the right button and the wheel do here, if anything. Leave either out
   * when it does nothing, or nothing that cannot be done another way, and a
   * second finger on the toy is then simply ignored. See docs/TOY_API.md.
   */
  mouse?: MouseUse;
  /**
   * Fixed simulation rate in ticks per second. Defaults to 60. Lower it for
   * expensive sims: the shell still renders every frame.
   */
  tickRate?: number;
  /** Build the toy. Called once per activation, after the canvas is sized. */
  setup(ctx: ContextFor<S>): ToyInstance;
}

/** Identity helper that pins the surface type so setup gets the right context. */
export function defineToy<S extends Surface>(def: ToyDefinition<S>): ToyDefinition<S> {
  return def;
}
