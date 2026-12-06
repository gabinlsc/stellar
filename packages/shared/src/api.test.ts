import { describe, expect, it } from 'vitest';
import { deleteAccountSchema, deviceSchema, renameSchema } from './api';

describe('contrats de l’API', () => {
  it('entrée sans compte : pseudo facultatif et borné', () => {
    expect(deviceSchema.safeParse({}).success).toBe(true);
    expect(deviceSchema.safeParse({ name: 'Ana' }).success).toBe(true);
    expect(deviceSchema.safeParse({ name: 'x'.repeat(41) }).success).toBe(false);
    expect(deviceSchema.safeParse({ name: 3 }).success).toBe(false);
  });

  it('renommage et suppression', () => {
    expect(renameSchema.safeParse({ name: 'Bob' }).success).toBe(true);
    expect(renameSchema.safeParse({}).success).toBe(false);
    expect(deleteAccountSchema.safeParse({ confirm: 'Bob' }).success).toBe(true);
    expect(deleteAccountSchema.safeParse({}).success).toBe(false);
  });
});
