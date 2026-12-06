import { z } from 'zod';
import { MAX_ANSWER_LENGTH } from './answers';

/**
 * Contrats de l'administration (réservée aux profils de ADMIN_PIDS). C'est le seul endroit où des réponses de la banque
 * quittent le serveur : vers l'administrateur, jamais vers un joueur.
 */

/** Sous ce nombre de jours de questions validées et encore jouables, l'admin affiche une alerte. */
export const STOCK_ALERT_DAYS = 30;

export interface AdminBatch {
  batch: string;
  status: 'pending' | 'approved' | 'rejected';
  questions: number;
  /** Questions écartées une à une par l'administrateur. */
  excluded: number;
  themes: number;
  difficulty: { easy: number; medium: number; hard: number };
  importedAt: string;
  reviewedAt: string | null;
}

export interface AdminOverview {
  batches: AdminBatch[];
  /** Jours de partie encore possibles avec les questions validées. */
  stockDays: number;
  alert: boolean;
  /** Réponses inconnues en attente (dont contestées). */
  pending: { unknown: number; contested: number };
}

export interface AdminAnswer {
  id: string;
  label: string;
  variants: string[];
  share: number;
  person: boolean;
  /** Ajoutée par la modération (pas encore dans le dépôt de la banque). */
  moderated: boolean;
}

export interface AdminQuestion {
  id: string;
  batch: string;
  theme: string;
  difficulty: 1 | 2 | 3;
  prompt: string;
  anecdote: string;
  source: { title: string; url: string };
  excluded: boolean;
  lastUsed: string | null;
  answers: AdminAnswer[];
}

export interface AdminBatchPage {
  batch: AdminBatch;
  questions: AdminQuestion[];
  page: number;
  pages: number;
}

/** Une écriture inconnue proposée par les joueurs, en attente de décision. */
export interface ModerationItem {
  questionId: string;
  prompt: string;
  /** Clé normalisée (sans espaces) : la décision vaut pour toutes les écritures qui y mènent. */
  key: string;
  /** Exemples tels que tapés (au plus 3). */
  samples: string[];
  attempts: number;
  players: number;
  contested: number;
  lastAt: string;
}

export const batchDecisionSchema = z.object({
  status: z.enum(['approved', 'rejected', 'pending']),
});
export const excludeSchema = z.object({ excluded: z.boolean() });

export const moderationDecisionSchema = z.discriminatedUnion('decision', [
  z.object({
    questionId: z.string().max(10),
    key: z.string().min(1).max(MAX_ANSWER_LENGTH),
    decision: z.literal('reject'),
  }),
  z.object({
    questionId: z.string().max(10),
    key: z.string().min(1).max(MAX_ANSWER_LENGTH),
    decision: z.literal('accept'),
    /** Rattacher à une réponse existante (autre écriture), ou null pour une nouvelle réponse. */
    answerId: z.string().max(80).nullable(),
    /** Libellé d'une nouvelle réponse. */
    label: z.string().trim().min(1).max(60).optional(),
  }),
]);

export interface ModerationResult {
  /** Manches créditées après coup (jour en cours et veille). */
  credited: number;
  /** Contestations closes. */
  contests: number;
}
