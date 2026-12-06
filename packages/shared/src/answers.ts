/**
 * Jugement des réponses libres : normalisation et tolérance. Fonctions pures, exécutées UNIQUEMENT par le serveur (le
 * site ne reçoit jamais la liste des réponses) et par les vérifications de la banque de questions.
 *
 * Tolérés : majuscules, accents, ponctuation, espaces, traits d'union, apostrophes, ligatures (œ, æ), article en tête
 * (« la pomme »), pluriel simple (« pommes », « chevaux »), fautes de frappe (distance d'édition bornée selon la
 * longueur), et pour une personne le nom de famille seul s'il n'est pas ambigu dans la liste.
 *
 * Toute modification de ces règles change des verdicts : NORMALIZE_VERSION est enregistrée avec chaque réponse pour
 * que le recalcul de la nuit sache avec quelles règles elle a été jugée.
 */
export const NORMALIZE_VERSION = 1;

/** Articles retirés en tête de réponse (jamais s'ils sont le seul mot). */
const LEADING_ARTICLES = new Set([
  'le',
  'la',
  'les',
  'l',
  'un',
  'une',
  'des',
  'du',
  'de',
  'd',
  'the',
  'a',
  'an',
]);

/** Longueur maximale prise en compte (une réponse plus longue est tronquée avant normalisation). */
export const MAX_ANSWER_LENGTH = 80;

function singular(token: string): string {
  if (token.length <= 3 || /\d/.test(token)) return token;
  if (token.endsWith('eaux')) return token.slice(0, -1); // chapeaux → chapeau
  if (token.endsWith('aux') && token.length > 4) return `${token.slice(0, -3)}al`; // chevaux → cheval
  if (token.endsWith('s') || token.endsWith('x')) return token.slice(0, -1); // pommes → pomme, cheveux → cheveu
  return token;
}

/** Forme canonique d'une réponse : minuscules ASCII, mots séparés par une espace, articles et pluriels retirés. */
export function normalizeAnswer(raw: string): string {
  const text = raw
    .slice(0, MAX_ANSWER_LENGTH)
    .normalize('NFKC')
    .toLocaleLowerCase('fr-FR')
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    // Tout ce qui n'est ni lettre latine ni chiffre sépare deux mots (apostrophes, tirets, points, &…).
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  if (!text) return '';
  const tokens = text.split(' ');
  while (tokens.length > 1 && LEADING_ARTICLES.has(tokens[0]!)) tokens.shift();
  return tokens.map(singular).join(' ');
}

/** Clé compacte (sans espaces) : « coca cola », « coca-cola » et « cocacola » se rejoignent. */
export const compactKey = (normalized: string): string => normalized.replace(/ /g, '');

/**
 * Nombre de fautes de frappe tolérées selon la longueur de la clé compacte : aucune jusqu'à 4 lettres (« lion » et
 * « pion » sont deux réponses), une de 5 à 8, deux au-delà.
 */
export function typoBudget(length: number): number {
  if (length <= 4) return 0;
  if (length <= 8) return 1;
  return 2;
}

/**
 * Distance d'édition « optimal string alignment » (insertion, suppression, substitution, inversion de deux lettres
 * voisines), arrêtée dès qu'elle dépasse `max` (renvoie alors max + 1).
 */
export function editDistance(a: string, b: string, max = Infinity): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const n = b.length;
  let prev2 = new Array<number>(n + 1).fill(0);
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  let cur = new Array<number>(n + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i;
    let rowMin = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        v = Math.min(v, prev2[j - 2]! + 1);
      }
      cur[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    [prev2, prev, cur] = [prev, cur, prev2];
  }
  return Math.min(prev[n]!, max + 1);
}

/** Réponse acceptée d'une question, telle que le serveur la connaît. */
export interface AcceptedAnswer {
  /** Identifiant stable de la réponse dans sa question. */
  id: string;
  /** Forme affichée (« Kaki »). */
  label: string;
  /** Autres écritures acceptées (« plaqueminier », « kakis »…). Le libellé en fait toujours partie. */
  variants?: readonly string[];
  /** Personne : son nom de famille seul est accepté s'il n'est pas ambigu dans la liste. */
  person?: boolean;
}

export type MatchResult =
  | { status: 'match'; answerId: string; fuzzy: boolean }
  /** Plusieurs réponses possibles (ex. nom de famille partagé, faute à égale distance de deux réponses). */
  | { status: 'ambiguous'; candidates: string[] }
  | { status: 'none' };

export interface Matcher {
  match(text: string): MatchResult;
  /** Clés exactes qui désignent plusieurs réponses (erreur de banque, signalée par les vérifications). */
  readonly collisions: ReadonlyMap<string, readonly string[]>;
}

/** Nom de famille d'une personne : dernier mot du libellé normalisé (« Victor Hugo » → « hugo »). */
function surnameKey(label: string): string | null {
  const n = normalizeAnswer(label);
  const parts = n.split(' ');
  return parts.length > 1 ? compactKey(parts[parts.length - 1]!) : null;
}

/** Construit l'index d'une question. Coût : une fois par question (mis en cache par le serveur). */
export function buildMatcher(answers: readonly AcceptedAnswer[]): Matcher {
  const exact = new Map<string, Set<string>>();
  const add = (map: Map<string, Set<string>>, key: string, id: string) => {
    if (!key) return;
    let s = map.get(key);
    if (!s) map.set(key, (s = new Set()));
    s.add(id);
  };
  for (const a of answers) {
    for (const v of [a.label, ...(a.variants ?? [])])
      add(exact, compactKey(normalizeAnswer(v)), a.id);
  }
  // Noms de famille seuls : ajoutés seulement s'ils ne désignent personne d'autre (ni une autre personne, ni la clé
  // exacte d'une autre réponse).
  const surnames = new Map<string, Set<string>>();
  for (const a of answers) {
    if (!a.person) continue;
    const key = surnameKey(a.label);
    if (key) add(surnames, key, a.id);
  }
  for (const [key, ids] of surnames) {
    const owners = exact.get(key);
    if (ids.size === 1 && (!owners || (owners.size === 1 && owners.has([...ids][0]!)))) {
      add(exact, key, [...ids][0]!);
    }
  }
  const collisions = new Map<string, string[]>();
  for (const [key, ids] of exact) if (ids.size > 1) collisions.set(key, [...ids].sort());
  const keys = [...exact.entries()];

  return {
    collisions,
    match(text: string): MatchResult {
      const key = compactKey(normalizeAnswer(text));
      if (!key) return { status: 'none' };
      const hit = exact.get(key);
      if (hit) {
        return hit.size === 1
          ? { status: 'match', answerId: [...hit][0]!, fuzzy: false }
          : { status: 'ambiguous', candidates: [...hit].sort() };
      }
      // Fautes de frappe : la plus petite distance l'emporte, à condition de désigner une seule réponse. La
      // première lettre doit être juste (« poire » n'est pas « foire »), et la tolérance suit la plus courte des
      // deux clés.
      let best = Infinity;
      let ids = new Set<string>();
      for (const [k, owners] of keys) {
        if (k[0] !== key[0]) continue;
        const budget = typoBudget(Math.min(k.length, key.length));
        if (budget === 0) continue;
        const d = editDistance(key, k, Math.min(budget, best));
        if (d > budget || d > best) continue;
        if (d < best) {
          best = d;
          ids = new Set(owners);
        } else {
          for (const o of owners) ids.add(o);
        }
      }
      if (ids.size === 1) return { status: 'match', answerId: [...ids][0]!, fuzzy: true };
      if (ids.size > 1) return { status: 'ambiguous', candidates: [...ids].sort() };
      return { status: 'none' };
    },
  };
}
