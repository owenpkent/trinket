import { damp } from './math';
import type { Pointer } from './types';

/**
 * Pointer tracking for a canvas.
 *
 * Trinket toys are mouse-driven by design: everything a toy can do must be
 * reachable with the pointer alone, so nothing here depends on the keyboard.
 * Pointer Events give us pen and touch for free.
 */
export interface PointerTracker {
  readonly state: Pointer;
  /**
   * Roll dx/dy/speed forward, work out this tick's edges and clear the per-tick
   * accumulators. Called by the loop with the fixed step, in seconds.
   */
  commit(dt: number): void;
  dispose(): void;
}

/** What a browser reports for one notch of a detented wheel, in pixels. */
const NOTCH_PIXELS = 100;
/** Browsers that report lines send three of them per notch. */
const LINE_PIXELS = NOTCH_PIXELS / 3;
/**
 * A single event at least this large is a wheel landing in a detent. Display
 * scaling and zoom move the figure off 100, so it is a band, not an equality.
 */
const NOTCH_EVENT_PIXELS = 50;
/** Decay rate of the velocity estimate, per second: it trails by about 40ms. */
const VELOCITY_RATE = 25;

const PRIMARY = 1;

export function createPointerTracker(canvas: HTMLCanvasElement): PointerTracker {
  const state: Pointer = {
    x: 0,
    y: 0,
    pressX: 0,
    pressY: 0,
    px: 0,
    py: 0,
    dx: 0,
    dy: 0,
    speed: 0,
    vx: 0,
    vy: 0,
    down: false,
    primary: false,
    secondary: false,
    pressed: false,
    released: false,
    inside: false,
    wheel: 0,
    notches: 0,
  };

  // Raw position, written by events and sampled on commit. Sampling rather than
  // reacting keeps a high-rate mouse from starving the simulation.
  let rawX = 0;
  let rawY = 0;
  let wheelAccum = 0;
  let notchAccum = 0;
  let notchTravel = 0;
  let buttons = 0;
  let pressLatch = 0;
  let held = 0;
  let seeded = false;

  const toBuffer = (event: PointerEvent): void => {
    const rect = canvas.getBoundingClientRect();
    // getBoundingClientRect is in CSS pixels; the drawing buffer may be larger.
    const scaleX = rect.width > 0 ? canvas.width / rect.width : 1;
    const scaleY = rect.height > 0 ? canvas.height / rect.height : 1;
    rawX = (event.clientX - rect.left) * scaleX;
    rawY = (event.clientY - rect.top) * scaleY;
    if (!seeded) {
      // Avoid a phantom flick from (0,0) on the first sample.
      seeded = true;
      state.x = rawX;
      state.y = rawY;
      state.pressX = rawX;
      state.pressY = rawY;
      state.px = rawX;
      state.py = rawY;
    }
  };

  const onMove = (event: PointerEvent): void => {
    toBuffer(event);
    state.inside = true;
    buttons = event.buttons;
  };

  const onDown = (event: PointerEvent): void => {
    toBuffer(event);
    buttons = event.buttons;
    // A click can go down and come back up between two ticks, and sampling
    // alone would never see it. Latching the press makes every click last at
    // least one tick, so one click is always one `pressed`.
    pressLatch |= event.buttons;
    // Latch where the press happened too. By the next commit a quick hand has
    // often moved on, and a toy hit-testing at x,y would act on the wrong spot.
    if (event.buttons & PRIMARY) {
      state.pressX = rawX;
      state.pressY = rawY;
    }
    state.inside = true;
    // Keep receiving moves if the drag wanders off the canvas.
    canvas.setPointerCapture(event.pointerId);
  };

  const onUp = (event: PointerEvent): void => {
    buttons = event.buttons;
    if (canvas.hasPointerCapture(event.pointerId)) {
      canvas.releasePointerCapture(event.pointerId);
    }
  };

  const onEnter = (event: PointerEvent): void => {
    // A stationary cursor can enter with no move event at all, for instance
    // when a toy mounts under it, so take the position from the enter itself.
    // Otherwise x, y stay at the origin and a toy would act on a corner.
    toBuffer(event);
    buttons = event.buttons;
    state.inside = true;
  };

  const onLeave = (): void => {
    // A captured drag still counts as inside; only a genuine hover exit clears it.
    if (buttons === 0) state.inside = false;
  };

  const onWheel = (event: WheelEvent): void => {
    event.preventDefault();
    wheelAccum += event.deltaY;

    const unit = event.deltaMode === 1 ? LINE_PIXELS : event.deltaMode === 2 ? NOTCH_PIXELS : 1;
    const travel = event.deltaY * unit;
    if (Math.abs(travel) >= NOTCH_EVENT_PIXELS) {
      // A detented wheel: count the notches in the event itself, so that one
      // physical click is one notch whatever the display scaling made of it.
      // The count leans low on purpose. Missing a notch of a fast spin goes
      // unnoticed, while one click that lands as two is felt every time.
      const count = Math.max(1, Math.floor(Math.abs(travel) / NOTCH_PIXELS + 0.25));
      notchAccum += Math.sign(travel) * count;
      notchTravel = 0;
    } else {
      // A trackpad or a free-spinning wheel sends a stream of small deltas.
      // Turning back drops the partial notch, or the first notch of the new
      // direction would be spent undoing it.
      if (travel * notchTravel < 0) notchTravel = 0;
      notchTravel += travel;
      const whole = Math.trunc(notchTravel / NOTCH_PIXELS);
      notchAccum += whole;
      notchTravel -= whole * NOTCH_PIXELS;
    }
  };

  // Right-drag is a real input in several toys, so suppress the browser menu.
  const onContextMenu = (event: Event): void => event.preventDefault();

  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  canvas.addEventListener('pointerenter', onEnter);
  canvas.addEventListener('pointerleave', onLeave);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('contextmenu', onContextMenu);

  return {
    state,
    commit(dt: number): void {
      state.px = state.x;
      state.py = state.y;
      state.x = rawX;
      state.y = rawY;
      state.dx = state.x - state.px;
      state.dy = state.y - state.py;
      state.speed = Math.hypot(state.dx, state.dy);

      // The last tick of a flick is often a short one, because the hand is
      // already slowing as the button comes up. A velocity smoothed over a few
      // ticks is what the throw actually felt like.
      if (dt > 0) {
        state.vx = damp(state.vx, state.dx / dt, VELOCITY_RATE, dt);
        state.vy = damp(state.vy, state.dy / dt, VELOCITY_RATE, dt);
      }

      const before = held;
      held = buttons | pressLatch;
      pressLatch = 0;
      state.down = held !== 0;
      state.primary = (held & PRIMARY) !== 0;
      state.secondary = (held & 2) !== 0;
      state.pressed = (held & ~before & PRIMARY) !== 0;
      state.released = (before & ~held & PRIMARY) !== 0;

      state.wheel = wheelAccum;
      wheelAccum = 0;
      state.notches = notchAccum;
      notchAccum = 0;
    },
    dispose(): void {
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
      canvas.removeEventListener('pointerenter', onEnter);
      canvas.removeEventListener('pointerleave', onLeave);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('contextmenu', onContextMenu);
    },
  };
}
