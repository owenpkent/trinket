import { audio, audioOut, clamp, setVolume, type Rng } from '@sdk';

/** Impact, in corridors per second, that knocks at full volume. */
const CLACK_FULL = 5;
/** Total rolling speed, in corridors per second, at which the rumble stops growing. */
const ROLL_FULL = 14;

export interface BoardSound {
  /** Call every tick: follows the volume, and the rumble follows the speed. */
  tick(volume: number, speed: number): void;
  /** One knock on wood, or one glassy tick of marble on marble. */
  clack(marble: boolean, strength: number, delay: number, volume: number): void;
  dispose(): void;
}

export function createBoardSound(rng: Rng): BoardSound {
  let noise: AudioBuffer | null = null;
  let master: GainNode | null = null;
  let filter: BiquadFilterNode | null = null;
  let level: GainNode | null = null;
  let source: AudioBufferSourceNode | null = null;
  /** The volume the output gain was last set to, 0 to 1. */
  let heard = 0;

  const open = (ac: AudioContext, volume: number): GainNode => {
    if (master) return master;
    noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = rng.range(-1, 1);
    master = ac.createGain();
    master.gain.value = volume * volume;
    master.connect(audioOut(ac));
    heard = volume;

    // The rumble is one loop that always plays, silent until something rolls.
    source = ac.createBufferSource();
    source.buffer = noise;
    source.loop = true;
    filter = ac.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 150;
    level = ac.createGain();
    level.gain.value = 0;
    source.connect(filter).connect(level).connect(master);
    source.start();
    return master;
  };

  /** A sine that starts at once and dies away. */
  const partial = (
    ac: AudioContext,
    out: GainNode,
    at: number,
    hz: number,
    peak: number,
    decay: number,
  ): void => {
    const tone = ac.createOscillator();
    tone.frequency.value = hz * rng.range(0.97, 1.03);
    const envelope = ac.createGain();
    envelope.gain.setValueAtTime(0, at);
    envelope.gain.linearRampToValueAtTime(peak, at + 0.001);
    envelope.gain.exponentialRampToValueAtTime(0.0001, at + decay);
    tone.connect(envelope).connect(out);
    tone.start(at);
    tone.stop(at + decay + 0.01);
  };

  return {
    tick(volume, speed) {
      if (master) heard = setVolume(master, volume, heard);
      const ac = audio();
      if (!ac) {
        if (level) level.gain.setTargetAtTime(0, level.context.currentTime, 0.03);
        return;
      }
      if (!master && (volume <= 0 || speed <= 0)) return;
      open(ac, volume);
      if (!level || !filter) return;
      const share = clamp(speed / ROLL_FULL, 0, 1);
      const now = ac.currentTime;
      level.gain.cancelScheduledValues(now);
      level.gain.setTargetAtTime(volume > 0 ? 0.22 * share ** 0.8 : 0, now, 0.05);
      // The ticks stop while the window is hidden, and the loop would roar on.
      // So every tick also books the silence that follows if no other comes.
      level.gain.setTargetAtTime(0, now + 0.25, 0.05);
      filter.frequency.setTargetAtTime(140 + 760 * share, now, 0.08);
    },

    clack(marble, strength, delay, volume) {
      if (volume <= 0) return;
      const ac = audio();
      if (!ac) return;
      const out = open(ac, volume);
      if (!noise) return;
      const at = ac.currentTime + delay;
      const loud = Math.min(1, strength / CLACK_FULL) ** 1.3;

      const burst = ac.createBufferSource();
      burst.buffer = noise;
      const band = ac.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.value = (marble ? 5200 : 900) * rng.range(0.92, 1.08);
      band.Q.value = marble ? 2 : 1.4;
      const strike = ac.createGain();
      strike.gain.setValueAtTime(0, at);
      strike.gain.linearRampToValueAtTime((marble ? 0.55 : 0.9) * loud, at + 0.0008);
      strike.gain.exponentialRampToValueAtTime(0.0001, at + (marble ? 0.008 : 0.028));
      burst.connect(band).connect(strike).connect(out);
      burst.start(at, rng.range(0, 0.8), 0.05);

      if (marble) {
        partial(ac, out, at, 2900, 0.22 * loud, 0.045);
        partial(ac, out, at, 4650, 0.13 * loud, 0.03);
      } else {
        partial(ac, out, at, 320, 0.45 * loud, 0.055);
      }
    },

    dispose() {
      source?.stop();
      // The context is shared, so leave it running; only unplug this toy.
      master?.disconnect();
    },
  };
}
