import { createHash } from 'node:crypto';
import { buildMatcher, type AcceptedAnswer, type Matcher } from '@stellar/shared';
import type { Db } from '../db/pool';

/** Identifiant d'une réponse ajoutée par la modération (stable pour une clé donnée). */
export const moderatedAnswerId = (key: string): string =>
  `mod-${createHash('sha256').update(key).digest('hex').slice(0, 10)}`;

export interface AnswerBook {
  matcher: Matcher;
  labels: Map<string, string>;
}

interface Cached extends AnswerBook {
  rev: string;
}

/**
 * Réponses acceptées d'une question : celles de la banque, plus celles acceptées par la modération (nouvelle réponse,
 * ou autre écriture d'une réponse existante). Gardées en mémoire tant que la question et ses décisions ne changent
 * pas. Ne quittent jamais le serveur, sauf vers l'administration.
 */
export class AnswerBooks {
  private readonly cache = new Map<string, Cached>();

  async get(db: Pick<Db, 'query'>, questionId: string): Promise<AnswerBook> {
    const { rows } = await db.query<{ content_hash: string; mod_rev: number }>(
      'SELECT content_hash, mod_rev FROM questions WHERE id = $1',
      [questionId],
    );
    const rev = `${rows[0]!.content_hash}:${rows[0]!.mod_rev}`;
    const hit = this.cache.get(questionId);
    if (hit?.rev === rev) return hit;

    const bank = (
      await db.query<{ id: string; label: string; variants: string[]; person: boolean }>(
        `SELECT id, label, variants, person FROM question_answers
         WHERE question_id = $1 AND NOT retired AND id NOT LIKE 'mod-%'`,
        [questionId],
      )
    ).rows;
    const moderated = (
      await db.query<{ id: string; label: string; key: string; attached: boolean }>(
        `SELECT d.answer_id AS id, d.label, d.key, (d.answer_id NOT LIKE 'mod-%') AS attached
         FROM moderation_decisions d WHERE d.question_id = $1 AND d.decision = 'accept' ORDER BY d.decided_at`,
        [questionId],
      )
    ).rows;

    // La banque a toujours le dernier mot : une décision qui recouvre une réponse de la banque (ajoutée depuis dans
    // le dépôt) est ignorée, sinon les deux se contrediraient (réponse ambiguë).
    const bankMatcher = buildMatcher(bank);
    const answers: (AcceptedAnswer & { variants: string[] })[] = bank.map((a) => ({
      ...a,
      variants: [...a.variants],
    }));
    const byId = new Map(answers.map((a) => [a.id, a]));
    for (const m of moderated) {
      const hit = bankMatcher.match(m.key);
      if (hit.status === 'match' && !hit.fuzzy) continue;
      if (m.attached) {
        byId.get(m.id)?.variants.push(m.key, m.label);
      } else if (!byId.has(m.id)) {
        const a = { id: m.id, label: m.label, variants: [m.key], person: false };
        answers.push(a);
        byId.set(a.id, a);
      }
    }
    const entry: Cached = {
      rev,
      matcher: buildMatcher(answers),
      labels: new Map(answers.map((a) => [a.id, a.label])),
    };
    if (this.cache.size > 2_000) this.cache.clear();
    this.cache.set(questionId, entry);
    return entry;
  }
}
