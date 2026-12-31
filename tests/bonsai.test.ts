import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRng } from '../src/sdk/rng';
import bonsai from '../src/toys/bonsai';
import { SNOW, createFoliage, type View } from '../src/toys/bonsai/foliage';
import { MAX_NODES, SLOTS, TWIG, createTree, type Tree } from '../src/toys/bonsai/tree';
import { runToy } from './toy-harness';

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

  it('bends where it is pulled, and stays bent', () => {
    const { tree } = grown(7, 300);
    const bough = furthest(tree);
    const [x, y] = [tree.x[bough], tree.y[bough]];
    for (let n = 0; n < 120; n++) {
      tree.pull(bough, 1, x, y + 0.4, DT);
      tree.step(DT, 0, 0, FLOOR);
    }
    expect(tree.y[bough]).toBeGreaterThan(y + 0.2);
    const [bentX, bentY] = [tree.x[bough], tree.y[bough]];
    live(tree, 5, 0);
    expect(tree.x[bough]).toBeCloseTo(bentX, 5);
    expect(tree.y[bough]).toBeCloseTo(bentY, 5);
  });

  it('gives slowly in the trunk and quickly in a twig', () => {
    const moved = (pick: (tree: Tree) => number): number => {
      const { tree } = grown(7, 300);
      const i = pick(tree);
      const [x, y] = [tree.x[i], tree.y[i]];
      for (let n = 0; n < 6; n++) {
        tree.pull(i, 1, x + 0.2, y, DT);
        tree.step(DT, 0, 0, FLOOR);
      }
      return Math.hypot(tree.x[i] - x, tree.y[i] - y);
    };
    const twig = moved(
      (tree) =>
        segments(tree, false).find((i) => tree.order[i] === 3 && tree.length[i] > 0.03) ?? -1,
    );
    const trunk = moved((tree) => tree.list[3]);
    expect(trunk).toBeGreaterThan(0);
    expect(twig).toBeGreaterThan(trunk * 2);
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

describe('the bonsai under a hand', () => {
  afterEach(() => vi.unstubAllGlobals());

  /** How many segments of wood are in a frame: each is drawn once in the dark of it. */
  const wood = (frame: string): number =>
    (
      frame
        .split('fillStyle=#35261d')[1]
        ?.split('fill()')[0]
        .match(/closePath/g) ?? []
    ).length;
  const leaves = (frame: string): number => frame.match(/quadraticCurveTo/g)?.length ?? 0;

  it('is a tree in leaf the frame it opens, and already moving', () => {
    const toy = runToy(bonsai);
    const first = toy.drawing();
    expect(wood(first)).toBeGreaterThan(200);
    expect(leaves(first)).toBeGreaterThan(1000);
    expect(first).not.toContain('NaN');
    expect(toy.drawing()).not.toBe(first);
  });

  it('goes on growing while it is watched', () => {
    const toy = runToy(bonsai);
    const first = wood(toy.drawing());
    toy.tick(900);
    expect(wood(toy.drawing())).toBeGreaterThan(first + 20);
  });

  it('opens in the season it was left in', () => {
    const toy = runToy(bonsai, {}, undefined, new Map([['season', 'winter']]));
    const first = toy.drawing();
    expect(leaves(first)).toBeLessThan(400);
    expect(first).toContain('fillStyle=#eef3f7');
  });

  it('turns the seasons on the wheel, round and round', () => {
    const toy = runToy(bonsai);
    toy.event('move', 550, 330, 0);
    const turn = (notches: number): unknown => {
      toy.wheel(notches);
      toy.tick();
      return toy.host.params.get('season');
    };
    expect(turn(1)).toBe('autumn');
    expect(turn(1)).toBe('winter');
    expect(turn(1)).toBe('spring');
    expect(turn(-1)).toBe('winter');
    expect(turn(-3)).toBe('spring');
    expect(turn(6)).toBe('autumn');
  });

  it('fells the tree for a click on the trunk, and only bends it for a drag', () => {
    const after = (dragged: boolean): number => {
      const toy = runToy(bonsai);
      toy.tick(10);
      toy.event('move', 566, 495, 0);
      toy.tick(2);
      toy.event('down', 566, 495, 1);
      toy.tick(2);
      if (dragged) toy.event('move', 620, 495, 1);
      toy.tick(10);
      toy.event('up', dragged ? 620 : 566, 495, 0);
      toy.event('leave', 0, 0, 0);
      toy.tick(240);
      return wood(toy.drawing());
    };
    const standing = after(true);
    expect(standing).toBeGreaterThan(200);
    expect(after(false)).toBeLessThan(standing / 4);
  });

  it('takes the leaves under a sweep of the right button', () => {
    const after = (button: number): number => {
      const toy = runToy(bonsai);
      toy.tick(10);
      toy.event('move', 700, 400, 0);
      if (button !== 0) toy.event('down', 700, 400, button);
      toy.tick();
      toy.event('move', 780, 400, button);
      toy.tick();
      toy.event('up', 780, 400, 0);
      toy.event('leave', 0, 0, 0);
      toy.tick(285);
      return leaves(toy.drawing());
    };
    // Nearly five seconds on they are down and gone, and none has grown back yet.
    expect(after(2)).toBeLessThan(after(0) - 40);
    expect(after(1)).toBe(after(0));
  });

  it('keeps its tree through a change of window, down to the smallest', () => {
    const sizes: [number, number][] = [
      [420, 140],
      [320, 800],
      [2400, 300],
      [1100, 720],
    ];
    // A change of size is one tick, and so is every frame looked at.
    const steady = runToy(bonsai);
    steady.tick(20 + sizes.length * 32);
    const whole = steady.drawing();
    vi.unstubAllGlobals();

    const toy = runToy(bonsai);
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

  it('plants another tree when it is asked to', () => {
    const toy = runToy(bonsai);
    const first = toy.drawing();
    toy.host.params.trigger('plant');
    const second = toy.drawing();
    expect(wood(second)).toBeGreaterThan(200);
    expect(second.split('\n').slice(0, 400)).not.toEqual(first.split('\n').slice(0, 400));
  });
});
