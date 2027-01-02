import { clamp, damp } from './math';

/**
 * Hearing, for the rare toy that keeps time with a sound in the room.
 *
 * It asks for the microphone, which is a prompt, and a prompt is not quiet. So
 * a toy calls `listen` only in answer to a button of its own that says so, never
 * when it opens, and stops when it is disposed. What is heard is measured here
 * and nowhere else: it is not kept, not sent anywhere, and never played back,
 * so a microphone beside a speaker cannot howl.
 */

/**
 * Where an ear has got to: waiting for the user's answer, hearing, refused,
 * with nothing to hear with (no microphone, no Web Audio, or stopped), or in an
 * app that does not listen.
 */
export type EarState = 'asking' | 'on' | 'refused' | 'none' | 'unavailable';

/** What is heard, as a toy wants it: each 0 to 1, against how loud it has been lately. */
export interface Hearing {
  /** How loud it is now. */
  readonly level: number;
  /** The same for the low, the middle and the high part of it. */
  readonly bass: number;
  readonly mid: number;
  readonly treble: number;
  /** A beat fell in what was last taken in. True for that once. */
  readonly beat: boolean;
  /**
   * Take in the power heard in each part, as a share of the loudest there could
   * be, over the `dt` seconds since the last.
   */
  hear(bass: number, mid: number, treble: number, dt: number): void;
}

export interface Ear extends Omit<Hearing, 'hear'> {
  readonly state: EarState;
  /** Take in what the microphone hears now. Call it once a tick. */
  read(dt: number): void;
  /** Let go of the microphone. Call it in `dispose`, and when the user says stop. */
  stop(): void;
}

/** Quieter than this is the room and not the music, as a share of full loudness. */
const ROOM = 0.004;
/** Nothing quieter than this is ever made out to be loud. */
const FAINTEST = 0.012;
/** How long a loud passage is remembered, in seconds: after it, quiet music is loud again. */
const MEMORY = 6;
/** A beat is this much above what the low end has been doing lately. */
const JUMP = 1.35;
/** And beats are no closer together than this, in seconds: 300 a minute. */
const APART = 0.2;

/** Hertz: where the low end stops, where the middle does, and how high is listened to. */
const LOW = [30, 200];
const MIDDLE = [200, 2000];
const HIGH = [2000, 10000];

/** One part of the sound, followed against its own recent loudest. */
function createBand(): { take(loud: number, dt: number): number } {
  let peak = 0;
  let level = 0;
  return {
    take(loud, dt) {
      peak = Math.max(loud, peak * Math.exp(-dt / MEMORY));
      const now = clamp((loud - ROOM) / (Math.max(peak, FAINTEST) - ROOM), 0, 1);
      // Up at once and down slowly, as a meter's needle goes.
      level = damp(level, now, now > level ? 40 : 7, dt);
      return level;
    },
  };
}

/**
 * Turns the power in three parts of a sound into what a toy can use. No sound
 * is needed to try it: give it numbers.
 */
export function createHearing(): Hearing {
  const [whole, low, middle, high] = [createBand(), createBand(), createBand(), createBand()];
  let level = 0;
  let bass = 0;
  let mid = 0;
  let treble = 0;
  let beat = false;
  /** What the low end has been doing lately, and what it did a moment ago. */
  let usual = 0;
  let last = 0;
  let since = APART;

  return {
    get level() {
      return level;
    },
    get bass() {
      return bass;
    },
    get mid() {
      return mid;
    },
    get treble() {
      return treble;
    },
    get beat() {
      return beat;
    },
    hear(bassPower, midPower, treblePower, dt) {
      // Loudness is heard by the size of the wave, which is the root of its power.
      const b = Math.sqrt(Math.max(0, bassPower));
      const m = Math.sqrt(Math.max(0, midPower));
      const t = Math.sqrt(Math.max(0, treblePower));
      level = whole.take(Math.sqrt(b * b + m * m + t * t), dt);
      bass = low.take(b, dt);
      mid = middle.take(m, dt);
      treble = high.take(t, dt);

      // A drum is mostly low, but a small speaker or a far microphone loses the lowest of it.
      const thump = b + 0.5 * m;
      since += dt;
      beat = thump > ROOM && thump > last && thump > usual * JUMP + ROOM && since >= APART;
      if (beat) since = 0;
      usual = damp(usual, thump, 2.5, dt);
      last = thump;
    },
  };
}

/**
 * The power between two frequencies in an analyser's spectrum, which is in
 * decibels below full loudness, `width` hertz to each entry.
 */
export function bandPower(spectrum: ArrayLike<number>, width: number, from: number, to: number) {
  const first = Math.max(1, Math.ceil(from / width));
  const last = Math.min(spectrum.length - 1, Math.floor(to / width));
  let power = 0;
  for (let k = first; k <= last; k++) {
    // Silence is minus infinity, and comes out as none.
    power += Math.pow(10, spectrum[k] / 10);
  }
  return Number.isFinite(power) ? power : 0;
}

/**
 * Start listening. The browser asks the user for the microphone the first time,
 * and the answer arrives later: watch `state`. Until it is `on`, and wherever
 * there is nothing to hear with, an ear hears silence, so a toy needs no other
 * case for it.
 */
export function listen(): Ear {
  const hearing = createHearing();
  let state: EarState = 'asking';
  let stopped = false;
  let stream: MediaStream | null = null;
  let context: AudioContext | null = null;
  let analyser: AnalyserNode | null = null;
  let spectrum: Float32Array<ArrayBuffer> | null = null;
  /** A resume() is in flight. Asking again would only queue another promise. */
  let waking = false;

  const release = (): void => {
    for (const track of stream?.getTracks() ?? []) track.stop();
    // Rejects only if it is closed already.
    void context?.close().catch(() => undefined);
    stream = null;
    context = null;
    analyser = null;
  };

  const media = typeof navigator === 'undefined' ? undefined : navigator.mediaDevices;
  // The Android app has no microphone permission, so its web view would refuse,
  // and the user would be told of a refusal they never made.
  if (typeof window !== 'undefined' && 'TrinketHost' in window) {
    state = 'unavailable';
  } else if (!media?.getUserMedia || typeof AudioContext === 'undefined') {
    state = 'none';
  } else {
    media
      // As it is: what a browser does to make a voice clearer takes the music out.
      .getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      })
      .then(
        (got) => {
          stream = got;
          if (stopped) {
            release();
            return;
          }
          try {
            // Not the context toys play through: that one stops when the sound is switched off.
            context = new AudioContext();
            analyser = context.createAnalyser();
            analyser.fftSize = 2048;
            // Every reading is its own: smoothed over several, a beat would be a slope.
            analyser.smoothingTimeConstant = 0;
            context.createMediaStreamSource(got).connect(analyser);
            spectrum = new Float32Array(analyser.frequencyBinCount);
            state = 'on';
          } catch {
            state = 'none';
            release();
            return;
          }
          // Unplugged, or taken back in the browser's own settings.
          got.getAudioTracks()[0]?.addEventListener('ended', () => {
            if (stopped) return;
            state = 'none';
            release();
          });
        },
        (error: unknown) => {
          const name = error instanceof Error ? error.name : '';
          state = name === 'NotAllowedError' || name === 'SecurityError' ? 'refused' : 'none';
        },
      );
  }

  return {
    get state() {
      return state;
    },
    get level() {
      return hearing.level;
    },
    get bass() {
      return hearing.bass;
    },
    get mid() {
      return hearing.mid;
    },
    get treble() {
      return hearing.treble;
    },
    get beat() {
      return hearing.beat;
    },
    read(dt) {
      if (!context || !analyser || !spectrum) {
        hearing.hear(0, 0, 0, dt);
        return;
      }
      if (context.state !== 'running') {
        // A browser may hold a context still until the page has been clicked.
        if (!waking) {
          waking = true;
          context
            .resume()
            .catch(() => undefined)
            .finally(() => {
              waking = false;
            });
        }
        hearing.hear(0, 0, 0, dt);
        return;
      }
      analyser.getFloatFrequencyData(spectrum);
      const width = context.sampleRate / analyser.fftSize;
      hearing.hear(
        bandPower(spectrum, width, LOW[0], LOW[1]),
        bandPower(spectrum, width, MIDDLE[0], MIDDLE[1]),
        bandPower(spectrum, width, HIGH[0], HIGH[1]),
        dt,
      );
    },
    stop() {
      stopped = true;
      if (state === 'on' || state === 'asking') state = 'none';
      release();
    },
  };
}
