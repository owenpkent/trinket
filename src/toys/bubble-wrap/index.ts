import { TAU, audio, setVolume, clamp, damp, defineToy, mixRgb, type ToyInstance } from '@sdk';

type Rgb = readonly [number, number, number];

const BACKGROUND = '#0a0b0e';
const WHITE: Rgb = [1, 1, 1];
const BLACK: Rgb = [0, 0, 0];

/** Bubbles sit in a hex packing, like the real thing: rows are this far apart. */
const ROW_RATIO = Math.sqrt(3) / 2;
/** Bubble radius, as a fraction of the distance between neighbours. */
const RADIUS = 0.45;
/** Rows kept beyond the top and bottom edge, so a feed has wrap to slide in. */
const SPARE = 2;
/** A sprite cell is wider than its bubble, to hold the bulge of a squeeze. */
const CELL_SCALE = 1.3;

/** Seconds a pressed bubble holds out before it gives. This is the whole feel. */
const RESIST = 0.07;
/** Seconds a resting cursor takes to press a bubble through. */
const DWELL = 0.3;
/** Seconds a bubble takes to fill back out. */
const GROW = 0.24;
/** Seconds the ring thrown off by a pop stays visible. */
const RING = 0.2;
/** A resize this soon after opening is the layout settling, not the user. */
const OPENING = 0.5;

/** Most sounds started in one tick: a fast sweep should rattle, not roar. */
const VOICES = 3;
/** Seconds between the sounds of one tick, so a sweep is a run of pops. */
const VOICE_GAP = 0.011;
/** The bubble size the pop is tuned for. Bigger ones hold more air and pop lower. */
const TUNED_SIZE = 56;

/* Sprite cells in the atlas. Popped variants follow POPPED. */
const DOME = 0;
const PRESSED = 1;
const GLINT = 2;
const POPPED = 3;
const VARIANTS = 6;

const INFLATED = 0;
const FLAT = 1;

const css = (rgb: Rgb, alpha: number): string =>
  `rgba(${Math.round(rgb[0] * 255)}, ${Math.round(rgb[1] * 255)}, ${Math.round(rgb[2] * 255)}, ${alpha})`;

/** Overshoots 1 on the way there, so a refilled bubble arrives with a bounce. */
function easeOutBack(t: number): number {
  const u = t - 1;
  return 1 + u * u * (2.7 * u + 1.7);
}

export default defineToy({
  id: 'bubble-wrap',
  name: 'Bubble Wrap',
  blurb:
    'Click, sweep, or just rest the cursor to pop. Right-drag refills, and the wheel feeds fresh wrap.',
  author: 'OK Studio',
  tags: ['2d', 'tactile', 'calm'],
  accent: '#ff8fb0',
  surface: '2d',
  // The top button brings a fresh row in at the top, as the wheel rolled away does.
  mouse: { right: 'Refill', wheel: { label: 'Feed', up: '▲', down: '▼' } },
  tickRate: 60,
  panel: 'bar',
  controls: [
    {
      id: 'size',
      type: 'range',
      label: 'Bubble size',
      min: 32,
      max: 96,
      step: 4,
      default: 56,
      unit: 'px',
    },
    {
      id: 'hover',
      type: 'toggle',
      label: 'Pop on hover',
      default: true,
      help: 'Rest the cursor on a bubble and it gives way, with no click needed.',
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
      help: 'The pop. Slide it to zero for silence.',
    },
    { id: 'tint', type: 'color', label: 'Tint', default: '#ff5c9a' },
    { id: 'fresh', type: 'action', label: 'Fresh sheet' },
  ],

  setup(ctx) {
    const { c2d, pointer, params, rng } = ctx;

    const atlas = document.createElement('canvas');
    const atlasCtx = atlas.getContext('2d');
    if (!atlasCtx) throw new Error('Bubble Wrap: could not create a 2D buffer.');

    /* Grid, in device pixels. */
    /** The size setting the current sheet was cut for, in CSS pixels. */
    let sheetSize = 0;
    let pitch = 0;
    let rowHeight = 0;
    let radius = 0;
    let cell = 2;
    /**
     * The whole sheet, which is as large as the canvas has ever been. A smaller
     * canvas shows less of it, from the same top left corner, and changes
     * nothing on it: showing the controls must not undo the popping, and the
     * wheel must move the same bubbles whether they are in view or not.
     */
    let cols = 0;
    let rows = 0;
    let count = 0;
    /** How much of it the canvas has room for, with the spare rows. */
    let viewCols = 0;
    let viewRows = 0;
    let originX = 0;
    let originY = 0;
    /** How many rows have been fed through. Its parity is the hex stagger. */
    let rowBase = 0;

    /* Per-bubble state, one entry each. Reallocated only when the sheet grows or is changed. */
    let state = new Uint8Array(0);
    let variant = new Uint8Array(0);
    let committed = new Uint8Array(0);
    let press = new Float32Array(0);
    let grow = new Float32Array(0);
    let delay = new Float32Array(0);
    let popAge = new Float32Array(0);
    let offX = new Float32Array(0);
    let offY = new Float32Array(0);
    let velX = new Float32Array(0);
    let velY = new Float32Array(0);
    let bytes: Uint8Array[] = [];
    let floats: Float32Array[] = [];

    /* The sheet as a whole. */
    let scroll = 0;
    let scrollVelocity = 0;
    let waveX = 0;
    let waveY = 0;
    let waveLeft = 0;
    let refillIn = -1;
    /** A bubble has been popped since the last time any in view was whole. */
    let spent = false;
    let lastPopX = 0;
    let lastPopY = 0;
    let hoverIndex = -1;
    let wasDown = false;
    let tick = 1 / 60;

    let paintedTint = '';
    let filmStyle = BACKGROUND;
    let ringStyle = '#ffffff';

    /* Sound. Built on the first pop, since the page may not be allowed to play before. */
    let noise: AudioBuffer | null = null;
    let master: GainNode | null = null;
    let voiced = 0;
    /** The volume the output gain was last set to, 0 to 1. */
    let heard = 0;

    /** The context to play on, or null if this sound should be dropped. */
    const output = (): AudioContext | null => {
      const volume = params.num('volume') / 100;
      if (volume <= 0 || voiced >= VOICES) return null;
      const ac = audio();
      if (!ac) return null;
      if (!noise || !master) {
        // Half a second of white noise. Each burst reads it from a random
        // place, so no two pops are quite the same.
        noise = ac.createBuffer(1, Math.round(ac.sampleRate * 0.5), ac.sampleRate);
        const data = noise.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = rng.range(-1, 1);
        master = ac.createGain();
        master.gain.value = volume * volume;
        master.connect(ac.destination);
        heard = volume;
      }
      return ac;
    };

    /**
     * One burst of filtered noise. Web Audio nodes are single use, so these are
     * made per sound; they are small and the browser frees them when they end.
     */
    const burst = (
      ac: AudioContext,
      at: number,
      type: BiquadFilterType,
      frequency: number,
      peak: number,
      decay: number,
    ): void => {
      if (!noise || !master) return;
      const source = ac.createBufferSource();
      source.buffer = noise;
      const filter = ac.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = frequency;
      filter.Q.value = 0.8;
      const envelope = ac.createGain();
      envelope.gain.setValueAtTime(0, at);
      envelope.gain.linearRampToValueAtTime(peak, at + 0.0015);
      envelope.gain.exponentialRampToValueAtTime(0.0001, at + decay);
      source.connect(filter).connect(envelope).connect(master);
      source.start(at, rng.range(0, 0.4), decay + 0.01);
    };

    /** When the next sound of this tick should start, a little after the last. */
    const nextSlot = (ac: AudioContext): number =>
      ac.currentTime + voiced++ * VOICE_GAP + rng.range(0, 0.004);

    const popSound = (): void => {
      const ac = output();
      if (!ac || !master) return;
      const tone = (TUNED_SIZE / sheetSize) ** 0.8;
      const at = nextSlot(ac);
      const level = rng.range(0.7, 1);
      // The crack of the film giving way: bright, and over almost at once.
      burst(ac, at, 'bandpass', 2300 * tone * rng.range(0.87, 1.15), 0.75 * level, 0.035);
      // The air rushing out, a duller puff on the heels of the crack.
      burst(ac, at + 0.002, 'lowpass', 900 * tone, 0.35 * level, 0.07);
      // And the knock of it, felt more than heard: a short falling tone.
      const knock = ac.createOscillator();
      const envelope = ac.createGain();
      knock.frequency.setValueAtTime(240 * tone, at);
      knock.frequency.exponentialRampToValueAtTime(90 * tone, at + 0.05);
      envelope.gain.setValueAtTime(0, at);
      envelope.gain.linearRampToValueAtTime(0.3 * level, at + 0.002);
      envelope.gain.exponentialRampToValueAtTime(0.0001, at + 0.06);
      knock.connect(envelope).connect(master);
      knock.start(at);
      knock.stop(at + 0.07);
    };

    /** Pressing a bubble that has already gone: only the dull tap of flat film. */
    const thudSound = (): void => {
      const ac = output();
      if (!ac) return;
      burst(ac, nextSlot(ac), 'lowpass', 500 * (TUNED_SIZE / sheetSize) ** 0.8, 1, 0.06);
    };

    const stagger = (row: number): number => ((row + rowBase) & 1 ? pitch / 2 : 0);
    const rowY = (row: number): number => originY + (row - SPARE) * rowHeight + scroll;

    /** Draw every state of a bubble once, so a frame is nothing but blits. */
    const paint = (): void => {
      paintedTint = params.str('tint');
      const tint: Rgb = params.rgb('tint');
      // Only part of the way to white, or the highlights wash the colour out.
      const light = mixRgb(tint, WHITE, 0.3);
      filmStyle = css(tint, 0.045);
      ringStyle = css(light, 1);

      const a = atlasCtx;
      const r = radius;
      // Assigning the width also clears the canvas.
      atlas.width = cell * (POPPED + VARIANTS);
      atlas.height = cell;
      const at = (index: number): void =>
        a.setTransform(1, 0, 0, 1, (index + 0.5) * cell, cell / 2);
      const disc = (size: number): void => {
        a.beginPath();
        a.arc(0, 0, size, 0, TAU);
      };
      a.lineCap = 'round';

      // Inflated. The film is clear, so a dome is mostly what it reflects: a
      // bright edge where the plastic turns away from the eye, a pool of light
      // on the lit side, and a faint bounce opposite it.
      at(DOME);
      let fill = a.createRadialGradient(0, 0, 0, 0, 0, r);
      fill.addColorStop(0, css(tint, 0.1));
      fill.addColorStop(0.6, css(tint, 0.2));
      fill.addColorStop(0.9, css(light, 0.5));
      fill.addColorStop(1, css(light, 0.18));
      a.fillStyle = fill;
      disc(r);
      a.fill();
      fill = a.createRadialGradient(-0.34 * r, -0.4 * r, 0, -0.34 * r, -0.4 * r, r * 0.95);
      fill.addColorStop(0, css(light, 0.46));
      fill.addColorStop(1, css(light, 0));
      a.fillStyle = fill;
      a.fill();
      a.lineWidth = r * 0.035;
      a.strokeStyle = css(light, 0.75);
      disc(r * 0.975);
      a.stroke();
      a.lineWidth = r * 0.07;
      a.strokeStyle = css(light, 0.4);
      a.beginPath();
      a.arc(0, 0, r * 0.74, 0.1 * Math.PI, 0.45 * Math.PI);
      a.stroke();
      a.fillStyle = css(WHITE, 0.7);
      a.beginPath();
      a.arc(-0.08 * r, -0.62 * r, r * 0.05, 0, TAU);
      a.fill();
      a.translate(-0.34 * r, -0.4 * r);
      a.rotate(-0.6);
      a.scale(1, 0.55);
      a.fillStyle = css(WHITE, 0.9);
      disc(r * 0.26);
      a.fill();

      // Squeezed: the middle sinks under the finger and the air is pushed out
      // to the sides, so the dark is in the centre and the light is a ring.
      at(PRESSED);
      fill = a.createRadialGradient(0, 0, 0, 0, 0, r);
      fill.addColorStop(0, css(BLACK, 0.4));
      fill.addColorStop(0.4, css(tint, 0.14));
      fill.addColorStop(0.8, css(light, 0.55));
      fill.addColorStop(1, css(light, 0.22));
      a.fillStyle = fill;
      disc(r);
      a.fill();
      a.lineWidth = r * 0.045;
      a.strokeStyle = css(light, 0.9);
      disc(r * 0.97);
      a.stroke();
      a.lineWidth = r * 0.08;
      a.strokeStyle = css(WHITE, 0.7);
      a.beginPath();
      a.arc(0, 0, r * 0.62, 1.05 * Math.PI, 1.55 * Math.PI);
      a.stroke();
      a.strokeStyle = css(WHITE, 0.22);
      a.beginPath();
      a.arc(0, 0, r * 0.62, 0.1 * Math.PI, 0.4 * Math.PI);
      a.stroke();

      // The extra highlight a passing light adds.
      at(GLINT);
      fill = a.createRadialGradient(-0.3 * r, -0.38 * r, 0, -0.3 * r, -0.38 * r, r * 0.75);
      fill.addColorStop(0, css(WHITE, 0.6));
      fill.addColorStop(1, css(WHITE, 0));
      a.fillStyle = fill;
      disc(r);
      a.fill();

      // Popped: flat film, creased outward from wherever it happened to fold.
      // Each crease is a light line with a dark twin, which reads as a ridge.
      for (let v = 0; v < VARIANTS; v++) {
        at(POPPED + v);
        a.fillStyle = css(tint, 0.07);
        disc(r * 0.97);
        a.fill();
        a.lineWidth = Math.max(1, r * 0.035);
        a.strokeStyle = css(light, 0.2);
        disc(r * 0.95);
        a.stroke();

        const foldX = rng.range(-0.25, 0.25) * r;
        const foldY = rng.range(-0.25, 0.25) * r;
        const creases = rng.int(4, 7);
        for (let k = 0; k < creases; k++) {
          const angle = (k / creases) * TAU + rng.range(-0.4, 0.4);
          const length = rng.range(0.45, 0.85) * r;
          let endX = foldX + Math.cos(angle) * length;
          let endY = foldY + Math.sin(angle) * length;
          const reach = Math.hypot(endX, endY);
          if (reach > r * 0.86) {
            endX *= (r * 0.86) / reach;
            endY *= (r * 0.86) / reach;
          }
          const bend = rng.range(-0.16, 0.16) * r;
          const sideX = -Math.sin(angle);
          const sideY = Math.cos(angle);
          const midX = (foldX + endX) / 2 + sideX * bend;
          const midY = (foldY + endY) / 2 + sideY * bend;
          const shadow = r * 0.05;
          a.lineWidth = Math.max(1, r * 0.04);
          a.strokeStyle = css(BLACK, 0.32);
          a.beginPath();
          a.moveTo(foldX + sideX * shadow, foldY + sideY * shadow);
          a.quadraticCurveTo(
            midX + sideX * shadow,
            midY + sideY * shadow,
            endX + sideX * shadow,
            endY + sideY * shadow,
          );
          a.stroke();
          a.strokeStyle = css(WHITE, rng.range(0.14, 0.3));
          a.beginPath();
          a.moveTo(foldX, foldY);
          a.quadraticCurveTo(midX, midY, endX, endY);
          a.stroke();
        }
      }
      a.setTransform(1, 0, 0, 1, 0, 0);
    };

    /** Make every bubble in a row whole and still. */
    const freshRow = (row: number): void => {
      const start = row * cols;
      const end = start + cols;
      for (const array of bytes) array.fill(0, start, end);
      for (const array of floats) array.fill(0, start, end);
      grow.fill(1, start, end);
      popAge.fill(RING, start, end);
    };

    /**
     * Send a ring out from a point that refills every bubble it reaches.
     * The delay is per bubble, so the wave survives a feed or a resize. One that
     * nobody asked for is `inView` only, and leaves the rest of the sheet as it is.
     */
    const startWave = (x: number, y: number, inView = false): void => {
      const speed = Math.hypot(ctx.width, ctx.height) / 0.9;
      waveX = x;
      waveY = y;
      let longest = 0;
      for (let row = 0; row < rows; row++) {
        const shift = stagger(row);
        const dy = rowY(row) - y;
        if (inView && (y + dy < -radius || y + dy > ctx.height + radius)) continue;
        for (let col = 0; col < cols; col++) {
          const dx = originX + col * pitch + shift - x;
          if (inView && x + dx > ctx.width + radius) break;
          const wait = 0.02 + Math.hypot(dx, dy) / speed;
          delay[row * cols + col] = wait;
          if (wait > longest) longest = wait;
        }
      }
      waveLeft = longest + GROW;
    };

    const allocate = (): void => {
      const wantSize = params.num('size');
      const wantPitch = Math.max(8, Math.round(wantSize * ctx.dpr));
      const wantRowHeight = wantPitch * ROW_RATIO;
      const visibleRows = Math.ceil(ctx.height / wantRowHeight) + 1;
      viewCols = Math.ceil(ctx.width / wantPitch) + 2;
      viewRows = visibleRows + SPARE * 2;
      const samePitch = wantPitch === pitch;

      // Resizing the window should not undo the popping. A change of bubble
      // size is a different sheet, and so is the first layout pass, which
      // often measures the container before it has settled. The pitch alone
      // does not say which: on a large window the host lowers the pixel ratio
      // as the window grows, which moves the pitch without the user asking.
      const keep = wantSize === sheetSize && ctx.time > OPENING;
      const nextCols = keep ? Math.max(cols, viewCols) : viewCols;
      const nextRows = keep ? Math.max(rows, viewRows) : viewRows;
      const sameGrid = nextCols === cols && nextRows === rows;
      const oldCols = cols;
      const oldRows = rows;

      sheetSize = wantSize;
      pitch = wantPitch;
      rowHeight = wantRowHeight;
      radius = pitch * RADIUS;
      cell = Math.ceil(radius * CELL_SCALE) * 2;
      cols = nextCols;
      rows = nextRows;
      count = cols * rows;
      originX = (ctx.width - ((viewCols - 1) * pitch + pitch / 2)) / 2;
      originY = (ctx.height - (visibleRows - 1) * rowHeight) / 2;
      if (sameGrid) {
        // Same bubbles, at most a different scale: nothing to reallocate.
        if (!samePitch) paint();
        return;
      }

      const old = [...bytes, ...floats];
      state = new Uint8Array(count);
      variant = new Uint8Array(count);
      committed = new Uint8Array(count);
      press = new Float32Array(count);
      grow = new Float32Array(count);
      delay = new Float32Array(count);
      popAge = new Float32Array(count);
      offX = new Float32Array(count);
      offY = new Float32Array(count);
      velX = new Float32Array(count);
      velY = new Float32Array(count);
      bytes = [state, variant, committed];
      floats = [press, grow, delay, popAge, offX, offY, velX, velY];
      popAge.fill(RING);
      hoverIndex = -1;

      if (keep) {
        // What is new is whole. Everything else goes on as it was.
        grow.fill(1);
        [...bytes, ...floats].forEach((array, n) => {
          for (let row = 0; row < oldRows; row++) {
            const from = row * oldCols;
            array.set(old[n].subarray(from, from + oldCols), row * cols);
          }
        });
      } else {
        // The opening sheet is whole from its first frame and the wave rocks it
        // from the middle, so the toy is playable and moving as it opens. A
        // later sheet starts empty and fills from the middle instead.
        if (ctx.time <= OPENING) grow.fill(1);
        scroll = 0;
        scrollVelocity = 0;
        refillIn = -1;
        rowBase = 0;
        startWave(ctx.width / 2, ctx.height / 2);
      }
      if (!samePitch) paint();
    };

    allocate();

    /** Index of the bubble under a point, or -1 for the film between them. */
    const bubbleAt = (x: number, y: number): number => {
      const exact = (y - originY - scroll) / rowHeight + SPARE;
      const first = Math.floor(exact);
      let best = -1;
      // Half the pitch, not the drawn radius: a press that lands on the thin
      // strip of film beside a bubble was meant for the bubble.
      let bestDistance = (pitch / 2) ** 2;
      for (let row = first; row <= first + 1; row++) {
        if (row < 0 || row >= rows) continue;
        const shift = stagger(row);
        const col = Math.round((x - originX - shift) / pitch);
        if (col < 0 || col >= cols) continue;
        const dx = x - (originX + col * pitch + shift);
        const dy = y - rowY(row);
        const distance = dx * dx + dy * dy;
        if (distance < bestDistance) {
          bestDistance = distance;
          best = row * cols + col;
        }
      }
      return best;
    };

    /** Shove the bubbles around a point outward. The sheet is one piece of film. */
    const jolt = (index: number, strength: number): void => {
      const row = Math.floor(index / cols);
      const col = index - row * cols;
      const x = originX + col * pitch + stagger(row);
      const range = pitch * 2.3;
      for (let r = Math.max(0, row - 2); r <= Math.min(rows - 1, row + 2); r++) {
        const shift = stagger(r);
        const dy = (r - row) * rowHeight;
        for (let c = Math.max(0, col - 3); c <= Math.min(cols - 1, col + 3); c++) {
          const dx = originX + c * pitch + shift - x;
          const distance = Math.hypot(dx, dy);
          if (distance === 0 || distance >= range) continue;
          const push = ((1 - distance / range) * strength) / distance;
          velX[r * cols + c] += dx * push;
          velY[r * cols + c] += dy * push;
        }
      }
    };

    const pop = (index: number): void => {
      const row = Math.floor(index / cols);
      state[index] = FLAT;
      variant[index] = rng.int(0, VARIANTS);
      committed[index] = 0;
      press[index] = 0;
      popAge[index] = 0;
      spent = true;
      lastPopX = originX + (index - row * cols) * pitch + stagger(row);
      lastPopY = rowY(row);
      jolt(index, pitch * 4);
      popSound();
    };

    const refill = (index: number): void => {
      state[index] = INFLATED;
      // Just above zero: zero itself means "not here yet" during a wave.
      grow[index] = 0.001;
      press[index] = 0;
      committed[index] = 0;
    };

    /** Roll the sheet by one row per notch. Wrap that leaves is gone for good. */
    const feed = (notches: number): void => {
      const direction = Math.sign(notches);
      // Every notch moves a row, up to the whole sheet. Past that the sheet is
      // all new anyway, and only the animation offset below is held back.
      const steps = Math.min(Math.abs(notches), rows);
      for (let step = 0; step < steps; step++) {
        if (direction > 0) {
          for (const array of bytes) array.copyWithin(0, cols);
          for (const array of floats) array.copyWithin(0, cols);
          freshRow(rows - 1);
        } else {
          for (const array of bytes) array.copyWithin(cols, 0, count - cols);
          for (const array of floats) array.copyWithin(cols, 0, count - cols);
          freshRow(0);
        }
        // The data has jumped a row. Offsetting the drawing by the same row
        // puts every bubble back where it was, and the spring slides it home.
        rowBase += direction;
        scroll += direction * rowHeight;
      }
      // Past the spare rows there is nothing to draw, so a fast spin steps.
      const limit = (SPARE - 0.25) * rowHeight;
      scroll = clamp(scroll, -limit, limit);
      hoverIndex = -1;
    };

    const stopFresh = params.onAction('fresh', () => {
      refillIn = -1;
      startWave(ctx.width / 2, ctx.height / 2);
    });

    const update = (dt: number): void => {
      tick = dt;
      voiced = 0;
      // Every tick, not only when a pop starts: turning the slider down must
      // also quiet the pops already ringing.
      if (master) heard = setVolume(master, params.num('volume') / 100, heard);
      allocate();
      if (params.str('tint') !== paintedTint) paint();

      if (pointer.notches !== 0) feed(pointer.notches);
      // A little underdamped, so each notch lands with a small overshoot.
      scrollVelocity += (-scroll * 520 - scrollVelocity * 34) * dt;
      scroll += scrollVelocity * dt;

      hoverIndex = pointer.inside ? bubbleAt(pointer.x, pointer.y) : -1;

      const { stroke } = pointer;
      if (stroke.active) {
        // Walk the stroke, so a fast sweep presses every bubble on the way
        // rather than only the ones a tick happened to land on.
        // On its first tick that includes the press point itself, which every
        // later tick has already tested.
        const { fromX, fromY, toX, toY } = stroke;
        const span = Math.hypot(toX - fromX, toY - fromY);
        const samples = Math.max(1, Math.ceil(span / (radius * 0.6)));
        for (let s = wasDown ? 1 : 0; s <= samples; s++) {
          const t = s / samples;
          const index = bubbleAt(fromX + (toX - fromX) * t, fromY + (toY - fromY) * t);
          if (index < 0) continue;
          if (stroke.primary) {
            // Committed, not popped: it still has to hold out for a moment,
            // so a sweep leaves a run of pops trailing behind the cursor.
            if (state[index] === INFLATED && grow[index] > 0.6) committed[index] = 1;
          } else if (state[index] === FLAT) {
            refill(index);
          }
        }
      }
      wasDown = pointer.down;
      // Clicking one that has already gone gets a dull thud and nothing else.
      if (pointer.pressed) {
        const clicked = bubbleAt(pointer.pressX, pointer.pressY);
        if (clicked >= 0 && state[clicked] === FLAT) {
          jolt(clicked, pitch * 1.6);
          velY[clicked] += pitch * 2.2;
          thudSound();
        }
      }

      const hoverPops = params.bool('hover');
      let whole = 0;
      for (let row = 0; row < rows; row++) {
        const onScreen = row >= SPARE && row < viewRows - SPARE;
        for (let col = 0; col < cols; col++) {
          const i = row * cols + col;

          if (delay[i] > 0) {
            delay[i] -= dt;
            if (delay[i] <= 0) {
              delay[i] = 0;
              if (state[i] === FLAT || grow[i] === 0) {
                refill(i);
              } else {
                // Already whole: the wave just rocks it on the way past.
                const dx = originX + col * pitch + stagger(row) - waveX;
                const dy = rowY(row) - waveY;
                const distance = Math.hypot(dx, dy) || 1;
                velX[i] += (dx / distance) * pitch * 1.5;
                velY[i] += (dy / distance) * pitch * 1.5;
              }
            }
          }

          if (state[i] === INFLATED) {
            if (grow[i] > 0 && grow[i] < 1) grow[i] = Math.min(1, grow[i] + dt / GROW);
            if (committed[i] === 1) {
              press[i] += dt / RESIST;
            } else if (i === hoverIndex && !pointer.down && grow[i] >= 1) {
              // Without hover popping the cursor still leaves a dent, so the
              // sheet answers the pointer either way.
              if (hoverPops) press[i] += dt / DWELL;
              else press[i] = damp(press[i], 0.35, 14, dt);
            } else if (press[i] > 0) {
              press[i] = press[i] < 0.004 ? 0 : damp(press[i], 0, 12, dt);
            }
            if (press[i] >= 1) pop(i);
            else if (onScreen && col > 0 && col < viewCols - 1) whole++;
          } else if (popAge[i] < RING) {
            popAge[i] = Math.min(RING, popAge[i] + dt);
          }

          const x = offX[i];
          const y = offY[i];
          const vx = velX[i];
          const vy = velY[i];
          if (x !== 0 || y !== 0 || vx !== 0 || vy !== 0) {
            const nextVx = vx + (-x * 520 - vx * 20) * dt;
            const nextVy = vy + (-y * 520 - vy * 20) * dt;
            const nextX = x + nextVx * dt;
            const nextY = y + nextVy * dt;
            // Snap to rest, or every bubble ever jolted would cost a spring
            // update on every tick for the rest of the session.
            if (
              Math.abs(nextX) + Math.abs(nextY) < 0.02 &&
              Math.abs(nextVx) + Math.abs(nextVy) < 1
            ) {
              offX[i] = 0;
              offY[i] = 0;
              velX[i] = 0;
              velY[i] = 0;
            } else {
              offX[i] = nextX;
              offY[i] = nextY;
              velX[i] = nextVx;
              velY[i] = nextVy;
            }
          }
        }
      }

      // A finished sheet would be a dead toy, so it refills itself, starting
      // from the last bubble to go. It takes a pop to finish one: when showing
      // the controls leaves only popped bubbles in view, nothing happens.
      if (whole > 0) {
        spent = false;
        refillIn = -1;
      }
      if (waveLeft > 0) {
        waveLeft -= dt;
      } else if (refillIn < 0) {
        if (spent) refillIn = 0.7;
      } else {
        refillIn -= dt;
        if (refillIn <= 0) {
          refillIn = -1;
          spent = false;
          startWave(lastPopX, lastPopY, true);
        }
      }
    };

    const render = (alpha: number): void => {
      c2d.globalAlpha = 1;
      c2d.fillStyle = BACKGROUND;
      c2d.fillRect(0, 0, ctx.width, ctx.height);
      c2d.fillStyle = filmStyle;
      c2d.fillRect(0, 0, ctx.width, ctx.height);

      const slide = scrollVelocity * alpha * tick;
      const line = Math.max(1, ctx.dpr);
      const half = cell / 2;
      // A band of light drifting across the sheet, so it is never quite still.
      const sweep = ((ctx.time * 0.11) % 1.7) - 0.35;
      const across = 1 / (ctx.width * 0.8 + ctx.height * 0.6);

      for (let row = 0; row < viewRows; row++) {
        const baseY = rowY(row) + slide;
        if (baseY < -cell || baseY > ctx.height + cell) continue;
        const shift = stagger(row);
        for (let col = 0; col < viewCols; col++) {
          const i = row * cols + col;
          const x = originX + col * pitch + shift + offX[i];
          const y = baseY + offY[i];

          if (state[i] === FLAT) {
            c2d.drawImage(
              atlas,
              (POPPED + variant[i]) * cell,
              0,
              cell,
              cell,
              x - half,
              y - half,
              cell,
              cell,
            );
            const age = popAge[i];
            if (age < RING) {
              const t = age / RING;
              c2d.globalAlpha = (1 - t) * 0.65;
              c2d.lineWidth = line * (2.5 - 1.5 * t);
              c2d.strokeStyle = ringStyle;
              c2d.beginPath();
              c2d.arc(x, y, radius * (0.6 + 0.85 * t), 0, TAU);
              c2d.stroke();
              c2d.globalAlpha = 1;
            }
            continue;
          }

          const grown = grow[i];
          if (grown <= 0) continue;
          const squeeze = Math.min(1, press[i]);
          // A squeezed bubble spreads, because the air has to go somewhere.
          const size = half * (0.35 + 0.65 * easeOutBack(grown)) * (1 + 0.08 * squeeze);
          if (squeeze < 0.99) {
            c2d.globalAlpha = 1 - squeeze;
            c2d.drawImage(
              atlas,
              DOME * cell,
              0,
              cell,
              cell,
              x - size,
              y - size,
              size * 2,
              size * 2,
            );
          }
          if (squeeze > 0.01) {
            c2d.globalAlpha = squeeze;
            c2d.drawImage(
              atlas,
              PRESSED * cell,
              0,
              cell,
              cell,
              x - size,
              y - size,
              size * 2,
              size * 2,
            );
          }
          const glint = 1 - Math.abs((x * 0.8 + y * 0.6) * across - sweep) * 9;
          if (glint > 0.02 && grown >= 1) {
            c2d.globalAlpha = glint * 0.5 * (1 - squeeze);
            c2d.drawImage(
              atlas,
              GLINT * cell,
              0,
              cell,
              cell,
              x - size,
              y - size,
              size * 2,
              size * 2,
            );
          }
          c2d.globalAlpha = 1;
        }
      }
    };

    const instance: ToyInstance = {
      update,
      render,
      resize: allocate,
      dispose: () => {
        stopFresh();
        // The context is shared, so leave it running; only unplug this toy.
        master?.disconnect();
      },
    };
    return instance;
  },
});
