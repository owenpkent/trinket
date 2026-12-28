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
  MouseUse,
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
  WheelUse,
} from './types';

export { registerToy, allToys, getToy, clearToys } from './registry';
export { createRng } from './rng';
export { createLoop } from './loop';
export type { Loop, LoopHooks } from './loop';
export { createPointerTracker } from './pointer';
export type { MouseUses, PointerTracker } from './pointer';
export { clickOver, createDetent, giveToward } from './detent';
export type { Detent } from './detent';
export { knobClick } from './knob-click';
export { createParamStore } from './params';
export type { ParamStore, ParamValue } from './params';
export { SAVE_CORNER, copyCanvas } from './canvas';
export { createFullscreenShader, createProgram, createRenderPair, createRenderTarget } from './gl';
export type { FullscreenShader, RenderPair, RenderTarget, TargetFormat, TargetOptions } from './gl';
export { buildRampLut, hexToRgb, mixRgb, packRgba, rgbToHex } from './color';
export { TAU, clamp, damp, lerp, remap, smoothstep, wrap } from './math';
export { audio, setSound, setVolume } from './sound';
