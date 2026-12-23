/**
 * Sound, for the rare toy that wants it.
 *
 * Trinket is quiet by default (design rule 4 in the README). A toy that makes a
 * noise must offer a control that turns it down to nothing, and should sound
 * only in answer to the pointer, never on its own.
 *
 * Every toy shares one AudioContext: a page may open only a few, and each one
 * holds an audio thread for as long as it lives.
 */

let shared: AudioContext | null | undefined;

/**
 * The page's audio context, if it can play right now; otherwise null.
 *
 * The first call creates it. A browser starts a context only once the user has
 * clicked the page, so until then this asks it to start and returns null. The
 * toy should drop that sound rather than queue it: a suspended context keeps
 * its clock still, and everything queued would play at once when it wakes.
 * Also null where there is no Web Audio at all, as under the tests.
 */
export function audio(): AudioContext | null {
  if (shared === undefined) {
    try {
      shared = typeof AudioContext === 'undefined' ? null : new AudioContext();
    } catch {
      shared = null;
    }
  }
  if (!shared) return null;
  if (shared.state === 'running') return shared;
  // Rejects only once the context is closed, and nothing here closes it.
  shared.resume().catch(() => undefined);
  return null;
}
