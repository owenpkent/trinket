import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** A Web Audio that plays nothing and keeps note of what is joined to what. */
function fakeAudio(state: 'running' | 'suspended' = 'running') {
  const made = {
    contexts: [] as FakeContext[],
    /** Every join there is now, as "from>to". */
    joins: new Set<string>(),
    trackStops: 0,
    hums: [] as { started: boolean; stopped: boolean; offset: { value: number } }[],
    /** Resolves the resume() that is waiting, as a browser does once it can play. */
    wake: (): void => {},
  };
  let names = 0;
  const node = (name: string) => ({
    name,
    gain: { value: 1 },
    connect(to: { name: string }) {
      made.joins.add(`${name}>${to.name}`);
      return to;
    },
    disconnect(from?: { name: string }) {
      for (const join of [...made.joins]) {
        if (join.startsWith(`${name}>`) && (!from || join === `${name}>${from.name}`))
          made.joins.delete(join);
      }
    },
  });
  class FakeContext {
    state: string = state;
    suspends = 0;
    resumes = 0;
    destination = { name: 'speakers' };
    constructor() {
      made.contexts.push(this);
    }
    suspend(): Promise<void> {
      this.suspends++;
      this.state = 'suspended';
      return Promise.resolve();
    }
    resume(): Promise<void> {
      this.resumes++;
      return new Promise((done) => {
        made.wake = () => {
          this.state = 'running';
          done();
        };
      });
    }
    createGain = () => node(`gain${names++}`);
    createConstantSource = () => {
      const hum = {
        ...node('hum'),
        offset: { value: 1 },
        started: false,
        stopped: false,
        start: () => (hum.started = true),
        stop: () => (hum.stopped = true),
      };
      made.hums.push(hum);
      return hum;
    };
    createMediaStreamDestination = () => ({
      ...node('sink'),
      stream: { getAudioTracks: () => [{ kind: 'audio', stop: () => made.trackStops++ }] },
    });
  }
  vi.stubGlobal('AudioContext', FakeContext);
  vi.stubGlobal('navigator', { userActivation: { hasBeenActive: true } });
  return made;
}

describe('the sound for a video', () => {
  // The module keeps the one context and the switch, so each case loads a fresh copy.
  beforeEach(() => vi.resetModules());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  const load = () => import('../src/sdk/sound');

  it('is not to be had where there is no Web Audio', async () => {
    const { tapSound } = await load();
    expect(await tapSound()).toBeNull();
  });

  it('is not to be had before the page may play', async () => {
    const made = fakeAudio();
    vi.stubGlobal('navigator', { userActivation: { hasBeenActive: false } });
    const { tapSound } = await load();
    expect(await tapSound()).toBeNull();
    expect(made.contexts).toHaveLength(0);
  });

  it('sends a toy to the speakers and to the video by the same way', async () => {
    const made = fakeAudio();
    const { audio, audioOut, tapSound } = await load();
    const ac = audio()!;
    const out = audioOut(ac);
    // One way out for every toy, however many ask.
    expect(audioOut(ac)).toBe(out);
    expect([...made.joins]).toEqual(['gain0>speakers']);

    const tap = await tapSound();
    expect(tap?.track).toMatchObject({ kind: 'audio' });
    expect(made.joins).toContain('gain0>sink');
    // Silence that never ends goes in beside it, or Chrome stops feeding the video.
    expect(made.joins).toContain('hum>sink');
    expect(made.hums[0]).toMatchObject({ started: true, stopped: false, offset: { value: 0 } });

    tap!.close();
    tap!.close();
    expect([...made.joins]).toEqual(['gain0>speakers']);
    expect(made.hums[0]!.stopped).toBe(true);
    expect(made.trackStops).toBe(1);
  });

  it('starts the sound for a video that is the first to want any', async () => {
    const made = fakeAudio('suspended');
    const { tapSound } = await load();
    let tap: unknown = 'waiting';
    const asked = tapSound().then((got) => (tap = got));
    await Promise.resolve();
    // Not before it is flowing: what came before would set the rest too early.
    expect(tap).toBe('waiting');
    expect(made.contexts[0]!.resumes).toBe(1);
    made.wake();
    await asked;
    expect(tap).toMatchObject({ track: { kind: 'audio' } });
  });

  it('goes without sound when the browser will not start any, and plays none until the video is done', async () => {
    vi.useFakeTimers();
    const made = fakeAudio('suspended');
    const { audio, tapSound } = await load();
    const asked = tapSound();
    await vi.advanceTimersByTimeAsync(1000);
    const tap = (await asked)!;
    expect(tap.track).toBeNull();
    // And nothing is left listening.
    expect([...made.joins]).toEqual(['gain0>speakers']);
    expect(made.trackStops).toBe(1);
    const ac = made.contexts[0]!;
    expect(ac.suspends).toBeGreaterThan(0);

    // The speakers start after all. A toy heard now would be heard over a
    // video that cannot hear it, so it is told there is no sound.
    made.wake();
    await Promise.resolve();
    expect(ac.state).toBe('running');
    expect(audio()).toBeNull();

    tap.close();
    tap.close();
    expect(audio()).toBe(ac);
  });

  it('keeps the clock going under a video while the sound is off, in silence', async () => {
    const made = fakeAudio();
    const { audio, audioOut, setSound, tapSound } = await load();
    const out = audioOut(audio()!) as unknown as { gain: { value: number } };
    const tap = await tapSound();

    setSound(false);
    const ac = made.contexts[0]!;
    expect(ac.suspends).toBe(0);
    expect(out.gain.value).toBe(0);
    // A toy is still told there is nothing to play on.
    expect(audio()).toBeNull();

    setSound(true);
    expect(out.gain.value).toBe(1);
    expect(ac.suspends).toBe(0);

    // Off again, and it stops for good once the video has gone.
    setSound(false);
    tap!.close();
    expect(ac.suspends).toBe(1);
  });

  it('wakes a context that was switched off, for the video, and puts it back after', async () => {
    const made = fakeAudio();
    const { audio, setSound, tapSound } = await load();
    audio();
    setSound(false);
    const ac = made.contexts[0]!;
    expect(ac.suspends).toBe(1);

    const asked = tapSound();
    await Promise.resolve();
    made.wake();
    const tap = await asked;
    expect(ac.state).toBe('running');
    expect(audio()).toBeNull();
    tap!.close();
    expect(ac.suspends).toBe(2);
  });

  it('stops the context at once when the sound goes off with no video listening', async () => {
    const made = fakeAudio();
    const { audio, audioOut, setSound } = await load();
    const out = audioOut(audio()!) as unknown as { gain: { value: number } };
    setSound(false);
    expect(made.contexts[0]!.suspends).toBe(1);
    expect(out.gain.value).toBe(0);
  });
});

describe('what toys connect to', () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const sources = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) return sources(file);
      return entry.name.endsWith('.ts') ? [file] : [];
    });

  it('is audioOut and never the speakers themselves, which a video cannot hear', () => {
    const files = [
      ...sources(path.join(root, 'src/toys')),
      path.join(root, 'src/sdk/knob-click.ts'),
    ];
    const straight = files.filter((file) => /\.destination\b/.test(readFileSync(file, 'utf8')));
    expect(straight.map((file) => path.relative(root, file))).toEqual([]);
  });
});
