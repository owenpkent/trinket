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
/** Where everything that is heard comes together. See `audioOut`. */
let mix: GainNode | null = null;
/** The context `mix` was made on. There is only ever the one, and this is how it is known. */
let mixOf: AudioContext | null = null;
/** How many videos are listening. While one is, the context is kept running. */
let taps = 0;
/** Milliseconds a context is given to start for a video, which goes without sound otherwise. */
const STARTS = 1000;
/** How many videos are being made without sound because none would start. See `tapSound`. */
let held = 0;

/** For the shell. Off is at once, also for what is still ringing. */
export function setSound(on: boolean): void {
  off = !on;
  if (mix) mix.gain.value = off ? 0 : 1;
  if (off) {
    // A video that is listening needs the clock to keep going, and hears the
    // silence of the line above.
    if (taps === 0) void shared?.suspend().catch(() => undefined);
  }
  // Woken now, or the first sound after it would be the one that is dropped.
  else if (shared) audio();
}

/**
 * Where a toy's sound goes: connect the last node of yours to this, never to
 * `ac.destination`. It is what the speaker in the bar silences, and what a
 * video of the toy takes its sound from.
 */
export function audioOut(ac: AudioContext): AudioNode {
  if (!mix || mixOf !== ac) {
    mixOf = ac;
    mix = ac.createGain();
    mix.gain.value = off ? 0 : 1;
    mix.connect(ac.destination);
  }
  return mix;
}

/** Whether the user has clicked or pressed a key on the page yet. */
function activated(): boolean {
  if (typeof navigator === 'undefined') return true;
  const activation = (navigator as { userActivation?: { hasBeenActive: boolean } }).userActivation;
  // Where the browser cannot say, try anyway: resume() is still coalesced.
  return activation ? activation.hasBeenActive : true;
}

/** The one context, made on first need once the page may play. Running or not. */
function context(): AudioContext | null {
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
  return shared;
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
 * where there is no Web Audio at all, as under the tests, and for as long as a
 * video is being made that could not have the sound (see `tapSound`).
 */
export function audio(): AudioContext | null {
  if (off || held > 0) return null;
  const ac = context();
  if (!ac) return null;
  if (ac.state === 'running') return ac;
  if (!waking && activated()) {
    waking = true;
    ac.resume()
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

/** What a video listens to, and how it stops listening. */
export interface SoundTap {
  /** Null when the sound would not start: nothing plays until `close`, and there is nothing to record. */
  track: MediaStreamTrack | null;
  close(): void;
}

/**
 * For the shell: everything that is heard from now on, as a track to record,
 * or null where there is no sound to be had. Call it from a click. It answers
 * once sound is flowing, since a recorder that is given a track before that
 * sets every later sound too early against the picture.
 *
 * While it is open the context runs even with the sound switched off, silent:
 * a stopped context sends a recorder nothing at all, and an MP4 closes such a
 * gap up, so that whatever is heard after it comes early too.
 *
 * A context that will not start in a second is given up on, and the video is
 * made without sound. Were the speakers to start later, the toy would be heard
 * over a video that cannot hear it, so until `close` nothing plays at all:
 * `audio()` answers null, and the video is silent because the toy was.
 */
export async function tapSound(): Promise<SoundTap | null> {
  const ac = context();
  if (!ac || typeof ac.createMediaStreamDestination !== 'function') return null;
  const sink = ac.createMediaStreamDestination();
  const track = sink.stream.getAudioTracks()[0];
  if (!track) return null;
  const out = audioOut(ac);
  out.connect(sink);
  // Chrome stops feeding a sink once the last sound into it has ended, which
  // is one more gap. A source of silence that never ends keeps it fed.
  const hum = ac.createConstantSource();
  hum.offset.value = 0;
  hum.connect(sink);
  hum.start();
  taps++;
  let open = true;
  const close = (): void => {
    if (!open) return;
    open = false;
    taps--;
    hum.stop();
    hum.disconnect();
    out.disconnect(sink);
    track.stop();
    if (off && taps === 0) void ac.suspend().catch(() => undefined);
  };
  if (ac.state !== 'running') {
    const running = await Promise.race([
      ac.resume().then(
        () => true,
        () => false,
      ),
      new Promise<boolean>((done) => setTimeout(() => done(false), STARTS)),
    ]);
    if (!running) {
      close();
      // Stopped for good, or a slow start would come through after all.
      void ac.suspend().catch(() => undefined);
      held++;
      let holding = true;
      return {
        track: null,
        close: () => {
          if (holding) held--;
          holding = false;
        },
      };
    }
  }
  return { track, close };
}
