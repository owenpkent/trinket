import {
  createParamStore,
  getToy,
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
import { renderShelf } from './shelf';
import { renderSoundButton, startSound } from './sound-switch';
import { startVideo, stopVideo, videoClock, videoKind } from './video';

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
    // First, while there is still a canvas: what was recorded of the toy is kept.
    stopVideo();
    host?.dispose();
    host = null;
    settlePanel = null;
    stage.innerHTML = '';
    stage.className = 'stage';
    stage.style.removeProperty('--accent');
    stage.style.removeProperty('--dock-height');
    delete stage.dataset.panel;
  };

  // The toy that was open last in this window, which the shelf holds up again.
  let putBack = '';

  const showShelf = (): void => {
    teardown();
    nowOpen('');
    document.title = 'Trinket';
    stage.classList.add('stage-shelf');
    stage.appendChild(renderShelf(putBack));
  };

  const showToy = (definition: ToyDefinition): void => {
    teardown();
    putBack = definition.id;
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
        canvas: () => host?.canvas ?? null,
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
  route();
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
  /** What Record films: the toy's own canvas, once there is a toy. */
  canvas: () => HTMLCanvasElement | null;
  reset: () => void;
  isPanelOpen: () => boolean;
  setPanelOpen: (open: boolean) => void;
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
  { picture, canvas, reset: onReset, isPanelOpen, setPanelOpen }: ChromeNeeds,
): () => void {
  const chrome = document.createElement('div');
  chrome.className = 'chrome';
  // On the stage from the start, so that the controls can be measured as they are made.
  stage.appendChild(chrome);

  chrome.appendChild(renderSaveButton(definition, picture));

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

  bar.append(back, title);
  // On the title's side of the bar, as far from Reset as Save picture is: a
  // hand going for Stop should not find Reset.
  if (videoKind()) bar.appendChild(renderRecordButton(definition, canvas));
  bar.append(spacer, renderSoundButton());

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

/** A click this soon after Record is the second half of a double click, not a Stop. */
const RECORD_SETTLE_MS = 600;

/**
 * Record, in the bar: one click starts a video of the toy and the next stops
 * and saves it. It is in the bar and not beside Save picture so that no toy
 * has a second corner to keep clear.
 */
function renderRecordButton(
  definition: ToyDefinition,
  canvasOf: () => HTMLCanvasElement | null,
): HTMLElement {
  const record = document.createElement('button');
  record.type = 'button';
  record.className = 'chrome-button record-video';
  record.innerHTML = `
    <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
      <circle class="record-dot" cx="8" cy="8" r="5" />
      <rect class="record-stop" x="3.5" y="3.5" width="9" height="9" rx="1.5" />
    </svg>
  `;
  const label = document.createElement('span');
  record.appendChild(label);

  // Idle, recording, or neither: stopping, or saying what came of it.
  let state: 'idle' | 'recording' | 'busy' = 'idle';
  let startedAt = 0;
  const rest = (): void => {
    state = 'idle';
    label.textContent = 'Record';
    record.title = 'Record a video of this toy, for up to two minutes';
  };
  rest();
  const end = (saved: boolean): void => {
    state = 'busy';
    record.classList.remove('is-recording');
    label.textContent = saved ? 'Downloading' : 'Not saved';
    setTimeout(rest, SAVE_NOTE_MS);
  };

  record.addEventListener('click', () => {
    if (state === 'busy') return;
    if (state === 'recording') {
      if (performance.now() - startedAt < RECORD_SETTLE_MS) return;
      state = 'busy';
      label.textContent = 'Saving';
      stopVideo();
      return;
    }
    const canvas = canvasOf();
    if (!canvas) return;
    // Busy for the moment the sound takes to start, so a second click waits.
    state = 'busy';
    startVideo({
      canvas,
      toyId: definition.id,
      onTime: (ms) => {
        if (state === 'recording') label.textContent = videoClock(ms);
      },
      onEnd: end,
    }).then(
      (started) => {
        if (!started) {
          rest();
          return;
        }
        state = 'recording';
        startedAt = performance.now();
        record.classList.add('is-recording');
        label.textContent = videoClock(0);
        record.title = 'Stop, and save the video to your downloads';
      },
      (error: unknown) => {
        console.error(error);
        end(false);
      },
    );
  });
  return record;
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
