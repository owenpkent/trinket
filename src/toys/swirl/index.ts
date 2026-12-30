import {
  clamp,
  createFullscreenShader,
  damp,
  defineToy,
  fitCanvas,
  TAU,
  wrap,
  type ToyInstance,
} from '@sdk';
import {
  AREA_SHARE,
  DEFAULT_PALETTE,
  FADE_FROM,
  FADE_TO,
  LEG,
  MAX_ARMS,
  MAX_WINDING,
  mixture,
  MORPHING,
  PALETTES,
  REST,
  ROAD,
  SURROUND,
  topSpin,
  WIND_RATE,
} from './limits';
import fragmentSource from './swirl.frag?raw';

/** How quickly it takes up the speed of the hand that turns it. Low is heavy. */
const GRIP = 14;
/** How quickly it comes back to its own pace when let go. Slow, so a throw lasts. */
const SETTLE = 0.8;
/** Let go slower than this, in radians a second, and it was put down and not thrown. */
const KEEP = 0.12;
/** A press that moves less than this, in CSS pixels, is a click. */
const SLOP = 6;
/** A hand near the middle would turn it wildly. Closer than this share counts as this far. */
const LEVER = 0.3;

/** One notch of the wheel, in winding. */
const NOTCH = 0.3;
/** How quickly the winding closes on where it was set, before the limit on it. */
const WIND_EASE = 4;
/** Seconds for the pattern to fade out, and as long to come back, when the arms change. */
const FADE_TIME = 0.3;
/** How quickly one set of colours becomes another. */
const DYE = 5;

export default defineToy({
  id: 'swirl',
  name: 'Swirl',
  blurb:
    'Look into the middle, then click to stop it and watch it swirl on. Drag turns it, the wheel winds it.',
  author: 'OK Studio',
  tags: ['webgl', 'calm', 'illusion'],
  accent: '#3fb6c9',
  shelfShape: 'round',
  surface: 'webgl',
  tickRate: 60,
  panel: 'dials',
  controls: [
    { id: 'arms', type: 'range', label: 'Arms', min: 1, max: MAX_ARMS, step: 1, default: 3 },
    {
      id: 'winding',
      type: 'range',
      label: 'Winding',
      min: 0,
      max: MAX_WINDING,
      step: 0.1,
      default: 3,
      help: 'How tightly the arms curl. At nothing they are straight spokes.',
    },
    {
      id: 'pace',
      type: 'range',
      label: 'Pace',
      min: 0.3,
      max: 2,
      step: 0.1,
      default: 1,
      help: 'How many bands pass in a second when it is left alone.',
    },
    {
      id: 'colours',
      type: 'select',
      label: 'Colours',
      default: MORPHING,
      options: [
        { value: MORPHING, label: 'Morphing' },
        ...Object.entries(PALETTES).map(([value, { label }]) => ({ value, label })),
      ],
      help: 'Morphing passes slowly through all of them. It waits while the spiral is stopped.',
    },
  ],
  setup(ctx) {
    const { gl, params, pointer } = ctx;
    const shader = createFullscreenShader(gl, fragmentSource);
    let cx = 0;
    let cy = 0;
    let radius = 1;
    const layout = (): void => {
      const fit = fitCanvas(ctx, 1, 1, 20, true);
      const room = fit.scale / 2 / (1 + SURROUND);
      // The limit that matters is the share of the canvas, and a small window
      // may leave room for less than that.
      const allowed = Math.sqrt((AREA_SHARE * ctx.width * ctx.height) / Math.PI);
      radius = Math.max(1, Math.min(room, allowed));
      cx = fit.x;
      cy = fit.y;
    };
    layout();
    /** Where the disc is on the screen, which the size of the buffer does not tell. */
    const place = (): string => `${cx / ctx.dpr} ${cy / ctx.dpr} ${radius / ctx.dpr}`;
    let placed = place();
    /** Seconds still to wait before the bands may show, after the disc has moved. */
    let rest = 0;

    const armsWanted = (): number => clamp(Math.round(params.num('arms')), 1, MAX_ARMS);

    let arms = armsWanted();
    let show = 1;
    let winding = clamp(params.num('winding'), 0, MAX_WINDING);
    let wind = 0;
    let turn = 0;
    /** How far the last tick moved each, for drawing the frames between ticks. */
    let turnStep = 0;
    let windingStep = 0;
    let spin = 0;
    /** Which way it goes by itself. Backwards draws the arms inward. */
    let way = -1;
    let running = true;
    let held = false;
    let dragging = false;
    let wasRunning = true;
    // A stop holds still whatever was still on its way. These are the settings as
    // they were at the stop: until one of them is changed, or it starts again,
    // nothing moves toward them.
    let parkedWinding = NaN;
    let parkedColours = '';
    /** The furthest this press has been from where it began. */
    let reach = 0;

    const there = ROAD.length - 1;
    /** How far the colours are along the road, and past its end, on the way back. */
    let trip = ROAD.indexOf(DEFAULT_PALETTE);
    let colours = '';
    const wantLight = new Float32Array(3);
    const wantDark = new Float32Array(3);
    const dye = (dt: number): void => {
      const chosen = params.str('colours');
      if (chosen === MORPHING) {
        // Stopped is stopped: the picture is to be still, colours and all.
        if (running) trip = (trip + dt / LEG) % (2 * there);
      } else if (chosen !== colours) {
        // Every set is a place on the road, so morphing sets out from this one.
        const place = ROAD.indexOf(chosen);
        if (place >= 0) trip = place;
      }
      colours = chosen;
      mixture(trip <= there ? trip : 2 * there - trip, wantLight, wantDark);
    };
    dye(0);
    const light = Float32Array.from(wantLight);
    const dark = Float32Array.from(wantDark);

    const ownSpin = (top: number): number => way * Math.min((params.num('pace') * TAU) / arms, top);
    spin = ownSpin(topSpin(arms, 0));

    /** How far a piece of a drag turns it, in radians. */
    const turned = (): number => {
      const { stroke } = pointer;
      if (!stroke.active || !stroke.primary) return 0;
      const rx = stroke.fromX - cx;
      const ry = stroke.fromY - cy;
      const lever = Math.max(rx * rx + ry * ry, (LEVER * radius) ** 2);
      return (rx * (stroke.toY - stroke.fromY) - ry * (stroke.toX - stroke.fromX)) / lever;
    };

    const update = (dt: number): void => {
      if (pointer.pressed) {
        // A hand on it holds it still at once: that is the stop.
        held = true;
        dragging = false;
        reach = 0;
        wasRunning = running;
        running = false;
        spin = 0;
        parkedWinding = clamp(params.num('winding'), 0, MAX_WINDING);
        parkedColours = params.str('colours');
      }
      if (pointer.notches !== 0) {
        // Held short of what was asked, a notch goes from what is on the screen,
        // or the picture could move against the way the wheel was rolled.
        const from = Number.isNaN(parkedWinding) ? params.num('winding') : winding;
        const to = from - pointer.notches * NOTCH;
        params.set('winding', clamp(Math.round(to * 10) / 10, 0, MAX_WINDING));
        parkedWinding = NaN;
      }
      // The winding moves the picture too, so it has a top speed of its own,
      // and whatever it uses comes off what turning is allowed.
      const target = clamp(params.num('winding'), 0, MAX_WINDING);
      if (target !== parkedWinding) parkedWinding = NaN;
      wind = Number.isNaN(parkedWinding)
        ? clamp((target - winding) * WIND_EASE, -WIND_RATE, WIND_RATE)
        : 0;
      windingStep = wind * dt;
      winding += windingStep;

      // A different number of arms cannot be reached by degrees, and a sudden
      // change would flip half the disc at once. So it goes by way of nothing.
      const wanted = armsWanted();
      if (rest > 0) {
        // Nothing is showing, so the arms can change here and now.
        rest -= dt;
        arms = wanted;
      } else if (wanted !== arms) {
        show = Math.max(0, show - dt / FADE_TIME);
        if (show === 0) arms = wanted;
      } else {
        show = Math.min(1, show + dt / FADE_TIME);
      }

      const top = topSpin(arms, wind);

      if (held) {
        const { stroke } = pointer;
        if (stroke.active && stroke.primary) {
          const far = Math.hypot(stroke.toX - pointer.pressX, stroke.toY - pointer.pressY);
          if (far > reach) reach = far;
        }
        if (reach > SLOP * ctx.dpr) dragging = true;
        // The last piece of a flick arrives with the release, so it is read first.
        if (dragging) spin = damp(spin, turned() / dt, GRIP, dt);
        if (!pointer.primary) {
          held = false;
          // A click stops it or starts it. A drag leaves it going if it was
          // thrown, and still if it was put down.
          running = dragging ? Math.abs(spin) > KEEP : !wasRunning;
          if (!running) spin = 0;
          else {
            parkedWinding = NaN;
            parkedColours = '';
            if (!dragging) spin = ownSpin(top);
          }
        }
      } else if (running) {
        spin = damp(spin, ownSpin(top), SETTLE, dt);
      }

      spin = clamp(spin, -top, top);
      if (Math.abs(spin) > KEEP) way = spin < 0 ? -1 : 1;
      // A whole number of arms looks the same after a full turn, so this is free.
      turnStep = spin * dt;
      turn = wrap(turn + turnStep, TAU);

      dye(dt);
      if (params.str('colours') !== parkedColours) parkedColours = '';
      if (parkedColours === '') {
        for (let i = 0; i < 3; i++) {
          light[i] = damp(light[i], wantLight[i], DYE, dt);
          dark[i] = damp(dark[i], wantDark[i], DYE, dt);
        }
      }
    };

    const render = (alpha: number): void => {
      // Between the last tick and this one, never on past it: a guess ahead
      // would overshoot whenever it stops or turns back, and the limit on how
      // fast the picture moves has to hold for what is drawn.
      const back = 1 - alpha;
      shader.use(ctx.width, ctx.height);
      gl.uniform2f(shader.uniform('uRes'), ctx.width, ctx.height);
      gl.uniform2f(shader.uniform('uCentre'), cx, cy);
      gl.uniform1f(shader.uniform('uRadius'), radius);
      gl.uniform1f(shader.uniform('uArms'), arms);
      gl.uniform1f(shader.uniform('uWinding'), winding - windingStep * back);
      gl.uniform1f(shader.uniform('uTurn'), wrap(turn - turnStep * back, TAU));
      gl.uniform1f(shader.uniform('uShow'), show);
      gl.uniform2f(shader.uniform('uFade'), FADE_FROM, FADE_TO);
      gl.uniform3f(shader.uniform('uLight'), light[0], light[1], light[2]);
      gl.uniform3f(shader.uniform('uDark'), dark[0], dark[1], dark[2]);
      shader.draw();
    };

    const instance: ToyInstance = {
      update,
      render,
      resize(): void {
        layout();
        const now = place();
        if (now === placed) return;
        placed = now;
        // At once, not at the next tick: a frame may be drawn before it.
        show = 0;
        rest = REST;
      },
      dispose(): void {
        shader.dispose();
      },
    };
    return instance;
  },
});
