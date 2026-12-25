import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountToy } from '../src/shell/host';
import { defineToy, type ToyContext, type ToyInstance } from '../src/sdk/types';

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
  let frame: (now: number) => void = () => {};
  let removed = 0;
  let disconnected = 0;

  beforeEach(() => {
    box = { width: 1100, height: 720 };
    ratio = 1;
    now = 0;
    removed = 0;
    disconnected = 0;
    const canvas = {
      width: 0,
      height: 0,
      className: '',
      style: {} as Record<string, string>,
      addEventListener: () => {},
      removeEventListener: () => {},
      getContext: () => ({}),
      getBoundingClientRect: () => ({ left: 0, top: 0, ...box }),
      remove: () => removed++,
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
        disconnect() {
          disconnected++;
        }
      },
    );
    vi.stubGlobal('requestAnimationFrame', (cb: (now: number) => void) => {
      frame = cb;
      return 1;
    });
    vi.stubGlobal('cancelAnimationFrame', () => {});
    vi.stubGlobal('performance', { now: () => now });
    containerFor = () => ({
      appendChild: () => {},
      getBoundingClientRect: () => ({ left: 0, top: 0, ...box }),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  let containerFor: () => unknown;

  const mount = (setup: (ctx: ToyContext) => ToyInstance, onFailure?: (error: unknown) => void) => {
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
    return mountToy(containerFor() as HTMLElement, toy, onFailure);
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

  it('takes a picture of a frame drawn for it, or the one the toy hands over', () => {
    const order: string[] = [];
    const drawImage = (): number => order.push('copied');
    document.createElement('canvas').getContext = (() => ({ drawImage })) as never;
    const plain = mount(() => ({ render: () => order.push('drawn') }));
    expect(plain.picture()).toMatchObject({ width: 1100, height: 720 });
    expect(order).toEqual(['drawn', 'copied']);
    plain.dispose();
    expect(() => plain.picture()).toThrow('not running');

    const own = {} as HTMLCanvasElement;
    const answers = [own, null];
    const host = mount(() => ({ render: () => {}, picture: () => answers.shift() ?? null }));
    expect(host.picture()).toBe(own);
    expect(host.picture()).toBeNull();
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

  const boom = (): never => {
    throw new Error('boom');
  };

  it('ends the toy once, and reports it, whichever hook throws', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    type Host = ReturnType<typeof mount>;
    const cases: Array<[string, Partial<ToyInstance>, (host: Host) => void]> = [
      ['update', { update: boom }, () => {}],
      ['render', { render: boom }, () => {}],
      [
        'resize',
        { resize: boom },
        () => {
          box = { width: 500, height: 400 };
          resizeCallback();
        },
      ],
      ['action', {}, (host) => host.params.trigger('poke')],
      // Reset disposes the old instance first, and that can fail as well.
      ['dispose', { dispose: boom }, (host) => host.reset()],
    ];
    for (const [name, hooks, provoke] of cases) {
      box = { width: 1100, height: 720 };
      now = 0;
      removed = 0;
      disconnected = 0;
      let updates = 0;
      const failures: unknown[] = [];
      const host = mount(
        (ctx) => {
          if (name === 'action') ctx.params.onAction('poke', boom);
          return { update: () => updates++, render: () => {}, ...hooks };
        },
        (error) => failures.push(error),
      );
      provoke(host);
      for (let i = 1; i <= 30; i++) frame(i * 100);
      expect([name, failures.length]).toEqual([name, 1]);
      expect(String(failures[0])).toContain('boom');
      expect([name, removed, disconnected, host.loop.running]).toEqual([name, 1, 1, false]);
      expect(updates).toBeLessThanOrEqual(6);
      // The shell disposes it too on the way out, which must be harmless.
      host.dispose();
      expect(removed).toBe(1);
    }
  });

  it('gives everything back when setup throws, at first or on Reset', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => mount(boom)).toThrow('boom');
    expect([removed, disconnected]).toEqual([1, 1]);

    let setups = 0;
    const failures: unknown[] = [];
    const host = mount(
      () => (setups++ === 0 ? { render: () => {} } : boom()),
      (error) => failures.push(error),
    );
    host.reset();
    expect([failures.length, removed, host.loop.running]).toEqual([1, 2, false]);
  });
});
