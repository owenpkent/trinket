import { TAU, audio, setVolume, clamp, damp, defineToy, lerp, type ToyInstance } from '@sdk';

const BACKGROUND = '#0a0b0e';
const ACCENT = '#9fc3e6';

const MAX_BALLS = 7;
/** The furthest a ball is allowed to swing from the vertical, in radians. */
const MAX_ANGLE = (75 * Math.PI) / 180;
/**
 * Where a ball is stopped dead, a little past that. A hand may hold one this
 * far out too, or catching a ball at the top of a hard throw would pull it back.
 */
const STOP_ANGLE = MAX_ANGLE + 0.1;
/** Physics substeps per tick. Collisions need the short step to stay clean. */
const SUBSTEPS = 8;

/**
 * Pendulum stiffness, g / L, in 1 / s^2. It does not depend on the string
 * length: a cradle that is drawn larger just swings through more pixels in the
 * same time. This gives a small-swing period of 0.9 s, and a full swing of
 * about a second, which is what a desk cradle does.
 */
const STIFFNESS = (TAU / 0.9) ** 2;
/** Bounce of one ball off the next. Below 1 so a long clack slowly runs down. */
const RESTITUTION = 0.985;
/** The Air setting from which hits lose that much. Below it they lose less, and at 0 nothing. */
const FULL_LOSS_AIR = 0.15;
/**
 * With no friction, a ball with less than this share of the row's energy is
 * only trembling from the hits that pass through it, and is calmed at this
 * rate per second. What it loses goes back into the swing.
 */
const STRAY_SHARE = 0.02;
const STRAY_RATE = 1;
/**
 * Approach speeds under this, as a fraction of the string length per second,
 * are resting contact rather than a hit: they get no bounce. Without it a ball
 * held against its neighbour chatters, because gravity re-closes the gap on
 * every substep.
 */
const REST_SPEED = 0.2;
/** Fastest a thrown ball may leave the hand, in radians per second. */
const MAX_FLICK = 13;
/** A wheel notch taps an end ball outward about this far (20 degrees). */
const TAP_SPEED = Math.sqrt(STIFFNESS) * ((20 * Math.PI) / 180);
/** Most wheel notches in one tick that still add to the strength of a tap. */
/** How fast the hand's speed is followed, per second, for a throw. */
const HAND_RATE = 25;
const MAX_NOTCHES = 3;
/** How far the opening lift raises the left ball, and "Lift two" raises two. */
const OPENING_LIFT = (40 * Math.PI) / 180;
const LIFT_TWO = (35 * Math.PI) / 180;
/** Seconds a contact glint takes to fade. */
const GLINT_TIME = 0.12;
/** Weakest impact, as a fraction of the string length per second, that glints. */
const GLINT_MIN = 0.12;

/**
 * Weakest impact, in the same units as GLINT_MIN, that makes a sound. It sits
 * above resting contact, so a ball held against its neighbour stays quiet.
 */
const CLACK_MIN = 0.1;
/** Impact that clacks at full volume: a ball dropped from about 40 degrees. */
const CLACK_FULL = 2.2;

type Finish = 'steel' | 'brass' | 'glass';

/**
 * How each finish rings when struck: a tick of noise at `click` Hz, then a few
 * inharmonic partials, as a solid ball has, ringing for about `decay` seconds.
 * Steel is bright and short, brass warmer and lower, glass a long high tink.
 */
const RING: Record<Finish, { click: number; partials: readonly number[]; decay: number }> = {
  steel: { click: 4200, partials: [3150, 5420, 8230], decay: 0.05 },
  brass: { click: 2800, partials: [2240, 3790, 5610], decay: 0.075 },
  glass: { click: 6000, partials: [4180, 6890, 10240], decay: 0.17 },
};

/** Gradient stops across a sphere, from the lit point out to the dark rim. */
const METAL: Record<Exclude<Finish, 'glass'>, { body: [number, string][]; floor: string }> = {
  steel: {
    body: [
      [0, '#f7fbff'],
      [0.16, '#d2deea'],
      [0.46, '#7f94aa'],
      [0.8, '#2a3644'],
      [1, '#0e141b'],
    ],
    floor: 'rgba(170, 205, 240, 0.6)',
  },
  brass: {
    body: [
      [0, '#fff6d8'],
      [0.16, '#f2d48f'],
      [0.46, '#b98a38'],
      [0.8, '#583a10'],
      [1, '#1c1203'],
    ],
    floor: 'rgba(255, 214, 140, 0.6)',
  },
};

export default defineToy({
  id: 'newtons-cradle',
  name: "Newton's Cradle",
  blurb: 'Pull a ball aside and let go. Pull two. Roll the wheel to tap the end ball.',
  author: 'OK Studio',
  tags: ['2d', 'tactile', 'momentum'],
  accent: ACCENT,
  surface: '2d',
  // Rolled away it taps the ball at the left end, and toward, the one at the right.
  mouse: { wheel: { label: 'Tap', up: '◀', down: '▶' } },
  tickRate: 60,
  panel: 'dials',
  controls: [
    { id: 'balls', type: 'range', label: 'Balls', min: 3, max: MAX_BALLS, step: 1, default: 5 },
    {
      id: 'air',
      type: 'range',
      label: 'Air',
      min: 0,
      max: 1,
      step: 0.05,
      default: 0.15,
      help: 'Friction on the swing. At 0 there is none, and it never stops; at 1 it settles in a few seconds.',
    },
    {
      id: 'finish',
      type: 'select',
      label: 'Finish',
      default: 'steel',
      options: [
        { value: 'steel', label: 'Steel' },
        { value: 'brass', label: 'Brass' },
        { value: 'glass', label: 'Glass' },
      ],
    },
    {
      id: 'volume',
      type: 'range',
      label: 'Volume',
      min: 0,
      max: 100,
      step: 5,
      default: 60,
      unit: '%',
      help: 'The clack. Slide it to zero for silence.',
    },
    { id: 'lift', type: 'action', label: 'Lift two' },
  ],

  setup(ctx) {
    const { c2d, pointer, params, rng } = ctx;

    const ballSprite = document.createElement('canvas');
    const shadowSprite = document.createElement('canvas');
    const glintSprite = document.createElement('canvas');
    const ballCtx = ballSprite.getContext('2d');
    const shadowCtx = shadowSprite.getContext('2d');
    const glintCtx = glintSprite.getContext('2d');
    if (!ballCtx || !shadowCtx || !glintCtx) {
      throw new Error("Newton's Cradle: could not create a 2D buffer.");
    }

    /* Layout, in device pixels. Recomputed on resize and when the count changes. */
    let count = 0;
    let radius = 1;
    let length = 1;
    let pivotY = 0;
    let floorY = 0;
    let centreX = 0;
    let barHalf = 1;
    let cell = 2;
    let finish = '';
    let barGradient: CanvasGradient = c2d.createLinearGradient(0, 0, 0, 1);
    let floorGlow: CanvasGradient = c2d.createRadialGradient(0, 0, 0, 0, 0, 1);
    floorGlow.addColorStop(0, 'rgba(159, 195, 230, 0.12)');
    floorGlow.addColorStop(1, 'rgba(159, 195, 230, 0)');

    /* Per-ball state. Sized once for the most balls there can be. */
    const th = new Float64Array(MAX_BALLS);
    /** The angles the solver had settled on one tick ago, for drawing between. */
    const prevTh = new Float64Array(MAX_BALLS);
    const w = new Float64Array(MAX_BALLS);
    const pivotX = new Float64Array(MAX_BALLS);
    /** Contact glints, one per neighbouring pair, from 1 down to 0. */
    const glints = new Float64Array(MAX_BALLS);
    /* Scratch for drawing, so render allocates nothing. */
    const drawX = new Float64Array(MAX_BALLS);
    const drawY = new Float64Array(MAX_BALLS);
    const drawSin = new Float64Array(MAX_BALLS);
    const drawCos = new Float64Array(MAX_BALLS);

    /** The bounce at the present Air setting. */
    let restitution = RESTITUTION;
    /** With no friction, the energy the swing has to keep. Below 0, not known yet. */
    let kept = -1;
    let held = -1;
    let heldFrom = 0;
    let heldTarget = 0;
    /** Where on the ball the hand took hold, from its centre. */
    let gripX = 0;
    let gripY = 0;
    /* The hand's speed since it took hold: the approach is not part of a throw. */
    let handVx = 0;
    let handVy = 0;

    /* Sound. Built on the first clack, since the page may not be allowed to play before. */
    let noise: AudioBuffer | null = null;
    let master: GainNode | null = null;
    /** The hardest impact this tick, and the substep it landed on. */
    let hit = 0;
    let hitStep = 0;
    let substep = 0;
    /**
     * Whether the user has set the balls going. The swing the toy opens with
     * is silent: a toy makes a sound only in answer to the hand.
     */
    let touched = false;
    /** The volume the output gain was last set to, 0 to 1. */
    let heard = 0;

    /**
     * One clack, for an impact of the given strength, `delay` seconds into the
     * tick. A tick of filtered noise is the strike; a few sine partials, each
     * dying faster than the one below it, are the ring of the ball. Web Audio
     * nodes are single use, so these are made per clack; the browser frees
     * them when they end.
     */
    const clack = (strength: number, delay: number): void => {
      const volume = params.num('volume') / 100;
      if (volume <= 0) return;
      const ac = audio();
      if (!ac) return;
      if (!noise || !master) {
        noise = ac.createBuffer(1, Math.round(ac.sampleRate * 0.25), ac.sampleRate);
        const data = noise.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = rng.range(-1, 1);
        master = ac.createGain();
        master.gain.value = volume * volume;
        master.connect(ac.destination);
        heard = volume;
      }

      const ring = RING[params.str('finish') as Finish] ?? RING.steel;
      const at = ac.currentTime + delay;
      // A swing that is running down fades faster than it slows, as a real one does.
      const level = Math.min(1, strength / CLACK_FULL) ** 1.4;

      const source = ac.createBufferSource();
      source.buffer = noise;
      const filter = ac.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = ring.click;
      filter.Q.value = 1.2;
      const strike = ac.createGain();
      strike.gain.setValueAtTime(0, at);
      strike.gain.linearRampToValueAtTime(0.7 * level, at + 0.0005);
      strike.gain.exponentialRampToValueAtTime(0.0001, at + 0.008);
      source.connect(filter).connect(strike).connect(master);
      source.start(at, rng.range(0, 0.2), 0.02);

      for (let k = 0; k < ring.partials.length; k++) {
        const tone = ac.createOscillator();
        tone.frequency.value = ring.partials[k] * rng.range(0.99, 1.01);
        const envelope = ac.createGain();
        const decay = ring.decay / (1 + 0.7 * k);
        envelope.gain.setValueAtTime(0, at);
        envelope.gain.linearRampToValueAtTime((0.32 * level) / (1 + k), at + 0.001);
        envelope.gain.exponentialRampToValueAtTime(0.0001, at + decay);
        tone.connect(envelope).connect(master);
        tone.start(at);
        tone.stop(at + decay + 0.01);
      }
    };

    /** Paint every sprite once, so a frame is nothing but blits. */
    const paint = (): void => {
      finish = params.str('finish');
      const r = radius;
      cell = Math.ceil(r * 2) + 6;

      // Assigning the width also clears the canvas.
      ballSprite.width = cell;
      ballSprite.height = cell;
      const a = ballCtx;
      a.setTransform(1, 0, 0, 1, cell / 2, cell / 2);
      const disc = (size: number): void => {
        a.beginPath();
        a.arc(0, 0, size, 0, TAU);
      };

      if (finish === 'glass') {
        // Clear glass is mostly what it reflects and bends: a pale body, a
        // bright rim where it turns edge-on, and light focused through it onto
        // the side away from the window.
        let fill = a.createRadialGradient(0, 0, 0, 0, 0, r);
        fill.addColorStop(0, 'rgba(159, 195, 230, 0.07)');
        fill.addColorStop(0.62, 'rgba(159, 195, 230, 0.14)');
        fill.addColorStop(0.9, 'rgba(214, 233, 250, 0.42)');
        fill.addColorStop(1, 'rgba(235, 246, 255, 0.72)');
        a.fillStyle = fill;
        disc(r);
        a.fill();
        fill = a.createRadialGradient(0.3 * r, 0.38 * r, 0, 0.3 * r, 0.38 * r, 0.6 * r);
        fill.addColorStop(0, 'rgba(235, 246, 255, 0.5)');
        fill.addColorStop(1, 'rgba(235, 246, 255, 0)');
        a.fillStyle = fill;
        disc(r);
        a.fill();
      } else {
        const metal = METAL[finish === 'brass' ? 'brass' : 'steel'];
        const fill = a.createRadialGradient(-0.3 * r, -0.36 * r, 0, -0.3 * r, -0.36 * r, 1.6 * r);
        for (const [at, colour] of metal.body) fill.addColorStop(at, colour);
        a.fillStyle = fill;
        disc(r);
        a.fill();

        a.save();
        disc(r);
        a.clip();
        // The room: a lighter sky easing into a darker floor. A sharp horizon
        // between them reads as a seam round the ball, so there is none.
        const room = a.createLinearGradient(0, -r, 0, r);
        room.addColorStop(0, 'rgba(255, 255, 255, 0.18)');
        room.addColorStop(0.4, 'rgba(255, 255, 255, 0)');
        room.addColorStop(0.75, 'rgba(0, 0, 0, 0.22)');
        room.addColorStop(1, 'rgba(0, 0, 0, 0.1)');
        a.fillStyle = room;
        a.fillRect(-r, -r, 2 * r, 2 * r);
        // The lit floor, as a curved band low on the sphere.
        a.lineCap = 'round';
        a.strokeStyle = metal.floor;
        a.globalAlpha = 0.35;
        a.lineWidth = r * 0.22;
        a.beginPath();
        a.ellipse(0, 0.5 * r, 0.8 * r, 0.34 * r, 0, 0.12 * Math.PI, 0.88 * Math.PI);
        a.stroke();
        a.globalAlpha = 0.8;
        a.lineWidth = r * 0.08;
        a.beginPath();
        a.ellipse(0, 0.5 * r, 0.78 * r, 0.34 * r, 0, 0.18 * Math.PI, 0.82 * Math.PI);
        a.stroke();
        a.globalAlpha = 1;
        a.restore();
      }

      // The rim goes dark where the sphere turns away.
      a.save();
      disc(r);
      a.clip();
      const rim = a.createRadialGradient(0, 0, r * 0.62, 0, 0, r);
      rim.addColorStop(0, 'rgba(4, 7, 11, 0)');
      rim.addColorStop(1, finish === 'glass' ? 'rgba(4, 7, 11, 0.38)' : 'rgba(4, 7, 11, 0.72)');
      a.fillStyle = rim;
      a.fillRect(-r, -r, 2 * r, 2 * r);
      a.restore();

      // The window: a four-pane reflection, squashed by the curve it sits on.
      a.save();
      a.translate(-0.36 * r, -0.4 * r);
      a.rotate(-0.55);
      a.scale(1, 0.62);
      const pane = (x: number, y: number): void => {
        a.beginPath();
        a.roundRect(x, y, 0.27 * r, 0.2 * r, r * 0.04);
        a.fill();
      };
      a.fillStyle = 'rgba(255, 255, 255, 0.9)';
      pane(-0.29 * r, -0.22 * r);
      pane(0.02 * r, -0.22 * r);
      pane(-0.29 * r, 0.02 * r);
      pane(0.02 * r, 0.02 * r);
      a.restore();

      a.fillStyle = 'rgba(255, 255, 255, 0.85)';
      a.beginPath();
      a.arc(-0.62 * r, -0.05 * r, r * 0.035, 0, TAU);
      a.fill();

      // A crisp edge, so the sprite does not fray against the background.
      a.lineWidth = Math.max(1, r * 0.03);
      a.strokeStyle = finish === 'glass' ? 'rgba(220, 238, 255, 0.55)' : 'rgba(6, 9, 13, 0.55)';
      disc(r - a.lineWidth / 2);
      a.stroke();

      // The shadow: one soft disc, squashed to an ellipse when drawn.
      const unit = 64;
      shadowSprite.width = unit;
      shadowSprite.height = unit;
      const s = shadowCtx.createRadialGradient(unit / 2, unit / 2, 0, unit / 2, unit / 2, unit / 2);
      s.addColorStop(0, 'rgba(0, 0, 0, 0.9)');
      s.addColorStop(0.5, 'rgba(0, 0, 0, 0.45)');
      s.addColorStop(1, 'rgba(0, 0, 0, 0)');
      shadowCtx.fillStyle = s;
      shadowCtx.fillRect(0, 0, unit, unit);

      // The glint where two balls meet: a hot core in a small soft halo.
      const g = Math.ceil(r * 1.6);
      glintSprite.width = g;
      glintSprite.height = g;
      const gc = glintCtx;
      gc.setTransform(1, 0, 0, 1, g / 2, g / 2);
      const halo = gc.createRadialGradient(0, 0, 0, 0, 0, g / 2);
      halo.addColorStop(0, 'rgba(255, 255, 255, 1)');
      halo.addColorStop(0.12, 'rgba(225, 242, 255, 0.85)');
      halo.addColorStop(0.35, 'rgba(159, 195, 230, 0.28)');
      halo.addColorStop(1, 'rgba(159, 195, 230, 0)');
      gc.fillStyle = halo;
      gc.beginPath();
      gc.arc(0, 0, g / 2, 0, TAU);
      gc.fill();
    };

    const barTop = (): number => pivotY - radius * 0.5;
    const barHeight = (): number => radius * 0.6;

    const layout = (): void => {
      count = Math.round(params.num('balls'));
      const width = ctx.width;
      const height = ctx.height;
      centreX = width / 2;
      // The row takes about 45 percent of the width, but never so large that
      // three balls become boulders.
      radius = Math.min((0.45 * width) / (2 * count), 0.085 * height);
      // The string is 42 percent of the height, shortened if a full swing of
      // the end ball would leave the canvas sideways.
      const sideways = (0.47 * width - count * radius) / Math.sin(MAX_ANGLE);
      length = Math.min(0.42 * height, sideways);
      // Clear of the shell's toolbar, which sits over the top of the canvas.
      pivotY = Math.max(0.15 * height, radius * 1.6);
      floorY = Math.min(0.92 * height, pivotY + length + radius + 0.09 * height);
      barHalf = (count + 1.7) * radius;
      for (let i = 0; i < count; i++) pivotX[i] = centreX + (i - (count - 1) / 2) * 2 * radius;

      const reach = Math.max(barHalf, (count + 1) * radius * 1.4);
      floorGlow = c2d.createRadialGradient(0, 0, 0, 0, 0, 1);
      floorGlow.addColorStop(0, 'rgba(159, 195, 230, 0.14)');
      floorGlow.addColorStop(0.55, 'rgba(159, 195, 230, 0.04)');
      floorGlow.addColorStop(1, 'rgba(159, 195, 230, 0)');
      floorReach = reach;

      // The crossbar's rail, lit along its top edge. It only changes with the
      // layout, so it is built here and not on every frame.
      barGradient = c2d.createLinearGradient(0, barTop(), 0, barTop() + barHeight());
      barGradient.addColorStop(0, '#8fa6bd');
      barGradient.addColorStop(0.18, '#c4d4e4');
      barGradient.addColorStop(0.3, '#6b7f94');
      barGradient.addColorStop(1, '#222c38');
      paint();
    };
    let floorReach = 1;

    /** Hang the row at rest, raise `raised` balls on the left, and let go. */
    const lift = (raised: number, angle: number): void => {
      held = -1;
      kept = -1;
      for (let i = 0; i < MAX_BALLS; i++) {
        th[i] = i < raised ? -angle : 0;
        prevTh[i] = th[i];
        w[i] = 0;
        glints[i] = 0;
      }
    };

    layout();
    lift(1, OPENING_LIFT);

    const stopLift = params.onAction('lift', () => {
      touched = true;
      lift(2, LIFT_TWO);
    });

    /** Where ball `i` sits, relative to its pivot, at angle `angle`. */
    const sx = (angle: number): number => length * Math.sin(angle);
    const sy = (angle: number): number => length * Math.cos(angle);

    /**
     * Settle every neighbouring pair that is closing on each other.
     *
     * Each ball is a pendulum, so it can only move along its own tangent, and
     * the impulse between two of them is shared out by how much of that tangent
     * lies along the line between the centres. Pairs are resolved one at a time
     * and the whole row is swept again until nothing is closing: that repeat is
     * what carries one ball's momentum through the middle of the row and out
     * of the far end, instead of smearing it across every ball.
     */
    const collide = (): void => {
      const gap = 2 * radius;
      const rest = REST_SPEED * length;
      const passes = 4 * count + 4;
      for (let pass = 0; pass < passes; pass++) {
        let closing = false;
        for (let i = 0; i < count - 1; i++) {
          const j = i + 1;
          const dx = gap + sx(th[j]) - sx(th[i]);
          const dy = sy(th[j]) - sy(th[i]);
          const dist = Math.hypot(dx, dy);
          if (dist > gap + 1e-6 || dist < 1e-9) continue;
          const nx = dx / dist;
          const ny = dy / dist;
          // Tangent of a ball's arc, y down: the derivative of (sin, cos).
          const ci = Math.cos(th[i]) * nx - Math.sin(th[i]) * ny;
          const cj = Math.cos(th[j]) * nx - Math.sin(th[j]) * ny;
          const freeI = held === i ? 0 : 1;
          const freeJ = held === j ? 0 : 1;
          const mass = freeI * ci * ci + freeJ * cj * cj;
          if (mass < 1e-4) continue;
          const approach = length * (w[j] * cj - w[i] * ci);
          if (approach > -1e-3) continue;
          // A hand pushing a ball carries it along; it does not bat it away.
          const bounce = -approach < rest || freeI + freeJ < 2 ? 0 : restitution;
          const impulse = (-(1 + bounce) * approach) / mass;
          w[i] -= (freeI * impulse * ci) / length;
          w[j] += (freeJ * impulse * cj) / length;
          closing = true;
          const strength = -approach / length / 2.2;
          // The shock runs through the whole row in one go, so the middle pairs
          // only flicker. The hit and the ball it launches get the full glint.
          const end = i === 0 || j === count - 1 ? 1 : 0.3;
          if (strength > GLINT_MIN) glints[i] = Math.max(glints[i], Math.min(1, strength) * end);
          if (strength > hit) {
            hit = strength;
            hitStep = substep;
          }
        }
        if (!closing) break;
      }
    };

    /** Push any balls still overlapping apart, never moving the one in the hand. */
    const separate = (): void => {
      const gap = 2 * radius;
      for (let pass = 0; pass < count; pass++) {
        let moved = false;
        for (let i = 0; i < count - 1; i++) {
          const j = i + 1;
          const dx = gap + sx(th[j]) - sx(th[i]);
          const dy = sy(th[j]) - sy(th[i]);
          const dist = Math.hypot(dx, dy);
          const overlap = gap - dist;
          if (overlap < 1e-6 || dist < 1e-9) continue;
          const nx = dx / dist;
          const ny = dy / dist;
          const ci = Math.cos(th[i]) * nx - Math.sin(th[i]) * ny;
          const cj = Math.cos(th[j]) * nx - Math.sin(th[j]) * ny;
          const freeI = held === i ? 0 : 1;
          const freeJ = held === j ? 0 : 1;
          const mass = freeI * ci * ci + freeJ * cj * cj;
          if (mass < 1e-4) continue;
          const share = (0.9 * overlap) / (mass * length);
          th[i] -= freeI * share * ci;
          th[j] += freeJ * share * cj;
          moved = true;
        }
        if (!moved) break;
      }
    };

    /**
     * Hold a swing with no friction at the energy it was given. Contacts found
     * a moment late, and balls pushed out of each other, add about 0.3 percent a
     * minute, and with nothing to take it away the swing would grow for hours.
     * The same small errors leave the middle balls trembling, which within
     * minutes would spread until every ball swung at once, so that is calmed.
     */
    const keepEnergy = (dt: number): void => {
      let moving = 0;
      let raised = 0;
      for (let i = 0; i < count; i++) {
        const own = 0.5 * w[i] * w[i] + STIFFNESS * (1 - Math.cos(th[i]));
        if (own < STRAY_SHARE * kept) w[i] = damp(w[i], 0, STRAY_RATE, dt);
        moving += 0.5 * w[i] * w[i];
        raised += STIFFNESS * (1 - Math.cos(th[i]));
      }
      if (kept < 0) {
        kept = moving + raised;
      } else if (moving > 0.25 * kept) {
        // Not near the top of a swing, where there is little speed to correct.
        const scale = clamp(Math.sqrt(Math.max(0, kept - raised) / moving), 0.99, 1.01);
        for (let i = 0; i < count; i++) w[i] *= scale;
      }
    };

    /** The ball under the pointer, or -1. */
    const pick = (x: number, y: number): number => {
      let best = -1;
      let bestDistance = (1.15 * radius) ** 2;
      for (let i = 0; i < count; i++) {
        const dx = x - (pivotX[i] + sx(th[i]));
        const dy = y - (pivotY + sy(th[i]));
        const d = dx * dx + dy * dy;
        if (d < bestDistance) {
          bestDistance = d;
          best = i;
        }
      }
      return best;
    };

    const update = (dt: number): void => {
      for (let i = 0; i < count; i++) prevTh[i] = th[i];
      // Every tick, not only when a clack starts: turning the slider down must
      // also quiet a glass strike that is still ringing.
      if (master) heard = setVolume(master, params.num('volume') / 100, heard);
      if (Math.round(params.num('balls')) !== count) {
        layout();
        lift(1, OPENING_LIFT);
      } else if (params.str('finish') !== finish) {
        paint();
      }

      const air = params.num('air');
      // At 0 nothing is lost at all, so what is lost in a hit goes with the air.
      const loss = clamp(air / FULL_LOSS_AIR, 0, 1);
      const drag = 0.02 * loss + 3.3 * air ** 1.5;
      restitution = lerp(1, RESTITUTION, loss);
      const step = dt / SUBSTEPS;

      for (let i = 0; i < count; i++) glints[i] = Math.max(0, glints[i] - dt / GLINT_TIME);

      /* Grab and release. */
      if (held < 0 && pointer.pressed) {
        // Where the press began, not where the pointer has got to by this tick.
        held = pick(pointer.pressX, pointer.pressY);
        if (held >= 0) {
          heldTarget = th[held];
          // The ball keeps this distance from the hand, so pressing it near its
          // edge does not snap its centre to the cursor.
          gripX = pointer.pressX - (pivotX[held] + sx(th[held]));
          gripY = pointer.pressY - (pivotY + sy(th[held]));
          touched = true;
          handVx = 0;
          handVy = 0;
        }
      }
      if (held >= 0) {
        const { stroke } = pointer;
        heldFrom = th[held];
        handVx = damp(handVx, (stroke.toX - stroke.fromX) / dt, HAND_RATE, dt);
        handVy = damp(handVy, (stroke.toY - stroke.fromY) / dt, HAND_RATE, dt);
        const dx = stroke.toX - gripX - pivotX[held];
        const dy = stroke.toY - gripY - pivotY;
        // Right under the pivot the angle is noise, so keep the last one.
        if (Math.hypot(dx, dy) > 0.15 * length) {
          heldTarget = clamp(Math.atan2(dx, dy), -STOP_ANGLE, STOP_ANGLE);
        }
        if (!pointer.primary) {
          // The hand's speed along the ball's arc, over the string, is how fast
          // the ball leaves: a throw gives a harder strike, a placement a drop.
          // The tick it lets go is part of the throw, often the fastest part.
          const along = handVx * Math.cos(th[held]) - handVy * Math.sin(th[held]);
          w[held] = clamp(along / length, -MAX_FLICK, MAX_FLICK);
          held = -1;
        }
      }

      /* The wheel taps an end ball outward. A fast burst or a late frame can
         deliver several notches in one tick, so they add up to a harder tap
         (up to three) rather than collapsing to one. MAX_ANGLE still caps the
         swing. */
      if (pointer.notches !== 0) {
        const left = pointer.notches < 0;
        const end = left ? 0 : count - 1;
        const taps = Math.min(Math.abs(pointer.notches), MAX_NOTCHES);
        kept = -1;
        if (held !== end) w[end] = (left ? -1 : 1) * TAP_SPEED * taps;
        touched = true;
      }

      hit = 0;
      for (let s = 0; s < SUBSTEPS; s++) {
        substep = s;
        for (let i = 0; i < count; i++) {
          if (i === held) {
            const next = lerp(heldFrom, heldTarget, (s + 1) / SUBSTEPS);
            w[i] = (next - th[i]) / step;
            th[i] = next;
            continue;
          }
          w[i] += (-STIFFNESS * Math.sin(th[i]) - drag * w[i]) * step;
          th[i] += w[i] * step;
          if (th[i] > STOP_ANGLE) {
            th[i] = STOP_ANGLE;
            if (w[i] > 0) w[i] = 0;
            kept = -1;
          } else if (th[i] < -STOP_ANGLE) {
            th[i] = -STOP_ANGLE;
            if (w[i] < 0) w[i] = 0;
            kept = -1;
          }
        }
        collide();
        separate();
      }
      if (loss > 0 || held >= 0) kept = -1;
      else keepEnergy(dt);
      // One clack a tick, for the hardest hit, timed to its substep. The
      // shock through the row is one sound, not one per pair it crosses.
      if (touched && hit > CLACK_MIN) clack(hit, hitStep * step);
    };

    const render = (alpha: number): void => {
      c2d.globalAlpha = 1;
      c2d.fillStyle = BACKGROUND;
      c2d.fillRect(0, 0, ctx.width, ctx.height);

      for (let i = 0; i < count; i++) {
        // Draw between the last two solved states, a tick behind. Extrapolating
        // by velocity would carry an incoming ball past the point of contact
        // before the next tick could hand its momentum on. The held ball
        // follows the hand, so it is drawn where it is.
        const a = i === held ? th[i] : lerp(prevTh[i], th[i], alpha);
        drawSin[i] = Math.sin(a);
        drawCos[i] = Math.cos(a);
        drawX[i] = pivotX[i] + length * drawSin[i];
        drawY[i] = pivotY + length * drawCos[i];
      }

      // The floor: a pool of cool light under the row, and a shadow per ball
      // that shrinks and fades as its ball climbs away from it.
      c2d.save();
      c2d.translate(centreX, floorY);
      c2d.scale(floorReach, floorReach * 0.16);
      c2d.fillStyle = floorGlow;
      c2d.beginPath();
      c2d.arc(0, 0, 1, 0, TAU);
      c2d.fill();
      c2d.restore();
      const lowest = 1 - Math.cos(MAX_ANGLE);
      for (let i = 0; i < count; i++) {
        const rise = clamp((1 - drawCos[i]) / lowest, 0, 1);
        const half = radius * lerp(1.25, 0.8, rise);
        const high = half * 0.3;
        c2d.globalAlpha = lerp(0.6, 0.12, rise);
        c2d.drawImage(shadowSprite, drawX[i] - half, floorY - high, half * 2, high * 2);
      }
      c2d.globalAlpha = 1;

      // The crossbar: a steel rail with a lit top edge.
      const line = Math.max(1, ctx.dpr);
      const top = barTop();
      const thick = barHeight();
      c2d.fillStyle = barGradient;
      c2d.beginPath();
      c2d.roundRect(centreX - barHalf, top, barHalf * 2, thick, thick * 0.4);
      c2d.fill();
      c2d.strokeStyle = 'rgba(235, 246, 255, 0.55)';
      c2d.lineWidth = line;
      c2d.beginPath();
      c2d.moveTo(centreX - barHalf + thick * 0.4, top + line);
      c2d.lineTo(centreX + barHalf - thick * 0.4, top + line);
      c2d.stroke();

      // Each ball hangs from two strings that meet at its top, a narrow V in
      // the three-quarter view. They leave the bar from either side of the
      // pivot and stop at the ball's surface along the line to its centre.
      const spread = radius * 0.46;
      const barY = top + thick * 0.75;
      c2d.strokeStyle = 'rgba(176, 196, 216, 0.75)';
      c2d.lineWidth = Math.max(1, radius * 0.04);
      c2d.beginPath();
      for (let i = 0; i < count; i++) {
        const tx = drawX[i] - radius * drawSin[i];
        const ty = drawY[i] - radius * drawCos[i];
        c2d.moveTo(pivotX[i] - spread, barY);
        c2d.lineTo(tx, ty);
        c2d.moveTo(pivotX[i] + spread, barY);
        c2d.lineTo(tx, ty);
      }
      c2d.stroke();

      for (let i = 0; i < count; i++) {
        c2d.drawImage(ballSprite, drawX[i] - cell / 2, drawY[i] - cell / 2);
      }

      c2d.globalCompositeOperation = 'lighter';
      for (let i = 0; i < count - 1; i++) {
        const f = glints[i];
        if (f <= 0.01) continue;
        const size = glintSprite.width * (0.55 + 0.45 * f);
        c2d.globalAlpha = f;
        c2d.drawImage(
          glintSprite,
          (drawX[i] + drawX[i + 1]) / 2 - size / 2,
          (drawY[i] + drawY[i + 1]) / 2 - size / 2,
          size,
          size,
        );
      }
      c2d.globalAlpha = 1;
      c2d.globalCompositeOperation = 'source-over';
    };

    const instance: ToyInstance = {
      update,
      render,
      resize: layout,
      dispose: () => {
        stopLift();
        // The context is shared, so leave it running; only unplug this toy.
        master?.disconnect();
      },
    };
    return instance;
  },
});
