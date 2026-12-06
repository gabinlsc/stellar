import { randomBytes } from 'node:crypto';
import type pg from 'pg';
import type { MeUser } from '@stellar/shared';
import type { Db } from '../db/pool';
import { AppError } from '../http-error';

type Queryable = Pick<pg.Pool, 'query'> | pg.PoolClient;

export interface UserRow {
  id: string;
  kind: 'device' | 'profile';
  display_name: string;
  glsc_pid: string | null;
  created_at: Date;
}

const USER_COLS = 'id, kind, display_name, glsc_pid, created_at';

export const randomGuestName = (): string => `Joueur-${randomBytes(3).toString('hex')}`;

/**
 * Fusion d'un compte d'appareil dans un profil qui a déjà son compte (connexion depuis un nouvel appareil). Chaque
 * module qui stocke de la progression s'enregistre ici et rapatrie ses données de `from` vers `into`, dans la
 * transaction de la connexion. Le compte `from` est supprimé juste après.
 */
export type MergeHook = (tx: pg.PoolClient, from: string, into: string) => Promise<void>;

/** Exécute `fn` dans une transaction (COMMIT, ou ROLLBACK si elle lève). */
export async function inTx<T>(db: Db, fn: (tx: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

export class UserService {
  private readonly mergeHooks: MergeHook[] = [];

  constructor(
    private readonly db: Db,
    /** Profils glsc.fr administrateurs (ADMIN_PIDS). */
    private readonly adminPids: readonly string[] = [],
  ) {}

  onMerge(hook: MergeHook): void {
    this.mergeHooks.push(hook);
  }

  isAdmin(u: Pick<UserRow, 'glsc_pid'> | null): boolean {
    return !!u?.glsc_pid && this.adminPids.includes(u.glsc_pid);
  }

  /** Nouveau compte d'appareil : on joue sans compte, la progression est liée à ce navigateur. */
  async createDevice(name: string | null): Promise<string> {
    const { rows } = await this.db.query<{ id: string }>(
      `INSERT INTO users (kind, display_name) VALUES ('device', $1) RETURNING id`,
      [name ?? randomGuestName()],
    );
    return rows[0]!.id;
  }

  /**
   * Connexion par le profil glsc.fr (déjà vérifié par le service de profils). Renvoie le compte à utiliser :
   *  - le compte déjà lié à ce profil ; s'il y a en plus un compte d'appareil en cours, sa progression y est
   *    fusionnée (modules enregistrés avec onMerge) puis il est supprimé ;
   *  - sinon, le compte d'appareil en cours devient ce profil et garde toute sa progression ;
   *  - sinon, un nouveau compte.
   * Le pseudo d'un profil suit toujours celui de games.glsc.fr.
   */
  async loginWithGlsc(
    profile: { pid: string; name: string },
    current: string | null,
  ): Promise<string> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await inTx(this.db, async (tx) => {
          const linked = await tx.query<{ id: string }>(
            `UPDATE users SET display_name = $2, last_seen_at = now() WHERE glsc_pid = $1 RETURNING id`,
            [profile.pid, profile.name],
          );
          const into = linked.rows[0]?.id;
          if (into) {
            if (current && current !== into) await this.mergeDevice(tx, current, into);
            return into;
          }
          if (current) {
            const adopted = await tx.query<{ id: string }>(
              `UPDATE users SET kind = 'profile', glsc_pid = $2, display_name = $3, last_seen_at = now()
               WHERE id = $1 AND kind = 'device' RETURNING id`,
              [current, profile.pid, profile.name],
            );
            if (adopted.rows[0]) return adopted.rows[0].id;
          }
          const { rows } = await tx.query<{ id: string }>(
            `INSERT INTO users (kind, display_name, glsc_pid) VALUES ('profile', $1, $2) RETURNING id`,
            [profile.name, profile.pid],
          );
          return rows[0]!.id;
        });
      } catch (err) {
        // Deux requêtes simultanées du même profil (deux onglets) : la seconde se heurte à l'unicité de glsc_pid,
        // on recommence et elle trouve le compte créé par la première.
        if ((err as { code?: string }).code === '23505' && attempt < 2) continue;
        throw err;
      }
    }
  }

  /** Fusionne un compte d'appareil dans `into` puis le supprime. Un autre profil n'est jamais fusionné. */
  private async mergeDevice(tx: pg.PoolClient, from: string, into: string): Promise<void> {
    const { rows } = await tx.query<{ kind: string }>(
      'SELECT kind FROM users WHERE id = $1 FOR UPDATE',
      [from],
    );
    if (rows[0]?.kind !== 'device') return;
    for (const hook of this.mergeHooks) await hook(tx, from, into);
    await tx.query('DELETE FROM users WHERE id = $1', [from]);
  }

  async get(userId: string, q: Queryable = this.db): Promise<UserRow | null> {
    const { rows } = await q.query<UserRow>(`SELECT ${USER_COLS} FROM users WHERE id = $1`, [
      userId,
    ]);
    return rows[0] ?? null;
  }

  async touchSeen(userId: string): Promise<void> {
    await this.db.query(
      `UPDATE users SET last_seen_at = now() WHERE id = $1 AND last_seen_at < now() - interval '5 minutes'`,
      [userId],
    );
  }

  /** Renomme un compte d'appareil (le pseudo d'un profil vient de games.glsc.fr). */
  async rename(userId: string, name: string): Promise<void> {
    const { rowCount } = await this.db.query(
      `UPDATE users SET display_name = $2 WHERE id = $1 AND kind = 'device'`,
      [userId, name],
    );
    if (!rowCount)
      throw new AppError(
        409,
        'ton pseudo est celui de ton profil glsc.fr : change-le sur games.glsc.fr/profil',
        'name_from_profile',
      );
  }

  toMe(u: UserRow): MeUser {
    return {
      id: u.id,
      name: u.display_name,
      kind: u.kind,
      admin: this.isAdmin(u),
      createdAt: u.created_at.toISOString(),
    };
  }
}
