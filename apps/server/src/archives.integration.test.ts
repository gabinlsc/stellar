import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type pg from 'pg';
import type { FastifyInstance } from 'fastify';
import {
  ARCHIVE_MIN_SHARE,
  ARCHIVE_TOP,
  ENDLESS_LIVES,
  QUESTION_MS,
  QUESTIONS_PER_ROUND,
  addDays,
  parisMidnight,
  type ArchiveDay,
  type ArchiveView,
  type AttemptResponse,
  type DayView,
  type EndlessAttempt,
  type EndlessView,
  type PlayView,
  type ProgressView,
} from '@stellar/shared';
import { buildApp } from './app';
import { FIXTURE_ANSWERS, fixtureBatch } from './bank/fixture';
import { importBank } from './bank/importer';
import { createServices } from './services';
import { TestClient, fakeProfiles, glscSid } from './test-http';
import { TEST_DB, freshDb, testEnv } from './test-helpers';

const DAY = '2027-03-10';
const P = 'aaaaaaaaaaaaaaa7';

describe.skipIf(!TEST_DB)('archives et mode sans fin', () => {
  let pool: pg.Pool;
  let app: FastifyInstance;
  let t = parisMidnight(DAY) + 9 * 3_600_000;
  let n = 0;
  const client = () => new TestClient(app, `203.0.113.${(n++ % 250) + 1}`);

  async function playRound(c: TestClient, start: PlayView, text: string): Promise<PlayView> {
    let v = start;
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
    const services = createServices(env, pool, { now: () => t });
    app = await buildApp(env, { db: pool, services, fetchImpl: fakeProfiles({ [P]: 'Polaris' }) });
    await importBank(pool, [fixtureBatch(80)], { autoApproveTest: true });
  });
  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it('le jour même : archives fermées, rien pour le mode sans fin', async () => {
    const a = client();
    await a.device('Altair');
    const b = client();
    await b.device('Bellatrix');
    for (const c of [a, b]) {
      await playRound(c, (await c.post('/api/play', { round: 1 })).json<PlayView>(), 'Astronaute');
    }
    expect((await client().get(`/api/archives/${DAY}`)).json()).toMatchObject({
      code: 'not_open',
    });
    expect((await client().get('/api/archives')).json<ArchiveDay[]>()).toEqual([]);
    expect((await a.post('/api/archives/play', { day: DAY, round: 1 })).statusCode).toBe(404);
    expect((await a.post('/api/endless')).json()).toMatchObject({ code: 'no_archive' });
  });

  it('après minuit : archives publiques, jamais les réponses rares', async () => {
    t += 24 * 3_600_000;
    const anon = client();
    const list = await anon.get('/api/archives');
    expect(list.headers['cache-control']).toContain('public');
    expect(list.json<ArchiveDay[]>()).toEqual([{ day: DAY, players: 2 }]);
    const v = (await anon.get(`/api/archives/${DAY}`)).json<ArchiveView>();
    expect(v.players).toBe(2);
    expect(v.rounds.map((r) => r.questions.length)).toEqual([7, 7, 7]);
    const q = v.rounds[0]!.questions[0]!;
    expect(q.anecdote).toBeTruthy();
    expect(q.source.url).toMatch(/^https:/);
    expect(q.top.length).toBeGreaterThan(0);
    expect(q.top.length).toBeLessThanOrEqual(ARCHIVE_TOP);
    expect(q.top[0]!.label).toBe('Astronaute');
    for (const r of v.rounds) {
      for (const x of r.questions) {
        for (const a of x.top) expect(a.share).toBeGreaterThanOrEqual(ARCHIVE_MIN_SHARE);
      }
    }
    // Les réponses les plus rares de la banque n'apparaissent nulle part.
    const body = JSON.stringify(v);
    for (const rare of FIXTURE_ANSWERS.slice(-5)) expect(body).not.toContain(`"${rare}"`);

    expect((await anon.get('/api/archives/2027-13-45')).statusCode).toBe(404);
    expect((await anon.get('/api/archives/1999-01-01')).statusCode).toBe(404);
    expect((await anon.get('/api/archives/n-importe')).statusCode).toBe(404);
    expect((await anon.get(`/api/archives?before=${addDays(DAY, 1)}`)).json()).toHaveLength(1);
  });

  it('rejouer une manche des archives : hors classement, sans heure limite, sans crédits', async () => {
    const c = client();
    await c.device('Capella');
    const start = await c.post('/api/archives/play', { day: DAY, round: 2 });
    expect(start.statusCode, start.body).toBe(200);
    const p = start.json<PlayView>();
    expect(p).toMatchObject({ ranked: false, day: DAY, round: 2 });
    // Reprise de la même partie tant qu'elle n'est pas finie.
    expect(
      (await c.post('/api/archives/play', { day: DAY, round: 2 })).json<PlayView>().playId,
    ).toBe(p.playId);
    const end = await playRound(c, p, 'Comète');
    expect(end.score).toBeGreaterThan(0);
    // Aucun effet sur la journée en cours, ni sur les crédits.
    const day = (await c.get('/api/day')).json<DayView>();
    expect(day.rounds.every((r) => r.status !== 'finished')).toBe(true);
    expect((await c.get('/api/progress')).json<ProgressView>().credits).toBe(0);
    // Une manche des archives finie se rejoue depuis le début.
    const again = (await c.post('/api/archives/play', { day: DAY, round: 2 })).json<PlayView>();
    expect(again.playId).not.toBe(p.playId);
    expect(again.done).toEqual([]);
  });

  it('mode sans fin : questions archivées, trois vies, record', async () => {
    const c = client();
    c.cookies.set('glsc_sid', glscSid(P));
    await c.get('/api/me');
    let run = (await c.post('/api/endless')).json<EndlessView>();
    expect(run).toMatchObject({ lives: ENDLESS_LIVES, found: 0, score: 0, over: false });
    expect(run.current?.prompt).toBeTruthy();
    // Reprise de la partie en cours.
    expect((await c.post('/api/endless')).json<EndlessView>().runId).toBe(run.runId);

    t += 1_000;
    const hit = (
      await c.post(`/api/endless/${run.runId}/answer`, { text: 'Astronaute' })
    ).json<EndlessAttempt>();
    expect(hit.verdict).toBe('accepted');
    expect(hit.run).toMatchObject({ found: 1, current: null });
    expect(hit.run.last).toMatchObject({ label: 'Astronaute', lifeLost: false });
    expect(hit.run.score).toBeGreaterThan(0);
    const first = hit.run.last!.prompt;

    t += 1_000;
    const miss = (
      await c.post(`/api/endless/${run.runId}/answer`, { text: 'encore' })
    ).json<EndlessAttempt>();
    expect(miss.verdict).toBe('closed');

    run = (await c.post(`/api/endless/${run.runId}/next`)).json<EndlessView>();
    expect(run.position).toBe(2);
    expect(run.current!.prompt).not.toBe(first);
    t += 1_000;
    const wrong = (
      await c.post(`/api/endless/${run.runId}/answer`, { text: 'Cheval' })
    ).json<EndlessAttempt>();
    expect(wrong).toMatchObject({ verdict: 'refused', attemptsLeft: 5 });
    t += 1_000;
    expect((await c.post(`/api/endless/${run.runId}/answer`, { text: 'Cheval' })).statusCode).toBe(
      200,
    );
    // Temps écoulé : une vie en moins.
    t += QUESTION_MS + 1_000;
    run = (await c.get(`/api/endless/${run.runId}`)).json<EndlessView>();
    expect(run.lives).toBe(ENDLESS_LIVES - 1);
    expect(run.last).toMatchObject({ lifeLost: true, label: null });

    for (let i = 0; i < ENDLESS_LIVES - 1; i++) {
      run = (await c.post(`/api/endless/${run.runId}/next`)).json<EndlessView>();
      run = (await c.post(`/api/endless/${run.runId}/pass`)).json<EndlessView>();
    }
    expect(run).toMatchObject({ over: true, lives: 0, found: 1 });
    expect(run.best).toBe(run.score);
    // Partie finie : plus rien ne bouge.
    expect((await c.post(`/api/endless/${run.runId}/next`)).json<EndlessView>().over).toBe(true);

    const second = (await c.post('/api/endless')).json<EndlessView>();
    expect(second.runId).not.toBe(run.runId);
    expect(second.best).toBe(run.score);
    expect((await c.post(`/api/endless/${second.runId}/stop`)).json<EndlessView>().over).toBe(true);

    const exp = (await c.get('/api/me/export')).json<{ endless: unknown[] }>();
    expect(exp.endless).toHaveLength(2);
    expect((await client().get(`/api/endless/${run.runId}`)).statusCode).toBe(401);
    const other = client();
    await other.device('Deneb');
    expect((await other.get(`/api/endless/${run.runId}`)).statusCode).toBe(404);
    expect((await other.get('/api/endless/pas-un-id')).statusCode).toBe(404);
  });

  it('fusion d’un appareil dans un profil : les parties sans fin suivent', async () => {
    const c = client();
    await c.device('Electra');
    const run = (await c.post('/api/endless')).json<EndlessView>();
    c.cookies.set('glsc_sid', glscSid(P));
    await c.get('/api/me');
    const { rows } = await pool.query<{ state: string; user_id: string }>(
      'SELECT r.state, u.kind AS user_id FROM endless_runs r JOIN users u ON u.id = r.user_id WHERE r.id = $1',
      [run.runId],
    );
    expect(rows[0]).toEqual({ state: 'over', user_id: 'profile' });
  });
});
