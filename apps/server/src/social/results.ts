import { mkdir, open, appendFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type pg from 'pg';
import type { Db } from '../db/pool';

/** Format commun des jeux de glsc.fr (une ligne JSON par partie dans results.jsonl). */
export interface GameRecord {
  v: 1;
  /** Fin de la partie (secondes Unix). */
  t: number;
  game: 'stellar';
  /** `daily` : partie du jour (meilleure manche, classement définitif). `duel` : duel en temps réel. */
  mode: 'daily' | 'duel';
  players: {
    name: string;
    pid: string;
    bot: false;
    rank: number;
    won: boolean;
    /** Points de la partie (la distance affichée en découle). */
    score: number;
  }[];
}

/** Fin du fichier relue au démarrage : les lignes déjà écrites (identifiant) ne le sont jamais deux fois. */
const TAIL_BYTES = 256 * 1024;

/**
 * Résultats pour games.glsc.fr. Seuls les profils glsc.fr y figurent (jamais un compte d'appareil, jamais une partie
 * hors classement : archives, mode sans fin). Chaque résultat passe par une boîte d'envoi en base, écrite dans la
 * même transaction que ce qu'il raconte ; un écrivain unique l'ajoute ensuite au fichier, une seule fois (identifiant
 * `stellar:<n>` relu au redémarrage, y compris après un arrêt brutal entre l'écriture et sa confirmation).
 */
export class ResultsService {
  constructor(
    private readonly db: Db,
    private readonly file: string | undefined,
  ) {}

  get enabled(): boolean {
    return !!this.file;
  }

  /** Met un résultat en attente (dans la transaction de l'appelant). Renvoie son identifiant, ou null si désactivé. */
  async enqueue(tx: pg.PoolClient, rec: GameRecord): Promise<number | null> {
    if (!this.enabled || !rec.players.length) return null;
    const { rows } = await tx.query<{ id: string }>(
      'INSERT INTO results_outbox (record) VALUES ($1) RETURNING id',
      [rec],
    );
    return Number(rows[0]!.id);
  }

  /** Identifiants déjà présents en fin de fichier (reprise après un arrêt entre l'écriture et sa confirmation). */
  private async tail(): Promise<{ ids: number[]; endsWithNewline: boolean }> {
    let fh;
    try {
      fh = await open(this.file!, 'r');
    } catch {
      return { ids: [], endsWithNewline: true };
    }
    try {
      const { size } = await fh.stat();
      const len = Math.min(size, TAIL_BYTES);
      const buf = Buffer.alloc(len);
      await fh.read(buf, 0, len, size - len);
      const text = buf.toString('utf8');
      const ids: number[] = [];
      for (const m of text.matchAll(/"id":"stellar:(\d+)"/g)) ids.push(Number(m[1]));
      return { ids, endsWithNewline: len === 0 || text.endsWith('\n') };
    } finally {
      await fh.close();
    }
  }

  private recovered = false;

  /** Ajoute au fichier les résultats en attente, dans l'ordre. Renvoie le nombre de lignes écrites. */
  async flush(): Promise<number> {
    if (!this.enabled) return 0;
    await mkdir(dirname(this.file!), { recursive: true });
    if (!this.recovered) {
      const { ids, endsWithNewline } = await this.tail();
      if (ids.length)
        await this.db.query(
          'UPDATE results_outbox SET written_at = now() WHERE id = ANY($1::bigint[]) AND written_at IS NULL',
          [ids],
        );
      // Ligne coupée par un arrêt brutal : on la termine (elle est ignorée à la lecture, et réécrite entière).
      if (!endsWithNewline) await appendFile(this.file!, '\n');
      this.recovered = true;
    }
    let written = 0;
    for (;;) {
      const { rows } = await this.db.query<{ id: string; record: GameRecord }>(
        'SELECT id, record FROM results_outbox WHERE written_at IS NULL ORDER BY id LIMIT 500',
      );
      if (!rows.length) return written;
      const lines = rows
        .filter((r) => r.record.players?.length)
        .map(({ id, record }) => `${JSON.stringify({ ...record, id: `stellar:${id}` })}\n`);
      if (lines.length) await appendFile(this.file!, lines.join(''));
      await this.db.query(
        'UPDATE results_outbox SET written_at = now() WHERE id = ANY($1::bigint[])',
        [rows.map((r) => r.id)],
      );
      written += lines.length;
    }
  }

  /** RGPD : une fois écrits, les résultats n'ont plus à rester en base (30 jours au plus). */
  async purge(): Promise<number> {
    const { rowCount } = await this.db.query(
      `UPDATE results_outbox SET record = '{}' WHERE written_at < now() - interval '30 days' AND record <> '{}'`,
    );
    return rowCount ?? 0;
  }

  /** Suppression du compte : le joueur disparaît de la boîte d'envoi (ce qui n'est pas encore écrit ne le sera pas). */
  async erase(tx: pg.PoolClient, userId: string): Promise<void> {
    const { rows: me } = await tx.query<{ pid: string | null }>(
      'SELECT glsc_pid AS pid FROM users WHERE id = $1',
      [userId],
    );
    const pid = me[0]?.pid;
    if (!pid) return;
    const { rows } = await tx.query<{ id: string; record: GameRecord }>(
      `SELECT id, record FROM results_outbox
       WHERE record -> 'players' @> jsonb_build_array(jsonb_build_object('pid', $1::text)) FOR UPDATE`,
      [pid],
    );
    for (const r of rows) {
      const players = r.record.players.filter((p) => p.pid !== pid);
      await tx.query('UPDATE results_outbox SET record = $2 WHERE id = $1', [
        r.id,
        players.length ? { ...r.record, players } : {},
      ]);
    }
  }
}
