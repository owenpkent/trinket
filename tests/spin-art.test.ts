import { afterEach, describe, expect, it, vi } from 'vitest';
import spinArt from '../src/toys/spin-art';
import {
  driveBetween,
  driveTowards,
  INSIDE,
  inSight,
  nearestMess,
  patch,
  RINGS,
  SECTORS,
} from '../src/toys/spin-art/cleaner';
import { runToy, type ToyRun } from './toy-harness';

// The renderer reads the very same film the flow passes write. The fake
// WebGL context records the inputs, not what a driver draws with them.
const stroke = (frame: string) =>
  frame
    .match(/uniform4f\(stroke,([^)]+)\)/)?.[1]
    .split(',')
    .map(Number);

// Seed the controls before setup to start at a particular speed.
// Setting them on a mounted toy sends the motor a new command.
function atSpeed(speed: number, flow: number): ToyRun {
  return runToy(spinArt, { flow }, undefined, new Map([['speed', speed]]));
}

// The plate as it turns with the lever held a little way over. The lever
// springs back in the panel, and there is no panel here to let go of it.
function turning(settings: Record<string, number | string | boolean> = {}): ToyRun {
  return runToy(spinArt, settings, undefined, new Map([['speed', 10]]));
}

function draw(run: ToyRun): void {
  run.event('down', 700, 390, 1);
  run.tick(12);
  run.event('up', 700, 390, 0);
  run.event('leave', 0, 0, 0);
  run.tick();
}

describe('Spin Art', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('exports the full disc without tools or worktop and restores the display', () => {
    const run = atSpeed(0, 0);
    run.host.params.set('tool', 'torch');
    run.event('move', 525, 340, 0);
    run.tick();
    const saved = run.saved();
    expect(saved).toContain('uniform1i(picture,1.0000)');
    expect(saved).toContain('uniform3f(plate,800.0000,800.0000,800.0000)');
    expect(saved).toContain('readPixels(0.0000,0.0000,1600.0000,1600.0000,RGBA,UNSIGNED_BYTE)');
    expect(saved).not.toContain('uniform1i(ground,');
    expect(saved).not.toContain('uniform1f(flame,');
    expect(saved).toContain('deleteFramebuffer(');
    expect(saved).toContain('deleteRenderbuffer(');
    const { width, height } = run.picture();
    expect([width, height]).toEqual([1600, 1600]);
    expect(run.drawing()).toContain('uniform1i(picture,0.0000)');
  });

  for (const tool of ['wipe', 'torch', 'chain']) {
    it(`keeps ${tool} in hand when the wheel or panel changes ink`, () => {
      const run = atSpeed(0, 0);
      const { params } = run.host;
      params.set('tool', tool);
      const first = params.get('ink');
      run.event('down', 550, 390, 1);
      run.tick();
      run.wheel(1);
      run.event('move', 580, 390, 1);
      const frame = run.drawing();
      expect(params.get('ink')).not.toBe(first);
      expect(params.get('tool')).toBe(tool);
      expect(frame).not.toContain('uniform1i(tool,1.0000)');
      if (tool === 'chain') expect(frame).toContain('drawArrays(LINE_STRIP,');
      run.event('up', 580, 390, 0);
      run.tick(2);
      params.set('ink', '#102030');
      run.tick();
      expect(params.get('tool')).toBe(tool);
      if (tool === 'chain') expect(run.drawing()).toContain('drawArrays(LINE_STRIP,');
    });
  }

  it('wipes the film itself with a captured stroke that leaves the window', () => {
    const run = atSpeed(0, 0);
    run.host.params.set('tool', 'wipe');
    run.event('down', 550, 390, 1);
    run.tick();
    run.event('leave', 1101, 390, 1);
    run.event('up', 1101, 390, 0);
    const exit = run.drawing();
    // The centre of the 1024-square film is distinct from the sample
    // strip (0, 0) and the centre of the worktop (768, 768).
    expect(exit).toContain('uniform4f(sweep,512.0000,512.0000,');
    expect(exit).toContain('uniform4f(sweep,768.0000,768.0000,');
    expect(run.drawing()).not.toContain('uniform4f(sweep,');
  });

  it('drops a pending sponge print when changing tools during a press', () => {
    const run = atSpeed(0, 0);
    run.host.params.set('tool', 'sponge');
    run.event('down', 550, 390, 1);
    run.tick(3);
    run.host.params.set('tool', 'wipe');
    expect(run.drawing()).toContain('blendFunc(ZERO,ONE_MINUS_SRC_ALPHA)');
    run.event('up', 550, 390, 0);
    expect(run.drawing()).not.toContain('uniform1f(soak,');
  });

  it('keeps pulling through a second button and a swatch click during lift', () => {
    const run = turning({ tool: 'lay' });
    run.event('down', 410, 390, 1);
    run.tick();
    run.event('up', 680, 390, 0);
    run.tick(3);
    run.event('down', 410, 390, 1);
    run.tick();
    run.event('move', 410, 520, 1);
    run.tick();
    run.event('move', 410, 540, 3);
    const held = run.drawing();
    expect(held).toContain('drawArraysInstanced(TRIANGLES,');
    expect(held).not.toContain('blendFunc(ZERO,ONE_MINUS_SRC_ALPHA)');
    run.event('move', 410, 550, 1);
    run.tick();
    run.event('up', 410, 550, 0);
    run.tick(3);
    const remaining = (frame: string) =>
      Number(frame.match(/drawArrays\(LINE_STRIP,[^,]+,([^)]+)\)/)?.[1]);
    const before = remaining(run.drawing());
    expect(before).toBeGreaterThan(3);
    const ink = run.host.params.get('ink');
    run.event('down', 144, 321, 1);
    const dipping = run.drawing();
    expect(run.host.params.get('ink')).not.toBe(ink);
    expect(remaining(dipping)).toBe(before - 1);
    expect(dipping).toContain('uniform1i(fresh,0.0000)');
    run.event('up', 144, 321, 0);
    expect(remaining(run.drawing())).toBe(before - 2);
    run.tick(before);
    expect(run.drawing()).not.toContain('drawArrays(LINE_STRIP,');
  });

  for (const speed of [-30, 30]) {
    it(`a still hand draws a circle at ${speed} rpm`, () => {
      const run = atSpeed(speed, 0);
      run.event('down', 700, 390, 1);
      run.tick(29);
      // A quarter turn in half a second, in the opposite direction to the plate.
      const [, , x, y] = stroke(run.drawing())!;
      expect(x).toBeCloseTo(0.5);
      expect(Math.sign(y - 0.5)).toBe(-Math.sign(speed));
      run.tick(29);
      const [, , u, v] = stroke(run.drawing())!;
      expect(u).toBeCloseTo(0.5 - Math.abs(y - 0.5));
      expect(v).toBeCloseTo(0.5);
    });
  }

  it('feeds the pool on a stopped plate and keeps it spreading after release', () => {
    const run = runToy(spinArt, { flow: 10 });
    run.host.params.trigger('clear');
    run.event('down', 550, 390, 1);
    const first = run.drawing();
    expect(first).toContain('uniform1f(spin,0.0000)');
    expect(first).toContain('uniform1f(flow,1.0000)');
    const volume = (frame: string) => Number(frame.match(/uniform1f\(poured,([^)]+)\)/)?.[1]);
    run.tick(24);
    expect(volume(run.drawing())).toBeGreaterThan(volume(first));
    run.event('up', 550, 390, 0);
    run.tick(90);
    const flowing = run.drawing();
    expect(stroke(flowing)).toBeUndefined();
    expect(flowing).toContain('uniform1i(carried,');
    run.host.params.set('flow', 0);
    expect(run.drawing()).not.toContain('uniform1i(carried,');
  });

  it('a tilt moves the film towards the held edge without pouring', () => {
    const run = runToy(spinArt, { tool: 'tilt' });
    run.event('down', 700, 390, 1);
    const tilt = run.drawing();
    expect(tilt).toContain('uniform1i(tool,4.0000)');
    expect(tilt).not.toContain('uniform1i(tool,1.0000)');
    expect(stroke(tilt)![2]).toBeGreaterThan(0.5);
    run.event('move', 400, 390, 1);
    expect(stroke(run.drawing())![2]).toBeLessThan(0.5);
    run.event('up', 400, 390, 0);
    run.tick(3);
    expect(stroke(run.drawing())).toBeUndefined();
    run.host.params.trigger('clear');
    expect(run.drawing()).not.toContain('uniform1i(carried,');
  });

  it('tilts in proportion to pointer distance and runniness, then levels out', () => {
    const run = atSpeed(0, 8);
    run.host.params.set('tool', 'tilt');
    const downhill = () => {
      run.tick(20);
      // Advection, pigment correction and launches at the rim must
      // agree on the same displacement as the velocity pass.
      const values = Array.from(run.drawing().matchAll(/uniform2f\(tilt,([^)]+)\)/g), (m) => m[1]);
      expect(values).toHaveLength(4);
      expect(new Set(values).size).toBe(1);
      return values[0].split(',').map(Number);
    };
    run.event('down', 675, 390, 1);
    const [near, y] = downhill();
    expect(near).toBeGreaterThan(0);
    expect(y).toBe(0);
    run.event('move', 800, 390, 1);
    expect(downhill()[0]).toBeCloseTo(2 * near, 3);
    run.host.params.set('flow', 4);
    expect(downhill()[0]).toBeCloseTo(near, 4);
    run.event('move', 550, 140, 1);
    const [left, up] = downhill();
    expect(left).toBe(0);
    expect(up).toBeCloseTo(-near, 4);
    run.event('up', 550, 140, 0);
    expect(downhill()).toEqual([0, 0]);
  });

  it('keeps the tilt pointed at the hand as the plate turns', () => {
    const run = atSpeed(30, 10);
    run.host.params.set('tool', 'tilt');
    run.event('down', 800, 390, 1);
    run.tick(29);
    const frame = run.drawing();
    const [x, y] = frame
      .match(/uniform2f\(tilt,([^)]+)\)/)![1]
      .split(',')
      .map(Number);
    expect(x).toBeCloseTo(0, 4);
    expect(y).toBeCloseTo(-0.0085, 4);
  });

  it('can stir an old pour without adding colour, even with the plate stopped', () => {
    const run = runToy(spinArt, { marble: false });
    draw(run);
    run.tick(300);
    expect(run.drawing()).not.toContain('uniform1i(carried,');
    run.host.params.set('tool', 'stir');
    run.resize(420, 140);
    run.resize(1100, 720);
    run.event('down', 700, 390, 1);
    run.event('move', 620, 400, 1);
    const stirred = run.drawing();
    expect(stirred).toContain('uniform1i(tool,2.0000)');
    expect(stirred).not.toContain('uniform1i(tool,1.0000)');
    expect(stirred).toContain('uniform1i(carried,');
    const [x, y, u, v] = stroke(stirred)!;
    expect(Math.hypot(x - 0.5, y - 0.5)).toBeGreaterThan(Math.hypot(u - 0.5, v - 0.5));
    run.event('up', 620, 400, 0);
    run.tick(2);
    expect(run.drawing()).toContain('uniform1i(carried,');
    run.host.params.trigger('clear');
    expect(run.drawing()).not.toContain('uniform1i(carried,');
  });

  // The lever is a push. Held, the motor brings the plate up to it. Let go,
  // nothing holds the plate back or keeps it going: it runs down by itself.
  it('runs down when the lever is let go, and is driven again when it is pushed', () => {
    const run = atSpeed(36, 0);
    const rpm = () => 48 * Number(run.drawing().match(/uniform2f\(drive,([^,]+),/)?.[1]);
    const ramp = (from: number, to: number, frames: number): number => {
      let previous = from;
      for (let i = 0; i < frames; i++) {
        const current = rpm();
        expect(current).toBeGreaterThanOrEqual(Math.min(previous, to));
        expect(current).toBeLessThanOrEqual(Math.max(previous, to));
        expect(Math.abs(current - previous)).toBeLessThan(2);
        previous = current;
      }
      return previous;
    };
    expect(rpm()).toBe(36);
    run.host.params.set('speed', 0);
    // Three seconds on it has lost speed, and still has most of it.
    const after = ramp(36, 0, 180);
    expect(after).toBeLessThan(30);
    expect(after).toBeGreaterThan(18);
    // It does come to rest, and not to a crawl.
    expect(ramp(after, 0, 1500)).toBe(0);
    run.host.params.set('speed', -24);
    expect(ramp(0, -24, 150)).toBe(-24);
  });

  // On its way back to the middle the lever asks for less than the plate
  // has. A motor that obeyed would brake the plate the moment it was let go.
  it('does not brake while the lever is on its way back to the middle', () => {
    const run = atSpeed(40, 0);
    const rpm = () => 48 * Number(run.drawing().match(/uniform2f\(drive,([^,]+),/)?.[1]);
    expect(rpm()).toBeCloseTo(40, 1);
    for (const lever of [30, 18, 8, 2, 0]) {
      run.host.params.set('speed', lever);
      run.tick(3);
    }
    expect(rpm()).toBeGreaterThan(38);
    // The other way is a push against the plate, and that does slow it.
    run.host.params.set('speed', -10);
    run.tick(30);
    expect(rpm()).toBeLessThan(25);
  });

  it('shoves the plate under the wheel at the rim without changing ink, tool or lever', () => {
    const run = runToy(spinArt, { tool: 'chain' });
    const rpm = () => 48 * Number(run.drawing().match(/uniform2f\(drive,([^,]+),/)?.[1]);
    const ink = run.host.params.get('ink');
    run.event('move', 854, 390, 0);
    run.tick();
    expect(rpm()).toBe(0);
    run.wheel(-1);
    const once = rpm();
    expect(once).toBeGreaterThan(5);
    expect(once).toBeLessThanOrEqual(6);
    run.wheel(-1);
    expect(rpm()).toBeGreaterThan(once + 5);
    // It is a shove and no more: the plate runs down from it.
    const twice = rpm();
    run.tick(60);
    expect(rpm()).toBeLessThan(twice);
    expect(rpm()).toBeGreaterThan(0);
    // The other way brakes it, and then turns it back.
    for (let i = 0; i < 4; i++) run.wheel(1);
    expect(rpm()).toBeLessThan(0);
    // Never past what the lever itself can ask for.
    for (let i = 0; i < 20; i++) run.wheel(1);
    expect(rpm()).toBeGreaterThanOrEqual(-48);
    expect(run.host.params.get('speed')).toBe(0);
    expect(run.host.params.get('ink')).toBe(ink);
    expect(run.host.params.get('tool')).toBe('chain');
  });

  it('reversing the motor sets settled ink moving again', () => {
    const run = turning({ marble: false });
    draw(run);
    run.tick(300);
    run.host.params.set('speed', -18);
    const frame = run.drawing();
    expect(Number(frame.match(/uniform1f\(slip,([^)]+)\)/)?.[1])).toBeGreaterThan(0);
    expect(frame).toContain('uniform1i(carried,');
    expect(stroke(frame)).toBeUndefined();
  });

  it('launches drops with the signed rim speed and clears them with the plate', () => {
    const run = atSpeed(36, 8);
    run.event('down', 822, 390, 1);
    const turn = (frame: string) =>
      Number(frame.match(/uniform3f\(rotation,[^,]+,[^,]+,([^)]+)\)/)?.[1]);
    const forward = run.drawing();
    expect(turn(forward)).toBeCloseTo(Math.PI / 50, 4);
    expect(forward).toContain('drawArrays(POINTS,');
    run.host.params.set('speed', -36);
    const braking = turn(run.drawing());
    expect(braking).toBeGreaterThan(0);
    expect(braking).toBeLessThan(turn(forward));
    run.tick(120);
    expect(turn(run.drawing())).toBeCloseTo(-Math.PI / 50, 4);
    run.event('up', 822, 390, 0);
    run.tick(2);
    run.host.params.trigger('clear');
    expect(run.drawing()).not.toContain('drawArrays(POINTS,');
  });

  it('keeps the worktop after the last drops land and the flight history expires', () => {
    const run = runToy(spinArt, { flow: 0 });
    draw(run);
    expect(run.drawing()).not.toContain('drawArrays(POINTS,');
    run.host.params.set('flow', 8);
    run.host.params.set('tool', 'tilt');
    draw(run);
    expect(run.drawing()).toContain('uniform1i(flowing,1.0000)');
    run.host.params.set('flow', 0);
    const landing = run.drawing();
    expect(landing).toContain('uniform1i(flowing,0.0000)');
    expect(landing).toContain('uniform1i(deposit,1.0000)');
    expect(landing).toContain('uniform1i(deposit,0.0000)');
    expect(landing).toContain('drawArrays(POINTS,');
    run.tick(120);
    run.resize(720, 420);
    const dry = run.drawing();
    expect(dry).not.toContain('drawArrays(POINTS,');
    expect(dry).toContain('uniform1i(ground,1.0000)');
    expect(dry).not.toContain('clear(COLOR_BUFFER_BIT)');
  });

  for (const [tool, buttons] of [
    ['wipe', 1],
    ['sponge', 1],
    ['pour', 2],
    ['sponge', 2],
  ] as const) {
    it(`cleans just the worktop using ${tool} with button ${buttons}`, () => {
      const run = atSpeed(0, 0);
      run.host.params.set('tool', tool);
      run.event('down', 973, 264, buttons);
      run.tick(3);
      run.event('move', 973, 481, buttons);
      const frame = run.drawing();
      expect(frame).toContain('blendFunc(ZERO,ONE_MINUS_SRC_ALPHA)');
      expect(frame).toContain(
        `uniform1i(sponge,${tool === 'sponge' && buttons === 1 ? '1' : '0'}.0000)`,
      );
      // Pick up the splashes and wipe just the bench. Its origin is
      // at the bottom left, so moving down decreases y.
      const paths = Array.from(frame.matchAll(/uniform4f\(sweep,([^)]+)\)/g), (m) =>
        m[1].split(',').map(Number),
      );
      expect(paths).toHaveLength(2);
      expect(paths[1][0]).toBeLessThan(1536);
      expect(paths[1][1]).toBeGreaterThan(paths[1][3]);
      expect(frame).not.toContain('uniform1f(travelled,');
      expect(frame).not.toContain('uniform1i(carried,');
      expect(frame).not.toContain('clear(COLOR_BUFFER_BIT)');
      run.event('up', 973, 481, 0);
      run.tick(3);
      expect(run.drawing()).not.toContain('uniform4f(sweep,');
      expect(run.host.params.get('tool')).toBe(tool);
    });
  }

  it('prints a single dab at the press, even when a quick tap is followed by hover', () => {
    const run = atSpeed(0, 0);
    run.host.params.trigger('clear');
    run.host.params.set('tool', 'sponge');
    run.event('down', 144, 413, 1);
    run.event('up', 144, 413, 0);
    run.tick();
    expect(run.drawing()).not.toContain('uniform1f(soak,');
    expect(run.host.params.get('tool')).toBe('sponge');
    expect(run.host.params.get('ink')).toBe('#1fd4d1');
    run.event('down', 550, 390, 1);
    run.event('up', 550, 390, 0);
    run.event('move', 805, 535, 0);
    expect(run.drawing()).not.toContain('blendFunc(ZERO,ONE_MINUS_SRC_ALPHA)');
    const dab = run.drawing();
    expect(dab).toContain('uniform2f(centre,512.0000,512.0000)');
    expect(dab).not.toContain('blendFunc(ZERO,ONE_MINUS_SRC_ALPHA)');
    const load = (frame: string) => Number(frame.match(/uniform1f\(soak,([^)]+)\)/)?.[1]);
    expect(load(dab)).toBeGreaterThan(0);
    expect(run.drawing()).not.toContain('uniform1f(soak,');
    run.event('down', 550, 390, 1);
    run.tick(24);
    run.event('move', 553, 392, 1);
    const press = run.drawing();
    expect(press).not.toContain('uniform1f(soak,');
    expect(press).not.toContain('blendFunc(ZERO,ONE_MINUS_SRC_ALPHA)');
    run.event('up', 553, 392, 0);
    const held = run.drawing();
    expect(load(held)).toBeGreaterThan(load(dab));
    const seed = (frame: string) => frame.match(/uniform1f\(seed,([^)]+)\)/)?.[1];
    expect(seed(held)).not.toBe(seed(dab));
  });

  it('distinguishes a spinning plate from a smear and follows a backstroke', () => {
    const run = atSpeed(30, 0);
    run.host.params.set('tool', 'sponge');
    run.event('down', 700, 390, 1);
    run.tick(29);
    const resting = run.drawing();
    expect(resting).not.toContain('blendFunc(ZERO,ONE_MINUS_SRC_ALPHA)');
    expect(resting).not.toContain('uniform1f(travelled,');
    run.event('up', 700, 390, 0);
    expect(run.drawing()).toContain('uniform1f(soak,');
    run.event('down', 700, 390, 1);
    run.tick(4);
    run.event('move', 580, 390, 1);
    const outward = run.drawing();
    expect(outward).toContain('uniform1f(travelled,0.0000)');
    expect(outward).toContain('uniform1i(fresh,1.0000)');
    expect(outward).not.toContain('blendFunc(ZERO,ONE_MINUS_SRC_ALPHA)');
    run.event('up', 700, 390, 0);
    const back = run.drawing();
    expect(back).toContain('uniform1i(reverse,1.0000)');
    expect(back).toContain('uniform1i(fresh,0.0000)');
    expect(Number(back.match(/uniform1f\(travelled,([^)]+)\)/)?.[1])).toBeGreaterThan(0);
    expect(back).not.toContain('uniform1f(soak,');
    expect(back).not.toContain('blendFunc(ZERO,ONE_MINUS_SRC_ALPHA)');
    expect(run.drawing()).not.toContain('uniform1f(soak,');
  });

  it('samples along fast sponge drags and starts each new stroke with a fresh pad', () => {
    const run = atSpeed(0, 0);
    run.host.params.set('tool', 'sponge');
    for (const y of [350, 430]) {
      run.event('down', 350, y, 1);
      run.event('up', 750, y, 0);
      run.event('move', 945, 480, 0);
      const smear = run.drawing();
      expect(smear).toContain('uniform1i(fresh,1.0000)');
      const slices = Number(smear.match(/uniform1i\(steps,([^)]+)\)/)?.[1]);
      expect(slices).toBeGreaterThan(10);
      expect(smear).toContain('uniform1f(steps,' + slices.toFixed(4) + ')');
      expect(smear).toContain('blitFramebuffer(');
      expect(smear).not.toContain('blendFunc(ZERO,ONE_MINUS_SRC_ALPHA)');
      const lifted = run.drawing();
      expect(lifted).not.toContain('uniform1f(soak,');
      expect(lifted).not.toContain('uniform1f(travelled,');
    }
  });

  it('smears only the plate and wipes the bench when a sponge crosses the rim', () => {
    const run = atSpeed(0, 0);
    run.host.params.set('tool', 'sponge');
    run.event('down', 550, 390, 1);
    run.tick(2);
    run.event('move', 974, 390, 1);
    const crossing = run.drawing();
    expect(crossing).toContain('uniform1f(travelled,0.0000)');
    expect(crossing).toContain('blendFunc(ZERO,ONE_MINUS_SRC_ALPHA)');
    run.event('move', 974, 460, 1);
    expect(run.drawing()).not.toContain('uniform1f(travelled,');
    run.event('up', 550, 390, 0);
    const back = run.drawing();
    expect(back).toContain('uniform1i(fresh,1.0000)');
    expect(back).toContain('uniform1f(travelled,0.0000)');
  });

  it('never prints on a worktop tap, a right click or after clearing the plate', () => {
    const run = atSpeed(0, 0);
    run.host.params.set('tool', 'sponge');
    for (const [x, button] of [
      [950, 1],
      [550, 2],
      [550, 1],
    ]) {
      run.event('down', x, 390, button);
      run.tick(2);
      if (x === 550 && button === 1) run.host.params.trigger('clear');
      else expect(run.drawing()).toContain('blendFunc(ZERO,ONE_MINUS_SRC_ALPHA)');
      run.event('up', x, 390, 0);
      expect(run.drawing()).not.toContain('uniform1f(soak,');
      run.tick();
    }
  });

  it('lets a blade starting on the rim push the film without taking hold of the plate', () => {
    const run = atSpeed(0, 6);
    run.host.params.set('tool', 'wipe');
    run.event('down', 854, 390, 1);
    run.tick();
    run.event('move', 641, 390, 1);
    const cut = run.drawing();
    expect(cut).not.toContain('uniform1f(grip,1.0000)');
    expect(cut).toContain('uniform3f(blade,-1.0000,');
    expect(cut).toContain('uniform1i(carried,');
    expect(cut).toContain('uniform4f(sweep,');
    run.event('up', 641, 390, 0);
    run.tick(2);
    expect(run.drawing()).toContain('uniform1i(carried,');
  });

  it('brakes on the rim without painting and coasts in the direction of a flick', () => {
    const run = runToy(spinArt);
    run.event('down', 854, 390, 1);
    expect(run.drawing()).toContain('uniform1f(grip,1.0000)');
    run.event('move', 850, 436, 1);
    const swing = run.drawing();
    expect(stroke(swing)).toBeUndefined();
    run.event('up', 841, 477, 0);
    run.tick(2);
    const speed = () => Number(run.drawing().match(/uniform1f\(spin,([^)]+)\)/)?.[1]);
    const released = speed();
    expect(released).toBeGreaterThan(0);
    run.tick(30);
    expect(speed()).toBeLessThan(released);
    run.event('down', 854, 390, 1);
    expect(speed()).toBe(0);
  });

  it('marbles a spinning pool automatically until switched off or cleared', () => {
    const run = turning();
    const phase = () => Number(run.drawing().match(/uniform1f\(marble,([^)]+)\)/)?.[1]);
    const first = phase();
    expect(phase()).toBeGreaterThan(first);
    run.host.params.set('marble', false);
    expect(run.drawing()).not.toContain('uniform1i(carried,');
    run.host.params.set('marble', true);
    expect(phase()).toBeGreaterThan(first);
    run.host.params.trigger('clear');
    expect(run.drawing()).not.toContain('uniform1i(carried,');
  });

  it('keeps a row of ink wells above the plate with both colour pickers on a phone', () => {
    const run = atSpeed(0, 0);
    run.resize(390, 498);
    run.host.params.set('tool', 'ribbon');
    run.event('down', 215, 92, 1);
    run.event('up', 215, 92, 0);
    const selection = run.drawing();
    expect(run.host.params.get('ink')).toBe('#1fd4d1');
    expect(run.host.params.get('tool')).toBe('ribbon');
    expect(stroke(selection)).toBeUndefined();
  });

  it('keeps both custom ribbon inks and the direction of a stopped stroke', () => {
    const run = atSpeed(0, 0);
    run.host.params.set('tool', 'ribbon');
    run.host.params.set('ink', '#ff3300');
    run.host.params.set('ribbonInk', '#3366ff');
    run.event('down', 440, 390, 1);
    run.event('move', 660, 390, 1);
    const ribbon = run.drawing();
    expect(ribbon).toContain('uniform1i(ribbon,1.0000)');
    // The harness records uniform names but omits plain JS arrays.
    // Check the colours and the bindings before the cursor is drawn.
    expect(run.host.params.get('ink')).toBe('#ff3300');
    expect(run.host.params.get('ribbonInk')).toBe('#3366ff');
    const film = ribbon.slice(0, ribbon.indexOf('uniform1i(picture,'));
    expect(film).toContain('uniform3fv(ink,');
    expect(film).toContain('uniform3fv(ribbonInk,');
    const normal = ribbon.match(/uniform2f\(ribbonNormal,([^)]+)\)/)![1];
    expect(normal.split(',').map(Number)[1]).toBe(1);
    run.event('up', 660, 390, 0);
    expect(run.drawing()).toContain('uniform2f(ribbonNormal,' + normal + ')');
    run.host.params.set('tool', 'pour');
    run.event('down', 501, 350, 1);
    expect(run.drawing()).toContain('uniform1i(ribbon,0.0000)');
    expect(run.host.params.get('ribbonInk')).toBe('#3366ff');
  });

  it('chooses ribbon colours at either button press without losing the cleaning shortcut', () => {
    const run = atSpeed(0, 0);
    run.host.params.set('tool', 'ribbon');
    run.event('down', 144, 321, 1);
    run.event('up', 144, 321, 0);
    run.tick(2);
    run.event('down', 144, 459, 2);
    run.event('move', 543, 388, 2);
    const second = run.drawing();
    expect(run.host.params.get('ink')).toBe('#ffdc63');
    expect(run.host.params.get('ribbonInk')).toBe('#3683ff');
    expect(run.host.params.get('tool')).toBe('ribbon');
    expect(second).toContain('uniform1i(second,5.0000)');
    expect(second).not.toContain('uniform4f(sweep,');
    run.event('up', 543, 388, 0);
    expect(run.drawing()).not.toContain('uniform4f(sweep,');
    run.event('down', 550, 390, 2);
    run.event('move', 144, 275, 2);
    expect(run.drawing()).toContain('blendFunc(ZERO,ONE_MINUS_SRC_ALPHA)');
    expect(run.host.params.get('ribbonInk')).toBe('#3683ff');
  });

  it('opens cells in the film along a torch sweep, then lets them finish and cool', () => {
    const run = atSpeed(0, 0);
    run.host.params.set('tool', 'torch');
    run.event('down', 414, 390, 1);
    run.event('move', 692, 390, 1);
    const hot = run.drawing();
    const path = hot
      .match(/uniform4f\(sweep,([^)]+)\)/)![1]
      .split(',')
      .map(Number);
    expect(path[0]).toBeLessThan(0.5);
    expect(path[2]).toBeGreaterThan(0.5);
    expect(hot).toContain('uniform1f(flame,0.0850)');
    expect(hot).toContain('blendFuncSeparate(DST_ALPHA,ONE_MINUS_SRC_ALPHA,ZERO,ONE)');
    expect(hot).not.toContain('uniform1i(carried,');
    run.event('up', 692, 390, 0);
    run.tick();
    expect(run.drawing()).toContain('uniform1f(flame,0.0000)');
    run.tick(15);
    expect(run.drawing()).not.toContain('uniform1f(flame,');
    run.event('down', 625, 330, 2);
    const right = run.drawing();
    expect(right).toContain('blendFunc(ZERO,ONE_MINUS_SRC_ALPHA)');
    expect(right).not.toContain('uniform1f(flame,');
  });

  it('cancels residual torch heat when the plate is cleaned', () => {
    const run = atSpeed(18, 7);
    run.host.params.set('tool', 'torch');
    run.event('down', 681, 390, 1);
    run.event('up', 681, 390, 0);
    run.tick(2);
    expect(run.drawing()).toContain('uniform1i(cells,1.0000)');
    run.host.params.trigger('clear');
    const clean = run.drawing();
    expect(clean).not.toContain('uniform1i(cells,');
    expect(clean).not.toContain('uniform1i(carried,');
  });

  it('keeps the split stream through colour changes and pulls it thin on a sweep', () => {
    const run = runToy(spinArt, { tool: 'ribbon' });
    const width = (frame: string) => Number(frame.match(/uniform1f\(brush,([^)]+)\)/)?.[1]);
    run.event('down', 470, 390, 1);
    const bead = run.drawing();
    run.wheel(1);
    run.event('move', 610, 390, 1);
    const thread = run.drawing();
    expect(width(thread)).toBeLessThan(width(bead));
    expect(thread).toContain('uniform1i(ribbon,1.0000)');
  });

  for (const [tool, count] of [
    ['chain', 36],
    ['rake', 7],
  ] as const) {
    it(`drags ${tool} contacts through old ink without adding a colour`, () => {
      const run = runToy(spinArt, { tool });
      run.event('down', 430, 350, 1);
      run.tick(2);
      run.event('move', 540, 390, 1);
      const frame = run.drawing();
      expect(frame).toContain(`uniform1i(contactCount,${count}.0000)`);
      expect(frame.includes('drawArraysInstanced(TRIANGLES,')).toBe(tool === 'chain');
      if (tool === 'chain') expect(frame).toContain('uniform1i(dipped,0.0000)');
      expect(frame).not.toContain('uniform1i(tool,1.0000)');
      const path = frame
        .match(/uniform4fv\(contacts\[0\],([^)]+)\)/)![1]
        .split(',')
        .map(Number);
      expect(path[2]).toBeGreaterThan(path[0]);
      if (tool === 'chain') {
        // Each following bead stays within a link of its neighbour.
        for (let i = 6; i < count * 4; i += 4) {
          expect(Math.hypot(path[i] - path[i - 4], path[i + 1] - path[i - 3])).toBeLessThan(0.026);
        }
      }
      run.event('up', 540, 390, 0);
      run.tick(2);
      expect(run.drawing().includes('drawArrays(LINE_STRIP,')).toBe(tool === 'chain');
    });
  }

  it('keeps both halves linked when a parked chain is adjusted by a middle bead twice', () => {
    const run = runToy(spinArt, { tool: 'lay' });
    run.event('down', 390, 390, 1);
    run.tick();
    run.event('up', 701, 390, 0);
    run.tick(3);
    const positions = () =>
      run
        .drawing()
        .match(/uniform4fv\(paths\[0\],([^)]+)\)/)![1]
        .split(',')
        .map(Number);
    let path = positions();
    const beads = 22;
    expect(path[4 * (beads - 1) + 2]).toBeGreaterThan(0.7);
    const i = 4 * 10;
    for (const offset of [-100, 70]) {
      const x = 550 + 588 * (path[i + 2] - 0.5);
      const y = 390 + 588 * (path[i + 3] - 0.5);
      run.event('down', x, y, 1);
      run.tick();
      run.event('move', x, y + offset, 1);
      const hand = run.drawing();
      expect(hand).toContain('uniform1i(picked,10.0000)');
      expect(hand).toContain(`uniform1i(contactCount,${beads}.0000)`);
      run.event('up', x, y + offset, 0);
      run.tick(4);
      const next = positions();
      expect(next[i + 3] - path[i + 3]).toBeCloseTo(offset / 588, 3);
      for (let j = 6; j < 4 * beads; j += 4) {
        expect(Math.hypot(next[j] - next[j - 4], next[j + 1] - next[j - 3])).toBeLessThan(0.026);
      }
      expect(positions()).toEqual(next);
      path = next;
    }
    run.host.params.trigger('clear');
    expect(run.drawing()).not.toContain('drawArrays(LINE_STRIP,');
  });

  it('keeps a long curl when changing ink and samples a fast pull in short strokes', () => {
    const run = turning({ tool: 'lay', size: 2 });
    run.event('down', 372, 240, 1);
    run.tick();
    run.event('move', 706, 240, 1);
    run.tick();
    run.event('move', 706, 490, 1);
    run.tick();
    run.event('up', 408, 490, 0);
    run.tick(3);
    run.event('down', 144, 321, 1);
    run.tick();
    run.event('up', 144, 321, 0);
    run.tick(3);
    expect(run.host.params.get('tool')).toBe('lay');
    const shape = run.drawing();
    expect(shape).toContain('drawArrays(LINE_STRIP,0.0000,64.0000)');
    expect(shape).not.toContain('drawArraysInstanced(');
    run.event('down', 408, 490, 1);
    run.tick();
    run.event('move', 540, 628, 1);
    const fast = run.drawing();
    const sweeps = fast.match(/drawArraysInstanced\(TRIANGLES,/g);
    expect(sweeps?.length).toBeGreaterThan(1);
    expect(sweeps?.length).toBeLessThanOrEqual(8);
    run.event('up', 540, 628, 0);
    run.tick(8);
    run.host.params.set('tool', 'pour');
    expect(run.drawing()).not.toContain('drawArraysInstanced(');
  });

  it('preserves a slack bend and lets a small endpoint adjustment stay on the plate', () => {
    const run = turning({ tool: 'lay' });
    run.host.params.trigger('clear');
    run.event('down', 430, 300, 1);
    run.tick();
    run.event('move', 650, 300, 1);
    run.tick();
    run.event('up', 650, 480, 0);
    run.tick(4);
    const parked = run.drawing();
    const positions = (frame: string) =>
      frame
        .match(/uniform4fv\(paths\[0\],([^)]+)\)/)![1]
        .split(',')
        .map(Number);
    expect(parked).not.toContain('drawArraysInstanced(');
    run.wheel(1);
    run.tick();
    expect(run.host.params.get('tool')).toBe('lay');
    run.event('down', 430, 300, 1);
    run.tick();
    run.event('move', 421, 300, 1);
    const tug = run.drawing();
    expect(tug).toContain('uniform1i(dipped,1.0000)');
    expect(tug).toContain('drawArraysInstanced(TRIANGLES,');
    run.event('up', 421, 300, 0);
    run.tick(6);
    const adjusted = positions(run.drawing());
    expect(adjusted[2]).toBeLessThan(positions(parked)[2]);
    expect(adjusted.slice(4 * 20)).toEqual(positions(parked).slice(4 * 20));
    run.event('down', 421, 300, 1);
    run.tick();
    run.event('move', 350, 300, 1);
    expect(run.drawing()).toContain('uniform1i(fresh,0.0000)');
    run.event('up', 350, 300, 0);
    run.tick(4);
    run.host.params.trigger('clear');
    const clean = run.drawing();
    expect(clean).not.toContain('drawArraysInstanced(');
    expect(clean).not.toContain('drawArrays(LINE_STRIP,');
  });

  for (const end of [410, 680]) {
    it(`lays a chain on a moving plate and pulls it from the end at ${end}`, () => {
      const run = turning({ tool: 'lay' });
      run.event('down', 410, 390, 1);
      run.tick();
      run.event('move', 550, 280, 1);
      run.tick();
      run.event('up', 680, 390, 0);
      run.tick(10);
      const parked = run.drawing();
      expect(parked).toContain('drawArrays(LINE_STRIP,');
      expect(parked).not.toContain('uniform1i(contactCount,');
      const angle = (frame: string) => frame.match(/uniform2f\(turn,[^)]+\)/)?.[0];
      run.tick(30);
      expect(angle(run.drawing())).toBe(angle(parked));
      run.event('down', end, 390, 1);
      run.tick();
      run.event('move', end, 550, 1);
      const pull = run.drawing();
      expect(pull).toContain('uniform1i(contactCount,');
      expect(pull).toContain('uniform1i(carried,');
      run.event('up', end, 550, 0);
      run.tick(2);
      const count = (frame: string) =>
        Number(frame.match(/drawArrays\(LINE_STRIP,[^,]+,([^)]+)\)/)?.[1]);
      const lifting = run.drawing();
      expect(count(lifting)).toBeLessThan(count(parked));
      expect(lifting).toContain('drawArraysInstanced(TRIANGLES,');
      expect(angle(lifting)).toBe(angle(parked));
      run.tick(3);
      expect(count(run.drawing())).toBeLessThan(count(lifting));
      run.tick(40);
      const free = run.drawing();
      expect(free).not.toContain('drawArrays(LINE_STRIP,');
      expect(angle(free)).not.toBe(angle(parked));
    });
  }

  // A laid chain holds the plate still, and the plate is a flywheel now: with
  // nobody at the lever, what the hold took from it has to be given back.
  it('gives a coasting plate its speed back once a laid chain is pulled out', () => {
    const run = runToy(spinArt, { tool: 'lay' });
    const rpm = () => 48 * Number(run.drawing().match(/uniform2f\(drive,([^,]+),/)?.[1]);
    run.event('move', 854, 390, 0);
    run.tick();
    for (let i = 0; i < 3; i++) run.wheel(-1);
    const before = rpm();
    expect(before).toBeGreaterThan(15);
    run.event('down', 410, 390, 1);
    run.tick();
    run.event('move', 550, 280, 1);
    run.tick();
    run.event('up', 680, 390, 0);
    run.tick(40);
    expect(rpm()).toBe(0);
    run.event('down', 680, 390, 1);
    run.tick();
    run.event('move', 680, 550, 1);
    run.tick();
    run.event('up', 680, 550, 0);
    run.tick(120);
    expect(run.drawing()).not.toContain('drawArrays(LINE_STRIP,');
    // Back near what it had, less what the bearing took in the meantime.
    expect(rpm()).toBeGreaterThan(before - 6);
    expect(rpm()).toBeLessThanOrEqual(before);
    expect(run.host.params.get('speed')).toBe(0);
    // And it is a flywheel again, not a motor holding that speed.
    const then = rpm();
    run.tick(120);
    expect(rpm()).toBeLessThan(then);
  });

  // The kinds of paint are a layer beside the film. A plate of plain paint
  // must not pay for it: not a pass to move it, and nothing read to show it.
  it('leaves the layer of kinds alone while every paint is gloss', () => {
    const run = turning({ flow: 7 });
    run.event('down', 700, 390, 1);
    for (let i = 0; i < 20; i++) {
      const frame = run.drawing();
      expect(frame).toContain('uniform1i(carried,');
      expect(frame).not.toContain('uniform1i(moved,');
      expect(frame).not.toContain('uniform1i(carriedCoat,');
      expect(frame).toContain('uniform1i(coated,0.0000)');
    }
  });

  it('lays a neon pour as neon, carries it with the film and stops when the film does', () => {
    const run = runToy(spinArt, { paint: 'neon', marble: false });
    run.event('down', 700, 390, 1);
    const pouring = run.drawing();
    expect(pouring).toContain('uniform3f(kind,0.0000,0.0000,1.0000)');
    expect(pouring).toContain('uniform1i(moved,1.0000)');
    expect(pouring).toContain('uniform1i(fresh,0.0000)');
    expect(pouring).toContain('uniform1i(carriedCoat,');
    expect(pouring).toContain('uniform1i(coated,1.0000)');
    // The stream that lays the film lays the kind, from the same place.
    const strokes = pouring.match(/uniform4f\(stroke,[^)]+\)/g)!;
    expect(new Set(strokes).size).toBe(1);
    run.event('up', 700, 390, 0);
    run.event('leave', 0, 0, 0);
    // A later pour of gloss over it is still moved with it, as gloss.
    run.host.params.set('paint', 'gloss');
    run.tick(2);
    const after = run.drawing();
    expect(after).toContain('uniform1i(moved,1.0000)');
    expect(after).toContain('uniform3f(kind,0.0000,0.0000,0.0000)');
    run.tick(900);
    const settled = run.drawing();
    expect(settled).not.toContain('uniform1i(carried,');
    expect(settled).not.toContain('uniform1i(moved,');
    // Still there to be seen, and gone with the paint.
    expect(settled).toContain('uniform1i(coated,1.0000)');
    run.host.params.trigger('clear');
    expect(run.drawing()).toContain('uniform1i(coated,0.0000)');
  });

  for (const [paint, kind] of [
    ['metal', '1.0000,0.0000,0.0000'],
    ['glitter', '0.0000,1.0000,0.0000'],
  ] as const) {
    // The sponge prints fresh ink through a tool that knows nothing of kinds.
    // The layer finds the new paint afterwards and takes it for the chosen kind.
    it(`prints a ${paint} dab with the sponge on a still plate`, () => {
      const run = runToy(spinArt, { tool: 'sponge', paint, marble: false });
      run.host.params.trigger('clear');
      run.event('down', 700, 390, 1);
      run.tick(2);
      run.event('up', 700, 390, 0);
      let printed = '';
      for (let i = 0; i < 40 && !printed; i++) {
        const frame = run.drawing();
        if (frame.includes('uniform1i(fresh,1.0000)')) printed = frame;
      }
      expect(printed).toContain(`uniform3f(kind,${kind})`);
      // Nothing carried the film, so nothing carries the kinds either.
      expect(printed).toContain('uniform1i(moved,0.0000)');
      expect(run.drawing()).toContain('uniform1i(coated,1.0000)');
    });
  }

  // The layer of kinds starts empty. It has to learn how thick the paint
  // already is before fresh ink lands, or all of it passes for the fresh kind.
  it('measures the paint already on the plate before the first special print', () => {
    const run = runToy(spinArt, { tool: 'sponge', paint: 'neon', marble: false });
    run.event('down', 700, 390, 1);
    run.tick(2);
    run.event('up', 700, 390, 0);
    let printed = '';
    for (let i = 0; i < 40 && !printed; i++) {
      const frame = run.drawing();
      if (frame.includes('uniform1i(fresh,1.0000)')) printed = frame;
    }
    const measured = printed.indexOf('uniform1i(fresh,0.0000)');
    const dab = printed.indexOf('uniform1f(soak,');
    expect(measured).toBeGreaterThanOrEqual(0);
    expect(dab).toBeGreaterThan(measured);
    expect(printed.indexOf('uniform1i(fresh,1.0000)')).toBeGreaterThan(dab);
  });

  it('shows the plate under the black light, in the saved picture too', () => {
    const run = runToy(spinArt);
    expect(run.drawing()).toContain('uniform1i(dark,0.0000)');
    run.host.params.set('dark', true);
    expect(run.drawing()).toContain('uniform1i(dark,1.0000)');
    expect(run.saved()).toContain('uniform1i(dark,1.0000)');
  });

  it('picks the ink at the press without drawing on a sweep off the well', () => {
    const run = turning();
    const ink = () => run.host.params.get('ink');
    const first = ink();
    run.wheel(1);
    run.tick();
    expect(ink()).not.toBe(first);
    run.host.params.set('tool', 'stir');
    run.event('down', 144, 229, 1);
    run.event('up', 700, 390, 0);
    expect(stroke(run.drawing())).toBeUndefined();
    expect(ink()).toBe(first);
    expect(run.host.params.get('tool')).toBe('pour');
  });
});

describe('the mop robot on the Spin Art bench', () => {
  afterEach(() => vi.unstubAllGlobals());

  const everywhere = (): boolean => true;
  /** A survey with paint in these patches and nowhere else. */
  const survey = (...messy: number[]): Float32Array => {
    const mess = new Float32Array(4 * SECTORS * RINGS);
    for (const index of messy) mess.set([0.2, 0.1, 0.05, 0.4], 4 * index);
    return mess;
  };

  it('stays off the bench until it is switched on, then works on it', () => {
    const run = runToy(spinArt);
    const idle = run.drawing();
    expect(idle).not.toContain('uniform4f(robot,');
    expect(idle).not.toContain('uniform1f(sequence,');
    run.host.params.set('cleaner', true);
    const working = run.drawing();
    // It looks over the worktop without holding the frame up for the answer.
    expect(working).toContain('readPixels(0.0000,0.0000,64.0000,8.0000,RGBA,FLOAT)');
    expect(working).toContain('fenceSync(SYNC_GPU_COMMANDS_COMPLETE,0.0000)');
    expect(working).toContain('uniform4f(robot,');
    // The drops in flight are drawn next, and need the whole canvas back.
    const after = working.slice(working.indexOf('uniform4f(robot,'));
    expect(after).toMatch(
      /drawArrays\(TRIANGLES,0\.0000,3\.0000\)\ndisable\(BLEND\)\nviewport\(0\.0000,0\.0000,/,
    );
    run.host.params.set('cleaner', false);
    for (let i = 0; i < 30; i++) run.tick();
    expect(run.drawing()).not.toContain('uniform4f(robot,');
  });

  it('leaves the saved picture alone', () => {
    const run = runToy(spinArt, { cleaner: true });
    run.drawing();
    expect(run.saved()).not.toContain('uniform4f(robot,');
  });

  it('rests on a clean bench', () => {
    expect(nearestMess(survey(), { bearing: 0, reach: 1.2 }, everywhere)).toBe(-1);
  });

  it('goes for the splash that is the shortest drive round the plate', () => {
    // One straight across the plate, and one farther out on its own side.
    const across = SECTORS / 2;
    const near = 5 * SECTORS + 4;
    const from = { bearing: patch(0).bearing, reach: 1.2 };
    expect(driveBetween(from, patch(near))).toBeLessThan(driveBetween(from, patch(across)));
    expect(nearestMess(survey(across, near), from, everywhere)).toBe(near);
  });

  it('passes over a speck, and a splash that is off the canvas', () => {
    const mess = survey(10);
    mess[4 * 20 + 3] = 0.001;
    const from = { bearing: patch(20).bearing, reach: 1.2 };
    expect(nearestMess(mess, from, everywhere)).toBe(10);
    expect(nearestMess(mess, from, () => false)).toBe(-1);
  });

  it('goes for a patch that only its width round the plate brings onto the canvas', () => {
    // A 1056 by 1000 canvas with the plate at (528, 530).
    const radius = 424.944;
    const onCanvas = (x: number, y: number): boolean =>
      inSight(x, y, -528 / radius, 528 / radius, -530 / radius, 470 / radius);
    const from = { bearing: 0.5, reach: 1.2 };
    // Its middle is past the right edge by more than half its depth.
    const edge = 3 * SECTORS + 57;
    expect(nearestMess(survey(edge), from, onCanvas)).toBe(edge);
    // The outermost patch on that side is nowhere near the canvas.
    expect(nearestMess(survey(7 * SECTORS), from, onCanvas)).toBe(-1);
  });

  it('drives the short way round and never onto the plate', () => {
    let at = { bearing: 0.2, reach: 2 };
    const to = { bearing: 6, reach: 1 };
    const start = driveBetween(at, to);
    let left = start;
    for (let i = 0; i < 400 && left > 1e-9; i++) {
      at = driveTowards(at, to, 0.02);
      expect(at.reach).toBeGreaterThanOrEqual(INSIDE - 1e-9);
      const now = driveBetween(at, { ...to, reach: INSIDE });
      expect(now).toBeLessThanOrEqual(left + 1e-9);
      left = now;
    }
    // Backwards through zero, and not the long way through a half turn.
    expect(left).toBeLessThan(1e-9);
    expect(at.bearing).toBeCloseTo(6);
    expect(at.reach).toBeCloseTo(INSIDE);
  });
});
