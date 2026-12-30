import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRng } from '../src/sdk/rng';
import type { Pointer } from '../src/sdk/types';
import tessellation from '../src/toys/tessellation';
import {
  NODES,
  SHAPES,
  createBend,
  outline,
  outlinePoints,
  scatter,
  type BendShape,
  type Placement,
} from '../src/toys/tessellation/bend';
import { createFlip, crossed } from '../src/toys/tessellation/flip';
import { FAMILIES, bends, createMelt } from '../src/toys/tessellation/melt';
import {
  createPenrose,
  createTriangles,
  cut,
  wheel,
  type PenroseKind,
  type Triangles,
} from '../src/toys/tessellation/penrose';
import type { Sheet, View } from '../src/toys/tessellation/sheet';
import { runToy } from './toy-harness';

// Some of these run the whole toy, which takes a busy CI machine several times as long.
vi.setConfig({ testTimeout: 60_000 });

const DT = 1 / 60;
const VIEW: View = { width: 900, height: 600, unit: 90, lines: 2, dpr: 1 };
const KINDS = Object.keys(SHAPES) as BendShape[];

/**
 * The Penrose triangles in a drawing, as they were filled: each a move and three
 * lines, back to where it began. The outlines over them have two lines each.
 */
const filled = (drawn: string): string[] =>
  drawn.match(/^moveTo\(.*\)\n(?:lineTo\(.*\)\n){3}(?!lineTo)/gm) ?? [];

/** A pointer that is nowhere and holds nothing, to change as a test needs. */
const noHand = (): Pointer => ({
  x: 0,
  y: 0,
  pressX: 0,
  pressY: 0,
  stroke: {
    active: false,
    primary: false,
    secondary: false,
    fromX: 0,
    fromY: 0,
    toX: 0,
    toY: 0,
  },
  px: 0,
  py: 0,
  dx: 0,
  dy: 0,
  speed: 0,
  vx: 0,
  vy: 0,
  down: false,
  primary: false,
  secondary: false,
  pressed: false,
  released: false,
  inside: false,
  wheel: 0,
  notches: 0,
});

/** A hand that works a sheet as the host's pointer would, a tick at a time. */
function handOn(sheet: Sheet, view: View = VIEW) {
  const pointer = noHand();
  const tick = (count = 1): void => {
    for (let i = 0; i < count; i++) {
      sheet.update(DT, pointer, view);
      pointer.pressed = false;
      pointer.released = false;
      pointer.notches = 0;
      pointer.px = pointer.x;
      pointer.py = pointer.y;
      pointer.stroke.fromX = pointer.stroke.toX;
      pointer.stroke.fromY = pointer.stroke.toY;
      if (!pointer.down) pointer.stroke.active = false;
    }
  };
  const hover = (x: number, y: number): void => {
    pointer.inside = true;
    pointer.x = x;
    pointer.y = y;
  };
  const press = (x: number, y: number, right = false): void => {
    hover(x, y);
    pointer.px = x;
    pointer.py = y;
    pointer.down = true;
    pointer.primary = !right;
    pointer.secondary = right;
    pointer.pressed = !right;
    pointer.pressX = x;
    pointer.pressY = y;
    Object.assign(pointer.stroke, {
      active: true,
      primary: !right,
      secondary: right,
      fromX: x,
      fromY: y,
      toX: x,
      toY: y,
    });
  };
  const drag = (x: number, y: number): void => {
    hover(x, y);
    pointer.stroke.toX = x;
    pointer.stroke.toY = y;
  };
  /** The last of the stroke comes on the tick the button is found to be up. */
  const release = (): void => {
    pointer.released = pointer.primary;
    pointer.down = false;
    pointer.primary = false;
    pointer.secondary = false;
  };
  return { pointer, tick, hover, press, drag, release };
}

/** Every side of every tile near the middle, as its points in the sheet's units. */
function sidesOf(kind: BendShape, wires: Float32Array) {
  const shape = SHAPES[kind];
  const points = outlinePoints(shape);
  const local = new Float64Array(points * 2);
  outline(shape, wires, local);
  const place: Placement = { x: 0, y: 0, turn: 0, colour: 0 };
  const sides: { inner: boolean; at: number[] }[] = [];
  for (let j = -4; j <= 4; j++) {
    for (let i = -4; i <= 4; i++) {
      for (let n = 0; n < shape.per; n++) {
        shape.put(i, j, n, place);
        const cos = Math.cos(place.turn * shape.angle);
        const sin = Math.sin(place.turn * shape.angle);
        for (let s = 0; s < shape.sides.length; s++) {
          const at: number[] = [];
          for (let step = 0; step <= NODES + 1; step++) {
            const p = (s * (NODES + 1) + step) % points;
            at.push(
              place.x + local[p * 2] * cos - local[p * 2 + 1] * sin,
              place.y + local[p * 2] * sin + local[p * 2 + 1] * cos,
            );
          }
          sides.push({ inner: Math.abs(i) <= 1 && Math.abs(j) <= 1, at });
        }
      }
    }
  }
  return sides;
}

/** Whether two sides are the same line, walked the same way or the other. */
function sameLine(a: number[], b: number[]): boolean {
  const close = (x: number, y: number): boolean => Math.abs(x - y) < 1e-6;
  const count = a.length / 2;
  let along = true;
  let against = true;
  for (let k = 0; k < count; k++) {
    const r = count - 1 - k;
    if (!close(a[k * 2], b[k * 2]) || !close(a[k * 2 + 1], b[k * 2 + 1])) along = false;
    if (!close(a[k * 2], b[r * 2]) || !close(a[k * 2 + 1], b[r * 2 + 1])) against = false;
  }
  return along || against;
}

/** How many sides near the middle are not shared with exactly one other tile. */
function loose(kind: BendShape, wires: Float32Array): number {
  const sides = sidesOf(kind, wires);
  let count = 0;
  for (const side of sides) {
    if (!side.inner) continue;
    const sharing = sides.filter((other) => sameLine(side.at, other.at)).length;
    // Itself, and the tile on the other side of it.
    if (sharing !== 2) count++;
  }
  return count;
}

describe('bending a tile', () => {
  for (const kind of KINDS) {
    it(`${kind} still fit, however the wires are thrown`, () => {
      const rng = createRng(7);
      const shape = SHAPES[kind];
      const wires = new Float32Array(shape.wires * NODES * 2);
      expect(loose(kind, wires)).toBe(0);
      for (let round = 0; round < 5; round++) {
        scatter(shape, rng, wires);
        expect(wires.some((value) => Math.abs(value) > 0.02)).toBe(true);
        expect(loose(kind, wires)).toBe(0);
      }
    });

    it(`${kind} still fit after a hand has pulled them about`, () => {
      const rng = createRng(11);
      const sheet = createBend(createRng(3), kind);
      const hand = handOn(sheet);
      for (let pull = 0; pull < 25; pull++) {
        const x = rng.range(100, 800);
        const y = rng.range(100, 500);
        hand.press(x, y);
        hand.tick();
        for (let step = 1; step <= 4; step++) {
          hand.drag(x + rng.range(-25, 25) * step, y + rng.range(-25, 25) * step);
          hand.tick();
        }
        hand.release();
        hand.tick(2);
      }
      expect(loose(kind, sheet.wires)).toBe(0);
    });
  }

  it('keeps the node it took hold of under the hand', () => {
    const sheet = createBend(createRng(3), 'squares');
    const hand = handOn(sheet);
    hand.tick();
    // The third node of the top of the tile that stands at the middle.
    const node = (): [number, number] => {
      const local = new Float64Array(outlinePoints(SHAPES.squares) * 2);
      outline(SHAPES.squares, sheet.wires, local);
      return [450 + local[3 * 2] * 90, 300 + local[3 * 2 + 1] * 90];
    };
    const [x, y] = node();
    hand.press(x, y);
    hand.tick();
    hand.drag(x + 13, y - 9);
    hand.tick();
    hand.drag(x + 21, y + 4);
    hand.release();
    hand.tick(3);
    const [nowX, nowY] = node();
    expect(nowX - x).toBeCloseTo(21, 2);
    expect(nowY - y).toBeCloseTo(4, 2);
  });

  it('keeps the node with the hand off the canvas, past its limits and through a resize', () => {
    const sheet = createBend(createRng(3), 'squares');
    const view: View = { ...VIEW };
    const hand = handOn(sheet, view);
    hand.tick();
    const local = new Float64Array(outlinePoints(SHAPES.squares) * 2);
    /** The third node of the top of the middle tile, on the canvas. */
    const node = (): [number, number] => {
      outline(SHAPES.squares, sheet.wires, local);
      return [view.width / 2 + local[3 * 2] * 90, view.height / 2 + local[3 * 2 + 1] * 90];
    };
    const [x, y] = node();
    for (let pull = 0; pull < 2; pull++) {
      hand.press(x, y);
      hand.tick();
      // Off the canvas, which is far past what the wire allows, and back.
      hand.drag(-300, 900);
      hand.pointer.inside = false;
      hand.tick();
      hand.drag(x + 9, y + 6);
      hand.pointer.inside = true;
      hand.tick();
      expect(node()[0]).toBeCloseTo(x + 9, 2);
      expect(node()[1]).toBeCloseTo(y + 6, 2);
      hand.drag(x, y);
      hand.release();
      hand.tick(2);
      expect(node()[0]).toBeCloseTo(x, 2);
      expect(node()[1]).toBeCloseTo(y, 2);
    }

    hand.press(x, y);
    hand.tick();
    // The middle of the canvas moves, and the tile with it, while the hand stays.
    view.width = 1000;
    view.height = 700;
    hand.drag(x + 60, y + 40);
    hand.tick();
    expect(node()[0]).toBeCloseTo(x + 60, 2);
    expect(node()[1]).toBeCloseTo(y + 40, 2);
    // Let go off the canvas, it stays at the limit it was taken to.
    hand.drag(x, -500);
    hand.pointer.inside = false;
    hand.release();
    hand.tick();
    const left = sheet.wires.slice();
    hand.tick(30);
    expect(sheet.wires).toEqual(left);
  });

  it('moves a triangle wire at both ends at once, since a half turn makes one of the other', () => {
    const sheet = createBend(createRng(3), 'triangles');
    const hand = handOn(sheet);
    hand.press(470, 310);
    hand.tick();
    hand.drag(495, 290);
    hand.release();
    hand.tick(2);
    for (let wire = 0; wire < 3; wire++) {
      for (let node = 0; node < NODES; node++) {
        const at = (wire * NODES + node) * 2;
        const twin = (wire * NODES + (NODES - 1 - node)) * 2;
        expect(sheet.wires[at]).toBeCloseTo(-sheet.wires[twin], 6);
        expect(sheet.wires[at + 1]).toBeCloseTo(-sheet.wires[twin + 1], 6);
      }
    }
  });

  it('wanders until it is touched, and then holds still', () => {
    const sheet = createBend(createRng(3), 'pinwheels');
    const hand = handOn(sheet);
    const before = sheet.wires.slice();
    hand.tick(60);
    expect(sheet.wires).not.toEqual(before);

    hand.press(400, 300);
    hand.tick();
    hand.release();
    hand.tick(2);
    const held = sheet.wires.slice();
    hand.tick(600);
    expect(sheet.wires).toEqual(held);

    // New pattern sets it going again.
    sheet.fresh();
    hand.tick(60);
    expect(sheet.wires).not.toEqual(held);
  });

  it('irons flat the wire under the right button, and no other', () => {
    const sheet = createBend(createRng(3), 'squares');
    const hand = handOn(sheet);
    hand.tick();
    // The middle of the top of the tile at the middle, which is wire 0.
    hand.press(495, 300, true);
    hand.tick(180);
    hand.release();
    hand.tick(2);
    const flat = Array.from(sheet.wires.subarray(0, NODES * 2), Math.abs);
    const other = Array.from(sheet.wires.subarray(NODES * 2), Math.abs);
    expect(Math.max(...flat)).toBeLessThan(1e-3);
    expect(Math.max(...other)).toBeGreaterThan(0.02);
  });
});

describe('flipping tiles', () => {
  const cells = (fromX: number, fromY: number, toX: number, toY: number): string[] => {
    const out: string[] = [];
    crossed(fromX, fromY, toX, toY, (i, j) => out.push(`${i},${j}`));
    return out;
  };
  /** The middle of a cell on the canvas of VIEW, where a cell is 49.5 pixels. */
  const middle = (i: number, j: number): [number, number] => [
    450 + (i + 0.5) * 49.5,
    300 + (j + 0.5) * 49.5,
  ];

  it('lists every cell a move enters, in order, and not the one it starts in', () => {
    expect(cells(0.5, 0.5, 3.5, 0.5)).toEqual(['1,0', '2,0', '3,0']);
    expect(cells(0.5, 0.5, 0.5, -2.5)).toEqual(['0,-1', '0,-2', '0,-3']);
    expect(cells(0.2, 0.2, 0.8, 0.9)).toEqual([]);
    const slant = cells(0.2, 0.2, 2.8, 1.9);
    expect(slant).toHaveLength(3);
    expect(slant.at(-1)).toBe('2,1');
    expect(cells(-0.5, -0.5, -3.5, -2.5).at(-1)).toBe('-4,-3');
  });

  it('turns each tile the pointer enters a quarter, with no button held', () => {
    const sheet = createFlip(createRng(5), 'arcs');
    const before = (i: number): number => sheet.quarter(i, 0);
    const hand = handOn(sheet);
    // Coming in from the left is the first thing a hand does, which ends the
    // sheet's own play before it has turned anything.
    hand.hover(...middle(0, 0));
    [hand.pointer.px, hand.pointer.py] = middle(-1, 0);
    hand.tick();
    const was = [0, 1, 2, 3, 4].map(before);
    hand.hover(...middle(3, 0));
    hand.tick();
    // Resting there turns nothing more.
    hand.tick(30);
    expect([0, 1, 2, 3, 4].map(before)).toEqual([
      was[0],
      (was[1] + 1) % 4,
      (was[2] + 1) % 4,
      (was[3] + 1) % 4,
      was[4],
    ]);
  });

  it('sends a ring of turning tiles out from a click', () => {
    const sheet = createFlip(createRng(5), 'corners');
    const at: [number, number][] = [
      [0, 0],
      [3, 0],
      [-4, 4],
      [0, -6],
      [9, 0],
      [7, 7],
    ];
    const was = at.map(([i, j]) => sheet.quarter(i, j));
    const hand = handOn(sheet);
    hand.press(...middle(0, 0));
    hand.tick();
    hand.release();
    // The ring has not got far yet.
    hand.tick(3);
    expect(sheet.quarter(0, -6)).toBe(was[3]);
    hand.tick(120);
    const turned = at.map(([i, j], n) => (sheet.quarter(i, j) - was[n] + 4) % 4);
    expect(turned).toEqual([1, 1, 1, 1, 0, 0]);
  });

  it('turns tiles back with the right button, and by the notch with the wheel', () => {
    const sheet = createFlip(createRng(5), 'arcs');
    const was = [0, 1, 2].map((i) => sheet.quarter(i, 0));
    const hand = handOn(sheet);
    hand.press(...middle(0, 0), true);
    hand.tick();
    hand.drag(...middle(2, 0));
    hand.release();
    hand.tick(2);
    expect([0, 1, 2].map((i) => (sheet.quarter(i, 0) - was[i] + 4) % 4)).toEqual([3, 3, 3]);

    const there = sheet.quarter(2, 0);
    hand.pointer.notches = 2;
    hand.tick();
    expect(sheet.quarter(2, 0)).toBe((there + 2) % 4);
  });

  it('plays by itself until a hand comes', () => {
    const count = (sheet: ReturnType<typeof createFlip>): number => {
      let sum = 0;
      for (let j = -14; j <= 14; j++) for (let i = -14; i <= 14; i++) sum += sheet.quarter(i, j);
      return sum;
    };
    const sheet = createFlip(createRng(5), 'arcs');
    const hand = handOn(sheet);
    const opened = count(sheet);
    hand.tick(120);
    expect(count(sheet)).not.toBe(opened);
  });
});

describe('melting tiles', () => {
  it('leaves a cold edge straight, and bends it no further than twice warm', () => {
    const out = new Float32Array(4);
    const hot = new Float32Array(4);
    for (let family = 0; family < FAMILIES; family++) {
      for (const cls of [0, 1]) {
        bends(family, cls, 0, out);
        expect(Array.from(out)).toEqual(Array.from(new Float32Array([1 / 3, 0, 2 / 3, 0])));
        bends(family, cls, 2, hot);
        bends(family, cls, 5, out);
        expect(out).toEqual(hot);
        // No jump where one stage hands over to the next.
        bends(family, cls, 0.999, out);
        bends(family, cls, 1.001, hot);
        for (let k = 0; k < 4; k++) expect(out[k]).toBeCloseTo(hot[k], 2);
      }
    }
  });

  it('warms under the pointer, further with the button held, and sets again behind it', () => {
    const sheet = createMelt(createRng(9));
    const hand = handOn(sheet);
    // Corner 2, 1 of the grid, whose cells are 63 pixels.
    const [x, y] = [450 + 2 * 63, 300 + 63];
    hand.hover(x, y);
    hand.pointer.px = x;
    hand.pointer.py = y;
    hand.tick(90);
    expect(sheet.heat(2, 1)).toBeGreaterThan(0.9);
    expect(sheet.heat(2, 1)).toBeLessThanOrEqual(1);

    hand.press(x, y);
    hand.tick(90);
    expect(sheet.heat(2, 1)).toBeGreaterThan(1.8);
    hand.release();

    // Off to a far corner of the canvas, and it cools where it was.
    hand.hover(20, 20);
    hand.tick(2);
    hand.tick(900);
    expect(sheet.heat(2, 1)).toBeLessThan(0.01);
  });

  it('takes a hand that let go outside as new when it comes back', () => {
    const sheet = createMelt(createRng(9));
    const hand = handOn(sheet);
    // Corner 0, 0 is the middle of the canvas.
    hand.press(2, 300);
    hand.tick();
    hand.pointer.inside = false;
    hand.release();
    hand.tick(1800);
    const cold = sheet.heat(0, 0);
    hand.hover(898, 300);
    hand.tick();
    expect(sheet.heat(0, 0)).toBeLessThanOrEqual(cold + 0.01);
  });

  it('cools under the right button', () => {
    const sheet = createMelt(createRng(9));
    const hand = handOn(sheet);
    const [x, y] = [450 + 2 * 63, 300 + 63];
    hand.hover(x, y);
    hand.pointer.px = x;
    hand.pointer.py = y;
    hand.tick(90);
    hand.press(x, y, true);
    hand.tick(30);
    expect(sheet.heat(2, 1)).toBeLessThan(0.05);
  });
});

describe('cutting Penrose tiles', () => {
  const PHI = (1 + Math.sqrt(5)) / 2;
  const key = (x: number, y: number): string => `${Math.round(x * 1e7)},${Math.round(y * 1e7)}`;
  const edge = (ax: number, ay: number, bx: number, by: number): string =>
    [key(ax, ay), key(bx, by)].sort().join(' ');

  const grown = (kind: PenroseKind, cuts: number): Triangles => {
    let from = createTriangles(20000);
    let into = createTriangles(20000);
    wheel(kind, 1, from);
    for (let n = 0; n < cuts; n++) {
      expect(cut(kind, from, into)).toBe(true);
      [from, into] = [into, from];
    }
    return from;
  };
  const area = (list: Triangles): number => {
    let sum = 0;
    for (let i = 0; i < list.count; i++) {
      const [ax, ay, bx, by, cx, cy] = list.at.subarray(i * 6, i * 6 + 6);
      sum += Math.abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay)) / 2;
    }
    return sum;
  };

  for (const kind of ['kites', 'rhombs'] as const) {
    it(`${kind}: a cut covers the same ground with smaller triangles of the same two shapes`, () => {
      const whole = area(grown(kind, 0));
      const list = grown(kind, 6);
      expect(area(list)).toBeCloseTo(whole, 9);
      // Each of the two triangles comes in one size only, PHI times smaller a cut.
      const sizes = [new Set<string>(), new Set<string>()];
      for (let i = 0; i < list.count; i++) {
        const [ax, ay, bx, by, cx, cy] = list.at.subarray(i * 6, i * 6 + 6);
        const sides = [
          Math.hypot(bx - ax, by - ay),
          Math.hypot(cx - bx, cy - by),
          Math.hypot(ax - cx, ay - cy),
        ].sort((a, b) => a - b);
        sizes[list.type[i]].add(sides.map((side) => (side * PHI ** 6).toFixed(6)).join());
      }
      expect(sizes[0].size).toBe(1);
      expect(sizes[1].size).toBe(1);
    });

    it(`${kind}: every tile is two halves, and every tile fits its neighbours`, () => {
      const list = grown(kind, 6);
      const halves = new Map<string, number[]>();
      const outline = new Map<string, number>();
      for (let i = 0; i < list.count; i++) {
        const [ax, ay, bx, by, cx, cy] = list.at.subarray(i * 6, i * 6 + 6);
        // B to C is where the two halves of a tile meet. It names B first, since
        // both halves have the very same B and C.
        const spine = `${key(bx, by)} ${key(cx, cy)}`;
        halves.set(spine, [...(halves.get(spine) ?? []), i]);
        for (const side of [edge(cx, cy, ax, ay), edge(ax, ay, bx, by)])
          outline.set(side, (outline.get(side) ?? 0) + 1);
      }
      let checked = 0;
      for (let i = 0; i < list.count; i++) {
        const [ax, ay, bx, by, cx, cy] = list.at.subarray(i * 6, i * 6 + 6);
        // Well inside the rim of the wheel, where every tile has all its neighbours.
        if (Math.max(Math.hypot(ax, ay), Math.hypot(bx, by), Math.hypot(cx, cy)) > 0.8) continue;
        checked++;
        const pair = halves.get(`${key(bx, by)} ${key(cx, cy)}`) ?? [];
        expect(pair).toHaveLength(2);
        expect(list.type[pair[0]]).toBe(list.type[pair[1]]);
        // An outline is drawn by this tile and by the one beside it, and never
        // runs along the middle of a tile.
        for (const side of [edge(cx, cy, ax, ay), edge(ax, ay, bx, by)]) {
          expect(outline.get(side)).toBe(2);
          expect(halves.has(side.split(' ').join(' '))).toBe(false);
        }
        expect(outline.has(edge(bx, by, cx, cy))).toBe(false);
      }
      expect(checked).toBeGreaterThan(200);
    });

    it(`${kind}: a box keeps the triangles that touch it and no others`, () => {
      const all = grown(kind, 5);
      const box = [-0.3, -0.1, 0.2, 0.4] as const;
      let from = createTriangles(20000);
      let into = createTriangles(20000);
      wheel(kind, 1, from);
      for (let n = 0; n < 5; n++) {
        cut(kind, from, into, box);
        [from, into] = [into, from];
      }
      let touching = 0;
      for (let i = 0; i < all.count; i++) {
        const [ax, ay, bx, by, cx, cy] = all.at.subarray(i * 6, i * 6 + 6);
        const out =
          Math.max(ax, bx, cx) < box[0] ||
          Math.min(ax, bx, cx) > box[2] ||
          Math.max(ay, by, cy) < box[1] ||
          Math.min(ay, by, cy) > box[3];
        if (!out) touching++;
      }
      expect(from.count).toBe(touching);
      expect(touching).toBeLessThan(all.count / 2);
    });
  }

  it('says so when there is no room for the pieces', () => {
    const from = createTriangles(10);
    const into = createTriangles(12);
    wheel('kites', 1, from);
    expect(cut('kites', from, into)).toBe(false);
  });
});

describe('drawing a screen full of Penrose tiles', () => {
  const PHI = (1 + Math.sqrt(5)) / 2;
  const LOOK = {
    tiles: ['#000000', '#111111', '#222222', '#333333'],
    rgb: [
      [0, 0, 0],
      [0.1, 0.1, 0.1],
      [0.2, 0.2, 0.2],
      [0.3, 0.3, 0.3],
    ],
    line: '#000000',
    lineRgb: [0, 0, 0],
  } as const;

  /** Three splits of the sheet as it opens, and everything one frame then draws. */
  const split = (kind: PenroseKind, view: View): string[] => {
    const sheet = createPenrose(createRng(1), kind);
    const pointer = noHand();
    // A notch with the first tick, so that the sheet never drifts.
    pointer.notches = -3;
    sheet.update(DT, pointer, view);
    pointer.notches = 0;
    for (let i = 0; i < 60; i++) sheet.update(DT, pointer, view);
    const calls: string[] = [];
    const context = new Proxy({} as Record<string, unknown>, {
      get:
        (_, name: string) =>
        (...args: number[]) =>
          calls.push(`${name}(${args.map((value) => value.toFixed(4)).join()})`),
      set: () => true,
    });
    sheet.draw(context as unknown as CanvasRenderingContext2D, view, LOOK, false);
    return calls;
  };

  /** The triangles that sheet should hold, cut here from the wheel it starts from. */
  const expected = (kind: PenroseKind, view: View): string[] => {
    // Where the sheet opens, and the two units it builds beyond the canvas.
    const [panX, panY] = [0.8, 0.5];
    const halfX = view.width / 2 / view.unit + 2;
    const halfY = view.height / 2 / view.unit + 2;
    const box = [panX - halfX, panY - halfY, panX + halfX, panY + halfY] as const;
    let from = createTriangles(30000);
    let into = createTriangles(30000);
    let fitted = from;
    wheel(kind, PHI ** 24, from);
    for (let n = 0; n < 27; n++) {
      // A list with no room for the next cut leaves the tiles as they are.
      if (!cut(kind, from, into, box)) break;
      [from, into] = [into, from];
      fitted = from;
    }
    return Array.from({ length: fitted.count }, (_, i) => {
      const corner = (n: number): string => {
        const x = view.width / 2 + (fitted.at[i * 6 + n * 2] - panX) * view.unit;
        const y = view.height / 2 + (fitted.at[i * 6 + n * 2 + 1] - panY) * view.unit;
        return `(${x.toFixed(4)},${y.toFixed(4)})`;
      };
      return [0, 1, 2, 0].map(corner).join();
    });
  };

  for (const kind of ['kites', 'rhombs'] as const) {
    for (const size of [90, 40]) {
      it(`${kind} at Tile size ${size}: every tile, in a few long paths with no closePath`, () => {
        const view: View = { width: 1920, height: 1080, unit: size, lines: 2, dpr: 1 };
        const calls = split(kind, view);
        const times = (name: string): number =>
          calls.filter((call) => call.startsWith(`${name}(`)).length;

        // Chrome takes longer over each closePath() the longer its path is.
        expect(times('closePath')).toBe(0);
        // Four colours at five brightnesses, and the outlines.
        expect(times('beginPath')).toBeLessThanOrEqual(21);
        expect(times('fill')).toBeLessThanOrEqual(20);
        expect(times('stroke')).toBeLessThanOrEqual(21);

        const drawn = filled(calls.join('\n') + '\n').map((triangle) =>
          triangle
            .trim()
            .replace(/moveTo|lineTo/g, '')
            .split('\n')
            .join(),
        );
        const wanted = expected(kind, view);
        expect(wanted.length).toBeGreaterThan(5000);
        expect(drawn.sort()).toEqual(wanted.sort());
      });
    }
  }
});

describe('the Tessellation toy', () => {
  afterEach(() => vi.unstubAllGlobals());

  const tilings = (): string[] => {
    const control = tessellation.controls?.find((each) => each.id === 'tiling');
    if (control?.type !== 'select') throw new Error('There is no Tiling control.');
    return control.options.map((option) => option.value);
  };

  it('is doing something the frame it opens, in every tiling', () => {
    for (const tiling of tilings()) {
      const run = runToy(tessellation, { tiling });
      const first = run.drawing();
      expect(first.length, tiling).toBeGreaterThan(1000);
      run.tick(30);
      expect(run.drawing() === first, tiling).toBe(false);
      vi.unstubAllGlobals();
    }
  });

  it('takes whatever a hand does in the smallest window, in every tiling', () => {
    for (const tiling of tilings()) {
      const run = runToy(tessellation, { tiling, size: 40, lines: 0 }, { width: 420, height: 140 });
      run.tick(5);
      run.event('move', 200, 70, 0);
      run.wheel(-3);
      run.tick(2);
      run.event('down', 200, 70, 1);
      run.event('move', 320, 20, 1);
      run.tick();
      run.event('up', 320, 20, 0);
      run.event('down', 100, 100, 2);
      run.tick(3);
      run.event('move', 5, 5, 2);
      run.wheel(4);
      run.resize(1100, 720);
      run.event('up', 5, 5, 0);
      run.event('leave', 5, 5, 0);
      run.tick(30);
      expect(run.drawing().length, tiling).toBeGreaterThan(1000);
      vi.unstubAllGlobals();
    }
  });

  /** What is drawn with the pointer resting on the canvas, once nothing moves by itself. */
  const settled = (run: ReturnType<typeof runToy>): string => {
    run.tick(240);
    return run.drawing();
  };

  it('keeps what was made through a smaller window and back', () => {
    for (const tiling of ['bend-trefoils', 'flip-corners', 'penrose-rhombs']) {
      const run = runToy(tessellation, { tiling });
      run.tick(10);
      // Far out to the right, where a narrow window does not reach.
      run.event('move', 1000, 400, 0);
      run.tick(2);
      run.event('down', 1000, 400, 1);
      run.tick(2);
      run.event('move', 1040, 430, 1);
      run.tick(2);
      run.event('up', 1040, 430, 0);
      run.event('move', 300, 300, 0);
      const before = settled(run);
      run.resize(420, 320);
      run.tick(5);
      run.resize(1100, 720);
      run.event('move', 300, 300, 0);
      expect(settled(run) === before, tiling).toBe(true);
      vi.unstubAllGlobals();
    }
  });

  it('finds a tiling as it was left, after a look at another', () => {
    const run = runToy(tessellation);
    run.tick(10);
    run.event('move', 500, 300, 0);
    run.event('down', 500, 300, 1);
    run.tick(2);
    run.event('move', 530, 270, 1);
    run.tick(2);
    run.event('up', 530, 270, 0);
    const before = settled(run);
    run.host.params.view.set('tiling', 'melt');
    run.tick(20);
    expect(run.drawing() === before).toBe(false);
    run.host.params.view.set('tiling', 'bend-pinwheels');
    expect(settled(run) === before).toBe(true);
  });

  it('shows handles to the hand and leaves them out of a saved picture', () => {
    const run = runToy(tessellation);
    run.tick(10);
    run.event('move', 500, 300, 0);
    run.tick(2);
    expect(run.drawing()).toContain('arc(');
    // The picture is what is on the canvas when it is copied.
    const saved = run.saved();
    expect(saved).toContain('drawImage(');
    expect(saved.slice(0, saved.indexOf('drawImage('))).not.toContain('arc(');
    // And the handles are back for the hand at once.
    expect(saved.slice(saved.indexOf('drawImage('))).toContain('arc(');
  });

  it('draws every edge of a melted tile the same from both sides', () => {
    const run = runToy(tessellation, { tiling: 'melt' });
    run.tick(120);
    const count = new Map<string, number>();
    let slanted = 0;
    let first: [number, number] | null = null;
    let last: [number, number] | null = null;
    const join = (a: [number, number], b: [number, number]): void => {
      const inside = (p: [number, number]): boolean =>
        p[0] > 0 && p[0] < run.width && p[1] > 0 && p[1] < run.height;
      if (!inside(a) || !inside(b)) return;
      // The outline ends where it began, and closing it adds nothing.
      if (a[0] === b[0] && a[1] === b[1]) return;
      const name = [a, b]
        .map((p) => `${p[0].toFixed(2)},${p[1].toFixed(2)}`)
        .sort()
        .join(' ');
      count.set(name, (count.get(name) ?? 0) + 1);
      if (Math.abs(a[0] - b[0]) > 1 && Math.abs(a[1] - b[1]) > 1) slanted++;
    };
    for (const call of run.drawing().split('\n')) {
      const found = /^(moveTo|lineTo)\((-?[\d.]+),(-?[\d.]+)\)$/.exec(call);
      if (found) {
        const at: [number, number] = [Number(found[2]), Number(found[3])];
        if (found[1] === 'moveTo') first = at;
        else if (last) join(last, at);
        last = at;
      } else if (call === 'closePath()' && first && last) {
        join(last, first);
      }
    }
    expect(count.size).toBeGreaterThan(300);
    // The spot that wanders has melted some of them, or this checks only squares.
    expect(slanted).toBeGreaterThan(20);
    expect([...count.values()].filter((times) => times !== 2)).toEqual([]);
  });

  it('splits Penrose tiles with the wheel, slides them with a drag, and lets them glide', () => {
    const tiles = (drawn: string): number => filled(drawn).length;
    const run = runToy(tessellation, { tiling: 'penrose-kites' });
    run.tick(10);
    run.event('move', 500, 300, 0);
    run.tick(2);
    const coarse = tiles(settled(run));
    run.wheel(-1);
    const fine = tiles(settled(run));
    // Each cut makes PHI squared as many, near enough at the edges.
    expect(fine / coarse).toBeGreaterThan(2.2);
    expect(fine / coarse).toBeLessThan(3);
    run.wheel(1);
    expect(tiles(settled(run))).toBe(coarse);

    // A slow drag that stops before letting go leaves the plane where it was put.
    const rest = settled(run);
    run.event('down', 500, 300, 1);
    run.tick(2);
    run.event('move', 560, 320, 1);
    run.tick(30);
    run.event('up', 560, 320, 0);
    run.tick(2);
    const put = run.drawing();
    expect(put === rest).toBe(false);
    expect(run.drawing() === put).toBe(true);

    // A throw goes on after the hand has let go, and comes to rest.
    run.event('down', 560, 320, 1);
    run.tick();
    for (let step = 1; step <= 6; step++) {
      run.event('move', 560 + step * 30, 320, 1);
      run.tick();
    }
    run.event('up', 740, 320, 0);
    run.tick();
    const thrown = run.drawing();
    expect(run.drawing() === thrown).toBe(false);
    const stopped = settled(run);
    expect(run.drawing() === stopped).toBe(true);
  });

  /** Where the big handle is drawn: the node the hand is nearest to. */
  const handle = (run: ReturnType<typeof runToy>): [number, number] => {
    const found = [...run.drawing().matchAll(/^arc\((-?[\d.]+),(-?[\d.]+),6\.5000,/gm)];
    expect(found).toHaveLength(1);
    return [Number(found[0][1]), Number(found[0][2])];
  };

  it('brings a pulled node back with the hand, even from past its limit', () => {
    for (const size of [40, 90]) {
      const run = runToy(
        tessellation,
        { tiling: 'bend-squares', size },
        { width: 900, height: 600 },
      );
      // A click, so that the wires stop wandering.
      run.event('move', 470, 303, 0);
      run.event('down', 470, 303, 1);
      run.tick();
      run.event('up', 470, 303, 0);
      run.tick(2);
      const [x, y] = handle(run);
      run.event('move', x, y, 0);
      run.event('down', x, y, 1);
      run.tick();
      run.event('move', x, y + 50, 1);
      run.tick();
      run.event('move', x, y, 1);
      run.tick();
      run.event('up', x, y, 0);
      run.tick(2);
      const [backX, backY] = handle(run);
      expect(backX, String(size)).toBeCloseTo(x, 1);
      expect(backY, String(size)).toBeCloseTo(y, 1);
      vi.unstubAllGlobals();
    }
  });

  const triangles = (run: ReturnType<typeof runToy>): number => filled(settled(run)).length;

  it('gets its fine Penrose tiles back after a larger window', () => {
    for (const tiling of ['penrose-kites', 'penrose-rhombs']) {
      const small = { width: 500, height: 400 };
      const run = runToy(tessellation, { tiling, size: 40 }, small);
      run.event('move', 250, 200, 0);
      run.tick(2);
      run.wheel(-3);
      const fine = triangles(run);
      run.resize(1920, 1080);
      const large = triangles(run);
      expect(large, tiling).toBeLessThanOrEqual(30000);
      run.resize(small.width, small.height);
      expect(triangles(run), tiling).toBe(fine);
      vi.unstubAllGlobals();
    }
  });

  it('keeps the split asked for through any run of windows, at either end of Tile size', () => {
    for (const size of [40, 160]) {
      const run = runToy(
        tessellation,
        { tiling: 'penrose-kites', size },
        { width: 500, height: 400 },
      );
      run.event('move', 250, 200, 0);
      run.tick(2);
      run.wheel(-3);
      const fine = triangles(run);
      for (const [width, height] of [
        [1920, 1080],
        [800, 600],
        [3840, 2160],
        [420, 140],
        [1920, 1080],
        [500, 400],
      ]) {
        run.resize(width, height);
        run.tick();
      }
      expect(triangles(run), String(size)).toBe(fine);
      vi.unstubAllGlobals();
    }
  });

  it('remembers a split there was no room for, and joins from what is on show', () => {
    const open = () => {
      const run = runToy(
        tessellation,
        { tiling: 'penrose-kites', size: 40 },
        { width: 1920, height: 1080 },
      );
      run.event('move', 250, 200, 0);
      run.tick(2);
      return run;
    };
    let run = open();
    const before = triangles(run);
    run.wheel(-3);
    const capped = triangles(run);
    expect(capped).toBeLessThanOrEqual(30000);
    run.resize(500, 400);
    const small = triangles(run);
    run.wheel(3);
    // Three notches were asked for and all three are there to take back.
    expect(small / triangles(run)).toBeGreaterThan(12);
    vi.unstubAllGlobals();

    run = open();
    run.wheel(-3);
    // Near enough: it drifted a different while before the first touch.
    expect(triangles(run) / capped).toBeCloseTo(1, 1);
    run.wheel(1);
    const joined = triangles(run);
    // The first notch back joins tiles, where it could have only undone a wish.
    expect(joined).toBeLessThan(capped * 0.6);
    expect(joined).toBeGreaterThanOrEqual(before * 0.3);
  });

  /**
   * Points of melted outlines near the middle of the canvas that are off the grid
   * of squares, which only a warm tile has.
   */
  const kinks = (run: ReturnType<typeof runToy>, cell: number): number => {
    const off = (value: number): number => Math.abs(value - Math.round(value / cell) * cell);
    let count = 0;
    for (const found of run.drawing().matchAll(/^lineTo\((-?[\d.]+),(-?[\d.]+)\)$/gm)) {
      const dx = Number(found[1]) - run.width / 2;
      const dy = Number(found[2]) - run.height / 2;
      if (Math.hypot(dx, dy) > cell * 1.5) continue;
      if (Math.min(off(dx), off(dy)) > 0.1) count++;
    }
    return count;
  };

  it('warms only where a hand comes back in, not the way from where it left', () => {
    for (const size of [40, 90]) {
      const run = runToy(tessellation, { tiling: 'melt', size }, { width: 900, height: 600 });
      run.event('move', 2, 300, 0);
      // Long enough for whatever opened warm to set.
      run.tick(2100);
      expect(kinks(run, 0.7 * size), String(size)).toBe(0);
      run.event('leave', 2, 300, 0);
      run.tick();
      // The wandering spot, which takes over meanwhile, is elsewhere just now.
      expect(kinks(run, 0.7 * size), String(size)).toBe(0);
      run.event('move', 898, 300, 0);
      run.tick();
      expect(kinks(run, 0.7 * size), String(size)).toBe(0);
      vi.unstubAllGlobals();
    }
  });
});
