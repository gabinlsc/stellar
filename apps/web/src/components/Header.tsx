'use client';

import {
  Archive,
  BookOpen,
  CircleUserRound,
  Play,
  Rocket as RocketIcon,
  Shield,
  Swords,
  Trophy,
  UserRound,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { openPanel } from '@/lib/panels';
import { shipOf } from '@/lib/ship';
import { Rocket } from './Rocket';
import { useStellar } from './StellarProvider';

export function Header() {
  const { me } = useStellar();
  const user = me?.user;
  const path = usePathname();
  const nav = (href: string, label: string, Icon: typeof BookOpen) => (
    <Link
      href={href}
      aria-current={path === href ? 'page' : undefined}
      className={`btn !min-h-9 !px-3 !py-1 text-sm ${path === href ? 'btn-banana' : ''}`}
    >
      <Icon className="h-4 w-4" strokeWidth={3} aria-hidden />
      {label}
    </Link>
  );
  return (
    <>
      <header className="mx-auto flex w-full max-w-5xl items-center gap-2 px-4 py-3">
        <Link
          href="/"
          className="mr-auto flex items-center gap-2 font-display text-2xl font-bold uppercase tracking-wide sm:text-3xl"
          aria-label="STELLAR, accueil"
        >
          <Rocket className="h-9 w-9" skin={shipOf(me).skin} />
          <span className="hl-night">Stellar</span>
        </Link>
        {user ? (
          <button
            className="btn !px-3"
            onClick={() => openPanel('account')}
            aria-label={`Mon carnet de bord (${user.name})`}
            title="Mon carnet de bord"
          >
            <CircleUserRound className="h-4 w-4" strokeWidth={3} aria-hidden />
            <span className="hidden max-w-[10rem] truncate sm:inline">{user.name}</span>
          </button>
        ) : (
          me?.glsc && (
            <a className="btn !px-3 text-sm" href={me.glsc.profileUrl}>
              <UserRound className="h-4 w-4" strokeWidth={3} aria-hidden />
              <span className="hidden sm:inline">Profil glsc.fr</span>
              <span className="sr-only sm:hidden">Se connecter avec un profil glsc.fr</span>
            </a>
          )
        )}
      </header>
      <nav aria-label="Principale" className="mx-auto flex w-full max-w-5xl flex-wrap gap-2 px-4">
        {nav('/jouer', 'Jouer', Play)}
        {nav('/classement', 'Classement', Trophy)}
        {nav('/duel', 'Duel', Swords)}
        {nav('/hangar', 'Hangar', RocketIcon)}
        {nav('/archives', 'Archives', Archive)}
        {nav('/comment-jouer', 'Comment jouer', BookOpen)}
        {user?.admin && nav('/admin', 'Administration', Shield)}
      </nav>
    </>
  );
}
