import type { RangeControl } from '@sdk';

/** How far one notch of a slider moves it, when the toy does not say. */
export const stepOf = (control: RangeControl): number =>
  control.step ?? (control.max - control.min) / 100;

/** How far one click moves a control: a twentieth of the range, in whole steps. */
export const nudgeOf = (control: RangeControl): number => {
  const step = stepOf(control);
  return Math.max(1, Math.round((control.max - control.min) / 20 / step)) * step;
};

const decimals = (value: number): number => {
  const [digits, exponent = '0'] = String(value).split('e');
  return Math.max(0, (digits.split('.')[1]?.length ?? 0) - Number(exponent));
};

/**
 * The value a slider would show for this one: the nearest whole number of steps
 * from `min`, inside the range. The browser rounds the slider this way without
 * telling anyone, so a toy given the raw value would disagree with its panel.
 */
export function snapToStep(control: RangeControl, value: number): number {
  const { min, max } = control;
  const step = stepOf(control);
  if (!(step > 0)) return min;
  // The hair is for 0.3 / 0.1, which comes out just under 3.
  const last = Math.floor((max - min) / step + 1e-9);
  const steps = Math.min(last, Math.max(0, Math.round((value - min) / step + 1e-9)));
  // Written out to the step's own decimals, so 0.30000000000000004 is 0.3.
  const places = Math.min(100, Math.max(decimals(min), decimals(step)));
  return Number((min + steps * step).toFixed(places));
}
