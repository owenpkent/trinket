import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** A Web Audio that plays nothing and counts what it was asked to. */
function fakeAudio() {
  const made = { ticks: 0, now: 1, suspended: 0, contexts: 0 };
  const param = () => ({
    value: 0,
    setValueAtTime: () => undefined,
    linearRampToValueAtTime: () => undefined,
    exponentialRampToValueAtTime: () => undefined,
  });
  const node = () => {
    return {
      gain: param(),
      frequency: param(),
      Q: param(),
      connect: (to: unknown) => to,
      start: () => undefined,
      stop: () => undefined,
    };
  };
  class FakeContext {
    state = 'running';
    sampleRate = 48_000;
    destination = {};
    constructor() {
      made.contexts++;
    }
    suspend(): Promise<void> {
      made.suspended++;
      return Promise.resolve();
    }
    get currentTime() {
      return made.now;
    }
    createGain = node;
    createOscillator = node;
    createBiquadFilter = node;
    createBufferSource = () => {
      made.ticks++;
      return node();
    };
    createBuffer = (_: number, length: number) => ({
      getChannelData: () => new Float32Array(length),
    });
  }
  vi.stubGlobal('AudioContext', FakeContext);
  vi.stubGlobal('navigator', { userActivation: { hasBeenActive: true } });
  return made;
}

describe('the click of a knob', () => {
  // The module keeps its volume and its nodes, so each case loads a fresh copy.
  beforeEach(() => vi.resetModules());
  afterEach(() => vi.unstubAllGlobals());

  it('makes no sound while the sound is off, and stops what is ringing', async () => {
    const made = fakeAudio();
    const { knobClick, setSound } = await import('../src/sdk');
    knobClick(true);
    expect(made.ticks).toBe(1);
    setSound(false);
    expect(made.suspended).toBe(1);
    made.now += 1;
    knobClick(true);
    expect(made.ticks).toBe(1);
    setSound(true);
    knobClick(true);
    expect(made.ticks).toBe(2);
  });

  it('makes nothing at all when it was left off', async () => {
    const made = fakeAudio();
    const { audio, knobClick, setSound } = await import('../src/sdk');
    setSound(false);
    knobClick(true);
    expect(audio()).toBeNull();
    expect(made.contexts).toBe(0);
  });

  it('does not run together into a buzz', async () => {
    const made = fakeAudio();
    const { knobClick } = await import('../src/sdk/knob-click');
    knobClick(true);
    knobClick(true);
    expect(made.ticks).toBe(1);
    made.now += 0.03;
    knobClick(false);
    expect(made.ticks).toBe(2);
  });

  it('remembers whether the sound was left on', async () => {
    const stored = new Map<string, string>();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => stored.get(key) ?? null,
        setItem: (key: string, value: string) => stored.set(key, value),
        removeItem: (key: string) => stored.delete(key),
      },
    });
    const { recallSound, rememberSound } = await import('../src/shell/memory');
    expect(recallSound()).toBe(true);
    rememberSound(false);
    expect(recallSound()).toBe(false);
    rememberSound(true);
    expect(recallSound()).toBe(true);
  });
});
