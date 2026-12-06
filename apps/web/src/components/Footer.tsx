import Link from 'next/link';
import { VIRTUAL_NOTICE } from '@/lib/legal';

export function Footer() {
  return (
    <footer className="mx-auto mt-auto w-full max-w-5xl px-4 pb-8 pt-10">
      <p className="mb-3 text-sm font-medium">{VIRTUAL_NOTICE}</p>
      <nav aria-label="Informations" className="flex flex-wrap gap-x-4 gap-y-2 text-sm font-bold">
        <Link className="underline" href="/comment-jouer">
          Comment jouer
        </Link>
        <Link className="underline" href="/cgu">
          Conditions d’utilisation
        </Link>
        <Link className="underline" href="/confidentialite">
          Confidentialité
        </Link>
        <Link className="underline" href="/mentions-legales">
          Mentions légales
        </Link>
        <a className="underline" href="https://games.glsc.fr">
          Jeux de glsc.fr
        </a>
      </nav>
    </footer>
  );
}
