import { HABIT, type Habit } from './tree';

/**
 * The kinds of tree there are to keep. Each grows in its own way, has its own
 * leaf and bark, and goes through the year in its own colours.
 */
export interface Species {
  id: string;
  label: string;
  habit: Habit;
  bark: readonly [dark: string, lit: string];
  /** Four tones for each season. Where it blossoms, the first three of spring are blossom. */
  leaves: readonly (readonly [string, string, string, string])[];
  blossom: boolean;
  /** How much of the tree is in leaf in each season. */
  cover: readonly number[];
  /** Leaves let go of their own accord, each second, in each season. */
  shed: readonly number[];
  /** A leaf: how many points it has and how far apart, how wide and long it is, and how it hangs. */
  lobes: number;
  spread: number;
  wide: number;
  long: number;
  hang: number;
}

const DRY = ['#8a6947', '#76573a', '#97764f', '#6a4f36'] as const;

export const SPECIES: readonly Species[] = [
  {
    id: 'cherry',
    label: 'Cherry',
    habit: HABIT,
    bark: ['#35261d', '#5f4633'],
    leaves: [
      ['#f6c3cf', '#ee9fb4', '#fde6ea', '#a9cb6c'],
      ['#5d9038', '#7aa947', '#4a7a33', '#96bb5b'],
      ['#c9432a', '#e27b2e', '#a52f1f', '#e8ac3b'],
      DRY,
    ],
    blossom: true,
    // A few dry leaves hang on all winter.
    cover: [0.9, 1, 0.82, 0.04],
    shed: [0.8, 0, 1.6, 0],
    lobes: 1,
    spread: 0,
    wide: 0.5,
    long: 1,
    hang: 0,
  },
  {
    // Low and wide, with leaves like hands, and the reddest autumn of them all.
    id: 'maple',
    label: 'Maple',
    habit: {
      tall: [11, 15],
      lean: 0.3,
      curl: [0.3, 0.8],
      lift: [-0.02, 0.5, 0.2],
      bough: [14, 7],
      pad: 1,
      weep: false,
      trail: 0,
      long: [0.95, 1.08, 1, 1],
    },
    bark: ['#3b3029', '#6c5a4c'],
    leaves: [
      ['#c3dc6e', '#dbe886', '#a8cc58', '#e2936a'],
      ['#4f9140', '#69a84e', '#3e7b38', '#86ba5c'],
      ['#d3271f', '#ee4a26', '#a81a1c', '#f08a2a'],
      ['#9a3a26', '#7c2f22', '#a8502c', '#6a2a20'],
    ],
    blossom: false,
    cover: [0.92, 1, 0.9, 0.03],
    shed: [0.2, 0, 2, 0],
    lobes: 3,
    spread: 0.62,
    wide: 0.42,
    long: 0.95,
    hang: 0,
  },
  {
    // Level boughs in flat pads of needles, on a winding trunk, and green all year.
    id: 'pine',
    label: 'Pine',
    habit: {
      tall: [15, 21],
      lean: 0.2,
      curl: [0.4, 0.85],
      lift: [-0.3, 0.38, 0.12],
      bough: [13, 11],
      pad: 1.2,
      weep: false,
      trail: 0,
      long: [1, 1.05, 0.8, 0.7],
    },
    bark: ['#3a2218', '#804a2e'],
    leaves: [
      ['#3c7a4c', '#4b8c56', '#2d6641', '#a6c76e'],
      ['#2e6a45', '#3b7b4f', '#24583b', '#4a8a57'],
      ['#2e6a45', '#3b7b4f', '#24583b', '#8f7d3d'],
      ['#295e41', '#346d4a', '#204f38', '#3d7851'],
    ],
    blossom: false,
    cover: [0.94, 1, 0.92, 0.88],
    shed: [0.1, 0, 0.5, 0.1],
    lobes: 3,
    spread: 0.3,
    wide: 0.1,
    long: 1.3,
    hang: 0,
  },
  {
    // Boughs that go up and out, and long thin twigs that hang from them.
    id: 'willow',
    label: 'Willow',
    habit: {
      tall: [12, 16],
      lean: 0.3,
      curl: [0.2, 0.5],
      lift: [0.3, 0.5, 0.2],
      bough: [8, 4],
      pad: 0.85,
      weep: true,
      trail: 5,
      long: [1.05, 1, 1.1, 1.15],
    },
    bark: ['#39321f', '#6e6340'],
    leaves: [
      ['#c8de6c', '#dbe88c', '#adcc56', '#e8ec9c'],
      ['#7dac44', '#92bc54', '#689838', '#a8c866'],
      ['#e4c63c', '#eed85e', '#d0a82e', '#b8c04a'],
      ['#a89148', '#94803e', '#b8a155', '#857238'],
    ],
    blossom: false,
    cover: [0.92, 1, 0.84, 0.03],
    shed: [0.3, 0, 1.6, 0],
    lobes: 1,
    spread: 0,
    wide: 0.2,
    long: 1.35,
    hang: 0.75,
  },
];

/** The kind with this name, or the first of them. */
export const speciesOf = (id: string): Species =>
  SPECIES.find((kind) => kind.id === id) ?? SPECIES[0];
