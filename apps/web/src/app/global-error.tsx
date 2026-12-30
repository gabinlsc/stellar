'use client';

import { Deck } from '@/components/Windshield';
import './globals.css';

/** Même le cadre du site a planté : page complète, sans menu ni compte. */
export default function GlobalError() {
  return (
    <html lang="fr">
      <head>
        <title>On a perdu le signal · Stellar</title>
      </head>
      <body>
        <main className="alone">
          <Deck
            title="On a perdu le signal"
            intro="Le jeu a planté. Ta partie est gardée par le serveur."
            zone="asteroides"
          >
            <a className="btn btn-go" href="/">
              Recharger Stellar
            </a>
          </Deck>
        </main>
      </body>
    </html>
  );
}
