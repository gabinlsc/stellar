const DT = new Intl.DateTimeFormat('fr-FR', {
  timeZone: 'Europe/Paris',
  dateStyle: 'medium',
  timeStyle: 'short',
});
export const formatDateTime = (iso: string): string => DT.format(new Date(iso));

const INT = new Intl.NumberFormat('fr-FR');
/** Nombre entier lisible (espaces fines entre les milliers). */
export const formatInt = (n: number): string => INT.format(Math.round(n));
