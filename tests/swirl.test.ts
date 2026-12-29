import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TAU } from '../src/sdk';
import swirl from '../src/toys/swirl';
import {
  AREA_SHARE,
  band,
  brightness,
  CONTRAST_LIMIT,
  FADE_FROM,
  FADE_TO,
  LEG,
  MAX_ARMS,
  MAX_WINDING,
  mixture,
  PAIRS_LIMIT,
  PALETTES,
  RADIAL_PAIRS,
  REACH,
  ROAD,
  STEP_LIMIT,
  strength,
  SURROUND,
  toLinear,
  WIND_RATE,
} from '../src/toys/swirl/limits';
import { runToy, type ToyRun } from './toy-harness';

// These run a whole toy, which takes a busy CI machine several times as long.
vi.setConfig({ testTimeout: 60_000 });

const LEFT = 1;
const RIGHT = 2;
const FRAMES = 60;

/** What one frame was drawn with. */
interface Frame {
  turn: number;
  winding: number;
  arms: number;
  show: number;
  radius: number;
  x: number;
  y: number;
  light: number[];
  dark: number[];
}

const frame = (run: ToyRun): Frame => {
  const drawn = run.drawing();
  const read = (name: string): number[] => {
    const found = new RegExp(`uniform\\d[fi]\\(${name},([^)]*)\\)`).exec(drawn);
    if (!found) throw new Error(`Nothing was drawn with ${name}.`);
    return found[1].split(',').map(Number);
  };
  const [x, y] = read('uCentre');
  return {
    turn: read('uTurn')[0],
    winding: read('uWinding')[0],
    arms: read('uArms')[0],
    show: read('uShow')[0],
    radius: read('uRadius')[0],
    x,
    y,
    light: read('uLight'),
    dark: read('uDark'),
  };
};

/** How far it turned between two frames, the short way round. */
const turned = (from: Frame, to: Frame): number => {
  const by = (((to.turn - from.turn) % TAU) + TAU) % TAU;
  return by > Math.PI ? by - TAU : by;
};

/** Light-dark pairs a second past the fastest place, between two frames. */
const pairs = (from: Frame, to: Frame): number =>
  ((to.arms * Math.abs(turned(from, to)) + Math.abs(to.winding - from.winding) * REACH) / TAU) *
  FRAMES;

/** How far it turns over this many frames. */
const travel = (run: ToyRun, frames: number): number => {
  let last = frame(run);
  let sum = 0;
  for (let i = 0; i < frames; i++) {
    const next = frame(run);
    sum += turned(last, next);
    last = next;
  }
  return sum;
};

const click = (run: ToyRun, x: number, y: number, button = LEFT): void => {
  run.event('move', x, y, 0);
  run.event('down', x, y, button);
  run.tick(3);
  run.event('up', x, y, 0);
  run.tick(2);
};

describe('the limits Swirl keeps to', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('has colours that differ in hue far more than in brightness', () => {
    const all: number[] = [];
    for (const { light, dark } of Object.values(PALETTES)) {
      const high = brightness(toLinear(light));
      const low = brightness(toLinear(dark));
      all.push(high, low);
      expect(high).toBeGreaterThan(low);
      expect((high - low) / (high + low)).toBeLessThan(CONTRAST_LIMIT);
      expect(high - low).toBeLessThan(STEP_LIMIT);
      // Saturated red is the one colour that is a hazard by itself.
      for (const [r, g, b] of [toLinear(light), toLinear(dark)]) {
        expect(r / (r + g + b)).toBeLessThan(0.8);
      }
    }
    // Going from any set to any other is no flash either.
    expect(Math.max(...all) - Math.min(...all)).toBeLessThan(STEP_LIMIT);
  });

  it('morphs only between sets that were measured, and stays inside them', () => {
    expect([...ROAD].sort()).toEqual(Object.keys(PALETTES).sort());
    const light = new Float32Array(3);
    const dark = new Float32Array(3);
    for (let step = 0; step <= (ROAD.length - 1) * 100; step++) {
      mixture(step / 100, light, dark);
      const high = brightness(light);
      const low = brightness(dark);
      const contrast = (high - low) / (high + low);
      expect(contrast).toBeLessThan(CONTRAST_LIMIT);
      // And it never fades away on the road: there is always a spiral to see.
      expect(contrast).toBeGreaterThan(0.12);
      expect(light[0] / (light[0] + light[1] + light[2])).toBeLessThan(0.8);
      expect(dark[0] / (dark[0] + dark[1] + dark[2])).toBeLessThan(0.8);
    }
  });

  it('lets its colours morph through every set with no step in brightness', () => {
    const run = runToy(swirl);
    const near = (a: number[], hex: string): boolean =>
      toLinear(hex).every((part, i) => Math.abs(part - a[i]) < 0.01);
    const met = new Set<string>();
    let last = frame(run);
    const first = last;
    let furthest = 0;
    // There and back along the whole road, and a little more.
    for (let i = 0; i < 2 * (ROAD.length - 1) * LEG * FRAMES + 120; i++) {
      const next = frame(run);
      const high = brightness(next.light);
      const low = brightness(next.dark);
      expect((high - low) / (high + low)).toBeLessThan(CONTRAST_LIMIT);
      // A second of it changes the brightness by far less than counts as a flash.
      expect(Math.abs(high - brightness(last.light)) * FRAMES).toBeLessThan(STEP_LIMIT / 4);
      expect(Math.abs(low - brightness(last.dark)) * FRAMES).toBeLessThan(STEP_LIMIT / 4);
      for (const [name, { light, dark }] of Object.entries(PALETTES)) {
        if (near(next.light, light) && near(next.dark, dark)) met.add(name);
      }
      furthest = Math.max(furthest, Math.abs(next.light[0] - first.light[0]));
      last = next;
    }
    expect([...met].sort()).toEqual(Object.keys(PALETTES).sort());
    expect(furthest).toBeGreaterThan(0.2);
  });

  it('draws with the colours that were measured, and only mixes them', () => {
    for (const [colours, { light, dark }] of Object.entries(PALETTES)) {
      const run = runToy(swirl, { colours });
      // One set of colours becomes another by degrees, so give it time.
      run.tick(300);
      const drawn = frame(run);
      toLinear(light).forEach((part, i) => expect(drawn.light[i]).toBeCloseTo(part, 3));
      toLinear(dark).forEach((part, i) => expect(drawn.dark[i]).toBeCloseTo(part, 3));
    }
    const source = readFileSync('src/toys/swirl/swirl.frag', 'utf8');
    // The only place the two colours meet, and nothing brightens the result.
    expect(source).toContain('mix(uDark, uLight, 0.5 + 0.5 * wave * show)');
    expect(source).toContain(
      'sin(uArms * (atan(d.y, d.x) - uTurn) + uWinding * log(max(r, 1e-4)))',
    );
    expect(source).toContain('uShow * smoothstep(uFade.x, uFade.y, r)');
  });

  it('never crosses more than a few bands along a line, at its tightest', () => {
    // Along a radius, counted where the pattern shows at all.
    const along = (MAX_WINDING * Math.log(1 / FADE_FROM)) / TAU;
    expect(along).toBeLessThanOrEqual(RADIAL_PAIRS);
    expect(strength(FADE_FROM)).toBe(0);
    expect(strength(FADE_TO)).toBe(1);
    // Round a ring there is one pair to an arm, and never a seam.
    for (let arms = 1; arms <= MAX_ARMS; arms++) {
      expect(band(0, 0.5, arms, MAX_WINDING, 0.3)).toBeCloseTo(
        band(TAU, 0.5, arms, MAX_WINDING, 0.3),
        9,
      );
    }
  });

  it('turns no more than a fifth of the window, whatever its shape', () => {
    const sizes = [
      { width: 1100, height: 720 },
      { width: 1920, height: 1080 },
      { width: 420, height: 140 },
      { width: 300, height: 900 },
      { width: 2400, height: 400 },
    ];
    for (const size of sizes) {
      const run = runToy(swirl, {}, size);
      const check = (width: number, height: number): void => {
        const { radius, x, y } = frame(run);
        expect(Math.PI * radius * radius).toBeLessThanOrEqual(AREA_SHARE * width * height * 1.001);
        // And all of it is in the window, rim and all.
        const whole = radius * (1 + SURROUND);
        expect(x - whole).toBeGreaterThanOrEqual(0);
        expect(x + whole).toBeLessThanOrEqual(width);
        expect(y - whole).toBeGreaterThanOrEqual(0);
        expect(y + whole).toBeLessThanOrEqual(height);
      };
      check(size.width, size.height);
      run.resize(size.height + 200, size.width);
      check(size.height + 200, size.width);
    }
  });

  it('passes no more bands a second than the limit, whatever is done to it', () => {
    for (let start = 1; start <= MAX_ARMS; start++) {
      const run = runToy(swirl, { arms: start, pace: 2, winding: 0 });
      let last = frame(run);
      let most = 0;
      const step = (): void => {
        const next = frame(run);
        // A different number of arms is only ever drawn with nothing showing.
        if (next.arms !== last.arms) expect(next.show).toBe(0);
        else most = Math.max(most, pairs(last, next));
        expect(next.winding).toBeGreaterThanOrEqual(0);
        expect(next.winding).toBeLessThanOrEqual(MAX_WINDING);
        expect(Math.abs(next.winding - last.winding) * FRAMES).toBeLessThanOrEqual(
          WIND_RATE * 1.05,
        );
        last = next;
      };
      const { x, y } = last;
      run.event('move', x + 100, y, 0);
      run.event('down', x + 100, y, LEFT);
      for (let i = 0; i < 360; i++) {
        // Round the middle at over a radian a tick: far faster than any hand,
        // and it changes direction part of the way through.
        const angle = (i < 200 ? i : 400 - i) * 1.1;
        run.event('move', x + 100 * Math.cos(angle), y + 100 * Math.sin(angle), LEFT);
        if (i % 7 === 0) run.wheel(i % 14 === 0 ? -9 : 9);
        if (i % 45 === 20) run.host.params.view.set('arms', 1 + ((start + i) % MAX_ARMS));
        if (i % 60 === 30) run.host.params.view.set('colours', i % 120 === 30 ? 'brass' : 'dusk');
        step();
      }
      run.event('up', x + 100, y, 0);
      for (let i = 0; i < 180; i++) {
        if (i % 9 === 0) run.wheel(i % 18 === 0 ? 30 : -30);
        step();
      }
      expect(most).toBeLessThanOrEqual(PAIRS_LIMIT * 1.01);
      // And the test did push it all the way there.
      expect(most).toBeGreaterThan(PAIRS_LIMIT * 0.95);
    }
  });

  it('keeps to the limit at every setting when left alone', () => {
    for (let arms = 1; arms <= MAX_ARMS; arms++) {
      for (const pace of [0.3, 1, 2]) {
        const run = runToy(swirl, { arms, pace, winding: MAX_WINDING });
        // Long enough to have its arms, its winding and its pace.
        run.tick(480);
        const from = frame(run);
        const rate = pairs(from, frame(run));
        expect(rate).toBeCloseTo(pace, 1);
        expect(rate).toBeLessThanOrEqual(PAIRS_LIMIT);
      }
    }
  });
});

describe('Swirl in the hand', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is turning inward from the first frame', () => {
    const run = runToy(swirl);
    const first = frame(run);
    const second = frame(run);
    // Backwards, with the winding it opens on, carries the arms to the middle.
    expect(turned(first, second)).toBeLessThan(0);
    expect(first.winding).toBeGreaterThan(0);
    expect(first.show).toBe(1);
  });

  it('stops dead on a click and starts again on the next', () => {
    const run = runToy(swirl);
    run.tick(40);
    expect(travel(run, 20)).toBeLessThan(-0.3);
    run.event('move', 700, 300, 0);
    run.event('down', 700, 300, LEFT);
    // Not a frame of slowing down: the picture is still while the hand is on it.
    expect(travel(run, 5)).toBe(0);
    run.event('up', 700, 300, 0);
    expect(travel(run, 120)).toBe(0);
    click(run, 700, 300);
    expect(travel(run, 20)).toBeLessThan(-0.3);
    // Anywhere in the window will do, and only the left button.
    click(run, 30, 690);
    expect(travel(run, 60)).toBe(0);
    click(run, 700, 300, RIGHT);
    expect(travel(run, 60)).toBe(0);
  });

  it('follows a hand that turns it, and stays where it is put', () => {
    const run = runToy(swirl);
    const { x, y } = frame(run);
    click(run, x + 150, y);
    const from = frame(run);
    run.event('down', x + 150, y, LEFT);
    run.tick(4);
    for (let i = 1; i <= 30; i++) {
      const angle = i * 0.02;
      run.event('move', x + 150 * Math.cos(angle), y + 150 * Math.sin(angle), LEFT);
      run.tick();
    }
    run.tick(60);
    run.event('up', x + 150 * Math.cos(0.6), y + 150 * Math.sin(0.6), 0);
    run.tick(2);
    expect(turned(from, frame(run))).toBeCloseTo(0.6, 1);
    expect(travel(run, 120)).toBe(0);
  });

  it('keeps going the way it was thrown', () => {
    for (const way of [1, -1]) {
      const run = runToy(swirl);
      const { x, y } = frame(run);
      run.tick(30);
      run.event('move', x + 150, y, 0);
      run.event('down', x + 150, y, LEFT);
      run.tick(6);
      for (let i = 1; i <= 4; i++) {
        const angle = way * i * 0.12;
        run.event('move', x + 150 * Math.cos(angle), y + 150 * Math.sin(angle), LEFT);
        if (i < 4) run.tick();
      }
      run.event('up', x + 150 * Math.cos(way * 0.48), y + 150 * Math.sin(way * 0.48), 0);
      expect(Math.sign(travel(run, 20))).toBe(way);
      // And settles to its own pace that way round, not back the other.
      run.tick(600);
      const settled = travel(run, 60);
      expect(Math.sign(settled)).toBe(way);
      expect((Math.abs(settled) * 3) / TAU).toBeCloseTo(1, 1);
    }
  });

  it('winds and unwinds with the wheel, slowly, and no further than its ends', () => {
    const run = runToy(swirl);
    run.tick(10);
    const from = frame(run).winding;
    run.wheel(-1);
    run.tick(120);
    const tighter = frame(run).winding;
    expect(tighter).toBeGreaterThan(from);
    expect(run.host.params.view.num('winding')).toBeCloseTo(tighter, 2);
    run.wheel(-500);
    run.tick(900);
    expect(frame(run).winding).toBeCloseTo(MAX_WINDING, 2);
    run.wheel(500);
    run.tick(900);
    expect(frame(run).winding).toBeCloseTo(0, 2);
  });

  it('changes its arms by fading out and in, not all at once', () => {
    const run = runToy(swirl, { arms: 2 });
    run.tick(10);
    run.host.params.view.set('arms', 4);
    const seen: Frame[] = [];
    for (let i = 0; i < 60; i++) seen.push(frame(run));
    const swap = seen.findIndex((one) => one.arms === 4);
    expect(swap).toBeGreaterThan(5);
    expect(seen[swap].show).toBe(0);
    for (let i = 1; i < seen.length; i++) {
      expect(Math.abs(seen[i].show - seen[i - 1].show)).toBeLessThan(0.1);
    }
    expect(seen[seen.length - 1].show).toBe(1);
  });

  it('holds its colours still while it is stopped, and goes on when started', () => {
    const run = runToy(swirl);
    run.tick(120);
    click(run, 700, 300);
    // Long enough for the colours to finish arriving where they were going.
    run.tick(360);
    const stopped = frame(run);
    run.tick(900);
    const later = frame(run);
    expect(later.light).toEqual(stopped.light);
    expect(later.dark).toEqual(stopped.dark);
    click(run, 700, 300);
    run.tick(600);
    expect(frame(run).light).not.toEqual(stopped.light);
  });

  it('sets out from the set it was on when told to morph', () => {
    const run = runToy(swirl, { colours: 'brass' });
    run.tick(360);
    const brass = frame(run);
    toLinear(PALETTES.brass.light).forEach((part, i) =>
      expect(brass.light[i]).toBeCloseTo(part, 3),
    );
    run.host.params.view.set('colours', 'morphing');
    const next = frame(run);
    // No jump to somewhere else on the road.
    next.light.forEach((part, i) => expect(part).toBeCloseTo(brass.light[i], 2));
    run.tick(LEG * FRAMES);
    const moss = frame(run);
    toLinear(PALETTES.moss.light).forEach((part, i) => expect(moss.light[i]).toBeCloseTo(part, 1));
  });

  it('keeps its place when the window changes', () => {
    const run = runToy(swirl);
    run.tick(30);
    click(run, 600, 300);
    const before = frame(run);
    run.resize(700, 500);
    const after = frame(run);
    expect(after.turn).toBe(before.turn);
    expect(after.winding).toBe(before.winding);
    expect(travel(run, 30)).toBe(0);
  });
});
