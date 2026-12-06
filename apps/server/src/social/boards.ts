import { randomInt } from 'node:crypto';
import {
  LEADERBOARD_SIZE,
  LEAGUE_CODE_ALPHABET,
  MAX_LEAGUES_PER_USER,
  MAX_LEAGUE_MEMBERS,
  addDays,
  isInsulting,
  nameKey,
  parisDay,
  weekStart,
  type LeaderboardRow,
  type LeaderboardView,
  type LeagueView,
  type Period,
  type SeasonView,
} from '@stellar/shared';
import type { Db } from '../db/pool';
import { AppError } from '../http-error';
import { inTx } from '../users/service';

/** Premier et dernier jour d'une période contenant `day`. */
export function periodOf(period: Period, day: string): { from: string; to: string } {
  if (period === 'day') return { from: day, to: day };
  if (period === 'week') {
    const from = weekStart(day);
    return { from, to: addDays(from, 6) };
  }
  const from = `${day.slice(0, 7)}-01`;
  const [y, m] = from.split('-').map(Number) as [number, number];
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
  return { from, to: addDays(next, -1) };
}

/** Score d'une période : somme, jour par jour, de la meilleure manche (profils glsc.fr seulement). */
const DAILY_BEST = `
  SELECT p.user_id, p.day, max(p.score)::int AS score, bool_and(p.final) AS final
  FROM plays p JOIN users u ON u.id = p.user_id AND u.kind = 'profile'
  WHERE p.ranked AND p.state = 'finished' AND p.day BETWEEN $1 AND $2
    AND ($3::uuid IS NULL OR p.user_id IN (SELECT user_id FROM league_members WHERE league_id = $3))
  GROUP BY p.user_id, p.day`;

/**
 * Classements (jour, semaine, mois, saisons) et ligues privées. Réservés aux profils glsc.fr : le pseudo y est
 * visible. Le classement du jour est définitif une fois la journée recalculée ; avant, c'est une estimation.
 */
export class BoardService {
  constructor(
    private readonly db: Db,
    private readonly now: () => number = Date.now,
  ) {}

  async isProfile(userId: string | null): Promise<boolean> {
    if (!userId) return false;
    const { rows } = await this.db.query<{ kind: string }>('SELECT kind FROM users WHERE id = $1', [
      userId,
    ]);
    return rows[0]?.kind === 'profile';
  }

  async requireProfile(userId: string): Promise<void> {
    if (!(await this.isProfile(userId))) {
      throw new AppError(
        403,
        'réservé aux profils glsc.fr : connecte-toi avec ton profil',
        'profile_required',
      );
    }
  }

  async leaderboard(
    userId: string | null,
    query: { period: Period; day?: string | undefined; league?: string | undefined },
  ): Promise<LeaderboardView> {
    const today = parisDay(this.now());
    const day = query.day && query.day <= today ? query.day : today;
    const { from, to } = periodOf(query.period, day);
    let league: { id: string; code: string; name: string } | null = null;
    if (query.league) {
      const code = query.league.toUpperCase();
      const { rows } = await this.db.query<{ id: string; code: string; name: string }>(
        `SELECT l.id, l.code, l.name FROM leagues l JOIN league_members m ON m.league_id = l.id
         WHERE l.code = $1 AND m.user_id = $2`,
        [code, userId],
      );
      if (!rows[0])
        throw new AppError(404, 'ligue introuvable (ou tu n’en fais pas partie)', 'not_found');
      league = rows[0];
    }
    const { rows } = await this.db.query<{
      user_id: string;
      name: string;
      score: number;
      days: number;
      rank: string;
      players: string;
      final: boolean;
    }>(
      `WITH daily AS (${DAILY_BEST}),
       totals AS (SELECT user_id, sum(score)::int AS score, count(*)::int AS days, bool_and(final) AS final
                  FROM daily GROUP BY user_id),
       ranked AS (SELECT t.*, u.display_name AS name, rank() OVER (ORDER BY t.score DESC) AS rank,
                         count(*) OVER () AS players, bool_and(t.final) OVER () AS all_final
                  FROM totals t JOIN users u ON u.id = t.user_id)
       SELECT user_id, name, score, days, rank, players, all_final AS final FROM ranked
       WHERE rank <= $4 OR user_id = $5
       ORDER BY rank, name, user_id`,
      [from, to, league?.id ?? null, LEADERBOARD_SIZE, userId],
    );
    const row = (r: (typeof rows)[number]): LeaderboardRow => ({
      rank: Number(r.rank),
      name: r.name,
      score: r.score,
      days: r.days,
      me: r.user_id === userId,
    });
    const top = rows
      .filter((r) => Number(r.rank) <= LEADERBOARD_SIZE)
      .slice(0, LEADERBOARD_SIZE + 10);
    const mine = rows.find((r) => r.user_id === userId);
    return {
      period: query.period,
      from,
      to,
      final: to < today && rows.every((r) => r.final),
      players: Number(rows[0]?.players ?? 0),
      top: top.map(row),
      me: mine ? row(mine) : null,
      league: league ? { code: league.code, name: league.name } : null,
    };
  }

  /** Palmarès des saisons passées : le podium de chaque mois. */
  async seasons(): Promise<SeasonView[]> {
    const firstOfMonth = `${parisDay(this.now()).slice(0, 7)}-01`;
    const { rows } = await this.db.query<{
      month: string;
      rank: string;
      name: string;
      score: number;
    }>(
      `WITH daily AS (${DAILY_BEST}),
       monthly AS (SELECT to_char(day, 'YYYY-MM') AS month, user_id, sum(score)::int AS score
                   FROM daily GROUP BY 1, 2),
       ranked AS (SELECT m.*, rank() OVER (PARTITION BY month ORDER BY score DESC) AS rank FROM monthly m)
       SELECT r.month, r.rank, u.display_name AS name, r.score FROM ranked r JOIN users u ON u.id = r.user_id
       WHERE r.rank <= 3 ORDER BY r.month DESC, r.rank, u.display_name LIMIT 60`,
      ['2000-01-01', addDays(firstOfMonth, -1), null],
    );
    const out: SeasonView[] = [];
    for (const r of rows) {
      let s = out.find((x) => x.month === r.month);
      if (!s) out.push((s = { month: r.month, podium: [] }));
      s.podium.push({ rank: Number(r.rank), name: r.name, score: r.score });
    }
    return out.slice(0, 12);
  }

  // ---------- Ligues ----------

  async leagues(userId: string): Promise<LeagueView[]> {
    const { rows } = await this.db.query<{
      code: string;
      name: string;
      members: number;
      owner: boolean;
    }>(
      `SELECT l.code, l.name, (SELECT count(*)::int FROM league_members x WHERE x.league_id = l.id) AS members,
              l.owner_id = $1 AS owner
       FROM leagues l JOIN league_members m ON m.league_id = l.id AND m.user_id = $1
       ORDER BY m.joined_at`,
      [userId],
    );
    return rows;
  }

  private async checkCount(userId: string, db: Pick<Db, 'query'>): Promise<void> {
    const { rows } = await db.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM league_members WHERE user_id = $1',
      [userId],
    );
    if (rows[0]!.n >= MAX_LEAGUES_PER_USER) {
      throw new AppError(
        409,
        `${MAX_LEAGUES_PER_USER} ligues au plus : quittes-en une d’abord`,
        'too_many_leagues',
      );
    }
  }

  async create(userId: string, rawName: string): Promise<LeagueView> {
    await this.requireProfile(userId);
    const name = rawName.trim().replace(/\s+/g, ' ');
    if (name.length < 3 || name.length > 24) {
      throw new AppError(400, 'le nom de la ligue fait de 3 à 24 caractères', 'bad_name');
    }
    if (isInsulting(nameKey(name))) throw new AppError(400, 'ce nom n’est pas accepté', 'bad_name');
    return inTx(this.db, async (tx) => {
      await tx.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [userId]);
      await this.checkCount(userId, tx);
      for (let i = 0; i < 10; i++) {
        const code = Array.from(
          { length: 6 },
          () => LEAGUE_CODE_ALPHABET[randomInt(LEAGUE_CODE_ALPHABET.length)],
        ).join('');
        const ins = await tx.query<{ id: string }>(
          `INSERT INTO leagues (code, name, owner_id) VALUES ($1, $2, $3) ON CONFLICT (code) DO NOTHING RETURNING id`,
          [code, name, userId],
        );
        if (ins.rows[0]) {
          await tx.query('INSERT INTO league_members (league_id, user_id) VALUES ($1, $2)', [
            ins.rows[0].id,
            userId,
          ]);
          return { code, name, members: 1, owner: true };
        }
      }
      /* c8 ignore next */
      throw new AppError(503, 'réessaie dans un instant', 'busy');
    });
  }

  async join(userId: string, rawCode: string): Promise<LeagueView> {
    await this.requireProfile(userId);
    const code = rawCode.trim().toUpperCase();
    return inTx(this.db, async (tx) => {
      const { rows } = await tx.query<{ id: string; name: string; owner_id: string }>(
        'SELECT id, name, owner_id FROM leagues WHERE code = $1 FOR UPDATE',
        [code],
      );
      const l = rows[0];
      if (!l) throw new AppError(404, 'aucune ligue avec ce code', 'not_found');
      const already = await tx.query(
        'SELECT 1 FROM league_members WHERE league_id = $1 AND user_id = $2',
        [l.id, userId],
      );
      if (!already.rowCount) {
        await this.checkCount(userId, tx);
        const n = await tx.query<{ n: number }>(
          'SELECT count(*)::int AS n FROM league_members WHERE league_id = $1',
          [l.id],
        );
        if (n.rows[0]!.n >= MAX_LEAGUE_MEMBERS)
          throw new AppError(409, 'cette ligue est complète', 'league_full');
        await tx.query('INSERT INTO league_members (league_id, user_id) VALUES ($1, $2)', [
          l.id,
          userId,
        ]);
      }
      const n = await tx.query<{ n: number }>(
        'SELECT count(*)::int AS n FROM league_members WHERE league_id = $1',
        [l.id],
      );
      return { code, name: l.name, members: n.rows[0]!.n, owner: l.owner_id === userId };
    });
  }

  /** Quitter une ligue. Le créateur qui part la confie au plus ancien membre ; vide, elle disparaît. */
  async leave(userId: string, rawCode: string): Promise<void> {
    const code = rawCode.trim().toUpperCase();
    await inTx(this.db, async (tx) => {
      const { rows } = await tx.query<{ id: string; owner_id: string }>(
        'SELECT id, owner_id FROM leagues WHERE code = $1 FOR UPDATE',
        [code],
      );
      const l = rows[0];
      if (!l) throw new AppError(404, 'aucune ligue avec ce code', 'not_found');
      await tx.query('DELETE FROM league_members WHERE league_id = $1 AND user_id = $2', [
        l.id,
        userId,
      ]);
      if (l.owner_id !== userId) return;
      const next = await tx.query<{ user_id: string }>(
        'SELECT user_id FROM league_members WHERE league_id = $1 ORDER BY joined_at, user_id LIMIT 1',
        [l.id],
      );
      if (next.rows[0])
        await tx.query('UPDATE leagues SET owner_id = $2 WHERE id = $1', [
          l.id,
          next.rows[0].user_id,
        ]);
      else await tx.query('DELETE FROM leagues WHERE id = $1', [l.id]);
    });
  }

  /** Suppression du compte : ses ligues passent au plus ancien membre plutôt que de disparaître. */
  async erase(tx: { query: Db['query'] }, userId: string): Promise<void> {
    const { rows } = await tx.query<{ code: string }>(
      'SELECT l.code FROM leagues l WHERE l.owner_id = $1',
      [userId],
    );
    for (const r of rows) {
      await tx.query(
        `UPDATE leagues l SET owner_id = m.user_id
         FROM (SELECT user_id FROM league_members x JOIN leagues y ON y.id = x.league_id
               WHERE y.code = $1 AND x.user_id <> $2 ORDER BY x.joined_at, x.user_id LIMIT 1) m
         WHERE l.code = $1`,
        [r.code, userId],
      );
    }
  }

  async export(db: Db, userId: string): Promise<Record<string, unknown>> {
    const { rows } = await db.query(
      `SELECT l.code, l.name, l.owner_id = $1 AS owner, m.joined_at FROM league_members m
       JOIN leagues l ON l.id = m.league_id WHERE m.user_id = $1 ORDER BY m.joined_at`,
      [userId],
    );
    return { leagues: rows };
  }
}
