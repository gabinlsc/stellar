import type { Metadata } from 'next';
import Link from 'next/link';
import { Deck } from '@/components/Windshield';

export const metadata: Metadata = { title: 'Page introuvable · Stellar' };

export default function NotFound() {
  return (
    <main>
      <Deck title="Rien par ici" intro="Cette page n’existe pas, ou plus." zone="heliopause">
        <Link className="btn btn-go" href="/">
          Revenir à l’accueil
        </Link>
      </Deck>
    </main>
  );
}
