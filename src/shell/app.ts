import { allToys, getToy, type PanelStyle, type ToyDefinition } from '@sdk';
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
import { createPanel, panelForRoom } from './panel';
import { downloadPicture } from './picture';
import { routeId } from './route';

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
  const nowOpen = trackToy();

  const teardown = (): void => {
    host?.dispose();
    host = null;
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
    // Before the toy is mounted, so that its first size is the one it keeps.
    // A toy with nothing to set here gets no panel and no button for one: its
    // controls, if any, are on its own canvas.
    if (definition.controls?.some((control) => !control.onCanvas)) {
      stage.dataset.panel = recallPanel(definition.id, standardPanel(definition));
      applyPanelState();
    }

    const surface = document.createElement('div');
    surface.className = 'toy-surface';
    stage.appendChild(surface);

    // A toy that breaks must not break again at every launch, and the setting
    // that did it may be one of its own, so both are forgotten.
    const giveUp = (title: string, error: unknown): void => {
      nowOpen('');
      forgetToy(definition.id);
      forgetSettings(definition.id);
      stage.appendChild(renderFailure(title, error));
    };

    const onFailure = (error: unknown): void => {
      // The toy broke while running, and the host has already let go of it.
      // Its controls would do nothing now, so the whole stage goes.
      teardown();
      stage.classList.add('stage-toy');
      stage.style.setProperty('--accent', definition.accent);
      giveUp(`${definition.name} stopped working`, error);
    };

    try {
      const settings = recallSettings(definition.id, definition.controls);
      host = mountToy(surface, definition, onFailure, settings);
    } catch (error) {
      giveUp(`${definition.name} could not start`, error);
      return;
    }
    nowOpen(definition.id);
    rememberSettings(definition.id, host.params);

    const mounted = host;
    const reset = (): void => {
      // Not left to the change events: a control already at its default sends none.
      forgetSettings(definition.id);
      mounted.reset();
    };
    stage.appendChild(
      renderToyChrome(stage, definition, host, reset, () => panelOpen, setPanelOpen),
    );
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
  route();
}

/** The panel style a toy has until one is picked for it, in the window as it is now. */
const standardPanel = (definition: ToyDefinition): PanelStyle =>
  panelForRoom(definition.panel ?? 'column', window.innerWidth, window.innerHeight);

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

function renderToyChrome(
  stage: HTMLElement,
  definition: ToyDefinition,
  host: ToyHost,
  onReset: () => void,
  isPanelOpen: () => boolean,
  setPanelOpen: (open: boolean) => void,
): HTMLElement {
  const chrome = document.createElement('div');
  chrome.className = 'chrome';

  chrome.appendChild(renderSaveButton(definition, host));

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

  bar.append(back, title, spacer);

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

  if (!stage.dataset.panel) {
    bar.append(reset);
    chrome.appendChild(bar);
    return chrome;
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
  const fit = new ResizeObserver(fitToy);
  let panel: HTMLElement | null = null;
  const showPanel = (style: PanelStyle): void => {
    stage.dataset.panel = style;
    const next = createPanel(host.params, {
      accent: definition.accent,
      intro: definition.blurb,
      style,
      onStyle: (picked) => {
        rememberPanel(definition.id, picked, standardPanel(definition));
        showPanel(picked);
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
  showPanel(recallPanel(definition.id, standardPanel(definition)));

  // A phone turned over, or a window dragged small, can leave no room for the
  // style the toy started with. The chrome is as big as the window and goes
  // when the toy does, which is when to stop watching.
  const room = new ResizeObserver(() => {
    if (!chrome.isConnected) {
      room.disconnect();
      return;
    }
    const wanted = recallPanel(definition.id, standardPanel(definition));
    if (wanted !== stage.dataset.panel) showPanel(wanted);
  });
  room.observe(chrome);

  return chrome;
}

/** How long the save button says what came of it. It takes no clicks until then. */
const SAVE_NOTE_MS = 1800;

/** In a corner of its own, well away from Reset, which would lose what was to be saved. */
function renderSaveButton(definition: ToyDefinition, host: ToyHost): HTMLElement {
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
      const picture = host.picture();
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
