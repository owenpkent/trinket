import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createParamStore } from '../src/sdk/params';
import type { Control } from '../src/sdk/types';
import {
  forgetSettings,
  forgetToy,
  lastToy,
  recallPanel,
  recallSettings,
  rememberPanel,
  rememberSettings,
  trackToy,
} from '../src/shell/memory';
import { panelForRoom, roomOf } from '../src/shell/panel';
import { marksOf, nudged, nudgeOf, placeOf, snapToStep, springBack } from '../src/shell/range';
import ferrofluid from '../src/toys/ferrofluid';
import lavaLamp from '../src/toys/lava-lamp';
import liquidLight from '../src/toys/liquid-light';
import ripplePool from '../src/toys/ripple-pool';
import { runToy } from './toy-harness';

/** Toys with ranges of many steps. */
const allRanges = [ferrofluid, lavaLamp, liquidLight, ripplePool];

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
const KEY = 'trinket:settings:toy:';

describe('what is remembered between launches', () => {
  let stored: Map<string, string>;

  /** trackToy in a tab of its own: every tab shares the storage, not the events. */
  const tab = () => {
    const events = new Map<string, () => void>();
    const page = {
      hidden: false,
      addEventListener: (type: string, listener: () => void) => events.set(type, listener),
    };
    vi.stubGlobal('document', page);
    Object.assign(window, { addEventListener: page.addEventListener });
    const nowOpen = trackToy();
    /** Do something in this tab, as the page that `document` means. */
    const here = (run: () => void): void => {
      vi.stubGlobal('document', page);
      run();
    };
    return Object.assign((toyId: string) => here(() => nowOpen(toyId)), {
      hide: () => here(() => ((page.hidden = true), events.get('visibilitychange')!())),
      show: () => here(() => ((page.hidden = false), events.get('visibilitychange')!())),
      focus: () => here(() => events.get('focus')!()),
    });
  };

  it('keeps the panel style of each toy apart, and through a Reset', () => {
    expect(recallPanel('toy', 'dials')).toBe('dials');
    rememberPanel('toy', 'bar');
    expect(recallPanel('toy', 'dials')).toBe('bar');
    expect(recallPanel('other', 'column')).toBe('column');
    forgetSettings('toy');
    expect(recallPanel('toy', 'dials')).toBe('bar');
    // A pick is kept even when it is the toy's own, and rubbish counts as nothing.
    rememberPanel('toy', 'dials');
    expect(stored.get('trinket:panel:toy')).toBe('dials');
    expect(recallPanel('toy', 'column')).toBe('dials');
    stored.set('trinket:panel:toy', 'sideways');
    expect(recallPanel('toy', 'column')).toBe('column');
  });

  it('starts a toy with a panel there is room for', () => {
    const starts = (own: 'column' | 'bar' | 'dials', width: number, height: number) =>
      panelForRoom(own, roomOf(width, height));
    // A window with room: the toy's own.
    expect(starts('column', 1100, 720)).toBe('column');
    expect(starts('dials', 1100, 720)).toBe('dials');
    expect(starts('column', 600, 700)).toBe('column');
    // A phone held upright has no width for a column, and a dock is fine as it is.
    expect(starts('column', 390, 844)).toBe('bar');
    expect(starts('dials', 390, 844)).toBe('dials');
    // On its side it has no height for a dock.
    expect(starts('bar', 844, 390)).toBe('column');
    expect(starts('dials', 932, 430)).toBe('column');
    // The smallest window is both, and a dock at least leaves the toy its width.
    expect(starts('column', 420, 320)).toBe('bar');
  });

  it('keeps a picked panel for the way up it was picked in', () => {
    const upright = roomOf(390, 844);
    const sideways = roomOf(844, 390);
    const wide = roomOf(1100, 720);
    // Dials, then back to the bar that an upright phone starts with. That is
    // a pick like any other, and it is kept.
    rememberPanel('toy', 'dials', upright);
    rememberPanel('toy', 'bar', upright);
    expect(recallPanel('toy', 'dials', upright)).toBe('bar');
    // Turned over, nothing has been picked, so it has what there is room for.
    expect(recallPanel('toy', panelForRoom('column', sideways), sideways)).toBe('column');
    // A pick made there leaves the upright one alone, and both leave a wide
    // window as it was, under the key it always had.
    rememberPanel('toy', 'dials', sideways);
    expect(recallPanel('toy', 'column', upright)).toBe('bar');
    expect(recallPanel('toy', 'column', sideways)).toBe('dials');
    expect(recallPanel('toy', 'column', wide)).toBe('column');
    expect([...stored.keys()].sort()).toEqual([
      'trinket:panel:toy:sideways',
      'trinket:panel:toy:upright',
    ]);
    rememberPanel('toy', 'bar', wide);
    expect(stored.get('trinket:panel:toy')).toBe('bar');
  });

  beforeEach(() => {
    stored = new Map();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => stored.get(key) ?? null,
        setItem: (key: string, value: string) => stored.set(key, value),
        removeItem: (key: string) => stored.delete(key),
        key: (index: number) => [...stored.keys()][index] ?? null,
        get length() {
          return stored.size;
        },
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
    expect([...stored]).toEqual([[`${KEY}speed`, '7']]);
    params.reset();
    expect(stored.size).toBe(0);
  });

  // A sprung range is wherever it is being held. Brought back from storage it
  // would be held over by nobody, with nothing to let it go.
  it('neither keeps a sprung range nor brings one back', () => {
    const lever: Control[] = [
      { id: 'push', type: 'range', label: 'Push', min: -10, max: 10, default: 0, springs: true },
    ];
    const params = createParamStore(lever);
    rememberSettings('toy', params);
    params.set('push', 7);
    expect(stored.size).toBe(0);
    stored.set(`${KEY}push`, '7');
    expect(recallSettings('toy', lever).size).toBe(0);
  });

  it('keeps what two tabs of one toy each changed', () => {
    const [one, other] = [createParamStore(controls), createParamStore(controls)];
    rememberSettings('toy', one);
    rememberSettings('toy', other);
    one.set('loud', false);
    other.set('mode', 'b');
    expect(recalled()).toEqual({ loud: false, mode: 'b' });
  });

  it('forgets everything a toy stored, with no help from its controls', () => {
    stored.set(`${KEY}speed`, '4');
    stored.set(`${KEY}removed`, '1');
    stored.set('trinket:settings:toy-two:speed', '7');
    stored.set('trinket:last-toy', 'toy');
    forgetSettings('toy');
    expect([...stored.keys()]).toEqual(['trinket:settings:toy-two:speed', 'trinket:last-toy']);
  });

  it('brings a range back to a value its slider can show', () => {
    const range = (saved: unknown, min: number, max: number, step?: number): unknown => {
      stored.set(`${KEY}r`, JSON.stringify(saved));
      const control: Control = { id: 'r', type: 'range', label: 'R', min, max, step, default: min };
      return recallSettings('toy', [control]).get('r');
    };
    // Counted from min, as the browser does.
    expect(range(9, 8, 48, 4)).toBe(8);
    expect(range(11, 8, 48, 4)).toBe(12);
    expect(range(2, 1, 9, 2)).toBe(3);
    // Never past the last step that fits under max.
    expect(range(10, 0, 10, 4)).toBe(8);
    expect(range(99, 0, 10, 4)).toBe(8);
    // Every value the slider can produce comes back as exactly itself.
    for (let i = 0; i <= 60; i++) {
      const value = Number((i * 0.05).toFixed(2));
      expect(range(value, 0, 3, 0.05)).toBe(value);
    }
    expect(range(0.985, 0.95, 0.999, 0.001)).toBe(0.985);
    expect(range(0.07, 0, 1)).toBe(0.07);
  });

  it('leaves a control at its default when the stored value no longer fits it', () => {
    const store = (values: object): void => {
      for (const [id, value] of Object.entries(values)) {
        stored.set(KEY + id, JSON.stringify(value));
      }
    };
    store({ speed: '7', loud: 1, mode: 'gone', ink: 'red', bang: 1, renamed: 3 });
    expect(recalled()).toEqual({});
    store({ speed: 99, mode: 'b' });
    expect(recalled()).toEqual({ speed: 10, mode: 'b' });
  });

  it('survives storage that is damaged, or not there at all', () => {
    for (const text of ['{', 'null', '{}', '[]', '"x"', '']) {
      stored.set(`${KEY}speed`, text);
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
      tab()('toy');
      forgetToy('toy');
      forgetSettings('toy');
    }).not.toThrow();
  });

  it('remembers the last toy, and the shelf as none', () => {
    const nowOpen = tab();
    nowOpen('toy');
    expect(lastToy()).toBe('toy');
    nowOpen('');
    expect(lastToy()).toBe('');
  });

  it('remembers the tab last looked at, not the one last loaded', () => {
    const [first, second] = [tab(), tab()];
    first('toy');
    first.hide();
    second('other');
    expect(lastToy()).toBe('other');
    first.show();
    expect(lastToy()).toBe('toy');
    // Two windows side by side: neither is ever hidden.
    second.focus();
    expect(lastToy()).toBe('other');
    // The shelf counts as much as a toy.
    first('');
    second.focus();
    first.focus();
    expect(lastToy()).toBe('');
  });

  it('does not count a tab opened in the background until it is looked at', () => {
    const [first, behind] = [tab(), tab()];
    first('toy');
    behind.hide();
    behind('other');
    expect(lastToy()).toBe('toy');
    behind.show();
    expect(lastToy()).toBe('other');
  });

  it('forgets a toy that broke, even from the background, and only that one', () => {
    const nowOpen = tab();
    nowOpen('toy');
    forgetToy('other');
    expect(lastToy()).toBe('toy');
    forgetToy('toy');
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

describe('a sprung range on its way back', () => {
  const lever = {
    id: 'r',
    type: 'range',
    label: 'R',
    min: -48,
    max: 48,
    step: 1,
    default: 0,
  } as const;

  it('starts where it was let go and ends on its default', () => {
    expect(springBack(lever, 36, 0)).toBe(36);
    expect(springBack(lever, 36, 1)).toBe(0);
    expect(springBack(lever, -36, 1)).toBe(0);
    // Late, or with a clock that ran backwards: still inside the trip.
    expect(springBack(lever, 36, 1.7)).toBe(0);
    expect(springBack(lever, 36, -0.2)).toBe(36);
  });

  it('only ever gets nearer, and is always on a step', () => {
    for (const from of [48, 36, 5, -1, -48]) {
      let previous = Math.abs(from);
      for (let share = 0; share <= 1.0001; share += 0.05) {
        const value = springBack(lever, from, share);
        expect(Number.isInteger(value)).toBe(true);
        expect(Math.abs(value)).toBeLessThanOrEqual(previous);
        expect(Math.sign(value) * Math.sign(from)).toBeGreaterThanOrEqual(0);
        previous = Math.abs(value);
      }
    }
  });

  it('goes back to a default that is not the middle', () => {
    const off = { ...lever, min: 0, max: 10, default: 3 };
    expect(springBack(off, 10, 1)).toBe(3);
    expect(springBack(off, 0, 1)).toBe(3);
    expect(springBack(off, 10, 0.5)).toBeGreaterThan(3);
  });
});

describe('what a dial snaps to', () => {
  const range = (min: number, max: number, step: number, home: number) =>
    ({ id: 'r', type: 'range', label: 'R', min, max, step, default: home }) as const;
  const few = range(3, 7, 1, 5);
  const many = range(0, 100, 1, 42);

  it('is every position where there are few', () => {
    expect(marksOf(few)).toEqual([3, 4, 5, 6, 7]);
    // Things that are counted one by one keep every one, up to sixteen.
    expect(marksOf(range(3, 16, 1, 8))).toHaveLength(14);
  });

  it('is about ten where there are many, with both ends and the default', () => {
    expect(marksOf(many)).toEqual([0, 12, 22, 32, 42, 52, 62, 72, 82, 92, 100]);
    // Nothing crowds an end.
    expect(marksOf(range(0, 1, 0.05, 0.15))).toEqual([
      0, 0.15, 0.25, 0.35, 0.45, 0.55, 0.65, 0.75, 0.85, 1,
    ]);
    for (const { controls = [] } of allRanges) {
      for (const control of controls) {
        if (control.type !== 'range') continue;
        const each = marksOf(control);
        expect(each.length, control.id).toBeLessThanOrEqual(16);
        expect(each, control.id).toContain(snapToStep(control, control.default));
      }
    }
  });

  it('moves a click to the next mark, also from between two', () => {
    expect(nudged(many, 42, 1)).toBe(52);
    expect(nudged(many, 44, 1)).toBe(52);
    expect(nudged(many, 44, -1)).toBe(42);
    expect(nudged(few, 7, 1)).toBe(7);
    expect(nudged(few, 3, -1)).toBe(3);
  });

  it('leaves minus and plus finer: a twentieth, in whole steps, and at least one', () => {
    expect(nudgeOf(many)).toBe(5);
    expect(nudgeOf(few)).toBe(1);
  });

  it('knows which mark a value is on, or how far between', () => {
    expect(placeOf([0, 2, 7], 2)).toBe(1);
    expect(placeOf([0, 2, 7], 4.5)).toBe(1.5);
    expect(placeOf([0, 2, 7], 9)).toBe(2);
  });
});
