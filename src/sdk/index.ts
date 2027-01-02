/**
 * The Trinket SDK.
 *
 * Everything a toy is allowed to depend on lives behind this one import:
 *
 *   import { defineToy, clamp, damp } from '@sdk';
 *
 * Nothing else in src/ is part of the contract, so the shell is free to change
 * around you. If you need something that is not here, open an issue rather than
 * reaching into src/shell.
 */

export { defineToy } from './types';
export type {
  ActionControl,
  ColorControl,
  ContextFor,
  Control,
  PanelStyle,
  Params,
  Pointer,
  RangeControl,
  Rng,
  SelectControl,
  Stroke,
  Surface,
  ToggleControl,
  Toy2DContext,
  ToyContext,
  ToyDefinition,
  ToyGLContext,
  ToyInstance,
} from './types';

export { registerToy, allToys, getToy, clearToys } from './registry';
export { createRng } from './rng';
export { createLoop } from './loop';
export type { Loop, LoopHooks } from './loop';
export { createPointerTracker } from './pointer';
export type { PointerTracker } from './pointer';
export { clickOver, createDetent, giveToward } from './detent';
export type { Detent } from './detent';
export { knobClick } from './knob-click';
export { createParamStore } from './params';
export type { ParamStore, ParamValue } from './params';
export { SAVE_CORNER, TOP_BAR, copyCanvas, fitCanvas } from './canvas';
export type { Fit } from './canvas';
export { createFullscreenShader, createProgram, createRenderPair, createRenderTarget } from './gl';
export type { FullscreenShader, RenderPair, RenderTarget, TargetFormat, TargetOptions } from './gl';
export { buildRampLut, hexToRgb, mixRgb, packRgba, rgbToHex } from './color';
export { TAU, clamp, damp, lerp, remap, smoothstep, wrap } from './math';
export { audio, audioOut, setSound, setVolume, tapSound, type SoundTap } from './sound';
export { bandPower, createHearing, listen } from './listen';
export type { Ear, EarState, Hearing } from './listen';
export {
  alongPassage,
  beyond,
  carveMaze,
  createCarver,
  hexMaze,
  mazeDistances,
  mazeStepBack,
  openDeadEnds,
  roundMaze,
  squareMaze,
  tracePassage,
  traceWall,
  wallBetween,
} from './maze';
export type { MazeCarver, MazeGrid, MazeWall } from './maze';
