'use client';

import { useStellar } from './StellarProvider';

/** Serveur injoignable : on le dit plutôt que de laisser l'écran figé. */
export function StatusNotice() {
  const { offline } = useStellar();
  if (!offline) return null;
  return (
    <div className="mx-auto w-full max-w-5xl px-4">
      <div role="status" className="card-sm bg-coral p-3 text-sm font-medium">
        La base de lancement ne répond pas pour l’instant. Nouvelle tentative dans une minute.
      </div>
    </div>
  );
}
