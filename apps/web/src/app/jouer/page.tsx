import type { Metadata } from 'next';
import { PlayScreen } from '@/components/PlayScreen';

export const metadata: Metadata = { title: 'Jouer · STELLAR' };

export default function Jouer() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-6">
      <h1 className="sr-only">Jouer</h1>
      <PlayScreen />
    </main>
  );
}
