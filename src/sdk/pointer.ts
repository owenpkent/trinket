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
    stroke: {
      active: false,
      primary: false,
      secondary: false,
      fromX: 0,
      fromY: 0,
      toX: 0,
      toY: 0,
    },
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
  // True while a press that began on the canvas is still down. A button that
  // went down elsewhere and is dragged in is not a press on the toy.
  let engaged = false;
  // Where a stroke began and ended since the last commit, if it did.
  let began = false;
  let beganX = 0;
  let beganY = 0;
  let lifted = false;
  let liftedX = 0;
  let liftedY = 0;

  /**
   * Take the held buttons from an event, after its position. Only the first
   * button down and the last one up get events of their own; any other change
   * arrives as a move, so every event comes through here.
   */
  const setButtons = (next: number): void => {
    const down = next & ~buttons;
    if (down !== 0) {
      // A click can go down and come back up between two ticks, and sampling
      // alone would never see it. Latching the press makes every click last at
      // least one tick, so one click is always one `pressed`.
      pressLatch |= down;
      // Latch where the press happened too. By the next commit a quick hand has
      // often moved on, and a toy hit-testing at x,y would act on the wrong spot.
      if (down & PRIMARY) {
        state.pressX = rawX;
        state.pressY = rawY;
      }
      if (buttons === 0) {
        began = true;
        beganX = rawX;
        beganY = rawY;
      }
    } else if (next === 0 && buttons !== 0) {
      lifted = true;
      liftedX = rawX;
      liftedY = rawY;
    }
    buttons = next;
    if (next === 0) engaged = false;
  };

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
    setButtons(engaged ? event.buttons : 0);
  };

  const onDown = (event: PointerEvent): void => {
    toBuffer(event);
    engaged = true;
    setButtons(event.buttons);
    state.inside = true;
    // Keep receiving moves if the drag wanders off the canvas.
    canvas.setPointerCapture(event.pointerId);
  };

  const release = (event: PointerEvent): void => {
    if (canvas.hasPointerCapture(event.pointerId)) {
      canvas.releasePointerCapture(event.pointerId);
    }
  };

  const onUp = (event: PointerEvent): void => {
    toBuffer(event);
    setButtons(engaged ? event.buttons : 0);
    release(event);
  };

  // A cancelled press carries no useful position, so it ends where it last was.
  const onCancel = (event: PointerEvent): void => {
    setButtons(0);
    release(event);
  };

  const onEnter = (event: PointerEvent): void => {
    // A stationary cursor can enter with no move event at all, for instance
    // when a toy mounts under it, so take the position from the enter itself.
    // Otherwise x, y stay at the origin and a toy would act on a corner.
    toBuffer(event);
    setButtons(engaged ? event.buttons : 0);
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
  canvas.addEventListener('pointercancel', onCancel);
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

      // The stroke picks up where the last one ended and stops where the button
      // came up. That is this tick even if `held` is already clear, or a flick
      // would lose its last and fastest part.
      const stroke = state.stroke;
      const ended = buttons === 0 && lifted;
      const by = held | (ended ? before : 0);
      stroke.active = by !== 0;
      stroke.primary = (by & PRIMARY) !== 0;
      stroke.secondary = (by & 2) !== 0;
      if (stroke.active) {
        stroke.fromX = began ? beganX : stroke.toX;
        stroke.fromY = began ? beganY : stroke.toY;
        stroke.toX = ended ? liftedX : rawX;
        stroke.toY = ended ? liftedY : rawY;
      } else {
        // The tick after a click that began and ended inside the last one: a toy
        // letting go now must see no movement, so the stroke rests at its end.
        if (before === 0) {
          stroke.toX = rawX;
          stroke.toY = rawY;
        }
        stroke.fromX = stroke.toX;
        stroke.fromY = stroke.toY;
      }
      began = false;
      lifted = false;

      state.wheel = wheelAccum;
      wheelAccum = 0;
      state.notches = notchAccum;
      notchAccum = 0;
    },
    dispose(): void {
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onCancel);
      canvas.removeEventListener('pointerenter', onEnter);
      canvas.removeEventListener('pointerleave', onLeave);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('contextmenu', onContextMenu);
    },
  };
}
