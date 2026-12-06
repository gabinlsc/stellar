import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type pg from 'pg';
import type { FastifyInstance } from 'fastify';
import {
  MAX_ATTEMPTS,
  QUESTION_MS,
  parisMidnight,
  type AttemptResponse,
  type DayView,
  type PlayView,
} from '@stellar/shared';
import { buildApp } from './app';
import { FIXTURE_ANSWERS, fixtureBatch, fixtureQuestion, writeFixtureBank } from './bank/fixture';
import { importBank, readBank } from './bank/importer';
import { createServices } from './services';
import { TestClient, fakeProfiles, glscSid } from './test-http';
import { TEST_DB, freshDb, testEnv } from './test-helpers';

const PID = 'abcdefabcdef0123';

describe.skipIf(!TEST_DB)('manche jouable : banque, partie du jour, chrono serveur', () => {
  let pool: pg.Pool;
  let app: FastifyInstance;
  let t = parisMidnight('2027-03-10') + 10 * 3_600_000;
  let n = 0;
  const client = () => new TestClient(app, `198.51.100.${(n++ % 250) + 1}`);
  const play = async (c: TestClient, round: number) => {
    const res = await c.post('/api/play', { round });
    expect(res.statusCode, res.body).toBeLessThan(300);
    return res.json<PlayView>();
  };
  const answer = async (c: TestClient, id: string, text: string) =>
    (await c.post(`/api/play/${id}/answer`, { text })).json<AttemptResponse>();

  beforeAll(async () => {
    pool = await freshDb();
    const env = testEnv({ PROFILES_URL: 'http://profiles:3301' });
    const services = createServices(env, pool, { now: () => t });
    app = await buildApp(env, { db: pool, services, fetchImpl: fakeProfiles({ [PID]: 'Pilote' }) });
  });
  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it('sans banque validée : pas de partie, et on le dit', async () => {
    const day = (await client().get('/api/day')).json<DayView>();
    expect(day).toMatchObject({ day: '2027-03-10', ready: false });
    expect(day.rounds.every((r) => r.status === 'locked')).toBe(true);
    const c = client();
    await c.device();
    expect((await c.post('/api/play', { round: 1 })).statusCode).toBe(503);
    // Lot réel en attente : toujours rien (il faut la validation de l'admin).
    const real = fixtureBatch(30, 'lot-001', 500);
    for (const q of real.questions) q.prompt = q.prompt.replace('[Test] ', '');
    const r = await importBank(pool, [real], { autoApproveTest: true });
    expect(r.autoApproved).toEqual([]);
    expect((await client().get('/api/day')).json<DayView>().ready).toBe(false);
  });

  it('import : validation des fichiers, idempotent, mises à jour et retraits', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'banque-'));
    await writeFixtureBank(dir, 200);
    const batches = await readBank(dir);
    const first = await importBank(pool, batches, { autoApproveTest: true });
    // Le lot réel du test précédent n'est plus dans les fichiers : ses questions sont retirées.
    expect(first).toMatchObject({
      questions: 200,
      changed: 200,
      retired: 30,
      autoApproved: ['lot-900'],
    });
    expect(await importBank(pool, batches, { autoApproveTest: true })).toMatchObject({
      changed: 0,
      retired: 0,
    });
    // Une question modifiée, une réponse retirée.
    const edited = fixtureBatch(200);
    edited.questions[0]!.answers.pop();
    expect(await importBank(pool, [edited])).toMatchObject({ changed: 1, retired: 0 });
    const { rows } = await pool.query(
      `SELECT count(*)::int AS n FROM question_answers WHERE question_id = $1 AND retired`,
      [edited.questions[0]!.id],
    );
    expect(rows[0]).toEqual({ n: 1 });
    // Statut conservé même sans l'option.
    const st = await pool.query(`SELECT status FROM question_batches WHERE batch = 'lot-900'`);
    expect(st.rows[0]).toEqual({ status: 'approved' });

    // Fichiers invalides : refusés en entier, avec le fichier et le champ fautifs.
    const bad = await mkdtemp(join(tmpdir(), 'banque-'));
    await writeFile(
      join(bad, 'lot-001.json'),
      JSON.stringify({ batch: 'lot-001', questions: [{ id: 'x' }] }),
    );
    await expect(readBank(bad)).rejects.toThrow(/lot-001\.json : questions\.0/);
    const misnamed = await mkdtemp(join(tmpdir(), 'banque-'));
    await writeFile(join(misnamed, 'lot-002.json'), JSON.stringify(fixtureBatch(1, 'lot-003')));
    await expect(readBank(misnamed)).rejects.toThrow(/s'appelle lot-003/);
    const dup = await mkdtemp(join(tmpdir(), 'banque-'));
    await writeFile(join(dup, 'lot-001.json'), JSON.stringify(fixtureBatch(2, 'lot-001')));
    await writeFile(join(dup, 'lot-002.json'), JSON.stringify(fixtureBatch(2, 'lot-002')));
    await expect(readBank(dup)).rejects.toThrow(/déjà présente dans lot-001/);
    const dupAnswer = await mkdtemp(join(tmpdir(), 'banque-'));
    const b = fixtureBatch(1, 'lot-001');
    b.questions[0]!.answers.push({ ...b.questions[0]!.answers[0]! });
    await writeFile(join(dupAnswer, 'lot-001.json'), JSON.stringify(b));
    await expect(readBank(dupAnswer)).rejects.toThrow(/en double/);
  });

  it('partie du jour : la même pour tous, fixée, sans aucune réponse envoyée', async () => {
    const anon = (await client().get('/api/day')).json<DayView>();
    expect(anon.ready).toBe(true);
    expect(anon.rounds.map((r) => r.status)).toEqual(['open', 'locked', 'locked']);
    expect(anon.nextDayAt).toBe(new Date(parisMidnight('2027-03-11')).toISOString());

    const a = client();
    const b = client();
    await a.device();
    await b.device();
    const pa = await play(a, 1);
    const pb = await play(b, 1);
    expect(pa.current!.questionId).toBe(pb.current!.questionId);
    expect(pa.current).toMatchObject({
      position: 1,
      remainingMs: QUESTION_MS,
      attemptsLeft: MAX_ATTEMPTS,
    });
    expect(pa.current!.prompt).toMatch(/^\[Test\] Cite un mot/);
    // Rien qui ressemble à une réponse dans ce que reçoit le joueur.
    const body = JSON.stringify(pa) + JSON.stringify(anon);
    for (const label of FIXTURE_ANSWERS) expect(body).not.toContain(label);
    const { rows } = await pool.query(
      `SELECT count(*)::int AS n FROM daily_rounds WHERE day = '2027-03-10'`,
    );
    expect(rows[0]).toEqual({ n: 21 });
    const used = await pool.query(
      `SELECT count(*)::int AS n FROM questions WHERE last_used = '2027-03-10'`,
    );
    expect(used.rows[0]).toEqual({ n: 21 });
    expect(await app.stellar.daily.stock('2027-03-10')).toBe(Math.floor((200 - 21) / 21));
  });

  it('une manche complète : refus sans pénalité, bonne réponse, passer, temps écoulé, dernière seconde', async () => {
    const c = client();
    await c.device('Vega');
    let p = await play(c, 1);
    const id = p.playId;

    // Q1 : un mauvais essai (ne coûte rien), puis une bonne réponse avec une faute et sans accent.
    let r = await answer(c, id, 'trou de ver');
    expect(r.result).toEqual({
      verdict: 'refused',
      attemptsLeft: MAX_ATTEMPTS - 1,
      remainingMs: QUESTION_MS,
      ambiguous: false,
    });
    t += 4_000;
    r = await answer(c, id, 'cometes');
    expect(r.result).toEqual({
      verdict: 'accepted',
      label: 'Comète',
      elapsedMs: 4_000,
      lastSecond: false,
    });
    expect(r.play.current).toBeNull();
    expect(r.play.done[0]).toMatchObject({ position: 1, label: 'Comète', elapsedMs: 4_000 });
    expect(r.play.done[0]!.anecdote).toMatch(/Anecdote d’essai/);
    // Entre deux questions, le temps ne compte pas.
    t += 60_000;
    // Répondre entre deux questions : rien ne se passe.
    expect((await answer(c, id, 'lune')).result).toEqual({ verdict: 'closed' });

    // Q2 : passée.
    p = (await c.post(`/api/play/${id}/next`)).json<PlayView>();
    expect(p.current).toMatchObject({ position: 2, remainingMs: QUESTION_MS });
    p = (await c.post(`/api/play/${id}/pass`)).json<PlayView>();
    expect(p.done[1]).toMatchObject({ position: 2, label: null, elapsedMs: null });

    // Q3 : temps écoulé pendant que le joueur était parti (relecture de la manche).
    await c.post(`/api/play/${id}/next`);
    t += QUESTION_MS + 5_000;
    p = (await c.get(`/api/play/${id}`)).json<PlayView>();
    expect(p.current).toBeNull();
    expect(p.done[2]).toMatchObject({ position: 3, label: null });

    // Q4 : dernière seconde (validée dans les 3 dernières secondes).
    await c.post(`/api/play/${id}/next`);
    t += 17_500;
    r = await answer(c, id, 'Lune');
    expect(r.result).toMatchObject({ verdict: 'accepted', lastSecond: true, elapsedMs: 17_500 });

    // Cap de points dépassé : un événement spatial survient avant la question suivante. Mauvaise réponse : rien.
    p = (await c.post(`/api/play/${id}/next`)).json<PlayView>();
    expect(p.current).toBeNull();
    expect(p.event).toMatchObject({ remainingMs: 10_000 });
    p = (
      await c.post(`/api/play/${id}/event`, { choice: p.event!.choices ? 2 : false })
    ).json<PlayView>();
    expect(p).toMatchObject({ event: null, eventResult: 'lost' });

    // Q5 : arrivée juste après 20 s (marge réseau) : acceptée, temps plafonné à 20 s.
    await c.post(`/api/play/${id}/next`);
    t += QUESTION_MS + 400;
    r = await answer(c, id, 'Pluton');
    expect(r.result).toMatchObject({ verdict: 'accepted', elapsedMs: QUESTION_MS });

    // Q6 : trop tard, au-delà de la marge.
    await c.post(`/api/play/${id}/next`);
    t += QUESTION_MS + 601;
    r = await answer(c, id, 'Soleil');
    expect(r.result).toEqual({ verdict: 'closed' });
    expect(r.play.done[5]).toMatchObject({ label: null });

    // Q7 : essais épuisés, et pas de rafale.
    await c.post(`/api/play/${id}/next`);
    for (let i = 0; i < MAX_ATTEMPTS - 1; i++) {
      r = await answer(c, id, `faux ${i}`);
      expect(r.result).toMatchObject({ verdict: 'refused', attemptsLeft: MAX_ATTEMPTS - 1 - i });
      expect((await c.post(`/api/play/${id}/answer`, { text: 'encore' })).statusCode).toBe(429);
      t += 500;
    }
    r = await answer(c, id, 'toujours faux');
    expect(r.result).toEqual({ verdict: 'closed' });
    expect(r.play.finished).toBe(true);
    expect(r.play.done.map((d) => d.label)).toEqual([
      'Comète',
      null,
      null,
      'Lune',
      'Pluton',
      null,
      null,
    ]);

    // Tous les essais sont gardés (les refusés iront à la modération), avec la version de la normalisation.
    const att = await pool.query<{ verdict: string; n: number }>(
      `SELECT verdict, count(*)::int AS n FROM attempts WHERE play_id = $1 GROUP BY verdict ORDER BY verdict`,
      [id],
    );
    expect(att.rows).toEqual([
      { verdict: 'accepted', n: 3 },
      { verdict: 'refused', n: 7 },
    ]);

    // Une seule partie classée par manche ; la suivante s'ouvre.
    expect((await c.post('/api/play', { round: 1 })).statusCode).toBe(409);
    const day = (await c.get('/api/day')).json<DayView>();
    expect(day.rounds.map((x) => x.status)).toEqual(['finished', 'open', 'locked']);
    expect((await c.post('/api/play', { round: 3 })).statusCode).toBe(409);
  });

  it('reprise, onglets multiples, manche d’un autre, requêtes invalides', async () => {
    const c = client();
    await c.device();
    const first = await c.post('/api/play', { round: 1 });
    expect(first.statusCode).toBe(201);
    const again = await c.post('/api/play', { round: 1 });
    expect(again.statusCode).toBe(200);
    expect(again.json<PlayView>().playId).toBe(first.json<PlayView>().playId);
    // Deux onglets au même instant : une seule manche.
    const d = client();
    await d.device();
    const both = await Promise.all([
      d.post('/api/play', { round: 1 }),
      d.post('/api/play', { round: 1 }),
    ]);
    expect(new Set(both.map((x) => x.json<PlayView>().playId)).size).toBe(1);

    const other = client();
    await other.device();
    const id = first.json<PlayView>().playId;
    expect((await other.get(`/api/play/${id}`)).statusCode).toBe(404);
    expect((await other.post(`/api/play/${id}/answer`, { text: 'lune' })).statusCode).toBe(404);
    expect((await c.get('/api/play/pas-un-id')).statusCode).toBe(404);
    expect((await c.post('/api/play', { round: 4 })).statusCode).toBe(400);
    expect((await c.post(`/api/play/${id}/answer`, { text: 'x'.repeat(500) })).statusCode).toBe(
      400,
    );
    expect((await client().post('/api/play', { round: 1 })).statusCode).toBe(401);
    // Texte vide ou illisible : pas compté comme un essai.
    const r = await answer(c, id, ' !! ');
    expect(r.result).toMatchObject({ verdict: 'refused', attemptsLeft: MAX_ATTEMPTS });
  });

  it('minuit : la manche commencée la veille se finit pendant le délai de grâce, puis se clôt', async () => {
    t = parisMidnight('2027-03-11') - 10_000;
    const c = client();
    await c.device();
    const p = await play(c, 1);
    expect(p.day).toBe('2027-03-10');
    t = parisMidnight('2027-03-11') + 5_000;
    expect((await answer(c, p.playId, 'Galaxie')).result).toMatchObject({
      verdict: 'accepted',
      elapsedMs: 15_000,
    });
    // Le nouveau jour a sa propre partie, différente.
    const today = (await c.get('/api/day')).json<DayView>();
    expect(today).toMatchObject({ day: '2027-03-11', ready: true });
    expect(today.rounds[0]!.status).toBe('open');
    const next = await play(c, 1);
    expect(next.day).toBe('2027-03-11');
    expect(next.current!.questionId).not.toBe(p.current!.questionId);
    // Délai de grâce écoulé : le reste de la manche de la veille compte comme sans réponse.
    t = parisMidnight('2027-03-11') + 3 * 60_000 + 1;
    const old = (await c.get(`/api/play/${p.playId}`)).json<PlayView>();
    expect(old.finished).toBe(true);
    expect(old.done.map((d) => d.label)).toEqual(['Galaxie', null, null, null, null, null, null]);
    const { rows } = await pool.query(
      `SELECT count(*)::int AS n FROM play_answers WHERE play_id = $1 AND outcome = 'expired'`,
      [p.playId],
    );
    expect(rows[0]).toEqual({ n: 6 });
    // Aucune question de la veille ne revient le lendemain.
    const overlap = await pool.query(
      `SELECT count(*)::int AS n FROM daily_rounds a JOIN daily_rounds b USING (question_id)
       WHERE a.day = '2027-03-10' AND b.day = '2027-03-11'`,
    );
    expect(overlap.rows[0]).toEqual({ n: 0 });
  });

  it('connexion au profil : les manches de l’appareil suivent, export et suppression', async () => {
    t = parisMidnight('2027-03-12') + 9 * 3_600_000;
    const c = client();
    await c.device();
    const p = await play(c, 1);
    await answer(c, p.playId, 'Saturne');
    c.cookies.set('glsc_sid', glscSid(PID));
    const me = (await c.get('/api/me')).json<{ user: { kind: string } }>();
    expect(me.user.kind).toBe('profile');
    const v = (await c.get(`/api/play/${p.playId}`)).json<PlayView>();
    expect(v.done[0]!.label).toBe('Saturne');

    const exp = (await c.get('/api/me/export')).json<{
      plays: { answers: unknown[]; attempts: unknown[] }[];
    }>();
    expect(exp.plays).toHaveLength(1);
    expect(exp.plays[0]!.attempts).toHaveLength(1);

    expect((await c.del('/api/me', { confirm: 'Pilote' })).statusCode).toBeLessThan(300);
    const left = await pool.query('SELECT count(*)::int AS n FROM plays WHERE id = $1', [p.playId]);
    expect(left.rows[0]).toEqual({ n: 0 });
  });

  it('banque d’essai : toutes ses réponses sont reconnues sans collision', () => {
    // Garde-fou pour les tests de bout en bout, qui répondent avec ces mots.
    expect(fixtureQuestion(1).answers).toHaveLength(FIXTURE_ANSWERS.length);
  });
});
