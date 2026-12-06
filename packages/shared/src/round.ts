import { z } from 'zod';
import { MAX_ANSWER_LENGTH } from './answers';
import type { Tier } from './scoring';

/**
 * Règles d'une manche : nombre de questions, chrono, enchaînement. Le serveur applique ces règles avec SON horloge ;
 * le site ne fait qu'afficher le temps restant qu'il reçoit.
 */

export const ROUNDS_PER_DAY = 3;
export const QUESTIONS_PER_ROUND = 7;
/** Temps par question, partout (ordinateur et téléphone). */
export const QUESTION_MS = 20_000;
/**
 * Marge réseau : une réponse partie juste avant la fin et arrivée un peu après est encore acceptée. Le temps compté
 * pour le bonus « dernière seconde » reste celui de l'arrivée, plafonné à 20 s.
 */
export const LATENCY_GRACE_MS = 600;
/** Une réponse validée dans les 3 dernières secondes donne le bonus « dernière seconde ». */
export const LAST_SECOND_MS = 3_000;
/** Essais par question : une réponse refusée ne coûte rien, mais on ne peut pas tout essayer. */
export const MAX_ATTEMPTS = 6;
/** Délai minimum entre deux essais sur la même question (anti-rafale). */
export const MIN_ATTEMPT_GAP_MS = 400;
/**
 * Après minuit, une manche commencée la veille peut encore être terminée pendant ce délai ; ensuite, les questions
 * restantes comptent comme sans réponse. Les archives et le recalcul de la nuit attendent la fin de ce délai.
 */
export const DAY_GRACE_MS = 3 * 60_000;
/** Temps pour répondre à un événement spatial (vrai/faux ou QCM). */
export const EVENT_MS = 10_000;

/** Événements spatiaux : le nom change, la règle est la même (une question rapide, un bonus si c'est juste). */
export const EVENT_NAMES = [
  'Pluie d’astéroïdes',
  'Tempête solaire',
  'Éruption de rayons gamma',
  'Vent solaire',
] as const;

/** Temps restant d'une question à l'instant `now` (ms, jamais négatif). Le chrono ne tourne pas pendant les pauses. */
export function remainingMs(shownAt: number, pausedMs: number, now: number): number {
  return Math.max(0, QUESTION_MS - (now - shownAt - pausedMs));
}

/**
 * Temps de réponse retenu pour une réponse arrivée à `arrivedAt` : null si elle arrive trop tard (au-delà de la marge
 * réseau), sinon le temps écoulé plafonné à 20 s.
 */
export function answerElapsedMs(
  shownAt: number,
  pausedMs: number,
  arrivedAt: number,
): number | null {
  const elapsed = arrivedAt - shownAt - pausedMs;
  if (elapsed > QUESTION_MS + LATENCY_GRACE_MS) return null;
  return Math.min(Math.max(0, elapsed), QUESTION_MS);
}

/** Vrai si la réponse (temps écoulé) tombe dans les trois dernières secondes. */
export const isLastSecond = (elapsedMs: number): boolean =>
  elapsedMs >= QUESTION_MS - LAST_SECOND_MS;

/** Manche suivante accessible : la 1re toujours, la n+1 une fois la n terminée. */
export function roundUnlocked(round: number, finished: ReadonlySet<number>): boolean {
  if (!Number.isInteger(round) || round < 1 || round > ROUNDS_PER_DAY) return false;
  return round === 1 || finished.has(round - 1);
}

// ---------- Contrats de l'API de jeu ----------

export const startRoundSchema = z.object({ round: z.number().int().min(1).max(ROUNDS_PER_DAY) });
/** Un essai : texte libre, longueur bornée (au-delà, ce n'est pas une réponse). */
export const contestSchema = z.object({
  position: z.number().int().min(1).max(QUESTIONS_PER_ROUND),
});
export const attemptSchema = z.object({ text: z.string().max(MAX_ANSWER_LENGTH * 2) });
/** Réponse à un événement : vrai/faux (booléen) ou index du choix (QCM). */
export const eventAnswerSchema = z.object({
  choice: z.union([z.boolean(), z.number().int().min(0).max(3)]),
});

/** Événement spatial en cours, tel que le joueur le voit (jamais la bonne réponse). */
export interface EventView {
  name: string;
  prompt: string;
  /** Vrai/faux : pas de choix ; QCM : les choix, dans l'ordre. */
  choices: string[] | null;
  remainingMs: number;
}

/** Question telle que le joueur la voit : jamais une réponse. */
export interface QuestionView {
  position: number;
  questionId: string;
  prompt: string;
  theme: string;
  /** Temps restant selon le serveur, au moment de la réponse HTTP. */
  remainingMs: number;
}

export type AttemptVerdict =
  /** Bonne réponse : la question est terminée. */
  | { verdict: 'accepted'; label: string; elapsedMs: number; lastSecond: boolean }
  /** Pas dans la liste (ou ambiguë) : on peut réessayer tant qu'il reste du temps et des essais. */
  | { verdict: 'refused'; attemptsLeft: number; remainingMs: number; ambiguous: boolean }
  /** Trop tard ou plus d'essai : la question est terminée sans réponse. */
  | { verdict: 'closed' };

/** Bilan d'une question terminée, montré avec l'anecdote. */
export interface QuestionOutcome {
  position: number;
  prompt: string;
  /** Réponse retenue, ou null (pas de réponse, passée, temps écoulé). */
  label: string | null;
  elapsedMs: number | null;
  lastSecond: boolean;
  anecdote: string;
  source: { title: string; url: string };
  /** Dernière réponse refusée du joueur sur cette question (son propre texte), si la question est restée sans réponse. */
  refused: string | null;
  /**
   * « Je conteste » : `available` si une réponse a été refusée et rien n'est encore contesté ; puis l'état de la
   * contestation. `none` : rien à contester.
   */
  contest: 'none' | 'available' | 'open' | 'accepted' | 'rejected';
  /** Niveau de rareté (estimation en journée, définitif après le recalcul de la nuit). */
  tier: Tier | null;
  /** Points de la réponse, bonus « dernière seconde » compris. */
  points: number;
}

/** Réponse à un essai : le verdict et l'état de la manche après coup. */
export interface AttemptResponse {
  result: AttemptVerdict;
  play: PlayView;
}

export interface PlayView {
  playId: string;
  day: string;
  round: number;
  /** Partie classée (la première de cette manche) ou hors classement (archives, mode sans fin). */
  ranked: boolean;
  /** Questions terminées, dans l'ordre. */
  done: QuestionOutcome[];
  /** Question en cours, ou null entre deux questions / à la fin. */
  current: (QuestionView & { attemptsLeft: number }) | null;
  /** Événement spatial en cours (entre deux questions), ou null. */
  event: EventView | null;
  /** Issue de l'événement de la manche, s'il y en a eu un. */
  eventResult: 'won' | 'lost' | null;
  finished: boolean;
  /** Score de la manche en points (bonus compris) ; la distance en découle. */
  score: number;
  /** Vrai une fois le recalcul de la nuit passé : le score ne bougera plus. */
  final: boolean;
}

export interface DayView {
  day: string;
  /** Faux si la banque ne permet pas de partie aujourd'hui (rien à jouer, l'accueil l'explique). */
  ready: boolean;
  rounds: {
    round: number;
    status: 'locked' | 'open' | 'playing' | 'finished';
    playId: string | null;
    /** Score de la manche (estimation tant que la journée n'est pas recalculée). */
    score: number | null;
  }[];
  /** Instant (ISO) de la prochaine partie (minuit, heure de Paris). */
  nextDayAt: string;
}
