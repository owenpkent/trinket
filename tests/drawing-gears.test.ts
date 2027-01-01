import { afterEach, describe, expect, it, vi } from 'vitest';
import drawingGears, {
  HOOPS,
  RINGS,
  SHAPES,
  WHEELS,
  distanceToLine,
  fits,
  holesOf,
  hoopAt,
  isWithin,
  lapsOf,
  evenRoll,
  indexAt,
  makeFigure,
  meanMotion,
  makeWheel,
  penAt,
  pointsOf,
  ringWith,
  wheelAt,
} from '../src/toys/drawing-gears';
import { createRng } from '../src/sdk/rng';
import { runToy, type ToyRun } from './toy-harness';

// The slowest of these walks every set of gears right round, which takes a busy CI
// machine half of the usual five seconds, and leaves too little to spare.
vi.setConfig({ testTimeout: 60_000 });

const TAU = Math.PI * 2;
const LEFT = 1;
const RIGHT = 2;

describe('the figures', () => {
  const spot = { x: 0, y: 0, a: 0 };
  const other = { x: 0, y: 0, a: 0 };
  const rings = Object.keys(RINGS).flatMap((ringKey) =>
    ['none', ...Object.keys(HOOPS)].flatMap((hoop) => {
      const ring = ringWith(ringKey, hoop);
      return ring
        ? [{ key: hoop === 'none' ? ringKey : `${ringKey} with hoop ${hoop}`, ring }]
        : [];
    }),
  );
  /** Every ring and hoop with every wheel that goes in it, in every shape. */
  const sets = rings.flatMap(({ key, ring }) =>
    WHEELS.filter((teeth) => fits(ring, teeth)).flatMap((teeth) =>
      Object.keys(SHAPES).map((shape) => ({
        name: `${shape} ${teeth}, ${key}`,
        ring,
        teeth,
        shape,
        wheel: makeWheel(ring, teeth, shape),
      })),
    ),
  );

  it('close after their laps, and not a lap sooner', () => {
    for (const { name, ring, teeth, wheel } of sets) {
      const reach = holesOf(wheel)[0];
      const laps = lapsOf(ring, teeth);
      const gap = (after: number): number => {
        penAt(ring, wheel, reach, 0, spot);
        penAt(ring, wheel, reach, after * TAU, other);
        return Math.hypot(spot.x - other.x, spot.y - other.y);
      };
      expect(gap(laps), name).toBeLessThan(1e-6);
      if (wheel.least < teeth) continue;
      for (let lap = 1; lap < laps; lap++) expect(gap(lap), name).toBeGreaterThan(0.1);
    }
  });

  it('have the number of points the tooth counts promise', () => {
    for (const { name, ring, teeth, shape, wheel } of sets) {
      if (shape !== 'round' || ring.hoop || ring.outline.least < ring.outline.teeth) continue;
      const points = pointsOf(ring, teeth);
      const laps = lapsOf(ring, teeth);
      const steps = points * laps * 24;
      const far: number[] = [];
      for (let i = 0; i < steps; i++) {
        penAt(ring, wheel, holesOf(wheel)[0], (i / steps) * laps * TAU, spot);
        far.push(Math.hypot(spot.x, spot.y));
      }
      const peaks = far.filter(
        (r, i) => r >= far[(i + steps - 1) % steps] && r > far[(i + 1) % steps],
      );
      expect(peaks.length, name).toBe(points);
    }
  });

  it('are drawn by a wheel that never cuts into its ring', () => {
    for (const { name, ring, wheel } of sets.filter((set) => !set.ring.hoop)) {
      let wrong = 0;
      for (const turn of [0.4, 2.9, 7.3]) {
        wheelAt(ring, wheel, turn, spot);
        const { x, y, a } = spot;
        for (let i = 0; i < 60; i++) {
          wheel.at((TAU * wheel.teeth * i) / 60, other);
          const wx = x + Math.cos(a) * other.x - Math.sin(a) * other.y;
          const wy = y + Math.sin(a) * other.x + Math.cos(a) * other.y;
          if (isWithin(ring.outline, wx, wy, ring.outside ? -0.3 : 0.3) === ring.outside) wrong++;
        }
      }
      expect(wrong, name).toBe(0);
    }
  });

  it('are drawn in a hoop that stays in the ring, by a wheel that stays in the hoop', () => {
    for (const { name, ring, wheel } of sets) {
      const { hoop } = ring;
      if (!hoop) continue;
      let wrong = 0;
      for (const turn of [0.4, 2.9, 7.3, 31]) {
        hoopAt(ring, hoop, turn, other);
        const carrier = { ...other };
        wheelAt(ring, wheel, turn, other);
        const roller = { ...other };
        for (let i = 0; i < 60; i++) {
          const a = (TAU * i) / 60;
          const rx = carrier.x + hoop.rim.teeth * Math.sin(a);
          const ry = carrier.y - hoop.rim.teeth * Math.cos(a);
          if (isWithin(ring.outline, rx, ry, ring.outside ? -0.3 : 0.3) === ring.outside) wrong++;
          // The wheel's edge as the hoop sees it, from the middle of the hole.
          wheel.at(a * wheel.teeth, other);
          const x = roller.x + Math.cos(roller.a) * other.x - Math.sin(roller.a) * other.y;
          const y = roller.y + Math.sin(roller.a) * other.x + Math.cos(roller.a) * other.y;
          const hx = x - carrier.x - hoop.offset * Math.sin(carrier.a);
          const hy = y - carrier.y + hoop.offset * Math.cos(carrier.a);
          if (Math.hypot(hx, hy) > hoop.bore.teeth + 1e-6) wrong++;
        }
      }
      expect(wrong, name).toBe(0);
    }
  });

  it('match the hoop worked out by hand, for round gears in a round ring', () => {
    const ring = ringWith('in105', '60')!;
    const wheel = makeWheel(ring, 24, 'round');
    for (const turn of [0, 0.7, 5, 40]) {
      // The hoop's middle goes round, its hole goes round that, and the wheel the hole.
      const hoop = turn * (1 - 105 / 60);
      const x = (105 - 60 + 40 - 24) * Math.sin(turn) + 13 * Math.sin(hoop);
      const y = -(105 - 60 + 40 - 24) * Math.cos(turn) - 13 * Math.cos(hoop);
      const spin = hoop + turn * (105 / 60) * (1 - 40 / 24);
      penAt(ring, wheel, 15, turn, spot);
      expect(spot.x).toBeCloseTo(x + 15 * Math.sin(spin), 6);
      expect(spot.y).toBeCloseTo(y - 15 * Math.cos(spin), 6);
    }
  });

  it('come out the same turned by one part, as often as the tray says', () => {
    for (const { name, ring, teeth, wheel } of sets) {
      if (ring.outline.least < ring.outline.teeth) continue;
      const laps = lapsOf(ring, teeth);
      const parts = pointsOf(ring, teeth);
      // Some whole number of these steps along the line is one part round.
      const step = (laps * TAU) / parts;
      const radius = (turn: number): number => {
        penAt(ring, wheel, holesOf(wheel)[0], turn, spot);
        return Math.hypot(spot.x, spot.y);
      };
      for (const at of [0.3, 1.9]) expect(radius(at + step), name).toBeCloseTo(radius(at), 6);
    }
  });

  it('come from edges as long as their teeth, with no gaps or kinks', () => {
    const steps = 720;
    for (const { name, outline } of [
      ...rings.map(({ key, ring }) => ({ name: key, outline: ring.outline })),
      ...sets.map((set) => ({ name: set.name, outline: set.wheel })),
    ]) {
      const whole = TAU * outline.teeth;
      outline.at(0, spot);
      let long = 0;
      let most = 0;
      let back = 0;
      for (let i = 1; i <= steps; i++) {
        outline.at((whole * i) / steps, other);
        const pace = Math.hypot(other.x - spot.x, other.y - spot.y);
        long += pace;
        most = Math.max(most, pace);
        back = Math.max(back, spot.a - other.a);
        Object.assign(spot, other);
      }
      expect(long / whole, name).toBeCloseTo(1, 3);
      expect(most, name).toBeLessThan((whole / steps) * 1.001);
      expect(back, name).toBeLessThan(1e-9);
      expect(spot.a, name).toBeCloseTo(TAU, 6);
    }
  });

  it('keep every hole on the wheel, clear of its teeth and of each other', () => {
    for (const { name, wheel } of sets) {
      const holes = holesOf(wheel).sort((a, b) => a - b);
      for (const hole of holes) expect(isWithin(wheel, 0, -hole, -3), name).toBe(true);
      for (let i = 1; i < holes.length; i++) {
        expect(holes[i] - holes[i - 1], name).toBeGreaterThan(2.4);
      }
    }
  });

  it('are found by a click beside them, wherever they have been turned', () => {
    const rng = createRng(7);
    for (let k = 0; k < 60; k++) {
      const { name, ring, wheel } = rng.pick(sets);
      const figure = makeFigure(ring, wheel, rng.pick(holesOf(wheel)));
      const from = rng.range(-9, 9);
      const line = { figure, from, to: from + figure.full * 0.4, tilt: rng.range(-3, 3) };
      const beside = (share: number): number => {
        penAt(ring, wheel, figure.reach, from + figure.full * share, spot);
        const x = Math.cos(line.tilt) * spot.x - Math.sin(line.tilt) * spot.y;
        const y = Math.sin(line.tilt) * spot.x + Math.cos(line.tilt) * spot.y;
        return distanceToLine(line, x + 1.5, y, 4);
      };
      expect(beside(0.2), name).toBeLessThanOrEqual(1.6);
      expect(distanceToLine(line, 900, 0, 4)).toBe(Infinity);
    }
  });
});

describe('smoothness', () => {
  const spot = { x: 0, y: 0, a: 0 };
  /** Every ring, with the shapes that are hardest on it. */
  const sets = Object.keys(RINGS).flatMap((ringKey) =>
    ['none', '60'].flatMap((hoop) =>
      ['round', 'oval', 'triangle'].flatMap((shape) =>
        [30, 63, 84].map((teeth) => ({ ringKey, hoop, shape, teeth })),
      ),
    ),
  );

  it('keeps every line close to the true curve, whatever the gears', () => {
    for (const { ringKey, hoop, shape, teeth } of sets) {
      const ring = ringWith(ringKey, hoop);
      if (!ring || !fits(ring, teeth)) continue;
      const wheel = makeWheel(ring, teeth, shape);
      const figure = makeFigure(ring, wheel, holesOf(wheel)[0]);
      const { points } = figure;
      const count = points.length / 2;
      let most = 0;
      for (let turn = 0; turn < Math.min(figure.full, 3 * TAU); turn += 0.0037) {
        const at = indexAt(figure, turn);
        const i = Math.floor(at);
        const k = (i + 1) % count;
        penAt(ring, wheel, figure.reach, turn, spot);
        const dx = points[k * 2] - points[i * 2];
        const dy = points[k * 2 + 1] - points[i * 2 + 1];
        const off = (spot.x - points[i * 2]) * dy - (spot.y - points[i * 2 + 1]) * dx;
        most = Math.max(most, Math.abs(off) / (Math.hypot(dx, dy) || 1));
      }
      expect(most, `${ringKey} ${hoop} ${shape} ${teeth}`).toBeLessThan(0.2);
    }
  });

  it('rolls every wheel by itself at a steady speed, corners and all', () => {
    const by = TAU / 4.5 / 60;
    for (const { ringKey, hoop, shape, teeth } of sets) {
      const ring = ringWith(ringKey, hoop);
      if (!ring || !fits(ring, teeth)) continue;
      const wheel = makeWheel(ring, teeth, shape);
      const mean = meanMotion(ring, wheel);
      const name = `${ringKey} ${hoop} ${shape} ${teeth}`;
      let turn = 0;
      let most = 0;
      wheelAt(ring, wheel, turn, spot);
      for (let i = 0; i < 270; i++) {
        const { x, y, a } = spot;
        turn += evenRoll(ring, wheel, mean, turn, by);
        wheelAt(ring, wheel, turn, spot);
        const spin = (spot.a - a) * teeth * Math.SQRT1_2;
        most = Math.max(most, Math.hypot(spot.x - x, spot.y - y, spin) / (by * mean));
      }
      expect(most, name).toBeLessThan(1.1);
      // The same way back, and nothing for nothing.
      const back = evenRoll(ring, wheel, mean, turn, -by);
      expect(back, name).toBeLessThan(0);
      expect(evenRoll(ring, wheel, mean, turn, 0)).toBe(0);
    }
  });

  // Not by the mean the toy works with, which is what could be wrong.
  it('takes as long over a whole figure as it would at a steady pace along the ring', () => {
    const by = (TAU / 4.5 / 60) * 8;
    for (const [ringKey, hoop, shape, teeth] of [
      ['out150', '84', 'pentagon', 42],
      ['in105', '84', 'pentagon', 42],
      ['out150', 'none', 'square', 63],
      ['in96', '60', 'pentagon', 36],
    ] as const) {
      const ring = ringWith(ringKey, hoop)!;
      const wheel = makeWheel(ring, teeth, shape);
      const mean = meanMotion(ring, wheel);
      const full = lapsOf(ring, teeth) * TAU;
      let ticks = 0;
      for (let turn = 0; turn < full; ticks++) turn += evenRoll(ring, wheel, mean, turn, by);
      const ratio = ticks / (full / by);
      const name = `${ringKey} ${hoop} ${shape} ${teeth}`;
      expect(ratio, name).toBeGreaterThan(0.995);
      expect(ratio, name).toBeLessThan(1.005);
    }
  });
});

describe('the toy', () => {
  afterEach(() => vi.unstubAllGlobals());

  const FIRST = '#5b9cff';
  const SECOND = '#ff6f85';
  const SIXTH = '#ff9c5b';
  /** Where things are on the bench, in a window of 1100 by 720. */
  const BENCH = {
    wheel30: [12 + 102, 60 + 290 + 28],
    wheel63: [12 + 35, 60 + 290 + 4 * 60 + 28],
    wheel84: [12 + 170, 60 + 290 + 5 * 60 + 28],
    noHoop: [12 + 30, 60 + 176 + 17],
    hoop60: [12 + 102, 60 + 176 + 17],
    hoop84: [12 + 170, 60 + 176 + 17],
    square: [12 + 35, 60 + 72 + 25],
    triangle: [12 + 102, 60 + 232 + 18],
    outside: [12 + 155, 60 + 126 + 14],
    inSixth: [883 + 190, 60 + 17 + 14],
    lift: [883 + 50, 60 + 152 + 16],
    hide: [883 + 155, 60 + 152 + 16],
    play: [883 + 50, 60 + 208 + 17],
    tooth: [883 + 155, 60 + 246 + 15],
    finish: [883 + 100, 60 + 316 + 15],
    line1: [883 + 11, 60 + 370 + 11],
    turnRight: [883 + 155, 60 + 446 + 14],
    hideLine: [883 + 30, 60 + 479 + 14],
    remove: [883 + 102, 60 + 479 + 14],
    done: [883 + 175, 60 + 479 + 14],
    undo: [883 + 30, 60 + 532 + 13],
    clean: [883 + 102, 60 + 532 + 13],
    surprise: [883 + 170, 60 + 532 + 13],
    seeThrough: [883 + 102, 60 + 563 + 13],
  } as const;

  const click = (run: ToyRun, [x, y]: readonly [number, number], button = LEFT): void => {
    run.event('move', x, y, 0);
    run.event('down', x, y, button);
    run.event('up', x, y, 0);
    run.event('leave', 0, 0, 0);
    run.tick(3);
  };
  const colours = (text: string, what: string): string[] =>
    [...text.matchAll(new RegExp(`${what}=(#\\w{6})`, 'g'))].map((match) => match[1]);
  /** The colour in the pen, which is the last ink a frame fills anything with. */
  const pen = (run: ToyRun): string => colours(run.drawing(), 'fillStyle').at(-1) ?? 'none';
  /** Whether the wheel is moving, by the angle it is drawn at. */
  const moves = (run: ToyRun): boolean => {
    run.tick(5);
    const angle = (): string => /rotate\((.*)\)/.exec(run.drawing())![1];
    return angle() !== angle();
  };
  /** Every line on the sheet by its ink: choosing one makes the toy draw them all. */
  const inked = (run: ToyRun): string[] => {
    run.event('move', ...BENCH.line1, 0);
    run.tick(2);
    run.event('down', ...BENCH.line1, LEFT);
    const text = run.drawing();
    run.event('up', ...BENCH.line1, 0);
    run.event('leave', 0, 0, 0);
    run.tick(2);
    click(run, BENCH.done);
    // White and near-white are the pen's rim and the bench's own strokes.
    const own = ['#ffffff', '#e4ecfa', '#7fb0ff'];
    return [...new Set(colours(text, 'strokeStyle'))].filter((c) => !own.includes(c)).sort();
  };
  /** What is on the bench. It is drawn again for a cursor that comes over a button. */
  const benchText = (run: ToyRun, [x, y]: readonly [number, number]): string => {
    run.event('move', x, y, 0);
    const text = run.drawing();
    run.event('leave', 0, 0, 0);
    run.tick();
    return text;
  };
  const drag = (run: ToyRun, button = LEFT): void => {
    run.event('move', 700, 250, 0);
    run.event('down', 700, 250, button);
    run.tick(2);
    run.event('move', 740, 330, button);
    run.tick(4);
    run.event('up', 740, 330, 0);
    run.event('leave', 0, 0, 0);
    run.tick(2);
  };
  /** With a first line begun, a little over five laps long, and stopped. */
  const paused = (): ToyRun => {
    const run = runToy(drawingGears, { speed: 8 });
    click(run, BENCH.play);
    run.tick(198);
    click(run, BENCH.play);
    run.host.params.view.set('speed', 1);
    // On to the same place every time, tooth by tooth.
    for (let i = 0; i < 40 && Math.abs(bearing(run) - 72) > 2; i++) click(run, BENCH.tooth);
    expect(Math.abs(bearing(run) - 72)).toBeLessThanOrEqual(2);
    return run;
  };

  it('opens on a clean sheet, and stays still until Play is pressed', () => {
    const run = runToy(drawingGears);
    expect(run.host.picture()).toBeNull();
    run.tick(60 * 20);
    expect(moves(run)).toBe(false);
    expect(run.host.picture()).toBeNull();
    expect(inked(run)).toEqual([]);
    // Nothing that is put in, taken out or drawn by hand sets it going either.
    click(run, BENCH.triangle);
    click(run, BENCH.hoop60);
    drag(run);
    click(run, BENCH.clean);
    click(run, BENCH.surprise);
    click(run, BENCH.undo);
    run.tick(120);
    expect(moves(run)).toBe(false);
    click(run, BENCH.play);
    expect(moves(run)).toBe(true);
    click(run, BENCH.play);
    run.tick(60);
    expect(moves(run)).toBe(false);
  });

  it('draws one line for each press of Play', () => {
    const run = runToy(drawingGears, { speed: 8 });
    click(run, BENCH.play);
    run.tick(60 * 20);
    expect(moves(run)).toBe(false);
    expect(inked(run)).toEqual([FIRST]);
    // The next gear is put in and waits.
    click(run, BENCH.wheel63);
    run.tick(120);
    expect(moves(run)).toBe(false);
    click(run, BENCH.play);
    expect(moves(run)).toBe(true);
    expect(pen(run)).toBe(SECOND);
  });

  it('draws a surprise at once, and gives back the sheet it replaced', () => {
    const run = runToy(drawingGears);
    const before = gears(run);
    for (let i = 0; i < 30; i++) {
      click(run, BENCH.surprise);
      expect(inked(run)).toEqual([FIRST]);
      expect(moves(run)).toBe(false);
    }
    for (let i = 0; i < 30; i++) click(run, BENCH.undo);
    expect(gears(run)).toBe(before);
    expect(inked(run)).toEqual([]);
  });

  it('rolls the wheel in a hoop, and swaps either for one that fits', () => {
    const run = paused();
    const hoop = (): string => run.host.params.view.str('hoop');
    click(run, BENCH.hoop84);
    expect([hoop(), gears(run)]).toEqual(['84', 'in105 45 round']);
    // No hoop as big as that goes in the square ring, and no wheel as big in the next.
    click(run, BENCH.square);
    expect([hoop(), gears(run)]).toEqual(['60', 'inSquare 36 round']);
    click(run, BENCH.wheel84);
    expect(gears(run)).toBe('inSquare 36 round');
    click(run, BENCH.finish);
    expect(inked(run)).toEqual([FIRST, SECOND]);
    // Undo gives the hoop back with the line that was drawn in it.
    click(run, BENCH.noHoop);
    click(run, BENCH.tooth);
    expect(hoop()).toBe('none');
    click(run, BENCH.undo);
    click(run, BENCH.undo);
    expect(hoop()).toBe('60');
  });

  it('puts a hoop where it is dropped, unless it is too big', () => {
    const run = paused();
    const hoop = (): string => run.host.params.view.str('hoop');
    carry(run, BENCH.hoop60, [650, 385]);
    expect([hoop(), gears(run)]).toEqual(['60', 'in105 36 round']);
    expect(bearing(run)).toBeCloseTo(90, -1);
    // The wheel dropped on the sheet after that goes in the hoop.
    carry(run, BENCH.wheel30, [550, 560]);
    expect([hoop(), gears(run)]).toEqual(['60', 'in105 30 round']);
    carry(run, BENCH.hoop84, [550, 700]);
    expect([hoop(), gears(run)]).toEqual(['84', 'out150 30 round']);
    click(run, BENCH.square);
    carry(run, BENCH.hoop84, [550, 385]);
    expect([hoop(), gears(run)]).toEqual(['84', 'outSquare 30 round']);
  });

  it('changes gear from the tray and leaves no trace of a wheel that drew nothing', () => {
    const run = paused();
    for (const wheel of ['50', '52', '56']) {
      run.host.params.view.set('wheel', wheel);
      run.tick(5);
    }
    click(run, BENCH.wheel63);
    expect(run.host.params.view.str('wheel')).toBe('63');
    click(run, BENCH.outside);
    expect(run.host.params.view.str('ring')).toBe('out150');
    expect(pen(run)).toBe(SECOND);
  });

  it('moves the pen to the hole that is clicked, and starts a new line there', () => {
    const run = paused();
    // The hole nearest the middle of the wheel, where it stands when the toy opens.
    click(run, [702, 336]);
    expect(pen(run)).toBe(SECOND);
    // Nothing is drawn with it yet, so the sheet still holds the one line.
    expect(inked(run)).toEqual([FIRST]);
    drag(run);
    expect(inked(run)).toEqual([FIRST, SECOND]);
  });

  it('draws with the ink that is picked, line after line', () => {
    const run = paused();
    click(run, BENCH.inSixth);
    expect(pen(run)).toBe(SIXTH);
    click(run, BENCH.finish);
    expect(inked(run)).toEqual([FIRST, SIXTH]);
    drag(run);
    expect(pen(run)).toBe(SIXTH);
  });

  it('leaves no ink while the pen is lifted', () => {
    const run = paused();
    click(run, BENCH.lift);
    drag(run);
    click(run, BENCH.tooth);
    click(run, BENCH.lift);
    expect(inked(run)).toEqual([FIRST]);
    click(run, BENCH.tooth);
    expect(inked(run)).toEqual([FIRST, SECOND]);
  });

  it('changes a chosen line, and undoes each change in turn', () => {
    const run = paused();
    const undo = (): void => click(run, BENCH.undo);
    click(run, BENCH.finish);
    const plain = run.drawing();

    click(run, BENCH.line1);
    click(run, BENCH.inSixth);
    click(run, BENCH.done);
    expect(inked(run)).toEqual([SIXTH]);
    undo();
    expect(inked(run)).toEqual([FIRST]);

    click(run, BENCH.line1);
    click(run, BENCH.remove);
    expect(inked(run)).toEqual([]);
    undo();
    click(run, BENCH.line1);
    click(run, BENCH.turnRight);
    click(run, BENCH.hideLine);
    undo();
    undo();
    click(run, BENCH.clean);
    expect(inked(run)).toEqual([]);
    undo();
    expect(inked(run)).toEqual([FIRST]);
    run.tick(120);
    expect(run.drawing()).toBe(plain);
  });

  it('chooses a line by a click on it, and turns it round by a drag', () => {
    const run = paused();
    // The first line starts at the top, at the reach of the outermost hole.
    const scale = 321 / 116;
    const top = [550, 385 - (57 + 43) * scale] as const;
    click(run, top);
    const before = run.drawing();
    expect(moves(run)).toBe(false);
    run.event('move', 550, 200, 0);
    run.event('down', 550, 200, LEFT);
    run.tick(2);
    run.event('move', 620, 220, LEFT);
    const turned = run.drawing();
    run.event('up', 620, 220, 0);
    run.event('leave', 0, 0, 0);
    run.tick(3);
    // The line was drawn again, and the wheel has not moved.
    expect(turned.split('lineTo').length).toBeGreaterThan(before.split('lineTo').length + 500);
    expect(pen(run)).toBe(SECOND);
  });

  it('takes back a line on a right-click, and does not draw it again unasked', () => {
    const run = runToy(drawingGears);
    click(run, BENCH.play);
    run.tick(10);
    click(run, [300, 600], RIGHT);
    run.tick(120);
    expect(moves(run)).toBe(false);
    expect(inked(run)).toEqual([]);
    // Once more, with nothing left to take back.
    click(run, [300, 600], RIGHT);
    drag(run);
    expect(inked(run)).toEqual([FIRST]);
    click(run, BENCH.play);
    expect(moves(run)).toBe(true);
  });

  /** Carry something from one place to another and let go of it there. */
  const carry = (
    run: ToyRun,
    [x, y]: readonly [number, number],
    [tx, ty]: readonly [number, number],
    button = LEFT,
  ): void => {
    run.event('move', x, y, 0);
    run.event('down', x, y, button);
    run.tick(2);
    run.event('move', (x + tx) / 2, (y + ty) / 2, button);
    run.tick(2);
    run.event('move', tx, ty, button);
    run.tick(40);
    run.event('up', tx, ty, 0);
    run.event('leave', 0, 0, 0);
    run.tick(3);
  };
  const gears = (run: ToyRun): string =>
    ['ring', 'wheel', 'shape'].map((id) => run.host.params.view.str(id)).join(' ');
  /** Which way from the middle the wheel is, in degrees clockwise from the top. */
  const bearing = (run: ToyRun): number => {
    const [x, y] = [...run.drawing().matchAll(/translate\((.*),(.*)\)/g)][1].slice(1).map(Number);
    return Math.round((Math.atan2(x, -y) / TAU) * 360);
  };

  /** Where the middle of the wheel is, from the middle of the ring. */
  const middle = (run: ToyRun): number[] =>
    [...run.drawing().matchAll(/translate\((.*),(.*)\)/g)][1].slice(1).map(Number);

  it('lets a wheel go as fast as it was seen to move, however near a corner it is', () => {
    const coast = (sweep: number): { held: number; first: number; all: number } => {
      const run = runToy(drawingGears);
      click(run, BENCH.triangle);
      click(run, BENCH.tooth);
      click(run, BENCH.tooth);
      const at = (i: number): [number, number] => [
        Math.round(550 + 200 * Math.sin((sweep * i) / 20)),
        Math.round(385 - 200 * Math.cos((sweep * i) / 20)),
      ];
      const gap = (a: number[], b: number[]): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
      run.event('move', ...at(0), 0);
      run.event('down', ...at(0), LEFT);
      run.tick();
      for (let i = 1; i < 19; i++) {
        run.event('move', ...at(i), LEFT);
        run.tick();
      }
      run.event('move', ...at(19), LEFT);
      const before = middle(run);
      run.event('move', ...at(20), LEFT);
      const last = middle(run);
      run.event('up', ...at(20), 0);
      const first = middle(run);
      run.tick(60);
      return { held: gap(before, last), first: gap(last, first), all: gap(last, middle(run)) };
    };
    // On a flat side, a hair before the corner it would whip round.
    const flat = coast(0.745);
    expect(flat.held).toBeLessThan(0.2);
    expect(flat.first).toBeLessThan(0.3);
    expect(flat.all).toBeLessThan(2);
    // Let go in the middle of the whip, it does go on.
    const corner = coast(0.8);
    expect(corner.held).toBeGreaterThan(1);
    expect(corner.all).toBeGreaterThan(3);
  });

  it('puts a wheel where it is dropped, inside the ring or out', () => {
    const run = paused();
    carry(run, BENCH.wheel63, [650, 385]);
    expect(gears(run)).toBe('in105 63 round');
    expect(bearing(run)).toBeCloseTo(90, -1);
    carry(run, BENCH.wheel84, [550, 700]);
    expect(gears(run)).toBe('out150 84 round');
    expect(Math.abs(bearing(run))).toBeCloseTo(180, -1);
    carry(run, BENCH.triangle, [500, 385]);
    expect(gears(run)).toBe('in105 84 triangle');
    // Its edge is where it was dropped. The middle of a triangle is a little off that.
    expect(Math.abs(bearing(run) + 90)).toBeLessThan(45);
  });

  it('puts a wheel back that is let go over the bench, or does not fit', () => {
    const run = paused();
    carry(run, BENCH.wheel63, [120, 500]);
    expect(gears(run)).toBe('in105 48 round');
    click(run, BENCH.square);
    expect(gears(run)).toBe('inSquare 48 round');
    carry(run, BENCH.wheel84, [550, 385]);
    expect(gears(run)).toBe('inSquare 48 round');
    click(run, BENCH.wheel84);
    expect(gears(run)).toBe('inSquare 48 round');
  });

  it('swaps a wheel too big for a new ring for the biggest that fits', () => {
    const run = paused();
    click(run, BENCH.wheel84);
    click(run, BENCH.square);
    expect(gears(run)).toBe('inSquare 64 round');
  });

  it('picks the wheel up with the right button, and draws nothing on the way', () => {
    const run = paused();
    carry(run, [702, 336], [550, 560], RIGHT);
    expect(gears(run)).toBe('in105 48 round');
    expect(Math.abs(bearing(run))).toBeCloseTo(180, -1);
    expect(inked(run)).toEqual([FIRST]);
  });

  it('colours a line that an ink is dropped on', () => {
    const run = paused();
    // The first line starts at the top, at the reach of the outermost hole.
    carry(run, BENCH.inSixth, [550, 385 - 100 * (321 / 116)]);
    expect(inked(run)).toEqual([SIXTH]);
  });

  it('hides the gears and the pen with them, and goes on drawing', () => {
    const run = runToy(drawingGears);
    click(run, BENCH.play);
    click(run, BENCH.hide);
    run.tick(120);
    expect(run.host.params.view.bool('gears')).toBe(false);
    // From the drawing on, nothing is painted that can be seen.
    const text = run.drawing();
    const seen = [...text.matchAll(/globalAlpha=([\d.]+)/g)].map((match) => Number(match[1]));
    expect(seen.at(-1)).toBe(0);
    expect(text.lastIndexOf('globalAlpha=0')).toBeLessThan(text.lastIndexOf('rotate('));
    expect(moves(run)).toBe(true);
  });

  it('starts a clean sheet clean, even with the wheel still rolling', () => {
    const run = runToy(drawingGears, { speed: 8 });
    click(run, BENCH.play);
    run.tick(60);
    click(run, BENCH.clean);
    run.tick(20);
    click(run, BENCH.wheel63);
    expect(inked(run)).toEqual([]);
  });

  it('gives a picture of the drawing, and none of an empty sheet', () => {
    const run = paused();
    expect(run.host.picture()).toMatchObject({ width: 2400, height: 2400 });
    click(run, BENCH.line1);
    click(run, BENCH.hideLine);
    expect(run.host.picture()).toBeNull();
    click(run, BENCH.undo);
    expect(run.host.picture()).not.toBeNull();
    click(run, BENCH.clean);
    expect(run.host.picture()).toBeNull();
  });

  it('leaves the background out of a picture when asked to, and stays asked', () => {
    const run = paused();
    expect(run.host.params.view.bool('seeThrough')).toBe(false);
    click(run, BENCH.seeThrough);
    expect(run.host.params.view.bool('seeThrough')).toBe(true);
    // It is about the picture only: the drawing is as it was.
    expect(inked(run)).toEqual([FIRST]);
    expect(run.host.picture()).not.toBeNull();
  });

  it('keeps to a full list of lines', () => {
    const run = paused();
    for (let i = 0; i < 40; i++) {
      click(run, BENCH.tooth);
      click(run, i % 2 === 0 ? BENCH.inSixth : [883 + 15, 60 + 17 + 14]);
    }
    expect(inked(run)).toEqual([FIRST, SIXTH]);
    expect(moves(run)).toBe(false);
  });

  it('gives up a line of a full sheet only for one that is drawn, and gives it back', () => {
    const run = paused();
    for (let i = 0; i < 23; i++) {
      click(run, BENCH.inSixth);
      click(run, BENCH.tooth);
    }
    const full = run.saved();
    // Said while the last line is still in the pen: Play begins the next at once.
    expect(benchText(run, BENCH.undo)).toContain('Full: the next line replaces the first');
    expect(colours(full, 'strokeStyle')).toEqual([FIRST, ...Array<string>(23).fill(SIXTH)]);
    // A pen that has yet to draw takes no line's place, however it is picked.
    click(run, BENCH.inSixth);
    click(run, BENCH.wheel63);
    click(run, BENCH.lift);
    click(run, BENCH.lift);
    expect(run.saved()).toBe(full);
    expect(benchText(run, BENCH.undo)).toContain('Full: the next line replaces the first');
    click(run, BENCH.tooth);
    expect(colours(run.saved(), 'strokeStyle')).toEqual(Array<string>(24).fill(SIXTH));
    click(run, BENCH.undo);
    expect(run.saved()).toBe(full);
    // Nor does closing off the newest line, which is what changing it does.
    click(run, BENCH.undo);
    click(run, BENCH.tooth);
    click(run, [883 + 11 + 7 * 26.125, 60 + 370 + 50 + 11]);
    click(run, BENCH.turnRight);
    expect(colours(run.saved(), 'strokeStyle')).toEqual(colours(full, 'strokeStyle'));
  });

  it('draws nothing more once Pause is pressed', () => {
    const run = runToy(drawingGears, { speed: 8 });
    click(run, BENCH.play);
    run.tick(40);
    expect(moves(run)).toBe(true);
    run.event('move', ...BENCH.play, 0);
    run.event('down', ...BENCH.play, LEFT);
    run.tick();
    const paused = run.saved();
    run.event('up', ...BENCH.play, 0);
    run.tick(10);
    expect(run.saved()).toBe(paused);
  });

  it('gives the same picture of the same lines, whatever gears are in', () => {
    const run = paused();
    const before = run.saved();
    expect(before).toContain('lineWidth=');
    click(run, BENCH.outside);
    click(run, BENCH.wheel84);
    run.tick(120);
    expect(run.saved()).toBe(before);
    run.resize(700, 500);
    run.tick(60);
    expect(run.saved()).toBe(before);
  });

  it('shows one column at a time in a small window, at a size to read and press', () => {
    const run = runToy(drawingGears, {}, { width: 420, height: 320 });
    const unit = 0.9;
    /** A place in the column on show, moved up by this much, or among the buttons over it. */
    const at = (x: number, y: number, slid = 0): [number, number] => [
      (12 + x) * unit,
      60 + (32 + y - slid) * unit,
    ];
    const head = (i: number): [number, number] => [(12 + 25 + i * 52) * unit, 60 + 14 * unit];
    const text = benchText(run, head(1));
    // The pen's column first, with Play in view.
    expect(text).toContain('fillText(Play');
    expect(text).not.toContain('fillText(Roll inside');
    expect(at(50, 208 + 34)[1]).toBeLessThan(320);
    click(run, at(50, 208 + 17));
    expect(moves(run)).toBe(true);
    click(run, at(50, 208 + 17));
    expect(moves(run)).toBe(false);

    click(run, head(0));
    expect(benchText(run, head(1))).toContain('fillText(Roll inside');
    click(run, at(170, 126 + 14));
    expect(run.host.params.view.str('ring')).toBe('out150');
    // Down to the last of the wheels, and no further.
    for (let i = 0; i < 5; i++) click(run, head(3));
    const seen = (320 - 60 - 10) / unit - 32;
    click(run, at(170, 290 + 5 * 60 + 28, 650 - seen));
    expect(run.host.params.view.str('wheel')).toBe('84');
    // What has gone up behind the buttons over the column cannot be pressed through them.
    click(run, head(1));
    expect(run.host.params.view.str('wheel')).toBe('84');
    expect(run.host.params.view.str('ring')).toBe('out150');
    // The wheel moves the column it is over, and changes the gear anywhere else.
    run.event('move', ...at(50, 100), 0);
    run.wheel(1);
    run.tick(2);
    expect(run.host.params.view.str('wheel')).toBe('84');
    run.event('move', 320, 150, 0);
    run.wheel(1);
    run.tick(2);
    expect(run.host.params.view.str('wheel')).not.toBe('84');
  });
});
