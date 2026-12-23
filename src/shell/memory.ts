import type { Control, ParamStore, ParamValue } from '@sdk';

/**
 * What Trinket remembers between launches: the toy that was open, and the
 * controls each toy had moved off their defaults.
 *
 * It is all in localStorage, which works the same in a browser and in the
 * desktop window. Storage can be switched off, full or edited by hand, so
 * nothing here may throw, and nothing read back is trusted.
 */
const LAST_TOY = 'trinket:last-toy';
const settingsKey = (toyId: string): string => `trinket:settings:${toyId}`;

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

/** The id of the toy that was open last, or '' for the shelf. */
export const lastToy = (): string => read(LAST_TOY);

/** Remember which toy is open, or '' for the shelf. */
export const rememberToy = (toyId: string): void => write(LAST_TOY, toyId);

/** The value a control should take from storage, or undefined to leave it alone. */
function accept(control: Control, value: unknown): ParamValue | undefined {
  switch (control.type) {
    case 'range':
      if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
      return Math.min(control.max, Math.max(control.min, value));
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
  let saved: unknown;
  try {
    saved = JSON.parse(read(settingsKey(toyId)) || '{}');
  } catch {
    return recalled;
  }
  if (typeof saved !== 'object' || saved === null) return recalled;
  const values = new Map<string, unknown>(Object.entries(saved));
  for (const control of controls) {
    const value = accept(control, values.get(control.id));
    if (value !== undefined) recalled.set(control.id, value);
  }
  return recalled;
}

/**
 * Remember a toy's settings from now on, as they change. Only what differs from
 * the declared defaults is kept, so Reset clears it, and a default improved in
 * a later version reaches everyone who never touched that control.
 */
export function rememberSettings(toyId: string, params: ParamStore): void {
  params.subscribe(() => {
    const changed: Record<string, ParamValue> = {};
    for (const control of params.controls) {
      if (control.type === 'action') continue;
      const value = params.get(control.id);
      if (value !== control.default) changed[control.id] = value;
    }
    const any = Object.keys(changed).length > 0;
    write(settingsKey(toyId), any ? JSON.stringify(changed) : '');
  });
}

export const forgetSettings = (toyId: string): void => write(settingsKey(toyId), '');
