'use client';

import { useStellar } from './StellarProvider';

/** Serveur injoignable : on le dit plutôt que de laisser l'écran figé. */
export function StatusNotice() {
  const { offline } = useStellar();
  if (!offline) return null;
  return (
    <p role="status" className="inner offline">
      La base de lancement ne répond pas pour l’instant. Nouvelle tentative dans une minute.
    </p>
  );
}
