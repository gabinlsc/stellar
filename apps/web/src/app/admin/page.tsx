import type { Metadata } from 'next';
import { AdminScreen } from '@/components/AdminScreen';
import { Deck } from '@/components/Windshield';

export const metadata: Metadata = {
  title: 'Administration · Stellar',
  robots: { index: false, follow: false },
};

export default function Admin() {
  return (
    <main>
      <Deck title="Administration" zone="iss">
        <AdminScreen />
      </Deck>
    </main>
  );
}
