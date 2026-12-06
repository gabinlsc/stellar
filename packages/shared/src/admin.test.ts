import { describe, expect, it } from 'vitest';
import { batchDecisionSchema, excludeSchema, moderationDecisionSchema } from './admin';

describe('schémas de l’administration', () => {
  it('décision de lot et exclusion', () => {
    expect(batchDecisionSchema.parse({ status: 'approved' }).status).toBe('approved');
    expect(batchDecisionSchema.safeParse({ status: 'maybe' }).success).toBe(false);
    expect(excludeSchema.safeParse({ excluded: 'oui' }).success).toBe(false);
  });

  it('modération : refus simple, acceptation avec libellé', () => {
    expect(
      moderationDecisionSchema.parse({ questionId: 'q000001', key: 'hubble', decision: 'reject' }),
    ).toMatchObject({ decision: 'reject' });
    const ok = moderationDecisionSchema.parse({
      questionId: 'q000001',
      key: 'hubble',
      decision: 'accept',
      answerId: null,
      label: '  Hubble  ',
    });
    expect(ok).toMatchObject({ decision: 'accept', label: 'Hubble' });
    expect(
      moderationDecisionSchema.safeParse({ questionId: 'q1', key: '', decision: 'reject' }).success,
    ).toBe(false);
    expect(
      moderationDecisionSchema.safeParse({ questionId: 'q1', key: 'x', decision: 'accept' })
        .success,
    ).toBe(false);
  });
});
