/**
 * Le « jour » de STELLAR est celui de Paris : la partie du jour change à minuit, heure de Paris, changements d'heure
 * compris. Toutes les fonctions sont pures et ne dépendent que de l'instant donné (jamais de l'horloge de la machine ni
 * de son fuseau), pour que les tests puissent rejouer n'importe quelle date.
 */
export const TIME_ZONE = 'Europe/Paris';

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

const dayFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const partsFmt = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
  second: 'numeric',
});

/** Jour de Paris au format AAAA-MM-JJ. */
export function parisDay(at: Date | number): string {
  return dayFmt.format(typeof at === 'number' ? new Date(at) : at);
}

/** Vrai si la chaîne est un jour AAAA-MM-JJ qui existe dans le calendrier. */
export function isDay(day: string): boolean {
  const m = DAY_RE.exec(day);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.toISOString().slice(0, 10) === day;
}

function assertDay(day: string): void {
  if (!isDay(day)) throw new RangeError(`jour invalide : ${day}`);
}

/** Nombre de jours entre deux jours AAAA-MM-JJ (b − a). */
export function daysBetween(a: string, b: string): number {
  assertDay(a);
  assertDay(b);
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / MS_PER_DAY);
}

/** Jour AAAA-MM-JJ décalé de `n` jours (calendrier pur, sans fuseau). */
export function addDays(day: string, n: number): string {
  assertDay(day);
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * MS_PER_DAY).toISOString().slice(0, 10);
}

/** Décalage de Paris par rapport à UTC (millisecondes) à l'instant donné : +1 h l'hiver, +2 h l'été. */
export function parisOffsetMs(at: number): number {
  const p = { year: 0, month: 0, day: 0, hour: 0, minute: 0, second: 0 };
  for (const { type, value } of partsFmt.formatToParts(new Date(at))) {
    if (type in p) p[type as keyof typeof p] = Number(value);
  }
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(at / 1000) * 1000;
}

/**
 * Instant (ms Unix) où commence le jour de Paris donné, c'est-à-dire minuit heure de Paris. Minuit existe toujours à
 * Paris : les changements d'heure ont lieu à 2 h et 3 h du matin.
 */
export function parisMidnight(day: string): number {
  assertDay(day);
  const utcMidnight = Date.parse(`${day}T00:00:00Z`);
  // Deux passes : le décalage pris à l'instant estimé est le bon, même la veille d'un changement d'heure.
  let guess = utcMidnight - parisOffsetMs(utcMidnight);
  guess = utcMidnight - parisOffsetMs(guess);
  return guess;
}

/** Instant du prochain minuit de Paris, strictement après `at`. */
export function nextParisMidnight(at: number): number {
  return parisMidnight(addDays(parisDay(at), 1));
}

/** Durée du jour de Paris en heures : 24, ou 23 / 25 les jours de changement d'heure. */
export function parisDayHours(day: string): number {
  return (parisMidnight(addDays(day, 1)) - parisMidnight(day)) / 3_600_000;
}

/** Mois de Paris au format AAAA-MM (saisons mensuelles). */
export const parisMonth = (at: Date | number): string => parisDay(at).slice(0, 7);

/** Lundi (AAAA-MM-JJ) de la semaine du jour donné : les classements de la semaine vont du lundi au dimanche. */
export function weekStart(day: string): string {
  assertDay(day);
  const dow = new Date(`${day}T00:00:00Z`).getUTCDay(); // 0 = dimanche
  return addDays(day, -((dow + 6) % 7));
}
