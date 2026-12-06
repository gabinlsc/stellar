import { tierLabel, type Tier } from '@stellar/shared';

/** Couleur de chaque niveau de rareté (du plus courant au plus rare), contrastée sur fond blanc ou crème. */
const STYLE: Record<Tier, string> = {
  satellite: 'bg-white text-ink',
  comete: 'bg-sky text-ink',
  nebuleuse: 'bg-lilac text-ink',
  pulsar: 'bg-mint text-ink',
  supernova: 'bg-coral text-ink',
  'trou-noir': 'bg-ink text-cream',
  wow: 'bg-nebula text-ink',
};

/** Pastille du niveau de rareté d'une réponse. */
export function TierBadge({ tier, small = false }: { tier: Tier; small?: boolean }) {
  return (
    <span
      className={`rounded-full border-3 border-ink px-2 font-bold ${small ? 'text-xs' : 'text-sm'} ${STYLE[tier]}`}
    >
      <span className="sr-only">Rareté : </span>
      {tierLabel(tier)}
    </span>
  );
}
