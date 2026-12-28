import {
  TAU,
  clamp,
  damp,
  defineToy,
  hexToRgb,
  mixRgb,
  rgbToHex,
  smoothstep,
  wrap,
  type ToyInstance,
} from '@sdk';

/*
 * One trail between two mirrors. Everything seen is the same thin wedge, drawn
 * once and laid down again and again, every other time the other way round.
 *
 * The trail is a list of points, so how it fades is up to the toy. It is kept in
 * the frame of what is inside the tube, and the mirrors stand still: turning the
 * inside slides the trail along the mirrors, which is what makes a kaleidoscope
 * open and fold instead of only going round.
 *
 * Lines are solid ribbons with a dark edge, woven: a newer one goes over an older
 * one. Glowing lines were the first try, and they burn out to white where many
 * cross, which between mirrors is everywhere.
 */

const BACKGROUND = '#06070c';
const MIDDLE = '#141626';
const EDGE_COLOUR = '#05060a';

/** What the colours run through along a line, and back round to the first. */
const PALETTES: Readonly<Record<string, { label: string; stops: readonly string[] }>> = {
  glass: { label: 'Stained glass', stops: ['#e8364f', '#f7a531', '#1fae9a', '#2f62e0'] },
  ember: { label: 'Ember', stops: ['#ffd27a', '#ff7a2e', '#c4204a', '#6b1a5e', '#e0452f'] },
  reef: { label: 'Reef', stops: ['#19d3c5', '#1674d1', '#ff7f6b', '#ffd9a0'] },
  orchid: { label: 'Orchid', stops: ['#ff8fc7', '#a04de0', '#4a3fd0', '#f2c4ff'] },
  moss: { label: 'Moss', stops: ['#d8e27a', '#4fae5b', '#0f6f6a', '#e7a64a'] },
  frost: { label: 'Frost', stops: ['#f4fbff', '#8fc9f5', '#4a78c9', '#b9b4f0'] },
};
/** Colours along a palette, and steps from bright to gone. */
const TONES = 96;
const SHADES = 20;

/**
 * Lengths are for a pattern of this radius, in pixels, and grow and shrink with it.
 * So a resize changes nothing about what was drawn except its size.
 */
const DRAWN_FOR = 360;

/** The most points kept, how far apart they are, and how many fade out when there are too many. */
const MOST = 1125;
const SPACING = 8;
const CROWDED = 190;
/** How far the end of a line can turn away from a hand that rests, and still be gone on with. */
const ADRIFT = 16;
/** A line goes once through its palette in this many of the pattern's radius. */
const PALETTE_RUN = 5;

/** At this many lengths a second, a mark is half as wide and lasts half as long as it can. */
const HASTE = 900;
/** The least that haste leaves of a mark. */
const LEAST = 0.22;
/** The widest a line can be set to. */
const WIDEST = 24;
/** What holding the button does for a line. */
const HELD_WIDTH = 2;
const HELD_LIFE = 2.5;

/** How far the dark edge shows on both sides together, and the share of a ribbon that is light. */
const EDGE = 3.2;
const LIGHT = 0.4;
/** Points that are woven as one. In a long piece, neighbouring copies would run into each other. */
const PIECE = 3;
/** The widest a ribbon can be at the very middle, where all its copies meet. */
const MIDDLE_WIDTH = 3;

/** Seconds without a hand before the toy goes on by itself. */
const IDLE = 4;
/** Seconds of its own drawing that are there when it opens. */
const OPENING = 14;
/** Radians a second that the inside turns by itself at Turning 1. */
const TURN = 0.09;
/** How quickly a throw of the inside dies away, and the fastest one. */
const FRICTION = 1.4;
const MAX_SPIN = 9;
/** Decay rate of the hand's velocity estimate, per second, as in the pointer tracker. */
const HAND_RATE = 25;

/** The shell's bar, in CSS pixels: a low window keeps the middle clear of it. */
const BAR = 60;

/** The wedge's own margin, and how far its copies overlap so no seam shows, in pixels. */
const PAD = 4;
const OVERLAP = 0.8;

export default defineToy({
  id: 'kaleidoscope',
  name: 'Kaleidoscope',
  blurb: 'Move to draw between mirrors, hold for a bolder line. Right-drag turns what is inside.',
  author: 'OK Studio',
  tags: ['2d', 'calm', 'drawing'],
  accent: '#f58ac0',
  surface: '2d',
  panel: 'dials',
  mouse: { right: 'Turn', wheel: { label: 'Points' } },
  controls: [
    {
      id: 'points',
      type: 'range',
      label: 'Points',
      min: 3,
      max: 16,
      step: 1,
      default: 8,
      help: 'How many times the pattern repeats. The mouse wheel changes this too.',
    },
    {
      id: 'lasts',
      type: 'range',
      label: 'Lasts',
      min: 2,
      max: 30,
      step: 1,
      default: 12,
      unit: 's',
      help: 'How long a slow line stays. A quick one is gone sooner.',
    },
    { id: 'line', type: 'range', label: 'Line', min: 2, max: WIDEST, step: 1, default: 16 },
    {
      id: 'turning',
      type: 'range',
      label: 'Turning',
      min: 0,
      max: 5,
      step: 0.25,
      default: 1,
      unit: 'x',
      help: 'How fast the inside turns by itself.',
    },
    {
      id: 'palette',
      type: 'select',
      label: 'Colours',
      default: 'glass',
      options: Object.entries(PALETTES).map(([value, { label }]) => ({ value, label })),
    },
    {
      id: 'alone',
      type: 'toggle',
      label: 'Draw by itself',
      default: true,
      help: 'Go on drawing while nobody does.',
    },
  ],

  setup(ctx) {
    const { c2d, params, pointer, rng } = ctx;

    const layer = (): [HTMLCanvasElement, CanvasRenderingContext2D] => {
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d');
      if (!context) throw new Error('This browser would not give the toy another canvas.');
      return [canvas, context];
    };
    /** What is between the mirrors, and two small copies of the whole for the glow. */
    const [wedge, between] = layer();
    const [near, nearCtx] = layer();
    const [far, farCtx] = layer();

    /* The trail, oldest first, in a ring. Places are shares of the pattern's radius. */
    const px = new Float32Array(MOST);
    const py = new Float32Array(MOST);
    const born = new Float64Array(MOST);
    const life = new Float32Array(MOST);
    const wide = new Float32Array(MOST);
    const tone = new Float32Array(MOST);
    /** It is the first of its line. */
    const first = new Uint8Array(MOST);
    let oldest = 0;
    let count = 0;
    /** How many points have been and gone, so a piece keeps its points as they go. */
    let gone = 0;
    const slot = (n: number): number => (oldest + n) % MOST;
    const dropOldest = (): void => {
      oldest = slot(1);
      count--;
      gone++;
    };

    let now = 0;
    /** How far what is inside has been turned, and how fast a hand left it turning. */
    let turn = 0;
    let spin = 0;

    /* The pen. */
    let down = false;
    let heldPen = false;
    let penX = 0;
    let penY = 0;
    let haste = 0;
    let run = rng.next();

    /* The hand. */
    let still = IDLE;
    let wasInside = false;
    let turning = false;
    let handSpin = 0;
    /** The clock of the toy's own hand, which stops while another draws. */
    let wander = rng.range(0, 1000);

    /* The view. */
    let cx = 0;
    let cy = 0;
    let radius = 1;
    /** Canvas pixels to one length. */
    let unit = 1;
    let reach = 1;
    /** Further from the middle than this, not even the widest line shows. */
    let sight = 1;
    let builtFor = 0;
    let ground: CanvasGradient | string = BACKGROUND;

    let palette = '';
    let bodies: string[] = [];
    let lights: string[] = [];

    const mixColours = (): void => {
      palette = params.str('palette');
      const stops = PALETTES[palette].stops.map(hexToRgb);
      const dark = hexToRgb(BACKGROUND);
      bodies = [];
      lights = [];
      for (let i = 0; i < TONES; i++) {
        const at = (i / TONES) * stops.length;
        const k = Math.floor(at);
        const colour = mixRgb(stops[k], stops[(k + 1) % stops.length], smoothstep(0, 1, at - k));
        const light = mixRgb(colour, [1, 1, 1], 0.3);
        for (let j = 0; j < SHADES; j++) {
          const left = j / (SHADES - 1);
          bodies.push(rgbToHex(...mixRgb(dark, colour, 0.12 + 0.88 * left)));
          lights.push(rgbToHex(...mixRgb(colour, light, left)));
        }
      }
    };

    /** Put a point at a place on the canvas, as wide and as lasting as the pen is now. */
    const addPoint = (x: number, y: number, isFirst: boolean): void => {
      if (count === MOST) dropOldest();
      first[slot(count)] = isFirst ? 1 : 0;
      count++;
      setLast(x, y);
    };
    const setLast = (x: number, y: number): void => {
      const i = slot(count - 1);
      const cos = Math.cos(turn);
      const sin = Math.sin(turn);
      const ux = (x - cx) / radius;
      const uy = (y - cy) / radius;
      px[i] = cos * ux + sin * uy;
      py[i] = cos * uy - sin * ux;
      const calm = LEAST + (1 - LEAST) / (1 + (haste / (HASTE * unit)) ** 2);
      born[i] = now;
      life[i] = params.num('lasts') * calm * (heldPen ? HELD_LIFE : 1);
      wide[i] = calm * (heldPen ? HELD_WIDTH : 1);
      tone[i] = run;
    };

    /**
     * Whether the end of the line is still at the pen. While a hand rests the inside
     * turns on and takes the line along, and going on with it then would draw all the
     * way over to where it went. Or it has faded, and there is no end.
     */
    const endIsHere = (): boolean => {
      if (count < 2) return false;
      // A hand that moves in every tick draws the turning too: that is the line it means.
      if (still === 0) return true;
      const i = slot(count - 1);
      const cos = Math.cos(turn);
      const sin = Math.sin(turn);
      const x = cx + (cos * px[i] - sin * py[i]) * radius;
      const y = cy + (sin * px[i] + cos * py[i]) * radius;
      return Math.hypot(x - penX, y - penY) < ADRIFT * unit;
    };

    /** Draw from one place to another. The line goes on if the last one ended there. */
    const draw = (x0: number, y0: number, x1: number, y1: number, held: boolean, dt: number) => {
      const long = Math.hypot(x1 - x0, y1 - y0);
      down &&= held === heldPen && Math.hypot(x0 - penX, y0 - penY) < 0.5 * ctx.dpr && endIsHere();
      // A line starts as fast as the hand is, or each one would start with a blot.
      haste = down ? damp(haste, long / dt, 14, dt) : long / dt;
      heldPen = held;
      const steps = Math.max(1, Math.ceil(long / (SPACING * unit)));
      const stepX = (x1 - x0) / steps;
      const stepY = (y1 - y0) / steps;
      for (let i = 1; i <= steps; i++) {
        const x = x0 + stepX * i;
        const y = y0 + stepY * i;
        run += long / steps / radius / PALETTE_RUN;
        // A held line can go far out of the window. There it would only use up the ring.
        if (Math.hypot(x - cx, y - cy) > sight) {
          down = false;
          continue;
        }
        if (!down) {
          addPoint(x - stepX, y - stepY, true);
          addPoint(x - stepX, y - stepY, false);
          down = true;
        }
        // The last point goes along with the pen until it is far enough from the one before.
        const before = slot(count - 2);
        const last = slot(count - 1);
        const gap = Math.hypot(px[last] - px[before], py[last] - py[before]) * radius;
        if (gap >= SPACING * unit) addPoint(x, y, false);
        else setLast(x, y);
      }
      penX = x1;
      penY = y1;
    };

    /** The toy's own hand: loops that never quite repeat, slow enough to leave full lines. */
    const drawAlone = (dt: number): void => {
      const at = (t: number): [number, number] => {
        const r = radius * (0.5 + 0.27 * Math.sin(t * 0.61) + 0.17 * Math.sin(t * 1.13 + 2));
        const a = 0.31 * t + 0.95 * Math.sin(t * 0.47) + 0.35 * Math.sin(t * 1.37 + 1);
        return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
      };
      const from = at(wander);
      wander += dt;
      draw(...from, ...at(wander), false, dt);
    };

    const layout = (): void => {
      cx = ctx.width / 2;
      // In the middle of the window, unless that is so low that the bar would cover it.
      const bar = BAR * ctx.dpr * (1 - smoothstep(280, 560, ctx.height / ctx.dpr));
      cy = (ctx.height + bar) / 2;
      radius = Math.max(1, Math.min(cx, ctx.height - cy));
      unit = radius / DRAWN_FOR;
      reach = Math.ceil(Math.hypot(cx, cy)) + 1;
      sight = reach + (WIDEST * HELD_WIDTH + EDGE + SPACING) * unit;
      builtFor = 0;
      near.width = Math.max(1, Math.round(ctx.width / 4));
      near.height = Math.max(1, Math.round(ctx.height / 4));
      far.width = Math.max(1, Math.round(ctx.width / 16));
      far.height = Math.max(1, Math.round(ctx.height / 16));
      // The pen's place is on a canvas that is another size now.
      down = false;
    };

    const age = (dt: number): void => {
      now += dt;
      turn = wrap(turn + (spin + params.num('turning') * TURN) * dt, TAU);
      while (count > 0 && now - born[oldest] >= life[oldest]) dropOldest();
    };

    layout();
    mixColours();
    for (let i = 0; i < OPENING * 60; i++) {
      age(1 / 60);
      drawAlone(1 / 60);
    }

    const update = (dt: number): void => {
      const { stroke } = pointer;
      age(dt);
      if (pointer.notches !== 0) {
        params.set('points', clamp(params.num('points') - pointer.notches, 3, 16));
      }

      /* The right button turns the inside, about the middle. */
      const hold = stroke.active && stroke.secondary && !stroke.primary;
      if (hold) {
        const fx = stroke.fromX - cx;
        const fy = stroke.fromY - cy;
        const tx = stroke.toX - cx;
        const ty = stroke.toY - cy;
        // Near the middle a pixel is a large angle, so there it counts for less.
        const grip = Math.min(1, Math.hypot(tx, ty) / (0.2 * radius));
        const by = Math.atan2(fx * ty - fy * tx, fx * tx + fy * ty) * grip * grip;
        if (!turning) handSpin = 0;
        turning = true;
        turn = wrap(turn + by, TAU);
        handSpin = damp(handSpin, by / dt, HAND_RATE, dt);
        spin = 0;
      }
      if (turning && !pointer.secondary) {
        turning = false;
        spin = clamp(handSpin, -MAX_SPIN, MAX_SPIN);
      }
      if (!turning) spin = Math.abs(spin) < 1e-3 ? 0 : damp(spin, 0, FRICTION, dt);

      /* The pen. */
      // Coming in on another side than it left by is no movement over the toy.
      const hovers = pointer.inside && wasInside && !stroke.active && !pointer.down;
      wasInside = pointer.inside;
      if (stroke.active && stroke.primary) {
        draw(stroke.fromX, stroke.fromY, stroke.toX, stroke.toY, true, dt);
        still = 0;
      } else if (hold || turning) {
        down = false;
        still = 0;
      } else if (hovers && pointer.speed > 0) {
        draw(pointer.px, pointer.py, pointer.x, pointer.y, false, dt);
        still = 0;
      } else {
        still += dt;
        if (still < IDLE || !params.bool('alone')) {
          // A hand that only rests goes on with the same line, if that is still there.
          if (!pointer.inside || heldPen) down = false;
        } else {
          drawAlone(dt);
        }
      }
    };

    /* One bit of a line, in the wedge: from a, bending at b, to e. */
    let ax = 0;
    let ay = 0;
    let bx = 0;
    let by = 0;
    let ex = 0;
    let ey = 0;
    /** Add it to the path, turned over if side is -1 and then turned by an angle. */
    const addCopy = (angle: number, side: 1 | -1): void => {
      const c = Math.cos(angle);
      const s = Math.sin(angle);
      const o = s * side;
      const u = c * side;
      between.moveTo(c * ax - o * ay, s * ax + u * ay);
      between.quadraticCurveTo(c * bx - o * by, s * bx + u * by, c * ex - o * ey, s * ex + u * ey);
    };

    /** Points of the trail as they are in the wedge, which goes from angle 0 to `half`. */
    const drawPiece = (layer: 'edge' | 'ribbon' | 'light', start: number, end: number): void => {
      const g = between;
      const points = builtFor;
      const half = Math.PI / points;
      const line = params.num('line');
      const colours = layer === 'light' ? lights : bodies;
      const crowd = count - (MOST - CROWDED);
      if (layer === 'edge') g.strokeStyle = EDGE_COLOUR;
      // Round ends would put the edge across the piece that this one goes on from.
      g.lineCap = layer === 'edge' ? 'butt' : 'round';

      for (let n = start; n < end; n++) {
        const i = slot(n);
        // It dries from the edges in: a line gets thinner and thinner, and
        // darker only near the end, where it is a hair.
        let left = 1 - (now - born[i]) / life[i];
        // Those that have to make room go the same way, and not all at once.
        if (n < crowd) left = Math.min(left, n / crowd);
        if (left <= 0) continue;
        const x1 = px[i] * radius;
        const y1 = py[i] * radius;
        const away = Math.hypot(x1, y1);
        // By the middle the copies are close together, and full ribbons would fill it.
        const room = MIDDLE_WIDTH * unit + 0.8 * half * away;
        let width = Math.min(room, line * unit * wide[i]) * left ** 0.8;
        if (width < 0.15) continue;
        const before = n > 0 && first[i] === 0 ? slot(n - 1) : i;
        if (layer === 'light') width *= LIGHT;
        if (layer === 'edge') {
          // Where a line gets thinner, its edge would fray the end of the wider bit before it.
          width *= Math.max(1, wide[before] / wide[i]);
          width += EDGE * unit * Math.min(1, left * 3);
        }

        // From halfway to the point before, round this one, to halfway to the next.
        const next = n + 1 < count && first[slot(n + 1)] === 0 ? slot(n + 1) : i;
        const x0 = (x1 + px[before] * radius) / 2;
        const y0 = (y1 + py[before] * radius) / 2;
        const x2 = (x1 + px[next] * radius) / 2;
        const y2 = (y1 + py[next] * radius) / 2;

        // Turned with the inside, then folded into the wedge. The mirrors start at the top.
        const angle = wrap(Math.atan2(y1, x1) + turn + Math.PI / 2, TAU);
        const pair = Math.floor(angle / (2 * half));
        const over = angle - pair * 2 * half > half;
        const to = turn + Math.PI / 2 - (over ? pair + 1 : pair) * 2 * half;
        const side = over ? -1 : 1;
        const cos = Math.cos(to);
        const sin = Math.sin(to);
        ax = cos * x0 - sin * y0;
        ay = (sin * x0 + cos * y0) * side;
        bx = cos * x1 - sin * y1;
        by = (sin * x1 + cos * y1) * side;
        ex = cos * x2 - sin * y2;
        ey = (sin * x2 + cos * y2) * side;

        if (layer !== 'edge') {
          const shade = Math.round(smoothstep(0, 0.45, left) * (SHADES - 1));
          g.strokeStyle = colours[Math.floor(wrap(tone[i], 1) * TONES) * SHADES + shade];
        }
        g.lineWidth = width;
        g.beginPath();
        addCopy(0, 1);
        // The copies that show in the wedge: those no further outside it, as an
        // angle, than this bit sticks out. Mostly none, and by the middle all.
        const sticksOut = width / 2 + Math.hypot(ex - ax, ey - ay) / 2 + 1;
        const within = away > sticksOut ? Math.asin(sticksOut / away) : Math.PI;
        const at = Math.atan2(by, bx);
        if (at < within) addCopy(0, -1);
        for (let k = 1; k <= points / 2; k++) {
          const round = 2 * half * k;
          if (round - at - half >= within) break;
          addCopy(round, -1);
          if (round - half + at < within) addCopy(round, 1);
          if (round - at < within) addCopy(-round, 1);
          if (round + at < within) addCopy(-round, -1);
        }
        g.stroke();
      }
    };

    const render = (): void => {
      if (params.str('palette') !== palette) mixColours();
      const points = Math.round(params.num('points'));
      const half = Math.PI / points;

      /* What is between the mirrors. */
      const g = between;
      if (builtFor !== points) {
        builtFor = points;
        wedge.width = reach + 2 * PAD;
        wedge.height = Math.ceil(reach * Math.sin(half)) + 2 * PAD;
        const fade = g.createRadialGradient(0, 0, 0, 0, 0, reach);
        fade.addColorStop(0, MIDDLE);
        fade.addColorStop(0.75, BACKGROUND);
        ground = fade;
      }
      g.setTransform(1, 0, 0, 1, PAD, PAD);
      g.fillStyle = ground;
      g.fillRect(-PAD, -PAD, wedge.width, wedge.height);
      for (let from = -(gone % PIECE); from < count; from += PIECE) {
        const start = Math.max(0, from);
        const end = Math.min(count, from + PIECE);
        drawPiece('edge', start, end);
        drawPiece('ribbon', start, end);
        // The round end of the ribbon has covered some of the light before it.
        const covered = (params.num('line') * wide[slot(start)]) / 2;
        const back = first[slot(start)] === 1 ? 0 : 1 + Math.ceil(covered / SPACING);
        drawPiece('light', Math.max(0, start - back), end);
      }

      /* The mirrors: the same wedge all the way round, every other one turned over. */
      c2d.globalAlpha = 1;
      c2d.globalCompositeOperation = 'source-over';
      c2d.setTransform(1, 0, 0, 1, 0, 0);
      c2d.fillStyle = BACKGROUND;
      c2d.fillRect(0, 0, ctx.width, ctx.height);
      for (let k = 0; k < points * 2; k++) {
        const side = k % 2 === 0 ? 1 : -1;
        const a = Math.ceil(k / 2) * 2 * half - Math.PI / 2;
        const cos = Math.cos(a);
        const sin = Math.sin(a);
        c2d.save();
        c2d.setTransform(cos, sin, -sin * side, cos * side, cx, cy);
        c2d.beginPath();
        c2d.moveTo(-OVERLAP, -OVERLAP);
        c2d.lineTo(reach, -OVERLAP);
        c2d.lineTo(reach, reach * Math.tan(half) + OVERLAP);
        c2d.lineTo(-OVERLAP, OVERLAP);
        c2d.clip();
        c2d.drawImage(wedge, -PAD, -PAD);
        c2d.restore();
      }

      /* The glow: the picture over itself, small and then stretched, which blurs it. */
      nearCtx.drawImage(ctx.canvas, 0, 0, near.width, near.height);
      farCtx.drawImage(near, 0, 0, far.width, far.height);
      c2d.globalCompositeOperation = 'lighter';
      c2d.globalAlpha = 0.08;
      c2d.drawImage(near, 0, 0, ctx.width, ctx.height);
      c2d.globalAlpha = 0.12;
      c2d.drawImage(far, 0, 0, ctx.width, ctx.height);
      c2d.globalAlpha = 1;
      c2d.globalCompositeOperation = 'source-over';
    };

    const instance: ToyInstance = { update, render, resize: layout };
    return instance;
  },
});
