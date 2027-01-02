import { audio, audioOut, setVolume } from '@sdk';

/**
 * The slap of paint on a wall: noise through a filter that closes, over a
 * short low thud for the weight of it. Made afresh for each throw.
 */
export interface SplatSound {
  /** `size` and `vary` are 0 to 1. A `burst` is a balloon, which cracks first. */
  hit(size: number, vary: number, burst: boolean): void;
  /** A speck, flicked off a hand on the move. */
  speck(vary: number): void;
  /** Call every tick, with the volume control. */
  update(volume: number): void;
  dispose(): void;
}

export function createSplatSound(): SplatSound {
  let out: GainNode | null = null;
  let noise: AudioBuffer | null = null;
  let volume = 0;
  let last = -1;

  const ready = (): AudioContext | null => {
    const ac = audio();
    if (!ac || volume <= 0) return null;
    if (!out) {
      out = ac.createGain();
      out.gain.value = volume * volume;
      last = volume;
      out.connect(audioOut(ac));
      noise = ac.createBuffer(1, Math.floor(ac.sampleRate * 0.5), ac.sampleRate);
      const data = noise.getChannelData(0);
      // The same hiss every time, so that a throw sounds as it did the last time.
      let seed = 0x2f6e2b1;
      for (let i = 0; i < data.length; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
        data[i] = seed / 0x80000000;
      }
    }
    return ac;
  };

  /** A piece of the hiss, through `filter`, rising at once to `peak` and gone after `length`. */
  const hiss = (
    ac: AudioContext,
    filter: BiquadFilterNode,
    peak: number,
    length: number,
    from: number,
    rate: number,
  ): void => {
    if (!out || !noise) return;
    const now = ac.currentTime;
    const source = ac.createBufferSource();
    source.buffer = noise;
    source.playbackRate.value = rate;
    const gain = ac.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.001, now + length);
    source.connect(filter).connect(gain).connect(out);
    source.start(now, from);
    source.stop(now + length + 0.02);
  };

  return {
    hit(size, vary, burst) {
      const ac = ready();
      if (!ac || !out) return;
      const now = ac.currentTime;
      const wet = ac.createBiquadFilter();
      wet.type = 'lowpass';
      wet.Q.value = 1.1;
      wet.frequency.setValueAtTime(3900 - 2300 * size, now);
      wet.frequency.exponentialRampToValueAtTime(240, now + 0.08 + 0.17 * size);
      hiss(ac, wet, 0.22 + 0.5 * size, 0.1 + 0.24 * size, 0.1 * vary, 0.75 + 0.4 * vary);

      const thud = ac.createOscillator();
      thud.frequency.setValueAtTime(175 - 75 * size, now);
      thud.frequency.exponentialRampToValueAtTime(46, now + 0.11);
      const weight = ac.createGain();
      weight.gain.setValueAtTime(0.5 * size, now);
      weight.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      thud.connect(weight).connect(out);
      thud.start(now);
      thud.stop(now + 0.16);

      if (burst) {
        const crack = ac.createBiquadFilter();
        crack.type = 'bandpass';
        crack.frequency.value = 2100 + 500 * vary;
        crack.Q.value = 0.8;
        hiss(ac, crack, 0.6, 0.035, 0.2 + 0.1 * vary, 1.3);
      }
    },
    speck(vary) {
      const ac = ready();
      if (!ac) return;
      const tap = ac.createBiquadFilter();
      tap.type = 'bandpass';
      tap.frequency.value = 1500 + 1700 * vary;
      tap.Q.value = 1.6;
      hiss(ac, tap, 0.07, 0.03, 0.3 * vary, 1);
    },
    update(next) {
      volume = next;
      if (out) last = setVolume(out, volume, last);
    },
    dispose() {
      out?.disconnect();
      out = null;
      noise = null;
    },
  };
}
