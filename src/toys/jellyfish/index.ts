import { TAU, clamp, damp, defineToy, listen, type Ear, type ToyInstance } from '@sdk';
import {
  ARMS,
  ARM_NODES,
  MAX_JELLIES,
  MOTES,
  NODES,
  RINGS,
  TENTACLES,
  TENTACLE_NODES,
  TOUCH_REACH,
  TOUCH_SPEED,
  createBloom,
  restingHand,
  silence,
  rimDepth,
  rimWidth,
  squeeze,
} from './bloom';
import { LOOKS, isLook, type Look, type LookId } from './looks';
import {
  BELL_BOX,
  paintBell,
  paintBokeh,
  paintFront,
  paintLamp,
  paintShaft,
  paintWash,
  sheet,
} from './paint';

/** A button held this long, in seconds, is a light to come to and not a touch. */
const HOLD = 0.3;
/** What it says in the corner as its hearing changes, and for how many seconds. */
const SAYS = {
  asking: 'Waiting for the microphone',
  on: 'Listening',
  refused: 'The microphone was refused',
  none: 'No microphone to listen with',
  unavailable: 'Listening is not available in this app',
  stopped: 'No longer listening',
};
const SAID_FOR = 4;
/** How fast a touch runs down a tentacle, in points a second. */
const WAVE = 15;
/** The scallops along the near edge of a rim. */
const LAPPETS = 8;
/** A mote nearer than this is out of focus: a disc of light and not a speck. */
const BOKEH_FROM = 0.962;
/** How many times smaller than the window the water behind everything is painted. */
const SOFT = 4;
/** Which points of a tentacle carry a bead of light. */
const BEADS = [3, 6, 9, 12];

export default defineToy({
  id: 'jellyfish',
  name: 'Jellyfish',
  blurb:
    'A bloom of jellyfish in dark water. Move to stir a current, click and they light up, hold and they come to you.',
  author: 'OK Studio',
  tags: ['2d', 'simulation', 'calm'],
  accent: '#7ad9f5',
  surface: '2d',
  tickRate: 60,
  panel: 'dials',
  controls: [
    {
      id: 'look',
      type: 'select',
      label: 'Look',
      default: 'deep',
      options: Object.entries(LOOKS).map(([value, { label }]) => ({ value, label })),
    },
    {
      id: 'jellies',
      type: 'range',
      label: 'Jellies',
      min: 1,
      max: MAX_JELLIES,
      step: 1,
      default: 7,
      help: 'The wheel adds one, or takes one away.',
    },
    {
      id: 'size',
      type: 'range',
      label: 'Size',
      min: 0.6,
      max: 1.4,
      step: 0.1,
      default: 1,
      unit: 'x',
    },
    {
      id: 'tentacles',
      type: 'range',
      label: 'Tentacles',
      min: 0.5,
      max: 1.5,
      step: 0.1,
      default: 1,
      unit: 'x',
    },
    {
      id: 'glow',
      type: 'range',
      label: 'Glow',
      min: 0,
      max: 2,
      step: 0.2,
      default: 1,
      unit: 'x',
      help: 'Their own light, and the sparks in water that is stirred.',
    },
    {
      id: 'pace',
      type: 'range',
      label: 'Pace',
      min: 0.5,
      max: 1.5,
      step: 0.1,
      default: 1,
      unit: 'x',
    },
    {
      id: 'listen',
      type: 'action',
      label: 'Listen',
      help: 'Asks for the microphone. They squeeze on the beat of what it hears, and glow with it. It stays on, even with the window hidden, until you press again or leave. Not in the Android app.',
    },
  ],
  setup(ctx) {
    const { c2d, params, pointer, rng } = ctx;

    /** How many pixels one length of the tank is. */
    let unit = 1;
    let sayFont = '';
    const measure = (): void => {
      sayFont = `${Math.round(13 * ctx.dpr)}px system-ui, sans-serif`;
      // By the area, so that a jelly is as much of a wide window as of a tall one, but
      // never so large in a low one that it cannot turn round.
      unit = Math.max(1, Math.min(Math.sqrt(ctx.width * ctx.height) / 1.25, ctx.height * 1.6));
    };
    measure();

    const bloom = createBloom(
      rng,
      ctx.width / unit,
      ctx.height / unit,
      params.num('jellies'),
      params.num('size'),
      params.num('tentacles'),
    );
    const { x, y, px, py, turn, phase, size, depth, lit, since, shown } = bloom;
    const { nx, ny, ox, oy, mx, my, mz, spark, ringX, ringY, ringAge } = bloom;

    // Painted when the look or the window changes, and only placed in a frame.
    const back = sheet();
    // The water and the slow lights in it, put together small each frame and laid
    // down once: all of it is soft, and lights the size of the window cost too much
    // one at a time where there is no graphics card to draw them.
    const far = sheet();
    const front = sheet();
    const grain = sheet();
    const lamps = [sheet(), sheet(), sheet(), sheet()];
    const bells = [sheet(), sheet(), sheet(), sheet()];
    const washes = [sheet(), sheet(), sheet()];
    const sparkLamp = sheet();
    const bokeh = sheet();
    const shaft = sheet();

    let painted: LookId | null = null;
    const wanted = (): LookId => {
      const look = params.str('look');
      return isLook(look) ? look : 'deep';
    };
    /** What depends on the window: the water behind, and what lies over it all. */
    const paintWindow = (look: Look): void => {
      // Setting the size also wipes it.
      back[0].width = far[0].width = Math.ceil(ctx.width / SOFT);
      back[0].height = far[0].height = Math.ceil(ctx.height / SOFT);
      look.back(back[1], back[0].width, back[0].height);
      paintFront(front, grain, look, ctx.width, ctx.height);
    };
    const paint = (id: LookId): void => {
      painted = id;
      const look = LOOKS[id];
      paintWindow(look);
      lamps.forEach((one, k) => paintLamp(one, look.tints[k % look.tints.length].body));
      bells.forEach((one, k) => paintBell(one, look.tints[k % look.tints.length]));
      washes.forEach((one, k) => paintWash(one, look.washes[k % look.washes.length][0]));
      paintLamp(sparkLamp, look.spark);
      paintBokeh(bokeh, look.spark);
      if (look.shafts) paintShaft(shaft, look.shafts[0]);
    };
    paint(wanted());

    const hand = restingHand();
    let held = 0;

    // It listens only once Listen is pressed, and never again by itself: the
    // button is not a setting, so nothing remembers it for the next time.
    let ear: Ear | null = null;
    let earWas = '';
    const heard = silence();
    /** How much the water itself is lit by what is heard: up in a moment, down slowly. */
    let mood = 0;
    /** What the corner says, and for how many more seconds. */
    let said = '';
    let saidFor = 0;
    const say = (words: string): void => {
      said = words;
      saidFor = SAID_FOR;
    };
    params.onAction('listen', () => {
      if (ear) {
        ear.stop();
        ear = null;
        say(SAYS.stopped);
      } else {
        ear = listen();
        earWas = '';
      }
    });
    const hark = (dt: number): void => {
      heard.level = 0;
      heard.treble = 0;
      heard.beat = false;
      saidFor = Math.max(0, saidFor - dt);
      if (ear) {
        ear.read(dt);
        if (ear.state !== earWas) {
          earWas = ear.state;
          say(SAYS[ear.state]);
        }
        if (ear.state !== 'asking' && ear.state !== 'on') {
          ear.stop();
          ear = null;
        } else {
          heard.level = ear.level;
          heard.treble = ear.treble;
          heard.beat = ear.beat;
        }
      }
      // A fifth of a second to come up, so that a drum swells the light and never flashes it.
      mood = damp(mood, heard.level, heard.level > mood ? 5 : 1.2, dt);
    };

    const update = (dt: number): void => {
      if (pointer.notches !== 0) {
        params.set('jellies', clamp(params.num('jellies') - pointer.notches, 1, MAX_JELLIES));
      }
      const { stroke } = pointer;
      // A hand stirs the water whether or not a button is down.
      if (stroke.active) {
        bloom.stir(
          stroke.fromX / unit,
          stroke.fromY / unit,
          stroke.toX / unit,
          stroke.toY / unit,
          dt,
        );
        hand.x = stroke.toX / unit;
        hand.y = stroke.toY / unit;
      } else if (pointer.inside) {
        bloom.stir(pointer.px / unit, pointer.py / unit, pointer.x / unit, pointer.y / unit, dt);
      }
      if (pointer.pressed) bloom.touch(pointer.pressX / unit, pointer.pressY / unit);
      held = stroke.active && stroke.primary ? held + dt : 0;
      hand.light = damp(hand.light, held > HOLD ? 1 : 0, held > HOLD ? 4 : 2.5, dt);

      bloom.setCount(params.num('jellies'));
      // The room is heard in its own time, whatever the pace of the bloom.
      hark(dt);
      bloom.step(dt * params.num('pace'), hand, params.num('size'), params.num('tentacles'), heard);
    };

    /** How far this frame is from the last tick to the next, for everything drawn. */
    let blend = 1;
    const X = (n: number): number => (ox[n] + (nx[n] - ox[n]) * blend) * unit;
    const Y = (n: number): number => (oy[n] + (ny[n] - oy[n]) * blend) * unit;

    /** Add a thread to the path, from one of its points to another, as one curve. */
    const trace = (first: number, from: number, to: number): void => {
      c2d.moveTo(X(first + from), Y(first + from));
      for (let n = first + from + 1; n < first + to; n++) {
        c2d.quadraticCurveTo(X(n), Y(n), (X(n) + X(n + 1)) / 2, (Y(n) + Y(n + 1)) / 2);
      }
      c2d.lineTo(X(first + to), Y(first + to));
    };

    /** Add an arm to the path: a thread with a ruffle running down it, `wide` at the tip. */
    const frill = (first: number, seed: number, wide: number): void => {
      let lastX = X(first);
      let lastY = Y(first);
      c2d.moveTo(lastX, lastY);
      for (let k = 1; k < ARM_NODES; k++) {
        const n = first + k;
        const dx = X(n) - X(n - 1);
        const dy = Y(n) - Y(n - 1);
        const long = Math.sqrt(dx * dx + dy * dy) || 1;
        const sway = (Math.sin(k * 1.9 + seed * 2.4 - bloom.time * 2.6) * wide * k) / ARM_NODES;
        const atX = X(n) - (dy / long) * sway;
        const atY = Y(n) + (dx / long) * sway;
        c2d.quadraticCurveTo(lastX, lastY, (lastX + atX) / 2, (lastY + atY) / 2);
        lastX = atX;
        lastY = atY;
      }
      c2d.lineTo(lastX, lastY);
    };

    /**
     * Add the near edge of a rim to the path, from its right end to its left. It
     * is a circle seen from a little below, and hangs in scallops `drop` deep.
     */
    const lip = (w: number, d: number, drop: number): void => {
      for (let k = 1; k <= LAPPETS; k++) {
        const middle = ((k - 0.5) / LAPPETS) * Math.PI;
        const end = (k / LAPPETS) * Math.PI;
        c2d.quadraticCurveTo(
          Math.cos(middle) * w * 1.02,
          Math.sin(middle) * d + drop,
          Math.cos(end) * w,
          Math.sin(end) * d,
        );
      }
    };

    /** The outline of a bell seen from the side, crown up, with its rim across 0, 0. */
    const dome = (w: number, h: number, d: number, drop: number): void => {
      c2d.beginPath();
      c2d.moveTo(-w, 0);
      c2d.bezierCurveTo(-w * 1.04, -h * 0.66, -w * 0.6, -h, 0, -h);
      c2d.bezierCurveTo(w * 0.6, -h, w * 1.04, -h * 0.66, w, 0);
      lip(w, d, drop);
      c2d.closePath();
    };

    const jelly = (i: number, look: Look, strength: number): void => {
      const wears = bloom.tint[i] % look.tints.length;
      const tint = look.tints[wears];
      const r = size[i] * unit;
      const squeezed = squeeze(phase[i]);
      const w = rimWidth(r, squeezed);
      const d = rimDepth(r, squeezed);
      const h = r * (0.8 + 0.25 * squeezed);
      // One at the back is seen through more water.
      const near = (0.4 + 0.6 * depth[i]) * shown[i] * look.gain;
      const flash = lit[i] * strength;
      const first = i * NODES;
      const thin = Math.max(1, r * 0.024);
      // The scallops are drawn in with the rim.
      const drop = r * (0.1 - 0.05 * squeezed);

      c2d.setTransform(1, 0, 0, 1, 0, 0);
      c2d.strokeStyle = tint.bell;
      if (strength > 0) {
        // The light a thread gives off, as a wide faint line under the thread.
        c2d.lineWidth = thin * 6;
        c2d.globalAlpha = Math.min(1, near * 0.035 * strength * (1 + 2 * flash));
        c2d.beginPath();
        for (let t = 0; t < TENTACLES; t++)
          trace(first + t * TENTACLE_NODES, 0, TENTACLE_NODES - 1);
        c2d.stroke();
      }
      c2d.lineWidth = thin;
      c2d.globalAlpha = Math.min(1, near * 0.3 * (1 + flash));
      c2d.beginPath();
      for (let t = 0; t < TENTACLES; t++) trace(first + t * TENTACLE_NODES, 0, TENTACLE_NODES - 1);
      c2d.stroke();
      // Thicker where they leave the rim, and so brighter.
      c2d.lineWidth = thin * 1.6;
      c2d.globalAlpha = Math.min(1, near * 0.2 * (1 + flash));
      c2d.beginPath();
      for (let t = 0; t < TENTACLES; t++) trace(first + t * TENTACLE_NODES, 0, 5);
      c2d.stroke();
      // A touch runs down them as a short length of light.
      const head = Math.floor(since[i] * WAVE);
      if (flash > 0.03 && head < TENTACLE_NODES + 4) {
        const to = Math.min(TENTACLE_NODES - 1, head);
        const from = Math.max(0, head - 4);
        if (to > from) {
          c2d.lineWidth = thin * 2;
          c2d.globalAlpha = Math.min(1, near * flash * 0.9);
          c2d.beginPath();
          for (let t = 0; t < TENTACLES; t++) trace(first + t * TENTACLE_NODES, from, to);
          c2d.stroke();
        }
      }
      // Beads of light strung along them, each swelling and shrinking in its own time.
      c2d.fillStyle = tint.bell;
      c2d.globalAlpha = Math.min(1, near * 0.5 * (1 + flash));
      c2d.beginPath();
      for (let t = 0; t < TENTACLES; t++) {
        for (const k of BEADS) {
          const n = first + t * TENTACLE_NODES + k;
          const twinkle = 0.5 + 0.5 * Math.sin(bloom.time * 1.7 + t * 1.3 + k * 0.9 + i);
          const side = thin * (1 + 1.5 * twinkle);
          c2d.rect(X(n) - side / 2, Y(n) - side / 2, side, side);
        }
      }
      c2d.fill();

      c2d.strokeStyle = tint.organs;
      const arms = first + TENTACLES * TENTACLE_NODES;
      c2d.lineWidth = r * 0.24;
      c2d.globalAlpha = Math.min(1, near * 0.09 * (1 + flash));
      c2d.beginPath();
      for (let a = 0; a < ARMS; a++) frill(arms + a * ARM_NODES, i + a, r * 0.16);
      c2d.stroke();
      c2d.lineWidth = Math.max(1, r * 0.075);
      c2d.globalAlpha = Math.min(1, near * 0.3 * (1 + flash));
      c2d.beginPath();
      for (let a = 0; a < ARMS; a++) frill(arms + a * ARM_NODES, i + a, r * 0.16);
      c2d.stroke();

      const sin = Math.sin(turn[i]);
      const cos = Math.cos(turn[i]);
      const atX = (px[i] + (x[i] - px[i]) * blend) * unit;
      const atY = (py[i] + (y[i] - py[i]) * blend) * unit;
      // From here on, crown up and the rim across 0, 0, in pixels.
      c2d.setTransform(cos, sin, -sin, cos, atX, atY);

      if (strength > 0) {
        const wide = r * 2.7 * (1 + 0.3 * lit[i]);
        c2d.globalAlpha = Math.min(1, near * strength * (0.24 + 0.1 * squeezed + 0.7 * lit[i]));
        c2d.drawImage(lamps[wears][0], -wide, -h * 0.45 - wide, wide * 2, wide * 2);
      }

      // The skirt below the rim, and then the body of the bell laid over it.
      c2d.fillStyle = tint.bell;
      c2d.strokeStyle = tint.bell;
      c2d.globalAlpha = Math.min(1, near * 0.12 * (1 + 1.4 * flash));
      dome(w, h, d, drop);
      c2d.fill();
      c2d.globalAlpha = Math.min(1, near * (0.9 + 0.7 * flash));
      c2d.drawImage(
        bells[wears][0],
        BELL_BOX.left * w,
        BELL_BOX.top * h,
        BELL_BOX.width * w,
        BELL_BOX.height * h,
      );
      c2d.lineWidth = thin;
      c2d.globalAlpha = Math.min(1, near * 0.3 * (1 + flash));
      c2d.stroke();

      // The far edge of the rim, seen through the bell.
      c2d.lineWidth = Math.max(1, thin * 0.8);
      c2d.globalAlpha = near * 0.16;
      c2d.beginPath();
      c2d.moveTo(-w, 0);
      c2d.ellipse(0, 0, w, d, 0, Math.PI, TAU);
      c2d.stroke();

      c2d.lineWidth = Math.max(1.2, r * 0.05);
      c2d.globalAlpha = Math.min(1, near * 0.62 * (1 + flash));
      c2d.beginPath();
      c2d.moveTo(w, 0);
      lip(w, d, drop);
      c2d.stroke();
      c2d.setTransform(1, 0, 0, 1, 0, 0);
    };

    /** The motes behind the bloom, or the ones in front of it. */
    const motes = (inFront: boolean, look: Look, strength: number): void => {
      c2d.fillStyle = look.mote;
      c2d.globalAlpha = inFront ? 0.55 : 0.35;
      c2d.beginPath();
      for (let m = 0; m < MOTES; m++) {
        if (mz[m] > 0.5 !== inFront || mz[m] > BOKEH_FROM) continue;
        const side = Math.max(1, unit * 0.0026 * (0.5 + mz[m]));
        c2d.rect(mx[m] * unit - side / 2, my[m] * unit - side / 2, side, side);
      }
      c2d.fill();
      if (strength <= 0) return;
      for (let m = 0; m < MOTES; m++) {
        if (mz[m] > 0.5 !== inFront || mz[m] > BOKEH_FROM || spark[m] < 0.02) continue;
        const twinkle = 0.75 + 0.25 * Math.sin(bloom.time * 9 + m * 1.7);
        const wide = unit * 0.011 * (0.5 + mz[m]) * (1 + spark[m]);
        c2d.globalAlpha = Math.min(1, spark[m] * strength * twinkle);
        c2d.drawImage(sparkLamp[0], mx[m] * unit - wide, my[m] * unit - wide, wide * 2, wide * 2);
      }
    };

    /** The nearest motes of all, so near that each is a soft disc of light. */
    const discs = (strength: number): void => {
      for (let m = 0; m < MOTES; m++) {
        if (mz[m] <= BOKEH_FROM) continue;
        const big = (mz[m] - BOKEH_FROM) / (1 - BOKEH_FROM);
        const wide = unit * (0.018 + 0.034 * big);
        // It leaves at one side and comes back at the other, so it dims on the way out.
        const edge = Math.min(mx[m], bloom.wide - mx[m], my[m], bloom.high - my[m]);
        const fade = clamp((edge + 0.03) / 0.1, 0, 1);
        c2d.globalAlpha = Math.min(1, fade * (0.03 + 0.035 * big + 0.1 * spark[m] * strength));
        c2d.drawImage(bokeh[0], mx[m] * unit - wide, my[m] * unit - wide, wide * 2, wide * 2);
      }
    };

    /** The water, with its slow lights: washes of colour, and the shafts from above. */
    const water = (look: Look): void => {
      const f2d = far[1];
      const t = bloom.time;
      const lift = 1 + 0.9 * mood;
      const acrossX = far[0].width / ctx.width;
      const acrossY = far[0].height / ctx.height;
      f2d.setTransform(1, 0, 0, 1, 0, 0);
      f2d.globalAlpha = 1;
      f2d.globalCompositeOperation = 'source-over';
      f2d.drawImage(back[0], 0, 0);
      f2d.globalCompositeOperation = 'lighter';
      // Drawn as if at the size of the window, and made small on the way.
      f2d.setTransform(acrossX, 0, 0, acrossY, 0, 0);
      const reach = Math.max(ctx.width, ctx.height) * 0.62;
      for (let k = 0; k < washes.length; k++) {
        const wide = reach * (1 + 0.12 * Math.sin(t * 0.05 + k));
        const atX = ctx.width * (0.5 + 0.4 * Math.sin(t * 0.043 + k * 2.1));
        const atY = ctx.height * (0.48 + 0.34 * Math.sin(t * 0.031 + k * 1.3 + 1));
        f2d.globalAlpha = Math.min(1, look.washes[k % look.washes.length][1] * lift);
        f2d.drawImage(washes[k][0], atX - wide, atY - wide, wide * 2, wide * 2);
      }
      if (look.shafts) {
        // As many to the width whatever the shape of the window.
        const count = clamp(Math.ceil((ctx.width / ctx.height) * 3.2), 3, 10);
        for (let k = 0; k < count; k++) {
          const atX = ctx.width * ((k + 0.7) / count + 0.05 * Math.sin(t * 0.05 + k * 1.7));
          const wide = ctx.height * (0.12 + 0.16 * ((k * 0.618) % 1));
          f2d.setTransform(acrossX, 0, 0, acrossY, 0, 0);
          f2d.translate(atX, -ctx.height * 0.08);
          f2d.rotate(0.3 + 0.05 * Math.sin(t * 0.11 + k * 2.3));
          f2d.globalAlpha = Math.min(
            1,
            look.shafts[1] * (0.55 + 0.45 * Math.sin(t * 0.17 + k * 1.9)) * lift,
          );
          f2d.drawImage(shaft[0], -wide / 2, 0, wide, ctx.height * 1.25);
        }
      }
      c2d.drawImage(far[0], 0, 0, ctx.width, ctx.height);
    };

    const render = (alpha: number): void => {
      const look = LOOKS[wanted()];
      if (painted !== wanted()) paint(wanted());
      const strength = params.num('glow');
      blend = alpha;
      c2d.setTransform(1, 0, 0, 1, 0, 0);
      c2d.globalAlpha = 1;
      c2d.globalCompositeOperation = 'source-over';
      water(look);

      // Everything in the water is light added to it.
      c2d.globalCompositeOperation = 'lighter';
      c2d.lineCap = 'round';
      c2d.lineJoin = 'round';
      motes(false, look, strength);
      for (let k = 0; k < MAX_JELLIES; k++) {
        const i = bloom.order[k];
        if (shown[i] > 0.004) jelly(i, look, strength);
      }
      motes(true, look, strength);
      discs(strength);

      // A touch spreads as a soft swell of light with a fine edge to it.
      c2d.strokeStyle = look.ring;
      for (let k = 0; k < RINGS; k++) {
        if (ringAge[k] < 0) continue;
        const far = ringAge[k] * TOUCH_SPEED;
        const fade = 1 - far / TOUCH_REACH;
        if (fade <= 0) continue;
        c2d.beginPath();
        c2d.arc(ringX[k] * unit, ringY[k] * unit, far * unit, 0, TAU);
        c2d.lineWidth = unit * 0.03;
        c2d.globalAlpha = fade * fade * 0.07;
        c2d.stroke();
        c2d.lineWidth = Math.max(1, unit * 0.004);
        c2d.globalAlpha = fade * fade * 0.3;
        c2d.stroke();
      }
      if (hand.light > 0.01) {
        const wide = unit * 0.12;
        c2d.globalAlpha = hand.light * 0.6;
        c2d.drawImage(sparkLamp[0], hand.x * unit - wide, hand.y * unit - wide, wide * 2, wide * 2);
        c2d.globalAlpha = hand.light * 0.12;
        c2d.drawImage(
          sparkLamp[0],
          hand.x * unit - wide * 4,
          hand.y * unit - wide * 4,
          wide * 8,
          wide * 8,
        );
      }

      // Over all of it, the dark of the corners and the grain.
      c2d.globalCompositeOperation = 'source-over';
      c2d.globalAlpha = 1;
      c2d.drawImage(front[0], 0, 0);

      // In the bottom left corner, clear of Save picture: a light that swells with
      // what is heard, so that a quiet room is told from a deaf toy, and a word.
      const cornerX = 26 * ctx.dpr;
      const cornerY = ctx.height - 26 * ctx.dpr;
      if (ear) {
        const wide = (ear.state === 'on' ? 7 + 15 * ear.level : 5) * ctx.dpr;
        c2d.globalCompositeOperation = 'lighter';
        c2d.globalAlpha = ear.state === 'on' ? 0.55 + 0.45 * ear.level : 0.3;
        c2d.drawImage(sparkLamp[0], cornerX - wide, cornerY - wide, wide * 2, wide * 2);
        c2d.globalCompositeOperation = 'source-over';
      }
      if (saidFor > 0) {
        c2d.globalAlpha = Math.min(1, saidFor) * 0.85;
        c2d.fillStyle = look.ring;
        c2d.font = sayFont;
        c2d.textAlign = 'left';
        c2d.textBaseline = 'middle';
        c2d.fillText(said, cornerX + 24 * ctx.dpr, cornerY);
      }
      c2d.globalAlpha = 1;
    };

    const instance: ToyInstance = {
      update,
      render,
      // The same bloom, wherever each had got to, in water of another shape.
      resize() {
        measure();
        bloom.reshape(ctx.width / unit, ctx.height / unit);
        paintWindow(LOOKS[wanted()]);
      },
      dispose() {
        ear?.stop();
        ear = null;
      },
    };
    return instance;
  },
});
