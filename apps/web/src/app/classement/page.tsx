import type { Metadata } from 'next';
import { LeaderboardScreen } from '@/components/LeaderboardScreen';

export const metadata: Metadata = { title: 'Classement · STELLAR' };

export default function Classement() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-6">
      <h1 className="text-3xl sm:text-4xl">Classement</h1>
      <LeaderboardScreen />
    </main>
  );
}
