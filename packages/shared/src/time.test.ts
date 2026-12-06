import { describe, expect, it } from 'vitest';
import {
  addDays,
  daysBetween,
  isDay,
  nextParisMidnight,
  parisDay,
  parisDayHours,
  parisMidnight,
  parisMonth,
  parisOffsetMs,
  weekStart,
} from './time';

const H = 3_600_000;

describe('jour de Paris', () => {
  it('bascule à minuit heure de Paris, hiver et été', () => {
    // Hiver (UTC+1) : minuit à Paris = 23 h UTC la veille.
    expect(parisDay(Date.parse('2026-01-14T22:59:59.999Z'))).toBe('2026-01-14');
    expect(parisDay(Date.parse('2026-01-14T23:00:00Z'))).toBe('2026-01-15');
    // Été (UTC+2) : minuit à Paris = 22 h UTC la veille.
    expect(parisDay(Date.parse('2026-07-14T21:59:59.999Z'))).toBe('2026-07-14');
    expect(parisDay(new Date('2026-07-14T22:00:00Z'))).toBe('2026-07-15');
  });

  it('minuit exact des jours de changement d’heure', () => {
    // Passage à l'heure d'été le 29 mars 2026 (2 h → 3 h) : le jour dure 23 h.
    expect(new Date(parisMidnight('2026-03-29')).toISOString()).toBe('2026-03-28T23:00:00.000Z');
    expect(new Date(parisMidnight('2026-03-30')).toISOString()).toBe('2026-03-29T22:00:00.000Z');
    expect(parisDayHours('2026-03-29')).toBe(23);
    // Retour à l'heure d'hiver le 25 octobre 2026 (3 h → 2 h) : le jour dure 25 h.
    expect(new Date(parisMidnight('2026-10-25')).toISOString()).toBe('2026-10-24T22:00:00.000Z');
    expect(new Date(parisMidnight('2026-10-26')).toISOString()).toBe('2026-10-25T23:00:00.000Z');
    expect(parisDayHours('2026-10-25')).toBe(25);
    expect(parisDayHours('2026-06-01')).toBe(24);
  });

  it('décalage de Paris', () => {
    expect(parisOffsetMs(Date.parse('2026-01-01T12:00:00Z'))).toBe(H);
    expect(parisOffsetMs(Date.parse('2026-08-01T12:00:00Z'))).toBe(2 * H);
    // Instant non entier en secondes : le décalage reste une heure ronde.
    expect(parisOffsetMs(Date.parse('2026-08-01T12:00:00.789Z'))).toBe(2 * H);
  });

  it('1 200 jours simulés (plus de 3 ans, 6 changements d’heure) : minuit cohérent', () => {
    let day = '2025-01-01';
    let short = 0;
    let long = 0;
    for (let i = 0; i < 1200; i++) {
      const m = parisMidnight(day);
      // Minuit appartient au jour, l'instant d'avant à la veille.
      expect(parisDay(m)).toBe(day);
      expect(parisDay(m - 1)).toBe(addDays(day, -1));
      // Le prochain minuit vu de n'importe quel instant du jour est celui du lendemain.
      const hours = parisDayHours(day);
      expect([23, 24, 25]).toContain(hours);
      if (hours === 23) short++;
      if (hours === 25) long++;
      for (const f of [0, 0.25, 0.5, 0.999]) {
        expect(nextParisMidnight(m + Math.floor(f * hours * H))).toBe(
          parisMidnight(addDays(day, 1)),
        );
      }
      day = addDays(day, 1);
    }
    expect(short).toBe(4); // 2025, 2026, 2027, 2028 (mars)
    expect(long).toBe(3); // 2025, 2026, 2027 (octobre) : le 1 200e jour tombe en avril 2028
  });
});

describe('calendrier', () => {
  it('jours valides', () => {
    expect(isDay('2028-02-29')).toBe(true);
    expect(isDay('2026-02-29')).toBe(false);
    expect(isDay('2026-13-01')).toBe(false);
    expect(isDay('2026-1-01')).toBe(false);
    expect(() => addDays('nope', 1)).toThrow(RangeError);
    expect(() => daysBetween('2026-01-01', 'x')).toThrow(RangeError);
    expect(() => parisMidnight('2026-02-30')).toThrow(RangeError);
  });

  it('écarts et décalages', () => {
    expect(daysBetween('2026-12-31', '2027-01-01')).toBe(1);
    expect(daysBetween('2026-03-01', '2026-02-01')).toBe(-28);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
    expect(daysBetween('2026-01-01', addDays('2026-01-01', 400))).toBe(400);
  });

  it('mois et semaine', () => {
    expect(parisMonth(Date.parse('2026-11-30T23:30:00Z'))).toBe('2026-12');
    expect(weekStart('2026-12-06')).toBe('2026-11-30'); // dimanche → lundi précédent
    expect(weekStart('2026-11-30')).toBe('2026-11-30'); // lundi
    expect(weekStart('2027-01-01')).toBe('2026-12-28'); // à cheval sur deux années
  });
});
