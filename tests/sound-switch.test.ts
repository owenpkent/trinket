import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** The speaker button, as much of it as the shell touches. */
function fakeButton() {
  const attributes = new Map<string, string>();
  let onClick = (): void => {};
  return {
    attributes,
    setAttribute: (name: string, value: string) => attributes.set(name, value),
    addEventListener: (_type: string, handler: () => void) => (onClick = handler),
    click: () => onClick(),
  };
}

/** A shell just launched, with this behind localStorage and a Web Audio that can play. */
async function launch(localStorage: object) {
  vi.stubGlobal('window', { localStorage });
  vi.stubGlobal('document', { createElement: fakeButton });
  vi.stubGlobal(
    'AudioContext',
    class {
      state = 'running';
      suspend = () => Promise.resolve();
    },
  );
  vi.stubGlobal('navigator', { userActivation: { hasBeenActive: true } });
  const { audio } = await import('../src/sdk');
  const { renderSoundButton, startSound } = await import('../src/shell/sound-switch');
  startSound();
  // Each toy opened gets a bar of its own, and so a speaker of its own.
  const speaker = () => renderSoundButton() as unknown as ReturnType<typeof fakeButton>;
  return { audio, speaker };
}

describe('the speaker in the next toy', () => {
  // The switch is one value for the session, so each case loads a fresh copy.
  beforeEach(() => vi.resetModules());
  afterEach(() => vi.unstubAllGlobals());

  it('shows the live state when storage refused to keep it', async () => {
    const refuse = (): never => {
      throw new Error('storage is off');
    };
    const { audio, speaker } = await launch({
      getItem: refuse,
      setItem: refuse,
      removeItem: refuse,
    });
    speaker().click();
    const next = speaker();
    expect(next.attributes.get('aria-pressed')).toBe('false');
    expect(audio()).toBeNull();
    next.click();
    expect(next.attributes.get('aria-pressed')).toBe('true');
    expect(audio()).not.toBeNull();
  });

  it('shows the live state when another tab has stored a different one', async () => {
    const stored = new Map<string, string>();
    const { audio, speaker } = await launch({
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
      removeItem: (key: string) => stored.delete(key),
    });
    stored.set('trinket:sound', 'off');
    expect(speaker().attributes.get('aria-pressed')).toBe('true');
    expect(audio()).not.toBeNull();
  });
});
