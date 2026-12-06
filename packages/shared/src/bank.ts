import { z } from 'zod';

/**
 * Format de la banque de questions (dépôt privé `stellar-questions`, un fichier JSON par lot de 500). Le même schéma
 * valide les fichiers en CI de la banque et à l'import par le serveur. Il ne contient aucune question : ce dépôt-ci
 * est public, la banque ne l'est pas.
 */

/** Bonnes réponses minimum par question (règle de la banque). */
export const MIN_ANSWERS = 30;

/** Identifiant stable d'une question : `q` puis six chiffres (q000123). Il ne change jamais. */
export const QUESTION_ID_RE = /^q\d{6}$/;
/** Identifiant d'une réponse, unique dans sa question : minuscules, chiffres, tirets. */
export const ANSWER_ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** Thème : identifiant court en minuscules (liste dans THEMES de la banque). */
export const THEME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * Difficulté : 1 grand public, 2 un peu plus pointu, 3 pointu (rare, identifié comme tel).
 */
export const difficultySchema = z.union([z.literal(1), z.literal(2), z.literal(3)]);

const text = (min: number, max: number) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    .refine((s) => !/[\p{Cc}]/u.test(s), 'caractère de contrôle interdit');

export const bankAnswerSchema = z.object({
  id: z.string().regex(ANSWER_ID_RE, 'identifiant de réponse invalide'),
  label: text(1, 60),
  /** Autres écritures acceptées (le libellé est toujours accepté). */
  variants: z.array(text(1, 60)).max(30).default([]),
  /**
   * Estimation de départ : part des joueurs qui donneraient cette réponse (0 < rareté ≤ 1). Mélangée aux vraies
   * réponses du jour avec un poids qui décroît quand le nombre de joueurs augmente.
   */
  share: z.number().gt(0).max(1),
  /** Personne : le nom de famille seul est accepté s'il n'est pas ambigu. */
  person: z.boolean().default(false),
});

/** Événement spatial (pluie d'astéroïdes, tempête solaire…) : vrai/faux ou QCM, bonus de distance si juste. */
export const bankEventSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('truefalse'), prompt: text(10, 200), answer: z.boolean() }),
  z
    .object({
      kind: z.literal('choice'),
      prompt: text(10, 200),
      choices: z.array(text(1, 60)).min(3).max(4),
      /** Index de la bonne réponse dans `choices`. */
      answer: z.number().int().min(0).max(3),
    })
    .refine((e) => e.answer < e.choices.length, 'bonne réponse hors des choix')
    .refine(
      (e) => new Set(e.choices.map((c) => c.toLowerCase())).size === e.choices.length,
      'choix en double',
    ),
]);

export const bankQuestionSchema = z.object({
  id: z.string().regex(QUESTION_ID_RE, 'identifiant de question invalide (q000123)'),
  theme: z.string().regex(THEME_RE),
  difficulty: difficultySchema,
  /** Énoncé du type « Cite un… ». */
  prompt: text(8, 140),
  answers: z.array(bankAnswerSchema).min(MIN_ANSWERS, `au moins ${MIN_ANSWERS} bonnes réponses`),
  /** Anecdote vraie et vérifiable, montrée après la question. Ne doit citer aucune réponse rare. */
  anecdote: text(20, 400),
  source: z.object({ title: text(2, 160), url: z.string().url().startsWith('https://') }),
  event: bankEventSchema.optional(),
});

export const bankBatchSchema = z.object({
  /** Lot : « lot-001 »… Un lot se valide d'un coup dans l'admin. */
  batch: z.string().regex(/^lot-\d{3}$/),
  questions: z.array(bankQuestionSchema).min(1).max(500),
});

export type BankAnswer = z.infer<typeof bankAnswerSchema>;
export type BankEvent = z.infer<typeof bankEventSchema>;
export type BankQuestion = z.infer<typeof bankQuestionSchema>;
export type BankBatch = z.infer<typeof bankBatchSchema>;
