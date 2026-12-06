import { describe, expect, it } from 'vitest';
import {
  LATENCY_GRACE_MS,
  QUESTION_MS,
  answerElapsedMs,
  isLastSecond,
  remainingMs,
  roundUnlocked,
} from './round';

describe('chrono serveur', () => {
  it('temps restant : pauses déduites, jamais négatif', () => {
    expect(remainingMs(1_000, 0, 1_000)).toBe(QUESTION_MS);
    expect(remainingMs(1_000, 0, 6_000)).toBe(15_000);
    // 2 s de vérification : le chrono ne bouge pas pendant ce temps.
    expect(remainingMs(1_000, 2_000, 6_000)).toBe(17_000);
    expect(remainingMs(1_000, 0, 60_000)).toBe(0);
  });

  it('temps de réponse : marge réseau, plafond, trop tard', () => {
    expect(answerElapsedMs(0, 0, 4_321)).toBe(4_321);
    expect(answerElapsedMs(0, 1_000, 4_321)).toBe(3_321);
    expect(answerElapsedMs(0, 0, -5)).toBe(0); // horloge : jamais négatif
    expect(answerElapsedMs(0, 0, QUESTION_MS)).toBe(QUESTION_MS);
    expect(answerElapsedMs(0, 0, QUESTION_MS + LATENCY_GRACE_MS)).toBe(QUESTION_MS);
    expect(answerElapsedMs(0, 0, QUESTION_MS + LATENCY_GRACE_MS + 1)).toBeNull();
  });

  it('dernière seconde : les 3 dernières secondes', () => {
    expect(isLastSecond(16_999)).toBe(false);
    expect(isLastSecond(17_000)).toBe(true);
    expect(isLastSecond(QUESTION_MS)).toBe(true);
  });

  it('manches : la suivante s’ouvre quand la précédente est finie', () => {
    expect(roundUnlocked(1, new Set())).toBe(true);
    expect(roundUnlocked(2, new Set())).toBe(false);
    expect(roundUnlocked(2, new Set([1]))).toBe(true);
    expect(roundUnlocked(3, new Set([1]))).toBe(false);
    expect(roundUnlocked(3, new Set([1, 2]))).toBe(true);
    for (const bad of [0, 4, 1.5, NaN]) expect(roundUnlocked(bad, new Set([1, 2, 3]))).toBe(false);
  });
});
