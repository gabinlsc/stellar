import {
  STOCK_ALERT_DAYS,
  addDays,
  isLastSecond,
  LAST_SECOND_BONUS,
  parisDay,
  type AdminBatch,
  type AdminBatchPage,
  type AdminOverview,
  type AdminQuestion,
  type ModerationItem,
  type ModerationResult,
} from '@stellar/shared';
import type pg from 'pg';
import type { Db } from '../db/pool';
import { AppError } from '../http-error';
import { inTx } from '../users/service';
import { moderatedAnswerId, type AnswerBooks } from './answers';
import type { DailyService } from './daily';
import type { ScoringService } from './scoring';

const PAGE_SIZE = 25;

/** Clé d'un essai, calculée comme `compactKey` (le texte normalisé sans espaces). */
const KEY_SQL = `replace(t.normalized, ' ', '')`;

interface BatchRow {
  batch: string;
  status: AdminBatch['status'];
  imported_at: Date;
  reviewed_at: Date | null;
  questions: number;
  excluded: number;
  themes: number;
  easy: number;
  medium: number;
  hard: number;
}

const toBatch = (r: BatchRow): AdminBatch => ({
  batch: r.batch,
  status: r.status,
  questions: r.questions,
  excluded: r.excluded,
  themes: r.themes,
  difficulty: { easy: r.easy, medium: r.medium, hard: r.hard },
  importedAt: r.imported_at.toISOString(),
  reviewedAt: r.reviewed_at?.toISOString() ?? null,
});

/**
 * Administration de la banque : validation par lot, questions écartées, et file de modération des réponses inconnues
 * (les contestations des joueurs passent en tête). Une réponse acceptée l'est pour tout le monde ; les manches du
 * jour et de la veille sont créditées après coup (les jours plus anciens sont figés par le recalcul de la nuit).
 */
export class ModerationService {
  constructor(
    private readonly db: Db,
    private readonly books: AnswerBooks,
    private readonly daily: DailyService,
    private readonly scoring: ScoringService,
    private readonly now: () => number = Date.now,
  ) {}

  private async batches(where = '', params: unknown[] = []): Promise<AdminBatch[]> {
    const { rows } = await this.db.query<BatchRow>(
      `SELECT b.batch, b.status, b.imported_at, b.reviewed_at,
              count(q.id) FILTER (WHERE NOT q.retired)::int AS questions,
              count(q.id) FILTER (WHERE NOT q.retired AND q.excluded)::int AS excluded,
              count(DISTINCT q.theme) FILTER (WHERE NOT q.retired)::int AS themes,
              count(q.id) FILTER (WHERE NOT q.retired AND q.difficulty = 1)::int AS easy,
              count(q.id) FILTER (WHERE NOT q.retired AND q.difficulty = 2)::int AS medium,
              count(q.id) FILTER (WHERE NOT q.retired AND q.difficulty = 3)::int AS hard
       FROM question_batches b LEFT JOIN questions q ON q.batch = b.batch
       ${where}
       GROUP BY b.batch ORDER BY b.batch`,
      params,
    );
    return rows.map(toBatch);
  }

  async overview(): Promise<AdminOverview> {
    const stockDays = await this.daily.stock(parisDay(this.now()));
    const pending = await this.db.query<{ unknown: number; contested: number }>(
      `SELECT (SELECT count(*)::int FROM (${this.queueSql()}) x) AS unknown,
              (SELECT count(*)::int FROM contests WHERE status = 'open') AS contested`,
    );
    return {
      batches: await this.batches(),
      stockDays,
      alert: stockDays < STOCK_ALERT_DAYS,
      pending: pending.rows[0]!,
    };
  }

  async batchPage(batch: string, page: number): Promise<AdminBatchPage> {
    const [b] = await this.batches('WHERE b.batch = $1', [batch]);
    if (!b) throw new AppError(404, 'lot introuvable', 'not_found');
    const pages = Math.max(1, Math.ceil(b.questions / PAGE_SIZE));
    const p = Math.min(Math.max(1, page), pages);
    const { rows } = await this.db.query<{ id: string }>(
      `SELECT id FROM questions WHERE batch = $1 AND NOT retired ORDER BY id LIMIT $2 OFFSET $3`,
      [batch, PAGE_SIZE, (p - 1) * PAGE_SIZE],
    );
    const questions = await Promise.all(rows.map((r) => this.question(r.id)));
    return { batch: b, questions, page: p, pages };
  }

  async question(id: string): Promise<AdminQuestion> {
    const { rows } = await this.db.query<{
      id: string;
      batch: string;
      theme: string;
      difficulty: 1 | 2 | 3;
      prompt: string;
      anecdote: string;
      source_title: string;
      source_url: string;
      excluded: boolean;
      last_used: string | null;
    }>('SELECT * FROM questions WHERE id = $1', [id]);
    const q = rows[0];
    if (!q) throw new AppError(404, 'question introuvable', 'not_found');
    const answers = await this.db.query<{
      id: string;
      label: string;
      variants: string[];
      share: number;
      person: boolean;
      moderated: boolean;
    }>(
      `SELECT id, label, variants, prior_share AS share, person, false AS moderated
       FROM question_answers WHERE question_id = $1 AND NOT retired
       UNION ALL
       SELECT answer_id, label, ARRAY[key], 0, false, true
       FROM moderation_decisions WHERE question_id = $1 AND decision = 'accept'
       ORDER BY moderated, share DESC, label`,
      [id],
    );
    return {
      id: q.id,
      batch: q.batch,
      theme: q.theme,
      difficulty: q.difficulty,
      prompt: q.prompt,
      anecdote: q.anecdote,
      source: { title: q.source_title, url: q.source_url },
      excluded: q.excluded,
      lastUsed: q.last_used,
      answers: answers.rows,
    };
  }

  /** Valider (ou refuser, ou remettre en attente) un lot entier. Les parties déjà composées ne changent pas. */
  async decideBatch(batch: string, status: AdminBatch['status']): Promise<AdminBatch> {
    const { rowCount } = await this.db.query(
      `UPDATE question_batches SET status = $2, reviewed_at = CASE WHEN $2 = 'pending' THEN NULL ELSE now() END
       WHERE batch = $1`,
      [batch, status],
    );
    if (!rowCount) throw new AppError(404, 'lot introuvable', 'not_found');
    return (await this.batches('WHERE b.batch = $1', [batch]))[0]!;
  }

  /** Écarter une question (erreur, doublon, sujet sensible) sans refuser tout son lot. */
  async exclude(id: string, excluded: boolean): Promise<AdminQuestion> {
    const { rowCount } = await this.db.query('UPDATE questions SET excluded = $2 WHERE id = $1', [
      id,
      excluded,
    ]);
    if (!rowCount) throw new AppError(404, 'question introuvable', 'not_found');
    return this.question(id);
  }

  /** Écritures refusées sans décision, groupées par question et par clé. */
  private queueSql(): string {
    return `
      SELECT x.question_id, x.key, count(*)::int AS attempts, count(DISTINCT x.user_id)::int AS players,
             max(x.created_at) AS last_at, (array_agg(DISTINCT x.raw))[1:3] AS samples,
             (SELECT count(*)::int FROM contests c
              WHERE c.question_id = x.question_id AND c.key = x.key AND c.status = 'open') AS contested
      FROM (
        SELECT t.question_id, ${KEY_SQL} AS key, p.user_id, t.created_at, t.raw
        FROM attempts t JOIN plays p ON p.id = t.play_id
        WHERE t.answer_id IS NULL AND t.verdict IN ('refused', 'ambiguous')
      ) x
      WHERE x.key <> ''
        AND NOT EXISTS (SELECT 1 FROM moderation_decisions d WHERE d.question_id = x.question_id AND d.key = x.key)
      GROUP BY x.question_id, x.key`;
  }

  async queue(limit = 50): Promise<ModerationItem[]> {
    const { rows } = await this.db.query<{
      question_id: string;
      prompt: string;
      key: string;
      samples: string[];
      attempts: number;
      players: number;
      contested: number;
      last_at: Date;
    }>(
      `SELECT x.*, q.prompt FROM (${this.queueSql()}) x JOIN questions q ON q.id = x.question_id
       ORDER BY x.contested DESC, x.players DESC, x.attempts DESC, x.last_at DESC LIMIT $1`,
      [limit],
    );
    return rows.map((r) => ({
      questionId: r.question_id,
      prompt: r.prompt,
      key: r.key,
      samples: r.samples,
      attempts: r.attempts,
      players: r.players,
      contested: r.contested,
      lastAt: r.last_at.toISOString(),
    }));
  }

  async decide(
    input:
      | { questionId: string; key: string; decision: 'reject' }
      | {
          questionId: string;
          key: string;
          decision: 'accept';
          answerId: string | null;
          label?: string | undefined;
        },
  ): Promise<ModerationResult> {
    const { questionId, key } = input;
    return inTx(this.db, async (tx) => {
      const exists = await tx.query('SELECT 1 FROM questions WHERE id = $1 FOR UPDATE', [
        questionId,
      ]);
      if (!exists.rowCount) throw new AppError(404, 'question introuvable', 'not_found');
      const sample = await tx.query<{ raw: string }>(
        `SELECT t.raw FROM attempts t WHERE t.question_id = $1 AND ${KEY_SQL} = $2 ORDER BY t.id DESC LIMIT 1`,
        [questionId, key],
      );

      let answerId: string | null = null;
      let label: string | null = null;
      if (input.decision === 'accept') {
        if (input.answerId) {
          const a = await tx.query<{ label: string }>(
            `SELECT label FROM question_answers WHERE question_id = $1 AND id = $2 AND NOT retired`,
            [questionId, input.answerId],
          );
          if (!a.rowCount)
            throw new AppError(400, 'réponse inconnue pour cette question', 'bad_answer');
          answerId = input.answerId;
          // Pour une autre écriture, on garde l'écriture du joueur (elle sert de variante).
          label = sample.rows[0]?.raw ?? key;
        } else {
          answerId = moderatedAnswerId(key);
          label = input.label ?? sample.rows[0]?.raw ?? key;
        }
      }
      await tx.query(
        `INSERT INTO moderation_decisions (question_id, key, decision, answer_id, label)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (question_id, key) DO UPDATE SET
           decision = EXCLUDED.decision, answer_id = EXCLUDED.answer_id, label = EXCLUDED.label, decided_at = now()`,
        [questionId, key, input.decision, answerId, label],
      );
      await tx.query('UPDATE questions SET mod_rev = mod_rev + 1 WHERE id = $1', [questionId]);
      const credited = answerId ? await this.credit(tx, questionId, key, answerId) : 0;
      const contests = await tx.query(
        `UPDATE contests SET status = $3 WHERE question_id = $1 AND key = $2 AND status = 'open'`,
        [questionId, key, input.decision === 'accept' ? 'accepted' : 'rejected'],
      );
      return { credited, contests: contests.rowCount ?? 0 };
    });
  }

  /**
   * Crédit après coup : chaque question restée sans réponse (jour en cours ou veille) où le joueur a tapé cette
   * écriture devient répondue, avec le temps de son premier essai correspondant.
   */
  private async credit(
    tx: pg.PoolClient,
    questionId: string,
    key: string,
    answerId: string,
  ): Promise<number> {
    const since = addDays(parisDay(this.now()), -1);
    const { rows } = await tx.query<{
      play_id: string;
      position: number;
      elapsed_ms: number;
      day: string;
    }>(
      `SELECT DISTINCT ON (t.play_id, t.position) t.play_id, t.position, t.elapsed_ms, p.day
       FROM attempts t
       JOIN play_answers a ON a.play_id = t.play_id AND a.position = t.position
       JOIN plays p ON p.id = t.play_id
       WHERE t.question_id = $1 AND ${KEY_SQL} = $2 AND t.answer_id IS NULL
         AND a.answer_id IS NULL AND p.day >= $3
       ORDER BY t.play_id, t.position, t.id`,
      [questionId, key, since],
    );
    for (const r of rows) {
      await tx.query(
        `UPDATE play_answers SET answer_id = $3, elapsed_ms = $4, last_second = $5, outcome = 'answered'
         WHERE play_id = $1 AND position = $2`,
        [r.play_id, r.position, answerId, r.elapsed_ms, isLastSecond(r.elapsed_ms)],
      );
      const live = await this.scoring.live(tx, r.day, questionId, answerId);
      await tx.query(
        `UPDATE play_answers SET share = $3, tier = $4, points = $5 WHERE play_id = $1 AND position = $2`,
        [
          r.play_id,
          r.position,
          live.share,
          live.tier,
          Math.round(live.points * (isLastSecond(r.elapsed_ms) ? 1 + LAST_SECOND_BONUS : 1)),
        ],
      );
      await this.scoring.refreshPlay(tx, r.play_id);
    }
    // Journées déjà recalculées : le recalcul sera refait avec ces réponses.
    await this.scoring.markDirty(tx, [...new Set(rows.map((r) => r.day))]);
    await tx.query(
      `UPDATE attempts t SET answer_id = $3 WHERE t.question_id = $1 AND ${KEY_SQL} = $2 AND t.answer_id IS NULL`,
      [questionId, key, answerId],
    );
    return rows.length;
  }

  /** Décisions de modération à reporter dans le dépôt de la banque (export pour l'administrateur). */
  async decisionsExport(): Promise<Record<string, unknown>[]> {
    const { rows } = await this.db.query<Record<string, unknown>>(
      `SELECT question_id AS question, key, decision, answer_id AS "answerId", label, decided_at AS "decidedAt"
       FROM moderation_decisions ORDER BY question_id, key`,
    );
    return rows;
  }
}
