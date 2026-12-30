import type { Metadata } from 'next';
import { LeaderboardScreen } from '@/components/LeaderboardScreen';
import { Deck } from '@/components/Windshield';

export const metadata: Metadata = { title: 'Classement · Stellar' };

export default function Classement() {
  return (
    <main>
      <Deck title="Classement" zone="voyager">
        <LeaderboardScreen />
      </Deck>
    </main>
  );
}
