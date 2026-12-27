import { hexToRgb, lerp, smoothstep } from '@sdk';

/**
 * The sky is one high and this wide, and it goes round: what the wind takes off one
 * end comes back at the other. Twice a 16 by 9 window, so the join is never in view
 * together with what it joins.
 */
export const ROUND = 32 / 9;

export const SUNRISE = 6;
export const SUNSET = 20;

type Rgb = readonly [number, number, number];

interface Hour {
  at: number;
  zenith: Rgb;
  horizon: Rgb;
  /** The sun's own colour, which is not the light's once the moon is up. */
  sun: Rgb;
  /** A cloud where no light reaches it. */
  shade: Rgb;
}

const at = (hour: number, zenith: string, horizon: string, sun: string, shade: string): Hour => ({
  at: hour,
  zenith: hexToRgb(zenith),
  horizon: hexToRgb(horizon),
  sun: hexToRgb(sun),
  shade: hexToRgb(shade),
});

/** Picked by eye, an hour at a time. Between two of them the sky is a mix. */
const HOURS: readonly Hour[] = [
  at(5, '#04060f', '#10182f', '#ff6a4a', '#141a2e'),
  at(6, '#2b3c6b', '#f2a47c', '#ff9a68', '#444166'),
  at(7.5, '#3d79c6', '#cfe1ee', '#ffe8c8', '#6c7c9e'),
  at(13, '#2a6dd0', '#a6cff2', '#ffffff', '#7386a8'),
  at(17, '#3472c6', '#c4dbeb', '#fff0d2', '#6f7fa0'),
  at(19, '#3d5c9c', '#f4bb7c', '#ffc482', '#5a5780'),
  at(20, '#28305f', '#ee7648', '#ff8250', '#3f3a63'),
  at(21, '#04060f', '#10182f', '#ff6a4a', '#141a2e'),
];
const MOON: Rgb = hexToRgb('#a9bde8');
/** Where the moon hangs: across from the middle in half views, and up the sky. */
const MOON_AT = [-0.52, 0.8] as const;

/** Below this, as the sine of its height, the sun lights nothing. */
const SUN_GONE = -0.12;

export interface Sky {
  zenith: Float32Array;
  horizon: Float32Array;
  /** What lights the clouds: the sun, or the moon once the sun is gone. */
  light: Float32Array;
  shade: Float32Array;
  /** The sun's glow and disc, which fade as it sets. */
  sunLight: Float32Array;
  /** The way from a cloud to whatever lights it, one long. */
  toLight: Float32Array;
  /** Across from the middle in half views, up the sky, and how much it shows. */
  sun: Float32Array;
  moon: Float32Array;
  /** 0 by day, 1 with the stars out. */
  night: number;
}

export const newSky = (): Sky => ({
  zenith: new Float32Array(3),
  horizon: new Float32Array(3),
  light: new Float32Array(3),
  shade: new Float32Array(3),
  sunLight: new Float32Array(3),
  toLight: new Float32Array(2),
  sun: new Float32Array(3),
  moon: new Float32Array(3),
  night: 0,
});

/**
 * The sky at an hour of the day, written into `sky` so that asking every frame makes
 * nothing to throw away. The sun rises on the left at 6 and sets on the right at 20.
 */
export function skyAt(hour: number, sky: Sky = newSky()): Sky {
  let i = 0;
  while (i < HOURS.length - 2 && hour >= HOURS[i + 1].at) i++;
  const [a, b] = [HOURS[i], HOURS[i + 1]];
  const t = Math.min(1, Math.max(0, (hour - a.at) / (b.at - a.at)));

  const turn = (Math.PI * (hour - SUNRISE)) / (SUNSET - SUNRISE);
  const high = Math.sin(turn);
  const sunShines = smoothstep(SUN_GONE, 0.1, high);
  const moonShines = smoothstep(SUN_GONE, -0.22, high);

  for (let c = 0; c < 3; c++) {
    sky.zenith[c] = lerp(a.zenith[c], b.zenith[c], t);
    sky.horizon[c] = lerp(a.horizon[c], b.horizon[c], t);
    sky.shade[c] = lerp(a.shade[c], b.shade[c], t);
    const sun = lerp(a.sun[c], b.sun[c], t);
    sky.sunLight[c] = sun * sunShines;
    sky.light[c] = sun * sunShines + MOON[c] * 0.42 * moonShines;
  }

  // The two never light a cloud together, so the way to the light can change over
  // in the moment that there is none.
  if (high > SUN_GONE) {
    sky.toLight[0] = -Math.cos(turn);
    sky.toLight[1] = high;
  } else {
    const long = Math.hypot(MOON_AT[0], MOON_AT[1] - 0.45);
    sky.toLight[0] = MOON_AT[0] / long;
    sky.toLight[1] = (MOON_AT[1] - 0.45) / long;
  }

  sky.sun[0] = -Math.cos(turn) * 0.8;
  sky.sun[1] = 0.1 + high * 0.72;
  sky.sun[2] = sunShines;
  sky.moon[0] = MOON_AT[0];
  sky.moon[1] = MOON_AT[1];
  sky.moon[2] = moonShines;
  sky.night = moonShines;
  return sky;
}

/**
 * How the sky lies behind the canvas: its whole height, unless the window is so wide
 * that the sky would come round twice, and then as much of the middle as covers it.
 * A resize never touches the clouds.
 */
export function fitSky(width: number, height: number) {
  /** Canvas pixels to one height of the sky. */
  const tall = Math.max(height, width / ROUND);
  return {
    tall,
    /** How much of the sky is in view, across and up. */
    view: [width / tall, height / tall] as const,
    /** Across from the middle of the view. */
    x: (x: number) => (x - width / 2) / tall,
    /** The canvas counts down and the sky counts up. */
    y: (y: number) => 0.5 - (y - height / 2) / tall,
  };
}
