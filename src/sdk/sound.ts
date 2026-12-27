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
/** A resume() is in flight. Asking again would only queue another promise. */
let waking = false;
/** Whether the user has the sound switched off, for every toy and every knob. */
let off = false;

/** For the shell. Off is at once, also for what is still ringing. */
export function setSound(on: boolean): void {
  off = !on;
  if (off) void shared?.suspend().catch(() => undefined);
  // Woken now, or the first sound after it would be the one that is dropped.
  else if (shared) audio();
}

/** Whether the user has clicked or pressed a key on the page yet. */
function activated(): boolean {
  if (typeof navigator === 'undefined') return true;
  const activation = (navigator as { userActivation?: { hasBeenActive: boolean } }).userActivation;
  // Where the browser cannot say, try anyway: resume() is still coalesced.
  return activation ? activation.hasBeenActive : true;
}

/**
 * The page's audio context, if it can play right now; otherwise null.
 *
 * A browser lets a context start only once the user has clicked the page, so
 * until then this creates nothing and returns null: a context made earlier
 * would sit suspended, and every resume() asked of it would wait, unsettled,
 * for as long as the page lives. After that it creates the context on first
 * call, and if the context is not running it asks it to resume, once at a
 * time. Either way the toy should drop that sound rather than queue it: a
 * suspended context keeps its clock still, and everything queued would play at
 * once when it wakes. Also null while the user has the sound switched off, and
 * where there is no Web Audio at all, as under the tests.
 */
export function audio(): AudioContext | null {
  if (off) return null;
  if (shared === undefined) {
    if (typeof AudioContext === 'undefined') {
      shared = null;
    } else if (!activated()) {
      return null;
    } else {
      try {
        shared = new AudioContext();
      } catch {
        shared = null;
      }
    }
  }
  if (!shared) return null;
  if (shared.state === 'running') return shared;
  if (!waking && activated()) {
    waking = true;
    shared
      .resume()
      // Rejects only once the context is closed, and nothing here closes it.
      .catch(() => undefined)
      .finally(() => {
        waking = false;
      });
  }
  return null;
}

/**
 * Set a toy's output gain from a 0 to 1 volume, gliding over a few
 * milliseconds so a change mid-sound does not click. Loudness is heard on a
 * curve, so the gain is the volume squared. Call it every tick: it does
 * nothing unless the volume has changed since `last`, and returns the volume
 * to pass as `last` next time.
 */
export function setVolume(gain: GainNode, volume: number, last: number): number {
  if (volume === last) return last;
  gain.gain.setTargetAtTime(volume * volume, gain.context.currentTime, 0.015);
  return volume;
}
