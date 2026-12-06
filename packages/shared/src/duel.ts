import { z } from 'zod';
import { QUESTIONS_PER_ROUND, QUESTION_MS } from './round';
import { answerPoints, type Tier } from './scoring';

// ---------- Duels en temps réel ----------

/** Un duel rejoue une manche du jour : 7 questions, 20 s chacune, les deux pilotes en même temps. */
export const DUEL_QUESTIONS = QUESTIONS_PER_ROUND;
/** Compte à rebours avant la première question. */
export const DUEL_COUNTDOWN_MS = 3_000;
/** Pause entre deux questions : les réponses des deux pilotes sont dévoilées. */
export const DUEL_REVEAL_MS = 4_000;
/** Une invitation non acceptée expire. */
export const DUEL_INVITE_TTL_MS = 15 * 60_000;
/** Une recherche d'adversaire au hasard s'arrête au bout de ce délai. */
export const DUEL_QUEUE_TTL_MS = 2 * 60_000;
/** Chemin du temps réel (Socket.IO), derrière le même domaine que le site. */
export const REALTIME_PATH = '/ws/socket.io/';

/** Bonus de vitesse : jusqu'à +50 % pour une réponse immédiate, 0 % à la dernière seconde. */
export const DUEL_SPEED_BONUS = 0.5;

/**
 * Points d'une bonne réponse en duel : rareté (comme la partie du jour), multipliée par la vitesse. Une réponse rare
 * ET rapide rapporte le plus.
 */
export function duelPoints(share: number, elapsedMs: number): number {
  const left = Math.min(1, Math.max(0, 1 - elapsedMs / QUESTION_MS));
  return Math.round(answerPoints(share) * (1 + DUEL_SPEED_BONUS * left));
}

export interface DuelTotals {
  score: number;
  /** Temps cumulé des bonnes réponses (départage les égalités : le plus rapide gagne). */
  timeMs: number;
}

/** Issue pour le pilote `a` : score, puis temps cumulé ; sinon égalité. */
export function duelOutcome(a: DuelTotals, b: DuelTotals): 'won' | 'lost' | 'draw' {
  if (a.score !== b.score) return a.score > b.score ? 'won' : 'lost';
  if (a.timeMs !== b.timeMs && (a.score > 0 || b.score > 0))
    return a.timeMs < b.timeMs ? 'won' : 'lost';
  return 'draw';
}

export const DUEL_STATUSES = ['waiting', 'asking', 'reveal', 'finished', 'cancelled'] as const;
export type DuelStatus = (typeof DUEL_STATUSES)[number];

export interface DuelPick {
  label: string | null;
  tier: Tier | null;
  points: number;
}

export interface DuelSide {
  name: string;
  score: number;
  /** A fini la question en cours (bonne réponse, essais épuisés ou passe) : jamais SA réponse avant le dévoilement. */
  done: boolean;
  /** Connecté au temps réel en ce moment. */
  online: boolean;
}

export interface DuelView {
  id: string;
  kind: 'invite' | 'random';
  status: DuelStatus;
  /** Code d'invitation : seulement pour son créateur, tant que personne ne l'a rejoint. */
  code: string | null;
  day: string;
  round: number;
  /** Question en cours (1 à 7), 0 avant le départ. */
  position: number;
  /** Temps restant de la phase en cours (compte à rebours, question, dévoilement, attente). */
  remainingMs: number;
  /** Compte à rebours avant la question en cours. */
  startsInMs: number;
  question: { position: number; theme: string; prompt: string } | null;
  attemptsLeft: number;
  me: DuelSide;
  opponent: DuelSide | null;
  /** Questions terminées, avec les réponses des deux pilotes. */
  history: { position: number; prompt: string; mine: DuelPick; theirs: DuelPick }[];
  result: 'won' | 'lost' | 'draw' | null;
  /** Abandon : qui est parti. */
  forfeit: 'me' | 'opponent' | null;
}

export interface DuelAnswerResponse {
  verdict: 'accepted' | 'refused' | 'closed';
  label?: string;
  duel: DuelView;
}

export interface DuelHistoryRow {
  id: string;
  day: string;
  opponent: string;
  mine: number;
  theirs: number;
  result: 'won' | 'lost' | 'draw';
}

export const duelJoinSchema = z.object({ code: z.string().max(12) });
