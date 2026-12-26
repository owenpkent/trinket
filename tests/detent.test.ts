import { describe, expect, it } from 'vitest';
import { clickOver, createDetent, giveToward } from '../src/sdk';

const TICK = 1 / 60;

describe('a knob with clicks', () => {
  it('springs a little past the position it clicks to, and settles on it', () => {
    const knob = createDetent(0.5, 10);
    let furthest = 0;
    for (let i = 0; i < 30; i++) {
      knob.update(TICK, 0.6);
      furthest = Math.max(furthest, knob.shown);
    }
    expect(furthest).toBeGreaterThan(0.605);
    expect(furthest).toBeLessThan(0.63);
    expect(knob.shown).toBeCloseTo(0.6, 4);
  });

  it('gives toward the hand without leaving its position, and goes back when let go', () => {
    const knob = createDetent(0.5, 10);
    for (let i = 0; i < 30; i++) knob.update(TICK, 0.5, 0.54);
    expect(knob.shown).toBeGreaterThan(0.502);
    expect(knob.shown).toBeLessThan(0.52);
    for (let i = 0; i < 30; i++) knob.update(TICK, 0.5);
    expect(knob.shown).toBeCloseTo(0.5, 4);
  });

  it('is there within three frames, so clicks do not run together under a moving hand', () => {
    const knob = createDetent(0.5, 10);
    for (let i = 0; i < 3; i++) knob.update(TICK, 0.6);
    expect(Math.abs(knob.shown - 0.6)).toBeLessThan(0.01);
  });

  it('holds until the hand is well past half way, and does not rattle there', () => {
    expect(clickOver(3.6, 3)).toBe(3);
    expect(clickOver(3.7, 3)).toBe(4);
    // Back a little from there, it stays on the new one.
    expect(clickOver(3.4, 4)).toBe(4);
    expect(clickOver(3.3, 4)).toBe(3);
    expect(clickOver(0.2, 3)).toBe(0);
    expect(Math.abs(giveToward(3.3, 3))).toBeLessThan(0.03);
    expect(giveToward(3.64, 3)).toBeGreaterThan(0.15);
  });

  it('glints when it lands on another position, and only then', () => {
    const knob = createDetent(0.5, 10);
    knob.update(TICK, 0.5, 0.54);
    expect(knob.glint).toBe(0);
    knob.update(TICK, 0.6, 0.56);
    expect(knob.glint).toBe(1);
    for (let i = 0; i < 60; i++) knob.update(TICK, 0.6);
    expect(knob.glint).toBeLessThan(0.01);
  });

  it('moves alike at any tick rate, and stays put through one very slow tick', () => {
    const slow = createDetent(0, 4);
    const fast = createDetent(0, 4);
    for (let i = 0; i < 6; i++) slow.update(1 / 60, 0.25);
    for (let i = 0; i < 24; i++) fast.update(1 / 240, 0.25);
    expect(slow.shown).toBeCloseTo(fast.shown, 6);
    slow.update(1, 0.25);
    expect(slow.shown).toBeCloseTo(0.25, 6);
  });
});
