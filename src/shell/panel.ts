import { clickOver, giveToward, knobClick } from '@sdk';
import type { Control, PanelStyle, ParamStore, ParamValue, RangeControl } from '@sdk';
import {
  marksOf,
  nudged,
  nudgeOf,
  placeOf,
  snapToStep,
  SPRING_BACK,
  SPRING_HOLD,
  springBack,
  stepOf,
} from './range';

/**
 * Renders the control panel for a toy from its declared controls.
 *
 * This is the payoff of the declarative control schema: a contributor writes a
 * `controls` array and gets a working, styled, two-way-bound panel without
 * writing any DOM. Widgets are pointer-first, with generous hit targets.
 *
 * It comes in three styles: a column at the side, or a dock along the bottom
 * with bars or with dials. The styles sit beside the toy, never over it.
 */
export const PANEL_STYLES: readonly { style: PanelStyle; label: string; help: string }[] = [
  { style: 'bar', label: 'Bar', help: 'Controls along the bottom' },
  { style: 'dials', label: 'Dials', help: 'Dials along the bottom' },
  { style: 'column', label: 'Side', help: 'Controls in a column at the side' },
];

/**
 * The shape of a window, as far as a panel cares: room for any style, too
 * narrow for a column at the side, which is a phone held upright, or too short
 * for a dock along the bottom, which is a phone on its side.
 */
export type Room = 'roomy' | 'upright' | 'sideways';

/** No wider than this, in CSS pixels, and a column at the side leaves a toy under 300 across. */
const NARROW = 520;
/** No taller than this, and a dock along the bottom leaves one about as shallow. Every phone on its side. */
const SHORT = 440;

export function roomOf(width: number, height: number): Room {
  if (width <= NARROW) return 'upright';
  if (height <= SHORT) return 'sideways';
  return 'roomy';
}

/**
 * The style a toy starts with in a room: its own, unless there is no room for
 * it. Only the starting style gives way. A style somebody picked is theirs,
 * and is kept for the room they picked it in (see memory.ts).
 */
export function panelForRoom(own: PanelStyle, room: Room): PanelStyle {
  if (room === 'upright') return own === 'column' ? 'bar' : own;
  if (room === 'sideways') return 'column';
  return own;
}

export interface PanelOptions {
  accent: string;
  /** How to play, for a style with room to say it. */
  intro: string;
  style: PanelStyle;
  onStyle: (style: PanelStyle) => void;
}

/** A widget, and how to show a value on it that came from somewhere else. */
interface Widget {
  element: HTMLElement;
  /** The value in words, to go beside the name. */
  text?: HTMLElement;
  show: (value: ParamValue) => void;
}

export function createPanel(params: ParamStore, options: PanelOptions): HTMLElement {
  const { accent, intro, style, onStyle } = options;
  const panel = document.createElement('div');
  panel.className = `panel panel-${style} ${style === 'column' ? '' : 'panel-dock'}`;
  panel.style.setProperty('--accent', accent);
  panel.appendChild(buildSwitch(style, onStyle));

  if (style === 'column') {
    const header = document.createElement('div');
    header.className = 'panel-header';
    header.textContent = intro;
    panel.appendChild(header);
  }

  // Each entry knows how to push a store value back into its widget, so
  // params.set() from inside a toy keeps the UI honest.
  const sync = new Map<string, (value: ParamValue) => void>();

  const shown = params.controls.filter((control) => !control.onCanvas);
  for (let i = 0; i < shown.length; i++) {
    const row = buildRow(shown[i], params, style, sync);
    // Two short switches that follow one another share a line in the column,
    // where each would otherwise take a whole one.
    if (style === 'column' && sharesLine(shown[i]) && sharesLine(shown[i + 1])) {
      const pair = document.createElement('div');
      pair.className = 'panel-pair';
      pair.appendChild(row);
      pair.appendChild(buildRow(shown[++i], params, style, sync));
      panel.appendChild(pair);
    } else panel.appendChild(row);
  }

  const unsubscribe = params.subscribe((id, value) => sync.get(id)?.(value));
  // The panel is discarded wholesale on toy switch; drop the subscription with it.
  new MutationObserver((_records, observer) => {
    if (!panel.isConnected) {
      unsubscribe();
      observer.disconnect();
    }
  }).observe(document.body, { childList: true, subtree: true });

  return panel;
}

/** The longest name a switch can have and still say "name: Off" in half the column. */
const HALF_LINE = 11;

const sharesLine = (control: Control | undefined): boolean =>
  control?.type === 'toggle' && control.label.length <= HALF_LINE;

function makeButton(className: string, text: string, onClick: () => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.textContent = text;
  button.addEventListener('click', onClick);
  return button;
}

function buildSwitch(current: PanelStyle, onStyle: (style: PanelStyle) => void): HTMLElement {
  const group = document.createElement('div');
  group.className = 'panel-switch';
  for (const { style, label, help } of PANEL_STYLES) {
    const button = makeButton('panel-button', label, () => {
      if (style !== current) onStyle(style);
    });
    button.title = help;
    button.setAttribute('aria-pressed', String(style === current));
    group.appendChild(button);
  }
  return group;
}

function buildRow(
  control: Control,
  params: ParamStore,
  style: PanelStyle,
  sync: Map<string, (value: ParamValue) => void>,
): HTMLElement {
  const row = document.createElement('div');
  const beside = control.type === 'select' && control.dropdown ? ' panel-row-dropdown' : '';
  row.className = `panel-row panel-row-${control.type}${beside}`;
  if (control.help) row.title = control.help;

  if (control.type === 'action') {
    row.appendChild(
      makeButton('panel-button panel-action', control.label, () => params.trigger(control.id)),
    );
    return row;
  }

  const set = (value: ParamValue): void => params.set(control.id, value);
  const { element, text, show } = buildWidget(control, style, set, () => params.get(control.id));

  // A toggle in the column says its own name, where there is room for it.
  if (control.type !== 'toggle' || style !== 'column') {
    const label = document.createElement('span');
    label.className = 'panel-label';
    label.textContent = control.label;
    if (text) label.append(' ', text);
    row.appendChild(label);
  }
  row.appendChild(element);

  sync.set(control.id, show);
  show(params.get(control.id));
  return row;
}

function buildWidget(
  control: Exclude<Control, { type: 'action' }>,
  style: PanelStyle,
  set: (value: ParamValue) => void,
  get: () => ParamValue,
): Widget {
  switch (control.type) {
    case 'range':
      if (style === 'dials') return buildDial(control, set, () => Number(get()));
      return buildSlider(control, set, () => Number(get()), style === 'column');

    case 'toggle': {
      const button = makeButton('panel-button', '', () => set(!get()));
      button.setAttribute('aria-label', control.label);
      return {
        element: button,
        show: (value) => {
          const state = value ? 'On' : 'Off';
          button.textContent = style === 'column' ? `${control.label}: ${state}` : state;
          button.setAttribute('aria-pressed', String(Boolean(value)));
        },
      };
    }

    case 'select': {
      if (style !== 'column' || control.dropdown) return buildSelect(control, set);
      // Every choice in view, one click away.
      const grid = document.createElement('div');
      const long = control.options.some((option) => option.label.length > 8);
      grid.className = `panel-choices ${long ? 'panel-choices-wide' : ''}`;
      const buttons = control.options.map((option) => {
        const button = makeButton('panel-button', option.label, () => set(option.value));
        grid.appendChild(button);
        return { button, value: option.value };
      });
      return {
        element: grid,
        show: (value) => {
          for (const each of buttons) {
            each.button.setAttribute('aria-pressed', String(each.value === value));
          }
        },
      };
    }

    case 'color': {
      const input = document.createElement('input');
      input.type = 'color';
      input.className = 'panel-color';
      input.setAttribute('aria-label', control.label);
      input.addEventListener('input', () => set(input.value));
      return { element: input, show: (value) => (input.value = String(value)) };
    }
  }
}

function buildSelect(
  control: Extract<Control, { type: 'select' }>,
  set: (value: ParamValue) => void,
): Widget {
  const select = document.createElement('select');
  select.className = 'panel-select';
  select.setAttribute('aria-label', control.label);
  for (const option of control.options) {
    const element = document.createElement('option');
    element.value = option.value;
    element.textContent = option.label;
    select.appendChild(element);
  }
  select.addEventListener('change', () => set(select.value));
  return { element: select, show: (value) => (select.value = String(value)) };
}

/** A value as the panel writes it: to the step's own precision, so 0.30000000000000004 never shows. */
function readout(control: RangeControl, value: number): string {
  const step = stepOf(control);
  const decimals = step >= 1 ? 0 : Math.min(3, String(step).split('.')[1]?.length ?? 2);
  return `${value.toFixed(decimals)}${control.unit ?? ''}`;
}

const shareOf = ({ min, max }: RangeControl, value: number): number =>
  max > min ? (value - min) / (max - min) : 0;

/**
 * The spring of a sprung range (see `springs` in the SDK). `hold` while a hand
 * is on the control, `letGo` when it comes off, and `tap` for a push that has
 * no letting go: a click, a key or a wheel notch. One that is not sprung has
 * the same three, and they do nothing.
 */
function springOf(
  control: RangeControl,
  set: (value: number) => void,
  get: () => number,
): { hold: () => void; letGo: () => void; tap: () => void } {
  if (!control.springs) return { hold() {}, letGo() {}, tap() {} };
  let frame = 0;
  let timer = 0;
  const hold = (): void => {
    cancelAnimationFrame(frame);
    window.clearTimeout(timer);
    frame = timer = 0;
  };
  const back = (): void => {
    const from = get();
    const started = performance.now();
    const step = (): void => {
      const share = (performance.now() - started) / SPRING_BACK;
      set(springBack(control, from, share));
      frame = share < 1 ? requestAnimationFrame(step) : 0;
    };
    frame = requestAnimationFrame(step);
  };
  return {
    hold,
    letGo() {
      hold();
      back();
    },
    tap() {
      hold();
      timer = window.setTimeout(back, SPRING_HOLD);
    },
  };
}

/** A bar to fill by clicking or dragging anywhere along it, with buttons either side if wanted. */
function buildSlider(
  control: RangeControl,
  set: (value: number) => void,
  get: () => number,
  withButtons: boolean,
): Widget {
  const slider = document.createElement('div');
  slider.className = 'panel-slider';
  const input = document.createElement('input');
  input.type = 'range';
  input.min = String(control.min);
  input.max = String(control.max);
  input.step = String(stepOf(control));
  input.setAttribute('aria-label', control.label);
  input.addEventListener('input', () => set(Number(input.value)));
  const spring = springOf(control, set, get);
  if (control.springs) {
    // Held by the pointer or by a key, and when it was last let go.
    let held = false;
    let letGoAt = -Infinity;
    // The finger or button on it. Another one lifting somewhere else is not a release.
    let owner: number | undefined;
    const lift = (event: PointerEvent): void => {
      if (event.pointerId === owner) letGo();
    };
    const letGo = (): void => {
      if (!held) return;
      held = false;
      owner = undefined;
      window.removeEventListener('pointerup', lift);
      window.removeEventListener('pointercancel', lift);
      letGoAt = performance.now();
      spring.letGo();
    };
    const hold = (): void => {
      held = true;
      spring.hold();
    };
    input.addEventListener('pointerdown', (event) => {
      owner = event.pointerId;
      hold();
      // The button may come up anywhere, and only the window is sure to hear it.
      window.addEventListener('pointerup', lift);
      window.addEventListener('pointercancel', lift);
    });
    // A key held down pushes further with each repeat, and is let go like a hand.
    input.addEventListener('keydown', hold);
    input.addEventListener('keyup', letGo);
    input.addEventListener('blur', letGo);
    // Anything else that moves it has no letting go to hear of: it is a short
    // push. A hand or a key that has just let go says so itself, a moment later.
    input.addEventListener('change', () => {
      if (!held && performance.now() - letGoAt > 100) spring.tap();
    });
  }
  const text = document.createElement('span');
  text.className = 'panel-readout';
  slider.appendChild(input);

  const show = (value: ParamValue): void => {
    input.value = String(value);
    text.textContent = readout(control, Number(value));
    slider.style.setProperty('--share', String(shareOf(control, Number(value))));
  };
  if (!withButtons) return { element: slider, text, show };

  // Finer than a dial's clicks: here is where a value between two of them is set.
  const nudge = (way: number) => (): void => {
    set(snapToStep(control, get() + way * nudgeOf(control)));
    spring.tap();
  };
  const less = makeButton('panel-button panel-nudge', '\u2212', nudge(-1));
  less.setAttribute('aria-label', `Less ${control.label}`);
  const more = makeButton('panel-button panel-nudge', '+', nudge(1));
  more.setAttribute('aria-label', `More ${control.label}`);
  const element = document.createElement('div');
  element.className = 'panel-stepper';
  element.append(less, slider, more);
  return { element, text, show };
}

/** The dial turns through 270 degrees, from the lower left round over the top. */
const DIAL_FROM = Math.PI * 0.75;
const DIAL_SWEEP = Math.PI * 1.5;
/**
 * CSS pixels of drag, up or to the right, from one end of a dial to the other, and
 * the least from one mark to the next. Any closer and the clicks run together.
 */
const DIAL_DRAG = 150;
const DIAL_APART = 12;
/** A press that moves less than this, in CSS pixels, is a click. */
const DIAL_CLICK = 4;

/**
 * A dial. Drag it up or right for more and down or left for less, roll the
 * wheel over it, or click its right or left half for a little more or less. The
 * marks inside the arc are the positions it clicks between; the default's is brighter.
 */
function buildDial(control: RangeControl, set: (value: number) => void, get: () => number): Widget {
  const at = (angle: number, r: number): string =>
    `${(32 + r * Math.cos(angle)).toFixed(2)} ${(32 + r * Math.sin(angle)).toFixed(2)}`;
  const arc = (share: number): string => {
    const end = DIAL_FROM + DIAL_SWEEP * Math.max(share, 0.004);
    return `M${at(DIAL_FROM, 28)}A28 28 0 ${share > 2 / 3 ? 1 : 0} 1 ${at(end, 28)}`;
  };

  const home = snapToStep(control, control.default);
  const marks = marksOf(control);
  const apart = Math.max(DIAL_APART, DIAL_DRAG / Math.max(1, marks.length - 1));
  const drawn = marks.map((value) => {
    const angle = DIAL_FROM + DIAL_SWEEP * shareOf(control, value);
    const kind = value === home ? 'panel-dial-tick panel-dial-home' : 'panel-dial-tick';
    return `<path class="${kind}" d="M${at(angle, 23)}L${at(angle, 25.4)}" />`;
  });

  const element = document.createElement('div');
  element.className = 'panel-dial';
  element.tabIndex = 0;
  element.setAttribute('role', 'slider');
  element.setAttribute('aria-label', control.label);
  element.setAttribute('aria-valuemin', String(control.min));
  element.setAttribute('aria-valuemax', String(control.max));
  element.innerHTML = `
    <svg viewBox="0 0 64 60" width="62" height="58" aria-hidden="true">
      <path class="panel-dial-track" d="${arc(1)}" />
      <path class="panel-dial-value" />
      ${drawn.join('')}
      <circle class="panel-dial-cap" cx="32" cy="32" r="21.5" />
      <path class="panel-dial-mark" d="M32 24V14" />
    </svg>
  `;
  const text = document.createElement('span');
  text.className = 'panel-readout';
  const filled = element.querySelector('.panel-dial-value');
  const mark = element.querySelector<SVGElement>('.panel-dial-mark');
  const ticks = [...element.querySelectorAll('.panel-dial-tick')];
  let give = 0;
  /** Point the mark at the value, and a little past it toward a hand that is turning it. */
  const point = (): void => {
    const share = shareOf(control, get()) + give;
    if (mark) mark.style.transform = `rotate(${(share * 270 - 135).toFixed(2)}deg)`;
  };
  const spring = springOf(control, set, get);
  const letGo = (): void => {
    held = -1;
    give = 0;
    point();
    spring.letGo();
  };

  const nudge = (way: number): void => {
    const next = nudged(control, get(), way);
    // A hand still on it is holding it there, and the spring waits for that.
    if (held === -1) spring.tap();
    if (next === get()) return;
    set(next);
    knobClick(way > 0);
  };
  let held = -1;
  let fromX = 0;
  let fromY = 0;
  let fromPlace = 0;
  let moved = false;
  element.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    held = event.pointerId;
    element.setPointerCapture(held);
    spring.hold();
    fromX = event.clientX;
    fromY = event.clientY;
    fromPlace = placeOf(marks, get());
    moved = false;
  });
  element.addEventListener('pointermove', (event) => {
    if (event.pointerId !== held) return;
    const right = event.clientX - fromX;
    const up = fromY - event.clientY;
    if (Math.hypot(right, up) >= DIAL_CLICK) moved = true;
    if (!moved) return;
    const last = marks.length - 1;
    const travel = fromPlace + (right + up) / apart;
    const hand = Math.min(last, Math.max(0, travel));
    const rest = placeOf(marks, get());
    // The click is judged on the travel and the ends applied after. A value
    // between marks can be nearer an end than the travel a click takes, so a
    // hand held inside the ends could never pull it there.
    const to = Math.min(last, Math.max(0, clickOver(travel, rest)));
    // Left alone until it clicks, so a value from between two marks is not lost.
    if (to !== rest) {
      set(marks[to]);
      knobClick(to > rest);
    }
    give = last > 0 ? giveToward(hand, to) / last : 0;
    point();
  });
  element.addEventListener('pointerup', (event) => {
    if (event.pointerId !== held) return;
    letGo();
    if (moved) return;
    const box = element.getBoundingClientRect();
    nudge(event.clientX < box.left + box.width / 2 ? -1 : 1);
  });
  element.addEventListener('pointercancel', letGo);
  element.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      if (event.deltaY === 0) return;
      nudge(event.deltaY < 0 ? 1 : -1);
      if (held === -1) return;
      // A hand holding it drags on from here, or it would pull the dial back.
      fromX = event.clientX;
      fromY = event.clientY;
      fromPlace = placeOf(marks, get());
      // And it has been turned already: letting go is not a click as well.
      moved = true;
    },
    { passive: false },
  );
  element.addEventListener('keydown', (event) => {
    const way = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[event.key];
    if (way === undefined) return;
    event.preventDefault();
    nudge(way);
  });

  return {
    element,
    text,
    show: (value) => {
      const share = shareOf(control, Number(value));
      text.textContent = readout(control, Number(value));
      element.setAttribute('aria-valuenow', String(value));
      filled?.setAttribute('d', arc(share));
      ticks.forEach((tick, i) =>
        tick.classList.toggle('panel-dial-at', marks[i] === Number(value)),
      );
      point();
    },
  };
}
