/**
 * Desktop-only extras.
 *
 * Trinket runs in a plain browser and in a Tauri window from the same bundle,
 * so anything native has to be optional. Detection is by feature, and the Tauri
 * API is imported lazily so the web build never pays for it.
 */

interface TauriGlobal {
  __TAURI_INTERNALS__?: unknown;
}

export function isDesktop(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in (window as TauriGlobal);
}

let alwaysOnTop = false;

/** Toggle the window's always-on-top flag. Returns the state actually applied. */
export async function toggleAlwaysOnTop(): Promise<boolean> {
  if (!isDesktop()) return false;
  const next = !alwaysOnTop;
  try {
    // The built-in window API, so the webview needs only the permission for
    // it that src-tauri/capabilities/default.json grants.
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    await getCurrentWindow().setAlwaysOnTop(next);
    alwaysOnTop = next;
  } catch (error) {
    // Losing the pin is not worth interrupting play over; leave the flag alone.
    console.warn('Trinket: could not change the always-on-top state.', error);
  }
  return alwaysOnTop;
}

export function isAlwaysOnTop(): boolean {
  return alwaysOnTop;
}

/** Milliseconds a save is given once the close button has asked for it. */
const SAVES = 3000;

/**
 * Hold the window's close button while closing would lose something. Held, a
 * click on it calls `save` and the window stays open. Let go with what this
 * returns, once it is saved, and the next click closes the window as ever.
 *
 * A browser asks a page before it is closed (`beforeunload`). The desktop
 * window asks nothing, so there it is done this way. Does nothing in a browser.
 */
export function holdClose(save: () => void): () => void {
  if (!isDesktop()) return () => {};
  let held = true;
  let askedAt: number | null = null;
  let unlisten: (() => void) | null = null;
  void import('@tauri-apps/api/window')
    .then(({ getCurrentWindow }) =>
      // Not prevented, a close request is carried out by the API itself.
      getCurrentWindow().onCloseRequested((event) => {
        if (!held) return;
        // A save that has had its time and still is not done will not be: a
        // lost video is better than a window that cannot be shut.
        if (askedAt !== null && performance.now() - askedAt > SAVES) return;
        event.preventDefault();
        if (askedAt === null) {
          askedAt = performance.now();
          save();
        }
      }),
    )
    .then((stop) => {
      if (held) unlisten = stop;
      else stop();
    })
    .catch((error: unknown) => {
      console.warn('Trinket: could not hold the close button.', error);
    });
  return () => {
    held = false;
    unlisten?.();
    unlisten = null;
  };
}
