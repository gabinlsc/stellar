import type pg from 'pg';
import {
  addDays,
  answerPoints,
  parisDay,
  rarityShare,
  scoreDay,
  scoreRound,
  tierOf,
  type ScoredAnswer,
  type Tier,
} from '@stellar/shared';
import type { Db } from '../db/pool';
import type { ResultsService } from '../social/results';
import { inTx } from '../users/service';
import { dayDeadline, type PlayService } from './play';

/** Verrou du recalcul (un seul à la fois, même avec plusieurs processus). */
const RECOMPUTE_LOCK = 0x57e11a2;

/** Journées revues par la tâche de fond : la veille et l'avant-veille (la modération peut corriger la veille). */
const DAYS_BACK = 2;

export interface LiveRarity {
  share: number;
  tier: Tier;
  points: number;
}

/**
 * Rareté et score. En journée : estimation au fil des réponses (compteurs du moment). La nuit, une fois la journée
 * close : recalcul complet, déterministe et idempotent, qui fixe les scores, le classement du jour et les résultats
 * pour games.glsc.fr (une fois par joueur et par jour).
 */
export class ScoringService {
  constructor(
    private readonly db: Db,
    private readonly results: ResultsService,
    private readonly now: () => number = Date.now,
  ) {}

  /** Estimation en direct de la rareté d'une réponse qui vient d'être enregistrée (elle est déjà comptée). */
  async live(
    tx: pg.PoolClient,
    day: string,
    questionId: string,
    answerId: string,
  ): Promise<LiveRarity> {
    const { rows } = await tx.query<{ seen: number; given: number; prior: number | null }>(
      `SELECT count(*)::int AS seen,
              count(*) FILTER (WHERE a.answer_id = $3)::int AS given,
              (SELECT prior_share FROM question_answers WHERE question_id = $2 AND id = $3) AS prior
       FROM play_answers a JOIN plays p ON p.id = a.play_id
       WHERE p.day = $1 AND p.ranked AND a.question_id = $2`,
      [day, questionId, answerId],
    );
    const r = rows[0]!;
    const seen = Math.max(1, r.seen);
    const share = rarityShare(Math.max(1, r.given), seen, r.prior ?? 0);
    return { share, tier: tierOf(share, seen), points: answerPoints(share) };
  }

  /** Score de la manche à partir des raretés enregistrées (estimation en journée, définitive après la nuit). */
  async refreshPlay(tx: pg.PoolClient, playId: string): Promise<number> {
    const { rows } = await tx.query<{
      share: number | null;
      tier: Tier | null;
      last_second: boolean;
      answer_id: string | null;
    }>(
      `SELECT share, tier, last_second, answer_id FROM play_answers WHERE play_id = $1 ORDER BY position`,
      [playId],
    );
    const ev = await tx.query<{ event_state: string }>(
      'SELECT event_state FROM plays WHERE id = $1',
      [playId],
    );
    const answers: ScoredAnswer[] = rows.map((r) =>
      r.answer_id && r.share !== null
        ? { share: r.share, tier: r.tier, lastSecond: r.last_second }
        : { share: null, tier: null, lastSecond: false },
    );
    const score = scoreRound(answers, ev.rows[0]?.event_state === 'won' ? 1 : 0);
    await tx.query('UPDATE plays SET score = $2 WHERE id = $1', [playId, score.total]);
    return score.total;
  }

  /** La modération a changé des réponses de ces journées : leur recalcul sera refait. */
  async markDirty(tx: pg.PoolClient, days: readonly string[]): Promise<void> {
    if (days.length) {
      await tx.query('UPDATE day_scores SET dirty = true WHERE day = ANY($1::date[])', [days]);
    }
  }

  /** Tâche de fond : recalcule les journées closes pas encore calculées (ou corrigées depuis). */
  async tick(plays: PlayService): Promise<string[]> {
    const today = parisDay(this.now());
    const done: string[] = [];
    for (let back = DAYS_BACK; back >= 1; back--) {
      const day = addDays(today, -back);
      if (this.now() <= dayDeadline(day)) continue;
      const { rows } = await this.db.query<{ dirty: boolean }>(
        'SELECT dirty FROM day_scores WHERE day = $1',
        [day],
      );
      if (rows[0] && !rows[0].dirty) continue;
      await this.recomputeDay(day, plays);
      done.push(day);
    }
    return done;
  }

  /**
   * Recalcul complet d'une journée close. Idempotent : le relancer donne exactement les mêmes scores et rangs, et
   * n'envoie aucun résultat déjà envoyé.
   */
  async recomputeDay(day: string, plays: PlayService): Promise<{ players: number }> {
    if (this.now() <= dayDeadline(day)) throw new Error(`journée ${day} pas encore close`);
    // Manches abandonnées : leurs questions restantes comptent comme sans réponse.
    await plays.closeDay(day);
    return inTx(this.db, async (tx) => {
      await tx.query('SELECT pg_advisory_xact_lock($1)', [RECOMPUTE_LOCK]);
      const priors = new Map<string, Map<string, number>>();
      const pr = await tx.query<{ question_id: string; id: string; prior_share: number }>(
        `SELECT qa.question_id, qa.id, qa.prior_share FROM question_answers qa
         JOIN daily_rounds d ON d.question_id = qa.question_id AND d.day = $1`,
        [day],
      );
      for (const r of pr.rows) {
        if (!priors.has(r.question_id)) priors.set(r.question_id, new Map());
        priors.get(r.question_id)!.set(r.id, r.prior_share);
      }
      const rows = await tx.query<{
        id: string;
        user_id: string;
        round: number;
        event_state: string;
        answers: { questionId: string; answerId: string | null; lastSecond: boolean }[];
      }>(
        `SELECT p.id, p.user_id, p.round, p.event_state,
                (SELECT json_agg(json_build_object('questionId', a.question_id, 'answerId', a.answer_id,
                                                   'lastSecond', a.last_second) ORDER BY a.position)
                 FROM play_answers a WHERE a.play_id = p.id) AS answers
         FROM plays p WHERE p.day = $1 AND p.ranked AND p.state = 'finished'
         ORDER BY p.id`,
        [day],
      );
      const input = rows.rows.map((p) => ({
        playId: p.id,
        userId: p.user_id,
        round: p.round,
        eventsWon: p.event_state === 'won' ? 1 : 0,
        answers: p.answers,
      }));
      const out = scoreDay({ priors, plays: input });

      // Raretés et points définitifs de chaque réponse (recalculés à partir des mêmes compteurs).
      const seen = new Map<string, number>();
      const given = new Map<string, number>();
      for (const p of input) {
        for (const a of p.answers) {
          seen.set(a.questionId, (seen.get(a.questionId) ?? 0) + 1);
          if (a.answerId) {
            const k = `${a.questionId}\u0000${a.answerId}`;
            given.set(k, (given.get(k) ?? 0) + 1);
          }
        }
      }
      for (const p of input) {
        const scored = out.plays.get(p.playId)!;
        await tx.query(
          `UPDATE play_answers a SET share = v.share, tier = v.tier, points = v.points
           FROM (SELECT * FROM unnest($2::smallint[], $3::real[], $4::text[], $5::int[])
                 AS t(position, share, tier, points)) v
           WHERE a.play_id = $1 AND a.position = v.position`,
          [
            p.playId,
            p.answers.map((_, i) => i + 1),
            p.answers.map((a) =>
              a.answerId
                ? rarityShare(
                    given.get(`${a.questionId}\u0000${a.answerId}`)!,
                    seen.get(a.questionId)!,
                    priors.get(a.questionId)?.get(a.answerId) ?? 0,
                  )
                : null,
            ),
            scored.tiers,
            scored.perAnswer,
          ],
        );
        await tx.query('UPDATE plays SET score = $2, final = true WHERE id = $1', [
          p.playId,
          scored.total,
        ]);
      }

      // Classement définitif du jour.
      await tx.query(`DELETE FROM day_results WHERE day = $1 AND NOT (user_id = ANY($2::uuid[]))`, [
        day,
        out.standings.map((s) => s.userId),
      ]);
      for (const s of out.standings) {
        await tx.query(
          `INSERT INTO day_results (day, user_id, play_id, score, rank) VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (day, user_id) DO UPDATE SET play_id = EXCLUDED.play_id, score = EXCLUDED.score,
                                                   rank = EXCLUDED.rank`,
          [day, s.userId, s.playId, s.score, s.rank],
        );
      }

      // Résultats pour games.glsc.fr : profils seulement, une seule fois par joueur et par jour.
      const toReport = await tx.query<{
        user_id: string;
        display_name: string;
        glsc_pid: string;
        score: number;
        rank: number;
        finished_at: Date;
      }>(
        `UPDATE day_results r SET reported = true
         FROM users u, plays p
         WHERE r.day = $1 AND NOT r.reported AND u.id = r.user_id AND u.kind = 'profile' AND p.id = r.play_id
         RETURNING r.user_id, u.display_name, u.glsc_pid, r.score, r.rank, p.finished_at`,
        [day],
      );
      for (const r of toReport.rows.sort(
        (a, b) => a.rank - b.rank || a.user_id.localeCompare(b.user_id),
      )) {
        await this.results.enqueue(tx, {
          v: 1,
          t: Math.floor(r.finished_at.getTime() / 1000),
          game: 'stellar',
          mode: 'daily',
          players: [
            {
              name: r.display_name,
              pid: r.glsc_pid,
              bot: false,
              rank: r.rank,
              won: r.rank === 1,
              score: r.score,
            },
          ],
        });
      }

      await tx.query(
        `INSERT INTO day_scores (day, players) VALUES ($1, $2)
         ON CONFLICT (day) DO UPDATE SET computed_at = now(), players = EXCLUDED.players, dirty = false`,
        [day, out.standings.length],
      );
      return { players: out.standings.length };
    });
  }
}
