import { QUESTIONS_PER_ROUND, daysOfStock, planDay, type ScheduleCandidate } from '@stellar/shared';
import type { Db } from '../db/pool';
import { inTx } from '../users/service';

const PLAN_LOCK = 7_830_528;

/** Questions validées (lot approuvé) et toujours en service : les seules qui peuvent être programmées. */
const PLAYABLE = `
  FROM questions q JOIN question_batches b ON b.batch = q.batch
  WHERE b.status = 'approved' AND NOT q.retired AND NOT q.excluded`;

/**
 * Partie du jour : composée à la première demande du jour (par n'importe quel joueur), enregistrée, puis identique
 * pour tous. Le calcul est déterministe : deux serveurs qui la composeraient en même temps obtiendraient la même ; le
 * verrou évite simplement le travail en double.
 */
export class DailyService {
  constructor(private readonly db: Db) {}

  /** Identifiants des questions du jour, par manche ; null si la banque ne permet pas de partie. */
  async rounds(day: string): Promise<string[][] | null> {
    const existing = await this.load(day);
    if (existing) return existing;
    return inTx(this.db, async (tx) => {
      await tx.query('SELECT pg_advisory_xact_lock($1)', [PLAN_LOCK]);
      const again = await this.load(day, tx);
      if (again) return again;
      const { rows } = await tx.query<ScheduleCandidate & { last_used: string | null }>(
        `SELECT q.id, q.theme, q.difficulty, q.last_used ${PLAYABLE}`,
      );
      const candidates = rows.map((r) => ({
        id: r.id,
        theme: r.theme,
        difficulty: r.difficulty,
        // Une partie future déjà composée ne compte pas (on ne compose que le jour même).
        lastUsed: r.last_used && r.last_used < day ? r.last_used : null,
      }));
      const themeLast: Record<string, string> = {};
      for (const c of candidates) {
        if (c.lastUsed && (!themeLast[c.theme] || themeLast[c.theme]! < c.lastUsed))
          themeLast[c.theme] = c.lastUsed;
      }
      let plan;
      try {
        plan = planDay(day, candidates, themeLast);
      } catch {
        return null;
      }
      const ids = plan.rounds.flat();
      await tx.query(
        `INSERT INTO daily_rounds (day, round, position, question_id)
         SELECT $1, (i - 1) / ${QUESTIONS_PER_ROUND} + 1, (i - 1) % ${QUESTIONS_PER_ROUND} + 1, id
         FROM unnest($2::text[]) WITH ORDINALITY AS t(id, i)`,
        [day, ids],
      );
      await tx.query('UPDATE questions SET last_used = $1 WHERE id = ANY($2::text[])', [day, ids]);
      return plan.rounds;
    });
  }

  private async load(day: string, db: Pick<Db, 'query'> = this.db): Promise<string[][] | null> {
    const { rows } = await db.query<{ round: number; question_id: string }>(
      'SELECT round, question_id FROM daily_rounds WHERE day = $1 ORDER BY round, position',
      [day],
    );
    if (!rows.length) return null;
    const out: string[][] = [[], [], []];
    for (const r of rows) out[r.round - 1]!.push(r.question_id);
    return out;
  }

  /** Jours de jeu encore possibles avec les questions validées (alerte de l'admin sous 30 jours). */
  async stock(day: string): Promise<number> {
    const { rows } = await this.db.query<{
      id: string;
      theme: string;
      difficulty: 1 | 2 | 3;
      last_used: string | null;
    }>(
      `SELECT q.id, q.theme, q.difficulty, q.last_used ${PLAYABLE}
         AND NOT EXISTS (SELECT 1 FROM daily_rounds d WHERE d.question_id = q.id AND d.day >= $1)`,
      [day],
    );
    return daysOfStock(
      rows.map((r) => ({
        id: r.id,
        theme: r.theme,
        difficulty: r.difficulty,
        lastUsed: r.last_used,
      })),
      day,
    );
  }
}
