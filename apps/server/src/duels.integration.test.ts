import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type pg from 'pg';
import type { FastifyInstance } from 'fastify';
import type { AddressInfo } from 'node:net';
import { io as connect, type Socket } from 'socket.io-client';
import {
  DUEL_COUNTDOWN_MS,
  DUEL_QUESTIONS,
  DUEL_QUEUE_TTL_MS,
  DUEL_REVEAL_MS,
  LATENCY_GRACE_MS,
  MAX_ATTEMPTS,
  QUESTION_MS,
  REALTIME_PATH,
  parisMidnight,
  type DuelAnswerResponse,
  type DuelHistoryRow,
  type DuelView,
} from '@stellar/shared';
import { buildApp } from './app';
import { fixtureBatch } from './bank/fixture';
import { importBank } from './bank/importer';
import { attachRealtime, cookieValue, type Realtime } from './realtime';
import { createServices, type Services } from './services';
import { TestClient, fakeProfiles, glscSid } from './test-http';
import { TEST_DB, freshDb, testEnv } from './test-helpers';

const A = 'ddddddddddddddd1';
const B = 'ddddddddddddddd2';
const C = 'ddddddddddddddd3';
const D = 'ddddddddddddddd4';
const DAY = '2027-06-09';

describe('cookieValue', () => {
  it('lit un cookie de l’en-tête brut', () => {
    expect(cookieValue('a=1; stellar_sid=abc%20d; b=2', 'stellar_sid')).toBe('abc d');
    expect(cookieValue('a=1', 'stellar_sid')).toBeNull();
    expect(cookieValue(undefined, 'stellar_sid')).toBeNull();
    expect(cookieValue('stellar_sid=%E0%A4%A', 'stellar_sid')).toBeNull();
  });
});

describe.skipIf(!TEST_DB)('duels en temps réel', () => {
  let pool: pg.Pool;
  let app: FastifyInstance;
  let services: Services;
  let rt: Realtime;
  let base: string;
  let t = parisMidnight(DAY) + 15 * 3_600_000;
  let n = 0;
  const client = () => new TestClient(app, `198.51.100.${(n++ % 250) + 1}`);
  const profile = async (pid: string) => {
    const c = client();
    c.cookies.set('glsc_sid', glscSid(pid));
    await c.get('/api/me');
    return c;
  };
  const view = async (c: TestClient, id: string) =>
    (await c.get(`/api/duels/${id}`)).json<DuelView>();
  const answer = async (c: TestClient, id: string, text: string) => {
    const r = await c.post(`/api/duels/${id}/answer`, { text });
    expect(r.statusCode, r.body).toBe(200);
    return r.json<DuelAnswerResponse>();
  };

  /** Duel commencé entre deux profils (invitation), au début de la question 1. */
  async function started(pa: string, pb: string) {
    const a = await profile(pa);
    const b = await profile(pb);
    const inv = (await a.post('/api/duels/invite')).json<DuelView>();
    expect(inv.status).toBe('waiting');
    const joined = (
      await b.post('/api/duels/join', { code: inv.code!.toLowerCase() })
    ).json<DuelView>();
    expect(joined.status).toBe('asking');
    t += DUEL_COUNTDOWN_MS;
    return { a, b, id: inv.id };
  }

  /** Les deux pilotes passent toutes les questions restantes. */
  async function passAll(a: TestClient, b: TestClient, id: string) {
    for (;;) {
      const v = await view(a, id);
      if (v.status === 'finished') return v;
      if (v.status === 'asking' && v.startsInMs === 0) {
        await a.post(`/api/duels/${id}/pass`);
        await b.post(`/api/duels/${id}/pass`);
      }
      t += DUEL_REVEAL_MS;
    }
  }

  beforeAll(async () => {
    pool = await freshDb();
    const env = testEnv({
      PROFILES_URL: 'http://profiles:3301',
      RESULTS_FILE: '/tmp/stellar-duels-results.jsonl',
      PUBLIC_URL: 'http://localhost:8080',
    });
    services = createServices(env, pool, { now: () => t });
    app = await buildApp(env, {
      db: pool,
      services,
      fetchImpl: fakeProfiles({ [A]: 'Altair', [B]: 'Bellatrix', [C]: 'Capella', [D]: 'Deneb' }),
    });
    rt = attachRealtime(app, env, pool, services.duels);
    await app.listen({ host: '127.0.0.1', port: 0 });
    base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
    await importBank(pool, [fixtureBatch(80)], { autoApproveTest: true });
  });
  afterAll(async () => {
    await rt.close();
    await app.close();
    await pool.end();
  });

  it('réservé aux profils glsc.fr', async () => {
    const c = client();
    await c.device('Sirius');
    for (const path of ['/api/duels/invite', '/api/duels/random']) {
      expect((await c.post(path)).json()).toMatchObject({ code: 'profile_required' });
    }
    expect((await client().post('/api/duels/random')).statusCode).toBe(401);
  });

  it('défi par code : compte à rebours, réponses secrètes jusqu’au dévoilement, rare et rapide gagne', async () => {
    const { a, b, id } = await started(A, B);
    // Le créateur ne peut pas rejoindre son propre défi une seconde fois : il retrouve le même duel.
    expect((await a.get('/api/duels/current')).json<{ duel: DuelView }>().duel.id).toBe(id);

    // Pendant le compte à rebours, la question n'est pas encore montrée.
    t -= 1_000;
    const early = await view(a, id);
    expect(early.question).toBeNull();
    expect(early.startsInMs).toBe(1_000);
    expect((await answer(a, id, 'Comète')).verdict).toBe('closed');
    t += 1_000;

    const q1 = await view(b, id);
    expect(q1.question?.position).toBe(1);
    expect(q1.opponent?.name).toBe('Altair');
    expect(JSON.stringify(q1)).not.toMatch(/Hubble|Fusée/);

    t += 2_000;
    const hit = await answer(a, id, 'Fusée');
    expect(hit).toMatchObject({ verdict: 'accepted', label: 'Fusée' });
    expect(hit.duel.me.done).toBe(true);
    expect(hit.duel.me.score).toBeGreaterThan(0);
    // L'adversaire voit qu'Altair a répondu, jamais quoi ni combien.
    const seen = await view(b, id);
    expect(seen.opponent).toMatchObject({ done: true, score: 0 });
    expect(seen.history).toEqual([]);
    expect(JSON.stringify(seen)).not.toContain('Fusée');

    // Bellatrix se trompe jusqu'au bout : les deux ont fini, dévoilement immédiat.
    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      t += 1_000;
      const r = await answer(b, id, `Cheval ${i}`);
      expect(r.verdict).toBe(i === MAX_ATTEMPTS - 1 ? 'closed' : 'refused');
    }
    const rev = await view(b, id);
    expect(rev.status).toBe('reveal');
    expect(rev.history).toHaveLength(1);
    expect(rev.history[0]!.theirs).toMatchObject({ label: 'Fusée' });
    expect(rev.history[0]!.mine).toMatchObject({ label: null, points: 0 });
    expect(rev.opponent!.score).toBe(hit.duel.me.score);

    // Plus rapide = plus de points, à rareté égale (Bellatrix répond la même chose, plus tard).
    t += DUEL_REVEAL_MS;
    t += 1_000;
    const fastA = (await answer(a, id, 'Comète')).duel.me.score;
    t += 9_000;
    const slowB = (await answer(b, id, 'Comète')).duel.me.score;
    expect(fastA - hit.duel.me.score).toBeGreaterThan(slowB);

    const end = await passAll(a, b, id);
    expect(end.result).toBe('won');
    expect(end.history).toHaveLength(DUEL_QUESTIONS);
    expect((await view(b, id)).result).toBe('lost');
    const hist = (await b.get('/api/duels/history')).json<DuelHistoryRow[]>();
    expect(hist[0]).toMatchObject({ id, opponent: 'Altair', result: 'lost' });

    // Résultat pour games.glsc.fr : un duel, deux profils, une seule ligne.
    const { rows } = await pool.query<{
      record: { mode: string; players: { pid: string; won: boolean }[] };
    }>(`SELECT record FROM results_outbox WHERE record->>'mode' = 'duel'`);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.record.players).toEqual([
      expect.objectContaining({ pid: A, won: true, rank: 1 }),
      expect.objectContaining({ pid: B, won: false, rank: 2 }),
    ]);
    // La rareté du jour n'est pas touchée par les duels.
    expect((await pool.query('SELECT 1 FROM play_answers')).rowCount).toBe(0);
  });

  it('déconnexion : le duel continue sans le pilote absent, et se termine même si personne ne revient', async () => {
    const { a, id } = await started(A, B);
    t += 1_000;
    await answer(a, id, 'Étoile');
    // Plus personne ne fait de requête : le filet de sécurité fait avancer le duel jusqu'au bout.
    for (let i = 0; i < DUEL_QUESTIONS * 2 + 2; i++) {
      t += QUESTION_MS + LATENCY_GRACE_MS + DUEL_REVEAL_MS;
      await services.duels.tick();
    }
    const end = await view(a, id);
    expect(end.status).toBe('finished');
    expect(end.result).toBe('won');
    expect(end.history[0]!.theirs.label).toBeNull();
    // Un serveur arrêté longtemps rattrape tout d'un coup, sans sauter d'étape : 7 questions jouées.
    const { rows } = await pool.query('SELECT 1 FROM duel_answers WHERE duel_id = $1', [id]);
    expect(rows).toHaveLength(DUEL_QUESTIONS * 2);
  });

  it('abandon : l’adversaire gagne ; un défi en attente se retire', async () => {
    const { a, b, id } = await started(A, B);
    const left = (await b.post(`/api/duels/${id}/leave`)).json<DuelView>();
    expect(left).toMatchObject({ status: 'finished', result: 'lost', forfeit: 'me' });
    expect(await view(a, id)).toMatchObject({ result: 'won', forfeit: 'opponent' });

    const inv = (await a.post('/api/duels/invite')).json<DuelView>();
    expect((await a.post(`/api/duels/${inv.id}/leave`)).json<DuelView>().status).toBe('cancelled');
    expect((await b.post('/api/duels/join', { code: inv.code })).json()).toMatchObject({
      code: 'not_found',
    });
  });

  it('adversaire au hasard : le premier attend, le suivant le rejoint, l’attente expire', async () => {
    const a = await profile(A);
    const b = await profile(B);
    const c = await profile(C);
    const wait = (await a.post('/api/duels/random')).json<DuelView>();
    expect(wait).toMatchObject({ status: 'waiting', kind: 'random', code: null, opponent: null });
    expect((await a.post('/api/duels/random')).json<DuelView>().id).toBe(wait.id);
    const got = (await b.post('/api/duels/random')).json<DuelView>();
    expect(got).toMatchObject({ id: wait.id, status: 'asking' });
    expect(got.opponent?.name).toBe('Altair');

    const lone = (await c.post('/api/duels/random')).json<DuelView>();
    expect(lone.status).toBe('waiting');
    // Déjà en duel : impossible d'accepter un autre défi.
    const d = await profile(D);
    const inv = (await d.post('/api/duels/invite')).json<DuelView>();
    expect((await a.post('/api/duels/join', { code: inv.code })).json()).toMatchObject({
      code: 'busy',
    });
    // En attente : rejoindre un défi annule l'attente.
    expect((await c.post('/api/duels/join', { code: inv.code })).json<DuelView>().status).toBe(
      'asking',
    );
    expect((await view(c, lone.id)).status).toBe('cancelled');
    await (await b.post(`/api/duels/${wait.id}/leave`)).json();
    await d.post(`/api/duels/${inv.id}/leave`);

    const late = (await c.post('/api/duels/random')).json<DuelView>();
    t += DUEL_QUEUE_TTL_MS + 1;
    expect(await services.duels.tick()).toContain(late.id);
    expect((await c.get('/api/duels/current')).json()).toEqual({ duel: null });
  });

  it('défis : code inconnu, défi déjà pris, duel d’un autre', async () => {
    const a = await profile(A);
    const b = await profile(B);
    const c = await profile(C);
    expect((await b.post('/api/duels/join', { code: 'ZZZZZZ' })).statusCode).toBe(404);
    const inv = (await a.post('/api/duels/invite')).json<DuelView>();
    await b.post('/api/duels/join', { code: inv.code });
    expect((await c.get(`/api/duels/${inv.id}`)).statusCode).toBe(404);
    expect((await c.get('/api/duels/pas-un-id')).statusCode).toBe(404);
    await a.post(`/api/duels/${inv.id}/leave`);
  });

  it('temps réel : session obligatoire, vue poussée à chaque changement, présence de l’adversaire', async () => {
    const a = await profile(A);
    const b = await profile(B);
    const sock = (c: TestClient | null, origin = 'http://localhost:8080') =>
      connect(base, {
        path: REALTIME_PATH,
        transports: ['websocket'],
        reconnection: false,
        extraHeaders: {
          origin,
          ...(c
            ? {
                cookie: [...c.cookies].map(([k, v]) => `${k}=${v}`).join('; '),
              }
            : {}),
        },
      });
    const outcome = (s: Socket) =>
      new Promise<string>((resolve) => {
        s.on('connect', () => resolve('ok'));
        s.on('connect_error', (e) => resolve(e.message));
      });

    const anon = sock(null);
    expect(await outcome(anon)).toBe('non connecté');
    anon.close();
    const evil = sock(a, 'https://ailleurs.example');
    expect(await outcome(evil)).not.toBe('ok');
    evil.close();

    const sa = sock(a);
    const views: DuelView[] = [];
    sa.on('duel', (v: DuelView) => views.push(v));
    expect(await outcome(sa)).toBe('ok');
    expect(rt.online()).toBe(1);

    const inv = (await a.post('/api/duels/invite')).json<DuelView>();
    await b.post('/api/duels/join', { code: inv.code });
    await expect.poll(() => views.some((v) => v.status === 'asking')).toBe(true);
    const joined = views.find((v) => v.status === 'asking')!;
    expect(joined.opponent).toMatchObject({ name: 'Bellatrix', online: false });

    const sb = sock(b);
    expect(await outcome(sb)).toBe('ok');
    await expect.poll(() => views.at(-1)?.opponent?.online).toBe(true);
    sb.close();
    await expect.poll(() => views.at(-1)?.opponent?.online).toBe(false);

    t += DUEL_COUNTDOWN_MS + 1_000;
    const before = views.length;
    await answer(b, inv.id, 'Galaxie');
    await expect.poll(() => views.length > before && views.at(-1)!.opponent!.done).toBe(true);
    await a.post(`/api/duels/${inv.id}/leave`);
    await expect.poll(() => views.at(-1)?.status).toBe('finished');
    sa.close();
    await expect.poll(() => rt.online()).toBe(0);
  });

  it('export et suppression du compte', async () => {
    const a = await profile(A);
    const exp = (await a.get('/api/me/export')).json<{ duels: unknown[] }>();
    expect(exp.duels.length).toBeGreaterThan(3);
    const { rows: before } = await pool.query('SELECT 1 FROM duels');
    expect((await a.del('/api/me', { confirm: 'Altair' })).statusCode).toBeLessThan(300);
    const { rows: after } = await pool.query('SELECT 1 FROM duels');
    expect(after.length).toBeLessThan(before.length);
  });
});
