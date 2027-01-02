import { vi } from 'vitest';

/**
 * A microphone and a Web Audio to hear it with, as much of them as the SDK's
 * `listen` touches. What it "hears" is whatever a test plays into it.
 * Call vi.unstubAllGlobals() after each test that uses this.
 */
export interface FakeMicrophone {
  /** Every request made for the microphone, as it was made. */
  readonly asked: unknown[];
  /** What was wired to what. */
  readonly connections: string[];
  /** Let the answer to a request, or to a resume, arrive. */
  answer(): Promise<void>;
  /** What is in the air from now on: decibels below full loudness, by hertz. */
  play(sound: Record<number, number>): void;
  /** Whether a track is still open. */
  live(): boolean;
  /** How many contexts have been closed, and how often one was asked to resume. */
  closed(): number;
  resumes(): number;
  /** The track ends, as when the microphone is pulled out. */
  unplug(): void;
}

const RATE = 48000;

export function fakeMicrophone(options: { refuse?: string; suspended?: boolean } = {}) {
  const asked: unknown[] = [];
  const connections: string[] = [];
  let sound: Record<number, number> = {};
  let open = 0;
  let closed = 0;
  let resumes = 0;
  let onEnded = (): void => {};

  const track = {
    stop: () => {
      open = 0;
    },
    addEventListener: (_type: string, handler: () => void) => (onEnded = handler),
  };
  vi.stubGlobal('navigator', {
    userActivation: { hasBeenActive: true },
    mediaDevices: {
      getUserMedia: (constraints: unknown) => {
        asked.push(constraints);
        if (options.refuse) {
          return Promise.reject(Object.assign(new Error('no'), { name: options.refuse }));
        }
        open = 1;
        return Promise.resolve({ getTracks: () => [track], getAudioTracks: () => [track] });
      },
    },
  });
  vi.stubGlobal(
    'AudioContext',
    class {
      state = options.suspended ? 'suspended' : 'running';
      sampleRate = RATE;
      resume = () => {
        resumes++;
        return Promise.resolve().then(() => {
          this.state = 'running';
        });
      };
      close = () => {
        closed++;
        this.state = 'closed';
        return Promise.resolve();
      };
      createAnalyser = () => {
        const analyser = {
          fftSize: 2048,
          smoothingTimeConstant: 0.8,
          get frequencyBinCount() {
            return analyser.fftSize / 2;
          },
          getFloatFrequencyData: (into: Float32Array) => {
            into.fill(-Infinity);
            for (const [hertz, decibels] of Object.entries(sound)) {
              into[Math.round(Number(hertz) / (RATE / analyser.fftSize))] = decibels;
            }
          },
        };
        return analyser;
      };
      createMediaStreamSource = () => ({
        connect: () => connections.push('source>analyser'),
      });
    },
  );

  const mic: FakeMicrophone = {
    asked,
    connections,
    // A promise's answer comes a turn or two after it settles.
    answer: async () => {
      for (let n = 0; n < 5; n++) await Promise.resolve();
    },
    play: (next) => {
      sound = next;
    },
    live: () => open === 1,
    closed: () => closed,
    resumes: () => resumes,
    unplug: () => {
      open = 0;
      onEnded();
    },
  };
  return mic;
}
