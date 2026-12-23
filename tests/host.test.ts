import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountToy } from '../src/shell/host';
import { defineToy, type ToyContext } from '../src/sdk/types';

/**
 * The host needs a document, a window and a ResizeObserver. A few fakes are
 * enough to drive it, and these cases cover failures that only appear when the
 * host and a toy work together.
 */
describe('toy host', () => {
  let box = { width: 1100, height: 720 };
  let ratio = 1;
  let resizeCallback: () => void = () => {};
  let now = 0;

  beforeEach(() => {
    box = { width: 1100, height: 720 };
    ratio = 1;
    now = 0;
    const canvas = {
      width: 0,
      height: 0,
      className: '',
      style: {} as Record<string, string>,
      addEventListener: () => {},
      removeEventListener: () => {},
      getContext: () => ({}),
      getBoundingClientRect: () => ({ left: 0, top: 0, ...box }),
      remove: () => {},
    };
    vi.stubGlobal('document', {
      createElement: () => canvas,
      addEventListener: () => {},
      removeEventListener: () => {},
      hidden: false,
    });
    vi.stubGlobal('window', {
      get devicePixelRatio() {
        return ratio;
      },
    });
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: () => void) {
          resizeCallback = cb;
        }
        observe() {}
        disconnect() {}
      },
    );
    vi.stubGlobal('requestAnimationFrame', () => 1);
    vi.stubGlobal('cancelAnimationFrame', () => {});
    vi.stubGlobal('performance', { now: () => now });
    containerFor = () => ({
      appendChild: () => {},
      getBoundingClientRect: () => ({ left: 0, top: 0, ...box }),
    });
  });

  afterEach(() => vi.unstubAllGlobals());

  let containerFor: () => unknown;

  const mount = (
    setup: (ctx: ToyContext) => { render(): void; resize?(): void; dispose?(): void },
  ) => {
    const toy = defineToy({
      id: 'host-test',
      name: 'Host test',
      blurb: 'test',
      author: 'test',
      accent: '#fff',
      surface: '2d',
      controls: [{ type: 'action', id: 'poke', label: 'Poke' }],
      setup: setup as never,
    });
    return mountToy(containerFor() as HTMLElement, toy);
  };

  it('tells the toy when zoom changes the layout but not the buffer', () => {
    let resizes = 0;
    let seen: ToyContext | null = null;
    const host = mount((ctx) => {
      seen = ctx;
      return { render: () => {}, resize: () => resizes++ };
    });
    expect([seen!.width, seen!.height, seen!.dpr]).toEqual([1100, 720, 1]);

    // 125% zoom: the viewport is 880x576 CSS pixels at ratio 1.25, so the
    // buffer stays 1100x720 while the CSS size and the ratio both change.
    box = { width: 880, height: 576 };
    ratio = 1.25;
    resizeCallback();
    expect(resizes).toBe(1);
    expect([seen!.width, seen!.height]).toEqual([1100, 720]);
    expect([seen!.cssWidth, seen!.cssHeight, seen!.dpr]).toEqual([880, 576, 1.25]);
    expect(host.canvas.style.width).toBe('880px');

    // Nothing changed, so nothing is announced.
    resizeCallback();
    expect(resizes).toBe(1);
    host.dispose();
  });

  it('gives each setup its own action handlers and clock after Reset', () => {
    let alive = 0;
    let fired = 0;
    const times: number[] = [];
    const host = mount((ctx) => {
      times.push(ctx.time);
      alive++;
      // Deliberately never unsubscribes: the host must not let it leak.
      ctx.params.onAction('poke', () => fired++);
      return { render: () => {}, dispose: () => alive-- };
    });

    now = 5000;
    host.reset();
    now = 9000;
    host.reset();
    expect(alive).toBe(1);

    host.params.trigger('poke');
    expect(fired).toBe(1);
    // Each setup started its own clock at zero.
    expect(times).toEqual([0, 0, 0]);
    host.dispose();
  });
});
