'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useLeave } from '@/lib/leave';
import { openPanel } from '@/lib/panels';
import { useStellar } from './StellarProvider';

const NAV = [
  ['/jouer', 'Jouer'],
  ['/classement', 'Classement'],
  ['/duel', 'Duel'],
  ['/hangar', 'Hangar'],
  ['/archives', 'Archives'],
] as const;

export function Header() {
  const { me } = useStellar();
  const user = me?.user;
  const path = usePathname();
  const leave = useLeave();
  const link = (href: string, label: string) => (
    <Link
      key={href}
      href={href}
      aria-current={
        path === href || (href !== '/' && path.startsWith(`${href}/`)) ? 'page' : undefined
      }
    >
      {label}
    </Link>
  );
  // Logo de GLSC.fr : une simple image, la même que l'icône d'onglet.
  const logo = <img src="/favicon.svg?v=2" alt="" width="36" height="36" />;
  return (
    <header className="inner bar">
      {leave ? (
        <button className="back" onClick={leave}>
          {logo}
          Quitter
        </button>
      ) : (
        <a className="back" href="https://games.glsc.fr">
          {logo}
          Salle de jeux
        </a>
      )}
      {link('/', 'Stellar')}
      <nav aria-label="Principale">
        {NAV.map(([href, label]) => link(href, label))}
        {user?.admin && link('/admin', 'Administration')}
      </nav>
      {user ? (
        <button
          className="account"
          onClick={() => openPanel('account')}
          aria-label={`Mon carnet de bord (${user.name})`}
          title="Mon carnet de bord"
        >
          {user.name}
        </button>
      ) : (
        me?.glsc && (
          <a className="account" href={me.glsc.profileUrl}>
            Mon profil
          </a>
        )
      )}
    </header>
  );
}
