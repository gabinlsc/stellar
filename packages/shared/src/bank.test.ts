import { describe, expect, it } from 'vitest';
import { MIN_ANSWERS, bankBatchSchema, bankEventSchema, bankQuestionSchema } from './bank';

const answers = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: `rep-${i}`, label: `Réponse ${i}`, share: 0.01 }));

const question = (over: Record<string, unknown> = {}) => ({
  id: 'q000001',
  theme: 'astronomie',
  difficulty: 1,
  prompt: 'Cite une planète du Système solaire',
  answers: answers(MIN_ANSWERS),
  anecdote: 'Une journée sur Vénus dure plus longtemps que son année.',
  source: { title: 'NASA', url: 'https://science.nasa.gov/venus/' },
  ...over,
});

describe('format de la banque', () => {
  it('une question valide, avec valeurs par défaut', () => {
    const q = bankQuestionSchema.parse(question());
    expect(q.answers[0]).toEqual({
      id: 'rep-0',
      label: 'Réponse 0',
      share: 0.01,
      variants: [],
      person: false,
    });
    expect(
      bankBatchSchema.parse({ batch: 'lot-001', questions: [question()] }).questions,
    ).toHaveLength(1);
  });

  it.each([
    ['identifiant', { id: 'q12' }],
    ['thème', { theme: 'Astro Nomie' }],
    ['difficulté', { difficulty: 4 }],
    ['trop peu de réponses', { answers: answers(MIN_ANSWERS - 1) }],
    ['énoncé trop court', { prompt: 'Cite' }],
    ['caractère de contrôle', { prompt: 'Cite une\u0007 planète' }],
    ['source non https', { source: { title: 'NASA', url: 'http://nasa.gov' } }],
    ['rareté nulle', { answers: answers(MIN_ANSWERS).map((a) => ({ ...a, share: 0 })) }],
    [
      'identifiant de réponse',
      { answers: answers(MIN_ANSWERS).map((a) => ({ ...a, id: 'Rep 1' })) },
    ],
  ])('refuse : %s', (_, over) => {
    expect(bankQuestionSchema.safeParse(question(over)).success).toBe(false);
  });

  it('événements : vrai/faux et QCM', () => {
    expect(
      bankEventSchema.safeParse({ kind: 'truefalse', prompt: 'Mars a deux lunes ?', answer: true })
        .success,
    ).toBe(true);
    const choice = {
      kind: 'choice',
      prompt: 'Combien de lunes a Mars ?',
      choices: ['0', '1', '2'],
      answer: 2,
    };
    expect(bankEventSchema.safeParse(choice).success).toBe(true);
    expect(bankEventSchema.safeParse({ ...choice, answer: 3 }).success).toBe(false);
    expect(bankEventSchema.safeParse({ ...choice, choices: ['A', 'a', 'B'] }).success).toBe(false);
    expect(bankQuestionSchema.safeParse(question({ event: choice })).success).toBe(true);
  });

  it('lot : nom et taille', () => {
    expect(bankBatchSchema.safeParse({ batch: 'lot-1', questions: [question()] }).success).toBe(
      false,
    );
    expect(bankBatchSchema.safeParse({ batch: 'lot-002', questions: [] }).success).toBe(false);
  });
});
