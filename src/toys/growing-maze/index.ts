import {
  TAU,
  beyond,
  clamp,
  copyCanvas,
  createCarver,
  damp,
  defineToy,
  fitCanvas,
  mazeDistances,
  mazeStepBack,
  smoothstep,
  tracePassage,
  traceWall,
  wallBetween,
  type MazeCarver,
  type MazeGrid,
} from '@sdk';

import { MARGIN, buildGrid, cellPath, measureCells } from './geometry';
import {
  CELLS_PER_SHADE,
  FLOOR_CSS,
  SHADES,
  WATERS,
  glowSprite,
  layer,
  waterColours,
} from './look';

const ACCENT = '#74d3d0';
/** Seconds the water takes from one cell to the next. */
const FLOW = 1 / 45;
/** Seconds the bright front takes to settle, and the warmth of new carving to cool. */
const FRONT_TIME = 0.8;
const WARM_TIME = 1.1;
/** Sizes of the two lists of things still glowing. The oldest are forgotten first. */
const WARM_ROOM = 512;
const FRONT_ROOM = 2048;

/** Share of a new maze that is carved before it is first seen. */
const PREFILL = 0.33;
/** Seconds a finished maze is left alone before it dissolves, and after a touch. */
const REST = 12;
const REST_TOUCHED = 60;
const DISSOLVE_TIME = 2;
/** A press that moves less than this many CSS pixels is a click. */
const CLICK_SLOP = 5;
const SIZE_MIN = 12;
const SIZE_MAX = 48;
const SIZE_STEP = 2;

export default defineToy({
  id: 'growing-maze',
  name: 'Growing Maze',
  blurb: 'Watch a maze carve itself. Drag to carve, click to pour water, right-drag to wall up.',
  author: 'OK Studio',
  tags: ['2d', 'calm'],
  accent: ACCENT,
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
        { value: 'hex', label: 'Hexagonal' },
      ],
    },
    {
      id: 'size',
      type: 'range',
      label: 'Corridor',
      min: SIZE_MIN,
      max: SIZE_MAX,
      step: SIZE_STEP,
      default: 22,
      unit: 'px',
      help: 'How wide the corridors are. The wheel changes it too, and starts a new maze.',
    },
    {
      id: 'speed',
      type: 'range',
      label: 'Speed',
      min: 5,
      max: 200,
      step: 5,
      default: 40,
      help: 'Cells carved each second.',
    },
    {
      id: 'twist',
      type: 'range',
      label: 'Winding',
      min: 0,
      max: 1,
      step: 0.1,
      default: 0.9,
      help: 'High for long winding corridors, low for many short branches. Takes effect on the next maze.',
    },
    { id: 'keep', type: 'toggle', label: 'Keep growing', default: true },
    { id: 'drain', type: 'action', label: 'Drain the water' },
    { id: 'again', type: 'action', label: 'Grow a new one' },
  ],

  setup(ctx) {
    const { c2d, pointer, params, rng } = ctx;

    /* Stone, floors and water in one layer; walls and their shadows over it. */
    const [ground, g] = layer();
    const [wallLayer, w] = layer();
    /* The water again at two pixels a cell, which blown up is its bloom. */
    const [bloom, b] = layer();
    /* What the ground looked like before a drain, to fade from. */
    const [ghost, gh] = layer();

    const { calm, bright } = waterColours();
    const frontSprites = WATERS.map(([red, green, blue]) =>
      glowSprite((red + 255) >> 1, (green + 255) >> 1, (blue + 255) >> 1),
    );
    const warmSprite = glowSprite(255, 170, 96);
    const tipSprite = glowSprite(255, 226, 184);

    /* The maze, and what is known of each cell. All replaced with a new maze. */
    let grid: MazeGrid;
    let carver: MazeCarver;
    let shape = '';
    let size = 0;
    let carved = new Uint8Array(0);
    /** Which drop's water a cell holds, or 0 for dry. A later drop flows over an earlier one. */
    let drop = new Int32Array(0);
    let travel = new Int32Array(0);
    let arrived = new Float64Array(0);
    /** The wet cells whose water has yet to move on, as a ring. */
    let queue = new Int32Array(0);
    let queued = new Uint8Array(0);
    let head = 0;
    let waiting = 0;
    let drops = 0;
    /** In rings, the angles each cell spans. */
    let spanFrom = new Float32Array(0);
    let spanTo = new Float32Array(0);
    /** The box round each cell, in corridors: left, top, right, bottom. */
    let boxes = new Float32Array(0);
    /* Scratch for redrawing the walls near a change. */
    let cellMark = new Int32Array(0);
    let wallMark = new Int32Array(0);
    let near = new Int32Array(0);
    let mark = 0;
    let distances = new Int32Array(0);

    /* Where the maze lies, in device pixels. */
    let unit = 1;
    let cx = 0;
    let cy = 0;

    let clock = 0;
    let owed = 0;
    let complete = false;
    let completedAt = 0;
    let touched = false;
    let touchedAt = 0;
    let dissolving = false;
    /** How much of the maze is showing, 0 to 1. */
    let shown = 1;
    let ghostly = 0;

    const warmCell = new Int32Array(WARM_ROOM);
    const warmAt = new Float64Array(WARM_ROOM).fill(-10);
    let warmNext = 0;
    const frontCell = new Int32Array(FRONT_ROOM);
    const frontAt = new Float64Array(FRONT_ROOM).fill(-10);
    let frontNext = 0;

    let tip = -1;
    let tipX = 0;
    let tipY = 0;
    let tipLight = 0;

    let start = 0;
    let spring = 0;
    let stale = true;
    let measuredAt = 0;
    let hovered = -1;
    let thread: Path2D | null = null;
    let threadLight = 0;
    let threadWanted = false;

    let pressing = false;
    let dragging = false;

    /* The ripple where a drop last landed. */
    let splash = 0;

    /* ----- Drawing into the layers, all in corridors. ----- */

    const inCorridors = (c: CanvasRenderingContext2D): void => {
      c.setTransform(unit, 0, 0, unit, cx, cy);
    };

    const shadeOf = (cell: number): number => Math.floor(travel[cell] / CELLS_PER_SHADE) % SHADES;

    /** Paint one carved or wet cell as it now is. */
    const paintCell = (cell: number): void => {
      const d = drop[cell];
      const p = (d - 1) % WATERS.length;
      inCorridors(g);
      g.fillStyle = d > 0 ? calm[p][shadeOf(cell)] : FLOOR_CSS;
      g.beginPath();
      cellPath(g, grid, shape, spanFrom, spanTo, cell, 0.6 / unit);
      g.fill();
      if (d > 0) {
        b.fillStyle = bright[p][shadeOf(cell)];
        b.beginPath();
        b.arc(
          (grid.x[cell] + grid.width / 2 + 1) * 2,
          (grid.y[cell] + grid.height / 2 + 1) * 2,
          1.1,
          0,
          TAU,
        );
        b.fill();
      }
    };

    const visible = (cell: number): boolean => cell >= 0 && (carved[cell] > 0 || drop[cell] > 0);

    /** Stroke the walls gathered in `near`: shadow first, then the lit edge and the line. */
    const strokeWalls = (walls: number): void => {
      const dpr = ctx.dpr;
      const trace = (): void => {
        w.beginPath();
        for (let i = 0; i < walls; i++) traceWall(w, grid.walls[near[i]]);
      };
      inCorridors(w);
      w.lineCap = 'round';
      trace();
      // Two widths of thin black make a shadow with a soft edge, without a blur.
      w.strokeStyle = 'rgba(0, 0, 6, 0.2)';
      w.lineWidth = 0.46;
      w.stroke();
      w.lineWidth = 0.25;
      w.stroke();
      const line = Math.max(dpr, unit * 0.085);
      const lift = Math.max(1, line * 0.5);
      w.setTransform(unit, 0, 0, unit, cx - lift, cy - lift);
      trace();
      w.strokeStyle = 'rgba(226, 240, 255, 0.34)';
      w.lineWidth = line / unit;
      w.stroke();
      inCorridors(w);
      trace();
      w.strokeStyle = '#8695b8';
      w.stroke();
    };

    /** Put a wall in `near` if it shows, once. Returns the new length. */
    const gather = (wall: number, length: number): number => {
      if (wallMark[wall] === mark) return length;
      wallMark[wall] = mark;
      const { a, b: other } = grid.walls[wall];
      if (carver.open[wall] || !(visible(a) || visible(other))) return length;
      near[length] = wall;
      return length + 1;
    };

    /** Redraw the walls in the box round two cells, after something there changed. */
    const redrawNear = (one: number, two: number): void => {
      const pad = 0.3;
      const left = Math.floor(cx + (Math.min(boxes[one * 4], boxes[two * 4]) - pad) * unit);
      const top = Math.floor(cy + (Math.min(boxes[one * 4 + 1], boxes[two * 4 + 1]) - pad) * unit);
      const right = Math.ceil(cx + (Math.max(boxes[one * 4 + 2], boxes[two * 4 + 2]) + pad) * unit);
      const bottom = Math.ceil(
        cy + (Math.max(boxes[one * 4 + 3], boxes[two * 4 + 3]) + pad) * unit,
      );
      mark++;
      let walls = 0;
      // Every wall that reaches into the box belongs to a cell within a few steps.
      const spread = (cell: number, steps: number): void => {
        if (cellMark[cell] !== mark) {
          cellMark[cell] = mark;
          for (const i of grid.around[cell]) walls = gather(i, walls);
        }
        if (steps === 0) return;
        for (const i of grid.around[cell]) {
          const other = beyond(grid.walls[i], cell);
          if (other >= 0) spread(other, steps - 1);
        }
      };
      // Curved cells have longer boxes, which reach one step further.
      const steps = grid.curved ? 3 : 2;
      spread(one, steps);
      spread(two, steps);
      w.save();
      w.setTransform(1, 0, 0, 1, 0, 0);
      w.beginPath();
      w.rect(left, top, right - left, bottom - top);
      w.clip();
      w.clearRect(left, top, right - left, bottom - top);
      strokeWalls(walls);
      w.restore();
    };

    const redrawAll = (): void => {
      // Assigning a size also clears a canvas.
      ground.width = wallLayer.width = ghost.width = Math.max(1, ctx.width);
      ground.height = wallLayer.height = ghost.height = Math.max(1, ctx.height);
      bloom.width = Math.ceil((grid.width + 2) * 2);
      bloom.height = Math.ceil((grid.height + 2) * 2);
      ghostly = 0;

      inCorridors(g);
      g.beginPath();
      for (let cell = 0; cell < grid.count; cell++)
        cellPath(g, grid, shape, spanFrom, spanTo, cell, 0.12);
      const stone = g.createLinearGradient(
        -grid.width / 2,
        -grid.height / 2,
        grid.width / 2,
        grid.height / 2,
      );
      stone.addColorStop(0, '#1c2440');
      stone.addColorStop(0.55, '#161d33');
      stone.addColorStop(1, '#111729');
      g.fillStyle = stone;
      g.shadowColor = 'rgba(0, 0, 0, 0.75)';
      g.shadowBlur = 28 * ctx.dpr;
      g.shadowOffsetY = 8 * ctx.dpr;
      g.fill();
      g.shadowColor = 'transparent';
      g.shadowBlur = 0;
      g.shadowOffsetY = 0;
      for (let cell = 0; cell < grid.count; cell++) if (visible(cell)) paintCell(cell);

      mark++;
      let walls = 0;
      for (let i = 0; i < grid.walls.length; i++) walls = gather(i, walls);
      strokeWalls(walls);
    };

    const layout = (): void => {
      const place = fitCanvas(ctx, grid.width, grid.height, MARGIN, shape === 'round');
      unit = Math.max(0.5, place.scale);
      cx = place.x;
      cy = place.y;
      redrawAll();
    };

    /* ----- Changing the maze. ----- */

    const push = (cell: number): void => {
      if (queued[cell]) return;
      queued[cell] = 1;
      queue[(head + waiting) % grid.count] = cell;
      waiting++;
    };

    const wet = (cell: number, water: number, far: number, at: number): void => {
      drop[cell] = water;
      travel[cell] = far;
      arrived[cell] = at;
      paintCell(cell);
      frontCell[frontNext] = cell;
      frontAt[frontNext] = at;
      frontNext = (frontNext + 1) % FRONT_ROOM;
      push(cell);
    };

    /** Take note of a wall the carver or the hand has just opened. */
    const opened = (wall: number, quiet: boolean): void => {
      const { a, b: other } = grid.walls[wall];
      for (let end = 0; end < 2; end++) {
        const cell = end === 0 ? a : other;
        if (carved[cell]) continue;
        carved[cell] = 1;
        if (quiet) continue;
        paintCell(cell);
        warmCell[warmNext] = cell;
        warmAt[warmNext] = clock;
        warmNext = (warmNext + 1) % WARM_ROOM;
      }
      stale = true;
      if (quiet) return;
      if (drop[a] !== drop[other]) push(drop[a] > drop[other] ? a : other);
      redrawNear(a, other);
    };

    /** Carve one more wall of the maze's own. False when there is none left. */
    const grow = (quiet: boolean): boolean => {
      const wall = carver.step();
      if (wall < 0) {
        if (!complete) completedAt = clock;
        complete = true;
        return false;
      }
      opened(wall, quiet);
      const { a, b: other } = grid.walls[wall];
      // The newer end is the one further from where this stretch has been.
      tip = a === tip ? other : other === tip ? a : other;
      return true;
    };

    const newMaze = (prefill: number): void => {
      shape = params.str('shape');
      size = params.num('size');
      grid = buildGrid(ctx, shape, size);

      const count = grid.count;
      carved = new Uint8Array(count);
      drop = new Int32Array(count);
      travel = new Int32Array(count);
      arrived = new Float64Array(count);
      queue = new Int32Array(count);
      queued = new Uint8Array(count);
      head = 0;
      waiting = 0;
      drops = 0;
      spanFrom = new Float32Array(count);
      spanTo = new Float32Array(count);
      boxes = new Float32Array(count * 4);
      cellMark = new Int32Array(count);
      wallMark = new Int32Array(grid.walls.length);
      near = new Int32Array(grid.walls.length);
      mark = 0;
      distances = new Int32Array(count);

      measureCells(grid, spanFrom, spanTo, boxes);

      start = rng.int(0, count);
      spring = start;
      carver = createCarver(grid, rng, start, params.num('twist'));
      carved[start] = 1;
      tip = start;
      tipX = grid.x[start];
      tipY = grid.y[start];
      tipLight = 0;
      owed = 0;
      complete = false;
      touched = false;
      dissolving = false;
      stale = true;
      hovered = -1;
      thread = null;
      threadLight = 0;
      splash = 0;
      warmAt.fill(-10);
      frontAt.fill(-10);
      for (let i = Math.floor(count * prefill); i > 0; i--) grow(true);
      tipX = grid.x[tip];
      tipY = grid.y[tip];
      layout();
    };

    /** The cell at a place on the canvas, or -1. */
    const cellAt = (x: number, y: number): number => grid.at((x - cx) / unit, (y - cy) / unit);

    /** Open the wall between two cells that touch, or put it back. */
    const work = (from: number, to: number, wall: number, carving: boolean): void => {
      if (carving) {
        if (carver.open[wall]) return;
        carver.join(wall);
        opened(wall, false);
      } else if (carver.open[wall]) {
        carver.open[wall] = 0;
        stale = true;
        redrawNear(from, to);
      }
    };

    /** Work on every boundary between two points on the canvas. */
    const sweep = (x1: number, y1: number, x2: number, y2: number, carving: boolean): void => {
      // Short steps, so that a corner is all but never cut.
      const steps = Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1) / (unit / 8)));
      let last = cellAt(x1, y1);
      for (let i = 1; i <= steps; i++) {
        const cell = cellAt(x1 + ((x2 - x1) * i) / steps, y1 + ((y2 - y1) * i) / steps);
        if (last >= 0 && cell >= 0) {
          // Where two cells do not touch, go by way of those between.
          for (let hop = 0; last !== cell && hop < 4; hop++) {
            let next = cell;
            let wall = wallBetween(grid, last, cell);
            if (wall < 0) {
              let best = Infinity;
              for (const j of grid.around[last]) {
                const other = beyond(grid.walls[j], last);
                if (other < 0) continue;
                const d = Math.hypot(grid.x[other] - grid.x[cell], grid.y[other] - grid.y[cell]);
                if (d < best) {
                  best = d;
                  next = other;
                  wall = j;
                }
              }
            }
            if (wall < 0) break;
            work(last, next, wall, carving);
            last = next;
          }
        }
        last = cell;
      }
    };

    const pour = (cell: number): void => {
      drops++;
      spring = cell;
      stale = true;
      splash = 1;
      wet(cell, drops, 0, clock);
      // Uncarved ground shows the water, and so it needs its walls too.
      if (!carved[cell]) redrawNear(cell, cell);
    };

    const flow = (): void => {
      // Only what was waiting when the tick began can be looked at twice.
      for (let turns = waiting + grid.count; waiting > 0 && turns > 0; turns--) {
        const cell = queue[head];
        const due = arrived[cell] + FLOW;
        if (due > clock) break;
        head = (head + 1) % grid.count;
        waiting--;
        queued[cell] = 0;
        // Water that waited behind a wall sets off now, not in the past.
        const at = due < clock - FLOW ? clock : due;
        for (const i of grid.around[cell]) {
          const other = beyond(grid.walls[i], cell);
          if (!carver.open[i] || other < 0 || drop[other] >= drop[cell]) continue;
          const fresh = !visible(other);
          wet(other, drop[cell], travel[cell] + 1, at);
          if (fresh) redrawNear(other, other);
        }
      }
    };

    /** Lay the thread from the cell under the cursor back to the spring. */
    const hover = (): void => {
      threadWanted = false;
      if (!pointer.inside || pointer.down) return;
      const cell = cellAt(pointer.x, pointer.y);
      if (cell < 0) return;
      let changed = cell !== hovered;
      if (stale && (changed || clock - measuredAt > 0.1)) {
        mazeDistances(grid, carver.open, spring, distances);
        stale = false;
        measuredAt = clock;
        changed = true;
      }
      if (changed) {
        hovered = cell;
        if (distances[cell] > 0) {
          thread = new Path2D();
          thread.moveTo(grid.x[cell], grid.y[cell]);
          for (let at = cell; ;) {
            const next = mazeStepBack(grid, carver.open, distances, at);
            if (next < 0) break;
            tracePassage(thread, grid, at, next);
            at = next;
          }
        }
      }
      threadWanted = distances[cell] > 0;
    };

    newMaze(PREFILL);

    const stopDrain = params.onAction('drain', () => {
      // Redrawing clears every layer, so the old water is copied aside first.
      const old = copyCanvas(ground);
      drop.fill(0);
      queued.fill(0);
      head = 0;
      waiting = 0;
      drops = 0;
      spring = start;
      stale = true;
      hovered = -1;
      frontAt.fill(-10);
      redrawAll();
      gh.drawImage(old, 0, 0);
      ghostly = 1;
    });
    const stopAgain = params.onAction('again', () => {
      newMaze(0.03);
      shown = 0;
    });

    const update = (dt: number): void => {
      clock += dt;
      if (params.str('shape') !== shape || params.num('size') !== size) newMaze(PREFILL);

      if (pointer.notches !== 0) {
        const next = clamp(size - pointer.notches * SIZE_STEP, SIZE_MIN, SIZE_MAX);
        if (next !== size) {
          params.set('size', next);
          newMaze(PREFILL);
        }
        touched = true;
        touchedAt = clock;
      }

      const { stroke } = pointer;
      if (pointer.pressed) {
        pressing = true;
        dragging = false;
      }
      if (pointer.down || stroke.active) {
        touched = true;
        touchedAt = clock;
        dissolving = false;
      }
      if (stroke.active && stroke.primary && pressing) {
        const { pressX, pressY } = pointer;
        const moved = Math.hypot(stroke.toX - pressX, stroke.toY - pressY);
        if (!dragging && moved >= CLICK_SLOP * ctx.dpr) {
          dragging = true;
          // The stretch before it was known to be a drag is carved too.
          sweep(pressX, pressY, stroke.fromX, stroke.fromY, true);
        }
        if (dragging) sweep(stroke.fromX, stroke.fromY, stroke.toX, stroke.toY, true);
      } else if (stroke.active && stroke.secondary && !stroke.primary) {
        sweep(stroke.fromX, stroke.fromY, stroke.toX, stroke.toY, false);
      }
      if (pressing && !pointer.primary) {
        pressing = false;
        const cell = dragging ? -1 : cellAt(pointer.pressX, pointer.pressY);
        if (cell >= 0) pour(cell);
      }

      if (!complete) {
        owed += params.num('speed') * dt;
        while (owed >= 1 && grow(false)) owed--;
        if (complete) owed = 0;
      }
      flow();
      hover();

      tipX = damp(tipX, grid.x[tip], 14, dt);
      tipY = damp(tipY, grid.y[tip], 14, dt);
      tipLight = damp(tipLight, complete ? 0 : 1, 3, dt);
      threadLight = damp(threadLight, threadWanted ? 1 : 0, 7, dt);
      splash = Math.max(0, splash - dt / 0.7);
      ghostly = Math.max(0, ghostly - dt / 0.8);

      const rest = touched ? REST_TOUCHED : REST;
      if (!params.bool('keep') || pointer.down) {
        dissolving = false;
      } else if (complete && clock - Math.max(completedAt, touched ? touchedAt : 0) > rest) {
        dissolving = true;
      }
      shown = clamp(shown + (dissolving ? -dt / DISSOLVE_TIME : dt / 0.8), 0, 1);
      if (dissolving && shown === 0) newMaze(0);
    };

    /** Blit a glow this many corridors across, centred on a place in the maze. */
    const light = (sprite: HTMLCanvasElement, x: number, y: number, across: number): void => {
      const d = across * unit;
      c2d.drawImage(sprite, cx + x * unit - d / 2, cy + y * unit - d / 2, d, d);
    };

    const render = (): void => {
      const { width, height } = ctx;
      c2d.setTransform(1, 0, 0, 1, 0, 0);
      c2d.globalCompositeOperation = 'source-over';
      c2d.globalAlpha = 1;
      c2d.fillStyle = '#05070f';
      c2d.fillRect(0, 0, width, height);
      const fade = smoothstep(0, 1, shown);
      c2d.globalAlpha = fade;
      c2d.drawImage(ground, 0, 0);
      if (ghostly > 0) {
        c2d.globalAlpha = fade * ghostly;
        c2d.drawImage(ghost, 0, 0);
      }

      c2d.globalCompositeOperation = 'lighter';
      if (drops > 0) {
        c2d.globalAlpha = 0.2 * fade;
        c2d.drawImage(
          bloom,
          cx - (grid.width / 2 + 1) * unit,
          cy - (grid.height / 2 + 1) * unit,
          (bloom.width / 2) * unit,
          (bloom.height / 2) * unit,
        );
      }

      c2d.globalCompositeOperation = 'source-over';
      c2d.globalAlpha = fade;
      c2d.drawImage(wallLayer, 0, 0);

      c2d.globalCompositeOperation = 'lighter';
      for (let i = 0; i < WARM_ROOM; i++) {
        const left = 1 - (clock - warmAt[i]) / WARM_TIME;
        if (left <= 0) continue;
        const cell = warmCell[i];
        c2d.globalAlpha = 0.42 * left * left * fade;
        light(warmSprite, grid.x[cell], grid.y[cell], 1.7);
      }
      for (let i = 0; i < FRONT_ROOM; i++) {
        const left = 1 - (clock - frontAt[i]) / FRONT_TIME;
        if (left <= 0) continue;
        const cell = frontCell[i];
        if (drop[cell] === 0) continue;
        c2d.globalAlpha = 0.5 * left * left * fade;
        light(frontSprites[(drop[cell] - 1) % WATERS.length], grid.x[cell], grid.y[cell], 1.8);
      }
      if (tipLight > 0.01) {
        c2d.globalAlpha = 0.3 * tipLight * fade;
        light(tipSprite, tipX, tipY, 4);
        c2d.globalAlpha = 0.75 * tipLight * fade;
        light(tipSprite, tipX, tipY, 1.2);
      }

      const water = drops > 0 ? (drops - 1) % WATERS.length : -1;
      if (splash > 0 && water >= 0) {
        const out = 1 - splash * splash;
        inCorridors(c2d);
        c2d.globalAlpha = 0.6 * splash * fade;
        c2d.strokeStyle = bright[water][0];
        c2d.lineWidth = 0.08;
        c2d.beginPath();
        c2d.arc(grid.x[spring], grid.y[spring], 0.2 + 1.1 * out, 0, TAU);
        c2d.stroke();
      }

      if (thread && threadLight > 0.01) {
        inCorridors(c2d);
        c2d.lineCap = 'round';
        c2d.lineJoin = 'round';
        c2d.strokeStyle = water >= 0 ? bright[water][0] : '#ffd9a8';
        c2d.globalAlpha = 0.14 * threadLight * fade;
        c2d.lineWidth = 0.36;
        c2d.stroke(thread);
        c2d.globalAlpha = 0.45 * threadLight * fade;
        c2d.lineWidth = 0.12;
        c2d.stroke(thread);
        c2d.strokeStyle = '#ffffff';
        c2d.globalAlpha = 0.35 * threadLight * fade;
        c2d.lineWidth = Math.max(ctx.dpr, unit * 0.04) / unit;
        c2d.stroke(thread);
      }

      c2d.setTransform(1, 0, 0, 1, 0, 0);
      c2d.globalCompositeOperation = 'source-over';
      c2d.globalAlpha = 1;
    };

    return {
      update,
      render,
      resize: layout,
      dispose() {
        stopDrain();
        stopAgain();
      },
    };
  },
});
