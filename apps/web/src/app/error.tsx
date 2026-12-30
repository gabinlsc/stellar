'use client';

import { Deck } from '@/components/Windshield';

/** Un écran a planté : la partie, elle, est gardée par le serveur. */
export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <main>
      <Deck
        title="On a perdu le signal"
        intro="Cet écran a planté. Ta partie est gardée par le serveur."
        zone="asteroides"
      >
        <div className="row">
          <button className="btn btn-go" onClick={reset}>
            Réessayer
          </button>
          {/* Un vrai chargement de page : repartir de zéro est le but. */}
          <a className="btn" href="/">
            Revenir à l’accueil
          </a>
        </div>
      </Deck>
    </main>
  );
}
