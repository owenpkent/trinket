import type { RangeControl } from '@sdk';

/** How far one notch of a slider moves it, when the toy does not say. */
export const stepOf = (control: RangeControl): number =>
  control.step ?? (control.max - control.min) / 100;

/** How far minus and plus move a control: a twentieth of the range, in whole steps. */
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

/** How long a sprung range takes to go back, in milliseconds. Quick, and still seen to move. */
export const SPRING_BACK = 220;
/**
 * How long one stays where a click, a key or a wheel notch put it before it
 * starts back. Those have no letting go to wait for, and a push that was over
 * in a frame would be no push at all.
 */
export const SPRING_HOLD = 260;

/**
 * Where a sprung range is on its way back to its default from `from`, `share`
 * of the way through the return, 0 to 1. Fast off the mark and slow to land,
 * and always on a step.
 */
export function springBack(control: RangeControl, from: number, share: number): number {
  const home = snapToStep(control, control.default);
  if (!(share < 1)) return home;
  const eased = 1 - (1 - Math.max(0, share)) ** 3;
  return snapToStep(control, from + (home - from) * eased);
}

/** The most positions a dial has, unless it counts things. More is a rattle, and not a choice. */
const MOST_MARKS = 11;
/** The most it has when it does count things, one by one: none of those can be left out. */
const MOST_COUNTED = 16;

/**
 * The positions a dial clicks between, from one end to the other. With few steps
 * that is all of them. With many it is about ten, spaced from the default so that
 * it is one of them. The bar and the column still reach the steps between.
 */
export function marksOf(control: RangeControl): number[] {
  const { min, max } = control;
  const step = stepOf(control);
  if (!(step > 0) || !(max > min)) return [min];
  const count = Math.floor((max - min) / step + 1e-9) + 1;
  const every = count <= (step === 1 ? MOST_COUNTED : MOST_MARKS);
  // Rounded up, so that there are never more than there is room for.
  const apart = every ? step : Math.ceil((count - 1) / (MOST_MARKS - 1) - 1e-9) * step;
  const first = snapToStep(control, min);
  const last = snapToStep(control, max);
  const home = snapToStep(control, control.default);
  const marks = new Set([first, home, last]);
  // One that all but touches an end would be a click for next to nothing.
  const clear = every ? 0 : apart * 0.6;
  const from = Math.ceil((first - home) / apart - 1e-9);
  for (let i = from; home + i * apart <= last + 1e-9; i++) {
    const mark = snapToStep(control, home + i * apart);
    if (mark - first >= clear && last - mark >= clear) marks.add(mark);
  }
  return [...marks].sort((a, b) => a - b);
}

/** Which mark a value is on, counted from the first, or how far along between two. */
export function placeOf(marks: readonly number[], value: number): number {
  const next = marks.findIndex((mark) => mark >= value);
  if (next <= 0) return next < 0 ? marks.length - 1 : 0;
  const before = marks[next - 1];
  return next - 1 + (value - before) / (marks[next] - before);
}

/** The next mark up or down from a value, which may lie between two. */
export function nudged(control: RangeControl, value: number, way: number): number {
  const marks = marksOf(control);
  const place = placeOf(marks, value);
  const next = way > 0 ? Math.floor(place + 1e-9) + 1 : Math.ceil(place - 1e-9) - 1;
  return marks[Math.min(marks.length - 1, Math.max(0, next))];
}
