import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type pg from 'pg';
import type { FastifyInstance } from 'fastify';
import {
  EVENT_BONUS,
  EVENT_MS,
  QUESTIONS_PER_ROUND,
  parisMidnight,
  type AttemptResponse,
  type DayView,
  type PlayView,
} from '@stellar/shared';
import { buildApp } from './app';
import { fixtureBatch } from './bank/fixture';
import { importBank } from './bank/importer';
import { createServices, type Services } from './services';
import { TestClient, fakeProfiles, glscSid } from './test-http';
import { TEST_DB, freshDb, testEnv } from './test-helpers';

const PIDS = ['aaaaaaaaaaaaaaa1', 'aaaaaaaaaaaaaaa2'];
const DAY = '2027-05-04';

describe.skipIf(!TEST_DB)('rareté, score, événements et recalcul de la nuit', () => {
  let pool: pg.Pool;
  let app: FastifyInstance;
  let services: Services;
  let resultsFile: string;
  let t = parisMidnight(DAY) + 9 * 3_600_000;
  let n = 0;
  const client = () => new TestClient(app, `198.51.100.${(n++ % 250) + 1}`);
  const tick = (ms = 1_000) => (t += ms);

  /** Joue une manche entière : `pick(position)` donne la réponse (null : passer). */
  async function playRound(
    c: TestClient,
    pick: (position: number) => string | null,
    onEvent?: (v: PlayView) => Promise<PlayView>,
  ): Promise<PlayView> {
    const start = await c.post('/api/play', { round: 1 });
    expect(start.statusCode, start.body).toBeLessThan(300);
    let v = start.json<PlayView>();
    for (let pos = 1; pos <= QUESTIONS_PER_ROUND; pos++) {
      tick();
      const text = pick(pos);
      if (text) {
        const res = await c.post(`/api/play/${v.playId}/answer`, { text });
        expect(res.statusCode, res.body).toBe(200);
        const r = res.json<AttemptResponse>();
        expect(r.result.verdict).toBe('accepted');
        v = r.play;
      } else {
        v = (await c.post(`/api/play/${v.playId}/pass`)).json<PlayView>();
      }
      if (pos < QUESTIONS_PER_ROUND) {
        tick();
        v = (await c.post(`/api/play/${v.playId}/next`)).json<PlayView>();
        if (v.event) {
          v = onEvent ? await onEvent(v) : v;
          if (v.event) {
            // Pas de réponse : l'événement est perdu une fois son temps écoulé.
            tick(EVENT_MS + 1_000);
            v = (await c.get(`/api/play/${v.playId}`)).json<PlayView>();
            expect(v.eventResult).toBe('lost');
          }
          v = (await c.post(`/api/play/${v.playId}/next`)).json<PlayView>();
        }
        expect(v.current?.position).toBe(pos + 1);
      }
    }
    expect(v.finished).toBe(true);
    return v;
  }

  beforeAll(async () => {
    pool = await freshDb();
    resultsFile = join(await mkdtemp(join(tmpdir(), 'resultats-')), 'results.jsonl');
    const env = testEnv({ PROFILES_URL: 'http://profiles:3301', RESULTS_FILE: resultsFile });
    services = createServices(env, pool, { now: () => t });
    app = await buildApp(env, {
      db: pool,
      services,
      fetchImpl: fakeProfiles({ [PIDS[0]!]: 'Astra', [PIDS[1]!]: 'Orion' }),
    });
    await importBank(pool, [fixtureBatch(60)], { autoApproveTest: true });
  });
  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  let hunterPlay = '';
  let commonPlay = '';

  it('en journée : rareté estimée, points et score de la manche', async () => {
    const c = client();
    c.cookies.set('glsc_sid', glscSid(PIDS[0]!));
    await c.get('/api/me');
    let events = 0;
    const v = await playRound(
      c,
      () => 'Hubble',
      async (ev) => {
        events++;
        expect(ev.current).toBeNull();
        expect(ev.event!.remainingMs).toBe(EVENT_MS);
        // Jamais la bonne réponse dans ce que voit le joueur.
        expect(JSON.stringify(ev.event)).not.toMatch(/"answer"/);
        const choice = ev.event!.choices ? 0 : true;
        const after = (await c.post(`/api/play/${ev.playId}/event`, { choice })).json<PlayView>();
        expect(after.eventResult).toBe('won');
        expect(after.event).toBeNull();
        return after;
      },
    );
    hunterPlay = v.playId;
    // Un seul événement par manche, après avoir passé le cap.
    expect(events).toBe(1);
    // Premier joueur : seule l'estimation de départ compte (Hubble ≈ 0,94 % → Supernova).
    expect(v.done.every((d) => d.tier === 'supernova')).toBe(true);
    expect(v.done[0]!.points).toBe(507);
    // 7 rares d'affilée : série +25 %, sans-faute +5 %, chasseur +10 %, et l'événement.
    expect(v.score).toBe(Math.round(7 * 507 * 1.4) + EVENT_BONUS);
    expect(v.final).toBe(false);
    const day = (await c.get('/api/day')).json<DayView>();
    expect(day.rounds[0]).toMatchObject({ status: 'finished', score: v.score });
  });

  it('un événement raté ne rapporte rien ; une question passée vaut zéro', async () => {
    const c = client();
    c.cookies.set('glsc_sid', glscSid(PIDS[1]!));
    await c.get('/api/me');
    const v = await playRound(c, (pos) => (pos === 7 ? null : 'Astronaute'));
    commonPlay = v.playId;
    expect(v.done[6]).toMatchObject({ label: null, tier: null, points: 0 });
    expect(v.eventResult).toBe('lost');
    expect(v.score).toBe(v.done.reduce((s, d) => s + d.points, 0));
  });

  it('beaucoup de joueurs donnent la même réponse : elle devient courante', async () => {
    for (let i = 0; i < 24; i++) {
      const c = client();
      await c.device();
      const v = await playRound(c, () => 'Hubble');
      if (i === 23) {
        // 25 joueurs sur 26 ont dit Hubble : l'estimation l'a vue devenir banale.
        expect(v.done[0]!.tier).toBe('satellite');
      }
    }
    // Les manches déjà finies gardent leur estimation jusqu'au recalcul.
    const { rows } = await pool.query<{ score: number; final: boolean }>(
      'SELECT score, final FROM plays WHERE id = $1',
      [hunterPlay],
    );
    expect(rows[0]!.final).toBe(false);
  });

  it('appareil fusionné dans un profil qui a déjà joué : ses réponses sortent de la rareté du jour', async () => {
    const c = client();
    await c.device();
    const v = await playRound(c, () => 'Hubble');
    const live = async () =>
      (
        await pool.query<{ n: number }>(
          'SELECT count(*)::int AS n FROM play_answers WHERE play_id = $1 AND live_day IS NOT NULL',
          [v.playId],
        )
      ).rows[0]!.n;
    expect(await live()).toBe(QUESTIONS_PER_ROUND);
    // Le profil a déjà sa manche 1 classée : celle de l'appareil est déclassée à la fusion.
    c.cookies.set('glsc_sid', glscSid(PIDS[0]!));
    await c.get('/api/me');
    const { rows } = await pool.query<{ ranked: boolean }>(
      'SELECT ranked FROM plays WHERE id = $1',
      [v.playId],
    );
    expect(rows[0]!.ranked).toBe(false);
    expect(await live()).toBe(0);
  });

  it('pas de recalcul tant que la journée n’est pas close', async () => {
    t = parisMidnight(DAY) + 23 * 3_600_000;
    expect(await services.scoring.tick(services.plays)).not.toContain(DAY);
    await expect(services.scoring.recomputeDay(DAY, services.plays)).rejects.toThrow(
      /pas encore close/,
    );
  });

  it('recalcul de la nuit : scores définitifs, classement, résultats une seule fois', async () => {
    // Une manche abandonnée en route : comptée sans réponse après la fin de la journée.
    t = parisMidnight(DAY) + 23.5 * 3_600_000;
    const quitter = client();
    await quitter.device();
    const p = (await quitter.post('/api/play', { round: 1 })).json<PlayView>();
    tick();
    await quitter.post(`/api/play/${p.playId}/answer`, { text: 'Sonde' });

    // Minuit + délai de grâce passés.
    t = parisMidnight(DAY) + 24 * 3_600_000 + 4 * 60_000;
    expect(await services.scoring.tick(services.plays)).toEqual([DAY]);
    const ab = await pool.query<{ state: string; final: boolean }>(
      'SELECT state, final FROM plays WHERE id = $1',
      [p.playId],
    );
    expect(ab.rows[0]).toEqual({ state: 'finished', final: true });

    // Hubble, donné par presque tout le monde, ne vaut plus grand-chose ; Sonde (une seule fois) reste rare.
    const hunter = (
      await pool.query<{ score: number; final: boolean }>(
        'SELECT score, final FROM plays WHERE id = $1',
        [hunterPlay],
      )
    ).rows[0]!;
    expect(hunter.final).toBe(true);
    expect(hunter.score).toBeLessThan(Math.round(7 * 507 * 1.4));
    const tiers = await pool.query<{ tier: string }>(
      `SELECT tier FROM play_answers WHERE play_id = $1 ORDER BY position`,
      [p.playId],
    );
    expect(tiers.rows[0]!.tier).toBe('supernova');

    const standings = await pool.query<{ user_id: string; rank: number; score: number }>(
      'SELECT user_id, rank, score FROM day_results WHERE day = $1 ORDER BY rank, user_id',
      [DAY],
    );
    expect(standings.rows).toHaveLength(27);
    expect(standings.rows[0]!.rank).toBe(1);

    // Idempotent : mêmes scores et rangs, aucun résultat en double.
    const before = await pool.query(
      'SELECT play_id, position, share, tier, points FROM play_answers ORDER BY 1, 2',
    );
    const outbox = await pool.query('SELECT count(*)::int AS n FROM results_outbox');
    expect(outbox.rows[0]).toEqual({ n: 2 });
    await services.scoring.recomputeDay(DAY, services.plays);
    expect(
      (
        await pool.query(
          'SELECT play_id, position, share, tier, points FROM play_answers ORDER BY 1, 2',
        )
      ).rows,
    ).toEqual(before.rows);
    expect(
      (
        await pool.query(
          'SELECT user_id, rank, score FROM day_results WHERE day = $1 ORDER BY rank, user_id',
          [DAY],
        )
      ).rows,
    ).toEqual(standings.rows);
    expect((await pool.query('SELECT count(*)::int AS n FROM results_outbox')).rows[0]).toEqual({
      n: 2,
    });
    expect(await services.scoring.tick(services.plays)).toEqual([]);

    // results.jsonl : les deux profils, jamais les comptes d'appareil.
    expect(await services.results.flush()).toBe(2);
    const lines = (await readFile(resultsFile, 'utf8'))
      .trim()
      .split('\n')
      .map(
        (l) =>
          JSON.parse(l) as {
            game: string;
            mode: string;
            players: { pid: string; rank: number; score: number; bot: boolean }[];
          },
      );
    expect(lines.map((l) => l.players[0]!.pid).sort()).toEqual([...PIDS].sort());
    expect(
      lines.every((l) => l.game === 'stellar' && l.mode === 'daily' && l.players[0]!.bot === false),
    ).toBe(true);
    const view = await services.plays.view(
      standings.rows.find(() => true)!.user_id,
      (
        await pool.query<{ play_id: string }>(
          'SELECT play_id FROM day_results WHERE day = $1 AND rank = 1 LIMIT 1',
          [DAY],
        )
      ).rows[0]!.play_id,
    );
    expect(view.final).toBe(true);
  });

  it('la modération corrige après coup : la journée est recalculée', async () => {
    // Le lendemain, le joueur « courant » avait aussi tapé une réponse inconnue sur sa dernière question ? Non : il
    // l'avait passée. On simule une réponse refusée hier, acceptée aujourd'hui par l'admin.
    t = parisMidnight(DAY) + 24 * 3_600_000 + 2 * 3_600_000;
    const { rows } = await pool.query<{ question_id: string }>(
      'SELECT question_id FROM play_answers WHERE play_id = $1 AND position = 7',
      [commonPlay],
    );
    await pool.query(
      `INSERT INTO attempts (play_id, position, question_id, raw, normalized, normalize_version, verdict, elapsed_ms)
       VALUES ($1, 7, $2, 'Spoutnik', 'spoutnik', 1, 'refused', 4000)`,
      [commonPlay, rows[0]!.question_id],
    );
    const before = (
      await pool.query<{ score: number }>('SELECT score FROM plays WHERE id = $1', [commonPlay])
    ).rows[0]!.score;
    const res = await services.moderation.decide({
      questionId: rows[0]!.question_id,
      key: 'spoutnik',
      decision: 'accept',
      answerId: null,
      label: 'Spoutnik',
    });
    expect(res.credited).toBe(1);
    expect(
      (await pool.query('SELECT dirty FROM day_scores WHERE day = $1', [DAY])).rows[0],
    ).toEqual({ dirty: true });
    expect(await services.scoring.tick(services.plays)).toEqual([DAY]);
    const after = (
      await pool.query<{ score: number }>('SELECT score FROM plays WHERE id = $1', [commonPlay])
    ).rows[0]!.score;
    expect(after).toBeGreaterThan(before);
    // Réponse ajoutée par la modération, donnée par un seul joueur sur 27 : le palier caché.
    const tier = await pool.query(
      'SELECT tier FROM play_answers WHERE play_id = $1 AND position = 7',
      [commonPlay],
    );
    expect(tier.rows[0]).toEqual({ tier: 'wow' });
    // Déjà envoyé : pas de deuxième ligne dans results.jsonl pour ce jour.
    expect((await pool.query('SELECT count(*)::int AS n FROM results_outbox')).rows[0]).toEqual({
      n: 2,
    });
  });
});
