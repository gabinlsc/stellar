import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import {
  ACHIEVEMENTS,
  CARDS,
  CHEST_PRICE,
  DEFAULT_SKIN,
  QUESTS_PER_DAY,
  QUEST_REWARD,
  SKINS,
  SKIN_PRICE,
  achievementsEarned,
  addDays,
  cardsUnlocked,
  drawChest,
  parisDay,
  questViews,
  rareRun,
  roundCredits,
  scoreToKm,
  type ChestResult,
  type DayStats,
  type LifetimeStats,
  type ProgressView,
  type RoundStats,
  type ShipInfo,
  type Tier,
} from '@stellar/shared';
import type { Db } from '../db/pool';
import { AppError } from '../http-error';
import { inTx } from '../users/service';

interface RoundRow {
  id: string;
  day: string;
  score: number;
  event_state: string;
  tiers: (Tier | null)[];
  last_second: number;
  credited: boolean;
}

type News = ProgressView['news'];

/**
 * Progression : crédits, quêtes du jour, succès, collection, apparences du vaisseau. Tout se recalcule à partir des
 * manches classées terminées ; chaque gain est inscrit une seule fois (registre des crédits à clé unique), si bien
 * que synchroniser deux fois, ou en même temps dans deux onglets, ne rapporte rien de plus.
 */
export class ProgressService {
  constructor(
    private readonly db: Db,
    private readonly now: () => number = Date.now,
    private readonly random: () => number = Math.random,
  ) {}

  private async rounds(tx: pg.PoolClient, userId: string): Promise<RoundRow[]> {
    const { rows } = await tx.query<RoundRow>(
      `SELECT p.id, p.day, p.score, p.event_state,
              coalesce((SELECT array_agg(CASE WHEN a.answer_id IS NULL THEN NULL ELSE a.tier END ORDER BY a.position)
                        FROM play_answers a WHERE a.play_id = p.id), '{}') AS tiers,
              (SELECT count(*)::int FROM play_answers a
               WHERE a.play_id = p.id AND a.answer_id IS NOT NULL AND a.last_second) AS last_second,
              EXISTS (SELECT 1 FROM credit_ledger l
                      WHERE l.user_id = p.user_id AND l.reason = 'round' AND l.ref = p.id::text) AS credited
       FROM plays p WHERE p.user_id = $1 AND p.ranked AND p.state = 'finished'
       ORDER BY p.day, p.round`,
      [userId],
    );
    return rows;
  }

  private static stats(r: RoundRow): RoundStats {
    return {
      score: r.score,
      tiers: r.tiers,
      lastSecond: r.last_second,
      eventWon: r.event_state === 'won',
    };
  }

  private async lifetime(
    tx: pg.PoolClient,
    userId: string,
    rounds: RoundRow[],
  ): Promise<LifetimeStats> {
    const tiers: Partial<Record<Tier, number>> = {};
    for (const r of rounds) for (const t of r.tiers) if (t) tiers[t] = (tiers[t] ?? 0) + 1;
    const contests = await tx.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM contests WHERE user_id = $1 AND status = 'accepted'`,
      [userId],
    );
    return {
      rounds: rounds.length,
      days: new Set(rounds.map((r) => r.day)).size,
      bestScore: Math.max(0, ...rounds.map((r) => r.score)),
      tiers,
      perfectRounds: rounds.filter((r) => r.tiers.length === 7 && r.tiers.every((t) => t !== null))
        .length,
      bestRareRun: Math.max(0, ...rounds.map((r) => rareRun(r.tiers))),
      eventsWon: rounds.filter((r) => r.event_state === 'won').length,
      lastSecond: rounds.reduce((s, r) => s + r.last_second, 0),
      contestsAccepted: contests.rows[0]!.n,
      totalKm: rounds.reduce((s, r) => s + scoreToKm(r.score), 0),
    };
  }

  /** Inscrit un gain une seule fois. Renvoie vrai s'il est nouveau. */
  private async earn(
    tx: pg.PoolClient,
    userId: string,
    reason: 'round' | 'quest' | 'achievement',
    ref: string,
    credits: number,
  ): Promise<boolean> {
    const ins = await tx.query(
      `INSERT INTO credit_ledger (user_id, delta, reason, ref) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
      [userId, credits, reason, ref],
    );
    if (!ins.rowCount) return false;
    await tx.query('UPDATE users SET credits = credits + $2 WHERE id = $1', [userId, credits]);
    return true;
  }

  /** Dépense : refusée sans assez de crédits (le solde ne descend jamais sous zéro). */
  private async spend(
    tx: pg.PoolClient,
    userId: string,
    reason: 'chest' | 'skin',
    ref: string,
    price: number,
  ) {
    const up = await tx.query(
      'UPDATE users SET credits = credits - $2 WHERE id = $1 AND credits >= $2',
      [userId, price],
    );
    if (!up.rowCount) throw new AppError(409, 'pas assez de crédits', 'not_enough_credits');
    await tx.query(
      `INSERT INTO credit_ledger (user_id, delta, reason, ref) VALUES ($1, $2, $3, $4)`,
      [userId, -price, reason, ref],
    );
  }

  /** Accorde ce qui est acquis et pas encore inscrit (manches, quêtes du jour et de la veille, succès, fiches). */
  async sync(tx: pg.PoolClient, userId: string): Promise<News> {
    // Un joueur à la fois (deux onglets) : verrou sur sa ligne.
    await tx.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [userId]);
    const rounds = await this.rounds(tx, userId);
    const news: News = [];
    for (const r of rounds) {
      if (!r.credited) await this.earn(tx, userId, 'round', r.id, roundCredits(r.score));
    }
    const today = parisDay(this.now());
    for (const day of [addDays(today, -1), today]) {
      const stats: DayStats = {
        rounds: rounds.filter((r) => r.day === day).map((r) => ProgressService.stats(r)),
      };
      if (!stats.rounds.length) continue;
      for (const q of questViews(day, stats, new Set())) {
        if (!q.done) continue;
        const ins = await tx.query(
          `INSERT INTO user_quests (user_id, day, quest) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
          [userId, day, q.id],
        );
        if (
          ins.rowCount &&
          (await this.earn(tx, userId, 'quest', `${day}:${q.id}`, QUEST_REWARD))
        ) {
          news.push({ kind: 'quest', label: q.label, credits: QUEST_REWARD });
        }
      }
    }
    const life = await this.lifetime(tx, userId, rounds);
    for (const id of achievementsEarned(life)) {
      const ins = await tx.query(
        `INSERT INTO user_achievements (user_id, id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
        [userId, id],
      );
      const a = ACHIEVEMENTS.find((x) => x.id === id)!;
      if (ins.rowCount && (await this.earn(tx, userId, 'achievement', id, a.reward))) {
        news.push({ kind: 'achievement', label: a.label, credits: a.reward });
      }
    }
    for (const id of cardsUnlocked(life)) {
      const ins = await tx.query(
        `INSERT INTO user_cards (user_id, id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
        [userId, id],
      );
      if (ins.rowCount)
        news.push({ kind: 'card', label: CARDS.find((c) => c.id === id)!.name, credits: 0 });
    }
    return news;
  }

  /** Vaisseau et crédits, joints à GET /api/me pour l'en-tête. */
  async ship(userId: string): Promise<{ ship: ShipInfo }> {
    const { rows } = await this.db.query<{ credits: number; skin: string }>(
      'SELECT credits, skin FROM users WHERE id = $1',
      [userId],
    );
    return { ship: rows[0] ?? { credits: 0, skin: DEFAULT_SKIN } };
  }

  async view(userId: string): Promise<ProgressView> {
    return inTx(this.db, async (tx) => {
      const news = await this.sync(tx, userId);
      return this.render(tx, userId, news);
    });
  }

  private async render(tx: pg.PoolClient, userId: string, news: News): Promise<ProgressView> {
    const day = parisDay(this.now());
    const user = await tx.query<{ credits: number; skin: string }>(
      'SELECT credits, skin FROM users WHERE id = $1',
      [userId],
    );
    const skins = await tx.query<{ skin: string }>(
      'SELECT skin FROM user_skins WHERE user_id = $1',
      [userId],
    );
    const ach = await tx.query<{ id: string; earned_at: Date }>(
      'SELECT id, earned_at FROM user_achievements WHERE user_id = $1',
      [userId],
    );
    const cards = await tx.query<{ id: string; unlocked_at: Date }>(
      'SELECT id, unlocked_at FROM user_cards WHERE user_id = $1',
      [userId],
    );
    const quests = await tx.query<{ quest: string }>(
      'SELECT quest FROM user_quests WHERE user_id = $1 AND day = $2',
      [userId, day],
    );
    const rounds = (await this.rounds(tx, userId))
      .filter((r) => r.day === day)
      .map((r) => ProgressService.stats(r));
    const earned = new Map(ach.rows.map((r) => [r.id, r.earned_at.toISOString()]));
    const unlocked = new Map(cards.rows.map((r) => [r.id, r.unlocked_at.toISOString()]));
    const views = questViews(day, { rounds }, new Set(quests.rows.map((q) => q.quest)));
    /* c8 ignore next */
    if (views.length !== QUESTS_PER_DAY) throw new Error('quêtes du jour incohérentes');
    return {
      credits: user.rows[0]!.credits,
      skin: user.rows[0]!.skin,
      skins: [DEFAULT_SKIN, ...skins.rows.map((r) => r.skin).filter((s) => s !== DEFAULT_SKIN)],
      day,
      quests: views,
      achievements: ACHIEVEMENTS.map((a) => ({
        id: a.id,
        label: a.label,
        description: a.description,
        reward: a.reward,
        earnedAt: earned.get(a.id) ?? null,
      })),
      cards: CARDS.map((c) => {
        const at = unlocked.get(c.id) ?? null;
        return {
          id: c.id,
          kind: c.kind,
          name: at ? c.name : c.id === 'wow' ? '???' : c.name,
          fact: at ? c.fact : null,
          source: at ? c.source : null,
          unlock: c.unlock,
          unlockedAt: at,
        };
      }),
      news,
    };
  }

  private async owned(tx: pg.PoolClient, userId: string): Promise<Set<string>> {
    const { rows } = await tx.query<{ skin: string }>(
      'SELECT skin FROM user_skins WHERE user_id = $1',
      [userId],
    );
    return new Set([DEFAULT_SKIN, ...rows.map((r) => r.skin)]);
  }

  /** Équiper une apparence possédée. */
  async equip(userId: string, skin: string): Promise<ProgressView> {
    return inTx(this.db, async (tx) => {
      if (!(await this.owned(tx, userId)).has(skin))
        throw new AppError(403, 'apparence pas encore débloquée', 'locked');
      await tx.query('UPDATE users SET skin = $2 WHERE id = $1', [userId, skin]);
      return this.render(tx, userId, []);
    });
  }

  /** Achat direct d'une apparence, au prix de sa rareté. */
  async buy(userId: string, skin: string): Promise<ProgressView> {
    const def = SKINS.find((s) => s.id === skin);
    if (!def) throw new AppError(404, 'apparence inconnue', 'not_found');
    return inTx(this.db, async (tx) => {
      await tx.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [userId]);
      if ((await this.owned(tx, userId)).has(skin))
        throw new AppError(409, 'tu l’as déjà', 'owned');
      await this.spend(tx, userId, 'skin', skin, SKIN_PRICE[def.rarity]);
      await tx.query('INSERT INTO user_skins (user_id, skin) VALUES ($1, $2)', [userId, skin]);
      return this.render(tx, userId, []);
    });
  }

  /** Coffre : une apparence au hasard parmi celles qui manquent. */
  async chest(userId: string): Promise<ChestResult> {
    return inTx(this.db, async (tx) => {
      await tx.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [userId]);
      const skin = drawChest(await this.owned(tx, userId), this.random());
      if (!skin) throw new AppError(409, 'tu as déjà toutes les apparences', 'complete');
      await this.spend(tx, userId, 'chest', randomUUID(), CHEST_PRICE);
      await tx.query('INSERT INTO user_skins (user_id, skin) VALUES ($1, $2)', [userId, skin.id]);
      const { rows } = await tx.query<{ credits: number }>(
        'SELECT credits FROM users WHERE id = $1',
        [userId],
      );
      return { skin: skin.id, credits: rows[0]!.credits };
    });
  }

  /** Fusion d'un compte d'appareil dans un profil : crédits additionnés, acquis réunis. */
  async merge(tx: pg.PoolClient, from: string, into: string): Promise<void> {
    await tx.query(
      `UPDATE users SET credits = credits + (SELECT credits FROM users WHERE id = $1) WHERE id = $2`,
      [from, into],
    );
    for (const [table, key] of [
      ['user_skins', 'skin'],
      ['user_achievements', 'id'],
      ['user_cards', 'id'],
    ] as const) {
      await tx.query(
        `INSERT INTO ${table} (user_id, ${key}) SELECT $2, ${key} FROM ${table} WHERE user_id = $1 ON CONFLICT DO NOTHING`,
        [from, into],
      );
    }
    await tx.query(
      `INSERT INTO user_quests (user_id, day, quest) SELECT $2, day, quest FROM user_quests WHERE user_id = $1
       ON CONFLICT DO NOTHING`,
      [from, into],
    );
    // Le registre suit : un gain déjà touché par l'appareil ne sera pas touché une deuxième fois par le profil.
    await tx.query(
      `INSERT INTO credit_ledger (user_id, delta, reason, ref, created_at)
       SELECT $2, delta, reason, ref, created_at FROM credit_ledger WHERE user_id = $1 ON CONFLICT DO NOTHING`,
      [from, into],
    );
  }

  async export(db: Db, userId: string): Promise<Record<string, unknown>> {
    const q = async (sql: string) => (await db.query<Record<string, unknown>>(sql, [userId])).rows;
    return {
      progress: {
        ...(await q('SELECT credits, skin FROM users WHERE id = $1'))[0],
        credits_history: await q(
          'SELECT delta, reason, ref, created_at FROM credit_ledger WHERE user_id = $1 ORDER BY id',
        ),
        skins: await q(
          'SELECT skin, acquired_at FROM user_skins WHERE user_id = $1 ORDER BY acquired_at',
        ),
        achievements: await q(
          'SELECT id, earned_at FROM user_achievements WHERE user_id = $1 ORDER BY earned_at',
        ),
        cards: await q(
          'SELECT id, unlocked_at FROM user_cards WHERE user_id = $1 ORDER BY unlocked_at',
        ),
        quests: await q(
          'SELECT day, quest, done_at FROM user_quests WHERE user_id = $1 ORDER BY day',
        ),
      },
    };
  }
}
