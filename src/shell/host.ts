import {
  copyCanvas,
  createLoop,
  createParamStore,
  createPointerTracker,
  createRng,
  type Loop,
  type ParamStore,
  type ToyContext,
  type ToyDefinition,
  type ToyInstance,
} from '@sdk';

export interface ToyHost {
  readonly definition: ToyDefinition;
  readonly params: ParamStore;
  readonly canvas: HTMLCanvasElement;
  readonly loop: Loop;
  /** Whether one finger alone is the right button, for a screen with no mouse. */
  finger(right: boolean): void;
  /** Turn the wheel by whole notches, signed like the pointer's `notches`. */
  turn(notches: number): void;
  /** What to save as a picture of the toy now, or null if it has nothing to show. */
  picture(): HTMLCanvasElement | null;
  /** Rebuild the toy from scratch, keeping the current parameter values. */
  restart(): void;
  /** Restore defaults and rebuild. */
  reset(): void;
  dispose(): void;
}

/** Cap the buffer so a 4K display does not quietly ask a CPU sim for 8M cells. */
const MAX_BUFFER_PIXELS = 2_600_000;

/**
 * Mounts one toy into a container: canvas, context, pointer, params, loop.
 *
 * Every toy activation gets a fresh host, and disposing it is expected to give
 * back everything, including the GL context. That keeps toy switching leak-free
 * even though each toy manages its own GPU resources.
 *
 * A toy that throws while it is being mounted makes this throw. One that throws
 * later, from any hook or action, is disposed and reported once to `onFailure`.
 * Either way nothing it held is left behind.
 *
 * `store` is the store behind its controls, from a caller that made one first:
 * the shell builds the controls from it and measures them before there is a toy
 * to give a size to. Left out, the host makes its own, with every default.
 */
export function mountToy(
  container: HTMLElement,
  definition: ToyDefinition,
  onFailure?: (error: unknown) => void,
  store?: ParamStore,
  seed = 0x5eed1e,
): ToyHost {
  const canvas = document.createElement('canvas');
  canvas.className = 'toy-canvas';
  container.appendChild(canvas);

  const params = store ?? createParamStore(definition.controls ?? []);
  const pointer = createPointerTracker(canvas, {
    right: Boolean(definition.mouse?.right),
    wheel: Boolean(definition.mouse?.wheel),
  });
  // Restarted by every build, so a toy's `time` always counts from its own setup.
  let started = performance.now();
  // Action subscriptions made during the current setup. The host owns their
  // lifetime, so a toy that forgets to unsubscribe in dispose cannot leak a
  // handler that would fire again, on a dead instance, after Reset.
  let unsubscribers: Array<() => void> = [];
  const scopedParams: ToyContext['params'] = {
    ...params.view,
    onAction(id, handler) {
      const stop = params.view.onAction(id, () => guard(handler));
      unsubscribers.push(stop);
      return stop;
    },
  };

  const context = {
    canvas,
    surface: definition.surface,
    width: 1,
    height: 1,
    cssWidth: 1,
    cssHeight: 1,
    dpr: 1,
    pointer: pointer.state,
    params: scopedParams,
    rng: createRng(seed),
    get time(): number {
      return (performance.now() - started) / 1000;
    },
  } as unknown as ToyContext & { width: number; height: number };

  const refuse = (message: string): never => {
    pointer.dispose();
    canvas.remove();
    throw new Error(message);
  };

  if (definition.surface === '2d') {
    const c2d = canvas.getContext('2d', { alpha: false, desynchronized: true });
    if (!c2d) return refuse('Trinket: this browser refused a 2D canvas context.');
    (context as { c2d: CanvasRenderingContext2D }).c2d = c2d;
  } else {
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      // Fidget toys are visual first; ask for the discrete GPU when there is one.
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    if (!gl) {
      return refuse(
        'Trinket: WebGL2 is unavailable, so this toy cannot run. Try updating your graphics drivers.',
      );
    }
    (context as { gl: WebGL2RenderingContext }).gl = gl;
  }

  let instance: ToyInstance | null = null;
  let disposed = false;

  const sizeBuffer = (): boolean => {
    const rect = container.getBoundingClientRect();
    const cssWidth = Math.max(1, Math.round(rect.width));
    const cssHeight = Math.max(1, Math.round(rect.height));

    let dpr = window.devicePixelRatio || 1;
    // Scale the ratio down rather than the layout, so the canvas still fills
    // the window but the simulation grid stays affordable.
    const requested = cssWidth * cssHeight * dpr * dpr;
    if (requested > MAX_BUFFER_PIXELS) {
      dpr *= Math.sqrt(MAX_BUFFER_PIXELS / requested);
    }

    const width = Math.max(1, Math.floor(cssWidth * dpr));
    const height = Math.max(1, Math.floor(cssHeight * dpr));
    const bufferChanged = width !== context.width || height !== context.height;
    const layoutChanged =
      cssWidth !== context.cssWidth || cssHeight !== context.cssHeight || dpr !== context.dpr;
    if (!bufferChanged && !layoutChanged) return false;

    // Only touch the buffer when it really changed, since assigning a size
    // clears the canvas. The CSS size follows the container on its own: browser
    // zoom keeps the buffer the same while the layout shrinks, and a canvas
    // left at its old CSS size would push controls out of view.
    if (bufferChanged) {
      canvas.width = width;
      canvas.height = height;
      context.width = width;
      context.height = height;
    }
    canvas.style.width = `${cssWidth}px`;
    canvas.style.height = `${cssHeight}px`;
    (context as { cssWidth: number }).cssWidth = cssWidth;
    (context as { cssHeight: number }).cssHeight = cssHeight;
    (context as { dpr: number }).dpr = dpr;
    // Toys that lay out in CSS pixels read `dpr` and `cssWidth`, so they are
    // told even when the buffer itself did not change.
    return true;
  };

  const teardown = (): void => {
    const old = instance;
    instance = null;
    for (const stop of unsubscribers) stop();
    unsubscribers = [];
    old?.dispose?.();
  };

  const build = (): void => {
    teardown();
    started = performance.now();
    sizeBuffer();
    // The union has to be narrowed for the caller's sake, not the callee's:
    // setup already knows which surface it declared.
    instance = (definition.setup as (ctx: ToyContext) => ToyInstance)(context);
  };

  const observer = new ResizeObserver(() => {
    guard(() => {
      if (sizeBuffer()) instance?.resize?.();
    });
  });
  observer.observe(container);

  const loop = createLoop(
    {
      beforeTick: (dt) => pointer.commit(dt),
      update: (dt) => guard(() => instance?.update?.(dt)),
      render: (alpha) => guard(() => instance?.render(alpha)),
    },
    definition.tickRate ?? 60,
  );

  // Pause when the window is hidden. A backgrounded fidget toy should not keep
  // a GPU busy, and rAF alone does not always stop in a desktop webview.
  const onVisibility = (): void => {
    if (disposed) return;
    if (document.hidden) loop.stop();
    else loop.start();
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    loop.stop();
    document.removeEventListener('visibilitychange', onVisibility);
    observer.disconnect();
    try {
      teardown();
    } catch (error) {
      // A toy that cannot clean up must not stop the host from doing so.
      console.error(error);
    }
    pointer.dispose();
    // Release the GPU context explicitly. Waiting for GC to do it means a few
    // toy switches can exhaust the browser's context budget.
    if (definition.surface === 'webgl') {
      const gl = (context as { gl?: WebGL2RenderingContext }).gl;
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
    }
    canvas.remove();
  };

  /** Run toy code. If it throws, the toy is over: give everything back and say so. */
  function guard(run: () => void): void {
    if (disposed) return;
    try {
      run();
    } catch (error) {
      console.error(error);
      dispose();
      onFailure?.(error);
    }
  }

  try {
    build();
  } catch (error) {
    dispose();
    throw error;
  }
  loop.start();
  document.addEventListener('visibilitychange', onVisibility);

  return {
    definition,
    params,
    canvas,
    loop,
    finger: (right) => pointer.finger(right),
    turn: (notches) => pointer.turn(notches),
    picture: () => {
      if (!instance) throw new Error('This toy is not running.');
      if (instance.picture) return instance.picture();
      // Drawn and copied in one go: a WebGL canvas is blank again after the frame.
      instance.render(1);
      return copyCanvas(canvas);
    },
    restart: () => guard(build),
    reset: () =>
      guard(() => {
        params.reset();
        build();
      }),
    dispose,
  };
}
