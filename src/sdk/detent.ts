import { clamp } from './math';

/**
 * Radians a second, and the share of critical damping. It has to be over in two or
 * three frames: any slower, and one click runs into the next under a moving hand.
 */
const SPRING = 150;
const DAMPING = 0.5;
/** How far the hand has to lead before a knob clicks over, in clicks. */
const HOLD = 0.65;
/** How far the knob has given by then, in clicks. */
const GIVE = 0.2;

/**
 * Which click a knob is on, counted from one end, when it was on `rest` and the
 * hand has turned it to `hand`. It holds until the hand is well on the way to the
 * next one, so a hand that trembles half way between two does not rattle it.
 */
export function clickOver(hand: number, rest: number): number {
  return Math.abs(hand - rest) < HOLD ? rest : Math.round(hand);
}

/** How far a held knob gives toward the hand, in clicks: hardly at all, until it is about to go. */
export function giveToward(hand: number, rest: number): number {
  return GIVE * clamp((hand - rest) / HOLD, -1, 1) ** 3;
}

/** Seconds between solves. A tick of a toy is too long a step for a spring this stiff. */
const STEP = 1 / 480;

export interface Detent {
  /** Where to draw the knob, 0 to 1 along its scale. It can pass an end by a hair. */
  readonly shown: number;
  /** 1 as it lands on another position, fading to 0. */
  readonly glint: number;
  /**
   * Move on by dt. `rest` is the position it has clicked to. `hand` is where the
   * hand has turned it to while it is held: leave it out when nobody holds it.
   */
  update(dt: number, rest: number, hand?: number): void;
}

/**
 * How a knob with clicks moves. It holds against the hand, and then springs over
 * to the next position, as a detent under a real one makes it do.
 * `clicks` is the number of steps from one end to the other.
 */
export function createDetent(at: number, clicks: number): Detent {
  let shown = at;
  let speed = 0;
  let last = at;
  let glint = 0;
  return {
    get shown() {
      return shown;
    },
    get glint() {
      return glint;
    },
    update(dt, rest, hand = rest) {
      if (rest !== last) {
        last = rest;
        glint = 1;
      } else {
        glint *= Math.exp(-7 * dt);
      }
      const goal = rest + giveToward(hand * clicks, rest * clicks) / clicks;
      const count = Math.max(1, Math.ceil(dt / STEP - 1e-9));
      const h = dt / count;
      for (let i = 0; i < count; i++) {
        speed += (SPRING * SPRING * (goal - shown) - 2 * DAMPING * SPRING * speed) * h;
        shown += speed * h;
      }
    },
  };
}
