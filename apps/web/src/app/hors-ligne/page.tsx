import type { Metadata } from 'next';
import { Deck } from '@/components/Windshield';

export const metadata: Metadata = { title: 'Hors ligne · Stellar' };

export default function HorsLigne() {
  return (
    <main>
      <Deck title="Hors ligne" zone="heliopause">
        <p>
          Pas de réseau pour l’instant. Stellar se joue en ligne : le chrono et les réponses sont
          vérifiés par le serveur. Ta partie t’attend, reviens dès que la connexion est rétablie.
        </p>
      </Deck>
    </main>
  );
}
