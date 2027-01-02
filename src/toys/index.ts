import { registerToy } from '@sdk';

import antFarm from './ant-farm';
import aquarium from './aquarium';
import bonsai from './bonsai';
import bubbleWrap from './bubble-wrap';
import clouds from './clouds';
import drawingGears from './drawing-gears';
import fallingSand from './falling-sand';
import ferrofluid from './ferrofluid';
import growingMaze from './growing-maze';
import hourglasses from './hourglasses';
import hyperflake from './hyperflake';
import jellyfish from './jellyfish';
import kaleidoscope from './kaleidoscope';
import lavaLamp from './lava-lamp';
import liquidLight from './liquid-light';
import marbleMaze from './marble-maze';
import mazePage from './maze-page';
import murmuration from './murmuration';
import newtonsCradle from './newtons-cradle';
import poi from './poi';
import ripplePool from './ripple-pool';
import spinArt from './spin-art';
import splat from './splat';
import spinner from './spinner';
import swirl from './swirl';
import sandTable from './sand-table';
import tessellation from './tessellation';
import zenGarden from './zen-garden';

/**
 * The shelf, in display order.
 *
 * Adding a toy is two lines: import it, then list it here. See
 * docs/TOY_API.md for what a toy module has to export.
 */
for (const toy of [
  lavaLamp,
  fallingSand,
  ripplePool,
  ferrofluid,
  spinner,
  swirl,
  bubbleWrap,
  newtonsCradle,
  poi,
  zenGarden,
  sandTable,
  hourglasses,
  drawingGears,
  spinArt,
  splat,
  kaleidoscope,
  tessellation,
  hyperflake,
  liquidLight,
  antFarm,
  aquarium,
  jellyfish,
  bonsai,
  clouds,
  murmuration,
  growingMaze,
  marbleMaze,
  mazePage,
]) {
  registerToy(toy);
}
