import {
  clamp,
  createFullscreenShader,
  createRenderPair,
  createRenderTarget,
  damp,
  defineToy,
  fitCanvas,
  hexToRgb,
  knobClick,
  TAU,
  TOP_BAR,
  wrap,
  type Fit,
  type FullscreenShader,
  type RenderTarget,
} from '@sdk';
import { createCleaner } from './cleaner';
import { CHAIN, LAY, RAKE, createDragTools } from './drag';
import * as passes from './passes';
import { createSpray } from './spray';
import { createTorch } from './torch';
import { createWiper } from './wiper';
import surface from './plate.frag?raw';

// Only the pigment needs the detail of the thin filaments. A coarser
// velocity grid lets the pressure solve reach across a brush in a few passes.
const FILM = 1024;
const FLOW = 144;
const PHOTO = 1600;
const MAX_RPM = 48;
// The fluid model uses multiples of 18 rpm. The controls use signed rpm.
const BASE_RPM = 18;
// The plate is a flywheel. With nothing pushing, its bearing takes this share
// of the speed each second, and a steady rub on top that brings it to rest
// and not to a crawl: from full speed it turns for about twenty seconds.
const COAST = 0.15;
const RUB = 0.4 / BASE_RPM;
// One notch of the wheel at the rim.
const SHOVE = 6 / BASE_RPM;
const POUR = 1;
const STIR = 2;
const WIPE = 3;
const TILT = 4;
const TWIRL = 5;
const TORCH = 6;
const INKS = [
  '#ff516b',
  '#ff943e',
  '#ffdc63',
  '#75e8a0',
  '#1fd4d1',
  '#3683ff',
  '#b283ff',
  '#fff7e3',
];

const PALETTE = new Float32Array(INKS.flatMap(hexToRgb));

export default defineToy({
  id: 'spin-art',
  name: 'Spin Art',
  blurb: 'Pour wet ink on a spinning plate.',
  panel: 'bar',
  author: 'OK Studio',
  tags: ['webgl', 'drawing'],
  accent: '#35c4d7',
  shelfShape: 'round',
  surface: 'webgl',
  controls: [
    {
      id: 'speed',
      type: 'range',
      label: 'Speed',
      min: -MAX_RPM,
      max: MAX_RPM,
      step: 1,
      default: 0,
      unit: ' rpm',
      springs: true,
      help: 'A sprung lever. Push it to drive the plate and let go to let it run down. Left of centre turns it the other way. Roll the wheel over the rim for a shove, or grab the rim to brake. The cyan arc shows actual speed.',
    },
    {
      id: 'tool',
      type: 'select',
      dropdown: true,
      label: 'Tool',
      default: 'pour',
      help: 'Lay chain coats the beads in ink. Draw a curve, release, then pull a cyan end and let go. Drag middle beads to reshape. Tap Sponge to print or drag to smear. Sweep Torch over paint to open cells. Right-drag to clean.',
      options: [
        { value: 'pour', label: 'Pour' },
        { value: 'ribbon', label: 'Ribbon' },
        { value: 'stir', label: 'Stir' },
        { value: 'chain', label: 'Loose chain' },
        { value: 'lay', label: 'Lay chain' },
        { value: 'rake', label: 'Rake' },
        { value: 'twirl', label: 'Twirl' },
        { value: 'tilt', label: 'Tilt' },
        { value: 'wipe', label: 'Squeegee' },
        { value: 'sponge', label: 'Sponge' },
        { value: 'torch', label: 'Torch' },
      ],
    },
    {
      id: 'ink',
      type: 'color',
      label: 'Ink',
      default: INKS[0],
      help: 'Main ink and first Ribbon colour. Click a swatch or use the wheel.',
    },
    {
      id: 'ribbonInk',
      type: 'color',
      label: 'Ribbon ink 2',
      default: INKS[4],
      help: 'Second stripe. In Ribbon, you can also right-click a swatch.',
    },
    {
      id: 'paint',
      type: 'select',
      dropdown: true,
      label: 'Paint',
      default: 'gloss',
      help: 'What the ink you pour or print is made of. Each paint keeps its own look as the colours run together. Neon glows under the black light.',
      options: [
        { value: 'gloss', label: 'Gloss' },
        { value: 'neon', label: 'Neon' },
        { value: 'metal', label: 'Metallic' },
        { value: 'glitter', label: 'Glitter' },
      ],
    },
    {
      id: 'size',
      type: 'range',
      label: 'Tip size',
      min: 1,
      max: 12,
      step: 1,
      default: 8,
      help: 'Sets stream, sponge and torch width, chain link size and rake spacing.',
    },
    {
      id: 'flow',
      type: 'range',
      label: 'Runniness',
      min: 0,
      max: 10,
      step: 1,
      default: 7,
      help: 'With Tilt, hold farther from the centre to run ink faster in that direction. Zero keeps paint still for fine lines.',
    },
    {
      id: 'marble',
      type: 'toggle',
      label: 'Marble',
      default: true,
      help: 'Slow currents fold the colours as the plate spins. Switch off for precise work.',
    },
    {
      id: 'dark',
      type: 'toggle',
      label: 'Black light',
      default: false,
      help: 'Turns the room lights off and a violet lamp on. Neon paint glows, white shows blue, and the rest goes dark.',
    },
    {
      id: 'cleaner',
      type: 'toggle',
      label: 'Cleaner',
      default: false,
      help: 'A small mop robot drives round the plate, cleans the splashes off the bench and parks when it is done.',
    },
    { id: 'clear', type: 'action', label: 'Clean plate' },
  ],
  setup(ctx) {
    const { gl, params, pointer } = ctx;
    const film = createRenderPair(gl, { width: FILM, height: FILM, formats: ['rgba16f'] });
    const carried = createRenderTarget(gl, { width: FILM, height: FILM, formats: ['rgba16f'] });
    // The kind of paint, beside the film and moved the same way. See passes.finish.
    const coat = createRenderPair(gl, { width: FILM, height: FILM, formats: ['rgba16f'] });
    const carriedCoat = createRenderTarget(gl, {
      width: FILM,
      height: FILM,
      formats: ['rgba16f'],
    });
    const velocity = createRenderPair(gl, { width: FLOW, height: FLOW, formats: ['rgba16f'] });
    const div = createRenderTarget(gl, { width: FLOW, height: FLOW, formats: ['r16f'] });
    const pressure = createRenderPair(gl, { width: FLOW, height: FLOW, formats: ['r16f'] });
    const move = createFullscreenShader(gl, passes.move);
    const diverge = createFullscreenShader(gl, passes.divergence);
    const relax = createFullscreenShader(gl, passes.relax);
    const project = createFullscreenShader(gl, passes.project);
    const carry = createFullscreenShader(gl, passes.carry);
    const paint = createFullscreenShader(gl, passes.paint);
    const settle = createFullscreenShader(gl, passes.finish);
    const show = createFullscreenShader(gl, surface);
    const spray = createSpray(ctx);
    const torch = createTorch(ctx);
    const drag = createDragTools(ctx);
    const wiper = createWiper(ctx, spray.ground, spray.groundScale, carried);
    const cleaner = createCleaner(ctx, spray.ground, spray.groundScale);

    const begin = (shader: FullscreenShader, target: RenderTarget): void => {
      target.bind();
      shader.use(target.width, target.height);
      gl.uniform1f(shader.uniform('size'), target.width);
    };
    const read = (
      shader: FullscreenShader,
      name: string,
      unit: number,
      src: RenderTarget,
    ): void => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, src.textures[0]);
      gl.uniform1i(shader.uniform(name), unit);
    };
    const clear = (target: RenderTarget): void => {
      target.bind();
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    };

    const start = createFullscreenShader(gl, passes.start);
    begin(start, film.from);
    start.draw();
    start.dispose();
    let fit: Fit;
    let radius = 1;
    let angle = 0;
    let turn = 0;
    let wellX = 0;
    let wellY = 0;
    let across = 0;
    let down = 0;
    const layout = (): void => {
      const margin = 16;
      fit = fitCanvas(ctx, 1, 1, margin, true);
      const { x, scale } = fit;
      // Use spare space around the plate for one-click inks.
      // On a small canvas the colour control and mouse wheel still work.
      const gap = clamp(ctx.width / INKS.length, 44 * ctx.dpr, 46 * ctx.dpr);
      const side = (ctx.width - scale) / 2;
      const top = TOP_BAR * ctx.dpr;
      across = down = 0;
      if (side >= 1.1 * gap && ctx.height - top >= INKS.length * gap) {
        down = gap;
        wellX = Math.max(side / 2, side - gap * 2);
        wellY = (ctx.height + top - (INKS.length - 1) * gap) / 2;
      } else if (
        ctx.width >= INKS.length * gap &&
        ctx.height - top >= scale + gap + 2 * margin * ctx.dpr
      ) {
        // Reserve one row above the plate, still clear of Save picture.
        fit = fitCanvas(
          { width: ctx.width, height: ctx.height - gap, dpr: ctx.dpr },
          1,
          1,
          margin,
          true,
        );
        fit.y += gap;
        across = gap;
        wellX = x - ((INKS.length - 1) * gap) / 2;
        wellY = (top + fit.y - fit.scale / 2) / 2;
      }
      radius = fit.scale * 0.468;
      spray.layout(fit, radius, wellX, wellY, across, down);
      cleaner.layout(fit, radius, top);
    };
    layout();

    const wellAt = (x: number, y: number): number => {
      if (across || down) {
        for (let i = 0; i < INKS.length; i++) {
          if (Math.hypot(x - wellX - i * across, y - wellY - i * down) <= 22 * ctx.dpr) return i;
        }
      }
      return -1;
    };

    // The lever is a push and not a setting. The motor drives the plate up to
    // the speed the lever asks for and never holds it back: a plate already
    // turning faster that way runs on, and with the lever let go it runs down.
    const lever = (): number => params.num('speed') / BASE_RPM;
    const tool = (): number => {
      switch (params.str('tool')) {
        case 'lay':
          return LAY;
        case 'chain':
          return CHAIN;
        case 'rake':
          return RAKE;
        case 'twirl':
          return TWIRL;
        case 'wipe':
        case 'sponge':
          return WIPE;
        case 'torch':
          return TORCH;
        case 'tilt':
          return TILT;
        case 'stir':
          return STIR;
        default:
          return POUR;
      }
    };
    const tip = (): number => params.num('size') / 400;
    let target = lever();
    let motor = target;
    let shaft = target;
    let previousSpin = shaft;
    // The speed a laid chain took from the plate when it held it still. The
    // plate is given it back once the chain is pulled out.
    let parked = 0;
    let response = 0;
    let gripping = false;
    let strokeSize = tip();
    let ribbonX = 1,
      ribbonY = 0;
    let marbling = false;
    let phase = 0;
    let hasInk = true;
    // Whether any paint on the plate is other than gloss. Until one is, the
    // layer that says so is neither moved nor read.
    let coated = false;
    const kind = (): [number, number, number] => {
      switch (params.str('paint')) {
        case 'metal':
          return [1, 0, 0];
        case 'glitter':
          return [0, 1, 0];
        case 'neon':
          return [0, 0, 1];
        default:
          return [0, 0, 0];
      }
    };

    // The metal band is outside the paint, so even a pour right at the
    // edge can fly off. Once caught, the hand owns the rim until release.
    const onRim = (x: number, y: number): boolean => {
      const r = Math.hypot(x - fit.x, y - fit.y);
      return r >= radius && r < radius + Math.max(0.085 * radius, 16 * ctx.dpr);
    };

    const drive = (dt: number): number => {
      const requested = lever();
      const step = (BASE_RPM * TAU * dt) / 60;
      if (target !== requested) {
        // Small nudges of the lever should track the hand much faster
        // than a full reversal.
        const distance = Math.abs(requested - shaft);
        response = Math.max(6, 34 / (1 + 2 * distance));
        target = requested;
      }
      if (pointer.pressed) {
        gripping =
          tool() !== WIPE &&
          onRim(pointer.pressX, pointer.pressY) &&
          wellAt(pointer.pressX, pointer.pressY) < 0;
        if (gripping) shaft = 0;
      }
      if (gripping) {
        const s = pointer.stroke;
        const x = s.fromX - fit.x,
          y = s.fromY - fit.y;
        const u = s.toX - fit.x,
          v = s.toY - fit.y;
        // The cross and dot products keep the turn continuous across the
        // angle wrap. Passing through the hub has no useful lever arm.
        const arc =
          Math.min(x * x + y * y, u * u + v * v) < 0.04 * radius * radius
            ? 0
            : Math.atan2(x * v - y * u, x * u + y * v);
        turn = arc;
        const rate = clamp(arc / step, -6, 6);
        motor = shaft = damp(shaft, rate, 27, dt);
        parked = 0;
        return rate;
      }
      // Keep the laid loop within reach until a hand pulls it out.
      if (
        tool() === LAY &&
        (drag.count > 0 ||
          (pointer.pressed && Math.hypot(pointer.pressX - fit.x, pointer.pressY - fit.y) < radius))
      ) {
        if (shaft !== 0) parked = shaft;
        motor = shaft = turn = 0;
        response = 7.5;
        return 0;
      }
      // The lever, or with nobody at it the speed a laid chain is owed.
      if (target !== 0) parked = 0;
      const ask = target || parked;
      const pushing = ask !== 0 && (ask * shaft < 0 || Math.abs(ask) >= Math.abs(shaft));
      if (pushing) {
        // The plate follows the motor, which itself takes time to respond.
        // Two stages ease into the change as well as out of it, without
        // restarting a timer on every sample of a lever drag. A command
        // can arrive mid-ramp: keep the plate's speed, and drop any push
        // left over that would carry it past the target.
        motor = clamp(motor, Math.min(shaft, ask), Math.max(shaft, ask));
        motor = damp(motor, ask, response, dt);
        shaft = damp(shaft, motor, response, dt);
        if (Math.abs(shaft - ask) < 0.002) {
          shaft = motor = ask;
          parked = 0;
        }
      } else {
        // Nothing is pushing, so the plate runs down. This is also where
        // the lever is on its way back to the middle: it asks for less
        // than the plate has, and a motor that obeyed would brake.
        shaft = damp(shaft, 0, COAST, dt);
        shaft -= Math.sign(shaft) * Math.min(Math.abs(shaft), RUB * dt);
        motor = shaft;
        parked = 0;
      }
      turn = shaft * step;
      return shaft;
    };
    let previousFlow = params.num('flow') / 10;
    let picking = false;
    let pickingSecond = false;
    let rightHeld = false;
    let toolDown = 0;
    let pushing = false;
    const usingSponge = (): boolean => !pointer.stroke.secondary && params.str('tool') === 'sponge';
    let x0 = 0,
      y0 = 0,
      x1 = 0,
      y1 = 0;

    const wheel = (): void => {
      if (!pointer.notches) return;
      if (pointer.inside && !pointer.down && onRim(pointer.x, pointer.y)) {
        // A shove on the rim itself, for a hand that is busy with the
        // paint and cannot be at the lever as well.
        const most = MAX_RPM / BASE_RPM;
        const next = clamp(shaft - pointer.notches * SHOVE, -most, most);
        if (next !== shaft) {
          knobClick(next > shaft);
          motor = shaft = next;
          parked = 0;
        }
        return;
      }
      const current = INKS.indexOf(params.str('ink'));
      const from = current < 0 && pointer.notches < 0 ? 0 : current;
      params.set('ink', INKS[wrap(from + pointer.notches, INKS.length)]);
    };

    const takeHand = (before: number): void => {
      if (pointer.pressed) {
        const index = wellAt(pointer.pressX, pointer.pressY);
        picking = index >= 0;
        if (picking) {
          params.set('ink', INKS[index]);
          // Only a deliberate dip in a well picks up the pouring cup.
          // The wheel and the panel can change ink in the middle of a stroke.
          const selected = params.str('tool');
          if (selected !== 'ribbon' && selected !== 'sponge' && selected !== 'lay')
            params.set('tool', 'pour');
        }
      }
      toolDown = 0;
      pushing = false;
      const s = pointer.stroke;
      // Only a right press that starts on a well chooses the second
      // ink. A cleaning stroke can pass over the palette uninterrupted.
      if (s.secondary && !rightHeld) {
        const index = wellAt(s.fromX, s.fromY);
        pickingSecond = params.str('tool') === 'ribbon' && index >= 0;
        if (pickingSecond) params.set('ribbonInk', INKS[index]);
      }
      rightHeld = s.secondary && pointer.secondary;
      if (gripping || (s.primary && picking) || (s.secondary && pickingSecond) || !s.active) return;

      // The two ends touch the plate at different angles. A stationary
      // hand draws a ring and the end of one tick meets the next exactly.
      const x = (s.fromX - fit.x) / (radius * 2);
      const y = (s.fromY - fit.y) / (radius * 2);
      const u = (s.toX - fit.x) / (radius * 2);
      const v = (s.toY - fit.y) / (radius * 2);
      x0 = 0.5 + x * Math.cos(before) + y * Math.sin(before);
      y0 = 0.5 + y * Math.cos(before) - x * Math.sin(before);
      x1 = 0.5 + u * Math.cos(angle) + v * Math.sin(angle);
      y1 = 0.5 + v * Math.cos(angle) - u * Math.sin(angle);
      const dx = x1 - x0,
        dy = y1 - y0;
      const t = clamp(
        ((0.5 - x0) * dx + (0.5 - y0) * dy) / Math.max(1e-9, dx * dx + dy * dy),
        0,
        1,
      );
      const distance = Math.hypot(x0 + t * dx - 0.5, y0 + t * dy - 0.5);
      // A second button cannot take a bead out of a hand that still holds it.
      const holdingChain = s.primary && drag.held && (tool() === LAY || tool() === CHAIN);
      if ((s.secondary && !holdingChain) || tool() === WIPE) {
        toolDown = WIPE;
        // Only pressurise the liquid while the hand is over the disc.
        // Cleaning the bench near the rim must not stir the whole plate.
        pushing = distance <= 0.5 && dx * dx + dy * dy > 1e-7 && !usingSponge();
      } else if (distance <= 0.5 || drag.held) {
        toolDown = tool();
        // A stationary release still paints the end cap. Keep the
        // last direction so the two lanes don't suddenly turn sideways.
        if (params.str('tool') === 'ribbon') {
          const length = Math.hypot(dx, dy);
          if (length > 0.0001) {
            ribbonX = -dy / length;
            ribbonY = dx / length;
          } else if (pointer.pressed) {
            ribbonX = 1;
            ribbonY = 0;
          }
        }
      }
    };

    const hand = (shader: FullscreenShader): void => {
      gl.uniform1i(shader.uniform('tool'), toolDown);
      if (toolDown) {
        gl.uniform4f(shader.uniform('stroke'), x0, y0, x1, y1);
        gl.uniform1f(shader.uniform('brush'), toolDown === POUR ? strokeSize : tip());
      }
    };

    let tiltX = 0;
    let tiltY = 0;
    const incline = (flow: number, dt: number): void => {
      // A half-radius tilt gives half the travel. Ease in the hand's
      // frame of reference so the motor can't steer the downhill pull.
      const x = x1 - 0.5,
        y = y1 - 0.5;
      const strength = toolDown === TILT ? (0.02 * flow) / Math.max(1, 2 * Math.hypot(x, y)) : 0;
      const c = Math.cos(turn),
        s = Math.sin(turn);
      const oldX = c * tiltX + s * tiltY,
        oldY = c * tiltY - s * tiltX;
      tiltX = damp(oldX, strength * x, 26, dt);
      tiltY = damp(oldY, strength * y, 26, dt);
      if (flow === 0 || Math.hypot(tiltX, tiltY) < 1e-6) tiltX = tiltY = 0;
    };

    const drift = (speed: number, flow: number, slip: number): void => {
      begin(move, velocity.to);
      read(move, 'velocity', 0, velocity.from);
      hand(move);
      gl.uniform2f(move.uniform('tilt'), tiltX, tiltY);
      if (toolDown === WIPE) wiper.setBlade(move, angle, pushing);
      if (toolDown >= CHAIN) {
        gl.uniform4fv(move.uniform('contacts[0]'), drag.path);
        gl.uniform1i(move.uniform('contactCount'), drag.count);
      }
      gl.uniform1f(move.uniform('spin'), speed);
      gl.uniform1f(move.uniform('slip'), slip);
      gl.uniform1f(move.uniform('surge'), surge);
      gl.uniform1f(move.uniform('marble'), marbling ? phase : 0);
      gl.uniform1f(move.uniform('flow'), flow);
      move.draw();
      velocity.swap();

      begin(diverge, div);
      read(diverge, 'velocity', 0, velocity.from);
      diverge.draw();
      for (let i = 0; i < 16; i++) {
        begin(relax, pressure.to);
        read(relax, 'pressure', 0, pressure.from);
        read(relax, 'div', 1, div);
        relax.draw();
        pressure.swap();
      }
      begin(project, velocity.to);
      read(project, 'velocity', 0, velocity.from);
      read(project, 'pressure', 1, pressure.from);
      project.draw();
      velocity.swap();
    };

    // Only motion settles. The full-resolution colour and thickness stay
    // available to the next stroke, no matter how long the plate has stood.
    let moving = 0;
    let surge = 0;
    let poured = 0;
    const still = (): void => {
      clear(velocity.from);
      clear(pressure.from);
      moving = 0;
      surge = 0;
      tiltX = tiltY = 0;
    };
    params.onAction('clear', () => {
      still();
      clear(film.from);
      clear(coat.from);
      coated = false;
      hasInk = false;
      marbling = false;
      spray.clear();
      cleaner.clear();
      drag.clear();
      wiper.clear();
      torch.clear();
    });

    const update = (dt: number): void => {
      wheel();
      const speed = drive(dt);
      const flow = params.num('flow') / 10;
      const before = angle;
      angle = wrap(angle + turn, TAU);
      takeHand(before);
      const dab = wiper.update(dt, toolDown === WIPE, tip(), usingSponge(), fit, radius);
      const pulling = drag.update(tool(), toolDown >= CHAIN, x0, y0, x1, y1, tip(), radius);
      if (pulling) toolDown = tool();
      else if (toolDown >= CHAIN) toolDown = 0;
      if (!pointer.primary) gripping = false;

      // Starting, reversing or changing viscosity tugs even the oldest ink.
      const slip = hasInk ? clamp(previousSpin * previousFlow - speed * flow, -2, 2) * 0.023 : 0;
      if (flow === 0 && previousFlow !== 0) still();
      previousFlow = flow;
      previousSpin = speed;

      // Runniness also counts on a level, stopped plate. A dipped chain
      // carries fresh ink even when the plate starts completely clean.
      const pouring = toolDown === POUR && flow > 0;
      if (toolDown === POUR || toolDown === LAY || dab) hasInk = true;
      if (pouring) {
        // A quick sweep pulls the stream thin. A tap leaves a raised bead
        // instead of needing a long dwell to get the paint moving.
        const s = pointer.stroke;
        const travel = Math.hypot(s.toX - s.fromX, s.toY - s.fromY) / radius;
        const width = tip() * (1.12 - 0.65 * Math.min(1, travel * 12));
        strokeSize = pointer.pressed ? tip() * (1 + 0.48 * flow) : damp(strokeSize, width, 23, dt);
        poured = wrap(poured + dt * TAU * 1.55, 20 * TAU);
      } else strokeSize = tip();
      surge = Math.min(
        1,
        surge * Math.exp(-dt / (0.5 + flow)) + (pouring ? 0.045 : 0) + 14 * Math.abs(slip),
      );
      if (
        toolDown === STIR ||
        toolDown === TWIRL ||
        toolDown === RAKE ||
        (flow > 0 && (pouring || toolDown === TILT || slip !== 0))
      ) {
        moving = 1.5 + 6 * flow * flow;
      }
      if (pulling && toolDown !== RAKE) moving = Math.max(moving, 0.4 + 0.55 * flow);
      if (pushing && hasInk) moving = Math.max(moving, 0.38 + 0.56 * flow);
      const automatic = params.bool('marble') && hasInk && speed !== 0 && flow > 0 && !gripping;
      if (marbling && !automatic && moving <= 0) still();
      marbling = automatic;
      if (marbling) phase = wrap(phase + dt * 0.33, 2 * TAU);
      if (toolDown === TILT || tiltX || tiltY) incline(flow, dt);
      if (moving > 0 || marbling) drift(speed, flow, speed === 0 && !gripping ? 0 : slip);
      spray.update(film.from, velocity.from, before, turn, moving > 0 && flow > 0, tiltX, tiltY);
      // Fresh ink comes from the spout, from a laid chain and from the sponge.
      const fresh = Boolean(dab) || toolDown === LAY;
      if (!coated && (toolDown === POUR || fresh) && params.str('paint') !== 'gloss') {
        coated = true;
        // Measure the paint already down before any more is added, or the
        // sponge and the chain would take all of it for their own.
        settleCoat(false, false);
      }
      const advanced =
        moving > 0 || marbling || (toolDown !== 0 && toolDown !== WIPE && toolDown !== TORCH);
      if (advanced) advanceFilm(flow);
      if (toolDown === LAY || toolDown === CHAIN) drag.transfer(film.from);
      if (toolDown === WIPE) {
        wiper.sweep(film.from, fit, radius, before, turn, x0, y0, x1, y1);
      }
      if (dab) wiper.dab(film.from, fit, radius, angle);
      torch.update(film.from, dt, toolDown === TORCH, tip(), x0, y0, x1, y1);
      if (coated && (advanced || toolDown !== 0 || dab)) settleCoat(advanced, fresh);
      cleaner.update(dt, params.bool('cleaner'));
      if (moving > 0) {
        moving -= dt;
        if (moving <= 0) still();
      }
    };

    const advanceFilm = (flow: number): void => {
      begin(carry, carried);
      read(carry, 'film', 0, film.from);
      read(carry, 'velocity', 1, velocity.from);
      gl.uniform2f(carry.uniform('tilt'), tiltX, tiltY);
      carry.draw();

      begin(paint, film.to);
      read(paint, 'film', 0, film.from);
      read(paint, 'velocity', 1, velocity.from);
      read(paint, 'carried', 2, carried);
      hand(paint);
      gl.uniform2f(paint.uniform('tilt'), tiltX, tiltY);
      gl.uniform3fv(paint.uniform('ink'), params.rgb('ink'));
      gl.uniform1f(paint.uniform('flow'), flow);
      gl.uniform1f(paint.uniform('poured'), poured);
      gl.uniform1i(paint.uniform('ribbon'), Number(params.str('tool') === 'ribbon'));
      gl.uniform3fv(paint.uniform('ribbonInk'), params.rgb('ribbonInk'));
      gl.uniform2f(paint.uniform('ribbonNormal'), ribbonX, ribbonY);
      paint.draw();
      film.swap();
    };

    // After the film has moved and the tools have been at it, so that the
    // kinds are brought into line with the paint as it now lies.
    const settleCoat = (advanced: boolean, fresh: boolean): void => {
      if (advanced) {
        begin(carry, carriedCoat);
        read(carry, 'film', 0, coat.from);
        read(carry, 'velocity', 1, velocity.from);
        gl.uniform2f(carry.uniform('tilt'), tiltX, tiltY);
        carry.draw();
      }
      begin(settle, coat.to);
      read(settle, 'coat', 0, coat.from);
      read(settle, 'velocity', 1, velocity.from);
      read(settle, 'carriedCoat', 2, carriedCoat);
      read(settle, 'film', 3, film.from);
      hand(settle);
      gl.uniform2f(settle.uniform('tilt'), tiltX, tiltY);
      gl.uniform1i(settle.uniform('moved'), Number(advanced));
      gl.uniform1i(settle.uniform('fresh'), Number(fresh));
      gl.uniform3f(settle.uniform('kind'), ...kind());
      settle.draw();
      coat.swap();
    };

    const draw = (alpha: number, photo: boolean): void => {
      const w = photo ? PHOTO : ctx.width;
      const h = photo ? PHOTO : ctx.height;
      const a = angle - (1 - alpha) * turn;
      show.use(w, h);
      read(show, 'film', 0, film.from);
      read(show, 'coat', 2, coat.from);
      gl.uniform1i(show.uniform('coated'), Number(coated));
      gl.uniform1i(show.uniform('dark'), Number(params.bool('dark')));
      gl.uniform1i(show.uniform('picture'), Number(photo));
      gl.uniform2f(show.uniform('resolution'), w, h);
      gl.uniform2f(show.uniform('turn'), Math.cos(a), Math.sin(a));
      if (photo) {
        gl.uniform3f(show.uniform('plate'), w / 2, h / 2, w / 2);
      } else {
        read(show, 'ground', 1, spray.ground);
        gl.uniform1f(show.uniform('groundScale'), spray.groundScale);
        gl.uniform3f(show.uniform('plate'), fit.x, fit.y, radius);
        gl.uniform1f(show.uniform('dpr'), ctx.dpr);
        gl.uniform2f(
          show.uniform('drive'),
          (previousSpin * BASE_RPM) / MAX_RPM,
          (target * BASE_RPM) / MAX_RPM,
        );
        gl.uniform1f(
          show.uniform('grip'),
          gripping
            ? 1
            : pointer.inside && tool() !== WIPE && toolDown !== WIPE && onRim(pointer.x, pointer.y)
              ? 0.58
              : 0,
        );
        gl.uniform4f(show.uniform('wells'), wellX, wellY, across, down);
        gl.uniform3fv(show.uniform('palette[0]'), PALETTE);
        gl.uniform1i(show.uniform('picked'), INKS.indexOf(params.str('ink')));
        const ribbon = params.str('tool') === 'ribbon';
        gl.uniform1i(show.uniform('ribbon'), Number(ribbon));
        gl.uniform1i(show.uniform('second'), ribbon ? INKS.indexOf(params.str('ribbonInk')) : -1);
        gl.uniform3fv(show.uniform('ribbonInk'), params.rgb('ribbonInk'));
        gl.uniform1i(show.uniform('hover'), pointer.inside ? wellAt(pointer.x, pointer.y) : -1);
        const over =
          pointer.inside &&
          !pointer.down &&
          tool() !== WIPE &&
          tool() !== TORCH &&
          !((tool() === LAY || tool() === CHAIN) && drag.count > 0) &&
          Math.hypot(pointer.x - fit.x, pointer.y - fit.y) < radius;
        const r =
          tool() === TWIRL ? 3.8 * tip() + 0.04 : tool() === STIR ? 2.7 * tip() + 0.022 : tip();
        gl.uniform3f(
          show.uniform('cursor'),
          over ? pointer.x : 0,
          over ? pointer.y : 0,
          over ? 2 * radius * r : 0,
        );
        gl.uniform1i(show.uniform('tool'), tool());
        gl.uniform3fv(show.uniform('ink'), params.rgb('ink'));
      }
      show.draw();
    };
    const render = (alpha: number): void => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      draw(alpha, false);
      cleaner.draw(alpha, params.bool('dark'));
      spray.draw(alpha);
      drag.draw(fit, radius, angle - (1 - alpha) * turn);
      if (
        pointer.inside &&
        (toolDown === WIPE || (tool() === WIPE && wellAt(pointer.x, pointer.y) < 0))
      )
        wiper.draw(radius);
      else if (pointer.inside && tool() === TORCH && !gripping && wellAt(pointer.x, pointer.y) < 0)
        torch.draw(radius, tip());
    };

    // The host canvas is opaque and may be small. Read a full-size RGBA
    // picture without resizing the view or including the tools.
    const picture = (): HTMLCanvasElement => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = PHOTO;
      const g = canvas.getContext('2d');
      if (!g) throw new Error('This browser could not make a picture of the ink.');
      const pixels = g.createImageData(PHOTO, PHOTO);
      const frame = gl.createFramebuffer();
      const colour = gl.createRenderbuffer();
      try {
        gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
        gl.bindRenderbuffer(gl.RENDERBUFFER, colour);
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, PHOTO, PHOTO);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, colour);
        if (
          !frame ||
          !colour ||
          gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE
        )
          throw new Error('The graphics chip could not fit the picture.');
        draw(1, true);
        gl.readPixels(
          0,
          0,
          PHOTO,
          PHOTO,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          new Uint8Array(pixels.data.buffer),
        );
        g.putImageData(pixels, 0, 0);
        return canvas;
      } finally {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.deleteFramebuffer(frame);
        gl.deleteRenderbuffer(colour);
      }
    };

    const dispose = (): void => {
      for (const resource of [
        film,
        carried,
        coat,
        carriedCoat,
        settle,
        velocity,
        pressure,
        div,
        move,
        diverge,
        relax,
        project,
        carry,
        paint,
        show,
        spray,
        torch,
        drag,
        wiper,
        cleaner,
      ]) {
        resource.dispose();
      }
    };
    return { update, render, resize: layout, picture, dispose };
  },
});
