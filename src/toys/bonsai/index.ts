import { TAU, clamp, defineToy, fitCanvas, hexToRgb, mixRgb, rgbToHex, smoothstep } from '@sdk';
import { LEAF, MAX_DRIFT, SEASONS, SNOW, createFoliage, seasonIndex, type View } from './foliage';
import {
  FOOT,
  POT_ASIDE,
  TABLE,
  TALL,
  WIDE,
  paintCan,
  paintCoil,
  paintScene,
  paintShears,
  potOf,
  POTS,
  type Place,
} from './scene';
import { SPECIES, speciesOf } from './species';
import { MAX_NODES, SLOTS, createTree } from './tree';
import { CAN, createWater } from './water';

/** Seconds a year takes when time goes at its usual pace. A season is a quarter of it. */
const YEAR = 80;
/** How many times as fast time goes while the wheel has wound it on. */
const WOUND = 12;
/** How a tree grows through the year: a flush in spring, less and less, and nothing to speak of in winter. */
const VIGOUR = [1.2, 0.65, 0.25, 0.03];
/** How old the tree is when it is first seen, in years, and how old a tree is ever planted. */
const AGE = 12;
const OLDEST = 8;
/** How many years it takes a tree to look its age: furrowed bark, roots over the soil, dead wood. */
const VENERABLE = 10;
/** The roots that show over the soil: which side, how far out, how thick, and how far to the front. */
const ROOTS = [
  [-1, 1, 0.44, 0.25],
  [-1, 0.55, 0.5, 0.95],
  [1, 0.8, 0.46, 0.15],
  [1, 0.5, 0.38, 1],
  [1, 1.15, 0.3, 0.55],
] as const;
/** Which segment of the trunk the dead snag stands on, counted from the foot. */
const SNAG_AT = 6;
/** Dead wood, bleached by the weather: in the light, and in its own shadow. */
const BONE = '#cdc3ac';
const BONE_SHADE = '#91876f';
const MOSS = '#56773a';
const MOSS_LIT = '#7a9a48';
/** A number from 0 to 1 that is always the same for the same number. */
const chance = (n: number): number => {
  const s = Math.sin(n * 12.9898) * 43758.5453;
  return s - Math.floor(s);
};
/** How long a tree has been growing for each year of its age, in seconds, and a seedling in all. */
const GROWN = 40;
const SEEDLING = 3;
/** How near the shears have to be to the wood to cut it, in CSS pixels. */
const NEAR = 12;
/** A hand, or the wire, takes hold from further off, and of thick wood before thin. */
const GRASP = 22;
const THICK_FIRST = 0.2;
/** A press that moves less than this, in CSS pixels, is a click and not a drag. */
const STILL = 8;
/** How hard the air moves. It is not a control: the column has to fit without scrolling. */
const BREEZE = 1;
/** How wet the soil is when the tree is first seen: enough for a few minutes. */
const WATERED = 0.65;
/** What is in the hand. The first two lie on the table, and the can stands on it. */
const EMPTY = 0;
const SHEARS = 1;
const COIL = 2;
const THE_CAN = 3;
/** What a press has taken hold of. */
const NOTHING = 0;
const WOOD = 1;
const TRIM = 2;
const POUR = 3;
/**
 * Where the shears and the wire stand on the table, in the tree's units, and how
 * big they are: the shears on the ends of their blades, propped against the wall,
 * and the coil on its edge.
 */
const HOME_X = [-1.2, -0.95];
const HOME_Y = [TABLE + 0.005, TABLE + 0.105];
const SIZE = [0.12, 0.095];
/** Which way the shears go from the ends of their blades: propped up, and in the hand. */
const STOOD = -1.85;
const HELD = 0.7;
/** How wide a sweep of the shears takes leaves, in the tree's units. */
const SWEEP = 0.075;
/** A click with the can pours for this long, in seconds. Holding the button pours on. */
const SPLASH = 0.8;
/** Seconds for the wall and the window to change with the season. */
const DAWN = 2.5;

const SEASON_NAMES = ['Spring', 'Summer', 'Autumn', 'Winter'];
const SNOW_WHITE = '#eef3f7';
const COPPER = '#d48c45';
const WATER = 'rgba(196, 228, 255, 0.85)';

/** Four tones for each of four seasons. */
const COLOURS = 16;
/** Every kind's leaves as they are in the light, and as they are behind the wood, in its shade. */
const FRONT: readonly (readonly string[])[] = SPECIES.map((kind) => kind.leaves.flat());
const BACK: readonly (readonly string[])[] = FRONT.map((tones) =>
  tones.map((hex) => rgbToHex(...mixRgb(hexToRgb(hex), [0.03, 0.06, 0.05], 0.42))),
);

export default defineToy({
  id: 'bonsai',
  name: 'Bonsai',
  blurb: 'A little tree to keep for years.',
  author: 'OK Studio',
  tags: ['2d', 'simulation', 'calm'],
  accent: '#9cc77f',
  surface: '2d',
  tickRate: 60,
  controls: [
    // First, where they are always in reach: the two that are pressed most.
    { id: 'undo', type: 'action', label: 'Undo' },
    { id: 'plant', type: 'action', label: 'New tree' },
    {
      id: 'kind',
      type: 'select',
      label: 'Tree',
      default: SPECIES[0].id,
      options: SPECIES.map((kind) => ({ value: kind.id, label: kind.label })),
      help: 'Choosing one plants it.',
    },
    {
      id: 'shape',
      type: 'select',
      label: 'Pot',
      default: POTS[0].id,
      options: POTS.map((pot) => ({ value: pot.id, label: pot.label })),
    },
    {
      id: 'season',
      type: 'select',
      label: 'Season',
      default: 'spring',
      options: [
        { value: 'spring', label: 'Spring' },
        { value: 'summer', label: 'Summer' },
        { value: 'autumn', label: 'Autumn' },
        { value: 'winter', label: 'Winter' },
      ],
      help: 'Choosing one winds time on to it, and so does the wheel.',
    },
    {
      id: 'time',
      type: 'range',
      label: 'Time',
      min: 0,
      max: 5,
      step: 0.5,
      default: 1,
      unit: 'x',
      help: 'How fast the years go by. At nothing, time waits for the wheel.',
    },
  ],
  setup(ctx) {
    const { c2d, params, pointer, rng } = ctx;

    const place: Place = { x: 0, y: 0, unit: 1 };
    const view: View = { left: 0, right: 0, top: 0, floor: 0 };
    /** The letters on the tag, at the size the window makes them. */
    let bigFont = '';
    let smallFont = '';
    const measure = (): void => {
      const fit = fitCanvas(ctx, WIDE, TALL, 12);
      place.unit = fit.scale;
      place.x = fit.x;
      place.y = fit.y + (TALL / 2 - FOOT) * fit.scale;
      view.left = -place.x / place.unit;
      view.right = (ctx.width - place.x) / place.unit;
      view.top = place.y / place.unit;
      view.floor = -(ctx.height - place.y) / place.unit - 0.08;
      bigFont = `600 ${Math.round(0.072 * place.unit)}px system-ui, sans-serif`;
      smallFont = `${Math.round(0.05 * place.unit)}px system-ui, sans-serif`;
    };
    measure();
    const toX = (x: number): number => (x - place.x) / place.unit;
    const toY = (y: number): number => (place.y - y) / place.unit;
    const px = (x: number): number => place.x + x * place.unit;
    const py = (y: number): number => place.y - y * place.unit;

    const tree = createTree(rng);
    const foliage = createFoliage(tree, rng);
    const season = (): number => seasonIndex(params.str('season'));
    const water = createWater(rng, POT_ASIDE);
    /** The kind of tree that is planted, which pot it is in, and its colours. */
    let kind = SPECIES[0];
    let front = FRONT[0];
    let back = BACK[0];
    let pot = POTS[0];
    /** What the controls said when the tree was planted and the pot painted. */
    let planted = '';
    let shaped = '';
    /**
     * How old the tree is, in years, and the year begins with spring. `until` is
     * how far the wheel has wound time on, and `shown` the season it is.
     */
    let shown = season();
    let age = AGE + shown / 4 + 0.01;
    /** How far the tree looks its age, 0 to 1. */
    let old = 0;
    let until = 0;
    let flow = 1;
    let year = 0;
    let label = '';
    const plant = (): void => {
      planted = params.str('kind');
      kind = speciesOf(planted);
      front = FRONT[SPECIES.indexOf(kind)];
      back = BACK[SPECIES.indexOf(kind)];
      // Grown for as long as it is old, or only just come up.
      tree.plant(Math.max(SEEDLING, Math.min(age, OLDEST) * GROWN), kind.habit);
      foliage.kind(kind.cover, kind.shed);
      foliage.settle(shown);
      water.reset(WATERED);
    };
    plant();

    // The scene as it is, and as it was while the season is still changing.
    const scene = document.createElement('canvas');
    const before = document.createElement('canvas');
    const sceneCtx = scene.getContext('2d');
    const beforeCtx = before.getContext('2d');
    if (!sceneCtx || !beforeCtx) throw new Error('Trinket: could not draw the room.');
    let painted = -1;
    let dawn = 1;
    const paint = (): void => {
      painted = shown;
      shaped = params.str('shape');
      pot = potOf(shaped);
      water.pot(pot.rim);
      scene.width = ctx.width;
      scene.height = ctx.height;
      paintScene(sceneCtx, ctx.width, ctx.height, place, painted, pot.glaze, pot);
    };
    paint();

    let tool = EMPTY;
    let grip = NOTHING;
    let held = -1;
    let heldAt = 0;
    let dragged = false;
    let rightDown = false;
    /** Where the hand was last seen, in the tree's units. */
    let handX = 0;
    let handY = 0;
    /** Where a hand with no button down was a tick ago, to tell how fast it passes. */
    let freeX = NaN;
    let freeY = NaN;
    /** The wood the hand is over, and the tool on the table that it is over. */
    let pointed = -1;
    let pointedAt = 0;
    let over = EMPTY;
    let marking = false;
    /** How long the can still has to pour, and how far shut the shears have snapped. */
    let splash = 0;
    let snip = 0;
    /** How brightly the coil on the table glows, after bare wood has sprung back. */
    let hint = 0;
    let clock = 0;
    /** Where the shears and the wire are, and how far each is off the table, 0 to 1. */
    const toolX = new Float32Array(HOME_X);
    const toolY = new Float32Array(HOME_Y);
    const toolUp = new Float32Array(2);

    /** The tool that lies or stands at a place on the table, in the hand or not. */
    const toolAt = (x: number, y: number): number => {
      if (water.over(x, y)) return THE_CAN;
      if (y < TABLE - 0.08) return EMPTY;
      if (y < TABLE + 0.36 && x > HOME_X[0] - 0.22 && x < HOME_X[0] + 0.11) return SHEARS;
      if (y < TABLE + 0.25 && Math.abs(x - HOME_X[1]) < 0.14) return COIL;
      return EMPTY;
    };

    /** The cursor says what the hand would do. A tool in the hand is its own cursor. */
    const style = ctx.canvas.style as CSSStyleDeclaration | undefined;
    let cursor = '';
    const point = (to: string): void => {
      if (!style || cursor === to) return;
      cursor = to;
      style.cursor = to;
    };

    /** Put down what is in the hand, and take this up. */
    const take = (which: number): void => {
      if (tool === THE_CAN) water.put();
      if (which === THE_CAN) water.lift();
      tool = which;
      splash = 0;
    };

    const replant = (): void => {
      // Nothing is held or pointed at in a tree that is no longer there.
      grip = NOTHING;
      held = -1;
      pointed = -1;
      take(EMPTY);
      plant();
    };
    params.onAction('plant', () => {
      // A new tree is a seedling, come up this season.
      age = shown / 4 + 0.01;
      until = 0;
      replant();
    });

    params.onAction('undo', () => {
      // The last cut, wire or bend that stayed, taken back. A hand on the wood lets go.
      if (!tree.undo()) return;
      grip = NOTHING;
      held = -1;
      pointed = -1;
    });

    const hands = (dt: number): void => {
      const { stroke } = pointer;
      const near = (NEAR * ctx.dpr) / place.unit;
      const grasp = (GRASP * ctx.dpr) / place.unit;
      if (pointer.pressed) {
        const x = toX(pointer.pressX);
        const y = toY(pointer.pressY);
        const on = toolAt(x, y);
        handX = x;
        handY = y;
        dragged = false;
        held = -1;
        grip = NOTHING;
        if (on !== EMPTY || (tool !== EMPTY && y < TABLE)) {
          // A press on a tool takes it up, in place of any other. One on the table,
          // or on where the tool in the hand came from, puts that down.
          take(on === tool ? EMPTY : on);
        } else if (tool === SHEARS) {
          const at = tree.hit(x, y, near);
          // They shut on whatever they are at, wood or leaf or nothing.
          snip = 1;
          if (at >= 0 && tree.loose[at] === 0) {
            const along = tree.where;
            tree.keep();
            tree.cut(at, along);
          } else {
            // Not on the wood: they go through the leaves, and take those.
            grip = TRIM;
          }
        } else if (tool === THE_CAN) {
          grip = POUR;
          splash = SPLASH;
        } else {
          held = tree.hit(x, y, grasp, grasp * THICK_FIRST);
          heldAt = tree.where;
          if (held >= 0 && tree.loose[held] === 0) grip = WOOD;
          // A click on nothing is a breath across the leaves.
          else tree.puff(x, y);
        }
      }
      if (stroke.active) {
        handX = toX(stroke.toX);
        handY = toY(stroke.toY);
      }
      if (stroke.active && stroke.primary && grip !== NOTHING) {
        const moved = Math.hypot(stroke.toX - pointer.pressX, stroke.toY - pointer.pressY);
        if (grip === WOOD && !dragged && moved > STILL * ctx.dpr) {
          // Only wire keeps a bend. With the coil in the hand the wood is bound as it
          // is bent, and wood that is bound already stays where any hand puts it.
          // Bare wood gives under the hand and springs back when it is let go.
          if (tool === COIL || tree.wired[held]) {
            tree.keep();
            if (!tree.wired[held]) tree.wire(held);
          }
          dragged = true;
        }
        if (grip === WOOD && dragged) tree.pull(held, heldAt, handX, handY, dt);
        if (grip === TRIM) foliage.pluck(toX(stroke.fromX), toY(stroke.fromY), handX, handY, SWEEP);
      }
      // A stroke is read first: its last piece comes with the button already up.
      if (grip !== NOTHING && !pointer.primary) {
        // A click with the wire winds it along that limb, or takes it off.
        if (grip === WOOD && !dragged && tool === COIL) {
          tree.keep();
          tree.wire(held);
        }
        if (grip === WOOD && dragged && !tree.wired[held]) {
          // It did not stay: the coil on the table glows, to say what would keep it.
          tree.relax();
          hint = 1;
        }
        grip = NOTHING;
        held = -1;
      }
      // The other button puts down whatever is in the hand, from anywhere.
      const right = pointer.secondary || (stroke.active && stroke.secondary);
      if (right && !rightDown && grip === NOTHING) take(EMPTY);
      rightDown = right;

      const free = pointer.inside && !pointer.down && !stroke.active;
      pointed = -1;
      over = EMPTY;
      if (free) {
        const x = toX(pointer.x);
        const y = toY(pointer.y);
        handX = x;
        handY = y;
        if (!Number.isNaN(freeX)) {
          const vx = clamp((x - freeX) / dt, -4, 4);
          const vy = clamp((y - freeY) / dt, -4, 4);
          tree.brush(x, y, vx, vy);
        }
        freeX = x;
        freeY = y;
        over = toolAt(x, y);
        // What the next press would be on: where the shears would cut, what a hand would hold.
        if (over === EMPTY && tool !== THE_CAN) {
          pointed =
            tool === SHEARS ? tree.hit(x, y, near) : tree.hit(x, y, grasp, grasp * THICK_FIRST);
          pointedAt = tree.where;
        }
      } else {
        freeX = NaN;
        freeY = NaN;
      }
      // With the wire in the hand, the whole limb it would go along is shown.
      if (tool === COIL || marking) {
        marking = tool === COIL && pointed >= 0;
        tree.mark(marking ? pointed : -1);
      }

      // The shears and the wire go to the hand that has them, and home when it lets go.
      const quick = 1 - Math.exp(-18 * dt);
      for (let n = 0; n < 2; n++) {
        const mine = tool === n + 1;
        // One that the hand is over rises a little, to be taken.
        const rise = !mine && over === n + 1 ? 0.022 : 0;
        // In the hand it is where the hand is, with no lag to aim through.
        const near = mine && toolUp[n] > 0.9 ? 1 : quick;
        toolX[n] += ((mine ? handX : HOME_X[n]) - toolX[n]) * near;
        toolY[n] += ((mine ? handY : HOME_Y[n] + rise) - toolY[n]) * near;
        toolUp[n] += ((mine ? 1 : 0) - toolUp[n]) * quick;
      }
      snip = Math.max(0, snip - dt * 4.5);
      hint = tool === COIL ? 0 : Math.max(0, hint - dt * 0.45);

      if (grip === WOOD) point('grabbing');
      else if (tool === SHEARS || tool === COIL)
        point(over === EMPTY && pointer.inside ? 'none' : '');
      else if (over !== EMPTY) point('pointer');
      else point(pointed >= 0 ? 'grab' : '');
      splash = Math.max(0, splash - dt);
    };

    const update = (dt: number): void => {
      clock += dt;
      const picked = season();
      if (picked !== shown) {
        // A season chosen by name is the next time it comes round: time is wound on to it.
        const quarter = Math.floor(age * 4);
        until = (quarter + ((picked - (quarter % 4) + 4) % 4)) / 4;
        params.set('season', SEASONS[shown]);
      }
      if (pointer.notches !== 0) {
        // The wheel winds time on, a season to the notch, and takes back what it has wound.
        const from = Math.max(until, Math.floor(age * 4) / 4);
        until = Math.max(age, from + pointer.notches / 4);
      }
      const wound = until > age;
      flow = wound ? WOUND : params.num('time');
      age += (dt * flow) / YEAR;
      if (wound && age >= until) {
        age = until;
        until = 0;
      }
      const now = Math.floor(age * 4) % 4;
      if (now !== shown) {
        shown = now;
        params.set('season', SEASONS[now]);
      }
      // Another kind of tree is another tree.
      if (params.str('kind') !== planted) replant();
      hands(dt);
      water.step(dt, handX, handY, tool === THE_CAN && (grip === POUR || splash > 0));
      // Water coming down through the tree shakes what it falls past.
      if (water.count > 0) {
        const drop = water.count >> 1;
        tree.brush(
          water.dropX[drop],
          water.dropY[drop],
          water.dropVx[drop] * 0.6,
          water.dropVy[drop] * 0.6,
        );
      }
      // A tree grows with the year, well in wet soil and only just in dry.
      const pace = Math.min(24, flow * VIGOUR[shown] * (0.3 + 1.3 * water.moist));
      tree.step(dt, pace, BREEZE, view.floor - 1.9);
      // Leaves keep up with time that is hurried, as far as the eye can follow.
      foliage.step(dt * clamp(flow / 1.5, 1, 4), shown, BREEZE, view);
      dawn = Math.min(1, dawn + dt / (wound ? 0.8 : DAWN));
    };

    // Every leaf of one colour is drawn in one go: a list for each, linked through `after`.
    const first = new Int32Array(COLOURS * 2);
    const after = new Int32Array(MAX_NODES * SLOTS);
    const firstAir = new Int32Array(COLOURS + 1);
    const afterAir = new Int32Array(MAX_DRIFT);

    /** One leaf or one blossom, from where it is joined on, into the path. */
    const shape = (x: number, y: number, turn: number, long: number, blossom: boolean): void => {
      if (blossom) {
        const r = long * 0.31;
        const cx = x + Math.cos(turn) * long * 0.45;
        const cy = y - Math.sin(turn) * long * 0.45;
        c2d.moveTo(cx + r, cy);
        c2d.arc(cx, cy, r, 0, TAU);
        return;
      }
      // A leaf with several points, or a tuft of needles, is as many leaves from one place.
      const middle = (kind.lobes - 1) / 2;
      for (let n = 0; n < kind.lobes; n++) {
        const way = turn + (n - middle) * kind.spread;
        const far = n === middle ? long : long * 0.8;
        const dx = Math.cos(way);
        const dy = -Math.sin(way);
        const midX = x + dx * far * 0.5;
        const midY = y + dy * far * 0.5;
        const wide = far * kind.wide;
        c2d.moveTo(x, y);
        c2d.quadraticCurveTo(midX - dy * wide, midY + dx * wide, x + dx * far, y + dy * far);
        c2d.quadraticCurveTo(midX + dy * wide, midY - dx * wide, x, y);
      }
    };

    const leaves = (layer: number): void => {
      const { bx, by, x, y, angle, bend, leafAt, leafTurn, leafSize, leafOut } = tree;
      const colours = layer === 1 ? front : back;
      // In dry soil the leaves hang, the more the drier it is. Some kinds' always do.
      const limp = Math.max(kind.hang, smoothstep(0.32, 0.04, water.moist) * 0.6);
      for (let colour = 0; colour < COLOURS; colour++) {
        let k = first[layer * COLOURS + colour];
        if (k < 0) continue;
        c2d.fillStyle = colours[colour];
        c2d.beginPath();
        const blossom = kind.blossom && colour < 3;
        for (; k >= 0; k = after[k]) {
          const i = (k / SLOTS) | 0;
          const long = LEAF * kind.long * leafSize[k] * leafOut[k] * place.unit;
          // A leaf shivers more than the twig it is on.
          let turn =
            angle[i] + leafTurn[k] + bend[i] * 2 + Math.sin(clock * 2.3 + k * 1.7) * 0.07 * BREEZE;
          if (limp > 0) turn -= Math.atan2(Math.cos(turn), -Math.sin(turn)) * limp;
          shape(
            place.x + (bx[i] + (x[i] - bx[i]) * leafAt[k]) * place.unit,
            place.y - (by[i] + (y[i] - by[i]) * leafAt[k]) * place.unit,
            turn,
            long,
            blossom,
          );
        }
        c2d.fill();
      }
    };

    /**
     * Every limb into one path, pushed a little one way and made a little thinner.
     * Drawn three times over, that is the snow lying on the wood, the light on one
     * side of it, and the wood itself. A strip along each segment would break at
     * every joint: this way a bend is as smooth in the light as in the dark.
     */
    const limbs = (
      pushX: number,
      pushY: number,
      thin: number,
      most: number,
      least: number,
      fromThick: number,
    ): void => {
      const { list, bx, by, x, y, angle, radius, foot, length } = tree;
      // A twig is never thinner than can be seen.
      const hair = 0.55 * ctx.dpr;
      c2d.beginPath();
      for (let q = 0; q < tree.live; q++) {
        const i = list[q];
        const w1 = radius[i] * place.unit;
        if (length[i] * place.unit < 0.3 || w1 < fromThick) continue;
        const w0 = foot[i] * place.unit;
        const r0 = Math.max(hair, w0 * thin);
        const r1 = Math.max(hair, w1 * thin);
        const far0 = clamp(w0, least, most);
        const far1 = clamp(w1, least, most);
        const nx = Math.sin(angle[i]);
        const ny = Math.cos(angle[i]);
        const ax = place.x + bx[i] * place.unit + pushX * far0;
        const ay = place.y - by[i] * place.unit + pushY * far0;
        const tx = place.x + x[i] * place.unit + pushX * far1;
        const ty = place.y - y[i] * place.unit + pushY * far1;
        // Wound the same way round as the arc, or where they overlap would be a hole.
        c2d.moveTo(ax - nx * r0, ay - ny * r0);
        c2d.lineTo(tx - nx * r1, ty - ny * r1);
        c2d.lineTo(tx + nx * r1, ty + ny * r1);
        c2d.lineTo(ax + nx * r0, ay + ny * r0);
        c2d.closePath();
        // Rounded where it joins the next, once it is thick enough for a corner to show.
        if (r1 > ctx.dpr) {
          c2d.moveTo(tx + r1, ty);
          c2d.arc(tx, ty, r1, 0, TAU);
        }
        // The foot spreads into the soil, further the older it is, which also hides
        // the end of a trunk that leans.
        if (q === 0) {
          const wide = Math.min(r0 * (1.1 + 0.45 * old), pot.rim * 0.7 * place.unit);
          const long = Math.hypot(tx - ax, ty - ay) + 1e-4;
          const up = Math.min(1, (r0 * (0.8 + 2.2 * old)) / long);
          const ux = (tx - ax) * up;
          const uy = (ty - ay) * up;
          const r = r0 + (r1 - r0) * up;
          c2d.moveTo(ax - wide, ay);
          c2d.quadraticCurveTo(ax - nx * r0, ay - ny * r0, ax + ux - nx * r, ay + uy - ny * r);
          c2d.lineTo(ax + ux + nx * r, ay + uy + ny * r);
          c2d.quadraticCurveTo(ax + nx * r0, ay + ny * r0, ax + wide, ay);
          c2d.closePath();
          c2d.moveTo(ax + wide, ay);
          c2d.ellipse(ax, ay, wide, r0 * 0.3, 0, 0, TAU);
        }
      }
      c2d.fill();
    };

    const wood = (): void => {
      if (foliage.snow > 0.02) {
        c2d.globalAlpha = foliage.snow;
        c2d.fillStyle = SNOW_WHITE;
        limbs(0, -1, 1, 0.02 * place.unit, 0.9 * ctx.dpr, 0);
        c2d.globalAlpha = 1;
      }
      // The light comes from the upper left, so the wood itself sits a little down and right.
      c2d.fillStyle = kind.bark[1];
      limbs(0, 0, 1, 0, 0, 1.4 * ctx.dpr);
      c2d.fillStyle = kind.bark[0];
      limbs(0.14, 0.19, 0.8, Infinity, 0, 0);
    };

    /**
     * What the years do to the wood: furrows in the bark of whatever is thick, and
     * on the trunk a dead snag, with the strip of bare wood under it.
     */
    const bark = (): void => {
      if (old < 0.04) return;
      const { list, parent, bx, by, x, y, angle, radius, foot, full, length, order, loose } = tree;
      const u = place.unit;
      const least = 0.016 * u;
      c2d.lineCap = 'round';
      for (let pass = 0; pass < 2; pass++) {
        c2d.beginPath();
        for (let q = 0; q < tree.live; q++) {
          const i = list[q];
          const w0 = foot[i] * u;
          if (w0 < least || length[i] * u < 3) continue;
          const w1 = radius[i] * u;
          const nx = Math.sin(angle[i]);
          const ny = Math.cos(angle[i]);
          const ax = place.x + bx[i] * u;
          const ay = place.y - by[i] * u;
          const dx = (x[i] - bx[i]) * u;
          const dy = -(y[i] - by[i]) * u;
          const lines = Math.min(7, Math.floor(w0 / (0.011 * u)));
          for (let k = 0; k < lines; k++) {
            const a = chance(i * 7 + k * 3 + pass * 131);
            const b = chance(i * 13 + k * 5 + pass * 17 + 3);
            const from = b * 0.55;
            const to = Math.min(1, from + 0.35 + a * 0.4);
            const s0 = (a * 2 - 1) * 0.76 * (w0 + (w1 - w0) * from);
            const s1 = ((a * 2 - 1) * 0.76 + (b - 0.5) * 0.24) * (w0 + (w1 - w0) * to);
            c2d.moveTo(ax + dx * from + nx * s0, ay + dy * from + ny * s0);
            c2d.lineTo(ax + dx * to + nx * s1, ay + dy * to + ny * s1);
          }
        }
        // Dark where the bark has split, and light along the ridges between.
        c2d.globalAlpha = (pass === 0 ? 0.5 : 0.6) * old;
        c2d.strokeStyle = pass === 0 ? '#0d0806' : kind.bark[1];
        c2d.lineWidth = Math.max(0.8 * ctx.dpr, (pass === 0 ? 0.0042 : 0.0052) * u);
        c2d.stroke();
      }
      c2d.globalAlpha = 1;

      const dead = clamp((old - 0.3) / 0.5, 0, 1);
      if (dead <= 0) return;
      let top = -1;
      let seen = 0;
      for (let q = 0; q < tree.live; q++) {
        const i = list[q];
        if (order[i] !== 0 || loose[i]) continue;
        if (seen++ === SNAG_AT) {
          top = i;
          break;
        }
      }
      if (top < 0 || radius[top] * u < least * 0.6) return;
      // Which side it is on, and how long, are the tree's own.
      const side = chance(full[top] * 977) < 0.5 ? -1 : 1;
      const reach = (0.15 + 0.1 * chance(full[top] * 613)) * u * dead;
      // The bare strip: widest under the snag, and gone three segments down.
      c2d.fillStyle = BONE;
      c2d.globalAlpha = 0.9 * dead;
      c2d.beginPath();
      let i = top;
      for (let n = 3; n > 0 && i >= 0; n--) {
        const nx = Math.sin(angle[i]) * side;
        const ny = Math.cos(angle[i]) * side;
        const ax = place.x + bx[i] * u;
        const ay = place.y - by[i] * u;
        const tx = place.x + x[i] * u;
        const ty = place.y - y[i] * u;
        const w0 = foot[i] * u;
        const w1 = radius[i] * u;
        const h0 = 0.075 * (n - 1);
        const h1 = 0.075 * n;
        c2d.moveTo(ax + nx * w0 * (0.5 - h0), ay + ny * w0 * (0.5 - h0));
        c2d.lineTo(tx + nx * w1 * (0.5 - h1), ty + ny * w1 * (0.5 - h1));
        c2d.lineTo(tx + nx * w1 * (0.5 + h1), ty + ny * w1 * (0.5 + h1));
        c2d.lineTo(ax + nx * w0 * (0.5 + h0), ay + ny * w0 * (0.5 + h0));
        c2d.closePath();
        i = parent[i];
      }
      c2d.fill();
      c2d.globalAlpha = 1;
      // The snag: out and up from the trunk, then turning up again to a point.
      const wide = radius[top] * u * 0.42;
      const px = place.x + x[top] * u;
      const py = place.y - y[top] * u;
      const out = angle[top] - side * 1.2;
      const on = out + side * 0.4;
      const mx = px + Math.cos(out) * reach * 0.55;
      const my = py - Math.sin(out) * reach * 0.55;
      const ex = mx + Math.cos(on) * reach * 0.5;
      const ey = my - Math.sin(on) * reach * 0.5;
      const ox = Math.sin(out);
      const oy = Math.cos(out);
      c2d.fillStyle = BONE;
      c2d.beginPath();
      c2d.moveTo(px - ox * wide, py - oy * wide);
      c2d.quadraticCurveTo(mx - ox * wide * 0.7, my - oy * wide * 0.7, ex, ey);
      c2d.quadraticCurveTo(
        mx + ox * wide * 0.7,
        my + oy * wide * 0.7,
        px + ox * wide,
        py + oy * wide,
      );
      c2d.closePath();
      c2d.fill();
      // Its own shadow, along the side away from the light.
      const low = oy > 0 ? 1 : -1;
      c2d.fillStyle = BONE_SHADE;
      c2d.beginPath();
      c2d.moveTo(px + ox * wide * low, py + oy * wide * low);
      c2d.quadraticCurveTo(mx + ox * wide * 0.7 * low, my + oy * wide * 0.7 * low, ex, ey);
      c2d.quadraticCurveTo(
        mx + ox * wide * 0.2 * low,
        my + oy * wide * 0.2 * low,
        px + ox * wide * 0.35 * low,
        py + oy * wide * 0.35 * low,
      );
      c2d.closePath();
      c2d.fill();
    };

    const air = (): void => {
      firstAir.fill(-1);
      for (let n = 0; n < foliage.count; n++) {
        afterAir[n] = firstAir[foliage.colour[n]];
        firstAir[foliage.colour[n]] = n;
      }
      for (let colour = 0; colour <= COLOURS; colour++) {
        let n = firstAir[colour];
        if (n < 0) continue;
        const flake = colour === SNOW;
        c2d.fillStyle = flake ? SNOW_WHITE : front[colour];
        c2d.beginPath();
        const blossom = kind.blossom && colour < 3;
        for (; n >= 0; n = afterAir[n]) {
          const x = place.x + foliage.x[n] * place.unit;
          const y = place.y - foliage.y[n] * place.unit;
          if (flake) {
            const r = Math.max(0.8 * ctx.dpr, foliage.size[n] * 0.008 * place.unit);
            c2d.moveTo(x + r, y);
            c2d.arc(x, y, r, 0, TAU);
          } else {
            const long = LEAF * kind.long * foliage.size[n] * place.unit;
            // It was joined on at one end, and turns about its middle now.
            const turn = foliage.angle[n];
            shape(
              x - Math.cos(turn) * long * 0.5,
              y + Math.sin(turn) * long * 0.5,
              turn,
              long,
              blossom,
            );
          }
        }
        c2d.fill();
      }
    };

    /** The wire, as the turns of it that show on this side of the wood. */
    const wires = (): void => {
      const { list, bx, by, angle, radius, foot, length, wired } = tree;
      const gap = Math.max(3.4 * ctx.dpr, 0.016 * place.unit);
      c2d.strokeStyle = COPPER;
      c2d.lineWidth = Math.max(1.1 * ctx.dpr, 0.0045 * place.unit);
      c2d.lineCap = 'round';
      c2d.beginPath();
      for (let q = 0; q < tree.live; q++) {
        const i = list[q];
        if (!wired[i]) continue;
        const long = length[i] * place.unit;
        const turns = Math.max(1, Math.round(long / gap));
        const dx = Math.cos(angle[i]);
        const dy = -Math.sin(angle[i]);
        const ax = place.x + bx[i] * place.unit;
        const ay = place.y - by[i] * place.unit;
        for (let n = 0; n < turns; n++) {
          const at = (n + 0.5) / turns;
          const wide = (foot[i] + (radius[i] - foot[i]) * at) * place.unit + 0.7 * ctx.dpr;
          const cx = ax + dx * long * at;
          const cy = ay + dy * long * at;
          // Each turn slants across the limb, as wire wound along it does.
          const lean = Math.min(gap * 0.3, wide);
          c2d.moveTo(cx + dy * wide - dx * lean, cy - dx * wide - dy * lean);
          c2d.lineTo(cx - dy * wide + dx * lean, cy + dx * wide + dy * lean);
        }
      }
      c2d.stroke();
    };

    const can = (): void => {
      if (water.count > 0) {
        c2d.strokeStyle = WATER;
        c2d.lineWidth = Math.max(1.2 * ctx.dpr, 0.005 * place.unit);
        c2d.lineCap = 'round';
        c2d.beginPath();
        for (let n = 0; n < water.count; n++) {
          const x = place.x + water.dropX[n] * place.unit;
          const y = place.y - water.dropY[n] * place.unit;
          // Each drop is a short streak the way it is going.
          c2d.moveTo(x, y);
          c2d.lineTo(
            x - water.dropVx[n] * 0.03 * place.unit,
            y + water.dropVy[n] * 0.03 * place.unit,
          );
        }
        c2d.stroke();
      }
      paintCan(
        c2d,
        place.x + water.x * place.unit,
        place.y - water.y * place.unit,
        CAN * place.unit,
        water.tilt,
      );
    };

    /** The limb the wire would go along, or come off, as a glow along it. */
    const limb = (): void => {
      if (!marking) return;
      const { list, bx, by, x, y, radius, marked, wired } = tree;
      // Copper for wire that would go on, and pale for wire that would come off.
      c2d.strokeStyle = wired[pointed] ? 'rgba(255, 248, 235, 0.3)' : 'rgba(240, 168, 92, 0.42)';
      c2d.lineCap = 'round';
      for (let q = 0; q < tree.live; q++) {
        const i = list[q];
        if (!marked[i]) continue;
        c2d.lineWidth = radius[i] * 2 * place.unit + 7 * ctx.dpr;
        c2d.beginPath();
        c2d.moveTo(place.x + bx[i] * place.unit, place.y - by[i] * place.unit);
        c2d.lineTo(place.x + x[i] * place.unit, place.y - y[i] * place.unit);
        c2d.stroke();
      }
    };

    /** The shears and the wire, on the table or in the hand, and where a tool was taken from. */
    const tools = (): void => {
      // A soft light under a tool the hand is over, and a ring where one is missing.
      if (over !== EMPTY || tool !== EMPTY) {
        c2d.lineWidth = 1.2 * ctx.dpr;
        for (let n = 1; n <= 3; n++) {
          if (n !== over && n !== tool) continue;
          const x = n === THE_CAN ? 1.16 : HOME_X[n - 1] - (n === SHEARS ? 0.03 : 0);
          c2d.beginPath();
          c2d.ellipse(px(x), py(TABLE - 0.012), 0.14 * place.unit, 0.03 * place.unit, 0, 0, TAU);
          if (n === tool) {
            c2d.strokeStyle = 'rgba(255, 240, 215, 0.3)';
            c2d.stroke();
          } else {
            c2d.fillStyle = 'rgba(255, 236, 200, 0.16)';
            c2d.fill();
          }
        }
      }
      if (hint > 0) {
        c2d.globalAlpha = Math.min(1, hint * 2) * (0.65 + 0.35 * Math.sin(hint * 14));
        c2d.fillStyle = 'rgba(240, 168, 92, 0.5)';
        c2d.beginPath();
        c2d.ellipse(
          px(HOME_X[1]),
          py(TABLE + 0.05),
          0.13 * place.unit,
          0.11 * place.unit,
          0,
          0,
          TAU,
        );
        c2d.fill();
        c2d.globalAlpha = 1;
      }
      const up = toolUp[0];
      paintShears(
        c2d,
        px(toolX[0]),
        py(toolY[0]),
        SIZE[0] * place.unit,
        STOOD + (HELD - STOOD) * up,
        up * (1 - snip),
      );
      const size = SIZE[1] * place.unit;
      const off = 1.25 * size * toolUp[1];
      paintCoil(c2d, px(toolX[1]) + off, py(toolY[1]) + off, size, toolUp[1]);
    };

    /** What the next press would do to the wood, drawn on the wood. */
    const mark = (): void => {
      const i = grip === WOOD ? held : pointed;
      if (i < 0 || tree.loose[i] !== 0 || tool === COIL) return;
      const at = grip === WOOD ? heldAt : pointedAt;
      const thick = (tree.foot[i] + (tree.radius[i] - tree.foot[i]) * at) * place.unit;
      const x = place.x + (tree.bx[i] + (tree.x[i] - tree.bx[i]) * at) * place.unit;
      const y = place.y - (tree.by[i] + (tree.y[i] - tree.by[i]) * at) * place.unit;
      c2d.strokeStyle = 'rgba(255, 248, 235, 0.85)';
      c2d.lineWidth = 1.5 * ctx.dpr;
      c2d.lineCap = 'round';
      c2d.beginPath();
      if (tool === SHEARS) {
        // A pale line across the wood where the shears would cut it.
        const half = thick + 4 * ctx.dpr;
        const nx = Math.sin(tree.angle[i]);
        const ny = Math.cos(tree.angle[i]);
        c2d.moveTo(x - nx * half, y - ny * half);
        c2d.lineTo(x + nx * half, y + ny * half);
      } else {
        // A ring round it where a hand would take hold, and where it has.
        const r = thick + 4.5 * ctx.dpr;
        c2d.moveTo(x + r, y);
        c2d.arc(x, y, r, 0, TAU);
      }
      c2d.stroke();
    };

    /** A wooden tag on the wall, with how many years the tree has had and what season it is. */
    const tag = (): void => {
      const u = place.unit;
      const x = px(-1.22);
      const y = py(1.4);
      const w = 0.36 * u;
      const h = 0.2 * u;
      if (year !== Math.floor(age) + 1) {
        year = Math.floor(age) + 1;
        label = `Year ${year}`;
      }
      c2d.strokeStyle = 'rgba(0, 0, 0, 0.55)';
      c2d.lineWidth = Math.max(1, 0.006 * u);
      c2d.beginPath();
      c2d.moveTo(x - w * 0.3, y - h * 0.5);
      c2d.lineTo(x, y - h * 0.95);
      c2d.lineTo(x + w * 0.3, y - h * 0.5);
      c2d.stroke();
      c2d.fillStyle = '#5e4128';
      c2d.fillRect(x - w / 2, y - h / 2, w, h);
      c2d.fillStyle = 'rgba(255, 255, 255, 0.1)';
      c2d.fillRect(x - w / 2, y - h / 2, w, Math.max(1, 0.008 * u));
      c2d.textAlign = 'center';
      c2d.textBaseline = 'middle';
      c2d.fillStyle = '#f0dfbd';
      c2d.font = bigFont;
      c2d.fillText(label, x, y - h * 0.16);
      c2d.fillStyle = 'rgba(240, 223, 189, 0.7)';
      c2d.font = smallFont;
      c2d.fillText(SEASON_NAMES[shown], x, y + h * 0.26);
    };

    const footing = (): void => {
      // The rim of the pot again, over what of the foot is below the soil. Then moss
      // where the two meet, and over that the roots an old tree shows.
      const u = place.unit;
      const r0 = tree.foot[tree.list[0]] * u;
      const most = pot.rim * 0.84 * u;
      const middle = place.x + POT_ASIDE * u;
      const wide = Math.min(r0 * (1.1 + 0.45 * old), pot.rim * 0.7 * u);
      const mossX = place.x;
      const mossY = place.y + 0.012 * u;
      const mossW = Math.min(most, Math.max(0.09 * u, wide * 1.12));
      const rimX = Math.max(0, Math.floor(middle - most));
      const rimW = Math.min(ctx.width - rimX, Math.ceil(most * 2));
      const rimY = Math.floor(mossY);
      const rimH = Math.min(ctx.height - rimY, Math.ceil(0.12 * u));
      if (rimW > 0 && rimH > 0)
        c2d.drawImage(scene, rimX, rimY, rimW, rimH, rimX, rimY, rimW, rimH);
      const grown = clamp(old * 1.5, 0, 1);
      if (grown > 0.05 && r0 > 0.02 * u) {
        const soil = place.y + 0.004 * u;
        for (let pass = 0; pass < 2; pass++) {
          c2d.fillStyle = kind.bark[pass === 0 ? 1 : 0];
          c2d.beginPath();
          for (let n = 0; n < ROOTS.length; n++) {
            const side = ROOTS[n][0];
            const far = ROOTS[n][1];
            const thick = ROOTS[n][2];
            const front = ROOTS[n][3];
            const fat = thick * r0 * 0.5 * grown;
            const fromX = place.x + side * wide * 0.62;
            const reach = wide * (0.38 + far * 0.75 * grown);
            const tipX = clamp(
              place.x + side * (wide * 0.62 + reach),
              middle - most,
              middle + most,
            );
            const tipY = soil + front * 0.012 * u;
            const midX = fromX + (tipX - fromX) * 0.55;
            const fromY = tipY - fat;
            // The second time round, only its underside, which is in its own shadow.
            const topY = pass === 0 ? fromY : fromY + fat * 0.5;
            c2d.moveTo(fromX, topY);
            c2d.quadraticCurveTo(midX, topY + (tipY - topY) * 0.2, tipX, tipY);
            c2d.quadraticCurveTo(midX, tipY + fat * 0.2, fromX, tipY + fat * 0.25);
            c2d.closePath();
          }
          c2d.fill();
        }
      }
      c2d.fillStyle = MOSS;
      c2d.beginPath();
      c2d.ellipse(mossX, mossY, mossW, 0.022 * u, 0, Math.PI, TAU);
      c2d.fill();
      if (grown > 0.05 && r0 > 0.02 * u) {
        // Moss in the forks of the roots, and creeping up the side away from the light.
        const soil = place.y + 0.004 * u;
        c2d.globalAlpha = grown;
        for (let n = 0; n < 5; n++) {
          const off = (n - 2) * 0.5 + (chance(n * 31 + 7) - 0.5) * 0.3;
          const tuft = (0.018 + 0.016 * chance(n * 17 + 2)) * u;
          c2d.fillStyle = n % 2 ? MOSS_LIT : MOSS;
          c2d.beginPath();
          c2d.ellipse(
            clamp(place.x + off * wide, middle - most, middle + most),
            soil + (0.004 + 0.008 * chance(n * 5 + 1)) * u,
            tuft,
            tuft * 0.42,
            0,
            Math.PI,
            TAU,
          );
          c2d.fill();
        }
        c2d.globalAlpha = 0.7 * grown;
        c2d.fillStyle = MOSS;
        c2d.beginPath();
        c2d.ellipse(place.x + wide * 0.3, soil - r0 * 0.3, r0 * 0.2, r0 * 0.11, -0.9, 0, TAU);
        c2d.ellipse(place.x + wide * 0.52, soil - r0 * 0.08, r0 * 0.16, r0 * 0.09, -0.5, 0, TAU);
        c2d.fill();
        c2d.globalAlpha = 1;
      }

      if (foliage.snow > 0.02) {
        c2d.globalAlpha = foliage.snow;
        c2d.fillStyle = SNOW_WHITE;
        c2d.beginPath();
        c2d.ellipse(mossX, mossY, mossW, 0.022 * u, 0, Math.PI, TAU);
        c2d.fill();
        c2d.globalAlpha = 1;
      }
    };

    const render = (): void => {
      if (painted !== shown || shaped !== params.str('shape')) {
        if (painted !== shown) {
          // The room as it was stays under the new one while that comes up.
          before.width = ctx.width;
          before.height = ctx.height;
          beforeCtx.drawImage(scene, 0, 0);
          dawn = 0;
        }
        paint();
      }
      c2d.setTransform(1, 0, 0, 1, 0, 0);
      c2d.globalCompositeOperation = 'source-over';
      c2d.globalAlpha = 1;
      if (dawn < 1) {
        c2d.drawImage(before, 0, 0);
        c2d.globalAlpha = dawn;
      }
      c2d.drawImage(scene, 0, 0);
      // Wet soil is dark soil. Under snow there is nothing to see of it.
      const wet = 0.42 * water.moist * (1 - foliage.snow);
      if (wet > 0.01) {
        c2d.globalAlpha = wet;
        c2d.fillStyle = '#0b0705';
        c2d.beginPath();
        c2d.ellipse(
          place.x + POT_ASIDE * place.unit,
          place.y + 0.025 * place.unit,
          pot.rim * place.unit,
          0.045 * place.unit,
          0,
          Math.PI,
          TAU,
        );
        c2d.fill();
      }
      c2d.globalAlpha = 1;

      const { list, leafSize, leafOut, leafKind, leafTone, leafFront } = tree;
      first.fill(-1);
      for (let q = 0; q < tree.live; q++) {
        const i = list[q];
        for (let k = i * SLOTS; k < (i + 1) * SLOTS; k++) {
          if (leafSize[k] === 0 || leafOut[k] < 0.03 || leafKind[k] > 3) continue;
          const group = leafFront[k] * COLOURS + leafKind[k] * 4 + leafTone[k];
          after[k] = first[group];
          first[group] = k;
        }
      }

      old = clamp((age - 1) / VENERABLE, 0, 1);
      tag();
      leaves(0);
      wood();
      bark();
      wires();
      limb();
      footing();
      leaves(1);
      air();
      can();
      tools();
      mark();
    };

    return {
      update,
      render,
      // The same tree, in a room of another shape.
      resize() {
        measure();
        dawn = 1;
        paint();
      },
    };
  },
});
