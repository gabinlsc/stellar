import type pg from 'pg';
import type { Db } from '../db/pool';
import { inTx } from './service';

/**
 * Droits RGPD du joueur : export de ses données (art. 15 et 20), effacement (art. 17), conservation limitée (art. 5).
 * Chaque fonctionnalité qui stocke une donnée personnelle s'enregistre ici (export, suppression, purge) : rien ne
 * peut être oublié par construction.
 */

/**
 * Un compte d'appareil sans visite depuis ce délai et sans session valide est inaccessible (cookie perdu, effacé ou
 * expiré) : il est supprimé. Les sessions durent 30 jours et se prolongent à chaque visite.
 */
export const ORPHAN_DEVICE_DAYS = 45;

export interface PrivacyPart {
  /** Section ajoutée à l'export. */
  export?: (db: Db, userId: string) => Promise<Record<string, unknown>>;
  /** Appelé dans la transaction de suppression, AVANT la suppression de la ligne `users`. */
  erase?: (tx: pg.PoolClient, userId: string) => Promise<void>;
  /** Purge périodique : renvoie le nombre de lignes traitées. */
  purge?: (db: Db) => Promise<number>;
}

export class PrivacyService {
  private readonly parts: PrivacyPart[] = [];

  constructor(private readonly db: Db) {}

  register(part: PrivacyPart): void {
    this.parts.push(part);
  }

  async export(userId: string): Promise<Record<string, unknown>> {
    const one = async <T extends object>(sql: string) =>
      (await this.db.query<T>(sql, [userId])).rows;
    const [account] = await one<Record<string, unknown>>(
      `SELECT id, kind, display_name, glsc_pid AS glsc_profile_id, created_at, last_seen_at
       FROM users WHERE id = $1`,
    );
    const out: Record<string, unknown> = {
      exportedAt: new Date().toISOString(),
      about:
        'Données de ton compte STELLAR (https://stellar.glsc.fr). Les crédits et apparences sont virtuels et ' +
        'n’ont aucune valeur. Questions : pro@glsc.fr.',
      account: account ?? null,
      sessions: await one(
        'SELECT created_at, expires_at FROM sessions WHERE user_id = $1 ORDER BY created_at',
      ),
    };
    for (const p of this.parts) if (p.export) Object.assign(out, await p.export(this.db, userId));
    return out;
  }

  /** Supprime le compte et tout ce qui le relie au joueur (une seule transaction). */
  async erase(userId: string): Promise<void> {
    await inTx(this.db, async (tx) => {
      const { rowCount } = await tx.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [userId]);
      if (!rowCount) return;
      for (const p of this.parts) if (p.erase) await p.erase(tx, userId);
      await tx.query('DELETE FROM users WHERE id = $1', [userId]); // sessions : ON DELETE CASCADE
    });
  }

  /** Conservation limitée : sessions expirées, comptes d'appareil inaccessibles, puis chaque module. */
  async purge(): Promise<Record<string, number>> {
    const sessions =
      (await this.db.query('DELETE FROM sessions WHERE expires_at <= now()')).rowCount ?? 0;
    const { rows } = await this.db.query<{ id: string }>(
      `SELECT u.id FROM users u
       WHERE u.kind = 'device' AND u.last_seen_at < now() - make_interval(days => $1)
         AND NOT EXISTS (SELECT 1 FROM sessions s WHERE s.user_id = u.id AND s.expires_at > now())
       LIMIT 500`,
      [ORPHAN_DEVICE_DAYS],
    );
    for (const r of rows) await this.erase(r.id);
    const out: Record<string, number> = { sessions, devices: rows.length };
    for (const [i, p] of this.parts.entries())
      if (p.purge) out[`part${i}`] = await p.purge(this.db);
    return out;
  }
}
