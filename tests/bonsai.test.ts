import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRng } from '../src/sdk/rng';
import bonsai from '../src/toys/bonsai';
import { SNOW, createFoliage, type View } from '../src/toys/bonsai/foliage';
import { POTS } from '../src/toys/bonsai/scene';
import { SPECIES, speciesOf } from '../src/toys/bonsai/species';
import {
  HABIT,
  MAX_NODES,
  SLOTS,
  TWIG,
  UNDOS,
  createTree,
  type Tree,
} from '../src/toys/bonsai/tree';
import { MAX_DROPS, createWater } from '../src/toys/bonsai/water';
import { runToy, type ToyRun } from './toy-harness';

vi.setConfig({ testTimeout: 60_000 });

const DT = 1 / 60;
/** Far enough down that a piece is out of any picture. */
const FLOOR = -3;
const VIEW: View = { left: -2, right: 2, top: 1.9, floor: -0.6 };

const grown = (seed = 7, seconds = 200) => {
  const rng = createRng(seed);
  const tree = createTree(rng);
  tree.plant(seconds);
  return { tree, rng };
};
const live = (tree: Tree, seconds: number, pace = 1, breeze = 0): void => {
  for (let n = 0; n < seconds * 60; n++) tree.step(DT, pace, breeze, FLOOR);
};
/** Every segment in use, and whether it has been cut off. */
const segments = (tree: Tree, loose: boolean): number[] =>
  Array.from(tree.list.subarray(0, tree.live)).filter((i) => (tree.loose[i] === 1) === loose);
const foot = (tree: Tree): number => segments(tree, false).find((i) => tree.parent[i] < 0) ?? -1;
/** The bough whose end is furthest out to one side. */
const furthest = (tree: Tree): number =>
  segments(tree, false)
    .filter((i) => tree.order[i] === 1)
    .reduce((best, i) => (Math.abs(tree.x[i]) > Math.abs(tree.x[best]) ? i : best));
/** Leaves that are out, on the tree itself. */
const inLeaf = (tree: Tree): number => {
  let n = 0;
  for (const i of segments(tree, false))
    for (let k = i * SLOTS; k < (i + 1) * SLOTS; k++)
      if (tree.leafSize[k] > 0 && tree.leafOut[k] > 0.5) n++;
  return n;
};
const sound = (tree: Tree): void => {
  for (const i of segments(tree, false).concat(segments(tree, true))) {
    expect(Number.isFinite(tree.x[i] + tree.y[i] + tree.radius[i] + tree.angle[i])).toBe(true);
  }
  expect(tree.live).toBeLessThanOrEqual(MAX_NODES);
};

describe('the tree', () => {
  it('is the same tree from the same seed, and another from another', () => {
    const [a, b, other] = [grown(3).tree, grown(3).tree, grown(4).tree];
    expect(a.live).toBe(b.live);
    expect(Array.from(a.x.subarray(0, 200))).toEqual(Array.from(b.x.subarray(0, 200)));
    expect(Array.from(a.x.subarray(0, 200))).not.toEqual(Array.from(other.x.subarray(0, 200)));
  });

  it('grows to fill its picture and stays in it', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const { tree } = grown(seed, 900);
      live(tree, 20, 5, 1);
      sound(tree);
      expect(tree.live).toBeGreaterThan(300);
      let top = 0;
      for (const i of segments(tree, false)) {
        // A segment's length past the edges that growth stops at, and no further.
        expect(Math.abs(tree.x[i])).toBeLessThan(1.45);
        expect(tree.y[i]).toBeLessThan(1.82);
        expect(tree.y[i]).toBeGreaterThan(-0.1);
        top = Math.max(top, tree.y[i]);
      }
      expect(top).toBeGreaterThan(1);
    }
  });

  it('has a trunk far thicker than its twigs, and thickest at the foot', () => {
    const { tree } = grown(7, 400);
    const at = foot(tree);
    expect(tree.radius[at]).toBeGreaterThan(TWIG * 10);
    for (const i of segments(tree, false)) {
      expect(tree.radius[i]).toBeLessThanOrEqual(tree.radius[at]);
      if (tree.order[i] === 3) expect(tree.radius[i]).toBeLessThan(TWIG * 3);
    }
  });

  it('branches to both sides', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const { tree } = grown(seed, 400);
      const boughs = segments(tree, false).filter(
        (i) => tree.order[i] === 1 && tree.order[tree.parent[i]] === 0,
      );
      const right = boughs.filter((i) => Math.cos(tree.angle[i]) > 0).length;
      expect(boughs.length).toBeGreaterThan(5);
      expect(right).toBeGreaterThan(1);
      expect(boughs.length - right).toBeGreaterThan(1);
    }
  });

  it('does not stop growing once it is grown', () => {
    expect(grown(7, 1500).tree.live).toBeGreaterThan(grown(7, 300).tree.live + 20);
  });

  it('stays as it is with growth at nothing', () => {
    const { tree } = grown(7, 60);
    const before = tree.live;
    const lengths = Array.from(tree.length.subarray(0, 200));
    live(tree, 20, 0);
    expect(tree.live).toBe(before);
    expect(Array.from(tree.length.subarray(0, 200))).toEqual(lengths);
  });

  it('drops what is cut off in one piece, and buds again from the stub', () => {
    const { tree } = grown(7, 300);
    const before = tree.live;
    const bough = segments(tree, false).find((i) => tree.order[i] === 1) ?? -1;
    const long = tree.length[bough];
    tree.cut(bough, 0.5);
    expect(tree.length[bough]).toBeCloseTo(long / 2, 5);
    const fallen = segments(tree, true);
    expect(fallen.length).toBeGreaterThan(20);
    // One more segment than there was: the far half of the one cut through.
    expect(tree.live).toBe(before + 1);

    // It falls as it was: no segment of it moves against another.
    const [a, b] = [fallen[1], fallen[fallen.length - 1]];
    const apart = Math.hypot(tree.x[a] - tree.x[b], tree.y[a] - tree.y[b]);
    const height = tree.by[fallen[0]];
    live(tree, 0.4, 0);
    expect(tree.by[fallen[0]]).toBeLessThan(height - 0.1);
    expect(Math.hypot(tree.x[a] - tree.x[b], tree.y[a] - tree.y[b])).toBeCloseTo(apart, 4);

    live(tree, 3, 0);
    expect(segments(tree, true)).toEqual([]);
    const bare = tree.live;
    expect(bare).toBeLessThan(before - 20);
    live(tree, 90);
    expect(tree.live).toBeGreaterThan(bare + 20);
    sound(tree);
  });

  it('leaves a stump when it is cut at the foot, and grows a new tree on it', () => {
    const { tree } = grown(7, 300);
    const at = foot(tree);
    const [thick, long] = [tree.radius[at], tree.length[at]];
    tree.cut(at, 0);
    live(tree, 4, 0);
    expect(tree.live).toBe(1);
    expect(tree.length[at]).toBeCloseTo(long / 2, 5);
    live(tree, 120);
    expect(tree.live).toBeGreaterThan(200);
    // Wood never thins: the new tree stands on the old foot.
    expect(tree.radius[at]).toBeGreaterThanOrEqual(thick);
    sound(tree);
  });

  /** Pull the end of a bough up for two seconds, and let go. Says where it started. */
  const bendUp = (tree: Tree, bough: number): [number, number] => {
    const [x, y] = [tree.x[bough], tree.y[bough]];
    for (let n = 0; n < 120; n++) {
      tree.pull(bough, 1, x, y + 0.4, DT);
      tree.step(DT, 0, 0, FLOOR);
    }
    expect(tree.y[bough]).toBeGreaterThan(y + 0.2);
    return [x, y];
  };

  it('bends only the limb that is held, and leaves it where it was put', () => {
    const { tree } = grown(7, 300);
    const bough = furthest(tree);
    const others = segments(tree, false).filter((i) => tree.order[i] === 0);
    const before = others.map((i) => tree.angle[i]);
    bendUp(tree, bough);
    const [bentX, bentY] = [tree.x[bough], tree.y[bough]];
    // The trunk it grows from has not been turned by it.
    others.forEach((i, n) => expect(tree.angle[i]).toBeCloseTo(before[n], 5));
    live(tree, 5, 0);
    expect(tree.x[bough]).toBeCloseTo(bentX, 4);
    expect(tree.y[bough]).toBeCloseTo(bentY, 4);
  });

  it('winds wire along one whole limb, and takes it off again', () => {
    const { tree } = grown(7, 300);
    const bough = furthest(tree);
    const limb = (): number[] => segments(tree, false).filter((i) => tree.wired[i] === 1);
    expect(limb()).toEqual([]);
    expect(tree.wire(bough)).toBe(true);
    const wound = limb();
    expect(wound.length).toBeGreaterThan(4);
    expect(wound).toContain(bough);
    // That limb and no other: every segment is a bough, one grown from the last.
    for (const i of wound) expect(tree.order[i]).toBe(1);
    expect(wound.filter((i) => !wound.includes(tree.parent[i])).length).toBe(1);
    expect(tree.wire(wound[0])).toBe(false);
    expect(limb()).toEqual([]);
  });

  it('springs back when bare wood is let go: only wire keeps a bend', () => {
    const { tree } = grown(7, 300);
    const bough = furthest(tree);
    const [x, y] = bendUp(tree, bough);
    tree.relax();
    live(tree, 10, 0);
    expect(tree.x[bough]).toBeCloseTo(x, 3);
    expect(tree.y[bough]).toBeCloseTo(y, 3);

    // Under wire the same bend stays when the hand lets go.
    tree.wire(bough);
    bendUp(tree, bough);
    const [bentX, bentY] = [tree.x[bough], tree.y[bough]];
    tree.relax();
    live(tree, 10, 0);
    expect(tree.x[bough]).toBeCloseTo(bentX, 3);
    expect(tree.y[bough]).toBeCloseTo(bentY, 3);
  });

  it('goes back when its wire is taken off too soon, and keeps its shape once the wood has set', () => {
    const early = grown(7, 300).tree;
    const bough = furthest(early);
    early.wire(bough);
    const [x, y] = bendUp(early, bough);
    const [bentX, bentY] = [early.x[bough], early.y[bough]];
    // Unwired at once, before the wood has grown into its new shape, it springs back.
    early.wire(bough);
    live(early, 10, 0);
    expect(early.x[bough]).toBeCloseTo(x, 3);
    expect(early.y[bough]).toBeCloseTo(y, 3);

    const late = grown(7, 300).tree;
    late.wire(bough);
    bendUp(late, bough);
    const wound = (): number => segments(late, false).filter((i) => late.wired[i] === 1).length;
    expect(wound()).toBeGreaterThan(4);
    // With no time passing the wire stays on for good.
    live(late, 30, 0);
    expect(wound()).toBeGreaterThan(4);
    // A year or so of growth, and it comes off by itself with the shape kept.
    live(late, 60);
    expect(wound()).toBe(0);
    live(late, 10, 0);
    expect(Math.hypot(late.x[bough] - bentX, late.y[bough] - bentY)).toBeLessThan(0.02);
  });

  it('takes its wire with it when it is cut', () => {
    const { tree } = grown(7, 300);
    const bough = segments(tree, false).find((i) => tree.order[i] === 1) ?? -1;
    tree.wire(bough);
    tree.cut(bough, 0.5);
    expect(segments(tree, true).filter((i) => tree.wired[i] === 1).length).toBeGreaterThan(2);
    expect(tree.wired[bough]).toBe(1);
    // What has been cut off is nobody's to wire.
    expect(tree.wire(segments(tree, true)[0])).toBe(false);
  });

  it('gives slowly in the trunk and quickly in a twig', () => {
    /** How much of the way it will go in the end it has gone in a tenth of a second. */
    const quick = (pick: (tree: Tree) => number): number => {
      const { tree } = grown(7, 300);
      const i = pick(tree);
      const [x, y] = [tree.x[i], tree.y[i]];
      let soon = 0;
      for (let n = 0; n < 180; n++) {
        tree.pull(i, 1, x + 0.2, y, DT);
        tree.step(DT, 0, 0, FLOOR);
        if (n === 5) soon = Math.hypot(tree.x[i] - x, tree.y[i] - y);
      }
      const last = Math.hypot(tree.x[i] - x, tree.y[i] - y);
      expect(last).toBeGreaterThan(0.01);
      return soon / last;
    };
    const twig = quick(
      (tree) =>
        segments(tree, false).find((i) => tree.order[i] === 3 && tree.length[i] > 0.03) ?? -1,
    );
    const trunk = quick((tree) => tree.list[3]);
    expect(trunk).toBeGreaterThan(0);
    expect(twig).toBeGreaterThan(trunk * 1.4);
  });

  it('keeps its trunk out of the soil, and its numbers whole, however it is pulled', () => {
    const { tree } = grown(7, 300);
    const at = foot(tree);
    const bough = furthest(tree);
    for (const [x, y] of [
      [3, -3],
      [-3, -3],
      [tree.bx[bough], tree.by[bough]],
      [0, 0],
    ]) {
      for (let n = 0; n < 240; n++) {
        tree.pull(n % 2 ? bough : tree.list[4], 0.5, x, y, DT);
        tree.step(DT, 1, 1, FLOOR);
      }
      sound(tree);
      expect(Math.sin(tree.angle[at])).toBeGreaterThan(0.35);
    }
  });

  it('shivers under a passing hand, the twigs most, and comes to rest again', () => {
    const { tree } = grown(7, 300);
    const twig = segments(tree, false).find((i) => tree.order[i] === 3) ?? -1;
    for (let n = 0; n < 6; n++) {
      tree.brush(tree.x[twig], tree.y[twig] - 0.02, 2, 0.5);
      tree.step(DT, 0, 0, FLOOR);
    }
    expect(Math.abs(tree.bend[twig])).toBeGreaterThan(0.01);
    expect(Math.abs(tree.bend[foot(tree)])).toBeLessThan(Math.abs(tree.bend[twig]) * 0.1);
    live(tree, 8, 0);
    for (const i of segments(tree, false)) expect(Math.abs(tree.bend[i])).toBeLessThan(1e-3);
  });

  it('moves in a breath of air from a click on nothing', () => {
    const { tree } = grown(7, 300);
    const bough = furthest(tree);
    tree.puff(tree.x[bough] * 0.8, tree.y[bough] - 0.15);
    live(tree, 0.2, 0);
    const stirred = segments(tree, false).filter((i) => Math.abs(tree.bend[i]) > 0.005);
    expect(stirred.length).toBeGreaterThan(10);
  });

  it('always has a segment to spare for a cut, however often it is cut', () => {
    const { tree, rng } = grown(7, 2000);
    for (let n = 0; n < 60; n++) {
      const on = segments(tree, false);
      const before = segments(tree, true).length;
      tree.cut(on[rng.int(0, on.length)], rng.next());
      expect(segments(tree, true).length).toBeGreaterThan(before - 1);
      live(tree, 0.3, 5, 1);
      sound(tree);
    }
    live(tree, 6, 5, 1);
    expect(segments(tree, true)).toEqual([]);
    sound(tree);
  });

  it('finds the wood under a click, and nothing in the open air', () => {
    const { tree } = grown(7, 300);
    const trunk = tree.list[3];
    const [x, y] = [(tree.bx[trunk] + tree.x[trunk]) / 2, (tree.by[trunk] + tree.y[trunk]) / 2];
    expect(tree.hit(x, y, 0.03)).toBe(trunk);
    expect(tree.where).toBeCloseTo(0.5, 1);
    expect(tree.hit(-1.3, 0.1, 0.03)).toBe(-1);
    // What has been cut off cannot be taken hold of.
    tree.cut(trunk, 0.5);
    for (const i of segments(tree, true)) {
      expect(tree.hit((tree.bx[i] + tree.x[i]) / 2, (tree.by[i] + tree.y[i]) / 2, 0)).not.toBe(i);
    }
  });

  it('is not the tree its neighbour is: taller or shorter, fuller or barer, leaning its own way', () => {
    const boughs = new Set<number>();
    const tops: number[] = [];
    const leans: number[] = [];
    for (let seed = 1; seed <= 12; seed++) {
      const { tree } = grown(seed, 300);
      const wood = segments(tree, false);
      // A bough is a limb of its kind that grows from the trunk and not from another bough.
      boughs.add(
        wood.filter((i) => tree.order[i] === 1 && tree.order[tree.parent[i]] === 0).length,
      );
      const trunk = wood.filter((i) => tree.order[i] === 0);
      const top = trunk.reduce((best, i) => (tree.y[i] > tree.y[best] ? i : best));
      tops.push(tree.y[top]);
      leans.push(tree.x[top]);
    }
    expect(boughs.size).toBeGreaterThan(3);
    expect(Math.max(...tops) - Math.min(...tops)).toBeGreaterThan(0.25);
    expect(Math.min(...leans)).toBeLessThan(-0.05);
    expect(Math.max(...leans)).toBeGreaterThan(0.05);
  });

  it('grows each kind of tree whole and in its picture, and each in its own way', () => {
    /** How much of its twigs point down, and how steeply its boughs rise. */
    const hanging = (tree: Tree): number => {
      const twigs = segments(tree, false).filter((i) => tree.order[i] > 1 && tree.length[i] > 0.01);
      return twigs.filter((i) => tree.y[i] < tree.by[i]).length / twigs.length;
    };
    const rise = (tree: Tree): number => {
      const boughs = segments(tree, false).filter(
        (i) => tree.order[i] === 1 && tree.length[i] > 0.01,
      );
      return (
        boughs.reduce((sum, i) => sum + (tree.y[i] - tree.by[i]) / tree.length[i], 0) /
        boughs.length
      );
    };
    const grownAs = (id: string): Tree => {
      const tree = createTree(createRng(7));
      tree.plant(300, speciesOf(id).habit);
      live(tree, 5);
      return tree;
    };
    expect(SPECIES.map((kind) => kind.id)).toEqual(['cherry', 'maple', 'pine', 'willow']);
    // The first is the tree there was before there were kinds.
    expect(SPECIES[0].habit).toBe(HABIT);
    for (const kind of SPECIES) {
      const tree = grownAs(kind.id);
      sound(tree);
      expect(segments(tree, false).length).toBeGreaterThan(200);
      for (const i of segments(tree, false)) {
        expect(Math.abs(tree.x[i])).toBeLessThan(1.5);
        expect(tree.y[i]).toBeLessThan(1.85);
        expect(tree.y[i]).toBeGreaterThan(-0.15);
      }
    }
    expect(hanging(grownAs('willow'))).toBeGreaterThan(0.75);
    expect(hanging(grownAs('cherry'))).toBeLessThan(0.3);
    expect(rise(grownAs('willow'))).toBeGreaterThan(rise(grownAs('pine')) + 0.3);
    expect(rise(grownAs('cherry'))).toBeGreaterThan(rise(grownAs('pine')) + 0.1);
  });

  it('bends its trunk in a curve, and hardly at the foot', () => {
    const { tree } = grown(7, 300);
    const trunk = segments(tree, false).filter((i) => tree.order[i] === 0);
    const high = trunk.reduce((best, i) => (tree.y[i] > tree.y[best] ? i : best));
    const held = trunk[Math.floor(trunk.length * 0.6)];
    const before = trunk.map((i) => tree.angle[i]);
    const [x, y] = [tree.x[held], tree.y[held]];
    for (let n = 0; n < 120; n++) {
      tree.pull(held, 1, x + 0.5, y, DT);
      tree.step(DT, 0, 0, FLOOR);
    }
    expect(tree.x[held]).toBeGreaterThan(x + 0.15);
    const turned = trunk.map((i, n) => Math.abs(tree.angle[i] - before[n]));
    // The foot gives least, and what is above the hand is carried round whole.
    expect(turned[0]).toBeLessThan(0.12);
    expect(Math.max(...turned)).toBeGreaterThan(turned[0] * 3);
    expect(tree.y[high]).toBeGreaterThan(0.2);
    sound(tree);
  });

  it('marks the limb that wire would go along, and nothing once it is told to stop', () => {
    const { tree } = grown(7, 300);
    const bough = furthest(tree);
    const marked = (): number[] => segments(tree, false).filter((i) => tree.marked[i] === 1);
    tree.mark(bough);
    const shown = marked();
    tree.wire(bough);
    expect(shown).toEqual(segments(tree, false).filter((i) => tree.wired[i] === 1));
    tree.mark(-1);
    expect(marked()).toEqual([]);
  });

  it('goes back to how it was before a wire, a bend and a cut, one at a time', () => {
    const { tree } = grown(7, 300);
    const shape = (): string =>
      [
        tree.live,
        segments(tree, true).length,
        segments(tree, false).filter((i) => tree.wired[i] === 1).length,
        ...segments(tree, false).map((i) => `${tree.x[i].toFixed(4)},${tree.y[i].toFixed(4)}`),
      ].join(' ');
    live(tree, 1, 0);
    const whole = shape();
    expect(tree.undos).toBe(0);
    expect(tree.undo()).toBe(false);
    expect(shape()).toBe(whole);

    const bough = furthest(tree);
    tree.keep();
    tree.wire(bough);
    const wound = shape();
    tree.keep();
    bendUp(tree, bough);
    live(tree, 1, 0);
    const bent = shape();
    tree.keep();
    tree.cut(foot(tree), 0.6);
    live(tree, 1, 0);
    expect(segments(tree, true).length).toBeGreaterThan(100);
    expect(tree.undos).toBe(3);

    expect(tree.undo()).toBe(true);
    expect(shape()).toBe(bent);
    expect(tree.undo()).toBe(true);
    expect(shape()).toBe(wound);
    expect(tree.undo()).toBe(true);
    expect(shape()).toBe(whole);
    expect(tree.undo()).toBe(false);
    // And it is a whole tree again, that grows and can be cut.
    live(tree, 30);
    tree.cut(bough, 0.5);
    live(tree, 1);
    sound(tree);
  });

  it('remembers only the last few things done to it, and none of them in a new tree', () => {
    const { tree } = grown(7, 300);
    for (let n = 0; n < UNDOS + 3; n++) {
      tree.keep();
      tree.cut(furthest(tree), 0.5);
      live(tree, 0.5);
    }
    expect(tree.undos).toBe(UNDOS);
    let back = 0;
    while (tree.undo()) back++;
    expect(back).toBe(UNDOS);
    sound(tree);
    tree.keep();
    tree.plant(100);
    expect(tree.undos).toBe(0);
    expect(tree.undo()).toBe(false);
  });
});

describe('the leaves', () => {
  const inSeason = (season: number) => {
    const { tree, rng } = grown(7, 300);
    const foliage = createFoliage(tree, rng);
    foliage.settle(season);
    const pass = (seconds: number, to: number, breeze = 0): number => {
      let most = 0;
      for (let n = 0; n < seconds * 60; n++) {
        tree.step(DT, 0, breeze, FLOOR);
        foliage.step(DT, to, breeze, VIEW);
        most = Math.max(most, foliage.count);
      }
      return most;
    };
    return { tree, foliage, pass };
  };
  const kinds = (tree: Tree): Set<number> => {
    const seen = new Set<number>();
    for (const i of segments(tree, false))
      for (let k = i * SLOTS; k < (i + 1) * SLOTS; k++)
        if (tree.leafSize[k] > 0 && tree.leafOut[k] > 0.5) seen.add(tree.leafKind[k]);
    return seen;
  };

  it('stay on a pine all winter, where a cherry is left with a few dry ones', () => {
    const inWinter = (id: string): number => {
      const { tree, rng } = grown(7, 300);
      const foliage = createFoliage(tree, rng);
      const kind = speciesOf(id);
      foliage.kind(kind.cover, kind.shed);
      foliage.settle(1);
      const full = inLeaf(tree);
      for (let n = 0; n < 20 * 60; n++) {
        tree.step(DT, 0, 0, FLOOR);
        foliage.step(DT, 3, 0, VIEW);
      }
      return inLeaf(tree) / full;
    };
    expect(inWinter('pine')).toBeGreaterThan(0.8);
    expect(inWinter('cherry')).toBeLessThan(0.1);
  });

  it('are all out in summer, and nothing is in the air', () => {
    const { tree, foliage, pass } = inSeason(1);
    const full = inLeaf(tree);
    expect(full).toBeGreaterThan(1000);
    expect(pass(10, 1)).toBe(0);
    expect(inLeaf(tree)).toBe(full);
    expect(foliage.snow).toBe(0);
  });

  it('fall when winter comes, leaf by leaf, and snow lies in their place', () => {
    const { tree, foliage, pass } = inSeason(2);
    const full = inLeaf(tree);
    pass(1.5, 3);
    // Part of the way through the turn, part of the tree has turned.
    expect(inLeaf(tree)).toBeLessThan(full * 0.95);
    expect(inLeaf(tree)).toBeGreaterThan(full * 0.5);
    expect(pass(6, 3)).toBeGreaterThan(300);
    expect(inLeaf(tree)).toBeLessThan(full * 0.1);
    pass(20, 3);
    expect(foliage.snow).toBeGreaterThan(0.95);
    // The leaves have landed, and only snow is still coming down.
    expect(foliage.count).toBeGreaterThan(20);
    for (let n = 0; n < foliage.count; n++) expect(foliage.colour[n]).toBe(SNOW);
  });

  it('come out again in spring, and turn in summer and in autumn', () => {
    const { tree, foliage, pass } = inSeason(3);
    expect(inLeaf(tree)).toBeLessThan(200);
    pass(10, 0);
    const spring = inLeaf(tree);
    expect(spring).toBeGreaterThan(1000);
    expect([...kinds(tree)]).toEqual([0]);
    pass(10, 1);
    expect(inLeaf(tree)).toBeGreaterThan(spring);
    expect([...kinds(tree)]).toEqual([1]);
    pass(10, 2);
    expect([...kinds(tree)]).toEqual([2]);
    pass(30, 2);
    expect(foliage.snow).toBeLessThan(0.01);
  });

  it('let go a few at a time in autumn, and come back', () => {
    const { tree, pass } = inSeason(2);
    const full = inLeaf(tree);
    expect(pass(40, 2)).toBeGreaterThan(1);
    expect(inLeaf(tree)).toBeGreaterThan(full * 0.9);
    expect(inLeaf(tree)).toBeLessThan(full);
  });

  it('come off under a sweep of the hand, there and nowhere else, and grow back', () => {
    const { tree, foliage, pass } = inSeason(1);
    const full = inLeaf(tree);
    const bough = furthest(tree);
    const [x, y] = [tree.x[bough], tree.y[bough]];
    foliage.pluck(x - 0.12, y, x + 0.12, y, 0.075);
    const taken = full - inLeaf(tree);
    expect(taken).toBeGreaterThan(5);
    expect(taken).toBeLessThan(full * 0.5);
    expect(foliage.count).toBe(taken);
    // Not a leaf is left within reach of the stroke.
    for (const i of segments(tree, false)) {
      for (let k = i * SLOTS; k < (i + 1) * SLOTS; k++) {
        if (tree.leafSize[k] === 0 || tree.leafOut[k] < 0.5) continue;
        const px = tree.bx[i] + (tree.x[i] - tree.bx[i]) * tree.leafAt[k];
        const py = tree.by[i] + (tree.y[i] - tree.by[i]) * tree.leafAt[k];
        const far = Math.hypot(px - Math.min(x + 0.12, Math.max(x - 0.12, px)), py - y);
        expect(far).toBeGreaterThan(0.04);
      }
    }
    pass(14, 1);
    expect(inLeaf(tree)).toBe(full);
    expect(foliage.count).toBe(0);
  });

  it('go with the branch that is cut, and stay on it as it falls', () => {
    const { tree, foliage } = inSeason(1);
    const full = inLeaf(tree);
    tree.cut(furthest(tree), 0.2);
    tree.step(DT, 0, 0, FLOOR);
    foliage.step(DT, 1, 0, VIEW);
    expect(inLeaf(tree)).toBeLessThan(full - 5);
    expect(foliage.count).toBe(0);
  });
});

describe('the water', () => {
  /** The pot is in the middle, and the soil reaches half a unit to each side of it. */
  const can = (moist = 0) => {
    const water = createWater(createRng(5), 0);
    water.reset(moist);
    const pass = (seconds: number, x = 0, y = 0, pour = true): number => {
      let most = 0;
      for (let n = 0; n < seconds * 60; n++) {
        water.step(DT, x, y, pour);
        most = Math.max(most, water.count);
      }
      return most;
    };
    return { water, pass };
  };

  it('stands where it was left, and pours nothing until it is picked up', () => {
    const { water, pass } = can(0.4);
    const [x, y] = [water.x, water.y];
    expect(pass(5, 0.2, 0.8)).toBe(0);
    expect([water.x, water.y, water.tilt]).toEqual([x, y, 0]);
    expect(water.over(x, y)).toBe(true);
    expect(water.over(0, 0.8)).toBe(false);
  });

  it('pours from where the hand is, onto the soil, and wets it', () => {
    const { water, pass } = can(0);
    water.lift();
    const most = pass(4, 0.2, 0.8);
    expect(most).toBeGreaterThan(50);
    expect(most).toBeLessThanOrEqual(MAX_DROPS);
    expect(water.moist).toBeGreaterThan(0.6);
    // The water leaves the spout at the hand, and falls from there.
    for (let n = 0; n < water.count; n++) {
      expect(Math.abs(water.dropX[n] - 0.2)).toBeLessThan(0.35);
      expect(water.dropY[n]).toBeLessThan(0.85);
    }
    pass(4, 0.2, 0.8);
    expect(water.moist).toBeLessThanOrEqual(1);
    expect(water.moist).toBeGreaterThan(0.95);
  });

  it('goes home when it is put down, and the last of the water lands', () => {
    const { water, pass } = can(0);
    const [x, y] = [water.x, water.y];
    water.lift();
    pass(2, 0.2, 0.8);
    // Where it stood is still where a press puts it back.
    expect(water.over(x, y)).toBe(true);
    expect(Math.hypot(water.x - x, water.y - y)).toBeGreaterThan(0.5);
    water.put();
    pass(4, 0.2, 0.8);
    expect(water.count).toBe(0);
    expect(water.x).toBeCloseTo(x, 4);
    expect(water.y).toBeCloseTo(y, 4);
    expect(water.tilt).toBeCloseTo(0, 4);
    expect(water.over(x, y)).toBe(true);
  });

  it('is carried upright, and pours only while it is told to', () => {
    const { water, pass } = can(0);
    water.lift();
    expect(pass(3, 0.2, 0.8, false)).toBe(0);
    expect(water.tilt).toBe(0);
    expect(water.moist).toBe(0);
    // It is beside the hand, where its spout will come down to it.
    expect(Math.hypot(water.x - 0.2, water.y - 0.8)).toBeLessThan(0.4);
    expect(pass(2, 0.2, 0.8)).toBeGreaterThan(50);
    pass(3, 0.2, 0.8, false);
    expect(water.count).toBe(0);
    expect(water.tilt).toBeCloseTo(0, 4);
  });

  it('wets nothing when it is poured on the table', () => {
    const { water, pass } = can(0);
    water.lift();
    expect(pass(4, -1.2, 0.5)).toBeGreaterThan(50);
    expect(water.moist).toBe(0);
    // Nor from below the soil, where a drop cannot come down onto it.
    pass(4, 0.2, -0.2);
    expect(water.moist).toBe(0);
  });

  it('wets only as wide a patch as the pot is', () => {
    const { water, pass } = can(0);
    water.pot(0.26);
    water.lift();
    // Past the rim of a narrow pot, though over where a wide one would be.
    pass(4, 0.8, 0.8);
    expect(water.moist).toBe(0);
    pass(4, 0.3, 0.8);
    expect(water.moist).toBeGreaterThan(0.6);
  });

  it('does not pour on its way to the hand, however far that is', () => {
    const { water } = can(0);
    water.lift();
    for (let n = 0; n < 240; n++) {
      water.step(DT, -1.2, 1.5, true);
      for (let d = 0; d < water.count; d++) {
        expect(Math.abs(water.dropX[d] + 1.2)).toBeLessThan(0.5);
        expect(Number.isFinite(water.dropX[d] + water.dropY[d])).toBe(true);
      }
    }
    expect(water.count).toBeGreaterThan(20);
  });

  it('dries out in a few minutes, and no further', () => {
    const { water, pass } = can(1);
    pass(60);
    expect(water.moist).toBeLessThan(0.8);
    expect(water.moist).toBeGreaterThan(0.6);
    pass(240);
    expect(water.moist).toBe(0);
  });
});

describe('the bonsai under a hand', () => {
  afterEach(() => vi.unstubAllGlobals());
  type Spot = [x: number, y: number];
  /** The toy as it was left: in summer, unless a test says otherwise. */
  const open = (left: Record<string, string | number> = {}): ToyRun =>
    runToy(
      bonsai,
      {},
      undefined,
      new Map<string, string | number>(Object.entries({ season: 'summer', ...left })),
    );

  /** How many segments of wood are in a frame: each is drawn once in the dark of it. */
  const wood = (frame: string, bark = SPECIES[0].bark[0]): number =>
    (
      frame
        .split(`fillStyle=${bark}`)[1]
        ?.split('fill()')[0]
        .match(/closePath/g) ?? []
    ).length;
  const leaves = (frame: string): number => frame.match(/quadraticCurveTo/g)?.length ?? 0;
  /** What is drawn in one stroke of a colour: turns of wire, or drops of water. */
  const strokes = (frame: string, colour: string): number =>
    (
      frame
        .split(`strokeStyle=${colour}`)[1]
        ?.split('stroke()')[0]
        .match(/moveTo/g) ?? []
    ).length;
  const wire = (frame: string): number => strokes(frame, '#d48c45');
  const drops = (frame: string): number => strokes(frame, 'rgba(196, 228, 255, 0.85)');
  /** How dark the soil is drawn, which is how wet it is. */
  const wet = (frame: string): number =>
    Number(/globalAlpha=([\d.]+)\nfillStyle=#0b0705/.exec(frame)?.[1] ?? 0);
  /** Places in a window of 1100 by 720: on the tree, on the table, and over the pot. */
  const TRUNK: Spot = [551, 514];
  const BOUGH: Spot = [654, 453];
  const SHEARS: Spot = [228, 617];
  const COIL: Spot = [305, 630];
  const CAN: Spot = [849, 631];
  const TABLE: Spot = [500, 700];
  const OVER_POT: Spot = [600, 250];
  const click = (toy: ToyRun, [x, y]: Spot, button = 1): void => {
    toy.event('move', x, y, 0);
    toy.tick(2);
    toy.event('down', x, y, button);
    toy.tick();
    toy.event('up', x, y, 0);
    toy.tick(2);
  };
  const drag = (toy: ToyRun, [x, y]: Spot, [toX, toY]: Spot): void => {
    toy.event('move', x, y, 0);
    toy.tick(2);
    toy.event('down', x, y, 1);
    toy.tick(2);
    for (let n = 1; n <= 8; n++) {
      toy.event('move', x + ((toX - x) * n) / 8, y + ((toY - y) * n) / 8, 1);
      toy.tick(2);
    }
    toy.event('up', toX, toY, 0);
    toy.tick(2);
  };
  /** The picture some seconds after the hand has gone. */
  const later = (toy: ToyRun, ticks = 240): string => {
    toy.event('leave', 0, 0, 0);
    toy.tick(ticks);
    return toy.drawing();
  };

  it('is a tree in leaf the frame it opens, and already moving', () => {
    const toy = open();
    const first = toy.drawing();
    expect(wood(first)).toBeGreaterThan(200);
    expect(leaves(first)).toBeGreaterThan(1000);
    expect(first).not.toContain('NaN');
    expect(toy.drawing()).not.toBe(first);
  });

  it('goes on growing while it is watched, fastest in spring and hardly at all in winter', () => {
    const grew = (season: string): number => {
      const toy = open({ season });
      const first = wood(toy.drawing());
      toy.tick(900);
      const more = wood(toy.drawing()) - first;
      vi.unstubAllGlobals();
      return more;
    };
    const spring = grew('spring');
    expect(spring).toBeGreaterThan(8);
    expect(grew('winter')).toBeLessThan(spring / 4);
  });

  it('lets the seasons pass by themselves, a year in eighty seconds, and counts the years', () => {
    const toy = open({ season: 'spring' });
    expect(toy.drawing()).toContain('fillText(Year 13,');
    expect(toy.drawing()).toContain('fillText(Spring,');
    const seen: unknown[] = [];
    for (let n = 0; n < 4; n++) {
      toy.tick(20 * 60);
      seen.push(toy.host.params.get('season'));
    }
    expect(seen).toEqual(['summer', 'autumn', 'winter', 'spring']);
    expect(toy.drawing()).toContain('fillText(Year 14,');
    expect(toy.drawing()).not.toContain('NaN');
  });

  it('stands still with time at nothing, until the wheel winds it on', () => {
    const toy = open({ time: 0 });
    toy.tick(30);
    const first = wood(toy.drawing());
    toy.tick(3000);
    expect(toy.host.params.get('season')).toBe('summer');
    expect(wood(toy.drawing())).toBe(first);
    // A notch is a season, in under two seconds, and the tree grows through it.
    toy.event('move', 550, 330, 0);
    toy.wheel(1);
    toy.tick(110);
    expect(toy.host.params.get('season')).toBe('autumn');
    toy.wheel(4);
    toy.tick(420);
    expect(toy.host.params.get('season')).toBe('autumn');
    expect(toy.drawing()).toContain('fillText(Year 14,');
    expect(wood(toy.drawing())).toBeGreaterThan(first + 15);
    // And then it stands still again.
    const then = wood(toy.drawing());
    toy.tick(600);
    expect(wood(toy.drawing())).toBe(then);
  });

  it('takes back what the wheel has wound on, and never goes back into the past', () => {
    const toy = open({ time: 0 });
    toy.event('move', 550, 330, 0);
    toy.wheel(-3);
    toy.tick(200);
    expect(toy.host.params.get('season')).toBe('summer');
    toy.wheel(3);
    toy.tick();
    toy.wheel(-3);
    toy.tick(400);
    expect(toy.host.params.get('season')).toBe('summer');
    expect(toy.drawing()).toContain('fillText(Year 13,');
  });

  it('winds time on to a season that is chosen by name, through the ones between', () => {
    const toy = open({ time: 0 });
    toy.tick(10);
    toy.host.params.set('season', 'spring');
    toy.tick(60);
    // It is not spring yet: that is three seasons off.
    expect(toy.host.params.get('season')).not.toBe('spring');
    toy.tick(320);
    expect(toy.host.params.get('season')).toBe('spring');
    expect(toy.drawing()).toContain('fillText(Year 14,');
    toy.tick(600);
    expect(toy.host.params.get('season')).toBe('spring');
  });

  it('opens in the season it was left in', () => {
    const toy = runToy(bonsai, {}, undefined, new Map([['season', 'winter']]));
    const first = toy.drawing();
    expect(leaves(first)).toBeLessThan(400);
    expect(first).toContain('fillStyle=#eef3f7');
  });

  it('cuts nothing with an empty hand, whether it clicks on the trunk or drags it', () => {
    for (const dragged of [false, true]) {
      const toy = open();
      toy.tick(10);
      const standing = wood(toy.drawing());
      if (dragged) drag(toy, TRUNK, [TRUNK[0] + 60, TRUNK[1]]);
      else click(toy, TRUNK);
      const after = later(toy);
      expect(wood(after)).toBeGreaterThanOrEqual(standing);
      // And binds nothing: it takes the coil to wind wire on.
      expect(wire(after)).toBe(0);
      vi.unstubAllGlobals();
    }
  });

  it('takes the shears from the table for a click, and fells the tree with the next', () => {
    const toy = open();
    toy.tick(10);
    const standing = wood(toy.drawing());
    click(toy, SHEARS);
    // Picking them up cuts nothing, wherever they are carried.
    toy.event('move', ...TRUNK, 0);
    toy.tick(30);
    expect(wood(toy.drawing())).toBeGreaterThanOrEqual(standing);
    click(toy, TRUNK);
    expect(wood(later(toy))).toBeLessThan(standing / 4);
  });

  it('puts a tool down for a click on the table, on where it lay, or of the other button', () => {
    const down: [string, (toy: ToyRun) => void][] = [
      ['the table', (toy) => click(toy, TABLE)],
      ['where it lay', (toy) => click(toy, SHEARS)],
      ['the other button', (toy) => click(toy, OVER_POT, 2)],
    ];
    for (const [, put] of down) {
      const toy = open();
      toy.tick(10);
      const standing = wood(toy.drawing());
      click(toy, SHEARS);
      put(toy);
      // The hand is empty again, and a click on the trunk is only a click.
      click(toy, TRUNK);
      expect(wood(later(toy))).toBeGreaterThanOrEqual(standing);
      vi.unstubAllGlobals();
    }
  });

  it('takes one tool in place of another, with no need to put the first down', () => {
    const toy = open();
    toy.tick(10);
    const standing = wood(toy.drawing());
    click(toy, SHEARS);
    click(toy, COIL);
    click(toy, TRUNK);
    const after = later(toy);
    expect(wire(after)).toBeGreaterThan(10);
    expect(wood(after)).toBeGreaterThanOrEqual(standing);
  });

  it('trims the leaves under a sweep of the shears, and takes none with an empty hand', () => {
    const after = (shears: boolean): number => {
      const toy = open();
      toy.tick(10);
      if (shears) click(toy, SHEARS);
      else toy.tick(5);
      drag(toy, [590, 290], [670, 290]);
      const left = leaves(later(toy, 265));
      vi.unstubAllGlobals();
      return left;
    };
    // A few seconds on they are down and gone, and none has grown back yet.
    expect(after(true)).toBeLessThan(after(false) - 40);
  });

  it('keeps its tree through a change of window, down to the smallest', () => {
    const sizes: [number, number][] = [
      [420, 140],
      [320, 800],
      [2400, 300],
      [1100, 720],
    ];
    // A change of size is one tick, and so is every frame looked at.
    const steady = open();
    steady.tick(20 + sizes.length * 32);
    const whole = steady.drawing();
    vi.unstubAllGlobals();

    const toy = open();
    toy.tick(20);
    for (const [w, h] of sizes) {
      toy.resize(w, h);
      toy.tick(30);
      const frame = toy.drawing();
      expect(frame).not.toContain('NaN');
      expect(wood(frame)).toBeGreaterThan(200);
    }
    // Back at the size it began with, it is exactly where it would have been.
    expect(toy.drawing() === whole).toBe(true);
  });

  it('winds wire on for a click with the coil in the hand, and off for the next', () => {
    const toy = open();
    expect(wire(toy.drawing())).toBe(0);
    const leafy = leaves(toy.drawing());
    click(toy, COIL);
    click(toy, TRUNK);
    expect(wire(toy.drawing())).toBeGreaterThan(10);
    expect(leaves(toy.drawing())).toBeGreaterThanOrEqual(leafy);
    click(toy, TRUNK);
    expect(wire(later(toy, 2))).toBe(0);
  });

  it('needs the coil to bind a bough as it bends it, and the wire comes off by itself in a year or two', () => {
    const GLOW = 'fillStyle=rgba(240, 168, 92, 0.5)';
    const toy = open({ time: 0 });
    toy.tick(10);
    // An empty hand bends it and binds nothing, and the coil glows to say what would.
    drag(toy, BOUGH, [BOUGH[0], BOUGH[1] - 80]);
    toy.tick(5);
    expect(toy.drawing()).toContain(GLOW);
    expect(wire(later(toy))).toBe(0);
    expect(toy.drawing()).not.toContain(GLOW);

    click(toy, COIL);
    drag(toy, BOUGH, [BOUGH[0], BOUGH[1] - 80]);
    click(toy, TABLE);
    expect(wire(later(toy))).toBeGreaterThan(3);
    // Wood that is bound already can be bent on by an empty hand, and keeps its wire.
    drag(toy, [BOUGH[0], BOUGH[1] - 80], [BOUGH[0], BOUGH[1] - 110]);
    expect(wire(later(toy))).toBeGreaterThan(3);
    toy.event('move', 550, 330, 0);
    toy.wheel(8);
    toy.tick(900);
    expect(wire(toy.drawing())).toBe(0);
    expect(toy.drawing()).not.toContain('NaN');
  });

  it('carries the can upright, pours while the button is held, and the soil dries again', () => {
    const toy = open();
    const before = wet(toy.drawing());
    expect(before).toBeGreaterThan(0.2);
    click(toy, CAN);
    toy.event('move', ...OVER_POT, 0);
    toy.tick(60);
    expect(drops(toy.drawing())).toBe(0);
    toy.event('down', ...OVER_POT, 1);
    toy.tick(40);
    expect(drops(toy.drawing())).toBeGreaterThan(20);
    toy.tick(200);
    toy.event('up', ...OVER_POT, 0);
    toy.tick(120);
    const watered = toy.drawing();
    expect(drops(watered)).toBe(0);
    expect(wet(watered)).toBeGreaterThan(before + 0.08);
    // It is still in the hand: a click over the tree pours a splash, and cuts nothing.
    const standing = wood(watered);
    click(toy, TRUNK);
    toy.tick(20);
    expect(drops(toy.drawing())).toBeGreaterThan(5);
    click(toy, TABLE);
    const after = later(toy);
    expect(drops(after)).toBe(0);
    expect(wood(after)).toBeGreaterThanOrEqual(standing);
    toy.tick(1200);
    expect(wet(toy.drawing())).toBeLessThan(wet(watered) - 0.02);
  });

  it('takes back a cut for a press of Undo, and a wire, and then has nothing to take back', () => {
    const toy = open();
    toy.tick(10);
    const standing = wood(toy.drawing());
    click(toy, COIL);
    click(toy, TRUNK);
    click(toy, SHEARS);
    click(toy, TRUNK);
    expect(wood(later(toy))).toBeLessThan(standing / 4);
    toy.host.params.trigger('undo');
    toy.tick(2);
    expect(wood(toy.drawing())).toBeGreaterThanOrEqual(standing);
    expect(wire(toy.drawing())).toBeGreaterThan(10);
    toy.host.params.trigger('undo');
    toy.tick(2);
    expect(wire(toy.drawing())).toBe(0);
    expect(wood(toy.drawing())).toBeGreaterThanOrEqual(standing);
    const settled = wood(toy.drawing());
    toy.host.params.trigger('undo');
    toy.tick(2);
    expect(wood(toy.drawing())).toBeGreaterThanOrEqual(settled);
    expect(toy.drawing()).not.toContain('NaN');
  });

  it('is the same with Undo pressed when nothing has been done as with it left alone', () => {
    const run = (press: boolean): string => {
      const toy = open();
      toy.tick(10);
      if (press) toy.host.params.trigger('undo');
      toy.tick(10);
      const frame = toy.drawing();
      vi.unstubAllGlobals();
      return frame;
    };
    expect(run(true) === run(false)).toBe(true);
  });

  it('plants another kind of tree when one is chosen, in its own bark and leaf', () => {
    const toy = open();
    const cherry = leaves(toy.drawing());
    for (const kind of SPECIES.slice(1)) {
      toy.host.params.set('kind', kind.id);
      toy.tick(2);
      const frame = toy.drawing();
      expect(frame).not.toContain('NaN');
      expect(wood(frame, kind.bark[0])).toBeGreaterThan(150);
      expect(wood(frame)).toBe(0);
      // A leaf of several points, or a tuft of needles, is drawn as that many.
      if (kind.lobes > 1) expect(leaves(frame)).toBeGreaterThan(cherry * 1.5);
    }
    // The same kind chosen again is the same tree still.
    const willow = speciesOf('willow').bark[0];
    const before = wood(toy.drawing(), willow);
    toy.host.params.set('kind', 'willow');
    toy.tick(2);
    expect(wood(toy.drawing(), willow)).toBeGreaterThanOrEqual(before);
  });

  it('opens as the kind of tree it was left as, and a pine is green under the snow', () => {
    const toy = runToy(
      bonsai,
      {},
      undefined,
      new Map([
        ['kind', 'pine'],
        ['season', 'winter'],
      ]),
    );
    const first = toy.drawing();
    expect(wood(first, speciesOf('pine').bark[0])).toBeGreaterThan(150);
    expect(leaves(first)).toBeGreaterThan(2000);
    expect(first).toContain('fillStyle=#eef3f7');
  });

  it('stands in the pot that is chosen, and its soil is as wide as that pot', () => {
    /** Half the width of the wet soil, which is drawn over the scene every frame. */
    const soil = (frame: string): number =>
      Number(/fillStyle=#0b0705\nbeginPath\(\)\nellipse\([^,]+,[^,]+,([\d.]+)/.exec(frame)?.[1]);
    const toy = open();
    const seen: number[] = [];
    for (const pot of POTS) {
      toy.host.params.set('shape', pot.id);
      toy.tick(2);
      const frame = toy.drawing();
      expect(frame).not.toContain('NaN');
      expect(wood(frame)).toBeGreaterThan(200);
      seen.push(soil(frame));
      expect(soil(frame)).toBeCloseTo(pot.rim * 257.9, 0);
    }
    expect(new Set(seen).size).toBe(POTS.length);
  });

  it('plants a seedling when it is asked for a new tree, which grows up as the years are wound on', () => {
    const toy = open();
    toy.tick(10);
    const grown = wood(toy.drawing());
    toy.host.params.trigger('plant');
    toy.tick(2);
    const seedling = toy.drawing();
    expect(wood(seedling)).toBeLessThan(6);
    expect(wood(seedling)).toBeGreaterThan(0);
    expect(seedling).toContain('fillText(Year 1,');
    toy.event('move', 550, 330, 0);
    toy.wheel(12);
    toy.tick(1300);
    const later = toy.drawing();
    expect(later).toContain('fillText(Year 4,');
    expect(wood(later)).toBeGreaterThan(grown * 0.6);
    expect(later).not.toContain('NaN');
  });

  it('looks its age: bare wood and furrowed bark on an old tree, and neither on a seedling', () => {
    const DEAD = 'fillStyle=#cdc3ac';
    const FURROWS = 'strokeStyle=#0d0806';
    const toy = open();
    toy.tick(10);
    const old = toy.drawing();
    expect(old).toContain('fillText(Year 13,');
    expect(old).toContain(DEAD);
    expect(old).toContain(FURROWS);
    toy.host.params.trigger('plant');
    toy.tick(2);
    const young = toy.drawing();
    expect(young).not.toContain(DEAD);
    expect(young).not.toContain(FURROWS);
    expect(young).not.toContain('NaN');
  });

  it('has few enough controls to be seen at once, with no slider for the breeze or the glaze', () => {
    expect((bonsai.controls ?? []).map((control) => control.id)).toEqual([
      'undo',
      'plant',
      'kind',
      'shape',
      'season',
      'time',
    ]);
  });
});
