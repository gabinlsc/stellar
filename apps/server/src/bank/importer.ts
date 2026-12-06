import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { bankBatchSchema, type BankBatch, type BankQuestion } from '@stellar/shared';
import type { Db } from '../db/pool';
import { inTx } from '../users/service';

/** Préfixe des questions de la banque d'essai : seules celles-ci peuvent être validées sans passer par l'admin. */
export const TEST_PREFIX = '[Test]';

export interface ImportReport {
  files: number;
  batches: number;
  questions: number;
  /** Questions nouvelles ou modifiées. */
  changed: number;
  /** Questions retirées (absentes des fichiers). */
  retired: number;
  /** Lots validés d'office (banque d'essai uniquement). */
  autoApproved: string[];
}

const hashOf = (q: BankQuestion): string =>
  createHash('sha256').update(JSON.stringify(q)).digest('hex');

/** Lit et valide tous les lots d'un dossier. Une erreur dans un fichier arrête tout : rien n'est importé à moitié. */
export async function readBank(dir: string): Promise<BankBatch[]> {
  const names = (await readdir(dir)).filter((f) => /^lot-\d{3}\.json$/.test(f)).sort();
  const batches: BankBatch[] = [];
  const seen = new Map<string, string>();
  for (const name of names) {
    const raw: unknown = JSON.parse(await readFile(join(dir, name), 'utf8'));
    const parsed = bankBatchSchema.safeParse(raw);
    if (!parsed.success) {
      const issue = parsed.error.issues[0]!;
      throw new Error(`${name} : ${issue.path.join('.')} : ${issue.message}`);
    }
    if (`${parsed.data.batch}.json` !== name)
      throw new Error(`${name} : le lot s'appelle ${parsed.data.batch}`);
    for (const q of parsed.data.questions) {
      const other = seen.get(q.id);
      if (other) throw new Error(`${name} : ${q.id} déjà présente dans ${other}`);
      seen.set(q.id, name);
      const ids = new Set(q.answers.map((a) => a.id));
      if (ids.size !== q.answers.length)
        throw new Error(`${name} : ${q.id} : identifiants de réponse en double`);
    }
    batches.push(parsed.data);
  }
  return batches;
}

/**
 * Importe la banque (idempotent) : nouvelles questions ajoutées, questions modifiées mises à jour, questions absentes
 * retirées des parties à venir. Le statut de validation d'un lot est conservé d'un import à l'autre.
 */
export async function importBank(
  db: Db,
  batches: readonly BankBatch[],
  opts: { autoApproveTest?: boolean } = {},
): Promise<ImportReport> {
  const report: ImportReport = {
    files: batches.length,
    batches: batches.length,
    questions: 0,
    changed: 0,
    retired: 0,
    autoApproved: [],
  };
  await inTx(db, async (tx) => {
    const known = new Map(
      (
        await tx.query<{ id: string; content_hash: string; retired: boolean }>(
          'SELECT id, content_hash, retired FROM questions',
        )
      ).rows.map((r) => [r.id, r]),
    );
    const present = new Set<string>();
    for (const b of batches) {
      const isTest = b.questions.every((q) => q.prompt.startsWith(TEST_PREFIX));
      const approve = !!opts.autoApproveTest && isTest;
      const { rows } = await tx.query<{ status: string }>(
        `INSERT INTO question_batches (batch, status, reviewed_at)
         VALUES ($1, $2, CASE WHEN $2 = 'approved' THEN now() END)
         ON CONFLICT (batch) DO UPDATE SET
           status = CASE WHEN $2 = 'approved' THEN 'approved' ELSE question_batches.status END
         RETURNING status`,
        [b.batch, approve ? 'approved' : 'pending'],
      );
      if (approve && rows[0]!.status === 'approved') report.autoApproved.push(b.batch);
      for (const q of b.questions) {
        report.questions++;
        present.add(q.id);
        const hash = hashOf(q);
        const prev = known.get(q.id);
        if (prev && prev.content_hash === hash && !prev.retired) continue;
        report.changed++;
        await tx.query(
          `INSERT INTO questions (id, batch, theme, difficulty, prompt, anecdote, source_title, source_url, event,
                                  content_hash)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
           ON CONFLICT (id) DO UPDATE SET
             batch = EXCLUDED.batch, theme = EXCLUDED.theme, difficulty = EXCLUDED.difficulty,
             prompt = EXCLUDED.prompt, anecdote = EXCLUDED.anecdote, source_title = EXCLUDED.source_title,
             source_url = EXCLUDED.source_url, event = EXCLUDED.event, content_hash = EXCLUDED.content_hash,
             retired = false, updated_at = now()`,
          [
            q.id,
            b.batch,
            q.theme,
            q.difficulty,
            q.prompt,
            q.anecdote,
            q.source.title,
            q.source.url,
            q.event ? JSON.stringify(q.event) : null,
            hash,
          ],
        );
        // Réponses : mises à jour ; celles qui disparaissent sont retirées (gardées pour l'historique des parties).
        await tx.query(
          `INSERT INTO question_answers (question_id, id, label, variants, prior_share, person, retired)
           SELECT $1, a.id, a.label, a.variants, a.share, a.person, false
           FROM jsonb_to_recordset($2::jsonb) AS a(id text, label text, variants text[], share real, person boolean)
           ON CONFLICT (question_id, id) DO UPDATE SET
             label = EXCLUDED.label, variants = EXCLUDED.variants, prior_share = EXCLUDED.prior_share,
             person = EXCLUDED.person, retired = false`,
          [q.id, JSON.stringify(q.answers)],
        );
        await tx.query(
          `UPDATE question_answers SET retired = true
           WHERE question_id = $1 AND NOT (id = ANY($2::text[])) AND id NOT LIKE 'mod-%'`,
          [q.id, q.answers.map((a) => a.id)],
        );
      }
    }
    for (const [id, row] of known) {
      if (present.has(id) || row.retired) continue;
      await tx.query('UPDATE questions SET retired = true, updated_at = now() WHERE id = $1', [id]);
      report.retired++;
    }
  });
  return report;
}
