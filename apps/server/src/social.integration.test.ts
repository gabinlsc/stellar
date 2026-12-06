import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type pg from 'pg';
import type { FastifyInstance } from 'fastify';
import {
  CHEST_PRICE,
  LEADERBOARD_SIZE,
  QUESTIONS_PER_ROUND,
  SKINS,
  roundCredits,
  parisMidnight,
  type AttemptResponse,
  type ChestResult,
  type LeaderboardView,
  type LeagueView,
  type PlayView,
  type ProgressView,
  type SeasonView,
} from '@stellar/shared';
import { buildApp } from './app';
import { fixtureBatch } from './bank/fixture';
import { importBank } from './bank/importer';
import { createServices } from './services';
import { periodOf } from './social/boards';
import { TestClient, fakeProfiles, glscSid } from './test-http';
import { TEST_DB, freshDb, testEnv } from './test-helpers';

const A = 'bbbbbbbbbbbbbbb1';
const B = 'bbbbbbbbbbbbbbb2';
const C = 'bbbbbbbbbbbbbbb3';
const DAY = '2027-06-09'; // un mercredi

describe.skipIf(!TEST_DB)('progression, classements et ligues', () => {
  let pool: pg.Pool;
  let app: FastifyInstance;
  let t = parisMidnight(DAY) + 10 * 3_600_000;
  let n = 0;
  const client = () => new TestClient(app, `192.0.2.${(n++ % 250) + 1}`);
  const profile = async (pid: string) => {
    const c = client();
    c.cookies.set('glsc_sid', glscSid(pid));
    await c.get('/api/me');
    return c;
  };

  async function playRound(c: TestClient, round: number, text: string): Promise<PlayView> {
    const start = await c.post('/api/play', { round });
    expect(start.statusCode, start.body).toBeLessThan(300);
    let v = start.json<PlayView>();
    for (let pos = 1; pos <= QUESTIONS_PER_ROUND; pos++) {
      t += 1_000;
      v = (await c.post(`/api/play/${v.playId}/answer`, { text })).json<AttemptResponse>().play;
      if (pos < QUESTIONS_PER_ROUND) {
        v = (await c.post(`/api/play/${v.playId}/next`)).json<PlayView>();
        if (v.event) {
          v = (
            await c.post(`/api/play/${v.playId}/event`, { choice: v.event.choices ? 0 : true })
          ).json<PlayView>();
          v = (await c.post(`/api/play/${v.playId}/next`)).json<PlayView>();
        }
      }
    }
    expect(v.finished).toBe(true);
    return v;
  }

  beforeAll(async () => {
    pool = await freshDb();
    const env = testEnv({ PROFILES_URL: 'http://profiles:3301' });
    const services = createServices(env, pool, { now: () => t, random: () => 0 });
    app = await buildApp(env, {
      db: pool,
      services,
      fetchImpl: fakeProfiles({ [A]: 'Altair', [B]: 'Bellatrix', [C]: 'Capella' }),
    });
    await importBank(pool, [fixtureBatch(80)], { autoApproveTest: true });
  });
  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it('périodes : jour, semaine du lundi au dimanche, mois', () => {
    expect(periodOf('day', DAY)).toEqual({ from: DAY, to: DAY });
    expect(periodOf('week', DAY)).toEqual({ from: '2027-06-07', to: '2027-06-13' });
    expect(periodOf('month', DAY)).toEqual({ from: '2027-06-01', to: '2027-06-30' });
    expect(periodOf('month', '2027-12-15')).toEqual({ from: '2027-12-01', to: '2027-12-31' });
    expect(periodOf('month', '2028-02-10')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
  });

  let creditsAfterRound = 0;

  it('progression : crédits, succès, fiches et quêtes, une seule fois', async () => {
    const c = await profile(A);
    const empty = (await c.get('/api/progress')).json<ProgressView>();
    expect(empty).toMatchObject({ credits: 0, skin: 'classique', skins: ['classique'], news: [] });
    expect(empty.quests).toHaveLength(3);
    expect(empty.cards.every((x) => x.fact === null && x.unlockedAt === null)).toBe(true);
    expect(empty.cards.find((x) => x.id === 'wow')!.name).toBe('???');

    const v = await playRound(c, 1, 'Hubble');
    // Deux onglets qui synchronisent en même temps : pas de gain en double.
    const [p1, p2] = await Promise.all([c.get('/api/progress'), c.get('/api/progress')]);
    const both = [p1.json<ProgressView>(), p2.json<ProgressView>()];
    const p = both[0]!.news.length ? both[0]! : both[1]!;
    expect(both[0]!.credits).toBe(both[1]!.credits);
    expect(p.news.map((x) => x.kind)).toContain('achievement');
    expect(p.achievements.find((a) => a.id === 'decollage')!.earnedAt).not.toBeNull();
    expect(p.cards.find((x) => x.id === 'soleil')!.fact).toMatch(/99,8 %/);
    const achievements = p.achievements.filter((a) => a.earnedAt).reduce((s, a) => s + a.reward, 0);
    const quests = p.quests.filter((q) => q.done).reduce((s, q) => s + q.reward, 0);
    expect(p.credits).toBe(roundCredits(v.score) + achievements + quests);
    creditsAfterRound = p.credits;

    const again = (await c.get('/api/progress')).json<ProgressView>();
    expect(again).toMatchObject({ credits: creditsAfterRound, news: [] });
    const ledger = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM credit_ledger l JOIN users u ON u.id = l.user_id WHERE u.glsc_pid = $1
       AND l.reason = 'round'`,
      [A],
    );
    expect(ledger.rows[0]).toEqual({ n: 1 });
  });

  it('hangar : achat, coffre, équipement ; jamais sous zéro crédit', async () => {
    const c = await profile(A);
    const legend = SKINS.find((s) => s.rarity === 'legendaire')!;
    expect((await c.post('/api/progress/buy', { skin: legend.id })).json()).toMatchObject({
      code: 'not_enough_credits',
    });
    expect((await c.post('/api/progress/skin', { skin: legend.id })).statusCode).toBe(403);
    expect((await c.post('/api/progress/buy', { skin: 'inconnue' })).statusCode).toBe(404);
    expect((await c.post('/api/progress/buy', { skin: 'classique' })).json()).toMatchObject({
      code: 'owned',
    });

    await pool.query(`UPDATE users SET credits = $2 WHERE glsc_pid = $1`, [A, CHEST_PRICE + 5]);
    const chest = await c.post('/api/progress/chest');
    expect(chest.statusCode, chest.body).toBe(200);
    const got = chest.json<ChestResult>();
    expect(got.credits).toBe(5);
    expect(got.skin).not.toBe('classique');
    expect((await c.post('/api/progress/chest')).json()).toMatchObject({
      code: 'not_enough_credits',
    });
    const eq = (await c.post('/api/progress/skin', { skin: got.skin })).json<ProgressView>();
    expect(eq.skin).toBe(got.skin);
    expect(eq.skins).toEqual(['classique', got.skin]);
    const { rows } = await pool.query<{ credits: number }>(
      'SELECT credits FROM users WHERE glsc_pid = $1',
      [A],
    );
    expect(rows[0]!.credits).toBe(5);
    expect((await c.get('/api/me')).json()).toMatchObject({ ship: { credits: 5, skin: got.skin } });
  });

  it('classement du jour : profils seulement, estimation, puis le rang de chacun', async () => {
    const b = await profile(B);
    await playRound(b, 1, 'Astronaute');
    const d = client();
    await d.device();
    await playRound(d, 1, 'Sonde');

    const anon = (await client().get('/api/leaderboard?period=day')).json<LeaderboardView>();
    expect(anon).toMatchObject({
      period: 'day',
      from: DAY,
      to: DAY,
      final: false,
      players: 2,
      me: null,
    });
    expect(anon.top.map((r) => r.name)).toEqual(['Altair', 'Bellatrix']);
    expect(anon.top.map((r) => r.rank)).toEqual([1, 2]);

    const mine = (await b.get('/api/leaderboard')).json<LeaderboardView>();
    expect(mine.me).toMatchObject({ name: 'Bellatrix', rank: 2, me: true, days: 1 });
    expect((await b.get('/api/leaderboard?period=year')).statusCode).toBe(400);
  });

  it('au-delà du top 50 : le joueur voit quand même son rang', async () => {
    // 55 profils fictifs, tous devant Capella.
    const { rows } = await pool.query<{ id: string }>(
      `INSERT INTO users (kind, display_name, glsc_pid)
       SELECT 'profile', 'Fictif ' || g, lpad(to_hex(g), 16, 'c') FROM generate_series(1, 55) g RETURNING id`,
    );
    for (const r of rows) {
      await pool.query(
        `INSERT INTO plays (user_id, day, round, ranked, state, score) VALUES ($1, $2, 1, true, 'finished', 50000)`,
        [r.id, DAY],
      );
    }
    const c = await profile(C);
    await playRound(c, 1, 'Astronaute');
    const view = (await c.get('/api/leaderboard')).json<LeaderboardView>();
    expect(view.players).toBe(58);
    // 55 ex aequo au rang 1 : le top montre les ex aequo du dernier rang plutôt que d'en couper la moitié.
    expect(view.top.every((r) => r.rank <= LEADERBOARD_SIZE)).toBe(true);
    expect(view.me).toMatchObject({ name: 'Capella', me: true });
    expect(view.me!.rank).toBeGreaterThan(LEADERBOARD_SIZE);
    await pool.query(`DELETE FROM users WHERE display_name LIKE 'Fictif %'`);
  });

  it('semaine et mois : somme des meilleures manches de chaque jour', async () => {
    const a = await profile(A);
    const day1 = (await a.get('/api/leaderboard')).json<LeaderboardView>().me!.score;
    t = parisMidnight('2027-06-10') + 9 * 3_600_000;
    await playRound(a, 1, 'Hubble');
    const day2 = (await a.get('/api/leaderboard')).json<LeaderboardView>().me!.score;
    const week = (await a.get('/api/leaderboard?period=week')).json<LeaderboardView>();
    expect(week.me).toMatchObject({ score: day1 + day2, days: 2 });
    const month = (await a.get('/api/leaderboard?period=month')).json<LeaderboardView>();
    expect(month.me!.score).toBe(day1 + day2);
    // Un jour passé se consulte ; un jour futur est ramené à aujourd'hui.
    const past = (await a.get(`/api/leaderboard?day=${DAY}`)).json<LeaderboardView>();
    expect(past).toMatchObject({ from: DAY, to: DAY });
    expect((await a.get('/api/leaderboard?day=2099-01-01')).json<LeaderboardView>().from).toBe(
      '2027-06-10',
    );
  });

  it('ligues privées : code de 6 caractères, classement propre, départ du créateur', async () => {
    const d = client();
    await d.device();
    expect((await d.post('/api/leagues', { name: 'Les appareils' })).json()).toMatchObject({
      code: 'profile_required',
    });
    const a = await profile(A);
    expect((await a.post('/api/leagues', { name: 'ab' })).statusCode).toBe(400);
    const created = await a.post('/api/leagues', { name: '  Les   Astronomes ' });
    expect(created.statusCode).toBe(201);
    const league = created.json<LeagueView>();
    expect(league).toMatchObject({ name: 'Les Astronomes', members: 1, owner: true });
    expect(league.code).toMatch(/^[A-Z2-9]{6}$/);

    const b = await profile(B);
    expect((await b.post('/api/leagues/join', { code: 'ZZZZZZ' })).statusCode).toBe(404);
    const joined = (
      await b.post('/api/leagues/join', { code: league.code.toLowerCase() })
    ).json<LeagueView>();
    expect(joined).toMatchObject({ members: 2, owner: false });
    // Rejoindre deux fois ne change rien.
    expect(
      (await b.post('/api/leagues/join', { code: league.code })).json<LeagueView>().members,
    ).toBe(2);

    const board = (
      await b.get(`/api/leaderboard?period=week&league=${league.code}`)
    ).json<LeaderboardView>();
    expect(board.league).toEqual({ code: league.code, name: 'Les Astronomes' });
    expect(board.top.map((r) => r.name).sort()).toEqual(['Altair', 'Bellatrix']);
    const c = await profile(C);
    expect((await c.get(`/api/leaderboard?league=${league.code}`)).statusCode).toBe(404);

    // Le créateur s'en va : la ligue passe à Bellatrix ; puis Bellatrix part : elle disparaît.
    expect((await a.del(`/api/leagues/${league.code}`)).statusCode).toBe(204);
    expect((await b.get('/api/leagues')).json<LeagueView[]>()).toEqual([
      { code: league.code, name: 'Les Astronomes', members: 1, owner: true },
    ]);
    await b.del(`/api/leagues/${league.code}`);
    expect(
      (await pool.query('SELECT 1 FROM leagues WHERE code = $1', [league.code])).rowCount,
    ).toBe(0);

    // Au plus 10 ligues par joueur.
    for (let i = 0; i < 10; i++) {
      expect((await c.post('/api/leagues', { name: `Ligue ${i}` })).statusCode).toBe(201);
    }
    expect((await c.post('/api/leagues', { name: 'Une de trop' })).json()).toMatchObject({
      code: 'too_many_leagues',
    });
  });

  it('suppression du compte : ses ligues passent à un autre membre', async () => {
    const c = await profile(C);
    const mine = (await c.get('/api/leagues')).json<LeagueView[]>();
    const b = await profile(B);
    await b.post('/api/leagues/join', { code: mine[0]!.code });
    expect((await c.del('/api/me', { confirm: 'Capella' })).statusCode).toBeLessThan(300);
    const left = (await b.get('/api/leagues')).json<LeagueView[]>();
    expect(left).toEqual([{ code: mine[0]!.code, name: mine[0]!.name, members: 1, owner: true }]);
    // Les 9 autres, sans autre membre, ont disparu avec le compte.
    expect((await pool.query('SELECT count(*)::int AS n FROM leagues')).rows[0]).toEqual({ n: 1 });
  });

  it('saisons : podium des mois passés', async () => {
    t = parisMidnight('2027-07-02') + 9 * 3_600_000;
    const seasons = (await client().get('/api/seasons')).json<SeasonView[]>();
    expect(seasons[0]!.month).toBe('2027-06');
    expect(seasons[0]!.podium.map((p) => p.name)).toEqual(['Altair', 'Bellatrix']);
    expect(seasons[0]!.podium[0]!.rank).toBe(1);
  });

  it('export : progression et ligues', async () => {
    const a = await profile(A);
    const exp = (await a.get('/api/me/export')).json<{
      progress: { credits: number };
      leagues: unknown[];
    }>();
    expect(exp.progress.credits).toBeGreaterThanOrEqual(0);
    expect(Array.isArray(exp.leagues)).toBe(true);
  });
});
