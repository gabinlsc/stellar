import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type pg from 'pg';
import type { FastifyInstance } from 'fastify';
import type { MeResponse } from '@stellar/shared';
import { buildApp } from './app';
import { TestClient, fakeProfiles, glscSid } from './test-http';
import { TEST_DB, freshDb, testEnv } from './test-helpers';
import { ORPHAN_DEVICE_DAYS } from './users/privacy';

const PID_A = 'aaaaaaaaaaaaaaaa';
const PID_B = 'bbbbbbbbbbbbbbbb';
const PID_C = 'cccccccccccccccc';
const PID_ADMIN = 'adadadadadadadad';

describe.skipIf(!TEST_DB)('comptes : appareil, profils glsc.fr, fusion, admin, RGPD', () => {
  let pool: pg.Pool;
  let app: FastifyInstance;
  let n = 0;
  const client = () => new TestClient(app, `203.0.113.${(n++ % 250) + 1}`);
  const merged: [string, string][] = [];

  beforeAll(async () => {
    pool = await freshDb();
    app = await buildApp(testEnv({ PROFILES_URL: 'http://profiles:3301', ADMIN_PIDS: PID_ADMIN }), {
      db: pool,
      fetchImpl: fakeProfiles(
        { [PID_A]: 'Alice', [PID_B]: 'Bruno', [PID_C]: 'Chloe', [PID_ADMIN]: 'Gabin' },
        ['gabin'],
      ),
    });
    app.stellar.users.onMerge(async (_tx, from, into) => {
      merged.push([from, into]);
      await Promise.resolve();
    });
  });
  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it('anonyme : pas de compte, mais le lien vers les profils', async () => {
    const me = (await client().get('/api/me')).json<MeResponse>();
    expect(me.user).toBeNull();
    expect(me.glsc?.profileUrl).toMatch(/games\.glsc\.fr\/profil/);
  });

  it('sans compte : compte d’appareil, rien d’obligatoire, pseudo au hasard ou choisi et filtré', async () => {
    const c = client();
    const res = await c.post('/api/auth/device', {});
    expect(res.statusCode).toBe(201);
    const me = res.json<MeResponse>();
    expect(me.user).toMatchObject({ kind: 'device', admin: false });
    expect(me.user!.name).toMatch(/^Joueur-[0-9a-f]{6}$/);
    // Cookie de session : httpOnly, SameSite=Lax.
    const set = res.cookies.find((k) => k.name === 'stellar_sid');
    expect(set).toMatchObject({ httpOnly: true, sameSite: 'Lax', path: '/' });
    // Déjà connecté : pas de second compte.
    expect((await c.device()).id).toBe(me.user!.id);
    expect((await c.get('/api/me')).json<MeResponse>().user!.id).toBe(me.user!.id);

    expect((await client().post('/api/auth/device', { name: 'c0nnard' })).statusCode).toBe(400);
    const reserved = await client().post('/api/auth/device', { name: 'Gabin' });
    expect(reserved.statusCode).toBe(409);
    expect(reserved.json()).toMatchObject({ code: 'name_reserved' });
    expect((await client().device('Zoé')).name).toBe('Zoé');
  });

  it('renommer un compte d’appareil ; le pseudo d’un profil vient de glsc.fr', async () => {
    const c = client();
    await c.device();
    const ok = await c.patch('/api/me', { name: 'Comète' });
    expect(ok.json<MeResponse>().user!.name).toBe('Comète');
    expect((await c.patch('/api/me', { name: 'x' })).statusCode).toBe(400);
    expect((await client().patch('/api/me', { name: 'Personne' })).statusCode).toBe(401);

    const p = client();
    p.cookies.set('glsc_sid', glscSid(PID_C));
    await p.get('/api/me');
    const refused = await p.patch('/api/me', { name: 'Autre' });
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({ code: 'name_from_profile' });
  });

  it('profil glsc.fr : le compte d’appareil devient le profil et garde sa progression', async () => {
    const c = client();
    const device = await c.device();
    c.cookies.set('glsc_sid', glscSid(PID_A));
    const me = (await c.get('/api/me')).json<MeResponse>();
    expect(me.user).toMatchObject({ id: device.id, kind: 'profile', name: 'Alice' });
    // Nouvelle session émise : l'ancien jeton ne vaut plus rien.
    expect(c.cookies.get('stellar_sid')).toBeDefined();
  });

  it('profil déjà connu ailleurs : le compte de ce nouvel appareil y est fusionné puis supprimé', async () => {
    const first = client();
    first.cookies.set('glsc_sid', glscSid(PID_B));
    const profile = (await first.get('/api/me')).json<MeResponse>().user!;
    expect(profile).toMatchObject({ kind: 'profile', name: 'Bruno' });

    const phone = client();
    const device = await phone.device();
    phone.cookies.set('glsc_sid', glscSid(PID_B));
    const after = (await phone.get('/api/me')).json<MeResponse>().user!;
    expect(after.id).toBe(profile.id);
    expect(merged).toContainEqual([device.id, profile.id]);
    const { rowCount } = await pool.query('SELECT 1 FROM users WHERE id = $1', [device.id]);
    expect(rowCount).toBe(0);
  });

  it('deux onglets du même profil en même temps : un seul compte', async () => {
    const pid = 'dddddddddddddddd';
    const local = await buildApp(testEnv({ PROFILES_URL: 'http://profiles:3301' }), {
      db: pool,
      fetchImpl: fakeProfiles({ [pid]: 'Duo' }),
    });
    try {
      const tabs = Array.from({ length: 6 }, (_, i) => {
        const t = new TestClient(local, `198.51.100.${i + 1}`);
        t.cookies.set('glsc_sid', glscSid(pid));
        return t;
      });
      const ids = await Promise.all(
        tabs.map(async (t) => (await t.get('/api/me')).json<MeResponse>().user!.id),
      );
      expect(new Set(ids).size).toBe(1);
    } finally {
      await local.close();
    }
  });

  it('service de profils en panne : on continue comme appareil, sans erreur', async () => {
    const local = await buildApp(testEnv({ PROFILES_URL: 'http://profiles:3301' }), {
      db: pool,
      fetchImpl: () => Promise.reject(new Error('down')),
    });
    try {
      const c = new TestClient(local);
      const device = await c.device();
      c.cookies.set('glsc_sid', glscSid(PID_A));
      const me = (await c.get('/api/me')).json<MeResponse>();
      expect(me.user).toMatchObject({ id: device.id, kind: 'device' });
    } finally {
      await local.close();
    }
  });

  it('administration : profils de ADMIN_PIDS seulement', async () => {
    const anon = client();
    expect((await anon.get('/api/admin/me')).statusCode).toBe(401);
    const device = client();
    await device.device();
    expect((await device.get('/api/admin/me')).statusCode).toBe(403);
    const other = client();
    other.cookies.set('glsc_sid', glscSid(PID_C));
    await other.get('/api/me');
    expect((await other.get('/api/admin/me')).statusCode).toBe(403);

    const admin = client();
    admin.cookies.set('glsc_sid', glscSid(PID_ADMIN));
    const me = (await admin.get('/api/me')).json<MeResponse>();
    expect(me.user).toMatchObject({ admin: true, name: 'Gabin' });
    const res = await admin.get('/api/admin/me');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ admin: true, name: 'Gabin' });
  });

  it('CSRF : une requête d’une autre origine qui modifie l’état est refusée', async () => {
    const c = client();
    await c.device();
    const res = await c.call(
      'PATCH',
      '/api/me',
      { name: 'Pirate' },
      { origin: 'https://evil.example' },
    );
    expect(res.statusCode).toBe(403);
    const same = await c.call(
      'PATCH',
      '/api/me',
      { name: 'Polaris' },
      { origin: 'http://localhost:3000' },
    );
    expect(same.statusCode).toBe(200);
  });

  it('limite de création de comptes d’appareil par adresse IP', async () => {
    const ip = '192.0.2.77';
    let last = 0;
    for (let i = 0; i < 21; i++)
      last = (await new TestClient(app, ip).post('/api/auth/device')).statusCode;
    expect(last).toBe(429);
  });

  it('RGPD : export puis suppression du compte (confirmation par le pseudo)', async () => {
    const c = client();
    const u = await c.device('Vega');
    const exp = await c.get('/api/me/export');
    expect(exp.statusCode).toBe(200);
    expect(exp.headers['content-disposition']).toContain('stellar-mes-donnees.json');
    const data = exp.json<{ account: { id: string; display_name: string }; about: string }>();
    expect(data.account).toMatchObject({ id: u.id, display_name: 'Vega' });
    expect(data.about).toMatch(/aucune valeur/);

    expect((await c.del('/api/me', { confirm: 'vega' })).statusCode).toBe(422);
    expect((await c.del('/api/me', { confirm: 'Vega' })).statusCode).toBe(200);
    expect((await c.get('/api/me')).json<MeResponse>().user).toBeNull();
    const { rowCount } = await pool.query('SELECT 1 FROM users WHERE id = $1', [u.id]);
    expect(rowCount).toBe(0);
    expect((await c.get('/api/me/export')).statusCode).toBe(401);
  });

  it('déconnexion : la session est détruite', async () => {
    const c = client();
    await c.device();
    expect((await c.post('/api/auth/logout')).statusCode).toBe(200);
    expect((await c.get('/api/me')).json<MeResponse>().user).toBeNull();
  });

  it('conservation limitée : comptes d’appareil inaccessibles et sessions expirées purgés', async () => {
    const stale = client();
    const old = await stale.device();
    const kept = client();
    const alive = await kept.device();
    await pool.query(
      `UPDATE users SET last_seen_at = now() - make_interval(days => $2) WHERE id = $1`,
      [old.id, ORPHAN_DEVICE_DAYS + 1],
    );
    await pool.query(
      `UPDATE sessions SET expires_at = now() - interval '1 second' WHERE user_id = $1`,
      [old.id],
    );
    // Un compte ancien mais dont la session est encore valide est gardé.
    await pool.query(
      `UPDATE users SET last_seen_at = now() - make_interval(days => $2) WHERE id = $1`,
      [alive.id, ORPHAN_DEVICE_DAYS + 1],
    );
    const out = await app.stellar.privacy.purge();
    expect(out['sessions']).toBeGreaterThanOrEqual(1);
    expect(out['devices']).toBeGreaterThanOrEqual(1);
    expect((await pool.query('SELECT 1 FROM users WHERE id = $1', [old.id])).rowCount).toBe(0);
    expect((await pool.query('SELECT 1 FROM users WHERE id = $1', [alive.id])).rowCount).toBe(1);
  });
});
