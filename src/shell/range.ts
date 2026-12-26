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

/** The most positions that still have room for a mark each, and a click each, on a dial. */
const MOST_MARKS = 21;
/** How much of a dial's travel is spent sitting on its default, as a share of the whole. */
const CATCH = 0.06;

/**
 * Where a dial has a mark. With few positions that is all of them. With many it
 * is the default alone, which is the one worth finding again.
 */
export function marksOf(control: RangeControl): number[] {
  const { min, max } = control;
  const step = stepOf(control);
  const count = step > 0 ? Math.floor((max - min) / step + 1e-9) + 1 : 1;
  if (count > MOST_MARKS) return [snapToStep(control, control.default)];
  return Array.from({ length: count }, (_, i) => snapToStep(control, min + i * step));
}

/** One click on from here. It stops at the default and never jumps over it. */
export function nudged(control: RangeControl, value: number, way: number): number {
  const next = snapToStep(control, value + way * nudgeOf(control));
  const home = snapToStep(control, control.default);
  return (value - home) * (next - home) < 0 ? home : next;
}

/**
 * Where a dial is after turning by a share of its range. One with many positions
 * catches on its default: it sits there for a little of the travel and then goes
 * on from it, so that no value beside the default is out of reach.
 */
export function turned(control: RangeControl, from: number, share: number): number {
  const range = control.max - control.min;
  const to = from + share * range;
  const marks = marksOf(control);
  const home = marks[0];
  if (marks.length > 1 || home <= control.min || home >= control.max) {
    return snapToStep(control, to);
  }
  // Starting on the default is starting in the middle of the catch.
  const hold = from === home ? (CATCH * range) / 2 : CATCH * range;
  if (from <= home && to > home) return snapToStep(control, Math.max(home, to - hold));
  if (from >= home && to < home) return snapToStep(control, Math.min(home, to + hold));
  return snapToStep(control, to);
}
