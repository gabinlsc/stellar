import type pg from 'pg';
import {
  DAY_GRACE_MS,
  EVENT_CAP,
  EVENT_MS,
  EVENT_NAMES,
  LAST_SECOND_BONUS,
  LATENCY_GRACE_MS,
  MAX_ATTEMPTS,
  MIN_ATTEMPT_GAP_MS,
  NORMALIZE_VERSION,
  QUESTIONS_PER_ROUND,
  ROUNDS_PER_DAY,
  addDays,
  answerElapsedMs,
  compactKey,
  isLastSecond,
  nextParisMidnight,
  normalizeAnswer,
  parisDay,
  parisMidnight,
  remainingMs,
  roundUnlocked,
  seedOf,
  type AttemptResponse,
  type BankEvent,
  type EventView,
  type Tier,
  type AttemptVerdict,
  type DayView,
  type PlayView,
  type QuestionOutcome,
} from '@stellar/shared';
import type { Db } from '../db/pool';
import { AppError } from '../http-error';
import { inTx } from '../users/service';
import type { AnswerBooks } from './answers';
import type { DailyService } from './daily';
import type { ScoringService } from './scoring';

type Outcome = 'answered' | 'passed' | 'timeout' | 'exhausted' | 'expired';

interface PlayRow {
  id: string;
  user_id: string;
  day: string;
  round: number;
  ranked: boolean;
  state: 'asking' | 'between' | 'event' | 'finished';
  position: number;
  shown_at: Date | null;
  paused_ms: number;
  attempts: number;
  last_attempt_at: Date | null;
  score: number;
  final: boolean;
  event_state: 'none' | 'pending' | 'shown' | 'won' | 'lost';
  event_question: string | null;
  event_shown_at: Date | null;
}

/** Contestations par joueur et par 24 h (au-delà, c'est de l'abus : la file de modération reste lisible). */
export const MAX_CONTESTS_PER_DAY = 10;

const notFound = () => new AppError(404, 'manche introuvable', 'not_found');

/** Fin de la journée de jeu `day` : minuit suivant (heure de Paris) + délai de grâce. */
export const dayDeadline = (day: string): number => parisMidnight(addDays(day, 1)) + DAY_GRACE_MS;

/**
 * Déroulé d'une manche. Toutes les règles de temps sont appliquées ici, avec l'horloge du serveur (`now`, injectable
 * pour les tests) : le site n'envoie que du texte et affiche le temps restant qu'on lui renvoie. Le joueur ne reçoit
 * jamais la liste des réponses : seulement l'énoncé, puis la réponse qu'il a donnée si elle est acceptée.
 */
export class PlayService {
  constructor(
    private readonly db: Db,
    private readonly daily: DailyService,
    private readonly books: AnswerBooks,
    private readonly scoring: ScoringService,
    private readonly now: () => number = Date.now,
  ) {}

  /** Journée en cours, vue par le joueur (ou par un visiteur sans compte). */
  async dayView(userId: string | null): Promise<DayView> {
    const at = this.now();
    const day = parisDay(at);
    const ready = (await this.daily.rounds(day)) !== null;
    const plays = userId
      ? (
          await this.db.query<{ id: string; round: number; state: string; score: number }>(
            'SELECT id, round, state, score FROM plays WHERE user_id = $1 AND day = $2 AND ranked',
            [userId, day],
          )
        ).rows
      : [];
    const finished = new Set(plays.filter((p) => p.state === 'finished').map((p) => p.round));
    return {
      day,
      ready,
      rounds: Array.from({ length: ROUNDS_PER_DAY }, (_, i) => {
        const round = i + 1;
        const p = plays.find((x) => x.round === round);
        const status = p
          ? p.state === 'finished'
            ? 'finished'
            : 'playing'
          : ready && roundUnlocked(round, finished)
            ? 'open'
            : 'locked';
        return { round, status, playId: p?.id ?? null, score: p ? p.score : null };
      }),
      nextDayAt: new Date(nextParisMidnight(at)).toISOString(),
    };
  }

  /** Commence (ou reprend) la manche classée `round` du jour. */
  async start(userId: string, round: number): Promise<{ play: PlayView; created: boolean }> {
    const at = this.now();
    const day = parisDay(at);
    if (!(await this.daily.rounds(day))) {
      throw new AppError(
        503,
        'pas de partie aujourd’hui : la banque de questions est vide',
        'no_game',
      );
    }
    for (let attempt = 0; attempt < 2; attempt++) {
      const existing = await this.db.query<{ id: string; state: string }>(
        'SELECT id, state FROM plays WHERE user_id = $1 AND day = $2 AND round = $3 AND ranked',
        [userId, day, round],
      );
      if (existing.rows[0]) {
        if (existing.rows[0].state === 'finished') {
          throw new AppError(
            409,
            'manche déjà jouée aujourd’hui : rendez-vous demain',
            'already_played',
          );
        }
        return { play: await this.view(userId, existing.rows[0].id), created: false };
      }
      const { rows } = await this.db.query<{ round: number }>(
        `SELECT round FROM plays WHERE user_id = $1 AND day = $2 AND ranked AND state = 'finished'`,
        [userId, day],
      );
      if (!roundUnlocked(round, new Set(rows.map((r) => r.round)))) {
        throw new AppError(409, 'termine d’abord la manche précédente', 'round_locked');
      }
      try {
        const ins = await this.db.query<{ id: string }>(
          `INSERT INTO plays (user_id, day, round, ranked, state, position, shown_at)
           VALUES ($1, $2, $3, true, 'asking', 1, $4) RETURNING id`,
          [userId, day, round, new Date(at)],
        );
        return { play: await this.view(userId, ins.rows[0]!.id), created: true };
      } catch (err) {
        // Deux onglets en même temps : l'autre a créé la manche, on la reprend.
        if ((err as { code?: string }).code !== '23505') throw err;
      }
    }
    /* c8 ignore next */
    throw new AppError(409, 'manche en cours de création, réessaie', 'conflict');
  }

  /**
   * Rejoue une manche d'un jour passé (archives), hors classement : reprend la partie en cours sur cette manche, ou en
   * commence une nouvelle. Rareté : celle des joueurs de ce jour-là.
   */
  async startArchive(userId: string, day: string, round: number): Promise<PlayView> {
    const at = this.now();
    if (day >= parisDay(at)) {
      throw new AppError(404, 'les archives d’un jour ouvrent après minuit', 'not_open');
    }
    const { rows: exists } = await this.db.query(
      'SELECT 1 FROM daily_rounds WHERE day = $1 AND round = $2 LIMIT 1',
      [day, round],
    );
    if (!exists.length) throw new AppError(404, 'aucune partie ce jour-là', 'not_found');
    const id = await inTx(this.db, async (tx) => {
      await tx.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [userId]);
      const { rows } = await tx.query<{ id: string }>(
        `SELECT id FROM plays WHERE user_id = $1 AND day = $2 AND round = $3 AND NOT ranked AND state <> 'finished'`,
        [userId, day, round],
      );
      if (rows[0]) return rows[0].id;
      const ins = await tx.query<{ id: string }>(
        `INSERT INTO plays (user_id, day, round, ranked, state, position, shown_at)
         VALUES ($1, $2, $3, false, 'asking', 1, $4) RETURNING id`,
        [userId, day, round, new Date(at)],
      );
      return ins.rows[0]!.id;
    });
    return this.view(userId, id);
  }

  async view(userId: string, playId: string): Promise<PlayView> {
    return this.withPlay(userId, playId, (tx, play) => this.render(tx, play));
  }

  async answer(userId: string, playId: string, text: string): Promise<AttemptResponse> {
    return this.withPlay(userId, playId, async (tx, play, at) => {
      if (play.state !== 'asking')
        return { result: { verdict: 'closed' }, play: await this.render(tx, play) };
      if (play.last_attempt_at && at - play.last_attempt_at.getTime() < MIN_ATTEMPT_GAP_MS) {
        throw new AppError(429, 'doucement : une réponse à la fois', 'too_fast');
      }
      const normalized = normalizeAnswer(text);
      const elapsed = answerElapsedMs(play.shown_at!.getTime(), play.paused_ms, at)!;
      if (!normalized) {
        // Rien de lisible : pas un essai.
        return {
          result: {
            verdict: 'refused',
            attemptsLeft: MAX_ATTEMPTS - play.attempts,
            remainingMs: remainingMs(play.shown_at!.getTime(), play.paused_ms, at),
            ambiguous: false,
          },
          play: await this.render(tx, play),
        };
      }
      const questionId = await this.questionAt(tx, play, play.position);
      const q = await this.books.get(tx, questionId);
      const m = q.matcher.match(text);
      const answerId = m.status === 'match' ? m.answerId : null;
      await tx.query(
        `INSERT INTO attempts (play_id, position, question_id, raw, normalized, normalize_version, answer_id, verdict,
                               elapsed_ms, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
          play.id,
          play.position,
          questionId,
          text.slice(0, 200),
          normalized,
          NORMALIZE_VERSION,
          answerId,
          m.status === 'match' ? 'accepted' : m.status === 'ambiguous' ? 'ambiguous' : 'refused',
          elapsed,
          new Date(at),
        ],
      );
      let result: AttemptVerdict;
      if (answerId) {
        const lastSecond = isLastSecond(elapsed);
        await this.close(tx, play, questionId, 'answered', { answerId, elapsed, lastSecond });
        result = {
          verdict: 'accepted',
          label: q.labels.get(answerId)!,
          elapsedMs: elapsed,
          lastSecond,
        };
      } else if (play.attempts + 1 >= MAX_ATTEMPTS) {
        await this.close(tx, play, questionId, 'exhausted');
        result = { verdict: 'closed' };
      } else {
        // Le temps de vérification ne compte pas : le chrono est rendu au joueur tel qu'il était à l'arrivée.
        const pause = Math.max(0, this.now() - at);
        await tx.query(
          `UPDATE plays SET attempts = attempts + 1, last_attempt_at = $2, paused_ms = paused_ms + $3 WHERE id = $1`,
          [play.id, new Date(at), pause],
        );
        play.attempts++;
        play.paused_ms += pause;
        play.last_attempt_at = new Date(at);
        result = {
          verdict: 'refused',
          attemptsLeft: MAX_ATTEMPTS - play.attempts,
          remainingMs: remainingMs(play.shown_at!.getTime(), play.paused_ms, at),
          ambiguous: m.status === 'ambiguous',
        };
      }
      return { result, play: await this.render(tx, play) };
    });
  }

  /** Passer la question en cours (aucune réponse : 0, sans pénalité). */
  async pass(userId: string, playId: string): Promise<PlayView> {
    return this.withPlay(userId, playId, async (tx, play) => {
      if (play.state === 'asking') {
        await this.close(tx, play, await this.questionAt(tx, play, play.position), 'passed');
      }
      return this.render(tx, play);
    });
  }

  /** Affiche la question suivante : son chrono part maintenant. */
  async next(userId: string, playId: string): Promise<PlayView> {
    return this.withPlay(userId, playId, async (tx, play, at) => {
      if (play.state === 'between' && play.event_state === 'pending') {
        // Événement spatial entre deux questions : son propre chrono, court.
        play.state = 'event';
        play.event_state = 'shown';
        play.event_shown_at = new Date(at);
        await tx.query(
          `UPDATE plays SET state = 'event', event_state = 'shown', event_shown_at = $2 WHERE id = $1`,
          [play.id, play.event_shown_at],
        );
      } else if (play.state === 'between') {
        play.position++;
        play.state = 'asking';
        play.shown_at = new Date(at);
        play.paused_ms = 0;
        play.attempts = 0;
        play.last_attempt_at = null;
        await tx.query(
          `UPDATE plays SET position = $2, state = 'asking', shown_at = $3, paused_ms = 0, attempts = 0,
                            last_attempt_at = NULL
           WHERE id = $1`,
          [play.id, play.position, play.shown_at],
        );
      }
      return this.render(tx, play);
    });
  }

  /** Réponse à l'événement spatial en cours : bonus de distance si elle est juste, rien sinon. */
  async answerEvent(userId: string, playId: string, choice: boolean | number): Promise<PlayView> {
    return this.withPlay(userId, playId, async (tx, play) => {
      if (play.state === 'event') {
        const event = await this.eventOf(tx, play.event_question!);
        await this.endEvent(tx, play, choice === event.answer ? 'won' : 'lost');
      }
      return this.render(tx, play);
    });
  }

  /**
   * Journée close : termine les manches abandonnées (questions restantes sans réponse). Appelé avant le recalcul de
   * la nuit, pour que tous les joueurs du jour soient comptés.
   */
  async closeDay(day: string): Promise<number> {
    const { rows } = await this.db.query<{ id: string; user_id: string }>(
      `SELECT id, user_id FROM plays WHERE day = $1 AND state <> 'finished'`,
      [day],
    );
    for (const r of rows) await this.withPlay(r.user_id, r.id, () => Promise.resolve());
    return rows.length;
  }

  // ---------- interne ----------

  private async eventOf(tx: pg.PoolClient, questionId: string): Promise<BankEvent> {
    const { rows } = await tx.query<{ event: BankEvent }>(
      'SELECT event FROM questions WHERE id = $1',
      [questionId],
    );
    return rows[0]!.event;
  }

  private async endEvent(tx: pg.PoolClient, play: PlayRow, result: 'won' | 'lost'): Promise<void> {
    play.state = 'between';
    play.event_state = result;
    await tx.query(`UPDATE plays SET state = 'between', event_state = $2 WHERE id = $1`, [
      play.id,
      result,
    ]);
    play.score = await this.scoring.refreshPlay(tx, play.id);
  }

  /** Charge la manche verrouillée, applique les délais écoulés (temps, fin de journée), puis exécute `fn`. */
  private async withPlay<T>(
    userId: string,
    playId: string,
    fn: (tx: pg.PoolClient, play: PlayRow, at: number) => Promise<T>,
  ): Promise<T> {
    if (!/^[0-9a-f-]{36}$/.test(playId)) throw notFound();
    return inTx(this.db, async (tx) => {
      const { rows } = await tx.query<PlayRow>('SELECT * FROM plays WHERE id = $1 FOR UPDATE', [
        playId,
      ]);
      const play = rows[0];
      if (!play || play.user_id !== userId) throw notFound();
      const at = this.now();
      await this.settle(tx, play, at);
      return fn(tx, play, at);
    });
  }

  private async settle(tx: pg.PoolClient, play: PlayRow, at: number): Promise<void> {
    if (play.state === 'finished') return;
    if (
      play.state === 'asking' &&
      answerElapsedMs(play.shown_at!.getTime(), play.paused_ms, at) === null
    ) {
      await this.close(tx, play, await this.questionAt(tx, play, play.position), 'timeout');
    }
    if (
      play.state === 'event' &&
      at - play.event_shown_at!.getTime() > EVENT_MS + LATENCY_GRACE_MS
    ) {
      await this.endEvent(tx, play, 'lost');
    }
    // (close() a pu terminer la manche : relire l'état.)
    // (Une manche des archives, hors classement, n'a pas d'heure limite.)
    if (
      (play.state as PlayRow['state']) !== 'finished' &&
      play.ranked &&
      at > dayDeadline(play.day)
    ) {
      // Journée terminée : les questions restantes comptent comme sans réponse.
      const { rows } = await tx.query<{ position: number; question_id: string }>(
        `SELECT d.position, d.question_id FROM daily_rounds d
         WHERE d.day = $1 AND d.round = $2
           AND NOT EXISTS (SELECT 1 FROM play_answers a WHERE a.play_id = $3 AND a.position = d.position)
         ORDER BY d.position`,
        [play.day, play.round, play.id],
      );
      for (const r of rows) {
        await tx.query(
          `INSERT INTO play_answers (play_id, position, question_id, outcome, live_day)
           VALUES ($1, $2, $3, 'expired', $4)`,
          [play.id, r.position, r.question_id, play.ranked ? play.day : null],
        );
      }
      await this.finish(tx, play, at);
    }
  }

  private async close(
    tx: pg.PoolClient,
    play: PlayRow,
    questionId: string,
    outcome: Outcome,
    answer: { answerId: string; elapsed: number; lastSecond: boolean } | null = null,
  ): Promise<void> {
    await tx.query(
      `INSERT INTO play_answers (play_id, position, question_id, answer_id, elapsed_ms, last_second, outcome, live_day)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        play.id,
        play.position,
        questionId,
        answer?.answerId ?? null,
        answer?.elapsed ?? null,
        !!answer?.lastSecond,
        outcome,
        play.ranked ? play.day : null,
      ],
    );
    if (answer) {
      const r = await this.scoring.live(tx, play.day, questionId, answer.answerId);
      await tx.query(
        `UPDATE play_answers SET share = $3, tier = $4, points = $5 WHERE play_id = $1 AND position = $2`,
        [
          play.id,
          play.position,
          r.share,
          r.tier,
          Math.round(r.points * (answer.lastSecond ? 1 + LAST_SECOND_BONUS : 1)),
        ],
      );
    }
    play.score = await this.scoring.refreshPlay(tx, play.id);
    if (
      play.position < QUESTIONS_PER_ROUND &&
      play.event_state === 'none' &&
      answer &&
      play.ranked
    ) {
      // Au-delà du cap, l'événement de la question qui vient d'être jouée (s'il y en a un) survient.
      const base = await tx.query<{ base: number; has_event: boolean }>(
        `SELECT coalesce(sum(points), 0)::int AS base,
                (SELECT event IS NOT NULL FROM questions WHERE id = $2) AS has_event
         FROM play_answers WHERE play_id = $1`,
        [play.id, questionId],
      );
      if (base.rows[0]!.has_event && base.rows[0]!.base >= EVENT_CAP) {
        play.event_state = 'pending';
        play.event_question = questionId;
        await tx.query(
          `UPDATE plays SET event_state = 'pending', event_question = $2 WHERE id = $1`,
          [play.id, questionId],
        );
      }
    }
    if (play.position >= QUESTIONS_PER_ROUND) {
      await this.finish(tx, play, this.now());
    } else {
      play.state = 'between';
      await tx.query(`UPDATE plays SET state = 'between' WHERE id = $1`, [play.id]);
    }
  }

  private async finish(tx: pg.PoolClient, play: PlayRow, at: number): Promise<void> {
    play.state = 'finished';
    play.score = await this.scoring.refreshPlay(tx, play.id);
    await tx.query(`UPDATE plays SET state = 'finished', finished_at = $2 WHERE id = $1`, [
      play.id,
      new Date(at),
    ]);
  }

  private async questionAt(tx: pg.PoolClient, play: PlayRow, position: number): Promise<string> {
    const { rows } = await tx.query<{ question_id: string }>(
      'SELECT question_id FROM daily_rounds WHERE day = $1 AND round = $2 AND position = $3',
      [play.day, play.round, position],
    );
    return rows[0]!.question_id;
  }

  private async render(tx: pg.PoolClient, play: PlayRow): Promise<PlayView> {
    const done = await tx.query<{
      position: number;
      prompt: string;
      label: string | null;
      elapsed_ms: number | null;
      last_second: boolean;
      anecdote: string;
      source_title: string;
      source_url: string;
      refused: string | null;
      contest: string | null;
      tier: Tier | null;
      points: number;
    }>(
      `SELECT a.position, q.prompt, coalesce(qa.label, md.label) AS label, a.elapsed_ms, a.last_second, q.anecdote,
              a.tier, a.points,
              q.source_title, q.source_url, c.status AS contest,
              CASE WHEN a.answer_id IS NULL THEN (
                SELECT t.raw FROM attempts t
                WHERE t.play_id = a.play_id AND t.position = a.position AND t.answer_id IS NULL
                ORDER BY t.id DESC LIMIT 1) END AS refused
       FROM play_answers a
       JOIN questions q ON q.id = a.question_id
       LEFT JOIN question_answers qa ON qa.question_id = a.question_id AND qa.id = a.answer_id
       LEFT JOIN moderation_decisions md
         ON md.question_id = a.question_id AND md.answer_id = a.answer_id AND md.decision = 'accept'
            AND a.answer_id LIKE 'mod-%'
       LEFT JOIN contests c ON c.play_id = a.play_id AND c.position = a.position
       WHERE a.play_id = $1 ORDER BY a.position`,
      [play.id],
    );
    let event: EventView | null = null;
    if (play.state === 'event') {
      const e = await this.eventOf(tx, play.event_question!);
      event = {
        name: EVENT_NAMES[seedOf(`${play.id}:event`) % EVENT_NAMES.length]!,
        prompt: e.prompt,
        choices: e.kind === 'choice' ? e.choices : null,
        remainingMs: Math.max(0, EVENT_MS - (this.now() - play.event_shown_at!.getTime())),
      };
    }
    let current: PlayView['current'] = null;
    if (play.state === 'asking') {
      const id = await this.questionAt(tx, play, play.position);
      const { rows } = await tx.query<{ prompt: string; theme: string }>(
        'SELECT prompt, theme FROM questions WHERE id = $1',
        [id],
      );
      current = {
        position: play.position,
        questionId: id,
        prompt: rows[0]!.prompt,
        theme: rows[0]!.theme,
        remainingMs: remainingMs(play.shown_at!.getTime(), play.paused_ms, this.now()),
        attemptsLeft: MAX_ATTEMPTS - play.attempts,
      };
    }
    return {
      playId: play.id,
      day: play.day,
      round: play.round,
      ranked: play.ranked,
      done: done.rows.map((r): QuestionOutcome => ({
        position: r.position,
        prompt: r.prompt,
        label: r.label,
        elapsedMs: r.elapsed_ms,
        lastSecond: r.last_second,
        anecdote: r.anecdote,
        source: { title: r.source_title, url: r.source_url },
        refused: r.refused,
        contest:
          (r.contest as QuestionOutcome['contest'] | null) ?? (r.refused ? 'available' : 'none'),
        tier: r.label ? r.tier : null,
        points: r.label ? r.points : 0,
      })),
      current,
      event,
      eventResult:
        play.event_state === 'won' || play.event_state === 'lost' ? play.event_state : null,
      finished: play.state === 'finished',
      score: play.score,
      final: play.final,
    };
  }

  /**
   * « Je conteste » : la dernière réponse refusée d'une question restée sans réponse part en tête de la file de
   * modération. Une seule contestation par question d'une manche.
   */
  async contest(userId: string, playId: string, position: number): Promise<PlayView> {
    return this.withPlay(userId, playId, async (tx, play) => {
      const { rows } = await tx.query<{ question_id: string; raw: string; normalized: string }>(
        `SELECT t.question_id, t.raw, t.normalized FROM play_answers a
         JOIN attempts t ON t.play_id = a.play_id AND t.position = a.position AND t.answer_id IS NULL
         WHERE a.play_id = $1 AND a.position = $2 AND a.answer_id IS NULL
         ORDER BY t.id DESC LIMIT 1`,
        [play.id, position],
      );
      const last = rows[0];
      if (!last)
        throw new AppError(409, 'rien à contester sur cette question', 'nothing_to_contest');
      const today = await tx.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM contests WHERE user_id = $1 AND created_at > now() - interval '1 day'`,
        [userId],
      );
      if (today.rows[0]!.n >= MAX_CONTESTS_PER_DAY) {
        throw new AppError(
          429,
          'tu as déjà beaucoup contesté aujourd’hui : reviens demain',
          'too_many_contests',
        );
      }
      await tx.query(
        `INSERT INTO contests (play_id, position, user_id, question_id, key, raw)
         VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING`,
        [play.id, position, userId, last.question_id, compactKey(last.normalized), last.raw],
      );
      return this.render(tx, play);
    });
  }

  // ---------- comptes et RGPD ----------

  /** Fusion d'un compte d'appareil dans un profil : ses manches suivent ; en double, celle du profil reste classée. */
  async merge(tx: pg.PoolClient, from: string, into: string): Promise<void> {
    await tx.query(
      `UPDATE plays f SET ranked = false
       WHERE f.user_id = $1 AND f.ranked AND EXISTS (
         SELECT 1 FROM plays t WHERE t.user_id = $2 AND t.ranked AND t.day = f.day AND t.round = f.round)`,
      [from, into],
    );
    // Manches déclassées : leurs réponses ne comptent plus dans la rareté du jour.
    await tx.query(
      `UPDATE play_answers a SET live_day = NULL FROM plays p
       WHERE p.id = a.play_id AND p.user_id = $1 AND NOT p.ranked AND a.live_day IS NOT NULL`,
      [from],
    );
    await tx.query('UPDATE plays SET user_id = $2 WHERE user_id = $1', [from, into]);
  }

  async export(db: Db, userId: string): Promise<Record<string, unknown>> {
    const plays = await db.query(
      `SELECT p.day, p.round, p.ranked, p.state, p.started_at, p.finished_at,
              coalesce((SELECT json_agg(json_build_object('position', a.position, 'question', a.question_id,
                        'answer', a.answer_id, 'elapsedMs', a.elapsed_ms, 'outcome', a.outcome) ORDER BY a.position)
                        FROM play_answers a WHERE a.play_id = p.id), '[]') AS answers,
              coalesce((SELECT json_agg(json_build_object('position', t.position, 'text', t.raw,
                        'verdict', t.verdict, 'at', t.created_at) ORDER BY t.id)
                        FROM attempts t WHERE t.play_id = p.id), '[]') AS attempts
       FROM plays p WHERE p.user_id = $1 ORDER BY p.day, p.round, p.started_at`,
      [userId],
    );
    const contests = await db.query(
      `SELECT question_id AS question, raw AS text, status, created_at FROM contests
       WHERE user_id = $1 ORDER BY created_at`,
      [userId],
    );
    return { plays: plays.rows, contests: contests.rows };
  }
}

/** Les textes saisis (essais) ne sont gardés que le temps de la modération et des statistiques. */
export const ATTEMPT_RETENTION_DAYS = 120;

/** Contestations : effacées une fois relues et anciennes (confidentialité : 90 jours). */
export const CONTEST_RETENTION_DAYS = 90;

export async function purgeAttempts(db: Db): Promise<number> {
  const attempts = await db.query(
    `DELETE FROM attempts WHERE created_at < now() - make_interval(days => $1)`,
    [ATTEMPT_RETENTION_DAYS],
  );
  const contests = await db.query(
    `DELETE FROM contests WHERE created_at < now() - make_interval(days => $1)`,
    [CONTEST_RETENTION_DAYS],
  );
  return (attempts.rowCount ?? 0) + (contests.rowCount ?? 0);
}
