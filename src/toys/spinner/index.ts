import { TAU, clamp, damp, defineToy, lerp, smoothstep, wrap, type ToyInstance } from '@sdk';

const BACKGROUND = '#0a0b0e';

/* Spinner geometry, in units of the spinner's own radius. */
const HUB_RADIUS = 0.3;
const WEIGHT_REACH = 0.66;
const WEIGHT_RADIUS = 0.32;
/** Bearing ring and bore, as fractions of the weight they sit in. */
const BEARING = 0.6;
const BORE = 0.34;
const WEB_HALF_WIDTH = 0.2;
/** How far the lighter rim shows around the body. */
const RIM = 0.028;

/** Fastest the spinner will turn, in radians per second: about seven turns. */
const MAX_SPIN = 45;
/** The spin a fresh toy starts with, and the floor it idles at until touched. */
const OPENING_SPIN = 11;
const IDLE_SPIN = 1.3;
/** Decay rate of the hand velocity estimate, per second, as in the pointer tracker. */
const HAND_RATE = 25;
/** Exposure time used for the motion blur, in seconds. */
const SHUTTER = 1 / 60;
const MAX_GHOSTS = 18;
/**
 * Angle between neighbouring exposures of the blur, in radians. It has to stay
 * under the width of a bearing ring or the smear breaks up into separate rings.
 */
const GHOST_SPACING = 0.02;

/** Hue of the dial's first tick, chosen to match the toy's accent. */
const BASE_HUE = 164;
/** How strongly a dragged dial clings to each detent, 0 (smooth) to 1. */
const DETENT_GRIP = 0.82;
const MAX_DETENTS = 48;

const NONE = 0;
const SPINNER = 1;
const DIAL = 2;

/**
 * Weights shrink once there are enough arms for neighbours to touch. Without
 * the gap, six weights close off a pocket against the hub that fills with rim.
 */
function weightRadius(arms: number): number {
  return Math.min(WEIGHT_RADIUS, 0.86 * WEIGHT_REACH * Math.sin(Math.PI / arms));
}

/**
 * The union of the hub, the weights and the webs joining them, as one path.
 *
 * It has to be a single path: filled in one call it is one shape, so a
 * translucent copy has an even alpha and the motion blur shows no seams where
 * the parts overlap. Every subpath winds the same way for the same reason.
 * `grow` inflates each part, which gives a true outline of the whole shape.
 */
function buildBody(arms: number, grow: number): Path2D {
  const path = new Path2D();
  path.arc(0, 0, HUB_RADIUS + grow, 0, TAU);
  const half = WEB_HALF_WIDTH + grow;
  const weight = weightRadius(arms) + grow;
  for (let i = 0; i < arms; i++) {
    const angle = (i / arms) * TAU;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const wx = cos * WEIGHT_REACH;
    const wy = sin * WEIGHT_REACH;
    const nx = -sin * half;
    const ny = cos * half;
    path.moveTo(-nx, -ny);
    path.lineTo(wx - nx, wy - ny);
    path.lineTo(wx + nx, wy + ny);
    path.lineTo(nx, ny);
    path.closePath();
    path.moveTo(wx + weight, wy);
    path.arc(wx, wy, weight, 0, TAU);
  }
  return path;
}

/** One circle at the centre of every weight, `scale` times the weight's size. */
function buildWeightCircles(arms: number, scale: number): Path2D {
  const path = new Path2D();
  const radius = weightRadius(arms) * scale;
  for (let i = 0; i < arms; i++) {
    const angle = (i / arms) * TAU;
    const wx = Math.cos(angle) * WEIGHT_REACH;
    const wy = Math.sin(angle) * WEIGHT_REACH;
    path.moveTo(wx + radius, wy);
    path.arc(wx, wy, radius, 0, TAU);
  }
  return path;
}

export default defineToy({
  id: 'spinner',
  name: 'Spinner',
  blurb: 'Flick it and let go, or just brush across it. Roll the wheel to click the dial round.',
  author: 'OK Studio',
  tags: ['2d', 'tactile', 'momentum'],
  accent: '#52e0b6',
  surface: '2d',
  mouse: { wheel: { label: 'Dial', up: '↺', down: '↻' } },
  tickRate: 60,
  panel: 'dials',
  controls: [
    { id: 'arms', type: 'range', label: 'Arms', min: 2, max: 6, step: 1, default: 3 },
    {
      id: 'friction',
      type: 'range',
      label: 'Friction',
      min: 0,
      max: 1,
      step: 0.05,
      default: 0.25,
    },
    {
      id: 'detents',
      type: 'range',
      label: 'Detents',
      min: 8,
      max: MAX_DETENTS,
      step: 4,
      default: 24,
      help: 'How many clicks make one full turn of the dial.',
    },
    {
      id: 'brush',
      type: 'toggle',
      label: 'Brush to spin',
      default: true,
      help: 'Moving the cursor across the spinner nudges it, with no click needed.',
    },
    { id: 'spin', type: 'action', label: 'Give it a spin' },
  ],

  setup(ctx) {
    const { c2d, pointer, params } = ctx;

    /* Layout, in device pixels. Recomputed on resize. */
    let cx = 0;
    let cy = 0;
    let spinRadius = 1;
    let dialRadius = 1;
    let band = 1;
    /** Presses nearer the centre than this take the spinner, the rest the dial. */
    let split = 1;

    const layout = (): void => {
      const size = Math.min(ctx.width, ctx.height);
      cx = ctx.width / 2;
      cy = ctx.height / 2;
      // Smaller than the canvas allows, on purpose: the index sits above the
      // ring and has to stay clear of the edge of the window.
      spinRadius = size * 0.255;
      dialRadius = size * 0.34;
      band = size * 0.047;
      split = (spinRadius + dialRadius - band / 2) / 2;
    };
    layout();

    /* Spinner state. */
    let angle = 0;
    let omega = OPENING_SPIN;
    let touched = false;
    let grab = NONE;
    let hover = NONE;
    let press = 0;
    let tick = 1 / 60;
    /** The hand's own smoothed velocity, restarted at zero on every press. */
    let handVx = 0;
    let handVy = 0;

    /* Dial state. `detent` is unbounded: the ring just keeps turning. */
    let detent = 0;
    let detentCount = 0;
    let step = TAU;
    let dragTurn = 0;
    let dialTarget = 0;
    let dialAngle = 0;
    let dialVelocity = 0;
    let pawlAngle = 0;
    let pawlVelocity = 0;
    let flash = 0;

    /* Shapes and colours, rebuilt only when the thing they depend on changes. */
    let arms = 0;
    let body = new Path2D();
    let rim = new Path2D();
    let bearings = new Path2D();
    let bores = new Path2D();
    const tickColors: string[] = new Array<string>(MAX_DETENTS).fill('#ffffff');
    let accent = '#ffffff';

    // Gradients are resolved in the space they are drawn in, and the spinner is
    // drawn in its own unit space, so these never need rebuilding.
    const bodyFill = c2d.createRadialGradient(0, 0, 0, 0, 0, 1);
    bodyFill.addColorStop(0, '#3a4250');
    bodyFill.addColorStop(1, '#1b1f27');
    const capFill = c2d.createRadialGradient(-0.05, -0.06, 0, 0, 0, 0.2);
    capFill.addColorStop(0, '#596376');
    capFill.addColorStop(1, '#232832');
    /** The glow the weights smear into at speed. Follows the accent. */
    let halo: CanvasGradient = bodyFill;

    const syncArms = (): void => {
      const wanted = Math.round(params.num('arms'));
      if (wanted === arms) return;
      arms = wanted;
      body = buildBody(arms, 0);
      rim = buildBody(arms, RIM);
      bearings = buildWeightCircles(arms, BEARING);
      bores = buildWeightCircles(arms, BORE);
    };

    const selectedTick = (): number => wrap(-detent, detentCount);

    const syncAccent = (): void => {
      const hue = wrap(BASE_HUE + (selectedTick() / detentCount) * 360, 360);
      accent = `hsl(${hue.toFixed(1)} 78% 62%)`;
      // Brightest on the circle the weights travel, gone by the hub and the tips.
      halo = c2d.createRadialGradient(0, 0, HUB_RADIUS, 0, 0, 2 * WEIGHT_REACH - HUB_RADIUS);
      halo.addColorStop(0, `hsl(${hue.toFixed(1)} 72% 50% / 0)`);
      halo.addColorStop(0.5, `hsl(${hue.toFixed(1)} 72% 50% / 0.5)`);
      halo.addColorStop(1, `hsl(${hue.toFixed(1)} 72% 50% / 0)`);
    };

    const syncDetents = (): void => {
      const wanted = Math.round(params.num('detents'));
      if (wanted === detentCount) return;
      detentCount = wanted;
      step = TAU / detentCount;
      // The ring is a colour wheel: whichever tick sits under the index is the
      // colour the spinner takes, so the dial explains itself without a label.
      for (let i = 0; i < detentCount; i++) {
        const hue = wrap(BASE_HUE + (i / detentCount) * 360, 360);
        tickColors[i] = `hsl(${hue.toFixed(1)} 78% 62%)`;
      }
      dialTarget = detent * step;
      dialAngle = dialTarget;
      dialVelocity = 0;
      syncAccent();
    };

    syncArms();
    syncDetents();

    /** The dial landed in a new detent, travelling in `direction` (1 or -1). */
    const click = (direction: number): void => {
      // The index is a sprung pawl: each tick that passes knocks it aside.
      pawlVelocity -= direction * 16;
      flash = 1;
      syncAccent();
    };

    const stopSpin = params.onAction('spin', () => {
      touched = true;
      omega = clamp(omega + (omega < 0 ? -18 : 18), -MAX_SPIN, MAX_SPIN);
    });

    const update = (dt: number): void => {
      tick = dt;
      syncArms();
      syncDetents();

      // A hand that has hold of something is where its stroke ends, and moves as
      // its stroke does, up to and including the tick it lets go. A free hand is
      // the cursor.
      const { stroke } = pointer;
      const holding = pointer.pressed || grab !== NONE;
      const rx = (holding ? stroke.toX : pointer.x) - cx;
      const ry = (holding ? stroke.toY : pointer.y) - cy;
      const distance = Math.hypot(rx, ry);
      // Turning is movement across the lever arm, divided by its length. Close
      // to the centre the arm goes to zero and a pixel of jitter would become a
      // full turn, so the arm is never treated as shorter than this.
      const lever = Math.max(distance * distance, (spinRadius * 0.35) ** 2);
      const zone = distance < split ? SPINNER : DIAL;

      if (pointer.inside) touched = true;
      hover = pointer.inside ? zone : NONE;

      if (pointer.pressed) {
        // Pick what was grabbed where the button went down: the hand may have
        // moved on before this tick, and brushed across the split on the way.
        grab = Math.hypot(pointer.pressX - cx, pointer.pressY - cy) < split ? SPINNER : DIAL;
        dragTurn = detent * step;
        // Throws are measured from the grab. The tracker's own velocity still
        // holds the approach, and a hand that catches the spinner and lets go
        // without moving must not throw it.
        handVx = 0;
        handVy = 0;
      }
      const moveX = holding ? stroke.toX - stroke.fromX : pointer.dx;
      const moveY = holding ? stroke.toY - stroke.fromY : pointer.dy;
      handVx = damp(handVx, moveX / dt, HAND_RATE, dt);
      handVy = damp(handVy, moveY / dt, HAND_RATE, dt);
      if (stroke.active && !holding) {
        // The other button drags nothing, and is not a free hand either.
        handVx = 0;
        handVy = 0;
      }

      /* The dial. */
      if (pointer.notches !== 0) {
        detent += pointer.notches;
        dragTurn = detent * step;
        click(Math.sign(pointer.notches));
      }
      if (grab === DIAL) {
        dragTurn += (rx * moveY - ry * moveX) / lever;
        const turns = dragTurn / step;
        const nearest = Math.round(turns);
        if (nearest !== detent) {
          // The accent follows the selected tick, so the detent has to move
          // before the click rebuilds it.
          const direction = Math.sign(nearest - detent);
          detent = nearest;
          click(direction);
        }
        // Cogging: the ring lags the hand near a detent and jumps between
        // them, which is what makes a drag feel like a row of clicks.
        const offset = turns - nearest;
        dialTarget = (nearest + offset - (DETENT_GRIP * Math.sin(TAU * offset)) / TAU) * step;
        if (!pointer.primary) grab = NONE;
      }
      if (grab !== DIAL) dialTarget = detent * step;

      // Slightly underdamped, so the ring overshoots a detent and settles back.
      dialVelocity += ((dialTarget - dialAngle) * 760 - dialVelocity * 30) * dt;
      dialAngle += dialVelocity * dt;
      pawlVelocity += (-pawlAngle * 1500 - pawlVelocity * 26) * dt;
      pawlAngle = clamp(pawlAngle + pawlVelocity * dt, -0.7, 0.7);
      flash = damp(flash, 0, 9, dt);

      /* The spinner. */
      const cursorSpin = clamp((rx * handVy - ry * handVx) / lever, -MAX_SPIN, MAX_SPIN);
      if (grab === SPINNER) {
        // Held: it turns with the hand, and carries the hand's speed so that
        // letting go is a throw. A hand that has stopped has caught it.
        angle += (rx * moveY - ry * moveX) / lever;
        omega = cursorSpin;
        if (!pointer.primary) grab = NONE;
      } else {
        const moving = Math.hypot(handVx, handVy);
        if (
          params.bool('brush') &&
          !holding &&
          pointer.inside &&
          !pointer.down &&
          !stroke.active &&
          distance < spinRadius * 1.04
        ) {
          // A brush only drags the spinner toward the cursor's own speed, and
          // only while the cursor moves. A resting cursor must not brake it,
          // or a flick would die under the hand that threw it.
          const contact = clamp(moving / (spinRadius * 6), 0, 1);
          omega = damp(omega, cursorSpin, 5 * contact, dt);
        }

        const friction = params.num('friction');
        omega = damp(omega, 0, lerp(0.04, 1.4, friction * friction), dt);
        // Pure exponential decay never reaches zero. A little dry friction
        // lets the spinner actually come to rest.
        const dry = lerp(0.06, 1.6, friction) * dt;
        omega = Math.abs(omega) <= dry ? 0 : omega - Math.sign(omega) * dry;
        if (!touched && Math.abs(omega) < IDLE_SPIN) omega = IDLE_SPIN;

        angle += omega * dt;
      }
      if (holding && !pointer.primary) {
        // Let go: the drag's speed is in the throw now, and is not a brush.
        handVx = 0;
        handVy = 0;
      }
      // Keep the angle small so a long session does not erode its precision.
      angle = wrap(angle, TAU);
      press = damp(press, grab === SPINNER ? 1 : 0, 26, dt);
    };

    const drawDial = (alpha: number): void => {
      const turn = dialAngle + dialVelocity * alpha * tick;
      const line = Math.max(1, ctx.dpr);
      const lit = grab === DIAL || (grab === NONE && hover === DIAL);

      c2d.beginPath();
      c2d.arc(cx, cy, dialRadius, 0, TAU);
      c2d.lineWidth = band;
      c2d.strokeStyle = lit ? '#1c2029' : '#14171d';
      c2d.stroke();

      c2d.lineWidth = line;
      c2d.strokeStyle = lit ? '#3a4250' : '#272c36';
      c2d.beginPath();
      c2d.arc(cx, cy, dialRadius - band / 2, 0, TAU);
      c2d.stroke();
      c2d.beginPath();
      c2d.arc(cx, cy, dialRadius + band / 2, 0, TAU);
      c2d.stroke();
      if (flash > 0.01) {
        c2d.globalAlpha = flash * 0.75;
        c2d.lineWidth = line * 2;
        c2d.strokeStyle = accent;
        c2d.stroke();
        c2d.globalAlpha = 1;
      }

      const selected = selectedTick();
      c2d.lineCap = 'round';
      for (let i = 0; i < detentCount; i++) {
        const isSelected = i === selected;
        const direction = turn + i * step - Math.PI / 2;
        const cos = Math.cos(direction);
        const sin = Math.sin(direction);
        const reach = band * (isSelected ? 0.34 : 0.2);
        c2d.globalAlpha = isSelected ? 1 : 0.55;
        c2d.lineWidth = line * (isSelected ? 3.5 : 2);
        c2d.strokeStyle = tickColors[i];
        c2d.beginPath();
        c2d.moveTo(cx + cos * (dialRadius - reach), cy + sin * (dialRadius - reach));
        c2d.lineTo(cx + cos * (dialRadius + reach), cy + sin * (dialRadius + reach));
        c2d.stroke();
      }
      c2d.globalAlpha = 1;
      c2d.lineCap = 'butt';

      // The index: fixed at the top, hinged at its base, pointing at the ring.
      const length = band * 0.62;
      c2d.save();
      c2d.translate(cx, cy - dialRadius - band / 2 - length - line * 2);
      c2d.rotate(pawlAngle);
      c2d.beginPath();
      c2d.moveTo(-length * 0.42, 0);
      c2d.lineTo(length * 0.42, 0);
      c2d.lineTo(0, length);
      c2d.closePath();
      c2d.fillStyle = accent;
      c2d.fill();
      c2d.restore();
    };

    /** One exposure of the spinner at `turn`, in its own unit space. */
    const drawCopy = (turn: number, opacity: number, crisp: boolean): void => {
      c2d.save();
      c2d.rotate(turn);
      c2d.globalAlpha = opacity;
      if (crisp) {
        c2d.fillStyle = '#566074';
        c2d.fill(rim);
      }
      c2d.fillStyle = bodyFill;
      c2d.fill(body);
      c2d.strokeStyle = accent;
      c2d.lineWidth = 0.12;
      c2d.globalAlpha = opacity * 0.16;
      c2d.stroke(bearings);
      c2d.lineWidth = 0.045;
      c2d.globalAlpha = opacity;
      c2d.stroke(bearings);
      if (crisp) {
        c2d.fillStyle = '#12151a';
        c2d.fill(bores);
      }
      c2d.restore();
    };

    const drawSpinner = (alpha: number): void => {
      const turn = angle + (grab === SPINNER ? 0 : omega * alpha * tick);
      const sweep = omega * SHUTTER;
      const ghosts = Math.min(MAX_GHOSTS, Math.floor(Math.abs(sweep) / GHOST_SPACING));
      const blur = ghosts / MAX_GHOSTS;

      c2d.save();
      c2d.translate(cx, cy);
      c2d.scale(spinRadius, spinRadius);

      if (blur > 0) {
        // At speed the weights smear into a ring of light, as a real one does.
        c2d.globalAlpha = blur;
        c2d.fillStyle = halo;
        c2d.beginPath();
        c2d.arc(0, 0, 2 * WEIGHT_REACH - HUB_RADIUS, 0, TAU);
        c2d.fill();
      }

      if (ghosts >= 2) {
        // Oldest first, so the newest exposure sits on top and reads sharpest.
        for (let k = ghosts; k >= 0; k--) {
          const age = k / ghosts;
          drawCopy(turn - sweep * age, lerp(1.9, 0.7, age) / (ghosts + 1), false);
        }
      }
      // The sharp copy fades out as the smear takes over. Switching between
      // the two at a threshold would show as a pop every time it slowed down.
      const sharp = 1 - smoothstep(0.04, 0.16, Math.abs(sweep));
      if (sharp > 0.01) drawCopy(turn, sharp, true);

      // The hub does not blur, because it looks the same at every angle. It
      // sinks a little while held, which is the only sign of a grip there is.
      const lit = grab === SPINNER || (grab === NONE && hover === SPINNER);
      const cap = 0.2 * (1 - 0.1 * press);
      c2d.globalAlpha = 1;
      c2d.fillStyle = '#1b1f27';
      c2d.beginPath();
      c2d.arc(0, 0, HUB_RADIUS - 0.03, 0, TAU);
      c2d.fill();
      c2d.fillStyle = capFill;
      c2d.beginPath();
      c2d.arc(0, 0, cap, 0, TAU);
      c2d.fill();
      c2d.lineWidth = 0.022;
      c2d.strokeStyle = lit ? accent : '#566074';
      c2d.stroke();
      c2d.restore();
    };

    const render = (alpha: number): void => {
      c2d.globalAlpha = 1;
      c2d.fillStyle = BACKGROUND;
      c2d.fillRect(0, 0, ctx.width, ctx.height);
      drawDial(alpha);
      drawSpinner(alpha);
    };

    const instance: ToyInstance = {
      update,
      render,
      resize: layout,
      dispose: stopSpin,
    };
    return instance;
  },
});
