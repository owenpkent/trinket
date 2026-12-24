import type { Control, ParamStore, ParamValue } from '@sdk';
import { snapToStep } from './range';

/**
 * What Trinket remembers between launches: the toy that was open, and the
 * controls each toy had moved off their defaults.
 *
 * It is all in localStorage, which works the same in a browser and in the
 * desktop window. Storage can be switched off, full or edited by hand, so
 * nothing here may throw, and nothing read back is trusted.
 */
const LAST_TOY = 'trinket:last-toy';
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
  // Only the dev server listens, and only for run.py, whose window has a browser
  // profile that does not outlive it. See scripts/window-settings.ts.
  import.meta.hot?.send('trinket:remember', { key, value });
}

/** The id of the toy that was open last, or '' for the shelf. */
export const lastToy = (): string => read(LAST_TOY);

/** Remember which toy is open, or '' for the shelf. */
export const rememberToy = (toyId: string): void => write(LAST_TOY, toyId);

/** The value a control should take from storage, or undefined to leave it alone. */
function accept(control: Control, value: unknown): ParamValue | undefined {
  switch (control.type) {
    case 'range':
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
