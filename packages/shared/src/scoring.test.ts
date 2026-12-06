import { describe, expect, it } from 'vitest';
import {
  EVENT_BONUS,
  PRIOR_WEIGHT,
  TIERS,
  VOYAGER_KM,
  WOW_BONUS,
  WOW_MIN_PLAYERS,
  ZONES,
  answerPoints,
  formatKm,
  longestRareRun,
  rarityShare,
  scoreDay,
  scoreRound,
  scoreToKm,
  streakBonus,
  tierLabel,
  tierOf,
  zoneOf,
  type ScoredAnswer,
} from './scoring';

const ans = (share: number | null, lastSecond = false): ScoredAnswer => ({
  share,
  tier: share === null ? null : tierOf(share, 100),
  lastSecond,
});

describe('rareté', () => {
  it('premier joueur : seule l’estimation de départ compte', () => {
    expect(rarityShare(1, 1, 0.25)).toBeCloseTo(0.25);
    expect(rarityShare(1, 1, 0)).toBe(0);
  });
  it('les vraies réponses prennent le dessus quand les joueurs arrivent', () => {
    // 1 000 joueurs, 500 ont donné la réponse que l'estimation disait rare.
    const s = rarityShare(500, 1000, 0.001);
    expect(s).toBeGreaterThan(0.45);
    expect(s).toBeLessThan(0.5);
    // Poids de l'estimation : PRIOR_WEIGHT joueurs fictifs.
    expect(rarityShare(1, 1 + PRIOR_WEIGHT, 0.5)).toBeCloseTo(0.25);
  });
  it('ne descend jamais sous zéro, même avec des compteurs incohérents', () => {
    expect(rarityShare(0, 0, 0)).toBe(0);
  });
  it('niveaux dans l’ordre, du plus courant au plus rare', () => {
    expect(tierOf(0.5, 100)).toBe('satellite');
    expect(tierOf(0.2, 100)).toBe('satellite');
    expect(tierOf(0.1, 100)).toBe('comete');
    expect(tierOf(0.05, 100)).toBe('nebuleuse');
    expect(tierOf(0.02, 100)).toBe('pulsar');
    expect(tierOf(0.005, 100)).toBe('supernova');
    expect(tierOf(0.001, 100)).toBe('trou-noir');
    expect(tierOf(0, 100)).toBe('wow');
    expect(TIERS.filter((t) => t.hidden).map((t) => t.id)).toEqual(['wow']);
    expect(tierLabel('trou-noir')).toBe('Trou noir');
  });
  it('palier caché : jamais avec trop peu de joueurs', () => {
    expect(tierOf(0, WOW_MIN_PLAYERS - 1)).toBe('trou-noir');
    expect(tierOf(0, WOW_MIN_PLAYERS)).toBe('wow');
  });
});

describe('points', () => {
  it('croissent avec la rareté', () => {
    let prev = -1;
    for (const s of [1, 0.5, 0.3, 0.1, 0.03, 0.01, 0.003, 0.001, 0.000_1, 0]) {
      const p = answerPoints(s);
      expect(p).toBeGreaterThan(prev);
      prev = p;
    }
    expect(answerPoints(1)).toBe(0);
    expect(answerPoints(0.01)).toBe(500);
    expect(answerPoints(0)).toBe(1500);
    expect(answerPoints(2)).toBe(0);
  });
  it('série : +5 % par rare dès 2 d’affilée, plafond +25 %', () => {
    expect([0, 1, 2, 3, 6, 7].map(streakBonus)).toEqual([0, 0, 0.05, 0.1, 0.25, 0.25]);
    expect(longestRareRun([ans(0.01), ans(0.01), ans(0.5), ans(0.01), ans(null), ans(0.01)])).toBe(
      2,
    );
  });
  it('manche sans réponse : 0', () => {
    const r = scoreRound(Array.from({ length: 7 }, () => ans(null)));
    expect(r.total).toBe(0);
    expect(r.perAnswer).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });
  it('dernière seconde : +10 % sur la réponse', () => {
    const r = scoreRound([ans(0.1, true), ans(null)]);
    expect(r.perAnswer[0]).toBe(275);
  });
  it('sans-faute et chasseur de raretés', () => {
    const common = scoreRound(Array.from({ length: 7 }, () => ans(0.1)));
    expect(common.bonuses).toMatchObject({ perfect: 0.05, hunter: 0, streak: 0 });
    expect(common.total).toBe(Math.round(7 * 250 * 1.05));
    const rare = scoreRound([
      ans(0.01),
      ans(0.5),
      ans(0.01),
      ans(0.5),
      ans(0.01),
      ans(0.5),
      ans(0.01),
    ]);
    expect(rare.bonuses.hunter).toBe(0);
    const hunter = scoreRound([
      ans(0.01),
      ans(0.01),
      ans(0.5),
      ans(0.01),
      ans(0.01),
      ans(0.01),
      ans(null),
    ]);
    expect(hunter.bonuses).toMatchObject({ hunter: 0.1, streak: 0.1, perfect: 0 });
  });
  it('événements et palier caché : bonus en points', () => {
    const r = scoreRound([{ share: 0, tier: 'wow', lastSecond: false }], 2);
    expect(r.bonuses.events).toBe(2 * EVENT_BONUS);
    expect(r.total).toBe(1500 + WOW_BONUS + 2 * EVENT_BONUS);
  });
  it('une manche parfaite atteint Voyager 1', () => {
    const perfect = scoreRound(Array.from({ length: 7 }, () => ans(0.0029, true)));
    expect(perfect.total).toBeGreaterThanOrEqual(ZONES.at(-1)!.score);
    expect(scoreToKm(perfect.total)).toBeGreaterThanOrEqual(VOYAGER_KM);
    const almost = scoreRound(Array.from({ length: 7 }, () => ans(0.0029)));
    expect(scoreToKm(almost.total)).toBeLessThan(VOYAGER_KM);
  });
});

describe('distance', () => {
  it('correspondance fixe et strictement croissante', () => {
    expect(scoreToKm(0)).toBe(0);
    expect(scoreToKm(-5)).toBe(0);
    expect(scoreToKm(Number.NaN)).toBe(0);
    let prev = 0;
    for (let s = 1; s <= 12_000; s++) {
      const km = scoreToKm(s);
      expect(km).toBeGreaterThan(prev);
      prev = km;
    }
  });
  it('chaque zone tombe sur sa distance', () => {
    for (const z of ZONES) expect(scoreToKm(z.score)).toBe(z.km);
    expect(scoreToKm(6800)).toBe(VOYAGER_KM);
    expect(zoneOf(0)).toBeNull();
    expect(zoneOf(900)?.id).toBe('lune');
    expect(zoneOf(899)?.id).toBe('geo');
    expect(zoneOf(99_999)?.id).toBe('voyager');
  });
  it('zones dans l’ordre', () => {
    for (let i = 1; i < ZONES.length; i++) {
      expect(ZONES[i]!.score).toBeGreaterThan(ZONES[i - 1]!.score);
      expect(ZONES[i]!.km).toBeGreaterThan(ZONES[i - 1]!.km);
    }
  });
  it('format lisible', () => {
    expect(formatKm(400)).toBe('400 km');
    expect(formatKm(384_400)).toBe('384 400 km');
    expect(formatKm(1_500_000)).toBe('1,5 million de km');
    expect(formatKm(225_000_000)).toBe('225 millions de km');
    expect(formatKm(1_275_000_000)).toBe('1,3 milliard de km');
    expect(formatKm(VOYAGER_KM)).toBe('25 milliards de km');
  });
});

describe('recalcul d’une journée', () => {
  const priors = new Map([
    [
      'q1',
      new Map([
        ['a', 0.5],
        ['b', 0.001],
      ]),
    ],
    ['q2', new Map([['c', 0.2]])],
  ]);
  const play = (
    playId: string,
    userId: string,
    round: number,
    a1: string | null,
    a2: string | null,
    eventsWon = 0,
  ) => ({
    playId,
    userId,
    round,
    eventsWon,
    answers: [
      { questionId: 'q1', answerId: a1, lastSecond: false },
      { questionId: 'q2', answerId: a2, lastSecond: false },
    ],
  });

  it('déterministe et indépendant de l’ordre des manches', () => {
    const plays = [
      play('p1', 'u1', 1, 'a', 'c'),
      play('p2', 'u2', 1, 'b', null),
      play('p3', 'u1', 2, 'b', 'c'),
      play('p4', 'u3', 1, 'mod-x', 'c', 1),
    ];
    const one = scoreDay({ priors, plays });
    const two = scoreDay({ priors, plays: [...plays].reverse() });
    expect([...two.plays.entries()].sort()).toEqual([...one.plays.entries()].sort());
    expect(two.standings).toEqual(one.standings);
    // Meilleure manche seulement : u1 a deux manches.
    expect(one.standings.filter((s) => s.userId === 'u1')).toHaveLength(1);
    expect(one.standings.map((s) => s.rank)).toEqual([1, 2, 3]);
  });

  it('une réponse donnée par beaucoup devient courante', () => {
    const plays = Array.from({ length: 200 }, (_, i) => play(`p${i}`, `u${i}`, 1, 'b', null));
    const out = scoreDay({ priors, plays });
    expect(out.plays.get('p0')!.tiers[0]).toBe('satellite');
    // Ex aequo : même rang.
    expect(new Set(out.standings.map((s) => s.rank))).toEqual(new Set([1]));
  });

  it('réponse de la modération donnée par un seul joueur sur beaucoup : palier caché', () => {
    const plays = Array.from({ length: 30 }, (_, i) =>
      play(`p${i}`, `u${i}`, 1, i === 0 ? 'mod-x' : 'a', null),
    );
    const out = scoreDay({ priors, plays });
    expect(out.plays.get('p0')!.tiers[0]).toBe('wow');
    expect(out.standings[0]!.userId).toBe('u0');
  });

  it('à score égal, la première manche est retenue', () => {
    const out = scoreDay({
      priors,
      plays: [play('p2', 'u1', 2, 'a', null), play('p1', 'u1', 1, 'a', null)],
    });
    expect(out.standings[0]!.playId).toBe('p1');
  });

  it('question inconnue des estimations : rareté de départ nulle', () => {
    const out = scoreDay({
      priors,
      plays: [
        {
          playId: 'p',
          userId: 'u',
          round: 1,
          eventsWon: 0,
          answers: [{ questionId: 'qx', answerId: 'z', lastSecond: false }],
        },
      ],
    });
    expect(out.plays.get('p')!.tiers[0]).toBe('trou-noir');
  });
});
