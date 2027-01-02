import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** Tauri's window, faked: it keeps the one close handler, and can have its close button clicked. */
const tauri = vi.hoisted(() => ({
  handler: null as ((event: { preventDefault(): void }) => void) | null,
  unlistens: 0,
  /** Set to keep the listening from ever being answered, until `answer` is called. */
  slow: false,
  answer: (): void => {},
}));
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({
    onCloseRequested: (handler: NonNullable<typeof tauri.handler>) =>
      new Promise<() => void>((done) => {
        const listening = (): void => {
          tauri.handler = handler;
          done(() => {
            tauri.unlistens++;
            tauri.handler = null;
          });
        };
        if (tauri.slow) tauri.answer = listening;
        else listening();
      }),
  }),
}));

/** Click the close button. Whether the window was kept open. */
function clickClose(): boolean {
  let kept = false;
  tauri.handler?.({ preventDefault: () => (kept = true) });
  return kept;
}

/** Let the import and the listening, which are a few promises deep, settle. */
const settle = () => vi.advanceTimersByTimeAsync(0);

describe('holding the desktop window open', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.resetModules();
    tauri.handler = null;
    tauri.unlistens = 0;
    tauri.slow = false;
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  const load = () => import('../src/shell/desktop');
  const desktop = () => vi.stubGlobal('window', { __TAURI_INTERNALS__: {} });

  it('does nothing in a browser, which asks the page itself', async () => {
    vi.stubGlobal('window', {});
    const { holdClose } = await load();
    const save = vi.fn();
    const letGo = holdClose(save);
    await settle();
    expect(tauri.handler).toBeNull();
    letGo();
    expect(save).not.toHaveBeenCalled();
  });

  it('saves on the close button and keeps the window, then lets it close', async () => {
    desktop();
    const { holdClose } = await load();
    const save = vi.fn();
    const letGo = holdClose(save);
    await settle();

    expect(clickClose()).toBe(true);
    expect(save).toHaveBeenCalledTimes(1);
    // A second click while it is still saving asks for nothing more.
    vi.advanceTimersByTime(200);
    expect(clickClose()).toBe(true);
    expect(save).toHaveBeenCalledTimes(1);

    letGo();
    expect(tauri.unlistens).toBe(1);
    // Nobody is listening now, so the window closes as it always did.
    expect(clickClose()).toBe(false);
  });

  it('never traps anyone behind a save that does not finish', async () => {
    desktop();
    const { holdClose } = await load();
    const save = vi.fn();
    holdClose(save);
    await settle();
    expect(clickClose()).toBe(true);
    vi.advanceTimersByTime(3001);
    expect(clickClose()).toBe(false);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('lets the window close if it is let go of before the listening began', async () => {
    desktop();
    tauri.slow = true;
    const { holdClose } = await load();
    const save = vi.fn();
    const letGo = holdClose(save);
    await settle();
    letGo();
    tauri.answer();
    await settle();
    expect(tauri.unlistens).toBe(1);
    expect(clickClose()).toBe(false);
    expect(save).not.toHaveBeenCalled();
  });

  it('closes on a click that lands after it was let go but before the listening stopped', async () => {
    desktop();
    tauri.slow = true;
    const { holdClose } = await load();
    const save = vi.fn();
    const letGo = holdClose(save);
    await settle();
    tauri.answer();
    // Let go in the same breath, before the answer has been taken in.
    letGo();
    expect(clickClose()).toBe(false);
    expect(save).not.toHaveBeenCalled();
  });
});
