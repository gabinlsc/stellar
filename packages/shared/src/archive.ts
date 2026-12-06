import { z } from 'zod';
import type { QuestionView } from './round';
import type { Tier } from './scoring';

// ---------- Archives publiques ----------

/** Réponses montrées par question dans les archives : les plus données, jamais les rares. */
export const ARCHIVE_TOP = 5;
/** Part minimale d'une réponse montrée dans les archives (au-dessous : nébuleuse ou plus rare, jamais dévoilée). */
export const ARCHIVE_MIN_SHARE = 0.08;
/** Jours listés par page d'archives. */
export const ARCHIVE_PAGE = 60;

const dayString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const archiveListSchema = z.object({ before: dayString.optional() });
export const archivePlaySchema = z.object({
  day: dayString,
  round: z.number().int().min(1).max(3),
});

export interface ArchiveDay {
  day: string;
  /** Pilotes classés ce jour-là. */
  players: number;
}

export interface ArchiveQuestion {
  position: number;
  theme: string;
  prompt: string;
  anecdote: string;
  source: { title: string; url: string };
  /** Réponses les plus données (part estimée), jamais les rares. */
  top: { label: string; share: number }[];
}

export interface ArchiveView {
  day: string;
  players: number;
  rounds: { round: number; questions: ArchiveQuestion[] }[];
}

// ---------- Mode sans fin ----------

/** Vies du mode sans fin : une question sans bonne réponse en coûte une. */
export const ENDLESS_LIVES = 3;

export interface EndlessOutcome {
  position: number;
  prompt: string;
  label: string | null;
  tier: Tier | null;
  points: number;
  anecdote: string;
  source: { title: string; url: string };
  lifeLost: boolean;
}

export interface EndlessView {
  runId: string;
  lives: number;
  /** Bonnes réponses de la partie. */
  found: number;
  score: number;
  /** Meilleur score du joueur en mode sans fin (cette partie comprise). */
  best: number;
  position: number;
  current: (QuestionView & { attemptsLeft: number }) | null;
  last: EndlessOutcome | null;
  over: boolean;
}

export interface EndlessAttempt {
  verdict: 'accepted' | 'refused' | 'closed';
  attemptsLeft?: number;
  remainingMs?: number;
  ambiguous?: boolean;
  run: EndlessView;
}
