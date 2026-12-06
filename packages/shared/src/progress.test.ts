import { describe, expect, it } from 'vitest';
import { CARDS, CARD_KINDS, cardsUnlocked } from './collection';
import {
  ACHIEVEMENTS,
  CHEST_PRICE,
  DEFAULT_SKIN,
  QUESTS,
  QUESTS_PER_DAY,
  SKINS,
  SKIN_PRICE,
  achievementsEarned,
  drawChest,
  questViews,
  questsOf,
  rareRun,
  roundCredits,
  shareText,
  skinById,
  tierRank,
  type DayStats,
  type LifetimeStats,
} from './progress';
import { addDays } from './time';
import { VOYAGER_KM, ZONES } from './scoring';

const empty: LifetimeStats = {
  rounds: 0,
  days: 0,
  bestScore: 0,
  tiers: {},
  perfectRounds: 0,
  bestRareRun: 0,
  eventsWon: 0,
  lastSecond: 0,
  contestsAccepted: 0,
  totalKm: 0,
};
const maxed: LifetimeStats = {
  rounds: 1000,
  days: 1000,
  bestScore: 100_000,
  tiers: {
    satellite: 1,
    comete: 1,
    nebuleuse: 1,
    pulsar: 100,
    supernova: 1,
    'trou-noir': 1,
    wow: 1,
  },
  perfectRounds: 1,
  bestRareRun: 7,
  eventsWon: 100,
  lastSecond: 100,
  contestsAccepted: 1,
  totalKm: 10 * VOYAGER_KM,
};

describe('quêtes du jour', () => {
  it('trois quêtes différentes, les mêmes pour tous, qui changent d’un jour à l’autre', () => {
    const seen = new Set<string>();
    let day = '2027-01-01';
    for (let i = 0; i < 400; i++) {
      const q = questsOf(day);
      expect(q).toHaveLength(QUESTS_PER_DAY);
      expect(new Set(q.map((x) => x.id)).size).toBe(QUESTS_PER_DAY);
      expect(questsOf(day).map((x) => x.id)).toEqual(q.map((x) => x.id));
      for (const x of q) seen.add(x.id);
      day = addDays(day, 1);
    }
    // Sur plus d'un an, toutes les quêtes finissent par sortir.
    expect(seen.size).toBe(QUESTS.length);
  });

  it('avancement et quêtes accomplies', () => {
    const day: DayStats = {
      rounds: [
        {
          score: 1700,
          tiers: ['pulsar', 'supernova', null, 'satellite', 'comete', 'pulsar', 'pulsar'],
          lastSecond: 1,
          eventWon: true,
        },
        {
          score: 300,
          tiers: [
            'satellite',
            'satellite',
            'satellite',
            'satellite',
            'satellite',
            'satellite',
            'satellite',
          ],
          lastSecond: 0,
          eventWon: false,
        },
      ],
    };
    const progress = Object.fromEntries(QUESTS.map((q) => [q.id, q.progress(day)]));
    expect(progress).toEqual({
      'trois-manches': 2,
      lune: 1,
      mars: 1,
      'une-rare': 4,
      'trois-rares': 4,
      supernova: 1,
      'derniere-seconde': 1,
      evenement: 1,
      'quinze-reponses': 13,
      'sans-faute': 1,
      serie: 2,
    });
    const none = Object.fromEntries(QUESTS.map((q) => [q.id, q.progress({ rounds: [] })]));
    expect(Object.values(none).every((v) => v === 0)).toBe(true);

    const v = questViews('2027-01-01', { rounds: [] }, new Set());
    expect(v.every((q) => !q.done && q.progress === 0 && q.reward > 0)).toBe(true);
    // Une quête acquise le reste, même si les raretés changent au recalcul.
    const done = questViews('2027-01-01', { rounds: [] }, new Set([v[0]!.id]));
    expect(done[0]).toMatchObject({ done: true, progress: done[0]!.goal });
    const full = questViews('2027-01-01', day, new Set());
    for (const q of full) expect(q.progress).toBeLessThanOrEqual(q.goal);
  });

  it('séries de réponses rares', () => {
    expect(rareRun([])).toBe(0);
    expect(rareRun(['pulsar', 'wow', null, 'trou-noir'])).toBe(2);
    expect(tierRank('satellite')).toBe(0);
    expect(tierRank('wow')).toBe(6);
  });
});

describe('succès', () => {
  it('aucun au départ, tous au maximum', () => {
    expect(achievementsEarned(empty)).toEqual([]);
    expect(achievementsEarned(maxed)).toEqual(ACHIEVEMENTS.map((a) => a.id));
    expect(new Set(ACHIEVEMENTS.map((a) => a.id)).size).toBe(ACHIEVEMENTS.length);
    expect(ACHIEVEMENTS.every((a) => a.reward > 0)).toBe(true);
  });
  it('un succès de rareté compte aussi les niveaux plus rares', () => {
    expect(achievementsEarned({ ...empty, tiers: { wow: 1 } })).toEqual([
      'pulsar',
      'supernova',
      'trou-noir',
      'wow',
    ]);
    expect(
      achievementsEarned({ ...empty, bestScore: ZONES.find((z) => z.id === 'mars')!.score }),
    ).toEqual(['lune', 'mars']);
  });
});

describe('crédits et apparences', () => {
  it('crédits d’une manche : 10 à 80', () => {
    expect(roundCredits(0)).toBe(10);
    expect(roundCredits(-5)).toBe(10);
    expect(roundCredits(950)).toBe(19);
    expect(roundCredits(1e9)).toBe(80);
  });
  it('apparences : identifiants uniques, apparence par défaut, prix', () => {
    expect(new Set(SKINS.map((s) => s.id)).size).toBe(SKINS.length);
    expect(skinById(DEFAULT_SKIN).id).toBe(DEFAULT_SKIN);
    expect(skinById('inconnue').id).toBe(DEFAULT_SKIN);
    expect(SKIN_PRICE.commune).toBeLessThan(SKIN_PRICE.legendaire);
    expect(CHEST_PRICE).toBeGreaterThan(SKIN_PRICE.commune);
  });
  it('coffre : jamais une apparence déjà possédée, toutes atteignables', () => {
    const owned = new Set([DEFAULT_SKIN]);
    expect(drawChest(owned, 0)?.id).not.toBe(DEFAULT_SKIN);
    const got = new Set<string>();
    for (let i = 0; i < 1000; i++) got.add(drawChest(owned, i / 1000)!.id);
    expect(got.size).toBe(SKINS.length - 1);
    expect(drawChest(new Set(SKINS.map((s) => s.id)), 0.5)).toBeNull();
  });
});

describe('partage', () => {
  it('grille d’emojis, distance, jamais une réponse', () => {
    const text = shareText(
      '2027-01-05',
      2,
      1700,
      ['satellite', 'wow', null, 'trou-noir', 'pulsar', 'comete', 'nebuleuse'],
      'https://stellar.glsc.fr',
    );
    expect(text.split('\n')).toEqual([
      'STELLAR · 5 janv. · manche 2',
      '🛰️📡⬛🕳️💫☄️🌌',
      expect.stringMatching(/^🚀 .+ km · Mars$/),
      'https://stellar.glsc.fr',
    ]);
    expect(shareText('2027-01-05', 1, 0, [], 'u').split('\n')[2]).toBe('🚀 0 km');
  });
});

describe('collection', () => {
  it('fiches uniques, sourcées, rangées par famille', () => {
    expect(new Set(CARDS.map((c) => c.id)).size).toBe(CARDS.length);
    for (const c of CARDS) {
      expect(c.kind in CARD_KINDS).toBe(true);
      expect(c.source.url).toMatch(/^https:\/\//);
      expect(c.fact.length).toBeGreaterThan(20);
    }
  });
  it('rien au départ, tout au maximum', () => {
    expect(cardsUnlocked(empty)).toEqual([]);
    expect(cardsUnlocked(maxed)).toEqual(CARDS.map((c) => c.id));
    expect(cardsUnlocked({ ...empty, rounds: 1 })).toEqual(['soleil']);
  });
});
