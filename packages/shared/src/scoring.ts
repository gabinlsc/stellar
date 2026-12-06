import { QUESTIONS_PER_ROUND } from './round';

/**
 * Rareté, points, bonus et distance. Fonctions pures : le serveur s'en sert pour l'estimation en direct et pour le
 * recalcul de la nuit, qui fixe le classement définitif. Même entrée, même résultat, à l'unité près.
 */

// ---------- Rareté ----------

/**
 * Poids de l'estimation écrite avec la question (démarrage à froid), en nombre de joueurs fictifs. Avec 10 joueurs,
 * elle pèse les trois quarts ; avec 1 000, 3 %.
 */
export const PRIOR_WEIGHT = 30;

/**
 * Rareté d'une réponse : part estimée des AUTRES joueurs du jour qui l'ont donnée. Le joueur lui-même n'est pas
 * compté, sinon le premier joueur d'une question verrait toutes ses réponses « courantes ».
 *
 * @param given  joueurs du jour qui ont donné cette réponse (lui compris, donc au moins 1)
 * @param seen   joueurs du jour qui ont eu cette question (lui compris, donc au moins `given`)
 * @param prior  estimation de départ (part des joueurs), 0 pour une réponse ajoutée par la modération
 */
export function rarityShare(given: number, seen: number, prior: number): number {
  const others = Math.max(0, given - 1);
  const pool = Math.max(0, seen - 1);
  return (others + PRIOR_WEIGHT * prior) / (pool + PRIOR_WEIGHT);
}

export type Tier =
  'satellite' | 'comete' | 'nebuleuse' | 'pulsar' | 'supernova' | 'trou-noir' | 'wow';

/** Les 6 niveaux, du plus courant au plus rare, puis le palier caché. Seuil : rareté strictement inférieure à `below`. */
export const TIERS: readonly { id: Tier; label: string; below: number; hidden?: true }[] = [
  { id: 'satellite', label: 'Satellite', below: Infinity },
  { id: 'comete', label: 'Comète', below: 0.2 },
  { id: 'nebuleuse', label: 'Nébuleuse', below: 0.08 },
  { id: 'pulsar', label: 'Pulsar', below: 0.03 },
  { id: 'supernova', label: 'Supernova', below: 0.01 },
  { id: 'trou-noir', label: 'Trou noir', below: 0.003 },
  { id: 'wow', label: 'Signal Wow!', below: 0.000_001, hidden: true },
];

/** Palier caché : il faut aussi assez de joueurs sur la question pour que « personne d'autre » ait un sens. */
export const WOW_MIN_PLAYERS = 20;

/** Une réponse est « rare » (série, chasseur de raretés) à partir du niveau Pulsar. */
export const RARE_BELOW = 0.03;

export function tierOf(share: number, seen: number): Tier {
  let tier: Tier = 'satellite';
  for (const t of TIERS) {
    if (t.id === 'wow' && seen < WOW_MIN_PLAYERS) continue;
    if (share < t.below) tier = t.id;
  }
  return tier;
}

export const tierLabel = (tier: Tier): string => TIERS.find((t) => t.id === tier)!.label;

// ---------- Points ----------

/** Rareté plancher pour le calcul des points (une rareté nulle ne vaut pas l'infini). */
export const MIN_SHARE = 0.000_001;
export const POINTS_PER_DECADE = 250;
/** Gros bonus du palier caché, en points. */
export const WOW_BONUS = 1_000;

/** Points d'une bonne réponse : 250 par facteur 10 de rareté (≈ 130 pour 30 %, 500 pour 1 %, 1 500 au plancher). */
export function answerPoints(share: number): number {
  const s = Math.min(1, Math.max(MIN_SHARE, share));
  return Math.round(POINTS_PER_DECADE * Math.log10(1 / s));
}

// ---------- Bonus d'une manche ----------

export const STREAK_STEP = 0.05;
export const STREAK_CAP = 0.25;
export const LAST_SECOND_BONUS = 0.1;
export const PERFECT_BONUS = 0.05;
export const HUNTER_BONUS = 0.1;
export const HUNTER_MIN_RARE = 5;
/** Bonus de distance d'un événement spatial réussi, en points. */
export const EVENT_BONUS = 200;
/** Un événement peut survenir une fois que la manche a dépassé ce cap (points de base cumulés). */
export const EVENT_CAP = 600;

export interface ScoredAnswer {
  /** null : pas de réponse (0 point). */
  share: number | null;
  tier: Tier | null;
  lastSecond: boolean;
}

export interface RoundScore {
  /** Points de chaque question (dernière seconde comprise), dans l'ordre. */
  perAnswer: number[];
  base: number;
  bonuses: {
    streak: number;
    perfect: number;
    hunter: number;
    /** Bonus d'événements spatiaux, en points. */
    events: number;
    /** Bonus du palier caché, en points. */
    wow: number;
  };
  /** Total entier : il sert au classement ; la distance en découle. */
  total: number;
}

/** Plus longue série de réponses rares consécutives. */
export function longestRareRun(answers: readonly ScoredAnswer[]): number {
  let best = 0;
  let run = 0;
  for (const a of answers) {
    run = a.share !== null && a.share < RARE_BELOW ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return best;
}

/** Série : +5 % par réponse rare au-delà de la première, dès 2 d'affilée, plafonné à +25 %. */
export const streakBonus = (run: number): number =>
  run < 2 ? 0 : Math.min(STREAK_CAP, STREAK_STEP * (run - 1));

export function scoreRound(answers: readonly ScoredAnswer[], eventsWon = 0): RoundScore {
  const perAnswer = answers.map((a) =>
    a.share === null
      ? 0
      : Math.round(answerPoints(a.share) * (a.lastSecond ? 1 + LAST_SECOND_BONUS : 1)),
  );
  const base = perAnswer.reduce((s, p) => s + p, 0);
  const correct = answers.filter((a) => a.share !== null);
  const rare = correct.filter((a) => a.share! < RARE_BELOW).length;
  const streak = streakBonus(longestRareRun(answers));
  const perfect = correct.length === QUESTIONS_PER_ROUND ? PERFECT_BONUS : 0;
  const hunter = rare >= HUNTER_MIN_RARE ? HUNTER_BONUS : 0;
  const wow = answers.filter((a) => a.tier === 'wow').length * WOW_BONUS;
  const events = eventsWon * EVENT_BONUS;
  const total = Math.round(base * (1 + streak + perfect + hunter)) + wow + events;
  return { perAnswer, base, bonuses: { streak, perfect, hunter, events, wow }, total };
}

// ---------- Distance ----------

/** Voyager 1, record symbolique, fixé une fois pour toutes. */
export const VOYAGER_KM = 25_000_000_000;

/**
 * Zones franchies dans l'ordre, avec le score qui les atteint. Distances depuis la Terre, moyennes et arrondies (les
 * planètes s'éloignent et se rapprochent au fil de l'année). Une manche parfaite (7 réponses « Trou noir » et tous
 * les bonus) atteint Voyager 1.
 */
export const ZONES: readonly { id: string; label: string; score: number; km: number }[] = [
  { id: 'atmosphere', label: 'Atmosphère', score: 50, km: 100 },
  { id: 'iss', label: 'Orbite basse (ISS)', score: 150, km: 400 },
  { id: 'geo', label: 'Orbite géostationnaire', score: 400, km: 35_786 },
  { id: 'lune', label: 'Lune', score: 900, km: 384_400 },
  { id: 'mars', label: 'Mars', score: 1_600, km: 225_000_000 },
  { id: 'asteroides', label: 'Ceinture d’astéroïdes', score: 2_200, km: 300_000_000 },
  { id: 'jupiter', label: 'Jupiter', score: 2_800, km: 628_000_000 },
  { id: 'saturne', label: 'Saturne', score: 3_500, km: 1_275_000_000 },
  { id: 'uranus', label: 'Uranus', score: 4_300, km: 2_720_000_000 },
  { id: 'neptune', label: 'Neptune', score: 5_000, km: 4_350_000_000 },
  { id: 'pluton', label: 'Pluton', score: 5_600, km: 5_750_000_000 },
  { id: 'heliopause', label: 'Héliopause', score: 6_300, km: 18_000_000_000 },
  { id: 'voyager', label: 'Voyager 1', score: 6_800, km: VOYAGER_KM },
];

/**
 * Distance parcourue (km) pour un score : correspondance fixe et strictement croissante. Linéaire jusqu'à
 * l'atmosphère, puis géométrique entre deux zones ; au-delà de Voyager 1, la dernière pente continue.
 */
export function scoreToKm(score: number): number {
  if (!(score > 0)) return 0;
  const first = ZONES[0]!;
  if (score <= first.score) return Math.round((score / first.score) * first.km);
  let i = 1;
  while (i < ZONES.length - 1 && score > ZONES[i]!.score) i++;
  const a = ZONES[i - 1]!;
  const b = ZONES[i]!;
  const t = (score - a.score) / (b.score - a.score);
  return Math.round(a.km * Math.pow(b.km / a.km, t));
}

/** Dernière zone franchie (null avant l'atmosphère). */
export function zoneOf(score: number): (typeof ZONES)[number] | null {
  let zone: (typeof ZONES)[number] | null = null;
  for (const z of ZONES) if (score >= z.score) zone = z;
  return zone;
}

/** « 384 400 km », « 1,3 milliard de km » : lisible, en français. */
export function formatKm(km: number): string {
  const n = (v: number, d: number) =>
    v.toLocaleString('fr-FR', { maximumFractionDigits: d }).replace(/\u202f|\u00a0/g, ' ');
  if (km < 1_000_000) return `${n(Math.round(km), 0)} km`;
  if (km < 1_000_000_000) {
    const m = km / 1_000_000;
    return `${n(m, m < 10 ? 1 : 0)} million${m >= 2 ? 's' : ''} de km`;
  }
  const g = km / 1_000_000_000;
  return `${n(g, g < 10 ? 1 : 0)} milliard${g >= 2 ? 's' : ''} de km`;
}

// ---------- Recalcul d'une journée ----------

export interface DayInput {
  /** Rareté de départ par question puis par réponse (0 si la réponse vient de la modération). */
  priors: ReadonlyMap<string, ReadonlyMap<string, number>>;
  /** Manches classées terminées de la journée. */
  plays: readonly {
    playId: string;
    userId: string;
    round: number;
    eventsWon: number;
    answers: readonly { questionId: string; answerId: string | null; lastSecond: boolean }[];
  }[];
}

export interface DayOutput {
  plays: Map<string, RoundScore & { tiers: (Tier | null)[] }>;
  /** Meilleure manche de chaque joueur, triée (rang 1 en tête ; ex aequo départagés par l'identifiant de joueur). */
  standings: { userId: string; playId: string; score: number; rank: number }[];
}

/**
 * Recalcul complet d'une journée, déterministe : les compteurs viennent de toutes les manches classées du jour.
 * Rang : 1 + nombre de joueurs strictement devant (les ex aequo partagent le rang).
 */
export function scoreDay(input: DayInput): DayOutput {
  const seen = new Map<string, number>();
  const given = new Map<string, number>();
  for (const p of input.plays) {
    for (const a of p.answers) {
      seen.set(a.questionId, (seen.get(a.questionId) ?? 0) + 1);
      if (a.answerId) {
        const k = `${a.questionId}\u0000${a.answerId}`;
        given.set(k, (given.get(k) ?? 0) + 1);
      }
    }
  }
  const plays = new Map<string, RoundScore & { tiers: (Tier | null)[] }>();
  for (const p of input.plays) {
    const scored = p.answers.map((a): ScoredAnswer => {
      if (!a.answerId) return { share: null, tier: null, lastSecond: false };
      const n = seen.get(a.questionId)!;
      const prior = input.priors.get(a.questionId)?.get(a.answerId) ?? 0;
      const share = rarityShare(given.get(`${a.questionId}\u0000${a.answerId}`)!, n, prior);
      return { share, tier: tierOf(share, n), lastSecond: a.lastSecond };
    });
    plays.set(p.playId, { ...scoreRound(scored, p.eventsWon), tiers: scored.map((s) => s.tier) });
  }
  const best = new Map<string, { playId: string; score: number; round: number }>();
  for (const p of input.plays) {
    const score = plays.get(p.playId)!.total;
    const cur = best.get(p.userId);
    if (!cur || score > cur.score || (score === cur.score && p.round < cur.round)) {
      best.set(p.userId, { playId: p.playId, score, round: p.round });
    }
  }
  const sorted = [...best.entries()]
    .map(([userId, b]) => ({ userId, playId: b.playId, score: b.score }))
    .sort((a, b) => b.score - a.score || (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0));
  const standings: DayOutput['standings'] = [];
  sorted.forEach((s, i) => {
    const prev = standings[i - 1];
    standings.push({ ...s, rank: prev && prev.score === s.score ? prev.rank : i + 1 });
  });
  return { plays, standings };
}
