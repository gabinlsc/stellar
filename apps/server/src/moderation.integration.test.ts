import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type pg from 'pg';
import type { FastifyInstance } from 'fastify';
import {
  parisMidnight,
  type AdminBatch,
  type AdminBatchPage,
  type AdminOverview,
  type AdminQuestion,
  type AttemptResponse,
  type ModerationItem,
  type ModerationResult,
  type PlayView,
} from '@stellar/shared';
import { buildApp } from './app';
import { fixtureBatch } from './bank/fixture';
import { importBank } from './bank/importer';
import { createServices } from './services';
import { TestClient, fakeProfiles, glscSid } from './test-http';
import { TEST_DB, freshDb, testEnv } from './test-helpers';

const ADMIN = 'adadadadadadadad';
const OTHER = '0123456789abcdef';

describe.skipIf(!TEST_DB)(
  'administration : lots, questions écartées, modération, « Je conteste »',
  () => {
    let pool: pg.Pool;
    let app: FastifyInstance;
    let t = parisMidnight('2027-04-01') + 12 * 3_600_000;
    let n = 0;
    const client = () => new TestClient(app, `192.0.2.${(n++ % 250) + 1}`);
    let admin: TestClient;

    /** Joue la question 1 de la manche 1 : essais donnés, puis passe. */
    async function playFirst(texts: string[]): Promise<{ c: TestClient; play: PlayView }> {
      const c = client();
      await c.device();
      const play = (await c.post('/api/play', { round: 1 })).json<PlayView>();
      let last: AttemptResponse | null = null;
      for (const text of texts) {
        last = (await c.post(`/api/play/${play.playId}/answer`, { text })).json<AttemptResponse>();
        t += 500;
      }
      if (last?.result.verdict !== 'accepted') await c.post(`/api/play/${play.playId}/pass`);
      return { c, play: (await c.get(`/api/play/${play.playId}`)).json<PlayView>() };
    }

    beforeAll(async () => {
      pool = await freshDb();
      const env = testEnv({ PROFILES_URL: 'http://profiles:3301', ADMIN_PIDS: ADMIN });
      const services = createServices(env, pool, { now: () => t });
      app = await buildApp(env, {
        db: pool,
        services,
        fetchImpl: fakeProfiles({ [ADMIN]: 'Gabin', [OTHER]: 'Orion' }),
      });
      await importBank(pool, [fixtureBatch(200)], { autoApproveTest: true });
      const real = fixtureBatch(40, 'lot-001', 1_000);
      for (const q of real.questions) q.prompt = q.prompt.replace('[Test] ', '');
      await importBank(pool, [fixtureBatch(200), real], { autoApproveTest: true });
      admin = client();
      admin.cookies.set('glsc_sid', glscSid(ADMIN));
      expect((await admin.get('/api/me')).json<{ user: { admin: boolean } }>().user.admin).toBe(
        true,
      );
    });
    afterAll(async () => {
      await app.close();
      await pool.end();
    });

    it('réservé à l’administration', async () => {
      const anon = client();
      expect((await anon.get('/api/admin/overview')).statusCode).toBe(401);
      const dev = client();
      await dev.device();
      expect((await dev.get('/api/admin/overview')).statusCode).toBe(403);
      expect((await dev.get('/api/admin/moderation')).statusCode).toBe(403);
      const other = client();
      other.cookies.set('glsc_sid', glscSid(OTHER));
      await other.get('/api/me');
      expect(
        (await other.post('/api/admin/batches/lot-001', { status: 'approved' })).statusCode,
      ).toBe(403);
      expect((await other.get('/api/admin/questions/q900001')).statusCode).toBe(403);
    });

    it('lots : vue d’ensemble, alerte de stock, aperçu complet, validation, question écartée', async () => {
      const raw = await admin.get('/api/admin/overview');
      expect(raw.statusCode, raw.body).toBe(200);
      let o = raw.json<AdminOverview>();
      expect(o.batches.map((b) => [b.batch, b.status, b.questions])).toEqual([
        ['lot-001', 'pending', 40],
        ['lot-900', 'approved', 200],
      ]);
      expect(
        o.batches[0]!.difficulty.easy +
          o.batches[0]!.difficulty.medium +
          o.batches[0]!.difficulty.hard,
      ).toBe(40);
      // 200 questions validées = 9 jours : alerte (moins de 30 jours).
      expect(o).toMatchObject({ stockDays: 9, alert: true });

      const page = (await admin.get('/api/admin/batches/lot-001?page=2')).json<AdminBatchPage>();
      expect(page).toMatchObject({ page: 2, pages: 2 });
      expect(page.questions).toHaveLength(15);
      expect(page.questions[0]!.answers.length).toBeGreaterThanOrEqual(30);
      expect((await admin.get('/api/admin/batches/lot-404')).statusCode).toBe(404);

      const b = (
        await admin.post('/api/admin/batches/lot-001', { status: 'approved' })
      ).json<AdminBatch>();
      expect(b.status).toBe('approved');
      o = (await admin.get('/api/admin/overview')).json<AdminOverview>();
      expect(o.stockDays).toBe(11);
      expect((await admin.post('/api/admin/batches/lot-001', { status: 'nope' })).statusCode).toBe(
        400,
      );

      // Écarter une question : elle ne sera plus jamais programmée ; un import ne la remet pas.
      const q = (
        await admin.post('/api/admin/questions/q901000/exclude', { excluded: true })
      ).json<AdminQuestion>();
      expect(q.excluded).toBe(true);
      await importBank(pool, [fixtureBatch(200)]);
      expect((await admin.get('/api/admin/questions/q901000')).json<AdminQuestion>().excluded).toBe(
        true,
      );
      expect(
        (await admin.post('/api/admin/questions/q999999/exclude', { excluded: true })).statusCode,
      ).toBe(404);
      // Remis en attente : plus programmé non plus.
      await admin.post('/api/admin/batches/lot-001', { status: 'pending' });
      expect((await admin.get('/api/admin/overview')).json<AdminOverview>().stockDays).toBe(9);
    });

    it('« Je conteste » : la réponse refusée part en tête de la file, une fois par question', async () => {
      const { c, play } = await playFirst(['trou noir']);
      expect(play.done[0]).toMatchObject({
        label: null,
        refused: 'trou noir',
        contest: 'available',
      });
      let v = (await c.post(`/api/play/${play.playId}/contest`, { position: 1 })).json<PlayView>();
      expect(v.done[0]!.contest).toBe('open');
      v = (await c.post(`/api/play/${play.playId}/contest`, { position: 1 })).json<PlayView>();
      expect(v.done[0]!.contest).toBe('open');
      // Question en cours ou sans essai refusé : rien à contester.
      expect((await c.post(`/api/play/${play.playId}/contest`, { position: 2 })).statusCode).toBe(
        409,
      );
      expect(
        (await client().post(`/api/play/${play.playId}/contest`, { position: 1 })).statusCode,
      ).toBe(401);

      // D'autres joueurs tapent la même chose (autres écritures) et d'autres inconnues.
      await playFirst(['Trous noirs']);
      await playFirst(['spationaute']);
      await playFirst(['zzz zzz']);
      const queue = (await admin.get('/api/admin/moderation')).json<ModerationItem[]>();
      expect(queue[0]).toMatchObject({ key: 'trounoir', players: 2, contested: 1 });
      expect(queue[0]!.samples.sort()).toEqual(['Trous noirs', 'trou noir']);
      expect(queue.map((x) => x.key).sort()).toEqual(['spationaute', 'trounoir', 'zzzzzz']);
      expect((await admin.get('/api/admin/overview')).json<AdminOverview>().pending).toEqual({
        unknown: 3,
        contested: 1,
      });
    });

    it('accepter une nouvelle réponse : créditée après coup (jour et veille), puis reconnue pour tous', async () => {
      const queue = (await admin.get('/api/admin/moderation')).json<ModerationItem[]>();
      const item = queue.find((x) => x.key === 'trounoir')!;
      const r = (
        await admin.post('/api/admin/moderation', {
          questionId: item.questionId,
          key: item.key,
          decision: 'accept',
          answerId: null,
          label: 'Trou noir',
        })
      ).json<ModerationResult>();
      expect(r).toEqual({ credited: 2, contests: 1 });

      const { play } = await playFirst(['trou noir']);
      expect(play.done[0]).toMatchObject({ label: 'Trou noir', contest: 'none', refused: null });
      const q = (await admin.get(`/api/admin/questions/${item.questionId}`)).json<AdminQuestion>();
      expect(q.answers.find((a) => a.label === 'Trou noir')).toMatchObject({ moderated: true });

      // Rattacher une autre écriture à une réponse existante.
      const spatio = queue.find((x) => x.key === 'spationaute')!;
      expect(
        (
          await admin.post('/api/admin/moderation', {
            ...spatio,
            decision: 'accept',
            answerId: 'astronaute',
          })
        ).json<ModerationResult>(),
      ).toEqual({ credited: 1, contests: 0 });
      expect((await playFirst(['Spationautes'])).play.done[0]!.label).toBe('Astronaute');
      expect(
        (
          await admin.post('/api/admin/moderation', {
            ...spatio,
            decision: 'accept',
            answerId: 'inconnue',
          })
        ).statusCode,
      ).toBe(400);

      // Les jours plus anciens que la veille ne bougent pas.
      t += 2 * 86_400_000;
      const old = await playFirst(['etoile filante']);
      t += 2 * 86_400_000;
      const late = (
        await admin.post('/api/admin/moderation', {
          questionId: old.play.done[0] ? await firstQuestion(old.play) : '',
          key: 'etoilefilante',
          decision: 'accept',
          answerId: null,
        })
      ).json<ModerationResult>();
      expect(late.credited).toBe(0);
    });

    it('refuser : la file se vide, la contestation est close, l’export liste les décisions', async () => {
      const { c, play } = await playFirst(['planete naine']);
      await c.post(`/api/play/${play.playId}/contest`, { position: 1 });
      const item = (await admin.get('/api/admin/moderation'))
        .json<ModerationItem[]>()
        .find((x) => x.key === 'planetenaine')!;
      expect(item.contested).toBe(1);
      expect(
        (
          await admin.post('/api/admin/moderation', { ...item, decision: 'reject' })
        ).json<ModerationResult>(),
      ).toEqual({ credited: 0, contests: 1 });
      const v = (await c.get(`/api/play/${play.playId}`)).json<PlayView>();
      expect(v.done[0]).toMatchObject({ label: null, contest: 'rejected' });
      expect(
        (await admin.get('/api/admin/moderation')).json<ModerationItem[]>().map((x) => x.key),
      ).not.toContain('planetenaine');
      const exp = await admin.get('/api/admin/moderation/export');
      expect(exp.headers['content-disposition']).toMatch(/stellar-moderation\.json/);
      expect(
        exp
          .json<{ decision: string }[]>()
          .map((d) => d.decision)
          .sort(),
      ).toEqual(['accept', 'accept', 'accept', 'reject']);
      // Export RGPD du joueur : ses contestations.
      const mine = (await c.get('/api/me/export')).json<{
        contests: { text: string; status: string }[];
      }>();
      expect(mine.contests).toEqual([
        expect.objectContaining({ text: 'planete naine', status: 'rejected' }),
      ]);

      // Conservation limitée : contestations après 90 jours, textes tapés après 120 jours.
      await pool.query(
        `UPDATE contests SET created_at = now() - interval '91 days' WHERE raw = 'planete naine'`,
      );
      await pool.query(
        `UPDATE attempts SET created_at = now() - interval '121 days' WHERE raw = 'planete naine'`,
      );
      await app.stellar.privacy.purge();
      const left = await pool.query(
        `SELECT (SELECT count(*)::int FROM contests WHERE raw = 'planete naine') AS c,
                (SELECT count(*)::int FROM attempts WHERE raw = 'planete naine') AS a`,
      );
      expect(left.rows[0]).toEqual({ c: 0, a: 0 });
    });

    it('pas plus de 10 contestations par jour et par joueur', async () => {
      const c = client();
      await c.device();
      const ids: string[] = [];
      // Trois manches du jour × 7 questions : assez de questions pour 11 contestations.
      for (let round = 1; round <= 2; round++) {
        const p = (await c.post('/api/play', { round })).json<PlayView>();
        ids.push(p.playId);
        for (let i = 0; i < 7; i++) {
          await c.post(`/api/play/${p.playId}/answer`, { text: `inconnu ${round} ${i}` });
          t += 500;
          await c.post(`/api/play/${p.playId}/pass`);
          await c.post(`/api/play/${p.playId}/next`);
        }
      }
      const codes: number[] = [];
      for (const id of ids) {
        for (let pos = 1; pos <= 7 && codes.length < 11; pos++) {
          codes.push((await c.post(`/api/play/${id}/contest`, { position: pos })).statusCode);
        }
      }
      expect(codes.filter((x) => x === 200)).toHaveLength(10);
      expect(codes[10]).toBe(429);
    });

    async function firstQuestion(play: PlayView): Promise<string> {
      const { rows } = await pool.query<{ question_id: string }>(
        'SELECT question_id FROM play_answers WHERE play_id = $1 AND position = 1',
        [play.playId],
      );
      return rows[0]!.question_id;
    }
  },
);
