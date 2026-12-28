import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderFingerKeys } from '../src/shell/app';

interface FakeElement {
  children: FakeElement[];
  textContent: string;
  isConnected: boolean;
  setAttribute(): void;
  classList: { toggle(): void };
  append(...more: FakeElement[]): void;
  appendChild(more: FakeElement): void;
  addEventListener(type: string, handler: (event: object) => void): void;
  send(type: string, event?: object): void;
}

/** An element, as much of one as the finger keys touch. */
function fakeElement(): FakeElement {
  const listeners = new Map<string, (event: object) => void>();
  const children: FakeElement[] = [];
  return {
    children,
    textContent: '',
    isConnected: true,
    setAttribute: () => {},
    classList: { toggle: () => {} },
    append: (...more) => void children.push(...more),
    appendChild: (more) => void children.push(more),
    addEventListener: (type, handler) => void listeners.set(type, handler),
    send: (type, event = {}) => listeners.get(type)?.({ preventDefault: () => {}, ...event }),
  };
}

describe('the buttons for the wheel', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('window', { setTimeout: globalThis.setTimeout });
    vi.stubGlobal('document', { createElement: fakeElement });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  /** The top wheel button, and every notch it has asked for. */
  const button = () => {
    const turned: number[] = [];
    const keys = renderFingerKeys(
      { wheel: { label: 'Brush' } },
      () => {},
      (notches) => turned.push(notches),
    ) as unknown as FakeElement;
    const up = keys.children[0].children[0];
    const press = (which = 0) => up.send('pointerdown', { button: which });
    /** A click: a pointer's counts itself, and a keyboard's or a script's is 0. */
    const click = (detail: number) => up.send('click', { detail });
    return { up, press, click, turned };
  };

  it('turns once for a press and the click that ends it', () => {
    const { up, press, click, turned } = button();
    press();
    up.send('pointerup');
    click(1);
    expect(turned).toEqual([-1]);
  });

  it('turns for a click from the keyboard soon after a cancelled touch', () => {
    const { up, press, click, turned } = button();
    press();
    up.send('pointercancel');
    vi.advanceTimersByTime(100);
    click(0);
    expect(turned).toEqual([-1, -1]);
  });

  it('turns once for a mouse that leaves, waits, comes back and lets go', () => {
    const { up, press, click, turned } = button();
    press();
    up.send('pointerleave');
    vi.advanceTimersByTime(2000);
    up.send('pointerup');
    click(1);
    expect(turned).toEqual([-1]);
  });

  it('repeats while it is held, and stops when let go', () => {
    const { up, press, turned } = button();
    press();
    vi.advanceTimersByTime(400 + 110 * 2);
    up.send('pointerup');
    vi.advanceTimersByTime(2000);
    expect(turned).toEqual([-1, -1, -1, -1]);
  });

  it('does nothing for the right button', () => {
    const { press, turned } = button();
    press(2);
    vi.advanceTimersByTime(2000);
    expect(turned).toEqual([]);
  });
});
