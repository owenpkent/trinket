import { damp } from './math';
import type { Pointer } from './types';

/**
 * Pointer tracking for a canvas.
 *
 * Trinket toys are mouse-driven by design: everything a toy can do must be
 * reachable with the pointer alone, so nothing here depends on the keyboard.
 * Pointer Events give us pen and touch for free, as far as the left button
 * goes. A finger has no right button and no wheel, so a toy that uses either
 * says so, and then two fingers stand in for them: moved together they are the
 * right button, and moved apart, together or round each other they are the
 * wheel. The shell's buttons for the same things come in through `finger` and
 * `turn`.
 */
export interface PointerTracker {
  readonly state: Pointer;
  /** Whether one finger alone is the right button, and not the left. */
  finger(right: boolean): void;
  /**
   * Turn the wheel by whole notches, signed like `notches`. The tick that
   * reports them has `stepped` true: the finger that asked is on a button
   * somewhere else, so they belong to no place on the canvas.
   */
  turn(notches: number): void;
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
const SECONDARY = 2;

/** What a toy does with a mouse beyond its left button. */
export interface MouseUses {
  right?: boolean;
  wheel?: boolean;
}

/**
 * How far two fingers move, in CSS pixels, before it is known what they are
 * doing. Under it, two fingers down and up again are a right click.
 */
const GESTURE_SLOP = 12;
/** Wheel pixels for each CSS pixel two fingers move apart: a notch every 40. */
const PINCH_PIXELS = NOTCH_PIXELS / 40;
/** Wheel pixels for each radian two fingers turn: a notch every 15 degrees. */
const TWIST_PIXELS = NOTCH_PIXELS / (Math.PI / 12);
/**
 * How many ticks a report from one of two fingers waits for the other before
 * they are looked at without it. A thumb held still never reports, so the wait
 * must end; it is long enough that a moving finger is heard from, even on a
 * screen that samples each in turn. At 60 ticks a second it is 50ms.
 */
const PAIR_WAIT = 3;

/** A finger on the glass, in CSS pixels. */
interface Finger {
  id: number;
  x: number;
  y: number;
  /** Where it was when the second finger came down. */
  fromX: number;
  fromY: number;
  /** It has reported since the two were last looked at. */
  heard: boolean;
}

const fingerFrom = (event: PointerEvent): Finger => ({
  id: event.pointerId,
  x: event.clientX,
  y: event.clientY,
  fromX: event.clientX,
  fromY: event.clientY,
  heard: false,
});

/**
 * Changes of button kept waiting for a tick. No hand gets near this unless the
 * page has stalled, and then a click that would not fit is dropped.
 */
const MAX_WAITING = 16;

/** What the hand did between two changes of button, or since the last one. */
interface Span {
  buttons: number;
  /** Where the part no tick has seen yet begins. */
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
}

export function createPointerTracker(
  canvas: HTMLCanvasElement,
  uses: MouseUses = {},
): PointerTracker {
  const state: Pointer = {
    x: 0,
    y: 0,
    pressX: 0,
    pressY: 0,
    stepped: false,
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

  // Written by events and sampled on commit. Sampling rather than reacting
  // keeps a high-rate mouse from starving the simulation.
  //
  // Movement adds up in the last span, and every change of button starts a new
  // one. A tick takes one stroke at most and leaves the rest for the next, so
  // two quick clicks, or a change of button in mid-drag, reach a toy exactly as
  // they would have done a tick apart. Nothing ever has to be merged.
  const spans: Span[] = [{ buttons: 0, fromX: 0, fromY: 0, toX: 0, toY: 0 }];
  // True when a tick has had all of the first span, and the next has begun.
  let spent = false;
  let held = 0;
  let wheelAccum = 0;
  let notchAccum = 0;
  let notchTravel = 0;
  let seeded = false;
  // True while a press that began on the canvas is still down. A button that
  // went down elsewhere and is dragged in is not a press on the toy.
  let engaged = false;
  // The pointer that made that press. Every finger is a pointer of its own and
  // each reports the one button, so a second finger would otherwise drag the
  // position across the canvas when it landed and end the press when it lifted.
  let owner = -1;
  const stray = (event: PointerEvent): boolean => engaged && event.pointerId !== owner;

  // The finger that made the press, when it was a finger, and the one that
  // joined it. What two fingers mean is not known until they move: `waiting`
  // until then, and `over` once the second has lifted, when the first is left
  // holding nothing, or it would press again as the hand came away.
  let first: Finger | null = null;
  let second: Finger | null = null;
  let gesture: 'none' | 'waiting' | 'drag' | 'wheel' | 'over' = 'none';
  // How far apart and which way round they were when last measured.
  const were = { apart: 0, round: 0 };
  // True until either finger has gone anywhere: only then are two fingers
  // down and up again a click. Kept apart from what the gesture is, since two
  // fingers can go somewhere and still not have shown what they are doing.
  let tappable = false;
  // Ticks that one finger's report has waited for the other's.
  let waited = 0;
  let fingerButton = PRIMARY;
  // Notches asked for by `turn`, kept apart so the tick can say they were.
  let turned = false;

  const letGo = (): void => {
    engaged = false;
    first = null;
    second = null;
    gesture = 'none';
  };

  /**
   * Take the held buttons from an event, after its position. Only the first
   * button down and the last one up get events of their own; any other change
   * arrives as a move, so every event comes through here.
   */
  const setButtons = (buttons: number, fingerStays = false): void => {
    const last = spans[spans.length - 1];
    const stalled = spans.length > MAX_WAITING;
    const next = stalled ? 0 : buttons;
    // A finger part of the way through a gesture holds nothing and is still down.
    if (next === 0 && (stalled || !fingerStays)) letGo();
    if (next === last.buttons) return;
    const { toX: x, toY: y } = last;
    const begin = (held: number): number =>
      spans.push({ buttons: held, fromX: x, fromY: y, toX: x, toY: y });
    // One button swapped for another is a release and then a press.
    const both = last.buttons & next;
    if (both !== last.buttons && both !== next) begin(both);
    begin(next);
  };

  const toBuffer = (event: PointerEvent): void => {
    const rect = canvas.getBoundingClientRect();
    // getBoundingClientRect is in CSS pixels; the drawing buffer may be larger.
    const scaleX = rect.width > 0 ? canvas.width / rect.width : 1;
    const scaleY = rect.height > 0 ? canvas.height / rect.height : 1;
    const x = (event.clientX - rect.left) * scaleX;
    const y = (event.clientY - rect.top) * scaleY;
    const last = spans[spans.length - 1];
    last.toX = x;
    last.toY = y;
    if (!seeded) {
      // Avoid a phantom flick from (0,0) on the first sample.
      seeded = true;
      state.x = x;
      state.y = y;
      state.pressX = x;
      state.pressY = y;
      state.px = x;
      state.py = y;
    }
  };

  /** Small wheel movements, added up into notches. */
  const creep = (travel: number): void => {
    // Turning back drops the partial notch, or the first notch of the new
    // direction would be spent undoing it.
    if (travel * notchTravel < 0) notchTravel = 0;
    notchTravel += travel;
    const whole = Math.trunc(notchTravel / NOTCH_PIXELS);
    notchAccum += whole;
    notchTravel -= whole * NOTCH_PIXELS;
  };

  /** What the finger that pressed is holding, which depends on the other one. */
  const fingerHolds = (): number =>
    gesture === 'none' ? fingerButton : gesture === 'drag' ? SECONDARY : 0;

  /** What a pointer that may act on the toy is holding now. */
  const holds = (event: PointerEvent): number =>
    !engaged ? 0 : first ? fingerHolds() : event.buttons;

  const measure = (a: Finger, b: Finger): void => {
    were.apart = Math.hypot(b.x - a.x, b.y - a.y);
    were.round = Math.atan2(b.y - a.y, b.x - a.x);
  };

  /**
   * One of two fingers has moved. Only note it: two fingers moved at once
   * still arrive one after the other, so what they are doing is for the tick
   * to decide. Whether this one has left a tap behind is its own affair, and
   * comes out the same in any order.
   */
  const report = (finger: Finger, event: PointerEvent): void => {
    finger.x = event.clientX;
    finger.y = event.clientY;
    finger.heard = true;
    if (second && Math.hypot(finger.x - finger.fromX, finger.y - finger.fromY) > GESTURE_SLOP) {
      tappable = false;
    }
  };

  /**
   * Once a tick: find out what two fingers are doing, or do it. And once more
   * as a finger of a wheel gesture goes, or the end of a pinch would be lost:
   * there is nothing left to wait for, so where both are is the latest there
   * is. A pair still undecided by then stays a tap or nothing.
   */
  const look = (lifting = false): void => {
    if (!first || !second) return;
    if (gesture !== 'wheel' && (gesture !== 'waiting' || lifting)) return;
    if (!lifting) {
      if (!first.heard && !second.heard) return;
      if (!(first.heard && second.heard) && ++waited < PAIR_WAIT) return;
      first.heard = false;
      second.heard = false;
      waited = 0;
    }
    if (gesture === 'waiting') {
      // How far each finger has come, and how far they have come apart. Going
      // the same way they are the right button, and otherwise the wheel.
      const ax = first.x - first.fromX;
      const ay = first.y - first.fromY;
      const bx = second.x - second.fromX;
      const by = second.y - second.fromY;
      const less = Math.min(Math.hypot(ax, ay), Math.hypot(bx, by));
      const parted = Math.hypot(bx - ax, by - ay);

      if (uses.right && less > GESTURE_SLOP && parted <= less) {
        gesture = 'drag';
        setButtons(SECONDARY, true);
      } else if (uses.wheel && parted > GESTURE_SLOP && (parted > less || !uses.right)) {
        gesture = 'wheel';
        // From here, so the slop is not spent as a notch the moment it is passed.
        measure(first, second);
      }
      return;
    }
    const { apart, round } = were;
    measure(first, second);
    // The short way round, so that passing 180 degrees is not a full turn back.
    let turn = were.round - round;
    if (turn > Math.PI) turn -= 2 * Math.PI;
    if (turn < -Math.PI) turn += 2 * Math.PI;
    // Apart is the wheel rolled away, which makes more of things in every toy
    // here, and clockwise is the wheel rolled toward, which turns them that way.
    const travel = (apart - were.apart) * PINCH_PIXELS + turn * TWIST_PIXELS;
    wheelAccum += travel;
    creep(travel);
  };

  /** A second finger has come down beside the one that pressed. */
  const secondDown = (event: PointerEvent): void => {
    if (!first || second || event.pointerType !== 'touch') return;
    if (!uses.right && !uses.wheel) return;
    second = fingerFrom(event);
    first.fromX = first.x;
    first.fromY = first.y;
    first.heard = false;
    tappable = true;
    waited = 0;
    if (uses.wheel) {
      // Either, until they move. The first finger's press is over meanwhile.
      gesture = 'waiting';
      setButtons(0, true);
    } else {
      // Nothing else it could be, and held still it is a right button held still.
      gesture = 'drag';
      setButtons(SECONDARY, true);
    }
  };

  /** The second finger has lifted, and the first is still down. */
  const secondUp = (): void => {
    // Down and up without going anywhere: a right click, where the first one is.
    if (gesture === 'waiting' && tappable && uses.right) setButtons(SECONDARY, true);
    second = null;
    gesture = 'over';
    setButtons(0, true);
  };

  const onMove = (event: PointerEvent): void => {
    if (stray(event)) {
      if (second?.id === event.pointerId) report(second, event);
      return;
    }
    toBuffer(event);
    state.inside = true;
    if (first) report(first, event);
    setButtons(holds(event), first !== null);
  };

  const onDown = (event: PointerEvent): void => {
    if (stray(event)) {
      secondDown(event);
      return;
    }
    toBuffer(event);
    engaged = true;
    owner = event.pointerId;
    first = event.pointerType === 'touch' ? fingerFrom(event) : null;
    second = null;
    gesture = 'none';
    setButtons(holds(event));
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
    if (stray(event)) {
      if (second?.id === event.pointerId) {
        look(true);
        secondUp();
      }
      return;
    }
    look(true);
    toBuffer(event);
    if (first) {
      // Both fingers lifting from where they came down is a right click too,
      // whichever of them leaves first.
      if (gesture === 'waiting' && tappable && uses.right) setButtons(SECONDARY, true);
      setButtons(0);
    } else {
      setButtons(engaged ? event.buttons : 0);
    }
    release(event);
  };

  // A cancelled press carries no useful position, so it ends where it last was.
  const onCancel = (event: PointerEvent): void => {
    if (stray(event)) {
      if (second?.id === event.pointerId) {
        // Taken away, not lifted, so it is no click.
        look(true);
        gesture = 'over';
        secondUp();
      }
      return;
    }
    look(true);
    setButtons(0);
    release(event);
  };

  const onEnter = (event: PointerEvent): void => {
    // A stationary cursor can enter with no move event at all, for instance
    // when a toy mounts under it, so take the position from the enter itself.
    // Otherwise x, y stay at the origin and a toy would act on a corner.
    if (stray(event)) return;
    toBuffer(event);
    setButtons(holds(event), first !== null);
    state.inside = true;
  };

  const onLeave = (): void => {
    // A captured drag still counts as inside; only a genuine hover exit clears
    // it. Fingers in a gesture hold no button and have not left either.
    if (spans[spans.length - 1].buttons === 0 && !first) state.inside = false;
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
      creep(travel);
    }
  };

  // Right-drag is a real input in several toys, so suppress the browser menu.
  const onContextMenu = (event: Event): void => event.preventDefault();

  // Does nothing, and has to be here. A browser sends a fingertip to the
  // nearest thing that answers a click, and a canvas that only listens for
  // pointers is not one to it. So a tap on the top edge of a toy went to the
  // Shelf button above it, and the toy was gone.
  const onClick = (): void => undefined;

  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onCancel);
  canvas.addEventListener('pointerenter', onEnter);
  canvas.addEventListener('pointerleave', onLeave);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('contextmenu', onContextMenu);
  canvas.addEventListener('click', onClick);

  return {
    state,
    commit(dt: number): void {
      // First, so that what it decides is in this tick.
      look();
      const before = held;
      const { stroke } = state;

      // What was held, and moved, in this tick's stroke. Null for no stroke.
      let piece: Span | null = null;
      let span = spans[0];
      const next = spans.length > 1 ? spans[1].buttons : span.buttons;
      if ((span.buttons & ~next) !== 0) {
        // A button came up. Its last piece arrives with its release, or a flick
        // would lose its fastest part, unless the last tick has had it already.
        // Whatever the hand does next, with another button or none, is not part
        // of what that button had hold of, so any new stroke waits for a tick.
        if (!spent) piece = span;
        spans.shift();
        span = spans[0];
        spent = false;
        held = span.buttons;
      } else {
        const still = span.fromX === span.toX && span.fromY === span.toY;
        if (next !== span.buttons && (span.buttons === 0 || spent || still)) {
          // On to a press, once there is nothing left from before it.
          spans.shift();
          span = spans[0];
        }
        // One that is over already is still held for this tick, so every click
        // is one `pressed` and then one `released`.
        spent = spans.length > 1 && span.buttons !== 0;
        held = span.buttons;
        if (held !== 0) piece = span;
        // Where the press happened, too: a quick hand has often moved on, and a
        // toy hit-testing at x, y would act on the wrong spot.
        if (held & ~before & PRIMARY) {
          state.pressX = span.fromX;
          state.pressY = span.fromY;
        }
      }

      const by = piece ? piece.buttons : 0;
      stroke.active = by !== 0;
      stroke.primary = (by & PRIMARY) !== 0;
      stroke.secondary = (by & 2) !== 0;
      if (piece) {
        stroke.fromX = piece.fromX;
        stroke.fromY = piece.fromY;
        stroke.toX = piece.toX;
        stroke.toY = piece.toY;
        piece.fromX = piece.toX;
        piece.fromY = piece.toY;
      } else {
        // A toy letting go now must see no movement, so the stroke rests at its
        // end. With nothing to let go of, it waits at the cursor.
        if (before === 0) {
          stroke.toX = span.toX;
          stroke.toY = span.toY;
        }
        stroke.fromX = stroke.toX;
        stroke.fromY = stroke.toY;
      }

      state.down = held !== 0;
      state.primary = (held & PRIMARY) !== 0;
      state.secondary = (held & 2) !== 0;
      state.pressed = (held & ~before & PRIMARY) !== 0;
      state.released = (before & ~held & PRIMARY) !== 0;

      state.px = state.x;
      state.py = state.y;
      // Movement kept for the next tick has not happened yet, as far as a toy knows.
      const waits = piece !== span && held !== 0;
      state.x = waits ? span.fromX : span.toX;
      state.y = waits ? span.fromY : span.toY;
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

      state.wheel = wheelAccum;
      wheelAccum = 0;
      state.notches = notchAccum;
      notchAccum = 0;
      state.stepped = turned;
      turned = false;
    },
    finger(right: boolean): void {
      fingerButton = right ? SECONDARY : PRIMARY;
    },
    turn(notches: number): void {
      wheelAccum += notches * NOTCH_PIXELS;
      notchAccum += notches;
      notchTravel = 0;
      turned = true;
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
      canvas.removeEventListener('click', onClick);
    },
  };
}
