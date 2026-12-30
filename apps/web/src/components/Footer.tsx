import Link from 'next/link';
import { VIRTUAL_NOTICE } from '@/lib/legal';

export function Footer() {
  return (
    <footer className="inner">
      <p>{VIRTUAL_NOTICE}</p>
      <nav aria-label="Informations">
        <Link href="/comment-jouer">Comment jouer</Link>
        <Link href="/cgu">Conditions d’utilisation</Link>
        <Link href="/confidentialite">Confidentialité</Link>
        <Link href="/mentions-legales">Mentions légales</Link>
      </nav>
    </footer>
  );
}
