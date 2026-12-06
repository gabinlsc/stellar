import { randomInt } from 'node:crypto';
import type pg from 'pg';
import {
  DUEL_COUNTDOWN_MS,
  DUEL_INVITE_TTL_MS,
  DUEL_QUESTIONS,
  DUEL_QUEUE_TTL_MS,
  DUEL_REVEAL_MS,
  LATENCY_GRACE_MS,
  LEAGUE_CODE_ALPHABET,
  MAX_ATTEMPTS,
  MIN_ATTEMPT_GAP_MS,
  QUESTION_MS,
  ROUNDS_PER_DAY,
  duelOutcome,
  duelPoints,
  normalizeAnswer,
  parisDay,
  rarityShare,
  tierOf,
  type DuelAnswerResponse,
  type DuelHistoryRow,
  type DuelPick,
  type DuelStatus,
  type DuelView,
  type Tier,
} from '@stellar/shared';
import type { Db } from '../db/pool';
import { AppError } from '../http-error';
import type { ResultsService } from '../social/results';
import { inTx } from '../users/service';
import type { AnswerBooks } from './answers';
import type { DailyService } from './daily';

interface DuelRow {
  id: string;
  kind: 'invite' | 'random';
  code: string | null;
  status: DuelStatus;
  day: string;
  round: number;
  player_a: string;
  player_b: string | null;
  position: number;
  phase_at: Date;
  forfeit_by: string | null;
  winner: string | null;
  created_at: Date;
}

interface AnswerRow {
  user_id: string;
  position: number;
  question_id: string;
  attempts: number;
  last_attempt_at: Date | null;
  done: boolean;
  answer_id: string | null;
  tier: Tier | null;
  points: number;
  elapsed_ms: number | null;
}

const ACTIVE = `status IN ('waiting', 'asking', 'reveal')`;
/** Verrou de l'appariement au hasard : deux pilotes qui cherchent en même temps se trouvent. */
const MATCH_LOCK = 0x5d0e1;

const notFound = () => new AppError(404, 'duel introuvable', 'not_found');

export interface DuelHooks {
  /** Le duel a changé : renvoyer sa vue à chacun de ses pilotes. */
  changed: (duelId: string, players: string[]) => void;
  /** Pilote connecté au temps réel en ce moment. */
  online: (userId: string) => boolean;
}

/**
 * Duels 1 contre 1 en temps réel, sur une manche du jour rejouée en même temps. Postgres est la seule vérité : la
 * ligne du duel (question en cours, début de la phase) et l'horloge suffisent à savoir où il en est. Chaque action
 * commence donc par rattraper le temps écoulé (`step`), sous verrou : un redémarrage du serveur, une déconnexion ou
 * deux requêtes simultanées ne changent rien au déroulé. Le temps réel ne fait que prévenir les pilotes.
 */
export class DuelService {
  private hooks: DuelHooks = { changed: () => undefined, online: () => false };
  private readonly timers = new Map<string, NodeJS.Timeout>();

  constructor(
    private readonly db: Db,
    private readonly daily: DailyService,
    private readonly books: AnswerBooks,
    private readonly results: ResultsService,
    private readonly now: () => number = Date.now,
  ) {}

  /** Branche le temps réel : notifications et minuteries des phases. */
  bind(hooks: DuelHooks): void {
    this.hooks = hooks;
  }

  // ---------- Création, appariement ----------

  /** Défi à un ami : un code (et un lien) à partager. */
  async invite(userId: string): Promise<DuelView> {
    await this.requireProfile(userId);
    const at = this.now();
    const day = await this.playableDay(at);
    const duel = await inTx(this.db, async (tx) => {
      await this.lockUser(tx, userId);
      const active = await this.activeOf(tx, userId, at);
      if (active) return active;
      for (let i = 0; i < 5; i++) {
        const code = Array.from(
          { length: 6 },
          () => LEAGUE_CODE_ALPHABET[randomInt(LEAGUE_CODE_ALPHABET.length)],
        ).join('');
        const { rows } = await tx.query<DuelRow>(
          `INSERT INTO duels (kind, code, status, day, round, player_a, phase_at)
           VALUES ('invite', $1, 'waiting', $2, $3, $4, $5)
           ON CONFLICT (code) DO NOTHING RETURNING *`,
          [code, day, 1 + randomInt(ROUNDS_PER_DAY), userId, new Date(at)],
        );
        if (rows[0]) return rows[0];
      }
      /* c8 ignore next */
      throw new AppError(503, 'réessaie dans un instant', 'busy');
    });
    this.after(duel);
    return this.view(userId, duel.id);
  }

  /** Accepter un défi reçu par lien. */
  async join(userId: string, rawCode: string): Promise<DuelView> {
    await this.requireProfile(userId);
    const code = rawCode.trim().toUpperCase();
    const at = this.now();
    const duel = await inTx(this.db, async (tx) => {
      await this.lockUser(tx, userId);
      const { rows } = await tx.query<DuelRow>(
        `SELECT * FROM duels WHERE code = $1 AND kind = 'invite' FOR UPDATE`,
        [code],
      );
      const d = rows[0];
      if (!d) throw new AppError(404, 'aucun défi avec ce code', 'not_found');
      await this.step(tx, d, at);
      if (d.player_a === userId || d.player_b === userId) return d;
      if (d.status !== 'waiting') {
        throw new AppError(409, 'ce défi n’est plus ouvert', 'closed');
      }
      const mine = await this.activeOf(tx, userId, at);
      if (mine) {
        if (mine.status !== 'waiting') {
          throw new AppError(409, 'termine d’abord ton duel en cours', 'busy');
        }
        await this.cancel(tx, mine);
      }
      return this.start(tx, d, userId, at);
    });
    this.after(duel);
    return this.view(userId, duel.id);
  }

  /** Adversaire au hasard : rejoint le plus ancien pilote qui attend, sinon attend à son tour. */
  async random(userId: string): Promise<DuelView> {
    await this.requireProfile(userId);
    const at = this.now();
    const day = await this.playableDay(at);
    const duel = await inTx(this.db, async (tx) => {
      await tx.query('SELECT pg_advisory_xact_lock($1)', [MATCH_LOCK]);
      await this.lockUser(tx, userId);
      const active = await this.activeOf(tx, userId, at);
      if (active) return active;
      const { rows } = await tx.query<DuelRow>(
        `SELECT * FROM duels
         WHERE kind = 'random' AND status = 'waiting' AND player_a <> $1 AND day = $2 AND phase_at > $3
         ORDER BY phase_at LIMIT 1 FOR UPDATE`,
        [userId, day, new Date(at - DUEL_QUEUE_TTL_MS)],
      );
      if (rows[0]) return this.start(tx, rows[0], userId, at);
      const ins = await tx.query<DuelRow>(
        `INSERT INTO duels (kind, status, day, round, player_a, phase_at)
         VALUES ('random', 'waiting', $1, $2, $3, $4) RETURNING *`,
        [day, 1 + randomInt(ROUNDS_PER_DAY), userId, new Date(at)],
      );
      return ins.rows[0]!;
    });
    this.after(duel);
    return this.view(userId, duel.id);
  }

  // ---------- Partie ----------

  async answer(userId: string, duelId: string, text: string): Promise<DuelAnswerResponse> {
    const at = this.now();
    const { duel, res } = await this.withDuel(userId, duelId, at, async (tx, d) => {
      const own = await this.ownRow(tx, d, userId, at);
      if (!own) return { verdict: 'closed' as const };
      if (own.last_attempt_at && at - own.last_attempt_at.getTime() < MIN_ATTEMPT_GAP_MS) {
        throw new AppError(429, 'doucement : une réponse à la fois', 'too_fast');
      }
      if (!normalizeAnswer(text)) return { verdict: 'refused' as const };
      const q = await this.books.get(tx, own.question_id);
      const m = q.matcher.match(text);
      if (m.status === 'match') {
        const elapsed = Math.min(QUESTION_MS, Math.max(0, at - d.phase_at.getTime()));
        const { share, tier } = await this.rarity(tx, d.day, own.question_id, m.answerId);
        await tx.query(
          `UPDATE duel_answers SET attempts = attempts + 1, last_attempt_at = $4, done = true, answer_id = $5,
                  share = $6, tier = $7, points = $8, elapsed_ms = $9
           WHERE duel_id = $1 AND user_id = $2 AND position = $3`,
          [
            d.id,
            userId,
            d.position,
            new Date(at),
            m.answerId,
            share,
            tier,
            duelPoints(share, elapsed),
            elapsed,
          ],
        );
        return { verdict: 'accepted' as const, label: q.labels.get(m.answerId)! };
      }
      const exhausted = own.attempts + 1 >= MAX_ATTEMPTS;
      await tx.query(
        `UPDATE duel_answers SET attempts = attempts + 1, last_attempt_at = $4, done = $5
         WHERE duel_id = $1 AND user_id = $2 AND position = $3`,
        [d.id, userId, d.position, new Date(at), exhausted],
      );
      return { verdict: exhausted ? ('closed' as const) : ('refused' as const) };
    });
    return { ...res, duel };
  }

  /** Passer la question (0 point). */
  async pass(userId: string, duelId: string): Promise<DuelView> {
    const at = this.now();
    const { duel } = await this.withDuel(userId, duelId, at, async (tx, d) => {
      if (await this.ownRow(tx, d, userId, at)) {
        await tx.query(
          'UPDATE duel_answers SET done = true WHERE duel_id = $1 AND user_id = $2 AND position = $3',
          [d.id, userId, d.position],
        );
      }
    });
    return duel;
  }

  /** Quitter : un défi en attente est annulé ; un duel commencé est perdu par abandon. */
  async leave(userId: string, duelId: string): Promise<DuelView> {
    const at = this.now();
    const { duel } = await this.withDuel(userId, duelId, at, async (tx, d) => {
      if (d.status === 'waiting') await this.cancel(tx, d);
      else if (d.status === 'asking' || d.status === 'reveal') {
        await this.finish(tx, d, at, userId);
      }
    });
    return duel;
  }

  async view(userId: string, duelId: string): Promise<DuelView> {
    return (await this.withDuel(userId, duelId, this.now(), () => Promise.resolve(), false)).duel;
  }

  /** Duel en cours du pilote (attente, compte à rebours, partie), s'il y en a un. */
  async current(userId: string): Promise<DuelView | null> {
    const at = this.now();
    const id = await inTx(this.db, async (tx) => (await this.activeOf(tx, userId, at))?.id);
    return id ? this.view(userId, id) : null;
  }

  /** Derniers duels terminés du pilote. */
  async history(userId: string): Promise<DuelHistoryRow[]> {
    const { rows } = await this.db.query<{
      id: string;
      day: string;
      opponent: string;
      mine: number;
      theirs: number;
      winner: string | null;
    }>(
      `SELECT d.id, d.day::text AS day, o.display_name AS opponent, d.winner,
              coalesce((SELECT sum(points) FROM duel_answers WHERE duel_id = d.id AND user_id = $1), 0)::int AS mine,
              coalesce((SELECT sum(points) FROM duel_answers WHERE duel_id = d.id AND user_id = o.id), 0)::int AS theirs
       FROM duels d
       JOIN users o ON o.id = CASE WHEN d.player_a = $1 THEN d.player_b ELSE d.player_a END
       WHERE (d.player_a = $1 OR d.player_b = $1) AND d.status = 'finished'
       ORDER BY d.finished_at DESC LIMIT 20`,
      [userId],
    );
    return rows.map((r) => ({
      id: r.id,
      day: r.day,
      opponent: r.opponent,
      mine: r.mine,
      theirs: r.theirs,
      result: !r.winner ? 'draw' : r.winner === userId ? 'won' : 'lost',
    }));
  }

  /**
   * Fait avancer les duels dont une phase est échue (filet de sécurité des minuteries, et reprise après un
   * redémarrage). Renvoie les duels qui ont changé.
   */
  async tick(): Promise<string[]> {
    const at = this.now();
    const { rows } = await this.db.query<{ id: string }>(
      `SELECT id FROM duels WHERE ${ACTIVE} AND phase_at <= $1 ORDER BY phase_at LIMIT 500`,
      [new Date(at - Math.min(QUESTION_MS, DUEL_REVEAL_MS))],
    );
    const changed: string[] = [];
    for (const { id } of rows) {
      const d = await inTx(this.db, async (tx) => {
        const r = await this.lock(tx, id);
        return r && (await this.step(tx, r, this.now())) ? r : null;
      });
      if (d) {
        changed.push(d.id);
        this.after(d);
      }
    }
    return changed;
  }

  /** Un pilote se connecte ou se déconnecte : son adversaire le voit. */
  async presence(userId: string): Promise<void> {
    const { rows } = await this.db.query<DuelRow>(
      `SELECT * FROM duels WHERE (player_a = $1 OR player_b = $1) AND ${ACTIVE}`,
      [userId],
    );
    for (const d of rows) this.hooks.changed(d.id, this.players(d));
  }

  /** Arrêt du serveur : plus aucune minuterie. */
  stop(): void {
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
  }

  async export(db: Db, userId: string): Promise<Record<string, unknown>> {
    const { rows } = await db.query(
      `SELECT d.day::text AS day, d.kind, d.status, d.round, d.created_at, d.finished_at,
              (d.winner = $1) AS won, (d.forfeit_by = $1) AS forfeit,
              coalesce(json_agg(json_build_object('position', a.position, 'answer', a.answer_id, 'points', a.points,
                                                  'elapsedMs', a.elapsed_ms) ORDER BY a.position)
                       FILTER (WHERE a.position IS NOT NULL), '[]') AS answers
       FROM duels d LEFT JOIN duel_answers a ON a.duel_id = d.id AND a.user_id = $1
       WHERE d.player_a = $1 OR d.player_b = $1
       GROUP BY d.id ORDER BY d.created_at`,
      [userId],
    );
    return { duels: rows };
  }

  // ---------- Déroulé ----------

  /** Rattrape le temps écoulé : expirations, fin de question, dévoilement, fin du duel. Vrai si quelque chose a changé. */
  private async step(tx: pg.PoolClient, d: DuelRow, at: number): Promise<boolean> {
    let changed = false;
    for (;;) {
      const phase = d.phase_at.getTime();
      if (d.status === 'waiting') {
        const ttl = d.kind === 'invite' ? DUEL_INVITE_TTL_MS : DUEL_QUEUE_TTL_MS;
        if (at < phase + ttl) return changed;
        await this.cancel(tx, d);
        return true;
      }
      if (d.status === 'asking') {
        const deadline = phase + QUESTION_MS + LATENCY_GRACE_MS;
        const both =
          at >= phase &&
          (
            await tx.query<{ n: number }>(
              `SELECT count(*)::int AS n FROM duel_answers WHERE duel_id = $1 AND position = $2 AND done`,
              [d.id, d.position],
            )
          ).rows[0]!.n === 2;
        if (at < deadline && !both) return changed;
        await this.ensureRows(tx, d);
        await tx.query(
          `UPDATE duel_answers SET done = true WHERE duel_id = $1 AND position = $2 AND NOT done`,
          [d.id, d.position],
        );
        await this.setPhase(tx, d, 'reveal', d.position, Math.min(at, deadline));
        changed = true;
        continue;
      }
      if (d.status === 'reveal') {
        const end = phase + DUEL_REVEAL_MS;
        if (at < end) return changed;
        if (d.position >= DUEL_QUESTIONS) {
          await this.finish(tx, d, end, null);
          return true;
        }
        await this.setPhase(tx, d, 'asking', d.position + 1, end);
        changed = true;
        continue;
      }
      return changed;
    }
  }

  private async start(tx: pg.PoolClient, d: DuelRow, userId: string, at: number): Promise<DuelRow> {
    d.player_b = userId;
    await tx.query('UPDATE duels SET player_b = $2, code = NULL WHERE id = $1', [d.id, userId]);
    d.code = null;
    await this.setPhase(tx, d, 'asking', 1, at + DUEL_COUNTDOWN_MS);
    return d;
  }

  private async setPhase(
    tx: pg.PoolClient,
    d: DuelRow,
    status: DuelStatus,
    position: number,
    phaseAt: number,
  ): Promise<void> {
    await tx.query('UPDATE duels SET status = $2, position = $3, phase_at = $4 WHERE id = $1', [
      d.id,
      status,
      position,
      new Date(phaseAt),
    ]);
    d.status = status;
    d.position = position;
    d.phase_at = new Date(phaseAt);
    if (status === 'asking') await this.ensureRows(tx, d);
  }

  /** Une ligne par pilote pour la question en cours (essais, réponse). */
  private async ensureRows(tx: pg.PoolClient, d: DuelRow): Promise<void> {
    const questionId = await this.questionAt(tx, d, d.position);
    await tx.query(
      `INSERT INTO duel_answers (duel_id, user_id, position, question_id)
       SELECT $1, u, $3, $4 FROM unnest($2::uuid[]) AS u
       ON CONFLICT DO NOTHING`,
      [d.id, this.players(d), d.position, questionId],
    );
  }

  private async cancel(tx: pg.PoolClient, d: DuelRow): Promise<void> {
    await tx.query(
      `UPDATE duels SET status = 'cancelled', code = NULL, finished_at = now() WHERE id = $1`,
      [d.id],
    );
    d.status = 'cancelled';
    d.code = null;
  }

  /** Fin du duel : vainqueur (ou abandon), puis résultat pour games.glsc.fr via la boîte d'envoi. */
  private async finish(
    tx: pg.PoolClient,
    d: DuelRow,
    at: number,
    forfeitBy: string | null,
  ): Promise<void> {
    const { rows } = await tx.query<{
      id: string;
      name: string;
      pid: string | null;
      score: number;
      time: number;
    }>(
      `SELECT u.id, u.display_name AS name, u.glsc_pid AS pid,
              coalesce(sum(a.points), 0)::int AS score,
              coalesce(sum(a.elapsed_ms) FILTER (WHERE a.answer_id IS NOT NULL), 0)::int AS time
       FROM users u LEFT JOIN duel_answers a ON a.user_id = u.id AND a.duel_id = $1
       WHERE u.id = ANY($2::uuid[]) GROUP BY u.id`,
      [d.id, this.players(d)],
    );
    const a = rows.find((r) => r.id === d.player_a)!;
    const b = rows.find((r) => r.id === d.player_b)!;
    let winner: string | null;
    if (forfeitBy) winner = forfeitBy === a.id ? b.id : a.id;
    else {
      const o = duelOutcome({ score: a.score, timeMs: a.time }, { score: b.score, timeMs: b.time });
      winner = o === 'won' ? a.id : o === 'lost' ? b.id : null;
    }
    await tx.query(
      `UPDATE duels SET status = 'finished', winner = $2, forfeit_by = $3, finished_at = $4, code = NULL
       WHERE id = $1`,
      [d.id, winner, forfeitBy, new Date(at)],
    );
    d.status = 'finished';
    d.winner = winner;
    d.forfeit_by = forfeitBy;
    if (a.pid && b.pid) {
      await this.results.enqueue(tx, {
        v: 1,
        t: Math.floor(at / 1000),
        game: 'stellar',
        mode: 'duel',
        players: [a, b].map((p) => ({
          name: p.name,
          pid: p.pid!,
          bot: false,
          rank: winner && winner !== p.id ? 2 : 1,
          won: winner === p.id,
          score: p.score,
        })),
      });
    }
  }

  // ---------- Outils ----------

  private async withDuel<T>(
    userId: string,
    duelId: string,
    at: number,
    fn: (tx: pg.PoolClient, d: DuelRow) => Promise<T>,
    action = true,
  ): Promise<{ duel: DuelView; res: T }> {
    if (!/^[0-9a-f-]{36}$/.test(duelId)) throw notFound();
    let changed = false;
    const out = await inTx(this.db, async (tx) => {
      const d = await this.lock(tx, duelId);
      if (!d || (d.player_a !== userId && d.player_b !== userId)) throw notFound();
      changed = await this.step(tx, d, at);
      const before = `${d.status}:${d.position}`;
      const res = await fn(tx, d);
      // Les deux pilotes ont fini la question : dévoilement tout de suite.
      changed = (await this.step(tx, d, at)) || changed || before !== `${d.status}:${d.position}`;
      return { d, res, duel: await this.render(tx, d, userId, at) };
    });
    // Une action prévient l'adversaire (il voit que ce pilote a fini) ; une simple lecture ne prévient personne,
    // sauf si elle a fait avancer le duel.
    if (changed) this.after(out.d);
    else if (action) this.after(out.d, userId);
    return { duel: out.duel, res: out.res };
  }

  /** Après un changement : prévenir les pilotes et programmer la prochaine échéance. */
  private after(d: DuelRow, only?: string): void {
    const players = this.players(d);
    this.hooks.changed(d.id, only ? players.filter((p) => p !== only) : players);
    const old = this.timers.get(d.id);
    if (old) clearTimeout(old);
    this.timers.delete(d.id);
    const phase = d.phase_at.getTime();
    const due =
      d.status === 'waiting'
        ? phase + (d.kind === 'invite' ? DUEL_INVITE_TTL_MS : DUEL_QUEUE_TTL_MS)
        : d.status === 'asking'
          ? phase + QUESTION_MS + LATENCY_GRACE_MS
          : d.status === 'reveal'
            ? phase + DUEL_REVEAL_MS
            : null;
    if (due === null || !this.timed) return;
    const t = setTimeout(
      () => {
        this.timers.delete(d.id);
        void this.advance(d.id);
      },
      Math.max(0, due - this.now()) + 20,
    );
    t.unref();
    this.timers.set(d.id, t);
  }

  /** Les minuteries ne tournent qu'avec le temps réel branché (pas dans les tests à horloge simulée). */
  private timed = false;
  startTimers(): void {
    this.timed = true;
  }

  private async advance(duelId: string): Promise<void> {
    try {
      const d = await inTx(this.db, async (tx) => {
        const r = await this.lock(tx, duelId);
        return r && (await this.step(tx, r, this.now())) ? r : null;
      });
      if (d) this.after(d);
    } catch {
      // Le filet de sécurité (`tick`) reprendra.
    }
  }

  private players(d: DuelRow): string[] {
    return d.player_b ? [d.player_a, d.player_b] : [d.player_a];
  }

  private async lock(tx: pg.PoolClient, id: string): Promise<DuelRow | null> {
    const { rows } = await tx.query<DuelRow>(
      'SELECT *, day::text AS day FROM duels WHERE id = $1 FOR UPDATE',
      [id],
    );
    return rows[0] ?? null;
  }

  private async lockUser(tx: pg.PoolClient, userId: string): Promise<void> {
    await tx.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [userId]);
  }

  /** Duel actif du pilote, après avoir rattrapé le temps (une attente expirée ne compte plus). */
  private async activeOf(tx: pg.PoolClient, userId: string, at: number): Promise<DuelRow | null> {
    const { rows } = await tx.query<DuelRow>(
      `SELECT *, day::text AS day FROM duels WHERE (player_a = $1 OR player_b = $1) AND ${ACTIVE}
       ORDER BY created_at DESC FOR UPDATE`,
      [userId],
    );
    let found: DuelRow | null = null;
    for (const d of rows) {
      if (await this.step(tx, d, at)) this.after(d);
      if (!found && (d.status === 'waiting' || d.status === 'asking' || d.status === 'reveal'))
        found = d;
    }
    return found;
  }

  /** Ligne du pilote pour la question en cours, si elle accepte encore une réponse. */
  private async ownRow(
    tx: pg.PoolClient,
    d: DuelRow,
    userId: string,
    at: number,
  ): Promise<AnswerRow | null> {
    if (d.status !== 'asking' || at < d.phase_at.getTime()) return null;
    const { rows } = await tx.query<AnswerRow>(
      'SELECT * FROM duel_answers WHERE duel_id = $1 AND user_id = $2 AND position = $3',
      [d.id, userId, d.position],
    );
    const own = rows[0];
    return own && !own.done ? own : null;
  }

  /** Rareté d'après les réponses du jour (partie classée), comme si ce pilote venait de la donner. */
  private async rarity(
    tx: pg.PoolClient,
    day: string,
    questionId: string,
    answerId: string,
  ): Promise<{ share: number; tier: Tier }> {
    const { rows } = await tx.query<{ seen: number; given: number; prior: number | null }>(
      `SELECT count(*)::int AS seen,
              count(*) FILTER (WHERE a.answer_id = $3)::int AS given,
              (SELECT prior_share FROM question_answers WHERE question_id = $2 AND id = $3) AS prior
       FROM play_answers a JOIN plays p ON p.id = a.play_id
       WHERE p.day = $1 AND p.ranked AND a.question_id = $2`,
      [day, questionId, answerId],
    );
    const r = rows[0]!;
    const share = rarityShare(r.given + 1, r.seen + 1, r.prior ?? 0);
    return { share, tier: tierOf(share, r.seen + 1) };
  }

  private async questionAt(tx: pg.PoolClient, d: DuelRow, position: number): Promise<string> {
    const { rows } = await tx.query<{ question_id: string }>(
      'SELECT question_id FROM daily_rounds WHERE day = $1 AND round = $2 AND position = $3',
      [d.day, d.round, position],
    );
    return rows[0]!.question_id;
  }

  private async playableDay(at: number): Promise<string> {
    const day = parisDay(at);
    if (!(await this.daily.rounds(day))) {
      throw new AppError(
        503,
        'pas de duel aujourd’hui : la banque de questions est vide',
        'no_game',
      );
    }
    return day;
  }

  private async requireProfile(userId: string): Promise<void> {
    const { rows } = await this.db.query<{ kind: string }>('SELECT kind FROM users WHERE id = $1', [
      userId,
    ]);
    if (rows[0]?.kind !== 'profile') {
      throw new AppError(
        403,
        'les duels sont réservés aux profils glsc.fr : ton adversaire voit ton pseudo',
        'profile_required',
      );
    }
  }

  private async render(
    tx: pg.PoolClient,
    d: DuelRow,
    userId: string,
    at: number,
  ): Promise<DuelView> {
    const oppId = d.player_a === userId ? d.player_b : d.player_a;
    const { rows: users } = await tx.query<{ id: string; name: string }>(
      'SELECT id, display_name AS name FROM users WHERE id = ANY($1::uuid[])',
      [this.players(d)],
    );
    const { rows: answers } = await tx.query<AnswerRow>(
      'SELECT * FROM duel_answers WHERE duel_id = $1 ORDER BY position',
      [d.id],
    );
    const { rows: qs } = await tx.query<{
      position: number;
      id: string;
      prompt: string;
      theme: string;
    }>(
      `SELECT r.position, q.id, q.prompt, q.theme FROM daily_rounds r JOIN questions q ON q.id = r.question_id
       WHERE r.day = $1 AND r.round = $2 ORDER BY r.position`,
      [d.day, d.round],
    );
    const nameOf = (id: string) => users.find((u) => u.id === id)!.name;
    const rowOf = (id: string, pos: number) =>
      answers.find((a) => a.user_id === id && a.position === pos);
    const pick = async (id: string | null, pos: number): Promise<DuelPick> => {
      const r = id ? rowOf(id, pos) : undefined;
      if (!r?.answer_id) return { label: null, tier: null, points: 0 };
      const book = await this.books.get(tx, r.question_id);
      return { label: book.labels.get(r.answer_id) ?? null, tier: r.tier, points: r.points };
    };

    const phase = d.phase_at.getTime();
    const live = d.status === 'asking' || d.status === 'reveal';
    const revealed =
      d.status === 'finished' || d.status === 'reveal'
        ? d.position
        : d.status === 'asking'
          ? d.position - 1
          : 0;
    // Score : seulement les questions dévoilées (sinon l'adversaire devinerait la rareté d'une réponse en cours).
    const score = (id: string) =>
      answers
        .filter((a) => a.user_id === id && (a.position <= revealed || id === userId))
        .reduce((s, a) => s + a.points, 0);
    const history: DuelView['history'] = [];
    for (const q of qs) {
      if (q.position > revealed || !oppId) continue;
      if (d.status === 'finished' && !rowOf(userId, q.position) && !rowOf(oppId, q.position))
        continue;
      history.push({
        position: q.position,
        prompt: q.prompt,
        mine: await pick(userId, q.position),
        theirs: await pick(oppId, q.position),
      });
    }
    const showing = d.status === 'asking' && at >= phase;
    const current = qs.find((q) => q.position === d.position);
    const own = rowOf(userId, d.position);
    let remainingMs = 0;
    if (d.status === 'waiting') {
      remainingMs = phase + (d.kind === 'invite' ? DUEL_INVITE_TTL_MS : DUEL_QUEUE_TTL_MS) - at;
    } else if (d.status === 'asking') {
      remainingMs = Math.min(QUESTION_MS, phase + QUESTION_MS - at);
    } else if (d.status === 'reveal') remainingMs = phase + DUEL_REVEAL_MS - at;

    let result: DuelView['result'] = null;
    if (d.status === 'finished') result = !d.winner ? 'draw' : d.winner === userId ? 'won' : 'lost';
    return {
      id: d.id,
      kind: d.kind,
      status: d.status,
      code: d.status === 'waiting' && d.player_a === userId ? d.code : null,
      day: d.day,
      round: d.round,
      position: d.position,
      remainingMs: Math.max(0, remainingMs),
      startsInMs: d.status === 'asking' ? Math.max(0, phase - at) : 0,
      question:
        showing && current
          ? { position: current.position, theme: current.theme, prompt: current.prompt }
          : null,
      attemptsLeft: own ? MAX_ATTEMPTS - own.attempts : MAX_ATTEMPTS,
      me: {
        name: nameOf(userId),
        score: score(userId),
        done: live ? !!own?.done : false,
        online: this.hooks.online(userId),
      },
      opponent: oppId
        ? {
            name: nameOf(oppId),
            score: score(oppId),
            done: live ? !!rowOf(oppId, d.position)?.done : false,
            online: this.hooks.online(oppId),
          }
        : null,
      history,
      result,
      forfeit: d.forfeit_by ? (d.forfeit_by === userId ? 'me' : 'opponent') : null,
    };
  }
}
