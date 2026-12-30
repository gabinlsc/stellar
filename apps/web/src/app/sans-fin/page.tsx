import type { Metadata } from 'next';
import { EndlessScreen } from '@/components/EndlessScreen';

export const metadata: Metadata = { title: 'Mode sans fin · Stellar' };

export default function SansFin() {
  return (
    <main>
      <h1 className="sr-only">Mode sans fin</h1>
      <EndlessScreen />
    </main>
  );
}
