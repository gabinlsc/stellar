import { describe, expect, it } from 'vitest';
import { formatDateTime, formatInt } from './format';

describe('formats', () => {
  it('entiers à la française', () => {
    expect(formatInt(25_000_000_000).replace(/\s/g, ' ')).toBe('25 000 000 000');
    expect(formatInt(3.6)).toBe('4');
  });
  it('date et heure de Paris', () => {
    expect(formatDateTime('2026-12-06T23:30:00Z')).toMatch(/7 déc\. 2026.*00:30/);
  });
});
