import {
  carveMaze,
  clamp,
  damp,
  defineToy,
  fitCanvas,
  lerp,
  openDeadEnds,
  smoothstep,
  squareMaze,
  type ToyInstance,
} from '@sdk';

import { WALL_HEIGHT, createArt, type Frame, type Wood } from './art';
import {
  MAX_MARBLES,
  MAX_TILT,
  RADIUS,
  createBoard,
  createMarble,
  freeCell,
  insideX,
  insideY,
  rollMarbles,
  turnMarble,
  type Board,
  type Hit,
  type Marble,
} from './marbles';
import { createBoardSound } from './sound';

const ACCENT = '#d9a066';

/** The frame, as a share of a corridor, on each side of the floor. */
const RIM = 0.4;
/** How long the walls take to sink, and again to rise. */
const SINK_TIME = 0.35;
/** A press that moves less than this, in CSS pixels, is a click. */
const CLICK_SLOP = 5;
/** The middle of the board, as a share of its half size, where it rests level. */
const DEAD_ZONE = 0.08;
/** How fast the board follows the cursor: low enough that it has weight. */
const TILT_RATE = 5;
/** Seconds a set-down marble takes to reach the floor. */
const FALL_TIME = 0.16;
/** The knock of a marble set down, in corridors per second. */
const SET_DOWN = 2.6;

export default defineToy({
  id: 'marble-maze',
  name: 'Marble Maze',
  blurb:
    'Tilt the box with the mouse. Pick marbles up, right click for more, click for a new maze.',
  author: 'OK Studio',
  tags: ['2d', 'tactile', 'calm'],
  accent: ACCENT,
  surface: '2d',
  tickRate: 60,
  panel: 'dials',
  controls: [
    { id: 'balls', type: 'range', label: 'Marbles', min: 1, max: MAX_MARBLES, step: 1, default: 3 },
    {
      id: 'size',
      type: 'range',
      label: 'Corridor',
      min: 36,
      max: 96,
      step: 4,
      default: 60,
      unit: 'px',
    },
    {
      id: 'open',
      type: 'range',
      label: 'Openness',
      min: 0,
      max: 1,
      step: 0.1,
      default: 0.6,
      help: 'How many dead ends are knocked through, which makes loops.',
    },
    {
      id: 'wood',
      type: 'select',
      label: 'Wood',
      default: 'walnut',
      options: [
        { value: 'walnut', label: 'Walnut' },
        { value: 'oak', label: 'Oak' },
        { value: 'slate', label: 'Slate' },
      ],
    },
    {
      id: 'volume',
      type: 'range',
      label: 'Volume',
      min: 0,
      max: 100,
      step: 5,
      default: 50,
      unit: '%',
      help: 'The rolling and the knocks. Slide it to zero for silence.',
    },
    { id: 'fresh', type: 'action', label: 'New maze' },
  ],

  setup(ctx) {
    const { c2d, pointer, params, rng } = ctx;
    const art = createArt(rng);
    const sound = createBoardSound(rng);

    /** Every marble there can be, made once. Those in play are in `live`, oldest first. */
    const spare: Marble[] = Array.from({ length: MAX_MARBLES }, createMarble);
    const live: Marble[] = [];

    const frame: Frame = { cell: 1, x: 0, y: 0, width: 1, height: 1, rim: 0 };
    /** Set the box in the middle of its room, at the largest whole size. */
    const place = (columns: number, rows: number): void => {
      const fit = fitCanvas(ctx, columns + 2 * RIM, rows + 2 * RIM);
      const cell = Math.max(1, fit.scale);
      frame.cell = cell;
      frame.width = Math.round(columns * cell);
      frame.height = Math.round(rows * cell);
      frame.rim = Math.round(RIM * cell);
      frame.x = Math.round(fit.x - frame.width / 2);
      frame.y = Math.round(fit.y - frame.height / 2);
    };

    /** A maze of as many cells of the chosen size as the window holds. */
    const makeBoard = (): Board => {
      const size = params.num('size') * ctx.dpr;
      const space = fitCanvas(ctx, ctx.width, ctx.height);
      // Never fewer cells than there can be marbles.
      const columns = clamp(Math.floor(space.width / size - 2 * RIM), 4, 64);
      const rows = clamp(Math.floor(space.height / size - 2 * RIM), 3, 40);
      const grid = squareMaze(columns, rows);
      const open = carveMaze(grid, rng, 0.6);
      openDeadEnds(grid, open, rng, params.num('open'));
      return createBoard(grid, open, columns, rows);
    };

    let board = makeBoard();
    let wood = params.str('wood');
    let size = params.num('size');
    let openness = params.num('open');

    const relayout = (): void => {
      place(board.columns, board.rows);
      art.paint(board, frame, ctx.width, ctx.height, ctx.dpr);
    };
    art.setWood(wood as Wood);
    relayout();

    /* The tilt, in radians, and the tilt a tick ago. */
    let time = 0;
    const swayX = (t: number): number => MAX_TILT * 0.45 * Math.sin(t * 0.9 + 0.7);
    const swayY = (t: number): number => MAX_TILT * 0.4 * Math.sin(t * 0.63 + 2.1);
    let tiltX = swayX(0);
    let tiltY = swayY(0);
    let lastTiltX = tiltX;
    let lastTiltY = tiltY;
    /** How far the walls stand, 0 to 1. */
    let rise = 1;
    let lastRise = 1;
    let sinking = false;
    let rising = false;
    /** Whether the user has done anything here. Until then it sways, in silence. */
    let touched = false;

    let held: Marble | null = null;
    let gripX = 0;
    let gripY = 0;
    /** A left press on bare board, which is a click if it stays put. */
    let clicking = false;
    let strayed = 0;
    let wasSecondary = false;
    const hit: Hit = { strength: 0, marble: false, delay: 0 };

    const toBoardX = (px: number): number => (px - frame.x - frame.width / 2) / frame.cell;
    const toBoardY = (py: number): number => (py - frame.y - frame.height / 2) / frame.cell;
    const onBox = (px: number, py: number): boolean =>
      px >= frame.x - frame.rim &&
      px <= frame.x + frame.width + frame.rim &&
      py >= frame.y - frame.rim &&
      py <= frame.y + frame.height + frame.rim;

    const setAt = (m: Marble, cell: number): void => {
      m.home = cell;
      m.lastCell = cell;
      m.x = m.px = board.grid.x[cell];
      m.y = m.py = board.grid.y[cell];
      m.vx = 0;
      m.vy = 0;
    };

    /** Put a marble into play near a place, dropped from a little above it. */
    const add = (x: number, y: number, drop: boolean): void => {
      const m = spare.pop();
      if (!m) return;
      setAt(m, freeCell(board, live, m, x, y, rising));
      m.lift = drop ? 1 : 0;
      m.falling = drop;
      m.landed = 1;
      // Any way up, so that no two look alike.
      turnMarble(m, rng.range(-2, 2), rng.range(-2, 2));
      live.push(m);
    };

    const match = (count: number, drop: boolean): void => {
      while (live.length < count) {
        add(
          rng.range(-board.columns / 2, board.columns / 2),
          rng.range(-board.rows / 2, board.rows / 2),
          drop,
        );
      }
      while (live.length > count) {
        const m = live.pop();
        if (!m) break;
        if (held === m) held = null;
        spare.push(m);
      }
    };
    match(Math.round(params.num('balls')), false);

    const rebuild = (): void => {
      sinking = true;
      rising = false;
    };

    /** The walls are flat: change the maze under the marbles. */
    const swap = (): void => {
      const old = board;
      board = makeBoard();
      // A new size of grid keeps every marble in the same part of the box.
      const sx = board.columns / old.columns;
      const sy = board.rows / old.rows;
      for (const m of live) {
        m.x = m.px = insideX(board, m.x * sx);
        m.y = m.py = insideY(board, m.y * sy);
        m.lastCell = Math.max(0, board.grid.at(m.x, m.y));
        m.home = -1;
      }
      for (const m of live) m.home = freeCell(board, live, m, m.x, m.y, true);
      if (board.columns === old.columns && board.rows === old.rows) art.paintWalls(board, frame);
      else relayout();
    };

    const stopFresh = params.onAction('fresh', () => {
      touched = true;
      rebuild();
    });

    /** The marble at a place on the canvas, or null. */
    const pick = (px: number, py: number): Marble | null => {
      const x = toBoardX(px);
      const y = toBoardY(py);
      // A small marble is still easy to take hold of.
      const reach = Math.max(1.3 * RADIUS, (14 * ctx.dpr) / frame.cell);
      let best: Marble | null = null;
      let nearest = reach;
      for (const m of live) {
        const d = Math.hypot(m.x - x, m.y - y);
        if (d < nearest) {
          nearest = d;
          best = m;
        }
      }
      return best;
    };

    const handle = (): void => {
      const { stroke } = pointer;
      if (stroke.active || pointer.notches !== 0 || (pointer.inside && pointer.speed > 0)) {
        touched = true;
      }

      if (pointer.pressed && !held) {
        held = pick(pointer.pressX, pointer.pressY);
        if (held) {
          held.falling = false;
          held.vx = 0;
          held.vy = 0;
          gripX = toBoardX(pointer.pressX) - held.x;
          gripY = toBoardY(pointer.pressY) - held.y;
          clicking = false;
        } else {
          clicking = onBox(pointer.pressX, pointer.pressY);
          strayed = 0;
        }
        touched = true;
      }

      if (held) {
        held.x = insideX(board, toBoardX(stroke.toX) - gripX);
        held.y = insideY(board, toBoardY(stroke.toY) - gripY);
        if (!pointer.primary) {
          held.home = freeCell(board, live, held, held.x, held.y, rising);
          held.lastCell = held.home;
          held.falling = true;
          held = null;
        }
      } else if (clicking) {
        if (stroke.active && stroke.primary) {
          strayed = Math.max(
            strayed,
            Math.hypot(stroke.toX - pointer.pressX, stroke.toY - pointer.pressY),
          );
        }
        if (!pointer.primary) {
          clicking = false;
          if (strayed < CLICK_SLOP * ctx.dpr && !sinking) rebuild();
        }
      }

      const secondary = stroke.active && stroke.secondary;
      if (secondary && !wasSecondary && onBox(stroke.fromX, stroke.fromY)) {
        const x = toBoardX(stroke.fromX);
        const y = toBoardY(stroke.fromY);
        if (live.length >= MAX_MARBLES) {
          // Full: the oldest one that is not in the hand moves here instead.
          const index = live[0] === held ? 1 : 0;
          const [m] = live.splice(index, 1);
          spare.push(m);
        }
        add(x, y, true);
        params.set('balls', live.length);
      }
      wasSecondary = secondary;

      if (pointer.notches !== 0) {
        const next = clamp(live.length - Math.sign(pointer.notches), 1, MAX_MARBLES);
        params.set('balls', next);
      }
    };

    const tilt = (dt: number): void => {
      let x = 0;
      let y = 0;
      if (!touched) {
        x = swayX(time);
        y = swayY(time);
      } else if (pointer.inside) {
        const nx = (pointer.x - frame.x - frame.width / 2) / (frame.width / 2 + frame.rim);
        const ny = (pointer.y - frame.y - frame.height / 2) / (frame.height / 2 + frame.rim);
        const off = Math.hypot(nx, ny);
        if (off > DEAD_ZONE) {
          const share = (MAX_TILT * Math.min(1, (off - DEAD_ZONE) / (1 - DEAD_ZONE))) / off;
          x = nx * share;
          y = ny * share;
        }
      }
      tiltX = damp(tiltX, x, TILT_RATE, dt);
      tiltY = damp(tiltY, y, TILT_RATE, dt);
    };

    const update = (dt: number): void => {
      time += dt;
      lastTiltX = tiltX;
      lastTiltY = tiltY;
      lastRise = rise;
      for (const m of live) {
        m.px = m.x;
        m.py = m.y;
        m.landed += dt;
      }

      if (params.str('wood') !== wood) {
        wood = params.str('wood');
        art.setWood(wood as Wood);
        relayout();
      }
      if (params.num('size') !== size || params.num('open') !== openness) {
        size = params.num('size');
        openness = params.num('open');
        rebuild();
      }

      handle();
      match(Math.round(params.num('balls')), true);
      tilt(dt);

      if (sinking) {
        rise = Math.max(0, rise - dt / SINK_TIME);
        if (rise === 0) {
          swap();
          sinking = false;
          rising = true;
          lastRise = 0;
        }
      } else if (rising) {
        rise = Math.min(1, rise + dt / SINK_TIME);
        rising = rise < 1;
      }

      hit.strength = 0;
      rollMarbles(board, live, held, tiltX, tiltY, rise, rising, dt, hit);

      let speed = 0;
      for (const m of live) {
        if (m === held) {
          m.lift = damp(m.lift, 1, 16, dt);
        } else if (m.falling) {
          m.x = damp(m.x, board.grid.x[m.home], 18, dt);
          m.y = damp(m.y, board.grid.y[m.home], 18, dt);
          m.lift -= dt / FALL_TIME;
          if (m.lift <= 0) {
            m.lift = 0;
            m.falling = false;
            m.landed = 0;
            if (SET_DOWN > hit.strength) {
              hit.strength = SET_DOWN;
              hit.marble = false;
              hit.delay = 0;
            }
          }
        } else {
          const dx = m.x - m.px;
          const dy = m.y - m.py;
          turnMarble(m, dx, dy);
          speed += Math.hypot(dx, dy) / dt;
        }
      }

      const volume = params.num('volume') / 100;
      sound.tick(volume, touched ? speed : 0);
      if (touched && hit.strength > 0) sound.clack(hit.marble, hit.strength, hit.delay, volume);
    };

    /** A marble and its shadow, higher and softer when the hand has it. */
    const drawOne = (m: Marble, alpha: number, offX: number, offY: number): void => {
      const { cell } = frame;
      const r = RADIUS * cell;
      const x = frame.x + frame.width / 2 + (m === held ? m.x : lerp(m.px, m.x, alpha)) * cell;
      const y = frame.y + frame.height / 2 + (m === held ? m.y : lerp(m.py, m.y, alpha)) * cell;
      const up = m.lift;
      const bounce = m.landed < 0.4 ? 0.13 * Math.exp(-m.landed * 12) * Math.sin(m.landed * 34) : 0;
      // Away from the lamp, and further the higher it is.
      const wide = r * (2.7 + 1.3 * up);
      c2d.globalAlpha = 0.85 - 0.35 * up;
      c2d.drawImage(
        art.shadow,
        x - wide / 2 + r * (0.3 + 0.9 * up) - offX * 0.15,
        y - wide / 2 + r * (0.38 + 1.2 * up) - offY * 0.15,
        wide,
        wide,
      );
      c2d.globalAlpha = 1;
      art.drawMarble(c2d, m, x, y - r * 0.35 * up, r, 1 + 0.25 * up - bounce);
    };

    const render = (alpha: number): void => {
      const { x, y, width: w, height: h, rim, cell } = frame;
      const pad = art.pad;
      const lean = lerp(lastTiltX, tiltX, alpha) / MAX_TILT;
      const nod = lerp(lastTiltY, tiltY, alpha) / MAX_TILT;
      const up = smoothstep(0, 1, lerp(lastRise, rise, alpha));
      // Where the top of a wall shows, from its foot: toward the low side, with
      // a touch of the near face showing even when level.
      const tall = WALL_HEIGHT * cell;
      const offX = tall * 0.6 * lean;
      const offY = tall * (0.55 * nod - 0.22);
      const wallAlpha = Math.min(1, up * 2.5);

      c2d.globalAlpha = 1;
      c2d.drawImage(art.base, 0, 0);

      c2d.save();
      c2d.beginPath();
      c2d.rect(x, y, w, h);
      c2d.clip();
      // Shadows fall away from the lamp, and swing as the box turns under it.
      c2d.globalAlpha = up;
      c2d.drawImage(
        art.shade,
        x - pad + (tall * 0.4 - offX * 0.45) * up,
        y - pad + (tall * 0.5 - (offY + tall * 0.22) * 0.45) * up,
      );
      if (wallAlpha > 0) {
        c2d.globalAlpha = wallAlpha;
        for (let k = 0; k < 5; k++) {
          const share = (k / 5) * up;
          c2d.drawImage(art.sides, x - pad + offX * share, y - pad + offY * share);
        }
      }
      for (const m of live) if (m.lift === 0) drawOne(m, alpha, offX, offY);
      if (wallAlpha > 0) {
        c2d.globalAlpha = wallAlpha;
        c2d.drawImage(art.tops, x - pad + offX * up, y - pad + offY * up);
      }
      c2d.restore();

      c2d.globalAlpha = 1;
      c2d.drawImage(art.rim, x - rim + offX * 0.5, y - rim + offY * 0.5);

      // The lamp stays put while the box turns, so its pool slides over the wood.
      c2d.save();
      c2d.beginPath();
      c2d.roundRect(
        x - rim + offX * 0.5,
        y - rim + offY * 0.5,
        w + 2 * rim,
        h + 2 * rim,
        rim * 0.7,
      );
      c2d.clip();
      const reach = 1.5 * Math.hypot(w, h);
      c2d.drawImage(
        art.lamp,
        x + w * (0.28 - 0.22 * lean) - reach,
        y + h * (0.22 - 0.22 * nod) - reach,
        reach * 2,
        reach * 2,
      );
      c2d.restore();

      // In the hand, or on the way down, a marble is above everything.
      for (const m of live) if (m.lift > 0) drawOne(m, alpha, offX, offY);
    };

    const instance: ToyInstance = {
      update,
      render,
      resize: relayout,
      dispose: () => {
        stopFresh();
        sound.dispose();
      },
    };
    return instance;
  },
});
