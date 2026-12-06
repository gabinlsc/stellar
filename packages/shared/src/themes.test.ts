import { describe, expect, it } from 'vitest';
import { THEME_RE } from './bank';
import { THEMES } from './themes';

describe('thèmes', () => {
  it('au moins 100 thèmes, identifiants valides, noms uniques', () => {
    const ids = Object.keys(THEMES);
    expect(ids.length).toBeGreaterThanOrEqual(100);
    for (const id of ids) expect(id).toMatch(THEME_RE);
    expect(new Set(Object.values(THEMES)).size).toBe(ids.length);
  });
});
