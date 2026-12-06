import type pg from 'pg';
import {
  ARCHIVE_MIN_SHARE,
  ARCHIVE_PAGE,
  ARCHIVE_TOP,
  ENDLESS_LIVES,
  MAX_ATTEMPTS,
  MIN_ATTEMPT_GAP_MS,
  answerElapsedMs,
  answerPoints,
  normalizeAnswer,
  parisDay,
  rarityShare,
  remainingMs,
  tierOf,
  type ArchiveDay,
  type ArchiveView,
  type EndlessAttempt,
  type EndlessView,
  type Tier,
} from '@stellar/shared';
import type { Db } from '../db/pool';
import { AppError } from '../http-error';
import { inTx } from '../users/service';
import type { AnswerBooks } from './answers';

/**
 * Archives publiques des parties passées : questions, anecdotes et réponses les plus données (jamais les rares, qui
 * sont la clé du jeu). Un jour n'ouvre qu'une fois terminé (après minuit, heure de Paris).
 */
export class ArchiveService {
  constructor(
    private readonly db: Db,
    private readonly books: AnswerBooks,
    private readonly now: () => number = Date.now,
  ) {}

  async days(before?: string): Promise<ArchiveDay[]> {
    const today = parisDay(this.now());
    const limit = before && before < today ? before : today;
    const { rows } = await this.db.query<ArchiveDay>(
      `SELECT r.day::text AS day,
              (SELECT count(DISTINCT p.user_id) FROM plays p
               WHERE p.day = r.day AND p.ranked AND p.state = 'finished')::int AS players
       FROM (SELECT DISTINCT day FROM daily_rounds WHERE day < $1) r
       ORDER BY r.day DESC LIMIT $2`,
      [limit, ARCHIVE_PAGE],
    );
    return rows;
  }

  async day(day: string): Promise<ArchiveView> {
    if (day >= parisDay(this.now())) {
      throw new AppError(404, 'les archives d’un jour ouvrent après minuit', 'not_open');
    }
    const { rows: qs } = await this.db.query<{
      round: number;
      position: number;
      id: string;
      theme: string;
      prompt: string;
      anecdote: string;
      source_title: string;
      source_url: string;
    }>(
      `SELECT r.round, r.position, q.id, q.theme, q.prompt, q.anecdote, q.source_title, q.source_url
       FROM daily_rounds r JOIN questions q ON q.id = r.question_id
       WHERE r.day = $1 ORDER BY r.round, r.position`,
      [day],
    );
    if (!qs.length) throw new AppError(404, 'aucune partie ce jour-là', 'not_found');
    const { rows: counts } = await this.db.query<{
      question_id: string;
      answer_id: string | null;
      n: number;
    }>(
      `SELECT a.question_id, a.answer_id, count(*)::int AS n
       FROM play_answers a JOIN plays p ON p.id = a.play_id
       WHERE p.day = $1 AND p.ranked GROUP BY a.question_id, a.answer_id`,
      [day],
    );
    const { rows: priors } = await this.db.query<{
      question_id: string;
      id: string;
      prior: number;
    }>(
      `SELECT question_id, id, prior_share AS prior FROM question_answers
       WHERE question_id = ANY($1::text[]) AND NOT retired`,
      [qs.map((q) => q.id)],
    );
    const { rows: players } = await this.db.query<{ n: number }>(
      `SELECT count(DISTINCT user_id)::int AS n FROM plays WHERE day = $1 AND ranked AND state = 'finished'`,
      [day],
    );

    const rounds: ArchiveView['rounds'] = [];
    for (const q of qs) {
      const book = await this.books.get(this.db, q.id);
      const mine = counts.filter((c) => c.question_id === q.id);
      const seen = mine.reduce((s, c) => s + c.n, 0);
      const given = new Map(mine.filter((c) => c.answer_id).map((c) => [c.answer_id!, c.n]));
      const prior = new Map(
        priors.filter((p) => p.question_id === q.id).map((p) => [p.id, p.prior]),
      );
      const ids = new Set([...prior.keys(), ...given.keys()]);
      const top = [...ids]
        .map((id) => ({
          label: book.labels.get(id) ?? '',
          // Comme le recalcul de la nuit : réponses du jour mêlées à l'estimation de départ.
          share: rarityShare((given.get(id) ?? 0) + 1, seen + 1, prior.get(id) ?? 0),
        }))
        .filter((a) => a.label && a.share >= ARCHIVE_MIN_SHARE)
        .sort((a, b) => b.share - a.share || a.label.localeCompare(b.label, 'fr'))
        .slice(0, ARCHIVE_TOP)
        .map((a) => ({ label: a.label, share: Math.round(a.share * 1000) / 1000 }));
      let r = rounds.find((x) => x.round === q.round);
      if (!r) rounds.push((r = { round: q.round, questions: [] }));
      r.questions.push({
        position: q.position,
        theme: q.theme,
        prompt: q.prompt,
        anecdote: q.anecdote,
        source: { title: q.source_title, url: q.source_url },
        top,
      });
    }
    return { day, players: players[0]!.n, rounds };
  }
}

interface RunRow {
  id: string;
  user_id: string;
  state: 'asking' | 'between' | 'over';
  position: number;
  question_id: string;
  shown_at: Date | null;
  paused_ms: number;
  attempts: number;
  last_attempt_at: Date | null;
  lives: number;
  found: number;
  score: number;
}

type Miss = 'passed' | 'timeout' | 'exhausted';

/**
 * Mode sans fin : des questions déjà parues (donc publiques dans les archives), tirées au hasard, sans fin tant qu'il
 * reste des vies. Hors classement : ni distance du jour, ni crédits, ni quêtes. Rareté : l'estimation de la banque.
 * Mêmes règles de temps que la partie du jour, appliquées par le serveur.
 */
export class EndlessService {
  constructor(
    private readonly db: Db,
    private readonly books: AnswerBooks,
    private readonly now: () => number = Date.now,
  ) {}

  /** Reprend la partie en cours, ou en commence une. */
  async start(userId: string): Promise<EndlessView> {
    const at = this.now();
    const id = await inTx(this.db, async (tx) => {
      await tx.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [userId]);
      const { rows } = await tx.query<{ id: string }>(
        `SELECT id FROM endless_runs WHERE user_id = $1 AND state <> 'over'`,
        [userId],
      );
      if (rows[0]) return rows[0].id;
      const q = await this.pick(tx, null, at);
      if (!q) {
        throw new AppError(503, 'pas encore de questions archivées : reviens demain', 'no_archive');
      }
      const ins = await tx.query<{ id: string }>(
        `INSERT INTO endless_runs (user_id, state, question_id, shown_at, lives)
         VALUES ($1, 'asking', $2, $3, $4) RETURNING id`,
        [userId, q, new Date(at), ENDLESS_LIVES],
      );
      return ins.rows[0]!.id;
    });
    return this.view(userId, id);
  }

  async view(userId: string, runId: string): Promise<EndlessView> {
    return this.withRun(userId, runId, (tx, run) => this.render(tx, run));
  }

  async answer(userId: string, runId: string, text: string): Promise<EndlessAttempt> {
    return this.withRun(userId, runId, async (tx, run, at) => {
      if (run.state !== 'asking') return { verdict: 'closed', run: await this.render(tx, run) };
      if (run.last_attempt_at && at - run.last_attempt_at.getTime() < MIN_ATTEMPT_GAP_MS) {
        throw new AppError(429, 'doucement : une réponse à la fois', 'too_fast');
      }
      const shown = run.shown_at!.getTime();
      if (!normalizeAnswer(text)) {
        return {
          verdict: 'refused',
          attemptsLeft: MAX_ATTEMPTS - run.attempts,
          remainingMs: remainingMs(shown, run.paused_ms, at),
          ambiguous: false,
          run: await this.render(tx, run),
        };
      }
      const book = await this.books.get(tx, run.question_id);
      const m = book.matcher.match(text);
      if (m.status === 'match') {
        const { rows } = await tx.query<{ prior: number | null }>(
          'SELECT prior_share AS prior FROM question_answers WHERE question_id = $1 AND id = $2',
          [run.question_id, m.answerId],
        );
        const share = rarityShare(1, 1, rows[0]?.prior ?? 0);
        const tier = tierOf(share, 0);
        const points = answerPoints(share);
        await this.record(tx, run, 'answered', { answerId: m.answerId, tier, points });
        return { verdict: 'accepted', run: await this.render(tx, run) };
      }
      if (run.attempts + 1 >= MAX_ATTEMPTS) {
        await this.record(tx, run, 'exhausted');
        return { verdict: 'closed', run: await this.render(tx, run) };
      }
      const pause = Math.max(0, this.now() - at);
      await tx.query(
        `UPDATE endless_runs SET attempts = attempts + 1, last_attempt_at = $2, paused_ms = paused_ms + $3
         WHERE id = $1`,
        [run.id, new Date(at), pause],
      );
      run.attempts++;
      run.paused_ms += pause;
      run.last_attempt_at = new Date(at);
      return {
        verdict: 'refused',
        attemptsLeft: MAX_ATTEMPTS - run.attempts,
        remainingMs: remainingMs(shown, run.paused_ms, at),
        ambiguous: m.status === 'ambiguous',
        run: await this.render(tx, run),
      };
    });
  }

  async pass(userId: string, runId: string): Promise<EndlessView> {
    return this.withRun(userId, runId, async (tx, run) => {
      if (run.state === 'asking') await this.record(tx, run, 'passed');
      return this.render(tx, run);
    });
  }

  async next(userId: string, runId: string): Promise<EndlessView> {
    return this.withRun(userId, runId, async (tx, run, at) => {
      if (run.state === 'between') {
        const q = await this.pick(tx, run.id, at);
        if (!q) {
          // Toutes les questions archivées y sont passées : belle partie, elle s'arrête là.
          await this.over(tx, run, at);
        } else {
          await tx.query(
            `UPDATE endless_runs SET state = 'asking', position = position + 1, question_id = $2, shown_at = $3,
                    paused_ms = 0, attempts = 0, last_attempt_at = NULL
             WHERE id = $1`,
            [run.id, q, new Date(at)],
          );
          Object.assign(run, {
            state: 'asking',
            position: run.position + 1,
            question_id: q,
            shown_at: new Date(at),
            paused_ms: 0,
            attempts: 0,
            last_attempt_at: null,
          });
        }
      }
      return this.render(tx, run);
    });
  }

  /** Abandonner la partie en cours (elle compte pour le record). */
  async stop(userId: string, runId: string): Promise<EndlessView> {
    return this.withRun(userId, runId, async (tx, run, at) => {
      if (run.state !== 'over') await this.over(tx, run, at);
      return this.render(tx, run);
    });
  }

  async merge(tx: pg.PoolClient, from: string, into: string): Promise<void> {
    // Une seule partie en cours par joueur : celle de l'appareil s'arrête.
    await tx.query(
      `UPDATE endless_runs SET state = 'over', finished_at = now() WHERE user_id = $1 AND state <> 'over'`,
      [from],
    );
    await tx.query('UPDATE endless_runs SET user_id = $2 WHERE user_id = $1', [from, into]);
  }

  async export(db: Db, userId: string): Promise<Record<string, unknown>> {
    const { rows } = await db.query(
      `SELECT created_at, finished_at, found, score, lives FROM endless_runs WHERE user_id = $1 ORDER BY created_at`,
      [userId],
    );
    return { endless: rows };
  }

  // ---------- interne ----------

  private async withRun<T>(
    userId: string,
    runId: string,
    fn: (tx: pg.PoolClient, run: RunRow, at: number) => Promise<T>,
  ): Promise<T> {
    if (!/^[0-9a-f-]{36}$/.test(runId)) throw new AppError(404, 'partie introuvable', 'not_found');
    return inTx(this.db, async (tx) => {
      const { rows } = await tx.query<RunRow>(
        'SELECT * FROM endless_runs WHERE id = $1 FOR UPDATE',
        [runId],
      );
      const run = rows[0];
      if (!run || run.user_id !== userId) {
        throw new AppError(404, 'partie introuvable', 'not_found');
      }
      const at = this.now();
      if (
        run.state === 'asking' &&
        answerElapsedMs(run.shown_at!.getTime(), run.paused_ms, at) === null
      ) {
        await this.record(tx, run, 'timeout');
      }
      return fn(tx, run, at);
    });
  }

  /** Question tirée au hasard parmi celles déjà parues avant aujourd'hui, jamais deux fois dans la même partie. */
  private async pick(tx: pg.PoolClient, runId: string | null, at: number): Promise<string | null> {
    const { rows } = await tx.query<{ id: string }>(
      `SELECT q.id FROM questions q
       WHERE NOT q.retired AND q.last_used IS NOT NULL AND q.last_used < $1
         AND EXISTS (SELECT 1 FROM daily_rounds r WHERE r.question_id = q.id AND r.day < $1)
         AND ($2::uuid IS NULL OR q.id NOT IN (SELECT question_id FROM endless_answers WHERE run_id = $2))
       ORDER BY random() LIMIT 1`,
      [parisDay(at), runId],
    );
    return rows[0]?.id ?? null;
  }

  private async record(
    tx: pg.PoolClient,
    run: RunRow,
    outcome: 'answered' | Miss,
    hit: { answerId: string; tier: Tier; points: number } | null = null,
  ): Promise<void> {
    await tx.query(
      `INSERT INTO endless_answers (run_id, position, question_id, answer_id, tier, points, outcome)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        run.id,
        run.position,
        run.question_id,
        hit?.answerId ?? null,
        hit?.tier ?? null,
        hit?.points ?? 0,
        outcome,
      ],
    );
    if (hit) {
      run.found++;
      run.score += hit.points;
    } else run.lives--;
    run.state = run.lives > 0 ? 'between' : 'over';
    await tx.query(
      `UPDATE endless_runs SET state = $2, lives = $3, found = $4, score = $5,
              finished_at = CASE WHEN $2 = 'over' THEN $6::timestamptz END
       WHERE id = $1`,
      [run.id, run.state, run.lives, run.found, run.score, new Date(this.now())],
    );
  }

  private async over(tx: pg.PoolClient, run: RunRow, at: number): Promise<void> {
    run.state = 'over';
    await tx.query(`UPDATE endless_runs SET state = 'over', finished_at = $2 WHERE id = $1`, [
      run.id,
      new Date(at),
    ]);
  }

  private async render(tx: pg.PoolClient, run: RunRow): Promise<EndlessView> {
    const { rows: best } = await tx.query<{ best: number }>(
      'SELECT coalesce(max(score), 0)::int AS best FROM endless_runs WHERE user_id = $1',
      [run.user_id],
    );
    const { rows: last } = await tx.query<{
      position: number;
      prompt: string;
      answer_id: string | null;
      question_id: string;
      tier: Tier | null;
      points: number;
      anecdote: string;
      source_title: string;
      source_url: string;
    }>(
      `SELECT a.position, q.prompt, a.answer_id, a.question_id, a.tier, a.points, q.anecdote, q.source_title,
              q.source_url
       FROM endless_answers a JOIN questions q ON q.id = a.question_id
       WHERE a.run_id = $1 ORDER BY a.position DESC LIMIT 1`,
      [run.id],
    );
    let current: EndlessView['current'] = null;
    if (run.state === 'asking') {
      const { rows } = await tx.query<{ prompt: string; theme: string }>(
        'SELECT prompt, theme FROM questions WHERE id = $1',
        [run.question_id],
      );
      current = {
        position: run.position,
        questionId: run.question_id,
        prompt: rows[0]!.prompt,
        theme: rows[0]!.theme,
        remainingMs: remainingMs(run.shown_at!.getTime(), run.paused_ms, this.now()),
        attemptsLeft: MAX_ATTEMPTS - run.attempts,
      };
    }
    const l = last[0];
    const label = l?.answer_id
      ? ((await this.books.get(tx, l.question_id)).labels.get(l.answer_id) ?? null)
      : null;
    return {
      runId: run.id,
      lives: run.lives,
      found: run.found,
      score: run.score,
      best: Math.max(best[0]!.best, run.score),
      position: run.position,
      current,
      last: l
        ? {
            position: l.position,
            prompt: l.prompt,
            label,
            tier: l.tier,
            points: l.points,
            anecdote: l.anecdote,
            source: { title: l.source_title, url: l.source_url },
            lifeLost: !l.answer_id,
          }
        : null,
      over: run.state === 'over',
    };
  }
}
