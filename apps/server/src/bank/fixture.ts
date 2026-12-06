import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { BankBatch, BankQuestion } from '@stellar/shared';
import { TEST_PREFIX } from './importer';

/**
 * Banque d'essai pour les tests et le développement : questions factices, toutes préfixées « [Test] », qui ont TOUTES
 * les mêmes bonnes réponses (des mots de l'espace) pour que les tests sachent quoi répondre. Elle ne sert jamais en
 * production : seule la vraie banque (dépôt privé) y est chargée.
 */
export const FIXTURE_ANSWERS = [
  'Astronaute',
  'Comète',
  'Étoile',
  'Galaxie',
  'Nébuleuse',
  'Planète',
  'Satellite',
  'Fusée',
  'Météorite',
  'Orbite',
  'Cratère',
  'Éclipse',
  'Quasar',
  'Pulsar',
  'Soleil',
  'Lune',
  'Jupiter',
  'Saturne',
  'Neptune',
  'Pluton',
  'Mercure',
  'Cosmos',
  'Univers',
  'Gravité',
  'Télescope',
  'Constellation',
  'Aurore',
  'Astéroïde',
  'Navette',
  'Capsule',
  'Sonde',
  'Hubble',
] as const;

const slug = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function fixtureQuestion(n: number): BankQuestion {
  return {
    id: `q9${String(n).padStart(5, '0')}`,
    theme: `essai-${n % 40}`,
    // 60 % faciles, 30 % moyennes, 10 % pointues.
    difficulty: n % 10 === 9 ? 3 : n % 10 >= 6 ? 2 : 1,
    prompt: `${TEST_PREFIX} Cite un mot de l’espace (n° ${n})`,
    answers: FIXTURE_ANSWERS.map((label, i) => ({
      id: slug(label),
      label,
      variants: label === 'Hubble' ? ['Télescope Hubble'] : [],
      // Rareté de départ décroissante : la première est très courante, la dernière très rare.
      share: Math.max(0.0005, Number((0.3 / (i + 1)).toFixed(4))),
      person: false,
    })),
    anecdote: `Anecdote d’essai n° ${n} : la lumière du Soleil met environ 8 minutes à nous parvenir.`,
    source: { title: 'Source d’essai', url: 'https://example.org/stellar-essai' },
    // Événement spatial : vrai/faux (bonne réponse : vrai) une question sur deux, QCM (bonne réponse : la première)
    // pour les autres.
    event:
      n % 2 === 0
        ? { kind: 'truefalse', prompt: `${TEST_PREFIX} Le Soleil est une étoile ?`, answer: true }
        : {
            kind: 'choice',
            prompt: `${TEST_PREFIX} Quelle planète est la plus proche du Soleil ?`,
            choices: ['Mercure', 'Vénus', 'Mars'],
            answer: 0,
          },
  };
}

export function fixtureBatch(count = 200, batch = 'lot-900', start = 0): BankBatch {
  return { batch, questions: Array.from({ length: count }, (_, i) => fixtureQuestion(start + i)) };
}

/** Écrit la banque d'essai dans `dir` (tests de bout en bout, développement). */
export async function writeFixtureBank(dir: string, count = 200): Promise<string> {
  await mkdir(dir, { recursive: true });
  const b = fixtureBatch(count);
  const file = join(dir, `${b.batch}.json`);
  await writeFile(file, JSON.stringify(b, null, 1));
  return file;
}
