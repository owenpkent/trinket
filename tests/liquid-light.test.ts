import { afterEach, describe, expect, it, vi } from 'vitest';
import liquidLight, { fitDish } from '../src/toys/liquid-light';
import * as passes from '../src/toys/liquid-light/passes';
import { runToy, type ToyRun } from './toy-harness';

const LEFT = 1;
const RIGHT = 2;

/** Every value that a uniform is given in one frame of this. */
const given = (drawn: string, name: string): number[][] =>
  [...drawn.matchAll(new RegExp(`uniform\\w+\\(${name},([^)]*)\\)`, 'g'))].map((match) =>
    match[1].split(',').map(Number),
  );
const last = (run: ToyRun, name: string): number[] => given(run.drawing(), name).at(-1) ?? [];

describe('the dish behind the canvas', () => {
  it('covers every window, and puts its middle in the middle', () => {
    for (const [w, h] of [
      [1920, 1080],
      [420, 140],
      [400, 900],
      [2560, 700],
    ]) {
      const fit = fitDish(w, h);
      expect(Math.max(...fit.view)).toBeCloseTo(1);
      expect(Math.min(...fit.view)).toBeGreaterThan(0);
      expect(fit.x(w / 2)).toBeCloseTo(16 / 18);
      expect(fit.y(h / 2)).toBeCloseTo(0.5);
      // The corners of the canvas are in the dish, the right way up.
      expect(fit.x(0)).toBeGreaterThanOrEqual(-1e-9);
      expect(fit.x(w)).toBeLessThanOrEqual(16 / 9 + 1e-9);
      expect(fit.y(0)).toBeLessThanOrEqual(1 + 1e-9);
      expect(fit.y(h)).toBeGreaterThanOrEqual(-1e-9);
      expect(fit.y(0)).toBeGreaterThan(fit.y(h));
    }
  });
});

describe('the shaders', () => {
  it('never give smoothstep its edges the wrong way round, which GLSL leaves undefined', () => {
    const number = String.raw`\s*(-?[\d.]+)\s*`;
    const ramp = new RegExp(String.raw`smoothstep\(${number},${number},`, 'g');
    const ramps = Object.values(passes).flatMap((source) =>
      typeof source === 'string' ? [...source.matchAll(ramp)] : [],
    );
    expect(ramps.length).toBeGreaterThan(10);
    expect(ramps.filter(([, low, high]) => Number(low) >= Number(high)).map(String)).toEqual([]);
  });
});

describe('Liquid Light', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('pours with the left button, and does nothing without one', () => {
    const run = runToy(liquidLight);
    run.event('move', 500, 300, 0);
    run.tick(3);
    run.event('move', 540, 300, 0);
    const hover = run.drawing();
    expect(given(hover, 'uPour').at(-1)?.[0]).toBe(0);
    expect(given(hover, 'uStir').at(-1)?.[2]).toBe(0);
    // The ring still shows where it would pour.
    expect(given(hover, 'uCursor').at(-1)?.[3]).toBeGreaterThan(0);
    run.event('down', 540, 300, LEFT);
    run.tick();
    // Held still, it goes on pouring.
    expect(last(run, 'uPour')[0]).toBe(1);
    run.event('up', 540, 300, 0);
    run.tick();
    expect(last(run, 'uPour')[0]).toBe(0);
  });

  it('presses with the right button, and lets the liquid back after', () => {
    const run = runToy(liquidLight);
    run.event('move', 500, 300, 0);
    run.event('down', 500, 300, RIGHT);
    run.tick(3);
    const pressing = run.drawing();
    expect(given(pressing, 'uPress').at(-1)?.[2]).toBeGreaterThan(0);
    expect(given(pressing, 'uPour').at(-1)?.[0]).toBe(0);
    run.tick(30);
    run.event('up', 500, 300, 0);
    run.tick(2);
    expect(last(run, 'uPress')[2]).toBeLessThan(0);
    run.tick(600);
    expect(last(run, 'uPress')[2]).toBeCloseTo(0);
  });

  it('only stirs with the left button while Stir is on, until a bottle is picked', () => {
    const run = runToy(liquidLight);
    run.host.params.view.set('stir', true);
    run.event('move', 500, 300, 0);
    run.event('down', 500, 300, LEFT);
    run.tick(2);
    run.event('move', 540, 300, LEFT);
    const drag = run.drawing();
    expect(given(drag, 'uPour').at(-1)?.[0]).toBe(0);
    expect(given(drag, 'uStir').at(-1)?.[2]).toBeGreaterThan(0);
    run.wheel(1);
    expect(last(run, 'uPour')[0]).toBe(1);
    expect(run.host.params.view.bool('stir')).toBe(false);
  });

  it('does not stir from where the cursor left to where it comes back', () => {
    const run = runToy(liquidLight);
    run.event('move', 100, 100, 0);
    run.tick(3);
    run.event('leave', 0, 0, 0);
    run.tick(3);
    run.event('move', 1000, 600, 0);
    run.event('down', 1000, 600, LEFT);
    expect(last(run, 'uStir')[2]).toBe(0);
  });

  it('takes the next bottle from the wheel, round and round', () => {
    const run = runToy(liquidLight);
    const bottle = (): unknown => run.host.params.view.str('bottle');
    run.event('move', 500, 300, 0);
    expect(bottle()).toBe('orange');
    run.wheel(1);
    run.tick();
    expect(bottle()).toBe('red');
    run.wheel(-1);
    run.tick();
    run.wheel(-1);
    run.tick();
    expect(bottle()).toBe('clear');
    for (let i = 0; i < 8; i++) run.wheel(1);
    run.tick();
    expect(bottle()).toBe('clear');
  });

  it('a resize, or showing the controls, does not touch the liquid', () => {
    const run = runToy(liquidLight);
    run.tick(5);
    run.resize(1100, 600);
    const drawn = run.drawing();
    expect(drawn).not.toContain('texStorage2D');
    expect(given(drawn, 'uScale')).toEqual([]);
  });

  it('pours another dish when one is picked, and keeps it when the detail changes', () => {
    const run = runToy(liquidLight);
    run.tick(5);
    expect(given(run.drawing(), 'uScale')).toEqual([]);
    run.host.params.view.set('dish', 'double');
    expect(given(run.drawing(), 'uScale').length).toBeGreaterThan(0);
    run.host.params.view.set('fine', true);
    const finer = run.drawing();
    expect(finer).toContain('blitFramebuffer');
    expect(given(finer, 'uScale')).toEqual([]);
  });

  it('lets drops fall while nobody pours, unless there is no warmth', () => {
    const drops = (warmth: number): number => {
      vi.unstubAllGlobals();
      const run = runToy(liquidLight, { warmth });
      let count = 0;
      for (let i = 0; i < 120; i++) {
        run.tick(5);
        if (last(run, 'uDrop')[3] === 1) count++;
      }
      return count;
    };
    expect(drops(1)).toBeGreaterThan(5);
    expect(drops(0)).toBe(0);
  });

  it('saves the picture without the ring round the cursor', () => {
    const run = runToy(liquidLight);
    run.event('move', 500, 300, 0);
    run.tick();
    run.event('move', 510, 300, 0);
    run.tick();
    expect(last(run, 'uCursor')[3]).toBeGreaterThan(0);
    expect(given(run.saved(), 'uCursor').at(-1)?.[3]).toBe(0);
  });
});
