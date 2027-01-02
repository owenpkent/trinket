import { TAU, clamp, defineToy, type ToyInstance } from '@sdk';
import {
  AGES,
  HUES,
  LOOKS,
  agesOf,
  huesOf,
  isLook,
  paintBack,
  paintLamp,
  sheet,
  type Look,
  type LookId,
} from './looks';
import { MAX_POI, RATE, SPARKS, TRAIL, TRAIL_SECONDS, createSpin, restingHand } from './spin';

/** A trail changes colour, width and brightness every this many steps along it. */
const STRETCH = 6;
/** How many times smaller than the window the glow about the trails is painted. */
const SOFT = 8;
/** How fast the prism runs through its colours: stretches of trail to each colour. */
const RUN = 1;

export default defineToy({
  id: 'poi',
  name: 'Poi',
  blurb:
    'Lights on tethers, spun into flowers. Move in circles to swing them yourself, click for sparks, hold to reel them in.',
  author: 'OK Studio',
  tags: ['2d', 'tactile', 'momentum'],
  accent: '#ff9a3c',
  surface: '2d',
  tickRate: 60,
  panel: 'dials',
  controls: [
    {
      id: 'look',
      type: 'select',
      label: 'Look',
      default: 'prism',
      options: Object.entries(LOOKS).map(([value, { label }]) => ({ value, label })),
    },
    {
      id: 'poi',
      type: 'range',
      label: 'Poi',
      min: 1,
      max: MAX_POI,
      step: 1,
      default: 3,
      help: 'The wheel adds one, or takes one away.',
    },
    {
      id: 'tether',
      type: 'range',
      label: 'Tether',
      min: 0.6,
      max: 1.4,
      step: 0.1,
      default: 1,
      unit: 'x',
      help: 'Hold the left button to reel it in, the right to let it out.',
    },
    {
      id: 'trail',
      type: 'range',
      label: 'Trail',
      min: 0.5,
      max: TRAIL_SECONDS,
      step: 0.5,
      default: 3,
      unit: 's',
    },
    {
      id: 'weight',
      type: 'range',
      label: 'Weight',
      min: 0,
      max: 2,
      step: 0.1,
      default: 1,
      unit: 'x',
      help: 'How hard they fall. At nothing, they float.',
    },
  ],
  setup(ctx) {
    const { c2d, params, pointer, rng } = ctx;

    /** How many pixels the shorter side of the window is, and where its middle is. */
    let unit = 1;
    let midX = 0;
    let midY = 0;
    const measure = (): void => {
      unit = Math.min(ctx.width, ctx.height);
      midX = ctx.width / 2;
      midY = ctx.height / 2;
    };
    measure();

    const spin = createSpin(rng, params.num('poi'), params.num('tether'));
    const { x, y, hx, hy, shown, flash, tx, ty, kept, sx, sy, life, of } = spin;
    const hand = restingHand();

    // Painted when the look or the window changes, and only placed in a frame.
    const back = sheet();
    // The glow about the trails, painted small and laid over the whole window
    // enlarged, which is what makes it soft.
    const haze = sheet();
    const lamps = [sheet(), sheet(), sheet(), sheet()];
    const ages: string[][] = [[], [], [], []];
    const lampInk: string[] = ['', '', '', ''];
    const hues = huesOf();
    let painted: LookId | null = null;
    const wanted = (): LookId => {
      const look = params.str('look');
      return isLook(look) ? look : 'prism';
    };
    const paintWindow = (look: Look): void => {
      paintBack(back, look, ctx.width, ctx.height);
      haze[0].width = Math.ceil(ctx.width / SOFT);
      haze[0].height = Math.ceil(ctx.height / SOFT);
    };
    const paint = (id: LookId): void => {
      painted = id;
      const look = LOOKS[id];
      paintWindow(look);
      for (let k = 0; k < MAX_POI; k++) {
        const tint = look.tints[k % look.tints.length];
        paintLamp(lamps[k], tint.lamp);
        ages[k] = agesOf(tint);
        lampInk[k] = `rgb(${tint.lamp[0]},${tint.lamp[1]},${tint.lamp[2]})`;
      }
    };
    paint(wanted());

    const update = (dt: number): void => {
      if (pointer.notches !== 0) {
        params.set('poi', clamp(params.num('poi') - pointer.notches, 1, MAX_POI));
      }
      // The end of the stroke and not the cursor: a quick hand has often moved on
      // by the tick that hears of a press, and the stroke is what it did meanwhile.
      const { stroke } = pointer;
      hand.here = stroke.active || pointer.inside;
      hand.x = (stroke.toX - midX) / unit;
      hand.y = (stroke.toY - midY) / unit;
      hand.reel = !stroke.active ? 0 : stroke.primary ? -1 : stroke.secondary ? 1 : 0;
      hand.flare = pointer.pressed;
      hand.wide = midX / unit;
      hand.tall = midY / unit;
      spin.step(dt, hand, params.num('poi'), params.num('tether'), params.num('weight'));
    };

    const X = (k: number, back: number): number =>
      midX + tx[k * TRAIL + ((spin.head - back + TRAIL) % TRAIL)] * unit;
    const Y = (k: number, back: number): number =>
      midY + ty[k * TRAIL + ((spin.head - back + TRAIL) % TRAIL)] * unit;

    /** One stretch of a trail, from the step `from` back to the step `to`, as a path. */
    const stretch = (c: CanvasRenderingContext2D, k: number, from: number, to: number): void => {
      c.beginPath();
      if (from === 0) c.moveTo(X(k, 0), Y(k, 0));
      else c.moveTo((X(k, from - 1) + X(k, from)) / 2, (Y(k, from - 1) + Y(k, from)) / 2);
      for (let n = from; n < to; n++) c.lineTo(X(k, n), Y(k, n));
      c.lineTo((X(k, to - 1) + X(k, to)) / 2, (Y(k, to - 1) + Y(k, to)) / 2);
    };

    /**
     * The light one head has left behind it, in stretches, each a little dimmer and
     * thinner than the one before. A stretch ends half way between two steps, where
     * the line is straight, so that two meet squarely and no join shows.
     */
    const trail = (k: number, look: Look, long: number): void => {
      const h2d = haze[1];
      const most = Math.min(long, kept[k]) - 1;
      const thick = Math.max(1.5, unit * 0.011);
      const steps = Math.round(spin.time * RATE);
      let from = 0;
      while (from < most) {
        // Stretches are counted from when it opened, so each keeps its colour as it ages.
        const lit = steps - from;
        const to = Math.min(most, from + (((lit % STRETCH) + STRETCH - 1) % STRETCH) + 1);
        const age = (from + to) / 2 / long;
        const left = 1 - age;
        const ink = look.runs
          ? hues[(((Math.floor((steps - to) / STRETCH / RUN) + k * 15) % HUES) + HUES) % HUES]
          : ages[k][Math.min(AGES - 1, Math.floor(age * AGES))];
        // A flame gutters: each stretch of one has a brightness of its own, and keeps it.
        const gutter = look.rough ? 0.86 + 0.14 * Math.sin((steps - to) * 1.37 + k) : 1;
        const bright = left * Math.sqrt(left) * shown[k] * gutter;
        const wide = thick * (0.3 + 0.7 * left);
        stretch(h2d, k, from, to);
        h2d.strokeStyle = ink;
        h2d.lineWidth = wide * 4.5;
        h2d.globalAlpha = bright * 0.5;
        h2d.stroke();
        stretch(c2d, k, from, to);
        c2d.strokeStyle = ink;
        c2d.lineWidth = wide;
        c2d.globalAlpha = bright;
        c2d.stroke();
        from = to;
      }
    };

    const render = (): void => {
      const look = LOOKS[wanted()];
      if (painted !== wanted()) paint(wanted());
      const long = Math.round(params.num('trail') * RATE);
      c2d.setTransform(1, 0, 0, 1, 0, 0);
      c2d.globalAlpha = 1;
      c2d.globalCompositeOperation = 'source-over';
      c2d.drawImage(back[0], 0, 0);

      // Everything from here on is light, added to the dark.
      c2d.globalCompositeOperation = 'lighter';
      c2d.lineCap = 'butt';
      c2d.lineJoin = 'round';
      // The glow is drawn as if at the size of the window, and made small on the way.
      const h2d = haze[1];
      h2d.setTransform(1, 0, 0, 1, 0, 0);
      h2d.clearRect(0, 0, haze[0].width, haze[0].height);
      h2d.setTransform(haze[0].width / ctx.width, 0, 0, haze[0].height / ctx.height, 0, 0);
      h2d.globalCompositeOperation = 'lighter';
      h2d.lineCap = 'butt';
      h2d.lineJoin = 'round';
      for (let k = 0; k < MAX_POI; k++) {
        if (shown[k] > 0.004) trail(k, look, long);
      }
      c2d.globalAlpha = 1;
      c2d.drawImage(haze[0], 0, 0, ctx.width, ctx.height);

      for (let s = 0; s < SPARKS; s++) {
        if (life[s] <= 0) continue;
        const k = of[s];
        // Each glints in its own time as it goes out.
        const glint = 0.65 + 0.35 * Math.sin(spin.time * 40 + s * 2.4);
        const wide = unit * 0.011 * (0.4 + life[s]);
        c2d.globalAlpha = Math.min(1, life[s] * glint);
        c2d.drawImage(
          look.runs ? lamps[s % MAX_POI][0] : lamps[k][0],
          midX + sx[s] * unit - wide,
          midY + sy[s] * unit - wide,
          wide * 2,
          wide * 2,
        );
      }

      for (let k = 0; k < MAX_POI; k++) {
        if (shown[k] <= 0.004) continue;
        const headX = midX + x[k] * unit;
        const headY = midY + y[k] * unit;
        const handX = midX + hx[k] * unit;
        const handY = midY + hy[k] * unit;
        c2d.strokeStyle = lampInk[k];
        c2d.lineWidth = Math.max(1, unit * 0.0016);
        c2d.globalAlpha = 0.22 * shown[k];
        c2d.beginPath();
        c2d.moveTo(handX, handY);
        c2d.lineTo(headX, headY);
        c2d.stroke();
        // The handle: brighter in a hand than when it is spinning by itself.
        c2d.globalAlpha = (spin.held ? 0.6 : 0.28) * shown[k];
        c2d.beginPath();
        c2d.arc(handX, handY, Math.max(2, unit * 0.006), 0, TAU);
        c2d.stroke();

        // A flame is never still: the glow about the head shivers.
        const shiver = 1 + 0.1 * Math.sin(spin.time * 31 + k * 2.1) * Math.sin(spin.time * 17 + k);
        const spill = unit * 0.3 * (1 + 0.5 * flash[k]);
        c2d.globalAlpha = Math.min(1, (0.09 + 0.2 * flash[k]) * shown[k]);
        c2d.drawImage(lamps[k][0], headX - spill, headY - spill, spill * 2, spill * 2);
        const wide = unit * 0.05 * shiver * (1 + 1.2 * flash[k]);
        c2d.globalAlpha = shown[k];
        c2d.drawImage(lamps[k][0], headX - wide, headY - wide, wide * 2, wide * 2);
        c2d.fillStyle = '#fff';
        c2d.globalAlpha = 0.9 * shown[k];
        c2d.beginPath();
        c2d.arc(headX, headY, Math.max(1.5, unit * 0.0075), 0, TAU);
        c2d.fill();
      }
      c2d.globalCompositeOperation = 'source-over';
      c2d.globalAlpha = 1;
    };

    const instance: ToyInstance = {
      update,
      render,
      // Everything is measured from the middle of the window, so it only needs
      // the dark painting again at the new size.
      resize() {
        measure();
        paintWindow(LOOKS[wanted()]);
      },
    };
    return instance;
  },
});
