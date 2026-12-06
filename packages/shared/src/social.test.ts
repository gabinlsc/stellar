import { describe, expect, it } from 'vitest';
import {
  LEAGUE_CODE_ALPHABET,
  PERIODS,
  createLeagueSchema,
  joinLeagueSchema,
  leaderboardQuerySchema,
  skinSchema,
} from './social';

describe('schémas du social', () => {
  it('classement : période, jour et ligue facultatifs', () => {
    expect(leaderboardQuerySchema.parse({})).toMatchObject({ period: 'day' });
    for (const period of PERIODS) {
      expect(leaderboardQuerySchema.parse({ period }).period).toBe(period);
    }
    expect(leaderboardQuerySchema.safeParse({ period: 'year' }).success).toBe(false);
    expect(leaderboardQuerySchema.safeParse({ league: 'ABC12' }).success).toBe(false);
    expect(leaderboardQuerySchema.safeParse({ league: 'abc234' }).success).toBe(true);
    expect(leaderboardQuerySchema.safeParse({ day: '2026-13-40x' }).success).toBe(false);
  });

  it('ligues et vaisseaux : longueurs bornées', () => {
    expect(createLeagueSchema.safeParse({ name: 'x'.repeat(41) }).success).toBe(false);
    expect(joinLeagueSchema.safeParse({ code: 'ABCDEF' }).success).toBe(true);
    expect(skinSchema.safeParse({ skin: '' }).success).toBe(false);
  });

  it('alphabet des codes sans caractères ambigus', () => {
    expect(LEAGUE_CODE_ALPHABET).not.toMatch(/[01IO]/);
    expect(new Set(LEAGUE_CODE_ALPHABET).size).toBe(LEAGUE_CODE_ALPHABET.length);
  });
});
