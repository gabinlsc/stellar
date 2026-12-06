import { prng, seedOf } from './schedule';
import { TIERS, ZONES, formatKm, scoreToKm, zoneOf, type Tier } from './scoring';

/**
 * Progression : quêtes du jour, succès, crédits, apparences du vaisseau, collection, partage. Règles pures, testées ;
 * le serveur les applique et garde ce qui est acquis. Les crédits sont 100 % virtuels : jamais achetables, sans
 * aucune valeur, ils ne se perdent qu'en dépensant.
 */

// ---------- Statistiques ----------

/** Rang d'un niveau de rareté (0 = Satellite … 6 = palier caché). */
export const tierRank = (tier: Tier): number => TIERS.findIndex((t) => t.id === tier);

/** Une manche classée terminée, telle que la progression la voit. */
export interface RoundStats {
  score: number;
  /** Niveau de chaque question (null : pas de réponse), dans l'ordre. */
  tiers: (Tier | null)[];
  lastSecond: number;
  eventWon: boolean;
}

/** Ce qu'un joueur a fait aujourd'hui (quêtes du jour). */
export interface DayStats {
  rounds: RoundStats[];
}

/** Ce qu'un joueur a fait depuis toujours (succès). */
export interface LifetimeStats {
  rounds: number;
  days: number;
  bestScore: number;
  /** Nombre de réponses par niveau atteint. */
  tiers: Partial<Record<Tier, number>>;
  perfectRounds: number;
  bestRareRun: number;
  eventsWon: number;
  lastSecond: number;
  contestsAccepted: number;
  /** Distance cumulée de toutes les manches classées (km). */
  totalKm: number;
}

const RARE_RANK = tierRank('pulsar');

const isRare = (t: Tier | null) => t !== null && tierRank(t) >= RARE_RANK;

export function rareRun(tiers: readonly (Tier | null)[]): number {
  let best = 0;
  let run = 0;
  for (const t of tiers) {
    run = isRare(t) ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return best;
}

// ---------- Quêtes du jour ----------

export const QUESTS_PER_DAY = 3;
export const QUEST_REWARD = 30;

export interface QuestDef {
  id: string;
  label: string;
  /** Avancement (0 à goal). */
  progress: (d: DayStats) => number;
  goal: number;
}

const answers = (d: DayStats) => d.rounds.flatMap((r) => r.tiers);
const atLeast = (d: DayStats, tier: Tier) =>
  answers(d).filter((t) => t !== null && tierRank(t) >= tierRank(tier)).length;

export const QUESTS: readonly QuestDef[] = [
  {
    id: 'trois-manches',
    label: 'Termine les 3 manches du jour',
    goal: 3,
    progress: (d) => d.rounds.length,
  },
  {
    id: 'lune',
    label: 'Atteins la Lune dans une manche',
    goal: 1,
    progress: (d) => (d.rounds.some((r) => r.score >= zoneScore('lune')) ? 1 : 0),
  },
  {
    id: 'mars',
    label: 'Atteins Mars dans une manche',
    goal: 1,
    progress: (d) => (d.rounds.some((r) => r.score >= zoneScore('mars')) ? 1 : 0),
  },
  {
    id: 'une-rare',
    label: 'Donne une réponse Pulsar ou plus rare',
    goal: 1,
    progress: (d) => atLeast(d, 'pulsar'),
  },
  {
    id: 'trois-rares',
    label: 'Donne 3 réponses rares dans la journée',
    goal: 3,
    progress: (d) => atLeast(d, 'pulsar'),
  },
  {
    id: 'supernova',
    label: 'Donne une réponse Supernova ou plus rare',
    goal: 1,
    progress: (d) => atLeast(d, 'supernova'),
  },
  {
    id: 'derniere-seconde',
    label: 'Valide une réponse dans les 3 dernières secondes',
    goal: 1,
    progress: (d) => d.rounds.reduce((s, r) => s + r.lastSecond, 0),
  },
  {
    id: 'evenement',
    label: 'Réussis un événement spatial',
    goal: 1,
    progress: (d) => d.rounds.filter((r) => r.eventWon).length,
  },
  {
    id: 'quinze-reponses',
    label: 'Trouve 15 bonnes réponses dans la journée',
    goal: 15,
    progress: (d) => answers(d).filter((t) => t !== null).length,
  },
  {
    id: 'sans-faute',
    label: 'Fais un sans-faute : 7 bonnes réponses sur 7',
    goal: 1,
    progress: (d) => (d.rounds.some((r) => r.tiers.every((t) => t !== null)) ? 1 : 0),
  },
  {
    id: 'serie',
    label: 'Enchaîne 2 réponses rares d’affilée',
    goal: 2,
    progress: (d) => Math.max(0, ...d.rounds.map((r) => rareRun(r.tiers))),
  },
];

function zoneScore(id: string): number {
  return ZONES.find((z) => z.id === id)!.score;
}

/** Les 3 quêtes du jour : les mêmes pour tous, tirées au sort à partir de la date. */
export function questsOf(day: string): QuestDef[] {
  const rand = prng(seedOf(`stellar:quetes:${day}`));
  const pool = [...QUESTS];
  const out: QuestDef[] = [];
  while (out.length < QUESTS_PER_DAY)
    out.push(pool.splice(Math.floor(rand() * pool.length), 1)[0]!);
  return out;
}

export interface QuestView {
  id: string;
  label: string;
  progress: number;
  goal: number;
  done: boolean;
  reward: number;
}

export function questViews(
  day: string,
  stats: DayStats,
  alreadyDone: ReadonlySet<string>,
): QuestView[] {
  return questsOf(day).map((q) => {
    const progress = Math.min(q.goal, q.progress(stats));
    return {
      id: q.id,
      label: q.label,
      progress: alreadyDone.has(q.id) ? q.goal : progress,
      goal: q.goal,
      done: alreadyDone.has(q.id) || progress >= q.goal,
      reward: QUEST_REWARD,
    };
  });
}

// ---------- Succès ----------

export interface AchievementDef {
  id: string;
  label: string;
  description: string;
  reward: number;
  check: (s: LifetimeStats) => boolean;
}

const reached = (s: LifetimeStats, zone: string) => s.bestScore >= zoneScore(zone);
const tierCount = (s: LifetimeStats, tier: Tier) =>
  TIERS.filter((t) => tierRank(t.id) >= tierRank(tier)).reduce(
    (n, t) => n + (s.tiers[t.id] ?? 0),
    0,
  );

export const ACHIEVEMENTS: readonly AchievementDef[] = [
  {
    id: 'decollage',
    label: 'Décollage',
    description: 'Termine ta première manche.',
    reward: 20,
    check: (s) => s.rounds >= 1,
  },
  {
    id: 'lune',
    label: 'Premier pas',
    description: 'Atteins la Lune dans une manche.',
    reward: 30,
    check: (s) => reached(s, 'lune'),
  },
  {
    id: 'mars',
    label: 'Planète rouge',
    description: 'Atteins Mars dans une manche.',
    reward: 50,
    check: (s) => reached(s, 'mars'),
  },
  {
    id: 'jupiter',
    label: 'Géante gazeuse',
    description: 'Atteins Jupiter dans une manche.',
    reward: 80,
    check: (s) => reached(s, 'jupiter'),
  },
  {
    id: 'neptune',
    label: 'Aux confins',
    description: 'Atteins Neptune dans une manche.',
    reward: 120,
    check: (s) => reached(s, 'neptune'),
  },
  {
    id: 'heliopause',
    label: 'Hors du vent solaire',
    description: 'Franchis l’héliopause dans une manche.',
    reward: 160,
    check: (s) => reached(s, 'heliopause'),
  },
  {
    id: 'voyager',
    label: 'Comme Voyager 1',
    description: 'Rejoins Voyager 1 : une manche parfaite.',
    reward: 300,
    check: (s) => reached(s, 'voyager'),
  },
  {
    id: 'pulsar',
    label: 'Signal régulier',
    description: 'Donne une réponse Pulsar ou plus rare.',
    reward: 20,
    check: (s) => tierCount(s, 'pulsar') >= 1,
  },
  {
    id: 'supernova',
    label: 'Explosion',
    description: 'Donne une réponse Supernova ou plus rare.',
    reward: 40,
    check: (s) => tierCount(s, 'supernova') >= 1,
  },
  {
    id: 'trou-noir',
    label: 'Horizon des événements',
    description: 'Donne une réponse Trou noir.',
    reward: 80,
    check: (s) => tierCount(s, 'trou-noir') >= 1,
  },
  {
    id: 'wow',
    label: 'Wow!',
    description: 'Capte le signal secret.',
    reward: 200,
    check: (s) => (s.tiers.wow ?? 0) >= 1,
  },
  {
    id: 'cent-rares',
    label: 'Chasseur d’étoiles',
    description: 'Donne 100 réponses rares au total.',
    reward: 150,
    check: (s) => tierCount(s, 'pulsar') >= 100,
  },
  {
    id: 'sans-faute',
    label: 'Sans-faute',
    description: 'Trouve 7 bonnes réponses sur 7 dans une manche.',
    reward: 40,
    check: (s) => s.perfectRounds >= 1,
  },
  {
    id: 'serie',
    label: 'Pluie d’étoiles filantes',
    description: 'Enchaîne 6 réponses rares d’affilée.',
    reward: 120,
    check: (s) => s.bestRareRun >= 6,
  },
  {
    id: 'evenements',
    label: 'Météo spatiale',
    description: 'Réussis 10 événements spatiaux.',
    reward: 60,
    check: (s) => s.eventsWon >= 10,
  },
  {
    id: 'derniere-seconde',
    label: 'Sur le fil',
    description: 'Valide 20 réponses dans les 3 dernières secondes.',
    reward: 40,
    check: (s) => s.lastSecond >= 20,
  },
  {
    id: 'cinquante-manches',
    label: 'Pilote confirmé',
    description: 'Termine 50 manches classées.',
    reward: 80,
    check: (s) => s.rounds >= 50,
  },
  {
    id: 'sept-jours',
    label: 'Habitué du cosmos',
    description: 'Joue 7 jours différents.',
    reward: 50,
    check: (s) => s.days >= 7,
  },
  {
    id: 'cent-jours',
    label: 'Vétéran de l’espace',
    description: 'Joue 100 jours différents.',
    reward: 250,
    check: (s) => s.days >= 100,
  },
  {
    id: 'contestation',
    label: 'Œil de lynx',
    description: 'Fais accepter une réponse que tu as contestée.',
    reward: 40,
    check: (s) => s.contestsAccepted >= 1,
  },
  {
    id: 'annee-lumiere',
    label: 'Grand voyageur',
    description: 'Parcours 100 milliards de km au total.',
    reward: 150,
    check: (s) => s.totalKm >= 100_000_000_000,
  },
];

export const achievementsEarned = (s: LifetimeStats): string[] =>
  ACHIEVEMENTS.filter((a) => a.check(s)).map((a) => a.id);

// ---------- Crédits ----------

/** Crédits d'une manche classée terminée : 10, plus 1 par tranche de 100 points (80 au plus). */
export const roundCredits = (score: number): number =>
  10 + Math.min(70, Math.floor(Math.max(0, score) / 100));

// ---------- Apparences du vaisseau ----------

export type SkinRarity = 'commune' | 'rare' | 'epique' | 'legendaire';

export interface Skin {
  id: string;
  name: string;
  rarity: SkinRarity;
  /** Couleurs : coque, ailerons, hublot, flamme. */
  colors: { body: string; fins: string; window: string; flame: string };
}

/** Prix d'une apparence achetée directement, par rareté. */
export const SKIN_PRICE: Record<SkinRarity, number> = {
  commune: 100,
  rare: 250,
  epique: 500,
  legendaire: 1000,
};
/** Coffre : une apparence au hasard (jamais une déjà possédée), moins chère qu'un achat direct en moyenne. */
export const CHEST_PRICE = 150;
const CHEST_WEIGHT: Record<SkinRarity, number> = {
  commune: 60,
  rare: 28,
  epique: 10,
  legendaire: 2,
};

export const DEFAULT_SKIN = 'classique';

export const SKINS: readonly Skin[] = [
  {
    id: 'classique',
    name: 'Classique',
    rarity: 'commune',
    colors: { body: '#FFFDF0', fins: '#8FD3FF', window: '#C3A6FF', flame: '#FF9478' },
  },
  {
    id: 'menthe',
    name: 'Menthe glaciale',
    rarity: 'commune',
    colors: { body: '#FFFDF0', fins: '#7BE0AD', window: '#8FD3FF', flame: '#FFD84D' },
  },
  {
    id: 'banane',
    name: 'Banane cosmique',
    rarity: 'commune',
    colors: { body: '#FFD84D', fins: '#FF9478', window: '#FFFDF0', flame: '#FF9478' },
  },
  {
    id: 'corail',
    name: 'Récif de corail',
    rarity: 'commune',
    colors: { body: '#FF9478', fins: '#FFFDF0', window: '#8FD3FF', flame: '#FFD84D' },
  },
  {
    id: 'lilas',
    name: 'Lilas lunaire',
    rarity: 'commune',
    colors: { body: '#C3A6FF', fins: '#FFFDF0', window: '#FFD84D', flame: '#FF9478' },
  },
  {
    id: 'ciel',
    name: 'Ciel d’été',
    rarity: 'commune',
    colors: { body: '#8FD3FF', fins: '#FFD84D', window: '#FFFDF0', flame: '#FF9478' },
  },
  {
    id: 'peche',
    name: 'Pêche de Mars',
    rarity: 'rare',
    colors: { body: '#FFC9A8', fins: '#FF9478', window: '#C3A6FF', flame: '#FFD84D' },
  },
  {
    id: 'nebuleuse',
    name: 'Nébuleuse rose',
    rarity: 'rare',
    colors: { body: '#FF8AD8', fins: '#C3A6FF', window: '#FFFDF0', flame: '#FFD84D' },
  },
  {
    id: 'aurore',
    name: 'Aurore boréale',
    rarity: 'rare',
    colors: { body: '#7BE0AD', fins: '#C3A6FF', window: '#8FD3FF', flame: '#FF8AD8' },
  },
  {
    id: 'eclipse',
    name: 'Éclipse',
    rarity: 'rare',
    colors: { body: '#33287A', fins: '#FFD84D', window: '#FFFDF0', flame: '#FF9478' },
  },
  {
    id: 'saturne',
    name: 'Anneaux de Saturne',
    rarity: 'epique',
    colors: { body: '#FFD84D', fins: '#C3A6FF', window: '#8FD3FF', flame: '#FF8AD8' },
  },
  {
    id: 'pulsar',
    name: 'Pulsar',
    rarity: 'epique',
    colors: { body: '#221A57', fins: '#8FD3FF', window: '#7BE0AD', flame: '#8FD3FF' },
  },
  {
    id: 'supernova',
    name: 'Supernova',
    rarity: 'epique',
    colors: { body: '#FF9478', fins: '#FFD84D', window: '#FF8AD8', flame: '#FFFDF0' },
  },
  {
    id: 'trou-noir',
    name: 'Trou noir',
    rarity: 'legendaire',
    colors: { body: '#111111', fins: '#33287A', window: '#FF8AD8', flame: '#C3A6FF' },
  },
  {
    id: 'voyager',
    name: 'Voyager d’or',
    rarity: 'legendaire',
    colors: { body: '#FFD84D', fins: '#FFD84D', window: '#111111', flame: '#FFFDF0' },
  },
];

export const skinById = (id: string): Skin => SKINS.find((s) => s.id === id) ?? SKINS[0]!;

/** Tirage d'un coffre parmi les apparences pas encore possédées (null : tout est déjà à toi). `r` dans [0, 1). */
export function drawChest(owned: ReadonlySet<string>, r: number): Skin | null {
  const left = SKINS.filter((s) => !owned.has(s.id));
  if (!left.length) return null;
  const total = left.reduce((n, s) => n + CHEST_WEIGHT[s.rarity], 0);
  let x = r * total;
  for (const s of left) {
    x -= CHEST_WEIGHT[s.rarity];
    if (x < 0) return s;
  }
  /* c8 ignore next */
  return left[left.length - 1]!;
}

// ---------- Partage ----------

export const TIER_EMOJI: Record<Tier, string> = {
  satellite: '🛰️',
  comete: '☄️',
  nebuleuse: '🌌',
  pulsar: '💫',
  supernova: '💥',
  'trou-noir': '🕳️',
  wow: '📡',
};

/** Grille à partager, façon Wordle : niveaux et distance, jamais une réponse. */
export function shareText(
  day: string,
  round: number,
  score: number,
  tiers: readonly (Tier | null)[],
  url: string,
): string {
  const date = new Intl.DateTimeFormat('fr-FR', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(new Date(`${day}T12:00:00Z`));
  const grid = tiers.map((t) => (t ? TIER_EMOJI[t] : '⬛')).join('');
  const zone = zoneOf(score);
  return [
    `STELLAR · ${date} · manche ${round}`,
    grid,
    `🚀 ${formatKm(scoreToKm(score))}${zone ? ` · ${zone.label}` : ''}`,
    url,
  ].join('\n');
}
