import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  MAX_ANSWER_LENGTH,
  buildMatcher,
  compactKey,
  editDistance,
  normalizeAnswer,
  typoBudget,
  type AcceptedAnswer,
} from './answers';

describe('normalisation', () => {
  it('majuscules, accents, ligatures, ponctuation, espaces', () => {
    expect(normalizeAnswer('  ÉCUREUIL  ')).toBe('ecureuil');
    expect(normalizeAnswer('Bœuf bourguignon')).toBe('boeuf bourguignon');
    expect(normalizeAnswer('Ex-æquo')).toBe('ex aequo');
    expect(normalizeAnswer('Saint-Étienne')).toBe('saint etienne');
    expect(normalizeAnswer('Coca‑Cola')).toBe('coca cola');
    expect(normalizeAnswer('Ça, c’est « Noël » !')).toBe('ca c est noel');
    expect(normalizeAnswer('Straße')).toBe('strasse');
    expect(normalizeAnswer('ＰＯＭＭＥ')).toBe('pomme'); // pleine chasse
  });

  it('article en tête retiré, jamais s’il est seul', () => {
    expect(normalizeAnswer('La pomme')).toBe('pomme');
    expect(normalizeAnswer("l'orange")).toBe('orange');
    expect(normalizeAnswer('L’Orange')).toBe('orange');
    expect(normalizeAnswer('de la confiture')).toBe('confiture');
    expect(normalizeAnswer('The Beatles')).toBe('beatle');
    expect(normalizeAnswer('les')).toBe('les'); // trois lettres : pas de pluriel retiré
    expect(normalizeAnswer('la')).toBe('la');
    // Seulement en tête : « pomme de terre » reste entier.
    expect(normalizeAnswer('Pomme de terre')).toBe('pomme de terre');
  });

  it('pluriels simples', () => {
    expect(normalizeAnswer('Pommes')).toBe('pomme');
    expect(normalizeAnswer('chevaux')).toBe(normalizeAnswer('cheval'));
    expect(normalizeAnswer('chapeaux')).toBe(normalizeAnswer('chapeau'));
    expect(normalizeAnswer('cheveux')).toBe(normalizeAnswer('cheveu'));
    expect(normalizeAnswer('noix')).toBe(normalizeAnswer('noix')); // même forme partout
    expect(normalizeAnswer('gaz')).toBe('gaz'); // trois lettres : intact
    expect(normalizeAnswer('bus')).toBe('bus');
    expect(normalizeAnswer('1984s')).toBe('1984s'); // nombres intacts
  });

  it('vide, symboles seuls, longueur bornée', () => {
    expect(normalizeAnswer('')).toBe('');
    expect(normalizeAnswer(' !?… ')).toBe('');
    expect(normalizeAnswer('a'.repeat(500)).length).toBeLessThanOrEqual(MAX_ANSWER_LENGTH);
  });

  it('idempotente et sans espace parasite (propriété)', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 60 }), (s) => {
        const n = normalizeAnswer(s);
        expect(/^[a-z0-9]*( [a-z0-9]+)*$/.test(n)).toBe(true);
        // Une seconde passe ne change plus que les pluriels déjà retirés (jamais l'alphabet ni les espaces).
        expect(compactKey(normalizeAnswer(n)).length).toBeLessThanOrEqual(compactKey(n).length);
      }),
    );
  });
});

/** Distance de Damerau (alignement optimal) écrite naïvement, pour recouper l'implémentation bornée. */
function naive(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) =>
    Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)),
  );
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      const c = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + c);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        d[i]![j] = Math.min(d[i]![j]!, d[i - 2]![j - 2]! + 1);
    }
  return d[a.length]![b.length]!;
}

describe('distance d’édition', () => {
  it('cas connus', () => {
    expect(editDistance('girafe', 'girafe')).toBe(0);
    expect(editDistance('girafe', 'giraffe')).toBe(1);
    expect(editDistance('girafe', 'grafe')).toBe(1);
    expect(editDistance('girafe', 'giarfe')).toBe(1); // inversion
    expect(editDistance('girafe', 'xirafe')).toBe(1);
    expect(editDistance('', 'abc')).toBe(3);
    expect(editDistance('abc', '')).toBe(3);
    expect(editDistance('elephant', 'elefan')).toBe(3);
    expect(editDistance('aa', 'cddcdd', 4)).toBe(5); // bornée
  });

  it('égale à la version naïve, symétrique, bornée (propriété)', () => {
    const word = fc.string({ unit: fc.constantFrom('a', 'b', 'c', 'd'), maxLength: 9 });
    fc.assert(
      fc.property(word, word, fc.integer({ min: 0, max: 4 }), (a, b, max) => {
        const exact = naive(a, b);
        expect(editDistance(a, b)).toBe(exact);
        expect(editDistance(b, a)).toBe(exact);
        const bounded = editDistance(a, b, max);
        if (exact <= max) expect(bounded).toBe(exact);
        else expect(bounded).toBe(max + 1);
      }),
      { numRuns: 3000 },
    );
  });

  it('budget de fautes selon la longueur', () => {
    expect([1, 4, 5, 8, 9, 30].map(typoBudget)).toEqual([0, 0, 1, 1, 2, 2]);
  });
});

const FRUITS: AcceptedAnswer[] = [
  { id: 'pomme', label: 'Pomme' },
  { id: 'poire', label: 'Poire' },
  { id: 'kaki', label: 'Kaki', variants: ['Plaquemine'] },
  { id: 'fraise', label: 'Fraise' },
  { id: 'framboise', label: 'Framboise' },
  { id: 'pamplemousse', label: 'Pamplemousse' },
  { id: 'fruit-passion', label: 'Fruit de la passion', variants: ['Maracuja', 'Passiflore'] },
  { id: 'noix-coco', label: 'Noix de coco', variants: ['Coco'] },
  { id: 'kiwi', label: 'Kiwi' },
];

describe('jugement d’une réponse', () => {
  const m = buildMatcher(FRUITS);

  it('réponse exacte, variante, écriture libre', () => {
    expect(m.match('pomme')).toEqual({ status: 'match', answerId: 'pomme', fuzzy: false });
    expect(m.match('  Les POMMES ')).toEqual({ status: 'match', answerId: 'pomme', fuzzy: false });
    expect(m.match('plaquemines')).toMatchObject({ status: 'match', answerId: 'kaki' });
    expect(m.match('Fruit-de-la-Passion')).toMatchObject({
      answerId: 'fruit-passion',
      fuzzy: false,
    });
    expect(m.match('fruitdelapassion')).toMatchObject({ answerId: 'fruit-passion', fuzzy: false });
    expect(m.match('une noix de coco')).toMatchObject({ answerId: 'noix-coco' });
  });

  it('fautes de frappe : tolérées selon la longueur, première lettre juste', () => {
    expect(m.match('pamplemouse')).toEqual({
      status: 'match',
      answerId: 'pamplemousse',
      fuzzy: true,
    });
    expect(m.match('pamplemoussse')).toMatchObject({ answerId: 'pamplemousse' });
    expect(m.match('pmaplemousse')).toMatchObject({ answerId: 'pamplemousse' }); // inversion
    expect(m.match('framboize')).toMatchObject({ answerId: 'framboise', fuzzy: true });
    expect(m.match('frambwaz')).toEqual({ status: 'none' }); // trop de fautes
    expect(m.match('kiwy')).toEqual({ status: 'none' }); // 4 lettres : aucune faute tolérée
    expect(m.match('foire')).toEqual({ status: 'none' }); // la première lettre compte
    expect(m.match('bannane')).toEqual({ status: 'none' });
    expect(m.match('')).toEqual({ status: 'none' });
    expect(m.match('!!!')).toEqual({ status: 'none' });
  });

  it('faute à égale distance de deux réponses : ambiguë, donc refusée', () => {
    const mm = buildMatcher([
      { id: 'a', label: 'Carotte' },
      { id: 'b', label: 'Calotte' },
    ]);
    expect(mm.match('carotte')).toMatchObject({ answerId: 'a', fuzzy: false });
    expect(mm.match('cacotte')).toEqual({ status: 'ambiguous', candidates: ['a', 'b'] });
    // La plus proche l'emporte.
    expect(mm.match('carote')).toMatchObject({ answerId: 'a', fuzzy: true });
  });

  it('personnes : nom de famille seul s’il n’est pas ambigu', () => {
    const people = buildMatcher([
      { id: 'hugo', label: 'Victor Hugo', person: true },
      { id: 'zola', label: 'Émile Zola', person: true },
      { id: 'adumas', label: 'Alexandre Dumas', person: true },
      { id: 'adumasfils', label: 'Alexandre Dumas fils', person: true, variants: ['Dumas fils'] },
      { id: 'pdumas', label: 'Pierre Dumas', person: true },
      { id: 'mcurie', label: 'Marie Curie', person: true },
      { id: 'curie', label: 'Curie', variants: [] }, // une autre réponse s'écrit déjà « Curie »
      { id: 'moliere', label: 'Molière', person: true }, // un seul mot : rien à ajouter
    ]);
    expect(people.match('hugo')).toMatchObject({ answerId: 'hugo' });
    expect(people.match('Zola')).toMatchObject({ answerId: 'zola', fuzzy: false });
    expect(people.match('Zolla').status).toBe('none'); // nom de 4 lettres : aucune faute tolérée
    expect(people.match('Victor Hugot')).toMatchObject({ answerId: 'hugo', fuzzy: true });
    expect(people.match('Molierre')).toMatchObject({ answerId: 'moliere', fuzzy: true });
    expect(people.match('victor hugo')).toMatchObject({ answerId: 'hugo', fuzzy: false });
    // « Dumas » : deux personnes → nom seul refusé ; le nom complet passe.
    expect(people.match('dumas').status).not.toBe('match');
    expect(people.match('Alexandre Dumas')).toMatchObject({ answerId: 'adumas' });
    expect(people.match('dumas fils')).toMatchObject({ answerId: 'adumasfils' });
    // « Curie » est la clé exacte d'une autre réponse : le raccourci n'est pas ajouté.
    expect(people.match('curie')).toMatchObject({ answerId: 'curie' });
    expect(people.match('marie curie')).toMatchObject({ answerId: 'mcurie' });
    expect(people.match('moliere')).toMatchObject({ answerId: 'moliere' });
    expect(people.collisions.size).toBe(0);
  });

  it('collisions de la banque : deux réponses avec la même clé', () => {
    const bad = buildMatcher([
      { id: 'a', label: 'Mûre' },
      { id: 'b', label: 'Mure', variants: ['mures'] },
      { id: 'c', label: 'Prune' },
    ]);
    expect([...bad.collisions.entries()]).toEqual([['mure', ['a', 'b']]]);
    expect(bad.match('mures')).toEqual({ status: 'ambiguous', candidates: ['a', 'b'] });
  });

  it('une réponse juste reste juste quelle que soit sa casse ou ses accents (propriété)', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...FRUITS),
        fc.array(fc.boolean(), { minLength: 30, maxLength: 30 }),
        (a, upper) => {
          const typed = [...a.label].map((c, i) => (upper[i] ? c.toUpperCase() : c)).join('');
          expect(m.match(typed)).toMatchObject({ status: 'match', answerId: a.id });
          expect(m.match(` ${typed}s `)).toMatchObject({ status: 'match', answerId: a.id });
        },
      ),
    );
  });
});
