import { afterEach, describe, expect, it, vi } from 'vitest';
import { bandPower, createHearing, listen, type Hearing } from '../src/sdk/listen';
import { fakeMicrophone } from './fake-microphone';

const DT = 1 / 60;

/** Run a hearing for some seconds on powers that depend on the time, and count the beats. */
const hearFor = (
  hearing: Hearing,
  seconds: number,
  powers: (t: number) => [bass: number, mid: number, treble: number],
  from = 0,
): number => {
  let beats = 0;
  for (let n = 0; n < seconds * 60; n++) {
    hearing.hear(...powers(from + n * DT), DT);
    if (hearing.beat) beats++;
  }
  return beats;
};
/** A drum on every half second, 60ms long, over a steady middle. */
const drum = (t: number, loud = 1): [number, number, number] => [
  (t % 0.5 < 0.06 ? 0.04 : 0.0004) * loud,
  0.002 * loud,
  0.0005 * loud,
];

describe('hearing, from numbers', () => {
  it('hears nothing in silence, and nothing in the hum of a room', () => {
    for (const power of [0, 1e-6]) {
      const hearing = createHearing();
      expect(hearFor(hearing, 5, () => [power, power, power])).toBe(0);
      expect(hearing.level + hearing.bass + hearing.mid + hearing.treble).toBe(0);
    }
  });

  it('finds every beat of a drum, and no more', () => {
    const hearing = createHearing();
    // Twenty in ten seconds, at 120 to the minute.
    expect(hearFor(hearing, 10, (t) => drum(t))).toBe(20);
  });

  it('finds them as well in quiet music as in loud', () => {
    for (const loud of [0.1, 1, 20]) {
      const hearing = createHearing();
      expect(hearFor(hearing, 10, (t) => drum(t, loud))).toBe(20);
      expect(hearing.mid).toBeGreaterThan(0.6);
    }
  });

  it('takes one held note for one beat, as it starts', () => {
    const hearing = createHearing();
    expect(hearFor(hearing, 5, () => [0.02, 0.02, 0.02])).toBe(1);
    expect(hearing.level).toBeGreaterThan(0.95);
  });

  it('never counts beats faster than there could be any', () => {
    const hearing = createHearing();
    // A burst every twentieth of a second: a roll, or a fault.
    const beats = hearFor(hearing, 10, (t) => [t % 0.05 < 0.017 ? 0.05 : 0.0001, 0, 0]);
    expect(beats).toBeLessThanOrEqual(50);
  });

  it('follows each part of the sound for itself', () => {
    const hearing = createHearing();
    hearFor(hearing, 2, () => [0.02, 0, 0]);
    expect(hearing.bass).toBeGreaterThan(0.9);
    expect(hearing.mid + hearing.treble).toBe(0);
    hearFor(hearing, 2, () => [0, 0, 0.0004]);
    expect(hearing.treble).toBeGreaterThan(0.9);
    expect(hearing.bass).toBeLessThan(0.01);
  });

  it('forgets a loud passage, so that what follows is not lost under it', () => {
    const hearing = createHearing();
    hearFor(hearing, 3, () => [0.5, 0.5, 0.5]);
    const soft: [number, number, number] = [0.002, 0.002, 0.002];
    hearFor(hearing, 1, () => soft);
    const after = hearing.level;
    expect(after).toBeLessThan(0.2);
    hearFor(hearing, 30, () => soft);
    expect(hearing.level).toBeGreaterThan(0.9);
  });

  it('rises at once and falls slowly, and stays between 0 and 1', () => {
    const hearing = createHearing();
    hearFor(hearing, 0.1, () => [0.02, 0.02, 0.02]);
    expect(hearing.level).toBeGreaterThan(0.9);
    hearFor(hearing, 0.1, () => [0, 0, 0]);
    expect(hearing.level).toBeGreaterThan(0.3);
    hearFor(hearing, 2, () => [0, 0, 0]);
    expect(hearing.level).toBeLessThan(0.01);
    hearFor(hearing, 1, () => [1e9, -5, Number.MAX_VALUE]);
    for (const part of [hearing.level, hearing.bass, hearing.mid, hearing.treble]) {
      expect(part).toBeGreaterThanOrEqual(0);
      expect(part).toBeLessThanOrEqual(1);
    }
  });
});

describe('the power in part of a spectrum', () => {
  it('is that of the entries between two frequencies, and none for silence', () => {
    // 100Hz to an entry: one at 300Hz at full loudness, one at 1000Hz a tenth of it.
    const spectrum = new Float32Array(64).fill(-Infinity);
    spectrum[3] = 0;
    spectrum[10] = -10;
    expect(bandPower(spectrum, 100, 200, 400)).toBeCloseTo(1, 6);
    expect(bandPower(spectrum, 100, 900, 1100)).toBeCloseTo(0.1, 6);
    expect(bandPower(spectrum, 100, 0, 6400)).toBeCloseTo(1.1, 6);
    expect(bandPower(spectrum, 100, 2000, 6000)).toBe(0);
    // The first entry is what does not move at all, and is no sound.
    spectrum[0] = 0;
    expect(bandPower(spectrum, 100, 0, 150)).toBe(0);
    expect(bandPower(spectrum, 100, 5000, 99999)).toBe(0);
    expect(bandPower(new Float32Array(0), 100, 0, 1000)).toBe(0);
  });
});

describe('an ear', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('hears silence where there is nothing to hear with, and says so', () => {
    vi.stubGlobal('navigator', {});
    const ear = listen();
    expect(ear.state).toBe('none');
    ear.read(DT);
    expect(ear.level).toBe(0);
    expect(ear.beat).toBe(false);
    ear.stop();
  });

  it('asks for nothing in the Android app, and says it is unavailable', () => {
    const mic = fakeMicrophone();
    vi.stubGlobal('window', { TrinketHost: {} });
    const ear = listen();
    expect(ear.state).toBe('unavailable');
    expect(mic.asked).toEqual([]);
    ear.stop();
  });

  it('asks, then hears what the microphone does', async () => {
    const mic = fakeMicrophone();
    const ear = listen();
    expect(ear.state).toBe('asking');
    ear.read(DT);
    expect(ear.level).toBe(0);
    await mic.answer();
    expect(ear.state).toBe('on');
    // As it comes: a browser's voice filters would take the music out.
    expect(mic.asked).toEqual([
      { audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } },
    ]);
    // It is measured, and goes nowhere else.
    expect(mic.connections).toEqual(['source>analyser']);

    let beats = 0;
    for (let n = 0; n < 60 * 4; n++) {
      // A drum at 100Hz twice a second, over a little hiss.
      mic.play(n % 30 < 4 ? { 100: -12, 5000: -30 } : { 100: -60, 5000: -30 });
      ear.read(DT);
      if (ear.beat) beats++;
    }
    expect(beats).toBe(8);
    expect(ear.treble).toBeGreaterThan(0.5);
  });

  it('lets go of the microphone when it is stopped, and only then', async () => {
    const mic = fakeMicrophone();
    const ear = listen();
    await mic.answer();
    expect(mic.live()).toBe(true);
    ear.stop();
    expect(mic.live()).toBe(false);
    expect(mic.closed()).toBe(1);
    expect(ear.state).toBe('none');
    ear.read(DT);
    expect(ear.level).toBe(0);
  });

  it('lets go of one that was granted after it had been stopped', async () => {
    const mic = fakeMicrophone();
    const ear = listen();
    ear.stop();
    await mic.answer();
    expect(mic.live()).toBe(false);
    expect(ear.state).toBe('none');
  });

  it('tells a refusal from having no microphone', async () => {
    for (const [name, state] of [
      ['NotAllowedError', 'refused'],
      ['SecurityError', 'refused'],
      ['NotFoundError', 'none'],
      ['NotReadableError', 'none'],
    ]) {
      const mic = fakeMicrophone({ refuse: name });
      const ear = listen();
      await mic.answer();
      expect(ear.state).toBe(state);
      ear.read(DT);
      expect(ear.level).toBe(0);
      vi.unstubAllGlobals();
    }
  });

  it('waits for a context the browser is holding still, and asks for it once at a time', async () => {
    const mic = fakeMicrophone({ suspended: true });
    const ear = listen();
    await mic.answer();
    mic.play({ 100: -6 });
    for (let n = 0; n < 5; n++) ear.read(DT);
    expect(ear.level).toBe(0);
    expect(mic.resumes()).toBe(1);
    await mic.answer();
    for (let n = 0; n < 5; n++) ear.read(DT);
    expect(ear.level).toBeGreaterThan(0.5);
  });

  it('goes deaf, and lets go, when the microphone is taken away', async () => {
    const mic = fakeMicrophone();
    const ear = listen();
    await mic.answer();
    mic.unplug();
    expect(ear.state).toBe('none');
    expect(mic.closed()).toBe(1);
    ear.read(DT);
    expect(ear.level).toBe(0);
  });
});
