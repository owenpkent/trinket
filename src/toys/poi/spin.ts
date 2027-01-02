import { TAU, clamp, damp, type Rng } from '@sdk';

/**
 * Poi: a weight on a tether, swung from a hand. Up to four of them, their hands
 * set evenly round the middle of the window so that one pointer swings them all.
 *
 * Lengths are in window units, one being the shorter side of the window, measured
 * from its middle with y downward. Nothing here knows about pixels or a canvas.
 *
 * While nobody has the handles it spins by itself, in the flowers a spinner
 * learns first. Those are drawn from the turning alone and not from the weight,
 * so that they come out true. Under a hand it is a real weight on a real tether.
 */

export const MAX_POI = 4;
/** Steps of the swing to a second. A whipped head must stay on its circle. */
export const RATE = 120;
/** How long a trail is remembered, in seconds, and so in steps. */
export const TRAIL_SECONDS = 6;
export const TRAIL = TRAIL_SECONDS * RATE;
export const SPARKS = 360;
/** The length of a tether before anything shortens or lengthens it. */
export const TETHER = 0.2;
/** A hand that has not moved for this long has put the poi down. */
export const IDLE = 6;

/**
 * How hard a head falls. Much less than a real one would, which has to go round
 * twice a second to stay up: these stay up at the speed of an easy hand.
 */
const FALL = 3;
/**
 * A head going this fast, against its hand, falls half as hard, and a faster one
 * less still. It is a liberty: a fast spin comes out round, and not as the egg
 * that the fall makes of a slow one.
 */
const SHRUGS = 1.2;
const DRAG = 0.22;
/**
 * How closely a hand follows the pointer. It is drawn after it as if on a spring
 * that never overshoots, and not moved straight to it: a pointer arrives in
 * jumps, a tick apart, and a taut tether would hand every one of them to the head.
 */
const FOLLOW = 45;
/** A held button reels the tether in to this much of its length, or out to this. */
const REEL_IN = 0.5;
const REEL_OUT = 1.5;
const REEL_RATE = 5;
const FASTEST = 14;
/** How long each flower is spun for, in seconds. */
const SHOW_FOR = 10;

/**
 * The flowers. `round` is how fast the hands go round the middle, in radians a
 * second, `spin` how many times the head turns for each of those, and against
 * the hand if negative, and `reach` how far out the hands are.
 */
const SHOWS = [
  // Four petals, the head turning against the hand.
  { round: 2.5, spin: -3, reach: 0.17 },
  // Three loops inside the circle, the head turning with it.
  { round: 2, spin: 4, reach: 0.15 },
  // Three petals, wide ones.
  { round: 3, spin: -2, reach: 0.18 },
  // Five petals.
  { round: 2.2, spin: -4, reach: 0.16 },
];

/** What the pointer is doing, as the swing needs to know it. */
export interface Hand {
  x: number;
  y: number;
  /** The pointer is over the toy, or has hold of it. */
  here: boolean;
  /** Less than zero while the tether is being reeled in, more while let out. */
  reel: number;
  /** A click, this tick: the heads flare. */
  flare: boolean;
  /** How far the window reaches from its middle, across and down. */
  wide: number;
  tall: number;
}

export const restingHand = (): Hand => ({
  x: 0,
  y: 0,
  here: false,
  reel: 0,
  flare: false,
  wide: Infinity,
  tall: Infinity,
});

export interface Spin {
  /** Where each head is, and the hand it hangs from. */
  readonly x: Float32Array;
  readonly y: Float32Array;
  readonly hx: Float32Array;
  readonly hy: Float32Array;
  /** How much of each poi there is, 0 to 1: one being added or taken away fades. */
  readonly shown: Float32Array;
  /**
   * The flare of a click, 0 to 1. It swells and dies away slowly enough that
   * clicking fast holds it up and does not make it blink.
   */
  readonly flash: Float32Array;
  /** Where each head has been, a step apart, poi after poi. The newest is at `head`. */
  readonly tx: Float32Array;
  readonly ty: Float32Array;
  /** How many of those steps each poi has really made. */
  readonly kept: Uint16Array;
  head: number;
  /** Sparks: where each is, how much life it has left (none: not there), and whose it is. */
  readonly sx: Float32Array;
  readonly sy: Float32Array;
  readonly life: Float32Array;
  readonly of: Uint8Array;
  /** The length of the tethers now. */
  length: number;
  time: number;
  /** True while a hand has the handles. */
  held: boolean;
  step(dt: number, hand: Hand, count: number, long: number, weight: number): void;
}

export function createSpin(rng: Rng, count: number, long = 1): Spin {
  const x = new Float32Array(MAX_POI);
  const y = new Float32Array(MAX_POI);
  const vx = new Float32Array(MAX_POI);
  const vy = new Float32Array(MAX_POI);
  const hx = new Float32Array(MAX_POI);
  const hy = new Float32Array(MAX_POI);
  const shown = new Float32Array(MAX_POI);
  const flash = new Float32Array(MAX_POI);
  /** What each flare is rising to: topped up by a click, and never cut. */
  const fire = new Float32Array(MAX_POI);
  /** How far round the middle each hand is from the first. */
  const turn = new Float32Array(MAX_POI);
  const tx = new Float32Array(MAX_POI * TRAIL);
  const ty = new Float32Array(MAX_POI * TRAIL);
  const kept = new Uint16Array(MAX_POI);
  const sx = new Float32Array(SPARKS);
  const sy = new Float32Array(SPARKS);
  const svx = new Float32Array(SPARKS);
  const svy = new Float32Array(SPARKS);
  const life = new Float32Array(SPARKS);
  const fade = new Float32Array(SPARKS);
  const of = new Uint8Array(SPARKS);
  let spark = 0;

  // The first hand. The others are this one, turned round the middle.
  let baseX = SHOWS[0].reach;
  let baseY = 0;
  let baseVx = 0;
  let baseVy = 0;
  // The flower being spun: where round the middle, and where round the hand.
  let around = 0;
  let phase = 0;
  let round = SHOWS[0].round;
  let rate = SHOWS[0].round * SHOWS[0].spin;
  let reach = SHOWS[0].reach;
  // Negative while the first trails are laid, before anyone has seen it.
  let clock = -TRAIL_SECONDS;
  /** How firmly a head is held to its flower. It tightens after a hand lets go. */
  let grip = RATE;
  let still = IDLE;
  let wasHere = false;
  let lastX = 0;
  let lastY = 0;
  let owed = 0;
  const h = 1 / RATE;

  const spin: Spin = {
    x,
    y,
    hx,
    hy,
    shown,
    flash,
    tx,
    ty,
    kept,
    head: 0,
    sx,
    sy,
    life,
    of,
    length: TETHER * long,
    time: 0,
    held: false,
    step(dt, hand, wanted, tether, weight) {
      const moved = hand.here && (!wasHere || hand.x !== lastX || hand.y !== lastY);
      if (!hand.here) still = IDLE;
      else if (moved || hand.reel !== 0 || hand.flare) still = 0;
      else still += dt;
      wasHere = hand.here;
      lastX = hand.x;
      lastY = hand.y;
      const held = still < IDLE;
      if (spin.held && !held) letGo();
      spin.held = held;
      if (hand.flare) {
        for (let k = 0; k < MAX_POI; k++) {
          if (shown[k] < 0.5) continue;
          fire[k] = 1;
          for (let n = 0; n < 26; n++) shed(k, 0.9);
        }
      }
      owed += dt * RATE;
      // To the nearest step, so that a tick a hair short of two steps still makes two.
      while (owed > 0.5) {
        owed -= 1;
        one(hand, clamp(Math.round(wanted), 1, MAX_POI), tether, weight);
      }
    },
  };

  /** A spark off a head, thrown this hard. */
  const shed = (k: number, kick: number): void => {
    spark = (spark + 1) % SPARKS;
    const way = rng.range(0, TAU);
    const hard = rng.range(0.04, kick);
    sx[spark] = x[k];
    sy[spark] = y[k];
    svx[spark] = vx[k] * 0.25 + Math.cos(way) * hard;
    svy[spark] = vy[k] * 0.25 + Math.sin(way) * hard;
    life[spark] = 1;
    fade[spark] = 1 / rng.range(0.35, 1.1);
    of[spark] = k;
  };

  /** A hand has let go: the flower takes up from where the first head is. */
  const letGo = (): void => {
    grip = 2;
    phase = Math.atan2(y[0] - hy[0], x[0] - hx[0]) - turn[0];
    if (Math.hypot(baseX, baseY) > 0.02) around = Math.atan2(baseY, baseX);
  };

  /**
   * How much of the pointer's way out from the middle the hands may take. The
   * other hands are the pointer turned round the middle, so the long way of a
   * window would carry them off the short way of it. Every one is kept a
   * tether inside, where its head cannot leave. One hand is only ever where
   * the pointer is, and goes all the way.
   */
  const within = (hand: Hand, wanted: number, length: number): number => {
    let most = 1;
    if (wanted < 2) return most;
    for (let k = 0; k < wanted; k++) {
      const cos = Math.cos((k * TAU) / wanted);
      const sin = Math.sin((k * TAU) / wanted);
      const across = Math.abs(hand.x * cos - hand.y * sin);
      const down = Math.abs(hand.x * sin + hand.y * cos);
      // Never below nothing: a tether longer than the window would turn the hands about.
      if (across * most > hand.wide - length) most = Math.max(0, (hand.wide - length) / across);
      if (down * most > hand.tall - length) most = Math.max(0, (hand.tall - length) / down);
    }
    return most;
  };

  const one = (hand: Hand, wanted: number, tether: number, weight: number): void => {
    spin.time += h;
    clock += h;
    const held = spin.held;

    const before = spin.length;
    const reel = held ? (hand.reel < 0 ? REEL_IN : hand.reel > 0 ? REEL_OUT : 1) : 1;
    const length = damp(before, TETHER * tether * reel, REEL_RATE, h);
    spin.length = length;

    // Held to the flower: wholly, once the grip has closed.
    const hold = grip >= RATE ? 1 : 1 - Math.exp(-grip * h);
    if (held) {
      const most = within(hand, wanted, length);
      baseVx += (FOLLOW * FOLLOW * (hand.x * most - baseX) - 2 * FOLLOW * baseVx) * h;
      baseVy += (FOLLOW * FOLLOW * (hand.y * most - baseY) - 2 * FOLLOW * baseVy) * h;
      baseX += baseVx * h;
      baseY += baseVy * h;
    } else {
      const show = SHOWS[Math.floor(Math.max(0, clock) / SHOW_FOR) % SHOWS.length];
      round = damp(round, show.round, 1.2, h);
      rate = damp(rate, show.round * show.spin, 1.2, h);
      reach = damp(reach, show.reach, 1.2, h);
      around += round * h;
      phase += rate * h;
      grip = Math.min(RATE, grip * (1 + 5 * h));
      const wasX = baseX;
      const wasY = baseY;
      baseX += (reach * Math.cos(around) - baseX) * hold;
      baseY += (reach * Math.sin(around) - baseY) * hold;
      // So that a hand taking the handles takes them at the speed they were going.
      baseVx = (baseX - wasX) / h;
      baseVy = (baseY - wasY) / h;
    }

    spin.head = (spin.head + 1) % TRAIL;
    for (let k = 0; k < MAX_POI; k++) {
      const want = k < wanted;
      const place = (k * TAU) / wanted;
      if (shown[k] < 0.004) {
        kept[k] = 0;
        if (!want) {
          shown[k] = 0;
          continue;
        }
        // A new one starts in its own place, hanging from its hand.
        turn[k] = place;
        const cos = Math.cos(place);
        const sin = Math.sin(place);
        hx[k] = baseX * cos - baseY * sin;
        hy[k] = baseX * sin + baseY * cos;
        x[k] = hx[k] + length * Math.cos(phase + place);
        y[k] = hy[k] + length * Math.sin(phase + place);
        vx[k] = vy[k] = 0;
      }
      shown[k] = damp(shown[k], want ? 1 : 0, 4, h);
      if (want) turn[k] = damp(turn[k], place, 4, h);
      fire[k] = Math.max(0, fire[k] - 1.8 * h);
      flash[k] = damp(flash[k], fire[k], 14, h);

      const cos = Math.cos(turn[k]);
      const sin = Math.sin(turn[k]);
      const handX = baseX * cos - baseY * sin;
      const handY = baseX * sin + baseY * cos;
      const handVx = (handX - hx[k]) / h;
      const handVy = (handY - hy[k]) / h;
      // Which way the tether lay before this step, and whether it was taut.
      const layX = x[k] - hx[k];
      const layY = y[k] - hy[k];
      const lay = Math.hypot(layX, layY);
      hx[k] = handX;
      hy[k] = handY;

      if (held) {
        const swing = Math.hypot(vx[k] - handVx, vy[k] - handVy) / SHRUGS;
        vy[k] += ((FALL * weight) / (1 + swing * swing)) * h;
        const keep = Math.exp(-DRAG * h);
        vx[k] *= keep;
        vy[k] *= keep;
        x[k] += vx[k] * h;
        y[k] += vy[k] * h;
        const dx = x[k] - handX;
        const dy = y[k] - handY;
        const far = Math.hypot(dx, dy);
        // A tether pulls and never pushes: slack, the head is only falling.
        if (far > length) {
          const nx = dx / far;
          const ny = dy / far;
          x[k] = handX + nx * length;
          y[k] = handY + ny * length;
          let relX = vx[k] - handVx;
          let relY = vy[k] - handVy;
          if (lay > before * 0.999) {
            // Taut before and taut still: it has gone a little way round its
            // hand, and what speed it had across the tether it has across it
            // now. Only taking off the part along the tether would cost a fast
            // head a tenth of its speed at every step.
            const across = (relY * layX - relX * layY) / lay;
            relX = -ny * across;
            relY = nx * across;
          } else {
            // Come to the end of a slack tether: the snatch takes what speed it
            // had along it, and no more.
            const out = relX * nx + relY * ny;
            if (out > 0) {
              relX -= out * nx;
              relY -= out * ny;
            }
          }
          // Reeled in, what is left of its swing goes round faster, as a skater's
          // spin does when the arms come in.
          const quicker = clamp(before / length, 0.9, 1.1);
          vx[k] = handVx + relX * quicker;
          vy[k] = handVy + relY * quicker;
        }
        const speed = Math.hypot(vx[k], vy[k]);
        if (speed > FASTEST) {
          vx[k] *= FASTEST / speed;
          vy[k] *= FASTEST / speed;
        }
      } else {
        const toX = handX + length * Math.cos(phase + turn[k]);
        const toY = handY + length * Math.sin(phase + turn[k]);
        const nowX = x[k] + (toX - x[k]) * hold;
        const nowY = y[k] + (toY - y[k]) * hold;
        vx[k] = (nowX - x[k]) / h;
        vy[k] = (nowY - y[k]) / h;
        x[k] = nowX;
        y[k] = nowY;
      }

      tx[k * TRAIL + spin.head] = x[k];
      ty[k * TRAIL + spin.head] = y[k];
      if (kept[k] < TRAIL) kept[k]++;

      // The faster it goes, the more it sheds.
      const speed = Math.hypot(vx[k], vy[k]);
      if (rng.next() < h * shown[k] * (4 + 16 * speed)) shed(k, 0.3);
    }

    for (let s = 0; s < SPARKS; s++) {
      if (life[s] <= 0) continue;
      life[s] -= fade[s] * h;
      const keep = Math.exp(-2.2 * h);
      svx[s] *= keep;
      svy[s] = svy[s] * keep + 0.5 * weight * h;
      sx[s] += svx[s] * h;
      sy[s] += svy[s] * h;
    }
  };

  // Laid before it is seen: a toy is already spinning the frame it opens.
  const nobody = restingHand();
  for (let k = 0; k < MAX_POI; k++) shown[k] = k < count ? 1 : 0;
  for (let k = 0; k < count; k++) {
    turn[k] = (k * TAU) / count;
    hx[k] = baseX * Math.cos(turn[k]);
    hy[k] = baseX * Math.sin(turn[k]);
    x[k] = hx[k] + spin.length * Math.cos(turn[k]);
    y[k] = hy[k] + spin.length * Math.sin(turn[k]);
  }
  for (let n = 0; n < TRAIL; n++) one(nobody, clamp(Math.round(count), 1, MAX_POI), long, 1);
  spin.time = 0;
  return spin;
}
