import type { Metadata } from 'next';
import { Suspense } from 'react';
import { DuelScreen } from '@/components/DuelScreen';
import { Warming } from '@/components/Windshield';

export const metadata: Metadata = { title: 'Duel · Stellar' };

export default function Duel() {
  return (
    <main>
      <Suspense fallback={<Warming />}>
        <DuelScreen />
      </Suspense>
    </main>
  );
}
