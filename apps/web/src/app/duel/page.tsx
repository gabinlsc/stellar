import type { Metadata } from 'next';
import { Suspense } from 'react';
import { DuelScreen } from '@/components/DuelScreen';

export const metadata: Metadata = { title: 'Duel · STELLAR' };

export default function Duel() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-6">
      <h1 className="text-3xl sm:text-4xl">Duel</h1>
      <Suspense fallback={<div className="card h-64 animate-pulse" aria-busy="true" />}>
        <DuelScreen />
      </Suspense>
    </main>
  );
}
