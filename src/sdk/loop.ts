export interface LoopHooks {
  /** Called once per fixed tick, before update, with the same fixed step. */
  beforeTick?(dt: number): void;
  /** Fixed-step simulation step, in seconds. */
  update(dt: number): void;
  /** Called once per animation frame. alpha is the 0..1 position between ticks. */
  render(alpha: number): void;
}

export interface Loop {
  start(): void;
  stop(): void;
  readonly running: boolean;
  /** Smoothed frames per second, for the shell's readout. */
  readonly fps: number;
}

/** Ticks per second above which a CPU sim cannot keep up anyway. */
export const MAX_TICK_RATE = 1000;

/**
 * Most ticks one frame may run to catch up. A fast toy hits this before the
 * quarter second below: at 1000 ticks a second that alone would be 250 ticks.
 * It still leaves such a toy at full speed down to 20 frames a second.
 */
export const MAX_CATCH_UP_TICKS = 50;

/**
 * A zero, negative or infinite rate gives a step that never drains the
 * accumulator, which would hang the tab on the first frame.
 */
export function assertTickRate(tickRate: number): void {
  if (!Number.isFinite(tickRate) || tickRate <= 0 || tickRate > MAX_TICK_RATE) {
    throw new Error(
      `Trinket: tickRate must be a number above 0 and at most ${MAX_TICK_RATE}, got ${tickRate}.`,
    );
  }
}

/**
 * Fixed-timestep loop with an accumulator.
 *
 * Sand and fluid sims go unstable if dt wobbles, so simulation runs at a fixed
 * rate and rendering happens as often as the display allows. Long stalls (a
 * backgrounded tab, a dragged window) are clamped to a quarter of a second, or
 * to MAX_CATCH_UP_TICKS if that is less (below 20 ticks a second, to five ticks,
 * which is longer), and the rest is dropped rather than
 * replayed. That bounds the catch-up work of one frame and avoids a spiral of
 * death. A hook may stop the loop: nothing more runs in that frame.
 */
export function createLoop(hooks: LoopHooks, tickRate = 60): Loop {
  assertTickRate(tickRate);
  const step = 1 / tickRate;
  const maxFrame = Math.max(step * 5, 0.25);
  const maxCatchUp = Math.min(maxFrame, step * MAX_CATCH_UP_TICKS);

  let handle = 0;
  let running = false;
  let last = 0;
  let accumulator = 0;
  let fps = 0;

  const frame = (now: number): void => {
    handle = requestAnimationFrame(frame);

    const seconds = now / 1000;
    let elapsed = seconds - last;
    last = seconds;
    if (!Number.isFinite(elapsed) || elapsed < 0) elapsed = step;
    if (elapsed > maxFrame) elapsed = maxFrame;

    fps =
      fps === 0 ? 1 / Math.max(elapsed, 1e-4) : fps * 0.92 + (1 / Math.max(elapsed, 1e-4)) * 0.08;

    accumulator += Math.min(elapsed, maxCatchUp);
    for (let ticks = 0; accumulator >= step && ticks < MAX_CATCH_UP_TICKS; ticks++) {
      hooks.beforeTick?.(step);
      hooks.update(step);
      if (!running) return;
      accumulator -= step;
    }
    // Only rounding can leave a whole tick here; render's alpha must stay below 1.
    if (accumulator >= step) accumulator %= step;

    hooks.render(accumulator / step);
  };

  return {
    start(): void {
      if (running) return;
      running = true;
      accumulator = 0;
      last = performance.now() / 1000;
      handle = requestAnimationFrame(frame);
    },
    stop(): void {
      if (!running) return;
      running = false;
      cancelAnimationFrame(handle);
    },
    get running() {
      return running;
    },
    get fps() {
      return fps;
    },
  };
}
