import { audio, audioOut } from './sound';

/** Soft: there to be felt more than heard. */
const LEVEL = 0.16;
let output: GainNode | null = null;
let noise: AudioBuffer | null = null;
let last = -1;

/** Seconds between two clicks at the least. Any closer and they are a buzz. */
const APART = 0.018;

/**
 * Click, for a knob that a hand has just turned to another position. Call it as
 * the position changes and never for a knob that moves by itself. Turning up
 * sounds a little higher than turning down, as the two sides of a detent do.
 *
 * It is one sound for every knob, the shell's dials and the ones toys draw
 * themselves, and the speaker in the bar switches it off with all the others. So
 * a toy that uses it needs no volume control for it.
 */
export function knobClick(up: boolean): void {
  const ac = audio();
  if (!ac) return;
  const at = ac.currentTime;
  if (last >= 0 && at - last < APART) return;
  last = at;
  if (!output || !noise) {
    noise = ac.createBuffer(1, Math.round(ac.sampleRate * 0.03), ac.sampleRate);
    const data = noise.getChannelData(0);
    // Any noise will do, so long as every click is the same knob.
    let seed = 7;
    for (let i = 0; i < data.length; i++) {
      seed = (seed * 16807) % 2147483647;
      data[i] = (seed / 2147483647) * 2 - 1;
    }
    output = ac.createGain();
    output.gain.value = LEVEL;
    output.connect(audioOut(ac));
  }
  const pitch = up ? 1.06 : 0.94;

  // The ball dropping into the notch: a very short, dry tick.
  const tick = ac.createBufferSource();
  tick.buffer = noise;
  const band = ac.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.value = 2600 * pitch;
  band.Q.value = 1.4;
  const strike = ac.createGain();
  strike.gain.setValueAtTime(0, at);
  strike.gain.linearRampToValueAtTime(0.9, at + 0.0006);
  strike.gain.exponentialRampToValueAtTime(0.0001, at + 0.012);
  tick.connect(band).connect(strike).connect(output);
  tick.start(at, 0, 0.02);

  // And the weight of the knob behind it, low and just as short.
  const body = ac.createOscillator();
  body.frequency.setValueAtTime(330 * pitch, at);
  body.frequency.exponentialRampToValueAtTime(170 * pitch, at + 0.025);
  const thud = ac.createGain();
  thud.gain.setValueAtTime(0, at);
  thud.gain.linearRampToValueAtTime(0.5, at + 0.001);
  thud.gain.exponentialRampToValueAtTime(0.0001, at + 0.03);
  body.connect(thud).connect(output);
  body.start(at);
  body.stop(at + 0.035);
}
