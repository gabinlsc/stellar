import { describe, expect, it } from 'vitest';
import { DUEL_SPEED_BONUS, duelOutcome, duelPoints } from './duel';
import { QUESTION_MS } from './round';
import { answerPoints } from './scoring';

describe('duelPoints', () => {
  it('rare et rapide rapporte le plus', () => {
    expect(duelPoints(0.001, 0)).toBe(Math.round(answerPoints(0.001) * (1 + DUEL_SPEED_BONUS)));
    expect(duelPoints(0.001, QUESTION_MS)).toBe(answerPoints(0.001));
    expect(duelPoints(0.001, 2_000)).toBeGreaterThan(duelPoints(0.001, 15_000));
    expect(duelPoints(0.001, 10_000)).toBeGreaterThan(duelPoints(0.3, 0));
  });

  it('le temps hors limites est borné', () => {
    expect(duelPoints(0.05, -500)).toBe(duelPoints(0.05, 0));
    expect(duelPoints(0.05, QUESTION_MS + 600)).toBe(duelPoints(0.05, QUESTION_MS));
  });

  it('croît quand la part baisse, à temps égal', () => {
    let prev = -1;
    for (let share = 0.9; share > 1e-6; share /= 1.7) {
      const p = duelPoints(share, 5_000);
      expect(p).toBeGreaterThanOrEqual(prev);
      prev = p;
    }
  });
});

describe('duelOutcome', () => {
  it('score, puis temps, sinon égalité', () => {
    expect(duelOutcome({ score: 10, timeMs: 9 }, { score: 5, timeMs: 1 })).toBe('won');
    expect(duelOutcome({ score: 5, timeMs: 1 }, { score: 10, timeMs: 9 })).toBe('lost');
    expect(duelOutcome({ score: 10, timeMs: 3 }, { score: 10, timeMs: 4 })).toBe('won');
    expect(duelOutcome({ score: 10, timeMs: 5 }, { score: 10, timeMs: 4 })).toBe('lost');
    expect(duelOutcome({ score: 10, timeMs: 4 }, { score: 10, timeMs: 4 })).toBe('draw');
    expect(duelOutcome({ score: 0, timeMs: 0 }, { score: 0, timeMs: 7 })).toBe('draw');
  });
});
