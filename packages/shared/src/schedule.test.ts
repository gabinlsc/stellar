import { describe, expect, it } from 'vitest';
import {
  QUESTIONS_PER_DAY,
  REUSE_DAYS,
  daysOfStock,
  freshAgainOn,
  isFresh,
  planDay,
  prng,
  seedOf,
  type ScheduleCandidate,
} from './schedule';
import { addDays, daysBetween } from './time';

/** Banque fictive : `n` questions sur `themes` thèmes, difficultés 1/2/3 dans les proportions 60/30/10 %. */
function bank(n: number, themes: number): ScheduleCandidate[] {
  const r = prng(42);
  return Array.from({ length: n }, (_, i) => {
    const x = r();
    return {
      id: `q${String(i).padStart(6, '0')}`,
      theme: `t${i % themes}`,
      difficulty: x < 0.6 ? 1 : x < 0.9 ? 2 : 3,
      lastUsed: null,
    };
  });
}

/** Joue `days` jours d'affilée en mettant à jour l'historique comme le ferait le serveur. */
function simulate(questions: ScheduleCandidate[], start: string, days: number) {
  const byId = new Map(questions.map((q) => [q.id, { ...q }]));
  const themeLast: Record<string, string> = {};
  const history: { day: string; plan: ReturnType<typeof planDay> }[] = [];
  let day = start;
  for (let d = 0; d < days; d++) {
    const plan = planDay(day, [...byId.values()], themeLast);
    history.push({ day, plan });
    for (const id of plan.rounds.flat()) {
      const q = byId.get(id)!;
      q.lastUsed = day;
      themeLast[q.theme] = day;
    }
    day = addDays(day, 1);
  }
  return { history, byId };
}

describe('partie du jour', () => {
  it('3 manches de 7, sans doublon, déterministe', () => {
    const qs = bank(500, 100);
    const a = planDay('2027-01-15', qs);
    const b = planDay('2027-01-15', [...qs].reverse());
    expect(a.rounds).toHaveLength(3);
    for (const r of a.rounds) expect(r).toHaveLength(7);
    expect(new Set(a.rounds.flat()).size).toBe(QUESTIONS_PER_DAY);
    // Même jour, même banque (dans n'importe quel ordre) → même partie.
    expect(b).toEqual(a);
    // Un autre jour → une autre partie.
    expect(planDay('2027-01-16', qs).rounds).not.toEqual(a.rounds);
  });

  it('420 jours simulés avec 9 000 questions et 110 thèmes : aucune question avant un an, thèmes variés, équilibre', () => {
    const qs = bank(9_000, 110);
    const { history } = simulate(qs, '2027-01-01', 420);
    const lastSeen = new Map<string, string>();
    const themeCount = new Map<string, number>();
    const byId = new Map(qs.map((q) => [q.id, q]));
    for (const { day, plan } of history) {
      expect(plan.reused).toBe(0);
      const ids = plan.rounds.flat();
      const dayThemes = ids.map((id) => byId.get(id)!.theme);
      // Pas deux fois le même thème dans la journée.
      expect(new Set(dayThemes).size).toBe(QUESTIONS_PER_DAY);
      for (const round of plan.rounds) {
        const diffs = round.map((id) => byId.get(id)!.difficulty);
        expect(diffs.filter((d) => d === 3).length).toBeLessThanOrEqual(1);
        expect(diffs.filter((d) => d === 1).length).toBeGreaterThanOrEqual(4);
      }
      for (const id of ids) {
        const prev = lastSeen.get(id);
        if (prev) expect(daysBetween(prev, day)).toBeGreaterThanOrEqual(REUSE_DAYS);
        lastSeen.set(id, day);
      }
      for (const t of dayThemes) themeCount.set(t, (themeCount.get(t) ?? 0) + 1);
    }
    // Chaque thème revient régulièrement, sans dominer : écart max / min faible.
    const counts = [...themeCount.values()];
    expect(counts.length).toBe(110);
    // (≈ 80 passages par thème ; les contraintes de difficulté créent de petits écarts.)
    expect(Math.max(...counts) / Math.min(...counts)).toBeLessThanOrEqual(1.1);
  });

  it('banque épuisée : reprend les plus anciennes plutôt que de ne pas jouer, et le dit', () => {
    const qs = bank(21 * 30, 40);
    const { history } = simulate(qs, '2027-03-01', 45);
    expect(history.slice(0, 30).every((h) => h.plan.reused === 0)).toBe(true);
    expect(history[30]!.plan.reused).toBe(QUESTIONS_PER_DAY);
    expect(() => planDay('2027-01-01', bank(20, 5))).toThrow(/banque insuffisante/);
  });

  it('peu de thèmes ou peu de questions faciles : la partie se fait quand même', () => {
    const qs = bank(200, 3).map((q) => ({ ...q, difficulty: 3 as const }));
    const plan = planDay('2027-05-05', qs);
    expect(plan.rounds.flat()).toHaveLength(QUESTIONS_PER_DAY);
  });

  it('stock et fraîcheur', () => {
    const qs = bank(21 * 40 + 5, 50);
    expect(daysOfStock(qs, '2027-01-01')).toBe(40);
    const used = qs.map((q, i) => (i < 21 * 10 ? { ...q, lastUsed: '2026-12-31' } : q));
    expect(daysOfStock(used, '2027-01-01')).toBe(30);
    expect(isFresh({ lastUsed: '2026-01-01' }, '2026-12-31')).toBe(false);
    expect(isFresh({ lastUsed: '2026-01-01' }, '2027-01-01')).toBe(true);
    expect(freshAgainOn('2026-01-01')).toBe('2027-01-01');
  });

  it('générateur : graine stable, valeurs dans [0, 1)', () => {
    expect(seedOf('stellar:2027-01-01')).toBe(seedOf('stellar:2027-01-01'));
    expect(seedOf('a')).not.toBe(seedOf('b'));
    const r = prng(1);
    for (let i = 0; i < 1000; i++) {
      const x = r();
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
  });
});
