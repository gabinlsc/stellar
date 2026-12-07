import type { Metadata } from 'next';
import { ArchiveList } from '@/components/ArchiveScreens';

export const metadata: Metadata = { title: 'Archives · STELLAR' };

export default function Archives() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-6">
      <h1 className="text-3xl sm:text-4xl">Archives</h1>
      <p>
        Chaque partie passée, avec ses anecdotes et les réponses les plus données. Les réponses
        rares restent secrètes : c’est à toi de les trouver. Les archives d’un jour ouvrent après
        minuit.
      </p>
      <ArchiveList />
    </main>
  );
}
