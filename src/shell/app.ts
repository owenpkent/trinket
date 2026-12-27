import {
  allToys,
  createParamStore,
  getToy,
  type MouseUse,
  type PanelStyle,
  type ParamStore,
  type ToyDefinition,
} from '@sdk';
import markUrl from '../../assets/icon.svg';
import { isAlwaysOnTop, isDesktop, toggleAlwaysOnTop } from './desktop';
import { mountToy, type ToyHost } from './host';
import {
  forgetSettings,
  forgetToy,
  lastToy,
  recallPanel,
  recallSettings,
  rememberPanel,
  rememberSettings,
  trackToy,
} from './memory';
import { createPanel, panelForRoom, roomOf, type Room } from './panel';
import { downloadPicture } from './picture';
import { routeId } from './route';
import { renderSoundButton, startSound } from './sound-switch';

/**
 * The shell: a shelf of toys, and a stage that runs one at a time.
 *
 * Routing is the URL hash, so #/lava-lamp deep links straight into a toy.
 * Opened with no hash at all, it goes back to where it was closed.
 */
export function startApp(root: HTMLElement): void {
  root.innerHTML = '';
  root.className = 'app';

  const stage = document.createElement('main');
  stage.className = 'stage';
  root.appendChild(stage);

  let host: ToyHost | null = null;
  let panelOpen = true;
  // Puts the open toy's controls right for the window as it is now.
  let settlePanel: (() => void) | null = null;
  const nowOpen = trackToy();
  startSound();

  const teardown = (): void => {
    host?.dispose();
    host = null;
    settlePanel = null;
    stage.innerHTML = '';
    stage.className = 'stage';
    stage.style.removeProperty('--accent');
    stage.style.removeProperty('--dock-height');
    delete stage.dataset.panel;
  };

  const showShelf = (): void => {
    teardown();
    nowOpen('');
    document.title = 'Trinket';
    stage.classList.add('stage-shelf');
    stage.appendChild(renderShelf());
  };

  const showToy = (definition: ToyDefinition): void => {
    teardown();
    document.title = `${definition.name} | Trinket`;
    stage.classList.add('stage-toy');
    stage.style.setProperty('--accent', definition.accent);
    applyPanelState();

    const surface = document.createElement('div');
    surface.className = 'toy-surface';
    stage.appendChild(surface);

    // A toy that breaks must not break again at every launch, and the setting
    // that did it may be one of its own, so both are forgotten. Whether it
    // broke starting or running, nothing has hold of it now and its controls
    // would do nothing, so the whole stage goes.
    const giveUp = (title: string, error: unknown): void => {
      teardown();
      stage.classList.add('stage-toy');
      stage.style.setProperty('--accent', definition.accent);
      nowOpen('');
      forgetToy(definition.id);
      forgetSettings(definition.id);
      stage.appendChild(renderFailure(title, error));
    };

    const reset = (): void => {
      // Not left to the change events: a control already at its default sends none.
      forgetSettings(definition.id);
      host?.reset();
    };

    let params: ParamStore;
    try {
      params = createParamStore(definition.controls ?? []);
      for (const [id, value] of recallSettings(definition.id, definition.controls)) {
        params.set(id, value);
      }
      // The controls go in first and are measured, and only then is there a
      // toy to give a size to. A toy told a size it will not keep can be
      // changed by it for good, so it is only ever told one it will.
      settlePanel = renderToyChrome(stage, definition, params, {
        picture: () => host?.picture() ?? null,
        finger: (right) => host?.finger(right),
        turn: (notches) => host?.turn(notches),
        reset,
        isPanelOpen: () => panelOpen,
        setPanelOpen,
      });
      host = mountToy(
        surface,
        definition,
        (error) => giveUp(`${definition.name} stopped working`, error),
        params,
      );
    } catch (error) {
      giveUp(`${definition.name} could not start`, error);
      return;
    }
    nowOpen(definition.id);
    rememberSettings(definition.id, params);
  };

  const setPanelOpen = (open: boolean): void => {
    panelOpen = open;
    applyPanelState();
  };

  const applyPanelState = (): void => {
    stage.classList.toggle('panel-open', panelOpen);
  };

  const route = (): void => {
    const id = routeId(window.location.hash);
    if (!id) {
      showShelf();
      return;
    }
    const definition = getToy(id);
    if (!definition) {
      // An unknown id is almost always a stale link; fall back rather than error.
      window.location.hash = '';
      showShelf();
      return;
    }
    showToy(definition);
  };

  // A link to the shelf or to a toy has a hash. A plain launch has none.
  if (window.location.hash === '' && getToy(lastToy())) {
    window.history.replaceState(null, '', `#/${lastToy()}`);
  }
  window.addEventListener('hashchange', route);
  // A window that changes size says so here before any ResizeObserver hears of
  // it, and the toy's host is one of those. So the controls are settled for
  // the new window by the time the toy measures what is left for it.
  window.addEventListener('resize', () => settlePanel?.());
  watchForFingers();
  route();
}

/**
 * Marks the page once it is known to be touched: when the screen's own pointer
 * is a finger, or the first time a finger lands on it. A laptop with a touch
 * screen is a mouse's until then, and looks as it always did.
 */
function watchForFingers(): void {
  const root = document.documentElement;
  if (window.matchMedia('(pointer: coarse)').matches) {
    root.classList.add('touched');
    return;
  }
  const seen = (event: PointerEvent): void => {
    if (event.pointerType !== 'touch') return;
    root.classList.add('touched');
    window.removeEventListener('pointerdown', seen, true);
  };
  window.addEventListener('pointerdown', seen, true);
}

/**
 * The room there is now, by the viewport the page is laid out in, which is the
 * one the stylesheet's media queries go by. Not `innerWidth`: on a phone that
 * is how much of the page is in view, and for the moment after a turn, while
 * the canvas is still as wide as the screen was, the phone zooms out to show
 * it all and reports a screen 588 wide where it is 390.
 */
const roomNow = (): Room =>
  roomOf(document.documentElement.clientWidth, document.documentElement.clientHeight);

/** What the bar and the buttons of a toy's chrome need from the shell around them. */
interface ChromeNeeds {
  /** What Save picture saves. */
  picture: () => HTMLCanvasElement | null;
  /** Whether one finger is the toy's right button. */
  finger: (right: boolean) => void;
  /** Turn the toy's wheel by whole notches. */
  turn: (notches: number) => void;
  reset: () => void;
  isPanelOpen: () => boolean;
  setPanelOpen: (open: boolean) => void;
}

function renderShelf(): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'shelf';

  const header = document.createElement('header');
  header.className = 'shelf-header';
  header.innerHTML = `
    <div class="shelf-brand">
      <img class="shelf-mark" src="${markUrl}" alt="" width="60" height="60" />
      <h1 class="shelf-title">Trinket</h1>
    </div>
    <p class="shelf-tagline">A shelf of things to fiddle with. Pick one up.</p>
  `;
  wrap.appendChild(header);

  const grid = document.createElement('div');
  grid.className = 'shelf-grid';
  for (const toy of allToys()) {
    grid.appendChild(renderCard(toy));
  }
  wrap.appendChild(grid);

  const footer = document.createElement('footer');
  footer.className = 'shelf-footer';
  footer.innerHTML = `
    <span>Every toy here is one file and a control list.</span>
    <a href="https://github.com/owenpkent/trinket#adding-a-toy" target="_blank" rel="noreferrer">
      Add your own
    </a>
  `;
  wrap.appendChild(footer);

  return wrap;
}

function renderCard(toy: ToyDefinition): HTMLElement {
  const card = document.createElement('a');
  card.className = 'card';
  card.href = `#/${toy.id}`;
  card.style.setProperty('--accent', toy.accent);

  const name = document.createElement('h2');
  name.className = 'card-name';
  name.textContent = toy.name;

  const blurb = document.createElement('p');
  blurb.className = 'card-blurb';
  blurb.textContent = toy.blurb;

  const meta = document.createElement('div');
  meta.className = 'card-meta';
  meta.textContent = toy.author;

  const glow = document.createElement('div');
  glow.className = 'card-glow';
  glow.setAttribute('aria-hidden', 'true');

  card.append(glow, name, blurb, meta);
  return card;
}

/**
 * Puts the bar, the Save picture button and the controls on the stage, before
 * the toy is mounted beside them. Returns what to call when the window has
 * changed size, to put the controls right for it.
 */
function renderToyChrome(
  stage: HTMLElement,
  definition: ToyDefinition,
  params: ParamStore,
  { picture, finger, turn, reset: onReset, isPanelOpen, setPanelOpen }: ChromeNeeds,
): () => void {
  const chrome = document.createElement('div');
  chrome.className = 'chrome';
  // On the stage from the start, so that the controls can be measured as they are made.
  stage.appendChild(chrome);

  chrome.appendChild(renderSaveButton(definition, picture));
  if (definition.mouse) chrome.appendChild(renderFingerKeys(definition.mouse, finger, turn));

  const bar = document.createElement('div');
  bar.className = 'chrome-bar';

  const back = document.createElement('a');
  back.className = 'chrome-button chrome-back';
  back.href = '#/';
  const mark = document.createElement('img');
  mark.className = 'chrome-mark';
  mark.src = markUrl;
  mark.alt = '';
  back.append(mark, 'Shelf');
  back.title = 'Back to the shelf';

  const title = document.createElement('span');
  title.className = 'chrome-title';
  title.textContent = definition.name;
  title.title = definition.blurb;

  const spacer = document.createElement('span');
  spacer.className = 'chrome-spacer';

  const reset = document.createElement('button');
  reset.type = 'button';
  reset.className = 'chrome-button';
  reset.textContent = 'Reset';
  reset.title = 'Restore defaults, forget your settings and start over';
  reset.addEventListener('click', onReset);

  bar.append(back, title, spacer, renderSoundButton());

  // Only the desktop build can pin itself above other windows.
  if (isDesktop()) {
    const pin = document.createElement('button');
    pin.type = 'button';
    pin.className = 'chrome-button';
    pin.textContent = 'Pin';
    pin.title = 'Keep this window above everything else';
    pin.classList.toggle('is-active', isAlwaysOnTop());
    pin.addEventListener('click', () => {
      void toggleAlwaysOnTop().then((pinned) => pin.classList.toggle('is-active', pinned));
    });
    bar.appendChild(pin);
  }

  // A toy with nothing to set here gets no panel and no button for one: its
  // controls, if any, are on its own canvas.
  if (!params.controls.some((control) => !control.onCanvas)) {
    bar.append(reset);
    chrome.appendChild(bar);
    return () => undefined;
  }

  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'chrome-button chrome-toggle';
  toggle.title = 'Show or hide the controls';
  const paintToggle = (): void => {
    toggle.textContent = isPanelOpen() ? 'Hide controls' : 'Controls';
    toggle.classList.toggle('is-active', isPanelOpen());
  };
  toggle.addEventListener('click', () => {
    setPanelOpen(!isPanelOpen());
    // A dock that was hidden could not be measured, and the window may have
    // changed since it last was.
    fitToy();
    paintToggle();
  });
  paintToggle();

  bar.append(reset, toggle);
  chrome.appendChild(bar);

  // The dock is as tall as its controls need, and the toy ends above it.
  const fitToy = (): void => {
    if (!panel || panel.offsetHeight === 0 || stage.dataset.panel === 'column') return;
    stage.style.setProperty('--dock-height', `${panel.offsetHeight}px`);
  };
  // For what changes a dock's height with the window as it is, such as a
  // readout growing a digit and a row wrapping. The window itself is seen to
  // first, by what this returns.
  const fit = new ResizeObserver(fitToy);
  const own = definition.panel ?? 'column';
  let room = roomNow();
  // What has been picked since this toy was opened. Storage can be full or
  // switched off, and a pick still stands for as long as the toy is open.
  const picked = new Map<Room, PanelStyle>();
  const styleFor = (where: Room): PanelStyle =>
    picked.get(where) ?? recallPanel(definition.id, panelForRoom(own, where), where);
  let panel: HTMLElement | null = null;
  const showPanel = (style: PanelStyle): void => {
    stage.dataset.panel = style;
    const next = createPanel(params, {
      accent: definition.accent,
      intro: definition.blurb,
      style,
      onStyle: (pick) => {
        picked.set(room, pick);
        rememberPanel(definition.id, pick, room);
        showPanel(pick);
      },
    });
    fit.disconnect();
    if (panel) panel.replaceWith(next);
    else chrome.appendChild(next);
    panel = next;
    // At once, and not a frame later: a toy squeezed for one frame is not the same after.
    fitToy();
    fit.observe(next);
  };
  showPanel(styleFor(room));

  return () => {
    const now = roomNow();
    if (now === room) {
      // The same style, but a dock is as tall as its rows, and they wrap.
      fitToy();
      return;
    }
    // A phone turned over. Each way up has its own pick, or what there is room for.
    room = now;
    showPanel(styleFor(room));
  };
}

/** How long a wheel button is held before it repeats, and how often it then does. */
const REPEAT_AFTER_MS = 400;
const REPEAT_EVERY_MS = 110;
/** How long after a press lets go its click can still arrive, and be known for its. */
const CLICK_FOLLOWS_MS = 500;

/**
 * Buttons for what a toy does with the right button and the wheel, for a hand
 * with neither. They are on the stage for every such toy and shown only on a
 * screen that is touched (see `watchForFingers`).
 */
function renderFingerKeys(
  mouse: MouseUse,
  finger: (right: boolean) => void,
  turn: (notches: number) => void,
): HTMLElement {
  const keys = document.createElement('div');
  keys.className = 'finger-keys';

  if (mouse.wheel) {
    const { label, up = '+', down = '\u2212' } = mouse.wheel;
    const notch = (text: string, notches: number): HTMLElement => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'finger-key';
      button.textContent = text;
      button.title = `${label}: one notch of the wheel`;
      let timer = 0;
      const stop = (): void => {
        clearTimeout(timer);
        timer = 0;
      };
      const again = (): void => {
        // The toy may have gone while the button was held, and the timer with it.
        if (!button.isConnected) return;
        turn(notches);
        timer = window.setTimeout(again, REPEAT_EVERY_MS);
      };
      // A press is a notch the moment it lands, so that holding can repeat, and
      // the click that ends it is that same notch and is let go by. A click
      // with no press before it is a notch of its own: it is what a keyboard, a
      // switch or a voice sends, and what pressing means to them.
      let clickIsOurs = 0;
      button.addEventListener('pointerdown', () => {
        stop();
        turn(notches);
        clickIsOurs = Infinity;
        timer = window.setTimeout(again, REPEAT_AFTER_MS);
      });
      const release = (): void => {
        stop();
        if (clickIsOurs === Infinity) clickIsOurs = performance.now() + CLICK_FOLLOWS_MS;
      };
      for (const over of ['pointerup', 'pointercancel', 'pointerleave']) {
        button.addEventListener(over, release);
      }
      button.addEventListener('click', () => {
        const ours = performance.now() < clickIsOurs;
        clickIsOurs = 0;
        if (!ours) turn(notches);
      });
      // A long press is a held button here, not a request for a menu.
      button.addEventListener('contextmenu', (event) => event.preventDefault());
      return button;
    };
    const name = document.createElement('span');
    name.className = 'finger-label';
    name.textContent = label;
    const wheel = document.createElement('div');
    wheel.className = 'finger-wheel';
    // The way the wheel itself goes: away from the hand is at the top.
    wheel.append(notch(up, -1), name, notch(down, 1));
    keys.appendChild(wheel);
  }

  if (mouse.right) {
    const swap = document.createElement('button');
    swap.type = 'button';
    swap.className = 'finger-key finger-swap';
    swap.textContent = mouse.right;
    swap.title = `Make one finger do this. Two fingers together always do.`;
    swap.setAttribute('aria-pressed', 'false');
    let on = false;
    swap.addEventListener('click', () => {
      on = !on;
      finger(on);
      swap.classList.toggle('is-active', on);
      swap.setAttribute('aria-pressed', String(on));
    });
    keys.appendChild(swap);
  }

  return keys;
}

/** How long the save button says what came of it. It takes no clicks until then. */
const SAVE_NOTE_MS = 1800;

/** In a corner of its own, well away from Reset, which would lose what was to be saved. */
function renderSaveButton(
  definition: ToyDefinition,
  takePicture: () => HTMLCanvasElement | null,
): HTMLElement {
  const save = document.createElement('button');
  save.type = 'button';
  save.className = 'save-picture';
  save.innerHTML = `
    <svg viewBox="0 0 16 16" width="17" height="17" aria-hidden="true">
      <path d="M8 2v7.5M4.8 6.6 8 9.8l3.2-3.2M2.5 12.5v1h11v-1" />
    </svg>
  `;
  const label = document.createElement('span');
  label.textContent = 'Save picture';
  save.appendChild(label);
  save.title = 'Save a picture of this to your downloads';
  let busy = false;
  save.addEventListener('click', () => {
    // A double click is one picture.
    if (busy) return;
    busy = true;
    const say = (note: string): void => {
      label.textContent = note;
      setTimeout(() => {
        label.textContent = 'Save picture';
        busy = false;
      }, SAVE_NOTE_MS);
    };
    const run = async (): Promise<string> => {
      const picture = takePicture();
      if (!picture) return 'Nothing yet';
      await downloadPicture(picture, definition.id);
      return 'Downloading';
    };
    run().then(say, (error: unknown) => {
      console.error(error);
      say('Not saved');
    });
  });
  return save;
}

function renderFailure(title: string, error: unknown): HTMLElement {
  const box = document.createElement('div');
  box.className = 'failure';
  const message = error instanceof Error ? error.message : String(error);
  const heading = document.createElement('h2');
  heading.textContent = title;
  const detail = document.createElement('pre');
  detail.textContent = message;
  const back = document.createElement('a');
  back.className = 'chrome-button';
  back.href = '#/';
  back.textContent = 'Back to the shelf';
  box.append(heading, detail, back);
  return box;
}
