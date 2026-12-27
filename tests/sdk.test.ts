import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildRampLut, hexToRgb, mixRgb, packRgba, rgbToHex } from '../src/sdk/color';
import { clamp, damp, lerp, remap, smoothstep, wrap } from '../src/sdk/math';
import { createParamStore } from '../src/sdk/params';
import { createPointerTracker } from '../src/sdk/pointer';
import { createRng } from '../src/sdk/rng';
import { audio } from '../src/sdk/sound';
import { allToys, clearToys, getToy, registerToy } from '../src/sdk/registry';
import { defineToy } from '../src/sdk/types';

describe('rng', () => {
  it('is deterministic for a given seed', () => {
    const a = createRng(42);
    const b = createRng(42);
    const first = [a.next(), a.next(), a.next()];
    const second = [b.next(), b.next(), b.next()];
    expect(first).toEqual(second);
  });

  it('produces different streams for different seeds', () => {
    expect(createRng(1).next()).not.toBe(createRng(2).next());
  });

  it('stays inside the requested bounds', () => {
    const rng = createRng(7);
    for (let i = 0; i < 500; i++) {
      const value = rng.range(-3, 9);
      expect(value).toBeGreaterThanOrEqual(-3);
      expect(value).toBeLessThan(9);

      const integer = rng.int(0, 4);
      expect(Number.isInteger(integer)).toBe(true);
      expect(integer).toBeGreaterThanOrEqual(0);
      expect(integer).toBeLessThan(4);
    }
  });

  it('picks only from the given list', () => {
    const rng = createRng(3);
    const items = ['a', 'b', 'c'] as const;
    for (let i = 0; i < 100; i++) {
      expect(items).toContain(rng.pick(items));
    }
  });
});

describe('color', () => {
  it('parses long and short hex', () => {
    expect(hexToRgb('#ffffff')).toEqual([1, 1, 1]);
    expect(hexToRgb('#000')).toEqual([0, 0, 0]);
    expect(hexToRgb('f00')).toEqual([1, 0, 0]);
  });

  it('falls back to white on malformed input rather than throwing', () => {
    expect(hexToRgb('nonsense')).toEqual([1, 1, 1]);
  });

  it('rejects hex that parseInt would only partly read', () => {
    // parseInt stops at the first bad digit and accepts a 0x prefix or a sign,
    // so each of these used to come back as an unrelated colour.
    for (const bad of ['12zzzz', '0x1234', '-12345', '+12345', '#1 2345', 'ff ff']) {
      expect(hexToRgb(bad)).toEqual([1, 1, 1]);
    }
  });

  it('round-trips through rgbToHex', () => {
    expect(rgbToHex(...hexToRgb('#3a7fd5'))).toBe('#3a7fd5');
  });

  it('mixes linearly', () => {
    expect(mixRgb([0, 0, 0], [1, 1, 1], 0.5)).toEqual([0.5, 0.5, 0.5]);
  });

  it('packs into the little-endian RGBA layout ImageData expects', () => {
    // Pure red must land in the low byte, with alpha in the high byte.
    expect(packRgba(1, 0, 0, 1)).toBe(0xff0000ff);
    expect(packRgba(0, 0, 1, 1)).toBe(0xffff0000);
  });

  it('builds a 256-entry ramp whose ends match the stops', () => {
    const lut = buildRampLut(['#000000', '#ffffff']);
    expect(lut).toHaveLength(256);
    expect(lut[0]).toBe(packRgba(0, 0, 0, 1));
    expect(lut[255]).toBe(packRgba(1, 1, 1, 1));
  });

  it('handles a single-stop ramp without dividing by zero', () => {
    const lut = buildRampLut(['#112233']);
    expect(lut[0]).toBe(lut[255]);
  });
});

describe('math', () => {
  it('clamps at both ends', () => {
    expect(clamp(-5, 0, 1)).toBe(0);
    expect(clamp(5, 0, 1)).toBe(1);
    expect(clamp(0.5, 0, 1)).toBe(0.5);
  });

  it('interpolates and remaps', () => {
    expect(lerp(10, 20, 0.25)).toBe(12.5);
    expect(remap(5, 0, 10, 0, 100)).toBe(50);
  });

  it('smoothsteps within the edges', () => {
    expect(smoothstep(0, 1, -1)).toBe(0);
    expect(smoothstep(0, 1, 2)).toBe(1);
    expect(smoothstep(0, 1, 0.5)).toBeCloseTo(0.5);
  });

  it('damps toward the target at the same rate regardless of step size', () => {
    // One big step and many small ones must land in the same place, which is
    // the entire reason damp exists instead of a plain lerp.
    const oneStep = damp(0, 1, 4, 0.5);
    let many = 0;
    for (let i = 0; i < 50; i++) many = damp(many, 1, 4, 0.01);
    expect(many).toBeCloseTo(oneStep, 5);
  });

  it('wraps negatives into range', () => {
    expect(wrap(-1, 10)).toBe(9);
    expect(wrap(11, 10)).toBe(1);
    expect(wrap(3, 10)).toBe(3);
  });
});

describe('param store', () => {
  const controls = [
    { id: 'speed', type: 'range', label: 'Speed', min: 0, max: 10, default: 4 },
    { id: 'loud', type: 'toggle', label: 'Loud', default: true },
    { id: 'mode', type: 'select', label: 'Mode', default: 'a', options: [] },
    { id: 'ink', type: 'color', label: 'Ink', default: '#ff0000' },
    { id: 'bang', type: 'action', label: 'Bang' },
  ] as const;

  it('starts every control at its declared default', () => {
    const store = createParamStore(controls);
    expect(store.view.num('speed')).toBe(4);
    expect(store.view.bool('loud')).toBe(true);
    expect(store.view.str('mode')).toBe('a');
    expect(store.view.rgb('ink')).toEqual([1, 0, 0]);
  });

  it('throws a helpful error for an undeclared control', () => {
    const store = createParamStore(controls);
    expect(() => store.view.num('nope')).toThrow(/no control declared/);
  });

  it('notifies subscribers once per real change', () => {
    const store = createParamStore(controls);
    const listener = vi.fn();
    store.subscribe(listener);

    store.set('speed', 7);
    store.set('speed', 7); // no-op, must not notify again
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith('speed', 7);
  });

  it('lets a toy write back through the same store', () => {
    const store = createParamStore(controls);
    store.view.set('speed', 9);
    expect(store.get('speed')).toBe(9);
  });

  it('re-parses a color only when the hex actually changes', () => {
    const store = createParamStore(controls);
    const first = store.view.rgb('ink');
    expect(store.view.rgb('ink')).toBe(first); // cached identity
    store.set('ink', '#00ff00');
    expect(store.view.rgb('ink')).toEqual([0, 1, 0]);
  });

  it('fires action handlers and can unsubscribe them', () => {
    const store = createParamStore(controls);
    const handler = vi.fn();
    const off = store.view.onAction('bang', handler);
    store.trigger('bang');
    off();
    store.trigger('bang');
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('restores defaults on reset', () => {
    const store = createParamStore(controls);
    store.set('speed', 1);
    store.set('loud', false);
    store.reset();
    expect(store.get('speed')).toBe(4);
    expect(store.get('loud')).toBe(true);
  });
});

describe('registry', () => {
  const make = (id: string) =>
    defineToy({
      id,
      name: id,
      blurb: 'test',
      author: 'test',
      accent: '#fff',
      surface: '2d',
      setup: () => ({ render: () => {} }),
    });

  beforeEach(() => clearToys());

  it('registers and looks toys up by id', () => {
    registerToy(make('good-toy'));
    expect(getToy('good-toy')?.name).toBe('good-toy');
    expect(allToys()).toHaveLength(1);
  });

  it('rejects ids that are not kebab-case, since the id is the route', () => {
    expect(() => registerToy(make('Bad Toy'))).toThrow(/kebab-case/);
    expect(() => registerToy(make('bad_toy'))).toThrow(/kebab-case/);
  });

  it('rejects duplicate ids', () => {
    registerToy(make('twice'));
    expect(() => registerToy(make('twice'))).toThrow(/already registered/);
  });

  it('rejects duplicate control ids inside one toy', () => {
    const toy = defineToy({
      ...make('dupe-controls'),
      controls: [
        { id: 'a', type: 'toggle', label: 'A', default: true },
        { id: 'a', type: 'toggle', label: 'A again', default: false },
      ],
    });
    expect(() => registerToy(toy)).toThrow(/two controls with id/);
  });
});

describe('pointer tracker', () => {
  const TICK = 1 / 60;

  /** Enough of a canvas for the tracker: listeners, a size and pointer capture. */
  const fakeCanvas = (uses?: { right?: boolean; wheel?: boolean }) => {
    const listeners = new Map<string, (event: unknown) => void>();
    const canvas = {
      width: 800,
      height: 600,
      addEventListener: (type: string, handler: (event: unknown) => void) =>
        listeners.set(type, handler),
      removeEventListener: (type: string) => listeners.delete(type),
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
      setPointerCapture: () => {},
      hasPointerCapture: () => false,
      releasePointerCapture: () => {},
    };
    const tracker = createPointerTracker(canvas as unknown as HTMLCanvasElement, uses);
    const pointer = (type: string, x: number, y: number, buttons: number, pointerId = 1) =>
      listeners.get(type)?.({ clientX: x, clientY: y, buttons, pointerId });
    /** A finger: each is a pointer of its own, holding the one button while down. */
    const finger = (
      pointerId: number,
      type: 'down' | 'move' | 'up' | 'cancel',
      x: number,
      y: number,
    ) =>
      listeners.get(`pointer${type}`)?.({
        clientX: x,
        clientY: y,
        buttons: type === 'down' || type === 'move' ? 1 : 0,
        pointerId,
        pointerType: 'touch',
      });
    const wheel = (deltaY: number, deltaMode = 0) =>
      listeners.get('wheel')?.({ deltaY, deltaMode, preventDefault: () => {} });
    return { tracker, pointer, finger, wheel, listeners };
  };

  it('reports a press and a release for exactly one tick each', () => {
    const { tracker, pointer } = fakeCanvas();
    const { state } = tracker;
    pointer('pointerdown', 10, 10, 1);
    tracker.commit(TICK);
    expect([state.pressed, state.primary, state.released]).toEqual([true, true, false]);
    tracker.commit(TICK);
    expect([state.pressed, state.primary, state.released]).toEqual([false, true, false]);
    pointer('pointerup', 10, 10, 0);
    tracker.commit(TICK);
    expect([state.pressed, state.primary, state.released]).toEqual([false, false, true]);
    tracker.commit(TICK);
    expect([state.pressed, state.primary, state.released]).toEqual([false, false, false]);
  });

  it('takes its position from a pointerenter that arrives with no move', () => {
    // A toy mounting under a still cursor gets an enter and nothing else.
    const { tracker, pointer } = fakeCanvas();
    const { state } = tracker;
    pointer('pointerenter', 340, 384, 0);
    tracker.commit(TICK);
    expect([state.inside, state.x, state.y]).toEqual([true, 340, 384]);
    expect([state.px, state.py, state.speed]).toEqual([340, 384, 0]);
  });

  it('does not lose a click that starts and ends inside one tick', () => {
    const { tracker, pointer } = fakeCanvas();
    const { state } = tracker;
    pointer('pointerdown', 10, 10, 1);
    pointer('pointerup', 10, 10, 0);
    tracker.commit(TICK);
    expect([state.pressed, state.primary, state.released]).toEqual([true, true, false]);
    tracker.commit(TICK);
    expect([state.pressed, state.primary, state.released]).toEqual([false, false, true]);
  });

  it('latches where a press began, whatever the pointer does after it', () => {
    const { tracker, pointer } = fakeCanvas();
    const { state } = tracker;
    pointer('pointermove', 5, 5, 0);
    tracker.commit(TICK);
    pointer('pointerdown', 100, 120, 1);
    tracker.commit(TICK);
    expect([state.pressed, state.pressX, state.pressY]).toEqual([true, 100, 120]);
    pointer('pointermove', 140, 120, 1);
    tracker.commit(TICK);
    expect([state.pressX, state.x]).toEqual([100, 140]);
  });

  it('keeps the press point when a click is followed by a hover move in the same tick', () => {
    const { tracker, pointer } = fakeCanvas();
    const { state } = tracker;
    pointer('pointermove', 5, 5, 0);
    tracker.commit(TICK);
    pointer('pointerdown', 564, 384, 1);
    pointer('pointerup', 564, 384, 0);
    pointer('pointermove', 620, 384, 0);
    tracker.commit(TICK);
    expect(state.pressed).toBe(true);
    expect([state.pressX, state.pressY]).toEqual([564, 384]);
    expect([state.x, state.y]).toEqual([564, 384]);
    // The hover comes after the click, so a tick after it.
    tracker.commit(TICK);
    expect([state.pressX, state.x]).toEqual([564, 620]);
  });

  it('strokes run from press to release, each part once, for either button', () => {
    for (const button of [1, 2]) {
      const { tracker, pointer } = fakeCanvas();
      const { stroke } = tracker.state;
      const now = () => [stroke.active, stroke.fromX, stroke.toX];
      pointer('pointermove', 100, 50, 0);
      tracker.commit(TICK);
      expect(now()).toEqual([false, 100, 100]);
      pointer('pointermove', 130, 50, 0);
      pointer('pointerdown', 130, 50, button);
      tracker.commit(TICK);
      expect(now()).toEqual([true, 130, 130]);
      expect([stroke.primary, stroke.secondary]).toEqual([button === 1, button === 2]);
      pointer('pointermove', 150, 50, button);
      tracker.commit(TICK);
      expect(now()).toEqual([true, 130, 150]);
      // The last of the drag, the release and a hover, all before one tick.
      pointer('pointermove', 180, 50, button);
      pointer('pointerup', 185, 50, 0);
      pointer('pointermove', 300, 50, 0);
      tracker.commit(TICK);
      expect(now()).toEqual([true, 150, 185]);
      expect([tracker.state.down, tracker.state.x]).toEqual([false, 300]);
      expect([stroke.primary, stroke.secondary]).toEqual([button === 1, button === 2]);
      tracker.commit(TICK);
      expect(now()).toEqual([false, 300, 300]);
    }
  });

  it('gives a click inside one tick its whole stroke, and nothing on the tick after', () => {
    const { tracker, pointer } = fakeCanvas();
    const { state } = tracker;
    pointer('pointerdown', 310, 50, 1);
    pointer('pointerup', 312, 50, 0);
    pointer('pointermove', 400, 50, 0);
    tracker.commit(TICK);
    expect([state.pressed, state.stroke.fromX, state.stroke.toX]).toEqual([true, 310, 312]);
    // A toy lets go on this tick, and must find the hand where it let go.
    tracker.commit(TICK);
    expect([state.released, state.stroke.active]).toEqual([true, false]);
    expect([state.stroke.fromX, state.stroke.toX]).toEqual([312, 312]);
    tracker.commit(TICK);
    expect([state.stroke.fromX, state.stroke.toX]).toEqual([400, 400]);
  });

  type Send = (type: string, x: number, y: number, buttons: number) => void;

  /** Everything a toy could read, over the next few ticks. */
  const readings = (groups: ((send: Send) => void)[], ticks: number): string[] => {
    const { tracker, pointer } = fakeCanvas();
    const out: string[] = [];
    for (let i = 0; i < ticks; i++) {
      groups[i]?.(pointer);
      tracker.commit(TICK);
      out.push(JSON.stringify(tracker.state));
    }
    return out;
  };

  it('keeps two strokes in one tick apart, as if they had come a tick apart', () => {
    for (const [first, second] of [
      [1, 1],
      [2, 1],
      [1, 2],
    ]) {
      const start = (send: Send) => send('pointerdown', 10, 50, first);
      const finish = (send: Send) => {
        send('pointermove', 30, 50, first);
        send('pointerup', 30, 50, 0);
        send('pointermove', 90, 50, 0);
      };
      const again = (send: Send) => {
        send('pointerdown', 90, 50, second);
        send('pointermove', 95, 50, second);
      };
      const both = (send: Send) => {
        finish(send);
        again(send);
      };
      expect(readings([start, both], 5)).toEqual(readings([start, finish, again], 5));
    }
  });

  it('gives the movement before a change of button to the button that made it', () => {
    const { tracker, pointer } = fakeCanvas();
    const { stroke } = tracker.state;
    const now = () => [stroke.primary, stroke.secondary, stroke.fromX, stroke.toX];
    pointer('pointerdown', 10, 50, 1);
    tracker.commit(TICK);
    pointer('pointermove', 60, 50, 1);
    pointer('pointermove', 60, 50, 3);
    pointer('pointermove', 70, 50, 3);
    pointer('pointermove', 70, 50, 2);
    pointer('pointermove', 90, 50, 2);
    tracker.commit(TICK);
    expect(now()).toEqual([true, false, 10, 60]);
    tracker.commit(TICK);
    expect(now()).toEqual([true, true, 60, 70]);
    expect(tracker.state.released).toBe(false);
    // The left button's release, with no movement but its own.
    tracker.commit(TICK);
    expect([stroke.active, stroke.fromX, stroke.toX]).toEqual([false, 70, 70]);
    expect([tracker.state.released, tracker.state.secondary]).toEqual([true, true]);
    tracker.commit(TICK);
    expect(now()).toEqual([false, true, 70, 90]);
  });

  it('gives the same strokes however events fall into ticks', () => {
    /** Every stroke, press and release, in order, with the pieces of a stroke joined. */
    const strokes = (seed: number, together: boolean): string => {
      const { tracker, pointer } = fakeCanvas();
      const { state } = tracker;
      const { stroke } = state;
      const events = createRng(seed);
      const ticks = createRng(seed + 1000);
      const out: string[] = [];
      let line: number[] | null = null;
      let before = 0;
      const finish = (): void => {
        if (line && (line[1] !== line[3] || line[2] !== line[4])) out.push(line.join());
        line = null;
      };
      const commit = (): void => {
        tracker.commit(TICK);
        if (stroke.active) {
          const by = (stroke.primary ? 1 : 0) + (stroke.secondary ? 2 : 0);
          if (line?.[0] !== by || state.pressed) finish();
          line ??= [by, stroke.fromX, stroke.fromY, 0, 0];
          line[3] = stroke.toX;
          line[4] = stroke.toY;
          // A stroke without the left button never comes with its release.
          if (state.released) expect(stroke.primary).toBe(true);
        }
        if (state.pressed) out.push(`press ${state.pressX},${state.pressY}`);
        // A button that came up, either one, ends the line.
        const held = (state.primary ? 1 : 0) + (state.secondary ? 2 : 0);
        if ((before & ~held) !== 0) finish();
        before = held;
        if (state.released) out.push('release');
      };
      let buttons = 0;
      for (let i = 0; i < 60; i++) {
        const x = events.int(0, 500);
        const y = events.int(0, 300);
        const next = events.next() < 0.5 ? buttons : events.int(0, 4);
        const type =
          buttons === 0 && next !== 0 ? 'down' : buttons !== 0 && next === 0 ? 'up' : 'move';
        pointer(`pointer${type}`, x, y, next);
        buttons = next;
        // Bursts, with time to catch up: past the queue's limit, clicks are dropped.
        const wait = i % 8 === 7 ? 40 : ticks.int(0, 4);
        for (let n = together ? wait : 4; n > 0; n--) commit();
      }
      pointer('pointerup', 0, 0, 0);
      for (let n = 0; n < 60; n++) commit();
      return out.join('\n');
    };
    for (let seed = 1; seed <= 300; seed++) {
      expect(strokes(seed, true)).toBe(strokes(seed, false));
    }
  });

  it('takes a change from one button to the other as a release and then a press', () => {
    const { tracker, pointer } = fakeCanvas();
    const { state } = tracker;
    pointer('pointerdown', 10, 50, 2);
    tracker.commit(TICK);
    pointer('pointermove', 30, 50, 1);
    pointer('pointermove', 40, 50, 1);
    tracker.commit(TICK);
    expect([state.stroke.secondary, state.stroke.toX, state.pressed]).toEqual([true, 30, false]);
    tracker.commit(TICK);
    expect([state.stroke.secondary, state.stroke.fromX, state.pressed]).toEqual([false, 30, true]);
    expect([state.pressX, state.stroke.toX]).toEqual([30, 40]);
  });

  it('makes two clicks inside one tick two presses', () => {
    const { tracker, pointer } = fakeCanvas();
    for (const x of [10, 90]) {
      pointer('pointerdown', x, 50, 1);
      pointer('pointerup', x, 50, 0);
    }
    const seen = [];
    for (let i = 0; i < 4; i++) {
      tracker.commit(TICK);
      seen.push([tracker.state.pressed, tracker.state.released, tracker.state.pressX]);
    }
    expect(seen).toEqual([
      [true, false, 10],
      [false, true, 10],
      [true, false, 90],
      [false, true, 90],
    ]);
  });

  it('never leaves a button stuck down after a long stall', () => {
    const { tracker, pointer } = fakeCanvas();
    for (let i = 0; i < 500; i++) {
      pointer('pointerdown', i, 50, 1);
      pointer('pointermove', i, 50, 3);
      pointer('pointerup', i, 50, 0);
    }
    // It catches up within half a second, at the cursor, with nothing held.
    for (let i = 0; i < 30; i++) tracker.commit(TICK);
    expect([tracker.state.down, tracker.state.x]).toEqual([false, 499]);
    pointer('pointerdown', 20, 50, 1);
    tracker.commit(TICK);
    expect([tracker.state.pressed, tracker.state.pressX]).toEqual([true, 20]);
  });

  it('ignores a button that went down outside the canvas', () => {
    const { tracker, pointer } = fakeCanvas();
    const { state } = tracker;
    pointer('pointerdown', 10, 10, 1);
    pointer('pointerup', 10, 10, 0);
    tracker.commit(TICK);
    tracker.commit(TICK);
    // Pressed on the panel, then dragged in: no press, least of all at 10, 10.
    pointer('pointerenter', 200, 200, 1);
    pointer('pointermove', 210, 200, 1);
    tracker.commit(TICK);
    expect([state.pressed, state.down, state.stroke.active]).toEqual([false, false, false]);
  });

  it('keeps to the finger that pressed, in a toy with no use for a second', () => {
    const { tracker, finger } = fakeCanvas();
    const { state } = tracker;
    finger(1, 'down', 100, 100);
    tracker.commit(TICK);
    finger(2, 'down', 500, 400);
    finger(2, 'move', 510, 410);
    finger(1, 'move', 120, 100);
    tracker.commit(TICK);
    expect([state.x, state.y, state.primary, state.pressed]).toEqual([120, 100, true, false]);
    expect([state.stroke.fromX, state.stroke.toX]).toEqual([100, 120]);
    // The second finger lifting reports no buttons, and is not the release.
    finger(2, 'up', 510, 410);
    tracker.commit(TICK);
    expect([state.x, state.primary, state.released]).toEqual([120, true, false]);
    finger(1, 'up', 120, 100);
    tracker.commit(TICK);
    expect([state.primary, state.released]).toEqual([false, true]);
  });

  it('does not make a press of a finger left down when the pressing one lifts', () => {
    const { tracker, finger } = fakeCanvas();
    const { state } = tracker;
    finger(1, 'down', 100, 100);
    finger(2, 'down', 500, 400);
    tracker.commit(TICK);
    finger(1, 'up', 100, 100);
    tracker.commit(TICK);
    expect(state.released).toBe(true);
    finger(2, 'move', 520, 400);
    tracker.commit(TICK);
    expect([state.pressed, state.down, state.stroke.active]).toEqual([false, false, false]);
    // A finger that lands now is a press of its own.
    finger(3, 'down', 300, 300);
    tracker.commit(TICK);
    expect([state.pressed, state.pressX, state.pressY]).toEqual([true, 300, 300]);
  });

  it('makes one finger the right button when the shell says so', () => {
    const { tracker, finger } = fakeCanvas();
    const { state } = tracker;
    tracker.finger(true);
    finger(1, 'down', 100, 100);
    finger(1, 'move', 130, 100);
    tracker.commit(TICK);
    expect([state.secondary, state.primary, state.pressed]).toEqual([true, false, false]);
    expect([state.stroke.secondary, state.stroke.fromX, state.stroke.toX]).toEqual([
      true,
      100,
      130,
    ]);
    finger(1, 'up', 130, 100);
    tracker.commit(TICK);
    tracker.commit(TICK);
    tracker.finger(false);
    finger(1, 'down', 50, 50);
    tracker.commit(TICK);
    expect([state.secondary, state.primary, state.pressed]).toEqual([false, true, true]);
  });

  it('turns the wheel for the shell, and says that it did', () => {
    const { tracker, finger, pointer } = fakeCanvas();
    const { state } = tracker;
    finger(1, 'down', 200, 300);
    finger(1, 'up', 200, 300);
    // A finger that lifts has left, which a mouse that lets go has not.
    pointer('pointerleave', 200, 300, 0);
    tracker.commit(TICK);
    tracker.commit(TICK);
    tracker.turn(-2);
    tracker.commit(TICK);
    // The finger is on a button somewhere else, and not over the canvas.
    expect([state.notches, state.wheel, state.stepped]).toEqual([-2, -200, true]);
    expect([state.x, state.y, state.down, state.inside]).toEqual([200, 300, false, false]);
    tracker.commit(TICK);
    expect([state.notches, state.wheel, state.stepped]).toEqual([0, 0, false]);
  });

  it('takes two fingers as the right button at once, in a toy with no use for the wheel', () => {
    const { tracker, finger } = fakeCanvas({ right: true });
    const { state } = tracker;
    finger(1, 'down', 100, 100);
    tracker.commit(TICK);
    expect([state.primary, state.secondary]).toEqual([true, false]);
    // Held still, it is a right button held still.
    finger(2, 'down', 160, 100);
    tracker.commit(TICK);
    expect([state.primary, state.released, state.secondary]).toEqual([false, true, false]);
    tracker.commit(TICK);
    expect([state.primary, state.secondary, state.x, state.y]).toEqual([false, true, 100, 100]);
    finger(1, 'move', 100, 140);
    finger(2, 'move', 160, 140);
    tracker.commit(TICK);
    expect([state.stroke.secondary, state.stroke.fromY, state.stroke.toY]).toEqual([
      true,
      100,
      140,
    ]);
    // The hand comes away one finger at a time, and neither presses again.
    finger(2, 'up', 160, 140);
    tracker.commit(TICK);
    tracker.commit(TICK);
    expect([state.down, state.pressed]).toEqual([false, false]);
    finger(1, 'up', 100, 140);
    tracker.commit(TICK);
    expect([state.down, state.pressed, state.released]).toEqual([false, false, false]);
  });

  it('takes two fingers moving apart or round as the wheel', () => {
    const { tracker, finger } = fakeCanvas({ wheel: true });
    const { state } = tracker;
    finger(1, 'down', 100, 100);
    finger(2, 'down', 200, 100);
    tracker.commit(TICK);
    tracker.commit(TICK);
    /** The first finger is still, so the other is waited on before it is believed. */
    const waited = (): number => {
      let notches = 0;
      for (let i = 0; i < 3; i++) {
        tracker.commit(TICK);
        notches += state.notches;
      }
      return notches;
    };
    // A finger never rests quite still, and that is not a turn of the wheel.
    finger(2, 'move', 206, 100);
    expect([waited(), state.down]).toEqual([0, false]);
    // Apart: the wheel rolled away, a notch for every 40 pixels past the start.
    finger(2, 'move', 220, 100);
    expect(waited()).toBe(0);
    finger(2, 'move', 300, 100);
    expect([waited(), state.down, state.inside]).toEqual([-2, false, true]);
    // Together again, and it rolls back.
    finger(2, 'move', 220, 100);
    expect(waited()).toBe(2);
    // Round the first finger, clockwise on the screen: 30 degrees is two notches.
    const far = 120;
    finger(2, 'move', 100 + far * Math.cos(Math.PI / 6), 100 + far * Math.sin(Math.PI / 6));
    expect(waited()).toBe(2);
    finger(2, 'up', 0, 0);
    finger(1, 'up', 100, 100);
    tracker.commit(TICK);
    tracker.commit(TICK);
    expect([state.down, state.pressed, state.notches]).toEqual([false, false, 0]);
  });

  it('tells a two-finger drag from a pinch by which way the fingers go', () => {
    const { tracker, finger } = fakeCanvas({ right: true, wheel: true });
    const { state } = tracker;
    // Together: the right button, dragged where the first finger goes.
    finger(1, 'down', 100, 100);
    finger(2, 'down', 160, 100);
    tracker.commit(TICK);
    tracker.commit(TICK);
    expect(state.down).toBe(false);
    finger(1, 'move', 100, 130);
    finger(2, 'move', 160, 130);
    tracker.commit(TICK);
    finger(1, 'move', 100, 160);
    finger(2, 'move', 160, 160);
    tracker.commit(TICK);
    expect([state.secondary, state.stroke.secondary, state.stroke.toY]).toEqual([true, true, 160]);
    expect(state.notches).toBe(0);
    finger(2, 'up', 160, 160);
    finger(1, 'up', 100, 160);
    for (let i = 0; i < 3; i++) tracker.commit(TICK);
    expect(state.down).toBe(false);

    // Apart: the wheel, and no button at all.
    finger(1, 'down', 100, 100);
    finger(2, 'down', 160, 100);
    tracker.commit(TICK);
    tracker.commit(TICK);
    let pressed = false;
    let notches = 0;
    // Believed at 220, on the third tick, and a notch is 40 on from there.
    for (const x of [180, 200, 220, 240, 250, 260]) {
      finger(2, 'move', x, 100);
      tracker.commit(TICK);
      pressed ||= state.secondary;
      notches += state.notches;
    }
    expect([pressed, notches]).toEqual([false, -1]);
    finger(2, 'up', 240, 100);
    finger(1, 'up', 100, 100);
    for (let i = 0; i < 3; i++) tracker.commit(TICK);
  });

  it('takes a two-finger drag for a drag at any speed, whichever finger is heard from first', () => {
    // Two fingers moved at once are reported one after the other. After the
    // first report the other finger seems to have stayed behind.
    for (const step of [19, 32, 60]) {
      for (const order of ['first', 'second', 'turns']) {
        const { tracker, finger } = fakeCanvas({ right: true, wheel: true });
        const { state } = tracker;
        finger(1, 'down', 130, 500);
        finger(2, 'down', 130, 540);
        tracker.commit(TICK);
        let smoothed = false;
        let notches = 0;
        for (let i = 1; i <= 6; i++) {
          const x = 130 + i * step;
          const oneFirst = order === 'first' || (order === 'turns' && i % 2 === 1);
          if (oneFirst) finger(1, 'move', x, 500);
          finger(2, 'move', x, 540);
          if (!oneFirst) finger(1, 'move', x, 500);
          tracker.commit(TICK);
          tracker.commit(TICK);
          smoothed ||= state.stroke.secondary;
          notches += Math.abs(state.notches);
        }
        expect([step, order, smoothed, notches]).toEqual([step, order, true, 0]);
      }
    }
  });

  it('takes a drag that starts slowly and speeds up as a drag, in either order', () => {
    // Both move 4 pixels, which decides nothing, and then much further. The
    // first report of the faster step leaves the other finger looking still.
    for (const step of [16, 32]) {
      for (const order of ['first', 'second']) {
        const { tracker, finger } = fakeCanvas({ right: true, wheel: true });
        const { state } = tracker;
        finger(1, 'down', 130, 500);
        finger(2, 'down', 130, 540);
        tracker.commit(TICK);
        let smoothed = false;
        let notches = 0;
        let x = 130;
        for (const by of [4, step, step, step]) {
          x += by;
          if (order === 'first') finger(1, 'move', x, 500);
          finger(2, 'move', x, 540);
          if (order === 'second') finger(1, 'move', x, 500);
          tracker.commit(TICK);
          smoothed ||= state.stroke.secondary;
          notches += Math.abs(state.notches);
        }
        expect([step, order, smoothed, notches]).toEqual([step, order, true, 0]);
      }
    }
  });

  it('takes a parallel drag reported on alternate ticks as a drag', () => {
    for (const step of [8, 19]) {
      for (const lead of [1, 2]) {
        const { tracker, finger } = fakeCanvas({ right: true, wheel: true });
        const { state } = tracker;
        finger(1, 'down', 130, 500);
        finger(2, 'down', 130, 540);
        tracker.commit(TICK);
        let smoothed = false;
        let notches = 0;
        for (let i = 1; i <= 12; i++) {
          const id = i % 2 === 1 ? lead : 3 - lead;
          finger(id, 'move', 130 + i * step, id === 1 ? 500 : 540);
          tracker.commit(TICK);
          smoothed ||= state.stroke.secondary;
          notches += Math.abs(state.notches);
        }
        expect([step, lead, smoothed, notches]).toEqual([step, lead, true, 0]);
      }
    }
  });

  it('gives a pinch against a still thumb the same notches whichever finger is the thumb', () => {
    const totals = [1, 2].map((thumb) => {
      const { tracker, finger } = fakeCanvas({ right: true, wheel: true });
      const { state } = tracker;
      finger(1, 'down', 200, 100);
      finger(2, 'down', 260, 100);
      tracker.commit(TICK);
      const way = thumb === 1 ? 1 : -1;
      let x = thumb === 1 ? 260 : 200;
      let notches = 0;
      for (let i = 0; i < 12; i++) {
        x += way * 20;
        finger(3 - thumb, 'move', x, 100);
        tracker.commit(TICK);
        notches += state.notches;
      }
      return notches;
    });
    // Spread, the wheel rolled away.
    expect(totals[0]).toBeLessThan(0);
    expect(totals[1]).toBe(totals[0]);
  });

  it('gives no notches when both fingers of a pinch move on together', () => {
    for (const order of [1, 2]) {
      const { tracker, finger } = fakeCanvas({ right: true, wheel: true });
      const { state } = tracker;
      const at = { 1: 100, 2: 160 };
      const move = (id: 1 | 2, by: number): void => {
        at[id] += by;
        finger(id, 'move', at[id], 100);
      };
      finger(1, 'down', at[1], 100);
      finger(2, 'down', at[2], 100);
      tracker.commit(TICK);
      // Apart first, so that it is the wheel.
      move(1, -40);
      move(2, 40);
      for (let i = 0; i < 4; i++) tracker.commit(TICK);
      let notches = 0;
      for (let i = 0; i < 5; i++) {
        // A tick falls between the two reports.
        for (const id of [order, 3 - order] as (1 | 2)[]) {
          move(id, 60);
          tracker.commit(TICK);
          notches += Math.abs(state.notches);
        }
      }
      expect([order, notches]).toEqual([order, 0]);
    }
  });

  it('keeps the last of a pinch that lifts before the next tick', () => {
    for (const movers of [[1], [2], [1, 2], [2, 1]] as (1 | 2)[][]) {
      for (const lifter of [1, 2] as const) {
        for (const how of ['up', 'cancel'] as const) {
          const { tracker, finger } = fakeCanvas({ right: true, wheel: true });
          const { state } = tracker;
          const at = { 1: 100, 2: 200 };
          const move = (id: 1 | 2, x: number): void => {
            at[id] = x;
            finger(id, 'move', x, 100);
          };
          finger(1, 'down', at[1], 100);
          finger(2, 'down', at[2], 100);
          tracker.commit(TICK);
          move(1, 60);
          move(2, 240);
          tracker.commit(TICK);
          // Apart by 80 more, and gone before any tick has seen it.
          for (const id of movers) {
            move(id, at[id] + ((id === 1 ? -1 : 1) * 80) / movers.length);
          }
          finger(lifter, how, at[lifter], 100);
          tracker.commit(TICK);
          const reported = state.notches;
          finger(lifter === 1 ? 2 : 1, how, at[lifter === 1 ? 2 : 1], 100);
          tracker.commit(TICK);
          expect([movers, lifter, how, reported, state.notches]).toEqual([
            movers,
            lifter,
            how,
            -2,
            0,
          ]);
        }
      }
    }
  });

  it('takes a pinch against a still thumb as the wheel, once the thumb has had its turn', () => {
    const { tracker, finger } = fakeCanvas({ right: true, wheel: true });
    const { state } = tracker;
    finger(1, 'down', 100, 100);
    finger(2, 'down', 160, 100);
    tracker.commit(TICK);
    let notches = 0;
    let pressed = false;
    for (const x of [180, 200, 240, 280, 300, 320]) {
      finger(2, 'move', x, 100);
      tracker.commit(TICK);
      notches += state.notches;
      pressed ||= state.down;
    }
    // From 240, where it was believed once the thumb had been waited for, to 320.
    expect([notches, pressed]).toEqual([-2, false]);
  });

  it('does not take two fingers that went somewhere for a right click', () => {
    // A pinch too short to be believed, in either order of lifting. A click
    // here would erase under the first finger in a toy that erases with it.
    for (const firstUp of [1, 2]) {
      for (const back of [false, true]) {
        const { tracker, finger } = fakeCanvas({ right: true, wheel: true });
        const { state } = tracker;
        finger(1, 'down', 160, 220);
        finger(2, 'down', 260, 220);
        tracker.commit(TICK);
        tracker.commit(TICK);
        finger(2, 'move', 280, 220);
        // Coming back to where it started does not make it a tap again.
        if (back) finger(2, 'move', 260, 220);
        finger(firstUp, 'up', firstUp === 1 ? 160 : 280, 220);
        finger(3 - firstUp, 'up', firstUp === 1 ? 280 : 160, 220);
        let clicked = false;
        let notches = 0;
        for (let i = 0; i < 8; i++) {
          tracker.commit(TICK);
          clicked ||= state.stroke.secondary || state.secondary;
          notches += Math.abs(state.notches);
        }
        expect([firstUp, back, clicked, notches]).toEqual([firstUp, back, false, 0]);
      }
    }
  });

  it('takes two fingers down and up again as one right click', () => {
    for (const firstUp of [1, 2]) {
      const { tracker, finger } = fakeCanvas({ right: true, wheel: true });
      const { state } = tracker;
      finger(1, 'down', 100, 100);
      finger(2, 'down', 160, 100);
      finger(firstUp, 'up', firstUp === 1 ? 100 : 160, 100);
      finger(3 - firstUp, 'up', firstUp === 1 ? 160 : 100, 100);
      let clicks = 0;
      let was = false;
      for (let i = 0; i < 8; i++) {
        tracker.commit(TICK);
        if (state.stroke.secondary && !was) clicks++;
        was = state.stroke.secondary;
      }
      expect([firstUp, clicks, state.down]).toEqual([firstUp, 1, false]);
    }
  });

  it('places a left press that joins a right-drag, which arrives as a move', () => {
    const { tracker, pointer } = fakeCanvas();
    const { state } = tracker;
    pointer('pointerdown', 10, 10, 2);
    tracker.commit(TICK);
    pointer('pointermove', 60, 10, 3);
    // The right button's own movement comes first.
    tracker.commit(TICK);
    tracker.commit(TICK);
    expect([state.pressed, state.secondary, state.pressX]).toEqual([true, true, 60]);
  });

  it('leaves the edges alone for the secondary button', () => {
    const { tracker, pointer } = fakeCanvas();
    pointer('pointerdown', 10, 10, 2);
    tracker.commit(TICK);
    expect(tracker.state.secondary).toBe(true);
    expect(tracker.state.pressed).toBe(false);
  });

  it('estimates velocity in pixels per second and lets it die when the hand stops', () => {
    const { tracker, pointer } = fakeCanvas();
    const { state } = tracker;
    pointer('pointermove', 0, 300, 0);
    tracker.commit(TICK);
    // 10px a tick at 60 ticks a second is 600px/s.
    for (let i = 1; i <= 30; i++) {
      pointer('pointermove', i * 10, 300, 0);
      tracker.commit(TICK);
    }
    expect(state.vx).toBeGreaterThan(590);
    expect(state.vx).toBeLessThanOrEqual(600);
    expect(state.vy).toBeCloseTo(0, 6);
    for (let i = 0; i < 12; i++) tracker.commit(TICK);
    expect(Math.abs(state.vx)).toBeLessThan(6);
  });

  it('counts one notch per click of a detented wheel, whatever the scaling', () => {
    const { tracker, wheel } = fakeCanvas();
    const { state } = tracker;
    for (const delta of [100, 80, 125, -100, -150]) {
      wheel(delta);
      tracker.commit(TICK);
      expect(state.notches).toBe(Math.sign(delta));
      expect(state.wheel).toBe(delta);
    }
    tracker.commit(TICK);
    expect(state.notches).toBe(0);
    // Two clicks that land inside one tick are two notches.
    wheel(100);
    wheel(100);
    tracker.commit(TICK);
    expect(state.notches).toBe(2);
    wheel(-300);
    tracker.commit(TICK);
    expect(state.notches).toBe(-3);
    // Firefox reports lines, three to a notch.
    wheel(-3, 1);
    tracker.commit(TICK);
    expect(state.notches).toBe(-1);
  });

  it('adds a stream of small wheel deltas up into notches', () => {
    const { tracker, wheel } = fakeCanvas();
    const { state } = tracker;
    let total = 0;
    for (let i = 0; i < 25; i++) {
      wheel(12);
      tracker.commit(TICK);
      total += state.notches;
    }
    expect(total).toBe(3);
    // Turning back starts a fresh notch instead of unwinding the old one.
    for (let i = 0; i < 9; i++) {
      wheel(-12);
      tracker.commit(TICK);
      total += state.notches;
    }
    expect(total).toBe(2);
  });

  it('removes every listener on dispose', () => {
    const { tracker, listeners } = fakeCanvas();
    // The ninth is a click listener that does nothing, for a touch screen's sake.
    expect(listeners.size).toBe(9);
    expect(listeners.has('click')).toBe(true);
    tracker.dispose();
    expect(listeners.size).toBe(0);
  });
});

describe('audio', () => {
  it('is null where there is no Web Audio, so a toy stays silent under Node', () => {
    expect(audio()).toBeNull();
  });

  /** A context that starts suspended and whose resume() never settles. */
  function stubAudio(active: { hasBeenActive: boolean }) {
    const made: { state: string; resumes: number }[] = [];
    class FakeContext {
      state = 'suspended';
      resumes = 0;
      constructor() {
        made.push(this);
      }
      resume(): Promise<void> {
        this.resumes++;
        return new Promise(() => undefined);
      }
    }
    vi.stubGlobal('AudioContext', FakeContext);
    vi.stubGlobal('navigator', { userActivation: active });
    return made;
  }

  // The module keeps one shared context, so each case loads a fresh copy.
  const freshAudio = async () => {
    vi.resetModules();
    return (await import('../src/sdk/sound')).audio;
  };

  it('creates nothing and asks nothing before the user has clicked the page', async () => {
    const made = stubAudio({ hasBeenActive: false });
    const play = await freshAudio();
    for (let i = 0; i < 17; i++) expect(play()).toBeNull();
    expect(made.length).toBe(0);
    vi.unstubAllGlobals();
  });

  it('asks a stalled context to resume once, however many sounds are dropped', async () => {
    const active = { hasBeenActive: false };
    const made = stubAudio(active);
    const play = await freshAudio();
    play();
    active.hasBeenActive = true;
    for (let i = 0; i < 17; i++) expect(play()).toBeNull();
    expect(made.length).toBe(1);
    expect(made[0].resumes).toBe(1);
    made[0].state = 'running';
    expect(play()).toBe(made[0]);
    vi.unstubAllGlobals();
  });
});
