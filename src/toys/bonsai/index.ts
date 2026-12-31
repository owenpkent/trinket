import { TAU, clamp, defineToy, fitCanvas, hexToRgb, mixRgb, rgbToHex } from '@sdk';
import { LEAF, MAX_DRIFT, SEASONS, SNOW, createFoliage, seasonIndex, type View } from './foliage';
import { FOOT, TALL, WIDE, paintScene, type Place } from './scene';
import { MAX_NODES, SLOTS, createTree } from './tree';

/** How long the tree has been growing when it is first seen, in seconds. */
const START = 84;
/** How near a click has to be to the wood, in CSS pixels. */
const NEAR = 9;
/** A press that moves less than this, in CSS pixels, is a cut and not a bend. */
const STILL = 8;
/** How wide a sweep of the right button takes leaves, in the tree's units. */
const SWEEP = 0.075;
/** Seconds for the wall and the window to change with the season. */
const DAWN = 2.5;

const BARK = '#35261d';
const BARK_LIT = '#5f4633';
const SNOW_WHITE = '#eef3f7';

/** Four tones for each season. In spring the first three are blossom. */
const LEAVES = [
  ['#f6c3cf', '#ee9fb4', '#fde6ea', '#a9cb6c'],
  ['#5d9038', '#7aa947', '#4a7a33', '#96bb5b'],
  ['#c9432a', '#e27b2e', '#a52f1f', '#e8ac3b'],
  ['#8a6947', '#76573a', '#97764f', '#6a4f36'],
] as const;
const COLOURS = LEAVES.length * 4;
/** Leaves behind the wood are in its shade. */
const FRONT: readonly string[] = LEAVES.flat();
const BACK: readonly string[] = FRONT.map((hex) =>
  rgbToHex(...mixRgb(hexToRgb(hex), [0.03, 0.06, 0.05], 0.42)),
);
const isBlossom = (colour: number): boolean => colour < 3;

export default defineToy({
  id: 'bonsai',
  name: 'Bonsai',
  blurb:
    'A little tree that never stops growing. Click a branch to snip it, drag to bend it, right-drag to pluck leaves, wheel for the seasons.',
  author: 'OK Studio',
  tags: ['2d', 'simulation', 'calm'],
  accent: '#9cc77f',
  surface: '2d',
  tickRate: 60,
  controls: [
    {
      id: 'season',
      type: 'select',
      label: 'Season',
      default: 'summer',
      options: [
        { value: 'spring', label: 'Spring' },
        { value: 'summer', label: 'Summer' },
        { value: 'autumn', label: 'Autumn' },
        { value: 'winter', label: 'Winter' },
      ],
      help: 'The wheel turns it too.',
    },
    {
      id: 'growth',
      type: 'range',
      label: 'Growth',
      min: 0,
      max: 5,
      step: 0.5,
      default: 1,
      unit: 'x',
      help: 'At nothing the tree stays as you left it.',
    },
    {
      id: 'breeze',
      type: 'range',
      label: 'Breeze',
      min: 0,
      max: 2,
      step: 0.1,
      default: 1,
      unit: 'x',
    },
    { id: 'pot', type: 'color', label: 'Pot', default: '#3b6f78' },
    { id: 'plant', type: 'action', label: 'New tree' },
  ],
  setup(ctx) {
    const { c2d, params, pointer, rng } = ctx;

    const place: Place = { x: 0, y: 0, unit: 1 };
    const view: View = { left: 0, right: 0, top: 0, floor: 0 };
    const measure = (): void => {
      const fit = fitCanvas(ctx, WIDE, TALL, 12);
      place.unit = fit.scale;
      place.x = fit.x;
      place.y = fit.y + (TALL / 2 - FOOT) * fit.scale;
      view.left = -place.x / place.unit;
      view.right = (ctx.width - place.x) / place.unit;
      view.top = place.y / place.unit;
      view.floor = -(ctx.height - place.y) / place.unit - 0.08;
    };
    measure();
    const toX = (x: number): number => (x - place.x) / place.unit;
    const toY = (y: number): number => (place.y - y) / place.unit;

    const tree = createTree(rng);
    const foliage = createFoliage(tree, rng);
    const season = (): number => seasonIndex(params.str('season'));
    const plant = (): void => {
      tree.plant(START);
      foliage.settle(season());
    };
    plant();

    // The scene as it is, and as it was while the season is still changing.
    const scene = document.createElement('canvas');
    const before = document.createElement('canvas');
    const sceneCtx = scene.getContext('2d');
    const beforeCtx = before.getContext('2d');
    if (!sceneCtx || !beforeCtx) throw new Error('Trinket: could not draw the room.');
    let painted = -1;
    let glazed = '';
    let dawn = 1;
    const paint = (): void => {
      painted = season();
      glazed = params.str('pot');
      scene.width = ctx.width;
      scene.height = ctx.height;
      paintScene(sceneCtx, ctx.width, ctx.height, place, painted, glazed);
    };
    paint();

    let held = -1;
    let heldAt = 0;
    let bent = false;
    /** Where a hand with no button down was a tick ago, to tell how fast it passes. */
    let freeX = NaN;
    let freeY = NaN;
    let pointed = -1;
    let pointedAt = 0;
    let clock = 0;

    params.onAction('plant', () => {
      // Nothing is held or pointed at in a tree that is no longer there.
      held = -1;
      pointed = -1;
      plant();
    });

    const hands = (dt: number): void => {
      const { stroke } = pointer;
      const reach = (NEAR * ctx.dpr) / place.unit;
      if (pointer.pressed) {
        const x = toX(pointer.pressX);
        const y = toY(pointer.pressY);
        held = tree.hit(x, y, reach);
        heldAt = tree.where;
        bent = false;
        // A click on nothing is a breath across the leaves.
        if (held < 0) tree.puff(x, y);
      }
      if (stroke.active && stroke.primary && held >= 0) {
        const moved = Math.hypot(stroke.toX - pointer.pressX, stroke.toY - pointer.pressY);
        if (moved > STILL * ctx.dpr) bent = true;
        if (bent) tree.pull(held, heldAt, toX(stroke.toX), toY(stroke.toY), dt);
      }
      if (stroke.active && stroke.secondary)
        foliage.pluck(
          toX(stroke.fromX),
          toY(stroke.fromY),
          toX(stroke.toX),
          toY(stroke.toY),
          SWEEP,
        );
      // The stroke is read first: its last piece comes with the button already up.
      if (held >= 0 && !pointer.primary) {
        if (!bent) tree.cut(held, heldAt);
        held = -1;
      }

      // Only a hand with nothing held brushes the leaves, and shows where it would cut.
      const free = pointer.inside && !pointer.down && !stroke.active;
      pointed = -1;
      if (free) {
        const x = toX(pointer.x);
        const y = toY(pointer.y);
        if (!Number.isNaN(freeX)) {
          const vx = clamp((x - freeX) / dt, -4, 4);
          const vy = clamp((y - freeY) / dt, -4, 4);
          tree.brush(x, y, vx, vy);
        }
        freeX = x;
        freeY = y;
        pointed = tree.hit(x, y, reach);
        pointedAt = tree.where;
      } else {
        freeX = NaN;
        freeY = NaN;
      }
    };

    const update = (dt: number): void => {
      clock += dt;
      if (pointer.notches !== 0) {
        const turned = (((season() + pointer.notches) % 4) + 4) % 4;
        params.set('season', SEASONS[turned]);
      }
      hands(dt);
      const breeze = params.num('breeze');
      tree.step(dt, params.num('growth'), breeze, view.floor - 1.9);
      foliage.step(dt, season(), breeze, view);
      dawn = Math.min(1, dawn + dt / DAWN);
    };

    // Every leaf of one colour is drawn in one go: a list for each, linked through `after`.
    const first = new Int32Array(COLOURS * 2);
    const after = new Int32Array(MAX_NODES * SLOTS);
    const firstAir = new Int32Array(COLOURS + 1);
    const afterAir = new Int32Array(MAX_DRIFT);

    /** One leaf or one blossom, from where it is joined on, into the path. */
    const shape = (x: number, y: number, turn: number, long: number, blossom: boolean): void => {
      const dx = Math.cos(turn);
      const dy = -Math.sin(turn);
      if (blossom) {
        const r = long * 0.31;
        const cx = x + dx * long * 0.45;
        const cy = y + dy * long * 0.45;
        c2d.moveTo(cx + r, cy);
        c2d.arc(cx, cy, r, 0, TAU);
        return;
      }
      const midX = x + dx * long * 0.5;
      const midY = y + dy * long * 0.5;
      const wide = long * 0.5;
      c2d.moveTo(x, y);
      c2d.quadraticCurveTo(midX - dy * wide, midY + dx * wide, x + dx * long, y + dy * long);
      c2d.quadraticCurveTo(midX + dy * wide, midY - dx * wide, x, y);
    };

    const leaves = (layer: number): void => {
      const { bx, by, x, y, angle, bend, leafAt, leafTurn, leafSize, leafOut } = tree;
      const colours = layer === 1 ? FRONT : BACK;
      const breeze = params.num('breeze');
      for (let colour = 0; colour < COLOURS; colour++) {
        let k = first[layer * COLOURS + colour];
        if (k < 0) continue;
        c2d.fillStyle = colours[colour];
        c2d.beginPath();
        const blossom = isBlossom(colour);
        for (; k >= 0; k = after[k]) {
          const i = (k / SLOTS) | 0;
          const long = LEAF * leafSize[k] * leafOut[k] * place.unit;
          // A leaf shivers more than the twig it is on.
          const turn =
            angle[i] + leafTurn[k] + bend[i] * 2 + Math.sin(clock * 2.3 + k * 1.7) * 0.07 * breeze;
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
        // The foot spreads into the soil, which hides the end of a trunk that leans.
        if (q === 0) {
          c2d.moveTo(ax + r0 * 1.08, ay);
          c2d.ellipse(ax, ay, r0 * 1.08, r0 * 0.5, 0, 0, TAU);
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
      c2d.fillStyle = BARK_LIT;
      limbs(0, 0, 1, 0, 0, 1.4 * ctx.dpr);
      c2d.fillStyle = BARK;
      limbs(0.14, 0.19, 0.8, Infinity, 0, 0);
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
        c2d.fillStyle = flake ? SNOW_WHITE : FRONT[colour];
        c2d.beginPath();
        const blossom = isBlossom(colour);
        for (; n >= 0; n = afterAir[n]) {
          const x = place.x + foliage.x[n] * place.unit;
          const y = place.y - foliage.y[n] * place.unit;
          if (flake) {
            const r = Math.max(0.8 * ctx.dpr, foliage.size[n] * 0.008 * place.unit);
            c2d.moveTo(x + r, y);
            c2d.arc(x, y, r, 0, TAU);
          } else {
            const long = LEAF * foliage.size[n] * place.unit;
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

    const footing = (): void => {
      // The rim of the pot again, over what of the foot is below the soil, and moss
      // over where the two meet.
      const mossX = place.x;
      const mossY = place.y + 0.012 * place.unit;
      const mossW = Math.max(0.09, tree.foot[tree.list[0]] * 1.9) * place.unit;
      const rimX = Math.max(0, Math.floor(mossX - mossW));
      const rimY = Math.floor(mossY);
      const rimW = Math.min(ctx.width - rimX, Math.ceil(mossW * 2));
      const rimH = Math.min(ctx.height - rimY, Math.ceil(0.12 * place.unit));
      if (rimW > 0 && rimH > 0)
        c2d.drawImage(scene, rimX, rimY, rimW, rimH, rimX, rimY, rimW, rimH);
      c2d.fillStyle = '#56773a';
      c2d.beginPath();
      c2d.ellipse(mossX, mossY, mossW, 0.026 * place.unit, 0, Math.PI, TAU);
      c2d.fill();
      if (foliage.snow > 0.02) {
        c2d.globalAlpha = foliage.snow;
        c2d.fillStyle = SNOW_WHITE;
        c2d.beginPath();
        c2d.ellipse(mossX, mossY, mossW, 0.026 * place.unit, 0, Math.PI, TAU);
        c2d.fill();
        c2d.globalAlpha = 1;
      }
    };

    const render = (): void => {
      if (painted !== season() || glazed !== params.str('pot')) {
        if (painted !== season()) {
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

      leaves(0);
      wood();
      footing();
      leaves(1);
      air();

      // A pale mark across the wood where a click would cut it.
      if (pointed >= 0 && tree.loose[pointed] === 0) {
        const i = pointed;
        const at = pointedAt;
        const thick = (tree.foot[i] + (tree.radius[i] - tree.foot[i]) * at) * place.unit;
        const half = thick + 4 * ctx.dpr;
        const x = place.x + (tree.bx[i] + (tree.x[i] - tree.bx[i]) * at) * place.unit;
        const y = place.y - (tree.by[i] + (tree.y[i] - tree.by[i]) * at) * place.unit;
        const nx = Math.sin(tree.angle[i]);
        const ny = Math.cos(tree.angle[i]);
        c2d.strokeStyle = 'rgba(255, 248, 235, 0.85)';
        c2d.lineWidth = 1.5 * ctx.dpr;
        c2d.lineCap = 'round';
        c2d.beginPath();
        c2d.moveTo(x - nx * half, y - ny * half);
        c2d.lineTo(x + nx * half, y + ny * half);
        c2d.stroke();
      }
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
