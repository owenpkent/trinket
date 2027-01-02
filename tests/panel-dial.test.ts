import { afterEach, describe, expect, it, vi } from 'vitest';
import { createParamStore } from '../src/sdk/params';
import { createPanel } from '../src/shell/panel';
import cradle from '../src/toys/newtons-cradle';

/** As much of an element as the panel touches, with its listeners kept to be called. */
interface Fake {
  attributes: Map<string, string>;
  listeners: Map<string, (event: unknown) => void>;
  children: Fake[];
  [key: string]: unknown;
}

function fakeElement(): Fake {
  const attributes = new Map<string, string>();
  const listeners = new Map<string, (event: unknown) => void>();
  const children: Fake[] = [];
  return {
    attributes,
    listeners,
    children,
    className: '',
    style: { setProperty: () => {} },
    classList: { toggle: () => {} },
    appendChild: (child: Fake) => children.push(child),
    append: (...added: Fake[]) => children.push(...added),
    setAttribute: (name: string, value: string) => attributes.set(name, value),
    addEventListener: (type: string, handler: (event: unknown) => void) =>
      listeners.set(type, handler),
    querySelector: () => null,
    querySelectorAll: () => [],
    setPointerCapture: () => {},
  };
}
const find = (element: Fake, label: string): Fake | undefined => {
  // Text appended beside an element is a child too, and has neither of these.
  if (element.attributes?.get('aria-label') === label) return element;
  for (const child of element.children ?? []) {
    const found = find(child, label);
    if (found) return found;
  }
  return undefined;
};

function stubPanel(): void {
  vi.stubGlobal('document', { createElement: fakeElement, body: {} });
  vi.stubGlobal(
    'MutationObserver',
    class {
      observe(): void {}
    },
  );
}

describe('a dropdown in the side column', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('follows the selected value in both directions', () => {
    stubPanel();
    const params = createParamStore([
      {
        id: 'tool',
        type: 'select',
        label: 'Tool',
        dropdown: true,
        default: 'pen',
        options: [
          { value: 'pen', label: 'Pen' },
          { value: 'brush', label: 'Brush' },
        ],
      },
    ]);
    const panel = createPanel(params, {
      accent: '#fff',
      intro: '',
      style: 'column',
      onStyle: () => {},
    });
    const menu = find(panel as unknown as Fake, 'Tool')!;
    expect(menu.value).toBe('pen');
    menu.value = 'brush';
    menu.listeners.get('change')!({});
    expect(params.get('tool')).toBe('brush');
    params.reset();
    expect(menu.value).toBe('pen');
  });
});

describe('switches in the side column', () => {
  afterEach(() => vi.unstubAllGlobals());

  const switches = (...labels: string[]) =>
    createParamStore(
      labels.map((label, i) => ({ id: `s${i}`, type: 'toggle' as const, label, default: false })),
    );
  const open = (params: ReturnType<typeof createParamStore>, style: 'column' | 'bar') =>
    createPanel(params, { accent: '#fff', intro: '', style, onStyle: () => {} }) as unknown as Fake;
  const pairs = (panel: Fake) =>
    (panel.children ?? []).filter((child) => child.className === 'panel-pair');

  it('puts two short ones on a line, and gives a long or odd one its own', () => {
    stubPanel();
    const panel = open(
      switches('Marble', 'Black light', 'Cleaner', 'See-through pictures'),
      'column',
    );
    const [pair, ...more] = pairs(panel);
    expect(more).toEqual([]);
    expect(pair.children).toHaveLength(2);
    expect(find(pair, 'Marble')).toBeDefined();
    expect(find(pair, 'Black light')).toBeDefined();
    expect(find(pair, 'Cleaner')).toBeUndefined();
    expect(find(panel, 'Cleaner')).toBeDefined();
    expect(find(panel, 'See-through pictures')).toBeDefined();
  });

  it('still works each switch of a pair', () => {
    stubPanel();
    const params = switches('Marble', 'Black light');
    const panel = open(params, 'column');
    find(panel, 'Black light')!.listeners.get('click')!({});
    expect(params.get('s1')).toBe(true);
    expect(params.get('s0')).toBe(false);
  });

  it('keeps each to itself in the bar', () => {
    stubPanel();
    expect(pairs(open(switches('Marble', 'Black light'), 'bar'))).toEqual([]);
  });
});

/** Open the panel as dials with Air set, and hand back its Air dial to work. */
const openAir = (from: number) => {
  stubPanel();
  const params = createParamStore(cradle.controls ?? []);
  params.set('air', from);
  const panel = createPanel(params, {
    accent: '#fff',
    intro: '',
    style: 'dials',
    onStyle: () => {},
  });
  const dial = find(panel as unknown as Fake, 'Air')!;
  // Opening the panel leaves a value from between two marks as it was.
  expect(params.get('air')).toBe(from);
  /** A pointer or wheel event, this far up the screen from where the drags start. */
  const send = (type: string, up: number, deltaY = 0): void =>
    dial.listeners.get(type)!({
      button: 0,
      pointerId: 1,
      clientX: 0,
      clientY: -up,
      deltaY,
      preventDefault: () => {},
    });
  /** Move the held pointer between these heights, a pixel at a time. */
  const drag = (start: number, end: number): void => {
    for (let at = start; at !== end;) send('pointermove', (at += Math.sign(end - start)));
  };
  return { send, drag, value: () => Number(params.get('air')) };
};

/** Set Air, open the panel as dials, and drag its Air dial this far up the screen. */
const dragAir = (from: number, up: number): number => {
  const { send, drag, value } = openAir(from);
  send('pointerdown', 0);
  drag(0, up);
  send('pointerup', up);
  return value();
};

describe('a panel dial set between two marks', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('can be dragged down to the bottom end', () => {
    expect(dragAir(0.05, -300)).toBe(0);
  });

  it('can be dragged up to the top end', () => {
    expect(dragAir(0.95, 300)).toBe(1);
  });

  it('keeps its value through a drag too short to click', () => {
    expect(dragAir(0.05, -5)).toBe(0.05);
    expect(dragAir(0.95, 5)).toBe(0.95);
  });
});

describe('the wheel over a panel dial that is being held', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('stays turned as the hand moves, and the hand drags on from there', () => {
    const { send, drag, value } = openAir(0.15);
    send('pointerdown', 0);
    drag(0, 30);
    expect(value()).toBe(0.35);
    send('wheel', 30, -100);
    expect(value()).toBe(0.45);
    drag(30, 32);
    expect(value()).toBe(0.45);
    drag(32, 45);
    expect(value()).toBe(0.55);
  });

  it('is not also a click when the hand lets go without moving', () => {
    const { send, value } = openAir(0.15);
    send('pointerdown', 0);
    send('wheel', 0, -100);
    expect(value()).toBe(0.25);
    send('pointerup', 0);
    expect(value()).toBe(0.25);
  });
});

describe('a sprung slider under two fingers', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('springs back only when the finger that holds it lifts', () => {
    stubPanel();
    const heard = new Map<string, (event: unknown) => void>();
    let frames = 0;
    vi.stubGlobal('window', {
      addEventListener: (type: string, handler: (event: unknown) => void) =>
        heard.set(type, handler),
      removeEventListener: (type: string) => heard.delete(type),
      setTimeout: () => 0,
      clearTimeout: () => {},
    });
    vi.stubGlobal('requestAnimationFrame', () => ++frames);
    vi.stubGlobal('cancelAnimationFrame', () => {});
    const params = createParamStore([
      { id: 'speed', type: 'range', label: 'Speed', min: -10, max: 10, default: 0, springs: true },
    ]);
    const panel = createPanel(params, {
      accent: '#fff',
      intro: '',
      style: 'column',
      onStyle: () => {},
    });
    const lever = find(panel as unknown as Fake, 'Speed')!;
    lever.listeners.get('pointerdown')!({ pointerId: 1 });
    heard.get('pointerup')!({ pointerId: 2 });
    heard.get('pointercancel')!({ pointerId: 2 });
    expect(frames).toBe(0);
    heard.get('pointerup')!({ pointerId: 1 });
    expect(frames).toBe(1);
    expect(heard.size).toBe(0);
  });
});
