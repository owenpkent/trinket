import type { Control, PanelStyle, ParamStore, ParamValue } from '@sdk';
import type { Room } from './panel';
import { snapToStep } from './range';

/**
 * What Trinket remembers between launches: the toy that was open, the controls
 * each toy had moved off their defaults, and how each toy's panel was laid out.
 *
 * It is all in localStorage, which works the same in a browser and in the
 * desktop window. Storage can be switched off, full or edited by hand, so
 * nothing here may throw, and nothing read back is trusted.
 */
const LAST_TOY = 'trinket:last-toy';
const SOUND = 'trinket:sound';
// A key for each control and not one for the toy, or a second tab would write its
// own idea of every control over a change made in the first.
const settingsOf = (toyId: string): string => `trinket:settings:${toyId}:`;

function read(key: string): string {
  try {
    return window.localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

function write(key: string, value: string): void {
  try {
    if (value === '') window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // Not remembered, which is no reason to stop anyone playing.
  }
}

/**
 * Apart from the settings: Reset is for the toy, and how its panel looks is not
 * the toy. A pick belongs to the room it was made in, since the dials that suit
 * a phone held upright are no use to it on its side, and one key for both would
 * have each turn undo the other. A roomy window has the key it always had.
 */
const panelOf = (toyId: string, room: Room): string =>
  room === 'roomy' ? `trinket:panel:${toyId}` : `trinket:panel:${toyId}:${room}`;

/** The panel style picked for a toy in a room like this one, or `standard` if none was. */
export function recallPanel(toyId: string, standard: PanelStyle, room: Room = 'roomy'): PanelStyle {
  const saved = read(panelOf(toyId, room));
  return saved === 'column' || saved === 'bar' || saved === 'dials' ? saved : standard;
}

/**
 * Kept as it was picked, even when it is what the toy would have had anyway.
 * What a toy starts with now depends on the window, so a pick that was only
 * kept when it differed would be lost the moment it stopped differing.
 */
export function rememberPanel(toyId: string, style: PanelStyle, room: Room = 'roomy'): void {
  write(panelOf(toyId, room), style);
}

/** Whether the sound is on, for every toy. It is until someone switches it off. */
export const recallSound = (): boolean => read(SOUND) !== 'off';

export const rememberSound = (on: boolean): void => write(SOUND, on ? '' : 'off');

/** The id of the toy that was open last, or '' for the shelf. */
export const lastToy = (): string => read(LAST_TOY);

/**
 * Keep track of which toy is open, or '' for the shelf. Call what this returns
 * whenever that changes.
 *
 * With several tabs, the one last looked at counts and not the one last loaded,
 * so a tab records itself again when someone comes back to it, and records
 * nothing while it is in the background.
 */
export function trackToy(): (toyId: string) => void {
  let open = '';
  const remember = (): void => {
    if (!document.hidden) write(LAST_TOY, open);
  };
  // Another tab of the same window, and then another window beside this one.
  document.addEventListener('visibilitychange', remember);
  window.addEventListener('focus', remember);
  return (toyId) => {
    open = toyId;
    remember();
  };
}

/** Do not go back to this toy at the next launch, whichever tab it was open in. */
export function forgetToy(toyId: string): void {
  if (lastToy() === toyId) write(LAST_TOY, '');
}

/** The value a control should take from storage, or undefined to leave it alone. */
function accept(control: Control, value: unknown): ParamValue | undefined {
  switch (control.type) {
    case 'range':
      // A sprung range is wherever it is being held, and nobody is holding it yet.
      if (control.springs) return undefined;
      if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
      return snapToStep(control, value);
    case 'toggle':
      return typeof value === 'boolean' ? value : undefined;
    case 'select':
      return control.options.find((option) => option.value === value)?.value;
    case 'color':
      return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value : undefined;
    case 'action':
      return undefined;
  }
}

/**
 * A toy's remembered values, by control id. A control that has since been
 * renamed, removed or given other options is left at its default.
 */
export function recallSettings(
  toyId: string,
  controls: readonly Control[] = [],
): Map<string, ParamValue> {
  const recalled = new Map<string, ParamValue>();
  for (const control of controls) {
    let saved: unknown;
    try {
      saved = JSON.parse(read(settingsOf(toyId) + control.id) || 'null');
    } catch {
      continue;
    }
    const value = accept(control, saved);
    if (value !== undefined) recalled.set(control.id, value);
  }
  return recalled;
}

/**
 * Remember a toy's settings from now on, as they change. Only what differs from
 * the declared defaults is kept, so a default improved in a later version
 * reaches everyone who never touched that control.
 */
export function rememberSettings(toyId: string, params: ParamStore): void {
  params.subscribe((id, value) => {
    const control = params.controls.find((each) => each.id === id);
    if (!control || control.type === 'action') return;
    if (control.type === 'range' && control.springs) return;
    write(settingsOf(toyId) + id, value === control.default ? '' : JSON.stringify(value));
  });
}

/**
 * Forget all a toy has stored. That can be more than its controls would say:
 * another tab may have stored some of it, or a version with other controls.
 */
export function forgetSettings(toyId: string): void {
  const keys: string[] = [];
  try {
    const { localStorage } = window;
    for (let i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i) ?? '');
  } catch {
    return;
  }
  for (const key of keys) if (key.startsWith(settingsOf(toyId))) write(key, '');
}
