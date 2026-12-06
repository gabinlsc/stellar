import { mkdtemp, readFile, appendFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type pg from 'pg';
import { ResultsService, type GameRecord } from './social/results';
import { TEST_DB, freshDb } from './test-helpers';
import { inTx } from './users/service';

const rec = (pid: string, score: number, mode: GameRecord['mode'] = 'daily'): GameRecord => ({
  v: 1,
  t: 1_800_000_000,
  game: 'stellar',
  mode,
  players: [{ name: `P${pid.slice(0, 2)}`, pid, bot: false, rank: 1, won: true, score }],
});

const lines = async (file: string) =>
  (await readFile(file, 'utf8'))
    .split('\n')
    .filter(Boolean)
    .map((l) => {
      try {
        return JSON.parse(l) as GameRecord & { id: string };
      } catch {
        return null;
      }
    });

describe.skipIf(!TEST_DB)('results.jsonl (boîte d’envoi)', () => {
  let pool: pg.Pool;
  let file: string;
  beforeAll(async () => {
    pool = await freshDb();
    file = join(await mkdtemp(join(tmpdir(), 'stellar-results-')), 'stellar', 'results.jsonl');
  });
  afterAll(async () => {
    await pool.end();
  });

  it('désactivé sans fichier : rien n’est mis en attente', async () => {
    const off = new ResultsService(pool, undefined);
    expect(off.enabled).toBe(false);
    expect(await inTx(pool, (tx) => off.enqueue(tx, rec('aaaaaaaaaaaaaaaa', 10)))).toBeNull();
    expect(await off.flush()).toBe(0);
  });

  it('une ligne par résultat, une seule fois ; transaction annulée = rien', async () => {
    const results = new ResultsService(pool, file);
    await inTx(pool, (tx) => results.enqueue(tx, rec('aaaaaaaaaaaaaaaa', 120)));
    await expect(
      inTx(pool, async (tx) => {
        await results.enqueue(tx, rec('bbbbbbbbbbbbbbbb', 999));
        throw new Error('annulée');
      }),
    ).rejects.toThrow('annulée');
    expect(
      await inTx(pool, (tx) => results.enqueue(tx, { ...rec('c'.repeat(16), 1), players: [] })),
    ).toBeNull();
    expect(await results.flush()).toBe(1);
    expect(await results.flush()).toBe(0);
    const out = await lines(file);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ v: 1, game: 'stellar', mode: 'daily' });
    expect(out[0]!.id).toMatch(/^stellar:\d+$/);
    expect(out[0]!.players[0]).toMatchObject({ pid: 'aaaaaaaaaaaaaaaa', score: 120, bot: false });
  });

  it('arrêt brutal entre l’écriture et sa confirmation : jamais deux fois ; ligne coupée terminée', async () => {
    const results = new ResultsService(pool, file);
    await inTx(pool, (tx) => results.enqueue(tx, rec('dddddddddddddddd', 50, 'duel')));
    expect(await results.flush()).toBe(1);
    // Simule l'arrêt : la ligne est dans le fichier mais la base ne le sait pas.
    const { rows } = await pool.query<{ id: string }>(
      'SELECT id FROM results_outbox ORDER BY id DESC LIMIT 1',
    );
    await pool.query('UPDATE results_outbox SET written_at = NULL WHERE id = $1', [rows[0]!.id]);
    await appendFile(file, '{"v":1,"coupé');
    const restarted = new ResultsService(pool, file);
    expect(await restarted.flush()).toBe(0);
    await inTx(pool, (tx) => restarted.enqueue(tx, rec('eeeeeeeeeeeeeeee', 7)));
    expect(await restarted.flush()).toBe(1);
    const out = await lines(file);
    const ids = out.filter(Boolean).map((r) => r!.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(out.filter((r) => r === null)).toHaveLength(1); // la ligne coupée, ignorée à la lecture
    expect(out.at(-1)!.players[0]!.pid).toBe('eeeeeeeeeeeeeeee');
  });

  it('suppression de compte : le joueur disparaît de ce qui n’est pas encore écrit', async () => {
    await writeFile(file, '');
    const results = new ResultsService(pool, file);
    const { rows } = await pool.query<{ id: string }>(
      `INSERT INTO users (kind, display_name, glsc_pid) VALUES ('profile', 'Zed', 'ffffffffffffffff') RETURNING id`,
    );
    const duel: GameRecord = {
      ...rec('ffffffffffffffff', 10, 'duel'),
      players: [
        { name: 'Zed', pid: 'ffffffffffffffff', bot: false, rank: 1, won: true, score: 10 },
        { name: 'Ann', pid: '1111111111111111', bot: false, rank: 2, won: false, score: 4 },
      ],
    };
    await inTx(pool, (tx) => results.enqueue(tx, duel));
    await inTx(pool, (tx) => results.enqueue(tx, rec('ffffffffffffffff', 3)));
    await inTx(pool, (tx) => results.erase(tx, rows[0]!.id));
    // Compte d'appareil (sans profil) : rien à faire.
    const dev = await pool.query<{ id: string }>(
      `INSERT INTO users (kind, display_name) VALUES ('device', 'Dev') RETURNING id`,
    );
    await inTx(pool, (tx) => results.erase(tx, dev.rows[0]!.id));
    expect(await results.flush()).toBe(1);
    const out = await lines(file);
    expect(out).toHaveLength(1);
    expect(out[0]!.players.map((p) => p.pid)).toEqual(['1111111111111111']);
  });

  it('conservation : contenu effacé 30 jours après l’écriture', async () => {
    const results = new ResultsService(pool, file);
    await pool.query(
      `UPDATE results_outbox SET written_at = now() - interval '31 days' WHERE written_at IS NOT NULL`,
    );
    expect(await results.purge()).toBeGreaterThan(0);
    expect(await results.purge()).toBe(0);
  });
});
