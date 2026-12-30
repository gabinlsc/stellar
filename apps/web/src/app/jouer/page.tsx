import type { Metadata } from 'next';
import { PlayScreen } from '@/components/PlayScreen';

export const metadata: Metadata = { title: 'Jouer · Stellar' };

export default function Jouer() {
  return (
    <main>
      <PlayScreen />
    </main>
  );
}
