import { z } from 'zod';
import type { CardKind } from './collection';
import type { QuestView } from './progress';

/** Progression d'un joueur (avec ou sans profil glsc.fr). */
export interface ProgressView {
  credits: number;
  skin: string;
  skins: string[];
  day: string;
  quests: QuestView[];
  achievements: {
    id: string;
    label: string;
    description: string;
    reward: number;
    earnedAt: string | null;
  }[];
  cards: {
    id: string;
    kind: CardKind;
    name: string;
    /** Fiche et anecdote : seulement une fois débloquée. */
    fact: string | null;
    source: { title: string; url: string } | null;
    unlock: string;
    unlockedAt: string | null;
  }[];
  /** Gains de la dernière synchronisation (à fêter à l'écran). */
  news: { kind: 'quest' | 'achievement' | 'card'; label: string; credits: number }[];
}

/** Section `ship` de GET /api/me. */
export interface ShipInfo {
  credits: number;
  skin: string;
}

export const skinSchema = z.object({ skin: z.string().min(1).max(40) });

export interface ChestResult {
  skin: string;
  credits: number;
}

// ---------- Classements ----------

export const PERIODS = ['day', 'week', 'month'] as const;
export type Period = (typeof PERIODS)[number];
export const LEADERBOARD_SIZE = 50;

export const leaderboardQuerySchema = z.object({
  period: z.enum(PERIODS).default('day'),
  /** Un jour de la période voulue (par défaut aujourd'hui, heure de Paris). */
  day: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  league: z
    .string()
    .regex(/^[A-Za-z2-9]{6}$/)
    .optional(),
});

export interface LeaderboardRow {
  rank: number;
  name: string;
  score: number;
  /** Jours joués dans la période (semaine, mois). */
  days: number;
  me: boolean;
}

export interface LeaderboardView {
  period: Period;
  /** Premier et dernier jour de la période. */
  from: string;
  to: string;
  /** Faux tant qu'un jour de la période n'est pas recalculé (estimation). */
  final: boolean;
  players: number;
  top: LeaderboardRow[];
  /** La ligne du joueur, même au-delà du top 50 (null : pas classé ou pas de profil). */
  me: LeaderboardRow | null;
  league: { code: string; name: string } | null;
}

/** Palmarès des saisons (mois) passées. */
export interface SeasonView {
  month: string;
  podium: { rank: number; name: string; score: number }[];
}

// ---------- Ligues ----------

export const LEAGUE_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const MAX_LEAGUES_PER_USER = 10;
export const MAX_LEAGUE_MEMBERS = 200;

export const createLeagueSchema = z.object({ name: z.string().max(40) });
export const joinLeagueSchema = z.object({ code: z.string().max(12) });

export interface LeagueView {
  code: string;
  name: string;
  members: number;
  owner: boolean;
}
