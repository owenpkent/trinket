import {
  clamp,
  damp,
  defineToy,
  fitCanvas,
  mazeDistances,
  mazeStepBack,
  beyond,
  wrap,
  TOP_BAR,
} from '@sdk';
import {
  INKS,
  createTracer,
  glowStroke,
  paintDot,
  paintFibres,
  paintPage,
  type Page,
  type Sheet,
  type Tracer,
} from './draw';
import { PAD, makeGrid, makePage } from './page';

/** How far the border rule and the maze are from the canvas edge, in CSS px. */
const RULE = 8;
const MARGIN = 20;
/** The longest way the pen will follow in one go, in cells. */
const REACH = 14;
/** How near a line, in corridors, a press still takes hold of it. */
const HOLD = 0.8;
/** A press that moves less than this, in CSS px, is a click that leaves the pen down. */
const CLICK = 5;
const HISTORY = 100;
/**
 * The lines a page holds. All but one are drawn again whenever the pen goes down
 * or up, so there has to be an end to them. After this many a new one takes the
 * place of the first, and undo gives that back.
 */
const MAX_LINES = 60;
/** Seconds the old page takes to make way for a new one. */
const TURN = 0.4;
/** Seconds the opening line takes to come in. */
const OPENING = 3.5;

/** A line that has been drawn. Never changed, so the history can share it. */
interface Line {
  cells: Int32Array;
  ink: number;
}

/** A line as cells in a buffer big enough to grow in. */
interface Path {
  cells: Int32Array;
  n: number;
  ink: number;
}

type Pen = 'up' | 'held' | 'free';

export default defineToy({
  id: 'maze-page',
  name: 'Maze Page',
  blurb: 'A printed maze on dark paper, traced with a line of light.',
  author: 'OK Studio',
  tags: ['2d', 'calm'],
  accent: '#f5c46b',
  shelfShape: 'round',
  surface: '2d',
  tickRate: 60,
  panel: 'column',
  controls: [
    {
      id: 'shape',
      type: 'select',
      label: 'Shape',
      default: 'round',
      options: [
        { value: 'round', label: 'Round' },
        { value: 'square', label: 'Square' },
        { value: 'hexagonal', label: 'Hexagonal' },
      ],
    },
    {
      id: 'size',
      type: 'range',
      label: 'Corridor',
      min: 16,
      max: 56,
      step: 2,
      default: 28,
      unit: 'px',
    },
    { id: 'twist', type: 'range', label: 'Winding', min: 0, max: 1, step: 0.1, default: 0.8 },
    { id: 'hint', type: 'toggle', label: 'Show the way', default: false },
    { id: 'undo', type: 'action', label: 'Undo' },
    { id: 'clean', type: 'action', label: 'Rub out the lines' },
    { id: 'fresh', type: 'action', label: 'New page' },
  ],

  setup(ctx) {
    const { c2d, pointer, params, rng } = ctx;

    const buffer = (): [HTMLCanvasElement, CanvasRenderingContext2D] => {
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Maze Page: could not create a 2D buffer.');
      return [canvas, context];
    };
    /* The printed page, the finished lines, and the page being left. */
    const [paper, paperCtx] = buffer();
    const [done, doneCtx] = buffer();
    const [old, oldCtx] = buffer();
    const [fibres] = buffer();
    paintFibres(fibres, rng);
    const dots = INKS.map((ink) => {
      const [sprite] = buffer();
      paintDot(sprite, ink);
      return sprite;
    });

    /* The maze, and what is sized to it. All replaced together by newMaze. */
    let page!: Page;
    let tracer!: Tracer;
    let live: Path = { cells: new Int32Array(1), n: 0, ink: 0 };
    /* What is on screen of the line in hand, which eases along after it. */
    let drawn = new Int32Array(1);
    let drawnN = 0;
    let shown = 0;
    let solution = new Int32Array(1);
    let solutionN = 0;
    let hintPath = new Path2D();
    /* Scratch for following the cursor, so a tick allocates nothing. */
    let seen = new Int32Array(1);
    let depth = new Int32Array(1);
    let from = new Int32Array(1);
    let queue = new Int32Array(1);
    let route = new Int32Array(1);
    let stamp = 0;

    /** Lines in the order they were drawn. With the pen up, the last is the one in hand. */
    let lines: Line[] = [];
    let history: Line[][] = [];
    let pen: Pen = 'up';
    /** The lines as they were when the pen went down, and the one it picked up. */
    let before: Line[] = [];
    let carried: Line | null = null;
    let ink = 0;
    let moved = 0;
    let atX = 0;
    let atY = 0;
    let wasSecondary = false;
    /** The cursor has left the canvas with the pen still down. */
    let away = false;

    let opening = false;
    let openingSpeed = 1;
    let joinedBefore = false;
    /** Seconds into the light running along a joined line, or -1. */
    let run = -1;
    let hint = params.bool('hint') ? 1 : 0;
    let breath = 0;
    let turning = 1;
    /** Whether the finished lines need painting again. */
    let stale = true;
    let made = '';

    const sheet: Sheet = {
      width: 1,
      height: 1,
      left: 0,
      top: 0,
      right: 1,
      bottom: 1,
      unit: 1,
      scale: 1,
      ox: 0,
      oy: 0,
    };

    const settings = (): string =>
      `${params.str('shape')}/${params.num('size')}/${params.num('twist')}`;

    const layout = (): void => {
      const { width, height, dpr } = ctx;
      const { grid } = page;
      const fit = fitCanvas(ctx, grid.width + 2 * PAD, grid.height + 2 * PAD, MARGIN, grid.curved);
      sheet.width = width;
      sheet.height = height;
      sheet.unit = dpr;
      sheet.left = RULE * dpr;
      sheet.top = Math.min(TOP_BAR * dpr, height / 2);
      sheet.right = width - RULE * dpr;
      sheet.bottom = height - RULE * dpr;
      sheet.scale = Math.max(0.5, fit.scale);
      sheet.ox = fit.x;
      sheet.oy = fit.y;
      for (const canvas of [paper, done]) {
        canvas.width = width;
        canvas.height = height;
      }
      paintPage(paperCtx, sheet, page, fibres);
      stale = true;
    };

    /** The line in hand: the one under the pen, or else the last drawn. */
    const current = (): Line | Path | undefined => (pen === 'up' ? lines[lines.length - 1] : live);
    const lengthOf = (line: Line | Path): number => ('n' in line ? line.n : line.cells.length);
    const joins = (cells: Int32Array, n: number): boolean => {
      let a = false;
      let b = false;
      for (let i = 0; i < n; i++) {
        if (cells[i] === page.gaps[0].cell) a = true;
        else if (cells[i] === page.gaps[1].cell) b = true;
      }
      return a && b;
    };

    /** Put the line in hand on screen at once, with nothing left to ease. */
    const settle = (): void => {
      const line = current();
      drawnN = line ? lengthOf(line) : 0;
      if (line) drawn.set(line.cells.subarray(0, drawnN));
      shown = drawnN > 0 ? tracer.last(drawn, drawnN) : 0;
      joinedBefore = joins(drawn, drawnN);
      run = -1;
      opening = false;
      stale = true;
    };

    const newMaze = (turn: boolean): void => {
      if (turn) {
        old.width = ctx.width;
        old.height = ctx.height;
        compose(oldCtx);
        turning = 0;
      }
      made = settings();
      const shape = params.str('shape');
      const { dpr } = ctx;
      const round = shape === 'round';
      const space = fitCanvas(ctx, round ? 1 : ctx.width, round ? 1 : ctx.height, MARGIN, round);
      const grid = makeGrid(shape, params.num('size'), space.width / dpr, space.height / dpr);
      page = makePage(grid, rng, params.num('twist'));
      const { open, gaps } = page;
      const [a, b] = [gaps[0].cell, gaps[1].cell];
      const distances = new Int32Array(grid.count);
      tracer = createTracer(page);

      live = { cells: new Int32Array(grid.count), n: 0, ink };
      drawn = new Int32Array(grid.count);
      solution = new Int32Array(grid.count);
      seen = new Int32Array(grid.count);
      depth = new Int32Array(grid.count);
      from = new Int32Array(grid.count);
      queue = new Int32Array(grid.count);
      route = new Int32Array(grid.count);
      stamp = 0;

      mazeDistances(grid, open, b, distances);
      solutionN = 0;
      for (let cell = a; cell >= 0; cell = mazeStepBack(grid, open, distances, cell)) {
        solution[solutionN++] = cell;
      }
      hintPath = new Path2D();
      tracer.trace(
        hintPath,
        solution,
        solutionN,
        tracer.first(solution),
        tracer.last(solution, solutionN),
      );

      /* The page opens with a line already on its way in from the first gap. */
      const quarter = Math.min(solutionN, Math.max(2, Math.round(solutionN / 4)));
      lines = [{ cells: solution.slice(0, quarter), ink }];
      history = [];
      pen = 'up';
      settle();
      opening = true;
      shown = Math.min(0.6, quarter - 1);
      openingSpeed = Math.max(1.5, quarter / OPENING);
      layout();
    };

    /* What the pen does. */

    const remember = (state: Line[]): void => {
      history.push(state);
      if (history.length > HISTORY) history.shift();
    };

    /** Lift the pen, keeping what it drew. A click that changed nothing is no step. */
    const lift = (): void => {
      if (pen === 'up') return;
      pen = 'up';
      stale = true;
      const same =
        carried !== null &&
        carried.ink === live.ink &&
        carried.cells.length === live.n &&
        carried.cells.every((cell, i) => live.cells[i] === cell);
      if (same) {
        lines.push(carried as Line);
        return;
      }
      const atGap = page.gaps.some((gap) => gap.cell === live.cells[0]);
      // A dot in the middle of the page is a click and not a line.
      if (live.n > 1 || atGap) {
        lines.push({ cells: live.cells.slice(0, live.n), ink: live.ink });
        if (lines.length > MAX_LINES) lines.shift();
      } else if (!carried) {
        lines = before;
        settle();
        return;
      }
      remember(before);
    };

    const push = (cell: number): void => {
      if (live.n > 1 && live.cells[live.n - 2] === cell) live.n--;
      else if (live.cells[live.n - 1] !== cell && live.n < live.cells.length) {
        live.cells[live.n++] = cell;
      }
    };

    /** Take the line towards a place on the canvas, through open corridors only. */
    const follow = (px: number, py: number): void => {
      const { grid, open } = page;
      const x = (px - sheet.ox) / sheet.scale;
      const y = (py - sheet.oy) / sheet.scale;
      const tip = live.cells[live.n - 1];
      const target = grid.at(x, y);
      if (target === tip) return;
      stamp++;
      seen[tip] = stamp;
      depth[tip] = 0;
      queue[0] = tip;
      let end = 1;
      let nearest = tip;
      // It must gain a little, or a shaky hand on a boundary would make it hunt.
      let gap = Math.max(0, Math.hypot(grid.x[tip] - x, grid.y[tip] - y) - 0.08);
      for (let i = 0; i < end; i++) {
        const cell = queue[i];
        if (depth[cell] >= REACH) continue;
        for (const wall of grid.around[cell]) {
          const other = beyond(grid.walls[wall], cell);
          if (!open[wall] || other < 0 || seen[other] === stamp) continue;
          seen[other] = stamp;
          depth[other] = depth[cell] + 1;
          from[other] = cell;
          queue[end++] = other;
          const d = Math.hypot(grid.x[other] - x, grid.y[other] - y);
          if (d < gap) {
            gap = d;
            nearest = other;
          }
        }
      }
      const goal = target >= 0 && seen[target] === stamp ? target : nearest;
      let steps = 0;
      for (let cell = goal; cell !== tip; cell = from[cell]) route[steps++] = cell;
      while (steps > 0) push(route[--steps]);
    };

    /** Follow a movement of the hand closely enough that no corner is skipped. */
    const sweep = (x0: number, y0: number, x1: number, y1: number): void => {
      const steps = clamp(Math.ceil(Math.hypot(x1 - x0, y1 - y0) / (0.4 * sheet.scale)), 1, 400);
      for (let i = 1; i <= steps; i++) {
        follow(x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps);
      }
      atX = x1;
      atY = y1;
    };

    /** Put the pen down: on the line in hand if the press is at it, else on a new one. */
    const press = (px: number, py: number): void => {
      const { grid, gaps } = page;
      const x = (px - sheet.ox) / sheet.scale;
      const y = (py - sheet.oy) / sheet.scale;
      let cell = grid.at(x, y);
      const line = lines[lines.length - 1];
      let keep = -1;
      if (line) {
        const cells = line.cells;
        const gapTo = (i: number): number => Math.hypot(grid.x[cells[i]] - x, grid.y[cells[i]] - y);
        if (cell >= 0) keep = cells.indexOf(cell);
        if (keep < 0 && gapTo(cells.length - 1) <= HOLD) keep = cells.length - 1;
        if (keep < 0) {
          let best = HOLD;
          for (let i = 0; i < cells.length; i++) {
            if (gapTo(i) <= best) {
              best = gapTo(i);
              keep = i;
            }
          }
        }
      }
      // A press on an arrowhead starts at its gap.
      if (keep < 0 && cell < 0) {
        const gap = gaps.find((g) => Math.hypot(g.x - x, g.y - y) <= 1.2);
        if (gap) cell = gap.cell;
      }
      if (keep < 0 && cell < 0) return;

      // The screen still shows the old line, so a cut eases back and does not jump.
      opening = false;
      before = lines.slice();
      stale = true;
      if (keep >= 0 && line) {
        lines.pop();
        carried = line;
        live.ink = line.ink;
        live.n = keep + 1;
        live.cells.set(line.cells.subarray(0, live.n));
        shown = Math.min(shown, tracer.last(drawn, drawnN));
      } else {
        carried = null;
        live.ink = ink;
        live.n = 1;
        live.cells[0] = cell;
        drawn[0] = cell;
        drawnN = 1;
        shown = 0;
        joinedBefore = false;
        run = -1;
      }
      pen = 'held';
      away = false;
      moved = 0;
      atX = px;
      atY = py;
      follow(px, py);
    };

    const undo = (): void => {
      lift();
      const state = history.pop();
      if (!state) return;
      lines = state;
      settle();
    };

    const rubOut = (): void => {
      lift();
      if (lines.length === 0) return;
      remember(lines);
      lines = [];
      settle();
    };

    /** Bring what is on screen towards the line in hand, along the corridors. */
    const ease = (dt: number): void => {
      const line = current();
      if (!line) return;
      const n = lengthOf(line);
      let common = 0;
      while (common < n && common < drawnN && drawn[common] === line.cells[common]) common++;
      // What is no longer part of the line has to be drawn back first.
      const back = common < drawnN && common > 0 && shown > common - 1;
      if (!back) {
        drawn.set(line.cells.subarray(0, n));
        drawnN = n;
      }
      const target = back ? common - 1 : tracer.last(drawn, drawnN);
      const gap = Math.abs(target - shown);
      const speed = opening ? openingSpeed : Math.max(8, gap * 16);
      shown += clamp(target - shown, -speed * dt, speed * dt);
      if (back) return;
      if (shown === target) opening = false;

      const joined = joins(drawn, drawnN);
      if (!joined) {
        joinedBefore = false;
        run = -1;
      } else if (!joinedBefore && shown === target) {
        joinedBefore = true;
        run = 0;
      }
    };

    /* Drawing. */

    const inMaze = (c: CanvasRenderingContext2D): void => {
      c.setTransform(sheet.scale, 0, 0, sheet.scale, sheet.ox, sheet.oy);
      c.globalCompositeOperation = 'lighter';
    };

    const drawLine = (
      c: CanvasRenderingContext2D,
      cells: Int32Array,
      n: number,
      inkAt: number,
      strength: number,
      upTo = tracer.last(cells, n),
    ): void => {
      c.beginPath();
      tracer.trace(c, cells, n, tracer.first(cells), upTo);
      glowStroke(c, INKS[inkAt], strength);
    };

    const paintDone = (): void => {
      stale = false;
      doneCtx.setTransform(1, 0, 0, 1, 0, 0);
      doneCtx.clearRect(0, 0, done.width, done.height);
      inMaze(doneCtx);
      // With the pen up the last line is drawn live.
      const count = pen === 'up' ? lines.length - 1 : lines.length;
      for (let i = 0; i < count; i++) {
        const { cells, ink: inkAt } = lines[i];
        drawLine(doneCtx, cells, cells.length, inkAt, joins(cells, cells.length) ? 0.82 : 0.6);
      }
    };

    /** Everything on the page but the pen. */
    const compose = (c: CanvasRenderingContext2D): void => {
      if (stale) paintDone();
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalCompositeOperation = 'source-over';
      c.globalAlpha = 1;
      c.drawImage(paper, 0, 0);

      if (hint > 0.01) {
        c.setTransform(sheet.scale, 0, 0, sheet.scale, sheet.ox, sheet.oy);
        c.strokeStyle = '#d9d1bd';
        c.lineWidth = 0.09;
        c.lineCap = 'round';
        c.setLineDash([0.001, 0.3]);
        c.globalAlpha = 0.42 * hint;
        c.stroke(hintPath);
        c.setLineDash([]);
        c.globalAlpha = 1;
        c.setTransform(1, 0, 0, 1, 0, 0);
      }

      c.globalCompositeOperation = 'lighter';
      c.drawImage(done, 0, 0);

      const line = current();
      if (line && drawnN > 0) {
        inMaze(c);
        const lit = joinedBefore;
        const strength = (pen === 'up' ? 0.86 : 1) * (lit ? 1.18 : 1);
        drawLine(c, drawn, drawnN, line.ink, strength, shown);

        if (run >= 0) {
          const seconds = clamp(drawnN / 14, 1.6, 3.5);
          const t = run / seconds;
          const start = tracer.first(drawn);
          const stop = tracer.last(drawn, drawnN);
          // Always from the first gap to the second, whichever way it was drawn.
          let forward = true;
          for (let i = 0; i < drawnN; i++) {
            if (drawn[i] === page.gaps[0].cell) break;
            if (drawn[i] === page.gaps[1].cell) {
              forward = false;
              break;
            }
          }
          const along = -3 + t * (stop - start + 6);
          const centre = forward ? start + along : stop - along;
          for (const half of [3, 1.8, 0.8]) {
            const a = Math.max(start, centre - half);
            const b = Math.min(stop, centre + half);
            if (b <= a) continue;
            c.beginPath();
            tracer.trace(c, drawn, drawnN, a, b);
            glowStroke(c, INKS[line.ink], 0.5);
          }
        }

        const tip = tracer.at(drawn, drawnN, shown);
        const pulse = pen === 'up' ? 0.5 + 0.5 * Math.sin(breath * 1.7) : 0.8;
        const size = 0.95 + 0.35 * pulse;
        c.globalAlpha = 0.45 + 0.4 * pulse;
        c.drawImage(dots[line.ink], tip.x - size / 2, tip.y - size / 2, size, size);
        c.globalAlpha = 1;
      }
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalCompositeOperation = 'source-over';
    };

    newMaze(false);

    const stops = [
      params.onAction('undo', undo),
      params.onAction('clean', rubOut),
      params.onAction('fresh', () => newMaze(true)),
    ];

    return {
      update(dt) {
        if (settings() !== made) newMaze(true);
        breath += dt;
        turning = Math.min(1, turning + dt / TURN);
        hint = damp(hint, params.bool('hint') ? 1 : 0, 5, dt);

        if (pointer.notches !== 0) {
          ink = wrap((pen === 'up' ? ink : live.ink) + pointer.notches, INKS.length);
          if (pen !== 'up') live.ink = ink;
        }

        if (pointer.stroke.secondary && !wasSecondary) undo();
        wasSecondary = pointer.secondary;

        if (pointer.pressed) {
          if (pen === 'free') {
            if (!away) sweep(atX, atY, pointer.pressX, pointer.pressY);
            lift();
          } else {
            lift();
            press(pointer.pressX, pointer.pressY);
          }
        }
        if (pen === 'held') {
          const { stroke } = pointer;
          // The last piece of a drag arrives on the tick the button is up.
          if (stroke.active && stroke.primary) {
            sweep(stroke.fromX, stroke.fromY, stroke.toX, stroke.toY);
            const far = Math.hypot(stroke.toX - pointer.pressX, stroke.toY - pointer.pressY);
            moved = Math.max(moved, far / ctx.dpr);
          }
          if (!pointer.primary) {
            if (moved < CLICK) pen = 'free';
            else lift();
          }
        } else if (pen === 'free' && !pointer.inside) {
          away = true;
        } else if (pen === 'free' && (pointer.x !== atX || pointer.y !== atY)) {
          // Back from the controls, it goes on from here, not along the way between.
          if (away) sweep(pointer.x, pointer.y, pointer.x, pointer.y);
          else sweep(atX, atY, pointer.x, pointer.y);
          away = false;
        }

        ease(dt);
        if (run >= 0) {
          run += dt;
          if (run > clamp(drawnN / 14, 1.6, 3.5)) run = -1;
        }
      },

      render() {
        compose(c2d);
        if (turning < 1) {
          // The old page slides a little to the left as it fades.
          const t = turning * turning * (3 - 2 * turning);
          c2d.globalAlpha = 1 - t;
          c2d.drawImage(old, -t * 36 * ctx.dpr, 0, ctx.width, ctx.height);
          c2d.globalAlpha = 1;
        }
        if (pointer.inside) {
          const size = 22 * ctx.dpr;
          const inkAt = pen === 'up' ? ink : live.ink;
          c2d.globalAlpha = pen === 'up' ? 0.75 : 1;
          c2d.drawImage(dots[inkAt], pointer.x - size / 2, pointer.y - size / 2, size, size);
          c2d.globalAlpha = 1;
        }
      },

      resize() {
        layout();
      },

      picture() {
        const { grid } = page;
        const edge = PAD + 1.2;
        const wide = grid.width + 2 * edge;
        const high = grid.height + 2 * edge;
        const scale = 2400 / Math.max(wide, high);
        const [canvas, c] = buffer();
        canvas.width = Math.round(wide * scale);
        canvas.height = Math.round(high * scale);
        const unit = scale / 28;
        const inset = 0.45 * scale;
        const print: Sheet = {
          width: canvas.width,
          height: canvas.height,
          left: inset,
          top: inset,
          right: canvas.width - inset,
          bottom: canvas.height - inset,
          unit,
          scale,
          ox: canvas.width / 2,
          oy: canvas.height / 2,
        };
        paintPage(c, print, page, fibres);
        c.setTransform(scale, 0, 0, scale, print.ox, print.oy);
        c.globalCompositeOperation = 'lighter';
        for (const { cells, ink: inkAt } of lines) {
          drawLine(c, cells, cells.length, inkAt, joins(cells, cells.length) ? 1 : 0.82);
        }
        if (pen !== 'up') drawLine(c, live.cells, live.n, live.ink, 0.9);
        return canvas;
      },

      dispose() {
        for (const stop of stops) stop();
      },
    };
  },
});
