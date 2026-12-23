import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createParamStore } from '../src/sdk/params';
import type { Control } from '../src/sdk/types';
import {
  forgetSettings,
  lastToy,
  recallSettings,
  rememberSettings,
  rememberToy,
} from '../src/shell/memory';
import lavaLamp from '../src/toys/lava-lamp';
import { runToy } from './toy-harness';

const controls: Control[] = [
  { id: 'speed', type: 'range', label: 'Speed', min: 0, max: 10, default: 4 },
  { id: 'loud', type: 'toggle', label: 'Loud', default: true },
  {
    id: 'mode',
    type: 'select',
    label: 'Mode',
    default: 'a',
    options: [
      { value: 'a', label: 'A' },
      { value: 'b', label: 'B' },
    ],
  },
  { id: 'ink', type: 'color', label: 'Ink', default: '#ff0000' },
  { id: 'bang', type: 'action', label: 'Bang' },
];
const KEY = 'trinket:settings:toy';

describe('what is remembered between launches', () => {
  let stored: Map<string, string>;

  beforeEach(() => {
    stored = new Map();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => stored.get(key) ?? null,
        setItem: (key: string, value: string) => stored.set(key, value),
        removeItem: (key: string) => stored.delete(key),
      },
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  const recalled = (): object => Object.fromEntries(recallSettings('toy', controls));

  it('brings back what was changed, each toy its own', () => {
    const params = createParamStore(controls);
    rememberSettings('toy', params);
    params.set('speed', 7);
    params.set('loud', false);
    params.set('mode', 'b');
    params.set('ink', '#00ff00');
    expect(recalled()).toEqual({ speed: 7, loud: false, mode: 'b', ink: '#00ff00' });
    expect(recallSettings('other', controls).size).toBe(0);
  });

  it('keeps nothing that is at its default, so Reset clears it', () => {
    const params = createParamStore(controls);
    rememberSettings('toy', params);
    params.set('speed', 7);
    params.set('mode', 'b');
    params.set('mode', 'a');
    expect(stored.get(KEY)).toBe('{"speed":7}');
    params.reset();
    expect(stored.has(KEY)).toBe(false);
  });

  it('leaves a control at its default when the stored value no longer fits it', () => {
    stored.set(
      KEY,
      JSON.stringify({ speed: '7', loud: 1, mode: 'gone', ink: 'red', bang: 1, renamed: 3 }),
    );
    expect(recalled()).toEqual({});
    stored.set(KEY, '{"speed": 99, "mode": "b", "constructor": 1}');
    expect(recalled()).toEqual({ speed: 10, mode: 'b' });
  });

  it('survives storage that is damaged, or not there at all', () => {
    for (const text of ['{', 'null', '7', '[]', '"x"']) {
      stored.set(KEY, text);
      expect(recalled()).toEqual({});
    }
    vi.stubGlobal('window', {
      get localStorage(): never {
        throw new Error('blocked');
      },
    });
    expect([lastToy(), recalled()]).toEqual(['', {}]);
    const params = createParamStore(controls);
    rememberSettings('toy', params);
    expect(() => {
      params.set('speed', 1);
      rememberToy('toy');
      forgetSettings('toy');
    }).not.toThrow();
  });

  it('remembers the last toy, and the shelf as none', () => {
    rememberToy('toy');
    expect(lastToy()).toBe('toy');
    rememberToy('');
    expect(lastToy()).toBe('');
  });
});

it('a toy starts with its settings in place', () => {
  const control = lavaLamp.controls!.find((each) => each.type === 'range')!;
  if (control.type !== 'range') throw new Error('unreachable');
  const { host } = runToy(lavaLamp, {}, undefined, new Map([[control.id, control.max]]));
  expect(host.params.get(control.id)).toBe(control.max);
  host.reset();
  expect(host.params.get(control.id)).toBe(control.default);
  vi.unstubAllGlobals();
});
