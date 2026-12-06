import { QUESTIONS_PER_ROUND, ROUNDS_PER_DAY } from './round';
import { addDays, daysBetween } from './time';

/**
 * Composition de la partie du jour : 21 questions validées, réparties en 3 manches de 7. Fonction pure et
 * déterministe (même jour, même banque, même historique → même partie), pour pouvoir la recalculer et la tester.
 *
 * Règles :
 *  - une question ne revient pas avant REUSE_DAYS jours ;
 *  - pas deux fois le même thème dans la journée tant que la banque le permet, et les thèmes les moins récemment
 *    joués passent en premier : chaque thème revient régulièrement sans dominer ;
 *  - au plus une question pointue (difficulté 3) par manche, et au moins 4 questions grand public (difficulté 1) ;
 *  - si la banque ne suffit plus (alerte de l'admin ignorée), on reprend les questions jouées il y a le plus
 *    longtemps plutôt que de ne pas avoir de partie.
 */

export const QUESTIONS_PER_DAY = QUESTIONS_PER_ROUND * ROUNDS_PER_DAY;
export const REUSE_DAYS = 365;
const MAX_HARD_PER_ROUND = 1;
const MIN_EASY_PER_ROUND = 4;

export interface ScheduleCandidate {
  id: string;
  theme: string;
  difficulty: 1 | 2 | 3;
  /** Dernier jour où elle a été jouée (AAAA-MM-JJ), ou null. */
  lastUsed: string | null;
}

export interface DayPlan {
  /** rounds[0] = manche 1 : identifiants dans l'ordre de jeu. */
  rounds: string[][];
  /** Questions reprises avant REUSE_DAYS jours, faute de mieux (0 en temps normal). */
  reused: number;
}

/** Graine 32 bits tirée d'un texte (FNV-1a). */
export function seedOf(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Générateur pseudo-aléatoire déterministe (mulberry32), dans [0, 1). */
export function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** Questions encore jouables à `day` sans enfreindre la règle d'un an. */
export function isFresh(c: Pick<ScheduleCandidate, 'lastUsed'>, day: string): boolean {
  return c.lastUsed === null || daysBetween(c.lastUsed, day) >= REUSE_DAYS;
}

/**
 * Jours de jeu restants avec les questions validées et encore fraîches (pour l'alerte « moins de 30 jours »).
 * Approximation honnête : nombre de questions fraîches ÷ 21.
 */
export function daysOfStock(candidates: readonly ScheduleCandidate[], day: string): number {
  return Math.floor(candidates.filter((c) => isFresh(c, day)).length / QUESTIONS_PER_DAY);
}

export function planDay(
  day: string,
  candidates: readonly ScheduleCandidate[],
  themeLastUsed: Readonly<Record<string, string>> = {},
): DayPlan {
  const rand = prng(seedOf(`stellar:${day}`));
  // Ordre de préférence : fraîches d'abord ; parmi elles, thème le moins récemment joué ; puis au hasard. Le tirage
  // dépend du jour et de l'identifiant, pas de l'ordre de la banque : même résultat quel que soit l'ordre reçu.
  const keyed = candidates.map((c) => ({
    c,
    fresh: isFresh(c, day),
    themeAge: themeLastUsed[c.theme] ? daysBetween(themeLastUsed[c.theme]!, day) : 10_000,
    lastAge: c.lastUsed ? daysBetween(c.lastUsed, day) : 100_000,
    r: seedOf(`stellar:${day}:${c.id}`),
  }));
  keyed.sort(
    (a, b) =>
      Number(b.fresh) - Number(a.fresh) ||
      // Les fraîches : thème le plus ancien d'abord. Les reprises : la plus anciennement jouée d'abord.
      (a.fresh ? b.themeAge - a.themeAge : b.lastAge - a.lastAge) ||
      a.r - b.r ||
      (a.c.id < b.c.id ? -1 : 1),
  );

  const picked: ScheduleCandidate[] = [];
  const themes = new Set<string>();
  const taken = new Set<string>();
  const counts = { hard: 0, easy: 0, medium: 0 };
  const maxHard = MAX_HARD_PER_ROUND * ROUNDS_PER_DAY;
  const maxNotEasy = QUESTIONS_PER_DAY - MIN_EASY_PER_ROUND * ROUNDS_PER_DAY;
  const fits = (
    k: (typeof keyed)[number],
    freshOnly: boolean,
    strictTheme: boolean,
    strictMix: boolean,
  ) => {
    const c = k.c;
    if (taken.has(c.id)) return false;
    if (freshOnly && !k.fresh) return false;
    if (strictTheme && themes.has(c.theme)) return false;
    if (strictMix) {
      if (c.difficulty === 3 && counts.hard >= maxHard) return false;
      if (c.difficulty !== 1 && counts.hard + counts.medium >= maxNotEasy) return false;
    }
    return true;
  };
  const take = (c: ScheduleCandidate) => {
    picked.push(c);
    taken.add(c.id);
    themes.add(c.theme);
    if (c.difficulty === 3) counts.hard++;
    else if (c.difficulty === 2) counts.medium++;
    else counts.easy++;
  };
  // Passes de plus en plus souples : la règle d'un an passe avant tout ; puis thème unique et équilibre, équilibre
  // seul, rien.
  for (const freshOnly of [true, false]) {
    for (const [strictTheme, strictMix] of [
      [true, true],
      [false, true],
      [false, false],
    ] as const) {
      for (const k of keyed) {
        if (picked.length === QUESTIONS_PER_DAY) break;
        if (fits(k, freshOnly, strictTheme, strictMix)) take(k.c);
      }
    }
  }
  if (picked.length < QUESTIONS_PER_DAY) {
    throw new Error(`banque insuffisante : ${picked.length} questions pour ${QUESTIONS_PER_DAY}`);
  }

  // Répartition : les pointues une par manche, puis les autres en tourniquet, puis un mélange dans chaque manche
  // (la pointue n'est pas toujours la première).
  const rounds: ScheduleCandidate[][] = Array.from({ length: ROUNDS_PER_DAY }, () => []);
  const hard = picked.filter((c) => c.difficulty === 3);
  const rest = picked.filter((c) => c.difficulty !== 3).sort((a, b) => a.difficulty - b.difficulty);
  hard.forEach((c, i) => rounds[i % ROUNDS_PER_DAY]!.push(c));
  let i = 0;
  for (const c of rest) {
    while (rounds[i % ROUNDS_PER_DAY]!.length >= QUESTIONS_PER_ROUND) i++;
    rounds[i % ROUNDS_PER_DAY]!.push(c);
    i++;
  }
  const shuffled = rounds.map((r) => {
    const a = [...r];
    for (let j = a.length - 1; j > 0; j--) {
      const k = Math.floor(rand() * (j + 1));
      [a[j], a[k]] = [a[k]!, a[j]!];
    }
    return a.map((c) => c.id);
  });
  return { rounds: shuffled, reused: picked.filter((c) => !isFresh(c, day)).length };
}

/** Prochain jour où une question peut revenir. */
export const freshAgainOn = (lastUsed: string): string => addDays(lastUsed, REUSE_DAYS);
