import { copyCanvas, defineToy, hexToRgb, type Rng, type ToyInstance } from '@sdk';
import { createBend } from './bend';
import { createFlip } from './flip';
import { createMelt } from './melt';
import { createPenrose } from './penrose';
import type { Look, Sheet, View } from './sheet';

/*
 * Four ways to cover a plane with tiles, each one a sheet of its own in a file of
 * its own. This file only picks which is shown, and tells it the size, the lines
 * and the colours. A sheet that has been played with is kept, so going to another
 * tiling and back finds it as it was left.
 */

/** Every tiling there is, and how to make its sheet. */
const TILINGS: ReadonlyArray<{ value: string; label: string; make: (rng: Rng) => Sheet }> = [
  {
    value: 'bend-pinwheels',
    label: 'Bend: pinwheels',
    make: (rng) => createBend(rng, 'pinwheels'),
  },
  { value: 'bend-squares', label: 'Bend: squares', make: (rng) => createBend(rng, 'squares') },
  {
    value: 'bend-triangles',
    label: 'Bend: triangles',
    make: (rng) => createBend(rng, 'triangles'),
  },
  { value: 'bend-hexagons', label: 'Bend: hexagons', make: (rng) => createBend(rng, 'hexagons') },
  { value: 'bend-trefoils', label: 'Bend: trefoils', make: (rng) => createBend(rng, 'trefoils') },
  { value: 'flip-arcs', label: 'Flip: arcs', make: (rng) => createFlip(rng, 'arcs') },
  { value: 'flip-corners', label: 'Flip: corners', make: (rng) => createFlip(rng, 'corners') },
  { value: 'melt', label: 'Melt', make: (rng) => createMelt(rng) },
  { value: 'penrose-kites', label: 'Penrose: kites', make: (rng) => createPenrose(rng, 'kites') },
  {
    value: 'penrose-rhombs',
    label: 'Penrose: rhombs',
    make: (rng) => createPenrose(rng, 'rhombs'),
  },
];

/** Four tile colours, with the first and third furthest apart, and the line between tiles. */
const PALETTES: Readonly<
  Record<string, { label: string; tiles: readonly string[]; line: string }>
> = {
  harbour: {
    label: 'Harbour',
    tiles: ['#1f5673', '#4f9bbf', '#d8e6e3', '#f0a868'],
    line: '#0b1d2a',
  },
  zellige: {
    label: 'Zellige',
    tiles: ['#1d4e89', '#e8a33d', '#f3ead7', '#c8553d'],
    line: '#1a1423',
  },
  woodcut: {
    label: 'Woodcut',
    tiles: ['#25221e', '#b08d57', '#ece4cf', '#7d766a'],
    line: '#0e0d0c',
  },
  garden: {
    label: 'Garden',
    tiles: ['#2d6a4f', '#74c69d', '#e6f2d5', '#e9c46a'],
    line: '#081c15',
  },
  candy: {
    label: 'Candy',
    tiles: ['#ef476f', '#06b6a0', '#ffe3a3', '#2a8fc4'],
    line: '#2a1b3d',
  },
  dusk: {
    label: 'Dusk',
    tiles: ['#3d348b', '#7678ed', '#f7c59f', '#f18701'],
    line: '#15122e',
  },
};

/** Made once each, so a sheet can tell a new palette by its being another object. */
const LOOKS = new Map<string, Look>(
  Object.entries(PALETTES).map(([id, palette]) => [
    id,
    {
      tiles: palette.tiles,
      rgb: palette.tiles.map(hexToRgb),
      line: palette.line,
      lineRgb: hexToRgb(palette.line),
    },
  ]),
);

export default defineToy({
  id: 'tessellation',
  name: 'Tessellation',
  blurb:
    'Tiles that always fit. Bend one edge and every tile bends with it, or turn them, melt them and split them.',
  author: 'owenpkent',
  tags: ['2d', 'pattern', 'calm'],
  accent: '#4f9bbf',
  surface: '2d',
  controls: [
    {
      id: 'tiling',
      type: 'select',
      label: 'Tiling',
      default: TILINGS[0].value,
      options: TILINGS.map(({ value, label }) => ({ value, label })),
      help: 'Bend: drag an edge, right button irons it flat. Flip: sweep over tiles, click for a ripple. Melt: move, and hold to melt further. Penrose: drag to slide, wheel to split and join.',
    },
    {
      id: 'palette',
      type: 'select',
      label: 'Colours',
      default: 'harbour',
      options: Object.entries(PALETTES).map(([value, { label }]) => ({ value, label })),
    },
    { id: 'size', type: 'range', label: 'Tile size', min: 40, max: 160, step: 10, default: 90 },
    { id: 'lines', type: 'range', label: 'Lines', min: 0, max: 6, step: 0.5, default: 2 },
    { id: 'fresh', type: 'action', label: 'New pattern' },
  ],

  setup(ctx): ToyInstance {
    const sheets = new Map<string, Sheet>();
    const view: View = { width: 1, height: 1, unit: 1, lines: 0, dpr: 1 };

    const sheet = (): Sheet => {
      const id = ctx.params.str('tiling');
      let found = sheets.get(id);
      if (!found) {
        // A stored value from a tiling that is no longer offered falls to the first.
        const tiling = TILINGS.find((entry) => entry.value === id) ?? TILINGS[0];
        found = tiling.make(ctx.rng);
        sheets.set(id, found);
      }
      return found;
    };
    const look = (): Look => LOOKS.get(ctx.params.str('palette')) ?? LOOKS.get('harbour')!;
    const measure = (): void => {
      view.width = ctx.width;
      view.height = ctx.height;
      view.dpr = ctx.dpr;
      view.unit = ctx.params.num('size') * ctx.dpr;
      view.lines = ctx.params.num('lines') * ctx.dpr;
    };

    ctx.params.onAction('fresh', () => sheet().fresh());

    return {
      update(dt) {
        measure();
        sheet().update(dt, ctx.pointer, view);
      },
      render() {
        measure();
        sheet().draw(ctx.c2d, view, look(), false);
      },
      picture() {
        // Without the handles, and then with them again before anyone sees.
        measure();
        sheet().draw(ctx.c2d, view, look(), true);
        const copy = copyCanvas(ctx.canvas);
        sheet().draw(ctx.c2d, view, look(), false);
        return copy;
      },
    };
  },
});
