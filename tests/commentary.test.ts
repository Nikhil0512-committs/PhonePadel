import { describe, it, expect } from 'vitest';
import { MatchCommentary } from '../src/screen/commentary';
import { awardFault, createRulesState } from '../src/shared/rules';

describe('match commentary', () => {
  it('distinguishes match point, a save, deuce and a win by two', () => {
    const mic = new MatchCommentary();
    const state = createRulesState(1, 11);
    state.p1 = 9;
    state.p2 = 9;
    const play = (time: number, fault: 1 | 2) => {
      const result = awardFault(state, fault, 'Ball hit the net');
      return mic.point(time, state, result, result.winner === 1 ? 'Jake' : 'Maya');
    };
    expect(play(0, 2)).toMatch(/Jake/);
    expect(play(4000, 1)).toMatch(/Maya/);
    expect(play(8000, 1)).toMatch(/deuce|10 apiece/i);
    expect(play(12000, 1)).toMatch(/Maya/);
    expect(play(16000, 1)).toMatch(/Maya.*12 to 10/);
  });

  it('does not announce a score on side out at deuce', () => {
    const mic = new MatchCommentary();
    const state = createRulesState(1, 11);
    state.p1 = state.p2 = 12;
    const line = mic.point(0, state, awardFault(state, 1, 'Out of bounds'), 'Ryan');
    expect(line).toBeUndefined();
  });

  it('calls the recovery, then leaves space for the next exchange', () => {
    const mic = new MatchCommentary();
    mic.shot(0, 'Jake', 'serve');
    mic.shot(500, 'Maya', 'smash');
    expect(mic.shot(1100, 'Jake', 'drive')).toBeTruthy();
    expect(mic.shot(1400, 'Maya', 'lob')).toBeUndefined();
    mic.glass();
    expect(mic.shot(8100, 'Jake', 'slice')).toMatch(/wall|glass/i);
  });

  it('rotates variants even when the same winner keeps hitting aces', () => {
    const mic = new MatchCommentary();
    const lines = new Set();
    for (let i = 0; i < 3; i++) {
      mic.shot(i * 9000, 'Maya', 'serve');
      lines.add(mic.point(i * 9000 + 900, {p1: 0, p2: 2, pointsToWin: 11},
        { winner: 2, scored: true, reason: 'Ball bounced twice' }, 'Maya'));
    }
    expect(lines.has(undefined)).toBe(false);
    expect(lines.size).toBe(3);
  });

  it('tracks a comeback even through a change of serve', () => {
    const mic = new MatchCommentary();
    const state = createRulesState(1, 11);
    state.p2 = 3;
    for (const fault of [2, 1, 2, 2] as const) {
      const result = awardFault(state, fault, 'Ball hit the net');
      mic.point(0, state, result, fault === 1 ? 'Maya' : 'Jake');
    }
    expect(mic.point(4000, state, awardFault(state, 2, 'Ball hit the net'), 'Jake')).toMatch(/back|level/i);
  });

  it('celebrates a new wall record without calling every return', () => {
    const mic = new MatchCommentary();
    expect(mic.wall(0, 4, 8)).toBeUndefined();
    expect(mic.wall(1000, 9, 8)).toMatch(/9/);
    expect(mic.wall(2000, 10, 9)).toBeUndefined();
  });
});
