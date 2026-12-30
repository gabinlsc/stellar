import type { Metadata } from 'next';
import { ArchiveList } from '@/components/ArchiveScreens';
import { Deck } from '@/components/Windshield';

export const metadata: Metadata = { title: 'Archives · Stellar' };

export default function Archives() {
  return (
    <main>
      <Deck
        title="Archives"
        intro="Chaque partie passée, avec ses anecdotes et les réponses les plus données."
        zone="jupiter"
      >
        <ArchiveList />
      </Deck>
    </main>
  );
}
